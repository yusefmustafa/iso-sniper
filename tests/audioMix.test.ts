import { describe, expect, it } from 'vitest';
import { FAR_FLOOR, NEAR_M, placement, softClip } from '../src/render/audio';

describe('positional audio', () => {
  it('pans with the screen and stays full volume close to you', () => {
    const left = placement(-0.9, 0, 2), right = placement(0.9, 0, 2), mid = placement(0, 0, 0);
    expect(left.pan).toBeLessThan(-0.5);
    expect(right.pan).toBeGreaterThan(0.5);
    expect(mid.pan).toBe(0);
    expect(placement(0, 0, NEAR_M).near).toBe(1);
  });

  it('gets quieter further away, but never silent', () => {
    const a = placement(0.2, 0, 10).near, b = placement(0.2, 0, 25).near, c = placement(0.2, 0, 500).near;
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
    expect(c).toBe(FAR_FLOOR);
  });

  it('marks off-screen sounds and pans them hard to that side', () => {
    const off = placement(-1.6, 0.1, 12);
    expect(off.offscreen).toBe(true);
    expect(off.pan).toBeCloseTo(-0.8);
    expect(off.near).toBeLessThan(placement(-0.6, 0.1, 12).near);
    expect(placement(0, 0, null).near).toBe(1); // nobody to measure from: no falloff
  });
});

describe('safety clipper', () => {
  it('is clean below the knee and never reaches full scale', () => {
    const c = softClip(2001);
    const at = (x: number) => c[Math.round(((x + 1) / 2) * 2000)];
    expect(at(0.5)).toBeCloseTo(0.5, 2);
    expect(at(-0.7)).toBeCloseTo(-0.7, 2);
    expect(at(1)).toBeLessThan(0.99);
    expect(at(-1)).toBeGreaterThan(-0.99);
    for (let i = 1; i < c.length; i++) expect(c[i]).toBeGreaterThanOrEqual(c[i - 1]); // monotonic: no fold-over
  });
});
