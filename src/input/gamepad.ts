import { emptyCommand, type Command } from '../sim/types';
import { PushHold } from '../render/stickAim';
import { lockHook } from './lockOn';
import { ScaledAim } from './sensitivity';
import { screenToWorldDir, type InputDevice } from './devices';

// Standard Gamepad mapping (Xbox names / PlayStation names)
const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const DEADZONE = 0.2;
const AIM_DEADZONE = 0.35;
/** A stick pushed this far counts as "using the controller" (takes over from touch or mouse). Past any drift. */
const WAKE_AXIS = 0.5;

/** Radial deadzone with rescale, so small stick drift is ignored but full range is kept. */
function stick(x: number, y: number, dz: number): { x: number; y: number; mag: number } {
  const m = Math.hypot(x, y);
  if (m < dz) return { x: 0, y: 0, mag: 0 };
  const scaled = Math.min(1, (m - dz) / (1 - dz));
  return { x: (x / m) * scaled, y: (y / m) * scaled, mag: scaled };
}

export class Gamepad implements InputDevice {
  readonly id: string;
  readonly label: string;
  private prevButtons: boolean[] = [];
  private nowButtons: boolean[] = [];
  /** A stick is pushed past WAKE_AXIS (now / at the last tick). null until the first read, so a stick resting off centre never counts. */
  private nowStick = false;
  private prevStick: boolean | null = null;
  private lastAim = 0;
  private scaled = new ScaledAim();
  private push = new PushHold();
  get aimPush() { return this.push.value; }
  private prevAds = false;
  /**
   * LT went down while A (roll) was held: roll stays "held" for as long as LT is, so the
   * right thumb can leave A for the stick and aim the empowered shot from the kneel.
   */
  private rollLatched = false;

  constructor(readonly index: number, name: string) {
    this.id = `pad:${index}`;
    this.label = name.toLowerCase().includes('playstation') || name.toLowerCase().includes('dualsense') || name.includes('054c')
      ? 'PlayStation controller' : 'Controller';
  }

  private pad(): globalThis.Gamepad | null {
    return navigator.getGamepads?.()[this.index] ?? null;
  }

  private read() {
    const p = this.pad();
    this.nowButtons = p ? p.buttons.map((b) => b.pressed || b.value > 0.5) : [];
    this.nowStick = !!p && [0, 1, 2, 3].some((i) => Math.abs(p.axes[i] ?? 0) > WAKE_AXIS);
    if (this.prevStick === null) this.prevStick = this.nowStick;
    return p;
  }

  poll(pos: { x: number; z: number } = { x: 0, z: 0 }): Command {
    const c = emptyCommand();
    const p = this.read();
    if (!p) return c;
    let l = stick(p.axes[0] ?? 0, p.axes[1] ?? 0, DEADZONE);
    // The D-pad moves too (standard mapping 12-15: up, down, left, right), when the stick is at rest.
    if (l.mag === 0 && p.mapping === 'standard') {
      const dx = (this.nowButtons[BTN.RIGHT] ? 1 : 0) - (this.nowButtons[BTN.LEFT] ? 1 : 0);
      const dy = (this.nowButtons[BTN.DOWN] ? 1 : 0) - (this.nowButtons[BTN.UP] ? 1 : 0);
      if (dx || dy) { const m = Math.hypot(dx, dy); l = { x: dx / m, y: dy / m, mag: 1 }; }
    }
    const r = stick(p.axes[2] ?? 0, p.axes[3] ?? 0, AIM_DEADZONE);
    const move = screenToWorldDir(l.x, -l.y);
    c.moveX = move.x; c.moveZ = move.z;
    this.push.update(r.mag > 0 ? r.mag : null, performance.now());
    let raw: number | null = null;
    if (r.mag > 0) {
      const a = screenToWorldDir(r.x, -r.y);
      raw = Math.atan2(a.z, a.x);
    }
    // Sensitivity (Settings): turning the stick turns the aim by that much times the sensitivity.
    const stickAim = this.scaled.update(raw);
    if (stickAim !== null) { this.lastAim = stickAim; c.aimActive = true; }
    const b = (i: number) => this.nowButtons[i] ?? false;
    const trigger = (i: number, t: number) => (p.buttons[i]?.value ?? 0) > t || b(i);
    c.ads = trigger(BTN.LT, 0.3);
    // Lock-on: pointing roughly at a player keeps the aim on them as you both move (lockOn.ts).
    // Hip fire only: the laser is always aimed by hand.
    const locked = lockHook.fn?.(pos, stickAim, c.ads) ?? null;
    if (locked !== null) { this.lastAim = locked; c.aimActive = true; }
    c.aim = this.lastAim;
    c.fire = trigger(BTN.RT, 0.5);
    c.sprint = b(BTN.LB) || b(BTN.L3);
    if (c.ads && !this.prevAds && b(BTN.A)) this.rollLatched = true;
    if (!c.ads) this.rollLatched = false;
    this.prevAds = c.ads;
    c.roll = b(BTN.A) || this.rollLatched;
    return c;
  }

  /** FPS Railgun: the right stick's sideways push, -1..1 (0 inside the deadzone). */
  rightX(): number {
    const p = this.pad();
    return p ? stick(p.axes[2] ?? 0, p.axes[3] ?? 0, AIM_DEADZONE).x : 0;
  }

  /** Start aiming from here (after the FPS Railgun scope turned you). */
  setAim(a: number) { this.lastAim = a; }

  /**
   * A button press, or a stick pushed out: either one makes this the player's device. The stick counts too
   * (yusef 2026-12-06, ROG Ally: a handheld with a touch screen started on touch, and pushing the left stick
   * alone never moved the player, because only a button press switched to the controller).
   */
  anyPressed() {
    this.read();
    return this.nowButtons.some((v, i) => v && !this.prevButtons[i]) || (this.nowStick && !this.prevStick);
  }

  startPressed() {
    this.read();
    return !!this.nowButtons[BTN.START] && !this.prevButtons[BTN.START];
  }

  endTick() { this.prevButtons = this.nowButtons.slice(); this.prevStick = this.nowStick; }
}
