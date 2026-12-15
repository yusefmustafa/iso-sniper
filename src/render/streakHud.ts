import { HOT_NAMES } from '../sim/hot';
import { settings } from '../settings';
/**
 * A hot player's tier over their head (yusef 2026-12-04): "Amped Up!", "In the Static!" or "Storm Surging!"
 * pops up on their name tag when they reach that tier, for everyone, rolls up to it, stays ~2 s and fades
 * (yusef: show the level up, don't keep the status on the player). Thin crisp lightning crackles around it. Look only.
 * A level up animates per the dev toggle settings.streakTagAnim (yusef wanted it to read as "levelling up"):
 * reel (words roll upward to the new tier + an arrow shoots up), arrows (chevrons keep rising out of it),
 * rocket (tag launches up off the head), rank (1/2/3 stacked chevrons beside it), off.
 */
const SHOW_MS = 2000; // how long the tag stays up after a level up
const FADE_MS = 350;
const PAD = 24; // canvas margin around the text, room for the crackle
const CHEVRON = '<svg viewBox="0 0 12 8" aria-hidden="true"><path d="M0 8 L6 1.6 L12 8 L12 5.4 L6 0 L0 5.4Z"/></svg>';
const ARROW = '<svg viewBox="0 0 12 16" aria-hidden="true"><path d="M6 0 L12 7 H8.2 V16 H3.8 V7 H0Z"/></svg>';
/** yusef 2026-12-15 "make hot animations more aggressive": dev toggle, on by default. */
const hard = () => settings.hotLevelUp !== 'normal';
const reduced = () => {
  if (settings.reduceMotion === 'on') return true;
  try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/** Bad-signal row colours: a TV rainbow. */

export class StreakHud {
  readonly el: HTMLDivElement;
  private text: HTMLSpanElement;
  private win: HTMLDivElement; // the words' window (clipped while a reel rolls)
  private rank: HTMLDivElement;
  private fx: HTMLDivElement; // short-lived arrows
  private nextArrow = 0;
  private visible = false;
  private shownUntil = 0;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private tier = 0;
  private color = '#fff';
  private nextBurst = 0; // ms timestamps
  private burstEnd = 0;
  private lastDraw = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'streak-hud';
    this.canvas = document.createElement('canvas');
    this.text = document.createElement('span');
    this.win = document.createElement('div');
    this.win.className = 'st-win';
    this.win.append(this.text);
    this.rank = document.createElement('div');
    this.rank.className = 'st-rank';
    this.fx = document.createElement('div');
    this.fx.className = 'st-fx';
    this.el.append(this.canvas, this.rank, this.win, this.fx);
    parent.appendChild(this.el);
    this.ctx = this.canvas.getContext('2d');
  }

  /** This tier (0 hides it). A new, higher tier shows the tag for SHOW_MS, rolling up to it, then it fades. */
  set(tier: number, color: string) {
    if (tier === this.tier) return;
    const up = tier > this.tier, was = this.tier;
    this.tier = tier;
    this.color = color;
    this.el.style.setProperty('--c', color);
    this.el.dataset.tier = String(tier);
    // yusef 2026-12-06 picked: heavy black outline (C) for AMPED UP! and STORM SURGING!, white letters with a blue edge (D) for IN THE STATIC!.
    this.el.dataset.style = tier === 2 ? 'd' : 'c';
    // Only a level up shows it, briefly (yusef 2026-12-04: don't keep the status on the player).
    this.show(up && tier > 0);
    if (up) this.shownUntil = performance.now() + SHOW_MS;
    if (tier <= 0 || !up) { this.clearCanvas(); this.fx.textContent = ''; this.win.querySelector('.st-old')?.remove(); return; }
    const oldText = this.text.textContent ?? '';
    this.text.textContent = HOT_NAMES[tier] ?? '';
    const anim = reduced() ? 'off' : settings.streakTagAnim;
    this.el.dataset.anim = anim;
    this.el.dataset.amp = hard() && anim !== 'off' ? '1' : '';
    this.rank.innerHTML = anim === 'rank' ? CHEVRON.repeat(tier) : '';
    if (up) { this.burst(performance.now(), hard() ? 950 : 420); if (hard() && anim !== 'off') this.replay(this.el, 'amp-shake'); this.levelUp(anim, was > 0 ? oldText : ''); if (anim !== 'off') this.tvFx(); }
  }

  /**
   * The level-up bad-TV-signal look (yusef 2026-12-05: "if you go down a row it like indents"; he picked the
   * Staircase, without the extra colours): copies of the words, each showing one horizontal row in the tag's
   * own tier colour, each row pushed a step further sideways than the one above, swinging back and forth.
   * style.css flicks them with hard steps.
   */
  private tvFx() {
    this.win.querySelector('.st-tv')?.remove();
    const tv = document.createElement('div');
    tv.className = 'st-tv';
    const ROWS = 6, word = this.text.textContent ?? '';
    for (let k = 0; k < ROWS; k++) {
      const r = document.createElement('span');
      r.textContent = word;
      const top = (k / ROWS) * 100, bot = 100 - ((k + 1) / ROWS) * 100;
      r.style.clipPath = `inset(${top.toFixed(1)}% -60px ${bot.toFixed(1)}% -60px)`;
      const step = (k - (ROWS - 1) / 2) * (hard() ? 12 : 6) + (Math.random() * 2 - 1) * (hard() ? 4 : 2); // centred on the middle row, a little ragged
      r.style.setProperty('--t1', `${step.toFixed(1)}px`); r.style.setProperty('--t2', `${(-step * 1.6).toFixed(1)}px`); r.style.setProperty('--t3', `${(step * 2.2).toFixed(1)}px`);
      tv.append(r);
    }
    tv.lastChild?.addEventListener('animationend', () => tv.remove());
    this.win.append(tv);
    this.replay(this.text, 'tv');
    this.el.dataset.static = 'hard'; // yusef 2026-12-06: "after harder is awesome"
    this.replay(this.win, 'slam');
  }

  /** Restart a CSS animation class on an element. */
  private replay(el: HTMLElement, cls: string) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  /** A short-lived arrow or chevron in the fx layer, removed when its animation ends. */
  private spawn(svg: string, cls: string, x: string, delay = 0) {
    const a = document.createElement('i');
    a.className = cls;
    a.innerHTML = svg;
    a.style.left = x;
    if (delay) a.style.animationDelay = `${delay}ms`;
    a.addEventListener('animationend', () => a.remove());
    this.fx.append(a);
  }

  private levelUp(anim: string, oldText: string) {
    if (anim === 'reel') {
      // Slot reel: the old words roll up and out, the new ones roll up in from below. From nothing, just the new ones.
      this.win.querySelector('.st-old')?.remove();
      if (oldText) {
        const old = document.createElement('span');
        old.className = 'st-old';
        old.textContent = oldText;
        old.addEventListener('animationend', () => old.remove());
        this.win.append(old);
      }
      this.replay(this.win, 'reeling');
      // The arrow shoots up twice (yusef 2026-12-05: so it plainly reads as a level up).
      if (hard()) {
        // Aggressive: three bigger arrows rocket up fast, one each side and one more on the right.
        this.spawn(ARROW, 'st-arrow-shot', 'calc(100% + 2px)', 40);
        this.spawn(ARROW, 'st-arrow-shot', 'calc(-2px - 14px * var(--hs, 1) * 1.45)', 160);
        this.spawn(ARROW, 'st-arrow-shot', 'calc(100% + 2px)', 380);
      } else {
        this.spawn(ARROW, 'st-arrow-shot', 'calc(100% + 2px)', 60);
        this.spawn(ARROW, 'st-arrow-shot', 'calc(100% + 2px)', 520);
      }
    } else if (anim === 'rocket') {
      this.replay(this.el, 'rocket');
      for (let k = 0; k < 3; k++) this.spawn(CHEVRON, 'st-chev-fire', `${30 + 20 * k}%`, 120 + 70 * k);
    } else if (anim === 'rank') {
      this.replay(this.rank, 'ranked');
    } else if (anim === 'arrows') {
      this.nextArrow = 0;
      this.replay(this.win, 'bump');
    }
  }

  clear() { this.set(0, this.color); }

  private show(on: boolean) {
    this.visible = on;
    this.el.classList.remove('leaving');
    this.el.style.display = on ? 'block' : 'none';
    this.el.parentElement?.classList.toggle('hot-tag', on); // a pickup pop-up goes above it
    if (!on) { this.clearCanvas(); this.lastDraw = 0; }
  }

  update() {
    if (this.tier <= 0 || !this.visible) return;
    const now = performance.now();
    // Up for a beat after the level up, then it fades away.
    if (now > this.shownUntil + FADE_MS) { this.show(false); return; }
    if (now > this.shownUntil) this.el.classList.add('leaving');
    if (this.el.dataset.anim === 'arrows' && now >= this.nextArrow) {
      // Chevrons keep floating up out of the tag, more often and more of them the hotter you are.
      this.nextArrow = now + (1100 - 220 * this.tier) * (0.7 + 0.6 * Math.random());
      for (let k = 0; k < this.tier; k++) this.spawn(CHEVRON, 'st-chev-rise', `${10 + Math.random() * 80}%`, k * 110);
    }
    if (now >= this.nextBurst && now > this.burstEnd) this.burst(now, 200 + 140 * Math.random());
    if (now < this.burstEnd) {
      if (now - this.lastDraw > 45) { this.lastDraw = now; this.draw(this.color); } // spazz: a new shape every few frames
    } else if (this.lastDraw) { this.lastDraw = 0; this.clearCanvas(); }
  }

  private burst(now: number, ms: number) {
    this.burstEnd = now + ms;
    // Quiet for a bit, more often the hotter you are.
    this.nextBurst = this.burstEnd + (2200 - 400 * this.tier) * (0.6 + 0.8 * Math.random());
    this.lastDraw = 0;
  }

  private clearCanvas() {
    this.ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private draw(color: string) {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.win.offsetWidth + PAD * 2, h = this.win.offsetHeight + PAD * 2;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // The text's box, a little inset: bolts start on its edge and jump outward or along it.
    const x0 = PAD + 6, y0 = PAD + 2, x1 = w - PAD - 6, y1 = h - PAD - 2; // hug the letters
    const amp = hard() && performance.now() < this.shownUntil - SHOW_MS + 1000; // the first second after a level up
    const n = 2 + this.tier + Math.floor(Math.random() * 3) + (amp ? 4 + this.tier : 0);
    ctx.lineJoin = 'miter';
    ctx.lineCap = 'round';
    for (let b = 0; b < n; b++) {
      // A point on the box's edge and the way out from it.
      const per = 2 * (x1 - x0) + 2 * (y1 - y0);
      let t = Math.random() * per, sx: number, sy: number, nx: number, ny: number;
      if (t < x1 - x0) { sx = x0 + t; sy = y0; nx = 0; ny = -1; }
      else if ((t -= x1 - x0) < y1 - y0) { sx = x1; sy = y0 + t; nx = 1; ny = 0; }
      else if ((t -= y1 - y0) < x1 - x0) { sx = x1 - t; sy = y1; nx = 0; ny = 1; }
      else { t -= x1 - x0; sx = x0; sy = y1 - t; nx = -1; ny = 0; }
      const pts: [number, number][] = [[sx, sy]];
      const len = (6 + Math.random() * 10) * (amp ? 1.5 : 1), segs = 3 + Math.floor(Math.random() * 3);
      // Mostly outward, partly along the edge, zigzagging.
      const along = Math.random() < 0.5 ? 1 : -1;
      let x = sx, y = sy;
      for (let s = 1; s <= segs; s++) {
        const k = len / segs;
        const jit = (Math.random() - 0.5) * 7;
        x += (nx * 0.55 + -ny * along * 0.8) * k + -ny * jit;
        y += (ny * 0.55 + nx * along * 0.8) * k + nx * jit;
        pts.push([Math.max(1, Math.min(w - 1, x)), Math.max(1, Math.min(h - 1, y))]);
      }
      const path = () => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]); };
      // A faint colour glow under a crisp white hairline.
      path(); ctx.strokeStyle = color; ctx.globalAlpha = 0.55; ctx.lineWidth = 2.6; ctx.shadowColor = color; ctx.shadowBlur = 6; ctx.stroke();
      path(); ctx.strokeStyle = '#fff'; ctx.globalAlpha = 0.95; ctx.lineWidth = 1; ctx.shadowBlur = 0; ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

