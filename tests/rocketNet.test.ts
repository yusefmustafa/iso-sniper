import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { BotBrain } from '../src/bot/brain';
import { loopbackMesh } from '../src/net/mesh';
import { RollbackSession } from '../src/net/rollback';
import { SPAWN_WEIGHTS, MATCH_SPAWN_KINDS } from '../src/sim/powerups';
import { createGame } from '../src/sim/sim';
import type { MatchRules, SimEvent } from '../src/sim/types';

/**
 * Rocket Launcher desync check (2026-12-05): bots on every peer, every power-up a rocket and one
 * every few seconds, over lossy laggy links. Every peer must hash the same confirmed frames.
 */
const lcg = (seed: number) => { let r = seed; return () => ((r = (r * 16807) % 2147483647) / 2147483647); };
const saved = { ...SPAWN_WEIGHTS };
// The bot brains roll Math.random; seed it so the run is the same every time (unseeded, a 6-player run
// sometimes saw no rocket fired at all and failed the "at least one" check).
beforeAll(() => { for (const k of MATCH_SPAWN_KINDS) SPAWN_WEIGHTS[k] = k === 'rocket' ? 1 : 0; vi.spyOn(Math, 'random').mockImplementation(lcg(20261213)); });
afterAll(() => { for (const k of MATCH_SPAWN_KINDS) delete SPAWN_WEIGHTS[k]; Object.assign(SPAWN_WEIGHTS, saved); vi.restoreAllMocks(); });

function play(n: number, rules: MatchRules, frames: number, map = 'range') {
  const cfg = { ...config, pickupFirstDelay: 1, pickupInterval: 2.5, padMax: 2, padRestock: 2.5 };
  const net = loopbackMesh(n, { latencyMs: 45, jitterMs: 15, loss: 0.04, random: lcg(n * 31 + (rules.teams ? 7 : 0)) });
  const clock = () => net.now;
  const sessions = net.meshes.map((m, i) => new RollbackSession(createGame({ seed: 11 + n, players: n, rules: { ...rules, map } }), { self: m.selfId, host: net.ids[0], owners: net.ids, local: i }, m, cfg, { clock }));
  const brains = sessions.map(() => new BotBrain('hard'));
  let rockets = 0, blasts = 0, kills = 0, broke = 0;
  const count = (ev: SimEvent[]) => { for (const e of ev) { if (e.type === 'rocket') rockets++; if (e.type === 'coverBroken') broke += e.boxes.length; if (e.type === 'rocketBlast') { blasts++; kills += e.hits.length; } } };
  for (let i = 0; i < frames; i++) {
    sessions.forEach((s, k) => { const ev = s.tick({ ...brains[k].think(s.state, s.local, cfg), start: false }); if (k === 0) count(ev); });
    net.advance(1000 / 60);
  }
  for (let i = 0; i < 90; i++) { sessions.forEach((s, k) => s.tick({ ...brains[k].think(s.state, s.local, cfg), start: false, fire: false })); net.advance(1000 / 60); }
  const [a, ...rest] = sessions;
  let common = 0;
  for (const [f, h] of a.hashes.local) if (rest.every((b) => b.hashes.local.get(f) === h)) common++;
  return { sessions, common, rockets, blasts, kills, broke };
}

describe('Rocket Launcher online (bots, rollback)', () => {
  const blitz: MatchRules = { mode: 'blitz', hp: 3, minutes: 1 };
  for (const [n, rules, label] of [
    [2, blitz, '1v1'],
    [4, blitz, '4 players'],
    [6, blitz, '6 players'],
    [6, { ...blitz, teams: 3, team: [0, 1, 2, 0, 1, 2] }, '6 players, 3 teams'],
    [4, { ...blitz, teams: 3, team: [0, 0, 1, 1] }, '2v2 teams'],
  ] as const) {
    it(`${label}: every peer stays in sync while rockets fly`, () => {
      const r = play(n, rules as MatchRules, 3000);
      for (const s of r.sessions) expect(s.stats.desyncFrame, 'desync').toBeNull();
      expect(r.common, 'matching hashes').toBeGreaterThan(5);
      expect(r.rockets, 'rockets fired (bots are random: at least one)').toBeGreaterThan(0);
      console.log(`${label}: ${r.rockets} rockets, ${r.blasts} blasts, ${r.kills} caught, ${r.broke} cover broken, ${r.common} matching hashes`);
    }, 120000);
  }

  for (const map of ['highrise', 'airport', 'train', 'temple', 'west', 'lab', 'pool', 'heist', 'mansion', 'garden', 'venice']) {
    it(`4 players on ${map}: in sync`, () => {
      const r = play(4, { mode: 'blitz', hp: 3, minutes: 1 }, 2400, map);
      for (const s of r.sessions) expect(s.stats.desyncFrame, 'desync').toBeNull();
      expect(r.common, 'matching hashes').toBeGreaterThan(5);
      console.log(`${map}: ${r.rockets} rockets, ${r.blasts} blasts, ${r.kills} caught, ${r.broke} cover broken`);
    }, 120000);
  }
});
