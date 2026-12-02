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
  const c = none(g.players.length);
  c[a] = cmd({ aim: aimThrough(me.x, me.z, them.x, them.z), fire: true });
  step(g, c);
  expect(g.players[b].hp).toBe(0);
  for (let i = 0; i < T(config.respawnTime + 0.5); i++) step(g, none(g.players.length));
  lineUp(g);
}
const blitz = (_n: number, extra: Partial<MatchRules> = {}): MatchRules => ({ mode: 'blitz', hp: 1, minutes: 5, map: 'range', ...extra });

describe('hot streak', () => {
  it('tiers come at 2, 3 and 5 kills in a row', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((k) => tierFor(k, config))).toEqual([0, 0, 1, 2, 2, 3, 3]);
  });

  it('kills in a row heat you up; dying ends it', () => {
    const g = createGame({ seed: 5, players: 3, rules: blitz(3) });
    play(g); lineUp(g);
    const events: string[] = [];
    kill(g, 0, 1);
    expect(g.players[0].streak).toBe(1);
    expect(hotTier(g.players[0], config)).toBe(0);
    const c = none(3); c[0] = cmd({ aim: aimThrough(g.players[0].x, 0, g.players[2].x, 0), fire: true });
    step(g, c);
    for (const e of g.events) events.push(e.type);
    expect(events).toContain('hot');
    expect(g.players[0].streak).toBe(2);
    expect(hotTier(g.players[0], config)).toBe(1);
    for (let i = 0; i < T(config.respawnTime + 0.5); i++) step(g, none(3));
    lineUp(g);
    kill(g, 1, 0); // player 1 ends it
    expect(g.players[0].streak).toBe(0);
    expect(g.players[1].streak).toBe(1);
  });

  it('a hot player reloads, rolls and runs faster', () => {
    const g = createGame({ seed: 5, players: 2, rules: blitz(2) });
    play(g); lineUp(g);
    const p = g.players[0];
    p.streak = 5; // tier 3
    const c = none(2); c[0] = cmd({ aim: 0, fire: true });
    step(g, c);
    expect(p.boltTotalTicks).toBe(T(config.boltTime / (1 + 3 * config.hotReload)));
    expect(p.boltTotalTicks).toBeLessThan(T(config.boltTime));
    for (let i = 0; i < T(1); i++) step(g, none(2));
    // Sprint for a second: top speed is 15% higher.
    for (let i = 0; i < T(1); i++) { const s = none(2); s[0] = cmd({ moveX: 1, sprint: true, aim: 0 }); step(g, s); }
    expect(g.players[0].vx).toBeCloseTo(config.sprintSpeed * (1 + 3 * config.hotSpeed), 3);
    // Roll: same distance in less time.
    const q = g.players[0];
    q.x = -10; q.vx = 0; q.stance = 'normal';
    for (let i = 0; i < T(1); i++) step(g, none(2));
    const x0 = g.players[0].x;
    const r = none(2); r[0] = cmd({ moveX: 1, roll: true, aim: 0 }); step(g, r);
    expect(g.players[0].rollTotalTicks).toBe(T(config.rollTime / (1 + 3 * config.hotRoll)));
    let ticks = 1;
    while (g.players[0].stance === 'roll') { step(g, none(2)); ticks++; }
    expect(ticks).toBeLessThan(T(config.rollTime));
    expect(g.players[0].x - x0).toBeGreaterThan(config.rollDistance * 0.9);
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
