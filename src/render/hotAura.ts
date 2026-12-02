import * as THREE from 'three';
import { config } from '../config';
import { hotTier } from '../sim/hot';
import type { GameState } from '../sim/types';
import { settings } from '../settings';

/**
 * Hot streak flames (yusef, 2026-12-02: "a flaming animation around their body, almost super
 * saiyan like"). Look only: it reads the sim's streak tier. Three layers per hot player:
 *  - flame particles licking up the whole body, in world space so they stream behind you as you run,
 *  - a flickering energy shell (vertical tongues of fire scrolling up a cone hugging the body),
 *  - a warm glow on the floor.
 * Each tier is bigger, faster and brighter, and reaching one flares up in a burst.
 */
const MAX_PARTS = 160;
const SHELL_H = 2.1;

interface Flame {
  pts: THREE.Points;
  pos: Float32Array; // xyz per particle
  vel: Float32Array;
  age: Float32Array; // 0..1 (1 = dead)
  life: Float32Array; // seconds
  size: Float32Array;
  seed: Float32Array;
  next: number;
  carry: number; // particles owed to the spawner
  shell: THREE.Mesh;
  glow: THREE.Mesh;
  amt: number; // 0..1 eased intensity
  tier: number; // tier being drawn (holds through the fade-out)
  flare: number; // burst on reaching a tier, 1 -> 0
}

const PART_VERT = /* glsl */ `
  attribute float aAge; attribute float aSize; attribute float aSeed;
  uniform float uScale;
  varying float vAge; varying float vSeed;
  void main() {
    vAge = aAge; vSeed = aSeed;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    // Grows quickly from a spark, then shrinks to nothing as it burns out.
    float g = smoothstep(0.0, 0.15, aAge) * (1.0 - aAge * 0.75);
    gl_PointSize = aAge >= 1.0 ? 0.0 : aSize * g * uScale;
  }`;
const PART_FRAG = /* glsl */ `
  uniform float uHeat;
  varying float vAge; varying float vSeed;
  void main() {
    // A tongue of flame: round at the bottom, drawn to a point at the top.
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    c.y = -c.y;
    float w = mix(1.0, 0.25, clamp(c.y * 0.5 + 0.5, 0.0, 1.0));
    float d = length(vec2(c.x / w, c.y));
    float a = smoothstep(1.0, 0.2, d);
    if (a <= 0.01) discard;
    // White-hot when it leaves the body, to yellow, orange, then a deep red as it dies.
    vec3 white = vec3(1.0, 0.96, 0.82), yellow = vec3(1.0, 0.78, 0.25), orange = vec3(1.0, 0.38, 0.06), red = vec3(0.85, 0.06, 0.03);
    float t = vAge + (1.0 - uHeat) * 0.15;
    vec3 col = t < 0.18 ? mix(white, yellow, t / 0.18) : t < 0.45 ? mix(yellow, orange, (t - 0.18) / 0.27) : mix(orange, red, clamp((t - 0.45) / 0.45, 0.0, 1.0));
    float fade = 1.0 - smoothstep(0.55, 1.0, vAge);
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
  uniform float uTime; uniform float uAmt; uniform float uTier;
  varying vec2 vUv; varying vec3 vN; varying vec3 vView;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float a = hash(i.x + i.y * 57.0), b = hash(i.x + 1.0 + i.y * 57.0), c = hash(i.x + (i.y + 1.0) * 57.0), d = hash(i.x + 1.0 + (i.y + 1.0) * 57.0);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  void main() {
    // Tongues of fire racing up around the body: noise stretched tall and scrolling up fast. Each
    // tongue burns out at its own height, so the top edge is spiky and never still.
    float h = vUv.y;
    float x = vUv.x * 10.0;
    float speed = 1.8 + 0.5 * uTier;
    float n = noise(vec2(x, h * 2.2 - uTime * speed)) * 0.6 + noise(vec2(x * 2.7 + 3.1, h * 5.0 - uTime * speed * 1.9)) * 0.4;
    float flame = n - h * (1.05 - 0.12 * uTier) + 0.12;
    float a = smoothstep(0.0, 0.22, flame);
    // Seen edge-on the shell is thicker, so the rim burns brightest and the body shows through the middle.
    float rim = 1.0 - abs(dot(normalize(vN), normalize(vView)));
    a *= 0.08 + 0.92 * pow(rim, 2.2);
    a *= smoothstep(0.0, 0.1, h); // fades in at the feet
    vec3 col = mix(vec3(0.85, 0.08, 0.02), vec3(1.0, 0.55, 0.12), clamp(flame * 2.5, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.93, 0.75), smoothstep(0.35, 0.6, flame) * 0.8);
    gl_FragColor = vec4(col * a * uAmt * (0.8 + 0.1 * uTier), 1.0);
  }`;

const GLOW_FRAG = /* glsl */ `
  uniform float uAmt; uniform float uTime;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float flick = 0.85 + 0.15 * sin(uTime * 23.0) * sin(uTime * 7.0 + 1.3);
    float a = smoothstep(1.0, 0.0, d) * uAmt * flick;
    gl_FragColor = vec4(vec3(1.0, 0.35, 0.08) * a * a * 0.9, 1.0);
  }`;
const GLOW_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export class HotAuraFx {
  private flames: Flame[] = [];
  private partMat: THREE.ShaderMaterial;
  // The aura's outline: hugging the legs, widest round the chest, drawn to a point over the head.
  private shellGeo = new THREE.LatheGeometry(
    [[0.42, 0], [0.5, 0.35], [0.56, 0.9], [0.5, 1.4], [0.34, 1.8], [0.08, SHELL_H]].map(([r, y]) => new THREE.Vector2(r, y)), 28);
  private glowGeo = new THREE.PlaneGeometry(2.6, 2.6);
  private time = 0;
  private rand = 1;

  constructor(private scene: THREE.Scene) {
    this.partMat = new THREE.ShaderMaterial({
      vertexShader: PART_VERT, fragmentShader: PART_FRAG,
      uniforms: { uScale: { value: 40 }, uHeat: { value: 1 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
  }

  private rnd() {
    this.rand = (this.rand * 16807) % 2147483647;
    return (this.rand - 1) / 2147483646;
  }

  private build(): Flame {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX_PARTS * 3), age = new Float32Array(MAX_PARTS).fill(1), size = new Float32Array(MAX_PARTS), seed = new Float32Array(MAX_PARTS);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAge', new THREE.BufferAttribute(age, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const pts = new THREE.Points(geo, this.partMat);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    const shell = new THREE.Mesh(this.shellGeo, new THREE.ShaderMaterial({
      vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG,
      uniforms: { uTime: { value: 0 }, uAmt: { value: 0 }, uTier: { value: 1 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    shell.renderOrder = 5;
    const glow = new THREE.Mesh(this.glowGeo, new THREE.ShaderMaterial({
      vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
      uniforms: { uAmt: { value: 0 }, uTime: { value: 0 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glow.rotation.x = -Math.PI / 2;
    glow.renderOrder = 1;
    shell.visible = glow.visible = false;
    this.scene.add(pts, shell, glow);
    return {
      pts, pos, vel: new Float32Array(MAX_PARTS * 3), age, life: new Float32Array(MAX_PARTS).fill(1), size, seed, next: 0, carry: 0,
      shell, glow, amt: 0, tier: 0, flare: 0,
    };
  }

  /** A player reached a new tier: the flames flare up. */
  flareUp(id: number) {
    while (this.flames.length <= id) this.flames.push(this.build());
    this.flames[id].flare = 1;
  }

  /** Remove every flame (a new round). */
  clear() {
    for (const f of this.flames) { f.age.fill(1); f.amt = 0; f.tier = 0; f.flare = 0; }
  }

  private spawn(f: Flame, x: number, z: number, vx: number, vz: number, tier: number, big: number, burst: boolean) {
    const i = f.next; f.next = (f.next + 1) % MAX_PARTS;
    const a = this.rnd() * Math.PI * 2;
    const r = burst ? 0.2 + 0.25 * this.rnd() : 0.22 + 0.2 * this.rnd();
    // Most flames start low on the body (legs, hips), some at the shoulders and head.
    const y = burst ? 0.1 + 0.6 * this.rnd() : Math.pow(this.rnd(), 1.4) * 1.55;
    f.pos[i * 3] = x + Math.cos(a) * r; f.pos[i * 3 + 1] = y; f.pos[i * 3 + 2] = z + Math.sin(a) * r;
    const up = (1.7 + 1.5 * this.rnd() + 0.45 * tier) * (burst ? 1.5 : 1);
    const out = burst ? 2.4 + 1.6 * this.rnd() : 0.15;
    // Rising flames pull in toward the body above the head (the spiky aura shape); a burst blows out.
    const inward = burst ? -out : 0.5;
    f.vel[i * 3] = -Math.cos(a) * inward + vx * 0.7; f.vel[i * 3 + 1] = up; f.vel[i * 3 + 2] = -Math.sin(a) * inward + vz * 0.7; // they mostly keep up with a runner: a short streaming trail
    f.age[i] = 0;
    f.life[i] = (0.32 + 0.22 * this.rnd() + 0.05 * tier) * (burst ? 1.2 : 1);
    f.size[i] = (0.42 + 0.3 * this.rnd() + 0.08 * tier) * big;
    f.seed[i] = this.rnd();
  }

  update(state: GameState, positions: { x: number; z: number }[], hidden: boolean[], camera: THREE.OrthographicCamera, viewH: number, dt: number) {
    this.time += dt;
    const look = settings.hotAura;
    // Points are sized in pixels: the ortho camera's view height in meters to the canvas height.
    this.partMat.uniforms.uScale.value = viewH / Math.max(1e-3, (camera.top - camera.bottom) / camera.zoom);
    const big = look === 'subtle' ? 0.7 : 1;
    while (this.flames.length < state.players.length) this.flames.push(this.build());
    for (let id = 0; id < this.flames.length; id++) {
      const f = this.flames[id];
      const p = state.players[id];
      const tier = p && look !== 'off' && !hidden[id] ? hotTier(p, config) : 0;
      if (tier > 0) f.tier = tier;
      f.amt += ((tier > 0 ? 1 : 0) - f.amt) * Math.min(1, dt * (tier > 0 ? 8 : 5));
      if (f.amt < 0.005) f.amt = 0;
      f.flare = Math.max(0, f.flare - dt / 0.6);
      const pos = positions[id];
      // Emit: more flames each tier, a lot more in a flare.
      if (p && pos && tier > 0) {
        const rate = ([0, 45, 75, 115][tier] ?? 115) * (look === 'subtle' ? 0.5 : 1);
        f.carry += rate * dt;
        if (f.flare > 0.9) { for (let k = 0; k < 40; k++) this.spawn(f, pos.x, pos.z, p.vx, p.vz, tier, big * 1.1, true); f.flare = 0.89; }
        while (f.carry >= 1) { f.carry -= 1; this.spawn(f, pos.x, pos.z, p.vx, p.vz, tier, big, false); }
      } else f.carry = 0;
      // Move the flames: they rise, slow, and drift with a little turbulence.
      let live = 0;
      for (let i = 0; i < MAX_PARTS; i++) {
        if (f.age[i] >= 1) continue;
        live++;
        f.age[i] = Math.min(1, f.age[i] + dt / f.life[i]);
        const k = i * 3;
        const sway = Math.sin(this.time * 9 + f.seed[i] * 40) * 0.6;
        f.vel[k] *= 1 - 1.5 * dt; f.vel[k + 2] *= 1 - 1.5 * dt;
        f.pos[k] += (f.vel[k] + sway * 0.4) * dt;
        f.pos[k + 1] += f.vel[k + 1] * dt;
        f.pos[k + 2] += (f.vel[k + 2] - sway * 0.4) * dt;
      }
      const g = f.pts.geometry;
      (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (g.attributes.aAge as THREE.BufferAttribute).needsUpdate = true;
      (g.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
      f.pts.visible = live > 0;

      const show = f.amt > 0 && !!pos && look !== 'off';
      f.shell.visible = f.glow.visible = show;
      if (!show || !pos) continue;
      const flareK = f.flare * f.flare;
      const s = (look === 'subtle' ? 0.85 : 1) * (0.92 + 0.08 * f.tier) * (1 + 0.25 * flareK);
      f.shell.position.set(pos.x, 0, pos.z);
      f.shell.scale.set(s, s * (0.85 + 0.12 * f.tier), s);
      const sm = f.shell.material as THREE.ShaderMaterial;
      sm.uniforms.uTime.value = this.time + id * 3.7;
      sm.uniforms.uAmt.value = f.amt * (look === 'subtle' ? 0.6 : 1) * (1 + flareK);
      sm.uniforms.uTier.value = f.tier;
      f.glow.position.set(pos.x, 0.03, pos.z);
      f.glow.scale.setScalar((0.75 + 0.15 * f.tier) * (1 + 0.6 * flareK));
      const gm = f.glow.material as THREE.ShaderMaterial;
      gm.uniforms.uAmt.value = f.amt * (0.55 + 0.15 * f.tier) * (1 + flareK);
      gm.uniforms.uTime.value = this.time + id;
    }
  }
}
