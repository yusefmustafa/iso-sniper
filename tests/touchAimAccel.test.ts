import { describe, expect, it } from 'vitest';
import { aimAccelMult } from '../src/input/touch';

describe('touch Aim acceleration', () => {
  it('is 1:1 when off', () => {
    for (const v of [0, 300, 2000]) expect(aimAccelMult(v, 1)).toBe(1);
  });
  it('leaves slow corrections exact', () => {
    expect(aimAccelMult(0, 3)).toBe(1);
    expect(aimAccelMult(200, 3)).toBe(1);
  });
  it('ramps up smoothly to the full boost for a fast swipe', () => {
    let prev = 1;
    for (let v = 250; v <= 1100; v += 50) { const m = aimAccelMult(v, 3); expect(m).toBeGreaterThanOrEqual(prev); prev = m; }
    expect(aimAccelMult(1100, 3)).toBeCloseTo(3);
    expect(aimAccelMult(5000, 2)).toBeCloseTo(2);
  });
});
