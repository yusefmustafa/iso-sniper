/**
 * Music and sound effects volume, saved per device (this browser's localStorage), apart from the other settings so
 * the dev and production builds share them and a settings version bump never resets anyone's volume.
 */
export interface AudioPrefs {
  music: number; // 0..1
  musicMuted: boolean;
  sfx: number; // 0..1
  sfxMuted: boolean;
}

const KEY = 'snipefight:audio:v1';
export const AUDIO_DEFAULTS: AudioPrefs = { music: 0.6, musicMuted: false, sfx: 1, sfxMuted: false };

const clamp01 = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(1, Math.max(0, v)) : d);

function load(): AudioPrefs {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<AudioPrefs> | null;
    if (s) {
      return {
        music: clamp01(s.music, AUDIO_DEFAULTS.music), musicMuted: s.musicMuted === true,
        sfx: clamp01(s.sfx, AUDIO_DEFAULTS.sfx), sfxMuted: s.sfxMuted === true,
      };
    }
  } catch { /* storage unavailable: defaults */ }
  return { ...AUDIO_DEFAULTS };
}

export const audioPrefs: AudioPrefs = load();
const listeners = new Set<() => void>();
let saving = true;

/** A bot tab shares the player's storage: it never writes their volume. */
export function readOnlyAudioPrefs() { saving = false; }

export function setAudioPrefs(p: Partial<AudioPrefs>) {
  Object.assign(audioPrefs, p);
  audioPrefs.music = clamp01(audioPrefs.music, AUDIO_DEFAULTS.music);
  audioPrefs.sfx = clamp01(audioPrefs.sfx, AUDIO_DEFAULTS.sfx);
  if (saving) try { localStorage.setItem(KEY, JSON.stringify(audioPrefs)); } catch { /* still applies this session */ }
  for (const f of listeners) f();
}

export function onAudioPrefs(f: () => void) { listeners.add(f); }

/** Output gains. Squared, so the slider feels even to the ear (half way sounds about half as loud). */
export const musicGain = () => (audioPrefs.musicMuted ? 0 : audioPrefs.music ** 2);
export const sfxGain = () => (audioPrefs.sfxMuted ? 0 : audioPrefs.sfx ** 2);
