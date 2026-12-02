import type { GameState } from '../sim/types';

/**
 * A whole GameState as a string, exactly: every number comes back bit for bit, including
 * -0, NaN and the infinities that plain JSON would turn into 0 or null. Used to repair a peer
 * whose sim drifted (a desync) and to bring a rejoining player into a running match.
 * About 6-7 KB of JSON plus the arena.
 */
const TAG = '\u0000n';

export function packState(s: GameState): string {
  return JSON.stringify({ ...s, events: [] }, (_k, v) => {
    if (typeof v !== 'number') return v;
    if (Object.is(v, -0)) return `${TAG}-0`;
    if (!Number.isFinite(v)) return `${TAG}${v}`; // NaN, Infinity, -Infinity
    return v;
  });
}

export function unpackState(text: string): GameState | null {
  try {
    const s = JSON.parse(text, (_k, v) => {
      if (typeof v === 'string' && v.startsWith(TAG)) {
        const n = v.slice(TAG.length);
        return n === '-0' ? -0 : Number(n);
      }
      return v;
    }) as GameState;
    if (!s || typeof s.tick !== 'number' || !Array.isArray(s.players) || !s.arena) return null;
    s.events = [];
    return s;
  } catch { return null; }
}
