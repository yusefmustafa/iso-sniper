import type { PowerupKind } from '../sim/types';

/** Each power-up's color: the bubble, its icon, the pickup burst and the chip over your head. */
export const POWERUP_COLORS: Record<PowerupKind, number> = { phase: 0x6fe7ff, fmj: 0xffc24a, shotgun: 0xff6b4a, ricochet: 0x8dff5a, tripwire: 0xd27bff };
export const POWERUP_NAMES: Record<PowerupKind, string> = { phase: 'PHASE', fmj: 'FMJ', shotgun: 'SHOTGUN', ricochet: 'RICOCHET', tripwire: 'TRIPWIRE' };

const css = (hex: number) => `#${hex.toString(16).padStart(6, '0')}`;
const cache = new Map<PowerupKind, HTMLCanvasElement>();
const urls = new Map<PowerupKind, string>();

/**
 * The icon inside each bubble, drawn on a 128 px canvas (transparent around it).
 *   Phase: three chevrons, the back two fading like afterimages.
 *   FMJ: a bullet punching through a wall.
 *   Shotgun: a shell.
 *   Ricochet: a shot glancing off a wall in a V.
 *   Tripwire: a wire pulled taut between two spikes.
 */
export function iconCanvas(kind: PowerupKind): HTMLCanvasElement {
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

/** The icon as an image URL, for the HTML chips over heads. */
export function iconUrl(kind: PowerupKind): string {
  let u = urls.get(kind);
  if (!u) { u = iconCanvas(kind).toDataURL(); urls.set(kind, u); }
  return u;
}
