/**
 * Sound for the iPhone app's screen recordings (tools/mobile-ci/ios-record.sh). The simulator's video
 * recorder has no sound, so with `?recaudio` (only inside the native app, where nobody types a URL) every
 * live AudioContext's output is also copied, as 16-bit PCM, into the console:
 *   SNIPEFIGHT_REC start id=1 rate=24000 ch=2 wall=<Date.now() ms> at=<ctx.currentTime s>
 *   SNIPEFIGHT_REC a id=1 t=<ctx time of the chunk's first sample, s> w=<Date.now() ms> <base64 little-endian int16 frames>
 * The recording script puts the chunks on the video's clock (wall time; the simulator's audio clock drifts and
 * stops while suspended, so each chunk carries both) and mixes them into its sound track.
 * Must load before any AudioContext exists: imported first thing in main.ts.
 */
import { isNativeApp } from './native';

const RATE_DIV = 2; // 48 kHz -> 24 kHz: plenty for a phone-speaker check, half the console traffic

export function installRecordingTap() {
  if (!isNativeApp() || !new URLSearchParams(location.search).has('recaudio')) return;
  const taps = new WeakMap<BaseAudioContext, AudioNode>();
  let next = 1;
  const proto = AudioNode.prototype as unknown as { connect: (...a: unknown[]) => unknown };
  const connect = proto.connect;
  const tapFor = (ctx: AudioContext): AudioNode => {
    let tap = taps.get(ctx);
    if (tap) return tap;
    const id = next++;
    const proc = ctx.createScriptProcessor(4096, 2, 2);
    const silent = ctx.createGain();
    silent.gain.value = 0;
    taps.set(ctx, proc);
    tap = proc;
    connect.call(proc, silent);
    connect.call(silent, ctx.destination);
    console.log(`SNIPEFIGHT_REC start id=${id} rate=${ctx.sampleRate / RATE_DIV} ch=2 wall=${Date.now()} at=${ctx.currentTime}`);
    proc.onaudioprocess = (e) => {
      const l = e.inputBuffer.getChannelData(0), r = e.inputBuffer.getChannelData(1);
      const n = Math.floor(l.length / RATE_DIV);
      const pcm = new Int16Array(n * 2);
      let loud = 0;
      for (let i = 0; i < n; i++) {
        const a = l[i * RATE_DIV], b = r[i * RATE_DIV];
        loud = Math.max(loud, Math.abs(a), Math.abs(b));
        pcm[i * 2] = Math.max(-1, Math.min(1, a)) * 32767;
        pcm[i * 2 + 1] = Math.max(-1, Math.min(1, b)) * 32767;
      }
      if (loud < 1e-4) return; // silence costs nothing (the gap stays silent)
      const bytes = new Uint8Array(pcm.buffer);
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      console.log(`SNIPEFIGHT_REC a id=${id} t=${e.playbackTime.toFixed(4)} w=${Date.now()} ${btoa(s)}`);
    };
    return tap;
  };
  proto.connect = function (this: AudioNode, dest: unknown, ...rest: unknown[]) {
    const out = connect.call(this, dest, ...rest);
    if (dest instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      const tap = tapFor(this.context);
      if (this !== tap) connect.call(this, tap);
    }
    return out;
  };
}

installRecordingTap();
