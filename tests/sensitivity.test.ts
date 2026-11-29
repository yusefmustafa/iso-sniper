import { describe, expect, it } from 'vitest';
import { ScaledAim, turn } from '../src/input/sensitivity';

const DEG = Math.PI / 180;

describe('aim sensitivity', () => {
  it('starts where the stick points', () => {
    const s = new ScaledAim();
    expect(s.update(40 * DEG, 0.85)).toBeCloseTo(40 * DEG);
  });

  it('scales a turn of the stick', () => {
    const s = new ScaledAim();
    s.update(0, 0.85);
    for (let a = 1; a <= 20; a++) s.update(a * DEG, 0.85);
    expect(s.update(20 * DEG, 0.85)! / DEG).toBeCloseTo(17, 5);
  });

  it('is the old 1:1 feel at 100%', () => {
    const s = new ScaledAim();
    s.update(10 * DEG, 1);
    expect(s.update(70 * DEG, 1)! / DEG).toBeCloseTo(70, 5);
  });

  it('turns the short way across the -180/180 seam', () => {
    const s = new ScaledAim();
    s.update(170 * DEG, 0.5);
    const out = s.update(-170 * DEG, 0.5)!; // a 20° turn, not 340°
    expect(turn(170 * DEG, out) / DEG).toBeCloseTo(10, 5);
  });

  it('starts over after letting go or switching sticks', () => {
    const s = new ScaledAim();
    s.update(0, 0.5, 'a');
    s.update(60 * DEG, 0.5, 'a');
    expect(s.update(null)).toBeNull();
    expect(s.update(90 * DEG, 0.5, 'a')! / DEG).toBeCloseTo(90, 5);
    expect(s.update(-30 * DEG, 0.5, 'b')! / DEG).toBeCloseTo(-30, 5);
  });
});
