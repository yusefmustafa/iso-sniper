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
