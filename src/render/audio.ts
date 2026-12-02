import type { SimEvent } from '../sim/types';
import { onAudioPrefs, sfxGain } from '../audioPrefs';

const SFX_MASTER = 0.5; // full volume on the Sound effects slider

/**
 * Placeholder sounds synthesized with WebAudio, so every action has audio
 * from day one. Swap for recorded samples later without touching the sim.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;

  constructor() {
    onAudioPrefs(() => { if (this.ctx && this.master) this.master.gain.setTargetAtTime(SFX_MASTER * sfxGain(), this.ctx.currentTime, 0.03); });
  }

  /** The AudioContext once a gesture has unlocked audio (the music shares it). */
  get context() { return this.ctx; }

  /** Browsers only allow audio after a user gesture. */
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = SFX_MASTER * sfxGain();
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  private burst(opts: { dur: number; gain: number; freq: number; q?: number; type?: BiquadFilterType; delay?: number }) {
    const { ctx, master, noise } = this;
    if (!ctx || !master || !noise) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.value = opts.freq;
    f.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + opts.dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random() * 0.5, opts.dur + 0.05);
  }

  private tone(opts: { freq: number; to?: number; dur: number; gain: number; type?: OscillatorType; delay?: number }) {
    const { ctx, master } = this;
    if (!ctx || !master) return;
    const t = ctx.currentTime + (opts.delay ?? 0);
    const o = ctx.createOscillator();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(opts.freq, t);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + opts.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(opts.gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + opts.dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + opts.dur + 0.05);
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

  play(events: SimEvent[]) {
    if (sfxGain() === 0) return; // muted: don't build the nodes
    for (const e of events) {
      switch (e.type) {
        case 'shot':
          if (e.railshot) {
            // Rail Gun: a charged whoosh up into a deep blast with a long roar.
            this.tone({ freq: 220, to: 1400, dur: 0.12, gain: 0.25, type: 'sawtooth' });
            this.tone({ freq: 70, to: 25, dur: 0.7, gain: 0.9, type: 'sine', delay: 0.02 });
            this.burst({ dur: 0.9, gain: 0.45, freq: 500, q: 0.4, type: 'lowpass', delay: 0.02 });
          }
          // Crack + body + echo tail
          this.burst({ dur: 0.08, gain: 0.9, freq: 3200, q: 0.7, type: 'highpass' });
          this.tone({ freq: e.charged ? 120 : 180, to: 40, dur: e.charged ? 0.35 : 0.22, gain: 0.7, type: 'triangle' });
          this.burst({ dur: 0.6, gain: 0.12, freq: 900, q: 0.5, delay: 0.06 });
          if (e.hit === null) this.burst({ dur: 0.05, gain: 0.25, freq: 2500, q: 4, delay: 0.03 }); // wall impact
          break;
        case 'targetHit':
          // Practice Range: a steel ping as the target slaps down.
          this.tone({ freq: 1250, to: 1150, dur: 0.25, gain: 0.22, type: 'triangle' });
          this.tone({ freq: 2500, dur: 0.12, gain: 0.06, type: 'sine' });
          break;
        case 'hit':
          this.tone({ freq: e.damage > 1 ? 70 : 110, to: 35, dur: e.damage > 1 ? 0.5 : 0.3, gain: 0.9, type: 'sine' });
          this.burst({ dur: 0.12, gain: 0.5, freq: 600, q: 1 });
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
        case 'boltReady':
          this.burst({ dur: 0.04, gain: 0.3, freq: 4200, q: 6 });
          this.burst({ dur: 0.05, gain: 0.25, freq: 2600, q: 6, delay: 0.09 });
          break;
        case 'roll':
          this.burst({ dur: 0.25, gain: 0.25, freq: 500, q: 0.6, type: 'lowpass' });
          break;
        case 'hot':
          // Heating up: a lightning crash, bigger each tier (Zeus gets the full thunder).
          this.lightning(0.25 + 0.25 * e.tier);
          this.tone({ freq: 90, to: 200 + 60 * e.tier, dur: 0.35, gain: 0.18, type: 'sawtooth' });
          break;
        case 'stormMark':
          // Zeus takes aim: a rising electric whine under the mark.
          this.tone({ freq: 220, to: 900, dur: 0.55, gain: 0.05, type: 'sawtooth' });
          this.burst({ dur: 0.5, gain: 0.05, freq: 4500, q: 3, type: 'bandpass' }); // static building
          break;
        case 'stormStrike':
          // Zeus strikes: the full crash and thunder.
          this.lightning(1);
          break;
        case 'pickup':
          this.tone({ freq: 660, to: 1320, dur: 0.14, gain: 0.16, type: 'sine' });
          this.tone({ freq: 990, to: 1980, dur: 0.18, gain: 0.1, type: 'sine', delay: 0.06 });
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
        case 'zombie':
          // The Mansion's zombies: splintering boards, groans, a wet swipe, a thud.
          if (e.what === 'climb') {
            this.burst({ dur: 0.18, gain: 0.5, freq: 1200, q: 0.8, type: 'bandpass' }); // a board gives
            this.tone({ freq: 110, to: 80, dur: 0.9, gain: 0.18, type: 'sawtooth', delay: 0.15 }); // a groan
          } else if (e.what === 'claw') {
            this.tone({ freq: 140, to: 95, dur: 0.5, gain: 0.2, type: 'sawtooth' });
          } else if (e.what === 'swipe') {
            this.burst({ dur: 0.14, gain: 0.35, freq: 1500, q: 0.8, type: 'bandpass' });
          } else if (e.what === 'hit') {
            this.burst({ dur: 0.08, gain: 0.35, freq: 600, q: 1, type: 'lowpass' });
          } else if (e.what === 'die') {
            this.tone({ freq: 90, to: 50, dur: 0.6, gain: 0.25, type: 'sawtooth' });
            this.burst({ dur: 0.3, gain: 0.4, freq: 300, q: 0.6, type: 'lowpass', delay: 0.25 }); // hits the floor
          }
          break;
        case 'beast':
          // The Lab's creature. Low, wet, ugly sounds; the alarm when its tank goes.
          if (e.what === 'crack') {
            this.burst({ dur: 0.12, gain: 0.6, freq: 5200, q: 2, type: 'highpass' }); // glass
            this.burst({ dur: 0.08, gain: 0.4, freq: 3800, q: 3, delay: 0.5 });
            for (let i = 0; i < 4; i++) this.tone({ freq: 620, to: 880, dur: 0.45, gain: 0.12, type: 'square', delay: 0.2 + i * 0.6 }); // klaxon
          } else if (e.what === 'loose') {
            this.burst({ dur: 0.3, gain: 0.8, freq: 4600, q: 0.7, type: 'highpass' }); // the glass gives
            this.tone({ freq: 130, to: 55, dur: 1.1, gain: 0.55, type: 'sawtooth', delay: 0.05 }); // a roar
            this.tone({ freq: 180, to: 70, dur: 0.9, gain: 0.3, type: 'square', delay: 0.1 });
            this.burst({ dur: 1, gain: 0.35, freq: 300, q: 0.6, type: 'lowpass', delay: 0.05 });
          } else if (e.what === 'rear' || e.what === 'heave') {
            this.tone({ freq: e.what === 'rear' ? 95 : 160, to: e.what === 'rear' ? 140 : 80, dur: 0.45, gain: 0.35, type: 'sawtooth' });
            this.burst({ dur: 0.4, gain: 0.25, freq: 600, q: 1.5, type: 'bandpass' });
          } else if (e.what === 'charge') {
            this.tone({ freq: 160, to: 60, dur: 0.5, gain: 0.45, type: 'sawtooth' });
          } else if (e.what === 'spit') {
            this.burst({ dur: 0.2, gain: 0.45, freq: 900, q: 2, type: 'bandpass' }); // a wet hork
            this.tone({ freq: 300, to: 120, dur: 0.18, gain: 0.2, type: 'triangle' });
          } else if (e.what === 'claw') {
            this.tone({ freq: 120, to: 170, dur: 0.35, gain: 0.4, type: 'sawtooth' }); // a snarl as the claw goes up
          } else if (e.what === 'swipe') {
            this.burst({ dur: 0.18, gain: 0.6, freq: 1800, q: 0.7, type: 'bandpass' }); // the whoosh
          } else if (e.what === 'boom') {
            // It bursts: a wet crack, a huge low boom and a long rumbling splatter.
            this.burst({ dur: 0.08, gain: 1, freq: 2200, q: 0.5, type: 'highpass' });
            this.tone({ freq: 70, to: 22, dur: 1.2, gain: 1, type: 'sine' });
            this.tone({ freq: 150, to: 40, dur: 0.8, gain: 0.5, type: 'sawtooth', delay: 0.02 });
            this.burst({ dur: 1.4, gain: 0.7, freq: 380, q: 0.4, type: 'lowpass', delay: 0.02 });
          } else if (e.what === 'slam') {
            this.tone({ freq: 70, to: 30, dur: 0.4, gain: 0.8, type: 'sine' });
            this.burst({ dur: 0.25, gain: 0.5, freq: 400, q: 0.6, type: 'lowpass' });
          } else if (e.what === 'maul') {
            this.burst({ dur: 0.25, gain: 0.6, freq: 700, q: 0.8, type: 'lowpass' });
            this.tone({ freq: 110, to: 50, dur: 0.5, gain: 0.45, type: 'sawtooth', delay: 0.05 });
          } else if (e.what === 'hit') {
            this.tone({ freq: 240, to: 150, dur: 0.2, gain: 0.2, type: 'sawtooth' }); // a pained snarl
          }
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
        case 'respawn':
          this.tone({ freq: 330, to: 660, dur: 0.2, gain: 0.1, type: 'sine' });
          break;
        case 'matchWon':
          if (e.timeUp) this.tone({ freq: 880, dur: 0.5, gain: 0.2, type: 'square' });
          break;
        case 'roundWon':
          this.tone({ freq: 523, dur: 0.2, gain: 0.15, type: 'triangle', delay: 0.3 });
          this.tone({ freq: 784, dur: 0.35, gain: 0.15, type: 'triangle', delay: 0.45 });
          break;
        default:
          break;
      }
    }
  }
}
