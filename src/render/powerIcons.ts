import { config } from '../config';
import type { PowerupKind } from '../sim/types';

/** Each power-up's color: the bubble, its icon, the pickup burst and the chip over your head. */
export const POWERUP_COLORS: Record<PowerupKind, number> = { phase: 0x6fe7ff, fmj: 0xffc24a, shotgun: 0xff6b4a, ricochet: 0x8dff5a, tripwire: 0xd27bff };
export const POWERUP_NAMES: Record<PowerupKind, string> = { phase: 'PHASE', fmj: 'FMJ', shotgun: 'SHOTGUN', ricochet: 'RICOCHET', tripwire: 'TRIPWIRE' };

/** How many uses a fresh pickup gives (the pips in the HUD). */
export const powerupUses = (kind: PowerupKind) => Math.max(1, Math.round(
  kind === 'phase' ? config.phaseCharges : kind === 'fmj' ? config.fmjShots : kind === 'shotgun' ? config.shotgunShots
    : kind === 'ricochet' ? config.ricochetShots : config.tripwireShots));

/** One line on what it does, for the pickup pop-up and the HUD card. */
export function powerupTagline(kind: PowerupKind): string {
  const n = powerupUses(kind);
  const s = (w: string) => (n === 1 ? w : `${w}s`);
  if (kind === 'phase') return n === 1 ? 'Your next roll blinks' : `Next ${n} rolls blink`;
  if (kind === 'fmj') return `Next ${n} ${s('shot')} punch through cover`;
  if (kind === 'shotgun') return `${n} close-range ${n === 1 ? 'blast' : 'blasts'}`;
  if (kind === 'ricochet') return `Next ${n} ${s('shot')} bounce off walls`;
  return n === 1 ? 'Next shot strings a deadly wire' : `Next ${n} shots string deadly wires`;
}

const css = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;
const cache = new Map<PowerupKind, HTMLCanvasElement>();

/**
 * The icon inside each bubble, drawn on a 128 px canvas (transparent around it).
 *   Phase: three chevrons, the back two fading like afterimages.
 *   FMJ: a bullet punching through a wall.
 *   Shotgun: a shell.
 *   Ricochet: a shot glancing off a wall in a V.
 *   Tripwire: a wire pulled taut between two spikes.
 */
export function bubbleIconCanvas(kind: PowerupKind): HTMLCanvasElement {
  const hit = cache.get(kind);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const color = css(POWERUP_COLORS[kind]);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.shadowColor = color;
  g.shadowBlur = 10;
  if (kind === 'phase') {
    const chevron = (x: number, alpha: number) => {
      g.globalAlpha = alpha;
      g.strokeStyle = alpha > 0.9 ? '#ffffff' : color;
      g.lineWidth = 15;
      g.beginPath(); g.moveTo(x - 17, 32); g.lineTo(x + 15, 64); g.lineTo(x - 17, 96); g.stroke();
    };
    chevron(38, 0.3);
    chevron(62, 0.6);
    chevron(88, 1);
    g.globalAlpha = 1;
  } else if (kind === 'fmj') {
    // Wall: a grey slab with a crack where the bullet comes through.
    g.shadowBlur = 0;
    g.fillStyle = '#8f96a3';
    g.fillRect(52, 18, 18, 92);
    g.strokeStyle = '#2a2e36'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(52, 50); g.lineTo(60, 58); g.lineTo(54, 66); g.moveTo(70, 46); g.lineTo(62, 56); g.lineTo(70, 64); g.stroke();
    g.shadowBlur = 10;
    // Bullet, nose out the far side: brass case, copper jacket.
    g.fillStyle = color;
    g.fillRect(14, 50, 44, 28);
    g.fillStyle = '#e07a3a';
    g.beginPath(); g.moveTo(58, 50); g.lineTo(92, 50); g.quadraticCurveTo(118, 56, 118, 64); g.quadraticCurveTo(118, 72, 92, 78); g.lineTo(58, 78); g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.globalAlpha = 0.5;
    g.fillRect(16, 53, 98, 5);
    g.globalAlpha = 1;
    g.fillStyle = '#7a5a1e';
    g.fillRect(14, 50, 6, 28);
  } else if (kind === 'ricochet') {
    // Wall along the bottom, a bullet path coming down into it and bouncing back up.
    g.shadowBlur = 0;
    g.fillStyle = '#8f96a3';
    g.fillRect(14, 96, 100, 14);
    g.shadowBlur = 10;
    g.strokeStyle = color; g.lineWidth = 12;
    g.setLineDash([]);
    g.beginPath(); g.moveTo(18, 24); g.lineTo(64, 90); g.lineTo(106, 30); g.stroke();
    // Arrow head on the outgoing leg.
    g.fillStyle = color;
    g.beginPath(); g.moveTo(114, 18); g.lineTo(92, 30); g.lineTo(110, 44); g.closePath(); g.fill();
    // Spark where it hit.
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(64, 90, 7, 0, Math.PI * 2); g.fill();
  } else if (kind === 'tripwire') {
    // Two spikes in the ground and a glowing wire strung low between them.
    g.shadowBlur = 0;
    g.fillStyle = '#c9ced8';
    for (const x of [22, 106]) {
      g.beginPath(); g.moveTo(x - 9, 98); g.lineTo(x + 9, 98); g.lineTo(x, 112); g.closePath(); g.fill();
      g.fillRect(x - 6, 58, 12, 42);
      g.fillStyle = '#7b8190'; g.fillRect(x - 9, 54, 18, 8); g.fillStyle = '#c9ced8';
    }
    g.shadowBlur = 14;
    g.strokeStyle = color; g.lineWidth = 7;
    g.beginPath(); g.moveTo(22, 74); g.lineTo(106, 74); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(22, 74); g.lineTo(106, 74); g.stroke();
    // A spark running along it.
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(70, 74, 7, 0, Math.PI * 2); g.fill();
  } else {
    // A shell, tilted: color hull, brass head, crimped top.
    g.save();
    g.translate(64, 64);
    g.rotate(-Math.PI / 4);
    g.fillStyle = color;
    g.fillRect(-18, -46, 36, 66);
    g.fillStyle = '#ffd36b';
    g.fillRect(-20, 20, 40, 26);
    g.fillStyle = '#b88a2a';
    g.fillRect(-22, 40, 44, 8);
    g.strokeStyle = '#ffffff'; g.globalAlpha = 0.55; g.lineWidth = 4;
    g.beginPath(); g.moveTo(-9, -40); g.lineTo(-9, 16); g.stroke();
    g.globalAlpha = 1;
    g.strokeStyle = '#7a2a1a'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(-18, -46); g.lineTo(0, -36); g.lineTo(18, -46); g.stroke();
    g.restore();
  }
  cache.set(kind, c);
  return c;
}


/** Lighten (amt > 0) or darken (amt < 0) a color, amt in -1..1. */
const shade = (hex: number, amt: number) => {
  const ch = (v: number) => Math.round(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt));
  return `rgb(${ch(hex >> 16)},${ch((hex >> 8) & 255)},${ch(hex & 255)})`;
};

const INK = '#191c24'; // the sticker outline
const badgeCache = new Map<PowerupKind, HTMLCanvasElement>();
const urls = new Map<PowerupKind, string>();

/**
 * The badge: a chunky sticker in the power-up's color, each kind its own shape so they differ
 * even without color, with a bold white picture in a dark outline. 256 px, transparent around it.
 *   Phase (circle): a stick figure sprinting.
 *   FMJ (hexagon): a bullet bursting through a brick wall.
 *   Shotgun (rounded square): a double-barrel shotgun.
 *   Ricochet (diamond): a 45 degree angle with its arc, a bullet at the end.
 *   Tripwire (warning triangle): a spy gadget, a laser emitter beaming to a receiver.
 */
export function badgeCanvas(kind: PowerupKind): HTMLCanvasElement {
  const hit = badgeCache.get(kind);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const col = POWERUP_COLORS[kind];
  g.lineJoin = 'round';
  g.lineCap = 'round';

  // ---- the badge shape
  const shape = (inset: number) => {
    g.beginPath();
    if (kind === 'phase') g.arc(128, 128, 112 - inset, 0, Math.PI * 2);
    else if (kind === 'fmj') poly(6, 116 - inset, Math.PI / 6, 26);
    else if (kind === 'shotgun') g.roundRect(20 + inset, 20 + inset, 216 - inset * 2, 216 - inset * 2, 48 - inset * 0.5);
    else if (kind === 'ricochet') poly(4, 122 - inset, 0, 30);
    else poly(3, 132 - inset, -Math.PI / 2, 30, 150);
    g.closePath();
  };
  /** A rounded regular polygon centered on (128, cy). */
  function poly(n: number, r: number, rot: number, round: number, cy = 128) {
    const pts = Array.from({ length: n }, (_, i) => [128 + Math.cos(rot + (i / n) * Math.PI * 2) * r, cy + Math.sin(rot + (i / n) * Math.PI * 2) * r]);
    const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const start = mid(pts[n - 1], pts[0]);
    g.moveTo(start[0], start[1]);
    for (let i = 0; i < n; i++) g.arcTo(pts[i][0], pts[i][1], ...(mid(pts[i], pts[(i + 1) % n]) as [number, number]), round);
  }
  // Drop shadow, dark outline, white rim, then the colored face with a soft gradient.
  g.save();
  g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 10; g.shadowOffsetY = 5;
  shape(0); g.fillStyle = INK; g.fill();
  g.restore();
  shape(7); g.fillStyle = '#ffffff'; g.fill();
  shape(15);
  const grad = g.createLinearGradient(0, 30, 0, 230);
  grad.addColorStop(0, shade(col, 0.2)); grad.addColorStop(0.5, shade(col, -0.05)); grad.addColorStop(1, shade(col, -0.42));
  g.fillStyle = grad; g.fill();
  // Gloss: a soft white sheen across the top.
  g.save();
  shape(15); g.clip();
  g.fillStyle = 'rgba(255,255,255,0.22)';
  g.beginPath(); g.ellipse(100, 40, 120, 62, -0.25, 0, Math.PI * 2); g.fill();
  g.restore();

  // ---- the picture: white shapes with a thick dark outline (stroke first, fill on top)
  const sticker = (path: () => void, fill = '#ffffff', w = 13) => {
    path(); g.strokeStyle = INK; g.lineWidth = w; g.stroke();
    path(); g.fillStyle = fill; g.fill();
  };
  const line = (pts: number[][], color: string, w: number) => {
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) g.lineTo(p[0], p[1]);
    g.strokeStyle = INK; g.lineWidth = w + 12; g.stroke();
    g.strokeStyle = color; g.lineWidth = w; g.stroke();
  };

  /** Thick limbs: every outline first, then every white stroke, so joints don't show seams. */
  const limbs = (paths: number[][][], w: number) => {
    for (const [pass, color, lw] of [[0, INK, w + 12], [1, '#ffffff', w]] as const) {
      void pass;
      g.strokeStyle = color; g.lineWidth = lw;
      for (const pts of paths) { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const q of pts.slice(1)) g.lineTo(q[0], q[1]); g.stroke(); }
    }
  };
  if (kind === 'phase') {
    // A stick figure in a flat-out sprint, with speed streaks behind it.
    for (const [y, x0, a] of [[96, 46, 0.5], [128, 38, 0.85], [160, 50, 0.5]] as const) {
      g.globalAlpha = a; line([[x0, y], [x0 + 26, y]], '#ffffff', 10); g.globalAlpha = 1;
    }
    limbs([
      [[148, 88], [124, 140]], // torso, leaning into the run
      [[142, 100], [166, 118], [186, 100]], // front arm
      [[142, 100], [114, 108], [96, 128]], // back arm
      [[124, 140], [156, 154], [150, 196]], // front leg
      [[124, 140], [104, 170], [72, 166]], // back leg kicked up
    ], 15);
    sticker(() => { g.beginPath(); g.arc(158, 66, 21, 0, Math.PI * 2); }, '#ffffff', 12);
  } else if (kind === 'fmj') {
    // A brick wall with the bullet's nose bursting out of it and chunks flying.
    const wall = () => { g.beginPath(); g.roundRect(118, 52, 44, 152, 6); };
    sticker(wall, '#c96f4e');
    g.strokeStyle = INK; g.lineWidth = 4;
    g.beginPath();
    for (let y = 52 + 25; y < 204; y += 25) { g.moveTo(118, y); g.lineTo(162, y); }
    for (let i = 0, y = 52; y < 204; y += 25, i++) { const x = i % 2 ? 132 : 148; g.moveTo(x, y); g.lineTo(x, Math.min(204, y + 25)); }
    g.stroke();
    sticker(() => { // brass case, poking in from the left
      g.beginPath(); g.roundRect(34, 106, 70, 44, 6);
    }, '#ffe08a');
    sticker(() => { // the jacket through the wall
      g.beginPath(); g.moveTo(100, 106); g.lineTo(176, 106); g.quadraticCurveTo(228, 112, 230, 128); g.quadraticCurveTo(228, 144, 176, 150); g.lineTo(100, 150); g.closePath();
    });
    g.fillStyle = INK; g.fillRect(38, 106, 8, 44); // rim
    for (const [x, y, r, a] of [[200, 70, 11, 0.5], [214, 186, 9, -0.6], [186, 196, 7, 0.3], [222, 92, 6, 1]] as const) {
      g.save(); g.translate(x, y); g.rotate(a);
      sticker(() => { g.beginPath(); g.rect(-r, -r * 0.8, r * 2, r * 1.6); }, '#c96f4e', 8);
      g.restore();
    }
  } else if (kind === 'shotgun') {
    // A double-barrel, side on: wooden stock, steel action, two barrels stacked.
    g.save(); g.translate(124, 132); g.rotate(-0.22); g.scale(0.82, 0.82);
    sticker(() => { // stock
      g.beginPath(); g.moveTo(-100, -6); g.lineTo(-40, -14); g.lineTo(-30, 12); g.lineTo(-58, 18); g.quadraticCurveTo(-90, 34, -104, 30); g.closePath();
    }, '#b8733f');
    sticker(() => { g.beginPath(); g.roundRect(-38, -20, 44, 36, 6); }, '#d6dbe4'); // action
    sticker(() => { g.beginPath(); g.arc(-14, 22, 11, 0, Math.PI); }, 'rgba(0,0,0,0)', 7); // trigger guard
    sticker(() => { g.beginPath(); g.roundRect(0, -20, 104, 17, 5); }, '#ffffff'); // top barrel
    sticker(() => { g.beginPath(); g.roundRect(0, -3, 104, 17, 5); }, '#ffffff'); // bottom barrel
    sticker(() => { g.beginPath(); g.roundRect(4, 14, 46, 10, 4); }, '#b8733f', 9); // fore-end
    g.fillStyle = INK; // muzzles
    g.beginPath(); g.arc(102, -11.5, 4.5, 0, Math.PI * 2); g.arc(102, 5.5, 4.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff'; g.globalAlpha = 0.45; g.fillRect(-36, -16, 8, 26); g.globalAlpha = 1; // shine
    g.restore();
  } else if (kind === 'ricochet') {
    // A 45 degree angle with its arc marked, and a bullet riding out along the rising side.
    const vx = 70, vy = 168, len = 72;
    line([[vx, vy], [182, vy]], '#ffffff', 12);
    line([[vx, vy], [vx + len, vy - len]], '#ffffff', 12);
    g.strokeStyle = INK; g.lineWidth = 16;
    g.beginPath(); g.arc(vx, vy, 54, -Math.PI / 4, 0); g.stroke();
    g.strokeStyle = '#fff27a'; g.lineWidth = 8; g.stroke();
    g.save(); g.translate(vx + len, vy - len); g.rotate(-Math.PI / 4); g.scale(0.72, 0.72);
    sticker(() => { g.beginPath(); g.roundRect(2, -13, 22, 26, 3); }, '#ffe08a', 11); // case
    sticker(() => { g.beginPath(); g.moveTo(22, -13); g.lineTo(34, -13); g.quadraticCurveTo(54, -10, 56, 0); g.quadraticCurveTo(54, 10, 34, 13); g.lineTo(22, 13); g.closePath(); }, '#ffffff', 11);
    g.restore();
  } else {
    // Spy gadget: a sleek emitter with an antenna and a red light, a laser beam across to a receiver.
    const y = 168;
    g.save(); // beam glow
    g.shadowColor = '#ffffff'; g.shadowBlur = 14;
    g.strokeStyle = shade(col, 0.5); g.lineWidth = 10;
    g.beginPath(); g.moveTo(116, y); g.lineTo(172, y); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.stroke();
    g.restore();
    line([[96, 140], [108, 92]], '#d6dbe4', 5); // antenna
    sticker(() => { g.beginPath(); g.arc(109, 86, 8, 0, Math.PI * 2); }, '#ff4d5e', 8);
    sticker(() => { g.beginPath(); g.roundRect(64, 140, 52, 52, 12); }, '#2c303b'); // emitter body
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.roundRect(70, 145, 40, 10, 5); g.fill(); // sheen
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 3; // vents
    g.beginPath(); for (const vy of [164, 172, 180]) { g.moveTo(72, vy); g.lineTo(94, vy); } g.stroke();
    sticker(() => { g.beginPath(); g.arc(116, y, 11, 0, Math.PI * 2); }, '#ffffff', 8); // lens
    g.fillStyle = shade(col, 0.2); g.beginPath(); g.arc(116, y, 5.5, 0, Math.PI * 2); g.fill();
    sticker(() => { g.beginPath(); g.roundRect(170, 152, 20, 32, 7); }, '#2c303b', 9); // receiver
    g.fillStyle = '#ff4d5e'; g.beginPath(); g.arc(180, 161, 3.5, 0, Math.PI * 2); g.fill();
  }
  badgeCache.set(kind, c);
  return c;
}

/** The badge as an image URL, for the HTML chips, pop-ups and the HUD card. */
export function iconUrl(kind: PowerupKind): string {
  let u = urls.get(kind);
  if (!u) { u = badgeCanvas(kind).toDataURL(); urls.set(kind, u); }
  return u;
}

/** A white four-point sparkle on a soft glow, for the twinkles around a power-up and its pickup burst. */
let sparkle: HTMLCanvasElement | null = null;
export function sparkleCanvas(): HTMLCanvasElement {
  if (sparkle) return sparkle;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const glow = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  glow.addColorStop(0, 'rgba(255,255,255,0.7)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(32, 2); g.quadraticCurveTo(35, 29, 62, 32); g.quadraticCurveTo(35, 35, 32, 62); g.quadraticCurveTo(29, 35, 2, 32); g.quadraticCurveTo(29, 29, 32, 2);
  g.fill();
  sparkle = c;
  return c;
}

/** A floor name tag: the name in the power-up's color with a dark outline. */
export function nameCanvas(kind: PowerupKind): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '900 38px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(12,14,19,0.9)'; g.lineWidth = 10;
  g.strokeText(POWERUP_NAMES[kind], 128, 34);
  g.fillStyle = shade(POWERUP_COLORS[kind], 0.25);
  g.fillText(POWERUP_NAMES[kind], 128, 34);
  return c;
}
