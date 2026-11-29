import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createGame, secToTicks, step } from '../src/sim/sim';
import { createSandbox } from '../src/sim/sandbox';
import { phaseTarget, PRACTICE_PADS } from '../src/sim/powerups';
import { cloneState, hashState } from '../src/net/snapshot';
import { emptyCommand, type Command, type GameState, type SimEvent } from '../src/sim/types';

const T = (s: number) => secToTicks(s);
const cmd = (over: Partial<Command> = {}): Command => ({ ...emptyCommand(), aimActive: true, ...over });

/** A duel in the playing phase on an open floor, player 0 at (-5, 0) facing player 1 at (5, 0). */
function duel(seed = 1): GameState {
  const g = createGame({ seed, rules: { mode: 'hp', hp: 3, minutes: 1 } });
  g.arena = { ...g.arena, boxes: [] };
  for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, [emptyCommand(), emptyCommand()]);
  g.players[0].x = -5; g.players[0].z = 0;
  g.players[1].x = 5; g.players[1].z = 0;
  g.pickups = [];
  g.pickupClock = 1e9; // no random spawns unless a test wants them
  return g;
}

function run(g: GameState, ticks: number, c0: () => Command, c1: () => Command = () => cmd({ aim: Math.PI })) {
  const events: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) { step(g, [c0(), c1()]); events.push(...g.events); }
  return events;
}

describe('phase', () => {
  it('a roll with Phase is an instant blink, longer than a roll', () => {
    const g = duel();
    g.players[0].phaseBuffTicks = T(5);
    g.players[0].z = 6; // away from player 1
    const ev = run(g, 1, () => cmd({ aim: 0, moveX: 1, roll: true }));
    const ph = ev.find((e) => e.type === 'phase');
    expect(ph).toBeTruthy();
    expect(g.players[0].x).toBeGreaterThan(-5 + config.phaseDistance - 0.2); // moved the full distance in one tick
    expect(ev.some((e) => e.type === 'roll')).toBe(false);
  });

  it('blinks over cover when the far side is clear, and lands short when it is not', () => {
    const arena = { width: 40, depth: 25, boxes: [{ x: 0, z: 0, w: 1, d: 6, h: 1.4 }], spawns: [], respawns: [] };
    const over = phaseTarget(arena, -3, 0, 1, 0, 7, 0.4);
    expect(over.x).toBeCloseTo(4, 5); // straight through the wall
    // A thick block whose far side is out of reach: you stop at the near face.
    const thick = { ...arena, boxes: [{ x: 3, z: 0, w: 10, d: 6, h: 1.4 }] };
    const short = phaseTarget(thick, -3, 0, 1, 0, 7, 0.4);
    expect(short.x).toBeLessThanOrEqual(-2 - 0.4 + 1e-9);
    expect(short.x).toBeGreaterThan(-2.6);
  });

  it('wears off after phaseDuration', () => {
    const g = duel();
    g.players[0].phaseBuffTicks = T(config.phaseDuration);
    run(g, T(config.phaseDuration) + 1, () => cmd({ aim: 0 }));
    expect(g.players[0].phaseBuffTicks).toBe(0);
  });
});

describe('FMJ', () => {
  it('goes through cover for 3 shots, then cover stops shots again', () => {
    const g = duel();
    g.arena = { ...g.arena, boxes: [{ x: 0, z: 0, w: 1, d: 4, h: 1.4 }] };
    g.players[0].fmjShots = config.fmjShots;
    // Damage off the target's invulnerability so every hit counts.
    const shoot = () => {
      g.players[1].invulnTicks = 0;
      const ev = run(g, 1, () => cmd({ aim: 0, ads: true, fire: true }));
      run(g, T(config.boltTime) + 12, () => cmd({ aim: 0, ads: true }));
      return ev.find((e) => e.type === 'shot') as Extract<SimEvent, { type: 'shot' }>;
    };
    for (let i = 0; i < 3; i++) {
      const s = shoot();
      expect(s.fmj).toBe(true);
      expect(s.hit).toBe(1);
      g.players[1].hp = 3; g.players[1].x = 5; g.players[1].z = 0;
    }
    expect(g.players[0].fmjShots).toBe(0);
    const s = shoot();
    expect(s.hit).toBe(null);
  });
});

describe('shotgun', () => {
  it('fills a wide cone: hits off the aim line up close, misses past its range', () => {
    const g = duel();
    g.players[0].shotgunShots = 3;
    g.players[1].x = -1; g.players[1].z = 1.2; // 4 m away, about 17 degrees off the aim line
    let ev = run(g, 1, () => cmd({ aim: 0, fire: true }));
    let shot = ev.find((e) => e.type === 'shot') as Extract<SimEvent, { type: 'shot' }>;
    expect(shot.pellets?.length).toBe(config.shotgunPellets);
    expect(shot.hits).toEqual([1]);
    expect(g.players[1].hp).toBe(2);

    run(g, T(config.shotgunBoltTime) + 12, () => cmd({ aim: 0 }));
    g.players[1].invulnTicks = 0;
    g.players[1].x = -5 + config.shotgunRange + 2; g.players[1].z = 0; // straight ahead but out of range
    ev = run(g, 1, () => cmd({ aim: 0, fire: true }));
    shot = ev.find((e) => e.type === 'shot') as Extract<SimEvent, { type: 'shot' }>;
    expect(shot.hit).toBe(null);
  });

  it('is dropped after its last shell, and the sniper is back', () => {
    const g = duel();
    g.players[0].shotgunShots = 3;
    g.players[0].aim = Math.PI / 2;
    const all: SimEvent[] = [];
    for (let i = 0; i < 3; i++) {
      all.push(...run(g, 1, () => cmd({ aim: Math.PI / 2, fire: true })));
      all.push(...run(g, T(config.shotgunBoltTime) + 12, () => cmd({ aim: Math.PI / 2 })));
    }
    expect(all.filter((e) => e.type === 'shot' && e.pellets).length).toBe(3);
    expect(all.filter((e) => e.type === 'gunDrop').length).toBe(1);
    expect(g.players[0].shotgunShots).toBe(0);
    const next = run(g, 1, () => cmd({ aim: Math.PI / 2, fire: true })).find((e) => e.type === 'shot') as Extract<SimEvent, { type: 'shot' }>;
    expect(next.pellets).toBeUndefined();
  });
});

describe('pickups', () => {
  it('spawn at random clear spots, the same on every machine, and a player takes one by running into it', () => {
    const a = duel(42), b = duel(42);
    a.pickupClock = b.pickupClock = 1;
    step(a, [emptyCommand(), emptyCommand()]);
    step(b, [emptyCommand(), emptyCommand()]);
    expect(a.pickups.length).toBe(1);
    expect(a.pickups).toEqual(b.pickups);
    expect(hashState(a)).toBe(hashState(b));
    const k = a.pickups[0];
    a.players[0].x = k.x; a.players[0].z = k.z;
    step(a, [emptyCommand(), emptyCommand()]);
    expect(a.pickups.length).toBe(0);
    expect(a.events.some((e) => e.type === 'pickup' && e.player === 0)).toBe(true);
    const p = a.players[0];
    expect(p.phaseBuffTicks > 0 || p.fmjShots > 0 || p.shotgunShots > 0).toBe(true);
  });

  it('never exceed pickupMax and pop after their lifetime', () => {
    const g = duel(7);
    g.players[0].x = -100; g.players[1].x = 100; // nobody near any spot
    g.pickupClock = 1;
    let most = 0;
    for (let i = 0; i < T(config.pickupInterval * 6); i++) { step(g, [emptyCommand(), emptyCommand()]); most = Math.max(most, g.pickups.length); }
    expect(most).toBe(config.pickupMax);
    for (const k of g.pickups) expect(k.life).toBeLessThanOrEqual(T(config.pickupLifetime));
  });

  it('a snapshot copy simulates identically (rollback)', () => {
    const g = duel(3);
    g.pickupClock = 1;
    for (let i = 0; i < 30; i++) step(g, [emptyCommand(), emptyCommand()]);
    const copy = cloneState(g);
    for (let i = 0; i < T(15); i++) {
      const c = [cmd({ aim: 0, moveX: Math.sin(i / 20), moveZ: Math.cos(i / 31), roll: i % 50 < 2, fire: i % 40 === 0 }), cmd({ aim: Math.PI, moveZ: Math.sin(i / 17) })];
      step(g, c); step(copy, c);
    }
    expect(hashState(copy)).toBe(hashState(g));
  });

  it('practice has a pad for every power-up, which refills after being taken', () => {
    const g = createSandbox(1);
    expect(g.pickups.map((k) => k.kind).sort()).toEqual(['fmj', 'phase', 'shotgun']);
    const pad = PRACTICE_PADS[2];
    g.players[0].x = pad.x; g.players[0].z = pad.z;
    step(g, [emptyCommand(), emptyCommand()]);
    expect(g.players[0].shotgunShots).toBe(config.shotgunShots);
    const k = g.pickups.find((q) => q.kind === 'shotgun')!;
    expect(k.cooldown).toBeGreaterThan(0);
    g.players[0].x = -14; g.players[0].z = 0;
    for (let i = 0; i < T(config.pickupPadRespawn) + 1; i++) step(g, [emptyCommand(), emptyCommand()]);
    expect(k.cooldown).toBe(0);
  });
});
