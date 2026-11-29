import { describe, expect, it } from 'vitest';
import { fitsInView, MIN_VIEW, REF_ASPECT, screenSpread, viewHeight } from '../src/render/framing';

const area = (aspect: number, h: number) => h * h * aspect;

describe('camera framing', () => {
  it('shows every screen shape the same arena area when the players are close', () => {
    const ref = area(REF_ASPECT, viewHeight(0, 0, REF_ASPECT, 30));
    for (const aspect of [1.6, 2.0, 2.16, 2.4]) {
      expect(area(aspect, viewHeight(0, 0, aspect, 30))).toBeCloseTo(ref, 6);
    }
  });

  it('a 16:9 screen is unchanged from before', () => {
    expect(viewHeight(0, 0, REF_ASPECT, 30)).toBe(MIN_VIEW);
    expect(viewHeight(40, 0, REF_ASPECT, 30)).toBeCloseTo(49 / REF_ASPECT, 6);
  });

  it('the old mode lets a wider screen see more', () => {
    const phone = 844 / 390;
    expect(area(phone, viewHeight(0, 0, phone, 30, 'wide'))).toBeGreaterThan(area(REF_ASPECT, MIN_VIEW) * 1.2);
  });

  it('still frames players who are far apart', () => {
    const phone = 2.16;
    const h = viewHeight(20, 0, phone, 30);
    expect(h * phone).toBeGreaterThanOrEqual(20 + 9 - 1e-9);
  });
});

describe('camera zoom setting', () => {
  it('sits further out at Normal and Far, the same area on every screen', () => {
    for (const [z, h] of [[13, 13], [16, 16], [19, 19]]) expect(viewHeight(0, 0, REF_ASPECT, 30, 'equal', z)).toBe(h);
    const ref = area(REF_ASPECT, viewHeight(0, 0, REF_ASPECT, 30, 'equal', 16));
    expect(area(2.16, viewHeight(0, 0, 2.16, 30, 'equal', 16))).toBeCloseTo(ref, 6);
  });
});

describe('power-ups in frame', () => {
  it('matches the old in-scene spread math', () => {
    const { sw, sh } = screenSpread([{ x: 0, z: 0 }, { x: 4, z: -2 }]);
    expect(sw).toBeCloseTo(6 * Math.SQRT1_2, 6);
    expect(sh).toBeCloseTo(2 * Math.SQRT1_2 * 0.78, 6);
  });
  it('leaves out a power-up too far to fit with the players', () => {
    const players = [{ x: 0, z: 0 }, { x: 2, z: 0 }];
    expect(fitsInView([...players, { x: 6, z: 6 }], REF_ASPECT, 30)).toBe(true);
    expect(fitsInView([...players, { x: 40, z: -40 }], REF_ASPECT, 30)).toBe(false);
  });
});
