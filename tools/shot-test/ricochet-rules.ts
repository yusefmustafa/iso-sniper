/**
 * Ricochet bounce rules compared (yusef 2026-12-06: "should ricochet go at a 90 degree angle").
 * Measurement only: it changes no game rules.
 *
 *   node_modules/.bin/vite-node tools/shot-test/ricochet-rules.ts [pairsPerMap] [out.json]
 *
 * For every live map, random shooter/target pairs on open floor with NO straight line between them
 * (so only a bank shot can reach). For each Config.ricochetRule, the real sim's shotPath is swept
 * round all 360 deg in 0.1 deg steps with a loaded Ricochet (2 bounces). Per rule:
 *   possible  - share of pairs where some aim angle banks a kill
 *   window    - total width (deg) of the aim angles that kill (how forgiving an Aimed bank shot is)
 *   hip       - chance a hip shot kills when aimed at the middle of the best kill window
 *               (hip spread: uniform over hipSpreadDeg, as in the sim)
 * Plus sanity checks of the bounce itself (a bounced leg that stops dead at once = a bug).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config as base, type Config } from '../../src/config';
import { createGame, shotPath } from '../../src/sim/sim';
import { rayToWorld } from '../../src/sim/arena';
import type { GameState } from '../../src/sim/types';

const MAPS = ['range', 'highrise', 'airport', 'train', 'temple', 'west', 'lab', 'pool', 'mansion', 'venice']; // not Garden Maze: its hedges are movers that rise and sink
const RULES = ['mirror', 'screen', 'right', 'straight', 'snap45', 'bend'];
const N = Number(process.argv[2] ?? 60);
const OUT = process.argv[3] ?? 'stress-out/ricochet-rules.json';
const STEP = 0.1;

let seedCounter = 7;
function rand() {
  let t = (seedCounter = (seedCounter + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function game(map: string): GameState {
  const g = createGame({ seed: 3, players: 2, rules: { mode: 'blitz', minutes: 1.25, map } as never }, base);
  g.phase = 'playing';
  g.pickups = [];
  // Freeze movers out of the picture (they drive about; the fixed cover is what a bank shot uses).
  const mb = g.arena.moverBase ?? g.arena.boxes.length;
  g.arena = { ...g.arena, boxes: g.arena.boxes.slice(0, mb), movers: undefined, moverBase: undefined };
  return g;
}

const inBox = (b: { x: number; z: number; w: number; d: number }, x: number, z: number, pad: number) =>
  Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad;
function floorSpot(g: GameState): { x: number; z: number } | null {
  const a = g.arena;
  for (let i = 0; i < 200; i++) {
    const x = (rand() - 0.5) * (a.width - 2), z = (rand() - 0.5) * (a.depth - 2);
    if (a.boxes.some((b) => inBox(b, x, z, 0.6))) continue;
    if (a.holes?.some((b) => inBox(b, x, z, 0.6))) continue;
    return { x, z };
  }
  return null;
}

type Res = { possible: number; pairs: number; window: number[]; hip: number[]; deadLegs: number; bounces: number };
const res: Record<string, Record<string, Res>> = {};
const total: Record<string, Res> = {};
for (const r of RULES) total[r] = { possible: 0, pairs: 0, window: [], hip: [], deadLegs: 0, bounces: 0 };

for (const map of MAPS) {
  const g = game(map);
  res[map] = {};
  for (const r of RULES) res[map][r] = { possible: 0, pairs: 0, window: [], hip: [], deadLegs: 0, bounces: 0 };
  let pairs = 0, tries = 0;
  while (pairs < N && tries++ < N * 50) {
    const a = floorSpot(g), b = floorSpot(g);
    if (!a || !b) continue;
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
    if (d < 4 || d > 22) continue;
    if (rayToWorld(g.arena, a.x, a.z, dx / d, dz / d, d) >= d - 0.5) continue; // a straight shot works: skip
    pairs++;
    const [s, t] = g.players;
    s.x = a.x; s.z = a.z; t.x = b.x; t.z = b.z; t.hp = 3; t.invulnTicks = 0;
    RULES.forEach((rule, ri) => {
      const cfg: Config = { ...base, ricochetRule: ri };
      const kill: boolean[] = [];
      const R = res[map][rule];
      for (let k = 0; k < 360 / STEP; k++) {
        const ang = (k * STEP * Math.PI) / 180;
        const p = shotPath(g, 0, a.x, a.z, Math.cos(ang), Math.sin(ang), 0, cfg, false, false, true);
        kill.push(p.hits.some((h) => h.id === 1));
        if (k % 10 === 0 && p.bounces.length) {
          R.bounces += p.bounces.length;
          const last = p.bounces[p.bounces.length - 1];
          if (p.bounces.length < 2 && Math.hypot(p.end.x - last.x, p.end.z - last.z) < 0.05) R.deadLegs++;
        }
      }
      R.pairs++;
      const width = kill.filter(Boolean).length * STEP;
      R.window.push(width);
      if (width > 0) {
        R.possible++;
        // Best window: the longest run of kill angles (wrapping).
        let bestLen = 0, bestMid = 0;
        const n = kill.length;
        for (let i = 0; i < n; i++) {
          if (!kill[i] || kill[(i - 1 + n) % n]) continue;
          let j = i; while (kill[j % n] && j - i < n) j++;
          if (j - i > bestLen) { bestLen = j - i; bestMid = (i + j - 1) / 2; }
        }
        if (bestLen === 0) { bestLen = n; bestMid = 0; }
        // Hip: uniform spread of hipSpreadDeg around the middle.
        const half = base.hipSpreadDeg / 2 / STEP;
        let hit = 0, cnt = 0;
        for (let o = -half; o <= half; o++) { cnt++; if (kill[Math.round(bestMid + o + n) % n]) hit++; }
        R.hip.push(hit / cnt);
      } else R.hip.push(0);
    });
  }
  for (const r of RULES) {
    const R = res[map][r], T = total[r];
    T.possible += R.possible; T.pairs += R.pairs; T.window.push(...R.window); T.hip.push(...R.hip); T.deadLegs += R.deadLegs; T.bounces += R.bounces;
  }
  console.log(map, pairs, RULES.map((r) => `${r} ${(100 * res[map][r].possible / Math.max(1, res[map][r].pairs)).toFixed(0)}%`).join(' '));
}

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const summary = RULES.map((r) => {
  const T = total[r];
  const hitW = T.window.filter((w) => w > 0);
  return {
    rule: r,
    possiblePct: +(100 * T.possible / T.pairs).toFixed(1),
    meanWindowDeg: +mean(hitW).toFixed(2),
    hipKillPct: +(100 * mean(T.hip.filter((_, i) => T.window[i] > 0))).toFixed(1),
    deadLegPct: +(100 * T.deadLegs / Math.max(1, T.bounces)).toFixed(2),
  };
});
console.table(summary);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ summary, perMap: Object.fromEntries(MAPS.map((m) => [m, RULES.map((r) => ({ rule: r, possiblePct: +(100 * res[m][r].possible / Math.max(1, res[m][r].pairs)).toFixed(1), meanWindowDeg: +mean(res[m][r].window.filter((w) => w > 0)).toFixed(2) }))])) }, null, 1));
