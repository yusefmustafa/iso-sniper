// What the logo intro (logoIntro.ts) needs from the sound: main.ts wires it to the Sfx and Music, so the intro
// module stays free of them (and a bot tab, with no sound, leaves it unset).
import type { IntroCue } from './audio';

export interface IntroAudio {
  /** Asks the browser whether sound can play without a click; resolves true if so (then the menu music is unlocked too). */
  ready(): Promise<boolean>;
  /** The intro is about to play: get the menu music loading so it can come in the moment the intro ends. */
  starting(): void;
  /** Play one beat of the intro's sound `delay` seconds from now. */
  cue(name: IntroCue, delay: number): void;
  /** The intro was skipped: fade out its beats still ringing (or scheduled a moment ahead). */
  stop(): void;
}

let hooks: IntroAudio | null = null;
export function setIntroAudio(h: IntroAudio) { hooks = h; }
export function introAudio() { return hooks; }
