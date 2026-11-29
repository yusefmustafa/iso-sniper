import { describe, expect, it } from 'vitest';
import { PushHold, STICK_FAR, STICK_NEAR, playerAtCrosshair, stickDistance } from '../src/render/stickAim';

const DEG = Math.PI / 180;
const HALF = 4 * DEG, R = 0.4;

describe('stick crosshair distance', () => {
  it('follows the push directly: near at a light push, far at a full one, smooth in between', () => {
    expect(stickDistance(0)).toBe(STICK_NEAR);
    expect(stickDistance(1)).toBe(STICK_FAR);
    let prev = stickDistance(0);
    for (let p = 0.01; p <= 1.0001; p += 0.01) {
      const d = stickDistance(p);
      expect(d).toBeGreaterThan(prev);
      expect(d - prev).toBeLessThan(0.2); // 1% more push never moves it more than 0.12 m
      prev = d;
    }
    expect(stickDistance(-1)).toBe(STICK_NEAR);
    expect(stickDistance(5)).toBe(STICK_FAR);
  });

  it('keeps where you left it when the stick springs back on release', () => {
    const h = new PushHold();
    let t = 0;
    for (const v of [0.3, 0.6, 0.9, 0.9, 0.9]) h.update(v, (t += 16));
    // A controller stick springing back: two fast in-between readings, then the deadzone.
    h.update(0.5, (t += 16)); h.update(0.1, (t += 16)); h.update(null, (t += 16));
    expect(h.value).toBe(0.9);
    // Nothing held: stays.
    h.update(null, (t += 1000));
    expect(h.value).toBe(0.9);
  });

  it('a slow pull back in does bring it closer', () => {
    const h = new PushHold();
    let t = 0;
    for (let v = 1; v >= 0.2; v -= 0.02) h.update(v, (t += 16)); // about 0.65 s
    expect(h.value).toBeLessThan(0.35);
  });

  it('a new push starts fresh (not stuck at the old far push)', () => {
    const h = new PushHold();
    h.update(1, 0); h.update(null, 16);
    h.update(0.2, 1000);
    expect(h.value).toBe(0.2);
  });
});

describe('player at the crosshair (for "cover blocks this shot")', () => {
  const enemy = { x: 10, z: 0 };
  it('finds a player under the crosshair', () => {
    expect(playerAtCrosshair(0, 0, 0, 10, [null, enemy], HALF, R)).toEqual({ index: 1, dist: 10 });
    expect(playerAtCrosshair(0, 0, 2 * DEG, 9.5, [null, enemy], HALF, R)?.index).toBe(1);
  });
  it('does not grab a player the crosshair is not on', () => {
    expect(playerAtCrosshair(0, 0, 25 * DEG, 10, [enemy], HALF, R)).toBeNull(); // pointed well off
    expect(playerAtCrosshair(0, 0, 0, 4, [enemy], HALF, R)).toBeNull(); // short of them
    expect(playerAtCrosshair(0, 0, 0, 14, [enemy], HALF, R)).toBeNull(); // past them
  });
});
