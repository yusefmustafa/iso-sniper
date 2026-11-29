import * as THREE from 'three';
import { config } from '../config';
import type { GameState } from '../sim/types';
import { SHOULDER_HEIGHT } from './character';

/**
 * The Rail Shot as an energy blast: a huge beam that slams out to the wall and collapses into a
 * burning line, which stays lethal for config.railTrailTime (sim state `rails`). Render only.
 *
 *   blast(): the moment of firing. A fat white-blue column that swells and thins out, flashes
 *            at the muzzle and the far end, shockwave rings, a screen flash.
 *   update(): one view per live trail in the sim: a crackling beam at gun height plus a glowing
 *            strip on the floor as wide as what it kills. It fades out with the trail's life.
 */

const Y = SHOULDER_HEIGHT;
const GLOW = 0x7cc8ff;
const HOT = 0xe8f6ff;

interface TrailView { group: THREE.Group; glow: THREE.Mesh; core: THREE.Mesh; floor: THREE.Mesh; edgeA: THREE.Mesh; edgeB: THREE.Mesh }
interface Fade { mesh: THREE.Object3D; mat: THREE.MeshBasicMaterial; life: number; max: number; peak: number; from: number; to: number; axis: 'r' | 'all' }

export class RailFx {
  private views = new Map<number, TrailView>();
  private fades: Fade[] = [];
  // Unit cylinder lying along +X from 0 to 1, radius 1.
  private rod = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).rotateZ(-Math.PI / 2).translate(0.5, 0, 0);
  private strip = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0);
  private ball = new THREE.SphereGeometry(1, 20, 14);
  private ring = new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2);
  private flashEl: HTMLDivElement | null = null;
  private flashT = 0;
  private time = 0;

  constructor(private scene: THREE.Scene, overlayParent: HTMLElement | null) {
    if (overlayParent) {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;inset:0;pointer-events:none;background:radial-gradient(circle,rgba(220,240,255,0.9),rgba(140,200,255,0.35) 70%);opacity:0;z-index:2';
      overlayParent.appendChild(el);
      this.flashEl = el;
    }
  }

  private mat(color: number, opacity: number) {
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  }

  private place(m: THREE.Object3D, ax: number, az: number, bx: number, bz: number, y: number, r: number, flat = false) {
    const len = Math.max(0.01, Math.hypot(bx - ax, bz - az));
    m.position.set(ax, y, az);
    m.rotation.set(0, -Math.atan2(bz - az, bx - ax), 0);
    if (flat) m.scale.set(len, 1, r * 2);
    else m.scale.set(len, r, r);
  }

  private fade(mesh: THREE.Mesh, life: number, peak: number, from: number, to: number, axis: Fade['axis']) {
    this.scene.add(mesh);
    this.fades.push({ mesh, mat: mesh.material as THREE.MeshBasicMaterial, life, max: life, peak, from, to, axis });
  }

  /** The blast itself, for one straight leg of the beam (a ricochet calls this per leg). */
  blast(ax: number, az: number, bx: number, bz: number, muzzle: boolean) {
    // The column: swells out fat, then collapses into the trail.
    for (const [color, r0, r1, life, peak] of [[GLOW, 0.95, 0.25, 0.38, 0.6], [HOT, 0.42, 0.08, 0.3, 1], [0xffffff, 0.2, 0.04, 0.22, 1]] as const) {
      const m = new THREE.Mesh(this.rod, this.mat(color, peak));
      this.place(m, ax, az, bx, bz, Y, r0);
      this.fade(m, life, peak, r0, r1, 'r');
    }
    // A flash and a shockwave on the floor at both ends.
    const ends = muzzle ? [[ax, az, 1.3], [bx, bz, 1]] : [[bx, bz, 1]];
    for (const [x, z, k] of ends) {
      const s = new THREE.Mesh(this.ball, this.mat(HOT, 0.85));
      s.position.set(x, Y, z);
      this.fade(s, 0.2, 0.85, 0.35 * k, 0.8 * k, 'all');
      const r = new THREE.Mesh(this.ring, this.mat(GLOW, 0.9));
      r.position.set(x, 0.05, z);
      this.fade(r, 0.42, 0.9, 0.4 * k, 3.2 * k, 'all');
    }
    // Speed rings along the beam, like air punched aside.
    const len = Math.hypot(bx - ax, bz - az);
    const ux = (bx - ax) / (len || 1), uz = (bz - az) / (len || 1);
    for (let d = 1.5; d < len - 0.5; d += 2.2) {
      const r = new THREE.Mesh(this.ring, this.mat(GLOW, 0.5));
      r.position.set(ax + ux * d, Y, az + uz * d);
      r.rotation.set(0, -Math.atan2(uz, ux), Math.PI / 2);
      this.fade(r, 0.3, 0.5, 0.35, 1.1, 'all');
    }
    if (muzzle) this.flashT = 0.16;
  }

  /** Someone ran into a burning trail. */
  burn(x: number, z: number) {
    const s = new THREE.Mesh(this.ball, this.mat(HOT, 0.85));
    s.position.set(x, Y * 0.7, z);
    this.fade(s, 0.22, 0.85, 0.3, 0.9, 'all');
    const r = new THREE.Mesh(this.ring, this.mat(GLOW, 1));
    r.position.set(x, 0.05, z);
    this.fade(r, 0.4, 1, 0.3, 2.4, 'all');
  }

  update(state: GameState, dt: number) {
    this.time += dt;
    const live = new Set<number>();
    const beam = Math.max(0.12, config.chargedBeamRadius);
    for (const t of state.rails) {
      live.add(t.id);
      let v = this.views.get(t.id);
      if (!v) { v = this.newView(); this.views.set(t.id, v); }
      const f = Math.max(0, t.life / Math.max(1, t.total)); // 1 fresh .. 0 gone
      const ease = f * f * (3 - 2 * f);
      const crackle = 0.85 + 0.15 * Math.sin(this.time * 70 + t.id * 3) + (Math.random() - 0.5) * 0.2;
      this.place(v.glow, t.ax, t.az, t.bx, t.bz, Y, beam * (0.6 + 0.6 * ease) * crackle);
      this.place(v.core, t.ax, t.az, t.bx, t.bz, Y, 0.06 * (0.4 + 0.6 * ease));
      // The floor strip is the lethal width: touch it with your body and you die.
      this.place(v.floor, t.ax, t.az, t.bx, t.bz, 0.04, beam);
      for (const [e, x, z] of [[v.edgeA, t.ax, t.az], [v.edgeB, t.bx, t.bz]] as const) { e.position.set(x, Y, z); e.scale.setScalar(beam * (0.8 + 0.6 * ease) * crackle); }
      (v.glow.material as THREE.MeshBasicMaterial).opacity = 0.65 * ease * crackle;
      (v.core.material as THREE.MeshBasicMaterial).opacity = Math.min(1, 1.2 * ease);
      (v.floor.material as THREE.MeshBasicMaterial).opacity = 0.55 * ease;
      (v.edgeA.material as THREE.MeshBasicMaterial).opacity = (v.edgeB.material as THREE.MeshBasicMaterial).opacity = 0.7 * ease;
    }
    for (const [id, v] of this.views) {
      if (live.has(id)) continue;
      this.views.delete(id);
      this.disposeView(v);
    }
    this.fades = this.fades.filter((fd) => {
      fd.life -= dt;
      const k = Math.max(0, fd.life / fd.max); // 1 .. 0
      const s = fd.to + (fd.from - fd.to) * k;
      if (fd.axis === 'r') fd.mesh.scale.set(fd.mesh.scale.x, s, s);
      else fd.mesh.scale.setScalar(s);
      fd.mat.opacity = fd.peak * Math.sqrt(k);
      if (fd.life <= 0) { this.scene.remove(fd.mesh); fd.mat.dispose(); return false; }
      return true;
    });
    if (this.flashEl) {
      this.flashT = Math.max(0, this.flashT - dt);
      this.flashEl.style.opacity = String(this.flashT > 0 ? (this.flashT / 0.16) * 0.4 : 0);
    }
  }

  private newView(): TrailView {
    const group = new THREE.Group();
    const glow = new THREE.Mesh(this.rod, this.mat(GLOW, 0.6));
    const core = new THREE.Mesh(this.rod, this.mat(HOT, 1));
    const floor = new THREE.Mesh(this.strip, this.mat(GLOW, 0.5));
    const edgeA = new THREE.Mesh(this.ball, this.mat(GLOW, 0.7));
    const edgeB = new THREE.Mesh(this.ball, this.mat(GLOW, 0.7));
    group.add(glow, core, floor, edgeA, edgeB);
    this.scene.add(group);
    return { group, glow, core, floor, edgeA, edgeB };
  }

  private disposeView(v: TrailView) {
    this.scene.remove(v.group);
    for (const m of [v.glow, v.core, v.floor, v.edgeA, v.edgeB]) (m.material as THREE.Material).dispose();
  }

  /** Make every material compile before the match (call around renderer.compile). */
  warm(on: boolean) {
    if (on) this.blast(0, 0, 1, 0, false);
    else this.clear();
  }

  clear() {
    for (const v of this.views.values()) this.disposeView(v);
    this.views.clear();
    for (const fd of this.fades) { this.scene.remove(fd.mesh); fd.mat.dispose(); }
    this.fades = [];
    this.flashT = 0;
    if (this.flashEl) this.flashEl.style.opacity = '0';
  }
}
