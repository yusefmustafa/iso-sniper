import { HOT_NAMES } from '../sim/hot';
/**
 * Hot streak announcements, top middle under the score (yusef 2026-12-03: a big game announcement,
 * "this guy is on an X streak!"): the tier's name (OVERCHARGED, STATIC SURGE, STORMBRINGER) with the player's name under it, for everyone, in the HUD's own font, no pop
 * or float. While it's up, thin crisp lightning crackles around the text in short spazzing bursts. Look only.
 */
const PAD = 22; // canvas margin around the text, room for the crackle

const SHOW_MS = 3200; // how long an announcement stays up

export class StreakHud {
  readonly el: HTMLDivElement;
  private text: HTMLSpanElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private tier = 0;
  private color = '#fff';
  private until = 0; // ms timestamp the current announcement ends
  private nextBurst = 0; // ms timestamps
  private burstEnd = 0;
  private lastDraw = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'streak-hud';
    this.canvas = document.createElement('canvas');
    this.text = document.createElement('span');
    this.el.append(this.canvas, this.text);
    parent.appendChild(this.el);
    this.ctx = this.canvas.getContext('2d');
  }

  /** A game announcement for everyone: "<NAME> IS ON A 3 STREAK!" (or "YOU'RE ON A..."), for a few seconds. */
  announce(name: string, you: boolean, kills: number, tier: number, color: string) {
    const now = performance.now();
    this.tier = tier;
    this.color = color;
    // The tier's name big (yusef: Overcharged / Static Surge / Stormbringer), the player's name under it a little smaller.
    void you; void kills;
    this.text.innerHTML = `<em>${escape(HOT_NAMES[tier] ?? '').toUpperCase()}</em><b>${escape(name.toUpperCase())}</b>`;
    this.el.style.setProperty('--c', color);
    this.el.dataset.tier = String(tier);
    this.el.style.display = 'block';
    this.until = now + SHOW_MS;
    this.burst(now, 450); // crackles the moment it lands
  }

  clear() { this.until = 0; this.el.style.display = 'none'; }

  update(top: number) {
    const now = performance.now();
    if (now >= this.until) { if (this.el.style.display !== 'none') this.clear(); return; }
    // Never under the tutorial's task panel (top left): on a narrow window, drop below it.
    const panel = document.querySelector<HTMLElement>('.tutorial .tut-card:not(.big)');
    if (panel && panel.offsetParent) {
      const r = panel.getBoundingClientRect(), w = this.text.offsetWidth;
      if (window.innerWidth / 2 - w / 2 < r.right + 8 && top < r.bottom) top = r.bottom + 10;
    }
    this.el.style.top = `${top}px`;
    if (now >= this.nextBurst && now > this.burstEnd) this.burst(now, 200 + 140 * Math.random());
    if (now < this.burstEnd) {
      if (now - this.lastDraw > 45) { this.lastDraw = now; this.draw(this.color); } // spazz: a new shape every few frames
    } else if (this.lastDraw) { this.lastDraw = 0; this.clearCanvas(); }
  }

  private burst(now: number, ms: number) {
    this.burstEnd = now + ms;
    // Quiet for a bit, more often the hotter you are.
    this.nextBurst = this.burstEnd + (1100 - 150 * this.tier) * (0.6 + 0.8 * Math.random());
    this.lastDraw = 0;
  }

  private clearCanvas() {
    this.ctx?.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private draw(color: string) {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = this.text.offsetWidth + PAD * 2, h = this.text.offsetHeight + PAD * 2;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // The text's box, a little inset: bolts start on its edge and jump outward or along it.
    const x0 = PAD + 6, y0 = PAD + 2, x1 = w - PAD - 6, y1 = h - PAD - 2; // hug the letters
    const n = 4 + 2 * this.tier + Math.floor(Math.random() * 4);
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
      const len = 10 + Math.random() * 18, segs = 3 + Math.floor(Math.random() * 3);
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

function escape(t: string) {
  return t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
