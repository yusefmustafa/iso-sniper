import type { Arena, Box, GameState } from './types';
import { dhypot } from './dmath';

/**
 * Destructible cover (yusef 2026-12-05: a rocket can "eviscerate the barrier/asset (not walls)").
 *
 * A Rocket Launcher blast destroys every piece of cover it reaches (any box whose footprint comes
 * within the blast radius), for the rest of that game (HP mode: that round; Practice: a few
 * seconds). The arena's outer edges are the walls and never break, and neither does:
 *   - moving cover (traffic, the baggage tug, the Venice water taxi, the Highrise helicopter wreck):
 *     it lives past arena.moverBase,
 *   - the map's architecture and set pieces, by kind (BUILT): pillars, columns, torii, the temple
 *     bell, shipping containers, the baggage carousel, the vault wall, semi trailers, the
 *     Experiment's tank,
 *   - things that aren't boxes at all: the Garden Maze hedges, drops and water, power-up pads,
 *     the 8-Ball table and its balls (no rockets in the pool modes anyway).
 *
 * How: state.broken lists the box indices; the arena is swapped for a copy whose broken boxes are
 * parked far off the map (tiny, out of reach), so every ray, collision and spot check in the sim
 * just stops seeing them, with no other code changed. Box indices never move (movers stay at
 * moverBase + i). The copy remembers the map as built (arena.intact) for the renderer's cache key
 * and for putting the cover back. Pure data, in the hashed state: rollback and every peer agree.
 */
export const BUILT: ReadonlySet<string> = new Set(['tank', 'pillar', 'column', 'torii', 'bell', 'container', 'claim', 'deposit', 'trailer']);

const GONE: Box = { x: 1e5, z: 1e5, w: 0.01, d: 0.01, h: 0 };

/** Can a rocket destroy this box (index i of the map's boxes)? */
export function breakable(arena: Arena, i: number): boolean {
  const base = arena.intact ?? arena;
  if (i >= (base.moverBase ?? base.boxes.length)) return false;
  const b = base.boxes[i];
  return !!b && !BUILT.has(b.kind ?? '');
}

/** The boxes a blast of radius r at (x, z) destroys: every breakable one whose footprint it reaches, not already gone. */
export function coverInBlast(state: GameState, x: number, z: number, r: number): number[] {
  const base = state.arena.intact ?? state.arena;
  const n = base.moverBase ?? base.boxes.length;
  const gone = new Set(state.broken ?? []);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (gone.has(i) || !breakable(base, i)) continue;
    const b = base.boxes[i];
    const cx = Math.max(b.x - b.w / 2, Math.min(x, b.x + b.w / 2));
    const cz = Math.max(b.z - b.d / 2, Math.min(z, b.z + b.d / 2));
    if (dhypot(x - cx, z - cz) < r) out.push(i);
  }
  return out;
}

/** The map as built, with every box in `broken` parked out of the way. Keeps the same box objects for movers (they move in place). */
export function arenaWithout(intact: Arena, broken: number[]): Arena {
  if (!broken.length) return intact;
  const gone = new Set(broken);
  return { ...intact, intact, boxes: intact.boxes.map((b, i) => (gone.has(i) ? { ...GONE, kind: b.kind } : b)) };
}

/** Destroy these boxes (indices). */
export function breakCover(state: GameState, boxes: number[]) {
  if (!boxes.length) return;
  const intact = state.arena.intact ?? state.arena;
  state.broken = [...(state.broken ?? []), ...boxes].sort((a, b) => a - b);
  state.arena = arenaWithout(intact, state.broken);
}

/** Put all the cover back (a new game or HP round, or Practice after a while). */
export function restoreCover(state: GameState) {
  if (state.arena.intact) state.arena = state.arena.intact;
  state.broken = undefined;
  state.coverBack = undefined;
}
