import { escapeHtml } from '../net/names';

export type DummyMode = 'still' | 'strafe' | 'shoot' | 'both';
export const DUMMY_MODES: DummyMode[] = ['still', 'strafe', 'shoot', 'both'];
const MODE_LABEL: Record<DummyMode, string> = { still: 'Stands still', strafe: 'Strafes', shoot: 'Shoots you', both: 'Strafes + shoots' };
export const SPEEDS = [1, 0.5, 0.25];

export interface SandboxView {
  targets: { label: string; color: number; bot: boolean; mode: DummyMode; down: boolean }[];
  full: boolean;
  youTakeDamage: boolean;
  targetsTakeDamage: boolean;
  botsFight: 'you' | 'all';
  botLevel: 'easy' | 'normal' | 'hard';
  speed: number;
  stats: { shots: number; hits: number; charged: number; longest: number };
  free: boolean; // the mouse is free, so the panel can be clicked
  collapsed: boolean;
}

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/**
 * The practice sandbox panel on the left edge. Every button has a key, so it
 * works mid-fight with the mouse captured; Tab frees the mouse to click it.
 */
export class SandboxPanel {
  private el: HTMLElement;
  private key = '';

  constructor(parent: HTMLElement, private on: (action: string) => void) {
    this.el = document.createElement('div');
    this.el.className = 'sandbox';
    this.el.hidden = true;
    parent.append(this.el);
    // One listener for every button, so re-rendering never loses a click.
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-a]');
      if (b && !b.disabled) this.on(b.dataset.a!);
    });
    // The panel's own clicks must not reach the game (no shot, no mouse capture).
    this.el.addEventListener('mousedown', (e) => e.stopPropagation());
  }

  set(view: SandboxView | null) {
    this.el.hidden = !view;
    if (!view) { this.key = ''; return; }
    const key = JSON.stringify(view);
    if (key === this.key) return;
    this.key = key;
    this.el.classList.toggle('free', view.free);
    this.el.classList.toggle('collapsed', view.collapsed);
    if (view.collapsed) {
      this.el.innerHTML = `<button class="head" data-a="collapse"><b>SANDBOX</b><kbd>H</kbd></button>`;
      return;
    }
    const k = (key: string) => `<kbd>${key}</kbd>`;
    const toggle = (a: string, label: string, on: boolean, keyName: string) =>
      `<button class="row" data-a="${a}"><span>${label}</span><i class="pill ${on ? 'on' : ''}">${on ? 'ON' : 'OFF'}</i>${k(keyName)}</button>`;
    const seg = (a: string, label: string, opts: [string, string][], cur: string) =>
      `<div class="row seg-row"><span>${label}</span><div class="seg">${opts.map(([v, l]) =>
        `<button data-a="${a}:${v}" class="${v === cur ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
    const s = view.stats;
    const acc = s.shots ? `${Math.round((100 * s.hits) / s.shots)}%` : '–';
    const targets = view.targets.length
      ? view.targets.map((t, i) => `<div class="target${t.down ? ' down' : ''}" style="--c:${hex(t.color)}">
          <b>${escapeHtml(t.label)}</b>
          ${t.bot ? `<em>${view.botLevel}</em>` : `<button class="mode" data-a="mode:${i + 1}" title="Change what this dummy does">${MODE_LABEL[t.mode]}</button>`}
          <button class="x" data-a="remove:${i + 1}" title="Remove" aria-label="Remove ${escapeHtml(t.label)}">✕</button></div>`).join('')
      : '<p class="empty">Nothing to shoot. Spawn a dummy or a bot.</p>';
    this.el.innerHTML = `
      <button class="head" data-a="collapse"><b>SANDBOX</b><span class="hint">${view.free ? 'Click the game' : `${k('Tab')} to click`}</span>${k('H')}</button>
      <div class="grid2">
        <button class="big" data-a="dummy" ${view.full ? 'disabled' : ''}>+ Dummy ${k('1')}</button>
        <button class="big" data-a="bot" ${view.full ? 'disabled' : ''}>+ Bot ${k('2')}</button>
      </div>
      <p class="sub">${view.full ? 'Full: 3 targets at most.' : 'Spawns where you aim.'}</p>
      <div class="targets">${targets}</div>
      ${view.targets.length ? `<div class="grid2"><button data-a="removeLast">Remove last ${k('3')}</button><button data-a="clear">Clear all</button></div>` : ''}
      <h4>Damage</h4>
      ${toggle('youDmg', 'You take damage', view.youTakeDamage, '4')}
      ${toggle('targetDmg', 'Targets take damage', view.targetsTakeDamage, '5')}
      <h4>Bots</h4>
      ${seg('level', 'Skill', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], view.botLevel)}
      ${seg('fight', 'Shoot at', [['you', 'Only you'], ['all', 'Everyone']], view.botsFight)}
      <h4>World</h4>
      <button class="row" data-a="speed"><span>Game speed</span><i class="pill ${view.speed < 1 ? 'on' : ''}">${Math.round(view.speed * 100)}%</i>${k('6')}</button>
      <button class="row" data-a="reset"><span>Reset everyone + stats</span>${k('0')}</button>
      <div class="stats"><span><b>${acc}</b>accuracy</span><span><b>${s.hits}/${s.shots}</b>hits</span><span><b>${s.charged}</b>rail gun hits</span><span><b>${s.hits ? `${s.longest.toFixed(1)}m` : '–'}</b>longest</span></div>`;
  }
}
