import * as THREE from 'three';
import { config } from '../config';
import { hotTier } from '../sim/hot';
import type { GameState, SimEvent } from '../sim/types';
import { LightningField } from './lightning';

/**
 * The world's mood around a hot streak (yusef 2026-12-02): "3 kills, it gets slightly darker... someone
 * is getting stronger. 4 kills, darker, is that Zeus? Rain starts to drizzle. 5 kills, Zeus is summoned.
 * Lightning clouds come in and strike the ground." Driven by the hottest living player, eased so it
 * creeps in. The storm's marks and strikes come from the sim (stormMark / stormStrike); this only
 * draws them. Look only.
 */

const RAIN_MAX = 1400;
const RAIN_BOX = { w: 46, h: 22, d: 46 };
/** Exposure multiplier, rain amount and cloud cover for tiers 0..3. */
const MOOD = [
  { light: 1, rain: 0, cloud: 0 },
  { light: 0.84, rain: 0, cloud: 0.15 },
  { light: 0.68, rain: 0.3, cloud: 0.45 },
  { light: 0.52, rain: 1, cloud: 1 },
];

const CLOUD_VERT = /* glsl */ `
  varying vec2 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const CLOUD_FRAG = /* glsl */ `
  uniform float uTime; uniform float uAmt; uniform float uFlash;
  varying vec2 vW;
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n(p); p *= 2.03; a *= 0.5; } return s; }
  void main() {
    vec2 p = vW * 0.06 + vec2(uTime * 0.05, uTime * 0.02);
    float c = smoothstep(0.38, 0.72, fbm(p));
    // Dark cloud shadows drift over the floor; a strike lights the gaps between them.
    float a = c * 0.5 * uAmt * (1.0 - 0.7 * uFlash);
    gl_FragColor = vec4(0.02, 0.025, 0.05, a);
  }`;

interface Mark { id: number; x: number; z: number; t: number; total: number; ring: THREE.Mesh; fill: THREE.Mesh }
interface Scorch { mesh: THREE.Mesh; life: number }

export class StormFx {
  private level = 0; // eased 0..3
  private flash = 0;
  private time = 0;
  private bolts: LightningField;
  private rain: THREE.LineSegments;
  private rainPos = new Float32Array(RAIN_MAX * 6);
  private rainSeed: Float32Array;
  private cloud: THREE.Mesh;
  private cloudMat: THREE.ShaderMaterial;
  private marks = new Map<number, Mark>();
  private scorches: Scorch[] = [];
  private ringGeo = new THREE.RingGeometry(0.85, 1, 48);
  private fillGeo = new THREE.CircleGeometry(1, 48);
  private scorchGeo = new THREE.CircleGeometry(1, 24);
  private boltColor = new THREE.Color(0xa8c8ff);
  private view = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    this.bolts = new LightningField(scene);
    this.rainSeed = new Float32Array(RAIN_MAX * 3);
    for (let i = 0; i < this.rainSeed.length; i++) this.rainSeed[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaabbd6, transparent: true, opacity: 0, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 6;
    scene.add(this.rain);
    this.cloudMat = new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uAmt: { value: 0 }, uFlash: { value: 0 } },
    });
    this.cloud = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), this.cloudMat);
    this.cloud.rotation.x = -Math.PI / 2;
    this.cloud.position.y = 0.06;
    this.cloud.renderOrder = 2;
    this.cloud.visible = false;
    scene.add(this.cloud);
  }

  /** How much to scale the scene's light this frame (the storm darkens, a strike flashes). */
  get lightScale() {
    const i = Math.min(2, Math.floor(this.level)), f = this.level - i;
    const base = MOOD[i].light + (MOOD[i + 1].light - MOOD[i].light) * f;
    return base + (1.6 - base) * this.flash;
  }

  private mood(key: 'rain' | 'cloud') {
    const i = Math.min(2, Math.floor(this.level)), f = this.level - i;
    return MOOD[i][key] + (MOOD[i + 1][key] - MOOD[i][key]) * f;
  }

  clear() {
    for (const m of this.marks.values()) { this.scene.remove(m.ring, m.fill); (m.ring.material as THREE.Material).dispose(); (m.fill.material as THREE.Material).dispose(); }
    this.marks.clear();
    for (const s of this.scorches) { this.scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); }
    this.scorches.length = 0;
    this.bolts.clear();
    this.flash = 0;
  }

  /** Returns true when a strike landed (the caller shakes the camera and throws sparks). */
  onEvent(e: SimEvent) {
    if (e.type === 'stormMark') {
      const mk = (geo: THREE.BufferGeometry, op: number) => {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xbcd6ff, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending }));
        m.rotation.x = -Math.PI / 2; m.position.set(e.x, 0.05, e.z); m.renderOrder = 3;
        this.scene.add(m);
        return m;
      };
      const t = e.ticks / config.tickRate;
      this.marks.set(e.strike, { id: e.strike, x: e.x, z: e.z, t: 0, total: t, ring: mk(this.ringGeo, 0.8), fill: mk(this.fillGeo, 0.2) });
    } else if (e.type === 'stormStrike') {
      const m = this.marks.get(e.strike);
      if (m) { this.scene.remove(m.ring, m.fill); (m.ring.material as THREE.Material).dispose(); (m.fill.material as THREE.Material).dispose(); this.marks.delete(e.strike); }
      // A bolt from high in the sky, leaning a little, with a couple of thinner ones around it.
      const r = () => this.bolts.rnd() - 0.5;
      this.bolts.strike([e.x + r() * 6, 24, e.z + r() * 6], [e.x, 0.03, e.z], 0.42, 0.42);
      this.bolts.strike([e.x + r() * 8, 20, e.z + r() * 8], [e.x + r() * 1.2, 0.03, e.z + r() * 1.2], 0.2, 0.3);
      this.flash = 1;
      const s = new THREE.Mesh(this.scorchGeo, new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.55, depthWrite: false }));
      s.rotation.x = -Math.PI / 2; s.position.set(e.x, 0.04, e.z); s.scale.setScalar(config.stormRadius * 0.8); s.renderOrder = 2;
      this.scene.add(s);
      this.scorches.push({ mesh: s, life: 4 });
      return true;
    }
    return false;
  }

  update(state: GameState, camera: THREE.Camera, center: THREE.Vector3, dt: number) {
    this.time += dt;
    let top = 0;
    for (const p of state.players) if (p.hp > 0) top = Math.max(top, hotTier(p, config));
    if (state.phase !== 'playing' && state.phase !== 'countdown') top = 0;
    // Creeps in slowly, clears a little faster.
    const rate = top > this.level ? 0.45 : 0.8;
    this.level += Math.sign(top - this.level) * Math.min(Math.abs(top - this.level), rate * dt);
    this.flash = Math.max(0, this.flash - dt * 3.2);

    // Rain: streaks falling in a box around the camera's focus, slanted by the wind.
    const rain = this.mood('rain');
    const n = Math.floor(RAIN_MAX * rain);
    const mat = this.rain.material as THREE.LineBasicMaterial;
    mat.opacity = 0.15 + 0.3 * rain;
    if (n > 0) {
      const fall = 26, len = 0.9, wind = 0.25;
      for (let i = 0; i < n; i++) {
        const sx = this.rainSeed[i * 3], sy = this.rainSeed[i * 3 + 1], sz = this.rainSeed[i * 3 + 2];
        const y = RAIN_BOX.h - (((sy * RAIN_BOX.h) + this.time * fall * (0.85 + 0.3 * sx)) % RAIN_BOX.h);
        const x = center.x + (sx - 0.5) * RAIN_BOX.w + y * wind, z = center.z + (sz - 0.5) * RAIN_BOX.d;
        const o = i * 6;
        this.rainPos[o] = x; this.rainPos[o + 1] = y; this.rainPos[o + 2] = z;
        this.rainPos[o + 3] = x - len * wind; this.rainPos[o + 4] = y - len; this.rainPos[o + 5] = z;
      }
      const at = this.rain.geometry.attributes.position as THREE.BufferAttribute;
      at.clearUpdateRanges(); at.addUpdateRange(0, n * 6); at.needsUpdate = true;
    }
    this.rain.geometry.setDrawRange(0, n * 2);
    this.rain.visible = n > 0;

    // Cloud shadows.
    const cloud = this.mood('cloud');
    this.cloudMat.uniforms.uTime.value = this.time;
    this.cloudMat.uniforms.uAmt.value = cloud;
    this.cloudMat.uniforms.uFlash.value = this.flash;
    this.cloud.position.x = center.x; this.cloud.position.z = center.z;
    this.cloud.visible = cloud > 0.01;

    // Marks charge up: the ring closes in and the fill brightens until the bolt lands.
    for (const m of this.marks.values()) {
      m.t += dt;
      const f = Math.min(1, m.t / Math.max(0.05, m.total));
      const R = config.stormRadius;
      m.ring.scale.setScalar(R * (1.6 - 0.6 * f));
      (m.ring.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.6 * f * (0.7 + 0.3 * Math.sin(this.time * 40));
      m.fill.scale.setScalar(R * f);
      (m.fill.material as THREE.MeshBasicMaterial).opacity = 0.1 + 0.3 * f;
      if (m.t > m.total + 1) { this.scene.remove(m.ring, m.fill); this.marks.delete(m.id); } // a strike we never heard about (rollback)
    }
    for (let i = this.scorches.length - 1; i >= 0; i--) {
      const s = this.scorches[i];
      s.life -= dt;
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.55 * Math.min(1, s.life / 1.5);
      if (s.life <= 0) { this.scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); this.scorches.splice(i, 1); }
    }
    camera.getWorldDirection(this.view);
    this.bolts.update(0, 0, this.view, this.boltColor, 1, dt);
  }
}
