// Usage: npx vite-node tools/pad-balance/pads.ts   Env: PLAYERS (2,4,6), SEEDS (6), MAPS (range,highrise,airport,train,temple,west), INTERVAL (s), FIRST (s), TIMERS (0/1), RESTOCK (s)
// Headless bot Blitz games (the first 1:15 game only): how many power-ups the pads give out per game, how long
// one waits on its pad before someone takes it, and how long the pads sit empty. For balancing the pad timer
// (yusef 2026-12-06).
import { config as cfg } from '../../src/config';
import { BotBrain } from '../../src/bot/brain';
import { createGame, step } from '../../src/sim/sim';

if (process.env.INTERVAL) cfg.pickupInterval = Number(process.env.INTERVAL);
if (process.env.FIRST) cfg.pickupFirstDelay = Number(process.env.FIRST);
if (process.env.TIMERS) cfg.padTimers = Number(process.env.TIMERS);
if (process.env.RESTOCK) cfg.padRestock = Number(process.env.RESTOCK);
const counts = (process.env.PLAYERS ?? '2,4,6').split(',').map(Number);
const seeds = Number(process.env.SEEDS ?? 6);
const maps = (process.env.MAPS ?? 'range,highrise,airport,train,temple,west').split(',');
const T = cfg.tickRate;
const GAME = 75 * T;

for (const n of counts) {
  let spawned = 0, taken = 0, waitSum = 0, games = 0, perPlayerMax = 0;
  for (const map of maps) for (let seed = 1; seed <= seeds; seed++) {
    const g = createGame({ seed: seed * 7919 + n, players: n, rules: { mode: 'blitz', hp: 3, minutes: 1.25, map } }, cfg);
    g.phase = 'playing';
    const bots = g.players.map(() => new BotBrain('normal'));
    const born = new Map<number, number>();
    const got = new Array(n).fill(0);
    for (let i = 0; i < GAME && g.phase === 'playing'; i++) {
      const before = new Set(g.pickups.map((k) => k.id));
      step(g, bots.map((b, k) => b.think(g, k, cfg)), cfg);
      for (const k of g.pickups) if (!before.has(k.id) && !born.has(k.id)) { born.set(k.id, i); spawned++; }
      for (const e of g.events) if (e.type === 'pickup') {
        taken++; got[e.player]++;
        const id = [...born.keys()].find((id) => !g.pickups.some((k) => k.id === id));
        if (id !== undefined) { waitSum += i - born.get(id)!; born.delete(id); }
      }
    }
    perPlayerMax += Math.max(...got);
    games++;
  }
  console.log(`${n}p: ${(spawned / games).toFixed(1)} spawned/game, ${(taken / games).toFixed(1)} taken/game, `
    + `${(taken / games / n).toFixed(2)} per player, top player ${(perPlayerMax / games).toFixed(1)}/game, waits on pad ${(waitSum / Math.max(1, taken) / T).toFixed(1)} s avg`);
}
