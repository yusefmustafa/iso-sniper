import { escapeHtml } from '../net/names';
import { DEFAULT_CAM, type CamTune } from './camTune';
import { DEV_TOOLS } from '../devTools';
import { mapThumb } from './hud';

/** 'patrol' is the tutorial's: back and forth along a fixed line, whatever you do (not in the panel's cycle). */
export type DummyMode = 'still' | 'strafe' | 'shoot' | 'both' | 'patrol';
export const DUMMY_MODES: DummyMode[] = ['still', 'strafe', 'shoot', 'both'];
const MODE_LABEL: Record<DummyMode, string> = { still: 'Stands still', strafe: 'Strafes', shoot: 'Shoots you', both: 'Strafes + shoots', patrol: 'Patrols' };
export const SPEEDS = [1, 0.5, 0.25];

export interface SandboxView {
  targets: { label: string; color: number; bot: boolean; mode: DummyMode; down: boolean }[];
  map: string; // the map's name
  mapId: string;
  full: boolean;
  youTakeDamage: boolean;
  targetsTakeDamage: boolean;
  botsFight: 'you' | 'all';
  dummyHp: number;
  botLevel: 'easy' | 'normal' | 'hard';
  speed: number;
  stats: { shots: number; hits: number; charged: number; longest: number };
  free: boolean; // the mouse is free, so the panel can be clicked
  collapsed: boolean;
  cam?: CamTune; // the camera test sliders (dev builds only)
  /** Dev build: the full panel (damage, bot targets, speed, reset, stats). Production shows targets and bot skill only. */
  dev: boolean;
}

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/**
 * The practice sandbox panel on the left edge. Every button has a key, so it
 * works mid-fight with the mouse captured; Tab frees the mouse to click it.
 */
export class SandboxPanel {
  private el: HTMLElement;
  private body: HTMLElement;
  private camEl: HTMLElement;
  private key = '';

  constructor(parent: HTMLElement, private on: (action: string) => void, private onCam?: (t: Partial<CamTune>) => void) {
    this.el = document.createElement('div');
    this.el.className = 'sandbox';
    this.el.hidden = true;
    this.body = document.createElement('div');
    this.camEl = DEV_TOOLS ? this.buildCamera() : document.createElement('div'); // the camera test is a dev tool
    this.camEl.hidden = true;
    this.el.append(this.body, this.camEl);
    parent.append(this.el);
    // One listener for every button, so re-rendering never loses a click.
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-a]');
      if (b && !b.disabled) this.on(b.dataset.a!);
    });
    // The panel's own clicks must not reach the game (no shot, no mouse capture).
    this.el.addEventListener('mousedown', (e) => e.stopPropagation());
  }

  /**
   * Camera test (practice only): built once and never re-rendered, so a slider keeps working
   * while you drag it. See render/camTune.ts.
   */
  private buildCamera(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'cam-tune';
    el.innerHTML = `
      <h4>Camera test <span class="hint">practice only</span></h4>
      <label class="slider"><span>Tilt</span><input type="range" data-c="pitch" min="30" max="85" step="1"><output data-o="pitch"></output></label>
      <div class="presets">${[35, 45, 55, 65].map((d) => `<button data-p="${d}">${d}°${d === DEFAULT_CAM.pitch ? ' live' : ''}</button>`).join('')}</div>
      <label class="slider"><span>Turn</span><input type="range" data-c="yaw" min="-180" max="180" step="5"><output data-o="yaw"></output></label>
      <button class="row" data-c="hitboxes"><span>Show real hitboxes</span><i class="pill"></i></button>
      <div class="row seg-row"><span>Mouse aims at</span><div class="seg"><button data-m="plane">Rifle height</button><button data-m="body">Snap to body (test)</button></div></div>
      <button class="row" data-c="reset"><span>Back to the live camera</span></button>`;
    el.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.dataset.c === 'pitch' || t.dataset.c === 'yaw') this.onCam?.({ [t.dataset.c]: Number(t.value) });
    });
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!b) return;
      if (b.dataset.p) this.onCam?.({ pitch: Number(b.dataset.p) });
      else if (b.dataset.m) this.onCam?.({ mouseAim: b.dataset.m as CamTune['mouseAim'] });
      else if (b.dataset.c === 'hitboxes') this.onCam?.({ hitboxes: !this.cam.hitboxes });
      else if (b.dataset.c === 'reset') this.onCam?.({ ...DEFAULT_CAM });
    });
    return el;
  }

  private cam: CamTune = { ...DEFAULT_CAM };
  /** Show the camera test's current values (sliders being dragged are left alone). */
  private showCamera(t: CamTune) {
    this.cam = { ...t };
    for (const k of ['pitch', 'yaw'] as const) {
      const input = this.camEl.querySelector<HTMLInputElement>(`input[data-c="${k}"]`)!;
      if (document.activeElement !== input || input.value !== String(t[k])) input.value = String(t[k]);
      this.camEl.querySelector(`output[data-o="${k}"]`)!.textContent = k === 'pitch' ? `${t.pitch}°${t.pitch === DEFAULT_CAM.pitch ? ' (live)' : ''}` : `${t.yaw > 0 ? '+' : ''}${t.yaw}°`;
    }
    this.camEl.querySelectorAll<HTMLButtonElement>('button[data-p]').forEach((b) => b.classList.toggle('on', Number(b.dataset.p) === t.pitch));
    this.camEl.querySelectorAll<HTMLButtonElement>('button[data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === t.mouseAim));
    const pill = this.camEl.querySelector('button[data-c="hitboxes"] .pill')!;
    pill.classList.toggle('on', t.hitboxes); pill.textContent = t.hitboxes ? 'ON' : 'OFF';
  }

  set(view: SandboxView | null) {
    this.el.hidden = !view;
    if (!view) { this.key = ''; return; }
    this.camEl.hidden = view.collapsed || !view.cam;
    if (view.cam) this.showCamera(view.cam);
    const key = JSON.stringify({ ...view, cam: undefined });
    if (key === this.key) return;
    this.key = key;
    this.el.classList.toggle('free', view.free);
    this.el.classList.toggle('collapsed', view.collapsed);
    if (view.collapsed) {
      this.body.innerHTML = `<button class="head" data-a="collapse"><b>FIRING RANGE</b><kbd>H</kbd></button>`;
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
    this.body.innerHTML = `
      <button class="head" data-a="collapse"><b>FIRING RANGE</b><span class="hint">${view.free ? 'Click the game' : `${k('Tab')} to click`}</span>${k('H')}</button>
      <button class="row map-row" data-a="map:open" aria-haspopup="dialog" title="Choose the map"><span>Map</span><span class="map-pick"><img src="${mapThumb(view.mapId)}" alt="" draggable="false" onerror="this.style.visibility='hidden'" /><b>${escapeHtml(view.map)}</b><i aria-hidden="true">▾</i></span></button>
      <div class="grid2">
        <button class="big" data-a="dummy" ${view.full ? 'disabled' : ''}>+ Dummy ${k('1')}</button>
        <button class="big" data-a="bot" ${view.full ? 'disabled' : ''}>+ Bot ${k('2')}</button>
      </div>
      <p class="sub">${view.full ? 'Full: 3 targets at most.' : 'Spawns where you aim.'}</p>
      <div class="targets">${targets}</div>
      ${view.targets.length ? `<div class="grid2"><button data-a="removeLast">Remove last ${k('3')}</button><button data-a="clear">Clear all</button></div>` : ''}
      ${seg('dummyHp', 'Dummy health', [['1', '1 shot'], ['2', '2'], ['3', '3']], String(view.dummyHp))}
      ${view.dev ? '' : `<h4>Bots</h4>${seg('level', 'Difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], view.botLevel)}`}
      ${view.dev ? `<h4>Damage</h4>
      ${toggle('youDmg', 'You take damage', view.youTakeDamage, '4')}
      ${toggle('targetDmg', 'Targets take damage', view.targetsTakeDamage, '5')}
      <button class="row" data-a="killMe"><span>Kill me</span>${k('9')}</button>
      <h4>Bots</h4>
      ${seg('level', 'Difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']], view.botLevel)}
      ${seg('fight', 'Shoot at', [['you', 'Only you'], ['all', 'Everyone']], view.botsFight)}
      <h4>World</h4>
      <button class="row" data-a="speed"><span>Game speed</span><i class="pill ${view.speed < 1 ? 'on' : ''}">${Math.round(view.speed * 100)}%</i>${k('6')}</button>
      <button class="row" data-a="reset"><span>Reset everyone + stats</span>${k('0')}</button>
      <div class="stats"><span><b>${acc}</b>accuracy</span><span><b>${s.hits}/${s.shots}</b>hits</span><span><b>${s.charged}</b>railgun hits</span><span><b>${s.hits ? `${s.longest.toFixed(1)}m` : '–'}</b>longest</span></div>` : ''}`;
  }
}
