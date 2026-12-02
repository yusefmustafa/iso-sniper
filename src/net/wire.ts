import type { NetMessage } from './channel';
import type { WireCmd } from './codec';

/**
 * The 60 Hz input message ('in') as compact binary instead of JSON.
 *
 * JSON 'in' packets ran 360-820 bytes; this layout is ~40-70. It matters for a TURN relay
 * (billed per byte) and for phones on weak links. Runs of identical commands, the common
 * case (holding a direction, standing still), are sent once with a count.
 *
 * Layout, little-endian:
 *   u8 tag (IN_TAG) · u8 slots n · u32 fr · u32 ts · u32 echo · u16 hold · u8 d · u8 flags
 *   n × i32 ack
 *   flags&1: u32 hash frame, u32 hash
 *   flags&2: u8 drops, each u8 slot + u32 frame
 *   u8 groups, each: u8 slot · u32 first frame · u8 runs, each run: u8 count · i8 mx · i8 mz · u16 aim · u24 flags (codec.ts uses bits 0-19)
 * Clock fields are whole milliseconds; the rtt maths only needs that.
 */
export const IN_TAG = 0x49; // 'I'

type InMessage = Extract<NetMessage, { t: 'in' }>;

const u32 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.round(v)) >>> 0 : 0);

function runsOf(cmds: WireCmd[]): [number, WireCmd][] {
  const out: [number, WireCmd][] = [];
  for (const w of cmds) {
    const last = out.at(-1);
    if (last && last[0] < 255 && last[1][0] === w[0] && last[1][1] === w[1] && last[1][2] === w[2] && last[1][3] === w[3]) last[0]++;
    else out.push([1, w]);
  }
  return out;
}

export function encodeIn(m: InMessage): ArrayBuffer {
  const groups = m.c.slice(0, 255).map(([s, f0, cmds]) => [s, f0, runsOf(cmds.slice(0, 255 * 255)).slice(0, 255)] as const);
  const drops = (m.drops ?? []).slice(0, 255);
  const n = Math.min(255, m.ack.length);
  let size = 1 + 1 + 4 + 4 + 4 + 2 + 1 + 1 + n * 4 + (m.h ? 8 : 0) + (m.drops ? 1 + drops.length * 5 : 0) + 1;
  for (const [, , runs] of groups) size += 1 + 4 + 1 + runs.length * 8;
  const buf = new ArrayBuffer(size);
  const v = new DataView(buf);
  let o = 0;
  v.setUint8(o, IN_TAG); o += 1;
  v.setUint8(o, n); o += 1;
  v.setUint32(o, u32(m.fr), true); o += 4;
  v.setUint32(o, u32(m.ts), true); o += 4;
  v.setUint32(o, u32(m.echo), true); o += 4;
  v.setUint16(o, Math.min(65535, u32(m.hold)), true); o += 2;
  v.setUint8(o, Math.min(255, m.d)); o += 1;
  v.setUint8(o, (m.h ? 1 : 0) | (m.drops ? 2 : 0)); o += 1;
  for (let i = 0; i < n; i++) { v.setInt32(o, m.ack[i], true); o += 4; }
  if (m.h) { v.setUint32(o, u32(m.h[0]), true); v.setUint32(o + 4, m.h[1] >>> 0, true); o += 8; }
  if (m.drops) {
    v.setUint8(o, drops.length); o += 1;
    for (const [s, f] of drops) { v.setUint8(o, s); v.setUint32(o + 1, u32(f), true); o += 5; }
  }
  v.setUint8(o, groups.length); o += 1;
  for (const [s, f0, runs] of groups) {
    v.setUint8(o, s); v.setUint32(o + 1, u32(f0), true); v.setUint8(o + 5, runs.length); o += 6;
    for (const [count, w] of runs) {
      v.setUint8(o, count); v.setInt8(o + 1, w[0]); v.setInt8(o + 2, w[1]); v.setUint16(o + 3, w[2], true); v.setUint16(o + 5, w[3] & 0xffff, true); v.setUint8(o + 7, (w[3] >>> 16) & 0xff);
      o += 8;
    }
  }
  return buf;
}

/** Returns null for anything that isn't a well-formed 'in' packet (a stray or truncated buffer). */
export function decodeIn(buf: ArrayBuffer): InMessage | null {
  try {
    const v = new DataView(buf);
    let o = 0;
    if (v.getUint8(o) !== IN_TAG) return null;
    o += 1;
    const n = v.getUint8(o); o += 1;
    const fr = v.getUint32(o, true); o += 4;
    const ts = v.getUint32(o, true); o += 4;
    const echo = v.getUint32(o, true); o += 4;
    const hold = v.getUint16(o, true); o += 2;
    const d = v.getUint8(o); o += 1;
    const flags = v.getUint8(o); o += 1;
    const ack: number[] = [];
    for (let i = 0; i < n; i++) { ack.push(v.getInt32(o, true)); o += 4; }
    const m: InMessage = { t: 'in', c: [], ack, fr, ts, echo, hold, d };
    if (flags & 1) { m.h = [v.getUint32(o, true), v.getUint32(o + 4, true)]; o += 8; }
    if (flags & 2) {
      const k = v.getUint8(o); o += 1;
      m.drops = [];
      for (let i = 0; i < k; i++) { m.drops.push([v.getUint8(o), v.getUint32(o + 1, true)]); o += 5; }
    }
    const groups = v.getUint8(o); o += 1;
    for (let g = 0; g < groups; g++) {
      const s = v.getUint8(o), f0 = v.getUint32(o + 1, true), runs = v.getUint8(o + 5);
      o += 6;
      const cmds: WireCmd[] = [];
      for (let r = 0; r < runs; r++) {
        const count = v.getUint8(o);
        const w: WireCmd = [v.getInt8(o + 1), v.getInt8(o + 2), v.getUint16(o + 3, true), v.getUint16(o + 5, true) | (v.getUint8(o + 7) << 16)];
        o += 8;
        for (let i = 0; i < count; i++) cmds.push([...w] as WireCmd);
      }
      m.c.push([s, f0, cmds]);
    }
    return m;
  } catch { return null; }
}

/** A message as it goes over the fast channel: binary for inputs, JSON for anything else. */
export const packFast = (m: NetMessage): string | ArrayBuffer => (m.t === 'in' ? encodeIn(m) : JSON.stringify(m));

export function unpackFast(data: unknown): NetMessage | null {
  if (typeof data === 'string') { try { return JSON.parse(data) as NetMessage; } catch { return null; } }
  if (data instanceof ArrayBuffer) return decodeIn(data);
  if (ArrayBuffer.isView(data)) return decodeIn(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
  return null;
}
