// Usage: tools/spawn-deaths/run.sh (runs this per map in parallel). Env: MAPS, PLAYERS (2,4,6), SEEDS, CFG (JSON config overrides), OUT.
// Headless: bots play single Blitz games per map; log deaths by time since respawn and cause.
import { config as base, type Config } from '../../src/config';
import { BotBrain } from '../../src/bot/brain';
import { rayToWorld } from '../../src/sim/arena';
import { createGame, step } from '../../src/sim/sim';
import { MAP_IDS } from '../../src/sim/types';
import type { GameState } from '../../src/sim/types';

const maps = (process.env.MAPS ?? MAP_IDS.filter((m) => !['heist', 'highway'].includes(m)).join(',')).split(',');
const counts = (process.env.PLAYERS ?? '2,4,6').split(',').map(Number);
const seeds = Number(process.env.SEEDS ?? 12);
const cfgOver = JSON.parse(process.env.CFG?.trim() || '{}');
const cfg = { ...base, ...cfgOver } as Config;
const T = cfg.tickRate;

function los(g: GameState, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
  if (d < 1e-6) return true;
  return rayToWorld(g.arena, ax, az, dx / d, dz / d, d) >= d - 0.05;
}
type Death = { map: string; n: number; since: number; cause: string; seenAtSpawn: boolean; distAtSpawn: number; shotFirst: boolean };
const deaths: Death[] = []; const starts: number[] = []; let games = 0;
let respawns = 0; const respByKey: Record<string, number> = {};
for (const map of maps) for (const n of counts) for (let s = 0; s < seeds; s++) {
  games++; if (games % 10 === 0) console.error(map, n, s);
  const g = createGame({ seed: 1000 + s * 7919 + n, players: n, rules: { mode: 'blitz', hp: 3, minutes: 1.25, map } as any }, cfg);
  const bots = Array.from({ length: n }, () => new BotBrain('hard' as any));
  const lastSpawn = Array(n).fill(-1e9); const spawnInfo: any[] = Array(n).fill(null); const shot = Array(n).fill(false);
  let started = false; let goTick = -1;
  for (let t = 0; t < T * 200; t++) {
    const cmds = bots.map((b, i) => b.think(g, i, cfg));
    step(g, cmds, cfg);
    if (g.phase === 'playing' && !started) { started = true; goTick = g.tick; }
    if (started && g.phase !== 'playing' && g.phase !== 'countdown') break;
    for (const e of g.events as any[]) {
      if (e.type === 'respawn') {
        const p = g.players[e.player]; lastSpawn[e.player] = g.tick; shot[e.player] = false; respawns++;
        const k = `${map}/${n}`; respByKey[k] = (respByKey[k] ?? 0) + 1;
        const en = g.players.filter((q) => q.id !== p.id && q.hp > 0);
        spawnInfo[e.player] = { seen: en.some((q) => los(g, q.x, q.z, p.x, p.z)), dist: Math.min(...en.map((q) => Math.hypot(q.x - p.x, q.z - p.z))) };
      }
      if (e.type === 'shot' && g.tick - lastSpawn[e.player] < 5 * T) shot[e.player] = true;
    }
    for (const e of g.events as any[]) {
      if (e.type !== 'eliminated') continue;
      const v = e.player; const since = (g.tick - lastSpawn[v]) / T;
      if (lastSpawn[v] < 0) { starts.push((g.tick - goTick) / T); continue; } // first life of the game
      let cause = 'shot';
      const ev = g.events as any[];
      if (e.by === v) cause = 'env:' + (e.cause ?? '?');
      else if (ev.some((x) => x.type === 'blast' && x.hits.includes(v))) cause = 'grenade';
      else if (ev.some((x) => x.type === 'stormStrike' && x.hits.includes(v))) cause = 'lightning';
      else if (ev.some((x) => x.type === 'tripped' && x.player === v)) cause = 'tripwire';
      else if (ev.some((x) => x.type === 'railBurn' && x.player === v)) cause = 'railTrail';
      else { const sh = ev.find((x) => x.type === 'shot' && x.hits?.includes(v)); if (sh?.railshot) cause = 'railgun'; }
      deaths.push({ map, n, since, cause, seenAtSpawn: spawnInfo[v]?.seen, distAtSpawn: spawnInfo[v]?.dist, shotFirst: shot[v] });
    }
  }
}
const W = [2, 3.5, 5];
const fmt = (x: number) => (100 * x).toFixed(1) + '%';
const row = (label: string, ds: Death[], r: number) => `${label.padEnd(16)} resp ${String(r).padStart(5)} deaths ${String(ds.length).padStart(5)}  ` + W.map((w) => `<${w}s ${fmt(ds.filter((d) => d.since < w).length / Math.max(1, r))}`).join('  ');
console.log(row('ALL', deaths, respawns));
for (const n of counts) console.log(row(`${n}p`, deaths.filter((d) => d.n === n), Object.entries(respByKey).filter(([k]) => k.endsWith('/' + n)).reduce((a, [, v]) => a + v, 0)));
for (const m of maps) console.log(row(m, deaths.filter((d) => d.map === m), Object.entries(respByKey).filter(([k]) => k.startsWith(m + '/')).reduce((a, [, v]) => a + v, 0)));
const early = deaths.filter((d) => d.since < 3.5);
const by: Record<string, number> = {}; for (const d of early) by[d.cause] = (by[d.cause] ?? 0) + 1;
console.log('causes <3.5s:', JSON.stringify(by));
console.log('<3.5s: seen at spawn', early.filter((d) => d.seenAtSpawn).length, '/', early.length, ' victim shot first', early.filter((d) => d.shotFirst).length, ' median dist', early.map((d) => d.distAtSpawn).sort((a, b) => a - b)[early.length >> 1]?.toFixed(1));
const hist: number[] = Array(10).fill(0); for (const d of deaths) if (d.since < 5) hist[Math.floor(d.since * 2)]++;
console.log('hist (0.5s bins to 5s):', hist.join(' '));

console.log('games', games, 'start deaths (first life) <1s', starts.filter((x) => x < 1).length, '<2s', starts.filter((x) => x < 2).length, '<3s', starts.filter((x) => x < 3).length, 'per game');
import { writeFileSync } from 'fs';
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ deaths, starts, games, respByKey, respawns }));
