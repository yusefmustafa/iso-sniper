import { describe, expect, it } from 'vitest';
import { Gamepad } from '../src/input/gamepad';
import { InputManager } from '../src/input/manager';
import type { InputDevice } from '../src/input/devices';
import { emptyCommand } from '../src/sim/types';

// ROG Ally in Edge (2026-12-06): the real controller (standard mapping) plus a raw copy of it whose axis 0 is
// not the left stick. Pushing the stick sideways must not hand the player to the raw copy.
const btns = () => Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
const raw = { index: 0, id: 'ASUS ROG Ally raw', mapping: '', axes: [0, 0, 0, 0, 0, 0], buttons: btns() };
const std = { index: 1, id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', mapping: 'standard', axes: [0, 0, 0, 0], buttons: btns() };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [raw, std] }, configurable: true });
Object.defineProperty(globalThis, 'window', { value: { addEventListener() {} }, configurable: true });

const kbm = { id: 'kbm', label: 'kbm', poll: () => emptyCommand(), anyPressed: () => false, startPressed: () => false, endTick() {} } as unknown as InputDevice;

describe('a handheld that shows up as two pads', () => {
  it('only the standard-mapping pad plays; pushing left moves left', () => {
    const m = new InputManager(kbm as never);
    expect(m.devices.filter((d) => d instanceof Gamepad).map((d) => d.id)).toEqual(['pad:1']);
    m.endTick();
    // Left stick hard left: the raw copy reports it on some other axis, past 0.5 too.
    std.axes = [-1, 0, 0, 0]; raw.axes = [0, 0, 0, 0, -1, 0];
    const c = m.command({ x: 0, z: 0 });
    expect(m.active.id).toBe('pad:1');
    expect(Math.hypot(c.moveX, c.moveZ)).toBeGreaterThan(0.9);
  });

  it('the D-pad moves when the stick is at rest', () => {
    std.axes = [0, 0, 0, 0];
    const pad = new Gamepad(1, 'x');
    std.buttons[14] = { pressed: true, touched: true, value: 1 }; // left
    const c = pad.poll();
    expect(Math.hypot(c.moveX, c.moveZ)).toBeCloseTo(1);
    std.buttons[14] = { pressed: false, touched: false, value: 0 };
  });
});
