import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { aimThrough, createGame, resetRound as restartRoundForTest, secToTicks, shotOrigin, step } from '../src/sim/sim';
import { emptyCommand, type Command, type GameState } from '../src/sim/types';

const T = (s: number) => secToTicks(s);

/** A game already in the playing phase, players facing each other on an open line. */
function playing(seed = 1): GameState {
  const g = createGame({ seed });
  g.arena.boxes = []; // open field for precise tests
  for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, [emptyCommand(), emptyCommand()]);
  expect(g.phase).toBe('playing');
  return g;
}

const cmd = (over: Partial<Command> = {}): Command => ({ ...emptyCommand(), aimActive: true, ...over });
const aimAt = (g: GameState, from: number, to: number) =>
  Math.atan2(g.players[to].z - g.players[from].z, g.players[to].x - g.players[from].x);

function run(g: GameState, ticks: number, c0: (g: GameState) => Command, c1: (g: GameState) => Command = () => cmd({ aim: Math.PI })) {
  const events = [];
  for (let i = 0; i < ticks; i++) { step(g, [c0(g), c1(g)]); events.push(...g.events); }
  return events;
}

describe('shooting', () => {
  it('an aimed, uncharged shot deals 1 HP and follows the laser exactly', () => {
    const g = playing();
    run(g, 5, (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
    const ev = run(g, 1, (g) => cmd({ ads: true, fire: true, aim: aimAt(g, 0, 1) }));
    const shot = ev.find((e) => e.type === 'shot');
    expect(shot && shot.type === 'shot' && shot.hit).toBe(1);
    expect(g.players[1].hp).toBe(2);
  });

  it('standing focus never empowers the shot, however long it is held', () => {
    const g = playing();
    const ev = run(g, T(2), (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
    expect(ev.some((e) => e.type === 'charged')).toBe(false);
    run(g, 1, (g) => cmd({ ads: true, fire: true, aim: aimAt(g, 0, 1) }));
    expect(g.players[1].hp).toBe(2);
  });

  it('rolling into focus empowers the shot: 2 HP, and the shooter is kicked back out of the kneel', () => {
    const g = playing();
    run(g, 1, (g) => cmd({ moveZ: 1, roll: true, aim: aimAt(g, 0, 1) }));
    run(g, T(config.rollTime) + 1, (g) => cmd({ ads: true, roll: true, aim: aimAt(g, 0, 1) }));
    expect(g.players[0].stance).toBe('kneel');
    const ev = run(g, T(config.kneelChargeTime) + 1, (g) => cmd({ ads: true, roll: true, aim: aimAt(g, 0, 1) }));
    expect(ev.some((e) => e.type === 'charged')).toBe(true);
    const x0 = g.players[0].x;
    run(g, 1, (g) => cmd({ ads: true, roll: true, fire: true, aim: aimAt(g, 0, 1) }));
    expect(g.players[1].hp).toBe(1);
    expect(g.players[0].stance).toBe('normal');
    run(g, config.chargedHitstopFrames + T(config.knockbackTime) + 2, () => cmd({ aim: 0 }));
    // P1 starts on the left aiming right (+X), so the kick pushes toward -X.
    expect(x0 - g.players[0].x).toBeGreaterThan(config.selfKnockback * 0.7);
  });

  it('rollTowardCursor rolls along the aim instead of the move direction', () => {
    const g = playing();
    const cfg = { ...config, rollTowardCursor: 1 };
    step(g, [cmd({ moveZ: 1, roll: true, aim: 0 }), cmd({ aim: Math.PI })], cfg);
    expect(g.players[0].stance).toBe('roll');
    expect(g.players[0].rollDirX).toBeCloseTo(1, 5);
    expect(g.players[0].rollDirZ).toBeCloseTo(0, 5);
  });

  it('aim keeps tracking while rolling', () => {
    const g = playing();
    run(g, 1, () => cmd({ moveZ: 1, roll: true, aim: 0 }));
    run(g, 3, () => cmd({ aim: 1 }));
    expect(g.players[0].stance).toBe('roll');
    expect(g.players[0].aim).toBe(1);
  });

  it('the bolt cycle blocks a second shot until it finishes', () => {
    const g = playing();
    run(g, 2, (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
    run(g, 1, (g) => cmd({ ads: true, fire: true, aim: aimAt(g, 0, 1) }));
    // Release and press fire again right away: no shot.
    run(g, 1, (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
    const ev = run(g, 1, (g) => cmd({ ads: true, fire: true, aim: aimAt(g, 0, 1) }));
    expect(ev.filter((e) => e.type === 'shot')).toHaveLength(0);
    expect(g.players[0].boltTicks).toBeGreaterThan(0);
  });

  it('a shot cannot go through cover', () => {
    const g = playing();
    g.arena.boxes = [{ x: 0, z: 0, w: 2, d: 2, h: 1.4 }];
    run(g, 2, () => cmd({ ads: true, aim: 0 }));
    const ev = run(g, 1, () => cmd({ ads: true, fire: true, aim: 0 }));
    const shot = ev.find((e) => e.type === 'shot');
    expect(shot && shot.type === 'shot' && shot.hit).toBe(null);
    expect(g.players[1].hp).toBe(config.maxHp);
  });

  it('cannot shoot while sprinting', () => {
    const g = playing();
    run(g, 10, () => cmd({ moveZ: 1, sprint: true, aim: 0 }));
    expect(g.players[0].stance).toBe('sprint');
    const ev = run(g, 1, () => cmd({ moveZ: 1, sprint: true, fire: true, aim: 0 }));
    expect(ev.filter((e) => e.type === 'shot')).toHaveLength(0);
  });
});

describe('movement', () => {
  it('sprint is faster than walking, and ADS is slower', () => {
    const speedAfter = (over: Partial<Command>) => {
      const g = playing();
      run(g, 30, () => cmd({ moveZ: 1, aim: 0, ...over }));
      return Math.hypot(g.players[0].vx, g.players[0].vz);
    };
    expect(speedAfter({})).toBeCloseTo(config.walkSpeed, 1);
    expect(speedAfter({ sprint: true })).toBeCloseTo(config.sprintSpeed, 1);
    expect(speedAfter({ ads: true })).toBeCloseTo(config.adsSpeed, 1);
  });

  it('a roll covers about the configured distance', () => {
    const g = playing();
    const z0 = g.players[0].z;
    run(g, 1, () => cmd({ moveZ: 1, roll: true, aim: 0 }));
    run(g, T(config.rollTime) + 2, () => cmd({ aim: 0 }));
    expect(g.players[0].z - z0).toBeGreaterThan(config.rollDistance * 0.9);
    expect(g.players[0].z - z0).toBeLessThan(config.rollDistance * 1.15);
  });

  it('rolling into focus with roll still held kneels and charges', () => {
    const g = playing();
    run(g, 1, () => cmd({ moveZ: 1, roll: true, aim: 0 }));
    run(g, T(config.rollTime) + 1, () => cmd({ moveZ: 1, roll: true, ads: true, aim: 0 }));
    expect(g.players[0].stance).toBe('kneel');
    const ev = run(g, T(config.kneelChargeTime) + 1, () => cmd({ ads: true, roll: true, aim: 0 }));
    expect(ev.some((e) => e.type === 'charged')).toBe(true);
  });

  it('no kneel if the roll button was released, and letting go of it mid-kneel stands you up', () => {
    const g = playing();
    run(g, 1, () => cmd({ moveZ: 1, roll: true, aim: 0 }));
    run(g, T(config.rollTime) + 1, () => cmd({ moveZ: 1, ads: true, aim: 0 }));
    expect(g.players[0].stance).not.toBe('kneel');

    const h = playing();
    run(h, 1, () => cmd({ moveZ: 1, roll: true, aim: 0 }));
    run(h, T(config.rollTime) + 1, () => cmd({ roll: true, ads: true, aim: 0 }));
    expect(h.players[0].stance).toBe('kneel');
    run(h, 1, () => cmd({ ads: true, aim: 0 }));
    expect(h.players[0].stance).toBe('normal');
  });
});

describe('rounds', () => {
  it('three hits win a round and reset both players', () => {
    const g = playing();
    for (let s = 0; s < 3; s++) {
      // Wait out the bolt and the target's post-hit invulnerability, aiming down the laser.
      run(g, Math.max(T(config.boltTime), T(config.invulnTime)) + config.hitstopFrames + 2, (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
      run(g, 1, (g) => cmd({ fire: true, ads: true, aim: aimAt(g, 0, 1) }));
    }
    expect(g.players[1].hp).toBe(0);
    expect(g.score[0]).toBe(1);
    expect(g.phase).toBe('roundEnd');
    run(g, T(config.roundEndTime) + T(config.finalShotSlowmoTime / config.finalShotSlowmo) + config.chargedHitstopFrames + 2, () => cmd());
    expect(g.phase).toBe('countdown');
    expect(g.players[1].hp).toBe(config.maxHp);
  });

  it('a hit stuns, pushes back and grants invulnerability; shots on an invulnerable player do nothing', () => {
    const g = playing();
    run(g, 3, (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
    const x1 = g.players[1].x;
    run(g, 1, (g) => cmd({ ads: true, fire: true, aim: aimAt(g, 0, 1) }));
    const o = g.players[1];
    expect(o.hp).toBe(2);
    expect(o.stunTicks).toBeGreaterThanOrEqual(T(config.hitStunTime) - 1); // the target already ticked once this frame
    expect(o.invulnTicks).toBeGreaterThanOrEqual(T(config.invulnTime) - 1);
    // Stunned: move input is ignored. (The hitstop frames pass first.)
    run(g, config.hitstopFrames + 3, (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }), () => cmd({ moveZ: 1, aim: Math.PI }));
    expect(Math.abs(o.z)).toBeLessThan(0.05);
    expect(o.x).toBeGreaterThan(x1); // pushed back, away from the shooter
    // Wait for the bolt (still inside the invulnerability), then shoot again: no damage.
    run(g, T(config.boltTime), (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
    expect(o.invulnTicks).toBeGreaterThan(0);
    const ev = run(g, 1, (g) => cmd({ ads: true, fire: true, aim: aimAt(g, 0, 1) }));
    const shot = ev.find((e) => e.type === 'shot');
    expect(shot && shot.type === 'shot' && shot.blocked).toBe(true);
    expect(o.hp).toBe(2);
  });

  it('a hit cancels a kneeling empowered charge, blocks shooting during the stun, and focus needs a fresh press', () => {
    const g = playing();
    // P2 rolls into a kneel and charges the empowered shot.
    run(g, 1, () => cmd({ aim: 0 }), () => cmd({ moveZ: 1, roll: true, aim: Math.PI }));
    run(g, T(config.rollTime) + 1, () => cmd({ aim: 0 }), () => cmd({ roll: true, ads: true, aim: Math.PI }));
    run(g, T(config.kneelChargeTime) + 1, () => cmd({ aim: 0 }), () => cmd({ roll: true, ads: true, aim: Math.PI }));
    const o = g.players[1];
    expect(o.stance).toBe('kneel');
    expect(o.adsTicks).toBeGreaterThanOrEqual(T(config.kneelChargeTime));
    // P1 hits P2 down the laser.
    run(g, 1, (g) => cmd({ ads: true, fire: true, aim: aimAt(g, 0, 1) }), () => cmd({ roll: true, ads: true, aim: Math.PI }));
    expect(o.hp).toBe(2);
    expect(o.ads).toBe(false);
    expect(o.adsTicks).toBe(0);
    expect(o.stance).toBe('normal');
    // Pressing fire during the stun does nothing.
    const evStun = run(g, config.hitstopFrames + T(config.hitStunTime) - 2, () => cmd({ aim: 0 }), (g) => cmd({ ads: true, fire: g.tick % 2 === 0, aim: Math.PI }));
    expect(evStun.some((e) => e.type === 'shot' && e.player === 1)).toBe(false);
    // Still holding focus after the stun: stays off until released and pressed again.
    run(g, 3, () => cmd({ aim: 0 }), () => cmd({ ads: true, aim: Math.PI }));
    expect(o.ads).toBe(false);
    run(g, 1, () => cmd({ aim: 0 }), () => cmd({ aim: Math.PI }));
    run(g, 1, () => cmd({ aim: 0 }), () => cmd({ ads: true, aim: Math.PI }));
    expect(o.ads).toBe(true);
  });

  it('the practice dummy follows commands when given some', () => {
    const g = createGame({ seed: 3, dummyP2: true });
    g.arena.boxes = [];
    for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, [emptyCommand(), emptyCommand()]);
    const ev = run(g, 1, () => cmd(), () => cmd({ fire: true, aim: Math.PI }));
    expect(ev.some((e) => e.type === 'shot' && e.player === 1)).toBe(true);
  });
});

describe('determinism', () => {
  it('the same seed and inputs produce the same state', () => {
    const script = (g: GameState) => {
      const t = g.tick;
      return cmd({ moveX: Math.sin(t / 7), moveZ: Math.cos(t / 11), aim: t / 20, fire: t % 40 < 2, roll: t % 97 === 0, ads: t % 120 > 60 });
    };
    const a = playing(99), b = playing(99);
    run(a, 600, script, script);
    run(b, 600, script, script);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('free-for-all setup', () => {
  it('four players start in four different corners, and the corners rotate each round', () => {
    const g = createGame({ players: 4 });
    const at = () => g.players.map((p) => `${p.x},${p.z}`);
    expect(new Set(at()).size).toBe(4);
    const first = at();
    g.round = 2;
    restartRoundForTest(g);
    expect(new Set(at()).size).toBe(4);
    expect(at()).not.toEqual(first);
    expect(at()[0]).toBe(first[1]);
  });

  it('a duel keeps its two sides every round', () => {
    const g = createGame();
    expect(g.players.map((p) => p.x)).toEqual([-16, 16]);
    expect(g.score).toEqual([0, 0]);
  });
});

describe('aim line', () => {
  it('aiming through a point puts the shot line exactly on it, from any distance and angle', () => {
    for (let i = 0; i < 200; i++) {
      const a = (i * 2.399) % (2 * Math.PI), d = 0.5 + (i % 37);
      const px = 3 + Math.cos(a) * d, pz = -2 + Math.sin(a) * d;
      const aim = aimThrough(3, -2, px, pz);
      const o = shotOrigin(3, -2, aim);
      // Distance from the point to the shot line.
      const off = Math.abs((px - o.x) * Math.sin(aim) - (pz - o.z) * Math.cos(aim));
      expect(off).toBeLessThan(1e-9);
    }
  });

  it('a shot hits the player the cursor is on, and the laser and the shot stop at the same cover', () => {
    const g = createGame({ seed: 1, dummyP2: true });
    g.phase = 'playing';
    const [me, them] = g.players;
    me.x = -6; me.z = 3; them.x = 6; them.z = 3.35; // cursor near the edge of their body
    const cmd = { ...emptyCommand(), aimActive: true, aim: aimThrough(me.x, me.z, them.x, them.z), ads: true };
    for (let t = 0; t < 120; t++) step(g, [cmd, emptyCommand()]);
    step(g, [{ ...cmd, fire: true }, emptyCommand()]);
    const shot = g.events.find((e) => e.type === 'shot');
    expect(shot && shot.type === 'shot' && shot.hit).toBe(1);
    // Pressed against the middle box, aiming past it at them: the box is in the way, as the laser shows.
    const h = createGame({ seed: 1, dummyP2: true });
    h.phase = 'playing';
    h.players[0].x = -1.7; h.players[0].z = 0; h.players[1].x = 6; h.players[1].z = 0;
    const at = { ...emptyCommand(), aimActive: true, aim: 0, ads: true };
    for (let t = 0; t < 120; t++) step(h, [at, emptyCommand()]);
    step(h, [{ ...at, fire: true }, emptyCommand()]);
    const blocked = h.events.find((e) => e.type === 'shot');
    expect(blocked && blocked.type === 'shot' && blocked.hit).toBe(null);
  });
});
