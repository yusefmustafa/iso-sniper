import * as THREE from 'three';
import { config } from '../config';
import { rayToWorld } from '../sim/arena';
import { SHOULDER_HEIGHT } from './character';
import type { Arena, GameState, Rocket } from '../sim/types';
import { settings } from '../settings';
import { smokeTexture } from './death';
import { POWERUP_COLORS } from './powerIcons';

/**
 * The Rocket Launcher, render only. The sim keeps the rockets (state.rockets); this draws them.
 *
 *   update(): each rocket in flight: an original rocket (dark motor, olive warhead, a band in the
 *            power-up's color) with a white-hot flame and a smoke trail, plus a warning line on the
 *            floor from the rocket to where it will go off, for everyone (no blast ring: no radius shown).
 *   blast():  it goes off, and it is meant to feel catastrophic (yusef 2026-12-05: "one punch man
 *            punch style"): a white flash, a light pillar shooting up, a red fireball, a dome and a
 *            crisp white ring exactly at the kill radius (so what you see is what kills), a second
 *            shockwave tearing on out past it, speed streaks, dust blown outward along the floor,
 *            debris flung up and out, glowing cracks burnt into the floor, and a big light. The
 *            camera side (shake, zoom punch, screen flash) is in scene.ts and respects Reduce motion.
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
 * The blast's kill dome (exactly the blast radius, unit hemisphere scaled to R): a see-through energy
 * shell with a bright fresnel rim, hex cells and bands scrolling up, a hot band where it meets the floor
 * and a white flash as it snaps out. Additive, both faces, no depth test: it shows over cover.
 */
function blastDomeMaterial(color: number) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uFade: { value: 1 }, uFlash: { value: 1 } },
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
      uniform vec3 uColor; uniform float uTime; uniform float uFade; uniform float uFlash;
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      float hexEdge(vec2 p) {
        p *= vec2(1.0, 1.1547);
        vec2 a = mod(p, vec2(1.0, 1.732)) - vec2(0.5, 0.866);
        vec2 b = mod(p + vec2(0.5, 0.866), vec2(1.0, 1.732)) - vec2(0.5, 0.866);
        vec2 g = dot(a, a) < dot(b, b) ? a : b;
        vec2 q = abs(g);
        float d = max(q.x * 0.866 + q.y * 0.5, q.y);
        return smoothstep(0.40, 0.48, d);
      }
      void main() {
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        float fres = pow(1.0 - abs(dot(n, normalize(vV))), 2.2);
        float h = clamp(vP.y, 0.0, 1.0);
        float ang = atan(vP.z, vP.x);
        vec2 uv = vec2(ang * 3.0, h * 4.0 - uTime * 1.6);
        float hex = hexEdge(uv * 1.6);
        float bands = pow(0.5 + 0.5 * sin((h * 9.0 - uTime * 7.0) * 3.14159), 6.0);
        float base = smoothstep(0.18, 0.0, h);
        float a = 0.12 + 0.85 * fres + 0.45 * hex * (0.35 + fres) + 0.3 * bands + 0.6 * base;
        vec3 col = mix(uColor, vec3(1.0), clamp(fres * 0.3 + base * 0.35 + hex * 0.15 + uFlash, 0.0, 1.0));
        gl_FragColor = vec4(col * a * uFade * (gl_FrontFacing ? 1.0 : 0.45), 1.0);
      }`,
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
  }) as THREE.ShaderMaterial & { opacity: number };
}

let crackTex: THREE.CanvasTexture | null = null;
/** Jagged cracks running out from the middle (white on transparent), for the burnt floor. */
function cracks(): THREE.CanvasTexture {
  if (crackTex) return crackTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#ffffff'; g.lineCap = 'round'; g.lineJoin = 'round';
  // A crater-ish blot in the middle.
  const blot = g.createRadialGradient(128, 128, 0, 128, 128, 46);
  blot.addColorStop(0, 'rgba(255,255,255,0.95)'); blot.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = blot; g.beginPath(); g.arc(128, 128, 46, 0, Math.PI * 2); g.fill();
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const branch = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    let px = x, py = y;
    const steps = 6;
    g.lineWidth = w;
    g.beginPath(); g.moveTo(px, py);
    for (let i = 0; i < steps; i++) {
      a += (rnd() - 0.5) * 0.7;
      px += Math.cos(a) * len / steps; py += Math.sin(a) * len / steps;
      g.lineTo(px, py);
      if (depth > 0 && rnd() < 0.28) { g.stroke(); branch(px, py, a + (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.5), len * 0.45, w * 0.6, depth - 1); g.lineWidth = w; g.beginPath(); g.moveTo(px, py); }
    }
    g.stroke();
  };
  for (let i = 0; i < 11; i++) branch(128, 128, (i / 11) * Math.PI * 2 + rnd() * 0.4, 70 + rnd() * 50, 4.5, 2);
  crackTex = new THREE.CanvasTexture(c);
  crackTex.colorSpace = THREE.SRGBColorSpace;
  return crackTex;
}

export class RocketFx {
  private views = new Map<number, View>();
  private fx: Fx[] = [];
  private smoke = smokeTexture();
  private ballGeo = new THREE.SphereGeometry(1, 20, 14);
  private domeGeo = new THREE.SphereGeometry(1, 48, 18, 0, Math.PI * 2, 0, Math.PI / 2);
  private ringGeo = new THREE.RingGeometry(0.95, 1, 72).rotateX(-Math.PI / 2);
  private thinRingGeo = new THREE.RingGeometry(0.985, 1, 72).rotateX(-Math.PI / 2);
  private planeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private streakGeo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0).rotateX(-Math.PI / 2); // grows out from its base
  private pillarGeo = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true).translate(0, 0.5, 0);
  private chunkGeo = new THREE.BoxGeometry(1, 1, 1);
  private motor = new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.5, metalness: 0.6 });
  private olive = new THREE.MeshStandardMaterial({ color: 0x4a5236, roughness: 0.6, metalness: 0.2 });
  private band = new THREE.MeshStandardMaterial({ color: ROSE, roughness: 0.4, metalness: 0.3, emissive: ROSE, emissiveIntensity: 0.9 });
  private chunkMat = new THREE.MeshStandardMaterial({ color: 0x3a3b40, roughness: 0.9, metalness: 0.05 });
  private light = new THREE.PointLight(0xffd0d8, 0, 22, 1.6); // always in the scene (adding lights recompiles shaders)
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
    // 1. The instant: a white-hot flash ball and a light pillar shooting up into the sky.
    const flash = new THREE.Mesh(this.ballGeo, this.basic(0xffffff, 1));
    flash.position.set(x, y + 0.6, z);
    this.grow(flash, flash.material as THREE.MeshBasicMaterial, 0.16, 0.4, R * 0.85, 1);
    const pillar = new THREE.Mesh(this.pillarGeo, this.basic(0xfff0f4, 0.9));
    pillar.position.set(x, y, z);
    this.push({ obj: pillar, mats: [pillar.material as THREE.MeshBasicMaterial], life: 0.4, max: 0.4, peak: 0.9, tick: (f, k) => {
      const w = 0.9 * (1 - k) ** 2 + 0.05;
      pillar.scale.set(w, 18 * Math.min(1, k * 6), w);
      (f.mats[0]).opacity = 0.9 * (1 - k);
    } });
    // 2. The fireball: red over a white core, swelling then gone.
    const ball = new THREE.Mesh(this.ballGeo, this.basic(0xff2a48, 0.85));
    ball.position.set(x, y + 0.7, z);
    this.grow(ball, ball.material as THREE.MeshBasicMaterial, 0.55, 0.5, R * 0.7, 0.85, 0.2);
    const core = new THREE.Mesh(this.ballGeo, this.basic(0xfff2d8, 1));
    core.position.set(x, y + 0.7, z);
    this.grow(core, core.material as THREE.MeshBasicMaterial, 0.3, 0.3, R * 0.42, 1, 0.3);
    // 3. The kill radius, honest (yusef 2026-12-06: "like a dome... a cool shader... even if you're behind
    // something, if you're in the 3D dome, you get it"): an energy dome of exactly R that snaps out, holds
    // and fades, drawn over cover (no depth test) so the whole kill volume reads.
    const domeMat = blastDomeMaterial(ROSE);
    const dome = new THREE.Mesh(this.domeGeo, domeMat);
    dome.position.set(x, y, z); dome.renderOrder = 4; dome.frustumCulled = false;
    const domeLife = 1.4;
    this.push({ obj: dome, mats: [domeMat], life: domeLife, max: domeLife, peak: 1, tick: (_f, k, dt) => {
      const t = k * domeLife;
      const grow = Math.min(1, t / 0.11);
      dome.scale.setScalar(R * (1 - (1 - grow) ** 3) || 0.01);
      domeMat.uniforms.uTime.value += dt;
      domeMat.uniforms.uFade.value = t < 0.85 ? 1 : Math.max(0, 1 - (t - 0.85) / (domeLife - 0.85));
      domeMat.uniforms.uFlash.value = Math.max(0, 1 - t / 0.12);
      domeMat.opacity = domeMat.uniforms.uFade.value;
    } });
    const edge = new THREE.Mesh(this.ringGeo, this.basic(0xffffff, 1));
    edge.position.set(x, y + 0.06, z); edge.renderOrder = 3;
    this.push({ obj: edge, mats: [edge.material as THREE.MeshBasicMaterial], life: 0.6, max: 0.6, peak: 1, tick: (f, k) => {
      edge.scale.setScalar(R * Math.min(1, 0.2 + k * 8));
      f.mats[0].opacity = k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55;
    } });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), this.basic(ROSE, 0.4));
    disc.position.set(x, y + 0.05, z);
    this.grow(disc, disc.material as THREE.MeshBasicMaterial, 0.4, R * 0.3, R, 0.4, 0.2);
    // 4. The shockwave tearing on out past it (spectacle, not damage: faint, and it keeps going).
    for (const [life, to, peak] of [[0.5, R * 2.8, 0.55], [0.75, R * 4.2, 0.25]] as const) {
      const w = new THREE.Mesh(this.ringGeo, this.basic(0xffe8ee, peak));
      w.position.set(x, y + 0.07, z);
      this.grow(w, w.material as THREE.MeshBasicMaterial, life, R * 0.6, to, peak);
    }
    // 5. Speed streaks: white rays shooting out along the floor.
    const nStreak = lite ? 10 : 18;
    for (let i = 0; i < nStreak; i++) {
      const a = (i / nStreak) * Math.PI * 2 + Math.random() * 0.3;
      const s = new THREE.Mesh(this.streakGeo, this.basic(i % 3 ? 0xffffff : ROSE, 0.9));
      s.position.set(x + Math.cos(a) * R * 0.3, y + 0.1 + Math.random() * 0.3, z + Math.sin(a) * R * 0.3);
      s.rotation.y = -a;
      const len = R * (1.4 + Math.random() * 1.4), wide = 0.06 + Math.random() * 0.1;
      this.push({ obj: s, mats: [s.material as THREE.MeshBasicMaterial], life: 0.32, max: 0.32, peak: 0.9, tick: (f, k) => {
        s.scale.set(len * (1 - (1 - k) ** 3), 1, wide * (1 - k));
        s.position.x += Math.cos(a) * 0.12; s.position.z += Math.sin(a) * 0.12;
        f.mats[0].opacity = 0.9 * (1 - k);
      } });
    }
    // 6. Dust blown outward along the floor, rolling and spreading.
    const nDust = lite ? 9 : 16;
    for (let i = 0; i < nDust; i++) {
      const a = (i / nDust) * Math.PI * 2 + Math.random() * 0.4;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smoke, color: i % 2 ? 0x6e6a66 : 0x9a948c, transparent: true, opacity: 0, depthWrite: false }));
      s.position.set(x + Math.cos(a) * R * 0.25, y + 0.35, z + Math.sin(a) * R * 0.25);
      const out = R * (1.4 + Math.random() * 1.2), life = 1.6 + Math.random() * 1;
      const sx = s.position.x, sz = s.position.z;
      this.push({ obj: s, mats: [s.material], life, max: life, peak: 0.6, tick: (f, k) => {
        const e = 1 - (1 - Math.min(1, k * 2.2)) ** 3; // shoots out, then hangs
        s.position.set(sx + Math.cos(a) * out * e, y + 0.35 + 0.8 * k, sz + Math.sin(a) * out * e);
        s.scale.setScalar(1.2 + 2.6 * Math.sqrt(k));
        f.mats[0].opacity = 0.6 * Math.min(1, k * 10) * (1 - k);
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
    // 8. Cracks burnt into the floor: glowing hot first, then dark scars that fade over a few seconds.
    const glow = new THREE.Mesh(this.planeGeo, new THREE.MeshBasicMaterial({ map: cracks(), color: 0xff6a8a, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    glow.position.set(x, y + 0.03, z); glow.scale.set(R * 2.3, 1, R * 2.3); glow.rotation.y = Math.random() * Math.PI;
    this.push({ obj: glow, mats: [glow.material as THREE.MeshBasicMaterial], life: 1.2, max: 1.2, peak: 1 });
    const scar = new THREE.Mesh(this.planeGeo, new THREE.MeshBasicMaterial({ map: cracks(), color: 0x000000, transparent: true, opacity: 0.85, depthWrite: false }));
    scar.position.set(x, y + 0.025, z); scar.scale.set(R * 2.3, 1, R * 2.3); scar.rotation.y = glow.rotation.y;
    this.push({ obj: scar, mats: [scar.material as THREE.MeshBasicMaterial], life: 7, max: 7, peak: 0.85, tick: (f, k) => { f.mats[0].opacity = 0.85 * Math.min(1, (1 - k) * 3); } });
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
