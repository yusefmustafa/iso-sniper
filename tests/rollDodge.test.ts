import { describe, expect, it } from 'vitest';
import { config as base, type Config } from '../src/config';
import { aimThrough, createGame, step } from '../src/sim/sim';
import { emptyCommand, type GameState } from '../src/sim/types';

// Roll i-frames (yusef 2026-12-05, design review item 2): the first 0.12 s of a roll dodge shots;
// the roll is 4.5 m (was 5.25 m).
const T = base.tickRate;

function setup(cfg: Config) {
  const g = createGame({ seed: 3, players: 2, rules: { mode: 'hp', hp: 3, minutes: 9, map: 'range' } }, cfg);
  g.arena = { ...g.arena, width: 400, depth: 400, boxes: [], movers: undefined, holes: undefined };
  g.phase = 'playing'; g.phaseTicks = 1e9; g.pickups = []; g.pickupClock = -1e9;
  for (const p of g.players) { p.invulnTicks = 0; p.vx = 0; p.vz = 0; }
  g.players[0].x = 0; g.players[0].z = 0; g.players[1].x = 8; g.players[1].z = 0;
  return g;
}

/** Target rolls along +z; after `wait` ticks of roll the shooter fires an aimed shot straight at it. Did it hit? */
function shotAtRoll(cfg: Config, wait: number) {
  const g: GameState = setup(cfg);
  const [s, t] = g.players;
  const roll = { ...emptyCommand(), moveZ: 1, roll: true };
  step(g, [emptyCommand(), roll], cfg);
  for (let i = 0; i < wait; i++) step(g, [emptyCommand(), { ...roll, roll: false }], cfg);
  // Aim through where the target is now; it moves a little this tick, the hit pad covers it.
  for (let i = 0; i < 2; i++) {
    step(g, [{ ...emptyCommand(), aimActive: true, aim: aimThrough(s.x, s.z, t.x, t.z + t.vz / T), ads: false, fire: true }, { ...roll, roll: false }], { ...cfg, hipSpreadDeg: 0 });
    const shot = g.events.find((e) => e.type === 'shot') as { hit: number | null } | undefined;
    if (shot) return { hit: shot.hit === 1, hp: t.hp };
  }
  throw new Error('no shot');
}

describe('roll i-frames and distance', () => {
  it('defaults: 0.12 s of i-frames, 4.5 m roll, 0.7 s cooldown', () => {
    expect(base.rollInvulnTime).toBeCloseTo(0.12);
    expect(base.rollDistance).toBeCloseTo(4.5);
    expect(base.rollCooldown).toBeCloseTo(0.7);
  });

  it('a roll travels about 4.5 m', () => {
    const g = setup(base);
    const t = g.players[1];
    const z0 = t.z;
    step(g, [emptyCommand(), { ...emptyCommand(), moveZ: 1, roll: true }], base);
    for (let i = 0; i < base.rollTime * T; i++) step(g, [emptyCommand(), { ...emptyCommand(), moveZ: 0.01 }], base);
    expect(t.z - z0).toBeGreaterThan(4.3);
    expect(t.z - z0).toBeLessThan(4.7);
  });

  it('a shot early in the roll passes through; one after the i-frames hits', () => {
    expect(shotAtRoll(base, 2).hit).toBe(false);
    expect(shotAtRoll(base, 2).hp).toBe(3);
    expect(shotAtRoll(base, 12).hit).toBe(true);
  });

  it('with i-frames off the early shot hits, as before', () => {
    expect(shotAtRoll({ ...base, rollInvulnTime: 0 }, 2).hit).toBe(true);
  });
});
