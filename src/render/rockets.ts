import * as THREE from 'three';
import { config } from '../config';
import { rayToWorld } from '../sim/arena';
import { SHOULDER_HEIGHT } from './character';
import type { Arena, GameState, Rocket } from '../sim/types';
import { settings } from '../settings';
import { smokeTexture } from './death';
import { POWERUP_COLORS } from './powerIcons';

/**
 * The Launcher, render only. The sim keeps the rockets (state.rockets); this draws them.
 *
 *   update(): each rocket in flight: an original rocket (dark motor, olive warhead, a band in the
 *            power-up's color) with a white-hot flame and a smoke trail, plus a warning line on the
 *            floor from the rocket to where it will go off, for everyone (no blast ring: no radius shown).
 *   blast():  it goes off, meant to feel catastrophic (yusef 2026-12-05: "one punch man punch style"):
 *            a solid dome of fire exactly at the kill radius (what you see is what kills), a light
 *            pillar, dark smoke rising, debris flung out, and a big orange light. No floor effects
 *            (yusef 2026-12-06: choppy). Camera side (shake, zoom punch, screen flash) is in scene.ts.
 */

const WARN = 0xff2a3c;
const ROSE = POWERUP_COLORS.rocket; // (red since 2026-12-05; was hot rose)
const FLY_Y = SHOULDER_HEIGHT; // the aim line's height, the same as the Aim laser and the kneel's path (so it flies where the cursor is)

interface View { group: THREE.Group; flame: THREE.Sprite; line: THREE.Mesh; ring: THREE.Mesh; puffT: number }
interface Fx {
  obj: THREE.Object3D; mats: (THREE.Material & { opacity: number })[]; life: number; max: number; peak: number;
  tick?: (f: Fx, k: number, dt: number) => void; // k: 0 at birth -> 1 at death
  vel?: THREE.Vector3; spin?: number; gravity?: number; floor?: boolean; hold?: number;
}

/**
 * The blast's kill dome (exactly the blast radius, unit hemisphere scaled to R): a solid ball of fire
 * (yusef 2026-12-06: "more firey... orange red shader", "less see through"). Rolling flame noise climbs
 * up it, white-yellow where it faces you, orange, then deep red to the rim, with dark soot licks; as it
 * dies it cools to red and burns away in holes (a noise dissolve, not a flat fade). Front faces only,
 * normal blending (solid, not additive glow), no depth test: it shows over cover.
 */
function blastDomeMaterial(pix: number, toon: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFade: { value: 1 }, uFlash: { value: 1 }, uSeed: { value: Math.random() * 50 }, uPix: { value: pix }, uToon: { value: toon ? 1 : 0 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        vP = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime; uniform float uFade; uniform float uFlash; uniform float uSeed; uniform float uPix; uniform float uToon;
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) {
        vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; } return v; }
      // 4x4 ordered (Bayer) dither threshold, 0..1.
      float bayer(vec2 c) {
        int x = int(mod(c.x, 4.0)), y = int(mod(c.y, 4.0));
        int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
        return (float(m[y * 4 + x]) + 0.5) / 16.0;
      }
      void main() {
        bool retro = uPix > 0.5;
        vec3 P = vP; vec3 N = normalize(vN); vec3 V = normalize(vV);
        vec2 cell = gl_FragCoord.xy;
        float t = uTime;
        if (retro) {
          // Chunky screen pixels: shade every fragment as the middle of its block (the surface there found
          // from the screen-space slope), so each block is one flat colour, like an old arcade sprite.
          cell = floor(gl_FragCoord.xy / uPix);
          vec2 off = (cell + 0.5) * uPix - gl_FragCoord.xy;
          P += dFdx(vP) * off.x + dFdy(vP) * off.y;
          N = normalize(N + dFdx(vN) * off.x + dFdy(vN) * off.y);
          t = floor(uTime * 12.0) / 12.0; // stepped, 12 frames a second
        }
        float facing = abs(dot(N, V));
        float h = clamp(P.y, 0.0, 1.0);
        vec3 q = P * 2.4 + vec3(uSeed, -t * 1.9, uSeed * 0.7);
        float w = fbm(q * 0.7 + vec3(0.0, -t * 0.6, 0.0));
        float n = fbm(q + w * 1.6);
        float cool = 1.0 - uFade;
        float heat = clamp(n * 1.25 + pow(facing, 1.6) * 0.42 - (1.0 - facing) * 0.25 - h * 0.15 - cool * 0.75, 0.0, 1.0);
        vec3 col;
        float a;
        if (uToon > 0.5) {
          // Cartoon blast (yusef 2026-12-06, mood: a big stylised game bomb, but red-orange fire): flat,
          // hard-edged shells of colour, rings rushing out from the middle to a crisp bright rim, a
          // slight wobble on the band edges so it is alive, then it burns away in hard-edged holes.
          float wob = (noise(P * 4.0 + vec3(0.0, -t * 3.0, uSeed)) - 0.5) * 0.12;
          float r = sqrt(1.0 - facing) + wob; // ~ distance from the middle as you see it (0) to the rim (1)
          // No middle blob (yusef 2026-12-06: "the white spot in the middle is a bit weird"): yellow,
          // orange and red rings run right through the middle and rush outward; white only in the flash.
          float rings = fract(r * 2.0 - t * 1.8);
          float lv = r > 0.94 ? 3.0 : rings < 0.34 ? 3.0 : rings < 0.67 ? 2.0 : 1.0;
          lv = max(lv - floor(cool * 3.2), 0.0); // cools a band at a time
          col = lv < 1.0 ? vec3(0.55, 0.05, 0.05) : lv < 2.0 ? vec3(0.95, 0.16, 0.08) : lv < 3.0 ? vec3(1.0, 0.48, 0.1)
              : lv < 4.0 ? vec3(1.0, 0.86, 0.3) : vec3(1.0, 0.98, 0.88);
          if (uFlash > 0.35) col = vec3(1.0, 0.97, 0.9);
          if (n + 0.4 - cool * 1.3 < 0.0) discard;
          // See-through, with a crisp solid edge exactly at the kill radius (yusef 2026-12-11: "transparent
          // so you can tell the edges of the circle... you know if you truly got hit (and where to avoid)"):
          // the body is a light tint, the outline as you see it and the circle where it meets the floor
          // (back half too, seen through the front) are solid bright yellow.
          float edge = max(step(0.9, sqrt(1.0 - facing)), step(h, 0.035));
          if (edge > 0.5) col = mix(vec3(1.0, 0.86, 0.3), vec3(1.0, 0.97, 0.9), uFlash);
          a = edge > 0.5 ? 1.0 : max(0.38, uFlash);
          if (!gl_FrontFacing) a = edge > 0.5 && h < 0.035 ? 1.0 : a * 0.35; // the far side, faintly
        } else if (retro) {
          // Five flat colours, banded with an ordered dither between them; no smooth gradients.
          float d = bayer(cell) - 0.5;
          float lv = floor(clamp(heat + d * 0.22 + uFlash, 0.0, 1.0) * 4.999);
          col = lv < 1.0 ? vec3(0.42, 0.04, 0.05) : lv < 2.0 ? vec3(0.86, 0.12, 0.08) : lv < 3.0 ? vec3(1.0, 0.45, 0.08)
              : lv < 4.0 ? vec3(1.0, 0.82, 0.22) : vec3(1.0, 0.98, 0.9);
          // Burns away through the dither pattern; what is left stays fully solid.
          if (n + 0.35 - cool * 1.25 < bayer(cell + 2.0) * 0.3) discard;
          a = 1.0;
          if (!gl_FrontFacing) discard;
        } else {
          col = mix(vec3(0.32, 0.03, 0.02), vec3(0.85, 0.10, 0.04), smoothstep(0.05, 0.35, heat));
          col = mix(col, vec3(1.0, 0.45, 0.06), smoothstep(0.35, 0.6, heat));
          col = mix(col, vec3(1.0, 0.85, 0.35), smoothstep(0.62, 0.85, heat));
          col = mix(col, vec3(1.0, 0.98, 0.9), smoothstep(0.88, 1.0, heat));
          col *= mix(0.45, 1.0, smoothstep(0.22, 0.42, n + facing * 0.15));
          col = mix(col, vec3(1.0, 0.95, 0.85), uFlash);
          float alive = n + 0.35 - cool * 1.25;
          a = smoothstep(0.0, 0.12, alive) * mix(0.82, 0.97, facing);
          if (a < 0.01) discard;
          col *= 1.25;
          if (!gl_FrontFacing) discard;
        }
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false,
  }) as THREE.ShaderMaterial & { opacity: number };
}

/**
 * Ring of fire (yusef 2026-12-11: "maybe cylinder with flames on top? And ashes?"): the kill is a circle on
 * the floor, so the blast is drawn as one. Cartoon flame tongues standing on the kill radius (unit open
 * cylinder, scaled to R and the flame height): yellow at the foot, orange, red at the tips, hard edges,
 * licking up and down. uH: 0..1 how tall they stand. Both faces, so the far side shows through the gaps.
 */
function ringFlameMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uH: { value: 0 }, uSeed: { value: Math.random() * 50 }, uFlash: { value: 1 } },
    vertexShader: `
      varying vec3 vP;
      void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uTime; uniform float uH; uniform float uSeed; uniform float uFlash;
      varying vec3 vP;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float ang = atan(vP.z, vP.x) / 6.28318 + 0.5; // 0..1 around
        float h = vP.y; // 0 floor .. 1 top of the wall
        float tq = floor(uTime * 15.0) / 15.0; // stepped, a touch cartoony
        // Tongues: a tall/short pattern around the ring, wobbling with time.
        float tongue = 0.5 + 0.5 * sin(ang * 6.28318 * 22.0 + noise(vec2(ang * 30.0, tq * 3.0)) * 5.0);
        float top = uH * (0.35 + 0.65 * tongue) * (0.7 + 0.5 * noise(vec2(ang * 18.0 + uSeed, tq * 4.0 - h * 2.0)));
        if (h > top) discard;
        float k = h / max(top, 0.001); // 0 foot .. 1 tip of this tongue
        vec3 col = k < 0.38 ? vec3(1.0, 0.86, 0.3) : k < 0.72 ? vec3(1.0, 0.48, 0.1) : vec3(0.95, 0.16, 0.08);
        col = mix(col, vec3(1.0, 0.97, 0.9), uFlash);
        gl_FragColor = vec4(col * (gl_FrontFacing ? 1.0 : 0.75), 1.0);
      }`,
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false,
  }) as THREE.ShaderMaterial & { opacity: number };
}

/**
 * Flame dome (yusef 2026-12-11: "I actually like the new shader. Maybe you can put that on the dome"): the
 * ring of fire's cartoon flame tongues licking up the kill dome from its floor edge (yellow foot, orange,
 * red tips, hard edges, stepped 15 fps), a light see-through tint above them, and a solid outline, so the
 * edge of the kill radius always reads. uH: how far up the dome the tongues reach (0..1+), uFade: tint.
 */
/**
 * Flame dome variants (yusef 2026-12-12: "New dome shader is welcome... iterate on some changes... I want to
 * see a few variants"). Every one stays see-through with a solid edge at the kill radius.
 *   flamedome: the first (18 tongues up to ~the middle, sinking).
 *   inferno:   12 tall tongues that climb over the whole dome before sinking, warmer tint.
 *   swirl:     14 tongues twisting up and around the dome as they burn.
 *   inked:     9 fat tongues with a dark ink line round every flame and the outline, comic style.
 *   embers:    a low band of 26 small flames, a glow that fades up the dome, embers rising inside.
 */
export const DOME_VARIANTS = {
  flamedome: { tongues: 18, reach: 1, twist: 0, ink: 0, embers: 0, tint: 0.22 },
  inferno: { tongues: 12, reach: 1.7, twist: 0, ink: 0, embers: 0, tint: 0.3 },
  swirl: { tongues: 14, reach: 1.15, twist: 1, ink: 0, embers: 0, tint: 0.22 },
  inked: { tongues: 9, reach: 1.1, twist: 0, ink: 1, embers: 0, tint: 0.22 },
  embers: { tongues: 26, reach: 0.5, twist: 0, ink: 0, embers: 1, tint: 0.3 },
  rough: { tongues: 0, reach: 1, twist: 0, ink: 0, embers: 0, tint: 0 }, // the rough flaming dome (roughDomeMaterial)
} as const;
export type DomeVariant = keyof typeof DOME_VARIANTS;
type DomeOpts = (typeof DOME_VARIANTS)[DomeVariant];

function flameDomeMaterial(o: DomeOpts = DOME_VARIANTS.flamedome) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uH: { value: 0 }, uFade: { value: 1 }, uSeed: { value: Math.random() * 50 }, uFlash: { value: 1 },
      uTongues: { value: o.tongues }, uTwist: { value: o.twist }, uInk: { value: o.ink }, uEmbers: { value: o.embers }, uTint: { value: o.tint } },
    vertexShader: `
      varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main() {
        vP = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime; uniform float uH; uniform float uFade; uniform float uSeed; uniform float uFlash;
      uniform float uTongues; uniform float uTwist; uniform float uInk; uniform float uEmbers; uniform float uTint;
      varying vec3 vP; varying vec3 vN; varying vec3 vV;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float h = clamp(vP.y, 0.0, 1.0);
        float tq = floor(uTime * 15.0) / 15.0;
        float ang = atan(vP.z, vP.x) / 6.28318 + 0.5 + uTwist * (h * 0.22 + tq * 0.12); // swirl: tongues twist up and round
        float tongue = 0.5 + 0.5 * sin(ang * 6.28318 * uTongues + noise(vec2(ang * 30.0, tq * 3.0)) * 5.0);
        float top = uH * (0.35 + 0.65 * tongue) * (0.7 + 0.5 * noise(vec2(ang * uTongues + uSeed, tq * 4.0 - h * 2.0)));
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float rimD = sqrt(1.0 - facing);
        bool rim = rimD > 0.93 || h < 0.03;
        vec3 yel = vec3(1.0, 0.86, 0.3), ora = vec3(1.0, 0.48, 0.1), red = vec3(0.95, 0.16, 0.08), ink = vec3(0.22, 0.03, 0.03);
        vec3 col; float a;
        if (h < top) {
          float k = h / max(top, 0.001);
          col = k < 0.38 ? yel : k < 0.72 ? ora : red;
          a = 1.0;
          // Inked: a dark line round each flame (about 2.5 px, from the screen-space slope of the gap).
          if (uInk > 0.5 && (top - h) / max(fwidth(top - h), 1e-4) < 2.5) col = ink;
        } else if (rim) {
          col = uInk > 0.5 && rimD > 0.965 ? ink : yel; a = uFade;
        } else {
          // Tint: flat, or (embers) a glow that fades up the dome.
          col = vec3(1.0, 0.42, 0.1);
          a = uTint * uFade * (uEmbers > 0.5 ? clamp(1.4 - h * 1.6, 0.25, 1.4) : 1.0);
          if (uEmbers > 0.5) {
            // Embers rising inside: little bright dots on a grid that scrolls up, each its own speed.
            vec2 g = vec2(ang * 60.0, h * 14.0 - uTime * (1.6 + hash(vec2(floor(ang * 60.0), 3.0)) * 1.4));
            vec2 c = fract(g) - 0.5; float id = hash(floor(g) + uSeed);
            if (id > 0.86 && dot(c, c) < 0.035) { col = id > 0.93 ? yel : ora; a = uFade * (1.0 - h * 0.6); }
          }
        }
        col = mix(col, yel, uFlash); // the snap out flashes yellow, never white
        a = max(a, uFlash * 0.8);
        if (!gl_FrontFacing) a *= h < top ? 0.8 : 0.5;
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false,
  }) as THREE.ShaderMaterial & { opacity: number };
}

/**
 * Rough flaming dome (yusef 2026-12-12: "add flames like actually on top of the dome so it's like a rough
 * dome... not literally an untouched, perfect dome", mood: a painted game fire wall; our own look). The
 * surface itself is pushed out into flame tongues that flow upward (a high-detail hemisphere, displaced by
 * moving noise), so the silhouette is ragged and burning, flames rise off the top. Painted fire: flowing
 * streaks in pale yellow, gold, orange, red and dark crimson, soft-edged bands, tips break into wisps.
 * The base stays exactly on the kill radius (no push near the floor); the floor circle marks the edge.
 * uRough: how far the tongues reach, uCool 0 -> 1 burns away from the tips down.
 */
function roughDomeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uRough: { value: 0 }, uCool: { value: 0 }, uSeed: { value: Math.random() * 50 }, uFlash: { value: 1 } },
    vertexShader: `
      uniform float uTime; uniform float uRough; uniform float uSeed;
      varying float vH; varying float vAmt; varying vec3 vQ; varying vec3 vN; varying vec3 vV;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main() {
        vec3 p = position;
        float h = clamp(p.y, 0.0, 1.0);
        // Tongues: ridged noise stretched up (tall, thin), scrolling upward; 3D so no seams at the pole.
        // Cartoon (yusef 2026-12-12 "a bit more cartoony"): fewer, broader tongues, one clean ridge.
        // Wind (yusef 2026-12-12: "moving counter clockwise so there's almost like a wind effect"): the
        // flame pattern turns counter-clockwise around the dome (seen from above) and leans with height.
        float swirl = -(uTime * 0.9 + h * 0.9); // sampling turned clockwise = flames move counter-clockwise
        float cs = cos(swirl), sn = sin(swirl);
        vec3 pr = vec3(p.x * cs + p.z * sn, p.y, -p.x * sn + p.z * cs);
        vec3 q = pr * vec3(3.2, 1.2, 3.2) + vec3(uSeed, -uTime * 1.6, uSeed * 0.5);
        float warp = noise(q * 0.5 + 9.1);
        float r = 1.0 - abs(2.0 * noise(q + warp * 1.1) - 1.0);
        float r2 = 1.0 - abs(2.0 * noise(q * 2.1 + 4.0) - 1.0);
        float pk = pow(r, 4.0) * 0.9 + pow(r2, 5.0) * 0.4; // big tongues + small licks between them
        float amt = pk * uRough * smoothstep(0.08, 0.45, h); // nothing at the floor: the base stays on the radius
        p += normal * amt * 0.28 + vec3(0.0, 1.0, 0.0) * amt * (0.08 + 0.26 * h);
        vH = h; vAmt = amt; vQ = q + warp * 1.2;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime; uniform float uCool; uniform float uFlash;
      varying float vH; varying float vAmt; varying vec3 vQ; varying vec3 vN; varying vec3 vV;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
      void main() {
        // Cartoon fire: a few big flame shapes in flat colours with crisp edges, a bold dark outline.
        vec3 sq = vQ * vec3(0.9, 0.55, 0.9) + vec3(0.0, -uTime * 1.1, 0.0);
        float big = noise(sq);
        float facing = abs(dot(normalize(vN), normalize(vV)));
        // Bands nest inside the tongues (hotter low down and in the body, cooler up each tongue).
        float heat = big * 0.35 + (1.0 - vH) * 0.6 + facing * 0.1 - vAmt * 0.6 - uCool * 0.9 + 0.1;
        // The tongues are kept whole (yusef 2026-12-12: "not really rougher around the edge": cutting their
        // tips smoothed the outline); only the cool-down burns away, from the top.
        if (uCool > 0.02 && heat + vH * 0.2 + vAmt * 1.4 < uCool * 0.55) discard;
        vec3 col = heat > 0.66 ? vec3(1.0, 0.86, 0.32) : heat > 0.46 ? vec3(1.0, 0.56, 0.1) : heat > 0.26 ? vec3(0.96, 0.27, 0.07) : vec3(0.78, 0.1, 0.06);
        float a = heat > 0.46 ? 0.85 : heat > 0.26 ? 0.6 : 0.42;
        // Bold outline on the silhouette and the flame tongues.
        float rim = 1.0 - facing;
        if (rim > 0.82) { col = vec3(0.45, 0.04, 0.04); a = 0.95; }
        a = max(a, smoothstep(0.12, 0.3, vAmt) * 0.9); // only the outer tongues go solid: the body stays see-through
        col = mix(col, vec3(1.0, 0.86, 0.3), uFlash);
        a = max(a, uFlash * 0.8);
        if (!gl_FrontFacing) a *= 0.45;
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false,
  }) as THREE.ShaderMaterial & { opacity: number };
}

export class RocketFx {
  private views = new Map<number, View>();
  private fx: Fx[] = [];
  private smoke = smokeTexture();
  private domeGeo = new THREE.SphereGeometry(1, 48, 18, 0, Math.PI * 2, 0, Math.PI / 2);
  private roughGeo = new THREE.SphereGeometry(1, 160, 64, 0, Math.PI * 2, 0, Math.PI / 2);
  private thinRingGeo = new THREE.RingGeometry(0.985, 1, 72).rotateX(-Math.PI / 2);
  private planeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private wallGeo = new THREE.CylinderGeometry(1, 1, 1, 96, 8, true).translate(0, 0.5, 0);
  private edgeGeo = new THREE.RingGeometry(0.975, 1.0, 96).rotateX(-Math.PI / 2);
  private discGeo = new THREE.CircleGeometry(1, 96).rotateX(-Math.PI / 2);
  private pillarGeo = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true).translate(0, 0.5, 0);
  private chunkGeo = new THREE.BoxGeometry(1, 1, 1);
  private motor = new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.5, metalness: 0.6 });
  private olive = new THREE.MeshStandardMaterial({ color: 0x4a5236, roughness: 0.6, metalness: 0.2 });
  private band = new THREE.MeshStandardMaterial({ color: ROSE, roughness: 0.4, metalness: 0.3, emissive: ROSE, emissiveIntensity: 0.9 });
  private chunkMat = new THREE.MeshStandardMaterial({ color: 0x3a3b40, roughness: 0.9, metalness: 0.05 });
  private light = new THREE.PointLight(0xffa860, 0, 22, 1.6); // always in the scene (adding lights recompiles shaders)
  private lightT = 0;
  private flashEl: HTMLDivElement | null = null;
  private flashT = 0;

  constructor(private scene: THREE.Scene) {
    scene.add(this.light);
  }

  private basic(color: number, opacity: number, additive = true) {
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, ...(additive ? { blending: THREE.AdditiveBlending } : {}) });
  }

  /** The shooter's colour (set by the scene): its floor line is theirs, not a red map hazard. */
  colorOf: (owner: number) => number = () => WARN;
  /** The canvas height in device pixels (set by the scene): the retro dome's pixel size follows it. */
  viewH: () => number = () => (typeof window === 'undefined' ? 1080 : window.innerHeight * (window.devicePixelRatio || 1));

  private add(r: Rocket): View {
    const group = new THREE.Group();
    const along = (geo: THREE.BufferGeometry) => geo.rotateZ(-Math.PI / 2);
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number) => { const m = new THREE.Mesh(along(geo), mat); m.position.x = x; m.castShadow = true; group.add(m); };
    part(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 10), this.motor, -0.12);
    part(new THREE.CylinderGeometry(0.1, 0.055, 0.16, 12), this.olive, 0.06);
    part(new THREE.CylinderGeometry(0.06, 0.1, 0.12, 12), this.olive, 0.2);
    part(new THREE.CylinderGeometry(0.102, 0.102, 0.03, 12), this.band, 0.11);
    part(new THREE.ConeGeometry(0.06, 0.12, 10), this.motor, 0.32);
    for (let i = 0; i < 4; i++) { // fins
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.004, 0.08), this.motor);
      f.position.set(-0.2, 0, 0); f.rotation.x = (i / 4) * Math.PI; f.translateZ(0.06); group.add(f);
    }
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smoke, color: 0xfff4e0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    flame.position.x = -0.34; flame.scale.setScalar(0.45);
    group.add(flame);
    this.scene.add(group);
    const line = new THREE.Mesh(this.planeGeo, this.basic(this.colorOf(r.owner), 0.35, false));
    const ring = new THREE.Mesh(this.thinRingGeo, this.basic(WARN, 0.75, false));
    line.renderOrder = ring.renderOrder = 2;
    this.scene.add(line, ring);
    const v: View = { group, flame, line, ring, puffT: 0 };
    this.views.set(r.id, v);
    return v;
  }

  private remove(id: number) {
    const v = this.views.get(id);
    if (!v) return;
    this.scene.remove(v.group, v.line, v.ring);
    v.flame.material.dispose();
    (v.line.material as THREE.Material).dispose();
    (v.ring.material as THREE.Material).dispose();
    v.group.traverse((o) => { if (o instanceof THREE.Mesh && o.geometry !== this.chunkGeo) o.geometry.dispose(); });
    this.views.delete(id);
  }

  private push(f: Fx) {
    this.scene.add(f.obj);
    this.fx.push(f);
  }

  /** A fading, growing thing: scale from g0 to g1 (ease out), opacity peak -> 0 (after `hold` of its life). */
  private grow(obj: THREE.Object3D, mat: THREE.Material & { opacity: number }, life: number, g0: number, g1: number, peak: number, hold = 0, flat = false) {
    this.push({
      obj, mats: [mat], life, max: life, peak, hold,
      tick: (_f, k) => {
        const e = 1 - (1 - k) ** 3;
        const s = g0 + (g1 - g0) * e;
        if (flat) obj.scale.set(s, 1, s); else obj.scale.setScalar(s);
        mat.opacity = peak * (k < hold ? 1 : 1 - (k - hold) / (1 - hold));
      },
    });
  }

  /** Draw every rocket in flight at `alpha` of the way to the next tick, and play out the blasts. */
  update(state: GameState, alpha: number, dt: number) {
    const live = new Set<number>();
    const stepLen = config.rocketSpeed / config.tickRate;
    for (const r of state.rockets) {
      live.add(r.id);
      const v = this.views.get(r.id) ?? this.add(r);
      // Between the last tick and the next: back up one step (not past the tube), then forward by alpha.
      const flown = Math.hypot(r.x - r.ox, r.z - r.oz);
      const back = Math.min(stepLen, flown) * (1 - alpha);
      const x = r.x - r.dx * back, z = r.z - r.dz * back;
      v.group.position.set(x, FLY_Y, z);
      v.group.rotation.set(0, -Math.atan2(r.dz, r.dx), 0);
      v.flame.scale.setScalar(0.38 + Math.random() * 0.22);
      // Smoke puffs left along the way.
      v.puffT -= dt;
      while (v.puffT <= 0) {
        v.puffT += 0.016;
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smoke, color: 0xc9ccd2, transparent: true, opacity: 0.5, depthWrite: false }));
        s.position.set(x - r.dx * 0.35 + (Math.random() - 0.5) * 0.06, FLY_Y + (Math.random() - 0.5) * 0.06, z - r.dz * 0.35 + (Math.random() - 0.5) * 0.06);
        this.grow(s, s.material, 0.5 + Math.random() * 0.25, 0.18, 0.7, 0.45, 0.1);
      }
      // Its warning: a thin line ahead of it, at its own height (on the floor it looked offset from the
      // rocket, yusef 2026-12-06), to where it goes off. No blast ring (yusef 2026-12-05: "do not show the radius").
      const end = Math.min(r.left, rayToWorld(state.arena, x, z, r.dx, r.dz, r.left + back));
      const ex = x + r.dx * end, ez = z + r.dz * end;
      v.line.position.set((x + ex) / 2, FLY_Y, (z + ez) / 2);
      v.line.rotation.y = -Math.atan2(r.dz, r.dx);
      v.line.scale.set(Math.max(0.01, end), 1, 0.06);
      v.ring.visible = false;
    }
    for (const id of [...this.views.keys()]) if (!live.has(id)) this.remove(id);

    this.lightT = Math.max(0, this.lightT - dt);
    this.light.intensity = 900 * (this.lightT / 0.5) ** 2;
    if (this.flashEl) {
      this.flashT = Math.max(0, this.flashT - dt);
      const calm = settings.reduceMotion === 'on' ? 0.3 : 1;
      this.flashEl.style.opacity = String(0.45 * calm * (this.flashT / 0.16) ** 2);
    }
    this.fx = this.fx.filter((f) => {
      f.life -= dt;
      const k = Math.min(1, 1 - f.life / f.max);
      if (f.vel) {
        if (f.gravity) f.vel.y -= f.gravity * dt;
        f.obj.position.addScaledVector(f.vel, dt);
        if (f.floor && f.obj.position.y < 0.05) { f.obj.position.y = 0.05; f.vel.y *= -0.3; f.vel.x *= 0.6; f.vel.z *= 0.6; }
        if (f.spin) { f.obj.rotation.x += f.spin * dt; f.obj.rotation.z += f.spin * 0.7 * dt; }
      }
      if (f.tick) f.tick(f, k, dt);
      else for (const m of f.mats) m.opacity = f.peak * (1 - k);
      if (f.life > 0) return true;
      this.scene.remove(f.obj);
      for (const m of f.mats) if (m !== this.chunkMat) m.dispose();
      return false;
    });
  }

  /** The rocket went off at (x, z), flying along (dx, dz). */
  blast(x: number, z: number, dx: number, dz: number, arena: Arena) {
    // Always on the ground (yusef 2026-12-06: a blast against cover was sitting on top of it).
    const y = 0;
    void arena;
    const R = config.rocketRadius;
    const lite = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches; // phones: fewer bits
    // 1. A light pillar shooting up into the sky.
    const pillar = new THREE.Mesh(this.pillarGeo, this.basic(0xffd9a8, 0.9));
    pillar.position.set(x, y, z);
    this.push({ obj: pillar, mats: [pillar.material as THREE.MeshBasicMaterial], life: 0.4, max: 0.4, peak: 0.9, tick: (f, k) => {
      const w = 0.9 * (1 - k) ** 2 + 0.05;
      pillar.scale.set(w, 18 * Math.min(1, k * 6), w);
      (f.mats[0]).opacity = 0.9 * (1 - k);
    } });
    // 2. The kill radius, honest (yusef 2026-12-06: "like a dome... even if you're behind something, if
    // you're in the 3D dome, you get it"; then "more firey... orange red", "less see through"): a solid
    // dome of fire of exactly R that snaps out white-hot, rolls, cools and burns away, drawn over cover
    // (no depth test) so the whole kill volume reads. No floor rings, disc, streaks, dust or cracks under
    // it any more (yusef 2026-12-06: "remove the ground effect. it's a bit choppy").
    // Cartoon (default, yusef 2026-12-06 "more retro", like a stylised game bomb in red-orange): hard
    // bands, bright rim. F2 'Launcher blast look' compares Pixel (chunky pixels, dithered 5 colour
    // palette, 12 fps) and Smooth (rolling realistic fire).
    const look = settings.blastPick ?? 'rough';
    if (look === 'ring' || look in DOME_VARIANTS) { this.ringOfFire(x, z, R, lite, look === 'ring' ? null : DOME_VARIANTS[look as DomeVariant]); }
    else {
    const pix = look === 'pixel' ? Math.max(2, Math.round(this.viewH() / 130)) : 0;
    const domeMat = blastDomeMaterial(pix, look === 'toon');
    const dome = new THREE.Mesh(this.domeGeo, domeMat);
    dome.position.set(x, y, z); dome.renderOrder = 4; dome.frustumCulled = false;
    const domeLife = 1.5;
    this.push({ obj: dome, mats: [domeMat], life: domeLife, max: domeLife, peak: 1, tick: (_f, k, dt) => {
      const t = k * domeLife;
      const grow = Math.min(1, t / 0.11);
      dome.scale.setScalar(R * (1 - (1 - grow) ** 3) || 0.01);
      domeMat.uniforms.uTime.value += dt;
      domeMat.uniforms.uFade.value = t < 0.55 ? 1 : Math.max(0, 1 - (t - 0.55) / (domeLife - 0.55));
      domeMat.uniforms.uFlash.value = Math.max(0, 1 - t / 0.1) ** 2;
      domeMat.opacity = domeMat.uniforms.uFade.value;
    } });
    }
    // Dark smoke rising out of the middle.
    for (let i = 0; i < (lite ? 4 : 7); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smoke, color: 0x2e2f33, transparent: true, opacity: 0, depthWrite: false }));
      s.position.set(x + (Math.random() - 0.5) * R * 0.6, y + 0.8 + Math.random(), z + (Math.random() - 0.5) * R * 0.6);
      const life = 2 + Math.random();
      this.push({ obj: s, mats: [s.material], life, max: life, peak: 0.55, vel: new THREE.Vector3(0, 0.9 + Math.random() * 0.6, 0), tick: (f, k) => {
        s.scale.setScalar(1.4 + 2.2 * k);
        f.mats[0].opacity = 0.55 * Math.min(1, k * 6) * (1 - k);
      } });
    }
    // 7. Debris flung up and out, bouncing.
    for (let i = 0; i < (lite ? 8 : 16); i++) {
      const a = Math.random() * Math.PI * 2, sp = 6 + Math.random() * 9;
      const m = new THREE.Mesh(this.chunkGeo, this.chunkMat);
      m.scale.set(0.06 + Math.random() * 0.12, 0.05 + Math.random() * 0.1, 0.06 + Math.random() * 0.12);
      m.position.set(x, y + 0.3, z);
      m.castShadow = false;
      this.push({ obj: m, mats: [this.chunkMat], life: 1.4, max: 1.4, peak: 1, vel: new THREE.Vector3(Math.cos(a) * sp, 4 + Math.random() * 7, Math.sin(a) * sp), gravity: 24, floor: true, spin: 10 + Math.random() * 10,
        tick: (_f, k) => { if (k > 0.8) m.scale.multiplyScalar(0.9); } });
    }
    // 9. Light, and the screen flash (gentler with Reduce motion).
    this.light.position.set(x - dx * 0.5, y + 2, z - dz * 0.5);
    this.lightT = 0.5;
    if (typeof document !== 'undefined') {
      if (!this.flashEl) {
        const el = document.createElement('div');
        el.style.cssText = 'position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:5;';
        document.body.appendChild(el);
        this.flashEl = el;
      }
      this.flashT = 0.16;
    }
  }

  /**
   * The Highrise helicopter crash (yusef 2026-12-13: "borrow some of the rocket launcher shader to make
   * it a legit firey crash"): the Launcher's blast (the dome look picked in F2, rough by default) at
   * radius R round where it hits, with more dark smoke, more debris and its light, but no screen flash.
   */
  fireball(x: number, z: number, R: number) {
    const lite = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const look = settings.blastPick ?? 'rough';
    this.ringOfFire(x, z, R, lite, look in DOME_VARIANTS ? DOME_VARIANTS[look as DomeVariant] : DOME_VARIANTS.rough);
    for (let i = 0; i < (lite ? 6 : 12); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smoke, color: 0x2a2b2f, transparent: true, opacity: 0, depthWrite: false }));
      s.position.set(x + (Math.random() - 0.5) * R * 0.9, 1 + Math.random() * 1.5, z + (Math.random() - 0.5) * R * 0.9);
      const life = 2.4 + Math.random() * 1.2;
      this.push({ obj: s, mats: [s.material], life, max: life, peak: 0.6, vel: new THREE.Vector3(0.3, 1 + Math.random() * 0.8, 0), tick: (f, k) => {
        s.scale.setScalar(2 + 3 * k);
        f.mats[0].opacity = 0.6 * Math.min(1, k * 6) * (1 - k);
      } });
    }
    for (let i = 0; i < (lite ? 10 : 22); i++) {
      const a = Math.random() * Math.PI * 2, sp = 5 + Math.random() * 8;
      const m = new THREE.Mesh(this.chunkGeo, this.chunkMat);
      m.scale.set(0.08 + Math.random() * 0.16, 0.05 + Math.random() * 0.1, 0.08 + Math.random() * 0.16);
      m.position.set(x, 0.6, z);
      this.push({ obj: m, mats: [this.chunkMat], life: 1.6, max: 1.6, peak: 1, vel: new THREE.Vector3(Math.cos(a) * sp, 4 + Math.random() * 8, Math.sin(a) * sp), gravity: 24, floor: true, spin: 10 + Math.random() * 10,
        tick: (_f, k) => { if (k > 0.8) m.scale.multiplyScalar(0.9); } });
    }
    this.light.position.set(x, 2.5, z);
    this.lightT = 0.5;
  }

  /**
   * The ring-of-fire blast look: a bright circle on the floor exactly at the kill radius with a wall of
   * cartoon flames standing on it, a faint see-through tint inside, then the flames sink, ash drifts down
   * and embers float up, and the floor circle (with its edge) clears with the dome at 1.7 s.
   * Over cover (no depth test), like the dome.
   */
  private ringOfFire(x: number, z: number, R: number, lite: boolean, onDome: DomeOpts | null = null) {
    const life = 1.5;
    // The edge: solid yellow, then it cools to a dark scorch line.
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0xffdb4d, transparent: true, opacity: 1, depthWrite: false, depthTest: false, toneMapped: false });
    const edge = new THREE.Mesh(this.edgeGeo, edgeMat);
    edge.position.set(x, 0.04, z); edge.scale.setScalar(R); edge.renderOrder = 4;
    const hot = new THREE.Color(0xffdb4d), burnt = new THREE.Color(0x3a1408);
    // The floor circle clears with the dome (yusef 2026-12-12: "circle on the ground lingers for too
    // long"): solid to 1.2 s, gone by 1.7 s (was solid to 2.4 s, gone at 3.2 s).
    const FL = 1.7, FS = 1.2;
    this.push({ obj: edge, mats: [edgeMat], life: FL, max: FL, peak: 1, tick: (_f, k) => {
      const t = k * FL;
      edgeMat.color.copy(hot).lerp(burnt, Math.min(1, Math.max(0, (t - 0.8) / 0.6)));
      edgeMat.opacity = t < FS ? 1 : Math.max(0, 1 - (t - FS) / (FL - FS));
    } });
    // Inside: a see-through hot tint over the fire, then the scorch.
    const tintMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.3, depthWrite: false, depthTest: false, toneMapped: false });
    const tint = new THREE.Mesh(this.discGeo, tintMat);
    tint.position.set(x, 0.03, z); tint.scale.setScalar(R); tint.renderOrder = 3;
    const fire = new THREE.Color(0xff6a1a), scorch = new THREE.Color(0x120806);
    this.push({ obj: tint, mats: [tintMat], life: FL, max: FL, peak: 0.3, tick: (_f, k) => {
      const t = k * FL;
      const c = Math.min(1, Math.max(0, (t - 0.6) / 0.6));
      tintMat.color.copy(fire).lerp(scorch, c);
      tintMat.opacity = (t < 0.08 ? 0.75 : 0.3 + 0.2 * c) * (t < FS ? 1 : Math.max(0, 1 - (t - FS) / (FL - FS)));
    } });
    if (onDome === DOME_VARIANTS.rough) {
      const rm = roughDomeMaterial();
      const dome = new THREE.Mesh(this.roughGeo, rm);
      dome.position.set(x, 0, z); dome.renderOrder = 5; dome.frustumCulled = false;
      const rl = 1.7;
      this.push({ obj: dome, mats: [rm], life: rl, max: rl, peak: 1, tick: (_f, k, dt) => {
        const t = k * rl;
        dome.scale.setScalar(R * (1 - (1 - Math.min(1, t / 0.11)) ** 3) || 0.01);
        rm.uniforms.uTime.value += dt;
        rm.uniforms.uRough.value = t < 0.25 ? 1.2 * (t / 0.25) : 1.2 - 0.3 * Math.min(1, (t - 0.25) / 0.9);
        rm.uniforms.uCool.value = Math.max(0, (t - 0.75) / (rl - 0.75));
        rm.uniforms.uFlash.value = Math.max(0, 1 - t / 0.1) ** 2;
      } });
    } else if (onDome) {
      // The same flames, licking up the kill dome instead of a wall.
      const dm = flameDomeMaterial(onDome);
      const reach = onDome.reach;
      const dome = new THREE.Mesh(this.domeGeo, dm);
      dome.position.set(x, 0, z); dome.renderOrder = 5; dome.frustumCulled = false;
      this.push({ obj: dome, mats: [dm], life, max: life, peak: 1, tick: (_f, k, dt) => {
        const t = k * life;
        dome.scale.setScalar(R * (1 - (1 - Math.min(1, t / 0.11)) ** 3) || 0.01);
        dm.uniforms.uTime.value += dt;
        dm.uniforms.uH.value = reach * (t < 0.15 ? 1.1 * (t / 0.15) : t < 0.5 ? 1.1 - 0.35 * ((t - 0.15) / 0.35) : 0.75 * Math.max(0, 1 - (t - 0.5) / (life - 0.5)) ** 1.5);
        dm.uniforms.uFade.value = t < 0.9 ? 1 : Math.max(0, 1 - (t - 0.9) / (life - 0.9));
        dm.uniforms.uFlash.value = Math.max(0, 1 - t / 0.1) ** 2;
      } });
    } else {
    // The flame wall on the edge.
    const wallMat = ringFlameMaterial();
    const wall = new THREE.Mesh(this.wallGeo, wallMat);
    wall.position.set(x, 0, z); wall.scale.set(R, 1.6, R); wall.renderOrder = 5; wall.frustumCulled = false;
    this.push({ obj: wall, mats: [wallMat], life, max: life, peak: 1, tick: (_f, k, dt) => {
      const t = k * life;
      wallMat.uniforms.uTime.value += dt;
      wallMat.uniforms.uH.value = t < 0.12 ? 1.3 * (t / 0.12) : t < 0.5 ? 1.3 - 0.3 * ((t - 0.12) / 0.38) : Math.max(0, 1 - (t - 0.5) / (life - 0.5)) ** 1.5;
      wallMat.uniforms.uFlash.value = Math.max(0, 1 - t / 0.1) ** 2;
    } });
    }
    // Ash drifting down over the circle, embers floating up off the ring.
    for (let i = 0; i < (lite ? 14 : 28); i++) {
      const a = Math.random() * Math.PI * 2, rr = R * Math.sqrt(Math.random());
      const ember = i % 3 === 0;
      const m = new THREE.Mesh(this.planeGeo, new THREE.MeshBasicMaterial({ color: ember ? 0xffa030 : 0x4a4a4e, transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false, side: THREE.DoubleSide, ...(ember ? { blending: THREE.AdditiveBlending } : {}) }));
      const ex = ember ? x + Math.cos(a) * R : x + Math.cos(a) * rr, ez = ember ? z + Math.sin(a) * R : z + Math.sin(a) * rr;
      m.position.set(ex, ember ? 0.4 + Math.random() * 0.8 : 1.8 + Math.random() * 2.2, ez);
      const sz = ember ? 0.05 + Math.random() * 0.05 : 0.07 + Math.random() * 0.08;
      m.scale.set(sz, 1, sz); m.renderOrder = 6;
      const l = ember ? 0.9 + Math.random() * 0.8 : 2.2 + Math.random() * 1.2, delay = ember ? Math.random() * 0.3 : 0.3 + Math.random() * 0.5;
      const mat = m.material as THREE.MeshBasicMaterial;
      this.push({ obj: m, mats: [mat], life: l + delay, max: l + delay, peak: 1, spin: 2 + Math.random() * 3,
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.3, ember ? 0.9 + Math.random() * 0.8 : -(0.5 + Math.random() * 0.5), (Math.random() - 0.5) * 0.3),
        tick: (f, k) => {
          const t = k * f.max;
          if (!ember && m.position.y < 0.03) { m.position.y = 0.03; f.vel!.set(0, 0, 0); }
          mat.opacity = t < delay ? 0 : Math.min(1, (t - delay) * 6) * (1 - Math.max(0, (k - 0.7) / 0.3));
        } });
    }
  }

  /** A piece of cover blown apart: chunks of it flung up and out, and a cloud of dust where it stood. */
  shatter(b: { x: number; z: number; w: number; d: number; h: number }) {
    const lite = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const n = Math.min(lite ? 8 : 16, 4 + Math.round(b.w * b.d * 2));
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(this.chunkGeo, this.chunkMat);
      const s = 0.12 + Math.random() * 0.22;
      m.scale.set(s, s * (0.6 + Math.random() * 0.8), s);
      m.position.set(b.x + (Math.random() - 0.5) * b.w, 0.2 + Math.random() * Math.min(1.6, b.h), b.z + (Math.random() - 0.5) * b.d);
      const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 6;
      this.push({ obj: m, mats: [this.chunkMat], life: 1.6, max: 1.6, peak: 1, vel: new THREE.Vector3(Math.cos(a) * sp, 3 + Math.random() * 6, Math.sin(a) * sp), gravity: 22, floor: true, spin: 6 + Math.random() * 10,
        tick: (_f, k) => { if (k > 0.75) m.scale.multiplyScalar(0.92); } });
    }
    for (let i = 0; i < (lite ? 3 : 6); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smoke, color: 0x8a847c, transparent: true, opacity: 0, depthWrite: false }));
      s.position.set(b.x + (Math.random() - 0.5) * b.w, 0.4 + Math.random() * 0.8, b.z + (Math.random() - 0.5) * b.d);
      const life = 1.4 + Math.random() * 0.8;
      this.push({ obj: s, mats: [s.material], life, max: life, peak: 0.6, vel: new THREE.Vector3((Math.random() - 0.5) * 1.5, 0.5, (Math.random() - 0.5) * 1.5), tick: (f, k) => {
        s.scale.setScalar(1.2 + 2 * k);
        f.mats[0].opacity = 0.6 * Math.min(1, k * 8) * (1 - k);
      } });
    }
  }

  /** One rocket in flight and one blast, so the shaders compile behind the loading screen. `clear` takes it all away again. */
  warm(arena: Arena) {
    this.add({ id: -7, owner: 0, ox: 0, oz: 0, x: 1, z: 0, dx: 1, dz: 0, left: 5 });
    this.blast(0, 0, 1, 0, arena);
    this.flashT = 0;
  }

  /** New round: nothing in flight, no leftover smoke. */
  clear() {
    for (const id of [...this.views.keys()]) this.remove(id);
    for (const f of this.fx) { this.scene.remove(f.obj); for (const m of f.mats) if (m !== this.chunkMat) m.dispose(); }
    this.fx = [];
    this.light.intensity = 0;
    this.flashT = 0;
    if (this.flashEl) this.flashEl.style.opacity = '0';
  }
}
