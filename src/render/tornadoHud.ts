import type { GameState } from '../sim/types';
import { tornadoAt } from '../sim/tornado';

/**
 * The Old West tornado's warning on screen: the boss banner's look, sliding in from the left as the
 * sky darkens and the path lights up red, out again as it touches down. Look only: from state.tornado.
 */
export const TORNADO_TITLE = 'Tornado!';
export const TORNADO_SUB = 'Get off the red path. It splits the town in two.';

export class TornadoHud {
  private banner: HTMLDivElement;
  private shownFor = -1;

  constructor(parent: HTMLElement) {
    this.banner = document.createElement('div');
    this.banner.className = 'boss-banner tornado-banner';
    this.banner.innerHTML = `<div class="bb-title"><span class="bb-new">${TORNADO_TITLE}</span></div><div class="bb-sub">${TORNADO_SUB}</div>`;
    parent.append(this.banner);
  }

  update(state: GameState | null, inMatch: boolean) {
    const t = inMatch && state?.tornado ? tornadoAt(state) : null;
    const warn = !!t && t.phase === 'warn';
    if (warn && this.shownFor !== state!.tornado!.at) {
      this.shownFor = state!.tornado!.at;
      this.banner.classList.remove('in'); void this.banner.offsetWidth;
    }
    this.banner.classList.toggle('in', warn);
  }
}
