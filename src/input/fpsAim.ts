import { aimSens } from './sensitivity';

/**
 * FPS Railgun (practice test, 2026-11-30): turning the view while scoped in first person.
 * Shots are flat (the sim is top-down), so only the yaw matters: the mouse's sideways motion,
 * a controller's right stick, or the two look sticks on a phone. The yaw goes out as the
 * command's aim, so the sim and everything else see a plain aim angle.
 */

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export const FPS_MOUSE_RAD_PER_PX = 0.0016; // the scope is zoomed in, so slower than you'd turn unscoped
const PAD_RATE = 1.7; // rad/s at full right stick
const TOUCH_TURN_RATE = 2.2; // rad/s, left (turn) stick
const TOUCH_FINE_RATE = 0.55; // rad/s, right (fine aim) stick
const ASSIST_SLOW = 0.45; // stick turn speed while the crosshair is near a target
const ASSIST_MAGNET = 5; // 1/s: how fast the crosshair is drawn onto a target while you're turning

export class FpsAim {
  active = false;
  yaw = 0;
  private mouseDX = 0;

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('mousemove', (e) => { if (this.active) this.mouseDX += e.movementX; });
  }

  begin(yaw: number) { this.active = true; this.yaw = yaw; this.mouseDX = 0; }
  end() { this.active = false; this.mouseDX = 0; }

  /**
   * One tick. `sticks` are -1..1 horizontal pushes (scaled by their own rate); `assist`, for
   * sticks only, is the existing touch aim help: it returns the aim leaned toward a nearby target.
   */
  update(dt: number, scheme: 'kbm' | 'pad' | 'touch', sticks: number[], assist: ((yaw: number) => number) | null) {
    if (scheme === 'kbm') {
      this.yaw = wrap(this.yaw + this.mouseDX * FPS_MOUSE_RAD_PER_PX * aimSens.value);
      this.mouseDX = 0;
      return;
    }
    this.mouseDX = 0;
    const rates = scheme === 'pad' ? [PAD_RATE] : [TOUCH_TURN_RATE, TOUCH_FINE_RATE];
    let turn = 0;
    sticks.forEach((x, i) => { turn += Math.sign(x) * Math.abs(x) ** 1.6 * (rates[i] ?? 0); });
    const lean = assist ? wrap(assist(this.yaw) - this.yaw) : 0;
    const near = Math.abs(lean) > 1e-6;
    if (near) turn *= ASSIST_SLOW;
    this.yaw += turn * aimSens.value * dt;
    // Magnetism only while you're turning, so it never aims for you.
    if (near && Math.abs(turn) > 1e-4) this.yaw += lean * Math.min(1, ASSIST_MAGNET * dt);
    this.yaw = wrap(this.yaw);
  }
}
