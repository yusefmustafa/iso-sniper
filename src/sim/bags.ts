import { BAGS, CAROUSEL, PARKED_BAGS, bagPark as park } from './maps';
import { dcos, dsin } from './dmath';
import { nextRandom } from './rng';
import type { Arena, Box, GameState, MoverDef } from './types';

/**
 * The Airport carousel's thrown suitcases (yusef 2026-12-13: "Bring it back and introduce
 * randomness in the directions"). First made in PR #375, taken out in #402; this time every throw
 * goes a random way.
 *
 * Every BAGS.every ticks the carousel jams: the beacons spin, the horn goes and a lane lights up on
 * the floor from the belt out to whatever stops it (a wall or cover) for BAGS.warn ticks; then a
 * hard-shell suitcase is flung off the belt down that lane, and its twin (turned 180 degrees, so
 * neither half of the map is favoured) down the opposite one. Each slides fast, slowing, until it
 * slams into whatever ended its lane and bursts open. A flying suitcase kills (an environment
 * death, -1 in Blitz), but it isn't cover (MoverDef.ghost): it's knee high, so shots fly over it.
 *
 * Which lanes: on the first tick played (each round, each Blitz game), the sim's seeded RNG picks a
 * lane for every throw from laneChoices(), the same on every peer. The two suitcases are always
 * in the arena (Airport's MapDef has them, parked off the map), so the renderer builds their models
 * once; rolling swaps in movers of the same kind keyed with the picked throws. A new arena object,
 * never an edit, so a snapshot from before keeps its own (rollback).
 */
export const BAG_MAP = 'airport';
const AIRPORT_W = 46;

interface P { x: number; z: number }
/** One throw: where it leaves the belt and stops, which way, how far, and when (ticks after the roll). */
export interface BagLane { from: P; to: P; dir: P; len: number; at: number; ticks: number }

/** How far a square of half-size `r` slides from `from` along unit `dir` before it meets a box or a wall. */
function slideTo(boxes: Box[], width: number, depth: number, from: P, dir: P, r: number): number {
  let best = Infinity;
  const ax = width / 2 - r, az = depth / 2 - r;
  if (dir.x > 1e-9) best = Math.min(best, (ax - from.x) / dir.x);
  if (dir.x < -1e-9) best = Math.min(best, (-ax - from.x) / dir.x);
  if (dir.z > 1e-9) best = Math.min(best, (az - from.z) / dir.z);
  if (dir.z < -1e-9) best = Math.min(best, (-az - from.z) / dir.z);
  for (const b of boxes) {
    // The box grown by the suitcase's half-size: where its middle can't go.
    let t0 = 0, t1 = Infinity;
    for (const [o, d, lo, hi] of [[from.x, dir.x, b.x - b.w / 2 - r, b.x + b.w / 2 + r], [from.z, dir.z, b.z - b.d / 2 - r, b.z + b.d / 2 + r]] as const) {
      if (Math.abs(d) < 1e-9) { if (o <= lo || o >= hi) { t0 = Infinity; break; } continue; }
      const a = (lo - o) / d, c = (hi - o) / d;
      t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
    }
    if (t0 < t1 && t0 > 0) best = Math.min(best, t0);
  }
  return best;
}

/** Distance from p to the segment a + dir * [0, len]. */
function segDist(p: P, a: P, dir: P, len: number) {
  const u = Math.max(0, Math.min(len, (p.x - a.x) * dir.x + (p.z - a.z) * dir.z));
  const dx = p.x - a.x - dir.x * u, dz = p.z - a.z - dir.z * u;
  return Math.sqrt(dx * dx + dz * dz);
}

const q = (v: number) => Math.round(v * 1000) / 1000 || 0;
const choices = new Map<string, BagLane[]>();

/**
 * Every lane a throw can take on this arena (one half's: each throw also sends a twin down the lane
 * turned 180 degrees). Starts all along the belt's far long side and its left end, each flung
 * straight out or angled up to 50 degrees either way, kept only if it (and so its twin) stays clear
 * of every spawn, respawn and power-up pad and runs a fair way. Fixed per arena size (cached).
 */
export function laneChoices(a: Arena): BagLane[] {
  const key = `${a.width}x${a.depth}x${a.spawns.length}`;
  let out = choices.get(key);
  if (out) return out;
  const s = a.width / AIRPORT_W;
  const hw = CAROUSEL.hw * s, hd = CAROUSEL.hd * s, r = (BAGS.size * s) / 2;
  const statics = a.boxes.slice(0, a.moverBase ?? a.boxes.length);
  const avoid: P[] = [...a.spawns, ...a.respawns, ...(a.powerPads ?? [])];
  avoid.push(...avoid.map((p) => ({ x: -p.x, z: -p.z }))); // the twin's half too
  const starts: { from: P; out: number }[] = [];
  // Far long side (out = -z), and the left end (out = -x): their twins cover the near side and the right end.
  for (let x = -5.6; x <= 5.61; x += 0.8) starts.push({ from: { x: q(x * s), z: q(-(hd + 0.6 * s)) }, out: -Math.PI / 2 });
  for (let z = -1.6; z <= 1.61; z += 0.8) starts.push({ from: { x: q(-(hw + 0.6 * s)), z: q(z * s) }, out: Math.PI });
  out = [];
  for (const st of starts) {
    for (let k = -5; k <= 5; k++) {
      const ang = st.out + k * (Math.PI / 18); // 10 degree steps, up to 50 either way
      const dir = { x: q(dcos(ang)), z: q(dsin(ang)) };
      const dl = Math.sqrt(dir.x * dir.x + dir.z * dir.z);
      dir.x /= dl; dir.z /= dl;
      const len = slideTo(statics, a.width, a.depth, st.from, dir, r);
      if (!(len >= BAGS.minLen * s) || !Number.isFinite(len)) continue;
      // Never back over the belt (the drop round the island).
      if (segDist({ x: 0, z: 0 }, st.from, dir, len) < Math.min(hw, hd) + 0.1) continue;
      if (Math.abs(st.from.x + dir.x * 1) < hw && Math.abs(st.from.z + dir.z * 1) < hd) continue;
      if (avoid.some((p) => segDist(p, st.from, dir, len) < BAGS.clear * s)) continue;
      const L = q(len);
      out.push({ from: st.from, to: { x: q(st.from.x + dir.x * L), z: q(st.from.z + dir.z * L) }, dir, len: L, at: 0, ticks: Math.round((2 * L / (BAGS.v0 + BAGS.v1)) * 60) });
    }
  }
  choices.set(key, out);
  return out;
}

/** The two suitcases' movers for a list of throws (each lane once, its twin turned 180 degrees). */
export function bagMovers(lanes: BagLane[], size: number, rollTick: number): MoverDef[] {
  const period = BAGS.first + BAGS.throws * BAGS.every;
  return [0, 1].map((side) => {
    const P0 = park(side);
    const keys: NonNullable<MoverDef['keys']> = [{ t: 0, ...P0 }];
    const sounds: NonNullable<MoverDef['sounds']> = [];
    const mine = lanes.map((l) => (side ? { ...l, from: { x: -l.from.x || 0, z: -l.from.z || 0 }, to: { x: -l.to.x || 0, z: -l.to.z || 0 }, dir: { x: -l.dir.x || 0, z: -l.dir.z || 0 } } : l));
    for (const l of mine) {
      const T = l.ticks, a = (BAGS.v0 * BAGS.v0 - BAGS.v1 * BAGS.v1) / (2 * l.len);
      keys.push({ t: l.at - 1, ...P0 });
      for (let k = 0; k <= T; k += 3) {
        const tau = k / 60, d = Math.min(l.len, BAGS.v0 * tau - (a * tau * tau) / 2);
        keys.push({ t: l.at + k, x: q(l.from.x + l.dir.x * d), z: q(l.from.z + l.dir.z * d) });
      }
      if (keys[keys.length - 1].t < l.at + T) keys.push({ t: l.at + T, x: l.to.x, z: l.to.z });
      keys.push({ t: l.at + T + 1, ...P0 });
      // Heard once a throw (the twins are in step): the horn, the fling, the slam.
      if (!side) sounds.push({ t: l.at - BAGS.warn, what: 'bagWarn' }, { t: l.at, what: 'bagThrow' }, { t: l.at + T, what: 'bagBurst' });
    }
    return {
      ...PARKED_BAGS[side], len: size, wid: size, period, offset: -rollTick, keys, lanes: mine,
      ...(side ? {} : { sounds }),
    };
  });
}

/** Has this arena's pair of suitcases had its throws picked? */
export const bagsRolled = (a: Arena) => !!a.movers?.some((m) => m.kind === 'bag' && m.lanes);

/**
 * On the first tick played on the Airport: pick every throw's lane with the sim's RNG (the same on
 * every peer) and swap in the suitcases keyed with them, counted from this tick.
 */
export function rollBags(state: GameState): void {
  const a = state.arena;
  if (a.map !== BAG_MAP || !a.movers || bagsRolled(a)) return;
  const all = laneChoices(a);
  if (!all.length) return;
  const lanes: BagLane[] = [];
  let last = -1;
  for (let i = 0; i < BAGS.throws; i++) {
    let pick = Math.floor(nextRandom(state) * all.length);
    if (pick === last && all.length > 1) pick = (pick + 1 + Math.floor(nextRandom(state) * (all.length - 1))) % all.length; // never the same lane twice running
    last = pick;
    lanes.push({ ...all[pick], at: BAGS.first + i * BAGS.every });
  }
  const s = a.width / AIRPORT_W;
  const bags = bagMovers(lanes, q(BAGS.size * s), state.tick);
  let j = 0;
  state.arena = { ...a, movers: a.movers.map((m) => (m.kind === 'bag' ? bags[j++] : m)) };
}

/** Back to the parked pair (a new round throws new lanes). */
export function unrollBags(a: Arena): Arena {
  if (!bagsRolled(a)) return a;
  return { ...a, movers: a.movers!.map((m) => (m.kind === 'bag' ? { ...PARKED_BAGS[m.variant ?? 0], len: m.len, wid: m.wid } : m)) };
}

/** Which throw (index into lanes) a rolled suitcase is on at this phase of its period, and ticks since it was thrown. */
export function bagThrowAt(m: MoverDef, phase: number): { i: number; d: number } | null {
  const ls = m.lanes;
  if (!ls?.length) return null;
  let i = Math.round((phase - BAGS.first) / BAGS.every);
  i = Math.max(0, Math.min(ls.length - 1, i));
  return { i, d: phase - ls[i].at };
}

