import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { touchAssist } from '../src/input/assist';
import { aimThrough, createGame } from '../src/sim/sim';

const DEG = Math.PI / 180;

function duel(ax: number, az: number, bx: number, bz: number) {
  const s = createGame({ players: 2 });
  s.arena.boxes = [];
  Object.assign(s.players[0], { x: ax, z: az });
  Object.assign(s.players[1], { x: bx, z: bz });
  return s;
}

describe('touch aim help', () => {
  it('leans a near miss toward the player', () => {
    const s = duel(0, 0, 10, 0);
    const on = aimThrough(0, 0, 10, 0);
    const aim = on + 3 * DEG;
    const out = touchAssist(s, 0, s.players[0], aim, config);
    expect(Math.abs(out - on)).toBeLessThan(Math.abs(aim - on));
    expect(Math.abs(out - on)).toBeGreaterThan(0);
  });

  it('leaves a clear miss alone', () => {
    const s = duel(0, 0, 10, 0);
    const aim = aimThrough(0, 0, 10, 0) + 20 * DEG;
    expect(touchAssist(s, 0, s.players[0], aim, config)).toBe(aim);
  });

  it('does not pull through cover', () => {
    const s = duel(0, 0, 10, 0);
    s.arena.boxes = [{ x: 5, z: 0, w: 1, d: 4, h: 1.5 } as (typeof s.arena.boxes)[number]];
    const aim = aimThrough(0, 0, 10, 0) + 3 * DEG;
    expect(touchAssist(s, 0, s.players[0], aim, config)).toBe(aim);
  });

  it('ignores players who are down', () => {
    const s = duel(0, 0, 10, 0);
    s.players[1].hp = 0;
    const aim = aimThrough(0, 0, 10, 0) + 3 * DEG;
    expect(touchAssist(s, 0, s.players[0], aim, config)).toBe(aim);
  });
});
