import type { Config } from '../config';
import { eightPockets, eightPower, legalTargets } from '../sim/eightball';
import { emptyCommand, type Command, type GameState } from '../sim/types';

/**
 * The 8-Ball bot. On its turn it picks a pot (a legal ball into a pocket, through the ghost-ball
 * point), walks around the table to stand behind the cue ball on that line, holds Aim, and lets
 * go when the power meter reaches what the shot needs. Skill sets how far its aim is off.
 * Like the duel bot, it only produces commands: the sim treats it like any player.
 */

interface Plan { sx: number; sz: number; fx: number; fz: number; power: number }

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class EightBot {
  private plan: Plan | null = null;
  private wait = 0; // seconds to "think" once in place
  private err = 0;
  private fired = false;

  constructor(private aimError: number) {}

  think(state: GameState, me: number, cfg: Config): Command {
    const c = emptyCommand();
    const eight = state.eight!;
    const p = state.players[me];
    const cue = eight.balls[0];
    c.aimActive = true;
    c.aim = Math.atan2(cue.z - p.z, cue.x - p.x);
    if (state.phase !== 'playing' || eight.rolling || eight.turn !== me) {
      this.plan = null;
      this.fired = false;
      return c;
    }
    if (!this.plan) {
      this.plan = this.pick(state, me, cfg);
      this.wait = rand(0.4, 1.0);
      this.err = (Math.random() * 2 - 1) * this.aimError;
    }
    const plan = this.plan;
    const dx = plan.sx - p.x, dz = plan.sz - p.z, d = Math.hypot(dx, dz);
    if (d > 0.12) {
      // Walk there, around the table.
      const way = this.route(state, p.x, p.z, plan.sx, plan.sz, cfg);
      const wx = way.x - p.x, wz = way.z - p.z, wd = Math.hypot(wx, wz) || 1;
      const k = way.final ? Math.min(1, wd / 0.8) : 1;
      c.moveX = (wx / wd) * k; c.moveZ = (wz / wd) * k;
      c.sprint = wd > 4;
      return c;
    }
    c.aim = Math.atan2(plan.fz, plan.fx) + this.err;
    c.ads = true;
    this.wait -= 1 / cfg.tickRate;
    if (this.wait > 0 || !p.ads || p.boltTicks > 0) return c;
    // Let go of the shot as the meter passes the power we want.
    if (!this.fired && Math.abs(eightPower(p, cfg) - plan.power) < 0.035) { c.fire = true; this.fired = true; }
    return c;
  }

  /** Walk toward (tx, tz), or to the walkway corner that gets around the table. */
  private route(state: GameState, x: number, z: number, tx: number, tz: number, cfg: Config) {
    const t = state.arena.table!;
    const hx = t.w / 2 + t.rail + cfg.playerRadius + 0.1, hz = t.d / 2 + t.rail + cfg.playerRadius + 0.1;
    const blocked = (ax: number, az: number, bx: number, bz: number) => segHitsRect(ax, az, bx, bz, hx, hz);
    if (!blocked(x, z, tx, tz)) return { x: tx, z: tz, final: true };
    const cx = hx + 1.2, cz = hz + 1.2;
    const corners = [{ x: -cx, z: -cz }, { x: cx, z: -cz }, { x: cx, z: cz }, { x: -cx, z: cz }];
    let best = corners[0], bestD = Infinity;
    for (const q of corners) {
      if (blocked(x, z, q.x, q.z) || Math.hypot(q.x - x, q.z - z) < 0.3) continue;
      const dd = Math.hypot(q.x - x, q.z - z) + Math.hypot(tx - q.x, tz - q.z) + (blocked(q.x, q.z, tx, tz) ? 6 : 0);
      if (dd < bestD) { bestD = dd; best = q; }
    }
    return { x: best.x, z: best.z, final: false };
  }

  /** Choose the shot: the easiest pot it can see, or else a plain hit on a legal ball. */
  private pick(state: GameState, me: number, cfg: Config): Plan {
    const eight = state.eight!;
    const t = state.arena.table!;
    const r = cfg.eightBallRadius;
    const cue = eight.balls[0];
    const live = eight.balls.filter((b) => !b.down);
    const targets = eight.breakShot ? live.filter((b) => b.n !== 0).map((b) => b.n) : legalTargets(eight, me % 2);
    const clear = (ax: number, az: number, bx: number, bz: number, gap: number, skip: number[]) => live.every((o) => {
      if (skip.includes(o.n)) return true;
      const ux = bx - ax, uz = bz - az, l2 = ux * ux + uz * uz || 1;
      const k = Math.max(0, Math.min(1, ((o.x - ax) * ux + (o.z - az) * uz) / l2));
      return Math.hypot(o.x - ax - ux * k, o.z - az - uz * k) >= gap;
    });
    const stand = (fx: number, fz: number) => {
      // Back from the cue ball along the line until off the table, then a step more onto the walkway.
      const ex = t.w / 2 + t.rail + 0.9, ez = t.d / 2 + t.rail + 0.9;
      const kx = Math.abs(fx) > 1e-6 ? (ex + Math.sign(fx) * cue.x) / Math.abs(fx) : Infinity;
      const kz = Math.abs(fz) > 1e-6 ? (ez + Math.sign(fz) * cue.z) / Math.abs(fz) : Infinity;
      const k = Math.min(kx, kz);
      // The rifle sits right of center: stand a little left so the shot's line runs through the cue ball.
      return { sx: cue.x - fx * k - (-fz) * 0.13, sz: cue.z - fz * k - fx * 0.13, k };
    };
    const decel = 2.4;
    let best: Plan | null = null, bestScore = Infinity;
    if (eight.breakShot) {
      // Break: full power straight at the nearest ball of the rack.
      const b = live.filter((o) => o.n !== 0).sort((a, c) => Math.hypot(a.x - cue.x, a.z - cue.z) - Math.hypot(c.x - cue.x, c.z - cue.z))[0];
      const fx = b.x - cue.x, fz = b.z - cue.z, l = Math.hypot(fx, fz);
      return { ...stand(fx / l, fz / l), fx: fx / l, fz: fz / l, power: 1 };
    }
    for (const n of targets) {
      const b = eight.balls[n];
      for (const q of eightPockets(t, cfg)) {
        const px = q.x - b.x, pz = q.z - b.z, pd = Math.hypot(px, pz);
        const ux = px / pd, uz = pz / pd;
        const gx = b.x - ux * 2 * r, gz = b.z - uz * 2 * r;
        const vx = gx - cue.x, vz = gz - cue.z, vd = Math.hypot(vx, vz);
        if (vd < 0.05) continue;
        const fx = vx / vd, fz = vz / vd;
        const cut = fx * ux + fz * uz;
        if (cut < 0.3) continue;
        if (!clear(cue.x, cue.z, gx, gz, 2 * r, [0, n])) continue;
        if (!clear(b.x, b.z, q.x, q.z, 2 * r, [0, n])) continue;
        const s = stand(fx, fz);
        if (!clear(s.sx, s.sz, cue.x, cue.z, r + 0.02, [0])) continue;
        const vb = Math.sqrt(2 * decel * pd) + 1.2;
        const vc = vb / Math.max(cut, 0.35);
        const v0 = Math.sqrt(vc * vc + 2 * decel * vd);
        const power = Math.max(0.2, Math.min(0.98, v0 / cfg.eightMaxSpeed));
        const score = vd + pd * 1.3 + (1 - cut) * 10;
        if (score < bestScore) { bestScore = score; best = { sx: s.sx, sz: s.sz, fx, fz, power }; }
      }
    }
    if (best) return best;
    // No clean pot: hit the nearest legal ball full and firm.
    const pool = targets.map((n) => eight.balls[n]);
    const b = pool.sort((a, c) => Math.hypot(a.x - cue.x, a.z - cue.z) - Math.hypot(c.x - cue.x, c.z - cue.z))[0] ?? eight.balls[8];
    const fx = b.x - cue.x, fz = b.z - cue.z, l = Math.hypot(fx, fz) || 1;
    return { ...stand(fx / l, fz / l), fx: fx / l, fz: fz / l, power: 0.55 };
  }
}

/** Does the segment a-b pass through the rectangle |x| < hx, |z| < hz? */
function segHitsRect(ax: number, az: number, bx: number, bz: number, hx: number, hz: number) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  for (const [p, q] of [[-dx, ax + hx], [dx, hx - ax], [-dz, az + hz], [dz, hz - az]]) {
    if (Math.abs(p) < 1e-9) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t0 < t1;
}
