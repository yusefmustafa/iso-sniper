import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/config';

// These tests fire the Rail Gun on the press; its wind-up has its own tests (railWindup.test.ts).
const windup = config.railWindupTime;
beforeAll(() => { config.railWindupTime = 0; });
afterAll(() => { config.railWindupTime = windup; });
import { aimThrough, createGame, resetRound as restartRoundForTest, secToTicks, shotOrigin, step, traceShot } from '../src/sim/sim';
import { emptyCommand, type Command, type GameState } from '../src/sim/types';
import { defaultArena, MAPS, resolveCircle } from '../src/sim/arena';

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

  it('holding a Rail Gun, Aim kneels and charges; no shot until charged; then a lethal beam that kicks you back', () => {
    const g = playing();
    g.players[0].railshotShots = 1;
    run(g, 2, (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
    expect(g.players[0].stance).toBe('kneel');
    // Too early: the press is dropped.
    let ev = run(g, 1, (g) => cmd({ ads: true, fire: true, aim: aimAt(g, 0, 1) }));
    expect(ev.some((e) => e.type === 'shot')).toBe(false);
    ev = run(g, T(config.kneelChargeTime) + 1, (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
    expect(ev.some((e) => e.type === 'charged')).toBe(true);
    const x0 = g.players[0].x;
    ev = run(g, 1, (g) => cmd({ ads: true, fire: true, aim: aimAt(g, 0, 1) }));
    expect(ev.some((e) => e.type === 'shot' && e.railshot)).toBe(true);
    expect(g.players[1].hp).toBe(0);
    expect(g.players[0].stance).toBe('normal');
    expect(g.players[0].railshotShots).toBe(0);
    run(g, Math.max(config.chargedHitstopFrames, config.longshotHitstopFrames) + T(config.knockbackTime) + 2, () => cmd({ aim: 0 }));
    // P1 starts on the left aiming right (+X), so the kick pushes toward -X.
    expect(x0 - g.players[0].x).toBeGreaterThan(config.selfKnockback * 0.5);
  });

  it('the empowered shot is a thick beam: it hits a near miss, but not through cover', () => {
    const g = playing();
    const t = g.players[1];
    t.x = 10; t.z = 0;
    const r = config.playerRadius + config.shotHitPad; // a bullet sees the body this wide
    // A line that passes just outside the body: a normal shot misses, the beam hits.
    const z = r + config.chargedBeamRadius * 0.5;
    expect(traceShot(g, 0, 0, z, 1, 0, 0).hit).toBe(null);
    expect(traceShot(g, 0, 0, z, 1, 0, config.chargedBeamRadius).hit).toBe(1);
    expect(traceShot(g, 0, 0, r + config.chargedBeamRadius + 0.05, 1, 0, config.chargedBeamRadius).hit).toBe(null);
    // Cover between the shooter and the body blocks the beam's edge even if the line itself is clear.
    g.arena.boxes = [{ x: 5, z: -0.325, w: 2, d: 1.35, h: 1.6 }];
    expect(traceShot(g, 0, 0, z, 1, 0, config.chargedBeamRadius).hit).toBe(null);
  });

  /** P0 fires a Rail Gun straight down +Z, well clear of P1. Returns the shot's x line. */
  function railShotPastP1(g: GameState) {
    g.players[1].x = g.players[0].x + 3; g.players[1].z = g.players[0].z + 3;
    const p = g.players[0];
    p.railshotShots = 1;
    p.stance = 'kneel'; p.ads = true; p.adsTicks = T(config.kneelChargeTime) + 5; p.prevRoll = true;
    const ev = run(g, 1, () => cmd({ ads: true, roll: true, fire: true, aim: Math.PI / 2 }), () => cmd());
    const shot = ev.find((e) => e.type === 'shot');
    expect(shot && shot.type === 'shot' && shot.railshot && shot.hit === null).toBe(true);
    expect(g.rails.length).toBe(1);
    return g.rails[0].ax;
  }

  it('without a Rail Gun, Aim never kneels, even straight out of a roll with roll held', () => {
    const g = playing();
    run(g, 1, (g) => cmd({ moveZ: 1, roll: true, aim: aimAt(g, 0, 1) }));
    const ev = run(g, T(config.rollTime) + T(config.kneelChargeTime) + 5, (g) => cmd({ ads: true, roll: true, aim: aimAt(g, 0, 1) }));
    expect(g.players[0].stance).not.toBe('kneel');
    expect(ev.some((e) => e.type === 'charged')).toBe(false);
  });

  it('the Rail Gun leaves a short lethal trail: walking into it kills', () => {
    const g = playing();
    expect(g.players[1].hp).toBeGreaterThan(1);
    const lineX = railShotPastP1(g);
    // Step into the line, just touching it with the body.
    g.players[1].x = lineX + config.playerRadius + config.railshotBeamRadius - 0.05;
    const ev = run(g, 2, () => cmd(), () => cmd());
    expect(ev.some((e) => e.type === 'railBurn' && e.player === 1)).toBe(true);
    expect(g.players[1].hp).toBe(0);
  });

  it('the Rail Gun trail burns out after railTrailTime, and never hurts the shooter', () => {
    const g = playing();
    const hp = g.players[1].hp;
    const lineX = railShotPastP1(g);
    g.players[0].x = lineX; // the shooter standing in their own trail is fine
    run(g, T(config.railTrailTime) + 2, () => cmd(), () => cmd());
    expect(g.rails.length).toBe(0);
    expect(g.players[0].hp).toBeGreaterThan(0);
    g.players[1].x = lineX;
    run(g, 3, () => cmd(), () => cmd());
    expect(g.players[1].hp).toBe(hp);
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

  it('a hipfire press interrupts a sprint and shoots on the same tick', () => {
    const g = playing();
    run(g, 10, () => cmd({ moveZ: 1, sprint: true, aim: 0 }));
    expect(g.players[0].stance).toBe('sprint');
    const ev = run(g, 1, () => cmd({ moveZ: 1, sprint: true, fire: true, aim: 0 }));
    expect(ev.filter((e) => e.type === 'shot')).toHaveLength(1);
    expect(g.players[0].stance).toBe('normal');
    // Still holding sprint: it waits out the pause, then picks back up.
    run(g, T(config.sprintShotPause) - 1, () => cmd({ moveZ: 1, sprint: true, aim: 0 }));
    expect(g.players[0].stance).toBe('normal');
    run(g, 2, () => cmd({ moveZ: 1, sprint: true, aim: 0 }));
    expect(g.players[0].stance).toBe('sprint');
  });

  it('hipfire is not held back by the gun raise after a sprint', () => {
    const g = playing();
    run(g, 10, () => cmd({ moveZ: 1, sprint: true, aim: 0 }));
    run(g, 1, () => cmd({ moveZ: 1, aim: 0 })); // let go of sprint: gun raise starts
    expect(g.players[0].gunRaiseTicks).toBeGreaterThan(0);
    const ev = run(g, 1, () => cmd({ moveZ: 1, fire: true, aim: 0 }));
    expect(ev.filter((e) => e.type === 'shot')).toHaveLength(1);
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

  it('Rail Gun: letting go of Aim stands you up, Aim again kneels again', () => {
    const g = playing();
    g.players[0].railshotShots = 1;
    run(g, 2, () => cmd({ ads: true, aim: 0 }));
    expect(g.players[0].stance).toBe('kneel');
    run(g, 1, () => cmd({ aim: 0 }));
    expect(g.players[0].stance).toBe('normal');
    run(g, 2, () => cmd({ ads: true, aim: 0 }));
    expect(g.players[0].stance).toBe('kneel');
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

  it('a hit cancels a kneeling Rail Gun charge, blocks shooting during the stun, and focus needs a fresh press', () => {
    const g = playing();
    // P2 holds a Rail Gun: Aim kneels and charges.
    g.players[1].railshotShots = 1;
    run(g, T(config.kneelChargeTime) + 3, () => cmd({ aim: 0 }), () => cmd({ ads: true, aim: Math.PI }));
    const o = g.players[1];
    expect(o.stance).toBe('kneel');
    expect(o.adsTicks).toBeGreaterThanOrEqual(T(config.kneelChargeTime));
    // P1 hits P2 down the laser.
    run(g, 1, (g) => cmd({ ads: true, fire: true, aim: aimAt(g, 0, 1) }), () => cmd({ ads: true, aim: Math.PI }));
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
    me.x = -6; me.z = 0; them.x = 6; them.z = 0.35; // cursor near the edge of their body
    const cmd = { ...emptyCommand(), aimActive: true, aim: aimThrough(me.x, me.z, them.x, them.z), ads: true };
    for (let t = 0; t < 120; t++) step(g, [cmd, emptyCommand()]);
    step(g, [{ ...cmd, fire: true }, emptyCommand()]);
    const shot = g.events.find((e) => e.type === 'shot');
    expect(shot && shot.type === 'shot' && shot.hit).toBe(1);
    // Pressed against the long box at (0, 9), aiming past it at them: the box is in the way, as the laser shows.
    const h = createGame({ seed: 1, dummyP2: true });
    h.phase = 'playing';
    h.players[0].x = -3.7; h.players[0].z = 9; h.players[1].x = 6; h.players[1].z = 9;
    const at = { ...emptyCommand(), aimActive: true, aim: 0, ads: true };
    for (let t = 0; t < 120; t++) step(h, [at, emptyCommand()]);
    step(h, [{ ...at, fire: true }, emptyCommand()]);
    const blocked = h.events.find((e) => e.type === 'shot');
    expect(blocked && blocked.type === 'shot' && blocked.hit).toBe(null);
  });
});

describe('blitz', () => {
  const rules = { mode: 'blitz' as const, hp: 3, minutes: 1 };
  function blitz(seed = 1, players = 2): GameState {
    const g = createGame({ seed, players, rules });
    g.arena.boxes = [];
    for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, g.players.map(() => emptyCommand()));
    expect(g.phase).toBe('playing');
    return g;
  }
  const shoot = (g: GameState) => run(g, 1, (g) => cmd({ ads: true, fire: true, aim: aimAt(g, 0, 1) }), () => cmd({ aim: Math.PI }));

  it('the rifle holds a magazine: the last shot goes into a reload with a slowed sprint, and death refills it', () => {
    const g = blitz();
    const away = (g: GameState) => aimAt(g, 0, 1) + Math.PI; // shooting at the wall behind
    for (let k = 0; k < config.magSize; k++) {
      const ev = run(g, 1, (g) => cmd({ fire: true, aim: away(g) }));
      expect(ev.some((e) => e.type === 'shot' && e.player === 0)).toBe(true);
      if (k < config.magSize - 1) run(g, T(config.boltTime) + 2, (g) => cmd({ aim: away(g) }));
    }
    const p = g.players[0];
    expect(p.ammo).toBe(0);
    expect(p.reloading).toBe(1);
    expect(p.boltTicks).toBeGreaterThan(T(config.boltTime));
    // Sprinting while reloading is allowed but capped (75% of a sprint, never below a walk).
    run(g, 60, (g) => cmd({ sprint: true, moveX: 1, aim: away(g) }));
    expect(p.stance).toBe('sprint');
    const sp = Math.hypot(p.vx, p.vz);
    expect(sp).toBeGreaterThan(config.walkSpeed * 1.2);
    expect(sp).toBeLessThanOrEqual(config.sprintSpeed * config.reloadSprint + 1e-6);
    run(g, 20, (g) => cmd({ aim: away(g) }));
    const early = run(g, 1, (g) => cmd({ fire: true, aim: away(g) }));
    expect(early.some((e) => e.type === 'shot' && e.player === 0)).toBe(false);
    // All or nothing: no rounds until the whole reload is done, and no shooting during it.
    const full = T((config.magReloadStart + config.magReloadTime) / config.reloadSpeed);
    run(g, p.boltTicks - 40, (g) => cmd({ aim: away(g) }));
    expect(p.ammo).toBe(0);
    const mid = run(g, 1, (g) => cmd({ fire: true, aim: away(g) }));
    expect(mid.some((e) => e.type === 'shot' && e.player === 0)).toBe(false);
    run(g, 36, (g) => cmd({ aim: away(g) }));
    expect(p.ammo).toBe(0);
    run(g, 8, (g) => cmd({ aim: away(g) }));
    expect(p.reloading).toBe(0);
    expect(p.ammo).toBe(config.magSize);
    // A roll mid-reload halts it: the timer stands still through the roll, then carries on.
    run(g, 1, (g) => cmd({ fire: true, aim: away(g) }));
    run(g, T(config.boltTime) + 2, (g) => cmd({ aim: away(g) }));
    run(g, 1, (g) => cmd({ reload: true, aim: away(g) }));
    expect(p.reloading).toBe(1);
    run(g, full - 40, (g) => cmd({ aim: away(g) }));
    const before = p.boltTicks;
    run(g, 1, (g) => cmd({ roll: true, moveX: 1, aim: away(g) }));
    expect(p.stance).toBe('roll');
    const held = p.boltTicks;
    run(g, T(config.rollTime) - 2, (g) => cmd({ aim: away(g) }));
    expect(p.stance).toBe('roll');
    expect(p.boltTicks).toBe(held);
    expect(held).toBeGreaterThanOrEqual(before - 1);
    run(g, 10, (g) => cmd({ aim: away(g) }));
    expect(p.reloading).toBe(1);
    expect(p.ammo).toBe(config.magSize - 1);
    run(g, before + 2, (g) => cmd({ aim: away(g) }));
    expect(p.ammo).toBe(config.magSize);
    expect(p.reloading).toBe(0);
  });

  it('a kill from far away is a longshot: a bigKill event and a longer freeze', () => {
    const g = blitz();
    g.players[0].x = -10; g.players[0].z = 0; g.players[1].x = 10; g.players[1].z = 0;
    run(g, 20, (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
    const ev = shoot(g);
    const big = ev.find((e) => e.type === 'bigKill');
    expect(big && big.type === 'bigKill' && big.why).toBe('long');
    expect(g.hitstop).toBeGreaterThanOrEqual(config.longshotHitstopFrames - 1);
  });

  it('every shot kills, scores a kill, and the player respawns shielded at a map respawn point', () => {
    const g = blitz();
    expect(g.players.map((p) => p.hp)).toEqual([1, 1]);
    run(g, 5, (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
    const ev = shoot(g);
    expect(g.players[1].hp).toBe(0);
    expect(g.score).toEqual([1, 0]);
    expect(ev.some((e) => e.type === 'eliminated')).toBe(true);
    expect(g.phase).toBe('playing'); // no rounds: play goes on
    const back = run(g, T(config.respawnTime) + Math.max(config.killHitstopFrames, config.longshotHitstopFrames) + 2, () => cmd({ aim: 0 }));
    expect(back.some((e) => e.type === 'respawn' && e.player === 1)).toBe(true);
    const p = g.players[1];
    expect(p.hp).toBe(1);
    expect(p.invulnTicks).toBeGreaterThan(0);
    expect(g.arena.respawns.some((r) => r.x === p.x && r.z === p.z) || p.vx !== 0).toBe(true);
  });

  it('the Rail Gun pierces: one shot through two players in a line kills both, through a wall too', () => {
    const setup = (wall: boolean) => {
      const g = blitz(1, 3);
      const [a, b, c] = g.players;
      a.x = -6; a.z = 0; b.x = 0; b.z = 0; c.x = 6; c.z = 0;
      if (wall) g.arena.boxes = [{ x: 3, z: 0, w: 1, d: 2, h: 1.6 }];
      // Already kneeling with a full charge.
      a.railshotShots = 1; a.stance = 'kneel'; a.prevRoll = true; a.rollCooldownTicks = 30; a.ads = true; a.adsTicks = T(config.kneelChargeTime) + 1; a.boltTicks = 0; a.aim = aimThrough(a.x, a.z, b.x, b.z);
      const ev = [];
      step(g, [cmd({ ads: true, roll: true, fire: true, aim: a.aim }), cmd({ aim: Math.PI }), cmd({ aim: Math.PI })]);
      ev.push(...g.events);
      return { g, ev };
    };
    const open = setup(false);
    const shot = open.ev.find((e) => e.type === 'shot');
    expect(shot?.type === 'shot' && shot.hits).toEqual([1, 2]);
    expect(open.g.players[1].hp).toBe(0);
    expect(open.g.players[2].hp).toBe(0);
    expect(open.g.score).toEqual([2, 0, 0]);
    expect(open.g.stats.hits[0]).toBe(1);
    const walled = setup(true);
    expect(walled.g.players[1].hp).toBe(0);
    expect(walled.g.players[2].hp).toBe(0);
  });

  it('a normal shot still stops on the first player', () => {
    const g = blitz(1, 3);
    const [a, b, c] = g.players;
    a.x = -6; a.z = 0; b.x = 0; b.z = 0; c.x = 6; c.z = 0;
    const aim = aimThrough(a.x, a.z, b.x, b.z);
    step(g, [cmd({ ads: true, fire: true, aim }), cmd({ aim: Math.PI }), cmd({ aim: Math.PI })]);
    expect(g.players[1].hp).toBe(0);
    expect(g.players[2].hp).toBe(1);
  });

  it('respawns far from the living', () => {
    const g = blitz(3, 2);
    const killer = g.players[0];
    killer.x = -16; killer.z = 0;
    g.players[1].hp = 0;
    g.blitz!.respawnTicks[1] = 1;
    run(g, 1, () => cmd({ aim: 0 }));
    const p = g.players[1];
    expect(Math.hypot(p.x - killer.x, p.z - killer.z)).toBeGreaterThan(20);
  });

  it('shooting ends your respawn shield', () => {
    const g = blitz();
    g.players[0].invulnTicks = 100;
    shoot(g);
    expect(g.players[0].invulnTicks).toBe(0);
  });

  it('time up: most kills wins; a tie goes to overtime until a kill breaks it', () => {
    const g = blitz();
    g.score = [2, 1];
    g.blitz!.clock = 2;
    const ev = run(g, 2, () => cmd({ aim: 0 }));
    expect(g.phase).toBe('matchEnd');
    expect(ev.find((e) => e.type === 'matchWon')).toMatchObject({ player: 0, timeUp: true });

    const h = blitz();
    h.score = [1, 1];
    h.blitz!.clock = 1;
    expect(run(h, 1, () => cmd({ aim: 0 })).some((e) => e.type === 'overtime')).toBe(true);
    expect(h.phase).toBe('playing');
    run(h, T(1), () => cmd({ aim: 0 })); // the clock stays at zero in overtime
    expect(h.phase).toBe('playing');
    run(h, 5, (g) => cmd({ ads: true, aim: aimAt(g, 0, 1) }));
    const end = shoot(h);
    expect(h.phase).toBe('matchEnd');
    expect(end.find((e) => e.type === 'matchWon')).toMatchObject({ player: 0 });
  });

  it('the clock runs for the chosen minutes and a rematch resets it', () => {
    const g = createGame({ players: 2, rules: { ...rules, minutes: 3 } });
    expect(g.blitz!.clock).toBe(T(180));
    g.phase = 'matchEnd'; g.score = [4, 2]; g.blitz!.clock = 0; g.series!.done = true;
    step(g, [{ ...emptyCommand(), start: true }, emptyCommand()]);
    expect(g.blitz!.clock).toBe(T(180));
    expect(g.score).toEqual([0, 0]);
  });

  it('HP mode uses the chosen health', () => {
    const g = createGame({ rules: { mode: 'hp', hp: 5, minutes: 1 } });
    expect(g.players.map((p) => p.hp)).toEqual([5, 5]);
    expect(g.blitz).toBeUndefined();
  });

  it('every respawn point on every map is open ground', () => {
    for (const map of Object.values(MAPS)) {
      const arena = defaultArena(2, map.id);
      for (const r of arena.respawns) {
        const p = { ...r };
        resolveCircle(arena, p, config.playerRadius);
        expect(p).toEqual(r);
      }
    }
  });
});

describe('hip spread bloom', () => {
  it('is off by default: one constant hip spread', () => {
    expect(config.hipBloom).toBe(0);
    expect(config.hipSpreadDeg).toBeCloseTo(10); // 12.9 until 2026-12-05
  });

  it('is fixed when off and follows movement when on', async () => {
    const { bloomTarget, hipSpreadDeg } = await import('../src/sim/sim');
    const { config } = await import('../src/config');
    const cfg = { ...config, hipBloom: 0, hipSpreadStillDeg: 12, hipSpreadDeg: 15, hipSpreadSprintDeg: 20 }; // the F2 'normal' bloom preset
    const p = { vx: 0, vz: 0 } as Parameters<typeof bloomTarget>[0];
    expect(hipSpreadDeg(p, cfg)).toBe(cfg.hipSpreadDeg);
    cfg.hipBloom = 1;
    expect(hipSpreadDeg(p, cfg)).toBeCloseTo(cfg.hipSpreadStillDeg);
    p.vx = cfg.walkSpeed;
    expect(bloomTarget(p, cfg)).toBeCloseTo(cfg.hipSpreadDeg);
    p.vx = cfg.sprintSpeed;
    expect(bloomTarget(p, cfg)).toBeCloseTo(cfg.hipSpreadSprintDeg);
    p.vx = cfg.sprintSpeed * 3; // knockback etc. never goes past the sprint spread
    expect(bloomTarget(p, cfg)).toBeCloseTo(cfg.hipSpreadSprintDeg);
    expect(bloomTarget({ vx: 0, vz: 0, stance: 'roll' }, cfg)).toBe(cfg.hipSpreadSprintDeg);
    expect(cfg.hipSpreadStillDeg).toBeLessThan(cfg.hipSpreadDeg);
    expect(cfg.hipSpreadDeg).toBeLessThan(cfg.hipSpreadSprintDeg);
  });

  it('jumps up when sprinting and recovers over time in the sim', () => {
    const was = config.hipBloom;
    config.hipBloom = 1;
    const g = playing();
    const p = g.players[0];
    expect(p.bloom).toBeCloseTo(config.hipSpreadStillDeg);
    run(g, T(0.5), () => cmd({ moveZ: 1, sprint: true, aim: 0 }));
    expect(p.bloom).toBeCloseTo(config.hipSpreadSprintDeg);
    run(g, 2, () => cmd({ aim: 0 })); // let go: speed drops at once, the spread does not
    expect(p.bloom).toBeGreaterThan(config.hipSpreadSprintDeg - 3);
    run(g, T(1), () => cmd({ aim: 0 }));
    expect(p.bloom).toBeCloseTo(config.hipSpreadStillDeg);
    config.hipBloom = was;
  });
});

describe('waiting for phones to turn sideways', () => {
  const wait = { ...emptyCommand(), wait: true };
  it('holds the first countdown while a player waits, then counts the full time from a fresh 3', () => {
    const g = createGame({ players: 2 });
    for (let i = 0; i < 100; i++) step(g, [emptyCommand(), wait]);
    expect(g.phase).toBe('countdown');
    expect(g.waiting).toBe(2);
    step(g, [emptyCommand(), emptyCommand()]);
    expect(g.waiting).toBe(0);
    expect(g.events).toContainEqual({ type: 'countdown', secondsLeft: 3 });
    let ticks = 1;
    while (g.phase === 'countdown') { step(g, [emptyCommand(), emptyCommand()]); ticks++; }
    expect(ticks).toBe(secToTicks(config.countdownTime, config) + 1);
  });
  it('does not flash the count while held', () => {
    const g = createGame({ players: 2 });
    for (let i = 0; i < 300; i++) { step(g, [wait, emptyCommand()]); expect(g.events.filter((e) => e.type === 'countdown')).toEqual([]); }
  });
  it('ignores the flag once the match is under way', () => {
    const g = createGame({ players: 2 });
    while (g.phase === 'countdown') step(g, [emptyCommand(), emptyCommand()]);
    step(g, [wait, wait]);
    expect(g.phase).toBe('playing');
  });
});
