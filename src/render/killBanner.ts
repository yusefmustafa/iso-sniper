import { settings } from '../settings';
import { escapeHtml } from '../net/names';

/**
 * "KILLED <name>" at the top of the screen, for the player who got the kill only (yusef 2026-12-13: "Killfeedback is
 * actually necessary... something on the top screen like KILLED <player> banner announcment" + "or maybe a reticle
 * animation of sort with the players name that you killed... Show me at least 4 variants"). F2 'Kill banner'.
 *
 * One bold line per kill (no grey sub line), red/black/white with the victim's name in their colour, Jersey 10.
 * Nothing flashes white. Stamp (default) leaves by rising and fading (yusef: "without blinking. Fade it out or move it out"). It sits under the
 * score bar (and under the Experiment's health bar while that is up), never over them. Always ONE line in one place
 * (yusef 2026-12-13: "Don't over clutter the screen... Just keep it in one place"): kills close together wait their
 * turn and play one after another, each cut to 0.9 s while others wait; a shot that kills two makes one line ("KILLED ANA + BO").
 */
export type KillBannerLook = 'off' | 'reticle' | 'slab' | 'stamp' | 'tape' | 'bracket' | 'callout' | 'mark';

const HOLD_MS = 1900; // how long a line stays up when nothing is waiting behind it
const MIN_MS = 900; // with kills waiting, each still gets this long before the next takes its place
const OUT_MS = 380; // its exit animation
const MERGE_MS = 150; // kills this close together are one shot: one line
const MAX_WAITING = 5; // a longer backlog drops its oldest waiting kills

interface Kill { born: number; look: KillBannerLook; victims: number[]; names: string[]; colors: string[]; }
interface Row { el: HTMLElement; kill: Kill; shown: number; timer: number; leaving: boolean; }

// The reticle: the logo's red sight (ring, four ticks, a centre dot), drawn as separate parts so each can animate.
const RETICLE = `<svg class="kb-ret" viewBox="-20 -20 40 40" aria-hidden="true">
  <circle class="kb-ring" r="13" pathLength="100"/>
  <g class="kb-ticks"><path d="M0 -19V-8"/><path d="M0 19V8"/><path d="M-19 0H-8"/><path d="M19 0H8"/></g>
  <circle class="kb-dot" r="2.6"/></svg>`;

export class KillBanner {
  private wrap: HTMLElement;
  private row: Row | null = null; // the one line on screen
  private waiting: Kill[] = []; // kills still to show, oldest first (yusef: "It's fine if it takes some time to catch up like cod does")

  constructor(parent: HTMLElement) {
    this.wrap = document.createElement('div');
    this.wrap.className = 'kb-wrap';
    parent.appendChild(this.wrap);
  }

  /** You killed `victim` (a seat), shown as `name` in `color` (#rrggbb). */
  killed(victim: number, name: string, color: string, look: KillBannerLook = settings.killBannerLook) {
    if (look === 'off') return;
    const now = performance.now();
    const all = this.row ? [this.row.kill, ...this.waiting] : this.waiting;
    if (all.some((k) => k.victims.includes(victim) && now - k.born < 400)) return; // the same kill reported twice (hit + eliminated)
    const clean = name.replace(/\s*\(bot\)$/i, '').toUpperCase();
    const last = all[all.length - 1];
    if (last && now - last.born < MERGE_MS && last.look === look) { // one shot, two kills: one line
      last.victims.push(victim); last.names.push(clean); last.colors.push(color);
      if (this.row?.kill === last) this.row.el.querySelector('.kb-names')!.innerHTML = namesHtml(last.names, last.colors);
      return;
    }
    this.waiting.push({ born: now, look, victims: [victim], names: [clean], colors: [color] });
    while (this.waiting.length > MAX_WAITING) this.waiting.shift();
    if (!this.row) this.next();
    else if (!this.row.leaving) { // cut the line on screen short, but not before it has had its moment
      clearTimeout(this.row.timer);
      const row = this.row;
      row.timer = window.setTimeout(() => this.leave(row), Math.max(0, row.shown + MIN_MS - now));
    }
  }

  /**
   * F2 'Kill banner spot' Beside you (yusef 2026-12-13 evening: "perhaps it should be to the right of the player and
   * follow them"): each frame, your chest on screen. The line sits just right of you, or just left when you are near
   * the right edge (with a margin, so it doesn't flip back and forth).
   */
  follow(at: { x: number; y: number } | null) {
    const side = settings.killBannerSpot === 'side';
    this.wrap.classList.toggle('kb-side', side);
    if (!side || !at || !this.row) return;
    const w = this.row.el.offsetWidth, vw = window.innerWidth;
    const gap = 26 * (parseFloat(getComputedStyle(this.wrap).getPropertyValue('--hs')) || 1);
    if (!this.flip && at.x + gap + w > vw - 8) this.flip = true;
    else if (this.flip && at.x + gap + w < vw - 60) this.flip = false;
    this.wrap.classList.toggle('kb-flip', this.flip);
    const y = Math.min(Math.max(at.y, 30), window.innerHeight - 30);
    const x = this.flip ? Math.max(at.x - gap, w + 8) : at.x + gap;
    this.wrap.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  private flip = false;

  /** Off the screen at once (a new match, back to the menu). */
  clear() {
    this.waiting = [];
    if (this.row) { clearTimeout(this.row.timer); this.row.el.remove(); this.row = null; }
  }

  private next() {
    const kill = this.waiting.shift();
    if (!kill) return;
    this.place();
    const el = document.createElement('div');
    el.className = `kb kb-${kill.look}`;
    el.innerHTML = rowHtml(kill.look, kill.names, kill.colors);
    this.wrap.appendChild(el);
    const row: Row = { el, kill, shown: performance.now(), timer: 0, leaving: false };
    row.timer = window.setTimeout(() => this.leave(row), this.waiting.length ? MIN_MS : HOLD_MS);
    this.row = row;
  }

  private leave(row: Row) {
    row.leaving = true;
    row.el.classList.add('kb-out');
    row.timer = window.setTimeout(() => {
      row.el.remove();
      if (this.row === row) { this.row = null; this.next(); }
    }, OUT_MS);
  }

  /** Just under the score bar, and under the boss health bar while it is showing. */
  private place() {
    if (settings.killBannerSpot === 'side') return; // follow() places it
    this.wrap.style.transform = '';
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
    case 'mark': return `<span class="kb-sight">${RETICLE}</span><span class="kb-text">${who}</span>`; // no KILLED: the sight + the name in red
    case 'callout': return `<span class="kb-lead"></span><span class="kb-text"><span class="kb-word">KILLED</span> ${who}</span>`;
    case 'bracket': return `<span class="kb-br kb-br-l"></span><span class="kb-text"><span class="kb-word">KILLED</span> ${who}</span><span class="kb-br kb-br-r"></span>`;
    default: return `<span class="kb-text"><span class="kb-word">KILLED</span> ${who}</span>`; // stamp
  }
}
