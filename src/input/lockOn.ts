import { aimThrough } from '../sim/sim';

/**
 * Lock-on for sticks and touch. Point the aim stick roughly at a player and the aim locks onto
 * them: from then on it follows them every tick, while you move, while they move, after you let
 * go of the stick, and again after they respawn. Pointing the stick well away from them (or at
 * someone else) lets go.
 * Mouse aim never locks, and neither does the laser (ADS): it is always aimed by hand. The
 * lock waits while the laser is up and picks the player up again when it comes down.
 *
 * Hysteresis keeps it steady: grabbing a player takes the stick within ACQUIRE of them, letting
 * go takes more than RELEASE, so wobbling near the edge never flickers between targets. Walking
 * around with the thumb still never lets go (see SWING).
 */
export const ACQUIRE = (30 * Math.PI) / 180;
export const RELEASE = (50 * Math.PI) / 180;

export const SWING = (15 * Math.PI) / 180;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface LockTarget { x: number; z: number; alive: boolean }

export class LockOn {
  /** The locked player's slot, or null. */
  target: number | null = null;
  private anchor = 0; // where the stick last pointed while within RELEASE of the target

  /**
   * Call once per tick. `stickAim` is where the stick points (world angle), or null while it is
   * let go. Returns the aim to send (straight at the locked player), or null for no lock.
   */
  update(me: number, pos: { x: number; z: number }, stickAim: number | null, players: LockTarget[]): number | null {
    const bearing = (j: number) => Math.atan2(players[j].z - pos.z, players[j].x - pos.x);
    const near = (j: number) => Math.hypot(players[j].x - pos.x, players[j].z - pos.z) <= 0.6;
    const valid = (j: number) => j !== me && !!players[j]?.alive && !near(j);
    // The lock is never dropped on its own: someone brushing right past you (too close for a
    // sensible angle) or down between lives keeps it, the aim just holds still until they're
    // clear or back. Only the stick changes it.
    if (this.target !== null && (this.target === me || this.target >= players.length)) this.target = null;
    const out = (j: number) => !players[j].alive || near(j);
    if (stickAim !== null) {
      // The stick is held: keep the lock unless you push it well away from the target. Drift from
      // moving around (the thumb still, the angle to the target changing) never lets go: only a
      // stick that has turned SWING away from where it last pointed while on target does.
      let keep = false;
      if (this.target !== null) {
        if (!players[this.target].alive) keep = false; // pointing the stick while they're down picks anew
        else {
          const off = near(this.target) ? 0 : Math.abs(wrap(bearing(this.target) - stickAim));
          if (off <= RELEASE) { keep = true; this.anchor = stickAim; }
          else keep = Math.abs(wrap(stickAim - this.anchor)) <= SWING;
        }
      }
      // ...and switch to someone else only if the stick is clearly closer to them.
      let best: number | null = null, bestOff = ACQUIRE;
      players.forEach((_, j) => {
        if (!valid(j)) return;
        const off = Math.abs(wrap(bearing(j) - stickAim));
        if (off < bestOff) { bestOff = off; best = j; }
      });
      if (!keep && (best !== null || this.target === null || players[this.target].alive)) { this.target = best; if (best !== null) this.anchor = stickAim; }
      else if (best !== null && best !== this.target) {
        const cur = Math.abs(wrap(bearing(this.target!) - stickAim));
        if (bestOff < cur - (12 * Math.PI) / 180) { this.target = best; this.anchor = stickAim; }
      }
    }
    if (this.target === null || out(this.target)) return null;
    const t = players[this.target];
    return aimThrough(pos.x, pos.z, t.x, t.z);
  }

  clear() { this.target = null; }
}

/** The game sets this: it knows where everyone is. Touch and controllers call it each tick. */
export const lockHook: { fn: ((pos: { x: number; z: number }, stickAim: number | null, laser: boolean) => number | null) | null; lock: LockOn } = { fn: null, lock: new LockOn() };
