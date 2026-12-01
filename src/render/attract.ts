import { BotBrain } from '../bot/brain';
import { PALETTE } from '../colors';
import { config, type Config } from '../config';
import { isTouchDevice } from '../input/touch';
import { MAPS } from '../sim/arena';
import { createGame, step } from '../sim/sim';
import { MAP_IDS, type GameState } from '../sim/types';
import { setPlayerColors, type GameRenderer } from './scene';
import { isSoftwareRenderer } from './hwaccel';

/**
 * The menu's attract mode (yusef 2026-12-01): behind the title screen, the invite screen and the room,
 * bots play real Blitz on one map after another, so a first-time visitor sees what the game looks like.
 * It is a plain offline sim the renderer draws through a dim, a vignette and (on desktops) a light blur.
 * No sound, no HUD, no name tags.
 *
 * It waits for the one-time logo intro to finish before it builds anything, so the intro never stutters.
 * Phones draw it at 30 fps and fewer pixels. Weak devices (and reduced motion, Data Saver, software
 * WebGL, or a frame rate that can't keep up) get a still: one frame of real action, drawn once.
 */

const SHOT_TIME = 16; // seconds each map is on screen...
const SHOT_MAX = 24; // ...or longer, up to this, until somebody has been sniped
const PREROLL = 2.5; // seconds of play run unseen before a map fades in, so it opens mid-fight
const FADE_IN = 1.1;
const FADE_OUT = 0.55;
const LOAD_BUDGET_MS = 6; // sim time per frame while a map loads behind the black
const PHONE_FPS = 30;
const DUEL = [0, 7]; // Red and White (the brand)
const FFA = [0, 7, 1, 4]; // + Blue and Yellow
/** A tighter power-up schedule than a real match, so a 16 s shot usually shows one being grabbed. */
const reelConfig = (): Config => ({ ...config, pickupFirstDelay: 3, pickupInterval: 6, pickupMax: 2, powerups: 1 });

type Phase = 'wait' | 'load' | 'in' | 'show' | 'out';

/** A still frame instead of the live reel? (Decided once, before anything is built.) */
const FORCED = new URLSearchParams(location.search).get('attract'); // `?attract=live` or `?attract=still` (testing)
function wantsStill(renderer: GameRenderer): boolean {
  if (FORCED === 'live' || FORCED === 'still') return FORCED === 'still';
  try { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return true; } catch { /* old browser */ }
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  if (nav.connection?.saveData) return true;
  if ((nav.hardwareConcurrency ?? 8) <= 2 || (nav.deviceMemory ?? 8) <= 2) return true;
  const gpu = renderer.gpuName();
  return !!gpu && isSoftwareRenderer(gpu) && !navigator.webdriver; // (automated browsers run in software on purpose)
}

export class AttractReel {
  /** The reel's own game; null until the first map loads. */
  state: GameState | null = null;
  private prev: { x: number; z: number }[] = [];
  private brains: BotBrain[] = [];
  private cfg: Config = reelConfig();
  private order: string[] = [];
  private shots = 0;
  private phase: Phase = 'wait';
  private t = 0; // seconds in the current phase
  private shown = 0; // seconds this map has been on screen
  private kills = 0;
  private acc = 0;
  private preroll = 0; // ticks still to run unseen
  private readonly phone = isTouchDevice();
  private still: boolean | null = null;
  private stillDrawn = '';
  private lastDraw = 0;
  private slow = 0;
  private sampled = 0;
  private active = false;
  private waitedFor = 0;
  private readonly veil: HTMLElement;
  private readonly fade: HTMLElement;
  private readonly caption: HTMLElement;

  constructor(private renderer: GameRenderer, private introBusy: () => boolean) {
    this.veil = Object.assign(document.createElement('div'), { className: 'attract-veil' });
    this.fade = Object.assign(document.createElement('div'), { className: 'attract-fade' });
    this.caption = Object.assign(document.createElement('div'), { className: 'attract-caption' });
    for (const el of [this.veil, this.fade, this.caption]) el.setAttribute('aria-hidden', 'true');
    document.querySelector('#game')!.after(this.veil, this.fade, this.caption);
    this.fade.style.opacity = '1'; // black until the first map is ready
  }

  /** Called every frame while a menu screen is up. */
  frame(now: number, dt: number) {
    if (!this.active) this.enter();
    this.still ??= wantsStill(this.renderer);
    this.t += dt;
    switch (this.phase) {
      case 'wait':
        this.waitedFor += dt;
        // Build nothing while the logo intro plays (it gives up waiting after 6 s, in case the intro hangs).
        if (this.introBusy() && this.waitedFor < 6) return;
        this.load();
        return;
      case 'load':
        if (!this.runPreroll()) return;
        this.draw(now, dt, true); // builds the map's meshes while it's still black
        this.go('in');
        this.setFade(0, this.still ? 0.6 : FADE_IN);
        return;
      case 'in':
      case 'show':
        if (this.phase === 'in' && this.t >= FADE_IN) this.go('show');
        if (this.still) { this.drawStill(now); return; }
        this.advance(dt);
        this.draw(now, dt, false);
        this.watchFrameRate(dt);
        this.shown += dt;
        if (this.shown >= SHOT_TIME && (this.kills > 0 || this.shown >= SHOT_MAX)) { this.go('out'); this.setFade(1, FADE_OUT); }
        return;
      case 'out':
        this.advance(dt);
        this.draw(now, dt, false);
        if (this.t >= FADE_OUT) this.load();
    }
  }

  /** A match (or practice) took over the screen: hand the renderer back as it was. */
  leave() {
    if (!this.active) return;
    this.active = false;
    document.body.classList.remove('attract', 'attract-phone');
    this.renderer.attract = false;
    this.renderer.setPixelCap(null);
    this.caption.classList.remove('on');
  }

  private enter() {
    this.active = true;
    document.body.classList.add('attract');
    document.body.classList.toggle('attract-phone', this.phone);
    this.renderer.attract = true;
    this.renderer.setPixelCap(this.phone ? 1 : 1.25); // under the blur and dim nobody misses the pixels
    // Coming back from a match: the renderer drew something else meanwhile, so start a fresh map from black.
    if (this.phase !== 'wait') { this.setFade(1, 0); this.load(); }
  }

  private go(p: Phase) { this.phase = p; this.t = 0; }

  private setFade(opacity: number, seconds: number) {
    this.fade.style.transition = seconds ? `opacity ${seconds}s ease` : 'none';
    this.fade.style.opacity = String(opacity);
  }

  /** Start the next map: a new game, run unseen (a slice per frame) until the fighting has started. */
  private load() {
    if (!this.order.length) {
      // Every map once, in a fresh order, then again. The first one is the Firing Range, like a real Blitz.
      const rest = MAP_IDS.filter((m) => m !== 'range' && MAPS[m]);
      for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      this.order = this.shots === 0 ? ['range', ...rest] : rest;
    }
    const map = this.order.shift()!;
    // Mostly duels (the heart of the game); every third map a four-way free-for-all.
    const colors = this.shots % 3 === 2 && !this.phone ? FFA : DUEL;
    this.shots++;
    this.cfg = reelConfig();
    const seed = (Math.random() * 2 ** 31) | 0;
    this.state = createGame({ seed, players: colors.length, rules: { mode: 'blitz', hp: 3, minutes: 10, map } }, this.cfg);
    setPlayerColors(colors.map((c) => PALETTE[c].hex));
    this.brains = colors.map(() => new BotBrain('hard'));
    this.prev = this.state.players.map((p) => ({ x: p.x, z: p.z }));
    this.preroll = Math.round((this.cfg.countdownTime + PREROLL) * this.cfg.tickRate);
    this.kills = 0; this.shown = 0; this.acc = 0; this.stillDrawn = '';
    this.caption.textContent = MAPS[map]?.name ?? '';
    this.caption.classList.remove('on');
    this.go('load');
  }

  /** True once the pre-roll is done. */
  private runPreroll(): boolean {
    const s = this.state!;
    const until = performance.now() + LOAD_BUDGET_MS;
    while (this.preroll > 0 && performance.now() < until) { this.tick(); this.preroll--; }
    if (this.preroll > 0) return false;
    this.kills = 0; // kills in the pre-roll didn't happen on screen
    s.events = [];
    this.caption.classList.add('on');
    return true;
  }

  private tick() {
    const s = this.state!;
    this.prev = s.players.map((p) => ({ x: p.x, z: p.z }));
    step(s, s.players.map((_, i) => this.brains[i].think(s, i, this.cfg)), this.cfg);
    for (const e of s.events) if (e.type === 'eliminated' && e.by !== e.player) this.kills++;
  }

  private advance(dt: number) {
    const TICK = 1 / this.cfg.tickRate;
    this.acc += Math.min(dt, 0.1);
    let n = 0;
    while (this.acc >= TICK && n < 5) {
      this.tick();
      this.renderer.onEvents(this.state!.events, this.state!);
      this.acc -= TICK; n++;
    }
    if (n === 5) this.acc = 0;
  }

  private draw(now: number, dt: number, force: boolean) {
    // Phones draw every other frame or so: the reel is backdrop, not the game.
    if (!force && this.phone && now - this.lastDraw < 1000 / PHONE_FPS - 2) return;
    const step = this.lastDraw ? Math.min(0.1, (now - this.lastDraw) / 1000) : dt;
    this.lastDraw = now;
    const s = this.state!;
    this.renderer.render(s, this.prev, Math.min(1, this.acc * this.cfg.tickRate), force ? 0 : step, s.hitstop > 0);
  }

  /** The still: drawn once, and again only when the window changes size. */
  private drawStill(now: number) {
    const key = `${innerWidth}x${innerHeight}`;
    if (key === this.stillDrawn) return;
    this.stillDrawn = key;
    this.draw(now, 0, true);
  }

  /** A device that can't keep a smooth frame rate behind the menu gets the still instead. */
  private watchFrameRate(dt: number) {
    if (FORCED === 'live' || this.shown < 1.5 || dt <= 0 || dt > 0.25) return; // the map's first moments include building it
    this.sampled++;
    if (dt > 1 / 24) this.slow++;
    if (this.sampled < 90) return;
    if (this.slow > this.sampled * 0.6) { this.still = true; this.stillDrawn = ''; }
    this.sampled = this.slow = 0;
  }
}
