import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Gamepad, padAim } from '../src/input/gamepad';

// A fake standard-mapping pad: A = 0, LT = 6.
const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
const set = (i: number, on: boolean) => { buttons[i] = { pressed: on, value: on ? 1 : 0 }; };
const fake = { index: 0, id: 'test', axes: [0, 0, 0, 0], buttons };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [fake] }, configurable: true });

function tick(pad: Gamepad) { const c = pad.poll(); pad.endTick(); return c; }

describe('controller empowered shot', () => {
  afterEach(() => buttons.forEach((_, i) => set(i, false)));

  it('roll, hold A, pull LT: roll stays held after A is let go, while LT is held', () => {
    const pad = new Gamepad(0, 'test');
    set(0, true); expect(tick(pad).roll).toBe(true); // roll
    set(6, true); expect(tick(pad).roll).toBe(true); // LT while A is still down: latched
    set(0, false); // thumb moves to the stick
    for (let i = 0; i < 30; i++) expect(tick(pad).roll).toBe(true);
    set(6, false); expect(tick(pad).roll).toBe(false); // letting go of LT ends it
  });

  it('a dodge roll while already aiming does not latch', () => {
    const pad = new Gamepad(0, 'test');
    set(6, true); tick(pad); // aiming
    set(0, true); tick(pad); // tap roll
    set(0, false); expect(tick(pad).roll).toBe(false);
  });
});

describe('the stick alone makes the controller the active device (ROG Ally: touch screen + built-in pad)', () => {
  afterEach(() => { buttons.forEach((_, i) => set(i, false)); fake.axes = [0, 0, 0, 0]; });

  it('pushing the left stick out counts as using the pad, once per push', () => {
    const pad = new Gamepad(0, 'test');
    expect(pad.anyPressed()).toBe(false); pad.endTick();
    fake.axes = [0.9, 0, 0, 0];
    expect(pad.anyPressed()).toBe(true); pad.endTick();
    expect(pad.anyPressed()).toBe(false); pad.endTick(); // still held: not a new push
    fake.axes = [0, 0, 0, 0]; pad.anyPressed(); pad.endTick();
    fake.axes = [0, 0, 0, -1]; // right stick too
    expect(pad.anyPressed()).toBe(true);
  });

  it('small drift does not count', () => {
    const pad = new Gamepad(0, 'test');
    pad.anyPressed(); pad.endTick();
    fake.axes = [0.3, -0.2, 0.25, 0];
    expect(pad.anyPressed()).toBe(false);
  });

  it('a stick already resting off centre when first seen never counts (odd pads report -1 at rest)', () => {
    fake.axes = [0, 0, -1, 0];
    const pad = new Gamepad(0, 'test');
    expect(pad.anyPressed()).toBe(false); pad.endTick();
    expect(pad.anyPressed()).toBe(false);
  });
});

describe('(Speed style, F2) controller Aim turns the laser at a speed (yusef 2026-12-06: Aim far too sensitive)', () => {
  beforeEach(() => { padAim.style = 'speed'; padAim.speed = 180; });
  afterAll(() => { padAim.style = 'speed'; padAim.speed = 150; });
  // Push the right stick toward world angle a (flat isometric turn, no camera here), m = how far.
  const push = (a: number, m: number) => {
    const c = Math.cos(Math.PI / 4), s = Math.sin(Math.PI / 4), wx = Math.cos(a), wz = Math.sin(a);
    const sx = wx * c - wz * s, sy = -wx * s - wz * c;
    fake.axes = [0, 0, sx * m, -sy * m];
  };
  const run = (pad: Gamepad, ticks: number, pos: { x: number; z: number; aim?: number }) => { let c = pad.poll(pos); pad.endTick(); for (let i = 1; i < ticks; i++) { c = pad.poll(pos); pad.endTick(); } return c; };
  afterEach(() => { buttons.forEach((_, i) => set(i, false)); fake.axes = [0, 0, 0, 0]; });

  it('starts where you aim and holds dead still with the stick let go', () => {
    const pad = new Gamepad(0, 'test');
    set(6, true);
    expect(run(pad, 60, { x: 0, z: 0, aim: 1 }).aim).toBeCloseTo(1);
  });

  it('a full sideways push turns about padAim.speed deg/s; a small push is much slower', () => {
    const DEG = Math.PI / 180;
    const pad = new Gamepad(0, 'test');
    set(6, true); run(pad, 1, { x: 0, z: 0, aim: 0 });
    push(Math.PI / 2, 1);
    const full = run(pad, 30, { x: 0, z: 0, aim: 0 }).aim / DEG; // 0.5 s
    expect(full).toBeGreaterThan(80); expect(full).toBeLessThan(91);
    set(6, false); fake.axes = [0, 0, 0, 0]; run(pad, 2, { x: 0, z: 0, aim: 0 });
    set(6, true); run(pad, 1, { x: 0, z: 0, aim: 0 });
    push(Math.PI / 2, 0.4);
    const small = run(pad, 30, { x: 0, z: 0, aim: 0 }).aim / DEG;
    expect(small).toBeGreaterThan(1); expect(small).toBeLessThan(full / 6);
  });

  it('a stick already held when Aim starts (it was pointing the hip lock) does not drag the laser', () => {
    const pad = new Gamepad(0, 'test');
    push(0.5, 1); run(pad, 5, { x: 0, z: 0, aim: 0 });
    set(6, true);
    expect(run(pad, 30, { x: 0, z: 0, aim: 0 }).aim).toBeCloseTo(0);
  });
});

describe('2026-12-12: triggers, L3 sprint, 360 Aim, raw Xbox pads', () => {
  it('LB aims and RB shoots like the triggers; LB never sprints', () => {
    const pad = new Gamepad(0, 'test');
    fake.axes = [0.8, 0, 0, 0];
    set(4, true); let c = tickAt(pad); expect(c.ads).toBe(true); expect(c.sprint).toBe(false); set(4, false);
    set(5, true); c = tickAt(pad); expect(c.fire).toBe(true); set(5, false);
  });

  afterEach(() => { buttons.forEach((_, i) => set(i, false)); fake.axes = [0, 0, 0, 0]; });
  const tickAt = (pad: Gamepad, pos = { x: 0, z: 0 }) => { const c = pad.poll(pos); pad.endTick(); return c; };

  it('L3 click sprints until the left stick is let go', () => {
    const pad = new Gamepad(0, 'test');
    fake.axes = [0.8, 0, 0, 0]; // short of the edge: walking
    expect(tickAt(pad).sprint).toBe(false);
    set(10, true); expect(tickAt(pad).sprint).toBe(true);
    set(10, false); for (let i = 0; i < 20; i++) expect(tickAt(pad).sprint).toBe(true);
    fake.axes = [0, 0, 0, 0]; expect(tickAt(pad).sprint).toBe(false);
    fake.axes = [0.8, 0, 0, 0]; expect(tickAt(pad).sprint).toBe(false);
    fake.axes = [0.7, 0.7, 0, 0]; expect(tickAt(pad).sprint).toBe(true); // the edge sprints too (2026-12-13)
    fake.axes = [0.6, 0.3, 0, 0]; expect(tickAt(pad).sprint).toBe(false);
  });

  it('Direct Aim (F2): the laser goes where the right stick points, all the way round', () => {
    padAim.style = 'direct';
    const pad = new Gamepad(0, 'test');
    set(6, true); tickAt(pad, { x: 0, z: 0, aim: 0 } as never);
    for (const k of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const a = (k * Math.PI) / 4;
      fake.axes = [0, 0, Math.cos(a), Math.sin(a)];
      let c = tickAt(pad); for (let i = 0; i < 30; i++) c = tickAt(pad);
      // flat isometric turn (no camera in tests): screen (x, y-down) -> world
      const sx = Math.cos(a), sy = -Math.sin(a), cc = Math.SQRT1_2;
      const w = Math.atan2(-sx * cc - sy * cc, sx * cc - sy * cc);
      expect(Math.abs(Math.atan2(Math.sin(c.aim - w), Math.cos(c.aim - w)))).toBeLessThan(0.01);
    }
    padAim.style = 'speed';
  });

  it('a raw Xbox pad (Bluetooth, no standard mapping): triggers on axes are Aim/Shoot, bumpers are not', () => {
    const raw = { index: 0, id: '045e-02e0-Xbox Wireless Controller', mapping: '', axes: [0, 0, 0, -1, -1, 0], buttons: Array.from({ length: 15 }, () => ({ pressed: false, value: 0 })) };
    Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [raw] }, configurable: true });
    try {
      const pad = new Gamepad(0, raw.id);
      expect(tickAt(pad).ads).toBe(false);
      raw.buttons[6] = { pressed: true, value: 1 }; raw.buttons[7] = { pressed: true, value: 1 }; // LB, RB do what the triggers do
      let c = tickAt(pad); expect(c.ads).toBe(true); expect(c.fire).toBe(true); expect(c.sprint).toBe(false);
      raw.buttons[6] = raw.buttons[7] = { pressed: false, value: 0 };
      raw.axes[3] = 1; raw.axes[4] = 1; // LT, RT
      c = tickAt(pad); expect(c.ads).toBe(true); expect(c.fire).toBe(true);
      raw.axes[3] = raw.axes[4] = -1;
      // right stick on axes 2 and 5: a push aims (a trigger resting at -1 must not read as a stick)
      const quiet = tickAt(pad); expect(quiet.aimActive).toBe(false);
      raw.axes[2] = 1; expect(tickAt(pad).aimActive).toBe(true);
      raw.axes[2] = 0; raw.buttons[13] = { pressed: true, value: 1 }; raw.axes[0] = 1; // L3 while moving
      expect(tickAt(pad).sprint).toBe(true);
    } finally {
      Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [fake] }, configurable: true });
    }
  });
});
