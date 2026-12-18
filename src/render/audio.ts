import type { MoverSound, SimEvent } from '../sim/types';
import { HOPS } from './mapVote';
import { onAudioPrefs, sfxGain } from '../audioPrefs';
import { HELI } from '../sim/maps';
import { settings } from '../settings';

const SFX_MASTER = 0.5;
/** The Highrise helicopter's fall, in seconds (sim/maps.ts HELI.fall is in 60 Hz ticks). */
const HELI_FALL_S = HELI.fall / 60; // full volume on the Sound effects slider

/**
 * Where the sounds are heard from, built fresh each frame by main.ts. With it, sounds are placed:
 * panned by where they are on screen and quieter the further they are from you, so an enemy
 * shooting off to the left sounds off to the left. Without it everything plays centred.
 */
export interface AudioView {
  /** Your slot (-1 when nobody is yours: a watch tab). */
  me: number;
  /** Where player i is, if they're in the match. */
  pos(i: number): { x: number; z: number } | null;
  /** Where a spot on the ground sits for the ear: pan -1..1 and 0..1 loudness. */
  place(x: number, z: number): Placement;
  /** On your side (yourself or a teammate). */
  mine(i: number): boolean;
  /** The Blitz is over with this win (the whole series, not just one game). */
  seriesDone: boolean;
}
/** The logo intro's beats, in seconds of the intro video (logoIntro.ts fires them; timings from style.css x1.2). */
export const INTRO_CUES = [
  ['blinkIn', 0.2], // Phase blink in + SNIPE flashes in (0.18 s x1.2)
  ['skid', 0.3],    // skating to a stop
  ['charge', 0.72], // crosshair + Rail Gun charge (0.6 s)
  ['shot', 1.56],   // the kneel shot (1.3 s)
  ['impact', 1.66], // it hits SNIPE (1.38 s)
  ['dashOut', 1.88], // Phase dash back out (1.57 s)
] as const;
export type IntroCue = (typeof INTRO_CUES)[number][0];

export interface Placement { pan: number; near: number; offscreen: boolean }

/** Full volume within this many metres of you... */
export const NEAR_M = 5;
/** ...then half as loud every this many metres more (an arena is about 40 m across). */
export const FALLOFF_M = 15;
/** The quietest a far sound gets (it still has to be heard). */
export const FAR_FLOOR = 0.3;

/**
 * The ear's view of a spot: `ndcX`/`ndcY` are its screen position (-1..1 is on screen), `dist`
 * its distance from you in metres (null: nobody to measure from, so no falloff).
 */
export function placement(ndcX: number, ndcY: number, dist: number | null): Placement {
  const offscreen = Math.abs(ndcX) > 1.02 || Math.abs(ndcY) > 1.02;
  const pan = Math.max(-1, Math.min(1, ndcX)) * 0.8;
  let near = dist === null ? 1 : 1 / (1 + Math.max(0, dist - NEAR_M) / FALLOFF_M);
  if (offscreen) near *= 0.75;
  return { pan, near: Math.max(FAR_FLOOR, Math.min(1, near)), offscreen };
}

/** The safety clipper's curve: straight up to KNEE, then easing into CEIL. */
export function softClip(n = 2049, knee = 0.8, ceil = 0.98): Float32Array<ArrayBuffer> {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x);
    c[i] = Math.sign(x) * (a <= knee ? a : knee + (ceil - knee) * Math.tanh((a - knee) / (ceil - knee)));
  }
  return c;
}

/**
 * The Haunted Manor zombies' voices (yusef 2026-12-05: "actual arggghh sounds, not retro bit sounds").
 * Real recorded vocals from artisticdude's "Zombies Sound Pack" (CC0), trimmed, levelled and cut to
 * small mono MP3s: see src/assets/sfx/CREDITS.md. groan = shambling and climbing in, snarl = it raises
 * its arms to swipe, death = it goes down.
 */
/** The rifle (yusef 2026-12-18): recorded shots and the magazine reload, CC0 (src/assets/sfx/CREDITS.md). */
/** The made-for-the-game sci-fi shots (yusef 2026-12-18: "more metroid-y"); they get the sci-fi reload sounds. */
const SCI_GUNS = new Set(['power', 'wave', 'plasma', 'charge']);
const RIFLE_URLS = import.meta.glob('../assets/sfx/rifle/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const ZOMBIE_VOICE_URLS = import.meta.glob('../assets/sfx/zombie/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
type VoiceKind = 'groan' | 'snarl' | 'death';
/** Under the gunfire: a shot peaks near 1, these sit about 9-14 dB below it before distance falloff. */
const VOICE_LEVEL: Record<VoiceKind, number> = { groan: 0.2, snarl: 0.3, death: 0.34 };
/** A full hall of zombies is a few voices, not a wall of noise: at most this many at once... */
const VOICES_AT_ONCE = 3;
/** ...and at most this many of them idle groans (a snarl or a death always has room for itself). */
const GROANS_AT_ONCE = 2;

/** One sound's mix: where it is, how loud, and whether it's someone else's (a little darker). */
interface Spot { pan: number; gain: number; theirs: boolean; offscreen: boolean }
const CENTRE: Spot = { pan: 0, gain: 1, theirs: false, offscreen: false };

/** At most this many of one kind of sound starting inside VOICE_WINDOW seconds (a 6-player volley stays readable). */
const VOICE_CAP = 4;
const VOICE_WINDOW = 0.09;

/** Sounds that are about the match, not a place in it: always centred, never capped. */
/**
 * Rail Gun charge-up cues keep one pitch every time (yusef 2026-12-05: the random ±5% made the charge sound
 * higher or lower from one charge to the next, which read like it meant something).
 */
const STEADY_PITCH = new Set<SimEvent['type']>(['kneel', 'charged', 'railWindup']);
const UI_SOUNDS = new Set<SimEvent['type']>(['countdown', 'clock', 'overtime', 'matchWon', 'roundWon', 'roundStart', 'eightTurn', 'eightGroups', 'eightWin', 'eightLive', 'mapPicked']);

/**
 * Placeholder sounds synthesized with WebAudio, so every action has audio
 * from day one. Swap for recorded samples later without touching the sim.
 *
 * Routing: every sound gets its own little bus (gain, a touch of low-pass for other players'
 * sounds, a stereo pan) into the master (the Sound effects slider), then a "hurt" low-pass that
 * dips when you get hit, then a limiter so a busy 6-player fight never clips.
 */
export class Sfx {
  private ctx: BaseAudioContext | null = null;
  private master: GainNode | null = null;
  private hurtTone: BiquadFilterNode | null = null;
  private noise: AudioBuffer | null = null;
  /** The bus the sound being built goes into, and its pitch wobble. */
  private out: AudioNode | null = null;
  private rate = 1;
  private recent = new Map<string, number[]>();
  private voices: Record<VoiceKind, AudioBuffer[]> = { groan: [], snarl: [], death: [] };
  private lastVoice: Record<VoiceKind, number> = { groan: -1, snarl: -1, death: -1 };
  private voicesPlaying = 0;
  private rifle: Record<string, AudioBuffer[]> = {};
  private reloadBuf: AudioBuffer | null = null;
  private reloadSciBuf: AudioBuffer | null = null; // the sci-fi shots' reload: a charge-up whir
  private lastRifle = -1;
  private groansPlaying = 0;
  /** Seconds until each zombie slot's next idle groan. */
  private moanIn: number[] = [];
  private lastMoan = -1;

  constructor() {
    onAudioPrefs(() => { if (this.ctx && this.master) this.master.gain.setTargetAtTime(SFX_MASTER * sfxGain(), this.ctx.currentTime, 0.03); });
  }

  /** The AudioContext once a gesture has unlocked audio (the music shares it). */
  get context() { return this.ctx instanceof AudioContext ? this.ctx : null; }

  /** Browsers only allow audio after a user gesture. */
  unlock() {
    if (this.ctx) { if (this.ctx instanceof AudioContext) void this.ctx.resume(); return; }
    this.attach(new AudioContext());
  }

  /** Build the mix on a context (an OfflineAudioContext in tools/measure-sfx). */
  attach(ctx: BaseAudioContext) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = SFX_MASTER * sfxGain();
    this.hurtTone = ctx.createBiquadFilter();
    this.hurtTone.type = 'lowpass';
    this.hurtTone.frequency.value = 20000;
    this.hurtTone.Q.value = 0.5;
    // A brickwall-ish limiter: anything over -4 dBFS is squashed hard and fast, so stacked sounds never clip.
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -4;
    lim.knee.value = 0;
    lim.ratio.value = 20;
    lim.attack.value = 0.002;
    lim.release.value = 0.15;
    // A last soft clip for the few milliseconds a sharp crack gets past the limiter: clean below
    // 0.8, then rounded off just short of full scale, so nothing ever hard-clips.
    const clip = ctx.createWaveShaper();
    clip.curve = softClip();
    clip.oversample = '2x';
    this.master.connect(this.hurtTone).connect(lim).connect(clip).connect(ctx.destination);
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    void this.loadVoices(ctx);
    void this.loadRifle(ctx);
  }

  /** Fetch and decode the rifle's recorded shots and reload (about 80 KB); until they're in, the synth shot plays. */
  private async loadRifle(ctx: BaseAudioContext) {
    if (typeof fetch === 'undefined') return;
    const shots: Record<string, AudioBuffer[]> = {};
    for (const [path, url] of Object.entries(RIFLE_URLS).sort(([a], [b]) => a.localeCompare(b))) {
      try {
        const buf = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
        const gun = path.match(/([a-z]+)-\d+\.mp3$/)?.[1];
        if (/reload\.mp3$/.test(path)) this.reloadBuf = buf; else if (/reloadsci\.mp3$/.test(path)) this.reloadSciBuf = buf; else if (gun) (shots[gun] ??= []).push(buf);
      } catch { /* offline tools, a blocked fetch: the synth stands in */ }
    }
    if (this.ctx === ctx) this.rifle = shots;
  }

  /** A recorded take into the current bus: a random one (never the same twice running), pitch nudged by `rate`. */
  private sample(takes: AudioBuffer[], gain: number, pitch: number) {
    const { ctx } = this;
    const out = this.out ?? this.master;
    if (!ctx || !out || !takes.length) return;
    let i = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && i === this.lastRifle) i = (i + 1) % takes.length;
    if (takes !== this.voices.groan) this.lastRifle = i;
    const src = ctx.createBufferSource();
    src.buffer = takes[i];
    src.playbackRate.value = pitch * this.rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(out);
    src.start(ctx.currentTime);
  }

  /** Fetch and decode the zombie voices (about 115 KB in all), quietly: a sound that isn't in yet just isn't played. */
  private async loadVoices(ctx: BaseAudioContext) {
    if (typeof fetch === 'undefined') return;
    await Promise.all(Object.entries(ZOMBIE_VOICE_URLS).sort(([a], [b]) => a.localeCompare(b)).map(async ([path, url]) => {
      const kind = (path.match(/(groan|snarl|death)-\d+\.mp3$/)?.[1] ?? '') as VoiceKind | '';
      if (!kind) return;
      try {
        const buf = await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
        if (this.ctx === ctx) this.voices[kind].push(buf);
      } catch { /* offline tools, a blocked fetch: the zombie just stays quiet */ }
    }));
  }

  /**
   * One zombie vocal into the current bus: a random take (never the same one twice running), pitched
   * 0-12% down at random so a crowd doesn't sound like one zombie on a loop. False if there was no room.
   */
  private voice(kind: VoiceKind, delay = 0): boolean {
    const { ctx } = this;
    const out = this.out ?? this.master;
    const takes = this.voices[kind];
    if (!ctx || !out || takes.length === 0) return false;
    if (this.voicesPlaying >= VOICES_AT_ONCE) return false;
    if (kind === 'groan' && this.groansPlaying >= GROANS_AT_ONCE) return false;
    let i = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && i === this.lastVoice[kind]) i = (i + 1 + Math.floor(Math.random() * (takes.length - 1))) % takes.length;
    this.lastVoice[kind] = i;
    const src = ctx.createBufferSource();
    src.buffer = takes[i];
    src.playbackRate.value = 0.88 + Math.random() * 0.12;
    const g = ctx.createGain();
    g.gain.value = VOICE_LEVEL[kind];
    src.connect(g).connect(out);
    this.voicesPlaying++;
    if (kind === 'groan') this.groansPlaying++;
    src.onended = () => { this.voicesPlaying--; if (kind === 'groan') this.groansPlaying--; };
    src.start(ctx.currentTime + delay);
    return true;
  }

  /**
   * The Manor's idle groans, called every frame (there's no sim event for "a zombie is shambling about").
   * Each zombie that's up and walking groans every 3.5-8.5 s, placed where it is like any other map sound,
   * with the caps above and at least 0.6 s between any two, so a full hall murmurs rather than roars.
   * `dt` 0 (countdown, round over) holds the timers.
   */
  moans(zombies: readonly { on: number; phase: number; act: number; x: number; z: number }[], dt: number, view: AudioView) {
    if (sfxGain() === 0 || !this.running || !this.ctx || this.voices.groan.length === 0) return;
    const now = this.ctx.currentTime;
    zombies.forEach((z, i) => {
      if (!z.on || z.phase !== 1) { this.moanIn[i] = 0.8 + Math.random() * 3; return; }
      this.moanIn[i] = (this.moanIn[i] ?? 1 + Math.random() * 3) - dt;
      if (this.moanIn[i] > 0 || z.act !== 0 /* ZAct.Walk: a swipe has its own snarl */) return;
      this.moanIn[i] = 3.5 + Math.random() * 5;
      if (now - this.lastMoan < 0.6) { this.moanIn[i] = 0.6 + Math.random(); return; }
      const pl = view.place(z.x, z.z);
      this.out = this.bus({ pan: pl.pan, gain: pl.near, theirs: true, offscreen: pl.offscreen }, 1);
      try {
        if (this.voice('groan')) this.lastMoan = now;
      } finally {
        this.out = null;
      }
    });
  }

  /** A bus for one sound, placed in the mix. */
  private bus(spot: Spot, level: number) {
    const { ctx, master } = this;
    if (!ctx || !master) return null;
    const g = ctx.createGain();
    g.gain.value = level * spot.gain;
    let tail: AudioNode = g;
    if (spot.theirs || spot.offscreen) {
      // Other players' sounds sit a little behind yours; off-screen ones are muffled.
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = spot.offscreen ? 3500 : 7000;
      lp.Q.value = 0.5;
      tail = tail.connect(lp);
    }
    if (spot.pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = spot.pan;
      tail = tail.connect(p);
    }
    tail.connect(master);
    return g;
  }

  /** Too many of the same sound at once? (Skipped ones would only add mud and clipping.) */
  private capped(key: string) {
    if (!this.ctx) return true;
    const now = this.ctx.currentTime;
    const list = (this.recent.get(key) ?? []).filter((t) => now - t < VOICE_WINDOW);
    if (list.length >= VOICE_CAP) { this.recent.set(key, list); return true; }
    list.push(now);
    this.recent.set(key, list);
    return false;
  }

  private burst(opts: { dur: number; gain: number; freq: number; q?: number; type?: BiquadFilterType; delay?: number }) {
    const { ctx, noise } = this;
    const out = this.out ?? this.master;
    if (!ctx || !out || !noise) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.value = opts.freq * this.rate;
    f.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + opts.dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.5, opts.dur + 0.05);
  }

  private tone(opts: { freq: number; to?: number; dur: number; gain: number; type?: OscillatorType; delay?: number }) {
    const { ctx } = this;
    const out = this.out ?? this.master;
    if (!ctx || !out) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const o = ctx.createOscillator();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(opts.freq * this.rate, t);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to * this.rate, t + opts.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + opts.dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + opts.dur + 0.05);
  }

  /** Notes of a short sting, one after another (frequencies in Hz). */
  private notes(freqs: number[], step: number, dur: number, gain: number, type: OscillatorType = 'triangle', delay = 0) {
    freqs.forEach((f, i) => {
      this.tone({ freq: f, dur, gain, type, delay: delay + i * step });
      this.tone({ freq: f * 2, dur: dur * 0.7, gain: gain * 0.3, type: 'sine', delay: delay + i * step });
    });
  }

  /** A soft air whoosh: filtered noise that swells in, sweeps up and fades. */
  private whoosh(dur: number, gain: number) {
    const { ctx, noise } = this;
    const out = this.out ?? this.master;
    if (!ctx || !out || !noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.9;
    f.frequency.setValueAtTime(450 * this.rate, t);
    f.frequency.exponentialRampToValueAtTime(1300 * this.rate, t + dur * 0.45);
    f.frequency.exponentialRampToValueAtTime(600 * this.rate, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  /** A vehicle tearing past: an engine note and road noise that swell in, then the pitch falls away (Doppler). */
  private roar(dur: number, gain: number, f0: number, f1: number) {
    const { ctx, noise } = this;
    const out = this.out ?? this.master;
    if (!ctx || !out || !noise) return;
    const t = ctx.currentTime, peak = t + dur * 0.55;
    const env = () => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(1, peak);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      return g;
    };
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0 * 0.9 * this.rate, t);
    o.frequency.linearRampToValueAtTime(f0 * this.rate, peak);
    o.frequency.exponentialRampToValueAtTime(f1 * this.rate, peak + dur * 0.2);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 700 * this.rate;
    const og = ctx.createGain(); og.gain.value = gain * 0.6;
    o.connect(lp).connect(og).connect(env()).connect(out);
    o.start(t); o.stop(t + dur + 0.05);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(500 * this.rate, t);
    f.frequency.exponentialRampToValueAtTime(1600 * this.rate, peak);
    f.frequency.exponentialRampToValueAtTime(400 * this.rate, t + dur);
    const ng = ctx.createGain(); ng.gain.value = gain;
    src.connect(f).connect(ng).connect(env()).connect(out);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  /**
   * Breaking glass, retro style: `n` little high pings (each a bright square-ish tink with a sine
   * partial) scattered over `spread` seconds, thinning out as they settle.
   */
  private shards(n: number, spread: number, gain: number, delay = 0) {
    for (let i = 0; i < n; i++) {
      const u = i / n, at = delay + spread * u * u + Math.random() * 0.03;
      const f = 2400 + Math.random() * 3800, g = gain * (1 - 0.7 * u) * (0.6 + 0.4 * Math.random());
      this.tone({ freq: f, to: f * 0.97, dur: 0.05 + Math.random() * 0.07, gain: g * 0.5, type: 'square', delay: at });
      this.tone({ freq: f * 1.5, dur: 0.08 + Math.random() * 0.1, gain: g * 0.4, type: 'sine', delay: at });
    }
  }

  /**
   * The Highrise helicopter losing its tail rotor and spiralling in: the rotor chop speeds up and
   * gets louder as it falls, an engine whine slides down under it, a warning buzzer pulses, all
   * cut off where the crash takes over.
   */
  private heliFall(dur: number) {
    // Rotor chop: thudding blade slaps, closer together and louder the further it falls.
    let t = 0;
    while (t < dur - 0.05) {
      const u = t / dur;
      this.burst({ dur: 0.06, gain: 0.12 + 0.4 * u * u, freq: 180 + 120 * u, q: 1.2, type: 'lowpass', delay: t });
      this.burst({ dur: 0.03, gain: 0.03 + 0.08 * u, freq: 900, q: 2, type: 'bandpass', delay: t });
      t += 0.13 - 0.075 * u;
    }
    // The engine screaming down in pitch, and a stall buzzer.
    this.tone({ freq: 620, to: 180, dur, gain: 0.05, type: 'sawtooth' });
    this.tone({ freq: 930, to: 260, dur: dur * 0.9, gain: 0.025, type: 'square', delay: 0.1 });
    for (let i = 0; i < 6; i++) this.tone({ freq: 740, dur: 0.18, gain: 0.05, type: 'square', delay: 0.4 + i * 0.75 });
    // Rushing air as it drops the last few metres.
    this.whoosh(Math.min(2.2, dur * 0.4), 0.25);
    this.burst({ dur: 1.6, gain: 0.18, freq: 1200, q: 0.6, type: 'bandpass', delay: dur - 1.6 });
  }

  /** It hits the pad: a crunch of metal, a deep boom, clanging debris and a long rumble with the fire catching. */
  private heliCrash() {
    this.burst({ dur: 0.1, gain: 1, freq: 1800, q: 0.5, type: 'highpass' });
    this.tone({ freq: 80, to: 24, dur: 1.3, gain: 1, type: 'sine' });
    this.burst({ dur: 1.5, gain: 0.7, freq: 400, q: 0.4, type: 'lowpass', delay: 0.02 });
    this.tone({ freq: 160, to: 45, dur: 0.6, gain: 0.4, type: 'sawtooth', delay: 0.01 });
    // Metal: a few inharmonic clangs, bent sheet and the rotor blades hitting the roof.
    for (const [f, d] of [[523, 0.05], [741, 0.18], [389, 0.32], [612, 0.55], [455, 0.8]] as const) {
      this.tone({ freq: f, to: f * 0.92, dur: 0.35, gain: 0.14, type: 'square', delay: d });
      this.tone({ freq: f * 2.76, dur: 0.25, gain: 0.06, type: 'triangle', delay: d });
      this.burst({ dur: 0.05, gain: 0.25, freq: 3000, q: 3, delay: d });
    }
    this.shards(8, 0.9, 0.12, 0.1); // the cockpit glass
    // The fire catching: a crackle that fades under the rumble.
    for (let i = 0; i < 10; i++) this.burst({ dur: 0.03, gain: 0.15 * (1 - i / 12), freq: 2500 + Math.random() * 2000, q: 4, delay: 0.6 + i * 0.12 + Math.random() * 0.06 });
    this.burst({ dur: 2.2, gain: 0.25, freq: 120, q: 0.5, type: 'lowpass', delay: 0.4 });
  }

  /**
   * The Garden Maze and the Heist laser: a leafy rustle as the hedges start to shake, a soft
   * whump and swish as they sink, a rising rustle as the next ones grow; the vault's warning
   * chirps, the laser powering up into its hum, powering down, and the zap of it burning someone.
   */
  private hazard(what: MoverSound) {
    switch (what) {
      case 'hedgeWarn':
        for (let i = 0; i < 10; i++) this.burst({ dur: 0.12, gain: 0.08, freq: 3200 + Math.random() * 1500, q: 1.5, type: 'bandpass', delay: i * 0.18 + Math.random() * 0.05 });
        break;
      case 'hedgeDown':
        this.tone({ freq: 110, to: 50, dur: 0.45, gain: 0.35, type: 'sine' });
        this.whoosh(0.6, 0.3);
        this.burst({ dur: 0.5, gain: 0.25, freq: 2600, q: 0.8, type: 'bandpass' });
        break;
      case 'hedgeUp':
        this.whoosh(0.45, 0.28);
        this.burst({ dur: 0.4, gain: 0.2, freq: 3000, q: 1, type: 'bandpass', delay: 0.05 });
        this.tone({ freq: 60, to: 95, dur: 0.35, gain: 0.25, type: 'sine' });
        break;
      case 'bagWarn': // the carousel's jam horn, and the belt racing and rattling
        for (let i = 0; i < 3; i++) {
          this.tone({ freq: 392, dur: 0.32, gain: 0.09, type: 'square', delay: i * 0.6 });
          this.tone({ freq: 494, dur: 0.32, gain: 0.05, type: 'square', delay: i * 0.6 });
        }
        this.tone({ freq: 70, to: 160, dur: 1.8, gain: 0.07, type: 'sawtooth' });
        for (let i = 0; i < 14; i++) this.burst({ dur: 0.04, gain: 0.12, freq: 900 + Math.random() * 600, q: 3, delay: 0.3 + i * 0.11 + Math.random() * 0.04 });
        break;
      case 'bagThrow': // flung off the belt: a clunk and a rush of air
        this.burst({ dur: 0.08, gain: 0.45, freq: 260, q: 1, type: 'lowpass' });
        this.whoosh(0.5, 0.3);
        break;
      case 'bagBurst': // it slams into the wall, the shell cracks, the zip gives, clothes flap out
        this.tone({ freq: 95, to: 38, dur: 0.35, gain: 0.7, type: 'sine' });
        this.burst({ dur: 0.18, gain: 0.6, freq: 700, q: 0.7, type: 'lowpass' });
        this.burst({ dur: 0.05, gain: 0.4, freq: 2600, q: 1.5, type: 'bandpass', delay: 0.01 });
        for (let i = 0; i < 9; i++) this.burst({ dur: 0.02, gain: 0.12, freq: 3800 + i * 120, q: 6, delay: 0.05 + i * 0.018 }); // the zip
        for (let i = 0; i < 6; i++) this.burst({ dur: 0.09, gain: 0.07, freq: 1400 + Math.random() * 800, q: 0.9, type: 'bandpass', delay: 0.15 + i * 0.09 + Math.random() * 0.05 }); // cloth
        break;
      case 'laserWarn':
        for (let i = 0; i < 4; i++) this.tone({ freq: 1320, dur: 0.12, gain: 0.07, type: 'square', delay: i * 0.5 });
        break;
      case 'laserOn':
        this.tone({ freq: 90, to: 440, dur: 0.35, gain: 0.18, type: 'sawtooth' });
        this.tone({ freq: 880, to: 1760, dur: 0.3, gain: 0.05, type: 'square', delay: 0.05 });
        this.tone({ freq: 120, dur: 1.2, gain: 0.08, type: 'sawtooth', delay: 0.3 });
        break;
      case 'laserOff':
        this.tone({ freq: 440, to: 70, dur: 0.4, gain: 0.12, type: 'sawtooth' });
        break;
      case 'trainPass':
        this.trainPass();
        break;
      // Venice: the water taxi gives two short toots on its horn as it pulls away from a landing.
      case 'boatHorn':
        for (const d of [0, 0.32]) {
          this.tone({ freq: 196, dur: 0.22, gain: 0.09, type: 'sawtooth', delay: d });
          this.tone({ freq: 247, dur: 0.22, gain: 0.06, type: 'square', delay: d });
        }
        break;
      // The Old West tornado: a hand-cranked siren wailing up and down over a rising wind (the warning),
      // a deep roar as it touches down that holds while it tears across, and the roar falling away as it lifts.
      case 'tornadoWarn':
        for (let i = 0; i < 3; i++) {
          this.tone({ freq: 330, to: 880, dur: 0.8, gain: 0.07, type: 'sawtooth', delay: i * 1.6 });
          this.tone({ freq: 880, to: 300, dur: 0.8, gain: 0.07, type: 'sawtooth', delay: i * 1.6 + 0.8 });
        }
        for (let i = 0; i < 5; i++) this.burst({ dur: 1.2, gain: 0.08 + i * 0.05, freq: 300 + i * 120, q: 0.6, type: 'bandpass', delay: i * 1 });
        break;
      case 'tornadoTouch':
        this.tone({ freq: 60, to: 28, dur: 1.4, gain: 0.8, type: 'sine' });
        this.burst({ dur: 0.9, gain: 0.6, freq: 260, q: 0.5, type: 'lowpass' });
        for (let i = 0; i < 6; i++) {
          this.burst({ dur: 1.1, gain: 0.32, freq: 160 + (i % 3) * 70, q: 0.5, type: 'lowpass', delay: 0.3 + i * 0.85 });
          this.burst({ dur: 1, gain: 0.12, freq: 900 + (i % 2) * 400, q: 0.7, type: 'bandpass', delay: 0.5 + i * 0.85 });
          this.tone({ freq: 38 + (i % 2) * 6, dur: 1.1, gain: 0.25, type: 'sine', delay: 0.3 + i * 0.85 });
        }
        for (let i = 0; i < 12; i++) this.burst({ dur: 0.05, gain: 0.18, freq: 600 + Math.random() * 900, q: 2, type: 'bandpass', delay: 0.6 + Math.random() * 4.4 }); // wood cracking
        break;
      case 'tornadoLift':
        this.whoosh(1.4, 0.3);
        this.burst({ dur: 2.4, gain: 0.25, freq: 200, q: 0.5, type: 'lowpass' });
        this.tone({ freq: 45, to: 25, dur: 2.2, gain: 0.25, type: 'sine' });
        break;
      case 'laserZap':
        this.tone({ freq: 2400, to: 300, dur: 0.18, gain: 0.25, type: 'sawtooth' });
        this.burst({ dur: 0.15, gain: 0.35, freq: 3000, q: 0.7, type: 'highpass' });
        break;
      // Highway traffic coming down the lane (sim/maps.ts): the engine swells up, then the
      // pitch drops as it tears past. The truck leans on its air horn first.
      case 'carPass':
        this.roar(1.5, 0.16, 150, 70);
        break;
      case 'truckPass':
        this.tone({ freq: 233, dur: 0.55, gain: 0.07, type: 'sawtooth' });
        this.tone({ freq: 294, dur: 0.55, gain: 0.06, type: 'sawtooth' });
        this.roar(1.8, 0.2, 95, 48);
        break;
      default:
        break;
    }
  }

  /**
   * Bullet Train: an oncoming bullet train screams past on the next track. Its horn first (two
   * high notes, the second bent down as it passes), then a roar of air that swells for a second,
   * peaks as it goes by and is gone in a moment, its pitch dropping (Doppler).
   */
  private trainPass() {
    const { ctx, noise } = this;
    const out = this.out ?? this.master;
    if (!ctx || !out || !noise) return;
    const t = ctx.currentTime;
    this.tone({ freq: 1180, dur: 0.32, gain: 0.07, type: 'sawtooth' });
    this.tone({ freq: 1180, to: 900, dur: 0.6, gain: 0.07, type: 'sawtooth', delay: 0.36 });
    this.tone({ freq: 590, dur: 0.3, gain: 0.05, type: 'square' });
    this.tone({ freq: 590, to: 450, dur: 0.55, gain: 0.05, type: 'square', delay: 0.36 });
    // The rush: filtered noise, swelling in, then fading as the pitch drops.
    for (const [freq, q, gain] of [[900, 0.6, 0.55], [220, 0.8, 0.6]] as const) {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      f.frequency.setValueAtTime(freq * 1.5 * this.rate, t + 0.5);
      f.frequency.exponentialRampToValueAtTime(freq * this.rate, t + 1.15);
      f.frequency.exponentialRampToValueAtTime(freq * 0.45 * this.rate, t + 2.3);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.setValueAtTime(0.0001, t + 0.45);
      g.gain.exponentialRampToValueAtTime(gain, t + 1.05);
      g.gain.setValueAtTime(gain, t + 1.25);
      g.gain.exponentialRampToValueAtTime(0.001, t + 2.4);
      src.connect(f).connect(g).connect(out);
      src.start(t, Math.random() * 0.5);
      src.stop(t + 2.5);
    }
    this.tone({ freq: 55, to: 35, dur: 1.4, gain: 0.25, type: 'sine', delay: 0.9 }); // the thump of air
  }

  /** You got hit: the whole mix goes muffled for a moment, like your ears are ringing. */
  private muffle() {
    const { ctx, hurtTone } = this;
    if (!ctx || !hurtTone) return;
    const t = ctx.currentTime;
    hurtTone.frequency.cancelScheduledValues(t);
    hurtTone.frequency.setValueAtTime(700, t);
    hurtTone.frequency.setTargetAtTime(20000, t + 0.08, 0.22);
  }

  /**
   * A lightning crash: a ragged crack (a few snaps a hair apart), an electric sizzle, then the boom
   * and, the bigger it is, a long thunder roll behind it. `big` 0..1.
   */
  private lightning(big: number, delay = 0) {
    const snaps = 4 + Math.round(big * 4);
    for (let i = 0; i < snaps; i++) {
      this.burst({ dur: 0.03 + Math.random() * 0.05, gain: (0.35 + 0.35 * big) * (1 - i / (snaps + 2)), freq: 2500 + Math.random() * 3500, q: 0.8, type: 'highpass', delay: delay + i * (0.012 + Math.random() * 0.03) });
    }
    this.burst({ dur: 0.35 + 0.3 * big, gain: 0.12 + 0.1 * big, freq: 5200, q: 2.5, type: 'bandpass', delay: delay + 0.01 });
    this.tone({ freq: 1600, to: 180, dur: 0.18, gain: 0.08 + 0.06 * big, type: 'sawtooth', delay });
    this.tone({ freq: 70, to: 28, dur: 0.6 + 0.6 * big, gain: 0.35 + 0.45 * big, type: 'sine', delay: delay + 0.02 });
    this.burst({ dur: 0.7 + 0.9 * big, gain: 0.3 + 0.35 * big, freq: 220, q: 0.5, type: 'lowpass', delay: delay + 0.03 });
    if (big > 0.4) {
      // The thunder rolls on: a few lower rumbles trailing off.
      for (let i = 0; i < 3; i++) this.burst({ dur: 1.1 + 0.4 * i, gain: (0.2 - 0.05 * i) * big, freq: 140 - 25 * i, q: 0.4, type: 'lowpass', delay: delay + 0.35 + i * (0.3 + Math.random() * 0.25) });
    }
  }

  /**
   * A hot level-up (yusef 2026-12-04): no melody (the arpeggio was "too mobile game"). A short
   * electric charge-up, filtered noise sweeping up with a buzzing undertone, that lands on a low
   * power-on thump. Each tier sweeps a little higher and lands a little heavier. `k` scales it.
   */
  private levelUp(tier: number, k: number) {
    const { ctx, noise } = this;
    const out = this.out ?? this.master;
    if (!ctx || !out || !noise) return;
    const t = ctx.currentTime, up = 0.22 + 0.04 * tier, top = (2400 + 900 * tier) * this.rate;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 4;
    f.frequency.setValueAtTime(500 * this.rate, t);
    f.frequency.exponentialRampToValueAtTime(top, t + up);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.22 * k, t + up * 0.9);
    g.gain.exponentialRampToValueAtTime(0.001, t + up + 0.08);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.5, up + 0.12);
    // The buzz under it, rising with the sweep, low and quiet.
    this.tone({ freq: 55, to: 110 + 20 * tier, dur: up, gain: 0.05 * k, type: 'sawtooth' });
    // The landing: a low power-on thump.
    this.tone({ freq: 120 + 15 * tier, to: 45, dur: 0.22 + 0.04 * tier, gain: (0.3 + 0.08 * tier) * k, type: 'sine', delay: up });
  }

  /** Where an event happens, for placing it (null: it's about the match, play it centred). */
  private static where(e: SimEvent, view: AudioView): { x: number; z: number } | null {
    if (UI_SOUNDS.has(e.type)) return null;
    if (e.type === 'shot' || e.type === 'grenade' || e.type === 'rocket' || e.type === 'phase') return { x: e.fromX, z: e.fromZ };
    if (e.type === 'tripwire') return { x: e.ax, z: e.az };
    if ('x' in e && 'z' in e) return { x: e.x, z: e.z };
    if ('player' in e) return view.pos(e.player);
    return null;
  }

  /** Who made the sound (-1: the map, or nobody). */
  private static who(e: SimEvent): number {
    if (e.type === 'stormMark' || e.type === 'stormStrike') return e.owner;
    if (e.type === 'hit') return e.by;
    return 'player' in e ? e.player : -1;
  }

  play(events: SimEvent[], view?: AudioView) {
    // Muted, or not unlocked yet (a suspended context would only pile the sounds up and play them late): skip.
    if (sfxGain() === 0 || !this.running) return;
    const me = view?.me ?? 0;
    for (const e of events) {
      // Place it: panned to where it is on screen, quieter further away, other players' a bit darker.
      let spot = CENTRE;
      // The Experiment's death is the whole room's moment (every camera is on it): full volume, centred.
      const bossDeath = e.type === 'beast' && e.what === 'die';
      const at = view && !bossDeath ? Sfx.where(e, view) : null;
      if (view && at) {
        const pl = view.place(at.x, at.z);
        const who = Sfx.who(e);
        spot = { pan: pl.pan, gain: pl.near, theirs: who !== me, offscreen: pl.offscreen };
      }
      // The voice cap counts each kind of map sound on its own ('beast' hit vs die), so a burst of hits on the
      // Experiment can't swallow its death sound (2026-12-05: offline, the last shots used up the cap).
      if (!UI_SOUNDS.has(e.type) && !bossDeath && this.capped('what' in e ? `${e.type}:${e.what}` : e.type)) continue;
      // A little variety: ±5% pitch and ±1.5 dB, so repeated shots aren't machine-identical.
      this.rate = STEADY_PITCH.has(e.type) ? 1 : 1 + (Math.random() - 0.5) * 0.1;
      const vary = Math.pow(10, (Math.random() * 3 - 1.5) / 20);
      this.out = this.bus(spot, UI_SOUNDS.has(e.type) || bossDeath ? 1 : vary);
      try {
        this.event(e, me, view);
      } finally {
        this.out = null;
        this.rate = 1;
      }
    }
  }

  /** True once a gesture (or the browser's autoplay allowance) has the audio running. */
  get running() { return !!this.ctx && (this.ctx.state === 'running' || (typeof OfflineAudioContext !== 'undefined' && this.ctx instanceof OfflineAudioContext)); }

  /**
   * Make the AudioContext without a gesture, to see whether the browser lets this page play sound already (Chrome
   * for a site you use often, a per-site "allow audio" setting). Resolves true if it is running; else the context
   * waits suspended and the first click resumes it (unlock).
   */
  tryAutoplay(): Promise<boolean> {
    if (!this.ctx) { try { this.attach(new AudioContext()); } catch { return Promise.resolve(false); } }
    const ctx = this.ctx;
    if (!(ctx instanceof AudioContext)) return Promise.resolve(false);
    if (ctx.state === 'running') return Promise.resolve(true);
    // A blocked resume() never settles in some browsers: give it a moment.
    return Promise.race([
      ctx.resume().then(() => ctx.state === 'running', () => false),
      new Promise<boolean>((r) => setTimeout(() => r(ctx.state === 'running'), 150)),
    ]);
  }

  /**
   * One beat of the logo intro (render/logoIntro.ts fires them off the video's clock), `delay` seconds from now.
   * Timed to the CSS in style.css (.sf-logo.intro, --s 1.2): see INTRO_CUES there.
   */
  intro(cue: IntroCue, delay = 0) {
    if (sfxGain() === 0 || !this.running) return; // suspended: it would only pile up and play late
    this.introOut ??= this.bus(CENTRE, 1); // one bus for all the beats, so a skip can fade them out together
    this.out = this.introOut;
    this.rate = 1;
    const d = delay;
    try {
      switch (cue) {
        case 'blinkIn':
          // Phase-blinks in past the word: an electric zip rushing across, the shockwave thump, SNIPE punching in.
          this.tone({ freq: 260, to: 2200, dur: 0.14, gain: 0.16, type: 'sawtooth', delay: d });
          this.burst({ dur: 0.22, gain: 0.35, freq: 3200, q: 0.7, type: 'highpass', delay: d });
          this.burst({ dur: 0.3, gain: 0.3, freq: 1100, q: 0.8, type: 'bandpass', delay: d + 0.02 });
          this.tone({ freq: 110, to: 42, dur: 0.3, gain: 0.7, type: 'sine', delay: d + 0.02 });
          this.burst({ dur: 0.18, gain: 0.3, freq: 380, q: 0.6, type: 'lowpass', delay: d + 0.02 });
          break;
        case 'skid':
          // Skates to a stop: a grinding scrape that slows and drops.
          this.slide(0.24, 0.22, 2600, 700, d);
          break;
        case 'charge':
          // Kneels and charges the Rail Gun: a lock-on click, then a whine climbing all the way to the shot.
          this.burst({ dur: 0.03, gain: 0.35, freq: 2400, q: 3, delay: d });
          this.tone({ freq: 1200, to: 700, dur: 0.03, gain: 0.12, type: 'triangle', delay: d });
          this.swell(0.84, 0.1, 180, 2400, 'sawtooth', d);
          this.swell(0.84, 0.045, 360, 4800, 'sine', d + 0.02);
          this.burst({ dur: 0.8, gain: 0.05, freq: 4500, q: 3, type: 'bandpass', delay: d + 0.04 }); // static building
          break;
        case 'shot':
          // The Rail Gun fires: the same blast as in a match, a touch bigger.
          this.tone({ freq: 220, to: 1400, dur: 0.12, gain: 0.25, type: 'sawtooth', delay: d });
          this.burst({ dur: 0.08, gain: 0.7, freq: 3200, q: 0.7, type: 'highpass', delay: d });
          this.tone({ freq: 120, to: 40, dur: 0.35, gain: 0.85, type: 'triangle', delay: d });
          this.burst({ dur: 0.12, gain: 0.35, freq: 700, q: 0.8, type: 'lowpass', delay: d });
          break;
        case 'impact':
          // It hits SNIPE: a crack into a deep boom, sparks crackling off, a long rumble under the shake.
          this.burst({ dur: 0.06, gain: 0.9, freq: 2600, q: 0.6, type: 'highpass', delay: d });
          this.tone({ freq: 75, to: 24, dur: 0.9, gain: 1, type: 'sine', delay: d });
          this.burst({ dur: 1.0, gain: 0.5, freq: 450, q: 0.4, type: 'lowpass', delay: d + 0.01 });
          for (let i = 0; i < 7; i++) this.burst({ dur: 0.025, gain: 0.16 * (1 - i / 9), freq: 3000 + Math.random() * 3000, q: 4, delay: d + 0.05 + i * 0.045 + Math.random() * 0.03 });
          break;
        case 'dashOut':
          // Phase-dashes back out the way it came: a zip and a whoosh trailing off.
          this.tone({ freq: 1800, to: 300, dur: 0.2, gain: 0.12, type: 'sawtooth', delay: d });
          this.burst({ dur: 0.2, gain: 0.3, freq: 3000, q: 0.8, type: 'highpass', delay: d });
          this.slide(0.4, 0.3, 1400, 400, d);
          break;
      }
    } finally {
      this.out = null;
    }
  }

  private introOut: GainNode | null = null;
  /** The intro was skipped: fade out whatever of its sound is still playing (or scheduled just ahead) in 80 ms. */
  stopIntro() {
    const g = this.introOut, ctx = this.ctx;
    this.introOut = null;
    if (!g || !ctx) return;
    const t = ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0, t + 0.08);
    setTimeout(() => g.disconnect(), 200);
  }

  /** Filtered noise whose band slides from `f0` to `f1` while it fades (a scrape, a passing rush). */
  private slide(dur: number, gain: number, f0: number, f1: number, delay: number) {
    const { ctx, noise } = this;
    const out = this.out ?? this.master;
    if (!ctx || !out || !noise) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.5, dur + 0.05);
  }

  /** A tone that swells in as it rises (a charge-up), cut off at the end rather than fading. */
  private swell(dur: number, gain: number, f0: number, f1: number, type: OscillatorType, delay: number) {
    const { ctx } = this;
    const out = this.out ?? this.master;
    if (!ctx || !out) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.95);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.02);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** Centred and steady, for sounds about you (hit confirms, hurt, stings) layered on a placed one. */
  private centred(fn: () => void) {
    const placed = this.out, rate = this.rate;
    this.out = this.bus(CENTRE, 1);
    this.rate = 1;
    fn();
    this.out = placed;
    this.rate = rate;
  }

  private event(e: SimEvent, me: number, view?: AudioView) {
      switch (e.type) {
        case 'shot':
          if (e.railshot) {
            // Rail Gun: a charged whoosh up into a deep blast with a long roar.
            this.tone({ freq: 220, to: 1400, dur: 0.12, gain: 0.25, type: 'sawtooth' });
            this.tone({ freq: 70, to: 25, dur: 0.7, gain: 0.9, type: 'sine', delay: 0.02 });
            this.burst({ dur: 0.9, gain: 0.45, freq: 500, q: 0.4, type: 'lowpass', delay: 0.02 });
          }
          const gun = settings.gunSound in this.rifle ? settings.gunSound : 'power';
          if (settings.gunSound !== 'synth' && !e.railshot && this.rifle[gun]?.length) {
            // Recorded (yusef 2026-12-18: "a crisp sniper shot", not "old school"): a real bolt-action rifle shot from
            // the Free Firearm Sound Library (CC0), cut short and bright, dry like a top-down shooter's. Nothing
            // synthesized on top (the sub thump and noise tail made the first take sound dated).
            this.sample(this.rifle[gun], 1, e.charged ? 0.94 : 1);
          }
          if (!e.railshot && settings.casings !== 'off') {
            // The spent casing landing (render/casings.ts): two small brass tinks as it bounces.
            for (const [d, f, gn] of [[0.9, 1, 0.07], [1.06, 1.12, 0.035]] as const) {
              this.tone({ freq: 3150 * f, dur: 0.07, gain: gn, type: 'sine', delay: d });
              this.tone({ freq: 5650 * f, dur: 0.045, gain: gn * 0.6, type: 'sine', delay: d });
            }
          }
          if (settings.gunSound !== 'synth' && !e.railshot && this.rifle[gun]?.length) {
            // (played above)
          } else if (settings.shotFeel === 'old') {
            // Crack + body + echo tail
            // (Less crack, more body than before: it was all transient and clipped.)
            this.burst({ dur: 0.08, gain: 0.6, freq: 3200, q: 0.7, type: 'highpass' });
            this.tone({ freq: e.charged ? 120 : 180, to: 40, dur: e.charged ? 0.35 : 0.22, gain: 0.85, type: 'triangle' });
            this.burst({ dur: 0.12, gain: 0.35, freq: 700, q: 0.8, type: 'lowpass' });
            this.burst({ dur: 0.6, gain: 0.12, freq: 900, q: 0.5, delay: 0.06 });
          } else {
            // Heavy synth (2026-12-17): a sharp crack, a chesty body, a slapback and a long rolling tail.
            this.burst({ dur: 0.025, gain: 0.75, freq: 5200, q: 0.7, type: 'highpass' }); // the crack
            this.burst({ dur: 0.07, gain: 0.5, freq: 2600, q: 0.8, type: 'highpass', delay: 0.004 });
            this.tone({ freq: e.charged ? 120 : 160, to: 38, dur: e.charged ? 0.38 : 0.26, gain: 0.9, type: 'triangle' }); // body
            this.burst({ dur: 0.14, gain: 0.42, freq: 620, q: 0.8, type: 'lowpass' });
            this.burst({ dur: 0.04, gain: 0.22, freq: 3000, q: 1.2, type: 'bandpass', delay: 0.11 }); // slapback
            this.slide(1.0, 0.11, 1400, 220, 0.07); // the tail rolling away
          }
          if (e.hit === null) this.burst({ dur: 0.05, gain: 0.25, freq: 2500, q: 4, delay: 0.03 }); // wall impact
          break;
        case 'roundIn':
          // A round clicks into the magazine (yusef 2026-12-18: "a click confirm"): a short dry click, a touch
          // brighter on the last round.
          if (SCI_GUNS.has(settings.gunSound)) {
            // Sci-fi shots: a rising blip (higher on the last round).
            this.tone({ freq: e.full ? 1500 : 1300, to: e.full ? 2600 : 2100, dur: 0.04, gain: 0.22, type: 'sine' });
          } else {
            this.burst({ dur: 0.025, gain: e.full ? 0.32 : 0.24, freq: e.full ? 3400 : 2800, q: 4 });
            this.tone({ freq: e.full ? 1500 : 1200, to: 700, dur: 0.035, gain: 0.08, type: 'square' });
          }
          break;
        case 'reload':
          // The magazine reload (yusef 2026-12-18): a recorded mag out / in / rack (CC0), where it happens.
          if (SCI_GUNS.has(settings.gunSound) && this.reloadSciBuf) this.sample([this.reloadSciBuf], 0.5, 1);
          else if (this.reloadBuf) this.sample([this.reloadBuf], 0.55, 1);
          else { this.burst({ dur: 0.04, gain: 0.3, freq: 2200, q: 3 }); this.burst({ dur: 0.05, gain: 0.35, freq: 1800, q: 3, delay: 0.9 }); }
          break;
        case 'bigKill':
          // The kill cam's sound: a thunderclap echo rolling off across the map, and the low end dropping out.
          if (settings.killCam === 'off') break;
          this.centred(() => {
            this.tone({ freq: 70, to: 22, dur: 1.2, gain: 0.8, type: 'sine', delay: 0.02 });
            this.burst({ dur: 1.3, gain: 0.3, freq: 300, q: 0.4, type: 'lowpass', delay: 0.05 });
            this.slide(1.6, 0.12, 2200, 160, 0.08);
            this.burst({ dur: 0.05, gain: 0.2, freq: 2800, q: 1, type: 'bandpass', delay: 0.24 }); // echo of the crack
            this.burst({ dur: 0.05, gain: 0.12, freq: 2400, q: 1, type: 'bandpass', delay: 0.48 });
          });
          break;
        case 'targetHit':
          // Practice Range: a steel ping as the target slaps down.
          this.tone({ freq: 1250, to: 1150, dur: 0.25, gain: 0.22, type: 'triangle' });
          this.tone({ freq: 2500, dur: 0.12, gain: 0.06, type: 'sine' });
          break;
        case 'hit':
          if (e.player === me) {
            // You got hit: a heavy, muffled body blow, and the whole mix dips for a moment.
            // (No ringing tone: yusef heard it as a chime on every death, 2026-12-03.)
            this.centred(() => {
              this.tone({ freq: 85, to: 30, dur: 0.45, gain: 0.95, type: 'sine' });
              this.burst({ dur: 0.22, gain: 0.7, freq: 320, q: 0.7, type: 'lowpass' });
              this.tone({ freq: 160, to: 70, dur: 0.18, gain: 0.35, type: 'square' });
            });
            this.muffle();
          } else {
            // The impact where it landed (quieter than before: the confirm carries it).
            this.tone({ freq: e.damage > 1 ? 70 : 110, to: 35, dur: e.damage > 1 ? 0.5 : 0.3, gain: 0.55, type: 'sine' });
            this.burst({ dur: 0.12, gain: 0.35, freq: 600, q: 1 });
            // You hit them: a crisp bright tick (the killing shot too).
            if (e.by === me) {
              this.centred(() => {
                this.tone({ freq: 2100, to: 1850, dur: 0.07, gain: 0.4, type: 'triangle' });
                this.tone({ freq: 4200, dur: 0.05, gain: 0.12, type: 'sine' });
                this.burst({ dur: 0.03, gain: 0.25, freq: 6000, q: 2, type: 'bandpass' });
              });
            }
          }
          break;
        case 'eliminated':
          // The explode + smoke: a crack, a deep boom, and the smoke hissing out, where they fell.
          this.burst({ dur: 0.06, gain: 0.75, freq: 2200, q: 0.6, type: 'highpass' });
          this.tone({ freq: 95, to: 30, dur: 0.65, gain: 0.9, type: 'sine' });
          this.burst({ dur: 0.55, gain: 0.5, freq: 520, q: 0.5, type: 'lowpass', delay: 0.01 });
          this.burst({ dur: 0.9, gain: 0.07, freq: 2600, q: 0.6, type: 'bandpass', delay: 0.12 });
          // (No chimes on a kill or your own death: yusef, 2026-12-03. The boom is enough.)
          // Your shot killed them: a heavy punch on top, centred, felt in the chest (2026-12-05, F2 'Kill sound').
          // Only low thumps and noise, no pitch you could hum: it lands with the kill freeze, not as a jingle.
          if (e.by === me && e.player !== me && settings.killSound !== 'old') {
            this.centred(() => {
              this.burst({ dur: 0.025, gain: 0.55, freq: 1800, q: 0.7, type: 'highpass' }); // the snap
              this.tone({ freq: 120, to: 32, dur: 0.34, gain: 1, type: 'sine' }); // sub drop
              this.burst({ dur: 0.16, gain: 0.85, freq: 420, q: 0.9, type: 'lowpass' }); // body slam
              this.tone({ freq: 75, to: 42, dur: 0.11, gain: 0.3, type: 'square' }); // grit
            });
          }
          // yusef 2026-12-10: "killed person should hear negative sound, killer positive punchy sound" (F2 'Kill/death sound').
          // Still no notes or chimes: the killer's rises (a quick upward zip and a two-hit bolt rack), the dead
          // player's falls (a power-down sweep sinking into a rumble).
          if (settings.killConfirm !== 'off' && e.player !== e.by) {
            if (e.by === me) this.centred(() => {
              this.tone({ freq: 260, to: 820, dur: 0.11, gain: 0.2, type: 'triangle', delay: 0.02 }); // zip up
              this.burst({ dur: 0.1, gain: 0.14, freq: 5200, q: 0.7, type: 'highpass', delay: 0.02 }); // air
              this.burst({ dur: 0.03, gain: 0.4, freq: 3300, q: 4, delay: 0.08 }); // clack
              this.burst({ dur: 0.045, gain: 0.45, freq: 2300, q: 3, delay: 0.15 }); // clack
              this.tone({ freq: 140, to: 60, dur: 0.08, gain: 0.35, type: 'sine', delay: 0.15 }); // the bolt seats
            });
          }
          if (settings.killConfirm !== 'off' && e.player === me) {
            this.centred(() => {
              this.tone({ freq: 240, to: 46, dur: 0.75, gain: 0.2, type: 'sawtooth', delay: 0.04 }); // power down
              this.tone({ freq: 122, to: 30, dur: 0.85, gain: 0.2, type: 'square', delay: 0.06 });
              this.burst({ dur: 0.8, gain: 0.45, freq: 260, q: 0.6, type: 'lowpass', delay: 0.05 }); // rumble
            });
          }
          break;
        case 'ballHit':
          // Pool Brawl: a ball slams into someone.
          this.burst({ dur: 0.05, gain: 0.7, freq: 2600, q: 3 });
          this.tone({ freq: 140, to: 50, dur: 0.25, gain: 0.7, type: 'sine' });
          break;
        case 'potted':
          // A thunk into the pocket, a bright chime when it scores.
          this.tone({ freq: 160, to: 70, dur: 0.22, gain: 0.6, type: 'triangle' });
          this.tone({ freq: e.foul ? 220 : 880, to: e.foul ? 140 : 1320, dur: 0.2, gain: 0.14, type: 'sine', delay: 0.12 });
          break;
        case 'clack': {
          // 8-Ball: balls knocking together, louder the harder they hit.
          const k = Math.min(1, e.speed / 12);
          this.burst({ dur: 0.035, gain: 0.15 + 0.6 * k, freq: 3200, q: 6 });
          this.tone({ freq: 1900, dur: 0.04, gain: 0.05 + 0.15 * k, type: 'triangle' });
          break;
        }
        case 'cushion':
          this.burst({ dur: 0.08, gain: Math.min(0.5, e.speed / 20), freq: 300, q: 1.5 });
          break;
        case 'pocket':
          this.tone({ freq: 170, to: 70, dur: 0.25, gain: 0.6, type: 'triangle' });
          this.burst({ dur: 0.1, gain: 0.3, freq: 500, q: 2, delay: 0.05 });
          break;
        case 'eightHit':
          // The bullet striking the cue ball: a sharp crack on top of the rifle shot.
          this.burst({ dur: 0.05, gain: 0.4 + 0.3 * Math.min(1, e.power), freq: 2800, q: 4 });
          break;
        case 'eightTurn':
          if (e.foul) this.tone({ freq: 240, to: 150, dur: 0.3, gain: 0.25, type: 'square' });
          break;
        case 'pocketed':
          this.tone({ freq: 400, to: 60, dur: 0.6, gain: 0.5, type: 'triangle' });
          break;
        case 'shieldBreak':
          // Glass-like crack and a bright shimmer: the hit was absorbed.
          this.burst({ dur: 0.1, gain: 0.6, freq: 5200, q: 1.2, type: 'highpass' });
          this.tone({ freq: 1760, to: 440, dur: 0.25, gain: 0.18, type: 'triangle' });
          this.tone({ freq: 2640, to: 880, dur: 0.2, gain: 0.1, type: 'sine', delay: 0.03 });
          break;
        case 'railWindup':
          // Rail Gun wind-up: a rising whine over the 0.25 s before the beam.
          this.tone({ freq: 520, to: 2600, dur: 0.25, gain: 0.14, type: 'sawtooth' });
          this.tone({ freq: 1040, to: 4200, dur: 0.24, gain: 0.06, type: 'sine', delay: 0.01 });
          break;
        case 'charged':
          this.tone({ freq: 1320, dur: 0.18, gain: 0.18, type: 'sine' });
          this.tone({ freq: 1980, dur: 0.12, gain: 0.08, type: 'sine', delay: 0.04 });
          break;
        case 'boltReady': {
          // Reloaded: the bolt racks back and slams home. Clear for you, a quiet tell for theirs.
          const k = e.player === me ? 1 : 0.45;
          this.burst({ dur: 0.045, gain: 0.9 * k, freq: 3200, q: 2.5 });
          this.tone({ freq: 1400, to: 900, dur: 0.035, gain: 0.25 * k, type: 'triangle' });
          this.burst({ dur: 0.06, gain: 1 * k, freq: 1900, q: 2.5, delay: 0.09 });
          this.tone({ freq: 240, to: 120, dur: 0.07, gain: 0.45 * k, type: 'triangle', delay: 0.09 });
          break;
        }
        case 'roll':
          // Just a soft whoosh: swelling in and out rather than snapping (yusef, 2026-12-03: no thump).
          this.whoosh(0.32, 0.5);
          break;
        case 'hot':
          // Heating up: a lightning crash, bigger each tier (tier 3 gets the full thunder).
          this.lightning(0.25 + 0.25 * e.tier);
          this.tone({ freq: 90, to: 200 + 60 * e.tier, dur: 0.35, gain: 0.18, type: 'sawtooth' });
          this.levelUp(e.tier, e.player === me ? 1 : 0.5);
          break;
        case 'stormMark':
          // A strike takes aim: a rising electric whine under the mark.
          this.tone({ freq: 220, to: 900, dur: 0.55, gain: 0.05, type: 'sawtooth' });
          this.burst({ dur: 0.5, gain: 0.05, freq: 4500, q: 3, type: 'bandpass' }); // static building
          break;
        case 'stormStrike':
          // A strike hits: the full crash and thunder.
          this.lightning(1);
          break;
        case 'pickup':
          this.tone({ freq: 660, to: 1320, dur: 0.14, gain: 0.45, type: 'sine' });
          this.tone({ freq: 990, to: 1980, dur: 0.18, gain: 0.3, type: 'sine', delay: 0.06 });
          this.tone({ freq: 1320, to: 2640, dur: 0.16, gain: 0.12, type: 'triangle', delay: 0.06 });
          break;
        case 'phase':
          // A quick electric zip.
          this.tone({ freq: 300, to: 1800, dur: 0.12, gain: 0.14, type: 'sawtooth' });
          this.burst({ dur: 0.18, gain: 0.3, freq: 3000, q: 0.8, type: 'highpass' });
          break;
        case 'tripwire':
          // A spike punching in, then the wire zipping out.
          this.burst({ dur: 0.05, gain: 0.35, freq: 1800, q: 5 });
          this.tone({ freq: 500, to: 2400, dur: 0.45, gain: 0.08, type: 'sawtooth', delay: 0.05 });
          break;
        case 'mapPicked': {
          // The map vote's reveal: a dry tick per hop of the highlight, then a low hit as it lands.
          const land = e.spin ? HOPS[HOPS.length - 1] : 0.25;
          if (e.spin) for (const t of HOPS.slice(0, -1)) this.burst({ dur: 0.025, gain: 0.22, freq: 2400, q: 5, delay: t });
          this.tone({ freq: 120, to: 48, dur: 0.4, gain: 0.7, type: 'sine', delay: land });
          this.burst({ dur: 0.18, gain: 0.45, freq: 900, q: 0.7, type: 'lowpass', delay: land });
          this.tone({ freq: 330, to: 660, dur: 0.22, gain: 0.06, type: 'triangle', delay: land + 0.02 });
          break;
        }
        case 'railBurn':
          this.tone({ freq: 900, to: 120, dur: 0.25, gain: 0.35, type: 'sawtooth' });
          this.burst({ dur: 0.3, gain: 0.5, freq: 700, q: 0.6 });
          break;
        case 'tripped':
          // The wire snaps: a twang dropping in pitch.
          this.tone({ freq: 1400, to: 180, dur: 0.3, gain: 0.18, type: 'triangle' });
          this.burst({ dur: 0.08, gain: 0.3, freq: 3500, q: 3 });
          break;
        case 'grenade':
          // Launch: a hollow "thoonk" out of the tube, then a faint whistle as it climbs.
          this.tone({ freq: 140, to: 60, dur: 0.16, gain: 0.75, type: 'sine' });
          this.burst({ dur: 0.07, gain: 0.45, freq: 700, q: 1.2, type: 'lowpass' });
          this.tone({ freq: 900, to: 1500, dur: Math.min(0.5, e.ticks / 120), gain: 0.05, type: 'sine', delay: 0.08 });
          this.burst({ dur: 0.05, gain: 0.3, freq: 2000, q: 6, delay: 0.38 }); // the drum turns
          break;
        case 'blast':
          // It lands: a sharp crack into a deep boom with a rumbling tail.
          this.burst({ dur: 0.06, gain: 0.9, freq: 2600, q: 0.6, type: 'highpass' });
          this.tone({ freq: 85, to: 28, dur: 0.55, gain: 1, type: 'sine' });
          this.burst({ dur: 0.7, gain: 0.55, freq: 420, q: 0.4, type: 'lowpass', delay: 0.01 });
          break;
        case 'rocket':
          // Launch: a hard backblast thump off the shoulder, then the motor's tearing hiss as it goes.
          this.tone({ freq: 110, to: 42, dur: 0.22, gain: 0.95, type: 'sine' });
          this.burst({ dur: 0.12, gain: 0.8, freq: 900, q: 0.5, type: 'lowpass' });
          this.burst({ dur: 0.05, gain: 0.45, freq: 3000, q: 0.7, type: 'highpass' });
          this.whoosh(0.55, 0.5);
          break;
        case 'rocketBlast':
          // It goes off: a split-second crack, a huge sub drop, a long rolling roar, then debris
          // rattling down (no tones on top: it's all noise and sub).
          this.burst({ dur: 0.08, gain: 1, freq: 2200, q: 0.5, type: 'highpass' });
          this.tone({ freq: 72, to: 20, dur: 1.3, gain: 1, type: 'sine' });
          this.tone({ freq: 140, to: 40, dur: 0.35, gain: 0.6, type: 'triangle' });
          this.burst({ dur: 1.4, gain: 0.85, freq: 380, q: 0.35, type: 'lowpass', delay: 0.01 });
          this.burst({ dur: 0.9, gain: 0.4, freq: 160, q: 0.5, type: 'lowpass', delay: 0.25 });
          for (let i = 0; i < 6; i++) this.burst({ dur: 0.04 + Math.random() * 0.04, gain: 0.16, freq: 1200 + Math.random() * 1800, q: 2, type: 'bandpass', delay: 0.35 + i * 0.09 + Math.random() * 0.06 });
          break;
        case 'zombie':
          // The Manor's zombies: splintering boards, real recorded groans and snarls (see voice()), a swipe, a thud.
          if (e.what === 'climb') {
            this.burst({ dur: 0.18, gain: 0.5, freq: 1200, q: 0.8, type: 'bandpass' }); // a board gives
            this.voice('groan', 0.15); // and it groans its way over the sill
          } else if (e.what === 'claw') {
            this.voice('snarl'); // arms up: the tell before the swipe
          } else if (e.what === 'swipe') {
            this.burst({ dur: 0.14, gain: 0.35, freq: 1500, q: 0.8, type: 'bandpass' });
          } else if (e.what === 'hit') {
            this.burst({ dur: 0.08, gain: 0.35, freq: 600, q: 1, type: 'lowpass' });
          } else if (e.what === 'die') {
            this.voice('death');
            this.burst({ dur: 0.3, gain: 0.4, freq: 300, q: 0.6, type: 'lowpass', delay: 0.3 }); // hits the floor
          }
          break;
        case 'beast':
          // The Lab's creature. Low, wet, ugly sounds; the alarm when its tank goes.
          if (e.what === 'crack') {
            // The tank glass cracks: a sharp tink-crk, a couple of splinters, then a second creak.
            this.burst({ dur: 0.12, gain: 0.6, freq: 5200, q: 2, type: 'highpass' });
            this.shards(5, 0.25, 0.22);
            this.burst({ dur: 0.08, gain: 0.4, freq: 3800, q: 3, delay: 0.5 });
            this.shards(3, 0.15, 0.16, 0.5);
            for (let i = 0; i < 4; i++) this.tone({ freq: 620, to: 880, dur: 0.45, gain: 0.12, type: 'square', delay: 0.2 + i * 0.6 }); // klaxon
          } else if (e.what === 'loose') {
            // The glass gives: a big crash, then shards raining down and tinkling across the floor.
            this.burst({ dur: 0.3, gain: 0.8, freq: 4600, q: 0.7, type: 'highpass' });
            this.burst({ dur: 0.5, gain: 0.35, freq: 2800, q: 0.9, type: 'bandpass', delay: 0.02 });
            this.shards(22, 1.1, 0.3);
            this.tone({ freq: 130, to: 55, dur: 1.1, gain: 0.55, type: 'sawtooth', delay: 0.05 }); // a roar
            this.tone({ freq: 180, to: 70, dur: 0.9, gain: 0.3, type: 'square', delay: 0.1 });
            this.burst({ dur: 1, gain: 0.35, freq: 300, q: 0.6, type: 'lowpass', delay: 0.05 });
          } else if (e.what === 'rear' || e.what === 'heave') {
            this.tone({ freq: e.what === 'rear' ? 95 : 160, to: e.what === 'rear' ? 140 : 80, dur: 0.45, gain: 0.35, type: 'sawtooth' });
            this.burst({ dur: 0.4, gain: 0.25, freq: 600, q: 1.5, type: 'bandpass' });
          } else if (e.what === 'pounce') {
            this.tone({ freq: 160, to: 60, dur: 0.5, gain: 0.45, type: 'sawtooth' }); // it launches with a roar
          } else if (e.what === 'spit') {
            this.burst({ dur: 0.2, gain: 0.45, freq: 900, q: 2, type: 'bandpass' }); // a wet hork
            this.tone({ freq: 300, to: 120, dur: 0.18, gain: 0.2, type: 'triangle' });
          } else if (e.what === 'claw') {
            this.tone({ freq: 120, to: 170, dur: 0.35, gain: 0.4, type: 'sawtooth' }); // a snarl as the claw goes up
          } else if (e.what === 'swipe') {
            this.burst({ dur: 0.18, gain: 0.6, freq: 1800, q: 0.7, type: 'bandpass' }); // the whoosh
          } else if (e.what === 'die') {
            // Its death (yusef 2026-12-05: a proper boss death sound), timed to the freeze-cam: a long agonised
            // roar climbing as it swells (BEAST.deathBurst = 0.45 s), then it bursts: a wet crack, a huge
            // sub boom, a splatter of chunks raining down, and a long low rumble under the 3-2-1.
            this.tone({ freq: 110, to: 260, dur: 0.48, gain: 0.6, type: 'sawtooth' });
            this.tone({ freq: 165, to: 390, dur: 0.48, gain: 0.35, type: 'square' });
            this.burst({ dur: 0.45, gain: 0.35, freq: 900, q: 1.2, type: 'bandpass' }); // the rasp in its throat
            this.tone({ freq: 55, to: 80, dur: 0.45, gain: 0.5, type: 'sine' }); // pressure building
            const at = 0.45;
            this.burst({ dur: 0.1, gain: 1, freq: 2400, q: 0.5, type: 'highpass', delay: at });
            this.tone({ freq: 90, to: 20, dur: 1.6, gain: 1, type: 'sine', delay: at });
            this.tone({ freq: 160, to: 35, dur: 0.9, gain: 0.55, type: 'sawtooth', delay: at + 0.01 });
            this.burst({ dur: 1.8, gain: 0.8, freq: 340, q: 0.4, type: 'lowpass', delay: at + 0.01 });
            this.burst({ dur: 0.5, gain: 0.5, freq: 1300, q: 0.8, type: 'bandpass', delay: at + 0.03 }); // wet splash
            for (let i = 0; i < 7; i++) this.burst({ dur: 0.07, gain: 0.25, freq: 500 + Math.random() * 700, q: 2, type: 'bandpass', delay: at + 0.35 + Math.random() * 0.9 }); // chunks landing
            this.tone({ freq: 40, to: 28, dur: 2.2, gain: 0.35, type: 'sine', delay: at + 0.4 }); // the rumble
          } else if (e.what === 'land') {
            // The pounce slams down.
            this.tone({ freq: 70, to: 30, dur: 0.4, gain: 0.8, type: 'sine' });
            this.burst({ dur: 0.25, gain: 0.5, freq: 400, q: 0.6, type: 'lowpass' });
          } else if (e.what === 'maul') {
            this.burst({ dur: 0.25, gain: 0.6, freq: 700, q: 0.8, type: 'lowpass' });
            this.tone({ freq: 110, to: 50, dur: 0.5, gain: 0.45, type: 'sawtooth', delay: 0.05 });
          } else if (e.what === 'hit') {
            this.tone({ freq: 240, to: 150, dur: 0.2, gain: 0.2, type: 'sawtooth' }); // a pained snarl
          }
          break;
        case 'mover':
          if (e.what === 'heliFall') this.heliFall(HELI_FALL_S);
          else if (e.what === 'heliCrash') this.heliCrash();
          else this.hazard(e.what);
          break;
        case 'gunDrop':
          this.burst({ dur: 0.06, gain: 0.3, freq: 2200, q: 6, delay: 0.35 });
          this.burst({ dur: 0.08, gain: 0.25, freq: 1500, q: 4, delay: 0.5 });
          break;
        case 'kneel':
          this.burst({ dur: 0.08, gain: 0.3, freq: 300, q: 1, type: 'lowpass' });
          break;
        case 'countdown':
          this.tone({ freq: e.secondsLeft === 0 ? 880 : 440, dur: e.secondsLeft === 0 ? 0.35 : 0.15, gain: 0.2, type: 'square' });
          break;
        case 'clock': // Blitz: the last ten seconds
          this.tone({ freq: e.secondsLeft <= 3 ? 660 : 520, dur: 0.08, gain: 0.12, type: 'square' });
          break;
        case 'overtime':
          this.tone({ freq: 440, dur: 0.15, gain: 0.18, type: 'square' });
          this.tone({ freq: 440, dur: 0.15, gain: 0.18, type: 'square', delay: 0.2 });
          break;
        // 'respawn': silent. Its rising tone played right after every death and read as a chime (yusef, 2026-12-03).
        case 'matchWon': {
          if (e.timeUp) this.tone({ freq: 880, dur: 0.5, gain: 0.2, type: 'square' });
          const d = e.timeUp ? 0.45 : 0.15;
          const won = view ? view.mine(e.player) : e.player === me;
          if (won && view?.seriesDone) {
            // You took the whole Blitz: a full fanfare up to a held chord.
            this.notes([392, 523, 659, 784], 0.11, 0.3, 0.2, 'triangle', d);
            [523, 659, 784, 1047].forEach((f) => this.tone({ freq: f, dur: 1.4, gain: 0.1, type: 'triangle', delay: d + 0.5 }));
            this.tone({ freq: 131, dur: 1.4, gain: 0.2, type: 'sine', delay: d + 0.5 });
          } else if (won) {
            // You won the game: a quick rising sting.
            this.notes([523, 659, 784, 1047], 0.09, 0.28, 0.2, 'triangle', d);
          } else if (me >= 0) {
            // You lost it: a short falling sting.
            this.notes([392, 330, 262], 0.14, 0.35, 0.14, 'triangle', d);
          }
          break;
        }
        case 'roundWon':
          this.tone({ freq: 523, dur: 0.2, gain: 0.15, type: 'triangle', delay: 0.3 });
          this.tone({ freq: 784, dur: 0.35, gain: 0.15, type: 'triangle', delay: 0.45 });
          break;
        default:
          break;
      }
  }
}
