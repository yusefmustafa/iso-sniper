import { HOT_NAMES } from '../sim/hot';
/**
 * A hot player's tier over their head (yusef 2026-12-04): "AMPED UP!", "UNSTOPPABLE!" or "DESTRUCTIVE!"
 * sits on their name tag for as long as they're at that tier, for everyone, in the HUD's own font,
 * no pop or float. Thin crisp lightning crackles around it in short spazzing bursts. Look only.
 */
const PAD = 16; // canvas margin around the text, room for the crackle

export class StreakHud {
  readonly el: HTMLDivElement;
  private text: HTMLSpanElement;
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
    this.el.append(this.canvas, this.text);
    parent.appendChild(this.el);
    this.ctx = this.canvas.getContext('2d');
  }

  /** Show this tier (0 hides it). A new, higher tier crackles straight away. */
  set(tier: number, color: string) {
    if (tier === this.tier) return;
    const up = tier > this.tier;
    this.tier = tier;
    this.color = color;
    this.el.style.setProperty('--c', color);
    this.el.dataset.tier = String(tier);
    this.el.style.display = tier > 0 ? 'block' : 'none';
    if (tier <= 0) { this.clearCanvas(); return; }
    this.text.textContent = `${(HOT_NAMES[tier] ?? '').toUpperCase()}!`;
    if (up) this.burst(performance.now(), 420);
  }

  clear() { this.set(0, this.color); }

  update() {
    if (this.tier <= 0) return;
    const now = performance.now();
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
    const n = 2 + this.tier + Math.floor(Math.random() * 3);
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
      const len = 6 + Math.random() * 10, segs = 3 + Math.floor(Math.random() * 3);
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

