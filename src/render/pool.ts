import * as THREE from 'three';
import { config } from '../config';
import { cutDirection, rayToBalls } from '../sim/pool';
import { shotOrigin, traceShot } from '../sim/sim';
import type { GameState, PoolBall } from '../sim/types';

/**
 * Draws Pool Brawl: the felt and pockets over the floor, the balls rolling, and a short guide
 * from whatever ball your laser is on showing where a shot would send it.
 * Like the rest of the renderer it only reads the sim.
 */

const FELT = 0x1d6a48;
const RAIL_LINE = 0x8fd6b0;
const EIGHT_COLOR = 0x151515;
const SINK_TIME = 0.28;

interface BallView {
  mesh: THREE.Mesh;
  key: string; // color + number the texture was drawn with
  sink: number; // seconds into the drop animation (-1 = on the table)
  last: { x: number; z: number };
}

export class PoolFx {
  private table = new THREE.Group();
  private built = false;
  private balls = new Map<number, BallView>();
  private eightRing: THREE.Mesh;
  private guides: THREE.Mesh[] = [];
  private geo = new THREE.SphereGeometry(1, 28, 18);

  constructor(private scene: THREE.Scene, private colors: number[]) {
    this.table.visible = false;
    this.scene.add(this.table);
    this.eightRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    this.eightRing.rotation.x = -Math.PI / 2;
    this.eightRing.visible = false;
    this.scene.add(this.eightRing);
  }

  /** True while a pool table is up (the renderer hides the yard's cover then). */
  get active() { return this.table.visible; }

  private build(state: GameState) {
    const { arena } = state;
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(arena.width, arena.depth), new THREE.MeshStandardMaterial({ color: FELT, roughness: 1 }));
    felt.rotation.x = -Math.PI / 2;
    felt.position.y = 0.004;
    felt.receiveShadow = true;
    this.table.add(felt);
    // The head string and spots, like a real table.
    const lineMat = new THREE.MeshBasicMaterial({ color: RAIL_LINE, transparent: true, opacity: 0.25, depthWrite: false });
    for (const x of [-arena.width / 4, arena.width / 4]) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(0.06, arena.depth), lineMat);
      l.rotation.x = -Math.PI / 2;
      l.position.set(x, 0.006, 0);
      this.table.add(l);
    }
    for (const x of [-arena.width / 4, 0, arena.width / 4]) {
      const spot = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), lineMat);
      spot.rotation.x = -Math.PI / 2;
      spot.position.set(x, 0.007, 0);
      this.table.add(spot);
    }
    // Pockets: a black hole with a pale rim, so they read from anywhere.
    for (const k of arena.pockets ?? []) {
      const hole = new THREE.Mesh(new THREE.CircleGeometry(k.r, 40), new THREE.MeshBasicMaterial({ color: 0x050505 }));
      hole.rotation.x = -Math.PI / 2;
      hole.position.set(k.x, 0.01, k.z);
      this.table.add(hole);
      const rim = new THREE.Mesh(new THREE.RingGeometry(k.r, k.r + 0.14, 40), new THREE.MeshBasicMaterial({ color: 0xd8c9a0, transparent: true, opacity: 0.7, depthWrite: false }));
      rim.rotation.x = -Math.PI / 2;
      rim.position.set(k.x, 0.011, k.z);
      this.table.add(rim);
      // The rim of danger: a faint red halo where a player would fall in.
      const halo = new THREE.Mesh(new THREE.RingGeometry(k.r + 0.14, k.r + 0.7, 40), new THREE.MeshBasicMaterial({ color: 0xff4040, transparent: true, opacity: 0.12, depthWrite: false }));
      halo.rotation.x = -Math.PI / 2;
      halo.position.set(k.x, 0.009, k.z);
      this.table.add(halo);
    }
    this.built = true;
  }

  private ballTexture(color: number, n: number) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    g.fillRect(0, 0, 256, 128);
    // A white band around the middle for the striped half of a duel (9 to 15), like real stripes.
    if (n > 8) { g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, 256, 30); g.fillRect(0, 98, 256, 30); }
    // The number in a white circle, front and back, so the roll shows.
    for (const cx of [64, 192]) {
      g.fillStyle = '#f4f1e8';
      g.beginPath(); g.arc(cx, 64, 22, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#111';
      g.font = 'bold 26px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(n), cx, 66);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private viewFor(b: PoolBall): BallView {
    const color = b.owner < 0 ? EIGHT_COLOR : this.colors[b.owner] ?? 0xffffff;
    const key = `${color}:${b.id}`;
    let v = this.balls.get(b.id);
    if (!v) {
      const mesh = new THREE.Mesh(this.geo, new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.05 }));
      mesh.castShadow = true;
      mesh.scale.setScalar(config.poolBallRadius);
      this.scene.add(mesh);
      v = { mesh, key: '', sink: -1, last: { x: b.x, z: b.z } };
      this.balls.set(b.id, v);
    }
    if (v.key !== key) {
      const m = v.mesh.material as THREE.MeshStandardMaterial;
      m.map?.dispose();
      m.map = this.ballTexture(color, b.id);
      m.needsUpdate = true;
      v.key = key;
    }
    return v;
  }

  /** Draw a frame. `alpha` is how far we are into the next sim tick (balls glide ahead on their velocity). */
  update(state: GameState, alpha: number, dt: number) {
    const pool = state.pool;
    this.table.visible = !!pool;
    if (!pool) {
      for (const v of this.balls.values()) v.mesh.visible = false;
      this.eightRing.visible = false;
      for (const g of this.guides) g.visible = false;
      return;
    }
    if (!this.built) this.build(state);
    const r = config.poolBallRadius;
    const ahead = alpha / config.tickRate;
    const seen = new Set<number>();
    for (const b of pool.balls) {
      seen.add(b.id);
      const v = this.viewFor(b);
      v.mesh.scale.setScalar(r);
      if (b.down) {
        // Drop into the nearest pocket over a moment, then gone.
        if (v.sink < 0) v.sink = 0;
        v.sink += dt;
        const k = nearestPocket(state, v.last.x, v.last.z);
        const t = Math.min(1, v.sink / SINK_TIME);
        v.mesh.visible = t < 1;
        if (k) v.mesh.position.set(v.last.x + (k.x - v.last.x) * t, r - t * r * 2.2, v.last.z + (k.z - v.last.z) * t);
        continue;
      }
      v.sink = -1;
      v.mesh.visible = true;
      const x = b.x + b.vx * ahead, z = b.z + b.vz * ahead;
      // Roll: turn about the axis across the direction of travel, by the distance covered.
      const mx = x - v.last.x, mz = z - v.last.z;
      const d = Math.hypot(mx, mz);
      if (d > 1e-5 && d < 3) {
        const axis = new THREE.Vector3(mz / d, 0, -mx / d);
        v.mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, d / r));
      }
      v.last = { x, z };
      v.mesh.position.set(x, r, z);
    }
    for (const [id, v] of this.balls) if (!seen.has(id)) v.mesh.visible = false;

    // The 8 ball wears the color of whoever is on it (all their balls down).
    const eight = pool.balls.find((b) => b.id === 8);
    const onIt = state.players.filter((p) => pool.sunk[p.id] >= pool.owned[p.id]);
    this.eightRing.visible = !!eight && !eight.down && onIt.length > 0;
    if (eight && this.eightRing.visible) {
      const pulse = (performance.now() / 400) % onIt.length;
      (this.eightRing.material as THREE.MeshBasicMaterial).color.setHex(this.colors[onIt[Math.floor(pulse)].id]);
      this.eightRing.position.set(eight.x + eight.vx * ahead, 0.02, eight.z + eight.vz * ahead);
    }

    // Aim guides: from the ball a laser is on, where the shot would send it.
    let gi = 0;
    for (const p of state.players) {
      if (p.hp <= 0 || !p.ads || state.phase !== 'playing') continue;
      const fx = Math.cos(p.aim), fz = Math.sin(p.aim);
      const o = shotOrigin(p.x, p.z, p.aim);
      const dist = traceShot(state, p.id, o.x, o.z, fx, fz, 0, config).dist;
      const hit = rayToBalls(pool, o.x, o.z, fx, fz, dist + 1e-6, r);
      if (hit.index < 0) continue;
      const b = pool.balls[hit.index];
      const cx = o.x + fx * hit.t, cz = o.z + fz * hit.t;
      const dir = cutDirection(b, cx, cz);
      const g = this.guide(gi++, this.colors[p.id]);
      const len = 3.2;
      g.scale.set(len, 1, 1);
      g.position.set(b.x + dir.x * (r + len / 2), r, b.z + dir.z * (r + len / 2));
      g.rotation.set(0, -Math.atan2(dir.z, dir.x), 0);
      g.visible = true;
    }
    for (; gi < this.guides.length; gi++) this.guides[gi].visible = false;
  }

  private guide(i: number, color: number) {
    let g = this.guides[i];
    if (!g) {
      g = new THREE.Mesh(new THREE.BoxGeometry(1, 0.05, 0.05), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false }));
      this.scene.add(g);
      this.guides[i] = g;
    }
    (g.material as THREE.MeshBasicMaterial).color.setHex(color);
    return g;
  }

  /** Shaders for the balls and guides are compiled before the match like everything else. */
  setWarm(on: boolean) {
    const b = this.viewFor({ id: 99, owner: -1, x: 0, z: 0, vx: 0, vz: 0, by: -1, down: false });
    b.mesh.visible = on;
    const g = this.guide(0, 0xffffff);
    g.visible = on;
    if (!on) { this.scene.remove(b.mesh); this.balls.delete(99); }
  }
}

function nearestPocket(state: GameState, x: number, z: number) {
  let best: { x: number; z: number } | null = null, bd = Infinity;
  for (const k of state.arena.pockets ?? []) {
    const d = (k.x - x) ** 2 + (k.z - z) ** 2;
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}
