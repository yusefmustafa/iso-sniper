import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { aimThrough, createGame, secToTicks, step } from '../src/sim/sim';
import { hotTier, tierFor } from '../src/sim/hot';
import { hashState, cloneState } from '../src/net/snapshot';
import { emptyCommand, type Command, type GameState, type MatchRules } from '../src/sim/types';

const T = (s: number) => secToTicks(s, config);
const cmd = (over: Partial<Command> = {}): Command => ({ ...emptyCommand(), aimActive: true, ...over });
const none = (n: number) => Array.from({ length: n }, () => emptyCommand());

function play(g: GameState) {
  for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, none(g.players.length));
  expect(g.phase).toBe('playing');
}
function lineUp(g: GameState) {
  g.arena = { ...g.arena, boxes: [], movers: undefined, moverBase: undefined, brush: undefined, holes: undefined };
  g.pickups = [];
  g.players.forEach((p, i) => Object.assign(p, { x: -10 + i * 4, z: 0, invulnTicks: 0 }));
}
/** a shoots b once (aimed down the line, so it can't miss), then everyone waits out the bolt and the respawn. */
function kill(g: GameState, a: number, b: number) {
  const me = g.players[a], them = g.players[b];
  Object.assign(them, { invulnTicks: 0 });
  g.players.forEach((q, i) => { if (i !== a && i !== b) q.z = 6; }); // nobody else in the line of fire
  me.prevFire = false; me.boltTicks = 0; // a fresh press, even right after a respawn
  const c = none(g.players.length);
  c[a] = cmd({ aim: aimThrough(me.x, me.z, them.x, them.z), fire: true, ads: true }); // aimed: straight down the laser
  step(g, c);
  expect(g.players[b].hp).toBe(0);
  for (let i = 0; i < T(config.respawnTime + 0.5); i++) step(g, none(g.players.length));
  lineUp(g);
}
const blitz = (_n: number, extra: Partial<MatchRules> = {}): MatchRules => ({ mode: 'blitz', hp: 1, minutes: 5, map: 'range', ...extra });

describe('hot streak', () => {
  it('tiers come at 3, 6 and 9 kills in a row', () => {
    expect([0, 2, 3, 5, 6, 8, 9, 12].map((k) => tierFor(k, config))).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it('kills in a row heat you up; dying ends it', () => {
    const g = createGame({ seed: 5, players: 3, rules: blitz(3) });
    play(g); lineUp(g);
    kill(g, 0, 1);
    kill(g, 0, 2);
    expect(g.players[0].streak).toBe(2);
    expect(hotTier(g.players[0], config)).toBe(0);
    const c = none(3); c[0] = cmd({ aim: aimThrough(g.players[0].x, 0, g.players[1].x, 0), fire: true, ads: true });
    g.players[1].invulnTicks = 0;
    step(g, c);
    expect(g.events.map((e) => e.type)).toContain('hot');
    expect(g.players[0].streak).toBe(3);
    expect(hotTier(g.players[0], config)).toBe(1);
    for (let i = 0; i < T(config.respawnTime + 0.5); i++) step(g, none(3));
    lineUp(g);
    kill(g, 1, 0); // player 1 ends it
    expect(g.players[0].streak).toBe(0);
    expect(g.players[1].streak).toBe(1);
  });

  it('hot: 20% faster from tier 1; roll and reload a little quicker each tier', () => {
    const g = createGame({ seed: 5, players: 2, rules: blitz(2) });
    play(g); lineUp(g);
    const p = g.players[0];
    p.streak = 3; // tier 1
    for (let i = 0; i < T(1); i++) { const s = none(2); s[0] = cmd({ moveX: 1, sprint: true, aim: 0 }); step(g, s); }
    expect(g.players[0].vx).toBeCloseTo(config.sprintSpeed * (1 + config.hotSpeed), 3);
    expect(config.hotSpeed).toBe(0.2);
    for (let i = 0; i < T(1); i++) step(g, none(2));
    g.players[0].x = -10;
    const r = none(2); r[0] = cmd({ moveX: 1, roll: true, aim: 0 }); step(g, r);
    expect(g.players[0].rollTotalTicks).toBe(T(config.rollTime / (1 + config.hotRoll)));
    expect(g.events.some((e) => e.type === 'phase')).toBe(false); // tier 1 rolls are still rolls
    for (let i = 0; i < T(1.5); i++) step(g, none(2));
    g.players[0].streak = 9; // tier 3
    const f = none(2); f[0] = cmd({ aim: Math.PI, fire: true }); step(g, f);
    expect(g.players[0].boltTotalTicks).toBe(T(config.boltTime / (1 + 3 * config.hotReload)));
  });

  it('tier 2: rolls are Phase dashes, a roll\'s distance and cooldown, no charges', () => {
    const g = createGame({ seed: 5, players: 2, rules: blitz(2) });
    play(g); lineUp(g);
    const p = g.players[0];
    p.streak = 6; p.x = -12; p.z = 0;
    const x0 = p.x;
    const r = none(2); r[0] = cmd({ moveX: 1, roll: true, aim: 0 }); step(g, r);
    expect(g.events.some((e) => e.type === 'phase')).toBe(true);
    expect(g.players[0].phaseCharges).toBe(0);
    while (g.players[0].stance === 'roll') step(g, none(2));
    expect(g.players[0].x - x0).toBeGreaterThan(config.rollDistance - 0.4);
    expect(g.players[0].x - x0).toBeLessThan(config.rollDistance + 0.6);
    expect(g.players[0].rollCooldownTicks).toBe(T(config.rollCooldown / (1 + 2 * config.hotRoll)));
  });

  it('tier 3: lightning strikes only on a dash, on the nearest enemy; they kill, never the caller or a teammate', () => {
    const g = createGame({ seed: 9, players: 4, rules: blitz(4, { teams: 2, team: [0, 1, 0, 1] }) });
    play(g); lineUp(g);
    // An enemy nearest the caller with a teammate of the caller right beside them; another enemy far off.
    Object.assign(g.players[0], { x: -8, z: 0, streak: 9 });
    Object.assign(g.players[1], { x: 0, z: 0 });
    Object.assign(g.players[2], { x: 0.3, z: 0.3 });
    Object.assign(g.players[3], { x: 14, z: 8 });
    const marks: number[] = [], hit = new Set<number>();
    const run = (secs: number, dash: boolean) => {
      for (let i = 0; i < T(secs); i++) {
        g.players[0].x = -8; g.players[0].z = 0; // dash in place, over and over
        g.players[1].x = 0; g.players[1].z = 0; g.players[2].x = 0.3; g.players[2].z = 0.3; // hold still
        for (const q of g.players) q.invulnTicks = 0;
        const c = none(4); if (dash) c[0] = cmd({ moveX: 1, roll: i % 2 === 0, aim: 0 });
        step(g, c);
        for (const e of g.events) {
          if (e.type === 'stormMark') { if (!marks.length) expect(Math.hypot(e.x, e.z)).toBeLessThan(config.stormSpread + 0.5); marks.push(e.strike); expect(e.owner).toBe(0); }
          if (e.type === 'stormStrike') for (const h of e.hits) hit.add(h);
        }
      }
    };
    run(5, false);
    expect(marks.length).toBe(0); // no dash, no lightning
    run(6, true);
    expect(marks.length).toBeGreaterThanOrEqual(3);
    expect(hit.has(0)).toBe(false);
    expect(hit.has(2)).toBe(false); // the caller's teammate
    expect(hit.has(1)).toBe(true);
    expect(g.players[2].hp).toBeGreaterThan(0);
    expect(g.stats.kills[0]).toBeGreaterThan(0);
    expect(g.stats.deaths[0] + g.stats.deaths[2]).toBe(0);
    expect(g.players[0].streak).toBeGreaterThan(9); // lightning kills keep the streak going
  });

  it('the storm replays exactly (it is in the sync hash)', () => {
    const g = createGame({ seed: 11, players: 2, rules: blitz(2) });
    play(g); lineUp(g);
    g.players[0].streak = 9;
    const r = none(2); r[0] = cmd({ moveX: 1, roll: true, aim: 0 }); step(g, r);
    expect((g.strikes ?? []).length).toBeGreaterThan(0);
    const copy = cloneState(g);
    for (let i = 0; i < T(2); i++) { step(g, none(2)); step(copy, none(2)); }
    expect(hashState(copy)).toBe(hashState(g));
  });

  it('off in the config: nobody heats up', () => {
    const cfg = { ...config, hotStreak: 0 };
    expect(tierFor(9, cfg)).toBe(0);
  });

  it('the streak is in the sync hash (rollback catches a mismatch)', () => {
    const g = createGame({ seed: 5, players: 4, rules: blitz(4, { teams: 2, team: [0, 1, 0, 1] }) });
    play(g); lineUp(g);
    const before = hashState(cloneState(g));
    g.players[0].streak = 1;
    expect(hashState(g)).not.toBe(before);
  });

  it('HP mode: the survivor keeps the streak into the next round', () => {
    const g = createGame({ seed: 5, players: 2, rules: { mode: 'hp', hp: 1, minutes: 1, map: 'range' } });
    play(g); lineUp(g);
    const c = none(2); c[0] = cmd({ aim: aimThrough(g.players[0].x, 0, g.players[1].x, 0), fire: true });
    step(g, c);
    expect(g.players[0].streak).toBe(1);
    for (let i = 0; i < T(6) && g.round < 2; i++) step(g, none(2));
    expect(g.round).toBe(2);
    expect(g.players[0].streak).toBe(1);
    expect(g.players[1].streak).toBe(0);
  });
});
