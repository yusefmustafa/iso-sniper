import { describe, expect, it } from 'vitest';
import { decodeCommand, encodeCommand } from '../src/net/codec';
import { emptyCommand } from '../src/sim/types';

describe('command codec', () => {
  it('carries the grenade aim distance in 0.1 m steps, next to the other flags', () => {
    const c = { ...emptyCommand(), aim: 1.2, fire: true, ads: true, next: 7, aimDist: 9.74 };
    const d = decodeCommand(encodeCommand(c));
    expect(d.aimDist).toBe(9.7);
    expect([d.fire, d.ads, d.next]).toEqual([true, true, 7]);
    expect(decodeCommand(encodeCommand({ ...c, aimDist: 999 })).aimDist).toBe(102.3); // clamped
    expect(decodeCommand(encodeCommand({ ...c, aimDist: 61.26 })).aimDist).toBe(61.3); // a whole-map lob
    expect(decodeCommand(encodeCommand({ ...c, aimDist: -3 })).aimDist).toBe(0);
    expect(decodeCommand(encodeCommand({ ...c, aimDist: NaN })).aimDist).toBe(0);
  });
});
