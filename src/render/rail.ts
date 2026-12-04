import * as THREE from 'three';
import { config } from '../config';
import type { Arena, GameState } from '../sim/types';
import { SHOULDER_HEIGHT } from './character';
import { blocksShots } from '../sim/arena';

/**
 * The Rail Gun power-up as an energy blast: a huge beam that slams out to the far wall,
 * straight through cover, and collapses into a burning line that stays lethal for
 * config.railTrailTime (sim state `rails`). Render only.
 *
 *   blast(): the moment of firing. A fat gold and white column that swells and thins out, flashes
 *            at the muzzle and the far end, shockwave rings, a screen flash.
 *   throughCover(): every structure the beam passes through lights up: the block glows molten,
 *            burn holes open where the beam goes in and out, and the beam shows through the
 *            block in white-hot orange (drawn over it, like an x-ray).
 *   update(): one view per live trail in the sim: a crackling beam at gun height, a glowing strip
 *            on the floor as wide as what it kills, and its parts inside cover still showing
 *            through. It fades out with the trail's life.
 */

const Y = SHOULDER_HEIGHT;
const GLOW = 0xffc93a; // the power-up's gold
const HOT = 0xfff6dc;
const MOLTEN = 0xff7a1a; // where it burns through cover

/** The parts [t0, t1] (meters from a) of the segment a -> b that are inside a box of the arena. */
export function coverSpans(arena: Arena, ax: number, az: number, bx: number, bz: number): [number, number][] {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 1e-6) return [];
  const dx = (bx - ax) / len, dz = (bz - az) / len;
  const out: [number, number][] = [];
  for (const b of arena.boxes) {
    if (!blocksShots(b)) continue;
    let t0 = 0, t1 = len;
    for (const [o, d, lo, hi] of [[ax, dx, b.x - b.w / 2, b.x + b.w / 2], [az, dz, b.z - b.d / 2, b.z + b.d / 2]]) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { t0 = 1; t1 = 0; } continue; }
      const u = (lo - o) / d, v = (hi - o) / d;
      t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
    }
    if (t1 > t0 + 0.02) out.push([t0, t1]);
  }
  return out.sort((p, q) => p[0] - q[0]);
}

interface TrailView { group: THREE.Group; glow: THREE.Mesh; core: THREE.Mesh; floor: THREE.Mesh; edgeA: THREE.Mesh; edgeB: THREE.Mesh; xray: THREE.Mesh[]; spans: [number, number][] | null }
interface Fade { mesh: THREE.Object3D; mat: THREE.MeshBasicMaterial; life: number; max: number; peak: number; from: number; to: number; axis: 'r' | 'all' | 'none' }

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
      el.style.cssText = 'position:fixed;inset:0;pointer-events:none;background:radial-gradient(circle,rgba(255,248,225,0.9),rgba(255,200,80,0.35) 70%);opacity:0;z-index:2';
      overlayParent.appendChild(el);
      this.flashEl = el;
    }
  }

  private mat(color: number, opacity: number, xray = false) {
    return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: !xray, side: THREE.DoubleSide, toneMapped: false });
  }
  private box = new THREE.BoxGeometry(1, 1, 1);
  private disc = new THREE.CircleGeometry(1, 28).rotateY(Math.PI / 2); // faces along +X

  /**
   * The beam a -> b passed through cover: each block it crossed lights up molten, burn holes open
   * on the faces it went in and out of, and the beam inside shows through the block. Returns the
   * entry and exit points (for sparks).
   */
  throughCover(ax: number, az: number, bx: number, bz: number, arena: Arena): { x: number; z: number }[] {
    const len = Math.hypot(bx - ax, bz - az);
    const pts: { x: number; z: number }[] = [];
    if (len < 1e-6) return pts;
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const yaw = -Math.atan2(dz, dx);
    for (const [t0, t1] of coverSpans(arena, ax, az, bx, bz)) {
      const x0 = ax + dx * t0, z0 = az + dz * t0, x1 = ax + dx * t1, z1 = az + dz * t1;
      // The beam through the block, drawn over it: white-hot core in a molten glow.
      for (const [color, r0, r1, life, peak] of [[MOLTEN, 0.6, 0.3, 0.7, 0.75], [HOT, 0.2, 0.08, 0.6, 1]] as const) {
        const m = new THREE.Mesh(this.rod, this.mat(color, peak, true));
        m.renderOrder = 6;
        this.place(m, x0, z0, x1, z1, Y, r0);
        this.fade(m, life, peak, r0, r1, 'r');
      }
      // The block itself glows as the energy goes through it.
      const b = arena.boxes.find((q) => blocksShots(q) && Math.abs(q.x - (x0 + x1) / 2) <= q.w / 2 + 0.01 && Math.abs(q.z - (z0 + z1) / 2) <= q.d / 2 + 0.01);
      if (b) {
        const g = new THREE.Mesh(this.box, this.mat(MOLTEN, 0.45));
        g.position.set(b.x, b.h / 2, b.z);
        g.scale.set(b.w + 0.04, b.h + 0.04, b.d + 0.04);
        this.scene.add(g);
        this.fades.push({ mesh: g, mat: g.material as THREE.MeshBasicMaterial, life: 0.55, max: 0.55, peak: 0.45, from: 1, to: 1, axis: 'none' });
      }
      // Burn holes where it went in and out, facing along the beam.
      for (const [x, z] of [[x0, z0], [x1, z1]]) {
        for (const [color, r, life, peak] of [[MOLTEN, 0.75, 0.9, 0.9], [HOT, 0.35, 0.6, 1]] as const) {
          const h = new THREE.Mesh(this.disc, this.mat(color, peak));
          h.position.set(x, Y, z);
          h.rotation.set(0, yaw, 0);
          this.scene.add(h);
          this.fades.push({ mesh: h, mat: h.material as THREE.MeshBasicMaterial, life, max: life, peak, from: r, to: r * 0.5, axis: 'all' });
        }
        pts.push({ x, z });
      }
    }
    return pts;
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
    // The column: swells out, then collapses into the trail. Its outer glow peaks exactly at the lethal
    // width (railshotBeamRadius), so anyone the visible blast touches is hit (2026-12-04, yusef).
    const k = config.railshotBeamRadius / 0.95;
    for (const [color, r0, r1, life, peak] of [[GLOW, 0.95, 0.25, 0.38, 0.6], [HOT, 0.42, 0.08, 0.3, 1], [0xffffff, 0.2, 0.04, 0.22, 1]] as const) {
      const m = new THREE.Mesh(this.rod, this.mat(color, peak));
      this.place(m, ax, az, bx, bz, Y, r0 * k);
      this.fade(m, life, peak, r0 * k, r1 * k, 'r');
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
    const beam = Math.max(0.12, config.railshotBeamRadius);
    for (const t of state.rails) {
      live.add(t.id);
      let v = this.views.get(t.id);
      if (!v) { v = this.newView(); this.views.set(t.id, v); }
      const f = Math.max(0, t.life / Math.max(1, t.total)); // 1 fresh .. 0 gone
      const ease = f * f * (3 - 2 * f);
      const crackle = 0.85 + 0.15 * Math.sin(this.time * 70 + t.id * 3) + (Math.random() - 0.5) * 0.2;
      // Never drawn wider than the lethal width: what you see touch you is what kills you.
      const lit = Math.min(1, crackle);
      this.place(v.glow, t.ax, t.az, t.bx, t.bz, Y, beam * (0.5 + 0.5 * ease) * lit);
      this.place(v.core, t.ax, t.az, t.bx, t.bz, Y, 0.06 * (0.4 + 0.6 * ease));
      // The floor strip is the lethal width: touch it with your body and you die.
      this.place(v.floor, t.ax, t.az, t.bx, t.bz, 0.04, beam);
      for (const [e, x, z] of [[v.edgeA, t.ax, t.az], [v.edgeB, t.bx, t.bz]] as const) { e.position.set(x, Y, z); e.scale.setScalar(beam * (0.7 + 0.3 * ease) * lit); }
      (v.glow.material as THREE.MeshBasicMaterial).opacity = 0.65 * ease * crackle;
      (v.core.material as THREE.MeshBasicMaterial).opacity = Math.min(1, 1.2 * ease);
      (v.floor.material as THREE.MeshBasicMaterial).opacity = 0.55 * ease;
      (v.edgeA.material as THREE.MeshBasicMaterial).opacity = (v.edgeB.material as THREE.MeshBasicMaterial).opacity = 0.7 * ease;
      // The parts inside cover keep showing through it while the trail burns.
      if (!v.spans) {
        v.spans = coverSpans(state.arena, t.ax, t.az, t.bx, t.bz);
        for (let i = 0; i < v.spans.length; i++) {
          const m = new THREE.Mesh(this.rod, this.mat(MOLTEN, 0.6, true));
          m.renderOrder = 6;
          v.group.add(m);
          v.xray.push(m);
        }
      }
      const len = Math.hypot(t.bx - t.ax, t.bz - t.az) || 1;
      const ux = (t.bx - t.ax) / len, uz = (t.bz - t.az) / len;
      v.spans.forEach(([t0, t1], i) => {
        const m = v!.xray[i];
        this.place(m, t.ax + ux * t0, t.az + uz * t0, t.ax + ux * t1, t.az + uz * t1, Y, beam * 0.5 * (0.6 + 0.6 * ease) * crackle);
        (m.material as THREE.MeshBasicMaterial).opacity = 0.7 * ease;
      });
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
      else if (fd.axis === 'all') fd.mesh.scale.setScalar(s);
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
    return { group, glow, core, floor, edgeA, edgeB, xray: [], spans: null };
  }

  private disposeView(v: TrailView) {
    this.scene.remove(v.group);
    for (const m of [v.glow, v.core, v.floor, v.edgeA, v.edgeB, ...v.xray]) (m.material as THREE.Material).dispose();
  }

  /** Make every material compile before the match (call around renderer.compile). */
  warm(on: boolean) {
    if (on) {
      this.blast(0, 0, 1, 0, false);
      this.throughCover(-1, 0, 1, 0, { width: 4, depth: 4, boxes: [{ x: 0, z: 0, w: 0.5, d: 0.5, h: 1.6 }], spawns: [], respawns: [] });
    }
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
