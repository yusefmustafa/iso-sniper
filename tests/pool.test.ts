import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { hashState } from '../src/net/snapshot';
import { rackBalls } from '../src/sim/pool';
import { createGame, secToTicks, shotOrigin, step } from '../src/sim/sim';
import { emptyCommand, type Command, type GameState } from '../src/sim/types';

const T = (s: number) => secToTicks(s);
const rules = { mode: 'pool' as const, hp: 3, minutes: 2 };
const cmd = (over: Partial<Command> = {}): Command => ({ ...emptyCommand(), aimActive: true, ...over });

function table(players = 2, seed = 1): GameState {
  const g = createGame({ seed, players, rules });
  for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, g.players.map(() => emptyCommand()));
  expect(g.phase).toBe('playing');
  return g;
}

function run(g: GameState, ticks: number, c0: (g: GameState) => Command = () => cmd()) {
  const events = [];
  for (let i = 0; i < ticks; i++) { step(g, g.players.map((_, k) => (k === 0 ? c0(g) : cmd({ aim: Math.PI })))); events.push(...g.events); }
  return events;
}

/** Aim so the shot line (which starts a little right of the body) passes through (x, z). */
const aimAtPoint = (g: GameState, x: number, z: number) => {
  const p = g.players[0];
  let a = Math.atan2(z - p.z, x - p.x);
  for (let i = 0; i < 4; i++) {
    const o = shotOrigin(p.x, p.z, a);
    a = Math.atan2(z - o.z, x - o.x);
  }
  return a;
};

describe('pool brawl', () => {
  it('racks 7 balls each plus the 8 in a duel, 12 split evenly in a free-for-all', () => {
    const duel = rackBalls(2, config);
    expect(duel.length).toBe(15);
    expect(duel.filter((b) => b.owner === 0).map((b) => b.id).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(duel.filter((b) => b.owner === 1).map((b) => b.id).sort((a, b) => a - b)).toEqual([9, 10, 11, 12, 13, 14, 15]);
    // A duel's rack is fair: each of player 0's balls has a player 1 ball mirrored through the middle.
    for (const b of duel.filter((b) => b.owner === 0)) expect(duel.some((c) => c.owner === 1 && c.x === -b.x && c.z === -b.z)).toBe(true);
    const four = rackBalls(4, config);
    expect(four.length).toBe(13);
    for (let o = 0; o < 4; o++) expect(four.filter((b) => b.owner === o).length).toBe(3);
    expect(four.filter((b) => b.id === 8).length).toBe(1);
  });

  it('starts on the table map with pockets, one-hit health, no power-ups', () => {
    const g = table();
    expect(g.arena.pockets?.length).toBe(6);
    expect(g.arena.boxes.length).toBe(0);
    run(g, T(20));
    expect(g.pickups.length).toBe(0);
  });

  it('an aimed shot at a ball sends it rolling along the shot line; balls block shots', () => {
    const g = table();
    const ball = g.pool!.balls.find((b) => b.id === 8)!;
    // Clear the rest of the rack out of the way.
    for (const b of g.pool!.balls) if (b !== ball) b.down = true;
    const p = g.players[0];
    p.z = 0;
    run(g, 20, () => cmd({ ads: true, aim: aimAtPoint(g, ball.x, ball.z) }));
    const ev = run(g, 1, () => cmd({ ads: true, fire: true, aim: aimAtPoint(g, ball.x, ball.z) }));
    const shot = ev.find((e) => e.type === 'shot');
    expect(shot && shot.type === 'shot' && shot.hit).toBe(null); // stopped on the ball, not the player behind it
    expect(ball.vx).toBeGreaterThan(10);
    expect(Math.abs(ball.vz)).toBeLessThan(2);
    expect(ball.by).toBe(0);
  });

  it('a ball sunk scores for its owner; a fast ball shoves a player and a player knocked into a pocket is a point for the shover', () => {
    const g = table();
    const pool = g.pool!;
    for (const b of pool.balls) b.down = true;
    // Player 1's ball rolls into the top right corner pocket.
    const mine = pool.balls.find((b) => b.owner === 1)!;
    Object.assign(mine, { down: false, x: 17, z: -8, vx: 8, vz: -8, by: 0 });
    run(g, 60);
    expect(mine.down).toBe(true);
    expect(g.score[1]).toBe(1);
    expect(pool.sunk[1]).toBe(1);

    // Player 1 stands by the side pocket; a ball from player 0 slams them into it.
    const o = g.players[1];
    o.x = 0; o.z = -8.4; o.invulnTicks = 0;
    const hammer = pool.balls.find((b) => b.owner === 0)!;
    Object.assign(hammer, { down: false, x: 0, z: -4, vx: 0, vz: -20, by: 0 });
    const ev = run(g, 60);
    expect(ev.some((e) => e.type === 'ballHit' && e.player === 1)).toBe(true);
    const fell = ev.find((e) => e.type === 'pocketed');
    expect(fell && fell.type === 'pocketed' && fell.by).toBe(0);
    expect(g.score[0]).toBe(1);
    expect(o.hp).toBe(0);
    run(g, T(config.poolRespawnTime) + 12);
    expect(g.players[1].hp).toBe(1); // back on the table
  });

  it('the 8 ball wins only once your balls are down; earlier it is a foul and comes back', () => {
    const g = table();
    const pool = g.pool!;
    const eight = pool.balls.find((b) => b.id === 8)!;
    for (const b of pool.balls) if (b !== eight) b.down = true;
    g.score[0] = 2;
    Object.assign(eight, { x: -17, z: -8, vx: -8, vz: -8, by: 0 });
    const ev = run(g, 30);
    expect(ev.some((e) => e.type === 'potted' && e.ball === 8 && e.foul)).toBe(true);
    expect(g.score[0]).toBe(1);
    expect(g.phase).toBe('playing');
    run(g, T(config.poolRespot) + 2);
    expect(eight.down).toBe(false);
    expect(eight.x).toBe(0);

    pool.sunk[0] = pool.owned[0];
    Object.assign(eight, { x: 17, z: 8, vx: 8, vz: 8, by: 0 });
    const ev2 = run(g, 30);
    expect(ev2.some((e) => e.type === 'matchWon' && e.player === 0)).toBe(true);
    expect(g.phase).toBe('matchEnd');
  });

  it('is deterministic: the same inputs give the same table', () => {
    const play = () => {
      const g = table(2, 9);
      for (let i = 0; i < 900; i++) {
        const t = i / 60;
        step(g, [cmd({ moveX: Math.sin(t), moveZ: Math.cos(t * 1.3), aim: t, fire: i % 40 === 0, ads: i % 80 > 40, roll: i % 97 === 0 }),
          cmd({ moveX: -Math.sin(t * 0.7), moveZ: Math.cos(t), aim: -t, fire: i % 33 === 0 })]);
      }
      return g;
    };
    const a = play(), b = play();
    expect(hashState(a)).toBe(hashState(b));
    expect(a.pool!.balls.some((x) => x.vx !== 0 || x.x !== b.pool!.balls[0].x)).toBe(true);
  });

  it('a shot kills in one hit, a point for the shooter, and they come back where they fell', () => {
    const g = table();
    for (const b of g.pool!.balls) b.down = true; // clear line
    const o = g.players[1];
    o.x = 4; o.z = 3; o.invulnTicks = 0;
    run(g, 20, () => cmd({ ads: true, aim: aimAtPoint(g, o.x, o.z) }));
    const ev = run(g, 1, () => cmd({ ads: true, fire: true, aim: aimAtPoint(g, o.x, o.z) }));
    expect(ev.some((e) => e.type === 'eliminated' && e.player === 1 && e.by === 0)).toBe(true);
    expect(o.hp).toBe(0);
    expect(g.score[0]).toBe(1);
    run(g, T(config.poolRespawnTime) + 12);
    const back = g.players[1];
    expect(back.hp).toBe(1);
    expect(Math.hypot(back.x - 4, back.z - 3)).toBeLessThan(0.01);
    expect(back.invulnTicks).toBeGreaterThan(0);
  });

  it('walking into a ball does not move it: the ball is solid', () => {
    const g = table();
    const pool = g.pool!;
    for (const b of pool.balls) b.down = true;
    const b = pool.balls[1];
    const p = g.players[0];
    const bx = p.x + 2;
    Object.assign(b, { down: false, x: bx, z: p.z, vx: 0, vz: 0 });
    run(g, 60, () => cmd({ moveX: 1, aim: 0 }));
    expect(b.x).toBe(bx);
    expect(b.vx).toBe(0);
    expect(p.x).toBeLessThan(b.x - config.poolBallRadius - config.playerRadius + 0.01);
  });
});
