import * as THREE from 'three';
import { config } from '../config';
import { hotTier } from '../sim/hot';
import type { GameState } from '../sim/types';
import { settings } from '../settings';

/**
 * Hot streak aura (yusef, 2026-12-02: "almost super saiyan like"). Look only: it reads the sim's
 * streak tier. The first take was orange fire, which read as the player burning (taking damage)
 * rather than powering up, so the default is now golden energy:
 *  - a bright aura shell around the body, white-hot at the rim, with spiky tongues licking up,
 *  - thin streaks of light rushing up past the body (they move with you, an aura, not smoke),
 *  - a few crackling sparks, more each tier,
 *  - a gold glow on the floor, and a shockwave ring plus a flare when you reach a new tier.
 * F2 'Hot streak look': Gold energy (default), Player colour energy, the old Fire, or Off.
 */
const MAX_PARTS = 180;
const SHELL_H = 2.25;

type Look = 'surge' | 'energy' | 'color' | 'fire';
const ARCS = 9;
const ARC_PTS = 34;
const ARCS_PER_TIER = [0, 3, 5, 9]; // live at once

interface Palette { core: THREE.Color; mid: THREE.Color; edge: THREE.Color }
const GOLD: Palette = { core: new THREE.Color(1.0, 0.98, 0.88), mid: new THREE.Color(1.0, 0.86, 0.32), edge: new THREE.Color(1.0, 0.62, 0.08) };
const FIRE: Palette = { core: new THREE.Color(1.0, 0.96, 0.82), mid: new THREE.Color(1.0, 0.45, 0.08), edge: new THREE.Color(0.85, 0.07, 0.03) };

interface Flame {
  pts: THREE.Points;
  mat: THREE.ShaderMaterial;
  pos: Float32Array; // xyz per particle
  vel: Float32Array;
  age: Float32Array; // 0..1 (1 = dead)
  life: Float32Array; // seconds
  size: Float32Array;
  seed: Float32Array;
  kind: Float32Array; // 0 streak (or a flame tongue), 1 spark
  next: number;
  carry: number;
  shell: THREE.Mesh;
  glow: THREE.Mesh;
  ring: THREE.Mesh;
  amt: number; // 0..1 eased intensity
  tier: number; // tier being drawn (holds through the fade-out)
  flare: number; // burst on reaching a tier, 1 -> 0
  ringT: number; // shockwave, 0..1 (1 = done)
  // Surge look: a buff ring at the feet and crackling arcs on the body.
  buff: THREE.Mesh;
  arcs: THREE.Points;
  arcMat: THREE.ShaderMaterial;
  arcLocal: Float32Array; // xyz per point, relative to the player
  arcPos: Float32Array;
  arcAlpha: Float32Array;
  arcLife: number[]; // seconds left per arc
  arcClock: number;
}

const PART_VERT = /* glsl */ `
  attribute float aAge; attribute float aSize; attribute float aSeed; attribute float aKind;
  uniform float uScale;
  varying float vAge; varying float vSeed; varying float vKind;
  void main() {
    vAge = aAge; vSeed = aSeed; vKind = aKind;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float g = smoothstep(0.0, 0.12, aAge) * (1.0 - aAge * 0.6);
    gl_PointSize = aAge >= 1.0 ? 0.0 : aSize * g * uScale;
  }`;
const PART_FRAG = /* glsl */ `
  uniform float uStyle; // 0 energy, 1 fire
  uniform vec3 uCore; uniform vec3 uMid; uniform vec3 uEdge;
  varying float vAge; varying float vSeed; varying float vKind;
  void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    c.y = -c.y;
    float a;
    if (vKind > 0.5) {
      // A spark: a hard bright point with a little cross glint.
      float d = length(c);
      a = smoothstep(0.5, 0.0, d) + 0.6 * smoothstep(0.12, 0.0, abs(c.x)) * smoothstep(1.0, 0.0, abs(c.y)) + 0.6 * smoothstep(0.12, 0.0, abs(c.y)) * smoothstep(1.0, 0.0, abs(c.x));
    } else if (uStyle < 0.5) {
      // Energy: a thin vertical streak of light, brightest in the middle.
      a = smoothstep(0.22, 0.0, abs(c.x)) * smoothstep(1.0, 0.1, abs(c.y));
    } else {
      // Fire: a tongue of flame, round at the bottom, pointed at the top.
      float w = mix(1.0, 0.25, clamp(c.y * 0.5 + 0.5, 0.0, 1.0));
      a = smoothstep(1.0, 0.2, length(vec2(c.x / w, c.y)));
    }
    if (a <= 0.01) discard;
    vec3 col = vAge < 0.25 ? mix(uCore, uMid, vAge / 0.25) : mix(uMid, uEdge, clamp((vAge - 0.25) / 0.6, 0.0, 1.0));
    if (vKind > 0.5) col = mix(uCore, uMid, 0.3);
    float fade = 1.0 - smoothstep(0.5, 1.0, vAge);
    gl_FragColor = vec4(col * a * fade * (0.9 + 0.3 * fract(vSeed * 7.13)), 1.0);
  }`;

const SHELL_VERT = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying vec3 vView;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vView = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const SHELL_FRAG = /* glsl */ `
  uniform float uTime; uniform float uAmt; uniform float uTier; uniform float uStyle;
  uniform vec3 uCore; uniform vec3 uMid; uniform vec3 uEdge;
  varying vec2 vUv; varying vec3 vN; varying vec3 vView;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float a = hash(i.x + i.y * 57.0), b = hash(i.x + 1.0 + i.y * 57.0), c = hash(i.x + (i.y + 1.0) * 57.0), d = hash(i.x + 1.0 + (i.y + 1.0) * 57.0);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  void main() {
    float h = vUv.y;
    float rim = 1.0 - abs(dot(normalize(vN), normalize(vView)));
    vec3 col; float a;
    if (uStyle < 0.5) {
      // Energy: sharp streaks racing up (narrow in x, long in y) and spiky tongues at the top,
      // all pulsing. The rim burns white-hot; the middle stays clear so the body shows.
      float speed = 3.2 + 0.8 * uTier;
      float x = vUv.x * 22.0;
      float streak = noise(vec2(x, h * 1.2 - uTime * speed));
      streak = pow(streak, 3.0) * 2.2;
      float spikes = noise(vec2(vUv.x * 9.0, h * 2.0 - uTime * speed * 0.8));
      float body = 1.0 - smoothstep(0.4 + 0.45 * spikes, 0.95, h); // a spiky, flickering top edge
      float pulse = 0.85 + 0.15 * sin(uTime * 14.0) * sin(uTime * 5.3 + 1.0);
      a = (body * (0.35 + streak) + streak * 0.4 * (1.0 - h)) * pulse;
      a *= 0.06 + 0.94 * pow(rim, 1.6);
      a *= smoothstep(0.0, 0.08, h);
      float hot = clamp(a * 1.4 + rim * 0.3, 0.0, 1.0);
      col = mix(uEdge, uMid, smoothstep(0.1, 0.5, hot));
      col = mix(col, uCore, smoothstep(0.55, 0.95, hot));
      a *= 0.85 + 0.12 * uTier;
    } else {
      // Fire (the first look): noisy tongues of flame scrolling up.
      float x = vUv.x * 10.0;
      float speed = 1.8 + 0.5 * uTier;
      float n = noise(vec2(x, h * 2.2 - uTime * speed)) * 0.6 + noise(vec2(x * 2.7 + 3.1, h * 5.0 - uTime * speed * 1.9)) * 0.4;
      float flame = n - h * (1.05 - 0.12 * uTier) + 0.12;
      a = smoothstep(0.0, 0.22, flame);
      a *= 0.08 + 0.92 * pow(rim, 2.2);
      a *= smoothstep(0.0, 0.1, h);
      col = mix(uEdge, uMid, clamp(flame * 2.5, 0.0, 1.0));
      col = mix(col, uCore, smoothstep(0.35, 0.6, flame) * 0.8);
      a *= 0.8 + 0.1 * uTier;
    }
    gl_FragColor = vec4(col * a * uAmt, 1.0);
  }`;

const FLAT_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const GLOW_FRAG = /* glsl */ `
  uniform float uAmt; uniform float uTime; uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float flick = 0.88 + 0.12 * sin(uTime * 23.0) * sin(uTime * 7.0 + 1.3);
    float a = smoothstep(1.0, 0.0, d) * uAmt * flick;
    gl_FragColor = vec4(uColor * a * a * 0.9, 1.0);
  }`;
const RING_FRAG = /* glsl */ `
  uniform float uT; uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float r = 0.2 + 0.8 * uT;
    float band = smoothstep(0.09, 0.0, abs(d - r));
    float a = band * (1.0 - uT) * (1.0 - uT);
    gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.4) * a * 1.6, 1.0);
  }`;

const BUFF_FRAG = /* glsl */ `
  uniform float uAmt; uniform float uTime; uniform float uTier; uniform vec3 uColor;
  varying vec2 vUv;
  void main() {
    vec2 q = vUv - 0.5;
    float d = length(q) * 2.0;
    float ang = atan(q.y, q.x) / 6.28318 + 0.5;
    // A dashed ring turning under your feet (a buff marker, crisp, not flames).
    float dash = step(0.42, fract(ang * 10.0 + uTime * 0.35));
    float ring = smoothstep(0.035, 0.0, abs(d - 0.62)) * dash;
    // Tier 2: a thin solid ring inside it. Tier 3: ticks on the outside, turning the other way.
    float inner = uTier >= 1.5 ? smoothstep(0.02, 0.0, abs(d - 0.5)) * 0.8 : 0.0;
    float ticks = uTier >= 2.5 ? step(0.7, fract(ang * 16.0 - uTime * 0.5)) * smoothstep(0.05, 0.0, abs(d - 0.75)) : 0.0;
    float fill = smoothstep(0.62, 0.0, d) * 0.18;
    float pulse = 0.8 + 0.2 * sin(uTime * 6.0);
    float a = (ring + inner + ticks) * pulse + fill;
    vec3 col = mix(uColor, vec3(1.0), 0.35 + 0.4 * (ring + ticks));
    gl_FragColor = vec4(col * a * uAmt * 1.3, 1.0);
  }`;
const ARC_VERT = /* glsl */ `
  attribute float aAlpha;
  uniform float uScale;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aAlpha > 0.0 ? 0.2 * uScale : 0.0;
  }`;
const ARC_FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    // A hot white core with a soft glow in your colour around it.
    float d = length(gl_PointCoord * 2.0 - 1.0);
    float core = smoothstep(0.4, 0.1, d);
    float glow = smoothstep(1.0, 0.0, d);
    float a = (core * 1.4 + glow * glow * 0.18) * vAlpha;
    if (a <= 0.01) discard;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.3 + 0.7 * core) * a, 1.0);
  }`;

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;

export class HotAuraFx {
  private flames: Flame[] = [];
  // The aura's outline: hugging the legs, widest round the chest, drawn up to a point over the head.
  private shellGeo = new THREE.LatheGeometry(
    [[0.4, 0], [0.5, 0.35], [0.58, 0.9], [0.54, 1.4], [0.38, 1.85], [0.06, SHELL_H]].map(([r, y]) => new THREE.Vector2(r, y)), 28);
  private glowGeo = new THREE.PlaneGeometry(2.6, 2.6);
  private ringGeo = new THREE.PlaneGeometry(6, 6);
  private buffGeo = new THREE.PlaneGeometry(2.1, 2.1);
  private time = 0;
  private rand = 1;

  constructor(private scene: THREE.Scene, private playerColors: number[] = []) {}

  private rnd() {
    this.rand = (this.rand * 16807) % 2147483647;
    return (this.rand - 1) / 2147483646;
  }

  private build(): Flame {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX_PARTS * 3), age = new Float32Array(MAX_PARTS).fill(1), size = new Float32Array(MAX_PARTS), seed = new Float32Array(MAX_PARTS), kind = new Float32Array(MAX_PARTS);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAge', new THREE.BufferAttribute(age, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1).setUsage(THREE.DynamicDrawUsage));
    const colors = () => ({ uCore: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uEdge: { value: new THREE.Color() } });
    const mat = new THREE.ShaderMaterial({
      vertexShader: PART_VERT, fragmentShader: PART_FRAG, ...additive,
      uniforms: { uScale: { value: 40 }, uStyle: { value: 0 }, ...colors() },
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    const shell = new THREE.Mesh(this.shellGeo, new THREE.ShaderMaterial({
      vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG, ...additive, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uAmt: { value: 0 }, uTier: { value: 1 }, uStyle: { value: 0 }, ...colors() },
    }));
    shell.renderOrder = 5;
    const flat = (frag: string, u: Record<string, THREE.IUniform>) => {
      const m = new THREE.Mesh(this.glowGeo, new THREE.ShaderMaterial({ vertexShader: FLAT_VERT, fragmentShader: frag, ...additive, uniforms: u }));
      m.rotation.x = -Math.PI / 2;
      m.renderOrder = 1;
      return m;
    };
    const glow = flat(GLOW_FRAG, { uAmt: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color() } });
    const ring = flat(RING_FRAG, { uT: { value: 1 }, uColor: { value: new THREE.Color() } });
    ring.geometry = this.ringGeo;
    const buff = flat(BUFF_FRAG, { uAmt: { value: 0 }, uTime: { value: 0 }, uTier: { value: 1 }, uColor: { value: new THREE.Color() } });
    buff.geometry = this.buffGeo;
    const arcGeo = new THREE.BufferGeometry();
    const n = ARCS * ARC_PTS;
    const arcPos = new Float32Array(n * 3), arcAlpha = new Float32Array(n);
    arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPos, 3).setUsage(THREE.DynamicDrawUsage));
    arcGeo.setAttribute('aAlpha', new THREE.BufferAttribute(arcAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    const arcMat = new THREE.ShaderMaterial({ vertexShader: ARC_VERT, fragmentShader: ARC_FRAG, ...additive, uniforms: { uScale: { value: 40 }, uColor: { value: new THREE.Color() } } });
    const arcs = new THREE.Points(arcGeo, arcMat);
    arcs.frustumCulled = false;
    arcs.renderOrder = 7;
    shell.visible = glow.visible = ring.visible = buff.visible = arcs.visible = false;
    this.scene.add(pts, shell, glow, ring, buff, arcs);
    return {
      pts, mat, pos, vel: new Float32Array(MAX_PARTS * 3), age, life: new Float32Array(MAX_PARTS).fill(1), size, seed, kind, next: 0, carry: 0,
      shell, glow, ring, amt: 0, tier: 0, flare: 0, ringT: 1,
      buff, arcs, arcMat, arcLocal: new Float32Array(n * 3), arcPos, arcAlpha, arcLife: Array(ARCS).fill(0), arcClock: 0,
    };
  }

  /** A player reached a new tier: the aura flares up and a shockwave rolls out along the floor. */
  flareUp(id: number) {
    while (this.flames.length <= id) this.flames.push(this.build());
    this.flames[id].flare = 1;
    this.flames[id].ringT = 0;
  }

  /** Remove every aura (a new round). */
  clear() {
    for (const f of this.flames) { f.age.fill(1); f.amt = 0; f.tier = 0; f.flare = 0; f.ringT = 1; }
  }

  /**
   * A jagged bolt of electricity (positions relative to the player). Three kinds: crawling over
   * the body, leaping out into the air, and striking the floor (which throws sparks).
   */
  private newArc(f: Flame, k: number, tier: number, x: number, z: number) {
    const kindRoll = this.rnd();
    const kind = kindRoll < 0.45 ? 'body' : kindRoll < 0.75 + 0.05 * tier ? 'leap' : 'ground';
    const a0 = this.rnd() * Math.PI * 2;
    const r0 = 0.28 + 0.06 * tier;
    const y0 = 0.3 + 1.35 * this.rnd();
    let a1 = a0 + (this.rnd() - 0.5) * 2, r1 = r0, y1 = Math.max(0.1, Math.min(1.9, y0 + (this.rnd() - 0.5) * 1.2));
    if (kind === 'leap') { a1 = a0 + (this.rnd() - 0.5) * 0.9; r1 = 0.75 + 0.25 * tier * this.rnd(); y1 = y0 + (this.rnd() - 0.3) * 0.8; }
    if (kind === 'ground') { a1 = a0 + (this.rnd() - 0.5) * 0.7; r1 = 0.65 + 0.3 * this.rnd() + 0.1 * tier; y1 = 0.02; }
    const ax = Math.cos(a0) * r0, az = Math.sin(a0) * r0, bx = Math.cos(a1) * r1, bz = Math.sin(a1) * r1;
    const legs = 6;
    const kinks: number[][] = [[ax, y0, az]];
    const jag = kind === 'body' ? 0.1 : 0.16;
    for (let j = 1; j < legs; j++) {
      const t = j / legs;
      kinks.push([ax + (bx - ax) * t + (this.rnd() - 0.5) * jag * 2, y0 + (y1 - y0) * t + (this.rnd() - 0.5) * jag * 2, az + (bz - az) * t + (this.rnd() - 0.5) * jag * 2]);
    }
    kinks.push([bx, y1, bz]);
    for (let i = 0; i < ARC_PTS; i++) {
      const u = (i / (ARC_PTS - 1)) * legs, seg = Math.min(legs - 1, Math.floor(u)), t = u - seg;
      const p = kinks[seg], q = kinks[seg + 1], o = (k * ARC_PTS + i) * 3;
      f.arcLocal[o] = p[0] + (q[0] - p[0]) * t; f.arcLocal[o + 1] = p[1] + (q[1] - p[1]) * t; f.arcLocal[o + 2] = p[2] + (q[2] - p[2]) * t;
    }
    f.arcLife[k] = 0.05 + 0.08 * this.rnd();
    if (kind === 'ground') for (let n = 0; n < 4; n++) this.spark(f, x + bx, 0.05, z + bz);
  }

  /** A spark thrown off where a bolt strikes. */
  private spark(f: Flame, x: number, y: number, z: number) {
    const i = f.next; f.next = (f.next + 1) % MAX_PARTS;
    const a = this.rnd() * Math.PI * 2, sp = 1.5 + 2.5 * this.rnd();
    f.pos[i * 3] = x; f.pos[i * 3 + 1] = y; f.pos[i * 3 + 2] = z;
    f.vel[i * 3] = Math.cos(a) * sp; f.vel[i * 3 + 1] = 1 + 2 * this.rnd(); f.vel[i * 3 + 2] = Math.sin(a) * sp;
    f.age[i] = 0; f.life[i] = 0.12 + 0.12 * this.rnd(); f.size[i] = 0.14 + 0.08 * this.rnd(); f.seed[i] = this.rnd(); f.kind[i] = 1;
  }

  /** The current look's pick, for the character (its afterimages and glow only show with Surge). */
  static surgeOn() { const v = settings.hotLook as string; return v !== 'off' && v !== 'fire' && v !== 'energy' && v !== 'color'; }

  private palette(look: Look, id: number): Palette {
    if (look === 'fire') return FIRE;
    if (look === 'energy') return GOLD;
    const c = new THREE.Color(this.playerColors[id] ?? 0xffcc33);
    return { core: new THREE.Color(1, 1, 1), mid: c.clone().lerp(new THREE.Color(1, 1, 1), 0.45), edge: c };
  }

  private spawn(f: Flame, look: Look, x: number, z: number, vx: number, vz: number, tier: number, burst: boolean) {
    const i = f.next; f.next = (f.next + 1) % MAX_PARTS;
    const fire = look === 'fire';
    const spark = !fire && !burst && this.rnd() < 0.1 + 0.05 * tier;
    const a = this.rnd() * Math.PI * 2;
    const r = spark ? 0.15 + 0.4 * this.rnd() : burst ? 0.2 + 0.25 * this.rnd() : fire ? 0.22 + 0.2 * this.rnd() : 0.3 + 0.22 * this.rnd();
    const y = burst ? 0.1 + 0.6 * this.rnd() : spark ? 0.2 + 1.5 * this.rnd() : Math.pow(this.rnd(), 1.3) * 1.6;
    f.pos[i * 3] = x + Math.cos(a) * r; f.pos[i * 3 + 1] = y; f.pos[i * 3 + 2] = z + Math.sin(a) * r;
    // Energy streaks rush up fast and move with you; fire drifts up and trails behind a runner.
    const up = fire ? 1.7 + 1.5 * this.rnd() + 0.45 * tier : spark ? 0.5 + this.rnd() : 3.6 + 2.2 * this.rnd() + 0.6 * tier;
    const out = burst ? (fire ? 2.4 : 3.2) + 1.6 * this.rnd() : 0;
    const inward = burst ? -out : fire ? 0.5 : 0.25;
    const carry = fire ? 0.7 : 1;
    const jitter = spark ? 1.6 : 0;
    f.vel[i * 3] = -Math.cos(a) * inward + vx * carry + (this.rnd() - 0.5) * jitter;
    f.vel[i * 3 + 1] = up * (burst ? 1.4 : 1);
    f.vel[i * 3 + 2] = -Math.sin(a) * inward + vz * carry + (this.rnd() - 0.5) * jitter;
    f.age[i] = 0;
    f.life[i] = spark ? 0.08 + 0.12 * this.rnd() : fire ? 0.32 + 0.22 * this.rnd() + 0.05 * tier : 0.22 + 0.14 * this.rnd() + 0.03 * tier;
    f.size[i] = spark ? 0.16 + 0.1 * this.rnd() : fire ? 0.42 + 0.3 * this.rnd() + 0.08 * tier : 0.45 + 0.35 * this.rnd() + 0.08 * tier;
    f.seed[i] = this.rnd();
    f.kind[i] = spark ? 1 : 0;
  }

  update(state: GameState, positions: { x: number; z: number }[], hidden: boolean[], camera: THREE.OrthographicCamera, viewH: number, dt: number) {
    this.time += dt;
    const pick = settings.hotLook as string;
    const on = pick !== 'off';
    const look: Look = pick === 'fire' ? 'fire' : pick === 'color' ? 'color' : pick === 'energy' ? 'energy' : 'surge'; // older saved picks (blaze, subtle) get the default
    const scale = viewH / Math.max(1e-3, (camera.top - camera.bottom) / camera.zoom); // pixels per meter (ortho)
    while (this.flames.length < state.players.length) this.flames.push(this.build());
    for (let id = 0; id < this.flames.length; id++) {
      const f = this.flames[id];
      const p = state.players[id];
      const pal = this.palette(look, id);
      const style = look === 'fire' ? 1 : 0;
      for (const m of [f.mat, f.shell.material as THREE.ShaderMaterial]) {
        m.uniforms.uStyle.value = style;
        (m.uniforms.uCore.value as THREE.Color).copy(pal.core);
        (m.uniforms.uMid.value as THREE.Color).copy(pal.mid);
        (m.uniforms.uEdge.value as THREE.Color).copy(pal.edge);
      }
      f.mat.uniforms.uScale.value = scale;
      const tier = p && on && !hidden[id] ? hotTier(p, config) : 0;
      if (tier > 0) f.tier = tier;
      f.amt += ((tier > 0 ? 1 : 0) - f.amt) * Math.min(1, dt * (tier > 0 ? 8 : 5));
      if (f.amt < 0.005) f.amt = 0;
      f.flare = Math.max(0, f.flare - dt / 0.6);
      f.ringT = Math.min(1, f.ringT + dt / 0.5);
      const pos = positions[id];
      const surge = look === 'surge';
      if (surge && p && pos && tier > 0) {
        // Surge: no aura around the body (it read as burning). Only a burst of light on a new tier.
        if (f.flare > 0.9) { for (let k = 0; k < 40; k++) this.spawn(f, 'color', pos.x, pos.z, p.vx, p.vz, tier, true); f.flare = 0.89; }
        f.carry = 0;
      } else if (p && pos && tier > 0) {
        const rate = ([0, 55, 85, 125][tier] ?? 125) * (look === 'fire' ? 0.85 : 1);
        f.carry += rate * dt;
        if (f.flare > 0.9) { for (let k = 0; k < 45; k++) this.spawn(f, look, pos.x, pos.z, p.vx, p.vz, tier, true); f.flare = 0.89; }
        while (f.carry >= 1) { f.carry -= 1; this.spawn(f, look, pos.x, pos.z, p.vx, p.vz, tier, false); }
      } else f.carry = 0;
      let live = 0;
      const drag = look === 'fire' ? 1.5 : 0.3;
      for (let i = 0; i < MAX_PARTS; i++) {
        if (f.age[i] >= 1) continue;
        live++;
        f.age[i] = Math.min(1, f.age[i] + dt / f.life[i]);
        const k = i * 3;
        const sway = look === 'fire' ? Math.sin(this.time * 9 + f.seed[i] * 40) * 0.25 : 0;
        f.vel[k] *= 1 - drag * dt; f.vel[k + 2] *= 1 - drag * dt;
        f.pos[k] += (f.vel[k] + sway) * dt;
        f.pos[k + 1] += f.vel[k + 1] * dt;
        f.pos[k + 2] += (f.vel[k + 2] - sway) * dt;
      }
      const g = f.pts.geometry;
      for (const n of ['position', 'aAge', 'aSize', 'aSeed', 'aKind']) (g.attributes[n] as THREE.BufferAttribute).needsUpdate = true;
      f.pts.visible = live > 0;

      // The shockwave rolls out even if the aura is hidden a moment later.
      f.ring.visible = f.ringT < 1 && !!pos && on && !hidden[id];
      if (f.ring.visible && pos) {
        f.ring.position.set(pos.x, 0.04, pos.z);
        const rm = f.ring.material as THREE.ShaderMaterial;
        rm.uniforms.uT.value = f.ringT;
        (rm.uniforms.uColor.value as THREE.Color).copy(pal.mid);
      }

      // Surge: the buff ring at the feet and arcs crackling over the body (more of them each tier).
      const surgeOn = surge && f.amt > 0 && !!pos && on;
      f.buff.visible = surgeOn;
      f.arcs.visible = surgeOn;
      if (surgeOn && pos) {
        f.buff.position.set(pos.x, 0.035, pos.z);
        f.buff.scale.setScalar(1 + 0.35 * f.flare * f.flare);
        const bm = f.buff.material as THREE.ShaderMaterial;
        bm.uniforms.uAmt.value = f.amt * (1 + f.flare);
        bm.uniforms.uTime.value = this.time + id * 1.3;
        bm.uniforms.uTier.value = f.tier;
        (bm.uniforms.uColor.value as THREE.Color).copy(pal.edge);
        f.arcMat.uniforms.uScale.value = scale;
        (f.arcMat.uniforms.uColor.value as THREE.Color).copy(pal.edge);
        f.arcClock -= dt;
        for (let k = 0; k < ARCS; k++) {
          f.arcLife[k] -= dt;
          const want = k < (ARCS_PER_TIER[tier] ?? ARCS); // more bolts each tier
          if (f.arcLife[k] <= 0 && (want || f.flare > 0.6) && (f.arcClock <= 0 || f.flare > 0.6) && (f.flare > 0.6 || this.rnd() < 0.5)) { // a new tier: every bolt at once
            this.newArc(f, k, tier, pos.x, pos.z); f.arcClock = 0.012; }
          const on1 = f.arcLife[k] > 0;
          for (let i = 0; i < ARC_PTS; i++) {
            const o = (k * ARC_PTS + i) * 3;
            f.arcPos[o] = pos.x + f.arcLocal[o]; f.arcPos[o + 1] = f.arcLocal[o + 1]; f.arcPos[o + 2] = pos.z + f.arcLocal[o + 2];
            f.arcAlpha[k * ARC_PTS + i] = on1 ? 0.7 + 0.3 * this.rnd() : 0;
          }
        }
        (f.arcs.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        (f.arcs.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
      }

      const show = f.amt > 0 && !!pos && on && !surge;
      f.shell.visible = f.glow.visible = show;
      if (!show || !pos) continue;
      const flareK = f.flare * f.flare;
      const s = (0.92 + 0.08 * f.tier) * (1 + 0.3 * flareK);
      f.shell.position.set(pos.x, 0, pos.z);
      f.shell.scale.set(s, s * (0.88 + 0.12 * f.tier), s);
      const sm = f.shell.material as THREE.ShaderMaterial;
      sm.uniforms.uTime.value = this.time + id * 3.7;
      sm.uniforms.uAmt.value = f.amt * (1 + 1.2 * flareK);
      sm.uniforms.uTier.value = f.tier;
      f.glow.position.set(pos.x, 0.03, pos.z);
      f.glow.scale.setScalar((0.75 + 0.15 * f.tier) * (1 + 0.6 * flareK));
      const gm = f.glow.material as THREE.ShaderMaterial;
      gm.uniforms.uAmt.value = f.amt * (0.55 + 0.15 * f.tier) * (1 + flareK);
      gm.uniforms.uTime.value = this.time + id;
      (gm.uniforms.uColor.value as THREE.Color).copy(pal.edge);
    }
  }
}
