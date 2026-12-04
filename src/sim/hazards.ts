import { moverPhase, rayToWorld } from './arena';
import { dcos, dsin } from './dmath';
import { HEIST_LASER, laserAt, MAZE, mazeAt } from './maps';
import type { Arena, MoverDef } from './types';

/**
 * The map hazards that run on a round clock: the Garden Maze's hedges (their boxes are keyed
 * movers, sim/maps.ts) and the Heist's turning laser. Both are pure functions of the round tick,
 * read off a once-a-round mover's phase, so rollback replays them for free.
 */

/** The mover a map's round clock is read from, if it has one of these hazards. */
export function hazardClock(arena: Arena): { kind: 'maze' | 'laser'; m: MoverDef } | null {
  const ms = arena.movers;
  if (!ms?.length) return null;
  const m = ms[0];
  if (m.kind === 'hedge') return { kind: 'maze', m };
  if (m.kind === 'laserhub') return { kind: 'laser', m };
  return null;
}

/** Ticks since this round's countdown began, on the map's round clock. */
export const roundTick = (m: MoverDef, tick: number) => moverPhase(m, tick);

/** A piece of laser: from (ax, az) out to (bx, bz), where a wall or cover stops it. */
export interface LaserLine { ax: number; az: number; bx: number; bz: number }

/**
 * The laser's two halves (out both ways from the pylon) at this angle. Cover stops it, so a
 * player tucked behind something is in its shadow. The arena scale `s` grows the pylon with a
 * bigger map.
 */
export function laserLines(arena: Arena, angle: number, s = 1): LaserLine[] {
  const dx = dcos(angle), dz = dsin(angle), r0 = HEIST_LASER.from * s;
  const out: LaserLine[] = [];
  for (const k of [1, -1]) {
    const ax = dx * k * r0, az = dz * k * r0;
    const d = rayToWorld(arena, ax, az, dx * k, dz * k, 100);
    out.push({ ax, az, bx: ax + dx * k * d, bz: az + dz * k * d });
  }
  return out;
}

/** The laser now, on this arena: its state and, while it warns or burns, its lines. */
export function laserNow(arena: Arena, m: MoverDef, tick: number) {
  const l = laserAt(roundTick(m, tick));
  const s = m.len / HEIST_LASER.hub;
  return { ...l, lines: l.state === 'off' ? [] : laserLines(arena, l.angle, s) };
}

/** Distance from (x, z) to a laser line. */
export function laserDist(l: LaserLine, x: number, z: number): number {
  const lx = l.bx - l.ax, lz = l.bz - l.az, l2 = lx * lx + lz * lz;
  const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((x - l.ax) * lx + (z - l.az) * lz) / l2)) : 0;
  const ex = x - (l.ax + lx * t), ez = z - (l.az + lz * t);
  return Math.sqrt(ex * ex + ez * ez);
}

/** Sound cues on this round tick: the maze shaking, sinking and growing; the laser warning, powering on and off. */
export function hazardCue(kind: 'maze' | 'laser', t: number): 'hedgeWarn' | 'hedgeDown' | 'hedgeUp' | 'laserWarn' | 'laserOn' | 'laserOff' | null {
  if (kind === 'maze') {
    const now = mazeAt(t), was = mazeAt(t - 1);
    if (t <= 0) return null;
    if (now.up && !was.up) return 'hedgeUp';
    if (!now.up && was.up) return 'hedgeDown';
    if (now.up && now.left === MAZE.warn) return 'hedgeWarn';
    return null;
  }
  const now = laserAt(t), was = laserAt(t - 1);
  if (now.state === was.state) return null;
  return now.state === 'warn' ? 'laserWarn' : now.state === 'on' ? 'laserOn' : 'laserOff';
}
