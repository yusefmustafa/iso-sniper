/**
 * Aim sensitivity for the aim sticks (touch and controller) and the mouse.
 *
 * A stick points the aim straight where it is pushed when it first leaves its deadzone. From
 * then on, while it stays pushed, turning it turns the aim by the turn times the sensitivity:
 * at 85% a 20° thumb turn moves the aim 17°, so small corrections are finer. Letting go (or
 * switching sticks) starts over from the stick's own direction.
 */

/** The player's pick (Settings), 1 = the original feel. Set by settings.ts. */
export const aimSens = { value: 1 };

export const SENS_MIN = 0.5;
export const SENS_MAX = 1.5;

/** Shortest signed turn from a to b, in -PI..PI. */
export function turn(a: number, b: number) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class ScaledAim {
  private raw: number | null = null;
  private aim = 0;
  private key: unknown = null;

  /**
   * raw: the stick's own direction this tick, or null when no stick is pushed.
   * key: which stick it is (a new stick starts over). Returns the aim, or null when not pushed.
   */
  update(raw: number | null, sens = aimSens.value, key: unknown = 0): number | null {
    if (raw === null) { this.raw = null; return null; }
    if (this.raw === null || key !== this.key) this.aim = raw;
    else this.aim += turn(this.raw, raw) * sens;
    this.raw = raw;
    this.key = key;
    this.aim = Math.atan2(Math.sin(this.aim), Math.cos(this.aim));
    return this.aim;
  }
}
