import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createGame, secToTicks, step } from '../src/sim/sim';
import { cloneState, hashState } from '../src/net/snapshot';
import { emptyCommand, type Command, type GameState, type SimEvent } from '../src/sim/types';

const T = (s: number) => secToTicks(s);
const cmd = (over: Partial<Command> = {}): Command => ({ ...emptyCommand(), aimActive: true, ...over });

/** A duel on an open floor, P0 at (-5, 0) kneeling with a charged Rail Gun, P1 at (5, 0). */
function charged(): GameState {
  const g = createGame({ seed: 1, rules: { mode: 'hp', hp: 3, minutes: 1 } });
  g.arena = { ...g.arena, boxes: [] };
  for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, [emptyCommand(), emptyCommand()]);
  g.pickups = []; g.pickupClock = 1e9;
  const [p, o] = g.players;
  p.x = -5; p.z = 0; o.x = 5; o.z = 0;
  p.railshotShots = 1; p.stance = 'kneel'; p.ads = true; p.adsTicks = T(config.kneelChargeTime) + 5; p.prevRoll = true; p.boltTicks = 0;
  return g;
}

function run(g: GameState, ticks: number, c0: (i: number) => Command, c1: (i: number) => Command = () => cmd({ aim: Math.PI })) {
  const ev: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) { step(g, [c0(i), c1(i)]); ev.push(...g.events); }
  return ev;
}

const shots = (ev: SimEvent[]) => ev.filter((e): e is Extract<SimEvent, { type: 'shot' }> => e.type === 'shot');

describe('Rail Gun wind-up', () => {
  const W = T(config.railWindupTime);

  it('is 0.25 s by default', () => {
    expect(config.railWindupTime).toBe(0.25);
    expect(W).toBe(15);
  });

  it('the beam goes off exactly railWindupTime after the press, not before', () => {
    const g = charged();
    let ev = run(g, 1, () => cmd({ ads: true, fire: true, aim: 0 }));
    expect(ev.some((e) => e.type === 'railWindup' && e.player === 0)).toBe(true);
    expect(shots(ev)).toHaveLength(0);
    ev = run(g, W - 1, () => cmd({ ads: true, aim: 0 }));
    expect(shots(ev)).toHaveLength(0);
    expect(g.players[1].hp).toBe(3);
    ev = run(g, 1, () => cmd({ ads: true, aim: 0 }));
    expect(shots(ev)).toHaveLength(1);
    expect(shots(ev)[0].railshot).toBe(true);
    expect(g.players[1].hp).toBe(0);
    expect(g.players[0].railshotShots).toBe(0);
  });

  it('fires even if Aim is let go during the wind-up (you stay kneeling, no roll)', () => {
    const g = charged();
    run(g, 1, () => cmd({ ads: true, fire: true, aim: 0 }));
    const ev = run(g, W, (i) => cmd({ aim: 0, roll: i === 2 }));
    expect(ev.some((e) => e.type === 'roll')).toBe(false);
    expect(shots(ev)).toHaveLength(1);
    expect(g.players[1].hp).toBe(0);
  });

  it('locks the aim: swinging away during the wind-up still shoots where the laser froze', () => {
    const g = charged();
    run(g, 1, () => cmd({ ads: true, fire: true, aim: 0 }));
    const ev = run(g, W, () => cmd({ ads: true, aim: Math.PI / 2 }));
    expect(shots(ev)).toHaveLength(1);
    expect(g.players[1].hp).toBe(0);
  });

  it('with the aim lock off, the aim keeps tracking through the wind-up', () => {
    const prev = config.railWindupLockAim;
    config.railWindupLockAim = 0;
    try {
      const g = charged();
      run(g, 1, () => cmd({ ads: true, fire: true, aim: 0 }));
      const ev = run(g, W, () => cmd({ ads: true, aim: Math.PI / 2 }));
      expect(shots(ev)).toHaveLength(1);
      expect(g.players[1].hp).toBe(3);
    } finally { config.railWindupLockAim = prev; }
  });

  it('the target can step out of the line during the wind-up', () => {
    const g = charged();
    run(g, 1, () => cmd({ ads: true, fire: true, aim: 0 }));
    g.players[1].z = 2; // dodged
    const ev = run(g, W, () => cmd({ ads: true, aim: 0 }));
    expect(shots(ev)).toHaveLength(1);
    expect(g.players[1].hp).toBe(3);
  });

  it('getting hit during the wind-up cancels it and you keep the shot', () => {
    const g = charged();
    run(g, 1, () => cmd({ ads: true, fire: true, aim: 0 }));
    const ev = run(g, W, () => cmd({ ads: true, aim: 0 }), (i) => cmd({ aim: Math.PI, ads: true, fire: i === 3 }));
    expect(ev.some((e) => e.type === 'hit' && e.player === 0)).toBe(true);
    expect(shots(ev).filter((s) => s.player === 0)).toHaveLength(0);
    expect(g.players[0].railWindTicks).toBe(0);
    expect(g.players[0].railshotShots).toBe(1);
  });

  it('off (0 s) fires on the press like before', () => {
    const prev = config.railWindupTime;
    config.railWindupTime = 0;
    try {
      const g = charged();
      const ev = run(g, 1, () => cmd({ ads: true, fire: true, aim: 0 }));
      expect(shots(ev)).toHaveLength(1);
    } finally { config.railWindupTime = prev; }
  });

  it('is part of the rollback snapshot and hash (a rewind mid wind-up replays the same shot)', () => {
    const g = charged();
    run(g, 1, () => cmd({ ads: true, fire: true, aim: 0 }));
    const snap = cloneState(g);
    expect(snap.players[0].railWindTicks).toBe(W);
    const other = cloneState(snap);
    other.players[0].railWindTicks = 0;
    expect(hashState(other)).not.toBe(hashState(snap));
    run(g, W, () => cmd({ ads: true, aim: 0 }));
    run(snap, W, () => cmd({ ads: true, aim: 0 }));
    expect(hashState(snap)).toBe(hashState(g));
    expect(snap.players[1].hp).toBe(0);
  });
});
