import { emptyCommand, type Command } from '../sim/types';
import { screenToWorldDir, type InputDevice } from './devices';

/**
 * Phone and tablet controls (landscape), as a third input device beside mouse
 * and controller. Twin sticks that appear where your thumbs land:
 *
 * - Left half: move. Pushed to the edge, you sprint.
 * - Right half: aim. Dragging points the hip-fire cone (or, with ADS on, the laser)
 *   where you drag; lifting your thumb fires. Slide back to the middle before
 *   lifting to cancel. The aim stays where you left it, as a mouse cursor would.
 * - ADS: a toggle. On, the cone becomes the laser (slow walk, exact shot).
 * - FIRE: shoots where you're aiming. ROLL: roll. Tap ROLL, then put your thumb on
 *   the aim stick (or have ADS on) as the roll ends: you kneel and charge the
 *   empowered shot (the touch version of "roll, keep holding, ADS").
 */

const STICK_R = 64; // px from the stick's center to its edge
const MOVE_DEAD = 0.18;
const AIM_DEAD = 0.28; // a little drag before it aims, so a tap doesn't turn you
const SPRINT_AT = 0.92;
const ROLL_LATCH_MS = 900; // after tapping ROLL, putting a thumb on the aim stick within this keeps the roll "held"

interface Stick { id: number | null; ox: number; oy: number; x: number; y: number }

/** A phone or tablet (a touch screen as the main pointer). `?touch` forces it on for testing. */
export const isTouchDevice = () =>
  typeof window !== 'undefined' && (new URLSearchParams(location.search).has('touch') ||
    ((navigator.maxTouchPoints > 0 || 'ontouchstart' in window) && matchMedia('(pointer: coarse)').matches));

export class TouchControls implements InputDevice {
  readonly id = 'touch';
  readonly label = 'Touch';
  readonly el: HTMLElement;
  /** Optional aim help while aiming, set by the game (it knows where the other players are). */
  assist: ((pos: { x: number; z: number }, aim: number) => number) | null = null;
  /**
   * Turns a screen direction (from the stick) into an aim angle, set by the game. The camera is
   * tilted, so this goes through the real projection: the laser follows the thumb on screen.
   */
  aimFromScreen: ((pos: { x: number; z: number }, sx: number, sy: number) => number | null) | null = null;
  onMenu: () => void = () => {};

  private move: Stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
  private aimStick: Stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
  private moveEl: HTMLElement;
  private aimEl: HTMLElement;
  private fireHeld = false;
  private fireTap = false;
  private rollHeld = false;
  private rollTap = false;
  private rollAt = -1e9;
  private rollLatched = false; // aim thumb down (or ADS on) soon after a roll tap: keep "holding" roll while it lasts
  private adsOn = false; // the ADS toggle
  private hasAimed = false; // the aim stick has been used: keep facing that way instead of the move direction
  private shotQueued = false; // the aim thumb lifted while aiming: fire on the next tick, still aimed
  private shotRoll = false; // ...and still kneeling, if it was
  private shotAds = false; // ...and with the laser, if it was up
  private startTap = false;
  private pressed = false;
  private lastAim = 0;
  private aiming = false;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'touch';
    this.el.innerHTML = `
      <div class="tzone left"></div><div class="tzone right"></div>
      <div class="tstick move"><i></i></div><div class="tstick aim"><i></i></div>
      <button class="tbtn ads" aria-label="Aim down sights" aria-pressed="false">ADS</button>
      <button class="tbtn roll" aria-label="Roll">ROLL</button>
      <button class="tbtn fire" aria-label="Fire">FIRE</button>
      <button class="tbtn menu" aria-label="Menu"><span></span><span></span></button>`;
    parent.appendChild(this.el);
    this.moveEl = this.el.querySelector('.tstick.move')!;
    this.aimEl = this.el.querySelector('.tstick.aim')!;
    this.bindStick(this.el.querySelector('.tzone.left')!, this.move, () => {});
    this.bindStick(this.el.querySelector('.tzone.right')!, this.aimStick, (down) => {
      if (down) return;
      // Lifting the thumb while aiming fires (on the next tick, same aim, still kneeling).
      if (this.aiming) { this.shotQueued = true; this.shotRoll = this.rollLatched || this.rollWindow(); this.shotAds = this.adsOn || this.rollLatched; }
      if (!this.adsOn) this.rollLatched = false;
    });
    this.bindButton(this.el.querySelector('.tbtn.fire')!, (down) => { this.fireHeld = down; if (down) this.fireTap = true; });
    this.bindButton(this.el.querySelector('.tbtn.roll')!, (down) => {
      this.rollHeld = down;
      if (down) { this.rollTap = true; this.rollAt = performance.now(); }
    });
    this.adsEl = this.el.querySelector('.tbtn.ads')!;
    this.bindButton(this.adsEl, (down) => { if (down) this.setAds(!this.adsOn); });
    this.bindButton(this.el.querySelector('.tbtn.menu')!, (down) => { if (down) this.onMenu(); });
    // Touches never turn into mouse clicks, page scrolls, zooms (double tap, pinch) or text selection
    // (long press). Cancelling the touch events does that on iOS and Firefox; pointer events still arrive.
    for (const ev of ['touchstart', 'touchmove', 'touchend'] as const) this.el.addEventListener(ev, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private adsEl: HTMLElement;

  private setAds(on: boolean) {
    this.adsOn = on;
    this.adsEl.classList.toggle('on', on);
    this.adsEl.setAttribute('aria-pressed', String(on));
    this.el.classList.toggle('ads-on', on); // the aim stick turns laser red
    if (!on && this.aimStick.id === null) this.rollLatched = false; // ADS off stands you up from a kneel
  }

  private rollWindow() { return performance.now() - this.rollAt < ROLL_LATCH_MS; }

  /** Show the controls (during a match on a touch screen) or hide them. */
  set visible(on: boolean) {
    if (this.el.classList.contains('on') === on) return;
    this.el.classList.toggle('on', on);
    if (!on) this.releaseAll();
  }

  /** The results card was tapped: the touch version of pressing Start. */
  tapStart() { this.startTap = true; this.pressed = true; }

  private releaseAll() {
    this.move.id = this.aimStick.id = null;
    this.fireHeld = this.rollHeld = this.rollLatched = this.shotQueued = false;
    this.rollAt = -1e9;
    this.aiming = false;
    this.setAds(false);
    this.moveEl.classList.remove('on');
    this.aimEl.classList.remove('on');
  }

  private bindStick(zone: HTMLElement, s: Stick, onDown: (down: boolean) => void) {
    const view = s === this.move ? () => this.moveEl : () => this.aimEl;
    zone.addEventListener('pointerdown', (e) => {
      if (s.id !== null) return;
      e.preventDefault();
      try { zone.setPointerCapture?.(e.pointerId); } catch { /* already gone */ }
      s.id = e.pointerId; s.ox = s.x = e.clientX; s.oy = s.y = e.clientY;
      const v = view();
      v.style.left = `${s.ox}px`; v.style.top = `${s.oy}px`;
      v.classList.add('on');
      this.place(s);
      this.pressed = true;
      onDown(true);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== s.id) return;
      e.preventDefault();
      s.x = e.clientX; s.y = e.clientY;
      // A thumb that wanders far drags the stick's base along, so it never runs out of travel.
      const dx = s.x - s.ox, dy = s.y - s.oy, d = Math.hypot(dx, dy);
      if (s === this.move && d > STICK_R * 1.4) { s.ox = s.x - (dx / d) * STICK_R * 1.4; s.oy = s.y - (dy / d) * STICK_R * 1.4; }
      this.place(s);
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== s.id) return;
      s.id = null;
      view().classList.remove('on');
      onDown(false);
    };
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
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

  private place(s: Stick) {
    const v = s === this.move ? this.moveEl : this.aimEl;
    const r = this.read(s);
    v.style.left = `${s.ox}px`; v.style.top = `${s.oy}px`;
    (v.firstElementChild as HTMLElement).style.transform = `translate(${r.x * STICK_R}px, ${-r.y * STICK_R}px)`;
    v.classList.toggle('hot', s === this.aimStick ? r.mag > AIM_DEAD : r.mag > SPRINT_AT);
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
    // Roll counts as held for a moment after a tap, and for as long after that as the aim thumb
    // (or the ADS toggle) that was on in that moment stays on. It stays held without a gap, so it never rolls twice.
    // Getting shot knocks the laser down (the sim locks ADS until it's let go): show the toggle off too.
    if (this.adsOn && (playerPos as { adsLock?: boolean }).adsLock) this.setAds(false);
    const inWindow = this.rollWindow();
    if (inWindow && (this.aimStick.id !== null || this.adsOn)) this.rollLatched = true;
    // ADS: the toggle, or a thumb on the aim side right after ROLL (so the kneel is never missed).
    const ads = this.adsOn || (this.rollLatched && this.aimStick.id !== null);
    const a = this.read(this.aimStick);
    const wasAiming = this.aiming;
    this.aiming = a.mag > AIM_DEAD;
    if (this.aiming) {
      const fromScreen = this.aimFromScreen?.(playerPos, a.x, a.y) ?? null;
      if (fromScreen !== null) this.lastAim = fromScreen;
      else { const d = screenToWorldDir(a.x, a.y); this.lastAim = Math.atan2(d.z, d.x); }
      // Aim help only for the laser: a hip shot spreads anyway.
      if (ads && this.assist) this.lastAim = this.assist(playerPos, this.lastAim);
      this.hasAimed = true;
    }
    // Once you've aimed, you keep facing that way (like a mouse cursor) instead of turning to where you walk.
    c.aimActive = this.hasAimed;
    c.ads = ads;
    let shotRoll = false;
    if (this.shotQueued) {
      // The thumb came up while aiming: one shot along the last aim (aimed if ADS was on).
      this.shotQueued = false;
      if (wasAiming) { c.aimActive = true; c.fire = true; shotRoll = this.shotRoll; c.ads = this.shotAds; }
    }
    c.aim = this.lastAim;
    if (this.fireHeld || this.fireTap) c.fire = true;
    c.roll = this.rollHeld || this.rollTap || inWindow || this.rollLatched || shotRoll;
    // A shot from the kneel stands you back up (ADS stays on); roll again to kneel again.
    if (c.fire && this.rollLatched && !inWindow) this.rollLatched = false;
    return c;
  }

  anyPressed() { return this.pressed; }
  startPressed() { return this.startTap; }

  endTick() {
    this.fireTap = this.rollTap = this.startTap = this.pressed = false;
  }
}
