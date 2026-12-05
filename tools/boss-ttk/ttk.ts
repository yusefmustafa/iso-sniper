// Usage: npx vite-node tools/boss-ttk/ttk.ts   Env: PLAYERS (2,3,4,6), SEEDS (8), LEVEL (normal), HP (per player override)
// Headless: bots play the Experiment map in Blitz until the boss dies; prints how long it lived (from getting
// out to dying), its health, deaths to it, and the lobby's hit rate on it. Used to tune BEAST.hpPerPlayer
// to about 45 s (yusef 2026-12-05).
import { config as cfg } from '../../src/config';
import { BotBrain, type BotLevel } from '../../src/bot/brain';
import { BEAST } from '../../src/sim/beast';
import { createGame, step } from '../../src/sim/sim';

const counts = (process.env.PLAYERS ?? '2,3,4,6').split(',').map(Number);
const seeds = Number(process.env.SEEDS ?? 8);
const level = (process.env.LEVEL ?? 'normal') as BotLevel;
if (process.env.HP) (BEAST as { hpPerPlayer: number }).hpPerPlayer = Number(process.env.HP);
const T = cfg.tickRate;

for (const n of counts) {
  const lives: number[] = [];
  const causes: Record<string, number> = {};
  let deaths = 0, shots = 0, hits = 0, hp = 0, unfinished = 0;
  for (let seed = 1; seed <= seeds; seed++) {
    const g = createGame({ seed: seed * 7919 + n, players: n, rules: { mode: 'blitz', hp: 3, minutes: 1.25, map: 'lab' } }, cfg);
    g.phase = 'playing';
    const bots = g.players.map(() => new BotBrain(level));
    let out = -1, end = -1;
    for (let i = 0; i < 400 * T && end < 0 && g.phase === 'playing'; i++) {
      step(g, bots.map((b, k) => b.think(g, k, cfg)), cfg);
      const b = g.beast;
      if (b && b.phase === 2 && out < 0) { out = i; hp = b.hpMax; }
      for (const e of g.events) {
        if (out < 0) continue;
        if (e.type === 'shot') shots++;
        if (e.type === 'beast' && e.what === 'hit') hits++;
        if (e.type === 'eliminated') { deaths++; const c = (e as { cause?: string }).cause ?? 'player'; causes[c] = (causes[c] ?? 0) + 1; }
        if (e.type === 'beast' && e.what === 'die') end = i;
      }
    }
    if (end < 0) { unfinished++; continue; }
    lives.push((end - out) / T);
  }
  lives.sort((a, b) => a - b);
  const mean = lives.reduce((a, b) => a + b, 0) / Math.max(1, lives.length);
  console.log(`${n} players, HP ${hp}: mean ${mean.toFixed(1)} s, median ${lives[lives.length >> 1]?.toFixed(1)} s, range ${lives[0]?.toFixed(1)}-${lives[lives.length - 1]?.toFixed(1)} s, `
    + `unfinished ${unfinished}/${seeds}, deaths to it ${(deaths / seeds).toFixed(1)}/game, hit rate ${(100 * hits / Math.max(1, shots)).toFixed(0)}% (${shots} shots), by ${Object.entries(causes).map(([c, k]) => `${c} ${(k / seeds).toFixed(1)}`).join(', ')}`);
}
