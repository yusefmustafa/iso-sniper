import { config } from '../config';
import { settings } from '../settings';
import { rayToCircle, rayToWorld } from '../sim/arena';
import { allies } from '../sim/teams';
import { attackRadius, chargeProgress, dodging, grenadeArcHeight, hitRadius, grenadeTarget, rocketTarget, gunUp, hipSpreadAt, hipSpreadDeg, isCharged } from '../sim/sim';
import type { Arena, GameState } from '../sim/types';
import { AIM_HEIGHT, PLAYER_COLORS } from './scene';
import { playerAtCrosshair, stickDistance } from './stickAim';
import { lockHook } from '../input/lockOn';

const DEG = Math.PI / 180;
const PAD_REACH = 7; // meters: cone length for players aiming with a stick
/** The hip crosshair is drawn no bigger than the spread at this distance (m); farther, it keeps that width on screen. */
const HIP_DRAW_MAX = 12;
const MIN_REACH = 1.5;

type ToScreen = (x: number, y: number, z: number) => { x: number; y: number };
type ToWorld = (x: number, y: number, from?: { x: number; z: number }) => { x: number; z: number } | null;

export interface AimSource {
  /** Screen position of this player's mouse, or null for a gamepad or touch. */
  mouse: { x: number; y: number } | null;
  /** Gamepad or touch: how far the aim stick is pushed (0..1), which sets the crosshair's distance. */
  push?: number;
}

/**
 * The aim cursor, drawn on a 2D overlay. Hip-fire shows the real spread cone
 * (every hip shot lands inside it), projected from the ground so it skews with
 * the camera. Holding focus closes the cone into a crosshair, and a ring around
 * the crosshair fills as the shot charges.
 *
 * Crosshair styles (settings.aimStyle) drop the cone: brackets around the crosshair open to the
 * spread at that distance, so it reads as "one shot, somewhere in here" instead of an area hit.
 * A mouse puts the crosshair at the cursor. A stick or touch has no distance, so the crosshair
 * sits on the player it is locked onto (input/lockOn.ts); with no lock it sits as far out as the
 * stick is pushed (a light push near, a full push far). It never snaps to cover.
 */
export class AimCursor {
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private open: number[] = [1, 1, 1, 1, 1, 1]; // 1 = hip cone, 0 = crosshair (smoothed)
  private dpr = 1;
  private reachS: number[] = Array(6).fill(PAD_REACH); // stick crosshair distance (smoothed)
  private spreadS: number[] = [0, 0, 0, 0, 0, 0];
  private aimS: number[] = [0, 0, 0, 0, 0, 0]; // crosshair angle shown (stick aim eases over a few frames) // spread in degrees (smoothed, for bloom)
  // Mouse hip crosshair smoothing (settings.hipCursorSmooth): bracket radius at full hip spread (px, -1 = unset),
  // the drawn center, and the "cover blocks this" flag with a short hold so it doesn't flicker at cover edges.
  private hipR: number[] = [-1, -1, -1, -1, -1, -1];
  private ctrS: ({ x: number; y: number } | null)[] = [null, null, null, null, null, null];
  private blockS: { on: boolean; since: number }[] = Array.from({ length: 6 }, () => ({ on: false, since: 0 }));

  constructor(before: Element) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'aim-cursor';
    before.parentElement!.insertBefore(this.canvas, before);
    this.g = this.canvas.getContext('2d')!;
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  private resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(window.innerWidth * this.dpr);
    this.canvas.height = Math.round(window.innerHeight * this.dpr);
  }

  private hatchPattern: CanvasPattern | null = null;
  /** Red diagonal stripes for the blocked part of the cone. */
  private hatch(): CanvasPattern {
    if (!this.hatchPattern) {
      const c = document.createElement('canvas');
      c.width = c.height = 10;
      const h = c.getContext('2d')!;
      h.strokeStyle = '#ff4d4d'; h.lineWidth = 2;
      h.beginPath(); h.moveTo(-2, 12); h.lineTo(12, -2); h.moveTo(-2, 2); h.lineTo(2, -2); h.moveTo(8, 12); h.lineTo(12, 8); h.stroke();
      this.hatchPattern = this.g.createPattern(c, 'repeat')!;
    }
    return this.hatchPattern;
  }

  private openArenaCache: { src: Arena; open: Arena } | null = null;
  /** The arena without its cover, for rays that should only stop at the outer walls. */
  private openArena(arena: Arena): Arena {
    if (this.openArenaCache?.src !== arena) this.openArenaCache = { src: arena, open: { ...arena, boxes: [] } };
    return this.openArenaCache.open;
  }

  /**
   * Crosshair styles: brackets at radius = the spread's half-width at this distance, on screen.
   * Aiming (ADS) closes them into a tight crosshair. Cover in the way of the cursor or of a
   * locked-on player: an impact mark where the shot would stop and a greyed crosshair.
   * 'crosshairLine' adds a dotted line to where the shot stops.
   */
  /** How shown each player's reload wheel is (0..1), and its last fill, so it can fade out full. */
  /** Per-player animation state of the ammo widget beside the player (render only). */
  private mag: { a: number; last: number; was: boolean; spent: { k: number; t: number }[]; clicks: { k: number; t: number }[]; done: number; idle: number }[] = [];

  /**
   * Ammo + reload as ONE widget on the player (yusef 2026-12-18: "Keep ammo and reload on the user instead of
   * cursor. Perhaps combine the UI into one. Show me a few animations"). F2 'Ammo look' (settings.ammoLook):
   * Strip (Jhin-style row of rounds under the name and health; the ring and halo were dropped: "get away from the
   * circle completely"), Shells (a stack of rounds that eject when fired), Bar (segments under the feet). Each round spent animates out;
   * during the reload the whole widget fills with the timer and the rounds light up as it passes them; a roll
   * holds it grey. It shows when the magazine isn't full and fades out ~1 s after it is full again.
   */
  private drawAmmo(i: number, p: GameState['players'][number], pos: { x: number; z: number }, toScreen: ToScreen, dt: number) {
    const look = settings.ammoBody;
    const size = config.magSize;
    if (size <= 0) return;
    const m = this.mag[i] ??= { a: 0, last: p.ammo, was: false, spent: [], clicks: [], done: 9, idle: 9 };
    const reloading = !!p.reloading;
    // Rounds load one at a time (yusef 2026-12-18: "make the bullets themselves the progress bar... When one fills
    // up, do like a click confirm animation"): the round going in fills its own segment, then clicks in.
    // (Only the round's own time fills it: the bolt and the action opening before the first round show nothing.)
    const part = 0; // a reload is all or nothing now (yusef 2026-12-18 evening): no round fills on its own
    const held = reloading && p.stance === 'roll';
    // A round spent (ammo dropped): animate that round out. Reload finished: a little pop.
    if (p.ammo < m.last) for (let k = p.ammo; k < m.last; k++) m.spent.push({ k, t: 0 });
    if (p.ammo > m.last && (m.was || reloading)) for (let k = m.last; k < p.ammo; k++) m.clicks.push({ k, t: 0 });
    if (m.was && !reloading && p.ammo >= size) m.done = 0;
    m.last = p.ammo; m.was = reloading;
    m.done += dt;
    for (const sp of m.spent) sp.t += dt;
    m.spent = m.spent.filter((sp) => sp.t < 0.45);
    for (const ck of m.clicks) ck.t += dt;
    m.clicks = m.clicks.filter((ck) => ck.t < 0.22);
    const full = !reloading && p.ammo >= size;
    m.idle = full ? m.idle + dt : 0;
    const want = full && m.idle > 1 && m.spent.length === 0 && look !== 'strip' ? 0 : 1; // the strip always shows, like a health bar
    m.a = Math.max(0, Math.min(1, m.a + (want ? dt / 0.12 : -dt / 0.3)));
    // The reload's progress wheel beside you (yusef 2026-12-18 evening: "Bring back the progress wheel while reloading").
    this.reloadWheel(i, reloading ? 1 - p.boltTicks / Math.max(1, p.boltTotalTicks) : -1, held, pos, toScreen, dt);
    if (settings.ammoHud !== 'off' && !this.hudDrawn) { this.hudDrawn = true; this.ammoHud(m, p.ammo, size, reloading, held, reloading ? 1 - p.boltTicks / Math.max(1, p.boltTotalTicks) : 0); }
    if (look === 'off' || m.a <= 0) return;
    const left = p.ammo;
    const g = this.g;
    const WHITE = '#e8ebf0', RED = '#ff3b3b', DARK = 'rgba(10,12,16,0.85)', EMPTY = 'rgba(232,235,240,0.16)';
    // Halted by a roll (yusef 2026-12-18): the rounds already in turn grey (still there), empty ones stay empty.
    const roundCol = (k: number) => k < left ? (held ? '#9aa0a8' : !reloading && left === 1 ? RED : WHITE) : EMPTY;
    const pop = m.done < 0.25 ? 1 + 0.22 * Math.sin((m.done / 0.25) * Math.PI) : 1;
    const ease = (t: number) => 1 - (1 - t) * (1 - t);
    g.save();
    g.globalAlpha = m.a;
    g.lineCap = 'butt';
    if (look === 'strip') {
      // Under your name and health (where the nametag ends, 2.2 m up), Jhin-style: small rounds on their side,
      // tips right, in a row.
      const b = toScreen(p.x, 2.2, p.z);
      const L = 11 * pop, T = 5 * pop, gap = 2.5, tot = size * L + (size - 1) * gap, x0 = b.x - tot / 2, yc = b.y + 7;
      const bullet = (x: number, y: number, sc: number, fill: string, alpha = 1, rot = 0) => {
        g.save(); g.globalAlpha = m.a * alpha; g.translate(x + L / 2, y); g.rotate(rot); g.scale(sc, sc);
        g.beginPath(); g.roundRect(-L / 2, -T / 2, L, T, [1, T / 2, T / 2, 1]);
        g.lineWidth = 2; g.strokeStyle = DARK; g.stroke(); g.fillStyle = fill; g.fill(); g.restore();
      };
      for (let k = 0; k < size; k++) {
        const x = x0 + k * (L + gap);
        const ck = m.clicks.find((c) => c.k === k);
        bullet(x, yc, ck ? 1 + 0.45 * (1 - ck.t / 0.22) : 1, roundCol(k));
        if (reloading && !held && k === left && part > 0) {
          g.save(); g.beginPath(); g.rect(x - 2, yc - T, L * part + 2, T * 2); g.clip(); bullet(x, yc, 1, WHITE); g.restore();
        }
      }
      for (const sp of m.spent) {
        const t = sp.t / 0.45;
        bullet(x0 + sp.k * (L + gap) + 6 * t, yc - 14 * t, 1, sp.t < 0.08 ? RED : WHITE, 1 - t, -0.8 * t);
      }
    } else if (look === 'shells') {
      // A column of rounds beside the body, bottom up; a fired round pops off the top and tumbles away.
      const b = toScreen(pos.x, 1.2, pos.z);
      const w = 5 * pop, h = 10 * pop, gap = 3, x = b.x - 30, yb = b.y + ((size * (h + gap)) / 2);
      const shell = (cx: number, cy: number, rot: number, fill: string) => {
        g.save(); g.translate(cx, cy); g.rotate(rot);
        g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, [w / 2, w / 2, 1, 1]);
        g.lineWidth = 2; g.strokeStyle = DARK; g.stroke(); g.fillStyle = fill; g.fill(); g.restore();
      };
      for (let k = 0; k < size; k++) shell(x, yb - k * (h + gap) - h / 2, 0, roundCol(k));
      if (reloading && left < size && part > 0) {
        const cy = yb - left * (h + gap) - h / 2;
        g.save(); g.beginPath(); g.rect(x - w, cy + h / 2 - h * part, w * 2, h * part); g.clip(); shell(x, cy, 0, held ? 'rgba(232,235,240,0.35)' : WHITE); g.restore();
      }
      for (const ck of m.clicks) {
        const t = ck.t / 0.22, cy = yb - ck.k * (h + gap) - h / 2;
        g.save(); g.translate(x, cy); g.scale(1 + 0.5 * (1 - t), 1 + 0.5 * (1 - t)); shell(0, 0, 0, WHITE); g.restore();
      }
      for (const sp of m.spent) {
        const t = sp.t / 0.45;
        g.globalAlpha = m.a * (1 - t);
        shell(x - 14 * t, yb - sp.k * (h + gap) - h / 2 - 22 * t + 30 * t * t, -t * 5, sp.t < 0.08 ? RED : WHITE);
      }
    } else {
      // Bar: segments under the feet; a fired round drops out, each round going in fills its segment.
      const b = toScreen(pos.x, 0, pos.z);
      const sw = 8 * pop, sh = 4 * pop, gap = 2.5, tot = size * sw + (size - 1) * gap, x0 = b.x - tot / 2, y = b.y + 16;
      for (let k = 0; k < size; k++) {
        g.beginPath(); g.rect(x0 + k * (sw + gap), y, sw, sh);
        g.lineWidth = 2.5; g.strokeStyle = DARK; g.stroke(); g.fillStyle = roundCol(k); g.fill();
      }
      if (reloading && left < size && part > 0) { g.fillStyle = held ? 'rgba(232,235,240,0.35)' : WHITE; g.fillRect(x0 + left * (sw + gap), y, sw * part, sh); }
      for (const ck of m.clicks) {
        const t = ck.t / 0.22, k2 = 1 + 0.6 * (1 - t), cx = x0 + ck.k * (sw + gap) + sw / 2;
        g.fillStyle = WHITE; g.fillRect(cx - (sw * k2) / 2, y + sh / 2 - (sh * k2) / 2, sw * k2, sh * k2);
      }
      for (const sp of m.spent) {
        const t = sp.t / 0.45;
        g.globalAlpha = m.a * (1 - t);
        g.fillStyle = sp.t < 0.08 ? RED : WHITE;
        g.fillRect(x0 + sp.k * (sw + gap), y + ease(t) * 12, sw, sh);
      }
    }
    g.restore();
  }

  private hudDrawn = false;
  private wheelA: number[] = [];

  /**
   * The reload wheel: a thick ring to the right of the player that fills clockwise while the magazine reloads, pops
   * in, and fades out once full (BotW stamina wheel). Greyed while a roll holds the reload back.
   */
  private reloadWheel(i: number, frac: number, held: boolean, pos: { x: number; z: number }, toScreen: ToScreen, dt: number) {
    const on = frac >= 0;
    const a = this.wheelA[i] = Math.max(0, Math.min(1, (this.wheelA[i] ?? 0) + (on ? dt / 0.1 : -dt / 0.25)));
    if (a <= 0) return;
    const f = on ? frac : 1;
    const g = this.g;
    const b = toScreen(pos.x, 1.6, pos.z);
    const pop = on ? 1 + 0.25 * Math.max(0, 1 - a) : 1;
    const x = b.x + 34, y = b.y - 6, r = 11 * pop;
    g.save();
    g.globalAlpha = a;
    g.lineCap = 'butt';
    g.lineWidth = 7; g.strokeStyle = 'rgba(10,12,16,0.8)';
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 4.5; g.strokeStyle = held ? '#9aa0a8' : '#e8ebf0';
    g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); g.stroke();
    g.restore();
  }

  /**
   * The ammo HUD, bottom middle of the screen (yusef 2026-12-18: "Make ammunition and reloading a core part of the
   * game UI. It's too distracting to follow around the character... bullets should be very visible"). Big rounds lying
   * on their side on a dark plate with the count beside them: full rounds white, the last one red (count red too),
   * spent ones hollow. A fired round kicks up and fades. While reloading the rounds stay hollow, RELOADING shows above
   * and a bar under them fills with the reload (grey while a roll halts it); when it's done every round clicks in.
   * Empty and not reloading (shouldn't last): the plate pulses red.
   */
  private ammoHud(m: { spent: { k: number; t: number }[]; clicks: { k: number; t: number }[] }, left: number, size: number, reloading: boolean, held: boolean, frac: number) {
    const g = this.g;
    const W = this.canvas.width / this.dpr, H = this.canvas.height / this.dpr;
    const touch = document.body.classList.contains('touchscreen');
    const s = touch ? 0.7 : Math.max(0.9, Math.min(1.5, H / 760));
    const L = 40 * s, T = 14 * s, gap = 8 * s, row = size * L + (size - 1) * gap;
    const numW = 30 * s, pad = 14 * s;
    const plateW = row + numW + pad * 3, plateH = T + 30 * s;
    const px = W / 2 - plateW / 2, py = H - plateH - (touch ? 10 : 22) * s;
    const x0 = px + pad, yc = py + pad * 0.9 + T / 2 + 2 * s;
    const WHITE = '#f2f3f5', RED = '#ff3b3b', GREY = '#9aa0a8';
    const low = !reloading && left === 1;
    const round = (x: number, y: number, sc: number, fill: string | null, alpha = 1, rot = 0) => {
      g.save();
      g.globalAlpha = alpha;
      g.translate(x + L / 2, y); g.rotate(rot); g.scale(sc, sc);
      g.beginPath(); g.roundRect(-L / 2, -T / 2, L, T, [2, T / 2, T / 2, 2]);
      if (fill) {
        g.fillStyle = fill; g.fill();
        // Case and bullet: a dark band where the bullet seats, and a rim at the base.
        g.fillStyle = 'rgba(10,12,16,0.32)';
        g.fillRect(L / 2 - 15 * s, -T / 2, 2 * s, T);
        g.fillRect(-L / 2 + 4 * s, -T / 2, 1.5 * s, T);
      } else {
        g.fillStyle = 'rgba(255,255,255,0.06)'; g.fill();
        g.lineWidth = 1.5 * s; g.strokeStyle = 'rgba(242,243,245,0.3)'; g.stroke();
      }
      g.restore();
    };
    g.save();
    // The plate (pulses red when empty and not reloading).
    const t = performance.now() / 1000;
    const empty = left === 0 && !reloading;
    g.beginPath(); g.roundRect(px, py, plateW, plateH, 10 * s);
    g.fillStyle = empty ? `rgba(${Math.round(60 + 50 * (0.5 + 0.5 * Math.sin(t * 10)))},10,12,0.78)` : 'rgba(10,10,11,0.72)';
    g.fill();
    g.lineWidth = 1.5; g.strokeStyle = low || empty ? 'rgba(255,59,59,0.7)' : 'rgba(255,255,255,0.12)'; g.stroke();
    for (let k = 0; k < size; k++) {
      const x = x0 + k * (L + gap);
      const ck = m.clicks.find((c) => c.k === k);
      const sc = ck ? 1 + 0.3 * (1 - ck.t / 0.22) : 1;
      round(x, yc, sc, k < left ? (low ? RED : WHITE) : null);
    }
    for (const sp of m.spent) {
      const u = sp.t / 0.45, x = x0 + sp.k * (L + gap);
      round(x + 6 * s * u, yc - 26 * s * u, 1 - 0.15 * u, sp.t < 0.08 ? RED : WHITE, 1 - u, -0.7 * u);
    }
    // The count, big, to the right.
    g.font = `${Math.round(34 * s)}px 'Jersey 10', sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = reloading ? GREY : low || empty ? RED : WHITE;
    g.fillText(String(left), x0 + row + pad + numW / 2, yc + 1 * s);
    // Reload: a bar under the rounds and a label over the plate.
    const by = yc + T / 2 + 7 * s, bh = 4 * s;
    if (reloading) {
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x0, by, row, bh);
      g.fillStyle = held ? GREY : WHITE; g.fillRect(x0, by, row * Math.max(0, Math.min(1, frac)), bh);
      g.font = `${Math.round(18 * s)}px 'Jersey 10', sans-serif`;
      g.fillStyle = held ? GREY : WHITE;
      g.fillText(held ? 'RELOAD PAUSED' : 'RELOADING', W / 2, py - 11 * s);
    }
    g.restore();
  }

  private drawSpreadCrosshair(aim: number, reach: number, c: { x: number; y: number }, half: number, open: number,
    stopAt: number, mouse: boolean, locked: boolean, ready: boolean, color: string, at: (ang: number, dist: number) => { x: number; y: number },
    radius?: number, blockedIn?: boolean) {
    const g = this.g;
    const closed = 1 - open;
    // Screen size of the spread at the crosshair: where the spread's two edges are at this distance.
    const ex = c.x, ey = c.y;
    let r = radius ?? -1;
    if (r < 0) {
      const sx = at(aim + half, reach), sy = at(aim - half, reach);
      r = Math.max(Math.hypot(sx.x - ex, sx.y - ey), Math.hypot(sy.x - ex, sy.y - ey));
    }
    const R = Math.max(5 + 3 * closed, r); // never collapses onto the dot
    // A free stick crosshair floats at a fixed distance, so cover in front of it isn't flagged:
    // only the cursor, or a player the stick has locked onto, is "blocked".
    const blocked = blockedIn ?? ((mouse || locked) && stopAt < reach - 0.3);
    const dim = (ready ? 1 : 0.4) * (blocked ? 0.8 : 1);
    const ink = blocked ? '#9aa1ad' : color;

    // Optional guide: dots from just past the rifle to where the shot stops.
    if (settings.aimStyle === 'crosshairLine') {
      const end = stopAt;
      const from = at(aim, 0.9), to = at(aim, Math.max(0.9, end));
      const len = Math.hypot(to.x - from.x, to.y - from.y);
      if (len > 4) {
        const ux = (to.x - from.x) / len, uy = (to.y - from.y) / len;
        const stopShort = 0;
        g.fillStyle = color;
        g.globalAlpha = 0.55 * (ready ? 1 : 0.5);
        for (let d = 0; d < len - stopShort; d += 9) {
          if (Math.abs(from.x + ux * d - ex) + Math.abs(from.y + uy * d - ey) < R + 4) continue;
          g.beginPath(); g.arc(from.x + ux * d, from.y + uy * d, 1.3, 0, Math.PI * 2); g.fill();
        }
      }
    }

    // Cover between you and the crosshair: a short white-red bar on the cover face.
    if (blocked) {
      const hit = at(aim, stopAt), a = at(aim - 0.05, stopAt), b = at(aim + 0.05, stopAt);
      const bx = b.x - a.x, by = b.y - a.y, bl = Math.hypot(bx, by) || 1;
      const nx = (bx / bl) * 9, ny = (by / bl) * 9;
      g.globalAlpha = ready ? 1 : 0.5;
      g.lineCap = 'round';
      g.strokeStyle = '#ffffff'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(hit.x - nx, hit.y - ny); g.lineTo(hit.x + nx, hit.y + ny); g.stroke();
      g.strokeStyle = '#ff3b3b'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(hit.x - nx, hit.y - ny); g.lineTo(hit.x + nx, hit.y + ny); g.stroke();
      g.lineCap = 'butt';
    }

    // Brackets: four corner arcs on a circle of radius R (a dark under-stroke keeps them readable on any floor).
    const arcs = (stroke: string, lw: number, a: number) => {
      g.strokeStyle = stroke; g.lineWidth = lw; g.globalAlpha = a;
      const span = 0.42 + 0.25 * closed; // half-angle of each bracket, radians
      for (let k = 0; k < 4; k++) {
        const mid = Math.PI / 4 + (k * Math.PI) / 2;
        g.beginPath(); g.arc(ex, ey, R, mid - span, mid + span); g.stroke();
      }
    };
    arcs('rgba(10,12,16,0.6)', 5, dim);
    arcs(ink, 2.5, dim);
    // Faint fill: the area one shot can land in, at this distance (only while it is open).
    if (open > 0.3 && R > 9) {
      g.globalAlpha = 0.07 * dim * open; g.fillStyle = color;
      g.beginPath(); g.arc(ex, ey, R, 0, Math.PI * 2); g.fill();
    }
    // Aiming: short ticks grow in as the spread closes, the same crosshair as the cone style.
    if (closed > 0.05) {
      g.globalAlpha = closed; g.strokeStyle = color; g.lineWidth = 2;
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        g.moveTo(ex + dx * 3, ey + dy * 3); g.lineTo(ex + dx * (3 + 6 * closed), ey + dy * (3 + 6 * closed));
      }
      g.stroke();
    }
    g.globalAlpha = 1;
    if (blocked) {
      // Cover stops this shot: a small red X in place of the center dot.
      g.lineCap = 'round';
      for (const [c2, lw] of [['rgba(10,12,16,0.7)', 4], ['#ff3b3b', 2]] as const) {
        g.strokeStyle = c2; g.lineWidth = lw;
        g.beginPath(); g.moveTo(ex - 4, ey - 4); g.lineTo(ex + 4, ey + 4); g.moveTo(ex + 4, ey - 4); g.lineTo(ex - 4, ey + 4); g.stroke();
      }
      g.lineCap = 'butt';
    } else {
      g.fillStyle = color;
      g.beginPath(); g.arc(ex, ey, 1.8, 0, Math.PI * 2); g.fill();
    }
  }

  clear() {
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * Grenade Launcher: where the next grenade lands, drawn on the floor. A ring the size of the
   * blast, a dot in the middle, and a dotted arc from the muzzle up and over to it (the same
   * curve the grenade flies). It sits where you point (the mouse, or as far as the stick is
   * pushed / the player it's locked onto), held between the launcher's closest and farthest range.
   * It dims while you can't fire, and a ring fills in the middle while the next grenade loads.
   */
  private drawGrenadeAim(state: GameState, p: GameState['players'][number], i: number, pos: { x: number; z: number }, src: AimSource,
    toScreen: ToScreen, toWorld: ToWorld) {
    const g = this.g;
    const t = grenadeTarget(state, { x: pos.x, z: pos.z, aim: p.aim, aimDist: p.aimDist }, config);
    const color = `#${PLAYER_COLORS[i].toString(16).padStart(6, '0')}`;
    const ready = gunUp(p) && p.boltTicks === 0 && state.phase !== 'countdown';
    const a = ready ? 1 : 0.45;
    const floor = 0.03;
    const ring = (r: number) => {
      g.beginPath();
      for (let k = 0; k <= 40; k++) {
        const ang = (k / 40) * Math.PI * 2;
        const q = toScreen(t.x + Math.cos(ang) * r, floor, t.z + Math.sin(ang) * r);
        if (k === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y);
      }
      g.closePath();
    };
    // The arc: dots from the muzzle to the landing spot.
    const n = Math.max(8, Math.min(60, Math.round(t.dist * 2.2)));
    for (let k = 1; k < n; k++) {
      const u = k / n;
      const q = toScreen(t.ox + (t.x - t.ox) * u, grenadeArcHeight(u, t.dist, AIM_HEIGHT), t.oz + (t.z - t.oz) * u);
      g.globalAlpha = a * (0.35 + 0.45 * Math.sin(u * Math.PI));
      g.fillStyle = 'rgba(10,12,16,0.6)';
      g.beginPath(); g.arc(q.x, q.y, 3.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = color;
      g.beginPath(); g.arc(q.x, q.y, 2, 0, Math.PI * 2); g.fill();
    }
    // The blast ring on the floor.
    ring(config.grenadeRadius);
    g.globalAlpha = 0.14 * a; g.fillStyle = color; g.fill();
    g.globalAlpha = 0.7 * a; g.strokeStyle = 'rgba(10,12,16,0.7)'; g.lineWidth = 4; g.stroke();
    g.globalAlpha = a; g.strokeStyle = color; g.lineWidth = 2; g.stroke();
    ring(config.grenadeRadius * 0.45);
    g.globalAlpha = 0.5 * a; g.lineWidth = 1.5; g.stroke();
    const c = toScreen(t.x, floor, t.z);
    g.globalAlpha = a; g.fillStyle = color;
    g.beginPath(); g.arc(c.x, c.y, 2.5, 0, Math.PI * 2); g.fill();
    // The mouse past the launcher's range: a small dot where the cursor is, so you can find it.
    if (src.mouse) {
      const w = toWorld(src.mouse.x, src.mouse.y, pos);
      if (w && Math.hypot(w.x - t.x, w.z - t.z) > 0.6) {
        const m = toScreen(w.x, AIM_HEIGHT, w.z);
        g.globalAlpha = 0.6; g.strokeStyle = color; g.lineWidth = 1.5;
        g.beginPath(); g.arc(m.x, m.y, 4, 0, Math.PI * 2); g.stroke();
      }
    }
    // Loading the next grenade.
    if (p.boltTicks > 0) {
      const frac = 1 - p.boltTicks / Math.max(1, p.boltTotalTicks);
      g.globalAlpha = 0.9;
      g.lineWidth = 4; g.strokeStyle = 'rgba(10,12,16,0.75)';
      g.beginPath(); g.arc(c.x, c.y, 12, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 2.5; g.strokeStyle = '#e8ebf0';
      g.beginPath(); g.arc(c.x, c.y, 12, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); g.stroke();
    }
    g.globalAlpha = 1;
  }

  /**
   * Launcher, kneeling with Aim held (yusef 2026-12-05: "show like a path, not a beam", "do not show
   * the radius"): a lane on the floor as wide as the rocket's flight, with chevrons running down it to
   * the first thing it would hit (cover, a wall), and a short bar where it stops. No blast ring.
   * Faint while the tube is still going up on the shoulder or reloading; a ring at the bar fills then.
   */
  private drawRocketPath(state: GameState, p: GameState['players'][number], i: number, pos: { x: number; z: number }, toScreen: ToScreen, positions: { x: number; z: number }[]) {
    const g = this.g;
    const t = rocketTarget(state, { x: pos.x, z: pos.z, aim: p.aim, aimDist: 0 }, config);
    // It stops on the first enemy in the way too, where they are drawn now (yusef 2026-12-06: "if
    // rocket launcher is gonna hit an enemy then the projection should stop"), the sim's own test.
    for (const q of state.players) {
      if (q.id === p.id || q.hp <= 0 || allies(state, p.id, q.id) || dodging(q)) continue;
      const at = positions[q.id] ?? q;
      const d = rayToCircle(t.ox, t.oz, t.dx, t.dz, at.x, at.z, attackRadius(q, hitRadius(q, config) + 0.1, config));
      if (d < t.hit) t.hit = d;
    }
    const color = `#${PLAYER_COLORS[i].toString(16).padStart(6, '0')}`;
    const ready = isCharged(p, config) && p.boltTicks === 0 && state.phase !== 'countdown';
    const a = ready ? 1 : 0.4;
    // At rifle height, like the Aim laser and the Rail Gun beam, so it runs through the cursor (on the
    // floor it sat visibly off the cursor: yusef 2026-12-06). The rocket flies at this height too.
    const floor = AIM_HEIGHT, half = 0.3; // lane half-width (m)
    const len = Math.max(0.5, t.hit);
    const nx = -t.dz, nz = t.dx; // across the lane
    const at = (d: number, side: number) => toScreen(t.ox + t.dx * d + nx * side, floor, t.oz + t.dz * d + nz * side);
    const fade = (d: number) => 1 - 0.55 * Math.min(1, d / 30);
    // The lane: a faint fill and two edges.
    const l0 = at(0.4, -half), r0 = at(0.4, half), l1 = at(len, -half), r1 = at(len, half);
    g.globalAlpha = 0.13 * a; g.fillStyle = color;
    g.beginPath(); g.moveTo(l0.x, l0.y); g.lineTo(l1.x, l1.y); g.lineTo(r1.x, r1.y); g.lineTo(r0.x, r0.y); g.closePath(); g.fill();
    for (const side of [-half, half]) {
      const q0 = at(0.4, side), q1 = at(len, side);
      g.globalAlpha = 0.5 * a; g.strokeStyle = 'rgba(10,12,16,0.7)'; g.lineWidth = 3.5;
      g.beginPath(); g.moveTo(q0.x, q0.y); g.lineTo(q1.x, q1.y); g.stroke();
      g.globalAlpha = 0.85 * a; g.strokeStyle = color; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(q0.x, q0.y); g.lineTo(q1.x, q1.y); g.stroke();
    }
    // Chevrons down the lane, drifting forward so it reads as a direction of travel.
    const step = 1.4, drift = ((performance.now() / 1000) * 2.2) % step;
    for (let d = 1 + drift; d < len - 0.3; d += step) {
      const tip = at(d + 0.35, 0), l = at(d - 0.15, -half * 0.75), r = at(d - 0.15, half * 0.75);
      g.globalAlpha = 0.55 * a * fade(d); g.strokeStyle = 'rgba(10,12,16,0.7)'; g.lineWidth = 4.5;
      g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(tip.x, tip.y); g.lineTo(r.x, r.y); g.stroke();
      g.globalAlpha = 0.95 * a * fade(d); g.strokeStyle = color; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(l.x, l.y); g.lineTo(tip.x, tip.y); g.lineTo(r.x, r.y); g.stroke();
    }
    // Where it stops: a bar across the lane.
    const e0 = at(len, -half * 1.4), e1 = at(len, half * 1.4);
    g.globalAlpha = 0.7 * a; g.strokeStyle = 'rgba(10,12,16,0.75)'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(e0.x, e0.y); g.lineTo(e1.x, e1.y); g.stroke();
    g.globalAlpha = a; g.strokeStyle = color; g.lineWidth = 3;
    g.beginPath(); g.moveTo(e0.x, e0.y); g.lineTo(e1.x, e1.y); g.stroke();
    // Shouldering or reloading: a ring filling at the bar.
    const frac = p.boltTicks > 0 ? 1 - p.boltTicks / Math.max(1, p.boltTotalTicks) : chargeProgress(p, config);
    if (frac < 1) {
      const c = at(len, 0);
      g.globalAlpha = 0.9;
      g.lineWidth = 4; g.strokeStyle = 'rgba(10,12,16,0.75)';
      g.beginPath(); g.arc(c.x, c.y, 12, 0, Math.PI * 2); g.stroke();
      g.lineWidth = 2.5; g.strokeStyle = '#e8ebf0';
      g.beginPath(); g.arc(c.x, c.y, 12, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); g.stroke();
    }
    g.globalAlpha = 1;
  }

  draw(state: GameState, positions: { x: number; z: number }[], sources: (AimSource | null)[], toScreen: ToScreen, toWorld: ToWorld, dt: number) {
    this.clear();
    this.hudDrawn = false;
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const k = 1 - Math.exp(-18 * dt);

    state.players.forEach((p, i) => {
      const src = sources[i];
      if (!src || p.dummy || p.hp <= 0) return;
      // Magazine + reload: one widget on the player, not the crosshair (yusef 2026-12-18).
      if (!state.pool && !state.eight) this.drawAmmo(i, p, positions[i], toScreen, dt);
      // Grenade Launcher: no crosshair, a landing marker on the floor instead.
      // Launcher: kneeling with Aim shows the rocket's path; standing, hip fire is a normal shot (normal crosshair).
      // (the crosshair still draws on top: it shows exactly where the mouse is aiming)
      if (p.rocketShots > 0 && p.stance === 'kneel') this.drawRocketPath(state, p, i, positions[i], toScreen, positions);
      if (p.grenadeShots > 0) { this.drawGrenadeAim(state, p, i, positions[i], src, toScreen, toWorld); return; }
      // A charged Rail Gun: cover doesn't cut the cone.
      const railshot = (p.railshotShots > 0 || p.fpsrailShots > 0) && isCharged(p, config); // only the charged Rail Shot is super
      this.open[i] += ((p.ads ? 0 : 1) - this.open[i]) * k;
      const open = this.open[i];
      const pos = positions[i];

      const useCone = settings.aimStyle === 'cone';
      const hipDeg = hipSpreadAt(state, p, config); // with F2 'Hip close-up floor' it widens up close
      this.spreadS[i] += (hipDeg - this.spreadS[i]) * (this.spreadS[i] === 0 ? 1 : 1 - Math.exp(-40 * dt)); // the sim already eases recovery (p.bloom): only smooth frame jitter
      const spreadDeg = this.spreadS[i];
      const aimDx = Math.cos(p.aim), aimDz = Math.sin(p.aim);
      // Where a shot straight down the aim line stops (cover, or only the outer walls with a Rail Gun).
      // F2 'Hip range': a hip shot fizzles out past config.hipRange, so the crosshair shows it like cover (greyed past it).
      const hipCap = !p.ads && !isCharged(p, config) && config.hipRange > 0 ? Math.min(config.shotRange, config.hipRange) : config.shotRange;
      const stopAt = rayToWorld(railshot ? this.openArena(state.arena) : state.arena, pos.x, pos.z, aimDx, aimDz, hipCap);

      let reach = PAD_REACH;
      let locked = false;
      let mouseAt: { x: number; z: number } | null = null;
      if (src.mouse) {
        // The same point the mouse aims through (input/keyboardMouse.ts): over a body, inside its hit circle.
        const w = mouseAt = toWorld(src.mouse.x, src.mouse.y, pos);
        if (w) reach = Math.max(MIN_REACH, Math.hypot(w.x - pos.x, w.z - pos.z));
      } else if (!useCone) {
        // Stick or touch: how far the stick is pushed sets how far out the crosshair sits (see
        // stickAim.ts). A direct mapping: it follows the thumb, never snaps to players or cover.
        const outer = rayToWorld(this.openArena(state.arena), pos.x, pos.z, aimDx, aimDz, config.shotRange);
        // Locked onto a player (input/lockOn.ts): the crosshair sits on them.
        const lockT = lockHook.lock.target;
        const lockPos = lockT === null || lockT === i || p.ads ? null // the laser never locks
          : lockT < state.players.length ? (state.players[lockT].hp > 0 ? positions[lockT] : null)
          : lockHook.lock.pos; // a Practice target (touch hip lock)
        const want = lockPos ? Math.min(outer, Math.hypot(lockPos.x - pos.x, lockPos.z - pos.z)) : Math.min(outer, stickDistance(src.push ?? 0.55));
        this.reachS[i] += (want - this.reachS[i]) * (1 - Math.exp(-22 * dt)); // eases onto a new lock, smooths jitter
        const others = state.players.map((o, j) => (j === i || o.hp <= 0 ? null : positions[j]));
        locked = !!lockPos || playerAtCrosshair(pos.x, pos.z, p.aim, this.reachS[i], others, (spreadDeg / 2) * DEG, config.playerRadius) !== null;
        reach = Math.max(MIN_REACH, this.reachS[i]);
      }
      const at = (ang: number, dist: number) =>
        toScreen(pos.x + Math.cos(ang) * dist, AIM_HEIGHT, pos.z + Math.sin(ang) * dist);

      const color = `#${PLAYER_COLORS[i].toString(16).padStart(6, '0')}`;
      // The cone dims while you can't fire (sprinting, rolling, reloading, countdown); the crosshair never dims.
      const ready = gunUp(p) && p.boltTicks === 0 && state.phase !== 'countdown';
      const coneAlpha = ready ? 1 : 0.35;
      const alpha = 1;
      const half = (spreadDeg / 2) * DEG * open;
      // How big the crosshair is drawn (2026-12-13, yusef: "cursor is huge on desktop!"). The spread is an
      // angle, so drawn at a far cursor it ballooned; and the close-up floor (Config.hipMinWidth) opens the
      // angle wide for a near enemy, which drawn out at the cursor made a giant ring. Now: the floor's width
      // never grows past what it is at that enemy, and the plain angle is drawn as if the cursor were no
      // farther than HIP_DRAW_MAX (a typical duel). Drawing only: the shot still rolls the full spread.
      const baseHalf = (hipSpreadDeg(p, config) / 2) * DEG, trueHalf = (spreadDeg / 2) * DEG;
      const drawHalf = (dist: number) => {
        const d = Math.max(0.5, dist);
        const hw = Math.max(Math.min(d, HIP_DRAW_MAX) * Math.tan(baseHalf), Math.min(d * Math.tan(trueHalf), config.hipMinWidth / 2));
        return Math.atan(hw / d);
      };
      const range = config.shotRange;
      const start = 0.7; // start the cone just past the muzzle
      // Settings: end the cone at the cursor, or project it the whole way out to the arena edge.
      // Projected, each ray is colored up to where a shot along it would stop; past cover the
      // rest of it is greyed out ("Grey out blocked"), or colored all the way ("Through walls").
      const full = settings.coneLength === 'full';
      const style = settings.coneWalls; // how the part of the cone behind cover is shown
      const blocks = full && style !== 'through' && !railshot;
      const open2 = this.openArena(state.arena);
      let clearPct: number | null = null;

      if (useCone && open > 0.02) {
        const steps = full ? 48 : 12;
        const hit: { x: number; y: number }[] = [], far: { x: number; y: number }[] = [];
        const blocked: boolean[] = [];
        let clearRays = 0;
        for (let s = 0; s <= steps; s++) {
          const ang = p.aim - half + (2 * half * s) / steps;
          const dx = Math.cos(ang), dz = Math.sin(ang);
          if (!full) { hit.push(at(ang, reach)); continue; }
          const edge = Math.max(start, rayToWorld(open2, pos.x, pos.z, dx, dz, range));
          const stop = blocks ? Math.max(start, Math.min(edge, rayToWorld(state.arena, pos.x, pos.z, dx, dz, range))) : edge;
          hit.push(at(ang, stop));
          far.push(at(ang, edge));
          blocked.push(stop < edge - 0.05);
          // "Clear" = this ray gets at least as far as the cursor.
          if (stop >= Math.min(reach, edge) - 0.05) clearRays++;
        }
        if (full) clearPct = Math.round((100 * clearRays) / (steps + 1));
        const a = at(p.aim - half, start), b = at(p.aim + half, start);
        const poly = (pts: { x: number; y: number }[]) => { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (const q of pts) g.lineTo(q.x, q.y); g.closePath(); };

        // Live part: where a hip shot can actually land.
        poly([a, ...hit, b]);
        g.globalAlpha = (full ? 0.08 : 0.12) * coneAlpha * open;
        g.fillStyle = color;
        g.fill();
        g.globalAlpha = 0.75 * coneAlpha * Math.max(0.3, open);
        g.strokeStyle = color;
        g.lineWidth = 1.5;
        g.stroke();

        if (blocks) {
          const behind = () => poly([...hit, ...far.slice().reverse()]);
          const sideLines = (c: string, w: number) => {
            g.strokeStyle = c; g.lineWidth = w;
            g.beginPath(); g.moveTo(hit[0].x, hit[0].y); g.lineTo(far[0].x, far[0].y);
            g.moveTo(hit[steps].x, hit[steps].y); g.lineTo(far[steps].x, far[steps].y);
            g.stroke();
          };
          // Where rays hit cover: a bright line along the impact points.
          const impactLine = (c: string, w: number) => {
            g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round';
            g.beginPath();
            for (let s = 0; s <= steps; s++) {
              if (!blocked[s]) continue;
              if (s === 0 || !blocked[s - 1]) g.moveTo(hit[s].x, hit[s].y); else g.lineTo(hit[s].x, hit[s].y);
              if (s === steps || !blocked[s + 1]) g.lineTo(hit[s].x + 0.01, hit[s].y);
            }
            g.stroke();
            g.lineCap = 'butt';
          };
          if (style === 'stop' || style === 'percent') {
            // A: grey continuation (the earlier look).
            behind(); g.globalAlpha = 0.07 * coneAlpha * open; g.fillStyle = '#9aa1ad'; g.fill();
            g.globalAlpha = 0.35 * coneAlpha * Math.max(0.3, open); sideLines('#9aa1ad', 1);
          } else if (style === 'hatch') {
            // B: red hatching behind cover, plus a red impact line on the cover face.
            behind(); g.globalAlpha = 0.55 * coneAlpha * open; g.fillStyle = this.hatch(); g.fill();
            g.globalAlpha = 0.5 * coneAlpha * Math.max(0.3, open); sideLines('#ff5a5a', 1);
            g.globalAlpha = 0.95 * coneAlpha * Math.max(0.3, open); impactLine('#ff4d4d', 3);
          } else if (style === 'cut') {
            // C: nothing drawn behind cover; the blocked rays end in a hard white-red impact edge.
            g.globalAlpha = coneAlpha * Math.max(0.3, open); impactLine('#ffffff', 4);
            impactLine('#ff3b3b', 2);
          }
        }
      }

      // D: "% clear" readout by the crosshair: how much of the spread gets as far as the cursor.
      if (useCone && style === 'percent' && clearPct !== null && open > 0.3) {
        const cp = at(p.aim, reach);
        const t = clearPct / 100;
        g.globalAlpha = coneAlpha * Math.min(1, (open - 0.3) / 0.4);
        g.font = '700 13px system-ui, sans-serif';
        g.textBaseline = 'middle';
        const txt = `${clearPct}% clear`;
        const w = g.measureText(txt).width + 12;
        g.fillStyle = 'rgba(10,12,16,0.7)';
        g.beginPath(); g.roundRect(cp.x + 16, cp.y - 11, w, 22, 6); g.fill();
        g.fillStyle = t > 0.85 ? '#7dff9a' : t > 0.4 ? '#ffcf5c' : '#ff5a5a';
        g.fillText(txt, cp.x + 22, cp.y);
      }

      // Sticks: the crosshair swings to a new aim (a fresh lock) over a few frames instead of teleporting.
      if (src.mouse || useCone) this.aimS[i] = p.aim;
      else this.aimS[i] += Math.atan2(Math.sin(p.aim - this.aimS[i]), Math.cos(p.aim - this.aimS[i])) * (1 - Math.exp(-28 * dt));
      const shownAim = this.aimS[i];
      // Mouse: the crosshair sits exactly on the aim point at rifle height, which is the cursor itself
      // (pure projection, no assist), so the crosshair is always on the laser and the shot line.
      const smooth = src.mouse && !useCone ? settings.hipCursorSmooth : 'off';
      let c = mouseAt && (reach > MIN_REACH || smooth !== 'off') ? toScreen(mouseAt.x, AIM_HEIGHT, mouseAt.z) : at(shownAim, reach);
      let radius: number | undefined, blockedIn: boolean | undefined;
      if (smooth !== 'off' && mouseAt) {
        // Bracket size from the cursor's own distance and direction, the same on both sides. The old way measured
        // the spread's edges along the sim's aim (last tick, from the rifle's offset line) against the drawn body
        // (this frame), so any frame where the two disagreed (turning, starting to move, the camera following)
        // made the brackets jump; near your own body the crosshair even left the cursor. Then it eases.
        const dx = mouseAt.x - pos.x, dz = mouseAt.z - pos.z, d = Math.hypot(dx, dz) || 1;
        const w = Math.max(MIN_REACH, d) * Math.tan(drawHalf(Math.max(MIN_REACH, d))); // drawn spread half-width at the cursor (m)
        const nx = (-dz / d) * w, nz = (dx / d) * w;
        const e1 = toScreen(mouseAt.x + nx, AIM_HEIGHT, mouseAt.z + nz), e2 = toScreen(mouseAt.x - nx, AIM_HEIGHT, mouseAt.z - nz);
        const want = (Math.hypot(e1.x - c.x, e1.y - c.y) + Math.hypot(e2.x - c.x, e2.y - c.y)) / 2;
        const rate = smooth === 'strong' ? 12 : 30;
        this.hipR[i] = this.hipR[i] < 0 ? want : this.hipR[i] + (want - this.hipR[i]) * (1 - Math.exp(-rate * dt));
        radius = this.hipR[i] * open;
        // Strong: the crosshair trails the cursor a hair in hip fire (evens out uneven mouse steps per frame);
        // it closes onto the cursor as Aim comes up, so the laser's crosshair is always exact.
        const prevC = this.ctrS[i];
        if (smooth === 'strong' && prevC) {
          const f = 1 - Math.exp(-45 * dt);
          let ox = (prevC.x - c.x) * (1 - f), oy = (prevC.y - c.y) * (1 - f);
          const off = Math.hypot(ox, oy), MAX = 8; // never more than 8 px behind; a jump (respawn, alt-tab) snaps
          if (off > 60) ox = oy = 0; else if (off > MAX) { ox *= MAX / off; oy *= MAX / off; }
          c = { x: c.x + ox * open, y: c.y + oy * open };
        }
        this.ctrS[i] = c;
        // Cover between you and the cursor: switch the grey "blocked" look only once it has held for 60 ms.
        const now = (stopAt < Math.max(MIN_REACH, d) - 0.3);
        const b = this.blockS[i], t = performance.now();
        if (now === b.on) b.since = t;
        else if (t - b.since > 60) { b.on = now; b.since = t; }
        blockedIn = b.on;
      } else { this.hipR[i] = -1; this.ctrS[i] = null; }
      const closed = 1 - open;
      if (useCone) {
        // Crosshair at the cursor: grows in as the cone closes.
        g.globalAlpha = alpha;
        g.strokeStyle = color;
        g.fillStyle = color;
        g.lineWidth = 2;
        const gap = 4 + open * 6, len = 4 + closed * 6;
        g.beginPath();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          g.moveTo(c.x + dx * gap, c.y + dy * gap);
          g.lineTo(c.x + dx * (gap + len * (0.4 + 0.6 * closed)), c.y + dy * (gap + len * (0.4 + 0.6 * closed)));
        }
        g.stroke();
        g.beginPath();
        g.arc(c.x, c.y, 1.8, 0, Math.PI * 2);
        g.fill();
      } else {
        this.drawSpreadCrosshair(shownAim, reach, c, drawHalf(reach) * open, open, stopAt, !!src.mouse, locked, ready, color, at, radius, blockedIn);
      }

      // Empowered-shot charge ring around the crosshair (kneeling only).
      if (p.ads && p.stance === 'kneel' && closed > 0.3) {
        const frac = chargeProgress(p);
        const r = 15;
        g.globalAlpha = 0.25 * alpha;
        g.beginPath(); g.arc(c.x, c.y, r, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = alpha;
        g.strokeStyle = isCharged(p) ? '#ffffff' : color;
        g.lineWidth = isCharged(p) ? 3 : 2;
        g.beginPath(); g.arc(c.x, c.y, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); g.stroke();
      }

      // Reload (bolt cycle): a ring around the crosshair fills clockwise until the next round is chambered.
      if (p.boltTicks > 0 && !p.reloading) {
        const total = Math.max(1, p.boltTotalTicks);
        const frac = 1 - p.boltTicks / total;
        const r = 12;
        g.globalAlpha = 0.9;
        g.lineWidth = 4;
        g.strokeStyle = 'rgba(10,12,16,0.75)';
        g.beginPath(); g.arc(c.x, c.y, r, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 2.5;
        g.strokeStyle = '#e8ebf0';
        g.beginPath(); g.arc(c.x, c.y, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); g.stroke();
      }

      g.globalAlpha = 1;
    });
  }
}
