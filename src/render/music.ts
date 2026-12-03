import { musicGain, onAudioPrefs } from '../audioPrefs';
import menuFamilies from '../assets/music/menu-families.mp3';
import matchBreath from '../assets/music/match-breath.mp3';

/**
 * Background music: CC0 lofi by HoliznaCC0 (src/assets/music, credits in CREDITS.md). The menu plays "Families" and
 * matches play "Breath", yusef's picks (2026-12-02). With MATCH_TRACKS empty, matches would play no music.
 *
 * The menu loop plays on the front screens and the results card. A match track starts on the match's "FIGHT" tick and
 * plays from where the sim clock says it should be, so everyone in the match hears the same bar at the same time with
 * nothing sent over the network: every client's sim reaches that tick together. Online, if this browser drifts
 * (a stall while it loaded, a backgrounded tab), it skips back into place. Blitz starts a new track with each game.
 *
 * Nothing plays before the first click or key (browsers forbid it) or while the logo intro is on.
 */
// Imported, so each build gives the files content-hashed names: a regenerated track is never served stale from a cache.
export const MENU_TRACK = menuFamilies;
export const MATCH_TRACKS: string[] = [matchBreath]; // every match, from FIGHT (yusef's pick, 2026-12-02)

/** Where the music should be. `match`: the track and the sim tick it started on. */
export type MusicScene =
  | { kind: 'silent' }
  | { kind: 'menu' }
  | { kind: 'match'; track: number; startTick: number; tick: number; tickRate: number; duck: boolean; strict: boolean }
  | { kind: 'countdown' }; // a match about to start: the menu music fades out

const FADE_IN = 1.6; // seconds (time constant x3 or so)
const FADE_OUT = 0.6;
const MENU_LEVEL = 0.9; // the menu loop sits a touch under the match tracks
const DUCK_LEVEL = 0.55; // between Blitz games and rounds, under the announcer flashes

interface Player { el: HTMLAudioElement; gain: GainNode; src: string; level: number }

/**
 * iOS lets a media element play later only if it was first started inside a tap. Other browsers allow
 * it once the page has had any click (sticky activation), so there the match track needn't start (and
 * download) on the first click: it loads when a match is about to begin.
 */
const IOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

export class Music {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private menu: Player | null = null;
  private match: Player | null = null; // none while MATCH_TRACKS is empty
  private matchKey = ''; // track + start tick the match player is set up for
  private lastSeek = 0;

  constructor() {
    onAudioPrefs(() => this.applyVolume());
  }

  /** Call from a user gesture (after the sound effects unlock), with their AudioContext. */
  unlock(ctx: AudioContext | null) {
    if (!ctx || this.ctx) return;
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.connect(ctx.destination);
    this.applyVolume();
    this.menu = this.player(MENU_TRACK, 'auto');
    // The match track (2.4 MB) waits until a match is near (see update), except on iOS (see IOS).
    this.match = MATCH_TRACKS.length ? this.player(MATCH_TRACKS[0], IOS ? 'auto' : 'none') : null;
    // iOS only lets a media element play once it has been started inside a gesture: start them now (silent).
    for (const p of IOS ? [this.menu, this.match] : [this.menu]) if (p) p.el.play().then(() => { if (p.level === 0) p.el.pause(); }).catch(() => { /* retried by update */ });
  }

  private player(src: string, preload: 'auto' | 'none'): Player {
    const el = new Audio();
    el.loop = true;
    el.preload = preload;
    el.crossOrigin = 'anonymous';
    el.src = src;
    const gain = this.ctx!.createGain();
    gain.gain.value = 0;
    this.ctx!.createMediaElementSource(el).connect(gain).connect(this.bus!);
    return { el, gain, src, level: 0 };
  }

  private applyVolume() {
    if (!this.ctx || !this.bus) return;
    this.bus.gain.setTargetAtTime(musicGain(), this.ctx.currentTime, 0.05);
  }

  /** Fade a player toward `level`, pausing it once it is silent (so a hidden loop costs nothing). */
  private fade(p: Player, level: number) {
    if (!this.ctx) return;
    if (p.level === level) {
      if (level === 0 && !p.el.paused && p.gain.gain.value < 0.002) p.el.pause();
      return;
    }
    p.gain.gain.cancelScheduledValues(this.ctx.currentTime);
    p.gain.gain.setTargetAtTime(level, this.ctx.currentTime, (level > p.level ? FADE_IN : FADE_OUT) / 3);
    p.level = level;
    if (level > 0 && p.el.paused) p.el.play().catch(() => { p.level = -1; /* try again next frame */ });
  }

  /** Each frame: where the music should be. */
  update(scene: MusicScene) {
    if (!this.ctx || !this.menu) return;
    if (this.ctx.state === 'suspended') return; // waits for the next gesture's resume
    this.fade(this.menu, scene.kind === 'menu' ? MENU_LEVEL : 0);
    // A match is about to start: fetch its track now, if a room didn't already (prefetch).
    if (scene.kind !== 'menu' && scene.kind !== 'silent') this.prefetch();
    if (scene.kind !== 'match' || !this.match) {
      if (this.match) this.fade(this.match, 0);
      if (scene.kind !== 'countdown') this.matchKey = '';
      return;
    }
    const src = MATCH_TRACKS[scene.track % MATCH_TRACKS.length];
    const key = `${src}@${scene.startTick}`;
    const el = this.match.el;
    const at = Math.max(0, (scene.tick - scene.startTick) / scene.tickRate);
    if (key !== this.matchKey) {
      // A new match or Blitz game: cut the old track and start this one where the clock says.
      this.matchKey = key;
      this.match.gain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.match.gain.gain.setValueAtTime(0, this.ctx.currentTime);
      this.match.level = 0;
      if (this.match.src !== src) { el.src = src; this.match.src = src; }
      const t0 = performance.now();
      this.seek(el, () => at + (performance.now() - t0) / 1000); // (the file may still be loading)
      this.lastSeek = t0;
    } else if (scene.strict && !el.paused && el.readyState >= 3 && performance.now() - this.lastSeek > 4000) {
      // Online: keep within a quarter second of everyone else.
      const want = this.wrap(el, at);
      const off = Math.abs(el.currentTime - want);
      if (Math.min(off, isFinite(el.duration) ? el.duration - off : off) > 0.25) { this.seek(el, () => at); this.lastSeek = performance.now(); }
    }
    this.fade(this.match, scene.duck ? DUCK_LEVEL : 1);
  }

  /** A match is likely soon (a room opened): start loading its track. A no-op once it is loading. */
  prefetch() {
    const el = this.match?.el;
    if (!el || el.preload !== 'none') return;
    el.preload = 'auto';
    el.load();
  }

  /** Tests and debugging: what each player is doing. */
  debug() {
    const d = (p: Player | null) => p && { src: p.src, paused: p.el.paused, ready: p.el.readyState, net: p.el.networkState, err: p.el.error?.code ?? null, dur: p.el.duration, time: p.el.currentTime, level: p.level, gain: p.gain.gain.value };
    return { ctx: this.ctx?.state ?? null, bus: this.bus?.gain.value ?? null, menu: d(this.menu), match: d(this.match), key: this.matchKey };
  }

  private wrap(el: HTMLAudioElement, at: number) {
    return isFinite(el.duration) && el.duration > 0 ? at % el.duration : at;
  }

  private seek(el: HTMLAudioElement, at: () => number) {
    const go = () => { try { el.currentTime = this.wrap(el, at() + 0.05); } catch { /* not seekable yet */ } };
    if (el.readyState >= 1) go(); else el.addEventListener('loadedmetadata', go, { once: true });
  }
}
