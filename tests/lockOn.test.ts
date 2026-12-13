import { describe, expect, it, vi } from 'vitest';
import { LockOn } from '../src/input/lockOn';
import { aimThrough } from '../src/sim/sim';

const DEG = Math.PI / 180;
const P = (x: number, z: number, alive = true) => ({ x, z, alive });
const bearing = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.z - from.z, to.x - from.x);

describe('lock-on', () => {
  it('grabs a player the stick points roughly at, not one well off', () => {
    const me = P(0, 0), them = P(10, 0);
    expect(new LockOn().update(0, me, 25 * DEG, [me, them])).toBeCloseTo(aimThrough(0, 0, 10, 0));
    expect(new LockOn().update(0, me, 40 * DEG, [me, them])).toBeNull();
  });

  it('holds through stick wobble, lets go when pushed well away', () => {
    const me = P(0, 0), them = P(10, 0), l = new LockOn();
    l.update(0, me, 0, [me, them]);
    for (const a of [20, 45, -45, 10, 49]) expect(l.update(0, me, a * DEG, [me, them])).not.toBeNull();
    expect(l.update(0, me, 90 * DEG, [me, them])).toBeNull();
  });

  it('stays locked while I walk all the way around them with the thumb still (the video case)', () => {
    const them = P(0, 0), l = new LockOn();
    const stick = 0; // thumb held still, pointing +x
    let me = P(-10, 0);
    expect(l.update(0, me, stick, [me, them])).not.toBeNull();
    for (let deg = 180; deg <= 540; deg += 2) {
      me = P(Math.cos(deg * DEG) * 10, Math.sin(deg * DEG) * 10);
      const aim = l.update(0, me, stick, [me, them]);
      expect(aim).not.toBeNull();
      expect(Math.abs(Math.atan2(Math.sin(aim! - bearing(me, them)), Math.cos(aim! - bearing(me, them))))).toBeLessThan(5 * DEG);
    }
  });

  it('follows them after the stick is let go, as both move', () => {
    const l = new LockOn();
    let me = P(0, 0), them = P(10, 0);
    l.update(0, me, 0, [me, them]);
    for (let k = 0; k < 100; k++) {
      me = P(k * 0.05, Math.sin(k / 10) * 3); them = P(10 - k * 0.03, k * 0.08);
      expect(l.update(0, me, null, [me, them])).toBeCloseTo(aimThrough(me.x, me.z, them.x, them.z));
    }
  });

  it('holds still while they are down, and picks them up again when they respawn', () => {
    const me = P(0, 0), l = new LockOn();
    l.update(0, me, 0, [me, P(10, 0)]);
    expect(l.update(0, me, null, [me, P(10, 0, false)])).toBeNull();
    expect(l.target).toBe(1);
    expect(l.update(0, me, null, [me, P(-6, 3)])).toBeCloseTo(aimThrough(0, 0, -6, 3)); // respawned elsewhere
  });

  it('never grabs someone who is down', () => {
    const me = P(0, 0);
    expect(new LockOn().update(0, me, 0, [me, P(10, 0, false)])).toBeNull();
  });

  it('pointing at someone else while your target is down switches to them', () => {
    const me = P(0, 0), l = new LockOn();
    l.update(0, me, 0, [me, P(10, 0), P(0, 10)]);
    l.update(0, me, 90 * DEG, [me, P(10, 0, false), P(0, 10)]);
    expect(l.target).toBe(2);
  });

  it('free-for-all: no flicker between two players near each other; switches when clearly pointed at the other', () => {
    const me = P(0, 0), a = P(10, -1.5), b = P(10, 1.5), l = new LockOn(); // about 17° apart
    l.update(0, me, bearing(me, a), [me, a, b]);
    let switches = 0, last = l.target;
    for (let k = 0; k < 400; k++) {
      // Thumb trembling right between them. (2026-12-06: was 6°; a 6° tilt toward someone is now a deliberate
      // switch, yusef: "flicking the right stick should 100% know which one you want".)
      const wobble = Math.sin(k / 7) * 1.8 * DEG;
      l.update(0, me, wobble, [me, a, b]);
      if (l.target !== last) { switches++; last = l.target; }
    }
    expect(switches).toBe(0);
    l.update(0, me, bearing(me, b) + 2 * DEG, [me, a, b]);
    expect(l.target).toBe(2);
  });

  it('flick rule (2026-12-06): from a lock, the target nearest the stick wins, even 8° apart', () => {
    const me = P(0, 0);
    const ts = [-8, 0, 8].map((d) => P(Math.cos(d * DEG) * 14, Math.sin(d * DEG) * 14));
    const all = [me, ...ts];
    for (let from = 1; from <= 3; from++) for (let to = 1; to <= 3; to++) for (const err of [-2.5, 0, 2.5]) {
      const l = new LockOn();
      l.update(0, me, bearing(me, all[from]), all);
      expect(l.target).toBe(from);
      l.update(0, me, bearing(me, all[to]) + err * DEG, all);
      expect(l.target).toBe(to);
    }
  });

  it('flick rule: a target behind you gets the lock when you point at it', () => {
    const me = P(0, 0), a = P(10, 0), b = P(-6, 1), l = new LockOn();
    l.update(0, me, 0, [me, a, b]);
    l.update(0, me, bearing(me, b) - 10 * DEG, [me, a, b]);
    expect(l.target).toBe(2);
  });

  it('old rule (F2) still there: needs 12° more to switch', () => {
    const me = P(0, 0), a = P(10, -0.7), b = P(10, 0.7), l = new LockOn(); // 8° apart
    l.padRule = 'old';
    l.update(0, me, bearing(me, a), [me, a, b]);
    l.update(0, me, bearing(me, b), [me, a, b]);
    expect(l.target).toBe(1);
  });

  it('controller always-on lock (2026-12-12): wiggling the stick never lets go or flaps; a held push switches', () => {
    const me = P(0, 0), a = P(10, 0), b = P(0, 10), l = new LockOn(); // 90° apart
    l.update(0, me, null, [me, a, b], true, true);
    expect(l.target).toBe(1);
    let changes = 0, last = l.target, seed = 3;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
    for (let k = 0; k < 600; k++) {
      // a thumb playing around: random directions within 40° of A, and short 1-3 tick swipes anywhere
      const swipe = k % 37 < 6;
      const stick = swipe ? rnd() * Math.PI * 2 : (rnd() - 0.5) * 80 * DEG;
      expect(l.update(0, me, rnd() < 0.2 ? null : stick, [me, a, b], true, true)).not.toBeNull();
      if (l.target !== last) { changes++; last = l.target; }
    }
    expect(changes).toBe(0);
    for (let k = 0; k < 7; k++) l.update(0, me, 88 * DEG, [me, a, b], true, true);
    expect(l.target).toBe(1); // not yet: held 7 ticks
    l.update(0, me, 88 * DEG, [me, a, b], true, true);
    expect(l.target).toBe(2);
    // A flick (full push) swaps after 2 ticks (2026-12-13).
    l.padPush = 1;
    l.update(0, me, 2 * DEG, [me, a, b], true, true);
    expect(l.target).toBe(2);
    l.update(0, me, 2 * DEG, [me, a, b], true, true);
    expect(l.target).toBe(1);
  });

  it('a tap with no stick keeps shooting at the locked player', () => {
    const me = P(0, 0), l = new LockOn();
    l.update(0, me, 0, [me, P(10, 0)]);
    expect(l.update(0, me, null, [me, P(10, 4)])).toBeCloseTo(aimThrough(0, 0, 10, 4));
  });
});

describe('lock-on edge cases', () => {
  it('keeps the lock when they brush right past you', () => {
    const l = new LockOn(), me = P(0, 0);
    l.update(0, me, 0, [me, P(10, 0)]);
    expect(l.update(0, me, null, [me, P(0.3, 0)])).toBeNull(); // too close this tick: no aim change
    expect(l.target).toBe(1);
    expect(l.update(0, me, null, [me, P(-5, 0)])).toBeCloseTo(aimThrough(0, 0, -5, 0)); // and back on them
  });

  describe('always on (touch hip fire)', () => {
    it('with a trail, aims behind a target running across you and settles on one that stops', () => {
      let now = 1000;
      const spy = vi.spyOn(performance, 'now').mockImplementation(() => now);
      const me = P(0, 0), l = new LockOn();
      l.trail = 0.08;
      let x = 0;
      l.update(0, me, null, [me, P(x, 10)], true);
      // Walking speed across the line of fire for a second, 60 updates a second.
      let aim = 0;
      for (let i = 0; i < 60; i++) { now += 1000 / 60; x += 4.725 / 60; aim = l.update(0, me, null, [me, P(x, 10)], true)!; }
      const behind = aimThrough(0, 0, x - 0.3, 10), dead = aimThrough(0, 0, x, 10);
      expect(Math.abs(aim - dead)).toBeGreaterThan(Math.abs(aim - behind)); // trailing by ~0.38 m
      // They stop: the aim catches up.
      for (let i = 0; i < 60; i++) { now += 1000 / 60; aim = l.update(0, me, null, [me, P(x, 10)], true)!; }
      expect(aim).toBeCloseTo(aimThrough(0, 0, x, 10), 4);
      spy.mockRestore();
    });

    it('locks the nearest player with no stick at all', () => {
      const me = P(0, 0), l = new LockOn();
      expect(l.update(0, me, null, [me, P(-12, 0), P(5, 5)], true)).toBeCloseTo(aimThrough(0, 0, 5, 5));
      expect(l.target).toBe(2);
    });

    it('a stick pointed anywhere never frees the aim in a 1v1', () => {
      const me = P(0, 0), them = P(10, 0), l = new LockOn();
      for (const a of [0, 60, 120, 179, -90]) expect(l.update(0, me, a * DEG, [me, them], true)).toBeCloseTo(aimThrough(0, 0, 10, 0));
    });

    it('an easy nudge toward someone else moves the lock, without flicker in between', () => {
      const me = P(0, 0), a = P(10, 0), b = P(10 * Math.cos(40 * DEG), 10 * Math.sin(40 * DEG)), l = new LockOn();
      l.update(0, me, null, [me, a, b], true);
      expect(l.target).toBe(1);
      l.update(0, me, 22 * DEG, [me, a, b], true); // just past halfway: not enough yet
      expect(l.target).toBe(1);
      l.update(0, me, 26 * DEG, [me, a, b], true);
      expect(l.target).toBe(2);
      l.update(0, me, 18 * DEG, [me, a, b], true); // wobbling back a bit keeps the new lock
      expect(l.target).toBe(2);
      l.update(0, me, null, [me, a, b], true); // and it stays after letting go
      expect(l.target).toBe(2);
    });

    it('moves on to the next player when the target goes down, and waits in a 1v1', () => {
      const me = P(0, 0), l = new LockOn();
      l.update(0, me, null, [me, P(5, 0), P(-9, 0)], true);
      expect(l.update(0, me, null, [me, P(5, 0, false), P(-9, 0)], true)).toBeCloseTo(aimThrough(0, 0, -9, 0));
      const l2 = new LockOn();
      l2.update(0, me, null, [me, P(5, 0)], true);
      expect(l2.update(0, me, null, [me, P(5, 0, false)], true)).toBeNull();
      expect(l2.update(0, me, null, [me, P(-3, 4)], true)).toBeCloseTo(aimThrough(0, 0, -3, 4));
    });

    it('picks a player over a Practice target by itself, but the stick can nudge onto one', () => {
      const me = P(0, 0), l = new LockOn();
      const list = [me, P(14, 0), { ...P(0, -3), minor: true }];
      l.update(0, me, null, list, true);
      expect(l.target).toBe(1);
      l.update(0, me, -90 * DEG, list, true);
      expect(l.target).toBe(2);
      expect(l.pos).toEqual({ x: 0, z: -3 });
    });

    it('after a Practice target goes down, the lock moves to whatever is nearest the crosshair, not the dummy', () => {
      // Practice Range: you at (-14,0), the dummy at (0,0), targets in a row along z = -11.
      const me = P(-14, 0), l = new LockOn();
      const tgt = (x: number, alive = true) => ({ ...P(x, -11, alive), minor: true });
      l.update(0, me, null, [me, P(0, 0), tgt(-10), tgt(-5)], true);
      l.update(0, me, -70 * DEG, [me, P(0, 0), tgt(-10), tgt(-5)], true); // nudge onto the first target
      expect(l.target).toBe(2);
      l.update(0, me, null, [me, P(0, 0), tgt(-10), tgt(-5)], true);
      expect(l.update(0, me, null, [me, P(0, 0), tgt(-10, false), tgt(-5)], true)).toBeCloseTo(aimThrough(-14, 0, -5, -11));
      expect(l.target).toBe(3);
    });

    it('with nobody to lock, the stick aims freely', () => {
      const me = P(0, 0);
      expect(new LockOn().update(0, me, 1, [me], true)).toBeNull();
    });
  });
});


describe('lock-on onto the Lab mutant (an entry past the players, yusef 2026-12-02)', () => {
  it('touch hip fire locks onto the mutant when it is the nearest thing, and drops it when it dies', () => {
    const me = P(0, 0), them = P(14, 0), l = new LockOn();
    const list = (alive: boolean) => [me, them, { x: 0, z: 6, alive }];
    expect(l.update(0, me, null, list(true), true)).toBeCloseTo(aimThrough(0, 0, 0, 6));
    expect(l.target).toBe(2);
    expect(l.pos).toEqual({ x: 0, z: 6 });
    // It blows up: the lock moves to the player.
    expect(l.update(0, me, null, list(false), true)).toBeCloseTo(aimThrough(0, 0, 14, 0));
  });
  it('a stick pointed at it locks on', () => {
    const me = P(0, 0), l = new LockOn();
    expect(l.update(0, me, 88 * DEG, [me, P(14, 0), { x: 0, z: 8, alive: true }])).toBeCloseTo(aimThrough(0, 0, 0, 8));
  });
});
