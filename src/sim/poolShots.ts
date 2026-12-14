import type { Box, MoverDef } from './types';

/**
 * The 8 Ball map's table (yusef 2026-12-13: "push your 8 ball changes"): every shot of a round,
 * as keys (MoverDef.keys) counted from the start of the round (MoverDef.once), so the balls stay a
 * pure function of the tick like every other mover.
 *
 * - Two white cue balls, each the other's turn by 180 degrees. Every 10 s the cue (only seen for
 *   the jab) sends each white into a ball; the white stops dead on it and that ball rolls off,
 *   banks off the cushions and slows to a stop. Its twin does the same, turned 180 degrees, so
 *   both halves of the table always look the same.
 * - The Break: each round starts with a rack of nine (a diamond, the 8 at its heart) in the
 *   middle, one big block of cover. The fourth shot (34 s into play) is the break, with a longer
 *   warning: both whites hit the rack at once from either side, the balls fly out and come to rest
 *   round the table as new cover. Then the whites keep playing the scattered balls.
 * - Every ball (and a white) kills while it rolls; at rest it's cover.
 *
 * The shots are a fixed script (POOL_SCRIPT, sim/poolScript.ts) found offline by tools/pool-shots.ts
 * with the checks below (every ball clear of the others, the cover, the pockets and the spots
 * players start, respawn or find power-ups). Replaying it uses only + - * / and sqrt.
 */
export const POOL_HALL = {
  width: 40, depth: 22,
  ball: 0.8, // radius
  speed: 15, // m/s a struck ball leaves at; it slows evenly to a stop where the roll ends
  cueSpeed: 18, // m/s a white rolls at, steady, until it stops dead on the ball it hits (faster than
  // the ball it sends off: it reads as a hit; 13 looked like the struck ball set off on its own)
  breakSpeed: 20, // the whites on the break
  every: 10 * 60, // ticks between shots (7 s was too chaotic with two whites a shot: yusef 2026-12-13)
  warn: 2 * 60, // the routes light up this long before a shot
  breakWarn: 3 * 60, // and this long before the break
  first: 7 * 60, // the first shot: 4 s after the countdown
  breakSlot: 3, // the fourth shot is the break (34 s into play)
  slots: 18, // shots worked out for a round (3 min; HP rounds and Practice stop after that)
  period: 6 * 60 * 60 * 60, // once a round: never comes round again
};
export const POOL_BREAK = POOL_HALL.first + POOL_HALL.breakSlot * POOL_HALL.every;

type P = { x: number; z: number };
const rot = (p: P): P => ({ x: -p.x || 0, z: -p.z || 0 });
const symBoxes = (bs: Box[]) => bs.flatMap((b) => [b, { ...b, ...rot(b) }]);
const symPts = (ps: P[]) => ps.flatMap((p) => [p, rot(p)]);

// ---------------------------------------------------------------- the table's fixed layout

/** Giant bar clutter left on the felt: a chalk cube and a stack of quarters on each side. (Two cues
 * lay on the felt as walls until 2026-12-14; yusef asked for them gone.) */
export const POOL_COVER: Box[] = symBoxes([
  { x: -11, z: -1.5, w: 1.6, d: 1.6, h: 1.6, kind: 'chalk' },
  { x: -15.5, z: -4.5, w: 1.8, d: 1.8, h: 2.0, kind: 'coins' },
]);
/** Pockets: you can't step in (they're drops); the four corners and the middle of each long rail. */
export const POCKET_C = 1.7, POCKET_S = { w: 2.6, d: 1.1 };
export const POOL_POCKETS: Box[] = symBoxes([
  { x: -20 + POCKET_C / 2, z: -11 + POCKET_C / 2, w: POCKET_C, d: POCKET_C, h: 0, kind: 'pocket' },
  { x: 20 - POCKET_C / 2, z: -11 + POCKET_C / 2, w: POCKET_C, d: POCKET_C, h: 0, kind: 'pocket' },
  { x: 0, z: -11 + POCKET_S.d / 2, w: POCKET_S.w, d: POCKET_S.d, h: 0, kind: 'pocket' },
]);
export const POOL_SPOTS = {
  duel: [{ x: -16, z: 0 }, { x: 16, z: 0 }],
  corners: [{ x: -18, z: -5 }, { x: 18, z: 5 }, { x: 5.2, z: -5.4 }, { x: -5.2, z: 5.4 }], // the inner two off the rack (the rack holds the middle)
  respawns: symPts([{ x: -12.6, z: -1.5 }, { x: -18, z: -5 }, { x: -13, z: 2.5 }, { x: -9, z: -5 }, { x: -5.6, z: -6.4 }, { x: 5.2, z: -5.4 }]),
  powerSpots: symPts([{ x: 0, z: -8 }]), // the pads (power-ups only go elsewhere with the pads off)
  powerPads: symPts([{ x: 0, z: -8 }]),
  practice: { x: -14, z: 3 },
};

/**
 * The rack: nine balls in a diamond in the middle, the 8 at its heart (a diamond, not the 15-ball
 * triangle: it looks the same turned 180 degrees, so both halves of the table get the same break).
 * Twins (each the other turned) share a colour: the solid and its stripe.
 */
const ROW = 1.6 * 0.8660254037844386;
export const POOL_RACK: { n: number; x: number; z: number }[] = [
  [1, 0, -2], [4, -0.5, -1], [5, 0.5, -1], [6, -1, 0], [8, 0, 0], [14, 1, 0], [13, -0.5, 1], [12, 0.5, 1], [9, 0, 2],
].map(([n, x, z]) => ({ n, x: Math.round(x * 1.6 * 1000) / 1000 || 0, z: Math.round(z * ROW * 1000) / 1000 || 0 }));

// ---------------------------------------------------------------- geometry

const sq = (v: number) => v * v;
const dist = (a: P, b: P) => Math.sqrt(sq(a.x - b.x) + sq(a.z - b.z));
/** Distance from a point to a box's footprint (0 inside). */
function toRect(p: P, b: Box) {
  const dx = Math.max(0, Math.abs(p.x - b.x) - b.w / 2), dz = Math.max(0, Math.abs(p.z - b.z) - b.d / 2);
  return Math.sqrt(dx * dx + dz * dz);
}

/** A roll from `from` along `dir` for `len` meters, off the cushions: the corners of its route and how far along each is. */
export function poolRoll(from: P, dir: P, len: number, width = POOL_HALL.width, depth = POOL_HALL.depth, r = POOL_HALL.ball): { pts: P[]; at: number[] } {
  const ax = width / 2 - r, az = depth / 2 - r;
  const l = Math.sqrt(dir.x * dir.x + dir.z * dir.z);
  let x = from.x, z = from.z, dx = dir.x / l, dz = dir.z / l, left = len, done = 0;
  const pts: P[] = [{ x, z }], at: number[] = [0];
  while (left > 1e-9) {
    const tx = dx > 0 ? (ax - x) / dx : dx < 0 ? (-ax - x) / dx : Infinity;
    const tz = dz > 0 ? (az - z) / dz : dz < 0 ? (-az - z) / dz : Infinity;
    const t = Math.min(tx, tz, left);
    x += dx * t; z += dz * t; left -= t; done += t;
    pts.push({ x, z }); at.push(done);
    if (left > 1e-9) { if (tx <= tz) dx = -dx; if (tz <= tx) dz = -dz; }
  }
  return { pts, at };
}

/** Points every `step` meters along a route, each with how far along it is. */
function samples(pts: P[], step = 0.25): { p: P; s: number }[] {
  const out: { p: P; s: number }[] = [{ p: pts[0], s: 0 }];
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], l = dist(a, b);
    const n = Math.max(1, Math.ceil(l / step));
    for (let k = 1; k <= n; k++) out.push({ p: { x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n }, s: s + (l * k) / n });
    s += l;
  }
  return out;
}
const routeLen = (pts: P[]) => { let s = 0; for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]); return s; };
const rotPts = (pts: P[]) => pts.map(rot);

// ---------------------------------------------------------------- the balls and their shots

const R = POOL_HALL.ball, TOUCH = 2 * R;
/** Ball to ball, rolling past each other. */
export const POOL_CLEAR = TOUCH + 0.15;
const KEEP = 1.5; // a resting ball's middle from a start, respawn or power-up spot (clearOf keeps its edge off them too)
const KEEP_PAD = 2.1; // and from a power-up pad
const SPOTS = [...POOL_SPOTS.duel, ...POOL_SPOTS.corners, ...POOL_SPOTS.respawns, ...POOL_SPOTS.powerSpots];
const KEEPS = [...POOL_SPOTS.duel, ...POOL_SPOTS.corners, ...POOL_SPOTS.respawns, ...POOL_SPOTS.powerSpots, POOL_SPOTS.practice, rot(POOL_SPOTS.practice)];

/** A ball on the table. Whites are 0 and 1; `twin` is the ball turned 180 degrees from it (the 8 is its own). */
export interface PoolBall { n: number; kind: 'cueball' | 'ball' | 'eightball'; at: P; twin: number; rack: boolean }
/** One roll: from t0, along pts; a white rolls steady, a struck ball slows evenly to rest. */
export interface PoolRollDef { t0: number; pts: P[]; v: number; steady: boolean; warn: number }
/** One shot: white `w` sends ball `x` off along `u` for `len` m (and their twins the same, turned 180 degrees). */
export interface PoolShot { w: number; x: number; u: [number, number]; len: number }
/** The break: white `w` hits the racked ball at place `a` (its twin the twin), and where each racked ball (by its place in POOL_RACK) ends up. */
export interface PoolBreak { w: number; a: number; ends: { a: number; e: [number, number] }[] }

/** Twins across the middle (places in POOL_RACK): each place and the one turned 180 degrees from it. */
export const RACK_TWINS = [[0, 8], [1, 7], [2, 6], [3, 5]];

/** Where the whites and the pairs out before the break start (one of each twin; the other is turned 180 degrees). */
export interface PoolStarts { white: [number, number]; pairs: [number, number][] }
/** The out-before-the-break pairs: a solid and its stripe each. */
const PAIR_NUMS = [[3, 11], [2, 10], [7, 15]];

/** The balls as a round starts. */
export function poolBalls(starts: PoolStarts): { balls: PoolBall[]; rackIdx: number[]; eight: number } {
  const balls: PoolBall[] = [];
  const add = (n: number, kind: PoolBall['kind'], at: P, rack = false) => { balls.push({ n, kind, at, twin: -1, rack }); return balls.length - 1; };
  const pair = (n1: number, n2: number, kind: PoolBall['kind'], at: P) => {
    const a = add(n1, kind, at), b = add(n2, kind, rot(at));
    balls[a].twin = b; balls[b].twin = a;
  };
  pair(0, 0, 'cueball', { x: starts.white[0], z: starts.white[1] }); // the whites: 0 and 1
  starts.pairs.forEach((q, i) => pair(PAIR_NUMS[i][0], PAIR_NUMS[i][1], 'ball', { x: q[0], z: q[1] }));
  const eight = add(8, 'eightball', { x: 0, z: 0 }, true);
  balls[eight].twin = eight;
  const rackIdx = POOL_RACK.map((b) => (b.n === 8 ? eight : add(b.n, 'ball', { x: b.x, z: b.z }, true)));
  for (const [a, b] of RACK_TWINS) { balls[rackIdx[a]].twin = rackIdx[b]; balls[rackIdx[b]].twin = rackIdx[a]; }
  return { balls, rackIdx, eight };
}

export const poolSlotTick = (k: number) => POOL_HALL.first + k * POOL_HALL.every;
const unit = (u: [number, number]) => { const l = Math.sqrt(u[0] * u[0] + u[1] * u[1]); return { x: u[0] / l, z: u[1] / l }; };

/** Where a shot's white goes (it stops dead where it meets the ball) and the struck ball's route. */
export function shotPaths(balls: PoolBall[], s: PoolShot) {
  const O = balls[s.x].at, u = unit(s.u);
  const ghost = { x: O.x - u.x * TOUCH, z: O.z - u.z * TOUCH };
  return { cue: [balls[s.w].at, ghost], route: poolRoll(O, u, s.len).pts };
}

/** The break's paths: the white's into the point, and each racked ball's (from its spot) out to its end. */
export function breakPaths(balls: PoolBall[], rackIdx: number[], b: PoolBreak) {
  const apex = POOL_RACK[b.a], C = balls[b.w].at, l = dist(C, apex);
  const hit = { x: apex.x - ((apex.x - C.x) / l) * TOUCH, z: apex.z - ((apex.z - C.z) / l) * TOUCH };
  const flights = b.ends.flatMap(({ a, e }) => {
    const twin = RACK_TWINS.find((t) => t[0] === a)?.[1] ?? RACK_TWINS.find((t) => t[1] === a)![0];
    const pa = POOL_RACK[a], pb = POOL_RACK[twin], end = { x: e[0], z: e[1] };
    return [{ i: rackIdx[a], pts: [{ x: pa.x, z: pa.z }, end] }, { i: rackIdx[twin], pts: [{ x: pb.x, z: pb.z }, rot(end)] }];
  });
  return { cue: [C, hit], flights };
}

/** Play a round's shots (POOL_SCRIPT) into each ball's rolls. `onShot` sees the table before each shot (the tests check it). */
export interface PoolScript { starts: PoolStarts; shots: (PoolShot | null)[]; brk: PoolBreak }
export function playScript(script: PoolScript, onShot?: (k: number, balls: PoolBall[]) => void) {
  const H = POOL_HALL;
  const { balls, rackIdx } = poolBalls(script.starts);
  const rolls: PoolRollDef[][] = balls.map(() => []);
  const put = (i: number, t0: number, pts: P[], v: number, steady: boolean, warn: number) => {
    rolls[i].push({ t0, pts, v, steady, warn });
    balls[i].at = pts[pts.length - 1];
  };
  for (let k = 0; k < H.slots; k++) {
    onShot?.(k, balls);
    const t0 = poolSlotTick(k);
    if (k === H.breakSlot) {
      const { cue, flights } = breakPaths(balls, rackIdx, script.brk);
      const tb = Math.ceil((routeLen(cue) / H.breakSpeed) * 60);
      put(script.brk.w, t0, cue, H.breakSpeed, true, H.breakWarn);
      put(balls[script.brk.w].twin, t0, rotPts(cue), H.breakSpeed, true, H.breakWarn);
      for (const f of flights) { put(f.i, t0 + tb, f.pts, H.speed, false, H.breakWarn + tb); balls[f.i].rack = false; }
      for (const b of balls) b.rack = false; // the 8 stays on its spot in the middle (it's its own twin)
      continue;
    }
    const s = script.shots[k];
    if (!s) continue;
    const { cue, route } = shotPaths(balls, s);
    const tc = Math.ceil((routeLen(cue) / H.cueSpeed) * 60);
    put(s.w, t0, cue, H.cueSpeed, true, H.warn);
    put(balls[s.w].twin, t0, rotPts(cue), H.cueSpeed, true, H.warn);
    put(s.x, t0 + tc, route, H.speed, false, H.warn + tc);
    put(balls[s.x].twin, t0 + tc, rotPts(route), H.speed, false, H.warn + tc);
  }
  return { balls, rolls };
}

// ---------------------------------------------------------------- the checks (the search tool and the tests)

/**
 * Is a route clear of resting balls, cover, pockets and the spots players stand on? Each resting
 * ball may touch it (not overlap) up to `skip` meters along: the one it was hit by, its neighbours
 * in the rack. A rolling ball never crosses a start, respawn or power-up spot, and keeps a player's
 * width (0.9 m) off every piece of cover.
 */
export function clearOf(route: P[], rest: { at: P; skip: number }[]) {
  for (const { p, s } of samples(route)) {
    for (const b of rest) if (dist(p, b.at) < (s > b.skip ? POOL_CLEAR : TOUCH - 0.01)) return false;
    for (const b of POOL_COVER) if (Math.abs(p.x - b.x) < b.w / 2 + R + 0.15 && Math.abs(p.z - b.z) < b.d / 2 + R + 0.15) return false;
    for (const b of POOL_POCKETS) if (toRect(p, b) < R + 0.3) return false;
    for (const k of SPOTS) if (Math.abs(p.x - k.x) < R + 0.72 && Math.abs(p.z - k.z) < R + 0.72) return false;
  }
  return true;
}
/** Do two routes rolling at the same time keep clear (past the first `skipA` / `skipB` meters)? */
export function apart(a: P[], b: P[], skipA = 0, skipB = 0) {
  const sb = samples(b, 0.4).filter((q) => q.s >= skipB);
  for (const { p, s } of samples(a, 0.4)) {
    if (s < skipA) continue;
    for (const q of sb) if (dist(p, q.p) < POOL_CLEAR) return false;
  }
  return true;
}
/** Where a ball may come to rest: off the start, respawn and power-up spots. */
export const restsWell = (p: P) => KEEPS.every((k) => dist(p, k) >= KEEP) && POOL_SPOTS.powerPads.every((k) => dist(p, k) >= KEEP_PAD);

/** Is this shot fine on this table: everything clear, the white coming at the ball from behind (at most 60 degrees off)? */
export function shotOk(balls: PoolBall[], s: PoolShot) {
  const { cue, route } = shotPaths(balls, s);
  const cl = routeLen(cue), u = unit(s.u);
  if (cl < 1 || cl > 20) return false;
  if (((cue[1].x - cue[0].x) * u.x + (cue[1].z - cue[0].z) * u.z) / cl < 0.5) return false;
  const end = route[route.length - 1];
  if (!restsWell(cue[1]) || !restsWell(end) || dist(end, rot(end)) < POOL_CLEAR + 1 || dist(cue[1], rot(cue[1])) < POOL_CLEAR) return false;
  const moving = new Set([s.w, s.x, balls[s.w].twin, balls[s.x].twin]);
  const rest = balls.map((b, i) => (moving.has(i) ? null : { at: b.at, skip: -1 })).filter((b): b is { at: P; skip: number } => !!b);
  if (!clearOf(cue, rest)) return false;
  if (!clearOf(route, [...rest, { at: cue[1], skip: 0.3 }])) return false;
  const cue2 = rotPts(cue), route2 = rotPts(route);
  return apart(cue, cue2) && apart(route, route2) && apart(route, cue2) && apart(cue, route2, 0, 0)
    && clearOf(route, [{ at: cue2[1], skip: -1 }]);
}

/** Two racked balls flying out at once (same start speed, each slowing evenly to its own end): never overlapping, tick by tick. */
function flyApart(a: P[], b: P[]) {
  const v = POOL_HALL.speed / 60, la = dist(a[0], a[1]), lb = dist(b[0], b[1]);
  const Ta = (2 * la) / v, Tb = (2 * lb) / v;
  const at = (f: P[], l: number, T: number, t: number) => { const k = t >= T ? 1 : (l * (1 - (1 - t / T) * (1 - t / T))) / l; return { x: f[0].x + (f[1].x - f[0].x) * k, z: f[0].z + (f[1].z - f[0].z) * k }; };
  for (let t = 1; t <= Math.max(Ta, Tb) + 1; t++) if (dist(at(a, la, Ta, t), at(b, lb, Tb, t)) < TOUCH) return false;
  return true;
}

/** Is the break fine: the white's way into its racked ball clear, and every flight clear of the rest and of each other? */
export function breakOk(balls: PoolBall[], rackIdx: number[], eight: number, b: PoolBreak, upTo = b.ends.length) {
  const C = balls[b.w].at, l = dist(C, POOL_RACK[b.a]);
  if (l < TOUCH + 1 || l > 14) return false;
  const { cue, flights } = breakPaths(balls, rackIdx, { ...b, ends: b.ends.slice(0, upTo) });
  const w2 = balls[b.w].twin, hitBall = rackIdx[b.a], hitTwin = balls[hitBall].twin;
  const rest = balls.map((x, i) => (i === b.w || i === w2 || i === hitBall || i === hitTwin ? null : { at: x.at, skip: -1 })).filter((x): x is { at: P; skip: number } => !!x);
  if (!clearOf(cue, rest) || !apart(cue, rotPts(cue))) return false;
  // Flying out: clear of what isn't racked, the 8 and the whites where they stopped (each touches a racked ball at the start).
  const out = balls.map((x, i) => (x.rack || i === b.w || i === w2 ? null : { at: x.at, skip: -1 })).filter((x): x is { at: P; skip: number } => !!x);
  const after = [...out, { at: balls[eight].at, skip: 0.3 }, { at: cue[1], skip: 0.3 }, { at: rot(cue[1]), skip: 0.3 }];
  for (let i = 0; i < flights.length; i++) {
    const f = flights[i].pts, e = f[1];
    if (!restsWell(e) || !clearOf(f, after)) return false;
    for (let j = 0; j < i; j++) if (!flyApart(f, flights[j].pts)) return false;
  }
  return true;
}

// ---------------------------------------------------------------- keys

/** Keys for a ball: still until each roll, then along its route (steady, or slowing evenly to rest). */
function ballKeys(start: P, rolls: PoolRollDef[]) {
  const q = (v: number) => Math.round(v * 1000) / 1000 || 0;
  const keys: NonNullable<MoverDef['keys']> = [{ t: 0, x: q(start.x), z: q(start.z) }];
  const hits: NonNullable<MoverDef['hits']> = [];
  const warns: { t: number; warn: number }[] = [];
  for (const r of rolls) {
    const at: number[] = [0];
    for (let i = 1; i < r.pts.length; i++) at.push(at[i - 1] + dist(r.pts[i - 1], r.pts[i]));
    const total = at[at.length - 1];
    const T = r.steady ? (total / r.v) * 60 : (2 * total / r.v) * 60;
    const along = (tau: number) => (r.steady ? (total * tau) / T : total * (1 - (1 - tau / T) * (1 - tau / T)));
    const tauOf = (s: number) => (r.steady ? (T * s) / total : T * (1 - Math.sqrt(Math.max(0, 1 - s / total))));
    const point = (s: number): P => {
      for (let i = 1; i < r.pts.length; i++) {
        if (s <= at[i] || i === r.pts.length - 1) {
          const a = r.pts[i - 1], c = r.pts[i], k = at[i] > at[i - 1] ? Math.min(1, (s - at[i - 1]) / (at[i] - at[i - 1])) : 1;
          return { x: a.x + (c.x - a.x) * k, z: a.z + (c.z - a.z) * k };
        }
      }
      return r.pts[r.pts.length - 1];
    };
    if (keys[keys.length - 1].t < r.t0) keys.push({ t: r.t0, x: q(r.pts[0].x), z: q(r.pts[0].z) });
    hits.push({ t: r.t0, speed: r.v, cue: true }); // the clack: the cue on a white, a white on a ball
    warns.push({ t: r.t0, warn: r.warn });
    const taus: number[] = [];
    for (let tau = 3; tau < T; tau += 3) taus.push(tau);
    for (let i = 1; i < r.pts.length - 1; i++) {
      const tau = tauOf(at[i]); // when it reaches the cushion
      taus.push(tau);
      hits.push({ t: Math.round(r.t0 + tau), speed: r.steady ? r.v : r.v * (1 - tau / T), cue: false });
    }
    taus.sort((u, v) => u - v);
    for (const tau of taus) { const p = point(along(tau)); keys.push({ t: r.t0 + tau, x: q(p.x), z: q(p.z) }); }
    const end = r.pts[r.pts.length - 1];
    keys.push({ t: r.t0 + Math.ceil(T), x: q(end.x), z: q(end.z) });
  }
  const last = keys[keys.length - 1];
  keys.push({ t: POOL_HALL.period - 1, x: last.x, z: last.z });
  return { keys, hits, warns };
}

/** The 8 Ball map's movers: every ball, playing POOL_SCRIPT from the start of each round. */
export function poolMovers(script: PoolScript): MoverDef[] {
  const start = poolBalls(script.starts).balls.map((b) => b.at);
  const { balls, rolls } = playScript(script);
  return balls.map((b, i) => {
    const { keys, hits, warns } = ballKeys(start[i], rolls[i]);
    return {
      kind: b.kind, variant: b.n, len: 2 * R, wid: 2 * R, h: 2 * R,
      path: [start[i]], closed: false, period: POOL_HALL.period, offset: 0, once: true, bump: 1.1,
      keys, hits, warns,
    };
  });
}
