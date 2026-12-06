import { emptyCommand, type Command } from '../sim/types';
import { PushHold } from '../render/stickAim';
import { lockHook } from './lockOn';
import { ScaledAim, aimSens, turn } from './sensitivity';
import { screenToWorldDir, type InputDevice } from './devices';

// Standard Gamepad mapping (Xbox names / PlayStation names)
const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const DEADZONE = 0.2;
/** Right stick, hip fire: past this the stick points the aim and picks the lock. Low enough that a small deliberate tilt counts (yusef 2026-12-06). */
const AIM_DEADZONE = 0.25;

/**
 * Controller Aim (the laser), set from F2 by main.ts (yusef 2026-12-06 on the ROG handheld: Aim "way too high"
 * even at 50% sensitivity).
 * 'speed' (default): the laser starts where the hip aim was (on your lock) and the right stick TURNS it: push
 * sideways the way you want the laser to go, a little push is a slow crawl, a full push is `speed` degrees a
 * second (times the Settings sensitivity), on a `curve` power so the middle of the stick is fine and the edge
 * fast. A stick left alone holds the laser dead still. Pushing toward a spot ahead of the laser eases it there.
 * 'point': the old way, the laser points where the stick points (turns scaled by the sensitivity).
 */
export const padAim = { style: 'speed' as 'speed' | 'point', speed: 180, curve: 2, deadzone: 0.15 };
/** A stick already held when Aim starts is ignored until it comes back to centre or turns this far (it was pointing the hip lock). */
const HELD_TURN = (30 * Math.PI) / 180;
const TICK = 1 / 60;

/**
 * Turns a stick direction on screen (x right, y up) into a world aim angle. main.ts sets it to go through the
 * camera (it is tilted, so screen up is foreshortened: without this a stick pointed at someone on screen aimed
 * up to ~15 degrees off them). Falls back to the flat isometric turn.
 */
export const padScreen: { fn: ((pos: { x: number; z: number }, sx: number, sy: number) => number | null) | null } = { fn: null };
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
  /** Aim started with the stick held: its direction then (screen angle), ignored until it moves on. */
  private heldAt: number | null = null;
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
    const b = (i: number) => this.nowButtons[i] ?? false;
    const trigger = (i: number, t: number) => (p.buttons[i]?.value ?? 0) > t || b(i);
    c.ads = trigger(BTN.LT, 0.3);
    const toWorld = (x: number, y: number) => {
      const m = Math.hypot(x, y) || 1;
      const viaCam = padScreen.fn?.(pos, x / m, -y / m);
      if (viaCam != null) return viaCam;
      const a = screenToWorldDir(x, -y);
      return Math.atan2(a.z, a.x);
    };
    if (padAim.style === 'speed') {
      // Hip fire: the stick points straight where it is pushed (on screen), and that's what picks the lock.
      const stickAim = r.mag > 0 ? toWorld(r.x, r.y) : null;
      if (c.ads) {
        const a = stick(p.axes[2] ?? 0, p.axes[3] ?? 0, padAim.deadzone);
        const screenAng = a.mag > 0 ? Math.atan2(a.y, a.x) : null;
        if (!this.prevAds) {
          this.heldAt = screenAng;
          // Start from where you're really aiming (walking turns you without the stick).
          const now = (pos as { aim?: unknown }).aim;
          if (typeof now === 'number') this.lastAim = now;
        }
        if (this.heldAt !== null && (screenAng === null || Math.abs(turn(this.heldAt, screenAng)) > HELD_TURN)) this.heldAt = null;
        if (this.heldAt === null && screenAng !== null) {
          const want = toWorld(a.x, a.y);
          const d = turn(this.lastAim, want);
          // Full speed toward where the stick points, easing off over the last ~25 degrees so it settles there
          // instead of stopping dead (and a push just ahead of the laser creeps it along).
          const side = Math.abs(d) >= Math.PI / 2 ? Math.sign(d) : Math.max(-1, Math.min(1, Math.sin(d) * 2.5));
          const rate = ((padAim.speed * Math.PI) / 180) * aimSens.value * Math.pow(a.mag, padAim.curve);
          let step = side * rate * TICK;
          if (Math.abs(step) > Math.abs(d)) step = d; // never past where the stick points
          this.lastAim = Math.atan2(Math.sin(this.lastAim + step), Math.cos(this.lastAim + step));
        }
        lockHook.fn?.(pos, null, true); // the laser is aimed by hand; the lock waits
        c.aimActive = true;
      } else {
        this.heldAt = null;
        if (stickAim !== null) { this.lastAim = stickAim; c.aimActive = true; }
        const locked = lockHook.fn?.(pos, stickAim, false) ?? null;
        if (locked !== null) { this.lastAim = locked; c.aimActive = true; }
      }
    } else {
      // (The old way exactly, flat isometric turn included, so F2 can compare.)
      let raw: number | null = null;
      if (r.mag > 0) { const a = screenToWorldDir(r.x, -r.y); raw = Math.atan2(a.z, a.x); }
      // Sensitivity (Settings): turning the stick turns the aim by that much times the sensitivity.
      const stickAim = this.scaled.update(raw);
      if (stickAim !== null) { this.lastAim = stickAim; c.aimActive = true; }
      // Lock-on: pointing roughly at a player keeps the aim on them as you both move (lockOn.ts).
      // Hip fire only: the laser is always aimed by hand.
      const locked = lockHook.fn?.(pos, stickAim, c.ads) ?? null;
      if (locked !== null) { this.lastAim = locked; c.aimActive = true; }
    }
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
