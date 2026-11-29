/**
 * Stick and touch crosshair distance. A stick gives a direction, and how far it is pushed
 * says how far out the crosshair goes: a light push puts it close, a full push far. It is a
 * direct mapping (the crosshair follows the thumb), with no lock-on and nothing to snap to.
 * The distance only changes what the crosshair shows (how wide the spread is out there);
 * the shot itself goes along the aim either way.
 */
export const STICK_NEAR = 2.5; // meters, just past the deadzone
export const STICK_FAR = 14; // meters, stick pushed all the way

/** Push (0 = just past the deadzone, 1 = all the way) to meters. */
export const stickDistance = (push: number) => STICK_NEAR + (STICK_FAR - STICK_NEAR) * Math.min(1, Math.max(0, push));

/**
 * The push that sets the distance. While the stick is held it follows the push; when the
 * stick is let go it keeps the last push from before the thumb (or the spring) let off, so the
 * crosshair stays where you left it instead of sliding back toward you.
 */
export class PushHold {
  private recent: { t: number; v: number }[] = [];
  value = 0.55; // before you've aimed: about mid range

  /** Call every tick: the push now (0..1), or null while the stick is in its deadzone or let go. */
  update(push: number | null, nowMs: number) {
    if (push === null) { this.recent = []; return; }
    this.recent.push({ t: nowMs, v: push });
    while (this.recent.length && nowMs - this.recent[0].t > 80) this.recent.shift();
    // Pushing out follows at once; easing back in follows too, but a sudden drop (the stick
    // springing back on release) is ignored by holding the highest push of the last 80 ms.
    this.value = Math.max(...this.recent.map((r) => r.v));
  }
}

/**
 * The player the crosshair is on, if any: someone the spread at the crosshair's distance
 * could hit. Used only to say "cover blocks this shot" for a target you're aiming at.
 */
export function playerAtCrosshair(
  px: number, pz: number, aim: number, dist: number,
  others: ({ x: number; z: number } | null)[], halfSpread: number, bodyRadius: number,
): { index: number; dist: number } | null {
  const cx = px + Math.cos(aim) * dist, cz = pz + Math.sin(aim) * dist;
  let best: { index: number; dist: number } | null = null, bestGap = Infinity;
  others.forEach((o, j) => {
    if (!o) return;
    const d = Math.hypot(o.x - px, o.z - pz);
    const reach = Math.tan(halfSpread) * d + bodyRadius + 0.4; // how close to the crosshair counts as "on them"
    const gap = Math.hypot(o.x - cx, o.z - cz);
    if (gap <= reach && gap < bestGap) { bestGap = gap; best = { index: j, dist: d }; }
  });
  return best;
}
