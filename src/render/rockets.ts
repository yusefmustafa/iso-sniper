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
function flameDomeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uH: { value: 0 }, uFade: { value: 1 }, uSeed: { value: Math.random() * 50 }, uFlash: { value: 1 } },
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
      varying vec3 vP; varying vec3 vN; varying vec3 vV;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float ang = atan(vP.z, vP.x) / 6.28318 + 0.5;
        float h = clamp(vP.y, 0.0, 1.0);
        float tq = floor(uTime * 15.0) / 15.0;
        float tongue = 0.5 + 0.5 * sin(ang * 6.28318 * 18.0 + noise(vec2(ang * 30.0, tq * 3.0)) * 5.0);
        float top = uH * (0.35 + 0.65 * tongue) * (0.7 + 0.5 * noise(vec2(ang * 18.0 + uSeed, tq * 4.0 - h * 2.0)));
        float facing = abs(dot(normalize(vN), normalize(vV)));
        bool rim = sqrt(1.0 - facing) > 0.93 || h < 0.03;
        vec3 col; float a;
        if (h < top) {
          float k = h / max(top, 0.001);
          col = k < 0.38 ? vec3(1.0, 0.86, 0.3) : k < 0.72 ? vec3(1.0, 0.48, 0.1) : vec3(0.95, 0.16, 0.08);
          a = 1.0;
        } else if (rim) {
          col = vec3(1.0, 0.86, 0.3); a = uFade;
        } else {
          col = vec3(1.0, 0.42, 0.1); a = 0.22 * uFade;
        }
        col = mix(col, vec3(1.0, 0.97, 0.9), uFlash);
        a = max(a, uFlash * 0.8);
        if (!gl_FrontFacing) a *= h < top ? 0.8 : 0.5;
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false,
  }) as THREE.ShaderMaterial & { opacity: number };
}

/**
 * Mushroom cloud (yusef 2026-12-11: "a plume cloud effect like a... nuke", then "sleeker animation that's
 * higher quality"): cartoon smoke made of billowing puffs. The surface is pushed out by noise that flows
 * outward over time (puffs swell and roll), normals are rebuilt from the bumped surface so each puff is
 * lit properly in hard cel bands from above, hot fire sits in the creases and underside and cools upward
 * in a moving front, and an ink outline (an inflated back-face hull, uOutline) frames it. It thins away
 * from the bottom up at the end. uHeat 1 hot -> 0 smoke, uGone 0 -> 1 gone, uBillow: puff strength.
 */
function plumeMaterial(outline = false) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uHeat: { value: 1 }, uGone: { value: 0 }, uSeed: { value: Math.random() * 50 }, uBillow: { value: 0.32 }, uOutline: { value: outline ? 1 : 0 } },
    vertexShader: `
      uniform float uTime; uniform float uSeed; uniform float uBillow; uniform float uOutline;
      varying vec3 vN; varying float vLump; varying float vY;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
      // Round puffs: cellular-ish bumps from two octaves, flowing outward along the normal over time.
      float lumpAt(vec3 p, vec3 n) {
        vec3 q = p * 2.2 - n * uTime * 0.55 + uSeed;
        float a = noise(q), b = noise(q * 2.1 + 7.3);
        float puff = smoothstep(0.25, 0.85, a) * 0.75 + smoothstep(0.3, 0.9, b) * 0.25;
        return puff;
      }
      vec3 bump(vec3 p, vec3 n) { return p + n * (lumpAt(p, n) - 0.35) * uBillow; }
      void main() {
        vec3 n = normalize(normal);
        vec3 t1 = normalize(abs(n.y) < 0.95 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
        vec3 t2 = cross(n, t1);
        float e = 0.04;
        vec3 p0 = bump(position, n);
        vec3 p1 = bump(position + t1 * e, n);
        vec3 p2 = bump(position + t2 * e, n);
        vec3 bn = normalize(cross(p1 - p0, p2 - p0));
        if (dot(bn, n) < 0.0) bn = -bn;
        vLump = lumpAt(position, n);
        vec3 p = p0 + n * uOutline * 0.06;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vY = wp.y;
        vN = normalize(mat3(modelMatrix) * bn);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uHeat; uniform float uGone; uniform float uOutline;
      varying vec3 vN; varying float vLump; varying float vY;
      void main() {
        // Thins away from the bottom up, puff by puff.
        if (vLump + 0.25 < uGone * 1.6 - vY * 0.06) discard;
        if (uOutline > 0.5) { gl_FragColor = vec4(0.1, 0.06, 0.06, 1.0); return; }
        vec3 n = normalize(vN);
        float lit = dot(n, normalize(vec3(0.35, 1.0, 0.3)));
        float band = lit > 0.55 ? 3.0 : lit > 0.15 ? 2.0 : lit > -0.3 ? 1.0 : 0.0;
        vec3 smoke = band > 2.5 ? vec3(0.86, 0.82, 0.78) : band > 1.5 ? vec3(0.64, 0.6, 0.58) : band > 0.5 ? vec3(0.44, 0.41, 0.41) : vec3(0.28, 0.25, 0.26);
        vec3 fire = band > 2.5 ? vec3(1.0, 0.93, 0.55) : band > 1.5 ? vec3(1.0, 0.72, 0.22) : band > 0.5 ? vec3(1.0, 0.45, 0.1) : vec3(0.85, 0.18, 0.08);
        // Fire hides in the creases and underside, and the cooling front climbs from the top down into them.
        float hot = uHeat * 1.25 + (0.45 - vLump) * 0.8 + clamp(-n.y, 0.0, 1.0) * 0.45 - 0.35;
        vec3 col = hot > 0.5 ? fire : hot > 0.3 ? mix(fire, smoke, 0.5) : smoke;
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: outline ? THREE.BackSide : THREE.FrontSide,
    toneMapped: false,
  }) as THREE.ShaderMaterial & { opacity: number };
}

export class RocketFx {
  private views = new Map<number, View>();
  private fx: Fx[] = [];
  private smoke = smokeTexture();
  private domeGeo = new THREE.SphereGeometry(1, 48, 18, 0, Math.PI * 2, 0, Math.PI / 2);
  private thinRingGeo = new THREE.RingGeometry(0.985, 1, 72).rotateX(-Math.PI / 2);
  private planeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private capGeo = new THREE.SphereGeometry(1, 72, 48);
  private skirtGeo = new THREE.TorusGeometry(1, 0.45, 28, 80).rotateX(Math.PI / 2);
  private stemGeo = new THREE.CylinderGeometry(0.6, 1, 1, 48, 24, true).translate(0, 0.5, 0);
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
    const look = settings.blastStyle ?? 'flamedome';
    if (look === 'ring' || look === 'flamedome' || look === 'nuke') { this.ringOfFire(x, z, R, lite, look !== 'ring'); if (look === 'nuke') this.mushroom(x, z, R); }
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
   * The ring-of-fire blast look: a bright circle on the floor exactly at the kill radius with a wall of
   * cartoon flames standing on it, a faint see-through tint inside, then the flames sink, ash drifts down
   * and embers float up, and a dark scorch circle (with its edge) stays about 2 s so you can still check
   * whether you were inside. Over cover (no depth test), like the dome.
   */
  private ringOfFire(x: number, z: number, R: number, lite: boolean, onDome = false) {
    const life = 1.5;
    // The edge: solid yellow, then it cools to a dark scorch line.
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0xffdb4d, transparent: true, opacity: 1, depthWrite: false, depthTest: false, toneMapped: false });
    const edge = new THREE.Mesh(this.edgeGeo, edgeMat);
    edge.position.set(x, 0.04, z); edge.scale.setScalar(R); edge.renderOrder = 4;
    const hot = new THREE.Color(0xffdb4d), burnt = new THREE.Color(0x3a1408);
    this.push({ obj: edge, mats: [edgeMat], life: 3.2, max: 3.2, peak: 1, tick: (_f, k) => {
      const t = k * 3.2;
      edgeMat.color.copy(hot).lerp(burnt, Math.min(1, Math.max(0, (t - 1.0) / 0.6)));
      edgeMat.opacity = t < 2.4 ? 1 : Math.max(0, 1 - (t - 2.4) / 0.8);
    } });
    // Inside: a see-through hot tint over the fire, then the scorch.
    const tintMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.3, depthWrite: false, depthTest: false, toneMapped: false });
    const tint = new THREE.Mesh(this.discGeo, tintMat);
    tint.position.set(x, 0.03, z); tint.scale.setScalar(R); tint.renderOrder = 3;
    const fire = new THREE.Color(0xff6a1a), scorch = new THREE.Color(0x120806);
    this.push({ obj: tint, mats: [tintMat], life: 3.2, max: 3.2, peak: 0.3, tick: (_f, k) => {
      const t = k * 3.2;
      const c = Math.min(1, Math.max(0, (t - 0.8) / 0.7));
      tintMat.color.copy(fire).lerp(scorch, c);
      tintMat.opacity = (t < 0.08 ? 0.75 : 0.3 + 0.2 * c) * (t < 2.4 ? 1 : Math.max(0, 1 - (t - 2.4) / 0.8));
    } });
    if (onDome) {
      // The same flames, licking up the kill dome instead of a wall.
      const dm = flameDomeMaterial();
      const dome = new THREE.Mesh(this.domeGeo, dm);
      dome.position.set(x, 0, z); dome.renderOrder = 5; dome.frustumCulled = false;
      this.push({ obj: dome, mats: [dm], life, max: life, peak: 1, tick: (_f, k, dt) => {
        const t = k * life;
        dome.scale.setScalar(R * (1 - (1 - Math.min(1, t / 0.11)) ** 3) || 0.01);
        dm.uniforms.uTime.value += dt;
        dm.uniforms.uH.value = t < 0.15 ? 1.1 * (t / 0.15) : t < 0.5 ? 1.1 - 0.35 * ((t - 0.15) / 0.35) : 0.75 * Math.max(0, 1 - (t - 0.5) / (life - 0.5)) ** 1.5;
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

  /**
   * The mushroom cloud: a stem punching up out of the blast and a rolling cap (cap + skirt ring) on top.
   * Timing (eased, no snaps): the head shoots up and slows into a hang over ~1.4 s while the cap keeps
   * spreading, the stem thins and stretches, everything keeps drifting up slowly, fire cools by ~1.6 s,
   * and it thins away bottom-up from 2.6 s to 4 s.
   */
  private mushroom(x: number, z: number, R: number) {
    const life = 4, H = R * 2.5;
    const mats = [plumeMaterial(), plumeMaterial(true)];
    const seed = Math.random() * 50;
    for (const m of mats) m.uniforms.uSeed.value = seed;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const parts: THREE.Mesh[][] = mats.map((m) => [new THREE.Mesh(this.stemGeo, m), new THREE.Mesh(this.capGeo, m), new THREE.Mesh(this.skirtGeo, m)]);
    for (const ps of parts) g.add(...ps);
    g.traverse((o) => { o.frustumCulled = false; });
    const ease = (v: number) => 1 - (1 - Math.min(1, Math.max(0, v))) ** 4;
    this.push({ obj: g, mats, life, max: life, peak: 1, tick: (_f, k, dt) => {
      const t = k * life;
      const rise = ease(t / 1.4);
      const spread = ease(t / 2.2);
      const top = R * 0.3 + (H - R * 0.3) * rise + t * 0.18;
      const w = R * (0.25 + 0.55 * spread);
      const sw = R * (0.32 - 0.12 * rise);
      const roll = t * 0.6;
      for (const [stem, cap, skirt] of parts) {
        stem.scale.set(sw, top - w * 0.2, sw);
        cap.position.y = top; cap.scale.set(w, w * 0.6, w); cap.rotation.y = roll * 0.3;
        skirt.position.y = top - w * 0.2; skirt.scale.set(w * 0.92, w * 0.92, w * 0.62); skirt.rotation.z = 0; skirt.rotation.y = -roll * 0.4;
      }
      for (const m of mats) {
        m.uniforms.uTime.value += dt;
        m.uniforms.uHeat.value = Math.max(0, 1 - (t / 1.6) ** 1.3);
        m.uniforms.uGone.value = Math.max(0, (t - 2.6) / (life - 2.6));
        m.uniforms.uBillow.value = 0.18 + 0.16 * spread;
      }
    } });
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
