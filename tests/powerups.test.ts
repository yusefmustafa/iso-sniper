import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../src/config';

// These tests fire the Rail Gun on the press; its wind-up has its own tests (railWindup.test.ts).
const windup = config.railWindupTime;
beforeAll(() => { config.railWindupTime = 0; });
afterAll(() => { config.railWindupTime = windup; });
import { aimThrough, bounceDir, createGame, fpsScoped, secToTicks, step } from '../src/sim/sim';
import { createSandbox, resetSandbox } from '../src/sim/sandbox';
import { grant, MATCH_SPAWN_KINDS, phaseTarget, pickSpawnKind, PRACTICE_PADS } from '../src/sim/powerups';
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
  it('a roll with Phase blinks most of the way at once, then skids the rest', () => {
    const g = duel();
    g.players[0].phaseCharges = 5;
    g.players[0].z = 6; // away from player 1
    const ev = run(g, 1, () => cmd({ aim: 0, moveX: 1, roll: true }));
    expect(ev.some((e) => e.type === 'phase')).toBe(true);
    expect(ev.some((e) => e.type === 'roll')).toBe(false);
    expect(g.players[0].x).toBeGreaterThan(-5 + config.phaseDistance - config.phaseSlide - 0.1); // the jump, in one tick
    run(g, T(config.phaseTime) + 1, () => cmd({ aim: 0, moveX: 1 }));
    expect(g.players[0].x).toBeGreaterThan(-5 + config.phaseDistance - 0.25); // plus the skid
    expect(g.players[0].x).toBeLessThan(-5 + config.phaseDistance + 0.5);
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

  it('is used up after phaseCharges blinks, with a short cooldown between them', () => {
    const g = duel();
    g.players[0].phaseCharges = config.phaseCharges;
    g.players[0].z = 6;
    const ev: SimEvent[] = [];
    for (let t = 0; t < T(6); t++) {
      step(g, [cmd({ aim: 0, moveX: t % 40 < 20 ? 1 : -1, roll: t % 4 < 2 }), cmd({ aim: Math.PI })]);
      ev.push(...g.events);
    }
    expect(ev.filter((e) => e.type === 'phase').length).toBe(config.phaseCharges);
    expect(ev.some((e) => e.type === 'roll')).toBe(true); // back to normal rolls after
    expect(g.players[0].phaseCharges).toBe(0);
  });
});

/** Put P0 in a charged kneel (as if they rolled into Aim) and fire a Rail Shot along `aim`. */
function railShot(g: GameState, aim = 0) {
  const p = g.players[0];
  p.stance = 'kneel'; p.ads = true; p.adsTicks = T(config.kneelChargeTime) + 5; p.prevRoll = true; p.boltTicks = 0;
  const ev = run(g, 1, () => cmd({ aim, ads: true, roll: true, fire: true }));
  return ev.find((e) => e.type === 'shot') as Extract<SimEvent, { type: 'shot' }>;
}

describe('Rail Gun', () => {
  it('a charged Rail Shot becomes a huge lethal beam through cover', () => {
    const g = duel();
    g.arena = { ...g.arena, boxes: [{ x: 0, z: 0, w: 1, d: 4, h: 1.4 }] };
    g.players[0].railshotShots = 1;
    const s = railShot(g);
    expect(s.charged).toBe(true);
    expect(s.railshot).toBe(true);
    expect(s.hit).toBe(1);
    expect(g.players[1].hp).toBe(0); // lethal even with HP to spare
    expect(g.players[0].railshotShots).toBe(0);
  });

  it('hip fire stays normal and keeps the charge; Aim kneels and holds fire until charged', () => {
    const g = duel();
    g.arena = { ...g.arena, boxes: [{ x: 0, z: 0, w: 1, d: 4, h: 1.4 }] };
    g.players[0].railshotShots = config.railshotShots;
    let ev = run(g, 1, () => cmd({ aim: 0, fire: true }));
    const s = ev.find((e) => e.type === 'shot') as Extract<SimEvent, { type: 'shot' }>;
    expect(s.railshot).toBeFalsy();
    expect(s.hit).toBe(null); // cover stops it
    expect(g.players[0].railshotShots).toBe(config.railshotShots);
    run(g, T(config.boltTime) + 30, () => cmd({ aim: 0 }));
    run(g, 2, () => cmd({ aim: 0, ads: true }));
    expect(g.players[0].stance).toBe('kneel');
    ev = run(g, 1, () => cmd({ aim: 0, ads: true, fire: true }));
    expect(ev.some((e) => e.type === 'shot')).toBe(false); // not charged yet
    expect(g.rails.length).toBe(0);
  });

  it('lasts railshotShots charged shots', () => {
    const g = duel();
    g.players[1].z = 9; // out of the line
    g.players[0].railshotShots = config.railshotShots;
    for (let i = 0; i < config.railshotShots; i++) {
      expect(railShot(g).railshot).toBe(true);
      run(g, T(config.boltTime) + 30, () => cmd({ aim: 0 }));
    }
    expect(g.players[0].railshotShots).toBe(0);
    expect(railShot(g).railshot).toBeFalsy();
  });

  it('hits a near miss within railshotBeamRadius', () => {
    const g = duel();
    g.players[0].railshotShots = 1;
    g.players[1].x = 5; g.players[1].z = config.playerRadius + config.railshotBeamRadius * 0.6;
    expect(railShot(g).hit).toBe(1);
  });
});

describe('FPS Railgun (practice test)', () => {
  it('Aim kneels and charges, then you are scoped and nothing hurts you', () => {
    const g = duel();
    g.players[0].fpsrailShots = 1;
    run(g, 2, () => cmd({ aim: 0, ads: true }));
    expect(g.players[0].stance).toBe('kneel');
    expect(fpsScoped(g.players[0], config)).toBe(false); // still charging
    run(g, T(config.kneelChargeTime) + 2, () => cmd({ aim: 0, ads: true }));
    expect(fpsScoped(g.players[0], config)).toBe(true);
    // P1 shoots P0: blocked, no damage.
    const ev = run(g, 1, () => cmd({ aim: 0, ads: true }), () => cmd({ aim: aimThrough(5, 0, -5, 0), fire: true }));
    expect(ev.some((e) => e.type === 'shot' && e.player === 1 && e.hit === 0)).toBe(true);
    const shot = ev.find((e) => e.type === 'shot' && e.player === 1) as Extract<SimEvent, { type: 'shot' }>;
    expect(shot.blocked).toBe(true);
    expect(g.players[0].hp).toBe(3);
  });

  it('fires the Rail Gun beam (through cover, lethal) and that ends the scope', () => {
    const g = duel();
    g.arena = { ...g.arena, boxes: [{ x: 0, z: 0, w: 1, d: 4, h: 1.4 }] };
    g.players[0].fpsrailShots = 1;
    const s = railShot(g);
    expect(s.railshot).toBe(true);
    expect(g.players[1].hp).toBe(0);
    expect(g.players[0].fpsrailShots).toBe(0);
    expect(fpsScoped(g.players[0], config)).toBe(false);
  });

  it('letting go of Aim leaves the scope and keeps the shot', () => {
    const g = duel();
    g.players[0].fpsrailShots = 1;
    run(g, T(config.kneelChargeTime) + 4, () => cmd({ aim: 0, ads: true }));
    expect(fpsScoped(g.players[0], config)).toBe(true);
    run(g, 1, () => cmd({ aim: 0 }));
    expect(fpsScoped(g.players[0], config)).toBe(false);
    expect(g.players[0].fpsrailShots).toBe(1);
  });

  it('never spawns in matches, only as a practice pad', () => {
    expect(MATCH_SPAWN_KINDS).not.toContain('fpsrail');
    expect(createSandbox(1).pickups.some((k) => k.kind === 'fpsrail')).toBe(true);
    // Production practice has no test pads, even after a reset.
    const prod = createSandbox(1, undefined, false);
    expect(prod.pickups.some((k) => k.kind === 'fpsrail')).toBe(false);
    expect(prod.pickups.length).toBe(6); // (Rocket Launcher added 2026-12-05) no Phase pad since 2026-12-02 (a hot streak gives the dash)
    resetSandbox(prod);
    expect(prod.pickups.some((k) => k.kind === 'fpsrail')).toBe(false);
  });
});

describe('grenade launcher', () => {
  const blastIn = (ev: SimEvent[]) => ev.find((e) => e.type === 'blast') as Extract<SimEvent, { type: 'blast' }> | undefined;
  const flight = (d: number) => T(config.grenadeFlightTime + config.grenadeFlightPerMeter * d);

  it('lobs to where you point, over cover, and the blast hits anyone inside its radius', () => {
    const g = duel();
    g.arena = { ...g.arena, boxes: [{ x: 0, z: 0, w: 1, d: 8, h: 2.5 }] }; // a tall wall between them
    g.players[0].grenadeShots = 3;
    const ev = run(g, 1, () => cmd({ aim: 0, fire: true, aimDist: 9.7 }));
    const lob = ev.find((e) => e.type === 'grenade') as Extract<SimEvent, { type: 'grenade' }>;
    expect(lob).toBeDefined();
    expect(lob.toX).toBeGreaterThan(4); // past the wall
    expect(g.grenades.length).toBe(1);
    expect(g.players[1].hp).toBe(3); // nothing yet: it's in the air
    const later = run(g, lob.ticks + 1, () => cmd({ aim: 0, aimDist: 9.7 }));
    const blast = blastIn(later)!;
    expect(blast.hits).toEqual([1]);
    expect(g.players[1].hp).toBe(2);
    expect(g.grenades.length).toBe(0);
  });

  it('misses someone who walks out of the marker in time, and never hurts its owner', () => {
    const g = duel();
    g.players[0].grenadeShots = 3;
    run(g, 1, () => cmd({ aim: 0, fire: true, aimDist: 9.7 }));
    // Player 1 walks straight out sideways; player 0 stands right next to... nothing (owner is immune anyway).
    const ev = run(g, flight(10) + 2, () => cmd({ aim: 0 }), () => cmd({ aim: Math.PI, moveZ: 1 }));
    expect(blastIn(ev)!.hits).toEqual([]);
    expect(g.players[1].hp).toBe(3);

    // Point blank on yourself: the owner is never hit.
    const h = duel();
    h.players[0].grenadeShots = 1;
    h.players[1].z = 8;
    const ev2 = run(h, flight(3) + 2, () => cmd({ aim: 0, fire: true, aimDist: 0 }));
    expect(blastIn(ev2)!.hits).toEqual([]);
    expect(h.players[0].hp).toBe(3);
  });

  it('keeps the landing spot between its closest and farthest range', () => {
    const g = duel();
    g.players[1].z = 8;
    g.players[0].grenadeShots = 4;
    // Whole-map range: a long lob lands where it's pointed, and one past the wall stops at the arena's edge.
    let lob = run(g, 1, () => cmd({ aim: Math.PI / 2, fire: true, aimDist: 9 })).find((e) => e.type === 'grenade') as Extract<SimEvent, { type: 'grenade' }>;
    expect(Math.hypot(lob.toX - lob.fromX, lob.toZ - lob.fromZ)).toBeCloseTo(9, 5);
    run(g, T(config.grenadeBoltTime) + 2, () => cmd({ aim: 0 }));
    const far = Math.min(30, g.arena.width / 2 - 0.3 - g.players[0].x - 1);
    lob = run(g, 1, () => cmd({ aim: 0, fire: true, aimDist: far })).find((e) => e.type === 'grenade') as Extract<SimEvent, { type: 'grenade' }>;
    expect(Math.hypot(lob.toX - lob.fromX, lob.toZ - lob.fromZ)).toBeCloseTo(far, 1);
    expect(far).toBeGreaterThan(13); // past the old 13 m cap
    run(g, T(config.grenadeBoltTime) + 2, () => cmd({ aim: 0 }));
    lob = run(g, 1, () => cmd({ aim: 0, fire: true, aimDist: 102 })).find((e) => e.type === 'grenade') as Extract<SimEvent, { type: 'grenade' }>;
    expect(lob.toX).toBeCloseTo(g.arena.width / 2 - 0.3, 5);
    run(g, T(config.grenadeBoltTime) + 2, () => cmd({ aim: 0 }));
    lob = run(g, 1, () => cmd({ aim: 0, fire: true, aimDist: 0.3 })).find((e) => e.type === 'grenade') as Extract<SimEvent, { type: 'grenade' }>;
    expect(Math.hypot(lob.toX - lob.fromX, lob.toZ - lob.fromZ)).toBeCloseTo(config.grenadeMinRange, 5);
  });

  it('is dropped after its last grenade, and the sniper is back', () => {
    const g = duel();
    g.players[0].grenadeShots = 3;
    g.players[1].z = 8;
    const all: SimEvent[] = [];
    for (let i = 0; i < 3; i++) {
      all.push(...run(g, 1, () => cmd({ aim: -Math.PI / 2, fire: true })));
      all.push(...run(g, T(config.grenadeBoltTime) + 2, () => cmd({ aim: -Math.PI / 2 })));
    }
    expect(all.filter((e) => e.type === 'grenade').length).toBe(3);
    expect(all.filter((e) => e.type === 'gunDrop').length).toBe(1);
    expect(g.players[0].grenadeShots).toBe(0);
    const next = run(g, 1, () => cmd({ aim: -Math.PI / 2, fire: true }));
    expect(next.some((e) => e.type === 'shot')).toBe(true);
    expect(next.some((e) => e.type === 'grenade')).toBe(false);
  });

  it('a Shield takes the blast, and a grenade in the air rolls back exactly', () => {
    const g = duel();
    g.players[0].grenadeShots = 3;
    g.players[1].shield = 1;
    run(g, 1, () => cmd({ aim: 0, fire: true, aimDist: 9.7 }));
    const copy = cloneState(g);
    const ev = run(g, flight(10) + 2, () => cmd({ aim: 0 }));
    run(copy, flight(10) + 2, () => cmd({ aim: 0 }));
    expect(ev.some((e) => e.type === 'shieldBreak' && e.player === 1)).toBe(true);
    expect(g.players[1].hp).toBe(3);
    expect(hashState(copy)).toBe(hashState(g));
  });

  it('kills in Blitz, and the kill is the thrower\'s', () => {
    const g = createGame({ seed: 5, rules: { mode: 'blitz', hp: 3, minutes: 1, map: 'range' } });
    g.arena = { ...g.arena, boxes: [] };
    for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, [emptyCommand(), emptyCommand()]);
    g.players[0].x = -5; g.players[0].z = 0; g.players[1].x = 5; g.players[1].z = 0;
    g.players.forEach((p) => { p.invulnTicks = 0; });
    g.pickups = []; g.pickupClock = 1e9;
    g.players[0].grenadeShots = 1;
    const ev = run(g, flight(10) + 2, () => cmd({ aim: 0, fire: true, aimDist: 9.7 }));
    expect(ev.some((e) => e.type === 'eliminated' && e.player === 1 && e.by === 0)).toBe(true);
    expect(g.score[0]).toBe(1);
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
    expect(p.phaseCharges > 0 || p.railshotShots > 0 || p.grenadeShots > 0 || p.ricochetShots > 0 || p.tripwireShots > 0 || p.shield > 0).toBe(true);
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

  it('Phase is no longer a pickup: never spawns in a match, no practice pad', () => {
    expect(MATCH_SPAWN_KINDS).not.toContain('phase');
    expect(PRACTICE_PADS.some((k) => k.kind === 'phase')).toBe(false);
  });

  it('practice has a pad for every power-up, which refills after being taken', () => {
    const g = createSandbox(1);
    expect(g.pickups.map((k) => k.kind).sort()).toEqual(['fpsrail', 'grenade', 'railshot', 'ricochet', 'rocket', 'shield', 'tripwire']);
    const pad = g.pickups.find((q) => q.kind === 'grenade')!;
    g.players[0].x = pad.x; g.players[0].z = pad.z;
    step(g, [emptyCommand(), emptyCommand()]);
    expect(g.players[0].grenadeShots).toBe(config.grenadeShots);
    const k = g.pickups.find((q) => q.kind === 'grenade')!;
    expect(k.cooldown).toBeGreaterThan(0);
    g.players[0].x = -14; g.players[0].z = 0;
    for (let i = 0; i < T(config.pickupPadRespawn) + 1; i++) step(g, [emptyCommand(), emptyCommand()]);
    expect(k.cooldown).toBe(0);
  });
});

describe('roll cooldown', () => {
  it('a roll pressed just before the cooldown ends goes off when it does', () => {
    const g = duel();
    g.players[0].z = 6;
    run(g, 1, () => cmd({ aim: 0, moveX: 1, roll: true }));
    // Wait out the roll and most of the cooldown, then tap once, slightly early.
    run(g, T(config.rollTime) + T(config.rollCooldown) - T(0.2), () => cmd({ aim: 0, moveX: 1 }));
    expect(g.players[0].rollCooldownTicks).toBeGreaterThan(0);
    const ev = run(g, 1, () => cmd({ aim: 0, moveX: 1, roll: true }));
    ev.push(...run(g, T(0.3), () => cmd({ aim: 0, moveX: 1 })));
    expect(ev.some((e) => e.type === 'roll')).toBe(true);
  });
});

type Shot = Extract<SimEvent, { type: 'shot' }>;
const shotIn = (ev: SimEvent[]) => ev.find((e) => e.type === 'shot') as Shot | undefined;

describe('ricochet', () => {
  // These shots are built for the floor mirror (Config.ricochetRule 0); dev's default is the screen mirror.
  let rule = 0;
  beforeAll(() => { rule = config.ricochetRule; config.ricochetRule = 0; });
  afterAll(() => { config.ricochetRule = rule; });
  // Player 1 sits at (5, 0); its mirror image across the top wall (z = -12.5) is (5, -25).
  // Aimed at the image, a bounce off that wall comes back down onto them.
  const bankShot = (g: GameState) => run(g, 1, () => cmd({ aim: aimThrough(-5, 0, 5, -25), ads: true, fire: true }));

  it('bounces off the first wall, angle in = angle out, and can hit someone around the corner', () => {
    const g = duel();
    g.players[0].ricochetShots = 3;
    const shot = shotIn(bankShot(g))!;
    expect(shot.bounce).toBeDefined();
    expect(shot.bounce!.z).toBeCloseTo(-12.5, 3);
    expect(shot.hit).toBe(1);
    expect(g.players[1].hp).toBe(2);
    expect(g.players[0].ricochetShots).toBe(2);
  });

  it('bounces a second time when the first bounce finds nobody', () => {
    const g = duel();
    g.players[0].ricochetShots = 3;
    g.players[1].x = -20; g.players[1].z = 10; // out of the way
    const shot = shotIn(bankShot(g))!;
    expect(shot.bounces).toHaveLength(config.ricochetBounces);
    expect(config.ricochetBounces).toBe(2);
    expect(shot.bounces![0].z).toBeCloseTo(-12.5, 3);
    expect(shot.bounces![1].z).toBeCloseTo(12.5, 3); // off the top wall, then the bottom one
    expect(shot.bounces![1].x).toBeCloseTo(10, 0); // ~10 (the shot leaves from the muzzle, not the body)
  });

  it('without it, the same shot just hits the wall', () => {
    const g = duel();
    const shot = shotIn(bankShot(g))!;
    expect(shot.bounce).toBeUndefined();
    expect(shot.hit).toBe(null);
  });

  it('bounces off cover too, and a shot that hits a player first does not bounce', () => {
    const g = duel();
    g.arena = { ...g.arena, boxes: [{ x: 0, z: -4, w: 6, d: 1, h: 1.4 }] }; // its bottom face is at z = -3.5
    g.players[0].ricochetShots = 3;
    // Mirror of (5, 0) across z = -3.5 is (5, -7).
    const shot = shotIn(run(g, 1, () => cmd({ aim: aimThrough(-5, 0, 5, -7), ads: true, fire: true })))!;
    expect(shot.bounce!.z).toBeCloseTo(-3.5, 3);
    expect(shot.hit).toBe(1);
    // Straight at them: stops on them, no bounce.
    run(g, T(3), () => cmd({ aim: 0 }));
    const g2 = duel();
    g2.players[0].ricochetShots = 3;
    const straight = shotIn(run(g2, 1, () => cmd({ aim: aimThrough(-5, 0, 5, 0), ads: true, fire: true })))!;
    expect(straight.hit).toBe(1);
    expect(straight.bounce).toBeUndefined();
  });

  it('bounce rules (F2 Ricochet bounce) leave the wall the way they say', () => {
    const g = duel();
    const c = (r: number) => ({ ...config, ricochetRule: r });
    const S = Math.SQRT1_2;
    // A 45 deg shot into a wall facing -z (normal (0, -1)): going (S, S).
    const dir = (r: number, dx = S, dz = S) => bounceDir(g, 0, 0, 12.5, dx, dz, 0, -1, 30, c(r));
    const near = (a: [number, number], b: [number, number]) => { expect(a[0]).toBeCloseTo(b[0], 6); expect(a[1]).toBeCloseTo(b[1], 6); };
    near(dir(0), [S, -S]); // floor mirror
    near(dir(2), [S, -S]); // a right angle is the mirror at 45 deg...
    const sh = dir(2, Math.cos(0.3), Math.sin(0.3)); // ...but not at a shallow hit: still 90 deg off the way in
    expect(sh[0] * Math.cos(0.3) + sh[1] * Math.sin(0.3)).toBeCloseTo(0, 6);
    expect(sh[1]).toBeLessThan(0);
    near(dir(3), [0, -1]); // straight off the wall
    const snap = dir(4, Math.cos(0.3), Math.sin(0.3)); // the mirror is ~17 deg off the wall: snapped to one of the 8 directions, away from the wall
    expect(snap[1]).toBeLessThan(0);
    expect([1, Math.SQRT1_2].some((v) => Math.abs(Math.abs(snap[0]) - v) < 1e-9)).toBe(true);
    // Screen mirror: on screen ((x - z), (x + z) sin 35) the angle in equals the angle out.
    const scr = (x: number, z: number) => [x - z, (x + z) * Math.sin(35 * Math.PI / 180)];
    for (const a of [0.2, 0.6, 1.0, 1.3]) {
      const d: [number, number] = [Math.cos(a), Math.sin(a)];
      const o = dir(1, d[0], d[1]);
      expect(o[1]).toBeLessThan(0); // leaves the wall
      const w = scr(1, 0), i = scr(d[0], d[1]), r = scr(o[0], o[1]);
      const ang = (u: number[], v: number[]) => Math.acos((u[0] * v[0] + u[1] * v[1]) / Math.hypot(u[0], u[1]) / Math.hypot(v[0], v[1]));
      expect(ang(i, w)).toBeCloseTo(ang(r, w), 6);
    }
    // Bend: an enemy 10 deg off the mirror line in clear sight pulls it onto them; one 30 deg off doesn't.
    g.arena = { ...g.arena, boxes: [] };
    const m = [S, -S];
    const put = (deg: number) => { const a = Math.atan2(m[1], m[0]) + deg * Math.PI / 180; g.players[1].x = 6 * Math.cos(a); g.players[1].z = 12.5 + 6 * Math.sin(a); };
    put(10); const b1 = dir(5); expect(b1[0] * m[0] + b1[1] * m[1]).toBeCloseTo(Math.cos(10 * Math.PI / 180), 6);
    put(30); near(dir(5), [S, -S]);
  });

  it('waits while the launcher is out', () => {
    const g = duel();
    g.players[0].ricochetShots = 3;
    g.players[0].grenadeShots = 1;
    const ev = run(g, 1, () => cmd({ aim: Math.PI / 2, fire: true }));
    expect(ev.some((e) => e.type === 'grenade')).toBe(true);
    expect(g.players[0].ricochetShots).toBe(3);
  });
});

describe('tripwire', () => {
  const wireDuel = () => {
    const g = duel();
    g.players[1].z = 8; // out of the line of fire
    g.players[0].tripwireShots = 1;
    return g;
  };
  const shoot = (g: GameState) => run(g, 1, () => cmd({ aim: 0, ads: true, fire: true }), () => cmd({ aim: Math.PI }));

  it('anchors where the shot lands and runs back past the shooter to the far wall', () => {
    const g = wireDuel();
    const ev = shoot(g);
    const strung = ev.find((e) => e.type === 'tripwire') as Extract<SimEvent, { type: 'tripwire' }>;
    expect(strung).toBeDefined();
    expect(strung.ax).toBeCloseTo(20, 3); // the shot hit the right wall
    expect(strung.bx).toBeCloseTo(-20, 3); // and the wire reaches the left one
    expect(g.players[0].tripwireShots).toBe(0);
    expect(g.wires).toHaveLength(1);
  });

  it('hip fire is a plain bullet and keeps the wire; only an aimed shot strings it (yusef 2026-12-13)', () => {
    const g = wireDuel();
    const ev = run(g, 1, () => cmd({ aim: 0, fire: true }), () => cmd({ aim: Math.PI }));
    expect(shotIn(ev)).toBeDefined();
    expect(ev.some((e) => e.type === 'tripwire')).toBe(false);
    expect(g.players[0].tripwireShots).toBe(1);
    expect(g.wires).toHaveLength(0);
  });

  it('stops at cover behind the shooter (the 1 to 7 case)', () => {
    const g = wireDuel();
    g.arena = { ...g.arena, boxes: [{ x: -12, z: 0, w: 1, d: 4, h: 1.4 }] };
    shoot(g);
    expect(g.wires[0].bx).toBeCloseTo(-11.5, 3);
  });

  it('forms out from the anchor over time, kills on touch in HP mode, then snaps', () => {
    const g = wireDuel();
    shoot(g);
    // Player 1 steps onto the line near the shooter's end, which forms last.
    g.players[1].x = -12; g.players[1].z = 0.13;
    run(g, 2, () => cmd({ aim: 0 }), () => cmd({ aim: Math.PI }));
    expect(g.players[1].hp).toBe(3); // the wire hasn't got there yet
    const ev = run(g, T(1), () => cmd({ aim: 0 }), () => cmd({ aim: Math.PI }));
    expect(ev.some((e) => e.type === 'tripped')).toBe(true);
    expect(g.players[1].hp).toBe(0); // 3 HP, gone in one
    expect(g.wires).toHaveLength(0);
  });

  it('never catches its owner, who is standing on it', () => {
    const g = wireDuel();
    shoot(g);
    const ev = run(g, T(2), () => cmd({ aim: 0 }), () => cmd({ aim: Math.PI }));
    expect(ev.some((e) => e.type === 'tripped')).toBe(false);
    expect(g.players[0].hp).toBe(3);
  });

  it('times out after tripwireLifetime', () => {
    const g = wireDuel();
    shoot(g);
    run(g, T(config.tripwireLifetime) + 2, () => cmd({ aim: 0 }), () => cmd({ aim: Math.PI }));
    expect(g.wires).toHaveLength(0);
  });

  it('a ricochet tripwire runs back along the bounced leg', () => {
    const g = wireDuel();
    g.players[1].z = 8;
    g.players[0].ricochetShots = 1;
    const ev = run(g, 1, () => cmd({ aim: -Math.PI / 4, ads: true, fire: true }));
    const shot = shotIn(ev)!;
    const w = g.wires[0];
    expect(shot.bounce).toBeDefined();
    const last = shot.bounces![shot.bounces!.length - 1];
    expect(w.bx).toBeCloseTo(last.x, 1); // anchored at the end of the last leg, back to the wall it last bounced off
    expect(w.bz).toBeCloseTo(last.z, 1);
  });

  it('a snapshot copy simulates identically (rollback)', () => {
    const g = wireDuel();
    g.players[0].ricochetShots = 3;
    g.players[0].tripwireShots = 3;
    const copy = cloneState(g);
    for (let i = 0; i < T(8); i++) {
      const c = [cmd({ aim: i / 30, moveZ: Math.sin(i / 25), fire: i % 80 === 0 }), cmd({ aim: Math.PI, moveX: Math.sin(i / 19), moveZ: -Math.cos(i / 23) })];
      step(g, c); step(copy, c);
    }
    expect(hashState(copy)).toBe(hashState(g));
  });
});

describe('categories', () => {
  it('a new bullet power-up replaces the old one; other categories stay', () => {
    const g = duel();
    const p = g.players[0];
    grant(p, 'phase', config);
    grant(p, 'shield', config);
    grant(p, 'ricochet', config);
    expect(grant(p, 'grenade', config)).toEqual(['ricochet']);
    expect(p.ricochetShots).toBe(0);
    expect(p.grenadeShots).toBe(config.grenadeShots);
    expect(grant(p, 'railshot', config)).toEqual(['grenade']);
    expect(p.grenadeShots).toBe(0);
    expect(p.railshotShots).toBe(config.railshotShots);
    // Dash and shield untouched.
    expect(p.phaseCharges).toBe(config.phaseCharges);
    expect(p.shield).toBe(config.shieldHits);
  });

  it('running into a gun power-up while holding the launcher drops the launcher', () => {
    const g = duel();
    g.players[0].grenadeShots = 2;
    g.pickups = [{ id: 1, kind: 'ricochet', x: -5, z: 0, life: 100, pad: false, cooldown: 0 }];
    const ev = run(g, 1, () => cmd({ aim: 0 }));
    expect(g.players[0].grenadeShots).toBe(0);
    expect(g.players[0].ricochetShots).toBe(config.ricochetShots);
    expect(ev.some((e) => e.type === 'gunDrop' && e.player === 0)).toBe(true);
  });
});

describe('shield', () => {
  const shoot = (g: GameState) => {
    let i = 0;
    return run(g, T(0.5), () => cmd({ aim: 0, ads: true, fire: i++ === 2 })); // aimed: straight down the laser
  };

  it('absorbs the first hit and breaks: no damage, no stun, no invulnerability', () => {
    const g = duel();
    g.players[1].shield = 1;
    const ev = shoot(g);
    expect(ev.some((e) => e.type === 'shieldBreak' && e.player === 1 && e.by === 0)).toBe(true);
    expect(ev.some((e) => e.type === 'hit')).toBe(false);
    expect(g.players[1].hp).toBe(3);
    expect(g.players[1].shield).toBe(0);
    expect(g.players[1].invulnTicks).toBe(0);
  });

  it('the next hit after it breaks lands as usual', () => {
    const g = duel();
    g.players[1].shield = 1;
    shoot(g);
    run(g, T(config.boltTime + 0.5), () => cmd({ aim: 0 }));
    const ev = shoot(g);
    expect(ev.some((e) => e.type === 'hit' && e.player === 1)).toBe(true);
    expect(g.players[1].hp).toBe(2);
  });

  it('blocks a tripwire too', () => {
    const g = duel();
    g.players[1].shield = 1;
    g.wires = [{ id: 1, owner: 0, ax: 5, az: -3, bx: 5, bz: 3, len: 6, grown: 6, life: 100, caught: 0 }];
    const ev = run(g, 1, () => cmd({ aim: 0 }));
    expect(ev.some((e) => e.type === 'shieldBreak' && e.player === 1)).toBe(true);
    expect(g.players[1].hp).toBe(3);
  });

  it('is in the rollback hash and copies', () => {
    const g = duel();
    const h = hashState(g);
    g.players[0].shield = 1;
    expect(hashState(g)).not.toBe(h);
    expect(cloneState(g).players[0].shield).toBe(1);
  });
});

describe('match spawns', () => {
  it('every kind spawns online (the Rail Gun too), and practice has its pad', () => {
    expect(MATCH_SPAWN_KINDS).toContain('railshot');
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const g = duel(seed);
      g.players[0].x = -100; g.players[1].x = 100;
      g.pickupClock = 1;
      for (let i = 0; i < T(config.pickupInterval * 4); i++) { step(g, [emptyCommand(), emptyCommand()]); for (const k of g.pickups) seen.add(k.kind); }
    }
    expect(seen.has('railshot')).toBe(true);
    expect(seen.size).toBe(MATCH_SPAWN_KINDS.length);
    expect(createSandbox(1).pickups.some((k) => k.kind === 'railshot')).toBe(true);
  });
});

describe('death', () => {
  it('dying takes away every power-up you held', () => {
    const g = duel();
    const o = g.players[1];
    for (const k of ['phase', 'railshot', 'ricochet', 'tripwire'] as const) grant(o, k, config);
    o.grenadeShots = 2; // set directly on top of the others (a pickup would swap one out)
    o.hp = 1; o.invulnTicks = 0;
    const ev = run(g, 1, () => cmd({ aim: 0, ads: true, fire: true }), () => cmd({ aim: Math.PI }));
    expect(ev.some((e) => e.type === 'eliminated' && e.player === 1)).toBe(true);
    expect(o.hp).toBe(0);
    expect([o.phaseCharges, o.railshotShots, o.grenadeShots, o.ricochetShots, o.tripwireShots, o.shield]).toEqual([0, 0, 0, 0, 0, 0]);
    expect(o.rollPhased).toBe(false);
  });
});

describe('spawn rates', () => {
  it('spawns every power-up equally often, except the Shield at half and the Rocket Launcher at 3/4', () => {
    const counts = new Map<string, number>();
    const N = 60000;
    for (let i = 0; i < N; i++) { const k = pickSpawnKind((i + 0.5) / N); counts.set(k, (counts.get(k) ?? 0) + 1); }
    const others = MATCH_SPAWN_KINDS.filter((k) => k !== 'shield' && k !== 'rocket');
    const each = counts.get(others[0])!;
    for (const k of others) expect(Math.abs(counts.get(k)! - each)).toBeLessThanOrEqual(2);
    expect(Math.abs(counts.get('shield')! - each / 2)).toBeLessThanOrEqual(2);
    expect(Math.abs(counts.get('rocket')! - each * 0.75)).toBeLessThanOrEqual(2);
    expect(counts.has('fpsrail')).toBe(false);
  });
});
