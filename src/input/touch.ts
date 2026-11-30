import { emptyCommand, type Command } from '../sim/types';
import { PushHold } from '../render/stickAim';
import { lockHook } from './lockOn';
import { ScaledAim, aimSens } from './sensitivity';
import { screenToWorldDir, type InputDevice } from './devices';

/**
 * Phone and tablet controls (landscape), as a third input device beside mouse
 * and controller. Twin sticks:
 *
 * - Left half: a move stick that appears where your thumb lands. Pushed to the edge, you sprint.
 * - HIPFIRE: a stick. Drag it to point the hip-fire cone, lift to shoot. A plain tap shoots where
 *   you already face. Drag out and back to the middle before lifting to cancel. Shooting
 *   interrupts a sprint.
 * - ADS: a stick too. Holding it raises the laser (slow walk, exact shot), starting in the hip spread; drag moves its aim point like a cursor, lift
 *   to shoot (no cancel).
 * - ROLL: roll, in the middle of the cluster (the corner) since it's used most. (Holding a Rail Gun,
 *   ADS kneels and charges it; lift ADS once charged to fire.)
 * The rest of the right half does nothing: HIPFIRE and AIM are the aim sticks.
 */

const STICK_R = 64; // px from the stick's center to its edge
const MOVE_DEAD = 0.18;
const AIM_DEAD = 0.28; // a little drag before it aims, so a tap doesn't turn you
const SPRINT_AT = 0.92;
// AIM moves the laser's aim point like a cursor: the thumb's offset from where it landed moves the
// point that many screen pixels (times the sensitivity); held at the edge, the point keeps going.
const NUDGE_DEAD = 0.05; // the smallest AIM drag that moves the laser (much less than AIM_DEAD)
const NUDGE_PX = 70; // screen px the aim point moves for a full AIM drag
const NUDGE_EDGE = 0.85; // past this much drag the point keeps sliding...
const NUDGE_DRIFT = 260; // ...at this many px/s
const ROLL_LATCH_MS = 900; // after tapping ROLL, holding ADS within this keeps the roll "held"

interface Stick { id: number | null; ox: number; oy: number; x: number; y: number; moved: boolean }
const stick = (): Stick => ({ id: null, ox: 0, oy: 0, x: 0, y: 0, moved: false });

/** A phone or tablet (a touch screen as the main pointer). `?touch` forces it on for testing. */
export const isTouchDevice = () =>
  typeof window !== 'undefined' && (new URLSearchParams(location.search).has('touch') ||
    ((navigator.maxTouchPoints > 0 || 'ontouchstart' in window) && matchMedia('(pointer: coarse)').matches));

export class TouchControls implements InputDevice {
  readonly id = 'touch';
  readonly label = 'Touch';
  readonly el: HTMLElement;
  /** Optional aim help for the laser, set by the game (it knows where the other players are). */
  assist: ((pos: { x: number; z: number }, aim: number) => number) | null = null;
  /**
   * Turns a screen direction (from a stick) into an aim angle, set by the game. The camera is
   * tilted, so this goes through the real projection: the laser follows the thumb on screen.
   */
  aimFromScreen: ((pos: { x: number; z: number }, sx: number, sy: number) => number | null) | null = null;
  /**
   * How far off (radians, signed) the laser starts when AIM goes down, set by the game: a
   * random spot in the hip-fire spread, so a laser shot has to be lined up and isn't a perfect
   * hip shot. 0 or null = start straight on the current (maybe locked) aim.
   */
  aimStartOffset: ((pos: { x: number; z: number }) => number) | null = null;
  /**
   * The aim through the point `dx, dy` screen px from where the aim `aim` points (at the range of
   * the player it points at, or a few meters out), set by the game. Null when off screen.
   */
  nudgeAim: ((pos: { x: number; z: number }, aim: number, dx: number, dy: number) => number | null) | null = null;
  onMenu: () => void = () => {};

  private move = stick();
  private fire = stick(); // the HIPFIRE button, as a stick
  private ads = stick(); // the ADS button, as a stick
  private moveEl: HTMLElement;
  private fireEl: HTMLElement;
  private adsEl: HTMLElement;
  private rollHeld = false;
  private rollTap = false;
  private rollAt = -1e9;
  private rollLatched = false;
  private rollOut = false; // what the last poll sent for roll
  private rollGap = false; // send roll up for one tick, then the tap // ADS held soon after a roll tap: keep "holding" roll while it lasts
  private hasAimed = false; // a stick has aimed: keep facing that way instead of the move direction
  private shotQueued = false; // a shooting stick lifted: fire on the next tick
  private shotRoll = false; // ...still kneeling, if it was
  private shotAds = false; // ...with the laser, if it was ADS
  private adsFresh = false; // AIM just went down: start the laser in the hip spread next poll
  private adsBase: number | null = null; // where the laser started when AIM went down (the cursor moves from there)
  private drift = { x: 0, y: 0 }; // px the aim point has slid while AIM is held at the edge
  private lastPoll = 0;
  private startTap = false;
  private pressed = false;
  private lastAim = 0;
  private scaled = new ScaledAim();
  private push = new PushHold();
  get aimPush() { return this.push.value; }

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'touch';
    this.el.innerHTML = `
      <div class="tzone left"></div><div class="tzone right"></div><!-- right: swallows stray touches, no stick -->
      <div class="tstick move"><i></i></div>
      <button class="tbtn tjoy ads" aria-label="Aim: hold, drag to aim, lift to shoot"><b>AIM</b><i></i></button>
      <button class="tbtn roll" aria-label="Roll">ROLL</button>
      <button class="tbtn tjoy fire" aria-label="Hipfire: drag to aim, lift to shoot"><b>HIPFIRE</b><i></i></button>
      <button class="tbtn menu" aria-label="Menu"><span></span><span></span></button>`;
    parent.appendChild(this.el);
    this.moveEl = this.el.querySelector('.tstick.move')!;
    this.fireEl = this.el.querySelector('.tbtn.fire')!;
    this.adsEl = this.el.querySelector('.tbtn.ads')!;
    this.bindFloating(this.el.querySelector('.tzone.left')!, this.move, this.moveEl);
    this.bindShooter(this.fireEl, this.fire, false);
    this.bindShooter(this.adsEl, this.ads, true);
    this.bindButton(this.el.querySelector('.tbtn.roll')!, (down) => {
      this.rollHeld = down;
      if (down) {
        // Roll may still read as held from the last tap (the kneel window). The sim rolls on a
        // press, so let go for one tick first; otherwise quick taps blur into one long hold and
        // no roll comes out until you stop tapping for the whole window.
        if (this.rollOut) this.rollGap = true;
        this.rollTap = true; this.rollAt = performance.now();
      }
    });
    this.bindButton(this.el.querySelector('.tbtn.menu')!, (down) => { if (down) this.onMenu(); });
    // Touches never turn into mouse clicks, page scrolls, zooms (double tap, pinch) or text selection
    // (long press). Cancelling the touch events does that on iOS and Firefox; pointer events still arrive.
    for (const ev of ['touchstart', 'touchmove', 'touchend'] as const) this.el.addEventListener(ev, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private rollWindow() { return performance.now() - this.rollAt < ROLL_LATCH_MS; }

  /** Show the controls (during a match on a touch screen) or hide them. */
  set visible(on: boolean) {
    if (this.el.classList.contains('on') === on) return;
    this.el.classList.toggle('on', on);
    if (!on) this.releaseAll();
  }

  /** Face this way (after the FPS Railgun scope turned you), and drop any shot still queued. */
  setAim(a: number) { this.lastAim = a; this.hasAimed = true; this.releaseAll(); }

  /** The results card was tapped: the touch version of pressing Start. */
  tapStart() { this.startTap = true; this.pressed = true; }

  private releaseAll() {
    for (const s of [this.move, this.fire, this.ads]) s.id = null;
    this.rollHeld = this.rollLatched = this.shotQueued = false;
    this.rollAt = -1e9;
    this.moveEl.classList.remove('on');
    for (const b of [this.fireEl, this.adsEl]) { b.classList.remove('down', 'hot'); this.knob(b, 0, 0); }
    this.el.classList.remove('ads-on');
  }

  /** A stick that appears where the thumb lands (move, on the left half). */
  private bindFloating(zone: HTMLElement, s: Stick, v: HTMLElement) {
    zone.addEventListener('pointerdown', (e) => {
      if (s.id !== null) return;
      e.preventDefault();
      try { zone.setPointerCapture?.(e.pointerId); } catch { /* already gone */ }
      s.id = e.pointerId; s.ox = s.x = e.clientX; s.oy = s.y = e.clientY;
      v.classList.add('on');
      this.placeFloating(s, v);
      this.pressed = true;
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== s.id) return;
      e.preventDefault();
      s.x = e.clientX; s.y = e.clientY;
      // A thumb that wanders far drags the stick's base along, so it never runs out of travel.
      const dx = s.x - s.ox, dy = s.y - s.oy, d = Math.hypot(dx, dy);
      if (d > STICK_R * 1.4) { s.ox = s.x - (dx / d) * STICK_R * 1.4; s.oy = s.y - (dy / d) * STICK_R * 1.4; }
      this.placeFloating(s, v);
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== s.id) return;
      s.id = null;
      v.classList.remove('on');
    };
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
  }

  /**
   * A button that turns into a stick under the thumb (HIPFIRE and ADS): the stick is centered where
   * the thumb lands. Lifting shoots: along the drag, or straight ahead for a plain tap. Dragging out and
   * back to the middle before lifting cancels.
   */
  private bindShooter(b: HTMLElement, s: Stick, laser: boolean) {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (s.id !== null) return;
      try { b.setPointerCapture?.(e.pointerId); } catch { /* already gone */ }
      // The stick's center is where the thumb lands, not the button's middle: a tap anywhere on
      // the button is a plain tap (shoot ahead), never an aim toward wherever it happened to land.
      s.id = e.pointerId; s.ox = s.x = e.clientX; s.oy = s.y = e.clientY; s.moved = false;
      b.classList.add('down');
      if (laser) { this.el.classList.add('ads-on'); this.adsFresh = true; }
      this.placeShooter(s, b);
      this.pressed = true;
    });
    b.addEventListener('pointermove', (e) => {
      if (e.pointerId !== s.id) return;
      e.preventDefault();
      s.x = e.clientX; s.y = e.clientY;
      this.placeShooter(s, b);
    });
    const up = (e: PointerEvent, cancelled: boolean) => {
      if (e.pointerId !== s.id) return;
      const a = this.read(s);
      s.id = null;
      b.classList.remove('down', 'hot');
      this.knob(b, 0, 0);
      if (laser) this.el.classList.remove('ads-on');
      // Aimed (or a plain tap): shoot on the next tick. HIPFIRE dragged out and back: cancel.
      // AIM always shoots where its laser is (it moves like a cursor, so the middle is no "cancel").
      if (!cancelled && (laser || a.mag > AIM_DEAD || !s.moved)) {
        this.shotQueued = true;
        this.shotAds = laser;
        this.shotRoll = laser && (this.rollLatched || this.rollWindow());
      }
      if (laser) this.rollLatched = false;
    };
    b.addEventListener('pointerup', (e) => up(e, false));
    b.addEventListener('pointercancel', (e) => up(e, true));
  }

  private bindButton(b: HTMLElement, on: (down: boolean) => void) {
    let id: number | null = null;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (id !== null) return;
      id = e.pointerId;
      try { b.setPointerCapture?.(e.pointerId); } catch { /* already gone */ }
      b.classList.add('down');
      this.pressed = true;
      on(true);
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      b.classList.remove('down');
      on(false);
    };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
  }

  /** Stick offset as -1..1 on each axis (screen right, screen up). */
  private read(s: Stick) {
    if (s.id === null) return { x: 0, y: 0, mag: 0 };
    const dx = (s.x - s.ox) / STICK_R, dy = (s.oy - s.y) / STICK_R;
    const m = Math.hypot(dx, dy);
    return m > 1 ? { x: dx / m, y: dy / m, mag: 1 } : { x: dx, y: dy, mag: m };
  }

  private placeFloating(s: Stick, v: HTMLElement) {
    const r = this.read(s);
    v.style.left = `${s.ox}px`; v.style.top = `${s.oy}px`;
    (v.firstElementChild as HTMLElement).style.transform = `translate(${r.x * STICK_R}px, ${-r.y * STICK_R}px)`;
    v.classList.toggle('hot', s === this.move ? r.mag > SPRINT_AT : r.mag > AIM_DEAD);
  }

  private placeShooter(s: Stick, b: HTMLElement) {
    const r = this.read(s);
    if (r.mag > AIM_DEAD) s.moved = true;
    this.knob(b, r.x * STICK_R, -r.y * STICK_R);
    b.classList.toggle('hot', r.mag > AIM_DEAD);
  }

  private knob(b: HTMLElement, x: number, y: number) {
    (b.querySelector('i') as HTMLElement).style.transform = `translate(${x}px, ${y}px)`;
  }

  /** The screen direction of a stick as a world aim angle. */
  private toAim(pos: { x: number; z: number }, a: { x: number; y: number }) {
    const fromScreen = this.aimFromScreen?.(pos, a.x, a.y) ?? null;
    if (fromScreen !== null) return fromScreen;
    const d = screenToWorldDir(a.x, a.y);
    return Math.atan2(d.z, d.x);
  }

  poll(playerPos: { x: number; z: number }): Command {
    const c = emptyCommand();
    const m = this.read(this.move);
    if (m.mag > MOVE_DEAD) {
      const scaled = Math.min(1, (m.mag - MOVE_DEAD) / (1 - MOVE_DEAD));
      const d = screenToWorldDir((m.x / m.mag) * scaled, (m.y / m.mag) * scaled);
      c.moveX = d.x; c.moveZ = d.z;
      c.sprint = m.mag > SPRINT_AT;
    }
    // Roll counts as held for a moment after a tap, and for as long after that as ADS, if it was
    // held in that moment, stays held. It stays held without a gap, so it never rolls twice.
    const inWindow = this.rollWindow();
    const adsDown = this.ads.id !== null;
    if (inWindow && adsDown) this.rollLatched = true;

    // Aim: whichever stick is pushed past its deadzone, AIM first.
    let push: number | null = null;
    let raw: number | null = null;
    let active: Stick | null = null;
    // AIM just went down: the laser starts where a hip shot could land (a random spot in the
    // spread around the aim, which may be locked on), not dead on, so it still has to be lined up.
    if (this.adsFresh && (adsDown || (this.shotQueued && this.shotAds))) { // (a quick tap can be up already)
      this.lastAim += this.aimStartOffset?.(playerPos) ?? 0;
      this.hasAimed = true;
      this.adsBase = this.lastAim;
      this.drift = { x: 0, y: 0 };
    }
    this.adsFresh = false;
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0, (now - this.lastPoll) / 1000));
    this.lastPoll = now;
    if (!adsDown) this.adsBase = null;
    for (const s of [this.fire]) {
      const a = this.read(s);
      if (a.mag > AIM_DEAD) {
        raw = this.toAim(playerPos, a);
        active = s;
        push = (a.mag - AIM_DEAD) / (1 - AIM_DEAD);
        break;
      }
    }
    // Sensitivity (Settings): turning the thumb turns the aim by that much times the sensitivity.
    // The stick's id is part of the key, so each new press starts from where the thumb points.
    let stickAim = this.scaled.update(raw, undefined, active ? `${active === this.ads ? 'a' : 'f'}${active.id}` : null);
    // AIM held: the drag moves the laser's aim point like a cursor, from where the laser started.
    // Small drags make small corrections; it never jumps onto the thumb's direction.
    if (adsDown && this.adsBase !== null) {
      const a = this.read(this.ads);
      if (a.mag > NUDGE_EDGE) { this.drift.x += (a.x / a.mag) * NUDGE_DRIFT * aimSens.value * dt; this.drift.y -= (a.y / a.mag) * NUDGE_DRIFT * aimSens.value * dt; }
      const k = a.mag > NUDGE_DEAD ? NUDGE_PX * aimSens.value : 0;
      const nudged = this.nudgeAim?.(playerPos, this.adsBase, a.x * k + this.drift.x, -a.y * k + this.drift.y) ?? null;
      if (nudged !== null) stickAim = nudged;
      active = this.ads; push = null;
    }
    if (stickAim !== null) { this.lastAim = stickAim; this.hasAimed = true; }
    this.push.update(push, performance.now());
    // Lock-on: pointing roughly at a player keeps the aim on them as you both move (lockOn.ts).
    // Hip fire only: the laser is always aimed by hand (also on the tick an AIM lift fires it).
    const laser = adsDown || (this.shotQueued && this.shotAds);
    const locked = lockHook.fn?.(playerPos, stickAim, laser) ?? null;
    if (locked !== null) { this.lastAim = locked; this.hasAimed = true; }
    // Once you've aimed, you keep facing that way (like a mouse cursor) instead of turning to where you walk.
    c.aimActive = this.hasAimed;
    c.ads = adsDown;
    let aim = this.lastAim;
    let shotRoll = false;
    if (this.shotQueued) {
      // A shooting stick came up: one shot along the last aim (aimed if it was ADS).
      this.shotQueued = false;
      // Shot while holding ADS: the laser is knocked down until ADS is let go, and that lift doesn't shoot.
      if (this.shotAds && (playerPos as { adsLock?: boolean }).adsLock) return this.finish(c, aim, inWindow);
      c.aimActive = true; c.fire = true; c.ads = this.shotAds; shotRoll = this.shotRoll;
    }
    // Optional laser lean (F2, off by default): a hip shot spreads anyway.
    if (c.ads && this.assist) aim = this.assist(playerPos, aim);
    return this.finish(c, aim, inWindow, shotRoll);
  }

  private finish(c: Command, aim: number, inWindow: boolean, shotRoll = false) {
    c.aim = aim;
    c.roll = this.rollHeld || this.rollTap || inWindow || this.rollLatched || shotRoll;
    if (this.rollGap) { c.roll = false; this.rollGap = false; this.keepTap = true; }
    this.rollOut = c.roll;
    return c;
  }

  anyPressed() { return this.pressed; }
  startPressed() { return this.startTap; }

  endTick() {
    this.rollTap = this.keepTap; // a tap held back by the one-tick gap goes out next tick
    this.keepTap = false;
    this.startTap = this.pressed = false;
  }
  private keepTap = false;
}
