// Works out every shot of an 8 Ball round (the two whites, the break) and writes src/sim/poolScript.ts.
//   npx vite-node tools/pool-shots.ts [seed]
// The game only replays the script (sim/poolShots.ts playScript); tests/maps.test.ts checks it again.
import { writeFileSync } from 'fs';
import { POOL_HALL, POOL_RACK, RACK_TWINS, poolBalls, shotOk, breakOk, shotPaths, breakPaths, restsWell, clearOf, type PoolBall, type PoolShot, type PoolBreak, type PoolStarts } from '../src/sim/poolShots';

const seed = +(process.argv[2] ?? 8);
let a = seed >>> 0;
const rand = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const r4 = (v: number) => Math.round(v * 10000) / 10000 || 0;
const DIRS: [number, number][] = Array.from({ length: 72 }, (_, i) => [r4(Math.cos((i * Math.PI) / 36)), r4(Math.sin((i * Math.PI) / 36))]);
type P = { x: number; z: number };
const rot = (p: P): P => ({ x: -p.x || 0, z: -p.z || 0 });
const dist = (p: P, q: P) => Math.hypot(p.x - q.x, p.z - q.z);

// Starting spots: random open ones (one of each twin), tried until a whole round of shots works out.
function pickStarts(): PoolStarts {
  const taken: P[] = [];
  const open = (p: P) => restsWell(p) && clearOf([p, p], []) && Math.hypot(p.x, p.z) > 6 && dist(p, rot(p)) > 4 && taken.every((q) => dist(p, q) > 3.5 && dist(p, rot(q)) > 3.5);
  const one = (): [number, number] => {
    for (;;) {
      const p = { x: Math.round((rand() * 36 - 18) * 10) / 10, z: Math.round((rand() * 19 - 9.5) * 10) / 10 };
      if (open(p)) { taken.push(p); return [p.x, p.z]; }
    }
  };
  return { white: one(), pairs: [one(), one(), one()] };
}
let starts = pickStarts();
let { balls, rackIdx, eight } = poolBalls(starts);
let shots: (PoolShot | null)[] = Array(POOL_HALL.slots).fill(null);
let last = -1;

function candidates(): { s: PoolShot; score: number }[] {
  const out: { s: PoolShot; score: number }[] = [];
  for (let x = 0; x < balls.length; x++) {
    if (balls[x].kind !== 'ball' || balls[x].rack) continue;
    for (const u of DIRS) for (let len = 6; len <= 25; len += 1) {
      const s: PoolShot = { w: 0, x, u, len };
      if (!shotOk(balls, s)) continue;
      const { cue, route } = shotPaths(balls, s);
      const cl = dist(cue[0], cue[1]);
      const cut = ((cue[1].x - cue[0].x) * u[0] + (cue[1].z - cue[0].z) * u[1]) / cl;
      const mid = Math.min(...route.map((p) => Math.hypot(p.x * 0.6, p.z)));
      const again = x === last || balls[x].twin === last ? 3.5 : 0;
      out.push({ s, score: cut * 2 - Math.abs(cl - 4.5) * 0.3 + len * 0.08 - mid * 0.15 - again + rand() * 1.2 });
    }
  }
  return out.sort((p, q) => q.score - p.score);
}
function apply(s: PoolShot) {
  const { cue, route } = shotPaths(balls, s);
  const set = (i: number, p: P) => { balls[i].at = p; };
  set(s.w, cue[1]); set(balls[s.w].twin, rot(cue[1]));
  set(s.x, route[route.length - 1]); set(balls[s.x].twin, rot(route[route.length - 1]));
}
const snap = () => balls.map((b) => ({ ...b.at }));
const restore = (s: P[]) => s.forEach((p, i) => { balls[i].at = { ...p }; });

function endsFor(w: number, hitAt: number, ends: PoolBreak['ends'], ai: number, bi: number) {
  const pa = POOL_RACK[ai], pb = POOL_RACK[bi];
  const la = Math.hypot(pa.x, pa.z) || 1, lb = Math.hypot(pb.x, pb.z) || 1;
  const out: { e: [number, number]; score: number }[] = [];
  for (let x = -17; x <= 17; x += 0.5) for (let z = -8; z <= 8; z += 0.5) {
    const e = { x, z }, l1 = dist(pa, e), l2 = dist(pb, rot(e));
    if (l1 < 5 || l1 > 15 || l2 < 5 || l2 > 15 || !restsWell(e) || dist(e, rot(e)) < 4) continue;
    const al = ((e.x - pa.x) * pa.x / la + (e.z - pa.z) * pa.z / la) / l1, bl = ((-e.x - pb.x) * pb.x / lb + (-e.z - pb.z) * pb.z / lb) / l2;
    if (al < 0 || bl < -0.2) continue;
    if (!breakOk(balls, rackIdx, eight, { w, a: hitAt, ends: [...ends, { a: ai, e: [x, z] }] })) continue;
    const spread = Math.min(7, ...ends.flatMap((o) => [dist(e, { x: o.e[0], z: o.e[1] }), dist(e, rot({ x: o.e[0], z: o.e[1] }))]), ...balls.filter((q) => !q.rack && q.kind !== 'cueball').map((q) => dist(e, q.at)));
    out.push({ e: [x, z], score: (al + bl) * 1.5 + spread * 0.6 - Math.abs(l1 - 9) * 0.15 + rand() * 0.8 });
  }
  return out.sort((p, q) => q.score - p.score);
}
let breakTries = 0;
function placeEnds(w: number, hitAt: number, ends: PoolBreak['ends'], i: number): PoolBreak['ends'] | null {
  if (i === RACK_TWINS.length) return ends;
  if (++breakTries > 400) return null;
  const [ai, bi] = RACK_TWINS[i];
  for (const c of endsFor(w, hitAt, ends, ai, bi).slice(0, 4)) {
    const got = placeEnds(w, hitAt, [...ends, { a: ai, e: c.e }], i + 1);
    if (got) return got;
  }
  return null;
}
function findBreak(): PoolBreak | null {
  for (const w of [0, 1]) for (const hitAt of [0, 1, 2, 3, 5, 6, 7, 8]) {
    if (!breakOk(balls, rackIdx, eight, { w, a: hitAt, ends: [] })) continue;
    breakTries = 0;
    const ends = placeEnds(w, hitAt, [], 0);
    if (ends) return { w, a: hitAt, ends };
    if (process.env.V) console.log("break fail", w, hitAt, breakTries);
  }
  return null;
}

let brk: PoolBreak | null = null;
function search(k: number): boolean {
  if (k === POOL_HALL.breakSlot) {
    brk = findBreak();
    return !!brk;
  }
  const before = snap(), lastBefore = last;
  const cs0 = candidates(); if (process.env.V) console.log("slot", k, cs0.length);
  for (const c of cs0.slice(0, 8)) {
    apply(c.s); shots[k] = c.s; last = c.s.x;
    if (search(k + 1)) return true;
    restore(before); shots[k] = null; last = lastBefore;
  }
  return false;
}
let attempt = 0;
for (;;) {
  if (search(0)) break;
  if (++attempt > 300) throw new Error('no run of shots leads to a break');
  starts = pickStarts(); ({ balls, rackIdx, eight } = poolBalls(starts)); shots = Array(POOL_HALL.slots).fill(null); last = -1;
}
console.log('starts found after', attempt, 'tries');
// The break, then every shot after it: the best each time.
const { flights, cue } = breakPaths(balls, rackIdx, brk!);
const w2 = balls[brk!.w].twin;
balls[brk!.w].at = cue[1]; balls[w2].at = rot(cue[1]);
for (const f of flights) balls[f.i].at = f.pts[1];
for (const b of balls as PoolBall[]) b.rack = false;
let tries = 0;
function after(k: number): boolean {
  if (k === POOL_HALL.slots) return true;
  if (++tries > 20000) return false;
  const before = snap(), lastBefore = last;
  for (const c of candidates().slice(0, 4)) {
    apply(c.s); shots[k] = c.s; last = c.s.x;
    if (after(k + 1)) return true;
    restore(before); shots[k] = null; last = lastBefore;
  }
  return false;
}
if (!after(POOL_HALL.breakSlot + 1)) throw new Error('no full run of shots after the break (try another seed)');
const text = `// Written by tools/pool-shots.ts (seed ${seed}): every shot of an 8 Ball round. Don't edit by hand; run the tool.
import type { PoolScript } from './poolShots';

export const POOL_SCRIPT: PoolScript = ${JSON.stringify({ starts, shots, brk })};
`;
writeFileSync(new URL('../src/sim/poolScript.ts', import.meta.url), text);
console.log('shots', shots.filter(Boolean).length, 'of', POOL_HALL.slots - 1, 'break white', brk!.w);
