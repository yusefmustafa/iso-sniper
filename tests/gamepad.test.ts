import { afterEach, describe, expect, it } from 'vitest';
import { Gamepad } from '../src/input/gamepad';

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

describe('controller Aim turns the laser at a speed (yusef 2026-12-06: Aim far too sensitive)', () => {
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
