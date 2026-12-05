import type { Arena, Box, GameState } from './types';

/**
 * The Old West tornado (yusef 2026-12-05: "a tornado spawns in, ripping the map in half
 * diagonally. There is no way to cross over. Players must shoot over the crater. If a player is
 * in the tornado path, they die.").
 *
 * Once a game, 40% into the Blitz clock, the sky darkens and the tornado's path is marked on the
 * ground for TORNADO.warn seconds; then the funnel touches down past the far corner of the map
 * (the back of the town) and tears straight across to the near corner, corner to corner. Anyone
 * it catches dies (respawn protection and a Shield don't save you: the path was marked). Behind
 * it the ground is a chasm (drops: shots fly over, nobody walks or rolls across, and a Phase dash
 * won't blink over it), and whatever cover stood on the path is gone. The two halves are the same
 * turned 180 degrees, like the map, so neither side is favoured.
 *
 * Everything here is a pure function of the tick and GameState.tornado.at, so rollback replays it
 * for free: the arena is swapped for a torn copy (a new object, never edited, like resetRound
 * does for the Highrise crash) each time the tear opens another slice, and a snapshot from before
 * keeps its own.
 */
export const TORNADO = {
  /** Seconds the path is marked and the sky darkens before the funnel touches down. */
  warn: 5,
  /** How fast the funnel crosses (m/s, four-player meters): it takes about 5 s corner to corner. */
  speed: 12,
  /** Half the chasm's width, across the tear (four-player meters). */
  half: 1.8,
  /** Anyone whose middle comes this close to the funnel is swept up (four-player meters). */
  kill: 2.6,
  /** It touches down this far out past the far corner and lifts off this far past the near one. */
  runIn: 8,
  /** The chasm is drops in slices this wide along x. */
  slice: 0.5,
  /** Cover within this much of the chasm goes with it (no sliver left standing on the rim). */
  coverPad: 0.5,
  /** Respawn points closer than this to the chasm's edge are dropped once it opens. */
  respawnPad: 1.2,
  /** When it comes: this share of the Blitz clock into the game. Practice (no clock): PRACTICE_AT seconds after GO. */
  clockShare: 0.4,
  practiceAt: 20,
  /** HP rounds (dev only): seconds after GO. */
  hpAt: 25,
} as const;

export const TORNADO_MAP = 'west';
const TICK_RATE = 60;

/** The tear's geometry on this arena: a straight line through the middle from corner (-hx, -hz) to (hx, hz). */
export function riftLine(a: { width: number; depth: number }) {
  const hx = a.width / 2, hz = a.depth / 2;
  const len = Math.sqrt(a.width * a.width + a.depth * a.depth);
  const ux = a.width / len, uz = a.depth / len; // along the tear, from the far corner to the near one
  const s = a.width / 40; // the six-player map is bigger (MapDef.big): so is the tornado
  const half = TORNADO.half * s;
  const runIn = TORNADO.runIn * s;
  return {
    hx, hz, ux, uz, nx: -uz, nz: ux, s, half, kill: TORNADO.kill * s, runIn,
    /** Where the funnel touches down, and how far it travels to lift off. */
    x0: -hx - ux * runIn, z0: -hz - uz * runIn, total: len + 2 * runIn,
    speed: TORNADO.speed * s,
  };
}
export type RiftLine = ReturnType<typeof riftLine>;

/** Signed distance from the tear's middle line (positive: the +n side, the duel's right-hand start). */
export const riftDist = (r: RiftLine, x: number, z: number) => x * r.nx + z * r.nz;
/** Which half (1 or -1) a point is on. On the line counts as -1. */
export const riftSide = (r: RiftLine, x: number, z: number) => (riftDist(r, x, z) > 0 ? 1 : -1);
/** How far along the funnel's run (from touch-down) the point (x, z) is. */
export const riftAlong = (r: RiftLine, x: number, z: number) => (x - r.x0) * r.ux + (z - r.z0) * r.uz;

/** Ticks from the start of the warning to touch-down. */
export const warnTicks = () => Math.round(TORNADO.warn * TICK_RATE);
/** Ticks from touch-down until the funnel has gone `d` meters. */
const runTicks = (r: RiftLine, d: number) => Math.round((d / r.speed) * TICK_RATE);

/** The chasm as drops: slices along x, each covering the band where the tear crosses it. */
interface Slice { box: Box; open: number /* ticks after touch-down */ }
const slicesFor = new Map<string, Slice[]>();
export function riftSlices(a: { width: number; depth: number }): Slice[] {
  const key = `${a.width}x${a.depth}`;
  let out = slicesFor.get(key);
  if (out) return out;
  const r = riftLine(a);
  const k = r.uz / r.ux; // the tear's slope (z per x)
  const hb = r.half / r.ux; // half the band's height along z (half / cos)
  const n = Math.round(a.width / TORNADO.slice);
  const step = a.width / n;
  out = [];
  for (let i = 0; i < n; i++) {
    const x0 = -r.hx + i * step, x1 = x0 + step, xc = (x0 + x1) / 2;
    let lo = k * x0 - hb, hi = k * x1 + hb;
    // Right up to the wall when it nearly gets there: no gap a body could squeeze through.
    if (lo < -r.hz + 1) lo = -r.hz;
    if (hi > r.hz - 1) hi = r.hz;
    lo = Math.max(lo, -r.hz); hi = Math.min(hi, r.hz);
    if (hi - lo < 1e-6) continue;
    const q = (v: number) => Math.round(v * 1000) / 1000 || 0;
    out.push({ box: { x: q(xc), z: q((lo + hi) / 2), w: q(step), d: q(hi - lo), h: 0, kind: 'chasm' }, open: runTicks(r, riftAlong(r, xc, k * xc)) });
  }
  slicesFor.set(key, out);
  return out;
}

/**
 * Which piece of cover the tornado takes, and how many slices have opened when it goes (it's gone a
 * meter before the funnel's middle reaches it). -1: it stays. Cover goes when any of it comes within
 * TORNADO.coverPad of the chasm, so nothing is left as a sliver on the rim.
 */
export function coverFate(a: Arena, b: Box): number {
  const r = riftLine(a);
  const reach = (b.w / 2) * Math.abs(r.nx) + (b.d / 2) * Math.abs(r.nz); // how far it sticks out toward the tear
  if (Math.abs(riftDist(r, b.x, b.z)) - reach >= r.half + TORNADO.coverPad * r.s) return -1;
  const at = riftAlong(r, b.x, b.z) - (b.w / 2) * Math.abs(r.ux) - (b.d / 2) * Math.abs(r.uz) - 1 * r.s;
  const k = r.uz / r.ux;
  return riftSlices(a).filter((s) => riftAlong(r, s.box.x, k * s.box.x) < at).length;
}

/** The untouched arena a torn one came from (or the arena itself). */
export function untorn(a: Arena): Arena {
  if (!a.rift) return a;
  const { rift: _r, ...rest } = a;
  void _r;
  return { ...rest, boxes: a.rift.boxes, respawns: a.rift.respawns, holes: a.rift.holes };
}

/**
 * The arena with `stage` slices of the chasm open: their drops added, the cover they took gone,
 * and (from the first slice on) every respawn point near the whole tear dropped. Cached per arena.
 */
const tornCache = new WeakMap<Box[], Arena[]>();
export function tornArena(a: Arena, stage: number): Arena {
  const base = untorn(a);
  if (stage <= 0) return base;
  let list = tornCache.get(base.boxes);
  if (!list) { list = []; tornCache.set(base.boxes, list); }
  const hit = list[stage];
  if (hit) return hit;
  const sl = riftSlices(base);
  const r = riftLine(base);
  const fixed = base.moverBase ?? base.boxes.length;
  const boxes = base.boxes.filter((b, i) => { if (i >= fixed) return true; const f = coverFate(base, b); return f < 0 || f >= stage; });
  const clear = r.half + TORNADO.respawnPad * r.s;
  const respawns = base.respawns.filter((p) => Math.abs(riftDist(r, p.x, p.z)) > clear);
  const torn: Arena = {
    ...base, boxes, respawns,
    holes: [...(base.holes ?? []), ...sl.slice(0, stage).map((s) => ({ ...s.box }))],
    ...(base.powerSpots ? { powerSpots: base.powerSpots.filter((p) => Math.abs(riftDist(r, p.x, p.z)) > clear) } : {}),
    ...(base.moverBase !== undefined ? { moverBase: base.moverBase - (base.boxes.length - boxes.length) } : {}),
    rift: { stage, boxes: base.boxes, respawns: base.respawns, holes: base.holes },
  };
  list[stage] = torn;
  return torn;
}

/** Where the tornado is at this tick. */
export type TornadoPhase = 'none' | 'warn' | 'run' | 'gone';
export function tornadoAt(state: Pick<GameState, 'tornado' | 'arena' | 'tick'>, tick = state.tick) {
  const t = state.tornado;
  if (!t) return { phase: 'none' as TornadoPhase, u: 0, x: 0, z: 0, along: 0, r: null };
  const r = riftLine(state.arena);
  const touch = t.at + warnTicks();
  if (tick < t.at) return { phase: 'none' as TornadoPhase, u: 0, x: r.x0, z: r.z0, along: 0, r };
  if (tick < touch) return { phase: 'warn' as TornadoPhase, u: (tick - t.at) / warnTicks(), x: r.x0, z: r.z0, along: 0, r };
  const along = ((tick - touch) / TICK_RATE) * r.speed;
  if (along > r.total) return { phase: 'gone' as TornadoPhase, u: 1, x: r.x0 + r.ux * r.total, z: r.z0 + r.uz * r.total, along: r.total, r };
  return { phase: 'run' as TornadoPhase, u: along / r.total, x: r.x0 + r.ux * along, z: r.z0 + r.uz * along, along, r };
}

/** How many slices of the chasm are open at this tick. */
export function riftStage(state: Pick<GameState, 'tornado' | 'arena' | 'tick'>, tick = state.tick): number {
  const t = state.tornado;
  if (!t) return 0;
  const since = tick - t.at - warnTicks();
  if (since < 0) return 0;
  const sl = riftSlices(untorn(state.arena));
  let n = 0;
  while (n < sl.length && sl[n].open <= since) n++;
  return n;
}

/** When this game's tornado comes (the tick its warning starts), from the first tick of play. */
export function tornadoStart(state: GameState): number {
  const b = state.blitz;
  const secs = state.sandbox ? TORNADO.practiceAt : b ? (b.clock / TICK_RATE) * TORNADO.clockShare : TORNADO.hpAt;
  return state.tick + Math.max(1, Math.round(secs * TICK_RATE));
}

/** From the tornado's warning on (not while it's only scheduled). */
export const tornadoLive = (state: Pick<GameState, 'tornado' | 'tick'>) => !!state.tornado && state.tick >= state.tornado.at;

/**
 * Is (x, z) somewhere the tornado will sweep or has opened (within the chasm's band plus `pad`),
 * from the warning on? Respawns and bots keep off it.
 */
export function inTornadoPath(state: Pick<GameState, 'tornado' | 'arena' | 'tick'>, x: number, z: number, pad = 0): boolean {
  if (!tornadoLive(state)) return false;
  const r = riftLine(state.arena);
  return Math.abs(riftDist(r, x, z)) < r.half + pad;
}
