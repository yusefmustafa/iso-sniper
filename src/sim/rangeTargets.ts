import { dcos } from './dmath';
import type { GameState, RangeTarget } from './types';

/**
 * Practice range targets (yusef, 2026-12-01): holo pop-up targets along the far edge of the
 * Practice Range that slide back and forth across their lanes. A shot knocks one flat; it springs
 * back up a moment later. They're not players: they never shoot back and nobody else aims at them.
 * Practice only (state.sandbox), so they never touch online play.
 */

/**
 * How wide a target is to a bullet: half its board (render/rangeTargets.ts). The board stands with
 * its bullseye at rifle height, where the crosshair and the shot line are (yusef 2026-12-01: they
 * were near impossible to hit when the bullseye sat at knee height below the shot line).
 */
export const TARGET_RADIUS = 0.55;
/** Seconds a knocked-down target stays down. */
export const TARGET_DOWN_TIME = 1.6;

/** The Practice Range's targets: one per lane (5 m lanes from x = -20), staggered in depth, each at its own speed. */
export function rangeTargets(tickRate: number): RangeTarget[] {
  const lanes = [
    // From an easy slow one to a quick one (peak speed = pi * swing / secs: 0.8 to 2.5 m/s).
    { lane: 0, z: -10.6, swing: 1.4, secs: 5.5 },
    { lane: 1, z: -11.4, swing: 1.6, secs: 4.5 },
    { lane: 2, z: -10.6, swing: 1.2, secs: 4.8 },
    { lane: 3, z: -11.4, swing: 1.6, secs: 3.6 },
    { lane: 4, z: -10.6, swing: 1.4, secs: 3.0 },
    { lane: 5, z: -11.4, swing: 1.6, secs: 2.4 },
  ];
  return lanes.map((l, i) => {
    const cx = -17.5 + l.lane * 5;
    return { ax: cx - l.swing, bx: cx + l.swing, z: l.z, period: Math.round(l.secs * tickRate), offset: Math.round(i * 0.37 * l.secs * tickRate), down: 0 };
  });
}

/** Where a target is at `tick` (fractional ticks are fine, for drawing): an easy back and forth. */
export function targetX(t: RangeTarget, tick: number): number {
  const u = 0.5 - 0.5 * dcos(((tick + t.offset) / t.period) * Math.PI * 2);
  return t.ax + (t.bx - t.ax) * u;
}

/** The nearest standing target a shot from (ox, oz) along (dx, dz) meets before `maxT`, if any. */
export function shotHitsTarget(state: GameState, ox: number, oz: number, dx: number, dz: number, maxT: number, beam = 0) {
  const ts = state.sandbox?.targets;
  if (!ts) return null;
  let best: { index: number; t: number; x: number; z: number } | null = null;
  ts.forEach((tg, index) => {
    if (tg.down > 0) return;
    const x = targetX(tg, state.tick), z = tg.z;
    const t = (x - ox) * dx + (z - oz) * dz; // along the shot
    if (t <= 0 || t >= maxT || (best && t >= best.t)) return;
    const px = ox + dx * t - x, pz = oz + dz * t - z;
    const r = TARGET_RADIUS + beam;
    if (px * px + pz * pz < r * r) best = { index, t, x, z };
  });
  return best as { index: number; t: number; x: number; z: number } | null;
}

/** Count down knocked-down targets. */
export function tickTargets(state: GameState) {
  for (const t of state.sandbox?.targets ?? []) if (t.down > 0) t.down--;
}
