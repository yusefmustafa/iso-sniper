import type { GameState } from '../sim/types';

/**
 * The Experiment's boss fight on screen (yusef 2026-12-05):
 *   - When its tank cracks, a banner slides in from the left: "New Objective: Kill the Experiment",
 *     "Settle your differences later. Work together to kill the Experiment." It stays a few seconds
 *     and slides back out.
 *   - Once it's out, its health bar runs along the top of the screen under the score (a white chip
 *     trails the red down after each hit). It drains and fades when it dies.
 * Look only: everything comes from state.beast.
 */
const BANNER_MS = 5200;
export const BOSS_TITLE = 'New Objective:';
export const BOSS_GOAL = 'Kill the Experiment';
export const BOSS_SUB = 'Settle your differences later. Work together to kill the Experiment.';

export class BossHud {
  private banner: HTMLDivElement;
  private bar: HTMLDivElement;
  private fill: HTMLDivElement;
  private chip: HTMLDivElement;
  private shownFor = -1; // the beast object the banner was shown for (a new game makes a new one)
  private bannerUntil = 0;
  private shownU = 1;
  private chipU = 1;
  private hitT = 0;
  private lastHp = -1;
  private last = 0;

  constructor(parent: HTMLElement) {
    this.banner = document.createElement('div');
    this.banner.className = 'boss-banner';
    this.banner.innerHTML = `<div class="bb-title"><span class="bb-new">${BOSS_TITLE}</span> <span class="bb-goal">${BOSS_GOAL}</span></div><div class="bb-sub">${BOSS_SUB}</div>`;
    this.bar = document.createElement('div');
    this.bar.className = 'boss-bar';
    this.bar.innerHTML = '<div class="bbar-name">THE EXPERIMENT</div><div class="bbar-track"><div class="bbar-chip"></div><div class="bbar-fill"></div><div class="bbar-notches"></div></div>';
    this.chip = this.bar.querySelector('.bbar-chip')!;
    this.fill = this.bar.querySelector('.bbar-fill')!;
    parent.append(this.banner, this.bar);
  }

  /** Show the banner now (dev / screenshots). */
  showBanner(now = performance.now()) {
    this.bannerUntil = now + BANNER_MS;
    this.banner.classList.remove('in'); void this.banner.offsetWidth; this.banner.classList.add('in');
  }

  update(state: GameState | null, inMatch: boolean) {
    const now = performance.now();
    const dt = Math.min(0.1, this.last ? (now - this.last) / 1000 : 0);
    this.last = now;
    const b = inMatch ? state?.beast : undefined;
    const phase = b?.phase ?? 0;
    // The banner: once per game, as the glass cracks (or on joining a fight already on).
    const key = b ? (state!.round * 1000 + (state!.series?.game ?? 0)) : -1;
    if (!b || phase === 0) this.shownFor = -1;
    else if ((phase === 1 || phase === 2) && this.shownFor !== key) { this.shownFor = key; this.showBanner(now); }
    if (now > this.bannerUntil || !inMatch) this.banner.classList.remove('in');

    // The health bar.
    const out = !!b && phase >= 2 && b.hpMax > 0;
    const want = out ? b!.hp / b!.hpMax : 1;
    if (out && b!.hp < this.lastHp) this.hitT = 0.08;
    this.lastHp = out ? b!.hp : -1;
    this.hitT = Math.max(0, this.hitT - dt);
    this.shownU += (want - this.shownU) * Math.min(1, dt * 18);
    this.chipU = this.chipU > this.shownU ? Math.max(this.shownU, this.chipU - dt * 0.5) : this.shownU;
    if (!out) { this.shownU = this.chipU = 1; }
    this.bar.classList.toggle('on', out && phase === 2);
    this.bar.classList.toggle('dead', out && phase === 3);
    this.bar.classList.toggle('low', out && want < 0.3);
    this.bar.classList.toggle('hit', this.hitT > 0);
    this.fill.style.width = `${(Math.max(0, this.shownU) * 100).toFixed(2)}%`;
    this.chip.style.width = `${(Math.max(0, this.chipU) * 100).toFixed(2)}%`;
  }
}
