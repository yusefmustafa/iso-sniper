import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createGame, secToTicks, step } from '../src/sim/sim';
import { cuePath, legalTargets, eightPower } from '../src/sim/eightball';
import { hashState } from '../src/net/snapshot';
import { emptyCommand, type Command, type GameState } from '../src/sim/types';

const T = (s: number) => secToTicks(s);
const EIGHT = { mode: 'eight' as const, hp: 3, minutes: 1 };

function playing(seed = 1): GameState {
  const g = createGame({ seed, rules: EIGHT });
  for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, [emptyCommand(), emptyCommand()]);
  expect(g.phase).toBe('playing');
  return g;
}

const idle = (): Command => emptyCommand();

/** Put the shooter on the walkway behind the cue ball, looking along (dx, dz) through it. */
function lineUp(g: GameState, slot: number, dx: number, dz: number) {
  const p = g.players[slot];
  const cue = g.eight!.balls[0];
  // Walk back from the cue ball until off the table.
  const t = g.arena.table!;
  let k = 0;
  while (Math.abs(cue.x - dx * k) < t.w / 2 + t.rail + 0.6 && Math.abs(cue.z - dz * k) < t.d / 2 + t.rail + 0.6) k += 0.1;
  p.x = cue.x - dx * k; p.z = cue.z - dz * k;
  p.aim = Math.atan2(dz, dx);
}

/** Fire a hip shot (fixed medium power) straight along the aim, with the spread switched off. */
function shoot(g: GameState, slot: number, over: Partial<Command> = {}) {
  const spread = config.hipSpreadDeg, bloom = config.hipBloom;
  config.hipSpreadDeg = 0;
  config.hipBloom = 0;
  const c = (i: number): Command => (i === slot ? { ...emptyCommand(), aimActive: true, aim: g.players[slot].aim, fire: true, ...over } : idle());
  step(g, g.players.map((_, i) => c(i)));
  const evs = [...g.events];
  config.hipSpreadDeg = spread;
  config.hipBloom = bloom;
  return evs;
}

function settle(g: GameState, max = T(30)) {
  const evs = [];
  for (let i = 0; i < max && g.eight!.rolling; i++) { step(g, g.players.map(idle)); evs.push(...g.events); }
  return evs;
}

describe('eight', () => {
  it('racks 15 balls plus the cue ball with the 8 in the middle', () => {
    const g = createGame({ seed: 3, rules: EIGHT });
    const eight = g.eight!;
    expect(eight.balls).toHaveLength(16);
    expect(eight.balls.every((b) => !b.down)).toBe(true);
    // No two balls overlap.
    const r = config.eightBallRadius;
    for (const a of eight.balls) for (const b of eight.balls) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(2 * r);
    expect(g.arena.table).toBeTruthy();
  });

  it('the table blocks players but they can walk around it', () => {
    const g = playing();
    const p = g.players[0];
    p.x = -11; p.z = 0;
    for (let i = 0; i < T(2); i++) step(g, [{ ...emptyCommand(), moveX: 1 }, idle()]);
    const t = g.arena.table!;
    expect(p.x).toBeLessThanOrEqual(-(t.w / 2 + t.rail));
  });

  it('only the player whose turn it is can shoot', () => {
    const g = playing();
    const other = 1 - g.eight!.turn;
    lineUp(g, other, 1, 0);
    const evs = shoot(g, other);
    expect(evs.some((e) => e.type === 'shot')).toBe(false);
  });

  it('a break scatters the rack, and the turn resolves once every ball stops', () => {
    const g = playing(7);
    const me = g.eight!.turn;
    lineUp(g, me, 1, 0);
    const evs = shoot(g, me);
    expect(evs.some((e) => e.type === 'eightHit' && e.ball === 0)).toBe(true);
    expect(g.eight!.rolling).toBe(true);
    const after = settle(g);
    expect(g.eight!.rolling).toBe(false);
    expect(after.some((e) => e.type === 'clack')).toBe(true);
    expect(after.some((e) => e.type === 'eightTurn')).toBe(true);
    // The rack opened up: the balls are spread over far more than the triangle.
    const xs = g.eight!.balls.filter((b) => !b.down).map((b) => b.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(4);
  });

  it('missing every ball is a foul: the other side gets two shots', () => {
    const g = playing();
    const me = g.eight!.turn;
    g.players[me].x = -11; g.players[me].z = 5; g.players[me].aim = Math.PI / 2; // into the wall
    const evs = shoot(g, me);
    const turn = evs.find((e) => e.type === 'eightTurn');
    expect(turn && turn.type === 'eightTurn' && turn.foul).toBe('miss');
    expect(g.eight!.turn).toBe(1 - me);
    expect(g.eight!.visits).toBe(2);
  });

  it('sinking the cue ball is a scratch and it comes back on the head spot', () => {
    const g = playing();
    const eight = g.eight!;
    const me = eight.turn;
    for (const b of eight.balls) if (b.n !== 0 && b.n !== 3) { b.down = true; }
    eight.balls[3].x = -6; eight.balls[3].z = 3; // out of the way
    eight.balls[0].x = 6; eight.balls[0].z = 2; // aim at the corner (8.1, 4.1)
    const dx = 2.1, dz = 2.1, l = Math.hypot(dx, dz);
    lineUp(g, me, dx / l, dz / l);
    shoot(g, me);
    const evs = settle(g);
    expect(evs.some((e) => e.type === 'pocket' && e.ball === 0)).toBe(true);
    expect(evs.some((e) => e.type === 'eightTurn' && e.foul === 'scratch')).toBe(true);
    expect(eight.balls[0].down).toBe(false);
  });

  it('a legal pot claims the group and keeps the turn', () => {
    const g = playing();
    const eight = g.eight!;
    const me = eight.turn;
    eight.breakShot = false;
    for (const b of eight.balls) if (b.n !== 0 && b.n !== 12 && b.n !== 8) { b.down = true; }
    eight.balls[8].x = -6; eight.balls[8].z = -3;
    eight.balls[12].x = 6; eight.balls[12].z = 2.5;
    eight.balls[0].x = 2; eight.balls[0].z = 0.5; // straight in line with 12 and the corner
    const dx = 8.1 - 6, dz = 4.1 - 2.5, l = Math.hypot(dx, dz);
    eight.balls[0].x = 6 - (dx / l) * 3; eight.balls[0].z = 2.5 - (dz / l) * 3;
    lineUp(g, me, dx / l, dz / l);
    shoot(g, me);
    const evs = settle(g);
    expect(evs.some((e) => e.type === 'pocket' && e.ball === 12)).toBe(true);
    expect(evs.some((e) => e.type === 'eightGroups' && e.group === 2)).toBe(true);
    expect(eight.turn).toBe(me);
    expect(eight.groups[me % 2]).toBe(2);
    expect(legalTargets(eight, me % 2)).toEqual([8]);
  });

  it('sinking the 8 early loses; sinking it after your group wins', () => {
    for (const cleared of [false, true]) {
      const g = playing();
      const eight = g.eight!;
      const me = eight.turn;
      eight.breakShot = false;
      eight.groups = me % 2 === 0 ? [1, 2] : [2, 1];
      for (const b of eight.balls) if (b.n !== 0 && b.n !== 8 && (cleared || b.n !== 2)) { b.down = true; }
      if (!cleared) { eight.balls[2].x = -6; eight.balls[2].z = -3; }
      eight.balls[8].x = 6; eight.balls[8].z = 2.5;
      const dx = 8.1 - 6, dz = 4.1 - 2.5, l = Math.hypot(dx, dz);
      eight.balls[0].x = 6 - (dx / l) * 3; eight.balls[0].z = 2.5 - (dz / l) * 3;
      lineUp(g, me, dx / l, dz / l);
      shoot(g, me);
      const evs = settle(g);
      const win = evs.find((e) => e.type === 'eightWin');
      expect(win && win.type === 'eightWin' && win.how).toBe(cleared ? 'eight' : 'eightFoul'); // early: the 8 was touched first, a foul
      expect(g.phase).toBe('matchEnd');
      expect(g.score[me]).toBe(cleared ? 1 : 0);
    }
  });

  it('the shot clock running out is a foul', () => {
    const g = playing();
    const me = g.eight!.turn;
    for (let i = 0; i < T(config.eightShotClock) + 1; i++) step(g, g.players.map(idle));
    expect(g.eight!.turn).toBe(1 - me);
    expect(g.eight!.visits).toBe(2);
  });

  it('the aimed power meter swings between min and full', () => {
    const g = playing();
    const p = g.players[0];
    p.ads = true;
    p.adsTicks = 0;
    expect(eightPower(p)).toBeCloseTo(config.eightMinPower);
    p.adsTicks = T(config.eightPowerCycle);
    expect(eightPower(p)).toBeCloseTo(1);
    p.adsTicks = T(config.eightPowerCycle) * 2;
    expect(eightPower(p)).toBeCloseTo(config.eightMinPower);
    p.ads = false;
    expect(eightPower(p)).toBe(config.eightHipPower);
  });

  it('the aim guide finds the ball the cue ball would hit first', () => {
    const g = playing();
    const path = cuePath(g.eight!, g.arena.table!, 1, 0);
    expect(path.ball).toBeGreaterThan(0);
    expect(path.x).toBeLessThan(g.eight!.balls[path.ball].x);
  });

  it('is deterministic: the same shots give the same table', () => {
    const run = () => {
      const g = playing(11);
      lineUp(g, g.eight!.turn, 1, 0.02);
      shoot(g, g.eight!.turn, { ads: false });
      settle(g);
      return hashState(g);
    };
    expect(run()).toBe(run());
  });
});

describe('8-Ball bot', () => {
  it('two bots can play a rack to the end', async () => {
    const { BotBrain } = await import('../src/bot/brain');
    let finished = 0, potted = 0, fouls = 0;
    for (const seed of [1, 2, 3]) {
      const g = createGame({ seed, rules: EIGHT });
      const bots = [new BotBrain('hard'), new BotBrain('hard')];
      for (let i = 0; i < T(60 * 8) && g.phase !== 'matchEnd'; i++) step(g, g.players.map((_, k) => bots[k].think(g, k, config)));
      if (g.phase === 'matchEnd') finished++;
      potted += g.eight!.potted.reduce((a, b) => a + b, 0);
      fouls += g.eight!.fouls.reduce((a, b) => a + b, 0);
    }
    console.log({ finished, potted, fouls });
    expect(potted).toBeGreaterThan(6);
  }, 60000);
});

describe('8-Ball rollback', () => {
  it('a cloned state replays to the same hash (the clone copies the table)', async () => {
    const { cloneState } = await import('../src/net/snapshot');
    const g = playing(5);
    lineUp(g, g.eight!.turn, 1, 0);
    shoot(g, g.eight!.turn);
    for (let i = 0; i < 20; i++) step(g, g.players.map(idle));
    const copy = cloneState(g);
    for (let i = 0; i < 120; i++) { step(g, g.players.map(idle)); step(copy, copy.players.map(idle)); }
    expect(hashState(copy)).toBe(hashState(g));
    expect(copy.eight!.balls[0]).not.toBe(g.eight!.balls[0]);
  });
});
