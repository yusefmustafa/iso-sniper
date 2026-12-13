import { settings } from '../settings';
import { escapeHtml } from '../net/names';

/**
 * "KILLED <name>" at the top of the screen, for the player who got the kill only (yusef 2026-12-13: "Killfeedback is
 * actually necessary... something on the top screen like KILLED <player> banner announcment" + "or maybe a reticle
 * animation of sort with the players name that you killed... Show me at least 4 variants"). F2 'Kill banner'.
 *
 * One bold line per kill (no grey sub line), red/black/white with the victim's name in their colour, Jersey 10.
 * Nothing flashes white and nothing fades: it comes and goes by slams, wipes and hard blinks. It sits under the
 * score bar (and under the Experiment's health bar while that is up), never over them. Several kills close together
 * stack, newest on top, up to 3; a shot that kills two at once makes one line ("KILLED ANA + BO").
 */
export type KillBannerLook = 'off' | 'reticle' | 'slab' | 'stamp' | 'tape' | 'bracket';

const HOLD_MS = 1900; // how long a line stays up before it leaves
const OUT_MS = 380; // its exit animation
const MERGE_MS = 150; // kills this close together are one shot: one line
const MAX_ROWS = 3;

interface Row { el: HTMLElement; born: number; victims: number[]; names: string[]; colors: string[]; timer: number; }

// The reticle: the logo's red sight (ring, four ticks, a centre dot), drawn as separate parts so each can animate.
const RETICLE = `<svg class="kb-ret" viewBox="-20 -20 40 40" aria-hidden="true">
  <circle class="kb-ring" r="13" pathLength="100"/>
  <g class="kb-ticks"><path d="M0 -19V-8"/><path d="M0 19V8"/><path d="M-19 0H-8"/><path d="M19 0H8"/></g>
  <circle class="kb-dot" r="2.6"/></svg>`;

export class KillBanner {
  private wrap: HTMLElement;
  private rows: Row[] = [];

  constructor(parent: HTMLElement) {
    this.wrap = document.createElement('div');
    this.wrap.className = 'kb-wrap';
    parent.appendChild(this.wrap);
  }

  /** You killed `victim` (a seat), shown as `name` in `color` (#rrggbb). */
  killed(victim: number, name: string, color: string, look: KillBannerLook = settings.killBanner) {
    if (look === 'off') return;
    const now = performance.now();
    if (this.rows.some((r) => r.victims.includes(victim) && now - r.born < 400)) return; // the same kill reported twice (hit + eliminated)
    this.place();
    const last = this.rows[0];
    const clean = name.replace(/\s*\(bot\)$/i, '').toUpperCase();
    if (last && now - last.born < MERGE_MS && last.el.dataset.look === look) { // one shot, two kills: one line
      last.victims.push(victim); last.names.push(clean); last.colors.push(color);
      last.el.querySelector('.kb-names')!.innerHTML = namesHtml(last.names, last.colors);
      return;
    }
    const el = document.createElement('div');
    el.className = `kb kb-${look}`;
    el.dataset.look = look;
    el.innerHTML = rowHtml(look, [clean], [color]);
    this.wrap.prepend(el);
    const row: Row = { el, born: now, victims: [victim], names: [clean], colors: [color], timer: 0 };
    row.timer = window.setTimeout(() => this.leave(row), HOLD_MS);
    this.rows.unshift(row);
    while (this.rows.length > MAX_ROWS) this.drop(this.rows[this.rows.length - 1]);
    // An older line steps down a row as the new one lands on top (a short slide, so nothing jumps).
    for (const r of this.rows.slice(1)) { r.el.classList.remove('kb-step'); void r.el.offsetWidth; r.el.classList.add('kb-step'); }
  }

  /** Off the screen at once (a new match, back to the menu). */
  clear() { for (const r of [...this.rows]) this.drop(r); }

  private leave(row: Row) {
    row.el.classList.add('kb-out');
    row.timer = window.setTimeout(() => this.drop(row), OUT_MS);
  }

  private drop(row: Row) {
    clearTimeout(row.timer);
    row.el.remove();
    this.rows = this.rows.filter((r) => r !== row);
  }

  /** Just under the score bar, and under the boss health bar while it is showing. */
  private place() {
    const hud = this.wrap.parentElement;
    if (!hud) return;
    let bottom = 8;
    for (const sel of ['.score', '.boss-bar.on']) {
      const el = hud.querySelector<HTMLElement>(sel);
      if (!el || getComputedStyle(el).display === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0) bottom = Math.max(bottom, r.bottom);
    }
    this.wrap.style.top = `${Math.round(bottom + 10)}px`;
  }
}

function namesHtml(names: string[], colors: string[]): string {
  return names.map((n, i) => `<span class="kb-name" style="--c:${colors[i]}">${escapeHtml(n)}</span>`).join('<span class="kb-plus"> + </span>');
}

function rowHtml(look: KillBannerLook, names: string[], colors: string[]): string {
  const who = `<span class="kb-names">${namesHtml(names, colors)}</span>`;
  switch (look) {
    case 'reticle': return `<span class="kb-sight">${RETICLE}</span><span class="kb-text"><span class="kb-word">KILLED</span> ${who}</span>`;
    case 'slab': return `<span class="kb-word">KILLED</span><span class="kb-text">${who}</span>`;
    case 'tape': return `<span class="kb-text"><span class="kb-word">KILLED</span> ${who}</span>`;
    case 'bracket': return `<span class="kb-br kb-br-l"></span><span class="kb-text"><span class="kb-word">KILLED</span> ${who}</span><span class="kb-br kb-br-r"></span>`;
    default: return `<span class="kb-text"><span class="kb-word">KILLED</span> ${who}</span>`; // stamp
  }
}
