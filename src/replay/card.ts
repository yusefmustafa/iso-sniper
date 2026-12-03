import { accuracy, kd, recordText, type Career, type MatchSummary, type Rival } from '../career';
import { UI_FONT, uiFontReady } from '../render/uiFont';
import { cssHex, LOGO_RATIO, logoImage, SITE_LABEL } from './brand';

/** Share cards: a 1200 x 630 PNG (the size link previews and Discord show whole). */
export const CARD_W = 1200, CARD_H = 630;
const RED = '#e8202a';

export interface CardWho { name: string; color: number; photo: string | null }

const loadImg = (src: string) => new Promise<HTMLImageElement | null>((resolve) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = src;
});

async function base(bg: Blob | null): Promise<CanvasRenderingContext2D> {
  await uiFontReady;
  const c = document.createElement('canvas');
  c.width = CARD_W; c.height = CARD_H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0d0d0e';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const pic = bg ? await loadImg(URL.createObjectURL(bg)) : null;
  if (pic) {
    // The best moment of the match, covering the card, darker toward the text on the left.
    const k = Math.max(CARD_W / pic.width, CARD_H / pic.height);
    ctx.drawImage(pic, (CARD_W - pic.width * k) / 2, (CARD_H - pic.height * k) / 2, pic.width * k, pic.height * k);
    URL.revokeObjectURL(pic.src);
    const g = ctx.createLinearGradient(0, 0, CARD_W, 0);
    g.addColorStop(0, 'rgba(10,10,11,0.94)'); g.addColorStop(0.55, 'rgba(10,10,11,0.72)'); g.addColorStop(1, 'rgba(10,10,11,0.25)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
  } else {
    // No picture: a red slash across the dark.
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = RED;
    ctx.beginPath(); ctx.moveTo(760, 0); ctx.lineTo(1200, 0); ctx.lineTo(1200, 630); ctx.lineTo(560, 630); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = RED;
  ctx.fillRect(0, 0, CARD_W, 8);
  const logo = await logoImage('#ffffff');
  if (logo) ctx.drawImage(logo, 64, 52, 300, 300 / LOGO_RATIO);
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 26px ${UI_FONT}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`PLAY FREE · ${SITE_LABEL.toUpperCase()}`, CARD_W - 64, CARD_H - 48);
  ctx.textAlign = 'left';
  return ctx;
}

async function who(ctx: CanvasRenderingContext2D, p: CardWho, y: number) {
  let x = 64;
  const photo = p.photo ? await loadImg(p.photo) : null;
  if (photo) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x + 34, y - 22, 34, 0, Math.PI * 2); ctx.closePath();
    ctx.lineWidth = 6; ctx.strokeStyle = cssHex(p.color); ctx.stroke();
    ctx.clip();
    ctx.drawImage(photo, x, y - 56, 68, 68);
    ctx.restore();
    x += 88;
  }
  ctx.font = `700 44px ${UI_FONT}`;
  ctx.fillStyle = cssHex(p.color);
  ctx.fillText(p.name.toUpperCase(), x, y);
}

function tiles(ctx: CanvasRenderingContext2D, items: [string, string][], y: number) {
  const w = 190, gap = 16;
  items.forEach(([label, value], i) => {
    const x = 64 + i * (w + gap);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fillRect(x, y, w, 112);
    ctx.fillStyle = RED;
    ctx.fillRect(x, y, 4, 112);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 52px ${UI_FONT}`;
    ctx.fillText(value, x + 22, y + 64);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = `700 20px ${UI_FONT}`;
    ctx.fillText(label.toUpperCase(), x + 22, y + 96);
  });
}

const toPng = (ctx: CanvasRenderingContext2D) => new Promise<Blob>((resolve, reject) => ctx.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not draw the card.'))), 'image/png'));

const modeName = (m: MatchSummary) => (m.mode === 'blitz' ? 'BLITZ' : m.mode === 'hp' ? 'HP MATCH' : m.mode === 'eight' ? '8-BALL' : 'POOL BRAWL');

/** After a match: how it went, the best moment behind it, and your career line. */
export async function matchCard(me: CardWho, m: MatchSummary, career: Career | null, poster: Blob | null): Promise<Blob> {
  const ctx = await base(poster);
  await who(ctx, me, 210);
  ctx.font = `700 112px ${UI_FONT}`;
  ctx.fillStyle = m.result === 'win' ? RED : '#ffffff';
  ctx.fillText(m.result === 'win' ? 'VICTORY' : m.result === 'draw' ? 'DRAW' : m.players > 2 && !m.teams ? `${ordinal(m.place)} PLACE` : 'DEFEAT', 60, 318);
  const foe = m.versus.length === 1 ? m.versus[0] : null;
  ctx.font = `700 30px ${UI_FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  const sub = [modeName(m), m.teams ? 'TEAMS' : m.players > 2 ? `${m.players} PLAYERS` : '', foe ? `VS ${foe.name.toUpperCase()}` : ''].filter(Boolean).join(' · ');
  ctx.fillText(sub, 64, 362);
  const acc = m.shots ? `${Math.round((100 * m.hits) / m.shots)}%` : '–';
  tiles(ctx, [['Kills', String(m.kills)], ['K/D', kd(m)], ['Accuracy', acc], ['Longest hit', m.longest ? `${Math.round(m.longest)} m` : '–']], 398);
  if (career) {
    ctx.font = `700 24px ${UI_FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText(`CAREER ${recordText(career).replace(/–/g, ' – ')} · ${career.kills} KILLS`, 64, CARD_H - 48);
  }
  return toPng(ctx);
}

/** From the Stats page: your whole record. */
export async function careerCard(me: CardWho, c: Career, rival: Rival | null): Promise<Blob> {
  const ctx = await base(null);
  await who(ctx, me, 210);
  ctx.font = `700 96px ${UI_FONT}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(recordText(c).replace(/–/g, ' – '), 60, 312);
  ctx.font = `700 30px ${UI_FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  const rate = c.matches ? Math.round((100 * c.wins) / c.matches) : 0;
  ctx.fillText(`CAREER · ${c.matches} ${c.matches === 1 ? 'MATCH' : 'MATCHES'} · ${rate}% WON`, 64, 358);
  tiles(ctx, [['Kills', String(c.kills)], ['K/D', kd(c)], ['Accuracy', `${accuracy(c)}%`], ['Best streak', String(c.bestStreak)], ['Longest hit', c.longest ? `${Math.round(c.longest)} m` : '–']], 398);
  if (rival) {
    ctx.font = `700 24px ${UI_FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText(`VS ${rival.name.toUpperCase()} ${recordText(rival).replace(/–/g, ' – ')}`, 64, CARD_H - 48);
  }
  return toPng(ctx);
}

export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] ?? 'TH'}`;

// ------------------------------------------------------------------ sharing

/** The share sheet with a file, where the browser has one for files (phones, Windows and Mac Chrome/Edge/Safari). */
export const canShareFile = (file: File) => {
  try { return !!navigator.canShare?.({ files: [file] }); } catch { return false; }
};

/** 'shared', 'cancelled' (they closed the sheet) or 'failed'. */
export async function shareFile(file: File, text: string): Promise<'shared' | 'cancelled' | 'failed'> {
  try {
    await navigator.share({ files: [file], title: 'Snipefight', text });
    return 'shared';
  } catch (e) {
    return (e as Error)?.name === 'AbortError' ? 'cancelled' : 'failed';
  }
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Put a PNG on the clipboard (paste it straight into Discord). False where the browser can't. */
export async function copyImage(png: Blob): Promise<boolean> {
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    return true;
  } catch { return false; }
}
