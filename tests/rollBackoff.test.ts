import { describe, expect, it } from 'vitest';
import { config as base, type Config } from '../src/config';
import { createGame, step } from '../src/sim/sim';
import { emptyCommand, type Command, type GameState } from '../src/sim/types';

// Roll back-off test (yusef 2026-12-05, F2 'Roll back-off'): rolls taken back to back get shorter
// with longer cooldowns; a roll left ready for a while is fresh again. Off by default.
const T = base.tickRate;
const MILD: Partial<Config> = { rollStale: 1, rollStaleMax: 3, rollStaleWindow: 0.6, rollStaleDistance: 0.1, rollStaleCooldown: 0.5 };

function setup(cfg: Config) {
  const g = createGame({ seed: 3, players: 2, rules: { mode: 'hp', hp: 3, minutes: 9, map: 'range' } }, cfg);
  g.arena = { ...g.arena, width: 400, depth: 400, boxes: [], movers: undefined, holes: undefined };
  g.phase = 'playing'; g.phaseTicks = 1e9; g.pickups = []; g.pickupClock = -1e9;
  g.players[0].x = 0; g.players[0].z = 0; g.players[1].x = 100; g.players[1].z = 100;
  return g;
}

/** Roll along +x every time a roll can go, for `secs`; returns each roll's distance and the cooldown after it. */
function spam(cfg: Config, secs: number, gapSecs = 0) {
  const g: GameState = setup(cfg);
  const p = g.players[0];
  const rolls: { dist: number; cd: number }[] = [];
  let startX = 0, wait = 0;
  for (let i = 0; i < secs * T; i++) {
    const ready = p.stance !== 'roll' && p.rollCooldownTicks === 0;
    if (ready && wait > 0) wait--;
    const c: Command = { ...emptyCommand(), moveX: 0.01, roll: ready && wait === 0 && i % 2 === 0 };
    const was = p.stance;
    step(g, [c, emptyCommand()], cfg);
    if (was !== 'roll' && p.stance === 'roll') startX = p.x - p.vx / T;
    if (was === 'roll' && p.stance !== 'roll') { rolls.push({ dist: p.x - startX, cd: p.rollCooldownTicks / T }); wait = Math.round(gapSecs * T); }
  }
  return rolls;
}

describe('roll back-off', () => {
  it('is off by default: every roll the same', () => {
    expect(base.rollStale).toBe(0);
    const r = spam(base, 5);
    expect(r.length).toBeGreaterThanOrEqual(4);
    for (const x of r) { expect(x.dist).toBeCloseTo(r[0].dist, 1); expect(x.cd).toBeCloseTo(base.rollCooldown, 1); }
  });

  it('mild: back-to-back rolls get shorter and their cooldowns grow x1.5 up to level 3', () => {
    const cfg = { ...base, ...MILD } as Config;
    const r = spam(cfg, 8);
    const fresh = spam(base, 2)[0];
    expect(r[0].dist).toBeCloseTo(fresh.dist, 1); // the first roll is untouched
    expect(r[0].cd).toBeCloseTo(0.7, 1);
    expect(r[1].dist).toBeLessThan(r[0].dist * 0.95);
    expect(r[1].cd).toBeCloseTo(1.05, 1);
    expect(r[2].cd).toBeCloseTo(1.575, 1);
    expect(r[3].cd).toBeCloseTo(2.3625, 1);
    expect(r[4].cd).toBeCloseTo(2.3625, 1); // capped
  });

  it('mild: a roll left ready long enough between uses stays fresh', () => {
    const cfg = { ...base, ...MILD } as Config;
    const r = spam(cfg, 8, 0.65);
    for (const x of r) expect(x.cd).toBeCloseTo(0.7, 1);
  });
});
