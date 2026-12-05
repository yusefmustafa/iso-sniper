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

  // yusef 2026-12-05: the storm strikes now and then at random spots in a big ring round the Storm Surger.
  it('tier 3: lightning strikes intermittently round the player, not on dashes; it kills, never the caller or a teammate', () => {
    const g = createGame({ seed: 9, players: 4, rules: blitz(4, { teams: 2, team: [0, 1, 0, 1] }) });
    play(g); lineUp(g);
    Object.assign(g.players[0], { x: 0, z: 0, streak: 9 });
    const marks: { t: number; x: number; z: number }[] = [], hit = new Set<number>();
    let pending: { x: number; z: number } | null = null;
    for (let i = 0; i < T(40); i++) {
      g.players[0].x = 0; g.players[0].z = 0; // standing still: no dashes
      // The enemy steps onto each mark as it appears; the teammate stands on it too.
      if (pending) { for (const id of [1, 2]) Object.assign(g.players[id], { x: pending.x, z: pending.z }); }
      Object.assign(g.players[3], { x: 18, z: 11 });
      for (const q of g.players) { q.invulnTicks = 0; if (q.hp <= 0) q.hp = 3; }
      step(g, none(4));
      for (const e of g.events) {
        if (e.type === 'stormMark') { marks.push({ t: g.tick, x: e.x, z: e.z }); expect(e.owner).toBe(0); pending = { x: e.x, z: e.z }; }
        if (e.type === 'stormStrike') { for (const h of e.hits) hit.add(h); pending = null; }
      }
    }
    // Aimed (yusef 2026-12-05): each lands within stormScatter of the enemy it went for (players 1 or 3, never the teammate's spot unless an enemy is on it).
    for (const m of marks) expect(Math.hypot(m.x, m.z)).toBeLessThan(config.stormSpread + 0.01);
    // Intermittent: one call every stormInterval to stormInterval + stormJitter seconds (a call may bring two).
    const calls = [...new Set(marks.map((m) => m.t))];
    expect(calls.length).toBeGreaterThanOrEqual(Math.floor(38 / (config.stormInterval + config.stormJitter)));
    expect(calls.length).toBeLessThanOrEqual(Math.ceil(40 / config.stormInterval) + 1);
    for (let i = 1; i < calls.length; i++) expect(calls[i] - calls[i - 1]).toBeGreaterThanOrEqual(T(config.stormInterval) - 1);
    expect(hit.has(0)).toBe(false);
    expect(hit.has(2)).toBe(false); // the caller's teammate
    expect(hit.has(1)).toBe(true);
    expect(g.stats.kills[0]).toBeGreaterThan(0);
    expect(g.stats.deaths[0] + g.stats.deaths[2]).toBe(0);
  });

  it('tier 3 aims: on the closest enemy in range, at the edge of the radius toward one out of range', () => {
    const marksFor = (enemy: { x: number; z: number }, mate: { x: number; z: number }) => {
      const g = createGame({ seed: 21, players: 4, rules: blitz(4, { teams: 2, team: [0, 1, 0, 1] }) });
      play(g); lineUp(g);
      const out: { x: number; z: number }[] = [];
      for (let i = 0; i < T(12); i++) {
        Object.assign(g.players[0], { x: -10, z: 0, streak: 9 });
        Object.assign(g.players[1], enemy); Object.assign(g.players[3], { x: 18, z: 11 }); Object.assign(g.players[2], mate);
        for (const q of g.players) { q.invulnTicks = 99; if (q.hp <= 0) q.hp = 3; }
        step(g, none(4));
        for (const e of g.events) if (e.type === 'stormMark') out.push({ x: e.x, z: e.z });
      }
      expect(out.length).toBeGreaterThan(2);
      return out;
    };
    // In range (5 m away): on them, give or take the scatter; the teammate standing closer is ignored.
    for (const m of marksFor({ x: -5, z: 0 }, { x: -8, z: 2 })) expect(Math.hypot(m.x + 5, m.z)).toBeLessThanOrEqual(config.stormScatter + 0.01);
    // Out of range (20 m away along +x): at the radius' edge toward them.
    for (const m of marksFor({ x: 10, z: 0 }, { x: -8, z: 2 })) {
      expect(Math.hypot(m.x + 10, m.z)).toBeLessThanOrEqual(config.stormSpread + 0.01);
      expect(Math.hypot(m.x - (-10 + config.stormSpread), m.z)).toBeLessThanOrEqual(config.stormScatter + 0.01);
    }
  });

  it('below tier 3 there is no storm', () => {
    const g = createGame({ seed: 4, players: 2, rules: blitz(2) });
    play(g); lineUp(g);
    g.players[0].streak = 8;
    let marks = 0;
    for (let i = 0; i < T(15); i++) { g.players[0].invulnTicks = 0; step(g, none(2)); marks += g.events.filter((e) => e.type === 'stormMark').length; }
    expect(marks).toBe(0);
  });

  it('the storm replays exactly (it is in the sync hash)', () => {
    const g = createGame({ seed: 11, players: 2, rules: blitz(2) });
    play(g); lineUp(g);
    g.players[0].streak = 9;
    for (let i = 0; i < T(config.stormFirst) + 2; i++) step(g, none(2));
    expect((g.strikes ?? []).length).toBeGreaterThan(0);
    const copy = cloneState(g);
    for (let i = 0; i < T(6); i++) { step(g, none(2)); step(copy, none(2)); }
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
