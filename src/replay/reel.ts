import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { Sfx } from '../render/audio';
import { MATCH_TRACKS } from '../render/music';
import { GameRenderer, PLAYER_COLORS } from '../render/scene';
import { UI_FONT, uiFontReady } from '../render/uiFont';
import { step } from '../sim/sim';
import type { GameState, SimEvent } from '../sim/types';
import { MAPS } from '../sim/arena';
import { cssHex, LOGO_RATIO, logoImage, SITE_LABEL } from './brand';
import { clipSeconds, SLOW_FRAMES, SLOW_FROM, SLOW_RATE, type Clip } from './highlights';
import type { MatchRecording } from './recorder';

export interface Reel {
  blob: Blob;
  type: string; // MIME type
  ext: 'mp4';
  seconds: number;
  /** A still from the best moment, for the share card (JPEG). */
  poster: Blob | null;
}

export interface ReelOptions {
  names: string[];
  /** The player watching (the reel itself shows everyone's best plays). */
  me: number;
  /** Phones: a smaller video, made more gently. */
  light: boolean;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** Video codecs ('avc', 'vp9') not to use: one that stalled here before. */
  skipCodecs?: string[];
}

/** Frames per second: 60 on computers, 30 on phones (lighter to make). Slow motion is drawn at the full rate, in between sim ticks. */
const fpsFor = (light: boolean) => (light ? 30 : 60);
/** The whole reel, sound included, stays under this: Discord's free upload limit is 10 MB. */
const MAX_BYTES = 8_800_000;
const END_CARD = 2.2; // seconds
const PREROLL = 40; // frames run (and drawn, not kept) before each clip so the scene is settled

/** Can this browser make a reel at all (WebCodecs video encoding)? */
export const reelSupported = () => typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Where the reel being made is (for ?applog lines in the app test runs). */
export let reelStage = 'idle';
(globalThis as unknown as { __reelStage?: () => string }).__reelStage = () => reelStage;

/** The video encoder took nothing out of its queue for a while: this codec doesn't work here (the iOS
 * simulator's H.264 encoder accepts frames and never returns any). The caller tries the next codec. */
export class EncoderStalled extends Error {
  constructor(readonly codec: string) { super(`video encoder (${codec}) stopped answering`); this.name = 'EncoderStalled'; }
}
/** How long an encoder may hold its queue full without giving back a single frame. */
const STALL_MS = 6000;

function canPlay(codec: string): boolean {
  try { return document.createElement('video').canPlayType(`video/mp4; codecs="${codec}"`) !== ''; } catch { return true; }
}

async function pickVideoCodec(w: number, h: number, fps: number, bitrate: number, skip: string[] = []): Promise<{ config: VideoEncoderConfig; muxer: 'avc' | 'vp9' } | null> {
  const base = { width: w, height: h, framerate: fps, bitrate };
  // H.264 level 4.0 for 720p at 60 fps (3.1 tops out at 30), then VP9.
  const tries: [string, 'avc' | 'vp9'][] = fps > 30
    ? [['avc1.4d4028', 'avc'], ['avc1.42e028', 'avc'], ['vp09.00.40.08', 'vp9']]
    : [['avc1.4d401f', 'avc'], ['avc1.42001f', 'avc'], ['vp09.00.31.08', 'vp9']];
  for (const [codec, muxer] of tries) {
    if (skip.includes(muxer)) continue;
    // A reel this page can't play back is no use (iOS makes VP9 but its video player won't show it).
    if (!canPlay(codec)) continue;
    const config: VideoEncoderConfig = { ...base, codec, ...(muxer === 'avc' ? { avc: { format: 'avc' } } : {}) } as VideoEncoderConfig;
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return { config, muxer }; } catch { /* next */ }
  }
  return null;
}

async function pickAudioCodec(): Promise<{ config: AudioEncoderConfig; muxer: 'aac' | 'opus' } | null> {
  if (typeof AudioEncoder === 'undefined' || typeof OfflineAudioContext === 'undefined') return null;
  const tries: [string, 'aac' | 'opus'][] = [['mp4a.40.2', 'aac'], ['opus', 'opus']];
  for (const [codec, muxer] of tries) {
    const config: AudioEncoderConfig = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 };
    try { if ((await AudioEncoder.isConfigSupported(config)).supported) return { config, muxer }; } catch { /* next */ }
  }
  return null;
}


/**
 * Draws the picked clips again from the recording with a second, off-screen renderer (the game's own
 * look, a camera on the players in the moment, slow motion on each kill), adds names, kill captions and an
 * end card, and encodes it all to an MP4 with WebCodecs, sound effects and the match music included.
 */
export async function makeReel(rec: MatchRecording, clips: Clip[], opts: ReelOptions): Promise<Reel> {
  const w = opts.light ? 854 : 1280, h = opts.light ? 480 : 720;
  const FPS = fpsFor(opts.light);
  const tickRate = rec.config.tickRate;
  const total = clips.reduce((t, c) => t + clipSeconds(c, tickRate), 0) + END_CARD;
  // As sharp as the size limit allows for this length (and no more than looks good).
  const bitrate = Math.max(800_000, Math.min(opts.light ? 2_500_000 : 4_500_000, Math.floor((MAX_BYTES * 8) / total) - 160_000));
  reelStage = 'codec';
  const video = await pickVideoCodec(w, h, FPS, bitrate, opts.skipCodecs);
  if (!video) throw new Error('This browser can\'t make videos.');
  reelStage = `audio codec (video ${video.config.codec})`;
  const audio = await pickAudioCodec();
  reelStage = 'font';
  await uiFontReady;
  reelStage = 'logo';
  const logo = await logoImage('#ffffff');
  reelStage = 'start';
  const totalFrames = Math.ceil(total * FPS);

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: video.muxer, width: w, height: h, frameRate: FPS },
    ...(audio ? { audio: { codec: audio.muxer, sampleRate: 48000, numberOfChannels: 2 } } : {}),
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  let failed: unknown = null;
  let outputs = 0;
  const encoder = new VideoEncoder({ output: (chunk, meta) => { outputs++; muxer.addVideoChunk(chunk, meta); }, error: (e) => { failed = e; } });
  encoder.configure(video.config);

  const glCanvas = document.createElement('canvas');
  glCanvas.width = w; glCanvas.height = h;
  const renderer = new GameRenderer(glCanvas, { w, h });
  renderer.viewer = null;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const ctx = out.getContext('2d')!;
  const u = h / 720; // overlay scale
  /** Sound effects, by when they happen in the reel (seconds). */
  const sounds: { t: number; events: SimEvent[] }[] = [];
  let frameNo = 0;
  let poster: Blob | null = null;
  const posterAt = bestMoment(clips);
  const check = () => {
    if (opts.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    if (failed) throw failed;
  };

  const emit = async () => {
    const vf = new VideoFrame(out, { timestamp: Math.round((frameNo * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    encoder.encode(vf, { keyFrame: frameNo % (FPS * 2) === 0 });
    vf.close();
    frameNo++;
    opts.onProgress?.(Math.min(0.97, frameNo / totalFrames));
    reelStage = `frame ${frameNo}/${totalFrames} out ${outputs} queue ${encoder.encodeQueueSize}`;
    const waitFrom = performance.now(), outBefore = outputs;
    while (encoder.encodeQueueSize > 4) {
      await sleep(4); check();
      if (outputs === outBefore && performance.now() - waitFrom > STALL_MS) throw new EncoderStalled(video.muxer);
    }
    // Give the page room to breathe after every frame (phones most of all): the results screen stays smooth,
    // and the match keeps talking to the others (a long block looks like a lost connection to them).
    await sleep(opts.light ? 12 : 0);
    check();
  };

  try {
    let last: GameState | null = null;
    for (const [ci, clip] of clips.entries()) {
      reelStage = `clip ${ci + 1}/${clips.length} prepare`;
      check();
      await sleep(0);
      const s = rec.stateAt(clip.start - PREROLL);
      // Build this map out of sight first, a piece at a time.
      for (const stepFn of renderer.prepareSteps(s)) { await stepFn(); await sleep(0); check(); }
      renderer.focus = clip.focus;
      renderer.cut();
      let prev = s.players.map((p) => ({ x: p.x, z: p.z }));
      // Settle: run up to the clip's start, drawing every other frame (not kept).
      for (let f = clip.start - PREROLL; f < clip.start; f++) {
        if (f < rec.startFrame) continue;
        prev = s.players.map((p) => ({ x: p.x, z: p.z }));
        step(s, rec.commandsAt(f), rec.config);
        renderer.onEvents(s.events, s);
        // Draw every other frame, and let the page (and the match's network) breathe between them.
        if (f % 2 === 0) { renderer.render(s, prev, 1, 2 / tickRate, s.hitstop > 0); await sleep(0); check(); }
      }
      // Each kill's caption is just the name of who got it (yusef, 2026-12-03). The map getting someone has none.
      // The player making the play: their name stays up for the whole clip (yusef, 2026-12-03), no pop per kill.
      const maker = clip.kills.find((k) => k.by !== k.victim)?.by ?? null;
      const slowFrom = clip.kills.map((k) => k.frame - SLOW_FROM);
      let t = clip.start; // sim time shown (fractional frames)
      let simFrame = clip.start; // frames stepped so far
      const clipStartOut = frameNo;
      const mapName = MAPS[s.arena.map ?? '']?.name;
      while (t < clip.end) {
        const slow = slowFrom.some((a) => t >= a && t < a + SLOW_FRAMES) && s.slowmoTicks === 0;
        const rate = (tickRate / FPS) * (slow ? SLOW_RATE : 1);
        t = Math.min(clip.end, t + rate);
        const target = Math.ceil(t);
        while (simFrame < target) {
          prev = s.players.map((p) => ({ x: p.x, z: p.z }));
          step(s, rec.commandsAt(simFrame), rec.config);
          simFrame++;
          renderer.onEvents(s.events, s);
          if (s.events.length) sounds.push({ t: frameNo / FPS, events: s.events.slice() });
        }
        const alpha = 1 - (target - t);
        renderer.render(s, prev, alpha, rate / tickRate, s.hitstop > 0);
        ctx.drawImage(glCanvas, 0, 0);
        drawTags(ctx, renderer, s, opts.names, u);
        const since = (frameNo - clipStartOut) / FPS;
        if (since < 1.4 && mapName) drawMapLabel(ctx, mapName, s, since, u);
        if (maker !== null) drawPlayer(ctx, maker, opts.names, since, w, h, u);
        drawWatermark(ctx, logo, w, h, u);
        if (!poster && posterAt === clip && t >= clip.kills[0].frame) poster = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/jpeg', 0.88));
        await emit();
      }
      last = s;
    }
    // The end card: the last frame, dimmed, the logo and who won.
    const still = document.createElement('canvas');
    still.width = w; still.height = h;
    still.getContext('2d')!.drawImage(glCanvas, 0, 0);
    for (let i = 0; i < END_CARD * FPS; i++) {
      drawEndCard(ctx, still, logo, rec, opts.names, last, i / FPS, w, h, u);
      await emit();
    }
    reelStage = 'flush';
    const flushed = encoder.flush();
    flushed.catch(() => { /* closed below after a stall */ });
    if (await Promise.race([flushed.then(() => true), sleep(20000).then(() => false)]) === false) throw new EncoderStalled(video.muxer);
    check();
    reelStage = 'sound';
    if (audio) {
      try { await encodeAudio(muxer, audio.config, sounds, frameNo / FPS, opts.signal); } catch (e) { if ((e as Error)?.name === 'AbortError') throw e; /* the video still works without sound */ }
    }
    reelStage = 'finish';
    muxer.finalize();
    const blob = new Blob([(muxer.target as ArrayBufferTarget).buffer], { type: 'video/mp4' });
    opts.onProgress?.(1);
    reelStage = 'done';
    return { blob, type: 'video/mp4', ext: 'mp4', seconds: frameNo / FPS, poster };
  } finally {
    if (encoder.state !== 'closed') encoder.close();
    renderer.dispose();
  }
}

/** The clip with the best kill: its moment makes the share card's picture. */
function bestMoment(clips: Clip[]): Clip | undefined {
  return [...clips].sort((a, b) => b.score - a.score)[0];
}

function shadowText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string, blur = 6) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = blur;
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function drawTags(ctx: CanvasRenderingContext2D, r: GameRenderer, s: GameState, names: string[], u: number) {
  ctx.font = `700 ${Math.round(20 * u)}px ${UI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  s.players.forEach((p, i) => {
    if (p.hp <= 0) return;
    const pos = r.positions[i];
    if (!pos) return;
    const q = r.project(pos.x, 2.25, pos.z);
    shadowText(ctx, (names[i] ?? '').toUpperCase(), q.x, q.y, cssHex(PLAYER_COLORS[i]), 4);
  });
}

function drawMapLabel(ctx: CanvasRenderingContext2D, map: string, s: GameState, age: number, u: number) {
  const a = Math.min(1, age / 0.2, (1.4 - age) / 0.3);
  ctx.save();
  ctx.globalAlpha = Math.max(0, a);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `700 ${Math.round(22 * u)}px ${UI_FONT}`;
  const game = s.series ? `GAME ${s.series.game + 1} · ` : '';
  shadowText(ctx, `${game}${map.toUpperCase()}`, 28 * u, 26 * u, '#ffffff');
  ctx.restore();
}

/** The name of the player making the play, steady for the whole clip (a short fade in at its start). */
function drawPlayer(ctx: CanvasRenderingContext2D, by: number, names: string[], age: number, w: number, h: number, u: number) {
  ctx.save();
  ctx.globalAlpha = Math.min(1, age / 0.25);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 ${Math.round(52 * u)}px ${UI_FONT}`;
  shadowText(ctx, (names[by] ?? '').toUpperCase(), w / 2, h * 0.86, cssHex(PLAYER_COLORS[by] ?? 0xffffff), 12);
  ctx.restore();
}

function drawWatermark(ctx: CanvasRenderingContext2D, logo: HTMLImageElement | null, w: number, h: number, u: number) {
  ctx.save();
  ctx.globalAlpha = 0.8;
  const lw = 190 * u;
  if (logo) ctx.drawImage(logo, w - lw - 24 * u, h - lw / LOGO_RATIO - 40 * u, lw, lw / LOGO_RATIO);
  ctx.font = `700 ${Math.round(15 * u)}px ${UI_FONT}`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  shadowText(ctx, SITE_LABEL.toUpperCase(), w - 24 * u, h - 18 * u, '#ffffff', 4);
  ctx.restore();
}

function drawEndCard(ctx: CanvasRenderingContext2D, still: HTMLCanvasElement, logo: HTMLImageElement | null, rec: MatchRecording, names: string[], last: GameState | null, age: number, w: number, h: number, u: number) {
  ctx.drawImage(still, 0, 0);
  const dim = Math.min(1, age / 0.4);
  ctx.fillStyle = `rgba(10,10,11,${0.78 * dim})`;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = dim;
  const lw = Math.min(w * 0.62, 620 * u);
  if (logo) ctx.drawImage(logo, (w - lw) / 2, h * 0.3, lw, lw / LOGO_RATIO);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 ${Math.round(34 * u)}px ${UI_FONT}`;
  const winner = rec.winner;
  const teamWin = !!last?.rules.teams && (last.rules.teams ?? 0) >= 2;
  const line = teamWin ? 'GG' : `${(names[winner] ?? '').toUpperCase()} WINS`;
  shadowText(ctx, line, w / 2, h * 0.3 + lw / LOGO_RATIO + 64 * u, teamWin ? '#ffffff' : cssHex(PLAYER_COLORS[winner] ?? 0xffffff));
  ctx.font = `700 ${Math.round(24 * u)}px ${UI_FONT}`;
  shadowText(ctx, `PLAY FREE AT ${SITE_LABEL.toUpperCase()}`, w / 2, h * 0.3 + lw / LOGO_RATIO + 110 * u, '#e8202a');
  ctx.restore();
}

/**
 * The reel's sound: every sound effect at the moment it plays in the reel (the game's own synthesized
 * sounds, rendered off-line), over the match music, encoded and added to the MP4.
 */
async function encodeAudio(muxer: Muxer<ArrayBufferTarget>, config: AudioEncoderConfig, sounds: { t: number; events: SimEvent[] }[], seconds: number, signal?: AbortSignal) {
  const rate = config.sampleRate;
  const len = Math.ceil(seconds * rate);
  const off = new OfflineAudioContext(2, len, rate);
  const mix = off.createGain();
  // A soft limiter so a busy fight doesn't clip.
  const comp = off.createDynamicsCompressor();
  comp.threshold.value = -10; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.15;
  mix.connect(comp).connect(off.destination);
  // Music bed: the match track, low, fading out with the end card.
  const track = MATCH_TRACKS[0];
  if (track) {
    try {
      const data = await (await fetch(track)).arrayBuffer();
      const buf = await off.decodeAudioData(data);
      const src = off.createBufferSource();
      src.buffer = buf;
      const g = off.createGain();
      g.gain.setValueAtTime(0, 0);
      g.gain.linearRampToValueAtTime(0.32, 0.4);
      g.gain.setValueAtTime(0.32, Math.max(0.5, seconds - 1.6));
      g.gain.linearRampToValueAtTime(0, seconds);
      src.connect(g).connect(mix);
      src.start(0, Math.min(20, buf.duration * 0.25));
    } catch { /* no music, still the effects */ }
  }
  // The game's Sfx, pointed at the off-line context: it schedules on `currentTime`, so that reads the reel time.
  const sfx = new Sfx();
  let now = 0;
  const ctxProxy = new Proxy(off, {
    get(target, key) {
      if (key === 'currentTime') return now;
      const v = Reflect.get(target, key, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  const noise = off.createBuffer(1, rate, rate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const fx = off.createGain();
  fx.gain.value = 0.4;
  fx.connect(mix);
  Object.assign(sfx as unknown as Record<string, unknown>, { ctx: ctxProxy, master: fx, noise });
  for (const s of sounds) { now = s.t; try { sfx.play(s.events); } catch { /* skip that one */ } }
  if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
  const rendered = await off.startRendering();
  let failed: unknown = null;
  const enc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => { failed = e; } });
  enc.configure(config);
  const L = rendered.getChannelData(0), R = rendered.getChannelData(1);
  const CH = 4800;
  for (let i = 0; i < len; i += CH) {
    const n = Math.min(CH, len - i);
    const planar = new Float32Array(n * 2);
    planar.set(L.subarray(i, i + n), 0);
    planar.set(R.subarray(i, i + n), n);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((i / rate) * 1e6), data: planar });
    enc.encode(ad);
    ad.close();
    if (failed) throw failed;
  }
  await enc.flush();
  enc.close();
  if (failed) throw failed;
}
