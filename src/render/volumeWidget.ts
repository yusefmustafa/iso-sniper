import { audioPrefs, onAudioPrefs, setAudioPrefs, AUDIO_DEFAULTS } from '../audioPrefs';

/** Who made the music, shown with the volume control and in Settings (CC0 needs no credit, but they deserve one). */
export const MUSIC_CREDIT = 'Music: "Families" and "Breath" by HoliznaCC0 (CC0)';

const ICON_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

/** A small music volume control in the bottom-left corner of the menus: a mute button and a slider. */
export class VolumeWidget {
  private el: HTMLDivElement;
  private mute: HTMLButtonElement;
  private slider: HTMLInputElement;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'vol-widget';
    this.el.title = MUSIC_CREDIT;
    this.el.innerHTML = '<button class="vol-mute" type="button"></button><input type="range" min="0" max="100" step="5" aria-label="Music volume">';
    this.mute = this.el.querySelector('button')!;
    this.slider = this.el.querySelector('input')!;
    this.mute.addEventListener('click', () => {
      // At 0 the button reads "Unmute": bring the slider back up too, or the click would change nothing you can hear.
      if (audioPrefs.musicMuted || audioPrefs.music === 0) setAudioPrefs({ musicMuted: false, music: audioPrefs.music === 0 ? AUDIO_DEFAULTS.music : audioPrefs.music });
      else setAudioPrefs({ musicMuted: true });
    });
    // Moving the slider turns the music back on (and dragging it to 0 is as good as muting).
    this.slider.addEventListener('input', () => setAudioPrefs({ music: Number(this.slider.value) / 100, musicMuted: false }));
    // Keys pressed on the control shouldn't reach the game (arrow keys nudge the slider).
    this.el.addEventListener('keydown', (e) => e.stopPropagation());
    onAudioPrefs(() => this.render());
    parent.append(this.el);
    this.render();
  }

  set visible(on: boolean) { this.el.classList.toggle('on', on); }

  private render() {
    const off = audioPrefs.musicMuted || audioPrefs.music === 0;
    this.mute.innerHTML = off ? ICON_OFF : ICON_ON;
    this.mute.setAttribute('aria-label', off ? 'Unmute music' : 'Mute music');
    this.mute.setAttribute('aria-pressed', String(audioPrefs.musicMuted));
    this.el.classList.toggle('muted', audioPrefs.musicMuted);
    if (document.activeElement !== this.slider) this.slider.value = String(Math.round(audioPrefs.music * 100));
  }
}
