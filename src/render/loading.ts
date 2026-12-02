import { logoSvg } from './logo';
import { mapThumb } from './hud';

/**
 * The loading screen between the menu and a match (yusef 2026-12-02: "going from practice -> game is laggy.
 * add a loading state"). It covers the screen while the renderer builds the map and the players and compiles
 * their shaders (GameRenderer.prepareSteps), one piece per frame so the bar moves, then fades out on the
 * first frames the match has drawn underneath it.
 */
export class LoadingScreen {
  private readonly root = document.createElement('div');
  private readonly bar: HTMLElement;
  private readonly thumb: HTMLImageElement;
  private readonly back: HTMLElement;
  private readonly title: HTMLElement;
  private readonly sub: HTMLElement;
  private hideTimer = 0;

  constructor(parent: HTMLElement) {
    this.root.className = 'loading-screen';
    this.root.setAttribute('aria-live', 'polite');
    this.root.innerHTML = `
      <div class="ld-back"></div>
      <div class="ld-card">
        <div class="ld-logo">${logoSvg()}</div>
        <img class="ld-thumb" alt="">
        <div class="ld-title"></div>
        <div class="ld-sub"></div>
        <div class="ld-track"><i></i></div>
        <div class="ld-label">LOADING</div>
      </div>`;
    this.back = this.root.querySelector('.ld-back')!;
    this.thumb = this.root.querySelector('.ld-thumb')!;
    this.title = this.root.querySelector('.ld-title')!;
    this.sub = this.root.querySelector('.ld-sub')!;
    this.bar = this.root.querySelector('.ld-track i')!;
    this.thumb.addEventListener('error', () => { this.thumb.style.visibility = 'hidden'; });
    parent.append(this.root);
  }

  get visible() { return this.root.classList.contains('on'); }

  /** Cover the screen at once (no fade in: the menu is gone the moment you click). */
  show(map: string | undefined, title: string, sub: string) {
    clearTimeout(this.hideTimer);
    const thumb = map ? mapThumb(map === 'yard' ? 'range' : map) : '';
    this.thumb.style.visibility = thumb ? '' : 'hidden';
    if (thumb) this.thumb.src = thumb;
    this.back.style.backgroundImage = thumb ? `url(${thumb})` : '';
    this.title.textContent = title;
    this.sub.textContent = sub;
    this.progress(0);
    this.root.classList.remove('out');
    this.root.classList.add('on');
  }

  /** 0 to 1. */
  progress(f: number) { this.bar.style.transform = `scaleX(${Math.max(0, Math.min(1, f))})`; }

  /** Fade away over the match's first frames. */
  hide() {
    if (!this.visible) return;
    this.progress(1);
    this.root.classList.add('out');
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => this.root.classList.remove('on', 'out'), 320);
  }

  /** Gone now (back to the menu mid-load). */
  cancel() { clearTimeout(this.hideTimer); this.root.classList.remove('on', 'out'); }
}
