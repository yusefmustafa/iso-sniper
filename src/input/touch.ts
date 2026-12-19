import { emptyCommand, type Command, type PlayerState } from '../sim/types';
import { aimSettle } from '../sim/sim';
import { PushHold } from '../render/stickAim';
import { lockHook } from './lockOn';
import { ScaledAim, aimSens } from './sensitivity';
import { screenToWorldDir, stickMoveDir, type InputDevice } from './devices';

/**
 * Phone and tablet controls (landscape), as a third input device beside mouse
 * and controller. Twin sticks:
 *
 * - Left half: a move stick that appears where your thumb lands. Pushed to the edge, you sprint.
 * - HIPFIRE: a stick. Drag it to point the hip-fire cone, lift to shoot. A plain tap shoots where
 *   you already face. Drag out and back to the middle before lifting to cancel. Shooting
 *   interrupts a sprint.
 * - ADS: a stick too. Holding it raises the laser (slow walk, exact shot) on the hipfire crosshair; dragging is free aim (the laser moves with the thumb, like a trackpad), lift
 *   to shoot (no cancel).
 * - ROLL: roll, in the middle of the cluster (the corner) since it's used most. (Holding a Rail Gun,
 *   ADS kneels and charges it; lift ADS once charged to fire.)
 * The rest of the right half does nothing: HIPFIRE and AIM are the aim sticks.
 * On screen (2026-12-01, yusef): HIPFIRE is labelled SHOOT (it's always locked on; the
 * "drag to switch targets" line above it was removed 2026-12-13, yusef). The code keeps the old name.
 */

const STICK_R = 64; // px from the stick's center to its edge
const MOVE_DEAD = 0.18;
const AIM_DEAD = 0.28; // a little drag before it aims, so a tap doesn't turn you
const SPRINT_AT = 0.92;
// A held stick with no finger within this of where it was last seen has lost its lift (see reconcile). Generous: a
// thumb flicking fast can be well ahead of the last pointermove.
const RECONCILE_PX = 140;
// Move-stick presses this close (px) to the left or bottom screen edge are ignored (system edge swipes, see bindFloating).
const EDGE_PX = 22;
// AIM is free aim, like a trackpad: the laser starts on the hipfire crosshair, and every pixel the
// thumb moves moves the laser's aim point by aimGain pixels (times the sensitivity). Letting the thumb
// rest holds it still; there is no spring back to the middle and no drift.
// Optional AIM acceleration (F2): a fast swipe moves the laser farther per px than a slow drag (up to
// aimAccel x, ramping between these thumb speeds), like a laptop trackpad.
const ACCEL_FROM = 250; // px/s of thumb: slower than this is 1x (fine corrections stay exact)
const ACCEL_TO = 1100; // px/s: this fast or faster gets the full aimAccel
const ROLL_LATCH_MS = 900; // after tapping ROLL, holding ADS within this keeps the roll "held"

/** AIM acceleration: how many times farther than 1:1 a thumb moving at `speed` px/s moves the laser. */
export function aimAccelMult(speed: number, max: number) {
  if (max <= 1) return 1;
  const t = Math.min(1, Math.max(0, (speed - ACCEL_FROM) / (ACCEL_TO - ACCEL_FROM)));
  return 1 + (max - 1) * t * t * (3 - 2 * t);
}

interface Stick { id: number | null; ox: number; oy: number; x: number; y: number; moved: boolean }
const stick = (): Stick => ({ id: null, ox: 0, oy: 0, x: 0, y: 0, moved: false });

/** Safety cap, in ticks, on holding Aim for a lifted AIM shot (gun raise 0.2 s + settle up to 0.3 s is 30). */
const AIM_SHOT_HOLD_MAX = 40;
/** The local player's laser is up and settled, so an aimed shot goes out this tick. */
function laserReady(p: Partial<PlayerState>) {
  if (!p.ads || (p.gunRaiseTicks ?? 0) > 0) return false;
  return aimSettle(p as PlayerState) >= 1;
}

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
  /** Screen px the laser's aim point moves per px of AIM drag (F2 "Touch Aim speed"), set by the game. */
  aimGain = 1;
  /** Fast swipes move the laser up to this many times farther per px (F2 "Touch Aim acceleration"), 1 = off. */
  aimAccel = 1;
  /** F2 "Touch move stick": true (Follow) drags the move stick's base along behind a thumb that
   *  goes past its edge; false (Planted, the default since 2026-12-18) keeps the base where the thumb first landed. Set by the game. */
  moveFollow: () => boolean = () => false;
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
  // AIM lifted before its laser was ready (still rising after a sprint, or settling): the shot is an
  // aimed one, so AIM stays held for the sim until the laser is ready and the shot goes (2026-12-05).
  // Ticks left before giving up (a safety cap; it normally ends within the 0.4 s raise + settle).
  private aimShotHold = 0;
  private adsFresh = false; // AIM just went down: start the laser in the hip spread next poll
  private adsOn = false; // AIM is held and its laser has started
  private adsMove = { x: 0, y: 0 }; // px the AIM thumb has moved since AIM went down
  private adsStart = 0; // the aim when AIM went down
  private adsT = 0; // when the AIM thumb last moved (ms), for acceleration
  private adsV = 0; // the AIM thumb's speed (px/s, smoothed)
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
      <button class="tbtn tjoy fire" aria-label="Shoot: locks onto the nearest enemy, drag toward another to switch, lift to shoot"><b>SHOOT</b><i></i></button>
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
    // Which fingers are really down. A lift can go missing (yusef 2026-12-03, iPhone Safari: SHOOT stayed
    // "held" with no thumb on it, and since a held stick ignores new presses it never fired again).
    // So a stick never trusts its own pointerup alone:
    //  - a new press on SHOOT, AIM or ROLL always takes the button over;
    //  - a press on the move side always takes the move stick over;
    //  - a new finger anywhere checks every held stick still has a finger near it (`reconcile`);
    //  - when the last finger leaves the screen, anything still "held" a moment later is let go;
    //  - leaving the page (app switcher, lock screen, another tab) lets go of everything.
    const noFingers = (e: TouchEvent) => {
      // Fingers left but none near the move stick: its thumb lifted without the stick hearing it, let it go (only
      // the move stick: SHOOT and AIM fire on their own lift, which may come after this event).
      if (e.touches.length > 0) { this.dropLostMove(e); return; }
      // (After the pointer events for this lift have had their turn: a real lift still shoots.)
      const seq = ++this.touchSeq;
      setTimeout(() => { if (seq !== this.touchSeq) return; if (this.anyHeld()) this.releaseAll(); }, 80);
    };
    // A new finger: that check is off. Any finger on the screen also means "I'm on touch now": on a handheld with a
    // controller too (ROG Ally) the touch controls hide while the controller plays, and a tap brings them back.
    window.addEventListener('touchstart', (e) => { this.touchSeq++; this.pressed = true; this.reconcile(e); }, { capture: true, passive: true });
    window.addEventListener('touchend', noFingers, { capture: true, passive: true });
    window.addEventListener('touchcancel', noFingers, { capture: true, passive: true });
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.releaseAll(); });
  }

  /**
   * A new finger landed: every stick still "held" must have a finger near where it was last seen. One with no
   * finger anywhere near lost its lift, so let it go without a shot (a lost SHOOT or AIM lift kept the laser and
   * the slow Aim walk on while you moved with the other thumb).
   */
  private reconcile(e: TouchEvent) {
    // Only when a lift really went missing: fewer fingers were already down than sticks are held. Otherwise every
    // held stick still has its finger, wherever we last saw it (yusef 2026-12-04, Heist: when the lasers came on and
    // he tapped ROLL, a fast-moving left thumb was judged too far from its stale spot and the move stick let go).
    const before = e.touches.length - e.changedTouches.length;
    const held = [this.move, this.fire, this.ads].filter((st) => st.id !== null).length;
    if (before >= held) return;
    const near = (s: Stick) => { for (const t of Array.from(e.touches)) if (Math.hypot(t.clientX - s.x, t.clientY - s.y) < RECONCILE_PX) return true; return false; };
    if (this.move.id !== null && !near(this.move)) { this.move.id = null; this.moveEl.classList.remove('on'); }
    for (const [s, b] of [[this.fire, this.fireEl], [this.ads, this.adsEl]] as const) {
      if (s.id === null || near(s)) continue;
      s.id = null;
      b.classList.remove('down', 'hot');
      this.knob(b, 0, 0);
      if (b === this.adsEl) { this.el.classList.remove('ads-on'); this.rollLatched = false; }
    }
  }

  /** The move stick is held but no finger still on the screen is near it: let it go. */
  private dropLostMove(e: TouchEvent) {
    const s = this.move;
    if (s.id === null) return;
    // Only when a lift really went missing: fewer fingers are down than sticks are held (see reconcile).
    const held = [this.move, this.fire, this.ads].filter((st) => st.id !== null).length;
    if (e.touches.length >= held) return;
    for (const t of Array.from(e.touches)) if (Math.hypot(t.clientX - s.x, t.clientY - s.y) < RECONCILE_PX) return;
    s.id = null;
    this.moveEl.classList.remove('on');
  }

  /** Pointers that have lifted (pointerup/cancel) or started on a screen edge, so their stray moves never take the move stick. */
  private readonly lifted = new Set<number>();
  private touchSeq = 0;
  /** Undo for each plain button's own "held" state (ROLL, the menu button). */
  private readonly drops: (() => void)[] = [];
  private anyHeld() { return this.move.id !== null || this.fire.id !== null || this.ads.id !== null || this.rollHeld; }

  /** How many times farther than 1:1 a thumb move of `d` px at time `now` moves the laser (acceleration). */
  private accel(d: number, now: number) {
    const dt = Math.max(4, now - this.adsT);
    this.adsT = now;
    // Smoothed, so one jumpy event doesn't fling the laser; a pause lets the speed fall back.
    const v = (d / dt) * 1000;
    this.adsV = dt > 80 ? v : this.adsV * 0.5 + v * 0.5;
    return aimAccelMult(this.adsV, this.aimAccel);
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

  /** Let go of every stick and button without shooting (the controls were hidden or covered). */
  releaseAll() {
    for (const s of [this.move, this.fire, this.ads]) s.id = null;
    this.rollHeld = this.rollLatched = this.shotQueued = this.rollTap = this.keepTap = false;
    this.aimShotHold = 0;
    for (const drop of this.drops) drop();
    this.rollAt = -1e9;
    this.moveEl.classList.remove('on');
    for (const b of [this.fireEl, this.adsEl]) { b.classList.remove('down', 'hot'); this.knob(b, 0, 0); }
    this.el.classList.remove('ads-on');
  }

  /** A stick that appears where the thumb lands (move, on the left half). */
  private bindFloating(zone: HTMLElement, s: Stick, v: HTMLElement) {
    zone.addEventListener('pointerdown', (e) => {
      // There is one move stick: a second press on the left half means the first one's lift went missing
      // (or it is a fresh thumb anyway), so it always takes over.
      e.preventDefault();
      this.lifted.delete(e.pointerId); // (a browser may reuse ids)
      // A touch that lands right on the left or bottom edge is the phone's own swipe (iOS back swipe from the left
      // edge, the home bar at the bottom) or a gripping hand. The system takes that touch over and the page may
      // never hear it end, so the stick stayed pushed with no thumb on it (yusef 2026-12-19, iPhone: "randomly my
      // joystick will latch to the bottom left and keep me moving"; his screenshot had the ring in the corner,
      // knob pushed right). Those touches don't start the stick.
      if (e.pointerType !== 'mouse' && (e.clientX < EDGE_PX || e.clientY > window.innerHeight - EDGE_PX)) { this.lifted.add(e.pointerId); return; } // (and its moves never take the stick)
      try { zone.setPointerCapture?.(e.pointerId); } catch { /* already gone */ }
      s.id = e.pointerId; s.ox = s.x = e.clientX; s.oy = s.y = e.clientY;
      v.classList.add('on');
      this.placeFloating(s, v);
      this.pressed = true;
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== s.id) {
        // A thumb still down and dragging on the move side, but the stick has let go of it (yusef 2026-12-08,
        // iPhone: the pad vanished just after a ROLL tap while his left thumb kept steering, and it never came
        // back until he lifted). Something let go without a lift: a stray "all fingers up", a window blur, a
        // missed event. Only a finger that is really on the glass sends moves, so this one takes the stick back,
        // from the base it had (dragged along if the thumb is past the edge).
        if (s.id !== null || e.pointerType === 'mouse' || !(e.buttons & 1) || !this.el.classList.contains('on')) return;
        // Never a finger that already lifted: a late move for it would hold the stick with nothing left to let go.
        if (this.lifted.has(e.pointerId)) return;
        if (e.pointerId === this.fire.id || e.pointerId === this.ads.id || document.body.classList.contains('tut-carded')) return;
        s.id = e.pointerId;
        try { zone.setPointerCapture?.(e.pointerId); } catch { /* already gone */ }
        v.classList.add('on');
        this.pressed = true;
      }
      e.preventDefault();
      s.x = e.clientX; s.y = e.clientY;
      // A thumb that wanders far drags the stick's base along, so it never runs out of travel (F2 "Touch move
      // stick: Planted" keeps the base still instead; past the edge still reads as a full push).
      const dx = s.x - s.ox, dy = s.y - s.oy, d = Math.hypot(dx, dy);
      if (d > STICK_R * 1.4 && (s !== this.move || this.moveFollow())) { s.ox = s.x - (dx / d) * STICK_R * 1.4; s.oy = s.y - (dy / d) * STICK_R * 1.4; }
      this.placeFloating(s, v);
    });
    const up = (e: PointerEvent) => {
      if (e.type !== 'lostpointercapture') { this.lifted.add(e.pointerId); if (this.lifted.size > 64) this.lifted.delete(this.lifted.values().next().value!); }
      if (e.pointerId !== s.id) return;
      s.id = null;
      v.classList.remove('on');
    };
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
    zone.addEventListener('lostpointercapture', up);
  }

  /**
   * A button that turns into a stick under the thumb (HIPFIRE and ADS): the stick is centered where
   * the thumb lands. Lifting shoots: along the drag, or straight ahead for a plain tap. Dragging out and
   * back to the middle before lifting cancels.
   */
  private bindShooter(b: HTMLElement, s: Stick, laser: boolean) {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      // A press on a stick that is already "held" takes it over: two thumbs never share one button, so
      // the first one's lift went missing (see the constructor). The old press ends without a shot.
      try { b.setPointerCapture?.(e.pointerId); } catch { /* already gone */ }
      // The stick's center is where the thumb lands, not the button's middle: a tap anywhere on
      // the button is a plain tap (shoot ahead), never an aim toward wherever it happened to land.
      s.id = e.pointerId; s.ox = s.x = e.clientX; s.oy = s.y = e.clientY; s.moved = false;
      b.classList.add('down');
      if (laser) { this.el.classList.add('ads-on'); this.adsFresh = true; this.adsV = 0; this.adsT = performance.now(); }
      this.placeShooter(s, b);
      this.pressed = true;
    });
    b.addEventListener('pointermove', (e) => {
      if (e.pointerId !== s.id) return;
      e.preventDefault();
      if (laser) {
        const dx = e.clientX - s.x, dy = e.clientY - s.y, now = performance.now();
        const m = this.accel(Math.hypot(dx, dy), now);
        this.adsMove.x += dx * m; this.adsMove.y += dy * m;
      }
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
    // The capture went away without a lift (the browser took the touch for a gesture of its own): let go, no shot.
    b.addEventListener('lostpointercapture', (e) => up(e, true));
  }

  private bindButton(b: HTMLElement, on: (down: boolean) => void) {
    let id: number | null = null;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (id !== null) on(false); // (held by a press whose lift went missing: this one takes over)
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
    b.addEventListener('lostpointercapture', up);
    this.drops.push(() => { id = null; b.classList.remove('down'); });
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
      const d = stickMoveDir(playerPos, (m.x / m.mag) * scaled, (m.y / m.mag) * scaled);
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
    // AIM just went down: the laser starts on the hipfire crosshair (the current, maybe locked, aim;
    // F2 can start it somewhere in the hip spread instead).
    if (this.adsFresh && (adsDown || (this.shotQueued && this.shotAds))) { // (a quick tap can be up already)
      this.lastAim += this.aimStartOffset?.(playerPos) ?? 0;
      this.hasAimed = true;
      this.adsOn = true;
      this.adsMove = { x: 0, y: 0 };
      this.adsStart = this.lastAim;
    }
    this.adsFresh = false;
    if (!adsDown) this.adsOn = false;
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
    // AIM held: free aim. The thumb's movement moves the laser's aim point (trackpad style), so small
    // moves make small corrections and it never jumps onto the thumb's direction.
    if (adsDown && this.adsOn) {
      const k = this.aimGain * aimSens.value;

      // The total movement from the start, so the same thumb spot always gives the same aim.
      const nudged = this.nudgeAim?.(playerPos, this.adsStart, this.adsMove.x * k, this.adsMove.y * k) ?? null;
      if (nudged !== null) stickAim = nudged;
      active = this.ads; push = null;
    }
    if (stickAim !== null) { this.lastAim = stickAim; this.hasAimed = true; }
    this.push.update(push, performance.now());
    // Lock-on (lockOn.ts): hip fire is always locked onto someone; the HIPFIRE stick only nudges
    // the lock onto whoever it points closest to. The laser is always aimed by hand (also on the
    // tick an AIM lift fires it).
    const laser = adsDown || (this.shotQueued && this.shotAds) || this.aimShotHold > 0;
    const locked = lockHook.fn?.(playerPos, stickAim, laser, true) ?? null;
    if (locked !== null) { this.lastAim = locked; this.hasAimed = true; }
    // Once you've aimed, you keep facing that way (like a mouse cursor) instead of turning to where you walk.
    c.aimActive = this.hasAimed;
    c.ads = adsDown;
    let aim = this.lastAim;
    let shotRoll = false;
    const me = playerPos as Partial<PlayerState>;
    if (this.aimShotHold > 0 && !adsDown) {
      // Waiting on the laser for an AIM lift's shot (below): keep Aim held, aim where it was lifted.
      // Let go once the laser is ready (this tick fires it), or if a hit knocked Aim down.
      if (me.adsLock || (me.hp ?? 1) <= 0) this.aimShotHold = 0;
      else {
        c.aimActive = true; c.ads = true;
        this.aimShotHold = laserReady(me) ? 0 : this.aimShotHold - 1;
      }
    } else if (adsDown) this.aimShotHold = 0;
    if (this.shotQueued) {
      // A shooting stick came up: one shot along the last aim (aimed if it was ADS).
      this.shotQueued = false;
      // Shot while holding ADS: the laser is knocked down until ADS is let go, and that lift doesn't shoot.
      if (this.shotAds && me.adsLock) return this.finish(c, aim, inWindow);
      c.aimActive = true; c.fire = true; c.ads = this.shotAds; shotRoll = this.shotRoll;
      // AIM lifted before the laser was ready: the sim holds the click until it is (like a mouse click
      // with Aim held), so keep Aim "held" until then instead of letting it fall to a hip shot.
      // Not for the Rail Gun kneel or the grenade, which never settle.
      if (this.shotAds && !this.shotRoll && !laserReady(me) && !(me.railshotShots! > 0) && !(me.fpsrailShots! > 0) && !(me.grenadeShots! > 0) && !(me.rocketShots! > 0)) this.aimShotHold = AIM_SHOT_HOLD_MAX;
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
