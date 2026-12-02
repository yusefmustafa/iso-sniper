import { allies } from '../sim/teams';
import type { Config } from '../config';
import { BRUSH_SEE, concealed, rayToWorld } from '../sim/arena';
import { aimThrough, hitRadius, shotOrigin } from '../sim/sim';
import type { GameState } from '../sim/types';

/** How far past a player's body the help reaches, in meters to the side of the laser. */
export const ASSIST_REACH = 0.6;
/** How much of the gap the laser closes: 0 none, 1 snaps onto the player. */
export const ASSIST_PULL = 0.5;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Touch aim help. A thumb is less precise than a mouse, so while aiming on a touch screen
 * the laser leans part of the way toward a player it nearly covers (within ASSIST_REACH of
 * their body) and can see. It only changes the aim this device sends; the sim treats it like
 * any other aim, so it is the same online and needs no change on the other players' side.
 */
export function touchAssist(state: GameState, me: number, pos: { x: number; z: number }, aim: number, cfg: Config): number {
  let best: { diff: number; err: number } | null = null;
  for (const o of state.players) {
    if (o.id === me || o.hp <= 0 || allies(state, me, o.id)) continue; // never toward a teammate
    const dist = Math.hypot(o.x - pos.x, o.z - pos.z);
    if (dist < 0.5 || dist > cfg.shotRange) continue;
    if (dist > BRUSH_SEE && concealed(state.arena, o)) continue; // no help finding someone in the brush
    const toward = aimThrough(pos.x, pos.z, o.x, o.z);
    const diff = wrap(toward - aim);
    const window = Math.atan((hitRadius(o, cfg) + ASSIST_REACH) / dist);
    if (Math.abs(diff) > window) continue;
    // Only toward someone the shot could reach: not through cover.
    const from = shotOrigin(pos.x, pos.z, toward);
    const along = Math.hypot(o.x - from.x, o.z - from.z);
    if (rayToWorld(state.arena, from.x, from.z, Math.cos(toward), Math.sin(toward), cfg.shotRange) < along - hitRadius(o, cfg)) continue;
    const err = Math.abs(diff) / window;
    if (!best || err < best.err) best = { diff, err };
  }
  return best ? aim + best.diff * ASSIST_PULL : aim;
}
