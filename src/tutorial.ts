import type { Command, PlayerState, SimEvent } from './sim/types';
import type { ControlScheme } from './render/hud';

/**
 * The first-time tutorial (yusef 2026-12-03: "extremely short"). It runs on the Firing Range:
 * five prompts at the top of the screen, each done the moment you do it (move, sprint, roll,
 * aim, shoot the dummy), then "You're ready". Skippable at any time. The prompt shows the
 * control for whatever you're playing with right now: mouse and keyboard, a controller or touch.
 */

const SEEN_KEY = 'snipefight:tutorial';

/** Done or skipped once in this browser. Someone who had already played before the tutorial existed counts too. */
export function tutorialSeen(): boolean {
  try { return !!localStorage.getItem(SEEN_KEY); } catch { return true; } // no storage: never force it
}
export function markTutorialSeen(how: 'done' | 'skipped') {
  try { localStorage.setItem(SEEN_KEY, how); } catch { /* not saved */ }
}

interface Step {
  id: 'move' | 'sprint' | 'roll' | 'aim' | 'shoot';
  title: string;
  /** What to press, per control scheme. */
  how: Record<ControlScheme, string>;
  /** Seconds of doing it that count as done (0: one event is enough). */
  hold: number;
}

const STEPS: Step[] = [
  { id: 'move', title: 'Move', how: { kbm: 'WASD', pad: 'Left stick', touch: 'Left thumb' }, hold: 0.7 },
  { id: 'sprint', title: 'Sprint', how: { kbm: 'Hold Shift', pad: 'Hold LB', touch: 'Left thumb to the edge' }, hold: 0.6 },
  { id: 'roll', title: 'Roll', how: { kbm: 'Space', pad: 'A', touch: 'ROLL' }, hold: 0 },
  { id: 'aim', title: 'Aim', how: { kbm: 'Hold right click', pad: 'Hold LT, right stick', touch: 'Hold AIM and drag' }, hold: 0.4 },
  { id: 'shoot', title: 'Shoot the dummy', how: { kbm: 'Left click', pad: 'RT', touch: 'Lift AIM, or tap SHOOT' }, hold: 0 },
];
const DONE_SECONDS = 1.6;

export class Tutorial {
  private step = 0;
  private held = 0;
  /** Seconds left on "You're ready" once every step is done. */
  private ending = -1;
  private readonly el: HTMLDivElement;
  private key = '';
  private finished = false;

  /** `onEnd` runs once: `done` true after the last step, false when skipped. */
  constructor(private readonly onEnd: (done: boolean, step: string) => void) {
    this.el = document.createElement('div');
    this.el.className = 'tutorial';
    this.el.setAttribute('role', 'status');
    this.el.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-skip]')) this.skip(); });
    document.body.append(this.el);
  }

  get stepId() { return STEPS[this.step]?.id ?? 'ready'; }

  /** One sim tick of you (slot 0) playing: advance when the current step is done. */
  tick(me: PlayerState, cmd: Command, events: SimEvent[], dt: number) {
    if (this.finished) return;
    if (this.ending >= 0) {
      this.ending -= dt;
      if (this.ending < 0) this.end(true);
      return;
    }
    const s = STEPS[this.step];
    let doing = false;
    let did = false;
    if (s.id === 'move') doing = Math.hypot(cmd.moveX, cmd.moveZ) > 0.3 && me.stunTicks <= 0;
    else if (s.id === 'sprint') doing = me.stance === 'sprint';
    else if (s.id === 'roll') did = events.some((e) => e.type === 'roll' && e.player === me.id);
    else if (s.id === 'aim') doing = me.ads;
    else if (s.id === 'shoot') did = events.some((e) => (e.type === 'hit' && e.by === me.id) || (e.type === 'targetHit' && e.player === me.id) || (e.type === 'eliminated' && e.by === me.id && e.player !== me.id));
    if (doing) this.held += dt;
    if (did || (s.hold > 0 && this.held >= s.hold)) {
      this.step++;
      this.held = 0;
      if (this.step >= STEPS.length) this.ending = DONE_SECONDS;
    }
  }

  /** Each frame: draw the prompt for the current step and scheme. Hidden while a menu covers the game. */
  render(scheme: ControlScheme, hidden: boolean) {
    if (this.finished) return;
    this.el.classList.toggle('hide', hidden);
    const s = STEPS[this.step];
    const fill = s && s.hold > 0 ? Math.min(1, this.held / s.hold) : 0;
    this.el.style.setProperty('--fill', fill.toFixed(3));
    const key = `${this.step}|${scheme}`;
    if (key === this.key) return;
    this.key = key;
    const dots = STEPS.map((_, i) => `<i data-state="${i < this.step ? 'done' : i === this.step ? 'now' : 'next'}"></i>`).join('');
    const skip = `<button class="tut-skip" data-skip>Skip${scheme === 'kbm' ? ' <kbd>Enter</kbd>' : ''}</button>`;
    this.el.innerHTML = s
      ? `<div class="tut-card"><div class="tut-top"><span class="tut-eyebrow">Tutorial</span><span class="tut-dots">${dots}</span>${skip}</div>
          <div class="tut-main"><b>${s.title}</b><kbd>${s.how[scheme]}</kbd></div><div class="tut-bar"></div></div>`
      : `<div class="tut-card ready"><div class="tut-top"><span class="tut-eyebrow">Tutorial</span><span class="tut-dots">${dots}</span></div>
          <div class="tut-main"><b>You're ready</b></div></div>`;
    this.el.querySelector('.tut-card')?.classList.add('pop');
  }

  skip() { if (!this.finished) this.end(false); }

  private end(done: boolean) {
    this.finished = true;
    this.el.remove();
    this.onEnd(done, this.stepId);
  }

  /** Remove without calling back (you left the Firing Range another way). */
  destroy() { this.finished = true; this.el.remove(); }
}
