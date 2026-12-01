import * as THREE from 'three';
import { config } from '../config';
import { cuePath, legalTargets, eightCanShoot, eightPockets, eightPower, eightTeam } from '../sim/eightball';
import { shotOrigin } from '../sim/sim';
import type { GameState, EightTable, SimEvent } from '../sim/types';
import { SHOULDER_HEIGHT } from './character';

/**
 * Draws eight mode: the table, the balls (rolling as they move), and the aim guide that shows
 * where the cue ball goes and where the ball it hits will go. Reads state only.
 */

/** Ball centers sit at rifle height, so the laser and tracers visibly strike them. */
export const BALL_Y = SHOULDER_HEIGHT;

/** Classic ball colors by number (1-7 solids, 8 black, 9-15 the same colors as stripes). */
const BALL_COLORS = ['#f4f1e6', '#f2c418', '#1f4fd1', '#d8262c', '#5b2a86', '#f07a1a', '#178a43', '#7a1f1f', '#151515'];
const colorOf = (n: number) => BALL_COLORS[n === 0 ? 0 : n <= 8 ? n : n - 8];

export function ballTexture(n: number): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d')!;
  const stripe = n > 8;
  g.fillStyle = stripe || n === 0 ? '#f4f1e6' : colorOf(n);
  g.fillRect(0, 0, 256, 128);
  if (stripe) { g.fillStyle = colorOf(n); g.fillRect(0, 34, 256, 60); }
  if (n !== 0) {
    // A white disc with the number, on both sides of the ball.
    for (const x of [64, 192]) {
      g.fillStyle = '#f4f1e6';
      g.beginPath(); g.ellipse(x, 64, 20, 22, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#111';
      g.font = 'bold 26px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(n), x, 66);
    }
  } else {
    g.fillStyle = '#c2312f';
    for (const x of [64, 192]) { g.beginPath(); g.arc(x, 64, 6, 0, Math.PI * 2); g.fill(); }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** A CSS color for a ball, for the HUD. */
export const ballCss = colorOf;

interface BallView { mesh: THREE.Mesh; q: THREE.Quaternion; last: THREE.Vector3; drop: number; dropFrom: THREE.Vector3; down: boolean }

export class EightFx {
  private group = new THREE.Group();
  private balls: BallView[] = [];
  private tableKey = '';
  private guide = new THREE.Group();
  private guideCue: THREE.Mesh;
  private guideObj: THREE.Mesh;
  private ghost: THREE.Mesh;
  private targetRing: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    const line = (color: number, opacity: number) => new THREE.Mesh(new THREE.BoxGeometry(1, 0.03, 0.05), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    this.guideCue = line(0xffffff, 0.75);
    this.guideObj = line(0xffffff, 0.55);
    this.ghost = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.31, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
    this.ghost.rotation.x = -Math.PI / 2;
    this.targetRing = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.44, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    this.targetRing.rotation.x = -Math.PI / 2;
    this.guide.add(this.guideCue, this.guideObj, this.ghost, this.targetRing);
    this.guide.visible = false;
    scene.add(this.guide);
  }

  /** Build (or tear down) the table to match the state's arena. */
  private sync(state: GameState) {
    const t = state.arena.table;
    const key = t ? `${t.w}x${t.d}x${t.rail}` : '';
    if (key === this.tableKey) return;
    this.tableKey = key;
    this.group.clear();
    this.balls = [];
    if (!t) return;
    this.buildTable(t);
    const r = config.eightBallRadius;
    const geo = new THREE.SphereGeometry(r, 28, 18);
    for (let n = 0; n < 16; n++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: ballTexture(n), roughness: 0.25, metalness: 0.05 }));
      mesh.castShadow = true;
      this.group.add(mesh);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      this.balls.push({ mesh, q, last: new THREE.Vector3(), drop: 0, dropFrom: new THREE.Vector3(), down: false });
    }
  }

  private buildTable(t: EightTable) {
    const top = BALL_Y - config.eightBallRadius; // the felt
    const add = (m: THREE.Mesh) => { m.castShadow = true; m.receiveShadow = true; this.group.add(m); return m; };
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a3420, roughness: 0.6 });
    const darkWood = new THREE.MeshStandardMaterial({ color: 0x3b2114, roughness: 0.7 });
    const cushion = new THREE.MeshStandardMaterial({ color: 0x0f6a3c, roughness: 0.9 });
    const W = t.w + 2 * t.rail, D = t.d + 2 * t.rail;
    // Body under the felt, and a pedestal and legs to the floor.
    const body = add(new THREE.Mesh(new THREE.BoxGeometry(W, 0.4, D), darkWood));
    body.position.set(0, top - 0.23, 0); // its top sits just under the felt (no z-fighting)
    const base = add(new THREE.Mesh(new THREE.BoxGeometry(W - 3, top - 0.4, D - 3), darkWood));
    base.position.set(0, (top - 0.4) / 2, 0);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const leg = add(new THREE.Mesh(new THREE.BoxGeometry(0.7, top - 0.4, 0.7), wood));
      leg.position.set(x * (W / 2 - 0.6), (top - 0.4) / 2, z * (D / 2 - 0.6));
    }
    // Felt with a faint head string and foot spot.
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(256, 128, 30, 256, 128, 300);
    grad.addColorStop(0, '#1f9a5a'); grad.addColorStop(1, '#147545');
    g.fillStyle = grad; g.fillRect(0, 0, 512, 256);
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (const x of [128, 384]) { g.beginPath(); g.arc(x, 128, 4, 0, Math.PI * 2); g.fill(); }
    const feltTex = new THREE.CanvasTexture(c);
    feltTex.colorSpace = THREE.SRGBColorSpace;
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(t.w, t.d), new THREE.MeshStandardMaterial({ map: feltTex, roughness: 1 }));
    felt.rotation.x = -Math.PI / 2;
    felt.position.y = top;
    felt.receiveShadow = true;
    this.group.add(felt);
    // Rails: wooden tops with green cushions inside, broken at the pockets.
    const pockets = eightPockets(t);
    const railH = 0.22;
    const seg = (x0: number, x1: number, z0: number, z1: number) => {
      const w = x1 - x0, d = z1 - z0;
      if (w <= 0.05 || d <= 0.05) return;
      const m = add(new THREE.Mesh(new THREE.BoxGeometry(w, railH, d), wood));
      m.position.set((x0 + x1) / 2, top + railH / 2 - 0.02, (z0 + z1) / 2);
    };
    const cush = (x0: number, x1: number, z0: number, z1: number) => {
      const w = x1 - x0, d = z1 - z0;
      if (w <= 0.05 || d <= 0.05) return;
      const m = add(new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), cushion));
      m.position.set((x0 + x1) / 2, top + 0.06, (z0 + z1) / 2);
    };
    const hx = t.w / 2, hz = t.d / 2, rr = t.rail, cg = 0.62, sg = 0.5; // gaps at corner and side pockets
    for (const s of [-1, 1]) {
      // Long rails (along X), split at the side pocket.
      seg(-hx - rr, hx + rr, s < 0 ? -hz - rr : hz + 0.12, s < 0 ? -hz - 0.12 : hz + rr);
      cush(-hx + cg, -sg, s < 0 ? -hz - 0.12 : hz, s < 0 ? -hz : hz + 0.12);
      cush(sg, hx - cg, s < 0 ? -hz - 0.12 : hz, s < 0 ? -hz : hz + 0.12);
      // Short rails (along Z).
      seg(s < 0 ? -hx - rr : hx + 0.12, s < 0 ? -hx - 0.12 : hx + rr, -hz - 0.12, hz + 0.12);
      cush(s < 0 ? -hx - 0.12 : hx, s < 0 ? -hx : hx + 0.12, -hz + cg, hz - cg);
    }
    // Pockets: black holes cut into the rail, with a dark rim.
    const hole = new THREE.MeshBasicMaterial({ color: 0x050505 });
    const rim = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.5, metalness: 0.3 });
    for (const p of pockets) {
      const r = p.r * 0.78;
      const h = new THREE.Mesh(new THREE.CircleGeometry(r, 28), hole);
      h.rotation.x = -Math.PI / 2;
      h.position.set(p.x, top + railH + 0.005, p.z);
      this.group.add(h);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.07, 8, 28), rim);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(p.x, top + railH, p.z);
      add(ring);
    }
    // Diamonds on the rails.
    const dia = new THREE.MeshBasicMaterial({ color: 0xf3e2b0 });
    for (let i = 1; i < 8; i++) {
      if (i === 4) continue;
      const x = -hx + (t.w * i) / 8;
      for (const z of [-hz - rr / 2 - 0.06, hz + rr / 2 + 0.06]) {
        const d = new THREE.Mesh(new THREE.CircleGeometry(0.06, 4), dia);
        d.rotation.x = -Math.PI / 2;
        d.position.set(x, top + railH + 0.003, z);
        this.group.add(d);
      }
    }
  }

  onEvents(events: SimEvent[]) {
    for (const e of events) {
      if (e.type === 'pocket') {
        const v = this.balls[e.ball];
        if (v) { v.drop = 0.28; v.dropFrom.copy(v.mesh.position); }
      }
    }
  }

  /** Per frame. `alpha` (0..1) is how far between sim ticks this frame is. */
  update(state: GameState, alpha: number, dt: number) {
    this.sync(state);
    const eight = state.eight;
    this.group.visible = !!eight;
    if (!eight) { this.guide.visible = false; return; }
    const lag = (1 - alpha) / config.tickRate;
    eight.balls.forEach((b, n) => {
      const v = this.balls[n];
      if (!v) return;
      if (b.down) {
        if (!v.down && v.drop <= 0) { v.drop = 0.28; v.dropFrom.copy(v.mesh.position); }
        v.down = true;
        if (v.drop > 0) {
          // Falls into the pocket: toward its center and down, shrinking.
          v.drop -= dt;
          const k = Math.max(0, v.drop / 0.28);
          v.mesh.position.set(b.x + (v.dropFrom.x - b.x) * k, BALL_Y - (1 - k) * 0.6, b.z + (v.dropFrom.z - b.z) * k);
          v.mesh.scale.setScalar(0.4 + 0.6 * k);
          v.mesh.visible = true;
        } else v.mesh.visible = false;
        return;
      }
      if (v.down) { v.down = false; v.drop = 0; v.last.set(b.x, BALL_Y, b.z); } // back on the table (a respot): no roll across it
      v.mesh.visible = true;
      v.mesh.scale.setScalar(1);
      // Sim positions are at the end of the tick; step back along the velocity for smooth motion.
      const x = b.x - b.vx * lag, z = b.z - b.vz * lag;
      const dx = x - v.last.x, dz = z - v.last.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1e-5 && dist < 2) {
        // Roll: turn about the axis across the motion by distance / radius.
        const axis = new THREE.Vector3(dz / dist, 0, -dx / dist);
        v.q.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, dist / config.eightBallRadius));
      }
      v.last.set(x, BALL_Y, z);
      v.mesh.position.set(x, BALL_Y, z);
      v.mesh.quaternion.copy(v.q);
    });
    this.updateGuide(state);
  }

  /** The shooter's aim guide: shown while they hold Aim on their turn with the laser on the cue ball. */
  private updateGuide(state: GameState) {
    const eight = state.eight!;
    const p = state.players[eight.turn];
    this.guide.visible = false;
    if (!p || !eightCanShoot(state, p) || !p.ads || p.boltTicks > 0) return;
    const fx = Math.cos(p.aim), fz = Math.sin(p.aim);
    const o = shotOrigin(p.x, p.z, p.aim);
    // What the bullet strikes first.
    let best = Infinity, ball = -1;
    const r = config.eightBallRadius;
    for (const b of eight.balls) {
      if (b.down) continue;
      const ex = o.x - b.x, ez = o.z - b.z;
      const bb = ex * fx + ez * fz, c = ex * ex + ez * ez - r * r, disc = bb * bb - c;
      if (disc < 0) continue;
      const t = -bb - Math.sqrt(disc);
      if (t >= 0 && t < best) { best = t; ball = b.n; }
    }
    if (ball !== 0) return; // only a cue-ball shot gets a guide
    const path = cuePath(eight, state.arena.table!, fx, fz);
    const cue = eight.balls[0];
    const power = eightPower(p);
    const place = (m: THREE.Mesh, x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.max(0.01, Math.hypot(x1 - x0, z1 - z0));
      m.scale.set(len, 1, 1);
      m.position.set((x0 + x1) / 2, BALL_Y, (z0 + z1) / 2);
      m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      m.visible = true;
    };
    place(this.guideCue, cue.x, cue.z, path.x, path.z);
    this.ghost.position.set(path.x, BALL_Y, path.z);
    this.ghost.visible = path.ball >= 0;
    const team = eightTeam(eight.turn);
    const legal = path.ball < 0 || legalTargets(eight, team).includes(path.ball) || eight.breakShot;
    const color = legal ? 0xffffff : 0xff5050;
    (this.ghost.material as THREE.MeshBasicMaterial).color.setHex(color);
    (this.guideObj.material as THREE.MeshBasicMaterial).color.setHex(color);
    (this.targetRing.material as THREE.MeshBasicMaterial).color.setHex(color);
    if (path.ball >= 0) {
      const b = eight.balls[path.ball];
      const len = 0.8 + 3.5 * Math.min(1.4, power) * path.cut;
      place(this.guideObj, b.x, b.z, b.x + path.objDx * len, b.z + path.objDz * len);
      this.targetRing.position.set(b.x, BALL_Y - r + 0.02, b.z);
      this.targetRing.visible = true;
    } else {
      // Straight into a cushion: a short line off it.
      place(this.guideObj, path.x, path.z, path.x + path.objDx * 1.2, path.z + path.objDz * 1.2);
      this.targetRing.visible = false;
    }
    this.guide.visible = true;
  }
}
