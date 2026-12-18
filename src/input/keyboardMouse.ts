import { emptyCommand, type Command } from '../sim/types';
import { aimThrough } from '../sim/sim';
import { screenToWorldDir, type InputDevice, type ScreenToWorld } from './devices';
import { aimSens } from './sensitivity';

export class KeyboardMouse implements InputDevice {
  readonly id = 'kbm';
  readonly label = 'Keyboard + mouse';
  /** When true, clicking the game captures the mouse (pointer lock). Set by main while a match runs. */
  lockEnabled = false;
  private keys = new Set<string>();
  private buttons = new Set<number>();
  // Presses since the last tick, so a click or tap shorter than one tick (16 ms) still registers.
  private tappedKeys = new Set<string>();
  private tappedButtons = new Set<number>();
  private pressedThisTick = false;
  private startThisTick = false;
  private mouseX = 0;
  private mouseY = 0;
  private hasMouse = false;
  private lastAim = 0;
  private refocused = false; // the window lost focus since the last click
  /**
   * Holding the Grenade Launcher (set by main each tick): aim through the spot on the floor under
   * the cursor instead of the spot at rifle height, so the landing marker sits right under it.
   */
  aimAtFloor = false;
  /** Maps a screen position to the floor (y = 0), provided by the renderer. */
  screenToFloor: ((x: number, y: number) => { x: number; z: number } | null) | null = null;

  constructor(private target: HTMLElement, private screenToWorld: ScreenToWorld) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      // Typing in a text box (your name, the tuning panel) is not game input.
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.code === 'Backquote') { document.exitPointerLock?.(); return; } // dev panel toggle needs the cursor
      if (['Space', 'ShiftLeft', 'ShiftRight'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      this.tappedKeys.add(e.code);
      this.pressedThisTick = true;
      if (e.code === 'Enter') this.startThisTick = true;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.buttons.clear(); this.refocused = true; });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.keys.clear(); this.buttons.clear(); } });
    target.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (this.lockEnabled && !this.locked) {
        this.requestLock();
        // The click that re-captures the mouse after alt-tabbing back doesn't shoot or aim.
        if (this.refocused) { this.refocused = false; return; }
      }
      this.refocused = false;
      this.buttons.add(e.button);
      this.syncButtons(e.buttons);
      this.tappedButtons.add(e.button);
      this.pressedThisTick = true;
    });
    window.addEventListener('mouseup', (e) => {
      this.buttons.delete(e.button);
      this.syncButtons(e.buttons);
      if (e.button === 2) e.preventDefault();
    });
    // Block the browser menu everywhere, not just on the canvas: overlays sit on
    // top of it, and Firefox fires contextmenu wherever the button comes up.
    window.addEventListener('contextmenu', (e) => e.preventDefault(), { capture: true });
    window.addEventListener('mousemove', (e) => {
      // A release can be missed (let go outside the window, over a menu, during a focus change):
      // the event's button mask is the truth, so a button that's up is never stuck down.
      this.syncButtons(e.buttons);
      // The 3-2-1 (main.ts countdownFrozen): the cursor stays where the game put it.
      if (this.frozen && this.hasMouse) return;
      if (this.locked) {
        // Pointer lock hides the OS cursor; move a virtual one, kept on screen.
        this.mouseX = Math.min(window.innerWidth, Math.max(0, this.mouseX + e.movementX * aimSens.value));
        this.mouseY = Math.min(window.innerHeight, Math.max(0, this.mouseY + e.movementY * aimSens.value));
      } else {
        this.mouseX = e.clientX; this.mouseY = e.clientY;
      }
      this.hasMouse = true;
    });
  }

  /** Drop any button the browser says is no longer held (MouseEvent.buttons: 1 left, 2 right). */
  private syncButtons(mask: number) {
    if (!(mask & 1)) this.buttons.delete(0);
    if (!(mask & 2)) this.buttons.delete(2);
  }

  /** Set by main.ts during the 3-2-1: mouse movement doesn't move the cursor. */
  frozen = false;

  get locked() { return document.pointerLockElement === this.target; }

  /** Where the mouse is on screen (virtual while pointer-locked), or null before it has moved. */
  get cursor() { return this.hasMouse ? { x: this.mouseX, y: this.mouseY } : null; }

  /** Move the (virtual) cursor, e.g. to where the FPS Railgun scope left you aiming. */
  setCursor(x: number, y: number) { this.mouseX = x; this.mouseY = y; this.hasMouse = true; }

  /** Capture the mouse again (the Esc menu's Resume button). */
  capture() { if (this.lockEnabled && !this.locked) this.requestLock(); }

  private requestLock() {
    try {
      const r = this.target.requestPointerLock?.() as unknown;
      if (r instanceof Promise) r.catch(() => {});
    } catch { /* not allowed here; the window-wide contextmenu block still applies */ }
  }


  poll(playerPos: { x: number; z: number }): Command {
    const c = emptyCommand();
    const k = (code: string) => this.keys.has(code);
    // Arrow keys move too (a handheld's controls in "desktop" mode send them from the D-pad).
    const sx = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
    const sy = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
    const len = Math.hypot(sx, sy) || 1;
    const d = screenToWorldDir(sx / len, sy / len);
    c.moveX = d.x; c.moveZ = d.z;
    c.sprint = k('ShiftLeft') || k('ShiftRight');
    c.roll = k('Space') || this.tappedKeys.has('Space');
    c.reload = k('KeyR'); // reload the magazine early (2026-12-18)
    c.fire = this.buttons.has(0) || this.tappedButtons.has(0);
    c.ads = this.buttons.has(2) || this.tappedButtons.has(2);
    if (this.hasMouse) {
      const p = (this.aimAtFloor && this.screenToFloor?.(this.mouseX, this.mouseY)) || this.screenToWorld(this.mouseX, this.mouseY, playerPos);
      if (p) {
        const dx = p.x - playerPos.x, dz = p.z - playerPos.z;
        // Aim so the shot line (which runs along the rifle, right of center) goes through the cursor.
        if (dx * dx + dz * dz > 0.01) this.lastAim = aimThrough(playerPos.x, playerPos.z, p.x, p.z);
      }
    }
    c.aim = this.lastAim;
    c.aimActive = this.hasMouse;
    return c;
  }

  anyPressed() { return this.pressedThisTick; }
  startPressed() { return this.startThisTick; }
  endTick() { this.pressedThisTick = false; this.startThisTick = false; this.tappedKeys.clear(); this.tappedButtons.clear(); }
}
