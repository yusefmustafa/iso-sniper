import { UI_FONT } from './uiFont';

/**
 * Looks for the power-up pads and their countdown (design jam, yusef 2026-12-05: the first pad was
 * "a bit plain" and read as a sniper scope). Each look is drawn flat on a canvas that lies on the
 * floor (render/powerups.ts), so none of them can read as cover. F2 'Power-up pad look' flips
 * through them; 'clock' (grey floor circle + a floating progress ring, powerups.ts) is the default, 'scope' is the first look, kept as meshes in powerups.ts.
 *
 * The canvas is PAD_CANVAS_M meters across; the pad itself is about PAD_R_M in radius, and the
 * extra room is for marks that start outside it (chevrons). Up on the canvas points away from the
 * camera, so numerals read upright.
 */
export type PadLook = 'clock' | 'hexagon' | 'wipe' | 'scope' | 'hex' | 'pips' | 'chevrons' | 'fill' | 'count';
export const PAD_LOOKS: { value: PadLook; label: string }[] = [
  { value: 'clock', label: 'Floating clock (default)' },
  { value: 'hexagon', label: 'Floating hexagon' },
  { value: 'wipe', label: 'Grey circle fill on the floor' },
  { value: 'scope', label: 'Ring (first look)' },
  { value: 'hex', label: 'A: Hex segments' },
  { value: 'pips', label: 'B: Diamond + 3 pips' },
  { value: 'chevrons', label: 'C: Closing chevrons' },
  { value: 'fill', label: 'D: Charge fill' },
  { value: 'count', label: 'E: Floor numbers' },
];

export const PAD_CANVAS_M = 3.8;
export const PAD_PX = 256;
const PAD_R_M = 1.05;
const S = PAD_PX / PAD_CANVAS_M; // px per meter
const C = PAD_PX / 2;
const R = PAD_R_M * S;

export interface PadDraw {
  counting: boolean;
  t: number; // countdown 0..1
  secsLeft: number; // 3, 2, 1 while counting
  beat: number; // 0..1, a pulse as each second turns over
  held: boolean; // a power-up sits on it
  time: number; // seconds, for idle shimmer
  next?: boolean; // the next power-up comes to this pad (its whole wait, not only the countdown)
  whole?: number; // 0..1 over that whole wait
}

const DARK = 'rgba(8,8,10,0.74)';
const EDGE = 'rgba(0,0,0,0.55)'; // a dark edge under white marks, so they read on bright floors too
const WHITE = '#ffffff';
const dim = (a: number) => `rgba(255,255,255,${a.toFixed(3)})`;

function poly(g: CanvasRenderingContext2D, n: number, r: number, rot: number) {
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    const x = C + Math.cos(a) * r, y = C + Math.sin(a) * r;
    if (i) g.lineTo(x, y); else g.moveTo(x, y);
  }
  g.closePath();
}

function roundRect(g: CanvasRenderingContext2D, half: number, rad: number) {
  g.beginPath();
  g.roundRect(C - half, C - half, half * 2, half * 2, rad);
}

/** Stroke the current path white over a wider dark edge. */
function inked(g: CanvasRenderingContext2D, color: string, width: number) {
  g.strokeStyle = EDGE; g.lineWidth = width + 6; g.stroke();
  g.strokeStyle = color; g.lineWidth = width; g.stroke();
}

/** A small four-point sparkle in the middle of an empty pad: something good comes here. */
function sparkle(g: CanvasRenderingContext2D, size: number, a: number) {
  g.save(); g.translate(C, C);
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? size * 0.28 : size;
    const ang = (i / 8) * Math.PI * 2 - Math.PI / 2;
    if (i) g.lineTo(Math.cos(ang) * r, Math.sin(ang) * r); else g.moveTo(Math.cos(ang) * r, Math.sin(ang) * r);
  }
  g.closePath();
  g.fillStyle = EDGE; g.lineWidth = 6; g.strokeStyle = EDGE; g.stroke();
  g.fillStyle = dim(a); g.fill();
  g.restore();
}

/** A soft white glow under the pad while it counts down, brighter as it nears zero. */
function glow(g: CanvasRenderingContext2D, a: number) {
  if (a <= 0) return;
  const rg = g.createRadialGradient(C, C, R * 0.4, C, C, R * 1.75);
  rg.addColorStop(0, dim(0.55 * a)); rg.addColorStop(1, dim(0));
  g.fillStyle = rg; g.fillRect(0, 0, PAD_PX, PAD_PX);
}

/** Draw one pad. Clears the canvas first. */
export function drawPad(g: CanvasRenderingContext2D, look: PadLook, d: PadDraw) {
  g.clearRect(0, 0, PAD_PX, PAD_PX);
  g.lineJoin = 'round';
  const idle = d.held ? 0.85 : 0.6 + 0.12 * Math.sin(d.time * 2);
  if (d.counting) glow(g, 0.25 + 0.6 * d.t * d.t + 0.3 * d.beat);
  const spark = !d.counting && !d.held;
  switch (look) {
    case 'hex': {
      // A hexagonal plate ringed by six thick segments; the countdown lights them one by one, two a second.
      const r = R * 1.02, w = 15;
      poly(g, 6, r, -Math.PI / 2);
      g.fillStyle = DARK; g.fill();
      const lit = d.counting ? Math.floor(d.t * 6 + 1e-6) : 0;
      for (let i = 0; i < 6; i++) {
        const a0 = -Math.PI / 2 + (i / 6) * Math.PI * 2 + 0.07, a1 = a0 + Math.PI / 3 - 0.14;
        g.beginPath();
        g.moveTo(C + Math.cos(a0) * r, C + Math.sin(a0) * r); g.lineTo(C + Math.cos(a1) * r, C + Math.sin(a1) * r);
        g.lineTo(C + Math.cos(a1) * (r - w), C + Math.sin(a1) * (r - w)); g.lineTo(C + Math.cos(a0) * (r - w), C + Math.sin(a0) * (r - w));
        g.closePath();
        g.fillStyle = d.counting ? (i < lit ? WHITE : 'rgba(255,255,255,0.12)') : dim(idle);
        g.fill();
      }
      if (d.counting) { poly(g, 6, r * 0.66, -Math.PI / 2); g.fillStyle = dim(0.1 + 0.4 * d.t * d.t + 0.15 * d.beat); g.fill(); }
      if (spark) sparkle(g, R * 0.32, idle);
      break;
    }
    case 'pips': {
      // A diamond plate with three pips below it; the pips go out 3, 2, 1, then the diamond flashes.
      const r = R * 0.95;
      poly(g, 4, r, -Math.PI / 2);
      g.fillStyle = DARK; g.fill();
      inked(g, d.counting ? WHITE : dim(idle), d.counting ? 9 : 7);
      poly(g, 4, r * 0.55, -Math.PI / 2);
      g.fillStyle = d.counting ? dim(0.12 + 0.5 * d.t * d.t + 0.2 * d.beat) : dim(d.held ? 0.18 : 0.08); g.fill();
      const on = d.counting ? Math.max(0, Math.min(3, d.secsLeft)) : 0;
      for (let i = 0; i < 3; i++) {
        const x = C + (i - 1) * 26, y = C + r + 24;
        g.beginPath(); g.arc(x, y, 12, 0, Math.PI * 2);
        g.fillStyle = DARK; g.fill();
        g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2);
        g.fillStyle = d.counting ? (i < on ? WHITE : dim(0.18)) : dim(0.25);
        g.fill();
      }
      if (spark) sparkle(g, R * 0.3, idle);
      break;
    }
    case 'chevrons': {
      // A rounded square plate; four chevrons point in at it from outside and close in as it counts down.
      const half = R * 0.82;
      roundRect(g, half, 16);
      g.fillStyle = DARK; g.fill();
      inked(g, d.counting ? dim(0.95) : dim(idle), 7);
      if (d.counting) { roundRect(g, half * 0.55, 10); g.fillStyle = dim(0.1 + 0.45 * d.t * d.t); g.fill(); }
      if (spark) sparkle(g, R * 0.32, idle);
      const far = half + 52, near = half + 14;
      const dist = d.counting ? far + (near - far) * d.t : near;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        g.save(); g.translate(C, C); g.rotate(a);
        g.beginPath();
        g.moveTo(dist + 18, -20); g.lineTo(dist, 0); g.lineTo(dist + 18, 20);
        g.lineCap = 'round';
        inked(g, d.counting ? WHITE : dim(idle * 0.7), d.counting ? 10 : 6);
        g.restore();
      }
      break;
    }
    case 'fill': {
      // A charge plate: a white level rises up it over the countdown, a bright line on top.
      const half = R * 0.8;
      roundRect(g, half, 22);
      g.fillStyle = DARK; g.fill();
      g.save(); roundRect(g, half - 6, 17); g.clip();
      const lvl = d.counting ? d.t : 0;
      const top = C + (half - 6) - lvl * (half - 6) * 2;
      g.fillStyle = dim(0.35 + 0.2 * d.beat); g.fillRect(0, top, PAD_PX, PAD_PX);
      if (d.counting) { g.fillStyle = WHITE; g.fillRect(0, top - 3, PAD_PX, 6); }
      g.restore();
      roundRect(g, half, 22);
      inked(g, d.counting ? WHITE : dim(idle), 7);
      // Three notches up its side, one a second, like a gauge.
      for (let k = 1; k <= 2; k++) { const y = C + half - (k / 3) * half * 2; g.fillStyle = d.counting && d.t * 3 >= k ? WHITE : dim(0.5); g.fillRect(C + half - 4, y - 3, 18, 6); g.fillRect(C - half - 14, y - 3, 18, 6); }
      if (spark) sparkle(g, R * 0.32, idle);
      break;
    }
    case 'count': {
      // A hex plate with the seconds left painted big on it (3, 2, 1), each number popping in.
      const r = R * 1.0;
      poly(g, 6, r, 0);
      g.fillStyle = DARK; g.fill();
      inked(g, d.counting ? WHITE : dim(idle), 7);
      if (d.counting) {
        const n = Math.max(1, Math.min(3, d.secsLeft));
        const pop = 1 + 0.25 * d.beat;
        g.save(); g.translate(C, C + 6); g.scale(pop, pop);
        g.font = `700 ${Math.round(R * 1.45)}px ${UI_FONT}`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.lineWidth = 8; g.strokeStyle = EDGE; g.strokeText(String(n), 0, 0);
        g.fillStyle = WHITE; g.fillText(String(n), 0, 0);
        g.restore();
      } else if (spark) sparkle(g, R * 0.34, idle);
      break;
    }
    case 'clock':
    case 'hexagon':
    case 'wipe': {
      // 'wipe' (yusef 2026-12-05): a plain flat grey circle that fills round like a clock hand
      // over the whole wait for this pad's next power-up; full, it becomes the power-up.
      // 'clock' (yusef later, the pick): the same grey circle with no fill; the progress is a ring
      // floating in the air where the power-up will appear (powerups.ts, drawFloatRing).
      const r = R * 0.98;
      const hex = look === 'hexagon';
      const disc = (rr: number) => { g.beginPath(); if (hex) hexPath(g, C, C, rr, 0); else g.arc(C, C, rr, 0, Math.PI * 2); };
      disc(r + 3);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fill(); // a thin dark edge: reads on bright floors
      disc(r);
      g.fillStyle = 'rgba(92,94,100,0.62)'; g.fill();
      const f = look !== 'wipe' ? 0 : d.held ? 1 : d.next ? d.whole ?? 0 : 0;
      if (f > 0) {
        g.beginPath(); g.moveTo(C, C);
        g.arc(C, C, r, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2);
        g.closePath();
        g.fillStyle = d.held ? 'rgba(205,207,212,0.55)' : 'rgba(215,217,222,0.85)'; g.fill();
      }
      break;
    }
    case 'scope': break;
  }
}

/**
 * The floating progress meter ('clock' and 'hexagon' looks). 'clock' (default): a ring whose white arc
 * runs clockwise from the top. 'hexagon' (tried 2026-12-05, yusef went back to circles and made
 * every badge a circle): a pointy-top hexagon, its edge drawn clockwise from the top point.
 */
export const FLOAT_PX = 128;
export function drawFloatRing(g: CanvasRenderingContext2D, f: number, hex = false) {
  const c = FLOAT_PX / 2, r = FLOAT_PX * (hex ? 0.39 : 0.4), w = FLOAT_PX * 0.085;
  g.clearRect(0, 0, FLOAT_PX, FLOAT_PX);
  g.lineCap = 'butt'; g.lineJoin = 'round';
  if (!hex) {
    // yusef 2026-12-05: "like a clock, not just the border": a grey face that fills white as a
    // pie wiping round from 12 o'clock, with a thin rim.
    g.beginPath(); g.arc(c, c, r + 4, 0, Math.PI * 2);
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fill(); // dark edge: reads on bright floors and skies
    g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2);
    g.fillStyle = 'rgba(110,112,118,0.7)'; g.fill();
    if (f > 0) {
      g.beginPath(); g.moveTo(c, c);
      g.arc(c, c, r, -Math.PI / 2, -Math.PI / 2 + Math.min(1, f) * Math.PI * 2);
      g.closePath();
      g.fillStyle = 'rgba(238,239,242,0.95)'; g.fill();
    }
    g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2);
    g.lineWidth = 3; g.strokeStyle = 'rgba(240,241,244,0.9)'; g.stroke();
    return;
  }
  const path = () => { g.beginPath(); if (hex) hexPath(g, c, c, r, 0); else g.arc(c, c, r, -Math.PI / 2, Math.PI * 1.5); };
  path();
  g.setLineDash([]);
  g.lineWidth = w + 6; g.strokeStyle = 'rgba(0,0,0,0.45)'; g.stroke(); // dark edge: reads on bright floors and skies
  g.lineWidth = w; g.strokeStyle = 'rgba(120,122,128,0.75)'; g.stroke();
  if (f > 0) {
    const len = hex ? 6 * r : 2 * Math.PI * r; // a regular hexagon's side = its radius
    path();
    g.setLineDash([Math.min(1, f) * len, len + 1]);
    g.strokeStyle = 'rgba(240,241,244,0.98)'; g.stroke();
    g.setLineDash([]);
  }
}

/** A pointy-top hexagon path (rot turns it), from the top point clockwise, closed. */
function hexPath(g: CanvasRenderingContext2D, x: number, y: number, r: number, rot: number) {
  for (let i = 0; i <= 6; i++) {
    const a = -Math.PI / 2 + rot + (i / 6) * Math.PI * 2;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.closePath();
}
