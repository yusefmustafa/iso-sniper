import * as THREE from 'three';
import { config } from '../config';
import { grenadeArcHeight } from '../sim/sim';
import type { Arena, GameState, Grenade } from '../sim/types';
import { smokeTexture } from './death';

/**
 * The Grenade Launcher, render only. The sim keeps the grenades (state.grenades); this draws them.
 *
 *   update(): each grenade in the air: the round tumbling along its arc with a short smoke trail,
 *            and its landing marker on the floor for everyone to see: a warning ring the size of
 *            the blast with a disc filling it up as the grenade comes down (full = it goes off),
 *            pulsing quicker near the end. That marker is the tell: if you're inside it, move.
 *   blast(): it lands: a hot flash, a fireball, a shockwave ring out to the blast's edge, a light,
 *            smoke and a scorch mark that fades.
 */

const WARN = 0xff4a2a; // the landing marker: the same hot red-orange for everyone, it means "get out"
const ACID = 0x9aff2a; // the Lab creature's acid (a grenade nobody owns): sick green

interface View { shell: THREE.Group; trail: THREE.Sprite[]; marker: THREE.Group; fill: THREE.Mesh; ring: THREE.Mesh; cross: THREE.Mesh; floorY: number; history: THREE.Vector3[] }
interface Fade { obj: THREE.Object3D; mat: THREE.Material & { opacity: number }; life: number; max: number; grow: [number, number]; peak: number; rise?: number }

export class GrenadeFx {
  private views = new Map<number, View>();
  private fades: Fade[] = [];
  private smoke = smokeTexture();
  private ringGeo = new THREE.RingGeometry(0.93, 1, 56).rotateX(-Math.PI / 2);
  private discGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  private crossGeo = new THREE.RingGeometry(0.12, 0.2, 24).rotateX(-Math.PI / 2);
  private ballGeo = new THREE.SphereGeometry(1, 18, 12);
  private shellBody = new THREE.MeshStandardMaterial({ color: 0x4a5236, roughness: 0.6, metalness: 0.3 });
  private shellBand = new THREE.MeshStandardMaterial({ color: 0xffb02e, roughness: 0.4, metalness: 0.5, emissive: 0xff7a1a, emissiveIntensity: 0.9 });
  private acidBody = new THREE.MeshStandardMaterial({ color: 0x6ad020, roughness: 0.25, metalness: 0, emissive: 0x4aa010, emissiveIntensity: 0.9 });
  private light = new THREE.PointLight(0xffa04a, 0, 11, 2); // always in the scene (adding lights recompiles shaders)
  private lightT = 0;
  private time = 0;

  constructor(private scene: THREE.Scene) {
    scene.add(this.light);
  }

  /** The thrower's colour (set by the scene): a marker is theirs, so it never reads as a red map hazard. */
  colorOf: (owner: number) => number = () => WARN;

  private add(v: Grenade, arena: Arena): View {
    const shell = new THREE.Group();
    const acid = v.owner < 0;
    if (acid) {
      // A dripping glob: a lumpy ball with a couple of smaller blobs trailing it.
      for (const [r, x, y] of [[0.2, 0, 0], [0.12, -0.16, 0.05], [0.08, -0.28, -0.03], [0.1, 0.06, 0.12]] as const) {
        const m = new THREE.Mesh(this.ballGeo, this.acidBody); m.scale.set(r * 1.1, r, r); m.position.set(x, y, 0); m.castShadow = true; shell.add(m);
      }
    } else {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.13, 14).rotateZ(Math.PI / 2), this.shellBody);
      const nose = new THREE.Mesh(this.ballGeo, this.shellBody); nose.scale.setScalar(0.075); nose.position.x = 0.065;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.079, 0.079, 0.03, 14).rotateZ(Math.PI / 2), this.shellBand);
      for (const m of [body, nose, band]) { m.castShadow = true; shell.add(m); }
    }
    this.scene.add(shell);
    const trail = Array.from({ length: 6 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smoke, color: acid ? 0x8ad84a : 0xb9bcc4, transparent: true, opacity: 0, depthWrite: false }));
      this.scene.add(s);
      return s;
    });
    // The landing marker, on the floor (or on top of the cover it will land on).
    let floorY = 0.035;
    for (const b of arena.boxes) if (Math.abs(v.tx - b.x) <= b.w / 2 && Math.abs(v.tz - b.z) <= b.d / 2) floorY = Math.max(floorY, b.h + 0.035);
    const marker = new THREE.Group();
    marker.position.set(v.tx, floorY, v.tz);
    const mat = (o: number) => new THREE.MeshBasicMaterial({ color: acid ? ACID : this.colorOf(v.owner), transparent: true, opacity: o, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(this.ringGeo, mat(0.95));
    const fill = new THREE.Mesh(this.discGeo, mat(0.28));
    const back = new THREE.Mesh(this.discGeo, mat(0.1));
    const cross = new THREE.Mesh(this.crossGeo, mat(0.9));
    for (const m of [back, fill, ring, cross]) { m.renderOrder = 2; marker.add(m); }
    ring.scale.setScalar(config.grenadeRadius);
    back.scale.setScalar(config.grenadeRadius);
    cross.scale.setScalar(1.2);
    this.scene.add(marker);
    const view: View = { shell, trail, marker, fill, ring, cross, floorY, history: [] };
    this.views.set(v.id, view);
    return view;
  }

  private remove(id: number) {
    const v = this.views.get(id);
    if (!v) return;
    this.scene.remove(v.shell, v.marker, ...v.trail);
    for (const s of v.trail) s.material.dispose();
    for (const m of v.marker.children) ((m as THREE.Mesh).material as THREE.Material).dispose();
    this.views.delete(id);
  }

  /** Draw every grenade in the air at `alpha` of the way to the next tick, and play out the blasts. */
  update(state: GameState, alpha: number, dt: number) {
    this.time += dt;
    const live = new Set<number>();
    for (const g of state.grenades) {
      live.add(g.id);
      const v = this.views.get(g.id) ?? this.add(g, state.arena);
      // 0 at the muzzle, 1 landing. ticks drops by one each tick; alpha moves us between them.
      const u = Math.min(1, Math.max(0, (g.total - g.ticks + alpha) / g.total));
      const dist = Math.hypot(g.tx - g.ox, g.tz - g.oz);
      const x = g.ox + (g.tx - g.ox) * u, z = g.oz + (g.tz - g.oz) * u;
      const y = Math.max(v.floorY, grenadeArcHeight(u, dist, 1.35));
      v.shell.position.set(x, y, z);
      v.shell.rotation.set(0, -Math.atan2(g.tz - g.oz, g.tx - g.ox), 0);
      v.shell.rotateZ(1.2 - 2.4 * u); // nose up on the way out, down coming in
      v.shell.rotateX(this.time * 14); // and spinning
      v.history.unshift(new THREE.Vector3(x, y, z));
      if (v.history.length > 12) v.history.length = 12;
      v.trail.forEach((s, k) => {
        const h = v.history[Math.min(v.history.length - 1, 1 + k * 2)];
        s.position.copy(h);
        s.scale.setScalar(0.16 + k * 0.05);
        s.material.opacity = 0.38 * (1 - k / v.trail.length) * Math.min(1, u * 8);
      });
      // The marker: the disc fills the ring as it comes down, and the ring beats faster near the end.
      const beat = 0.5 + 0.5 * Math.sin(this.time * (8 + 22 * u));
      v.fill.scale.setScalar(Math.max(0.01, config.grenadeRadius * u));
      (v.fill.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.2 * u;
      (v.ring.material as THREE.MeshBasicMaterial).opacity = 0.65 + 0.35 * beat;
      v.ring.scale.setScalar(config.grenadeRadius * (1 + 0.04 * beat));
      v.marker.visible = true;
    }
    for (const id of [...this.views.keys()]) if (!live.has(id)) this.remove(id);

    this.lightT = Math.max(0, this.lightT - dt);
    this.light.intensity = 140 * (this.lightT / 0.3) ** 2;
    this.fades = this.fades.filter((f) => {
      f.life -= dt;
      const t = Math.max(0, f.life / f.max); // 1 -> 0
      const k = 1 - t;
      f.obj.scale.setScalar(f.grow[0] + (f.grow[1] - f.grow[0]) * (1 - (1 - k) * (1 - k)));
      if (f.rise) f.obj.position.y += f.rise * dt;
      f.mat.opacity = f.peak * (f.max > 1 ? Math.min(1, k * 8) * t : t * t);
      if (f.life <= 0) { this.scene.remove(f.obj); f.mat.dispose(); return false; }
      return true;
    });
  }

  private fade(obj: THREE.Object3D, mat: THREE.Material & { opacity: number }, life: number, grow: [number, number], peak: number, rise = 0) {
    this.scene.add(obj);
    this.fades.push({ obj, mat, life, max: life, grow, peak, rise });
  }

  /** A grenade went off at (x, z) (on top of the cover there, if it came down on some). */
  blast(x: number, z: number, arena: Arena, acid = false) {
    let y = 0;
    for (const b of arena.boxes) if (Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - b.z) <= b.d / 2) y = Math.max(y, b.h);
    const R = config.grenadeRadius;
    const basic = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    // Hot flash and fireball.
    const flash = new THREE.Mesh(this.ballGeo, basic(acid ? 0xe8ffb0 : 0xfff1c8, 1));
    flash.position.set(x, y + 0.5, z);
    this.fade(flash, flash.material, 0.14, [0.3, R * 0.55], 0.85);
    const ball = new THREE.Mesh(this.ballGeo, basic(acid ? 0x5ad010 : 0xff5a14, 0.8));
    ball.position.set(x, y + 0.6, z);
    this.fade(ball, ball.material, 0.38, [0.4, R * 0.62], 0.75);
    // Shockwave along the floor to the edge of the blast.
    const wave = new THREE.Mesh(this.ringGeo, basic(acid ? 0xb8ff5a : 0xffd08a, 0.9));
    wave.position.set(x, y + 0.05, z);
    this.fade(wave, wave.material, 0.3, [0.3, R * 1.05], 0.9);
    // Smoke: dark, a bit heavier than a death's, drifting up.
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.smoke, color: acid ? (i < 4 ? 0x4a7a20 : 0x9ad860) : i < 4 ? 0x3c3d40 : 0x77797e, transparent: true, opacity: 0, depthWrite: false }));
      const a = (i / 8) * Math.PI * 2;
      s.position.set(x + Math.cos(a) * R * 0.35, y + 0.4 + Math.random() * 0.5, z + Math.sin(a) * R * 0.35);
      this.fade(s, s.material, 1.6 + Math.random() * 0.8, [0.6, 1.8 + Math.random() * 0.6], 0.55, 0.5 + Math.random() * 0.4);
    }
    // Scorch on the floor.
    // Scorch on the floor (acid: a bubbling green puddle that eats in and fades).
    const scorch = new THREE.Mesh(this.discGeo, new THREE.MeshBasicMaterial({ map: this.smoke, color: acid ? 0x6aff1a : 0x000000, transparent: true, opacity: 0.7, depthWrite: false, ...(acid ? { blending: THREE.AdditiveBlending, toneMapped: false } : {}) }));
    scorch.position.set(x, y + 0.02, z);
    this.fade(scorch, scorch.material as THREE.MeshBasicMaterial, 5, [R * 0.75, R * 0.8], 0.7);
    this.light.color.setHex(acid ? 0x8aff3a : 0xffa04a);
    this.light.position.set(x, y + 1.2, z);
    this.lightT = 0.3;
  }

  /**
   * One of everything (a grenade and the creature's acid in the air with their landing markers, both blasts), so the
   * shaders compile behind the loading screen (GameRenderer.prewarm). `clear` takes it all away again.
   */
  warm(arena: Arena) {
    for (const owner of [0, -1]) {
      this.add({ id: -1 + owner * 1000, owner, ox: 0, oz: 0, tx: 1, tz: 0, ticks: 10, total: 20 }, arena);
      this.blast(0, 0, arena, owner < 0);
    }
  }

  /** New round: nothing in the air, no leftover smoke. */
  clear() {
    for (const id of [...this.views.keys()]) this.remove(id);
    for (const f of this.fades) { this.scene.remove(f.obj); f.mat.dispose(); }
    this.fades = [];
    this.light.intensity = 0;
  }
}
