import { isTouchDevice } from '../input/touch';
import { DEV_ONLY_MAPS } from '../sim/types';
import { noMediaChrome } from './logoIntro';
import { MAPS } from '../sim/arena';

/**
 * The menu's background (yusef 2026-12-01): pre-rendered clips of bots playing Blitz, one map after
 * another, behind the title screen, the invite screen and the room. Each clip is 8 s of the best action
 * found for that map (tools/record-menu-reel.cjs), with a slight dim baked in: 1080p for desktops (public/reel/hd/,
 * yusef 2026-12-02: the 540p ones looked blurry on a big screen) and 540p for phones (public/reel/);
 * CSS adds a vignette and crossfades from one clip to the next.
 *
 * Starts at once: the poster (the first clip's first frame) shows on the first frame, and the clip takes
 * over as soon as it can play. Only the clip playing and the next one are ever loaded. Reduced motion or
 * Data Saver keeps the poster; so does a browser that refuses to autoplay (e.g. iOS Low Power Mode).
 * `?attract=off` turns it off (main.ts), `?attract=still` shows only the poster.
 */
const CLIPS = ['range', 'barn', 'highrise', 'concert', 'airport', 'diner', 'train', 'temple', 'west', 'lab', 'pool', 'mansion', ...DEV_ONLY_MAPS]; // a map still in dev builds only has its clip in dev builds only
type Connection = { saveData?: boolean; effectiveType?: string; downlink?: number };
/**
 * Desktops and big screens get the sharp 1080p set (~2.2 Mbps); phones, Data Saver and slow
 * connections the light 540p one (~0.7 Mbps). Chrome and Edge report the connection; others are assumed fast.
 */
const DIR = (() => {
  const c = (navigator as Navigator & { connection?: Connection }).connection;
  const slow = !!c && ((c.effectiveType !== undefined && c.effectiveType !== '4g') || (c.downlink !== undefined && c.downlink > 0 && c.downlink < 5));
  const big = Math.max(screen.width, screen.height) * (window.devicePixelRatio || 1) > 1400;
  return !isTouchDevice() && big && !c?.saveData && !slow ? 'reel/hd/' : 'reel/';
})();
const XFADE = 0.7; // seconds the next clip fades in over the end of the last one

function wantsStill(): boolean {
  if (new URLSearchParams(location.search).get('attract') === 'still') return true;
  try { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return true; } catch { /* old browser */ }
  return !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
}

/** The Firing Range first (where every Blitz starts), then the rest in a fresh order, round and round. */
function* playlist() {
  let first = true;
  for (;;) {
    const rest = CLIPS.filter((m) => m !== 'range');
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    yield* first ? ['range', ...rest] : [...rest, 'range'];
    first = false;
  }
}

export class AttractReel {
  private readonly root = document.createElement('div');
  private readonly caption = document.createElement('div');
  private readonly videos: HTMLVideoElement[] = [];
  private readonly order = playlist();
  private readonly still = wantsStill();
  private cur = -1; // index into videos of the clip on top
  private nextMap = '';
  private z = 1;
  private active = false;
  /**
   * Clips started so far. After one pass through every map, the reel keeps alternating the two clips
   * it already has instead of downloading more: someone idling on the menu for an hour costs one pass
   * (~35 MB in HD, ~11 MB on phones), not a steady stream.
   */
  private shown = 0;

  constructor() {
    this.root.className = 'attract-bg';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.style.backgroundImage = `url(${DIR}poster.jpg)`;
    this.caption.className = 'attract-caption';
    const veil = Object.assign(document.createElement('div'), { className: 'attract-veil' });
    if (!this.still) {
      for (let i = 0; i < 2; i++) {
        const v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.preload = 'auto';
        v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); noMediaChrome(v);
        v.addEventListener('timeupdate', () => this.watch(v));
        v.addEventListener('ended', () => this.watch(v, true));
        v.addEventListener('error', () => { if (this.videos[this.cur] === v || !this.videos[this.cur]?.src) this.root.classList.add('failed'); });
        this.videos.push(v);
        this.root.append(v);
      }
    }
    this.root.append(veil, this.caption);
    document.querySelector('#game')!.after(this.root);
    // A hidden tab neither plays nor buffers the reel.
    document.addEventListener('visibilitychange', () => {
      const v = this.videos[this.cur];
      if (!v || !this.active) return;
      if (document.hidden) v.pause();
      else void v.play().catch(() => { /* the poster stays */ });
    });
  }

  /** Called every frame while a menu screen is up. */
  frame() {
    if (this.active) return;
    this.active = true;
    document.body.classList.add('attract');
    if (this.still) return;
    if (this.cur < 0) this.show(0, this.take()); // first time: start right away
    else void this.videos[this.cur].play().catch(() => { /* the poster stays */ });
  }

  /** A match (or practice) took over the screen. */
  leave() {
    if (!this.active) return;
    this.active = false;
    document.body.classList.remove('attract');
    for (const v of this.videos) v.pause();
  }

  private take() { return this.order.next().value as string; }

  /** Play `map` on video `i`, fading it in on top of the other. */
  private show(i: number, map: string) {
    const v = this.videos[i];
    if (!v.src.endsWith(`${DIR}${map}.mp4`)) v.src = `${DIR}${map}.mp4`;
    v.currentTime = 0;
    v.style.zIndex = String(++this.z);
    v.classList.remove('on');
    this.cur = i;
    this.caption.textContent = MAPS[map]?.name ?? '';
    this.caption.classList.remove('on');
    const start = () => {
      v.classList.add('on');
      this.caption.classList.add('on');
      // Load the next clip meanwhile on the other video, so the crossfade never waits on the network.
      // After a full pass, replay the clip the other video already holds (no download).
      const o = this.videos[1 - i];
      const held = o.src ? o.src.slice(o.src.lastIndexOf('/') + 1).replace(/\.mp4$/, '') : '';
      this.nextMap = ++this.shown >= CLIPS.length && held ? held : this.take();
      setTimeout(() => {
        o.classList.remove('on'); o.pause();
        if (!o.src.endsWith(`${DIR}${this.nextMap}.mp4`)) { o.src = `${DIR}${this.nextMap}.mp4`; o.load(); }
      }, XFADE * 1000 + 50);
    };
    v.addEventListener('playing', start, { once: true });
    if (this.active) void v.play().catch(() => { /* autoplay refused: the poster stays */ });
  }

  /** Near the end of the clip on top, fade in the next one. */
  private watch(v: HTMLVideoElement, ended = false) {
    if (v !== this.videos[this.cur] || !this.nextMap || !this.active) return;
    if (!ended && !(v.duration && v.currentTime >= v.duration - XFADE)) return;
    const map = this.nextMap;
    this.nextMap = '';
    this.show(1 - this.cur, map);
  }
}
