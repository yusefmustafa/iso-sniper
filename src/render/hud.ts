import { config } from '../config';
import { BossHud } from './bossHud';
import { bossFight } from '../sim/beast';
import { settings, SCORE_LOOKS } from '../settings';
import type { LobbySlot } from '../net/lobby';
import { MAPS } from '../sim/arena';
import { HP_CHOICES, MAP_IDS, MAX_PLAYERS, MINUTES_MAX, MINUTES_MIN, MINUTES_STEP, minutesText, POWERUP_KINDS, powerupsOn, seriesWins, WINS_CHOICES, type SeriesState, type GameState, type MatchRules, type PlayerState, type PowerupKind } from '../sim/types';
import { iconUrl, POWERUP_COLORS, POWERUP_NAMES, powerupTagline, powerupUses } from './powerIcons';
import { playerStartHp, REVEAL_TIME, voters } from '../sim/sim';
import { landTime, litAt } from './mapVote';
import { HOT_TAG_COLORS, hotTier } from '../sim/hot';
import { StreakHud } from './streakHud';
import { KillBanner } from './killBanner';
import { cleanName, escapeHtml, nameError, NAME_MAX } from '../net/names';
import { PLAYER_COLORS } from './scene';
import { PALETTE, swatchHex } from '../colors';
import { isUnlocked, killsFor, markUnlocksSeen, totalKills, unseenSkins } from '../unlocks';

const LOCK_SVG = '<svg class="lock" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h1zm2 0h6V7a3 3 0 0 0-6 0v3z"/></svg>';
import { GUNS, LAUNCH_SKINS, SKINS, skinName } from '../skins';
import { isDesktopApp } from '../native';
import { logoSvg } from './logo';
import { playLogoIntro } from './logoIntro';
import { sideOf, sides, sideTotal, TEAM_COLOR, TEAM_NAMES, TEAM_PICKS, teamsOn } from '../sim/teams';

/** A team's color as CSS. */
const teamHex = (t: number) => hex(PALETTE[TEAM_COLOR[t] ?? 0].hex);
/** "RED TEAM" */
const teamLabel = (t: number) => `${(TEAM_NAMES[t] ?? 'Team').toUpperCase()} TEAM`;

/**
 * The logo intro (render/logoIntro.ts) plays once per page load (a refresh plays it again), never when coming back to
 * the menu from other screens. Then the static SVG logo shows.
 */
let logoIntroPlayed = (() => {
  if (settings.reduceMotion === 'on') return true; // Settings > Accessibility
  try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
})();
const logoHtml = (intro: boolean) => `<span class="sf-logo-wrap${intro ? ' playing' : ''}">${logoSvg(false)}</span>`;
let introPlaying = false;
/** True while the one-time logo intro plays. */
export const logoIntroBusy = () => introPlaying;
/**
 * While the intro plays, the menu shows only the logo, centred in the menu box (.intro-hold on the lobby wrap; the rest
 * keeps its layout but is hidden). When it ends the logo glides up to its place and the rest of the menu fades in.
 */
function centreIntroLogo(lobbyWrap: HTMLElement) {
  const h1 = lobbyWrap.querySelector<HTMLElement>('.join h1');
  if (!h1) return;
  // Measure the logo where it sits in the card (without the hold transform), then blow it up to fill the screen:
  // its centre on the screen's centre, 80% of the screen wide (the Ronin's run-in and exit go past the edges).
  const holding = lobbyWrap.classList.contains('intro-hold');
  lobbyWrap.classList.remove('intro-hold');
  const r = h1.getBoundingClientRect();
  if (holding) lobbyWrap.classList.add('intro-hold');
  if (!r.width) return;
  const k = Math.min(innerWidth * 0.8, 1800) / r.width;
  // Big screens zoom the menu card (style.css): a translate inside it is zoomed too, so divide it back out.
  const z = (h1 as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;
  const dx = (innerWidth / 2 - (r.left + r.width / 2)) / z, dy = (innerHeight / 2 - (r.top + r.height / 2)) / z;
  h1.style.setProperty('--intro-tf', `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${k.toFixed(3)})`);
}
function startLogoIntro(wrap: HTMLElement | null, lobbyWrap: HTMLElement) {
  if (!wrap) return;
  introPlaying = true;
  lobbyWrap.classList.add('intro-hold');
  centreIntroLogo(lobbyWrap);
  playLogoIntro(wrap, (skipped) => {
    introPlaying = false;
    wrap.querySelector('svg.sf-logo')!.outerHTML = logoSvg(false);
    wrap.classList.remove('playing');
    // Skipped: the menu is just there, no glide or fade-in (yusef 2026-12-05).
    if (skipped) { lobbyWrap.classList.remove('intro-hold'); return; }
    lobbyWrap.classList.add('intro-reveal');
    lobbyWrap.classList.remove('intro-hold');
    setTimeout(() => lobbyWrap.classList.remove('intro-reveal'), 1000);
  });
}
import { CODE_ENTRY_MAX, formatCode, parseCode, tidyCodeEntry } from '../net/roomCode';
import { CAREER_STATS, modeAllowed, UNLOCKS } from '../devTools';
import { isTouchDevice } from '../input/touch';
import type { BotLevel } from '../bot/brain';
import { LobbyStage } from './lobbyStage';
import { ballCss } from './eightball';
import { GROUP_NAMES, groupOf, eightPower, eightTeam } from '../sim/eightball';

type On = (id: string, value?: string) => void;
/** The Play vs bots setup's pick: how many bots, all at one level. */
export interface BotSetupPick { count: number; level: BotLevel }

export type LobbyView =
  | { kind: 'menu'; name: string; color: number; skin: string; message?: string; on: On }
  | { kind: 'invite'; name: string; color: number; skin: string; message?: string; on: On } // opened someone's link
  | { kind: 'connecting'; status: string; on: On }
  | {
      kind: 'room'; link: string | null; code: string | null; local: number | null; slots: (LobbySlot | null)[]; hostFound: boolean;
      isHost: boolean; canStart: boolean; nameTaken: boolean; name: string; copied: boolean; message?: string; on: On;
      rules: MatchRules; // the host's pick; only the host can open Customize
    };

/** A map's name for the rules card ('random' reads Random). */
export function mapName(id: string | undefined): string {
  if (id === 'random') return 'Random map';
  return MAPS[id ?? 'yard']?.name ?? 'Arena';
}

/** The map after a step through the list (Random comes after the last map). */
export function stepMap(id: string | undefined, by: number): string {
  const list = [...MAP_IDS, 'random'];
  const i = Math.max(0, list.indexOf(id ?? 'random'));
  return list[(i + by + list.length * 4) % list.length];
}

/**
 * The rules at a glance: the mode, whether it's every player for themselves, the settings as
 * labeled facts (Time limit, Map...), and a line on how it plays. yusef 2026-11-30: one run-on
 * line ("Blitz · 1 min · Yard") hid what the numbers meant and that it's a free-for-all.
 */
export function rulesSummary(r: MatchRules): { title: string; ffa: boolean; teams: number; facts: [string, string][]; detail: string } {
  const where = mapName(r.map);
  const time = minutesText(r.minutes);
  const teams = r.mode === 'blitz' || r.mode === 'hp' ? r.teams ?? 0 : 0;
  const teamNote = teams ? ' Teammates can\'t hurt each other.' : '';
  const wins = seriesWins(r);
  const power: [string, string][] = powerupsOn(r) ? [] : [['Power-ups', 'Off']];
  if (r.mode === 'blitz') {
    return {
      title: 'Blitz', ffa: !teams, teams, facts: [['Win', `first to ${wins} game${wins === 1 ? '' : 's'}`], ['Time limit', `${time} each`], ...power],
      detail: teams
        ? `One-shot, one kill. First team to win ${wins} game${wins === 1 ? '' : 's'} wins.`
        : `One-shot, one kill. First to win ${wins} game${wins === 1 ? '' : 's'} wins.`,
    };
  }
  if (r.mode === 'pool') return { title: 'Pool Brawl', ffa: true, teams: 0, facts: [['Time limit', time]], detail: 'Shoot balls into pockets: a point for each of yours that drops. One shot kills (a point), and they come back where they fell. Fast balls slam players, maybe into a pocket. Clear your balls, then sink the 8 to win.' };
  if (r.mode === 'eight') return { title: '8-Ball', ffa: false, teams: 0, facts: [], detail: 'Take turns. Your bullet is the cue: shoot the white ball, sink your group, then the 8. Hold Aim for the power meter.' };
  return { title: 'HP', ffa: !teams, teams, facts: [['Health', `${r.hp} HP`], ['Map', where], ...power], detail: teams
    ? `Last team standing wins the round. First team to ${config.roundsToWin} rounds wins.${teamNote}`
    : `Last one standing wins the round. First to ${config.roundsToWin} rounds wins.` };
}

/** m:ss for the Blitz clock, counting up the last partial second so 0:00 only shows when time is up. */
export const clockText = (ticks: number) => {
  const sec = Math.max(0, Math.ceil(ticks / config.tickRate));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

const CONTROLS: [string, string, string, string][] = [
  ['Move', 'WASD', 'Left stick', 'Left thumb'],
  ['Look', 'Mouse', 'Right stick', 'Drag SHOOT to switch targets; drag AIM to aim the laser'],
  ['Aim', 'Hold right click', 'Hold LT or LB', 'Hold AIM'],
  ['Shoot', 'Left click', 'RT or RB', 'Lift SHOOT or AIM (SHOOT tap: at the lock)'],
  ['Cancel shot', '', '', 'Drag SHOOT back to center, then lift'],
  ['Sprint', 'Hold Shift', 'Left stick to the edge, or click L3', 'Left thumb to the edge'],
  ['Roll', 'Space', 'A', 'ROLL'],
];

export type ControlScheme = 'kbm' | 'pad' | 'touch';

/** A few seconds of gameplay per control (public/controls/*.mp4), played when the row is hovered or tapped. */
const CLIPS: Record<string, string> = {
  Move: 'move', Look: 'look', Aim: 'aim', Shoot: 'shoot', Sprint: 'sprint', Roll: 'roll',
};
const clipUrl = (name: string) => `${import.meta.env.BASE_URL}controls/${name}.mp4`;

/** Controls for one scheme at a time, with tabs to switch. All tables are in the DOM; `data-scheme` picks one. */
const controlsHtml = () => {
  const table = (scheme: ControlScheme, col: 1 | 2 | 3) => `<table data-for="${scheme}">
    ${CONTROLS.filter((r) => r[col]).map((r) => {
      const clip = CLIPS[r[0]];
      return `<tr${clip ? ` data-clip="${clip}"` : ''}><td>${r[0]}${clip ? '<i class="play" aria-hidden="true"></i>' : ''}</td><td><kbd>${r[col]}</kbd></td></tr>`;
    }).join('')}</table>`;
  // The touch tab only on phones and tablets; a touch screen there gets it first.
  const touch = isTouchDevice();
  return `<div class="controls-head"><h2>Controls</h2><div class="tabs" role="tablist">
      ${touch ? '<button role="tab" data-scheme="touch">Touch</button>' : ''}<button role="tab" data-scheme="kbm">Mouse &amp; keyboard</button><button role="tab" data-scheme="pad">Controller</button></div></div>
    ${touch ? table('touch', 3) : ''}${table('kbm', 1)}${table('pad', 2)}
    <p class="tip clip-tip">${touch ? 'Tap' : 'Hover'} a control to see it in action.</p>
    <div class="clip" aria-hidden="true"><video muted loop playsinline preload="none"></video></div>`;
};

const SCHEME_KEY = 'snipefight:controls';


const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** Uses left of each power-up a player holds. */
const held = (p: PlayerState): Record<PowerupKind, number> => ({
  phase: p.phaseCharges, railshot: p.railshotShots, grenade: p.grenadeShots, ricochet: p.ricochetShots, tripwire: p.tripwireShots, shield: p.shield, fpsrail: p.fpsrailShots, rocket: p.rocketShots,
});
/** A row of pips: filled for uses left, hollow for used. */
const usePips = (left: number, max: number) => Array.from({ length: Math.max(max, left) }, (_, i) => `<i data-on="${i < left}"></i>`).join('');

/** The compact color button under your character; it opens the color panel. No label: just the color dot. */
const colorButton = (current: number, label?: string) => {
  const c = PALETTE[current] ?? PALETTE[0];
  return `<button class="color-btn${label ? '' : ' dot'}" data-id="colorpanel" style="--c:${hex(c.hex)};--s:${hex(swatchHex(current))}" aria-haspopup="dialog" title="Change your color" aria-label="Change your color (${c.name})">
    <i aria-hidden="true"></i>${label ? `<span>${label}</span><small aria-hidden="true">▾</small>` : ''}</button>`;
};

/** Front screen: one button for your whole look, your color's dot and your skin's name. It opens the Locker. */
const lookButton = (color: number, skin: string) => {
  const c = PALETTE[color] ?? PALETTE[0];
  const fresh = unseenSkins().length > 0; // a character unlocked since you last opened the Locker
  return `<button class="color-btn look" data-id="colorpanel" style="--c:${hex(c.hex)};--s:${hex(swatchHex(color))}" aria-haspopup="dialog" title="Change your look"
    aria-label="Change your look (${c.name}, ${escapeHtml(skinName(skin))})"><i aria-hidden="true"></i><span>${escapeHtml(skinName(skin))}</span><small aria-hidden="true">▾</small>${fresh ? '<b class="new-dot" title="New character unlocked"></b>' : ''}</button>`;
};
/**
 * Tiles front screen: a Skin field (yusef 2026-12-13: "an explicit Skin field"), its caption, your skin's name and a chevron; it opens the Locker. No color dot (yusef 2026-12-13: the
 * color shows on your character; only the Locker shows swatches).
 */
const costumeButton = (skin: string) => {
  const fresh = unseenSkins().length > 0;
  return `<button class="color-btn costume" data-id="colorpanel" aria-haspopup="dialog" title="Change your look" aria-label="Skin: ${escapeHtml(skinName(skin))}. Change it"><small class="cap">Skin</small><span class="val">${escapeHtml(skinName(skin))}</span>${pxIcon('chev', 'px chev')}${fresh ? '<b class="new-dot" title="New character unlocked"></b>' : ''}</button>`;
};
/** A Locker card's picture: the skin in your color (public/skins, made by tools/skin-thumbs.cjs). */
const skinSrc = (id: string, color: number) => `skins/${id}-${PALETTE[color] ? color : 0}.webp`;

/** A round badge with the first letter of the name (profile photos were removed, yusef 2026-12-13). */
const avatar = (name: string, cls = '') => `<span class="avatar empty ${cls}">${escapeHtml([...name.trim()][0]?.toUpperCase() ?? '?')}</span>`;

/**
 * Small pixel icons for the front screen's tiles and links (menu redesign "Tiles", yusef 2026-12-13), drawn square to
 * sit with Jersey 10. Each is a bitmap: '#' = a filled pixel.
 */
const PX_ICONS: Record<string, string[]> = {
  gear: ['....###....', '.#..###..#.', '..#######..', '..##...##..', '####...####', '####...####', '####...####', '..##...##..', '..#######..', '.#..###..#.', '....###....'],
  pad: ['.###########.', '##.######.###', '#...####.#.##', '##.######.###', '#############', '####.....####', '.##.......##.'],
  help: ['.#####.', '##...##', '.....##', '....##.', '...##..', '...##..', '.......', '...##..'],
  bot: ['....#....', '....#....', '#########', '#.......#', '#.##.##.#', '#.......#', '#..###..#', '#########'],
  edit: ['.....##', '....###', '...###.', '..###..', '.###...', '##.....', '###....'],
  stats: ['......##', '......##', '...##.##', '...##.##', '##.##.##', '##.##.##', '##.##.##', '##.##.##'],
  chev: ['##...', '.##..', '..##.', '...##', '..##.', '.##..', '##...'],
  back: ['...##', '..##.', '.##..', '##...', '.##..', '..##.', '...##'],
  quit: ['#####...', '#.......', '#....#..', '#.######', '#....#..', '#.......', '#####...'],
};
const pxIcon = (name: string, cls = 'px') => {
  const g = PX_ICONS[name];
  let rects = '';
  g.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') rects += `<rect x="${x}" y="${y}" width="1.02" height="1.02"/>`; }));
  return `<svg class="${cls}" viewBox="0 0 ${g[0].length} ${g.length}" style="--w:${g[0].length};--h:${g.length}" aria-hidden="true" shape-rendering="crispEdges">${rects}</svg>`;
};

/** DOM overlay: score, banners, join screen, names and HP pips over heads. */
export class Hud {
  private root: HTMLElement;
  private score: HTMLElement;
  private banner: HTMLElement;
  private waitNote: HTMLElement; // "Waiting for <name>…" while a phone turns sideways
  private waitKey = '';
  private sub: HTMLElement;
  private join: HTMLElement;
  private tags: HTMLElement[] = []; // name + HP pips over each head
  private bannerUntil = 0;
  private net: HTMLElement;
  private pause: HTMLElement;
  private lobbyWrap: HTMLElement;
  private pauseKey: string | null = null; // null = nothing rendered yet (a note of '' is a real value)
  private results: HTMLElement;
  private resultsKey = '';
  /** The highlights / share / career panel (render/postMatch.ts), put on the final results card. */
  resultsExtra: { root: HTMLElement; attached(): void } | null = null;
  private lobbyKey = '';
  private scheme: ControlScheme = 'kbm';
  private schemePicked = false; // a tab click wins over following the last-used device
  private controlBoxes: HTMLElement[] = [];
  private feedEl: HTMLElement;
  /** Phones can hand the link to the share sheet; elsewhere it's copied. */
  private shareLabel = typeof navigator !== 'undefined' && 'share' in navigator && isTouchDevice() ? 'Share link' : 'Copy link';
  private codeOpen = false; // the front screen's "Join with code" box is open
  private rulesOpen = false; // the host opened Customize in the room
  private scoreKey = '';
  private fitKey = '';
  private heldEl: HTMLElement; // your power-ups, bottom center
  private heldCards = new Map<PowerupKind, { el: HTMLElement; key: string }>();
  private lastHeld: (Record<PowerupKind, number> | null)[] = []; // per player, to spot a pickup
  private streaks: StreakHud[] = [];
  /** "KILLED <name>" at the top for the killer (F2 'Kill banner'). */
  readonly kills: KillBanner;
  /** Where a player's body is drawn this frame (set by main from the renderer). */
  drawnAt?: (i: number) => { x: number; z: number } | null;
  private markers: { el: HTMLElement; x: number; z: number; victim: number; kill: boolean; born: number }[] = []; // hit/kill confirms at the target
  private killPops: HTMLElement[] = []; // "+1" per name tag on a Blitz kill
  private lastKills: number[] = []; // per player, to spot a kill (render only: read off the state)
  private pops: HTMLElement[] = []; // pickup pop-up per name tag (by reference: the tag holds the streak tag too) // per player: their hot streak tier over their head
  /** "This is you" after a respawn or a fresh start, a white ring that closes in on your feet. */
  private youRing!: HTMLElement;
  private youAlive = false;
  private youPhase: string | null = null;
  /** Everyone's character in an idle pose, on the front screen and in the room. */
  private stage = new LobbyStage();
  /** The color panel: open over the lobby; what it needs to draw itself. */
  private colorPanel: HTMLElement;
  private colorOpen = false;
  private colorCtx: { current: number; skin: string; taken: number[]; stageIndex: number; on: On } | null = null;
  /** The front screen's name dialog (the pencil by your name) and the name it holds; the menu shows the name as text. */
  private nameDialog: HTMLElement;
  private menuName = '';
  /** The map picker: a modal of map thumbnails for the room's (first) map (yusef 2026-12-04). */
  private mapPicker: HTMLElement;
  /** Play vs bots setup (yusef 2026-12-13): how many bots and how hard, then Start. Shares the map picker's modal look. */
  private botSetup: HTMLElement;
  readonly boss: BossHud; // the Experiment's banner and health bar

  constructor(parent: HTMLElement) {
    if (isTouchDevice()) this.scheme = 'touch';
    try {
      const saved = localStorage.getItem(SCHEME_KEY);
      if (saved === 'kbm' || saved === 'pad' || (saved === 'touch' && isTouchDevice())) { this.scheme = saved; this.schemePicked = true; }
    } catch { /* no storage */ }
    this.root = el('div', 'hud', parent);
    this.score = el('div', 'score', this.root);
    this.banner = el('div', 'banner', this.root);
    this.sub = el('div', 'banner-sub', this.root);
    this.boss = new BossHud(this.root);
    this.kills = new KillBanner(this.root);
    this.waitNote = el('div', 'wait-note', this.root);
    this.lobbyWrap = el('div', 'lobby-wrap', this.root);
    this.join = el('div', 'join', this.lobbyWrap);
    const lobbyControls = el('div', 'controls', this.lobbyWrap);
    this.wireControls(lobbyControls);
    // On phones and small windows the controls open as a sheet from the front screen's footer.
    const close = el('button', 'sheet-close', lobbyControls);
    close.textContent = '✕';
    close.setAttribute('aria-label', 'Close controls');
    close.addEventListener('click', () => this.lobbyWrap.classList.remove('show-controls'));
    this.lobbyWrap.addEventListener('click', (e) => { if (e.target === this.lobbyWrap) this.lobbyWrap.classList.remove('show-controls'); });
    this.colorPanel = el('div', 'color-panel', this.lobbyWrap);
    this.colorPanel.setAttribute('role', 'dialog');
    this.colorPanel.setAttribute('aria-label', 'Locker: your color and skin');
    this.colorPanel.hidden = true;
    // Tapping anywhere else, or Esc, closes it.
    document.addEventListener('pointerdown', (e) => {
      if (!this.colorOpen) return;
      const t = e.target as HTMLElement;
      if (this.colorPanel.contains(t) || t.closest?.('.color-btn, [data-locker]')) return;
      this.closeColors();
    }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.colorOpen) { e.preventDefault(); this.closeColors(); } });
    window.addEventListener('resize', () => { if (this.colorOpen) this.placeColorPanel(); });
    this.lobbyWrap.addEventListener('scroll', () => { if (this.colorOpen) this.placeColorPanel(); }, { passive: true });
    this.nameDialog = el('div', 'name-dialog', this.lobbyWrap);
    this.nameDialog.setAttribute('role', 'dialog');
    this.nameDialog.setAttribute('aria-modal', 'true');
    this.nameDialog.setAttribute('aria-label', 'Your name');
    this.nameDialog.hidden = true;
    this.nameDialog.addEventListener('click', (e) => { if (e.target === this.nameDialog) this.closeNameDialog(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.nameDialog.hidden) { e.preventDefault(); this.closeNameDialog(); } });
    this.mapPicker = el('div', 'map-picker', this.lobbyWrap);
    this.mapPicker.setAttribute('role', 'dialog');
    this.mapPicker.setAttribute('aria-modal', 'true');
    this.mapPicker.hidden = true;
    this.mapPicker.addEventListener('click', (e) => { if (e.target === this.mapPicker) this.closeMapPicker(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.mapPicker.hidden) { e.preventDefault(); this.closeMapPicker(); } });
    this.botSetup = el('div', 'map-picker bot-setup', this.lobbyWrap);
    this.botSetup.setAttribute('role', 'dialog');
    this.botSetup.setAttribute('aria-modal', 'true');
    this.botSetup.setAttribute('aria-label', 'Play vs bots');
    this.botSetup.hidden = true;
    this.botSetup.addEventListener('click', (e) => { if (e.target === this.botSetup) this.closeBotSetup(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.botSetup.hidden) { e.preventDefault(); this.closeBotSetup(); } });
    this.net = el('div', 'net', this.root);
    this.pause = el('div', 'pause', this.root);
    this.results = el('div', 'results', this.root);
    this.feedEl = el('div', 'feed', this.root);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const t = el('div', 'nametag', this.root);
      const row = el('div', 'who-row', t);
      el('div', 'who', row);
      el('div', 'pips', t);
      el('div', 'buffs', t);
      const pop = el('div', 'pu-pop', t);
      this.pops.push(pop);
      const kp = el('div', 'kill-pop', t); // "+1" over their head on a Blitz kill
      kp.addEventListener('animationend', (e) => { if (e.target === kp && e.animationName.startsWith('kill-pop')) kp.classList.remove('go'); }); // (not the ring's: a pseudo-element's end fires on the tag too)
      this.killPops.push(kp);
      this.streaks.push(new StreakHud(t)); // "Amped Up!" etc. over their head while hot
      // Done once it has played: a tag hidden while you're dead would replay it on respawn.
      pop.addEventListener('animationend', (e) => { if (e.target === pop) pop.classList.remove('go'); });
      this.tags.push(t);
    }
    this.youRing = el('div', 'you-ring', this.root);
    // Its 2 s clock ends it (the pseudo-element rings fire animationend on it too, so check the name).
    this.youRing.addEventListener('animationend', (ev) => { if (ev.animationName === 'you-life') this.youRing.classList.remove('go'); });
    this.heldEl = el('div', 'held', this.root);
  }

  /** The front screen: name, create a match link or join one, the ready-up room, or practice. */
  showLobby(view: LobbyView) {
    if (this.lobbyWrap.style.display !== 'flex') this.clearMatch();
    this.lobbyWrap.style.display = 'flex';
    if (view.kind !== 'room' || !view.isHost || view.rules.mode !== 'hp') this.closeMapPicker();
    this.join.classList.add('lobby');
    this.score.style.display = 'none';
    this.tags.forEach((p) => (p.style.display = 'none'));
    this.heldEl.style.display = 'none';
    this.lastHeld = [];
    this.net.style.display = 'none';
    this.stage.tick(performance.now());
    // Re-render only when something other than the typed name changes, so the text box keeps focus.
    const key = JSON.stringify(view, (k, v) => (typeof v === 'function' || k === 'name' ? undefined : v));
    if (key === this.lobbyKey) return;
    this.lobbyKey = key;
    const btn = (id: string, label: string, primary = false) => `<button data-id="${id}" class="${primary ? 'primary' : ''}">${label}</button>`;
    const nameBox = (name: string, action: string, label: string) => `
      <label class="name-label" for="name">Your name</label>
      <input id="name" class="name" maxlength="${NAME_MAX + 4}" autocomplete="nickname" spellcheck="false" placeholder="Type a name" value="${escapeHtml(name)}" data-action="${action}" />
      <p class="name-error"></p>${btn(action, label, true)}`;
    // Invite: your character on the left; beside it your name, then your look (color + skin).
    const profileBox = (name: string, action: string, color: number, skin: string) => `
      <div class="profile">
        <div class="stage" style="--c:${hex(PALETTE[color]?.hex ?? 0xffffff)}"></div>
        <div class="who">
          <label class="eyebrow" for="name">Your name</label>
          <input id="name" class="name" maxlength="${NAME_MAX + 4}" autocomplete="nickname" spellcheck="false" placeholder="Type a name" value="${escapeHtml(name)}" data-action="${action}" />
          <div class="kit">${lookButton(color, skin)}</div>
        </div>
      </div>
      <p class="name-error"></p>`;
    // Settings is just a gear at the end of the link row.
    const footer = `<div class="foot"><button data-id="tutorial" class="linkish">Tutorial</button><button data-id="controls" class="linkish">Controls</button>${CAREER_STATS ? '<button data-id="stats" class="linkish">Stats</button>' : ''}${isDesktopApp() ? '<button data-id="quit" class="linkish">Quit</button>' : ''}<button data-id="settings" class="linkish gear" title="Settings" aria-label="Settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg></button></div>`;
    const chip = (id: string, icon: string, label: string) => `<button data-id="${id}" class="chip" title="${label}" aria-label="${label}">${icon}<span>${label}</span></button>`;
    let body = '';
    if (view.kind === 'menu') {
      // The "Tiles" front screen (yusef picked mockup B, 2026-12-13): your character big on one side with your name, photo
      // and look under it; big slanted tiles with map art for Create match (tall, red), Play vs bots and Firing Range,
      // and a Join with code strip with its code box built in; Tutorial / Controls / Settings as small chips.
      // yusef 2026-12-13: your name over the character's head (text + pencil, opens a small name dialog) and the Skin
      // picker under its feet (opens the Locker); no box around them. Tapping the character opens the Locker too.
      this.menuName = view.name;
      const tile = (id: string, cls: string, label: string, nav = '') => // just the title over the art (yusef 2026-12-13: no corner icons, no subtitles)
        `<button data-id="${id}" class="t ${cls}" ${nav}><span class="t-art" aria-hidden="true"></span><span class="t-lbl">${label}</span></button>`;
      // The tagline and the "alpha" tag share one line right under the wordmark, so logo, tagline and tag read as one
      // lockup (yusef 2026-12-14: the tagline under the alpha tag looked detached). The logo's own alpha hides here.
      body = `<p class="tag"><span class="tl">Fast-paced arena sniping game.</span><b class="alpha-tag" aria-hidden="true">alpha</b></p>
        <div class="stage hero" data-locker title="Change your look" style="--c:${hex(PALETTE[view.color]?.hex ?? 0xffffff)}"></div>
        <div class="me-name"><button class="name-btn${view.name ? '' : ' empty'}" data-id="editname" title="Change your name" aria-label="${view.name ? `Your name: ${escapeHtml(view.name)}. Change it` : 'Pick a name'}"><span class="nm">${escapeHtml(view.name || 'Pick a name')}</span>${pxIcon('edit', 'px edit')}</button></div>
        <div class="me-skin">${costumeButton(view.skin)}</div>
        <div class="tiles">
          ${tile('create', 'primary t-create', 'Create match', `data-nav-right="[data-id=bots]" data-nav-down="#join-code"`)}
          ${tile('bots', 't-bots', 'Play vs bots', `data-nav-left="[data-id=create]" data-nav-down="[data-id=practice]"`)}
          ${tile('practice', 't-range', 'Firing Range', `data-nav-left="[data-id=create]" data-nav-up="[data-id=bots]" data-nav-down="[data-id=joincode]"`)}
          <div class="t t-join code-entry"><label class="t-lbl" for="join-code"><span>Join with code</span></label>
            <input id="join-code" class="code" data-nav-up="[data-id=create]" maxlength="${CODE_ENTRY_MAX}" autocomplete="off" inputmode="numeric" enterkeyhint="go" autocapitalize="off" spellcheck="false" placeholder="1234 5678" aria-label="Join code" /><button data-id="joincode" class="primary" data-nav-up="[data-id=practice]">Join</button></div>
        </div>
        ${view.message ? `<p class="hint warn">${escapeHtml(view.message)}</p>` : ''}
        <div class="links">${chip('tutorial', pxIcon('help'), 'Tutorial')}${chip('controls', pxIcon('pad'), 'Controls')}${CAREER_STATS ? chip('stats', pxIcon('stats'), 'Stats') : ''}${chip('settings', pxIcon('gear'), 'Settings')}${isDesktopApp() ? chip('quit', pxIcon('quit'), 'Quit') : ''}
          ${modeAllowed('pool') ? `<button data-id="poolpractice" class="chip dev">Pool Brawl vs bot</button>` : ''}${modeAllowed('eight') ? `<button data-id="eightpractice" class="chip dev">8-Ball vs bot</button>` : ''}</div>`;
    } else if (view.kind === 'invite') {
      body = `<p class="tag invite">You've been invited to a match.</p>${profileBox(view.name, 'join', view.color, view.skin)}<div class="acts">${btn('join', 'Join match', true)}${btn('cancel', 'Back')}</div>
        ${view.message ? `<p class="hint warn">${escapeHtml(view.message)}</p>` : ''}${footer}`;
    } else if (view.kind === 'connecting') {
      body = `<p class="status"><span class="wait">${escapeHtml(view.status)}</span></p>${btn('cancel', 'Back')}`;
    } else {
      const filled = view.slots.filter(Boolean).length;
      const slot = (i: number) => {
        const s = view.slots[i];
        if (!s) return '';
        const you = i === view.local ? ' <em>(you)</em>' : '';
        const level = s.bot ? ` <em>${s.bot}</em>` : '';
        // No ready-up (yusef 2026-12-05): a seat only says when someone is still on the way in.
        const role = i === 0 ? '<em class="role">host</em>' : s.bot ? '<em class="role">bot</em>' : '';
        const state = !s.name ? '<span class="wait">joining…</span>' : !s.linked ? '<span class="wait">connecting…</span>' : '';
        const remove = view.isHost && s.bot ? `<button class="x" data-id="removebot" data-slot="${i}" title="Remove bot" aria-label="Remove bot">✕</button>` : '';
        // Teams on: a team column on every seat (yusef 2026-12-02). Scroll through Red, Blue and Green
        // with the arrows (or a tap on the name). The host can move anyone, everyone else themselves.
        const teams = view.rules.teams ?? 0;
        const t = s.team ?? 0;
        const movable = teams > 0 && (view.isHost || i === view.local);
        const step = (by: number) => `${i}:${(t + by + teams) % teams}`;
        const chip = teams ? (movable
          ? `<span class="team-pick" style="--t:${teamHex(t)}"><button class="tp-arrow" data-id="team" data-slot="${step(-1)}" aria-label="Previous team">‹</button><button class="team-chip" data-id="team" data-slot="${step(1)}" title="Next team">${escapeHtml(TEAM_NAMES[t])}</button><button class="tp-arrow" data-id="team" data-slot="${step(1)}" aria-label="Next team">›</button></span>`
          : `<span class="team-pick" style="--t:${teamHex(t)}"><span class="team-chip">${escapeHtml(TEAM_NAMES[t])}</span></span>`) : '';
        const face = avatar(i === view.local ? s.name || view.name : s.bot ? 'Bot' : s.name || '?');
        // A team row is tight: the bot's level makes way for the team chip.
        return `<div class="slot${i === view.local ? ' mine' : ''}${teams ? ' teamed' : ''}" style="--c:${hex(PALETTE[s.color]?.hex ?? 0xffffff)}">${face}<b>${s.name ? escapeHtml(s.name) : '…'}</b>${you}${role}${teams ? '' : level}${chip}${state}${remove}</div>`;
      };
      const me = view.local !== null ? view.slots[view.local] : null;
      let actions = '';
      if (!view.hostFound) {
        actions = '<p class="status"><span class="wait">Looking for the host…</span></p>';
      } else if (view.nameTaken) {
        actions = `<p class="hint warn">Someone in this match already uses that name. Pick another.</p>${nameBox(view.name, 'rename', 'Use this name')}`;
      } else if (view.isHost) {
        // No ready-up: the host starts whenever they like. Start only waits for anyone still joining or connecting.
        const coming = view.slots.filter((s, i) => s && i > 0 && !s.bot && (!s.name || !s.linked)).length;
        actions = `<button data-id="start" class="primary start" ${view.canStart ? '' : 'disabled'}><span>Start match</span></button>`;
        const invited = filled < 2;
        const hint = filled < 2 ? 'Send the code or link to up to five friends.'
          : coming ? `Waiting for ${coming === 1 ? 'a player' : `${coming} players`} to connect…`
          // (Teams on with everyone on one team: Start stays off, so say why.)
          : !view.canStart && view.rules.teams ? 'Put someone on another team to start.' : '';
        if (hint) actions += `<p class="hint${invited ? ' invite-hint' : ''}">${hint}</p>`;
      } else if (me) {
        actions = '<p class="hint">Waiting for the host to start…</p>';
      }
      const open = MAX_PLAYERS - filled;
      // Inviting, in one block at the top: the code to read out, then the link itself with its Copy button in one row.
      // The link is a read-only box (scrolls sideways when long; a tap selects all of it so it can be copied by hand).
      const shown = view.link ? view.link.replace(/^https?:\/\//, '') : '';
      // The player count sits at the top: on the join code's row, or on its own when the room is full (no invite box).
      const count = `<span class="player-count">${filled}/${MAX_PLAYERS} players</span>`;
      const invite = view.code && open > 0 ? `<div class="invite-box"><div class="code-row"><p class="eyebrow">Join code</p>
          <p class="join-code">${escapeHtml(formatCode(view.code))}</p>${count}</div>
          ${view.link ? `<div class="link-row"><input class="link-url" readonly value="${escapeHtml(shown)}" aria-label="Invite link" spellcheck="false" />
          <button data-id="copy" class="primary"><span>${view.copied ? 'Copied ✓' : this.shareLabel}</span></button></div>` : ''}</div>` : `<p class="count-row">${count}</p>`;
      // Under the seats: just the host's Add a bot button while there's room (no row around it).
      const openRow = open > 0 && view.isHost && view.hostFound ? '<div class="addbot-row"><button class="addbot" data-id="addbot"><span>+ Add a bot</span></button></div>' : '';
      // The lineup: everyone's character, with their name under it. Yours is your name on the color button
      // (yusef 2026-12-13: not "You"; the dropdown already says which one is you).
      const seated = view.slots.flatMap((s, i) => (s ? [{ s, i }] : []));
      const cols = seated.map(({ s, i }) => `<div class="col" style="--c:${view.rules.teams ? teamHex(s.team ?? 0) : hex(PALETTE[s.color]?.hex ?? 0xffffff)}">
          ${i === view.local ? colorButton(s.color, s.name ? escapeHtml(s.name) : '…') : `<b>${s.name ? escapeHtml(s.name) : '…'}</b>`}</div>`).join('');
      const lineup = seated.length ? `<div class="lineup"><div class="stage"></div><div class="cols${seated.length >= 5 ? ' crowded' : ''}">${cols}</div></div>` : '';
      // The room in the Tiles menu's look (yusef 2026-12-14: "revamp the setup game screen to be similar to the main menu
      // design"): Leave and the chips along the top, everyone's character big on the left, slanted panels on the right
      // (invite, players, rules) and a big red slanted Start match tile under them. No logo here.
      const players = `<p class="rp-h">Players${open > 0 && view.code ? '' : ` ${count}`}</p>${seatOrder(view).map((i) => slot(i)).join('')}${openRow}`;
      const rules = this.rulesCard(view);
      body = `<div class="r-top"><button data-id="cancel" class="chip back" title="Leave the room" aria-label="Leave the room">${pxIcon('back')}<span>Leave</span></button>
          <div class="links">${chip('controls', pxIcon('pad'), 'Controls')}${chip('settings', pxIcon('gear'), 'Settings')}</div></div>
        ${view.message ? `<p class="hint warn">${escapeHtml(view.message)}</p>` : ''}
        <div class="r-left" style="--n:${Math.max(1, seated.length)}">${lineup}</div>
        <div class="r-right">${view.code && open > 0 ? `<section class="rp r-invite"><p class="rp-h">Invite friends</p>${invite}</section>` : ''}
          <section class="rp r-players">${players}</section>
          ${rules ? `<section class="rp r-rules">${rules}</section>` : ''}</div>
        <div class="r-go">${actions}</div>`;
    }
    const typedCode = this.join.querySelector<HTMLInputElement>('input.code')?.value; // keep a half-typed code across re-renders
    // Keep the logo node across re-renders, so its one-time intro isn't restarted or cut off.
    const logo = this.join.querySelector('h1');
    const intro = !logo && !logoIntroPlayed;
    this.join.classList.toggle('front', view.kind === 'menu' || view.kind === 'invite');
    this.join.classList.toggle('tiles', view.kind === 'menu');
    this.join.classList.toggle('room-tiles', view.kind === 'room');
    // The room shares the menu's full-screen frame: Controls as a sheet, the volume control top right.
    this.lobbyWrap.classList.toggle('tiles-menu', view.kind === 'menu' || view.kind === 'room');
    this.lobbyWrap.classList.toggle('tiles-room', view.kind === 'room');
    this.join.innerHTML = `<h1>${logo ? '' : logoHtml(intro)}</h1>${body}`;
    if (logo) this.join.querySelector('h1')!.replaceWith(logo);
    if (intro) startLogoIntro(this.join.querySelector<HTMLElement>('h1 .sf-logo-wrap'), this.lobbyWrap);
    else if (introPlaying) centreIntroLogo(this.lobbyWrap); // the menu re-rendered under the intro: re-centre the logo
    logoIntroPlayed = true;
    this.setupStage(view);
    const codeInput = this.join.querySelector<HTMLInputElement>('input.code');
    if (codeInput && typedCode) codeInput.value = typedCode;
    this.join.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.id === 'editname' && view.kind === 'menu') { this.closeColors(); this.openNameDialog(view); return; }
      // Create match and Join need a name: no name yet (or one that isn't allowed) asks for it first, then carries on.
      if (view.kind === 'menu' && (b.dataset.id === 'create' || b.dataset.id === 'joincode') && nameError(this.menuName)) {
        this.openNameDialog(view, () => b.click());
        return;
      }
      if (b.dataset.id === 'joincode') { view.on('joincode', codeInput?.value ?? ''); return; }
      if (b.dataset.id === 'showcode') {
        this.codeOpen = !this.codeOpen;
        const box = this.join.querySelector<HTMLElement>('.code-entry')!;
        box.hidden = !this.codeOpen;
        if (this.codeOpen) codeInput?.focus();
        return;
      }
      if (b.dataset.id === 'controls') { this.lobbyWrap.classList.add('show-controls'); return; }
      if (b.dataset.id === 'colorpanel') { if (this.colorOpen) this.closeColors(); else this.openColors(); return; }
      if (b.dataset.id === 'customize') { this.rulesOpen = !this.rulesOpen; this.lobbyKey = ''; this.showLobby(view); return; }
      if (b.dataset.id === 'mappicker' && view.kind === 'room') { this.openMapPicker(view); return; }
      if (b.dataset.id?.startsWith('rule-') && view.kind === 'room') { view.on('rules', JSON.stringify(nextRules(view.rules, b.dataset.id, b.dataset.slot!))); return; }
      const name = this.join.querySelector<HTMLInputElement>('input.name')?.value ?? (view.kind === 'menu' ? this.menuName : undefined);
      view.on(b.dataset.id!, b.dataset.slot ?? name);
    }));
    codeInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.join.querySelector<HTMLButtonElement>('button[data-id="joincode"]')?.click(); });
    // The box holds one code and no more (yusef 2026-12-14), grouped as it's typed ("1234 5678") so it's easy to
    // check against the host's screen. maxlength stops extra typing; this tidies anything else that gets in
    // (letters other than a code's, autofill) and keeps the cursor where it was among the code's characters.
    codeInput?.addEventListener('input', () => {
      const v = codeInput.value;
      const g = tidyCodeEntry(v);
      if (g === v) return;
      const at = tidyCodeEntry(v.slice(0, codeInput.selectionStart ?? v.length)).replace(/ /g, '').length;
      codeInput.value = g;
      let pos = 0;
      for (let n = 0; pos < g.length && n < at; pos++) if (g[pos] !== ' ') n++;
      codeInput.setSelectionRange(pos, pos);
    });
    // A pasted invite link or message ("…join: snipefight.com/#12345678") would be cut short by maxlength
    // before the code: read the code out of the whole paste instead.
    codeInput?.addEventListener('paste', (e) => {
      const text = e.clipboardData?.getData('text') ?? '';
      if (!text) return;
      e.preventDefault();
      const code = parseCode(text);
      codeInput.value = code ? formatCode(code) : tidyCodeEntry(codeInput.value.slice(0, codeInput.selectionStart ?? 0) + text + codeInput.value.slice(codeInput.selectionEnd ?? codeInput.value.length));
      codeInput.setSelectionRange(codeInput.value.length, codeInput.value.length);
    });
    // A tap anywhere on the Join with code strip (not just the box) puts the cursor in the box (yusef 2026-12-13).
    this.join.querySelector<HTMLElement>('.t-join')?.addEventListener('click', (e) => {
      if (!codeInput || (e.target as HTMLElement).closest('button, input')) return;
      codeInput.focus();
    });
    if (view.kind === 'menu') {
      const hero = this.join.querySelector<HTMLElement>('.stage.hero');
      // The canvas runs wider than the stage (room for the rifle): only a tap on the stage itself opens the Locker.
      hero?.addEventListener('click', (e) => {
        const r = hero.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (this.colorOpen) this.closeColors(); else if (inside) this.openColors();
      });
    }
    this.join.querySelector<HTMLInputElement>('.link input')?.addEventListener('focus', (e) => (e.target as HTMLInputElement).select());
    const url = this.join.querySelector<HTMLInputElement>('.invite-box input.link-url');
    // A tap selects the whole link (iOS needs setSelectionRange, and the tap's own mouseup would clear a focus-time select).
    url?.addEventListener('click', () => { url.focus(); url.setSelectionRange(0, url.value.length); });
    const input = this.join.querySelector<HTMLInputElement>('input.name');
    if (input) {
      const action = this.join.querySelector<HTMLButtonElement>(`button[data-id="${input.dataset.action}"]`)!;
      const err = this.join.querySelector<HTMLElement>('.name-error')!;
      const check = (showError: boolean) => {
        const e = nameError(input.value);
        action.disabled = !!e;
        err.textContent = showError && e && input.value.trim() ? e : '';
      };
      // The Tiles front screen shows the name as big plain text: the box is as wide as the name, the pencil right after it.
      const fit = () => { if (input.closest('.join.tiles')) input.style.width = `${Math.max(5, [...input.value].length + 1)}ch`; };
      fit();
      input.addEventListener('input', () => { fit(); check(true); view.on('name', input.value); });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !action.disabled) action.click(); });
      check(false);
      if (!input.value) input.focus();
    }
  }

  /**
   * The room's rules: a summary everyone sees, and for the host a Customize
   * button that opens the editor (mode, then HP or match time).
   */
  private rulesCard(view: Extract<LobbyView, { kind: 'room' }>) {
    if (!view.hostFound) return '';
    const r = view.rules;
    const { title, ffa, teams, facts, detail } = rulesSummary(r);
    const editing = view.isHost && this.rulesOpen;
    const seg = (id: string, options: [string, string][], current: string, label: string) =>
      `<div class="seg" role="radiogroup" aria-label="${label}">${options.map(([v, text]) =>
        `<button data-id="${id}" data-slot="${v}" role="radio" aria-checked="${v === current}">${text}</button>`).join('')}</div>`;
    let editor = '';
    if (editing) {
      const field = r.mode !== 'hp'
        ? `<div class="field"><span>Time limit</span><div class="stepper">
            <button data-id="rule-min" data-slot="-1" aria-label="Shorter" ${r.minutes <= MINUTES_MIN ? 'disabled' : ''}>−</button>
            <button data-id="rule-min" data-slot="cycle" class="value" title="Tap to cycle">${minutesText(r.minutes)}</button>
            <button data-id="rule-min" data-slot="1" aria-label="Longer" ${r.minutes >= MINUTES_MAX ? 'disabled' : ''}>+</button></div></div>`
        : `<div class="field"><span>Health</span>${seg('rule-hp', HP_CHOICES.map((h) => [String(h), `${h} HP`]), String(r.hp), 'Health')}</div>`;
      // Blitz and HP pick a map; Pool Brawl and 8-Ball have their own tables.
      // HP picks its map here; Blitz votes on each game's map in the match (yusef 2026-12-05).
      const mapField = r.mode === 'hp'
        ? `<div class="field"><span>Map</span><div class="stepper map-step">
            <button data-id="rule-map" data-slot="-1" aria-label="Previous map">‹</button>
            <button data-id="mappicker" class="value" title="Choose the map" aria-haspopup="dialog">${mapTile(r.map ?? 'random', 'mini')}<span>${escapeHtml(mapName(r.map))}</span></button>
            <button data-id="rule-map" data-slot="1" aria-label="Next map">›</button></div></div>`
        : '';
      // Blitz and HP: Teams off (every player for themselves) or on (everyone picks a team in their row).
      const teamField = r.mode === 'blitz' || r.mode === 'hp'
        ? `<div class="field"><span>Teams</span>${seg('rule-teams', [['0', 'Off'], ['1', 'On']], r.teams ? '1' : '0', 'Teams')}</div>` : '';
      // Blitz: how many game wins take it (yusef 2026-12-05: games in series). Blitz and HP: power-ups on or off.
      const winsField = r.mode === 'blitz'
        ? `<div class="field"><span>First to</span>${seg('rule-wins', WINS_CHOICES.map((w) => [String(w), String(w)]), String(seriesWins(r)), 'Game wins to take the Blitz')}</div>` : '';
      const powerField = r.mode === 'blitz' || r.mode === 'hp'
        ? `<div class="field"><span>Power-ups</span>${seg('rule-power', [['0', 'Off'], ['1', 'On']], powerupsOn(r) ? '1' : '0', 'Power-ups')}</div>` : '';
      const modes = ([['blitz', 'Blitz'], ['hp', 'HP'], ['pool', 'Pool Brawl'], ['eight', '8-Ball']] as [string, string][]).filter(([m]) => modeAllowed(m));
      // Prod offers Blitz only (HP is dev only since 2026-12-05): no Mode row with a single choice.
      editor = `${modes.length > 1 ? `<div class="field"><span>Mode</span>${seg('rule-mode', modes, r.mode, 'Mode')}</div>` : ''}${teamField}${winsField}${r.mode === 'eight' ? '' : field}${mapField}${powerField}`;
    }
    return `<div class="rules${editing ? ' open' : ''}">
      <div class="rules-head"><div><p class="eyebrow">Rules</p><p class="rules-title">${escapeHtml(title)}${ffa ? '<span class="ffa">Free-for-all</span>' : teams ? '<span class="ffa teams">Teams</span>' : ''}</p></div>
        ${view.isHost ? `<button data-id="customize" class="${editing ? 'primary' : ''}"><span>${editing ? 'Done' : 'Customize'}</span></button>` : ''}</div>
      ${editing || !facts.length ? '' : `<dl class="rules-facts">${facts.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>`}
      ${editor}<p class="rules-detail">${escapeHtml(detail)}</p></div>`;
  }

  /** Who stands on the stage (and in which order), and where the color panel points. */
  private setupStage(view: LobbyView) {
    const host = this.join.querySelector<HTMLElement>('.stage');
    let colors: number[] = [];
    let skins: string[] = [];
    this.colorCtx = null;
    if (view.kind === 'menu' || view.kind === 'invite') {
      colors = [view.color];
      skins = [view.skin];
      this.colorCtx = { current: view.color, skin: view.skin, taken: [], stageIndex: 0, on: view.on };
    } else if (view.kind === 'room') {
      const seated = view.slots.flatMap((s, i) => (s ? [{ s, i }] : []));
      colors = seated.map(({ s }) => (view.rules.teams ? TEAM_COLOR[s.team ?? 0] ?? s.color : s.color)); // a team match shows team colors
      skins = seated.map(({ s }) => s.skin ?? 'raptor');
      const k = seated.findIndex(({ i }) => i === view.local);
      if (k >= 0) {
        this.colorCtx = { current: seated[k].s.color, skin: seated[k].s.skin ?? 'raptor', taken: seated.filter((_, j) => j !== k).map(({ s }) => s.color), stageIndex: k, on: view.on };
      }
    }
    this.stage.setPlayers(colors.map((c) => PALETTE[c]?.hex ?? 0xffffff), skins);
    if (host) this.stage.mount(host);
    if (!this.colorCtx || !this.join.querySelector('.color-btn')) this.closeColors();
    else if (this.colorOpen) this.renderColors();
  }

  /** HP's map picker: every map as a thumbnail card (Random first), the current one marked. Picking one sets it and closes. (Blitz votes on each game's map instead.) */
  private openMapPicker(view: Extract<LobbyView, { kind: 'room' }>) {
    const r = view.rules;
    const ids = ['random', ...MAP_IDS];
    this.mapPicker.setAttribute('aria-label', 'Choose the map');
    this.mapPicker.innerHTML = `<div class="sheet"><div class="map-picker-head"><p class="title">Map</p>
      <button class="map-picker-x" data-close aria-label="Close">✕</button></div>
      <div class="map-grid" role="radiogroup" aria-label="Maps">${ids.map((id) =>
        `<button data-map="${id}" role="radio" aria-checked="${id === r.map}">${mapTile(id)}<span>${escapeHtml(id === 'random' ? 'Random' : mapName(id))}</span></button>`).join('')}</div></div>`;
    this.mapPicker.hidden = false;
    this.mapPicker.querySelector('[data-close]')!.addEventListener('click', () => this.closeMapPicker());
    this.mapPicker.querySelectorAll<HTMLButtonElement>('button[data-map]').forEach((b) => b.addEventListener('click', () => {
      const map = b.dataset.map!;
      this.closeMapPicker();
      if (map !== view.rules.map) view.on('rules', JSON.stringify({ ...view.rules, map }));
    }));
    const cur = this.mapPicker.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    cur?.focus({ preventScroll: true });
    cur?.scrollIntoView({ block: 'nearest' });
  }

  /**
   * Play vs bots setup: a row for how many bots (1 to 5: the match holds 6) and one for how hard every bot is,
   * each a strip of big buttons that scrolls sideways when it doesn't fit, then Start. Opens on the last pick.
   */
  openBotSetup(pick: BotSetupPick, go: (pick: BotSetupPick) => void) {
    const cur = { ...pick };
    const counts = Array.from({ length: MAX_PLAYERS - 1 }, (_, i) => String(i + 1));
    const levels: [BotLevel, string][] = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']];
    const row = (id: string, label: string, options: [string, string][], on: string) =>
      `<div class="bs-row"><p class="bs-label">${label}</p><div class="bs-strip" role="radiogroup" aria-label="${label}">${options.map(([v, text]) =>
        `<button data-${id}="${v}" role="radio" aria-checked="${v === on}"><span>${text}</span></button>`).join('')}</div></div>`;
    const draw = () => {
      // In the Tiles menu's look (yusef 2026-12-13): a slanted panel over the Play vs bots tile's art, slanted chips, a red Start tile.
      this.botSetup.innerHTML = `<div class="sheet bs-panel"><div class="bs-head"><span class="bs-ic">${pxIcon('bot')}</span><p class="title">Play vs bots</p>
        <button class="bs-x" data-close aria-label="Close"><span>✕</span></button></div>
        <div class="bs-body">${row('count', 'Bots', counts.map((c) => [c, c]), String(cur.count))}
        ${row('level', 'Difficulty', levels, cur.level)}
        <button data-id="botsgo" class="bs-go"><span>Start</span></button></div></div>`;
      this.botSetup.querySelector('[data-close]')!.addEventListener('click', () => this.closeBotSetup());
      this.botSetup.querySelector('[data-id=botsgo]')!.addEventListener('click', () => { this.closeBotSetup(false); go({ ...cur }); });
      this.botSetup.querySelectorAll<HTMLButtonElement>('button[data-count], button[data-level]').forEach((b) => b.addEventListener('click', () => {
        if (b.dataset.count) cur.count = Number(b.dataset.count);
        if (b.dataset.level) cur.level = b.dataset.level as BotLevel;
        const which = b.dataset.count ? `[data-count="${cur.count}"]` : `[data-level="${cur.level}"]`;
        draw();
        const again = this.botSetup.querySelector<HTMLButtonElement>(which);
        again?.focus({ preventScroll: true });
        again?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }));
    };
    draw();
    this.botSetup.hidden = false;
    // Start has the focus, so a controller's A (or Enter) starts the usual pick straight away.
    this.botSetup.querySelector<HTMLButtonElement>('[data-id=botsgo]')?.focus({ preventScroll: true });
    this.botSetup.querySelectorAll<HTMLElement>('.bs-strip [aria-checked="true"]').forEach((b) => b.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }

  private closeBotSetup(refocus = true) {
    if (this.botSetup.hidden) return;
    this.botSetup.hidden = true;
    this.botSetup.innerHTML = '';
    if (refocus) this.join.querySelector<HTMLElement>('[data-id="bots"]')?.focus({ preventScroll: true });
  }

  private closeMapPicker() {
    if (this.mapPicker.hidden) return;
    this.mapPicker.hidden = true;
    this.mapPicker.innerHTML = '';
    this.join.querySelector<HTMLElement>('[data-id="mappicker"]')?.focus({ preventScroll: true });
  }

  private openColors() {
    if (!this.colorCtx) return;
    this.colorOpen = true;
    this.renderColors();
    this.colorPanel.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
  }

  private closeColors() {
    if (!this.colorOpen) return;
    this.colorOpen = false;
    // New characters have been seen now: the dots go.
    if (unseenSkins().length) { markUnlocksSeen(); this.join.querySelectorAll('.color-btn .new-dot').forEach((d) => d.remove()); }
    this.colorPanel.hidden = true;
    this.join.querySelector('.color-btn')?.setAttribute('aria-expanded', 'false');
    this.stage.setPreview(null);
  }

  /**
   * The Locker, one control for your whole look: your color on top (big swatches, names in the tooltip, colors
   * other players have crossed out), then every skin as a card drawn in that color, then guns (locked until
   * rifle customization lands). Picking a color repaints the cards; hovering a color or a skin tries it on your
   * character. Picks keep the Locker open; Done, Esc or a tap outside closes it.
   */
  private renderColors() {
    const ctx = this.colorCtx;
    if (!ctx) return;
    const scroll = this.colorPanel.querySelector('.locker-body')?.scrollTop ?? 0;
    const cur = PALETTE[ctx.current] ?? PALETTE[0];
    const colors = `<div class="color-grid" role="radiogroup" aria-label="Player color">${PALETTE.map((c, i) => {
      const taken = ctx.taken.includes(i) && i !== ctx.current;
      return `<button data-color="${i}" style="--c:${hex(c.hex)};--s:${hex(swatchHex(i))}" role="radio" aria-checked="${i === ctx.current}" ${taken ? 'disabled' : ''}
        title="${c.name}${taken ? ' (taken)' : ''}" aria-label="${c.name}${taken ? ' (taken)' : ''}"><i></i></button>`;
    }).join('')}</div>`;
    const fresh = unseenSkins();
    const kills = UNLOCKS ? totalKills() : 0;
    const order = UNLOCKS ? [...SKINS].sort((a, b) => killsFor(a.id) - killsFor(b.id)) : SKINS; // unlock order
    const skins = `<div class="skin-grid" role="radiogroup" aria-label="Your skin">${order.map((k) => {
      if (!isUnlocked(k.id, kills)) {
        const need = killsFor(k.id);
        return `<button data-skin="${k.id}" class="locked" disabled title="Unlocks at ${need} total kills (you have ${kills})" aria-label="${escapeHtml(k.name)}, locked: ${need} kills">
          <img src="${skinSrc(k.id, ctx.current)}" alt="" draggable="false" />${LOCK_SVG}<span>${need} kills</span></button>`;
      }
      return `<button data-skin="${k.id}" role="radio" aria-checked="${k.id === ctx.skin}" title="${escapeHtml(k.blurb)}"><img src="${skinSrc(k.id, ctx.current)}" alt="" draggable="false" /><span>${escapeHtml(k.name)}${LAUNCH_SKINS.includes(k.id) ? '' : ' <small class="dev-only">dev</small>'}</span>${fresh.includes(k.id) ? '<b class="new-dot" title="New"></b>' : ''}</button>`;
    }).join('')}</div>`;
    const guns = `<div class="skin-grid guns" aria-label="Guns (coming soon)">${GUNS.map((g) =>
      `<div class="gun${g.locked ? ' locked' : ''}" aria-disabled="${g.locked}" ${g.locked ? 'title="Gun skins are coming soon"' : 'aria-current="true"'}>${g.locked
        ? LOCK_SVG
        : '<svg class="rifle" viewBox="0 0 64 24" aria-hidden="true"><path d="M2 11h7l2-3h20l2-3h10v3h6v2h12v3H50v2h-6l-3 5h-6l2-5H22l-6 7H8l3-7H2z"/></svg>'}<span>${escapeHtml(g.name)}</span></div>`).join('')}</div>`;
    this.colorPanel.style.setProperty('--c', hex(cur.hex));
    this.colorPanel.style.setProperty('--s', hex(swatchHex(ctx.current)));
    // No "Your look" heading (yusef 2026-12-13): just Done.
    this.colorPanel.innerHTML = `<div class="locker-head"><button class="locker-done" data-done>Done</button></div>
      <div class="locker-body"><p class="eyebrow">Player Color</p>${colors}<p class="eyebrow">Skin</p>${skins}
      <p class="eyebrow">Gun <em class="soon">Coming soon</em></p>${guns}</div>`;
    this.colorPanel.querySelector('.locker-body')!.scrollTop = scroll;
    this.colorPanel.hidden = false;
    this.join.querySelector('.color-btn')?.setAttribute('aria-expanded', 'true');
    this.colorPanel.querySelector('[data-done]')!.addEventListener('click', () => this.closeColors());
    const cards = [...this.colorPanel.querySelectorAll<HTMLImageElement>('button[data-skin] img')];
    const paintCards = (color: number) => cards.forEach((img) => { img.src = skinSrc(img.parentElement!.dataset.skin!, color); });
    this.colorPanel.querySelectorAll<HTMLButtonElement>('button[data-color]').forEach((b) => {
      const i = Number(b.dataset.color);
      b.addEventListener('click', () => { ctx.current = i; ctx.on('color', String(i)); this.renderColors(); });
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !b.disabled) { this.stage.setPreview({ i: ctx.stageIndex, hex: PALETTE[i].hex }); paintCards(i); } });
      b.addEventListener('pointerleave', () => { this.stage.setPreview(null); paintCards(ctx.current); });
    });
    this.colorPanel.querySelectorAll<HTMLButtonElement>('button[data-skin]').forEach((b) => {
      const id = b.dataset.skin!;
      if (b.disabled) return;
      b.addEventListener('click', () => { ctx.skin = id; ctx.on('skin', id); this.renderColors(); });
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.stage.setPreview({ i: ctx.stageIndex, skin: id }); });
      b.addEventListener('pointerleave', () => this.stage.setPreview(null));
    });
    this.placeColorPanel();
  }

  /** Just under the color button (above it when there's no room), kept on screen. */
  private placeColorPanel() {
    const btn = this.join.querySelector<HTMLElement>('.color-btn');
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    // On the front screen, keep your character (the preview) in view: beside it, not over it.
    const model = (btn.closest('.profile') ?? btn.closest('.join.tiles'))?.querySelector('.stage')?.getBoundingClientRect();
    const p = this.colorPanel;
    const pw = p.offsetWidth, ph = p.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight, m = 8;
    let left = r.left + r.width / 2 - pw / 2;
    let top = r.bottom + 8;
    if (model && model.right + 12 + pw <= vw - m) { left = model.right + 12; top = model.top + model.height / 2 - ph / 2; }
    else if (top + ph > vh - m) {
      // No room below (a phone on its side): beside the button if it fits, else above, else wherever it fits.
      if (r.right + 8 + pw <= vw - m) { left = r.right + 8; top = r.bottom - ph; }
      else top = r.top - ph - 8;
    }
    left = Math.max(m, Math.min(vw - pw - m, left));
    top = Math.max(m, Math.min(vh - ph - m, top));
    p.style.left = `${left}px`;
    p.style.top = `${top}px`;
  }

  /**
   * The front screen's name dialog: a title, one text box, the rule it breaks (if any) and Cancel / Done. Done saves the
   * name and shows it over your character; `then` carries on with what asked for a name (Create match, Join).
   */
  private openNameDialog(view: Extract<LobbyView, { kind: 'menu' }>, then?: () => void) {
    const d = this.nameDialog;
    d.innerHTML = `<div class="sheet"><p class="title">${then ? 'Pick a name first' : 'Your name'}</p>
      <input class="name-field" maxlength="${NAME_MAX + 4}" autocomplete="nickname" spellcheck="false" placeholder="Type a name" aria-label="Your name" value="${escapeHtml(this.menuName)}" />
      <p class="name-error" aria-live="polite"></p>
      <div class="row"><button data-cancel>Cancel</button><button class="primary" data-ok>${then ? 'Continue' : 'Done'}</button></div></div>`;
    d.hidden = false;
    const input = d.querySelector<HTMLInputElement>('input')!;
    const ok = d.querySelector<HTMLButtonElement>('[data-ok]')!;
    const err = d.querySelector<HTMLElement>('.name-error')!;
    const check = (show: boolean) => {
      const e = nameError(input.value);
      ok.disabled = !!e;
      err.textContent = show && e && input.value.trim() ? e : '';
    };
    check(false);
    input.addEventListener('input', () => check(true));
    const done = () => {
      if (nameError(input.value)) return;
      const name = cleanName(input.value);
      this.menuName = name;
      view.on('savename', name);
      const btn = this.join.querySelector<HTMLElement>('.name-btn');
      if (btn) {
        btn.classList.remove('empty');
        btn.querySelector('.nm')!.textContent = name;
        btn.setAttribute('aria-label', `Your name: ${name}. Change it`);
      }
      this.closeNameDialog();
      then?.();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } });
    ok.addEventListener('click', done);
    d.querySelector('[data-cancel]')!.addEventListener('click', () => this.closeNameDialog());
    input.focus();
    input.select();
  }

  private closeNameDialog() {
    if (this.nameDialog.hidden) return;
    this.nameDialog.hidden = true;
    this.nameDialog.innerHTML = '';
    this.join.querySelector<HTMLElement>('.name-btn')?.focus({ preventScroll: true });
  }

  /** End-of-match card: winner, final score and each player's stats. */
  setResults(r: { names: string[]; state: GameState; rematch: string; me?: number; on: (id: string) => void } | null) {
    this.results.style.display = r ? 'flex' : 'none';
    if (!r) { this.resultsKey = ''; document.body.classList.remove('vote-blank', 'vote-up'); return; }
    // The first map vote covers the whole screen: no map is shown before one is picked.
    document.body.classList.toggle('vote-blank', !!r.state.series && r.state.phase === 'vote' && r.state.series.game < 0);
    document.body.classList.toggle('vote-up', !!r.state.series && r.state.phase === 'vote');
    if (r.state.series && r.state.phase === 'vote') { this.voteCard(r, r.state.series); return; }
    if (r.state.series) { this.seriesResults(r, r.state.series); return; }
    const { stats, score } = r.state;
    const n = score.length;
    const teams = teamsOn(r.state.rules);
    const winner = score.indexOf(Math.max(...score));
    const pool = r.state.rules.mode === 'pool';
    const blitz = r.state.rules.mode === 'blitz' || pool;
    const unit = pool ? 'POINTS' : 'KILLS';
    const key = JSON.stringify([r.names, score, stats, r.rematch]);
    if (key === this.resultsKey) return;
    this.resultsKey = key;
    const pct = (i: number) => (stats.shots[i] ? `${Math.round((100 * stats.hits[i]) / stats.shots[i])}%` : '–');
    const col = (i: number) => `style="--c:${hex(PLAYER_COLORS[i])}"`;
    const eight = r.state.eight;
    const num = (label: string, f: (i: number) => number, main = false): Bars => ({ label, v: f, text: (i) => String(f(i)), main });
    const rows: Bars[] = eight ? [
      num('Balls sunk', (i) => eight.potted[i] ?? 0, true),
      num('Shots', (i) => stats.shots[i]),
      num('Fouls', (i) => eight.fouls[i] ?? 0),
    ] : [
      ...(pool ? [{ label: 'Balls sunk', v: (i: number) => r.state.pool!.sunk[i], text: (i: number) => `${r.state.pool!.sunk[i]} / ${r.state.pool!.owned[i]}` }, num('Kills', (i) => stats.kills[i])] : []),
      { label: 'Accuracy', v: (i) => (stats.shots[i] ? stats.hits[i] / stats.shots[i] : 0), text: pct },
      { label: 'Shots landed', v: (i) => stats.hits[i], text: (i) => `${stats.hits[i]} / ${stats.shots[i]}` },
      num('Railgun hits', (i) => stats.charged[i]),
      { label: 'Longest hit', v: (i) => (stats.hits[i] ? stats.longest[i] : 0), text: (i) => (stats.hits[i] ? `${stats.longest[i].toFixed(1)} m` : '–') },
    ];
    // Free-for-all: best first. Teams: grouped by team, the winners first.
    const side = (i: number) => sideOf(r.state, i);
    const duel = n === 2 && !teams;
    const order = duel ? [0, 1] : [...score.keys()].sort((a, b) => (teams ? (side(a) === side(winner) ? 0 : 1) - (side(b) === side(winner) ? 0 : 1) || side(a) - side(b) : 0)
      || score[b] - score[a] || stats.kills[b] - stats.kills[a]);
    const charts: Bars[] = duel || eight ? rows : blitz
      ? [num(pool ? 'Points' : 'Kills', (i) => score[i], true), ...rows]
      : [num('Rounds won', (i) => score[i], true), num('Eliminations', (i) => stats.kills[i]), ...rows];
    const table = barCharts(charts, order, (i) => `${escapeHtml(r.names[i])}${teams ? ` <small>${escapeHtml(TEAM_NAMES[side(i)] ?? '')}</small>` : ''}`);
    // The body scrolls on a short screen (a phone on its side); the buttons stay pinned below it.
    this.results.innerHTML = `<div class="card${n > 2 ? ' wide' : ''}${n > 4 ? ' six' : ''}"><div class="card-body">
      <p class="eyebrow">${eight ? 'RACK OVER' : pool ? 'POOL BRAWL' : blitz ? 'TIME\'S UP · MOST KILLS' : 'MATCH OVER'}</p>
      <h1 ${col(winner)}>${teams ? `${teamLabel(sideOf(r.state, winner))} WINS` : `${escapeHtml(r.names[winner].toUpperCase())} ${r.names[winner].toUpperCase() === 'YOU' ? 'WIN' : 'WINS'}`}</h1>
      ${teams ? teamScoreLine(r.state, blitz ? score : score.map((v, i) => (sideMembers0(r.state, i) ? v : 0)), blitz ? unit : 'ROUNDS WON') : ''}
      ${n === 2 && !eight && !teams ? `<div class="final"><span ${col(0)}>${score[0]}</span><i>–</i><span ${col(1)}>${score[1]}</span></div>${blitz ? `<p class="final-label">${unit}</p>` : ''}` : ''}
      ${table}</div>
      <div class="card-foot"><div class="actions"><button data-id="again" class="primary">Play again</button><button data-id="leave">Leave</button></div>
      ${r.rematch ? `<p class="hint">${escapeHtml(r.rematch)}</p>` : ''}</div></div>`;
    this.placeExtra();
    const on = r.on;
    this.results.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) => b.addEventListener('click', () => on(b.dataset.id!)));
  }

  /** The final results card shows the highlights panel under the headline and score. */
  private placeExtra(extra = true) {
    // The stats table scrolls sideways on its own when it's wider than the card (six players on a phone): the card
    // never grows past the screen, so nothing ends up out of reach to the left (yusef 2026-12-03).
    this.results.querySelectorAll<HTMLElement>('.card-body > table, .card-body > .stat-bars').forEach((t) => {
      const wrap = document.createElement('div');
      wrap.className = 'stats-scroll';
      t.replaceWith(wrap);
      wrap.append(t);
    });
    const x = extra ? this.resultsExtra : null;
    if (!x) return;
    const at = this.results.querySelector('.card-body .stats-scroll, .card-body .games');
    if (at) at.before(x.root); else this.results.querySelector('.card-body')?.append(x.root);
    x.attached();
  }

  private shownCount = -1;
  /** "Next map starting in 3, 2, 1": the line keeps its space so nothing moves; only the number pops. */
  private setNextCount(count: number) {
    if (count === this.shownCount) return;
    this.shownCount = count;
    const line = this.results.querySelector<HTMLElement>('.next-count');
    if (!line) return;
    line.style.visibility = count ? 'visible' : 'hidden';
    const b = line.querySelector('b')!;
    const fresh = b.cloneNode() as HTMLElement; // a new element restarts the pop
    fresh.textContent = count ? String(count) : '';
    b.replaceWith(fresh);
  }

  private voteLit = -2;
  private voteLanded = false;
  private voteShown = '';

  /**
   * Blitz's map vote before each game (yusef 2026-12-05): every map's thumbnail; tap one to vote
   * (tap another to change it). Each voter's dot sits on their map. It ends after 10 s, or once
   * everyone has voted; then a highlight hops between the voted maps, slows, and lands on the pick.
   */
  /** The game just played, for the between-games screen: the winner, the series score, and each player's game. */
  private gameResult(r: { names: string[]; state: GameState }, sr: SeriesState, need: number): string {
    const st = r.state;
    const n = st.players.length;
    const teams = teamsOn(st.rules);
    const side = (i: number) => sideOf(st, i);
    const col = (i: number) => `style="--c:${hex(PLAYER_COLORS[i])}"`;
    const g = sr.game;
    const winner = sr.winners[sr.winners.length - 1] ?? 0;
    const name = (i: number) => escapeHtml(r.names[i] ?? '');
    const head = teams ? `${teamLabel(side(winner))} WINS` : `${escapeHtml((r.names[winner] ?? '').toUpperCase())} ${(r.names[winner] ?? '').toUpperCase() === 'YOU' ? 'WIN' : 'WINS'}`;
    const pips = (i: number) => `<span class="pips">${Array.from({ length: need }, (_, k) => `<i class="${k < sr.wins[i] ? 'on' : ''}"></i>`).join('')}</span>`;
    const order = seriesOrder(sr, n);
    if (teams) order.sort((a, b) => sr.wins[b] - sr.wins[a] || side(a) - side(b) || st.score[b] - st.score[a] || a - b);
    // Just each player's kills this game (yusef 2026-12-13: the bar graphs are for the end of the series only).
    const rows = order.map((i) => `<tr ${col(i)}><td class="who">${name(i)}${teams ? ` <small>${escapeHtml(TEAM_NAMES[side(i)] ?? '')}</small>` : ''}</td><td>${pips(i)}</td><td class="k">${st.score[i]}</td></tr>`).join('');
    const race = n === 2 && !teams ? `<div class="final"><span ${col(0)}>${sr.wins[0]}</span><i>–</i><span ${col(1)}>${sr.wins[1]}</span></div>` : '';
    return `<p class="eyebrow">GAME ${g + 1} · ${escapeHtml(mapName(sr.maps[g]).toUpperCase())} · FIRST TO ${need}</p>
      <h1 ${col(winner)}>${head} GAME ${g + 1}</h1>${race}
      <table class="vote-stats"><tr><th></th><th>Games</th><th>Kills</th></tr>${rows}</table>`;
  }

  private voteCard(r: { names: string[]; state: GameState; me?: number; on: (id: string) => void }, sr: SeriesState) {
    const st = r.state;
    const need = seriesWins(st.rules);
    const me = r.me ?? -1;
    const who = voters(st);
    const revealing = sr.pick >= 0;
    const col = (i: number) => `style="--c:${hex(PLAYER_COLORS[i])}"`;
    const key = JSON.stringify(['vote', sr.game, r.names, me]);
    if (key !== this.resultsKey) {
      // Drawn once per vote; votes, the clock and the reveal change it in place (no re-render jumps).
      this.resultsKey = key;
      this.voteLit = -2;
      this.voteLanded = false;
      this.voteShown = '';
      const first = sr.game < 0;
      const grid = `<div class="vote-grid" role="group" aria-label="Vote for the map">${MAP_IDS.map((id, m) =>
          `<button data-id="map:${id}" data-m="${m}" class="vote-tile" aria-pressed="false">${mapTile(id)}<span class="nm">${escapeHtml(mapName(id))}</span><span class="dots"></span></button>`).join('')}</div>`;
      const clock = '<div class="vote-time"><b></b><span></span></div>';
      if (first) {
        this.results.innerHTML = `<div class="card vote-card"><div class="card-body">
          <div class="vote-head"><div><p class="eyebrow">BLITZ · GAME 1 · FIRST TO ${need}</p>
          <h1 class="vote-title">VOTE: FIRST MAP</h1></div>${clock}</div>
          ${grid}<div class="vote-banner" aria-live="polite"></div></div></div>`;
      } else {
        // Between games, one screen (yusef 2026-12-06): who won, the game's stats and the series so far, beside the vote.
        this.results.innerHTML = `<div class="card vote-card between"><div class="card-body">
          <div class="vote-cols"><section class="vote-result">${this.gameResult(r, sr, need)}</section>
          <section class="vote-pick"><div class="vote-head"><h2 class="vote-title">VOTE: NEXT MAP</h2>${clock}</div>
          ${grid}<div class="vote-banner" aria-live="polite"></div></section></div></div></div>`;
      }
      this.results.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) => b.addEventListener('click', () => { if (sr.pick < 0 || st.phase !== 'vote') r.on(b.dataset.id!); }));
      if (!this.results.contains(document.activeElement)) this.results.querySelector<HTMLButtonElement>('.vote-tile')?.focus({ preventScroll: true });
      this.placeExtra(false);
    }
    const card = this.results.querySelector<HTMLElement>('.vote-card');
    if (!card) return;
    const tiles = [...this.results.querySelectorAll<HTMLElement>('.vote-tile')];
    const tally = MAP_IDS.map((_, m) => who.filter((i) => sr.votes[i] === m).length);
    const voted = tally.map((v, m) => (v > 0 ? m : -1)).filter((m) => m >= 0);
    const candidates = voted.length ? voted : MAP_IDS.map((_, m) => m);
    const shown = JSON.stringify([sr.votes, revealing]);
    if (shown !== this.voteShown) {
      this.voteShown = shown;
      card.classList.toggle('revealing', revealing);
      card.querySelector('.vote-title')!.textContent = revealing ? 'MAP PICKED' : sr.game < 0 ? 'VOTE: FIRST MAP' : 'VOTE: NEXT MAP';
      for (const el of tiles) {
        const m = Number(el.dataset.m);
        el.classList.toggle('mine', sr.votes[me] === m);
        el.setAttribute('aria-pressed', String(sr.votes[me] === m));
        el.classList.toggle('out', revealing && !candidates.includes(m));
        (el as HTMLButtonElement).disabled = revealing;
        const dots = el.querySelector<HTMLElement>('.dots')!;
        const want = who.filter((i) => sr.votes[i] === m);
        if (dots.dataset.who !== want.join()) {
          dots.dataset.who = want.join();
          dots.innerHTML = want.map((i) => `<i ${col(i)} title="${escapeHtml(r.names[i] ?? '')}"></i>`).join('');
        }
      }
      const time = card.querySelector<HTMLElement>('.vote-time')!;
      time.hidden = revealing;
      time.querySelector('span')!.textContent = `${who.filter((i) => sr.votes[i] >= 0).length}/${who.length} voted`;
    }
    if (!revealing) {
      const left = Math.max(0, Math.ceil(st.phaseTicks / config.tickRate));
      const b = card.querySelector<HTMLElement>('.vote-time b')!;
      if (b.textContent !== String(left)) { b.textContent = String(left); b.parentElement!.classList.toggle('low', left <= 3); }
      return;
    }
    // The reveal: light one candidate at a time, slowing, then land on the pick.
    const t = REVEAL_TIME - st.phaseTicks / config.tickRate;
    const land = landTime(candidates.length);
    const lit = t >= land ? sr.pick : candidates[litAt(t, candidates, sr.pick)];
    if (lit !== this.voteLit) {
      this.voteLit = lit;
      for (const el of tiles) el.classList.toggle('lit', Number(el.dataset.m) === lit);
    }
    if (t >= land && !this.voteLanded) {
      this.voteLanded = true;
      card.classList.add('landed');
      tiles.find((el) => Number(el.dataset.m) === sr.pick)?.classList.add('won');
      const banner = card.querySelector<HTMLElement>('.vote-banner');
      if (banner) banner.innerHTML = `<span>${escapeHtml(mapName(MAP_IDS[sr.pick]).toUpperCase())}</span>`;
    }
  }

  /**
   * Blitz is five games (yusef, 2026-11-30). After each game: the standings, then Next map (the
   * rotation's next) with "or choose another map" under it. After the fifth: the final results,
   * decided by games won, with the totals over all five.
   */
  private seriesResults(r: { names: string[]; state: GameState; rematch: string; me?: number; on: (id: string) => void }, sr: SeriesState) {
    const { stats, score } = r.state;
    const need = seriesWins(r.state.rules);
    const n = score.length;
    const done = sr.done;
    const t = done ? sr.totals : stats;
    const order = seriesOrder(sr, n);
    const winner = done ? order[0] : sr.winners[sr.winners.length - 1];
    const teams = teamsOn(r.state.rules);
    const side = (i: number) => sideOf(r.state, i);
    // Teammates share their wins: a draw is only against someone on another team.
    const rival = teams ? order.find((i) => side(i) !== side(order[0])) : order[1];
    const tied = done && rival !== undefined && (teams ? sr.wins[rival] === sr.wins[order[0]] : sameStanding(sr, order[0], rival));
    if (teams) order.sort((a, b) => sr.wins[b] - sr.wins[a] || side(a) - side(b) || t.kills[b] - t.kills[a] || a - b);
    // Between games the map vote opens by itself: "Map vote in 3, 2, 1".
    const left = done || r.state.slowmoTicks > 0 ? 99 : Math.max(1, Math.ceil(r.state.phaseTicks / config.tickRate));
    const count = left <= 3 ? left : 0;
    // The count changes in place: re-rendering the card every second made it jump (yusef: don't shake it).
    const key = JSON.stringify([r.names, score, sr, r.rematch]);
    if (key === this.resultsKey) { this.setNextCount(count); return; }
    this.resultsKey = key;
    const col = (i: number) => `style="--c:${hex(PLAYER_COLORS[i])}"`;
    const name = (i: number) => escapeHtml(r.names[i]);
    const upper = (i: number) => escapeHtml(r.names[i].toUpperCase());
    const wins = (i: number) => (r.names[i].toUpperCase() === 'YOU' && !teams ? 'WIN' : 'WINS');
    // Who won, as the headline and the game list say it: the team in a team match.
    const who = (i: number) => (teams ? escapeHtml(TEAM_NAMES[side(i)] ?? '') : name(i));
    const whoUpper = (i: number) => (teams ? teamLabel(side(i)) : upper(i));
    // The five maps, in order: who won each, which is next.
    // The games so far and the next one (the Blitz runs until someone has need).
    const chips = `<ol class="games">${sr.maps.slice(0, sr.winners.length + (done ? 0 : 1)).map((m, k) => {
      const w = sr.winners[k];
      const cls = k < sr.winners.length ? 'played' : '';
      return `<li class="${cls}" ${w !== undefined ? col(w) : ''} title="${escapeHtml(mapName(m))}${w !== undefined ? ` · ${who(w)}` : ''}"><span class="n">${k + 1}</span><span class="m">${escapeHtml(mapName(m))}</span>${w !== undefined ? `<span class="w">${who(w)}</span>` : ''}</li>`;
    }).join('')}</ol>`;
    const pct = (i: number) => (t.shots[i] ? `${Math.round((100 * t.hits[i]) / t.shots[i])}%` : '–');
    const pips = (i: number) => `<span class="pips">${Array.from({ length: need }, (_, k) => `<i class="${k < sr.wins[i] ? 'on' : ''}"></i>`).join('')}</span>`;
    // The totals as horizontal bar graphs (yusef 2026-12-12): one chart per stat, a bar per player in their colour,
    // scaled to the best value, the number at the end. Players keep the same order in every chart.
    const bars: Bars[] = done ? [
      // A duel has the big "3 – 2" above: no games-won chart there.
      ...(n === 2 && !teams ? [] : [{ label: 'Games won', v: (i: number) => sr.wins[i], text: (i: number) => String(sr.wins[i]), max: need, main: true }]),
      { label: 'Kills', v: (i) => t.kills[i], text: (i) => String(t.kills[i]) },
      { label: 'Deaths', v: (i) => t.deaths[i], text: (i) => String(t.deaths[i]) },
      { label: 'Accuracy', v: (i) => (t.shots[i] ? t.hits[i] / t.shots[i] : 0), text: pct },
      { label: 'Shots landed', v: (i) => t.hits[i], text: (i) => `${t.hits[i]} / ${t.shots[i]}` },
      { label: 'Power-ups collected', v: (i) => t.pickups[i], text: (i) => String(t.pickups[i]) },
      { label: 'Longest hit', v: (i) => (t.hits[i] ? t.longest[i] : 0), text: (i) => (t.hits[i] ? `${t.longest[i].toFixed(1)} m` : '–') },
    ] : [
      // Between games only the standings (yusef: stats are for the end of the Blitz).
      { label: `Games won · first to ${need}`, v: (i) => sr.wins[i], text: (i) => String(sr.wins[i]), max: need, main: true },
      ...(teams ? [{ label: 'Kills this game', v: (i: number) => score[i], text: (i: number) => String(score[i]) }] : []),
    ];
    const table = n === 2 && !done && !teams
      ? `<div class="race"><span ${col(0)}>${pips(0)}</span><b>FIRST TO ${need}</b><span ${col(1)}>${pips(1)}</span></div>` // the big score above, and the race to 3
      : barCharts(bars, order, (i) => `${name(i)}${teams ? ` <small>${escapeHtml(TEAM_NAMES[side(i)] ?? '')}</small>` : ''}`);
    let actions: string;
    if (done) {
      actions = `<div class="actions"><button data-id="again" class="primary">Play again</button><button data-id="leave">Leave</button></div>`;
    } else {
      actions = ''; // the vote opens by itself after the countdown (yusef: no button)
    }
    const eyebrow = done ? `BLITZ OVER · FIRST TO ${need} · ${sr.winners.length} GAMES` : `GAME ${sr.game + 1} · ${escapeHtml(mapName(sr.maps[sr.game]).toUpperCase())} · FIRST TO ${need} WINS`;
    const head = tied ? 'IT\'S A DRAW' : (done ? `${whoUpper(winner)} ${wins(winner)}!` : `${whoUpper(winner)} ${wins(winner)} GAME ${sr.game + 1}`);
    // The body scrolls on a short screen (a phone on its side, yusef 2026-12-01); the buttons stay pinned below it.
    this.results.innerHTML = `<div class="card series${n > 2 ? ' wide' : ''}${n > 4 ? ' six' : ''}${done ? ' final-card' : ''}"><div class="card-body">
      <p class="eyebrow">${eyebrow}</p>
      <h1 ${tied ? '' : col(winner)}>${head}</h1>
      ${teams ? teamScoreLine(r.state, sr.wins, 'GAMES WON', true) : n === 2 ? `<div class="final"><span ${col(0)}>${sr.wins[0]}</span><i>–</i><span ${col(1)}>${sr.wins[1]}</span></div><p class="final-label">GAMES WON</p>` : ''}
      ${chips}
      ${table}</div>
      <div class="card-foot">${actions}
      ${done ? (r.rematch ? `<p class="hint">${escapeHtml(r.rematch)}</p>` : '') : '<p class="next-count">Map vote in <b></b></p>'}</div></div>`;
    this.shownCount = -1;
    this.setNextCount(count);
    this.placeExtra(done);
    const on = r.on;
    this.results.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.id!;
      on(id);
    }));
  }

  /** A short line in the corner when someone is knocked out of a free-for-all round. */
  feed(html: string, seconds = 3.5) {
    const line = el('div', 'line', this.feedEl);
    line.innerHTML = html;
    setTimeout(() => line.classList.add('out'), seconds * 1000);
    setTimeout(() => line.remove(), seconds * 1000 + 400);
    while (this.feedEl.children.length > 4) this.feedEl.firstElementChild!.remove();
  }

  /** The Esc menu: big and centered while the mouse is free during a match. */
  setPause(view: { note: string; skip?: boolean; tutorial?: boolean; on: (id: string) => void } | null) {
    this.pause.style.display = view ? 'flex' : 'none';
    if (!view) { this.pauseKey = null; return; }
    const pk = `${view.note}|${view.skip ? 1 : 0}|${view.tutorial ? 1 : 0}`;
    if (this.pauseKey === pk) return;
    this.pauseKey = pk;
    this.pause.innerHTML = `<div class="card"><h1>MENU</h1>${view.note ? `<p class="hint">${escapeHtml(view.note)}</p>` : ''}
      <button data-id="resume" class="primary">Resume</button>${view.tutorial ? '<button data-id="skiptutorial">Skip tutorial</button>' : ''}<button data-id="settings">Settings</button>${view.skip ? '<button data-id="skip">Auto-win game (dev)</button>' : ''}<button data-id="leave">Leave match</button></div>
      <div class="controls"></div>`;
    this.wireControls(this.pause.querySelector<HTMLElement>('.controls')!);
    this.pause.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) => b.addEventListener('click', () => view.on(b.dataset.id!)));
  }

  private wireControls(box: HTMLElement) {
    box.innerHTML = controlsHtml();
    const pick = (b: HTMLButtonElement) => {
      this.schemePicked = true;
      try { localStorage.setItem(SCHEME_KEY, b.dataset.scheme!); } catch { /* not saved */ }
      this.setControlScheme(b.dataset.scheme as ControlScheme, true);
    };
    box.querySelectorAll<HTMLButtonElement>('[data-scheme]').forEach((b) => {
      b.addEventListener('click', () => pick(b));
      // On a controller the tab under the focus ring is the one shown (yusef 2026-12-06, ROG Ally: moving across
      // the tabs only outlined them while Controller stayed red, so he couldn't tell which one he was on).
      b.addEventListener('focus', () => { if (document.body.classList.contains('pad-nav')) pick(b); });
    });
    this.wireClips(box);
    this.controlBoxes = this.controlBoxes.filter((b) => b.isConnected).concat(box);
    this.applyScheme();
  }

  /**
   * Hovering a control row (or tapping it on a touch screen) plays a short looping clip of it,
   * floating just above or below the row. Clips load only when first shown.
   */
  private wireClips(box: HTMLElement) {
    const pop = box.querySelector<HTMLElement>('.clip')!;
    const video = pop.querySelector('video')!;
    let current: HTMLElement | null = null;
    const show = (row: HTMLElement) => {
      if (current === row) return;
      current?.classList.remove('clip-on');
      current = row;
      row.classList.add('clip-on');
      const src = clipUrl(row.dataset.clip!);
      if (video.getAttribute('src') !== src) video.src = src;
      video.currentTime = 0;
      video.play().catch(() => { /* autoplay refused: the first frame still shows */ });
      // Sit above the row when there's room in the box, else below it.
      const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
      const h = pop.offsetHeight || (b.width - 24) * 9 / 16;
      const above = r.top - b.top - h - 6;
      pop.style.top = `${above >= 0 ? above : r.bottom - b.top + 6}px`;
      pop.classList.add('show');
    };
    const hide = () => {
      current?.classList.remove('clip-on');
      current = null;
      pop.classList.remove('show');
      video.pause();
      // Once faded out, park it back at the top: a hidden clip left below the last row made the sheet
      // scroll down into empty space (yusef 2026-12-06, ROG Ally: "the page turns vertically scrollable").
      setTimeout(() => { if (!current) pop.style.top = ''; }, 200);
    };
    box.querySelectorAll<HTMLElement>('tr[data-clip]').forEach((row) => {
      row.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') show(row); });
      row.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
      // Touch and pen: tap a row to play it, tap it again (or anywhere else in the box) to close.
      row.addEventListener('pointerup', (e) => {
        if (e.pointerType === 'mouse') return;
        e.stopPropagation();
        if (current === row) hide(); else show(row);
      });
    });
    box.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') hide(); });
    box.querySelectorAll('[data-scheme]').forEach((b) => b.addEventListener('click', hide));
  }

  /**
   * Which controls to show. Follows the device used last (`manual` false)
   * until the player picks a tab; that choice is remembered.
   */
  setControlScheme(scheme: ControlScheme, manual = false) {
    if (!manual && this.schemePicked) return;
    if (scheme === this.scheme) return;
    this.scheme = scheme;
    this.applyScheme();
  }

  private applyScheme() {
    for (const box of this.controlBoxes) {
      box.dataset.scheme = this.scheme;
      box.querySelectorAll<HTMLButtonElement>('[data-scheme]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.scheme === this.scheme)));
    }
  }

  /** Ping and connection warnings during an online match. */
  setNet(text: string, warn = false) {
    this.net.style.display = text ? 'block' : 'none';
    this.net.classList.toggle('stats', text.includes('\n'));
    this.net.textContent = text;
    this.net.classList.toggle('warn', warn);
  }

  /**
   * Takes down everything a match put up: the win/round banner and its sub line, the "Waiting for…" note,
   * the streak tags, the kill feed, the respawn ring and the 8-Ball power meter. Only update() fades
   * these out, and the menu never calls it, so leaving during one (say, right after winning a Blitz
   * game) would leave it showing behind the menu, or flash it again at the start of the next match.
   */
  clearMatch() {
    this.bannerUntil = 0;
    this.banner.style.opacity = this.sub.style.opacity = '0';
    this.banner.classList.remove('pop');
    this.boss.update(null, false);
    this.waitKey = '';
    this.waitNote.textContent = '';
    this.waitNote.style.opacity = '0';
    for (const s of this.streaks) s.clear();
    this.lastKills = [];
    for (const m of this.markers) m.el.remove();
    this.markers = [];
    for (const k of this.killPops) k.classList.remove('go');
    this.feedEl.replaceChildren();
    this.kills.clear();
    this.youRing.classList.remove('go');
    this.youAlive = false;
    this.youPhase = null;
    if (this.powerEl) this.powerEl.style.display = 'none';
  }

  hideJoin() {
    this.clearMatch();
    this.lobbyKey = '';
    this.scoreKey = '';
    this.feedEl.replaceChildren();
    this.lobbyWrap.style.display = 'none';
    this.score.style.display = 'flex';
  }

  /** A big centred message (`subAbove`: the small line goes over it, as a lead-in: "The fight continues in" / 3). */
  flash(text: string, sub = '', seconds = 1.2, now = performance.now(), subAbove = false) {
    this.banner.textContent = text;
    this.sub.textContent = sub;
    this.sub.classList.toggle('above', subAbove);
    this.banner.classList.remove('pop'); void this.banner.offsetWidth; this.banner.classList.add('pop');
    this.bannerUntil = now + seconds * 1000;
  }

  update(state: GameState, toScreen: (x: number, y: number, z: number) => { x: number; y: number }, labels: string[], me: number | null = 0, hidden: boolean[] = []) {
    const now = performance.now();
    const visible = now < this.bannerUntil;
    this.banner.style.opacity = this.sub.style.opacity = visible ? '1' : '0';
    this.boss.update(state, true);
    // Someone else's phone is still in portrait (yours shows the turn-sideways card instead).
    const others = state.phase === 'countdown' ? state.players.filter((p) => state.waiting & (1 << p.id) && p.id !== me) : [];
    const wait = others.length ? `Waiting for ${others.map((p) => labels[p.id] || 'a player').join(', ')}…` : '';
    if (wait !== this.waitKey) { this.waitKey = wait; this.waitNote.textContent = wait; }
    this.waitNote.style.opacity = wait ? '1' : '0';

    // The scoreboard (yusef 2026-12-14, "upgrade the scoreboard UI"): one piece in the Tiles menu's look, the
    // clock in a black, red-edged slanted tile in the middle and the players (or teams) split either side of it, so the clock
    // sits dead centre for any count. F2 'Scoreboard look' picks the style (settings.scoreLook); fitScore() then
    // trims names until it fits the screen, so nothing ever runs off an edge or under the Menu button.
    const n = state.players.length;
    const bz = state.blitz;
    const dots = (k: number, c: number) => `<span class="sb-dots">${Array.from({ length: config.roundsToWin }, (_, i) =>
      `<span class="dot" style="--c:${hex(c)}" data-on="${i < k}"></span>`).join('')}</span>`;
    // Pool Brawl: a ball per ball still to sink (the 8 once they're all down).
    const balls = (i: number) => {
      const pl = state.pool;
      if (!pl) return '';
      const left = pl.owned[i] - pl.sunk[i];
      return `<span class="pool-left" title="Balls left">${left > 0 ? Array.from({ length: left }, () => '<i></i>').join('') : '<i class="eight">8</i>'}</span>`;
    };
    // Blitz series: games won so far, a diamond per game it takes (filled = won) (yusef 2026-12-06).
    const sr = state.series && state.series.game >= 0 ? state.series : undefined;
    const need = seriesWins(state.rules);
    const winPips = (won: number) => (sr ? `<span class="series-wins" title="Games won">${Array.from({ length: need }, (_, k) => `<i${k < won ? ' class="on"' : ''}></i>`).join('')}</span>` : '');
    const cell = (c: string, label: string, kills: string, extra: string, cls: string) =>
      `<div class="sb-c${cls}" style="--c:${c}"><span class="sb-in"><b class="k">${kills}</b><span class="nm">${escapeHtml(label)}</span></span>${extra ? `<span class="sb-x">${extra}</span>` : ''}</div>`;
    let cells: string[];
    if (teamsOn(state.rules)) {
      // Teams: each team's name, its kills, a pip per member (filled while they're up, yours outlined white).
      cells = sides(state).map((t) => {
        const members = state.players.filter((p) => sideOf(state, p.id) === t);
        const lead = members[0]?.id ?? 0;
        const alive = `<span class="sb-alive">${members.map((p) => `<i class="${p.hp > 0 ? 'up' : ''}${p.id === me ? ' me' : ''}"></i>`).join('')}</span>`;
        const mine = members.some((p) => p.id === me);
        return bz
          ? cell(teamHex(t), TEAM_NAMES[t], String(sideTotal(state, t, state.score)), `${winPips(sr?.wins[lead] ?? 0)}${alive}`, mine ? ' me' : '')
          : cell(teamHex(t), TEAM_NAMES[t], '', `${dots(state.score[lead] ?? 0, PALETTE[TEAM_COLOR[t]].hex)}${alive}`, ` hp${mine ? ' me' : ''}`);
      });
    } else {
      cells = state.players.map((p) => {
        const i = p.id;
        const cls = `${i === me ? ' me' : ''}${p.hp > 0 || n === 2 ? '' : ' out'}`;
        return bz
          ? cell(hex(PLAYER_COLORS[i]), labels[i] ?? '', String(state.score[i]), `${balls(i)}${winPips(sr?.wins[i] ?? 0)}`, cls)
          : cell(hex(PLAYER_COLORS[i]), labels[i] ?? '', '', dots(state.score[i], PLAYER_COLORS[i]), `${cls} hp`);
      });
    }
    const clockSub = bz ? (bz.overtime ? 'SUDDEN DEATH' : bossFight(state) ? 'PAUSED' : state.pool ? 'MOST POINTS' : sr ? `GAME ${sr.game + 1}` : '') : `FIRST TO ${config.roundsToWin}`;
    const clock = bz
      ? `<div class="sb-clock${bz.overtime ? ' overtime' : bz.clock <= 10 * config.tickRate ? ' low' : ''}"><span class="sb-in"><b>${bz.overtime ? 'OVERTIME' : clockText(bz.clock)}</b>${clockSub ? `<small>${clockSub}</small>` : ''}</span></div>`
      : `<div class="sb-clock"><span class="sb-in"><b>ROUND ${state.round}</b><small>${clockSub}</small></span></div>`;
    const half = Math.ceil(cells.length / 2);
    let html = `<div class="sb-side l">${cells.slice(0, half).join('')}</div>${clock}<div class="sb-side r">${cells.slice(half).join('')}</div>`;
    if (state.eight) html = eightBar(state, labels, me);
    const look = state.eight ? '' : settings.scoreLook;
    if (this.scoreKey !== html + look) { this.scoreKey = html + look; this.score.innerHTML = html; this.fitKey = ''; }
    this.score.classList.toggle('eight', !!state.eight);
    this.updateEightPower(state, me);
    this.score.style.display = state.sandbox ? 'none' : 'flex'; // the practice sandbox has no rounds
    this.score.classList.toggle('sb', !state.eight);
    for (const l of SCORE_LOOKS) this.score.classList.toggle(`sb-${l}`, look === l);
    this.score.classList.toggle('teams', teamsOn(state.rules));
    this.score.classList.toggle('duel', cells.length === 2);
    this.fitScore(!state.sandbox);

    this.tags.forEach((el, i) => { if (i >= n) el.style.display = 'none'; });
    state.players.forEach((p, i) => {
      const s = toScreen(p.x, 2.2, p.z);
      const el = this.tags[i];
      // Someone knocked out of a free-for-all round has no body to hang a tag over.
      el.style.display = (p.hp > 0 && !hidden[i]) || (n === 2 && !state.sandbox && !state.blitz && p.hp <= 0) ? 'flex' : 'none'; // no tag over someone hidden in the brush
      // A hidden tag stops its pickup pop-up for good: left running, it would replay on the respawn
      // (display: none cancels a CSS animation, and showing the tag again starts it over).
      if (el.style.display === 'none') { this.pops[i].classList.remove('go'); this.killPops[i].classList.remove('go'); }
      el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
      el.style.setProperty('--c', hex(PLAYER_COLORS[i]));
      el.classList.toggle('eight-turn', !!state.eight && state.eight.turn === i && state.phase === 'playing');
      const [row, pips, buffs] = el.children as unknown as HTMLElement[];
      const who = row.firstElementChild as HTMLElement; // just the name
      const label = labels[i] ?? '';
      if (who.textContent !== label) who.textContent = label;
      // One-hit Blitz has nothing to count, so no pips.
      const max = playerStartHp(state, p.dummy, undefined, p.id);
      const html = max > 1 ? Array.from({ length: max }, (_, h) => `<span data-on="${h < p.hp}"></span>`).join('') : '';
      if (pips.innerHTML !== html) pips.innerHTML = html;
      // Power-ups this player holds: the badge and a pip per use left.
      const has = held(p);
      const bh = POWERUP_KINDS.filter((k) => has[k] > 0).map((k) => `<span class="buff" style="--k:${hex(POWERUP_COLORS[k])}"><img src="${iconUrl(k)}" alt="${POWERUP_NAMES[k]}" /><b>${usePips(has[k], powerupUses(k))}</b></span>`).join('');
      if (buffs.dataset.key !== bh) { buffs.dataset.key = bh; buffs.innerHTML = bh; } // compare what we wrote: the browser may reserialize it
      // A pickup (a count went up): pop its name over their head. What it does stays in your held card.
      const before = this.lastHeld[i];
      const got = before ? POWERUP_KINDS.find((k) => has[k] > before[k]) : undefined;
      this.lastHeld[i] = has;
      if (got) {
        const pop = this.pops[i];
        pop.style.setProperty('--k', hex(POWERUP_COLORS[got]));
        pop.innerHTML = `<img src="${iconUrl(got)}" alt="" /><span class="pu-name">${POWERUP_NAMES[got]}!</span>`;
        pop.classList.remove('go');
        void pop.offsetWidth; // restart the animation
        pop.classList.add('go');
      }
    });
    this.lastHeld.length = n;
    // Hot players wear their tier over their head ("Amped Up!", "In the Static!", "Storm Surging!").
    this.streaks.forEach((s, i) => {
      const p = i < n ? state.players[i] : undefined;
      const tier = p && p.hp > 0 ? hotTier(p, config) : 0;
      s.set(tier, HOT_TAG_COLORS[tier] ?? '#fff');
      s.update();
    });
    this.updateKillPops(state, n);
    this.updateMarkers(toScreen); // after the streak tags, so a kill that levels you up puts the +1 above the new tag
    this.updateYou(state, toScreen, me);
    // F2 'Kill banner spot' Beside you: follows your body where it is DRAWN (interpolated), not the sim position, which
    // steps once a tick and made the line judder and hard to read while sprinting (yusef 2026-12-14).
    { const mp = me !== null ? state.players[me] : undefined; const at = mp ? (this.drawnAt?.(mp.id) ?? mp) : null; this.kills.follow(at ? toScreen(at.x, 1.3, at.z) : null); }
    this.updateHeld(me !== null ? state.players[me] : undefined);
  }

  /**
   * Keeps the scoreboard on screen and out of the way: steps names down (shorter, then gone) until the bar fits
   * inside its max width, and pushes the kill feed and power-up cards below the bar when it reaches their corner.
   * Only re-measures when the bar's content or the window size changed.
   */
  private fitScore(shown: boolean) {
    const key = `${this.scoreKey.length}:${innerWidth}x${innerHeight}:${shown}`;
    if (key === this.fitKey) return;
    this.fitKey = key;
    const sc = this.score, body = document.body;
    if (!shown) { body.classList.remove('sb-crowd-l', 'sb-crowd-r'); return; }
    const steps = ['fit1', 'fit2', 'fit3'];
    sc.classList.remove(...steps);
    for (const st of steps) {
      if (sc.scrollWidth <= sc.clientWidth + 1) break;
      sc.classList.add(st);
    }
    const r = sc.getBoundingClientRect();
    const hs = parseFloat(getComputedStyle(body).getPropertyValue('--hs')) || 1;
    body.style.setProperty('--sb-bottom', `${Math.round(r.bottom)}px`);
    body.classList.toggle('sb-crowd-l', r.left < 340 * hs);
    body.classList.toggle('sb-crowd-r', r.right > innerWidth - 300 * hs);
  }

  /**
   * yusef 2026-12-10: a "+1" slams in over a player's head every time they get a kill in Blitz (F2 'Kill +1':
   * Blitz, Blitz + Firing Range, Off). Read off the kill count in the state, so it is render only; a kill
   * that takes more than one player at once shows "+2", and so does a second kill while the first +1 is still up. It sits above a streak tag when one is up.
   */
  private updateKillPops(state: GameState, n: number) {
    const mode = settings.killPop;
    const on = mode !== 'off' && settings.killPopStyle !== 'off' && !state.eight && (state.sandbox ? mode === 'all' : !!state.blitz && state.rules.mode === 'blitz');
    for (let i = 0; i < n; i++) {
      const k = state.stats.kills[i] ?? 0, before = this.lastKills[i];
      this.lastKills[i] = k;
      if (!on || before === undefined || k <= before || state.phase === 'countdown') continue;
      const kp = this.killPops[i];
      // Another kill while it is still up adds to it (+2, +3...) and starts its clock again (yusef 2026-12-11).
      const up = kp.classList.contains('go') ? Number(kp.dataset.n) || 0 : 0;
      kp.dataset.n = String(up + k - before);
      kp.classList.toggle('again', up > 0);
      const look = reduced() ? 'plus' : settings.killPopStyle;
      kp.dataset.look = look;
      kp.classList.toggle('side', look !== 'plus');
      kp.innerHTML = killPopHtml(look, Number(kp.dataset.n), up);
      kp.classList.toggle('calm', settings.reduceMotion === 'on');
      kp.classList.toggle('above-tag', this.tags[i].classList.contains('hot-tag') || this.pops[i].classList.contains('go'));
      kp.classList.remove('go');
      void kp.offsetWidth; // restart the animation
      kp.classList.add('go');
    }
    this.lastKills.length = n;
  }

  /**
   * A hit or kill confirm where the target was, for the shooter (F2 'Kill hitmarker', yusef 2026-12-13: "some sort
   * of confirmed hit marker execution animation. See titanfall 2 and cod"). A hit shows the plain white X; the
   * kill turns it into the look's kill confirm (a hit and a kill in the same shot become one kill marker).
   */
  hitMarker(x: number, z: number, victim: number, kill: boolean) {
    const look = settings.hitMarks;
    if (look === 'off') return;
    const now = performance.now();
    const last = this.markers.find((m) => m.victim === victim && now - m.born < 150);
    if (last) { if (!kill || last.kill) return; last.el.remove(); this.markers.splice(this.markers.indexOf(last), 1); }
    const el = document.createElement('div');
    el.className = `hm hm-${kill ? look : 'hit'}${reduced() ? ' calm' : ''}`;
    el.innerHTML = hitMarkerHtml(kill ? look : 'hit');
    el.addEventListener('animationend', (e) => { if (e.target === el) { el.remove(); this.markers = this.markers.filter((m) => m.el !== el); } });
    this.root.appendChild(el);
    this.markers.push({ el, x, z, victim, kill, born: now });
  }

  private updateMarkers(toScreen: (x: number, y: number, z: number) => { x: number; y: number }) {
    for (const m of this.markers) {
      const p = toScreen(m.x, 1.15, m.z); // chest height, where the shot landed
      m.el.style.left = `${p.x}px`; m.el.style.top = `${p.y}px`;
    }
  }

  /**
   * Every device: show where you are when you come back (a Blitz or Practice respawn) or a new game or
   * round starts somewhere else on the map. A white glowing ring closes in on your feet for the 2 s
   * your respawn protection lasts.
   */
  private updateYou(state: GameState, toScreen: (x: number, y: number, z: number) => { x: number; y: number }, me: number | null) {
    const p = me !== null ? state.players[me] : undefined;
    const alive = !!p && p.hp > 0;
    const fresh = state.phase === 'countdown' && this.youPhase !== 'countdown';
    const back = alive && !this.youAlive && this.youPhase !== null && state.phase === 'playing';
    this.youAlive = alive;
    this.youPhase = state.phase;
    const r = this.youRing;
    if (!p || !alive || state.eight) {
      if (r.classList.contains('go')) r.classList.remove('go');
      return;
    }
    if (fresh || back) { r.classList.remove('go'); void r.offsetWidth; r.classList.add('go'); }
    if (!this.youRing.classList.contains('go')) return;
    const feet = toScreen(p.x, 0, p.z);
    r.style.transform = `translate(${feet.x}px, ${feet.y}px)`;
  }

  private powerEl: HTMLElement | null = null;
  /** 8-Ball: your power meter, bottom center, while you hold Aim on your shot. */
  private updateEightPower(state: GameState, me: number | null) {
    const eight = state.eight;
    const p = me !== null ? state.players[me] : undefined;
    const show = !!eight && !!p && eight.turn === me && !eight.rolling && state.phase === 'playing' && p.ads;
    if (!this.powerEl) {
      if (!show) return;
      this.powerEl = el('div', 'eight-power', this.root);
      this.powerEl.innerHTML = '<span>POWER</span><div class="bar"><i></i></div><b></b>';
    }
    this.powerEl.style.display = show ? 'flex' : 'none';
    if (!show || !p) return;
    const v = eightPower(p);
    const rail = v > 1;
    const fill = this.powerEl.querySelector<HTMLElement>('i')!;
    fill.style.width = `${Math.min(100, v * 100)}%`;
    fill.style.background = rail ? '#ffffff' : `hsl(${(1 - v) * 120}, 90%, 55%)`;
    const label = rail ? 'RAILGUN' : `${Math.round(v * 100)}%`;
    const b = this.powerEl.querySelector('b')!;
    if (b.textContent !== label) b.textContent = label;
    this.powerEl.classList.toggle('rail', rail);
  }

  /** Your power-ups, bottom center: a card per kind with its badge, name, what it does and pips for uses left. */
  private updateHeld(p: PlayerState | undefined) {
    this.heldEl.style.display = 'flex';
    const has = p && p.hp > 0 ? held(p) : null;
    for (const k of POWERUP_KINDS) {
      const left = has?.[k] ?? 0;
      let card = this.heldCards.get(k);
      if (!left) {
        if (card) { card.el.remove(); this.heldCards.delete(k); }
        continue;
      }
      if (!card) {
        const c = document.createElement('div');
        c.className = 'held-card';
        c.style.setProperty('--k', hex(POWERUP_COLORS[k]));
        this.heldEl.appendChild(c);
        card = { el: c, key: '' };
        c.classList.add('new');
        c.addEventListener('animationend', (e) => { if (e.animationName === 'held-new') c.classList.remove('new'); });
        this.heldCards.set(k, card);
      }
      const max = powerupUses(k);
      const key = `${left}/${max}`;
      if (card.key === key) continue;
      const used = card.key !== '' && left < Number(card.key.split('/')[0]);
      card.key = key;
      card.el.innerHTML = `<img src="${iconUrl(k)}" alt="" /><div><div class="held-top"><span class="held-name">${POWERUP_NAMES[k]}</span><span class="held-pips">${usePips(left, max)}</span></div><div class="held-tag">${powerupTagline(k)}</div></div>`;
      // A little kick each time one gets used.
      card.el.classList.remove('used');
      if (used) card.el.classList.remove('new');
      if (used) { void card.el.offsetWidth; card.el.classList.add('used'); }
    }
  }
}

/** A map's small picture for the Next map button and the map list (public/maps/, made by tools/map-thumbs.cjs). */
export const mapThumb = (id: string) => `${import.meta.env.BASE_URL}maps/${id === 'yard' ? 'range' : id}.jpg`; // Practice's Firing Range ('yard') looks like the match one
/**
 * A map picker on its own (Practice's map button, yusef 2026-12-06): the same thumbnail grid as the room's,
 * in a modal over everything. Picking a map closes it and calls onPick; Esc, ✕ or a tap outside just closes.
 */
export function openMapGrid(ids: readonly string[], current: string, onPick: (id: string) => void, onClose?: () => void) {
  document.querySelector('.map-picker.standalone')?.remove();
  const box = document.createElement('div');
  box.className = 'map-picker standalone';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Choose the map');
  box.innerHTML = `<div class="sheet"><div class="map-picker-head"><p class="title">Map</p>
    <button class="map-picker-x" data-close aria-label="Close">✕</button></div>
    <div class="map-grid" role="radiogroup" aria-label="Maps">${ids.map((id) =>
      `<button data-map="${id}" role="radio" aria-checked="${id === current}">${mapTile(id)}<span>${escapeHtml(mapName(id))}</span></button>`).join('')}</div></div>`;
  const close = () => { if (!box.isConnected) return; box.remove(); document.removeEventListener('keydown', onKey, true); onClose?.(); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  // Clicks here must not reach the game (no shot, no mouse capture).
  for (const ev of ['mousedown', 'pointerdown', 'touchstart'] as const) box.addEventListener(ev, (e) => e.stopPropagation());
  box.querySelector('[data-close]')!.addEventListener('click', close);
  box.querySelectorAll<HTMLButtonElement>('button[data-map]').forEach((b) => b.addEventListener('click', () => {
    close();
    if (b.dataset.map !== current) onPick(b.dataset.map!);
  }));
  document.body.append(box);
  const cur = box.querySelector<HTMLButtonElement>('[aria-checked="true"]');
  cur?.focus({ preventScroll: true });
  cur?.scrollIntoView({ block: 'nearest' });
  return close;
}
/** A map's picture for the pickers; Random gets a big red question mark instead. */
function mapTile(id: string, cls = '') {
  return id === 'random' ? `<i class="map-tile random ${cls}" aria-hidden="true">?</i>`
    : `<img class="map-tile ${cls}" src="${mapThumb(id)}" alt="" loading="lazy" draggable="false" onerror="this.style.visibility='hidden'" />`;
}

/** One stat on the results card as a horizontal bar graph: v sizes the bar, text is the number shown at its end. */
interface Bars { label: string; v: (i: number) => number; text: (i: number) => string; max?: number; main?: boolean }
/**
 * The results card's stats as horizontal bar graphs (yusef 2026-12-12: "a bar graph instead of individual numbers to
 * show comparison easier"): a small chart per stat, a bar per player in their colour, scaled to the best value
 * (or to max, e.g. the wins needed), the number at the end of the bar. The players are in the same order in every chart.
 */
function barCharts(charts: Bars[], order: number[], label: (i: number) => string): string {
  return `<div class="stat-bars${order.length > 4 ? ' many' : ''}">${charts.map((c) => {
    const vals = order.map((i) => Math.max(0, c.v(i) || 0));
    const top = c.max ?? Math.max(...vals);
    return `<section class="sb${c.main ? ' main' : ''}"><h3>${c.label}</h3>${order.map((i, k) => {
      const w = top > 0 ? Math.min(100, (100 * vals[k]) / top) : 0;
      return `<div class="sb-row" style="--c:${hex(PLAYER_COLORS[i])}"><span class="sb-who">${label(i)}</span>`
        + `<span class="sb-track"><i style="width:${w > 0 ? Math.max(w, 3).toFixed(1) : 0}%"></i></span><b>${c.text(i)}</b></div>`;
    }).join('')}</section>`;
  }).join('')}</div>`;
}

/** Blitz standings: most games won, then most kills, then fewest deaths. */
export function seriesOrder(sr: SeriesState, n: number): number[] {
  const t = sr.totals;
  return [...Array(n).keys()].sort((a, b) => sr.wins[b] - sr.wins[a] || t.kills[b] - t.kills[a] || t.deaths[a] - t.deaths[b] || a - b);
}
const sameStanding = (sr: SeriesState, a: number, b: number) =>
  sr.wins[a] === sr.wins[b] && sr.totals.kills[a] === sr.totals.kills[b] && sr.totals.deaths[a] === sr.totals.deaths[b];

/** The rules after a tap in the Customize editor. Time steps through 1..10 minutes by 15 seconds, HP picks 1, 3 or 5. */
export function nextRules(r: MatchRules, id: string, v: string): MatchRules {
  if (id === 'rule-mode') return { ...r, mode: (v === 'hp' || v === 'pool' || v === 'eight') && modeAllowed(v) ? v : 'blitz' };
  if (id === 'rule-hp') return { ...r, hp: Number(v) };
  if (id === 'rule-wins') return { ...r, wins: Number(v) };
  if (id === 'rule-power') return { ...r, powerups: v !== '0' };
  if (id === 'rule-teams') return { ...r, teams: v === '1' ? TEAM_PICKS : 0 };
  if (id === 'rule-map') {
    return { ...r, map: stepMap(r.map, Number(v) || 1) };
  }
  if (id === 'rule-min') {
    const m = v === 'cycle' ? (r.minutes >= MINUTES_MAX ? MINUTES_MIN : r.minutes + MINUTES_STEP) : r.minutes + Number(v) * MINUTES_STEP;
    return { ...r, minutes: Math.max(MINUTES_MIN, Math.min(MINUTES_MAX, m)) };
  }
  return r;
}

function el(tag: string, cls: string, parent: HTMLElement) {
  const e = document.createElement(tag);
  e.className = cls;
  parent.appendChild(e);
  return e;
}

/** 8-Ball's top bar: each side with its group and the balls it has left, and whose shot it is in the middle. */
function eightBar(state: GameState, labels: string[], me: number | null): string {
  const eight = state.eight!;
  const n = state.players.length;
  const side = (team: number) => {
    const members = state.players.filter((p) => eightTeam(p.id) === team).map((p) => p.id);
    const g = eight.groups[team];
    const names = members.map((i) => `<span class="name" style="--c:${hex(PLAYER_COLORS[i])}">${escapeHtml(labels[i] ?? '')}</span>`).join('<i class="amp">&amp;</i>');
    const balls = g === 0 ? '' : eight.balls.filter((b) => groupOf(b.n) === g).map((b) =>
      `<i class="pb${b.n > 8 ? ' stripe' : ''}${b.down ? ' down' : ''}" style="--b:${ballCss(b.n)}"></i>`).join('');
    const eightIcon = g !== 0 && state.eight!.balls.every((b) => groupOf(b.n) !== g || b.down) ? `<i class="pb eight" style="--b:${ballCss(8)}"></i>` : '';
    const on = eightTeam(eight.turn) === team && state.phase === 'playing';
    return `<div class="eight-side${on ? ' on' : ''}" style="--c:${hex(PLAYER_COLORS[members[0] ?? team])}"><div class="who">${names}</div>
      <div class="grp"><span>${GROUP_NAMES[g].toUpperCase()}</span>${balls}${eightIcon}</div></div>`;
  };
  const shooter = eight.turn;
  const yours = shooter === me;
  const clock = Math.max(0, Math.ceil(eight.clock / config.tickRate));
  const mid = state.phase !== 'playing' ? (eight.breakShot ? (yours ? 'YOUR BREAK' : `${escapeHtml((labels[shooter] ?? '').toUpperCase())} BREAKS`) : '')
    : eight.rolling ? 'ROLLING…' : yours ? 'YOUR SHOT' : `${escapeHtml((labels[shooter] ?? '').toUpperCase())}'S SHOT`;
  const sub = state.phase === 'playing' && !eight.rolling
    ? `<small class="${clock <= 10 ? 'low' : ''}">${clock}s${eight.visits > 1 ? ' · 2 SHOTS' : ''}${eight.breakShot ? ' · BREAK' : ''}</small>` : '<small>&nbsp;</small>';
  void n;
  return `${side(0)}<div class="eight-mid" style="--c:${hex(PLAYER_COLORS[shooter])}"><b>${mid}</b>${sub}</div>${side(1)}`;
}

/** The room's seats in the order the list shows them: by team in a team match, else by seat. */
function seatOrder(view: Extract<LobbyView, { kind: 'room' }>): number[] {
  const seats = view.slots.map((_, i) => i);
  if (!view.rules.teams) return seats;
  return seats.sort((a, b) => (view.slots[a]?.team ?? 9) - (view.slots[b]?.team ?? 9) || a - b);
}

/** Is this slot the first one on its team? (HP: every teammate holds the team's round count, so count it once.) */
const sideMembers0 = (state: GameState, i: number) => state.players.findIndex((p) => sideOf(state, p.id) === sideOf(state, i)) === i;

/**
 * Team matches: the big team score line on the results card ("7 – 5" or "2 – 1 – 0"), each number in
 * its team's color. `per` is by slot; `shared` means every teammate holds the team's count (games won).
 */
function teamScoreLine(state: GameState, per: number[], label: string, shared = false): string {
  const all = sides(state);
  const value = (t: number) => (shared ? per[state.players.find((p) => sideOf(state, p.id) === t)?.id ?? 0] ?? 0 : sideTotal(state, t, per));
  return `<div class="final">${all.map((t) => `<span style="--c:${teamHex(t)}">${value(t)}</span>`).join('<i>–</i>')}</div><p class="final-label">${escapeHtml(label)}</p>`;
}

/** Reduce motion (the setting or the system's): kill pops fall back to the plain +1 with a calm fade. */
const reduced = () => {
  if (settings.reduceMotion === 'on') return true;
  try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

/**
 * The kill confirm over a player's head, per F2 'Kill pop look' (yusef 2026-12-12: "+1 is lacking... a sniper
 * reticle top right of the player... like popular shooters"). All are styled in style.css (.kill-pop[data-look]):
 * lock (no number): the ring draws itself, ticks slam in, it beats twice and spins away; snap (no number): a scope
 * ring collapses onto the head with ghost rings, the crosshair snaps square, a hard blink. Both show a pip per kill
 * in the stack. plus: the old slammed +1. reticle: the logo's reticle spins in and locks on beside the head, ticks pulling in,
 * then the +N stamps next to it. hitmarker: a big red X hitmarker cracks out with the +N. ring: a badge whose
 * ring lights a segment per kill in the stack (like a shooter's kill banner), the count in the middle.
 */
function killPopHtml(look: string, n: number, before: number): string {
  if (look === 'reticle') {
    return `<svg class="kp-ret" viewBox="-32 -32 64 64" aria-hidden="true"><circle class="kp-c" r="17"/><g class="kp-ticks"><path d="M0 -29V-11M0 11V29M-29 0H-11M11 0H29"/></g><circle class="kp-dot" r="3.6"/></svg><b>+${n}</b>`;
  }
  const pips = () => `<span class="kp-pips">${Array.from({ length: Math.min(n, 9) }, (_, k) => `<i${k >= before ? ' class="fresh"' : ''}></i>`).join('')}</span>`;
  // 2026-12-13 yusef: "not good... new colors, new animations. Try 5 new iterations." Five new directions:
  if (look === 'skull') {
    // Skull (CoD/Apex style): a white skull with a gold glow drops in and bites down, eyes flare gold; x2, x3 on a stack.
    return `<span class="kp-mark"><svg class="kp-skull" viewBox="-32 -32 64 64" aria-hidden="true"><g class="kp-sk"><path class="kp-head" d="M0 -22C-13 -22-20-13-20-3C-20 5-16 9-12 11V15H12V11C16 9 20 5 20-3C20-13 13-22 0-22Z"/>`
      + `<ellipse class="kp-eye" cx="-8" cy="-2" rx="5" ry="5.6"/><ellipse class="kp-eye" cx="8" cy="-2" rx="5" ry="5.6"/><path class="kp-nose" d="M0 5L-3 10H3Z"/></g>`
      + `<path class="kp-jaw" d="M-11 13H11V20C11 22 9 23 7 23H-7C-9 23-11 22-11 20ZM-5 13V23M0 13V23M5 13V23"/></svg></span>${n > 1 ? `<b class="kp-x">x${n}</b>` : ''}`;
  }
  if (look === 'shatter') {
    // Shatter: shards in the killer's colour burst out round a four-point star; a pip per kill in the stack.
    const shards = Array.from({ length: 8 }, (_, k) => `<path class="kp-shard" style="--a:${k * 45 + 22}deg" d="M-4.6 -6L4.6 -6L0 -19Z"/>`).join('');
    return `<span class="kp-mark"><svg class="kp-shatter" viewBox="-32 -32 64 64" aria-hidden="true">${shards}<path class="kp-star" d="M0 -13L3 -3L13 0L3 3L0 13L-3 3L-13 0L-3 -3Z"/></svg>${pips()}</span>`;
  }
  if (look === 'medal') {
    // Medal (Halo style): an electric blue hexagon flips in edge-on, a shine sweeps across it, the count inside.
    const id = `kpm${Math.random().toString(36).slice(2, 8)}`;
    return `<span class="kp-mark"><svg class="kp-medal" viewBox="-32 -32 64 64" aria-hidden="true"><defs><clipPath id="${id}"><path d="M0 -21L18 -10.5V10.5L0 21L-18 10.5V-10.5Z"/></clipPath></defs>`
      + `<path class="kp-hex" d="M0 -21L18 -10.5V10.5L0 21L-18 10.5V-10.5Z"/><path class="kp-hex2" d="M0 -15L13 -7.5V7.5L0 15L-13 7.5V-7.5Z"/>`
      + `<g clip-path="url(#${id})"><rect class="kp-shine" x="-6" y="-30" width="8" height="60" transform="rotate(25)"/></g></svg><b class="kp-mn">${n}</b></span>`;
  }
  if (look === 'glitch') {
    // Glitch: +N tears in with cyan and magenta copies splitting off it, sliced and jittering, then locks clean.
    return `<b class="kp-gl" data-t="+${n}">+${n}</b>`;
  }
  if (look === 'chevrons') {
    // Chevrons: a gold chevron rockets up into a stack, one per kill in a row (rank-up style).
    return `<span class="kp-chevs">${Array.from({ length: Math.min(n, 5) }, (_, k) => `<svg class="kp-chev${k >= before ? ' fresh' : ''}" viewBox="-14 -9 28 18" aria-hidden="true"><path d="M-12 7L0 -3L12 7V1L0 -9L-12 1Z"/></svg>`).join('')}</span>`;
  }
  if (look === 'lock') {
    return `<span class="kp-mark"><svg class="kp-lock" viewBox="-32 -32 64 64" aria-hidden="true"><circle class="kp-draw" r="16" pathLength="100" transform="rotate(-90)"/>`
      + `<path class="kp-tk n" d="M0 -29V-11"/><path class="kp-tk s" d="M0 11V29"/><path class="kp-tk e" d="M11 0H29"/><path class="kp-tk w" d="M-29 0H-11"/><circle class="kp-dot" r="3.4"/></svg>${pips()}</span>`;
  }
  if (look === 'snap') {
    return `<span class="kp-mark"><svg class="kp-snap" viewBox="-32 -32 64 64" aria-hidden="true"><circle class="kp-g" r="16"/><circle class="kp-g b" r="16"/><circle class="kp-c" r="16"/>`
      + `<path class="kp-x" d="M-28 0H-7M7 0H28M0 -28V-7M0 7V28"/><circle class="kp-dot" r="3"/></svg>${pips()}</span>`;
  }
  if (look === 'hitmarker') {
    return `<svg class="kp-x" viewBox="-32 -32 64 64" aria-hidden="true"><path class="kp-xo" d="M-24 -24L-9 -9M24 -24L9 -9M-24 24L-9 9M24 24L9 9"/><path class="kp-xi" d="M-24 -24L-9 -9M24 -24L9 -9M-24 24L-9 9M24 24L9 9"/></svg><b>+${n}</b>`;
  }
  if (look === 'ring') {
    const SEGS = 5, r = 21, c = 2 * Math.PI * r, gap = 4, len = c / SEGS - gap;
    const segs = Array.from({ length: SEGS }, (_, k) => {
      const lit = k < n, fresh = lit && k >= Math.min(before, SEGS) ? ' fresh' : '';
      return `<circle class="kp-seg${lit ? ' on' : ''}${fresh}" r="${r}" stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}" stroke-dashoffset="${(-(k * c) / SEGS - gap / 2).toFixed(2)}"/>`;
    }).join('');
    return `<svg class="kp-ring" viewBox="-32 -32 64 64" aria-hidden="true"><circle class="kp-bg" r="16"/><g transform="rotate(-90)">${segs}</g></svg><b>${n}</b>`;
  }
  return `+${n}`;
}

/** Four slashes round the middle, the classic hitmarker X (CoD 4 on). */
const X_PATH = 'M-22 -22L-8 -8M22 -22L8 -8M-22 22L-8 8M22 22L8 8';

/**
 * Hit and kill confirm markers (F2 'Kill hitmarker'), styled in style.css (.hm-*):
 * hit: a small white X that ticks out and fades (any hit that doesn't kill).
 * cod: the kill X is red and bigger, punches in, the slashes kick outward, and a thin white X echo flies off it.
 * titan: brackets snap in round the target like a lock, then a red X stamps inside and a red ring pulses out.
 * execute (default): a red X slams down from big with two long slash streaks crossing through the target and a
 * jolt, then fades (yusef 2026-12-13: it doesn't need to fall apart).
 */
function hitMarkerHtml(look: string): string {
  const x = (cls: string) => `<path class="${cls}" d="${X_PATH}"/>`;
  const svg = (inner: string) => `<svg viewBox="-40 -40 80 80" aria-hidden="true">${inner}</svg>`;
  if (look === 'hit') return svg(x('hx'));
  if (look === 'cod') return svg(`<g class="echo">${x('hx')}</g><g class="main">${x('ho')}${x('hr')}</g>`);
  if (look === 'titan') {
    return svg(`<path class="br" d="M-30 -18V-30H-18M30 -18V-30H18M-30 18V30H-18M30 18V30H18"/><circle class="ring" r="14"/><g class="main">${x('ho')}${x('hr')}</g>`);
  }
  // execute
  const parts = ['M-22 -22L-8 -8', 'M22 -22L8 -8', 'M-22 22L-8 8', 'M22 22L8 8'].map((d, k) => `<g class="pc p${k}"><path class="ho" d="${d}"/><path class="hr" d="${d}"/></g>`).join('');
  return svg(`<path class="slash a" d="M-38 -14L38 14"/><path class="slash b" d="M-38 14L38 -14"/>${parts}`);
}
