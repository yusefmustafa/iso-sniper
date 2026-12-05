// Usage: MAPS=garden,lab SEEDS=40 OUT=x.json npx vite-node tools/map-sight/sight.ts
// Headless 1v1 Blitz games between hard bots, per map: the share of alive time with no living
// enemy in line of sight (the 2026-12-05 design review's "no sight" number), kills per game and
// the mean distance to the nearest enemy. Env: MAPS, SEEDS (games per map, default 40), PLAYERS (2).
import { config as cfg } from '../../src/config';
import { BotBrain } from '../../src/bot/brain';
import { rayToWorld } from '../../src/sim/arena';
import { createGame, step } from '../../src/sim/sim';
import type { GameState } from '../../src/sim/types';
import { writeFileSync } from 'fs';

const maps = (process.env.MAPS ?? 'garden,highrise,lab').split(',');
const seeds = Number(process.env.SEEDS ?? 40);
const n = Number(process.env.PLAYERS ?? 2);
const T = cfg.tickRate;
function los(g: GameState, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz);
  if (d < 1e-6) return true;
  return rayToWorld(g.arena, ax, az, dx / d, dz / d, d) >= d - 0.05;
}
const out: Record<string, { games: number; alive: number; blind: number; kills: number; nearSum: number }> = {};
for (const map of maps) {
  const r = (out[map] = { games: 0, alive: 0, blind: 0, kills: 0, nearSum: 0 });
  for (let s = 0; s < seeds; s++) {
    const g = createGame({ seed: 5000 + s * 7919, players: n, rules: { mode: 'blitz', hp: 3, minutes: 1.25, map } as any }, cfg);
    const bots = Array.from({ length: n }, () => new BotBrain('hard' as any));
    let started = false; r.games++;
    for (let t = 0; t < T * 200; t++) {
      step(g, bots.map((b, i) => b.think(g, i, cfg)), cfg);
      if (g.phase === 'playing') started = true;
      if (started && g.phase !== 'playing' && g.phase !== 'countdown') break;
      if (g.phase !== 'playing') continue;
      for (const e of g.events as any[]) if (e.type === 'eliminated' && e.by !== e.player) r.kills++;
      for (const p of g.players) {
        if (p.hp <= 0) continue;
        const en = g.players.filter((q) => q.id !== p.id && q.hp > 0);
        if (!en.length) continue;
        r.alive++;
        if (!en.some((q) => los(g, p.x, p.z, q.x, q.z))) r.blind++;
        r.nearSum += Math.min(...en.map((q) => Math.hypot(q.x - p.x, q.z - p.z)));
      }
    }
  }
  console.log(`${map.padEnd(10)} games ${r.games}  noSight ${(100 * r.blind / r.alive).toFixed(1)}%  kills/g ${(r.kills / r.games).toFixed(1)}  nearest ${(r.nearSum / r.alive).toFixed(1)} m`);
}
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify(out));
