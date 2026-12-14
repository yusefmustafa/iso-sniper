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

// yusef 2026-12-13: "Tripwire ... should always kill you", rolling across it included.
describe('a roll across a Tripwire', () => {
  /** A wire owned by player 0 along the x axis at z = 0; player 1 rolls +z across it from `from` m short. */
  function rollAcross(cfg: Config, from: number, setUp?: (g: GameState) => void) {
    const g = setup({ ...cfg, tripwireLifetime: 0 });
    g.players[0].x = -30; g.players[0].z = 5;
    g.wires = [{ id: 99, owner: 0, ax: 20, az: 0, bx: -20, bz: 0, len: 40, grown: 40, caught: 0, life: 0 }];
    const t = g.players[1];
    t.x = 0; t.z = -from;
    setUp?.(g);
    const roll = { ...emptyCommand(), moveZ: 1, roll: true };
    let tripped = false;
    step(g, [emptyCommand(), roll], cfg);
    for (let i = 0; i < cfg.rollTime * T + 4; i++) {
      tripped ||= g.events.some((e) => e.type === 'tripped');
      step(g, [emptyCommand(), { ...roll, roll: false }], cfg);
    }
    tripped ||= g.events.some((e) => e.type === 'tripped');
    return { tripped, hp: t.hp };
  }

  it('trips the roller wherever the wire falls in the roll, i-frames included', () => {
    for (const from of [0.6, 0.9, 1.2, 1.6, 2.4, 3.5]) {
      const r = rollAcross(base, from);
      expect(r.tripped, `wire ${from} m ahead`).toBe(true);
      expect(r.hp, `wire ${from} m ahead`).toBe(0);
    }
  });

  it('a hot (faster) roll trips it too', () => {
    for (const from of [0.6, 1.2, 2.4]) expect(rollAcross(base, from, (g) => { g.players[1].streak = 3; }).tripped).toBe(true);
  });

  it('the blinking invulnerability after a hit still passes it', () => {
    expect(rollAcross(base, 1.2, (g) => { g.players[1].invulnTicks = 999; }).tripped).toBe(false);
  });

  it('bullets still miss in the opening i-frames (unchanged)', () => {
    expect(shotAtRoll(base, 2).hit).toBe(false);
  });
});
