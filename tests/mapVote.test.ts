import { describe, expect, it } from 'vitest';
import { HOPS, landTime, litAt } from '../src/render/mapVote';
import { REVEAL_TIME } from '../src/sim/sim';

describe('map vote reveal', () => {
  it('the highlight hops between the voted maps, slowing, and lands on the pick before the reveal ends', () => {
    const cands = [2, 5, 9];
    expect(landTime(3)).toBeLessThan(REVEAL_TIME - 0.6); // time to see the pick before the game starts
    for (let k = 1; k < HOPS.length - 1; k++) expect(HOPS[k + 1] - HOPS[k]).toBeGreaterThan(HOPS[k] - HOPS[k - 1]);
    for (const pick of cands) {
      expect(cands[litAt(landTime(3), cands, pick)]).toBe(pick);
      // Every hop moves on to the next candidate.
      for (let k = 0; k + 1 < HOPS.length; k++) {
        expect(litAt(HOPS[k + 1], cands, pick)).toBe((litAt(HOPS[k], cands, pick) + 1) % cands.length);
      }
    }
    expect(litAt(0, [4], 4)).toBe(0);
  });
});
