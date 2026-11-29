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
 *   Phase (circle): a little ghost zipping along.
 *   FMJ (hexagon): a bullet bursting through a brick wall.
 *   Shotgun (rounded square): three shells fanned out.
 *   Ricochet (diamond): a shot bouncing off a wall with a boing.
 *   Tripwire (warning triangle): a boot catching a wire.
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

  if (kind === 'phase') {
    // Speed streaks behind it, then the ghost leaning into the dash.
    for (const [y, x0, a] of [[106, 52, 0.55], [136, 42, 0.85], [166, 56, 0.55]] as const) {
      g.globalAlpha = a; line([[x0, y], [x0 + 30, y]], '#ffffff', 10); g.globalAlpha = 1;
    }
    g.save();
    g.translate(146, 136); g.rotate(0.22);
    sticker(() => {
      g.beginPath();
      g.moveTo(-46, 52); g.lineTo(-46, -8);
      g.arc(0, -8, 46, Math.PI, 0);
      g.lineTo(46, 52);
      // wavy tail
      g.quadraticCurveTo(38, 66, 30, 52); g.quadraticCurveTo(22, 38, 14, 52); g.quadraticCurveTo(6, 66, -2, 52);
      g.quadraticCurveTo(-10, 38, -18, 52); g.quadraticCurveTo(-26, 66, -34, 52); g.quadraticCurveTo(-40, 42, -46, 52);
      g.closePath();
    });
    g.fillStyle = INK;
    g.beginPath(); g.ellipse(-4, -10, 8, 12, 0, 0, Math.PI * 2); g.ellipse(24, -10, 8, 12, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(-2, -14, 3, 0, Math.PI * 2); g.arc(26, -14, 3, 0, Math.PI * 2); g.fill();
    g.fillStyle = shade(col, 0.2); // little blush
    g.beginPath(); g.ellipse(-16, 8, 7, 4, 0, 0, Math.PI * 2); g.ellipse(36, 8, 7, 4, 0, 0, Math.PI * 2); g.fill();
    g.restore();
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
    // Three shells fanned out like a hand of cards.
    for (const a of [-0.24, 0.24, 0]) {
      g.save(); g.translate(128, 330); g.rotate(a);
      sticker(() => { g.beginPath(); g.roundRect(-20, -272, 40, 108, [16, 16, 4, 4]); }, '#ffffff');
      sticker(() => { g.beginPath(); g.roundRect(-23, -170, 46, 36, 4); }, '#ffd36b');
      g.fillStyle = INK; g.fillRect(-25, -146, 50, 7);
      g.strokeStyle = shade(col, -0.2); g.lineWidth = 5; // crimp lines
      g.beginPath(); g.moveTo(-10, -266); g.lineTo(-5, -254); g.moveTo(10, -266); g.lineTo(5, -254); g.stroke();
      g.restore();
    }
  } else if (kind === 'ricochet') {
    // A wall at the bottom, the shot coming in and springing back up, with a boing star.
    sticker(() => { g.beginPath(); g.roundRect(58, 172, 140, 22, 8); }, '#d6dbe4');
    line([[78, 84], [128, 160], [182, 84]], '#ffffff', 16);
    sticker(() => { g.beginPath(); g.moveTo(200, 56); g.lineTo(158, 74); g.lineTo(192, 104); g.closePath(); }, '#ffffff', 11);
    // Bounce star
    g.save(); g.translate(128, 158);
    sticker(() => {
      g.beginPath();
      for (let i = 0; i < 10; i++) { const r = i % 2 ? 11 : 26, a = -Math.PI / 2 + (i / 10) * Math.PI * 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      g.closePath();
    }, '#fff27a', 9);
    g.restore();
    // Motion arcs by the incoming leg
    g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.globalAlpha = 0.8;
    g.beginPath(); g.arc(68, 118, 16, -2.2, -0.9); g.stroke();
    g.beginPath(); g.arc(196, 136, 16, -2.3, -1.0); g.stroke();
    g.globalAlpha = 1;
  } else {
    // Warning-sign triangle: two stakes, a taut wire, and a boot tripping over it.
    const wireY = 190;
    for (const x of [64, 192]) sticker(() => { g.beginPath(); g.roundRect(x - 7, wireY - 20, 14, 30, 4); }, '#d6dbe4', 9);
    g.strokeStyle = INK; g.lineWidth = 12;
    g.beginPath(); g.moveTo(64, wireY - 10); g.quadraticCurveTo(140, wireY + 4, 192, wireY - 10); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 5; g.stroke();
    // The boot: tipped forward, toe caught on the wire.
    g.save(); g.translate(122, 140); g.rotate(0.38);
    sticker(() => {
      g.beginPath();
      g.moveTo(-24, -50); g.lineTo(8, -50); g.lineTo(8, -4);
      g.quadraticCurveTo(44, -4, 50, 14); g.lineTo(50, 22); g.lineTo(-28, 22); g.lineTo(-28, -10); g.closePath();
    }, '#ffffff', 11);
    g.fillStyle = INK;
    g.beginPath(); g.roundRect(-32, 18, 86, 12, 4); g.fill(); // chunky sole
    g.fillRect(-26, -48, 32, 8); // cuff
    g.strokeStyle = INK; g.lineWidth = 4; // laces
    g.beginPath(); for (const y of [-28, -16]) { g.moveTo(-2, y); g.lineTo(14, y + 6); } g.moveTo(16, -2); g.lineTo(26, 6); g.stroke();
    g.restore();
    // Little shock lines and a surprised "!".
    g.strokeStyle = '#ffffff'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(186, 140); g.lineTo(196, 130); g.moveTo(190, 158); g.lineTo(204, 156); g.stroke();
    g.font = '900 44px system-ui, sans-serif'; g.textAlign = 'center'; g.lineWidth = 9; g.strokeStyle = INK;
    g.strokeText('!', 82, 132); g.fillStyle = '#fff27a'; g.fillText('!', 82, 132);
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
