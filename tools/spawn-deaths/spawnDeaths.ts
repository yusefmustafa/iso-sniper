// Usage: tools/spawn-deaths/run.sh (runs this per map in parallel). Env: MAPS, PLAYERS (2,4), SEEDS, LEVEL (hard), CFG (JSON config overrides), OUT.
// Headless: bots play single Blitz games per map; logs deaths by time since respawn and cause, kills at GO, no-sight time.
import { writeFileSync } from 'fs';
import { config as base, type Config } from '../../src/config';
import { BotBrain, type BotLevel } from '../../src/bot/brain';
import { rayToWorld } from '../../src/sim/arena';
import { createGame, step } from '../../src/sim/sim';
import { MAP_IDS } from '../../src/sim/types';
import type { GameState } from '../../src/sim/types';

const maps = (process.env.MAPS ?? MAP_IDS.join(',')).split(',');
const counts = (process.env.PLAYERS ?? '2,4').split(',').map(Number);
const seeds = Number(process.env.SEEDS ?? 12);
const level = (process.env.LEVEL ?? 'hard') as BotLevel;
const cfg = { ...base, ...JSON.parse(process.env.CFG?.trim() || '{}') } as Config;
const T = cfg.tickRate;

function los(g: GameState, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
  if (d < 1e-6) return true;
  return rayToWorld(g.arena, ax, az, dx / d, dz / d, d) >= d - 0.05;
}
type Death = { map: string; n: number; since: number | null; life: number; first: boolean; cause: string; shotFirst: boolean };
const deaths: Death[] = [];
const games: { map: string; n: number; firstKill: number; aliveSamples: number; noSight: number }[] = [];
for (const map of maps) for (const n of counts) for (let s = 0; s < seeds; s++) {
  const g = createGame({ seed: 1000 + s * 7919 + n, players: n, rules: { mode: 'blitz', hp: 3, minutes: 1.25, map } as any }, cfg);
  const bots = Array.from({ length: n }, () => new BotBrain(level));
  const lifeStart = Array(n).fill(-1), lastSpawn = Array(n).fill(-1), shot = Array(n).fill(false);
  let goTick = -1; const rec = { map, n, firstKill: -1, aliveSamples: 0, noSight: 0 };
  for (let t = 0; t < T * 200; t++) {
    step(g, bots.map((b, i) => b.think(g, i, cfg)), cfg);
    if (g.phase === 'playing' && goTick < 0) { goTick = g.tick; lifeStart.fill(g.tick); }
    if (goTick >= 0 && g.phase !== 'playing' && g.phase !== 'countdown') break;
    if (goTick >= 0 && t % 6 === 0) for (const p of g.players) {
      if (p.hp <= 0) continue;
      rec.aliveSamples++;
      if (!g.players.some((q) => q.id !== p.id && q.hp > 0 && los(g, p.x, p.z, q.x, q.z))) rec.noSight++;
    }
    const ev = g.events as any[];
    for (const e of ev) {
      if (e.type === 'respawn') { lastSpawn[e.player] = lifeStart[e.player] = g.tick; shot[e.player] = false; }
      if (e.type === 'shot' && lastSpawn[e.player] >= 0 && g.tick - lastSpawn[e.player] < 5 * T) shot[e.player] = true;
    }
    for (const e of ev) {
      if (e.type !== 'eliminated') continue;
      const v = e.player;
      if (rec.firstKill < 0) rec.firstKill = (g.tick - goTick) / T;
      let cause = 'shot';
      if (e.by === v) cause = 'env:' + (e.cause ?? '?');
      else if (ev.some((x) => x.type === 'blast' && x.hits.includes(v))) cause = 'grenade';
      else if (ev.some((x) => x.type === 'stormStrike' && x.hits.includes(v))) cause = 'lightning';
      else if (ev.some((x) => x.type === 'tripped' && x.player === v)) cause = 'tripwire';
      const first = lastSpawn[v] < 0;
      deaths.push({ map, n, since: first ? null : (g.tick - lastSpawn[v]) / T, life: (g.tick - lifeStart[v]) / T, first, cause, shotFirst: shot[v] });
    }
  }
  games.push(rec);
}
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ deaths, games }));
else console.log(JSON.stringify({ deaths: deaths.length, games: games.length }));
