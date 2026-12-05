import { config } from '../config';
import { usesFor } from '../sim/powerups';
import type { PowerupKind } from '../sim/types';
import { UI_FONT } from './uiFont';
import { settings } from '../settings';

/** Each power-up's color: the bubble, its icon, the pickup burst and the chip over your head. */
export const POWERUP_COLORS: Record<PowerupKind, number> = { phase: 0x6fe7ff, railshot: 0xffd23f, grenade: 0xff6b4a, ricochet: 0x8dff5a, tripwire: 0xd27bff, shield: 0x5b8cff, fpsrail: 0xff9e2c, rocket: 0xff3d7f };
/** The name tag on the floor under a power-up, where a long name would shrink too small to read. */
const FLOOR_NAMES: Partial<Record<PowerupKind, string>> = {}; // (the Grenade Launcher's was GRENADES; it's called that everywhere now, yusef 2026-12-05)
export const POWERUP_NAMES: Record<PowerupKind, string> = { phase: 'PHASE', railshot: 'RAILGUN', grenade: 'GRENADES', ricochet: 'RICOCHET', tripwire: 'TRIPWIRE', shield: 'SHIELD', fpsrail: 'FPS RAILGUN', rocket: 'ROCKET LAUNCHER' };

/** How many uses a fresh pickup gives (the pips in the HUD). */
export const powerupUses = (kind: PowerupKind) => usesFor(kind, config);

/** One line on what it does, for the pickup pop-up and the HUD card. */
export function powerupTagline(kind: PowerupKind): string {
  const n = powerupUses(kind);
  if (kind === 'phase') return n === 1 ? 'Your next roll blinks' : `Next ${n} rolls blink`;
  if (kind === 'railshot') return 'A lethal charge shot that goes through walls';
  if (kind === 'fpsrail') return 'Aim to scope in: first person, can\'t be hit, one lethal beam';
  if (kind === 'grenade') return 'Lob grenades that explode where they land';
  if (kind === 'ricochet') return 'Bullets that bounce off the wall';
  if (kind === 'rocket') return 'Kneel and fire a rocket that blows up everything near it';
  if (kind === 'shield') return n === 1 ? 'Blocks the next hit' : `Blocks the next ${n} hits`;
  return 'A deadly wire trap between walls';
}

const css = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;
const cache = new Map<PowerupKind, HTMLCanvasElement>();

/**
 * The icon inside each bubble, drawn on a 128 px canvas (transparent around it).
 *   Phase: three chevrons, the back two fading like afterimages.
 *   Rail Gun: a fat energy beam blasting through a wall.
 *   Grenade Launcher: a grenade.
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
  } else if (kind === 'fpsrail') {
    // A sniper scope's reticle.
    g.strokeStyle = color; g.lineWidth = 10;
    g.beginPath(); g.arc(64, 64, 42, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 7; g.strokeStyle = '#ffffff';
    g.beginPath(); g.moveTo(64, 14); g.lineTo(64, 48); g.moveTo(64, 80); g.lineTo(64, 114); g.moveTo(14, 64); g.lineTo(48, 64); g.moveTo(80, 64); g.lineTo(114, 64); g.stroke();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(64, 64, 6, 0, Math.PI * 2); g.fill();
  } else if (kind === 'railshot') {
    // Wall: a grey slab, the beam blasting straight through it, glowing where it crosses.
    g.shadowBlur = 0;
    g.fillStyle = '#8f96a3';
    g.fillRect(56, 16, 18, 96);
    g.shadowBlur = 16;
    g.fillStyle = color;
    g.beginPath(); g.roundRect(8, 48, 114, 32, 16); g.fill();
    g.fillStyle = '#fffbe6';
    g.beginPath(); g.roundRect(14, 57, 106, 14, 7); g.fill();
    // The hot spot where it burns through the slab.
    g.fillStyle = '#ffffff';
    g.beginPath(); g.ellipse(65, 64, 12, 22, 0, 0, Math.PI * 2); g.fill();
    // Charge ball at the muzzle end.
    g.fillStyle = color;
    g.beginPath(); g.arc(18, 64, 18, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(18, 64, 9, 0, Math.PI * 2); g.fill();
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
  } else if (kind === 'shield') {
    g.fillStyle = color;
    g.beginPath(); g.moveTo(64, 14); g.lineTo(108, 30); g.quadraticCurveTo(108, 88, 64, 116); g.quadraticCurveTo(20, 88, 20, 30); g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.globalAlpha = 0.5;
    g.beginPath(); g.moveTo(64, 26); g.lineTo(64, 104); g.quadraticCurveTo(32, 82, 32, 38); g.closePath(); g.fill();
    g.globalAlpha = 1;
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
  } else if (kind === 'rocket') {
    // A rocket flying up and right, its fin tail and a white exhaust streak behind it.
    g.save(); g.translate(64, 64); g.rotate(-Math.PI / 4);
    g.strokeStyle = '#ffffff'; g.globalAlpha = 0.6; g.lineWidth = 8;
    g.beginPath(); g.moveTo(-58, 0); g.lineTo(-26, 0); g.stroke(); g.globalAlpha = 1;
    g.fillStyle = color;
    g.beginPath(); g.roundRect(-26, -8, 38, 16, 4); g.fill(); // motor
    g.beginPath(); g.moveTo(10, -16); g.quadraticCurveTo(46, -14, 52, 0); g.quadraticCurveTo(46, 14, 10, 16); g.closePath(); g.fill(); // warhead
    g.beginPath(); g.moveTo(-26, -8); g.lineTo(-36, -20); g.lineTo(-16, -8); g.moveTo(-26, 8); g.lineTo(-36, 20); g.lineTo(-16, 8); g.fill(); // fins
    g.restore();
  } else {
    // A launcher grenade, tilted: a round-nosed slug in the color with a brass base and a band.
    g.save();
    g.translate(64, 64);
    g.rotate(-Math.PI / 4);
    g.fillStyle = color;
    g.beginPath(); g.roundRect(-24, -40, 48, 56, 22); g.fill();
    g.fillStyle = '#ffd36b';
    g.fillRect(-22, 12, 44, 26);
    g.fillStyle = '#b88a2a';
    g.fillRect(-24, 34, 48, 8);
    g.fillStyle = '#7a2a1a';
    g.fillRect(-24, -6, 48, 7);
    g.strokeStyle = '#ffffff'; g.globalAlpha = 0.55; g.lineWidth = 4;
    g.beginPath(); g.moveTo(-12, -30); g.lineTo(-12, 6); g.stroke();
    g.globalAlpha = 1;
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

const DARK = '#0e1016'; // the panel, and cut-outs in the glyphs
const badgeCache = new Map<string, HTMLCanvasElement>(); // keyed kind|shape
const urls = new Map<string, string>();
type BadgeShape = 'circle' | 'shapes';
const badgeKey = (kind: PowerupKind, shape: BadgeShape) => `${kind}|${shape}`;

/**
 * The badge, in the game's own look (like the HUD cards and lasers): a dark panel with a thin
 * glowing edge in the power-up's color and a flat glyph in that color with a soft glow. 256 px,
 * transparent around it. Every panel is a circle, like the pads (yusef 2026-12-05); F2 'Power-up
 * badge shape' brings back the old per-kind shapes:
 *   Phase (circle): a stick figure sprinting.
 *   Rail Gun (hexagon): a twin-rail rifle with coil bands, a white-hot bolt leaving the muzzle.
 *   Grenade Launcher (rounded square): a stubby launcher with a drum, a grenade arcing out of it.
 *   Ricochet (diamond): a 45 degree angle with its arc, a bullet at the end.
 *   Tripwire (triangle): a figure tripping over a taut wire.
 *   Shield (pentagon, point down): a heater shield.
 */
export function badgeCanvas(kind: PowerupKind, outline: BadgeShape = settings.badgeShape ?? 'circle'): HTMLCanvasElement {
  const hit = badgeCache.get(badgeKey(kind, outline));
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const col = POWERUP_COLORS[kind];
  const fg = shade(col, 0.25); // the glyph
  const soft = css(col);
  g.lineJoin = 'round';
  g.lineCap = 'round';

  // ---- the panel
  const round = outline !== 'shapes';
  const shape = (inset: number) => {
    g.beginPath();
    if (round || kind === 'phase') g.arc(128, 128, 110 - inset, 0, Math.PI * 2);
    else if (kind === 'railshot' || kind === 'fpsrail') poly(6, 116 - inset, Math.PI / 6, 18);
    else if (kind === 'grenade') poly(4, 150 - inset * 1.41, Math.PI / 4, 30);
    else if (kind === 'ricochet') poly(4, 122 - inset, 0, 20);
    else if (kind === 'rocket') poly(8, 116 - inset, Math.PI / 8, 14);
    else if (kind === 'shield') poly(5, 116 - inset, Math.PI / 2, 22, 122);
    else poly(3, 132 - inset, -Math.PI / 2, 20, 150);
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
  shape(6);
  g.fillStyle = 'rgba(14,16,22,0.9)'; g.fill();
  // A faint wash of the color from the middle, then the glowing edge.
  const wash = g.createRadialGradient(128, 120, 0, 128, 128, 120);
  wash.addColorStop(0, `rgba(${col >> 16},${(col >> 8) & 255},${col & 255},0.22)`); wash.addColorStop(1, 'rgba(0,0,0,0)');
  shape(6); g.fillStyle = wash; g.fill();
  g.save();
  g.shadowColor = soft; g.shadowBlur = 14;
  shape(6); g.strokeStyle = soft; g.lineWidth = 6; g.stroke();
  g.restore();

  // ---- the glyph: flat, one color, a soft glow
  g.shadowColor = soft; g.shadowBlur = 12;
  g.fillStyle = fg; g.strokeStyle = fg;
  const stroke = (pts: number[][], w: number, alpha = 1) => {
    g.globalAlpha = alpha; g.lineWidth = w;
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const q of pts.slice(1)) g.lineTo(q[0], q[1]); g.stroke();
    g.globalAlpha = 1;
  };
  /** A bullet pointing along +X from the origin: case then ogive nose. */
  const bullet = (len: number, h: number) => {
    g.beginPath();
    g.rect(0, -h / 2, len * 0.42, h);
    g.moveTo(len * 0.46, -h / 2); g.lineTo(len * 0.62, -h / 2); g.quadraticCurveTo(len, -h * 0.4, len, 0); g.quadraticCurveTo(len, h * 0.4, len * 0.62, h / 2); g.lineTo(len * 0.46, h / 2); g.closePath();
    g.fill();
  };

  if (kind === 'phase') {
    for (const [y, x0, a] of [[100, 50, 0.35], [128, 42, 0.6], [156, 54, 0.35]] as const) stroke([[x0, y], [x0 + 26, y]], 7, a);
    for (const p of [
      [[150, 94], [128, 140]], // torso, leaning into the run
      [[145, 104], [166, 120], [184, 104]], // front arm
      [[145, 104], [120, 112], [104, 130]], // back arm
      [[128, 140], [156, 154], [150, 190]], // front leg
      [[128, 140], [110, 166], [82, 162]], // back leg kicked up
    ]) stroke(p, 11);
    g.beginPath(); g.arc(160, 72, 16, 0, Math.PI * 2); g.fill();
  } else if (kind === 'fpsrail') {
    // A scope reticle: ring, crosshair with a gap, a center dot.
    g.lineWidth = 12;
    g.beginPath(); g.arc(128, 128, 62, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 8;
    g.beginPath(); g.moveTo(128, 46); g.lineTo(128, 108); g.moveTo(128, 148); g.lineTo(128, 210); g.moveTo(46, 128); g.lineTo(108, 128); g.moveTo(148, 128); g.lineTo(210, 128); g.stroke();
    g.beginPath(); g.arc(128, 128, 9, 0, Math.PI * 2); g.fill();
  } else if (kind === 'railshot') {
    // A rail gun firing: a long rifle whose barrel is two parallel rails wrapped in coil bands,
    // a white-hot core running between the rails and a bolt leaving the muzzle. Big shapes so
    // it still reads as "gun + beam" at chip size.
    g.save(); g.translate(118, 136); g.rotate(-0.2); g.scale(0.74, 0.74);
    g.beginPath(); // stock
    g.moveTo(-104, -10); g.lineTo(-52, -18); g.lineTo(-48, 16); g.lineTo(-68, 20); g.lineTo(-78, 34); g.lineTo(-106, 32); g.closePath(); g.fill();
    g.beginPath(); g.roundRect(-56, -26, 66, 46, 7); g.fill(); // receiver
    g.beginPath(); g.moveTo(-36, 16); g.lineTo(-16, 16); g.lineTo(-26, 46); g.lineTo(-44, 44); g.closePath(); g.fill(); // grip
    g.beginPath(); g.roundRect(-46, -40, 40, 12, 4); g.fill(); // scope on top
    g.beginPath(); g.roundRect(6, -28, 100, 16, 4); g.roundRect(6, 10, 100, 16, 4); g.fill(); // the two rails
    for (const x of [32, 72]) { g.beginPath(); g.roundRect(x - 8, -36, 16, 70, 4); g.fill(); } // coil bands
    g.shadowBlur = 0; g.fillStyle = DARK; // the slot between the rails
    g.fillRect(4, -12, 104, 22);
    g.beginPath(); g.arc(-24, -3, 8, 0, Math.PI * 2); g.fill(); // charge port on the receiver
    // The white-hot core between the rails, and the bolt leaving the muzzle.
    g.shadowColor = '#ffffff'; g.shadowBlur = 16; g.fillStyle = '#ffffff';
    g.beginPath(); g.roundRect(8, -6, 100, 10, 5); g.fill();
    g.beginPath(); g.arc(-24, -3, 4.5, 0, Math.PI * 2); g.fill();
    // The beam out of the muzzle: a fat glow in the color, a white core, both fading out.
    const fade = (rgb: string) => { const lg = g.createLinearGradient(104, 0, 146, 0); lg.addColorStop(0, `rgba(${rgb},1)`); lg.addColorStop(1, `rgba(${rgb},0)`); return lg; };
    g.shadowColor = soft; g.shadowBlur = 18;
    g.fillStyle = fade(`${col >> 16},${(col >> 8) & 255},${col & 255}`); g.beginPath(); g.roundRect(100, -14, 46, 26, 13); g.fill();
    g.fillStyle = fade('255,255,255'); g.beginPath(); g.roundRect(100, -6, 46, 10, 5); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(108, -1, 6, 17, 0, 0, Math.PI * 2); g.fill(); // muzzle ring
    g.restore();
  } else if (kind === 'grenade') {
    // A grenade launcher tipped up, with a grenade lobbed out of it: dots climbing from the muzzle
    // over the top, the round coming down, and a small landing ring where it will hit. The arc and
    // the ring are what make it read as "lobs" at chip size.
    g.save(); g.translate(104, 168); g.rotate(-0.6); g.scale(0.74, 0.74);
    g.beginPath(); // stock
    g.moveTo(-96, -6); g.lineTo(-44, -14); g.lineTo(-40, 12); g.lineTo(-62, 16); g.lineTo(-72, 30); g.lineTo(-98, 26); g.closePath(); g.fill();
    g.beginPath(); g.roundRect(-46, -22, 56, 34, 6); g.fill(); // receiver
    g.beginPath(); g.moveTo(-30, 10); g.lineTo(-12, 10); g.lineTo(-20, 40); g.lineTo(-38, 38); g.closePath(); g.fill(); // grip
    g.beginPath(); g.roundRect(6, -26, 74, 30, 8); g.fill(); // the fat barrel
    g.beginPath(); g.roundRect(74, -30, 14, 38, 4); g.fill(); // muzzle ring
    g.beginPath(); g.arc(-6, 20, 25, 0, Math.PI * 2); g.fill(); // the drum
    g.shadowBlur = 0; g.fillStyle = DARK;
    g.beginPath(); g.ellipse(88, -11, 4, 12, 0, 0, Math.PI * 2); g.fill(); // the bore
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.3; g.beginPath(); g.arc(-6 + Math.cos(a) * 14.5, 20 + Math.sin(a) * 14.5, 5, 0, Math.PI * 2); g.fill(); } // chambers
    g.beginPath(); g.arc(-6, 20, 4, 0, Math.PI * 2); g.fill();
    g.fillRect(12, -14, 60, 3); // a seam along the barrel
    g.restore();
    // The lob, on a parabola from the muzzle (S) to where it lands (E).
    const S = [150, 114], E = [206, 172], H = 78;
    const at = (u: number) => [S[0] + (E[0] - S[0]) * u, S[1] + (E[1] - S[1]) * u - 4 * H * u * (1 - u)];
    g.save(); g.shadowColor = soft; g.shadowBlur = 8; g.fillStyle = '#ffffff';
    for (let i = 0; i < 7; i++) {
      const [x, y] = at(0.08 + i * 0.085);
      g.globalAlpha = 0.35 + 0.1 * i;
      g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    g.restore();
    // The landing ring.
    g.save(); g.lineWidth = 5; g.strokeStyle = fg; g.globalAlpha = 0.9;
    g.beginPath(); g.ellipse(E[0], E[1], 19, 8, 0, 0, Math.PI * 2); g.stroke();
    g.restore();
    // The grenade, nose down as it comes in.
    const [gx, gy] = at(0.8), [hx, hy] = at(0.84);
    g.save(); g.translate(gx, gy); g.rotate(Math.atan2(hy - gy, hx - gx)); g.scale(0.85, 0.85);
    g.beginPath(); g.roundRect(-20, -14, 30, 28, 9); g.fill();
    g.beginPath(); g.ellipse(10, 0, 13, 14, 0, -Math.PI / 2, Math.PI / 2); g.fill();
    g.shadowBlur = 0; g.fillStyle = DARK; g.fillRect(-8, -14, 5, 28);
    g.restore();
  } else if (kind === 'rocket') {
    // A shoulder-fired tube pointing up and right, a rocket just out of it with a white exhaust
    // streak, and a spiky burst where it lands: "tube + rocket + boom" at chip size.
    g.save(); g.translate(128, 128); g.scale(0.74, 0.74); g.translate(-128, -128);
    const A = -0.62, along = (u: number) => [96 + Math.cos(A) * u, 160 + Math.sin(A) * u];
    g.save(); g.translate(96, 160); g.rotate(A);
    g.beginPath(); g.roundRect(-78, -13, 110, 26, 6); g.fill(); // the tube
    g.beginPath(); g.roundRect(-86, -17, 14, 34, 4); g.roundRect(26, -17, 12, 34, 4); g.fill(); // flared ends
    g.beginPath(); g.moveTo(-34, 12); g.lineTo(-18, 12); g.lineTo(-24, 40); g.lineTo(-40, 38); g.closePath(); g.fill(); // grip
    g.beginPath(); g.roundRect(-12, -27, 22, 12, 3); g.fill(); // sight
    g.save(); g.shadowBlur = 0; g.fillStyle = DARK; g.fillRect(-60, -3, 76, 4); g.restore(); // a seam
    // The exhaust streak and the rocket just ahead of the tube.
    g.save(); g.shadowColor = '#ffffff'; g.strokeStyle = '#ffffff'; g.globalAlpha = 0.85; g.lineWidth = 6;
    g.beginPath(); g.moveTo(42, 0); g.lineTo(58, 0); g.stroke(); g.restore();
    g.beginPath(); g.roundRect(58, -6, 18, 12, 3); g.fill(); // motor
    g.beginPath(); g.moveTo(74, -11); g.quadraticCurveTo(96, -9, 101, 0); g.quadraticCurveTo(96, 9, 74, 11); g.closePath(); g.fill(); // warhead
    g.beginPath(); g.moveTo(60, -6); g.lineTo(53, -15); g.lineTo(68, -6); g.moveTo(60, 6); g.lineTo(53, 15); g.lineTo(68, 6); g.fill(); // fins
    g.restore();
    // The burst: a spiky star with a white core, further along the line.
    const [bx, by] = along(150);
    g.save(); g.shadowColor = soft; g.shadowBlur = 16;
    g.beginPath();
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 17 : 40 - (i % 4 === 0 ? 0 : 9); g.lineTo(bx + Math.cos(a) * r, by + Math.sin(a) * r); }
    g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(bx, by, 11, 0, Math.PI * 2); g.fill();
    g.restore();
    g.restore();
  } else if (kind === 'ricochet') {
    const vx = 72, vy = 166, len = 74;
    stroke([[vx, vy], [184, vy]], 9);
    stroke([[vx, vy], [vx + len, vy - len]], 9);
    g.strokeStyle = '#ffffff'; g.lineWidth = 5;
    g.beginPath(); g.arc(vx, vy, 50, -Math.PI / 4, 0); g.stroke();
    g.save(); g.translate(vx + len + 6, vy - len - 6); g.rotate(-Math.PI / 4); bullet(54, 22); g.restore();
  } else if (kind === 'shield') {
    // A heater shield: flat top, sides curving to a point, a dark split down the middle
    // with the left half a touch brighter, like light catching it.
    const top = 70, bot = 196, hw = 52;
    const outline = () => {
      g.beginPath();
      g.moveTo(128 - hw, top + 6); g.quadraticCurveTo(128, top - 8, 128 + hw, top + 6);
      g.bezierCurveTo(128 + hw, top + 74, 128 + hw * 0.55, bot - 26, 128, bot);
      g.bezierCurveTo(128 - hw * 0.55, bot - 26, 128 - hw, top + 74, 128 - hw, top + 6);
      g.closePath();
    };
    outline(); g.fill();
    g.save(); outline(); g.clip();
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(128 - hw, top - 10, hw, bot - top + 20);
    g.fillStyle = DARK; g.fillRect(124, top - 10, 8, bot - top + 20); g.fillRect(128 - hw, top + 46, hw * 2, 8);
    g.restore();
  } else {
    // Tripwire (yusef 2026-12-05, after a few tripping figures: "forget the person. Do a spyhat
    // with glasses ... and just a line going from end of circle to other end diagonally").
    // Then: "a wire going from one end to one end but walls connecting them... horizontally".
    const wy = 182;
    g.beginPath(); g.roundRect(54, 158, 24, 46, 4); g.roundRect(178, 158, 24, 46, 4); g.fill(); // the two walls
    g.save(); // the wire, white hot like the in-game one, wall to wall
    g.shadowColor = '#ffffff'; g.shadowBlur = 10;
    g.strokeStyle = '#ffffff'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(78, wy); g.lineTo(178, wy); g.stroke();
    g.restore();
    g.save(); g.shadowBlur = 0; g.fillStyle = DARK; // brick courses on the walls
    for (const x of [54, 178]) { g.fillRect(x, 172, 24, 3); g.fillRect(x, 188, 24, 3); g.fillRect(x + 11, 158, 3, 14); g.fillRect(x + 5, 175, 3, 13); g.fillRect(x + 16, 191, 3, 13); }
    g.restore();
    // the fedora: crown with a pinched top, a wide brim
    g.beginPath();
    g.moveTo(92, 102); g.lineTo(98, 62); g.quadraticCurveTo(112, 50, 128, 60); g.quadraticCurveTo(144, 50, 158, 62); g.lineTo(164, 102);
    g.closePath(); g.fill();
    g.beginPath(); g.ellipse(128, 104, 70, 11, 0, 0, Math.PI * 2); g.fill();
    // the glasses: two dark lenses and a bridge
    g.beginPath(); g.roundRect(86, 120, 38, 24, 9); g.roundRect(132, 120, 38, 24, 9); g.fill();
    g.fillRect(122, 125, 12, 5);
    g.shadowBlur = 0; g.fillStyle = DARK;
    g.fillRect(94, 84, 68, 9); // hat band
    g.fillStyle = 'rgba(255,255,255,0.55)'; // glints
    g.fillRect(94, 125, 10, 4); g.fillRect(140, 125, 10, 4);
  }
  badgeCache.set(badgeKey(kind, outline), c);
  return c;
}

/** The badge as an image URL, for the HTML chips, pop-ups and the HUD card. */
export function iconUrl(kind: PowerupKind, shape: BadgeShape = settings.badgeShape ?? 'circle'): string {
  let u = urls.get(badgeKey(kind, shape));
  if (!u) { u = badgeCanvas(kind, shape).toDataURL(); urls.set(badgeKey(kind, shape), u); }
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

/** A floor name tag: the name in the power-up's color, in the tactical font, with a dark outline. */
export function nameCanvas(kind: PowerupKind, into?: HTMLCanvasElement): HTMLCanvasElement {
  const c = into ?? document.createElement('canvas');
  c.width = 256; c.height = 64; // (re)setting the size also clears it, for the redraw once the font loads
  const g = c.getContext('2d')!;
  const name = FLOOR_NAMES[kind] ?? POWERUP_NAMES[kind];
  g.font = `700 40px ${UI_FONT}`;
  g.letterSpacing = '3px';
  // Long names shrink to fit the tag.
  const wide = g.measureText(name).width;
  if (wide > 240) g.font = `700 ${Math.floor(40 * 240 / wide)}px ${UI_FONT}`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(12,14,19,0.75)'; g.lineWidth = 6;
  g.strokeText(name, 128, 34);
  g.fillStyle = shade(POWERUP_COLORS[kind], 0.25);
  g.fillText(name, 128, 34);
  return c;
}
