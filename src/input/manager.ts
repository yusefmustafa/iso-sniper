import type { Command } from '../sim/types';
import type { InputDevice } from './devices';
import { Gamepad } from './gamepad';
import { KeyboardMouse } from './keyboardMouse';

/**
 * One local player. Keyboard + mouse, any connected controller and (on a phone
 * or tablet) the touch controls all work; whichever was touched last drives the player.
 */
export class InputManager {
  readonly kbm: KeyboardMouse;
  private pads = new Map<number, Gamepad>();
  active: InputDevice;

  private extra: InputDevice[];

  constructor(kbm: KeyboardMouse, extra: InputDevice[] = []) {
    this.kbm = kbm;
    this.extra = extra;
    this.active = kbm;
    window.addEventListener('gamepadconnected', (e) => this.addPad(e.gamepad));
    window.addEventListener('gamepaddisconnected', (e) => {
      const pad = this.pads.get(e.gamepad.index);
      this.pads.delete(e.gamepad.index);
      if (this.active === pad) this.active = this.kbm;
    });
  }

  private addPad(gp: globalThis.Gamepad) {
    if (!this.pads.has(gp.index)) this.pads.set(gp.index, new Gamepad(gp.index, gp.id));
  }

  get devices(): InputDevice[] {
    // Some browsers only fire gamepadconnected after a press; poll as a fallback.
    for (const gp of navigator.getGamepads?.() ?? []) if (gp) this.addPad(gp);
    return [this.kbm, ...this.extra, ...this.pads.values()];
  }

  anyStart(): boolean {
    return this.devices.some((d) => d.startPressed());
  }

  /** Whichever device was just used (a press, a stick pushed out, a tap) becomes the active one. */
  pickActive() {
    for (const d of this.devices) if (d !== this.active && d.anyPressed()) {
      // The old device lets go of whatever it held: a shot it had queued must not fire later, the next time it
      // is used (touch: lift SHOOT just after a key press, and the next tap seconds later fired it).
      (this.active as { releaseAll?: () => void }).releaseAll?.();
      this.active = d;
    }
  }

  command(position: { x: number; z: number }): Command {
    this.pickActive();
    const c = this.active.poll(position);
    c.start = this.anyStart();
    return c;
  }

  endTick() {
    for (const d of this.devices) d.endTick();
  }
}
