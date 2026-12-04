import { musicGain, onAudioPrefs } from '../audioPrefs';
import menuFamilies from '../assets/music/menu-families.mp3';
import matchBreath from '../assets/music/match-breath.mp3';

/**
 * Background music: CC0 lofi by HoliznaCC0 (src/assets/music, credits in CREDITS.md). The menu plays "Families" and
 * matches play "Breath", yusef's picks (2026-12-02). With MATCH_TRACKS empty, matches would play no music.
 *
 * The menu loop plays on the front screens and the results card. A match track starts on the match's "FIGHT" and then
 * just plays on the wall clock. It is never driven by the sim (yusef 2026-12-03: the music stuttered, jumped and
 * seemed to play twice in matches): rollbacks, stalls, desync repairs, the hidden-tab ticker and catch-up frames
 * all move the sim clock against real time, and re-seeking the track to follow it was what made it jump.
 * So: exactly two media elements for the whole page (menu, match), each started at most once per cue, and the only
 * thing a frame does is fade their volume.
 *
 * Outside iOS the music doesn't go through the Web Audio graph at all, only the element's own volume, so a busy
 * fight's sound effects (many voices, the limiter) can't starve it. iOS ignores element volume, so there it is
 * routed through a gain node on the sound effects' context as before.
 *
 * Nothing plays before the first click or key (browsers forbid it, unless they allow this site autoplay: main.ts asks).
 * The menu loop plays from the moment the menu loads, under the logo intro too.
 */
// Imported, so each build gives the files content-hashed names: a regenerated track is never served stale from a cache.
export const MENU_TRACK = menuFamilies;
export const MATCH_TRACKS: string[] = [matchBreath]; // every match, from FIGHT (yusef's pick, 2026-12-02)

/** Where the music should be. `match`: which track, and `cue`, a name for this match/Blitz game (a new cue restarts it). */
export type MusicScene =
  | { kind: 'silent' }
  | { kind: 'menu' }
  | { kind: 'match'; track: number; cue: string; duck: boolean }
  | { kind: 'countdown' }; // a match about to start: the menu music fades out

const FADE_IN = 1.6; // seconds (time constant x3 or so)
const FADE_OUT = 0.6;
const FIRST_FADE_IN = 0.45; // the menu loop's first start (with the logo intro): in at once, not a slow swell
const MENU_LEVEL = 0.9; // the menu loop sits a touch under the match tracks
const DUCK_LEVEL = 0.55; // between Blitz games and rounds, under the announcer flashes
const SILENT = 0.002;

interface Player {
  el: HTMLAudioElement;
  gain: GainNode | null; // iOS only (see IOS)
  src: string;
  target: number; // where the fade is heading
  level: number; // where it is (before the music slider)
  wantPlay: boolean; // play() asked for and not yet paused
  pending: boolean; // a play() promise in flight: don't stack another
}

/**
 * iOS lets a media element play later only if it was first started inside a tap, and ignores `el.volume`.
 * Other browsers allow it once the page has had any click (sticky activation), so there the match track needn't
 * start (and download) on the first click: it loads when a match is about to begin.
 */
const IOS = typeof navigator !== 'undefined' && (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

/**
 * What the phone's lock screen / media controls show while the music plays: the red reticle icon (yusef liked it there,
 * 2026-12-03), not the home-screen app icon (the stacked wordmark).
 */
function setNowPlaying() {
  try {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const src = new URL('icon-reticle-512.png', document.baseURI).href;
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Snipefight', artwork: [{ src, sizes: '512x512', type: 'image/png' }] });
  } catch { /* not supported: the browser picks the page icon */ }
}

/** The one live Music on the page: a second one (a hot reload, a stray constructor) silences the first for good. */
let live: Music | null = null;

export class Music {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private menu: Player | null = null;
  private match: Player | null = null; // none while MATCH_TRACKS is empty
  private matchCue = ''; // the cue the match player was last started for
  private lastFrame = 0;
  private dead = false;
  private unlocked = false;
  private menuHeard = false; // the menu loop has been heard once: its first start is quick
  /** How many times each element was (re)started from the top: tests check a match starts its track exactly once. */
  readonly starts = { menu: 0, match: 0 };

  constructor() {
    live?.dispose();
    live = this;
    onAudioPrefs(() => this.applyVolume());
    setNowPlaying();
    // Frames stop while the page is hidden, so nothing would ever fade the music out: a locked phone or a backgrounded
    // tab or installed app kept the loop playing (and iOS showed it as a now-playing track on the lock screen).
    // Pause both now; the next visible frame's update() starts whichever should be heard again.
    if (typeof document !== 'undefined') {
      const onHide = () => { if (document.hidden) this.suspend(); };
      document.addEventListener('visibilitychange', onHide);
      window.addEventListener('pagehide', () => this.suspend());
    }
  }

  /** The page went into the background: stop the media elements (their fade targets stay, so they come back). */
  private suspend() {
    for (const p of [this.menu, this.match]) if (p) { p.wantPlay = false; if (!p.el.paused) p.el.pause(); }
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) { try { navigator.mediaSession.playbackState = 'paused'; } catch { /* not supported */ } }
  }

  /** Call from a user gesture (after the sound effects unlock), with their AudioContext. Only the first call counts. */
  unlock(ctx: AudioContext | null) {
    if (this.dead || this.unlocked) return;
    if (IOS) {
      if (!ctx) return;
      this.ctx = ctx;
      this.bus = ctx.createGain();
      this.bus.connect(ctx.destination);
    }
    this.unlocked = true;
    this.menu ??= this.player(MENU_TRACK, 'auto');
    // The match track (2.4 MB) waits until a match is near (see update), except on iOS (see IOS).
    this.match = MATCH_TRACKS.length ? this.player(MATCH_TRACKS[0], IOS ? 'auto' : 'none') : null;
    this.applyVolume();
    // iOS only lets a media element play once it has been started inside a gesture: start them now (silent).
    if (IOS) for (const p of [this.menu, this.match]) if (p) p.el.play().then(() => { if (!p.wantPlay) p.el.pause(); }).catch(() => { /* retried by update */ });
  }

  /**
   * Start loading the menu loop before anything can play (main.ts, at page load), so it is ready the moment sound is
   * allowed. Not on iOS, where the element must be made inside a tap to play later (see unlock).
   */
  preloadMenu() {
    if (this.dead || this.menu || IOS) return;
    this.menu = this.player(MENU_TRACK, 'auto');
  }

  private player(src: string, preload: 'auto' | 'none'): Player {
    const el = new Audio();
    el.loop = true;
    el.preload = preload;
    el.src = src;
    el.volume = 0;
    let gain: GainNode | null = null;
    if (this.ctx && this.bus) {
      el.crossOrigin = 'anonymous';
      gain = this.ctx.createGain();
      gain.gain.value = 0;
      this.ctx.createMediaElementSource(el).connect(gain).connect(this.bus);
    }
    return { el, gain, src, target: 0, level: 0, wantPlay: false, pending: false };
  }

  private applyVolume() {
    if (this.ctx && this.bus) this.bus.gain.setTargetAtTime(musicGain(), this.ctx.currentTime, 0.05);
    for (const p of [this.menu, this.match]) if (p) this.output(p);
  }

  /** Put a player's fade level (and, outside iOS, the music slider) on its output. */
  private output(p: Player) {
    if (p.gain && this.ctx) p.gain.gain.setTargetAtTime(p.level, this.ctx.currentTime, 0.03);
    else p.el.volume = Math.max(0, Math.min(1, p.level * musicGain()));
  }

  private play(p: Player) {
    p.wantPlay = true;
    if (!p.el.paused || p.pending) return;
    p.pending = true;
    p.el.play().then(() => { p.pending = false; if (!p.wantPlay) p.el.pause(); }, () => { p.pending = false; /* retried next frame */ });
  }

  private pause(p: Player) {
    p.wantPlay = false;
    if (!p.el.paused) p.el.pause();
  }

  /** Move a player's level toward its target, starting it when it must be heard and pausing it once silent. */
  private step(p: Player, dt: number, fadeIn = FADE_IN) {
    if (p.level !== p.target) {
      const tau = (p.target > p.level ? fadeIn : FADE_OUT) / 3;
      p.level += (p.target - p.level) * (1 - Math.exp(-dt / tau));
      if (Math.abs(p.level - p.target) < SILENT) p.level = p.target;
      this.output(p);
    }
    if (p.target > 0) this.play(p);
    else if (p.level <= SILENT) this.pause(p); // a hidden loop costs nothing
  }

  /** Each frame: where the music should be. Safe to call any number of times: it never restarts a playing track. */
  update(scene: MusicScene) {
    const now = performance.now();
    const dt = this.lastFrame ? Math.min(0.25, (now - this.lastFrame) / 1000) : 0;
    this.lastFrame = now;
    if (this.dead || !this.unlocked || !this.menu) return;
    if (typeof document !== 'undefined' && document.hidden) return; // backgrounded: stays paused (see suspend)
    if (this.ctx && this.ctx.state !== 'running') return; // iOS: waits for the next gesture's resume
    this.menu.target = scene.kind === 'menu' ? MENU_LEVEL : 0;
    this.step(this.menu, dt, this.menuHeard ? FADE_IN : FIRST_FADE_IN);
    if (this.menu.level >= MENU_LEVEL * 0.9) this.menuHeard = true;
    // A match is about to start: fetch its track now, if a room didn't already (prefetch).
    if (scene.kind !== 'menu' && scene.kind !== 'silent') this.prefetch();
    const m = this.match;
    if (!m) return;
    if (scene.kind === 'match' && scene.cue !== this.matchCue) {
      // A new match or Blitz game: cut whatever was left of the last one and start this one from the top, once.
      this.matchCue = scene.cue;
      const src = MATCH_TRACKS[scene.track % MATCH_TRACKS.length];
      this.pause(m);
      m.level = 0;
      this.output(m);
      if (m.src !== src) { m.el.src = src; m.src = src; }
      if (m.el.readyState >= 1) { try { m.el.currentTime = 0; } catch { /* not seekable yet: it starts at 0 anyway */ } }
      this.starts.match++;
    }
    m.target = scene.kind === 'match' ? (scene.duck ? DUCK_LEVEL : 1) : 0;
    if (scene.kind !== 'match' && scene.kind !== 'countdown') this.matchCue = '';
    this.step(m, dt);
  }

  /** A match is likely soon (a room opened): start loading its track. A no-op once it is loading. */
  prefetch() {
    const el = this.match?.el;
    if (!el || el.preload !== 'none') return;
    el.preload = 'auto';
    el.load();
  }

  /** Stop everything for good (a newer Music took over). */
  dispose() {
    this.dead = true;
    for (const p of [this.menu, this.match]) if (p) { p.wantPlay = false; p.el.pause(); p.el.removeAttribute('src'); p.el.load(); }
  }

  /** Tests and debugging: what each player is doing. */
  debug() {
    const d = (p: Player | null) => p && { src: p.src, paused: p.el.paused, ready: p.el.readyState, net: p.el.networkState, err: p.el.error?.code ?? null, dur: p.el.duration, time: p.el.currentTime, level: p.level, target: p.target, volume: p.el.volume, webAudio: !!p.gain };
    return { ctx: this.ctx?.state ?? null, menu: d(this.menu), match: d(this.match), cue: this.matchCue, starts: { ...this.starts } };
  }
}
