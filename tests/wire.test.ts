import { describe, expect, it } from 'vitest';
import type { NetMessage } from '../src/net/channel';
import { encodeCommand } from '../src/net/codec';
import { decodeIn, encodeIn, packFast, unpackFast } from '../src/net/wire';
import { emptyCommand } from '../src/sim/types';

type In = Extract<NetMessage, { t: 'in' }>;

describe('binary input packets', () => {
  const run = encodeCommand({ ...emptyCommand(), moveX: -1, moveZ: 0.5, aim: 5.9, sprint: true, aimDist: 12.3, next: 3 });
  const msg: In = {
    t: 'in', c: [[0, 1200, [run, run, run, encodeCommand({ ...emptyCommand(), aim: 0.1, fire: true })]], [3, 1198, [encodeCommand(emptyCommand())]]],
    ack: [1203, 1199, -1, 1198], fr: 1204, ts: 123456, echo: 123400, hold: 7, h: [1140, 0xdeadbeef], d: 1, drops: [[2, 900]],
  };

  it('round-trips every field', () => {
    expect(decodeIn(encodeIn(msg))).toEqual(msg);
    const plain: In = { ...msg, h: undefined, drops: undefined };
    delete plain.h; delete plain.drops;
    expect(decodeIn(encodeIn(plain))).toEqual(plain);
  });

  it('is far smaller than JSON', () => {
    const bin = encodeIn(msg).byteLength, json = JSON.stringify(msg).length;
    expect(bin).toBeLessThan(110);
    expect(bin * 2.5).toBeLessThan(json);
    // A typical duel packet: one slot, a few frames of the same input, no hash.
    const duel: In = { t: 'in', c: [[1, 5000, [run, run, run, run]]], ack: [5004, 5001], fr: 5003, ts: 99999, echo: 99950, hold: 3, d: 0 };
    expect(encodeIn(duel).byteLength).toBeLessThanOrEqual(50);
  });

  it('rounds clocks to whole ms and rejects junk', () => {
    expect(decodeIn(encodeIn({ ...msg, ts: 100.6, hold: 2.4 }))).toMatchObject({ ts: 101, hold: 2 });
    expect(decodeIn(new Uint8Array([1, 2, 3]).buffer)).toBeNull();
    expect(decodeIn(encodeIn(msg).slice(0, 20))).toBeNull();
    expect(unpackFast(packFast({ t: 'bye' }))).toEqual({ t: 'bye' });
    expect(unpackFast(packFast(msg))).toEqual(msg);
    expect(unpackFast('not json')).toBeNull();
  });
});
