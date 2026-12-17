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
 * (yusef 2026-12-13: "Don't over clutter the screen... Just keep it in one place"), and INSTANT ("kill feedback should
 * be INSTANT"): a new kill replaces the line on screen at once, no queue; a shot that kills two makes one line ("KILLED ANA + BO").
 */
export type KillBannerLook = 'off' | 'reticle' | 'slab' | 'stamp' | 'tape' | 'bracket' | 'callout' | 'mark'
  | 'strike' | 'slash' | 'cross' | 'split' | 'scope' | 'impact' | 'drop' | 'stampplus' | 'stampname' | 'plus';
/**
 * Name only, no "KILLED" (yusef 2026-12-13 late: "KILLED is maybe too harsh... focus on the players name with a brutal /
 * quick / fast kill feedback animation. Explore variants" + "Strike through is just one variant. Reticle is another...
 * Do more ideas"). The name is up on the kill frame and the hit lands within ~0.1 s.
 */
const NAME_LOOKS: KillBannerLook[] = ['strike', 'slash', 'cross', 'split', 'scope', 'impact', 'drop'];

const HOLD_MS = 1900; // how long a line stays up when nothing is waiting behind it
const OUT_MS = 380; // its exit animation
const MERGE_MS = 150; // kills this close together are one shot: one line

interface Kill { born: number; look: KillBannerLook; victims: number[]; names: string[]; colors: string[]; mine?: string; }
interface Row { el: HTMLElement; kill: Kill; shown: number; timer: number; leaving: boolean; }

// The reticle: the logo's red sight (ring, four ticks, a centre dot), drawn as separate parts so each can animate.
const RETICLE = `<svg class="kb-ret" viewBox="-20 -20 40 40" aria-hidden="true">
  <circle class="kb-ring" r="13" pathLength="100"/>
  <g class="kb-ticks"><path d="M0 -19V-8"/><path d="M0 19V8"/><path d="M-19 0H-8"/><path d="M19 0H8"/></g>
  <circle class="kb-dot" r="2.6"/></svg>`;

// A bullet hole punched into the name: a jagged red star with cracks running out of it.
const HOLE = `<svg class="kb-hole" viewBox="-20 -20 40 40" aria-hidden="true">
  <path class="kb-crack" d="M3 -3L14 -12M4 2L17 6M-3 4L-9 15M-4 -2L-16 -7"/>
  <polygon class="kb-star" points="0,-9 2.6,-3.4 8.6,-4.2 4.4,0.6 7.6,6.4 1.4,4 -2,9.4 -3,3.4 -9,3.8 -4.8,-0.8 -7.4,-6.6 -1.8,-3.6"/>
  <circle class="kb-core" r="2.4"/></svg>`;

export class KillBanner {
  private wrap: HTMLElement;
  private row: Row | null = null; // the one line on screen
  private waiting: Kill[] = []; // the kill about to show (at most one: kills never wait, see killed())

  constructor(parent: HTMLElement) {
    this.wrap = document.createElement('div');
    this.wrap.className = 'kb-wrap';
    parent.appendChild(this.wrap);
  }

  /** You killed `victim` (a seat), shown as `name` in `color` (#rrggbb). */
  /** `mine` = your own colour, for the plain +1 (yusef 2026-12-14: "just do the +1 in the player's current color. No name, just +1"). */
  killed(victim: number, name: string, color: string, mine = '#ffffff', look: KillBannerLook = settings.killFeedLook) {
    if (look === 'off') return;
    const now = performance.now();
    const all = this.row ? [this.row.kill, ...this.waiting] : this.waiting;
    if (all.some((k) => k.victims.includes(victim) && now - k.born < 400)) return; // the same kill reported twice (hit + eliminated)
    const clean = name.replace(/\s*\(bot\)$/i, '').toUpperCase();
    const last = all[all.length - 1];
    if (last && now - last.born < MERGE_MS && last.look === look) { // one shot, two kills: one line
      last.victims.push(victim); last.names.push(clean); last.colors.push(color);
      if (this.row?.kill === last) {
        this.row.el.querySelector('.kb-names')!.innerHTML = namesHtml(last.names, last.colors);
        const plus = this.row.el.querySelector('.kb-plus1, .kb-plusonly');
        if (plus) plus.textContent = `+${last.victims.length}`;
      }
      return;
    }
    // INSTANT (yusef 2026-12-13 8:01 PM: "kill feedback should be INSTANT"): a new kill never waits. The line on
    // screen is swapped for the new one on the spot, still one line in one place.
    this.waiting = [{ born: now, look, victims: [victim], names: [clean], colors: [color], mine }];
    if (this.row) { clearTimeout(this.row.timer); this.row.el.remove(); this.row = null; }
    this.next();
    this.follow(this.lastAt); // placed this frame, not the next
  }

  /**
   * F2 'Kill banner spot' Beside you (yusef 2026-12-13 evening: "perhaps it should be to the right of the player and
   * follow them"): each frame, your chest on screen. The line sits just right of you, or just left when you are near
   * the right edge (with a margin, so it doesn't flip back and forth).
   */
  follow(at: { x: number; y: number } | null) {
    if (at) this.lastAt = at;
    const side = settings.killBannerSpot === 'side';
    this.wrap.classList.toggle('kb-side', side);
    if (!side || !at || !this.row) return;
    const w = this.row.el.offsetWidth, vw = window.innerWidth;
    const gap = 26 * (parseFloat(getComputedStyle(this.wrap).getPropertyValue('--hs')) || 1);
    if (!this.flip && at.x + gap + w > vw - 8) this.flip = true;
    else if (this.flip && at.x + gap + w < vw - 60) this.flip = false;
    this.wrap.classList.toggle('kb-flip', this.flip);
    const h = this.row.el.offsetHeight / 2;
    const y = Math.min(Math.max(at.y, this.topLimit + h), window.innerHeight - h - 8); // never over the score bar
    const x = this.flip ? Math.max(at.x - gap, w + 8) : at.x + gap;
    this.wrap.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`; // sub-pixel: whole-pixel snapping stuttered while moving
  }
  private flip = false;
  private topLimit = 30; // the bottom of the score bar (and boss bar), measured per kill
  private lastAt: { x: number; y: number } | null = null;

  /**
   * A word after the +1 on the line now showing ("LONGSHOT 24 M", "CLUTCH"; 2026-12-17), same line, same place. The line
   * stays up a little longer for it.
   */
  tag(text: string) {
    const row = this.row;
    if (!row || row.leaving) return;
    const host = row.el.querySelector('.kb-text') ?? row.el;
    host.querySelector('.kb-tag')?.remove();
    const t = document.createElement('span');
    t.className = 'kb-tag';
    t.textContent = text;
    host.appendChild(t);
    clearTimeout(row.timer);
    row.timer = window.setTimeout(() => this.leave(row), HOLD_MS + 500);
    this.follow(this.lastAt);
  }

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
    // Stamp +1 looks ride on the Stamp animation (kb-stamp) with their own smaller size (kb-sp).
    el.className = kill.look === 'stampplus' || kill.look === 'stampname' || kill.look === 'plus' ? 'kb kb-stamp kb-sp' : `kb kb-${kill.look}${NAME_LOOKS.includes(kill.look) ? ' kb-nm' : ''}`;
    el.innerHTML = kill.look === 'plus' ? `<span class="kb-text"><span class="kb-plusonly" style="--c:${kill.mine ?? '#fff'}">+${kill.names.length}</span></span>` : rowHtml(kill.look, kill.names, kill.colors);
    this.wrap.appendChild(el);
    const row: Row = { el, kill, shown: performance.now(), timer: 0, leaving: false };
    row.timer = window.setTimeout(() => this.leave(row), HOLD_MS);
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
    const hud = this.wrap.parentElement;
    if (!hud) return;
    let bottom = 8;
    for (const sel of ['.score', '.boss-bar.on']) {
      const el = hud.querySelector<HTMLElement>(sel);
      if (!el || getComputedStyle(el).display === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0) bottom = Math.max(bottom, r.bottom);
    }
    this.topLimit = bottom + 6;
    if (settings.killBannerSpot === 'side') return; // follow() places it
    this.wrap.style.transform = '';
    this.wrap.style.top = `${Math.round(bottom + 10)}px`;
  }
}

function namesHtml(names: string[], colors: string[]): string {
  return names.map((n, i) => `<span class="kb-name" style="--c:${colors[i]}">${escapeHtml(n)}</span>`).join('<span class="kb-plus"> + </span>');
}

/** A blade stretched over the name box (so a long name gets the same corner-to-corner cut as a short one). */
function blade(cls: string, points: string): string {
  return `<svg class="kb-blade ${cls}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="${points}"/></svg>`;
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
    case 'strike': return `<span class="kb-text kb-cut">${who}<i class="kb-bar"></i></span>`;
    case 'slash': return `<span class="kb-text kb-cut">${who}${blade('b1', '0,99 2,80 100,1 100,20')}</span>`;
    case 'cross': return `<span class="kb-text kb-cut">${who}${blade('b1', '0,99 2,80 100,1 100,20')}${blade('b2', '0,1 0,20 98,99 100,80')}</span>`;
    case 'split': return `<span class="kb-text kb-cut"><span class="kb-half kb-top">${who}</span><span class="kb-half kb-bot" aria-hidden="true">${who}</span>${blade('b1', '0,58 0,66 100,44 100,36')}</span>`;
    case 'scope': return `<span class="kb-text kb-cut">${who}<span class="kb-scopemark">${RETICLE}</span></span>`;
    case 'impact': return `<span class="kb-text kb-cut">${who}${HOLE}</span>`;
    case 'drop': return `<span class="kb-text kb-cut">${who}<i class="kb-ground"></i></span>`;
    // Stamp +1 (yusef 2026-12-13 11:45 PM: "do the stamp one, small text and a +1 in red text. Same line").
    case 'stampplus': return `<span class="kb-text"><span class="kb-word">KILLED</span> ${who} <span class="kb-plus1">+${names.length}</span></span>`;
    // "+1 NAME" (default; yusef 2026-12-13 11:57 PM: "just the name and +1 / actually: +1 <NAME>").
    case 'stampname': return `<span class="kb-text"><span class="kb-plus1">+${names.length}</span> ${who}</span>`;
    default: return `<span class="kb-text"><span class="kb-word">KILLED</span> ${who}</span>`; // stamp
  }
}
