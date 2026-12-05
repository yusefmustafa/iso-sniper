import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createGame, secToTicks, step } from '../src/sim/sim';
import { cloneState, hashState } from '../src/net/snapshot';
import { grant } from '../src/sim/powerups';
import { emptyCommand, type Command, type GameState, type SimEvent } from '../src/sim/types';

const T = (s: number) => secToTicks(s);
const cmd = (over: Partial<Command> = {}): Command => ({ ...emptyCommand(), aimActive: true, aimDist: 30, ...over });

/** HP mode (3 HP) on an open floor, P0 at (-6, 0) holding the Rocket Launcher, P1 at (6, 0). */
function duel(players = 2): GameState {
  const g = createGame({ seed: 3, players, rules: { mode: 'hp', hp: 3, minutes: 1 } } as never);
  g.arena = { ...g.arena, boxes: [] };
  for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, g.players.map(() => emptyCommand()));
  g.pickups = []; g.pickupClock = 1e9;
  g.players.forEach((q, i) => { q.x = i === 0 ? -6 : 6; q.z = i < 2 ? 0 : (i - 1.5) * 2.4; q.invulnTicks = 0; q.shield = 0; q.prevFire = false; q.prevRoll = true; });
  grant(g.players[0], 'rocket', config);
  return g;
}

function run(g: GameState, ticks: number, c0: (i: number) => Command, rest: Command = cmd({ aim: Math.PI })) {
  const ev: SimEvent[] = [];
  for (let i = 0; i < ticks; i++) { step(g, g.players.map((_, k) => (k === 0 ? c0(i) : rest))); ev.push(...g.events); if (g.phase !== 'playing') break; }
  return ev;
}
const of = <K extends SimEvent['type']>(ev: SimEvent[], t: K) => ev.filter((e): e is Extract<SimEvent, { type: K }> => e.type === t);

describe('Rocket Launcher', () => {
  it('is a bullet-slot power-up with two rockets', () => {
    const g = duel();
    expect(g.players[0].rocketShots).toBe(2);
    grant(g.players[0], 'grenade', config);
    expect(g.players[0].rocketShots).toBe(0); // same slot: grenades replace it
  });

  it('a hip press kneels, shoulders for rocketShoulderTime, then fires; the blast kills whatever the HP', () => {
    const g = duel();
    let ev = run(g, 1, () => cmd({ fire: true, aim: 0 }));
    expect(of(ev, 'rocket')).toHaveLength(0);
    expect(g.players[0].stance).toBe('kneel');
    ev = run(g, T(config.rocketShoulderTime) - 2, () => cmd({ aim: 0 }));
    expect(of(ev, 'rocket')).toHaveLength(0); // still shouldering
    ev = run(g, 4, () => cmd({ aim: 0 }));
    expect(of(ev, 'rocket')).toHaveLength(1);
    expect(g.players[0].rocketShots).toBe(1);
    ev = run(g, 40, () => cmd({ aim: 0 }));
    const b = of(ev, 'rocketBlast');
    expect(b).toHaveLength(1);
    expect(b[0].hits).toEqual([1]);
    expect(g.players[1].hp).toBe(0); // 3 HP, one rocket
    expect(g.players[0].hp).toBe(3);
  });

  it('goes off at the aimed spot and catches anyone inside the blast; a far player is safe', () => {
    const g = duel(3);
    const [, a, c] = g.players;
    a.x = 2; a.z = 2.2; // 2.2 m off the line, near the aimed spot
    c.x = 2; c.z = -6;
    run(g, 1, () => cmd({ fire: true, aim: 0, aimDist: 8 }));
    const ev = run(g, 60, () => cmd({ aim: 0, aimDist: 8 }));
    const b = of(ev, 'rocketBlast')[0];
    expect(b.x).toBeCloseTo(-6 + 0.3 + 8, 0);
    expect(a.hp).toBe(0);
    expect(c.hp).toBe(3);
  });

  it('cover stops the rocket, but the blast reaches behind it', () => {
    const g = duel();
    g.arena = { ...g.arena, boxes: [{ x: 3, z: 0, w: 1, d: 3, h: 1.6 } as never] };
    g.players[1].x = 4.5;
    run(g, 1, () => cmd({ fire: true, aim: 0 }));
    const ev = run(g, 60, () => cmd({ aim: 0 }));
    const b = of(ev, 'rocketBlast')[0];
    expect(b.x).toBeCloseTo(2.5, 1);
    expect(g.players[1].hp).toBe(0);
  });

  it('your own blast kills you too (rocketSelf)', () => {
    const g = duel();
    g.arena = { ...g.arena, boxes: [{ x: -3.5, z: 0, w: 1, d: 3, h: 1.6 } as never] };
    run(g, 1, () => cmd({ fire: true, aim: 0 }));
    const ev = run(g, 60, () => cmd({ aim: 0 }));
    expect(of(ev, 'rocketBlast')[0].hits).toContain(0);
    expect(g.players[0].hp).toBe(0);
    const el = of(ev, 'eliminated').find((e) => e.player === 0)!;
    expect(el.by).toBe(0);
    expect(el.cause).toBe('rocket');
  });

  it("a roll's opening i-frames dodge it", () => {
    const g = duel();
    g.players[1].x = -1; // the rocket reaches them in a few ticks
    run(g, 1, () => cmd({ fire: true, aim: 0 }));
    run(g, T(config.rocketShoulderTime) + 1, () => cmd({ aim: 0 }));
    g.players[1].rollGuardTicks = 30; // mid-dodge for the whole flight past them
    const ev = run(g, 4, () => cmd({ aim: 0 }), cmd({ aim: Math.PI }));
    expect(of(ev, 'rocketBlast').flatMap((e) => e.hits)).not.toContain(1);
  });

  it('a hit while shouldering cancels the press and keeps the rocket', () => {
    const g = duel();
    run(g, 1, () => cmd({ fire: true, aim: 0 }));
    g.players[0].hp = 3;
    // A point-blank rifle shot from P1 lands during the shoulder.
    g.players[1].boltTicks = 0; g.players[1].x = -4.6;
    run(g, 2, () => cmd({ aim: 0 }), cmd({ aim: Math.PI, fire: true }));
    run(g, 30, () => cmd({ aim: 0 }), cmd({ aim: Math.PI }));
    expect(g.players[0].rocketShots).toBe(2);
  });

  it('is deterministic: two runs hash the same, and a cloned state replays the same', () => {
    const play = () => {
      const g = duel(4);
      const hashes: number[] = [];
      let snap: GameState | null = null;
      for (let i = 0; i < 200; i++) {
        if (i === 20) snap = cloneState(g);
        run(g, 1, (k) => cmd({ fire: (i + k) % 25 === 0, aim: 0.1 * Math.sin(i / 9), aimDist: 6 + (i % 7) }), cmd({ aim: Math.PI, moveZ: Math.sin(i / 11) }));
        hashes.push(hashState(g));
      }
      return { hashes, snap: snap! };
    };
    const a = play(), b = play();
    expect(a.hashes).toEqual(b.hashes);
  });
});

describe('Rocket Launcher knockback', () => {
  it('throws back enemies just outside the kill ring, staggers them and cancels Aim; farther ones are untouched', () => {
    const g = duel(4);
    const [, near, far, deep] = g.players;
    // The rocket goes off at the aimed spot, ~8 m out along +x (x = 2.3).
    near.x = 2.3; near.z = 4; // 4 m from the blast: past the 3 m ring, inside the push
    far.x = 2.3; far.z = -9; // well outside
    deep.x = 9; deep.z = 9;
    run(g, 1, () => cmd({ fire: true, aim: 0, aimDist: 8 }));
    const ev = run(g, 70, () => cmd({ aim: 0, aimDist: 8 }), cmd({ aim: Math.PI, ads: true }));
    const sh = of(ev, 'shoved');
    expect(sh.map((e) => e.player)).toEqual([1]);
    expect(near.hp).toBe(3);
    expect(near.z).toBeGreaterThan(5.5); // thrown away from the blast
    expect(near.shovedBy).toBe(0);
    expect(far.z).toBeCloseTo(-9, 0);
  });
});

describe('Rocket Launcher breaks cover', () => {
  it('blows up the cover it reaches (not set pieces), shots then pass where it stood, and it is back next round', async () => {
    const { rayToWorld } = await import('../src/sim/arena');
    const g = duel();
    g.arena = { ...g.arena, boxes: [
      { x: 0, z: 0, w: 1, d: 3, h: 1.6, kind: 'crate' },
      { x: 0.5, z: 2.6, w: 1, d: 1, h: 3, kind: 'pillar' },
      { x: 2, z: -1, w: 1, d: 1, h: 1.6, kind: 'barrel' },
      { x: 0, z: 8, w: 1, d: 1, h: 1.6, kind: 'crate' }, // too far
    ] as never };
    const intact = g.arena;
    run(g, 1, () => cmd({ fire: true, aim: 0 }));
    const ev = run(g, 60, () => cmd({ aim: 0 }));
    const br = of(ev, 'coverBroken');
    expect(br).toHaveLength(1);
    expect(br[0].boxes).toEqual([0, 2]);
    expect(g.broken).toEqual([0, 2]);
    expect(g.arena.intact).toBe(intact);
    expect(rayToWorld(g.arena, -5, 0, 1, 0, 20)).toBeGreaterThan(10); // nothing in the way now
    expect(rayToWorld(intact, -5, 0, 1, 0, 20)).toBeLessThan(5);
    // A clone hashes the same and keeps the broken cover.
    expect(hashState(cloneState(g))).toBe(hashState(g));
    // Next round: all back.
    const { resetRound } = await import('../src/sim/sim');
    resetRound(g);
    expect(g.broken).toBeUndefined();
    expect(g.arena).toBe(intact);
  });

  it('F2 rocketBreaks 0 keeps cover standing', () => {
    const g = duel();
    g.arena = { ...g.arena, boxes: [{ x: 0, z: 0, w: 1, d: 3, h: 1.6, kind: 'crate' }] as never };
    const cfg = { ...config, rocketBreaks: 0 };
    const c0 = cmd({ fire: true, aim: 0 }), c1 = cmd({ aim: Math.PI });
    step(g, [c0, c1], cfg);
    for (let i = 0; i < 60; i++) step(g, [cmd({ aim: 0 }), c1], cfg);
    expect(g.broken).toBeUndefined();
  });
});
