/**
 * The full-screen logo reveal that plays once when the game loads (about 3 s, any click or key skips it):
 *   1. Scope: a sniper scope opens on the live arena, sways, then holds its breath as the reticle settles.
 *   2. The shot: tracer, white flash, the scope glass cracks, a shockwave and sparks blow out, the view turns into a dark red stage with light rays.
 *   3. The slam: SNIPEFIGHT drops in from huge with a second impact, the lock-on brackets fly in from the screen edges, a shine passes over.
 *   4. Hand-off: the logo flies into the menu's title spot and the menu fades in. That logo keeps its idle loop (render/logo.ts, style.css).
 * Everything is driven by one clock, so ?introstep can seek it frame by frame for recordings.
 */
import { logoSvg } from './logo';
import { UI_FONT } from './uiFont';

const T_SHOT = 1.2;    // the shot
const T_SLAM = 1.42;   // the word starts falling in
const SLAM_DUR = 0.14; // ...and lands
const T_LAND = T_SLAM + SLAM_DUR;
const T_HAND = 2.75;   // fly into the menu
const T_END = 3.2;

const RED = '#ff3b3b';
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const easeOut = (p: number) => 1 - (1 - p) ** 3;
const easeIn = (p: number) => p * p * p;
const easeInOut = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2);
const easeOutBack = (p: number) => { const c = 1.9; return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2; };

/** Small deterministic PRNG so the cracks and sparks look the same every time (and in recordings). */
function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

interface Spark { vx: number; vy: number; life: number; t0: number; hot: boolean }
interface Ember { x: number; y: number; vy: number; r: number; ph: number }

/** Plays the reveal. `target` is the menu's logo (hidden until the hand-off), `menu` is faded in at the end. */
export function playLogoIntro(target: HTMLElement, menu: HTMLElement) {
  const step = new URLSearchParams(location.search).has('introstep');
  const rand = rng(7);
  const cracks: { a: number; pts: [number, number][] }[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (rand() - 0.5) * 0.3;
    const pts: [number, number][] = [[0, 0]];
    let r = 0;
    while (r < 1.25) { r += 0.04 + rand() * 0.09; const aa = a + (rand() - 0.5) * 0.18; pts.push([Math.cos(aa) * r, Math.sin(aa) * r]); }
    cracks.push({ a, pts });
  }
  const rings = [0.09, 0.2, 0.34].map((rr) => {
    const pts: [number, number][] = [];
    const start = rand() * 6.28;
    const span = 3.2 + rand() * 2.4;
    for (let k = 0; k <= 22; k++) { const a = start + (k / 22) * span; const j = rr * (1 + (rand() - 0.5) * 0.18); pts.push([Math.cos(a) * j, Math.sin(a) * j]); }
    return pts;
  });
  const sparks: Spark[] = [];
  const burst = (t0: number, n: number, flat: number) => {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2;
      const sp = 300 + rand() * 1100;
      sparks.push({ vx: Math.cos(a) * sp * (1 + flat), vy: Math.sin(a) * sp * (1 - flat * 0.6), life: 0.35 + rand() * 0.6, t0, hot: rand() < 0.4 });
    }
  };
  burst(T_SHOT, 90, 0);
  burst(T_LAND, 70, 0.8);
  const embers: Ember[] = Array.from({ length: 46 }, () => ({ x: rand(), y: rand(), vy: 0.03 + rand() * 0.08, r: 0.8 + rand() * 2, ph: rand() * 6.28 }));

  // ---- DOM
  const root = document.createElement('div');
  root.className = 'sf-intro';
  const canvas = document.createElement('canvas');
  root.appendChild(canvas);
  const logoBox = document.createElement('div');
  logoBox.className = 'sf-intro-logo';
  logoBox.innerHTML = logoSvg(false, true);
  root.appendChild(logoBox);
  document.body.appendChild(root);
  const svg = logoBox.querySelector('svg')!;
  const brackets = Array.from(svg.querySelectorAll<SVGPathElement>('.b'));
  const fades = Array.from(svg.querySelectorAll<SVGElement>('.t, .r'));
  const shine = svg.querySelector<SVGRectElement>('.shine');
  const ctx = canvas.getContext('2d')!;
  target.style.visibility = 'hidden';
  menu.style.opacity = '0';
  menu.style.pointerEvents = 'none'; // a skip click shouldn't also press a button underneath

  let W = 0, H = 0, dpr = 1;
  const resize = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  };
  resize();
  window.addEventListener('resize', resize);

  // Screen shake from the two impacts: a damped, deterministic wobble.
  const shake = (t: number): [number, number, number] => {
    let x = 0, y = 0, r = 0;
    for (const [t0, amp] of [[T_SHOT, 30], [T_LAND, 22]] as const) {
      const u = t - t0;
      if (u < 0 || u > 0.7) continue;
      const k = amp * Math.exp(-u * 7);
      x += k * Math.sin(u * 83); y += k * 0.7 * Math.cos(u * 67 + 1); r += k * 0.04 * Math.sin(u * 51);
    }
    return [x, y, r];
  };

  const draw = (t: number) => {
    const [sx, sy, sr] = shake(t);
    const min = Math.min(W, H), diag = Math.hypot(W, H);
    const c = ctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    c.save();
    c.translate(W / 2 + sx, H / 2 + sy);
    c.rotate((sr * Math.PI) / 180);
    c.translate(-W / 2, -H / 2);
    const cx = W / 2, cy = H / 2;

    // 1. Scope (until the shot blows it open).
    const damp = 1 - seg(t, 0.55, 1.1);
    const ox = 28 * Math.sin(t * 2.3) * damp * (min / 700), oy = 18 * Math.sin(t * 3.1 + 1) * damp * (min / 700);
    const blown = easeIn(seg(t, T_SHOT, T_SHOT + 0.22));
    const R = min * 0.37 * easeOut(seg(t, 0, 0.5)) * (1 + 0.07 * seg(t, 0.6, T_SHOT)) + blown * diag;
    const stage = seg(t, T_SHOT, T_SHOT + 0.3);
    if (stage < 1) {
      c.save();
      c.fillStyle = '#030406';
      c.fillRect(-60, -60, W + 120, H + 120);
      c.globalCompositeOperation = 'destination-out';
      const g = c.createRadialGradient(cx + ox, cy + oy, R * 0.8, cx + ox, cy + oy, R);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(cx + ox, cy + oy, Math.max(1, R), 0, Math.PI * 2); c.fill();
      c.restore();
      if (t < T_SHOT && R > 2) {
        // Lens tint and reticle.
        c.save();
        c.beginPath(); c.arc(cx + ox, cy + oy, R, 0, Math.PI * 2); c.clip();
        c.fillStyle = 'rgba(20,40,60,0.18)'; c.fillRect(0, 0, W, H);
        c.strokeStyle = 'rgba(8,10,14,0.92)';
        c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(cx + ox - R, cy + oy); c.lineTo(cx + ox + R, cy + oy); c.moveTo(cx + ox, cy + oy - R); c.lineTo(cx + ox, cy + oy + R); c.stroke();
        c.lineWidth = 7;
        c.beginPath();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(cx + ox + dx * R * 0.5, cy + oy + dy * R * 0.5); c.lineTo(cx + ox + dx * R, cy + oy + dy * R); }
        c.stroke();
        c.fillStyle = 'rgba(8,10,14,0.92)';
        for (let k = 1; k <= 4; k++) for (const s of [-1, 1]) {
          const d = (k * R * 0.5) / 5;
          c.beginPath(); c.arc(cx + ox + s * d, cy + oy, 2.4, 0, 6.28); c.fill();
          c.beginPath(); c.arc(cx + ox, cy + oy + s * d, 2.4, 0, 6.28); c.fill();
        }
        // The breath: the dot pulses brighter as the shot nears.
        const charge = seg(t, 0.75, T_SHOT);
        c.shadowColor = RED; c.shadowBlur = 8 + 16 * charge;
        c.fillStyle = RED;
        c.beginPath(); c.arc(cx + ox, cy + oy, 3.5 + 2.5 * charge, 0, 6.28); c.fill();
        c.shadowBlur = 0;
        c.restore();
        c.strokeStyle = 'rgba(255,255,255,0.10)'; c.lineWidth = 2;
        c.beginPath(); c.arc(cx + ox, cy + oy, Math.max(0.5, R - 1), 0, 6.28); c.stroke();
        // Range readout on the scope edge.
        const a = seg(t, 0.35, 0.6);
        c.fillStyle = `rgba(255,59,59,${0.85 * a})`;
        c.font = `700 ${Math.round(min * 0.022)}px ${UI_FONT}`;
        c.textAlign = 'left';
        c.fillText(`RNG ${Math.round(412 - 40 * seg(t, 0.3, 1))} M   WIND 0.0`, cx + ox + R * 0.62, cy + oy + R * 0.86);
      }
    }

    // 2. The stage behind the logo: dark red-black, slow light rays, drifting embers.
    if (stage > 0) {
      c.globalAlpha = stage;
      const bg = c.createRadialGradient(cx, cy, 0, cx, cy, diag * 0.6);
      bg.addColorStop(0, 'rgba(62,10,14,0.96)'); bg.addColorStop(0.55, 'rgba(16,6,9,0.97)'); bg.addColorStop(1, 'rgba(4,5,8,0.98)');
      c.fillStyle = bg; c.fillRect(-60, -60, W + 120, H + 120);
      const pulse = 1 + 0.8 * Math.exp(-Math.max(0, t - T_LAND) * 5) * (t > T_LAND ? 1 : 0);
      const rays = c.createRadialGradient(cx, cy, min * 0.05, cx, cy, diag * 0.55);
      rays.addColorStop(0, `rgba(255,70,60,${0.13 * pulse})`); rays.addColorStop(1, 'rgba(255,70,60,0)');
      c.fillStyle = rays;
      const rot = t * 0.22;
      c.beginPath();
      for (let k = 0; k < 18; k++) {
        const a0 = rot + (k / 18) * Math.PI * 2, a1 = a0 + Math.PI / 18 * 0.9;
        c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a0) * diag, cy + Math.sin(a0) * diag); c.lineTo(cx + Math.cos(a1) * diag, cy + Math.sin(a1) * diag); c.closePath();
      }
      c.fill();
      for (const e of embers) {
        const y = ((e.y - (t - T_SHOT) * e.vy) % 1 + 1) % 1;
        const x = e.x + 0.01 * Math.sin(t * 2 + e.ph);
        c.fillStyle = `rgba(255,${120 + Math.round(80 * Math.sin(e.ph))},80,${0.55 * stage})`;
        c.beginPath(); c.arc(x * W, y * H, e.r, 0, 6.28); c.fill();
      }
      c.globalAlpha = 1;
    }

    // 3. The shot: tracer in, then cracks, shockwaves and sparks.
    const tr = seg(t, T_SHOT - 0.08, T_SHOT);
    if (tr > 0 && tr < 1) {
      const x0 = W * 1.05, y0 = H * 1.1;
      const hx = x0 + (cx - x0) * easeIn(tr), hy = y0 + (cy - y0) * easeIn(tr);
      const tx = x0 + (cx - x0) * easeIn(Math.max(0, tr - 0.35)), ty = y0 + (cy - y0) * easeIn(Math.max(0, tr - 0.35));
      c.strokeStyle = '#fff6d8'; c.lineWidth = 5; c.lineCap = 'round';
      c.shadowColor = '#ffb36b'; c.shadowBlur = 18;
      c.beginPath(); c.moveTo(tx, ty); c.lineTo(hx, hy); c.stroke();
      c.shadowBlur = 0;
    }
    if (t >= T_SHOT) {
      const u = t - T_SHOT;
      const grow = easeOut(clamp01(u / 0.12));
      const fade = 1 - seg(t, T_SHOT + 0.35, T_SHOT + 1.1);
      if (fade > 0) {
        c.strokeStyle = `rgba(225,235,248,${0.6 * fade})`;
        c.lineWidth = 1.6; c.lineJoin = 'round';
        const scale = diag * 0.42;
        for (const cr of cracks) {
          const n = Math.max(2, Math.ceil(cr.pts.length * grow));
          c.beginPath();
          cr.pts.slice(0, n).forEach(([x, y], i) => (i ? c.lineTo(cx + x * scale, cy + y * scale * 0.8) : c.moveTo(cx + x * scale, cy + y * scale * 0.8)));
          c.stroke();
        }
        c.lineWidth = 1.2;
        for (const ring of rings) {
          c.beginPath();
          ring.slice(0, Math.max(2, Math.ceil(ring.length * grow))).forEach(([x, y], i) => (i ? c.lineTo(cx + x * scale, cy + y * scale * 0.8) : c.moveTo(cx + x * scale, cy + y * scale * 0.8)));
          c.stroke();
        }
      }
      for (const [t0, col, len] of [[T_SHOT, '255,255,255', 0.55], [T_LAND, '255,80,70', 0.5]] as const) {
        const p = seg(t, t0, t0 + len);
        if (p <= 0 || p >= 1) continue;
        c.strokeStyle = `rgba(${col},${(1 - p) * 0.9})`;
        c.lineWidth = 2 + 16 * (1 - p);
        c.beginPath(); c.ellipse(cx, cy, easeOut(p) * diag * 0.62, easeOut(p) * diag * 0.62 * (t0 === T_LAND ? 0.45 : 0.8), 0, 0, 6.28); c.stroke();
      }
      c.lineCap = 'round';
      for (const s of sparks) {
        const d = t - s.t0;
        if (d < 0 || d > s.life) continue;
        const k = d / s.life;
        const drag = (1 - Math.exp(-d * 3)) / 3;
        const x = cx + s.vx * drag, y = cy + s.vy * drag + 260 * d * d;
        const vx = s.vx * Math.exp(-d * 3), vy = s.vy * Math.exp(-d * 3) + 520 * d;
        c.strokeStyle = s.hot ? `rgba(255,246,216,${1 - k})` : `rgba(255,${Math.round(150 - 90 * k)},60,${1 - k})`;
        c.lineWidth = s.hot ? 2.5 : 2;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x - vx * 0.035, y - vy * 0.035); c.stroke();
      }
    }
    c.restore();

    // Flashes on top, unshaken: the shot (full white) and the landing (softer).
    const flash = Math.max(1 - seg(t, T_SHOT, T_SHOT + 0.2), 0) * (t >= T_SHOT ? 1 : 0) + 0.55 * (t >= T_LAND ? 1 - seg(t, T_LAND, T_LAND + 0.18) : 0);
    if (flash > 0) { c.fillStyle = `rgba(255,255,255,${Math.min(1, flash)})`; c.fillRect(0, 0, W, H); }

    // 4. The logo: slam, spring, brackets, shine, then the hand-off into the menu.
    if (t < T_SLAM) { logoBox.style.opacity = '0'; return; }
    const bigW = Math.min(W * 0.8, 980);
    const tgt = target.getBoundingClientRect();
    const h = easeInOut(seg(t, T_HAND, T_END));
    const w = bigW + (tgt.width - bigW) * h;
    const lx = cx + (tgt.left + tgt.width / 2 - cx) * h, ly = cy + (tgt.top + tgt.height / 2 - cy) * h;
    let s = 1;
    if (t < T_LAND) s = 1 + 2.4 * (1 - easeIn(seg(t, T_SLAM, T_LAND)));
    else { const u = t - T_LAND; s = 1 - 0.08 * Math.exp(-u * 6) * Math.cos(u * 22); }
    const blur = t < T_LAND ? 6 * (1 - seg(t, T_SLAM, T_LAND)) : 0;
    const glow = t >= T_LAND ? 26 * Math.exp(-(t - T_LAND) * 4) : 12;
    logoBox.style.opacity = String(seg(t, T_SLAM, T_SLAM + 0.05));
    logoBox.style.width = `${w}px`;
    logoBox.style.transform = `translate(${lx - w / 2 + sx * (1 - h)}px, ${ly + sy * (1 - h)}px) translateY(-50%) scale(${s})`;
    logoBox.style.filter = `blur(${blur.toFixed(2)}px) drop-shadow(0 0 ${glow.toFixed(1)}px rgba(255,255,255,0.7))`;
    const bp = seg(t, T_LAND + 0.06, T_LAND + 0.34);
    brackets.forEach((b, i) => {
      const dx = (i % 2 ? 1 : -1) * 420 * (1 - easeOutBack(bp)), dy = (i < 2 ? -1 : 1) * 180 * (1 - easeOutBack(bp));
      b.style.transform = `translate(${dx}px, ${dy}px)`;
      b.style.opacity = String(bp > 0 ? 1 : 0);
      b.style.strokeWidth = bp >= 1 && t < T_LAND + 0.5 ? String(t < T_LAND + 0.42 ? 11 : 7) : '';
    });
    fades.forEach((f) => (f.style.opacity = String(seg(t, T_LAND + 0.3, T_LAND + 0.5) * (f.classList.contains('r') ? 0.65 : 1))));
    if (shine) shine.style.transform = `translateX(${-260 + 1400 * easeInOut(seg(t, T_LAND + 0.45, T_LAND + 0.95))}px)`;
    root.style.background = 'transparent';
    canvas.style.opacity = String(1 - h);
    menu.style.opacity = String(h);
  };

  let start = performance.now();
  let raf = 0;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
    window.removeEventListener('pointerdown', skip, true);
    window.removeEventListener('keydown', skip, true);
    root.remove();
    target.style.visibility = '';
    menu.style.opacity = '';
    menu.style.pointerEvents = '';
  };
  // Skipping fades straight to the menu.
  function skip() {
    if (done || root.classList.contains('skip')) return;
    root.classList.add('skip');
    menu.style.transition = 'opacity 0.25s';
    menu.style.opacity = '1';
    window.setTimeout(() => { menu.style.transition = ''; finish(); }, 260);
  }
  window.addEventListener('pointerdown', skip, true);
  window.addEventListener('keydown', skip, true);

  if (step) {
    // Recording hook: window.__sfIntro(t) draws the frame at t seconds.
    (window as unknown as { __sfIntro: (t: number) => void }).__sfIntro = (t: number) => { if (t >= T_END) finish(); else draw(t); };
    draw(0);
    return;
  }
  const tick = (now: number) => {
    const t = (now - start) / 1000;
    if (t >= T_END) { finish(); return; }
    if (!root.classList.contains('skip')) draw(t);
    raf = requestAnimationFrame(tick);
  };
  start = performance.now();
  raf = requestAnimationFrame(tick);
}

/** Whether to play the reveal: not for reduced motion, bots, or automated browsers (unless ?intro forces it). */
export function wantLogoIntro(): boolean {
  const q = new URLSearchParams(location.search);
  if (q.has('intro') || q.has('introstep')) return true;
  if (q.has('bot') || navigator.webdriver) return false;
  return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
