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

/**
 * Always-on lock (touch hip fire): how much closer to the stick another target has to be before
 * the lock moves over to them. Small, so nudging the lock onto someone else is easy.
 */
export const SWITCH = (10 * Math.PI) / 180;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Controller hip lock, 'flick' rule (yusef 2026-12-06 on the ROG handheld: "flicking the right stick should 100%
 * know which one you want to target"). Whoever is nearest the stick's direction, by angle from you, is the
 * target: a flick or a small deliberate tilt toward someone locks them. The lock only moves off the current
 * target when another one is clearly nearer the stick: nearer than PAD_RATIO of the current one's angle, less
 * PAD_MARGIN (so two targets the stick is right between never flicker). Nobody within PAD_ACQUIRE: free aim.
 */
export const PAD_ACQUIRE = (35 * Math.PI) / 180;
export const PAD_RATIO = 0.75;
export const PAD_MARGIN = (1.5 * Math.PI) / 180;
/**
 * Controller hip fire, always-on lock (yusef 2026-12-12: the right stick was "spazzy", "it should probably always be
 * locked on to somebody", "stiff"): like touch, you are always locked onto someone; the stick only moves the lock
 * to another target, by the flick rule above, once that target has been the stick's pick for PAD_HOLD ticks in a
 * row (a wiggle passing over someone doesn't grab them). Pushes under PAD_PUSH (gamepad.ts) don't count.
 */
export const PAD_HOLD = 8;
/** A flick (stick pushed past PAD_FLICK_PUSH, yusef 2026-12-13: a flick toward someone must swap) needs only PAD_FLICK_HOLD ticks. */
export const PAD_FLICK_PUSH = 0.8;
export const PAD_FLICK_HOLD = 2;
export const PAD_PUSH = 0.4;

/** `minor`: something worth shooting but not a player (a Practice Range target): the always-on lock
 * only picks it by itself when there's nobody else, but the stick can nudge onto it any time. */
export interface LockTarget { x: number; z: number; alive: boolean; minor?: boolean }

export class LockOn {
  /** The locked player's slot, or null. */
  target: number | null = null;
  private anchor = 0; // where the stick last pointed while within RELEASE of the target
  /** Where the locked target was on the last update (for targets that aren't players). */
  pos: { x: number; z: number } | null = null;
  /** Where the lock last was while its target was up: after a kill the always-on lock moves to
   * whoever is nearest this spot (where your crosshair was), not nearest you. */
  private last: { x: number; z: number } | null = null;
  /**
   * Always-on lock only: seconds the aim point takes to catch up with the target (0 = dead on). It chases
   * them like a hand would, so a target moving across you is aimed a little behind (walk 4.7 m/s x 0.08 s
   * = 0.38 m). Touch hip fire was hitting far more than a mouse at the same range (yusef 2026-12-04).
   */
  trail = 0;
  /** Controller hip lock rule: 'flick' (nearest the stick wins, see PAD_RATIO) or 'old' (30 deg grab, 50 deg let go, 12 deg switch). F2. */
  padRule: 'flick' | 'old' = 'flick';
  private chase: { x: number; z: number; at: number } | null = null;
  /** The always-on lock for a controller: flick rule + PAD_HOLD (set per update). */
  private pad = false;
  private pending: number | null = null;
  private pendingTicks = 0;
  /** How far the controller's aim stick is pushed this tick (0..1, after its deadzone); gamepad.ts sets it. */
  padPush = 0;

  /**
   * Call once per tick. `stickAim` is where the stick points (world angle), or null while it is
   * let go. Returns the aim to send (straight at the locked player), or null for no lock.
   */
  update(me: number, pos: { x: number; z: number }, stickAim: number | null, players: LockTarget[], always = false, pad = false): number | null {
    this.pad = pad;
    const aim = always ? this.always(me, pos, stickAim, players) : this.pointed(me, pos, stickAim, players);
    this.pos = this.target !== null && players[this.target]?.alive ? { x: players[this.target].x, z: players[this.target].z } : null;
    if (this.pos) this.last = this.pos;
    return aim;
  }

  /**
   * Always locked (touch hip fire): there's no free aim while anyone is there to lock onto. With
   * no lock yet, or when the target goes down or out of sight, it picks the nearest player by itself.
   * The stick only nudges it: whoever is closest to where the stick points gets the lock, so a
   * small push toward someone else moves it over (SWITCH keeps it from flickering between two).
   */
  private always(me: number, pos: { x: number; z: number }, stickAim: number | null, players: LockTarget[]): number | null {
    const bearing = (j: number) => Math.atan2(players[j].z - pos.z, players[j].x - pos.x);
    const dist = (j: number) => Math.hypot(players[j].x - pos.x, players[j].z - pos.z);
    const near = (j: number) => dist(j) <= 0.6;
    const valid = (j: number) => j !== me && !!players[j]?.alive && !near(j);
    if (this.target !== null && (this.target === me || this.target >= players.length)) this.target = null;
    const up = this.target !== null && players[this.target].alive;
    if (stickAim !== null) {
      let best: number | null = null, bestOff = Infinity;
      players.forEach((_, j) => {
        if (!valid(j)) return;
        const off = Math.abs(wrap(bearing(j) - stickAim));
        if (off < bestOff) { bestOff = off; best = j; }
      });
      if (best !== null && best !== this.target) {
        const cur = !up ? Infinity : near(this.target!) ? 0 : Math.abs(wrap(bearing(this.target!) - stickAim));
        if (!this.pad) { if (bestOff < cur - SWITCH) this.target = best; }
        else if (!up) { this.target = best; this.pending = null; }
        else if (bestOff <= PAD_ACQUIRE && bestOff < cur * PAD_RATIO - PAD_MARGIN) {
          if (this.pending === best) this.pendingTicks++; else { this.pending = best; this.pendingTicks = 1; }
          if (this.pendingTicks >= (this.padPush >= PAD_FLICK_PUSH ? PAD_FLICK_HOLD : PAD_HOLD)) { this.target = best; this.pending = null; }
        } else this.pending = null;
      } else this.pending = null;
    } else if (!up) {
      // They went down or into the brush: move to whoever is nearest where the crosshair was (a
      // Practice target counts the same as a player). With no lock yet, lock the nearest player to
      // you (a Practice target only if there's no one else). With nobody at all, keep waiting.
      const from = this.last;
      let best: number | null = null, bestKey = Infinity;
      players.forEach((p, j) => {
        if (!valid(j)) return;
        const key = from ? Math.hypot(p.x - from.x, p.z - from.z) : dist(j) + (p.minor ? 1e6 : 0);
        if (key < bestKey) { bestKey = key; best = j; }
      });
      if (best !== null) this.target = best;
    }
    if (this.target === null || !players[this.target].alive || near(this.target)) { this.chase = null; return null; }
    const t = players[this.target];
    const c = this.follow(t);
    // Too close to aim through the chase point sensibly: straight at them.
    if (Math.hypot(c.x - pos.x, c.z - pos.z) <= 0.6) return aimThrough(pos.x, pos.z, t.x, t.z);
    return aimThrough(pos.x, pos.z, c.x, c.z);
  }

  /** Move the chase point toward the target (see `trail`). Switching targets swings it over from where it was. */
  private follow(t: { x: number; z: number }): { x: number; z: number } {
    const now = performance.now();
    if (this.trail <= 0 || !this.chase) { this.chase = { x: t.x, z: t.z, at: now }; return this.chase; }
    const dt = Math.min(0.1, Math.max(0, (now - this.chase.at) / 1000));
    const k = 1 - Math.exp(-dt / this.trail);
    this.chase = { x: this.chase.x + (t.x - this.chase.x) * k, z: this.chase.z + (t.z - this.chase.z) * k, at: now };
    return this.chase;
  }

  private pointed(me: number, pos: { x: number; z: number }, stickAim: number | null, players: LockTarget[]): number | null {
    if (this.padRule === 'old') return this.pointedOld(me, pos, stickAim, players);
    const bearing = (j: number) => Math.atan2(players[j].z - pos.z, players[j].x - pos.x);
    const near = (j: number) => Math.hypot(players[j].x - pos.x, players[j].z - pos.z) <= 0.6;
    const valid = (j: number) => j !== me && !!players[j]?.alive && !near(j);
    if (this.target !== null && (this.target === me || this.target >= players.length)) this.target = null;
    if (stickAim !== null) {
      let best: number | null = null, bestOff = Infinity;
      players.forEach((_, j) => {
        if (!valid(j)) return;
        const off = Math.abs(wrap(bearing(j) - stickAim));
        if (off < bestOff) { bestOff = off; best = j; }
      });
      const up = this.target !== null && players[this.target].alive;
      const cur = up ? (near(this.target!) ? 0 : Math.abs(wrap(bearing(this.target!) - stickAim))) : Infinity;
      if (up && cur <= RELEASE) this.anchor = stickAim;
      if (best !== null && best !== this.target && bestOff <= PAD_ACQUIRE && (!up || bestOff < cur * PAD_RATIO - PAD_MARGIN)) {
        this.target = best; this.anchor = stickAim;
      } else if (up && cur > RELEASE && Math.abs(wrap(stickAim - this.anchor)) > SWING && (best === null || bestOff > PAD_ACQUIRE)) {
        // Pointing at nobody, well away from them: let go (free aim). Walking with the thumb still never does.
        this.target = null;
      }
    }
    if (this.target === null || !players[this.target].alive || near(this.target)) return null;
    const t = players[this.target];
    return aimThrough(pos.x, pos.z, t.x, t.z);
  }

  /** The controller lock before 2026-12-06 (F2 'Pad lock rule: Old'). */
  private pointedOld(me: number, pos: { x: number; z: number }, stickAim: number | null, players: LockTarget[]): number | null {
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

  clear() { this.target = null; this.pos = null; this.last = null; this.chase = null; }
}

/** The game sets this: it knows where everyone is. Touch and controllers call it each tick. */
export const lockHook: { fn: ((pos: { x: number; z: number }, stickAim: number | null, laser: boolean, from?: boolean | 'pad') => number | null) | null; lock: LockOn } = { fn: null, lock: new LockOn() };
