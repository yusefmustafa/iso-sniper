import { describe, expect, it } from 'vitest';
import { stickCrosshair } from '../src/render/stickAim';

const DEG = Math.PI / 180;
const HALF = 4 * DEG, R = 0.4;
const point = (aim: number, d: number) => ({ x: Math.cos(aim) * d, z: Math.sin(aim) * d });

describe('stick crosshair', () => {
  it('slides along the enemy range and over them as the stick sweeps (no stop, no jump)', () => {
    // The recorded case: one dummy far away (16 m). Before, the crosshair parked at 7 m and only
    // jumped out to the dummy when the aim was within a few degrees of them.
    const enemy = { x: 16, z: 0 };
    let prev: { x: number; z: number } | null = null;
    for (let a = -60; a <= 60; a += 0.25) {
      const pick = stickCrosshair(0, 0, a * DEG, [null, enemy], 60, HALF, R);
      expect(pick.target).toBe(1);
      expect(pick.dist).toBeCloseTo(16);
      const q = point(a * DEG, pick.dist);
      if (prev) expect(Math.hypot(q.x - prev.x, q.z - prev.z)).toBeLessThan(0.1); // a smooth arc, 0.07 m per step
      prev = q;
      expect(pick.onTarget).toBe(Math.abs(a * DEG) <= HALF + Math.atan2(R, 16));
    }
  });

  it('passes right over the enemy: at zero offset the crosshair is on them', () => {
    const enemy = { x: 6, z: 8 }; // 10 m away
    const aim = Math.atan2(8, 6);
    const pick = stickCrosshair(0, 0, aim, [enemy], 60, HALF, R);
    const q = point(aim, pick.dist);
    expect(Math.hypot(q.x - enemy.x, q.z - enemy.z)).toBeLessThan(1e-9);
    expect(pick.onTarget).toBe(true);
  });

  it('never stops on cover, only at the outer wall', () => {
    // stickCrosshair takes no cover at all; the outer wall clamps it.
    expect(stickCrosshair(0, 0, 0, [{ x: 16, z: 0 }], 9, HALF, R).dist).toBe(9);
    expect(stickCrosshair(0, 0, 0, [], 60, HALF, R)).toEqual({ dist: 7, target: -1, onTarget: false });
    expect(stickCrosshair(0, 0, 0, [], 3, HALF, R).dist).toBe(3);
  });

  it('ignores players behind you and right on top of you', () => {
    expect(stickCrosshair(0, 0, 0, [{ x: -10, z: 0 }], 60, HALF, R).target).toBe(-1);
    expect(stickCrosshair(0, 0, 0, [{ x: 0, z: 10 }], 60, HALF, R).target).toBe(-1); // 90° off
    expect(stickCrosshair(0, 0, 0, [{ x: 1, z: 0 }], 60, HALF, R).target).toBe(-1);
  });

  it('free-for-all: hands over between two players once, halfway between them', () => {
    const a = point(-30 * DEG, 6), b = point(30 * DEG, 18);
    let switches = 0, last = -2, switchAt = NaN;
    for (let deg = -50; deg <= 50; deg += 0.5) {
      const t = stickCrosshair(0, 0, deg * DEG, [a, null, b], 60, HALF, R).target;
      if (last !== -2 && t !== last) { switches++; switchAt = deg; }
      last = t;
    }
    expect(switches).toBe(1);
    expect(Math.abs(switchAt)).toBeLessThanOrEqual(0.5);
  });

  it('picks the right player in a full 4-player sweep from many spots (fuzz)', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let n = 0; n < 2000; n++) {
      const others = [0, 1, 2].map(() => ({ x: rnd() * 30 - 15, z: rnd() * 30 - 15 }));
      const aim = rnd() * Math.PI * 2;
      const pick = stickCrosshair(0, 0, aim, others, 60, HALF, R);
      expect(pick.dist).toBeGreaterThanOrEqual(1.5);
      expect(pick.dist).toBeLessThanOrEqual(60);
      if (pick.target >= 0) {
        const off = (o: { x: number; z: number }) => Math.abs(Math.atan2(Math.sin(Math.atan2(o.z, o.x) - aim), Math.cos(Math.atan2(o.z, o.x) - aim)));
        for (const o of others) if (Math.hypot(o.x, o.z) >= 1.5) expect(off(others[pick.target])).toBeLessThanOrEqual(off(o) + 1e-12);
      }
    }
  });
});
