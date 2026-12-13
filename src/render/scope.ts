import { controlLabel } from '../input/controlLabels';
/**
 * FPS Railgun (practice test, 2026-11-30): the sniper scope drawn over the first person view,
 * and the phone controls that replace the normal touch layout while you're scoped.
 *
 * The scope doesn't black out the screen around the lens like an old shooter's: outside the
 * ring the world is only dimmed a little, so you can still see what's around you.
 */

export interface ScopeView {
  on: boolean;
  /** Something the beam would hit is under the crosshair: its distance in meters (through walls). */
  target: number | null;
  /** Distance to the first wall along the crosshair, meters. */
  wall: number;
  scheme: 'kbm' | 'pad' | 'touch';
  /** The shot is out: the view lingers a moment to show the beam (no longer protected). */
  fired?: boolean;
}

export class ScopeHud {
  readonly el: HTMLElement;
  private range: HTMLElement;
  private hint: HTMLElement;
  private wasOn = false;
  private key = '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'scope';
    this.el.innerHTML = `
      <div class="scope-flash"></div>
      <div class="scope-guard"></div>
      <div class="scope-lens">
        <i class="h l"></i><i class="h r"></i><i class="v t"></i><i class="v b"></i>
        <div class="mils h">${'<b></b>'.repeat(8)}</div><div class="mils v">${'<b></b>'.repeat(8)}</div>
        <span class="dot"></span>
      </div>
      <div class="scope-tag">INVULNERABLE · SCOPED</div>
      <div class="scope-range"></div>
      <div class="scope-hint"></div>`;
    parent.appendChild(this.el);
    this.range = this.el.querySelector('.scope-range')!;
    this.hint = this.el.querySelector('.scope-hint')!;
  }

  update(v: ScopeView) {
    if (v.on !== this.wasOn) {
      this.wasOn = v.on;
      this.el.classList.toggle('on', v.on);
      // A quick flash on the way in (and out) sells the swap between views.
      const f = this.el.querySelector('.scope-flash') as HTMLElement;
      f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
      document.body.classList.toggle('scoped', v.on);
    }
    if (!v.on) return;
    this.el.classList.toggle('fired', !!v.fired);
    this.el.classList.toggle('locked', v.target !== null);
    const text = v.target !== null ? `TARGET ${v.target.toFixed(1)} m` : `${v.wall.toFixed(1)} m`;
    if (this.range.textContent !== text) this.range.textContent = text;
    const hint = v.scheme === 'touch' ? '' : `${controlLabel('shoot', v.scheme)} to fire · let go of ${controlLabel('aim', v.scheme)} to cancel`;
    if (hint !== this.key) { this.key = hint; this.hint.textContent = hint; }
  }
}

const STICK_R = 60;

interface Pad { id: number | null; ox: number; oy: number; x: number }

/**
 * Phone controls while scoped: one look stick that appears wherever your thumb lands (either side
 * of the screen), SHOOT, and an X that backs out of the scope. Only the horizontal push matters:
 * shots are flat.
 */
export class FpsTouch {
  readonly el: HTMLElement;
  private sticks: Pad[] = [{ id: null, ox: 0, oy: 0, x: 0 }];
  private knobs: HTMLElement[] = [];
  private shootQueued = false;
  /** X was tapped: leave the scope (stays set until reset). */
  cancelled = false;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'fps-touch';
    this.el.innerHTML = `
      <div class="fzone"><div class="fstick"><i></i></div><span>DRAG ANYWHERE TO AIM</span></div>
      <button class="fbtn shoot" aria-label="Shoot">SHOOT</button>
      <button class="fbtn cancel" aria-label="Leave the scope">✕</button>`;
    parent.appendChild(this.el);
    this.el.querySelectorAll('.fzone').forEach((z, i) => this.bindStick(z as HTMLElement, i));
    const shoot = this.el.querySelector('.fbtn.shoot') as HTMLElement;
    const cancel = this.el.querySelector('.fbtn.cancel') as HTMLElement;
    shoot.addEventListener('pointerdown', (e) => { e.preventDefault(); this.shootQueued = true; shoot.classList.add('down'); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) shoot.addEventListener(ev, () => shoot.classList.remove('down'));
    cancel.addEventListener('pointerdown', (e) => { e.preventDefault(); this.cancelled = true; });
    for (const ev of ['touchstart', 'touchmove', 'touchend'] as const) this.el.addEventListener(ev, (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private bindStick(zone: HTMLElement, i: number) {
    const s = this.sticks[i];
    const vis = zone.querySelector('.fstick') as HTMLElement;
    const knob = vis.querySelector('i') as HTMLElement;
    this.knobs[i] = knob;
    zone.addEventListener('pointerdown', (e) => {
      // A new press always takes the stick over: if one is still "held", its lift went missing (iOS can lose it).
      e.preventDefault();
      s.id = e.pointerId; s.ox = e.clientX; s.oy = e.clientY; s.x = 0;
      const r = zone.getBoundingClientRect();
      vis.style.left = `${e.clientX - r.left}px`; vis.style.top = `${e.clientY - r.top}px`;
      vis.classList.add('on');
      zone.setPointerCapture?.(e.pointerId);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== s.id) return;
      const dx = e.clientX - s.ox, dy = e.clientY - s.oy;
      const m = Math.hypot(dx, dy), k = m > STICK_R ? STICK_R / m : 1;
      s.x = (dx * k) / STICK_R;
      knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== s.id) return;
      s.id = null; s.x = 0;
      vis.classList.remove('on');
      knob.style.transform = '';
    };
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
    zone.addEventListener('lostpointercapture', up);
    // Leaving the page (app switcher, lock screen) lets go, so the view doesn't keep turning on return.
    const drop = () => { s.id = null; s.x = 0; vis.classList.remove('on'); knob.style.transform = ''; };
    window.addEventListener('blur', drop);
    document.addEventListener('visibilitychange', () => { if (document.hidden) drop(); });
  }

  /** -1..1 horizontal push of the look stick. */
  stick() { return this.sticks[0].id === null ? 0 : this.sticks[0].x; }

  /** A SHOOT tap since the last call. */
  takeShot() { const s = this.shootQueued; this.shootQueued = false; return s; }

  set visible(on: boolean) {
    if (this.el.classList.contains('on') === on) return;
    this.el.classList.toggle('on', on);
    this.reset();
  }

  reset() {
    this.shootQueued = false; this.cancelled = false;
    for (const s of this.sticks) { s.id = null; s.x = 0; }
    this.el.querySelectorAll('.fstick').forEach((v) => v.classList.remove('on'));
    for (const k of this.knobs) k.style.transform = '';
  }
}
