import { config } from '../config';
import type { LobbySlot } from '../net/lobby';
import { MAX_PLAYERS, type GameState } from '../sim/types';
import { escapeHtml, nameError, NAME_MAX } from '../net/names';
import { PLAYER_COLORS } from './scene';
import { PALETTE } from '../colors';
import { photoFromFile } from '../profile';
import { formatCode } from '../net/roomCode';
import { isTouchDevice } from '../input/touch';

type On = (id: string, value?: string) => void;
export type LobbyView =
  | { kind: 'menu'; name: string; color: number; photo: string | null; message?: string; on: On }
  | { kind: 'invite'; name: string; color: number; photo: string | null; message?: string; on: On } // opened someone's link
  | { kind: 'connecting'; status: string; on: On }
  | {
      kind: 'room'; link: string | null; code: string | null; local: number | null; slots: (LobbySlot | null)[]; hostFound: boolean;
      isHost: boolean; canStart: boolean; nameTaken: boolean; name: string; copied: boolean; message?: string; on: On;
      photos: (string | null)[]; // per seat
    };

const CONTROLS: [string, string, string, string][] = [
  ['Move', 'WASD', 'Left stick', 'Left thumb'],
  ['Aim', 'Mouse', 'Right stick', 'Drag right thumb'],
  ['ADS', 'Hold right click', 'Hold LT', 'ADS button (on / off)'],
  ['Shoot', 'Left click', 'RT', 'Lift right thumb, or FIRE'],
  ['Cancel shot', '', '', 'Slide back to center, then lift'],
  ['Sprint', 'Hold Shift', 'Hold LB', 'Left thumb to the edge'],
  ['Roll', 'Space', 'A', 'ROLL'],
  // Roll, keep holding roll, and ADS as you land: kneel and charge the 2-damage shot.
  ['Empowered shot', 'Roll + hold Space + right click', 'Roll, hold A, pull LT, then free A', 'ROLL, then hold the aim stick (or ADS on)'],
];

export type ControlScheme = 'kbm' | 'pad' | 'touch';

/** Controls for one scheme at a time, with tabs to switch. All tables are in the DOM; `data-scheme` picks one. */
const controlsHtml = () => {
  const table = (scheme: ControlScheme, col: 1 | 2 | 3) => `<table data-for="${scheme}">
    ${CONTROLS.filter((r) => r[col]).map((r) => `<tr><td>${r[0]}</td><td><kbd>${r[col]}</kbd></td></tr>`).join('')}</table>`;
  // The touch tab only on phones and tablets; a touch screen there gets it first.
  const touch = isTouchDevice();
  return `<div class="controls-head"><h2>Controls</h2><div class="tabs" role="tablist">
      ${touch ? '<button role="tab" data-scheme="touch">Touch</button>' : ''}<button role="tab" data-scheme="kbm">Mouse &amp; keyboard</button><button role="tab" data-scheme="pad">Controller</button></div></div>
    ${touch ? table('touch', 3) : ''}${table('kbm', 1)}${table('pad', 2)}`;
};

const SCHEME_KEY = 'snipefight:controls';


const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** A row of color buttons. `taken`: colors other players have. */
const swatches = (current: number, taken: number[] = []) => `<div class="swatches" role="radiogroup" aria-label="Your color">${PALETTE.map((c, i) =>
  `<button class="swatch" data-id="color" data-slot="${i}" style="--c:${hex(c.hex)}" role="radio" aria-checked="${i === current}" title="${c.name}${taken.includes(i) ? ' (taken)' : ''}" aria-label="${c.name}" ${taken.includes(i) && i !== current ? 'disabled' : ''}></button>`).join('')}</div>`;

/**
 * A round profile picture. Without a photo: the first letter of the name (or a
 * camera hint when `hint` is set). `photo` is checked by isPhoto before it gets here.
 */
const avatar = (photo: string | null, name: string, cls = '', attrs = '') => photo
  ? `<span class="avatar ${cls}" ${attrs}><img src="${escapeHtml(photo)}" alt="" draggable="false" /></span>`
  : `<span class="avatar empty ${cls}" ${attrs}>${escapeHtml([...name.trim()][0]?.toUpperCase() ?? '?')}</span>`;

/** DOM overlay: score, banners, join screen, names and HP pips over heads. */
export class Hud {
  private root: HTMLElement;
  private score: HTMLElement;
  private banner: HTMLElement;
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
  private lobbyKey = '';
  private scheme: ControlScheme = 'kbm';
  private schemePicked = false; // a tab click wins over following the last-used device
  private controlBoxes: HTMLElement[] = [];
  private feedEl: HTMLElement;
  /** Phones can hand the link to the share sheet; elsewhere it's copied. */
  private shareLabel = typeof navigator !== 'undefined' && 'share' in navigator && isTouchDevice() ? 'Share link' : 'Copy link';
  private codeOpen = false; // the front screen's "Join with code" box is open
  private scoreKey = '';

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
    this.net = el('div', 'net', this.root);
    this.pause = el('div', 'pause', this.root);
    this.results = el('div', 'results', this.root);
    this.feedEl = el('div', 'feed', this.root);
    for (let i = 0; i < MAX_PLAYERS; i++) {
      const t = el('div', 'nametag', this.root);
      const row = el('div', 'who-row', t);
      const av = el('span', 'avatar', row);
      av.append(document.createElement('img'));
      el('div', 'who', row);
      el('div', 'pips', t);
      this.tags.push(t);
    }
  }

  /** The front screen: name, create a match link or join one, the ready-up room, or practice. */
  showLobby(view: LobbyView) {
    this.lobbyWrap.style.display = 'flex';
    this.join.classList.add('lobby');
    this.score.style.display = 'none';
    this.tags.forEach((p) => (p.style.display = 'none'));
    this.net.style.display = 'none';
    // Re-render only when something other than the typed name changes, so the text box keeps focus.
    const key = JSON.stringify(view, (k, v) => (typeof v === 'function' || k === 'name' ? undefined : v));
    if (key === this.lobbyKey) return;
    this.lobbyKey = key;
    const btn = (id: string, label: string, primary = false) => `<button data-id="${id}" class="${primary ? 'primary' : ''}">${label}</button>`;
    const nameBox = (name: string, action: string, label: string) => `
      <label class="name-label" for="name">Your name</label>
      <input id="name" class="name" maxlength="${NAME_MAX + 4}" autocomplete="nickname" spellcheck="false" placeholder="Type a name" value="${escapeHtml(name)}" data-action="${action}" />
      <p class="name-error"></p>${btn(action, label, true)}`;
    // Front screen and invite: photo (tap to change) beside the name, colors underneath, then the main action.
    const profileBox = (name: string, action: string, label: string, color: number, photo: string | null) => `
      <div class="profile">
        <div class="me">${avatar(photo, name || '?', 'big pick', 'data-id="pickphoto" role="button" tabindex="0" title="Add or change your photo (optional)"')}
          ${photo ? '<button class="unphoto" data-id="removephoto" title="Remove photo" aria-label="Remove photo">✕</button>' : ''}</div>
        <div class="who"><input id="name" class="name" maxlength="${NAME_MAX + 4}" autocomplete="nickname" spellcheck="false" placeholder="Your name" aria-label="Your name" value="${escapeHtml(name)}" data-action="${action}" />
          ${swatches(color)}</div>
      </div>
      <p class="name-error"></p>${btn(action, label, true)}`;
    const footer = `<div class="foot"><button data-id="controls" class="linkish">Controls</button><button data-id="settings" class="linkish">Settings</button></div>`;
    let body = '';
    if (view.kind === 'menu') {
      body = `<p class="tag">Fast online sniper duels, 1v1 up to 4 players</p>
        ${profileBox(view.name, 'create', 'Create online match', view.color, view.photo)}
        <div class="row2">${btn('showcode', 'Join with code')}${btn('practice', 'Practice')}</div>
        <div class="link code-entry"${this.codeOpen ? '' : ' hidden'}><input class="code" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD EFGH" aria-label="Join code" />${btn('joincode', 'Join', true)}</div>
        ${view.message ? `<p class="hint warn">${escapeHtml(view.message)}</p>` : ''}${footer}`;
    } else if (view.kind === 'invite') {
      body = `<p class="tag invite">You've been invited to a match.</p>${profileBox(view.name, 'join', 'Join match', view.color, view.photo)}${btn('cancel', 'Back')}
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
        // A checkmark on the left says who is ready at a glance; the host and bots always are.
        const ready = !!s.name && (i === 0 || !!s.bot || (s.linked && s.ready));
        const check = !s.name || !s.linked ? 'wait' : ready ? 'on' : 'off';
        const mark = `<span class="check" data-state="${check}" aria-hidden="true">${ready ? '✓' : ''}</span>`;
        const role = i === 0 ? '<em class="role">host</em>' : s.bot ? '<em class="role">bot</em>' : '';
        const state = !s.name ? '<span class="wait">joining…</span>' : !s.linked ? '<span class="wait">connecting…</span>'
          : ready ? '<span class="ready">READY</span>' : '<span class="notready">NOT READY</span>';
        const remove = view.isHost && s.bot ? `<button class="x" data-id="removebot" data-slot="${i}" title="Remove bot" aria-label="Remove bot">✕</button>` : '';
        const pick = i === view.local ? swatches(s.color, view.slots.flatMap((o, k) => (o && k !== i ? [o.color] : []))) : '';
        const face = i === view.local
          ? avatar(view.photos[i] ?? null, s.name || view.name, 'pick', 'data-id="pickphoto" role="button" tabindex="0" title="Change your photo"')
          : avatar(view.photos[i] ?? null, s.bot ? 'Bot' : s.name || '?');
        return `<div class="slot${pick ? ' mine' : ''}${ready ? ' is-ready' : ''}" style="--c:${hex(PALETTE[s.color]?.hex ?? 0xffffff)}">${mark}${face}<b>${s.name ? escapeHtml(s.name) : '…'}</b>${you}${role}${level}${state}${remove}${pick}</div>`;
      };
      const me = view.local !== null ? view.slots[view.local] : null;
      let actions = '';
      if (!view.hostFound) {
        actions = '<p class="status"><span class="wait">Looking for the host…</span></p>';
      } else if (view.nameTaken) {
        actions = `<p class="hint warn">Someone in this match already uses that name. Pick another.</p>${nameBox(view.name, 'rename', 'Use this name')}`;
      } else if (view.isHost) {
        // The host is always ready and starts the match; guests ready up.
        const waiting = view.slots.filter((s, i) => s && i > 0 && !s.bot && (!s.ready || !s.linked)).length;
        actions = `<button data-id="start" class="primary start" ${view.canStart ? '' : 'disabled'}>Start match</button>`;
        actions += `<p class="hint">${filled < 2 ? 'Send the code or link to up to three friends.'
          : waiting ? `${filled - waiting} of ${filled} ready. Waiting for ${waiting === 1 ? 'a player' : `${waiting} players`}…` : 'Everyone is ready. Start when you like.'}</p>`;

      } else if (me) {
        actions = btn('ready', me.ready ? 'Not ready' : 'Ready', !me.ready);
        actions += `<p class="hint">${me.ready ? 'Waiting for the host to start…' : 'Ready up, then the host starts the match.'}</p>`;
      }
      const open = MAX_PLAYERS - filled;
      // Inviting, in one block at the top: the code to read out, and the link to send.
      const invite = view.code && open > 0 ? `<div class="invite-box"><div><p class="eyebrow">Join code</p>
          <p class="join-code">${escapeHtml(formatCode(view.code))}</p></div>
          ${view.link ? btn('copy', view.copied ? 'Copied ✓' : this.shareLabel, true) : ''}</div>` : '';
      // Open seats fold into one row; the host can fill one with a bot from there.
      const openRow = open > 0 ? `<div class="slot open-row"><span>${open === 1 ? '1 open seat' : `${open} open seats`}</span>
          ${view.isHost && view.hostFound ? '<button class="addbot" data-id="addbot">+ Add a bot</button>' : ''}</div>` : '';
      body = `${view.message ? `<p class="hint warn">${escapeHtml(view.message)}</p>` : ''}${invite}
        ${view.slots.map((_, i) => slot(i)).join('')}${openRow}${actions}
        <div class="foot"><button data-id="cancel" class="linkish">Leave</button></div>`;
    }
    const typedCode = this.join.querySelector<HTMLInputElement>('input.code')?.value; // keep a half-typed code across re-renders
    this.join.innerHTML = `<h1>SNIPEFIGHT</h1>${body}`;
    const codeInput = this.join.querySelector<HTMLInputElement>('input.code');
    if (codeInput && typedCode) codeInput.value = typedCode;
    this.join.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.id === 'joincode') { view.on('joincode', codeInput?.value ?? ''); return; }
      if (b.dataset.id === 'showcode') {
        this.codeOpen = !this.codeOpen;
        const box = this.join.querySelector<HTMLElement>('.code-entry')!;
        box.hidden = !this.codeOpen;
        if (this.codeOpen) codeInput?.focus();
        return;
      }
      if (b.dataset.id === 'controls') { this.lobbyWrap.classList.add('show-controls'); return; }
      const name = this.join.querySelector<HTMLInputElement>('input.name')?.value;
      view.on(b.dataset.id!, b.dataset.slot ?? name);
    }));
    codeInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') view.on('joincode', codeInput.value); });
    this.wirePhotoPicker(view.on);
    this.join.querySelector<HTMLInputElement>('.link input')?.addEventListener('focus', (e) => (e.target as HTMLInputElement).select());
    const input = this.join.querySelector<HTMLInputElement>('input.name');
    if (input) {
      const action = this.join.querySelector<HTMLButtonElement>(`button[data-id="${input.dataset.action}"]`)!;
      const err = this.join.querySelector<HTMLElement>('.name-error')!;
      const check = (showError: boolean) => {
        const e = nameError(input.value);
        action.disabled = !!e;
        err.textContent = showError && e && input.value.trim() ? e : '';
      };
      input.addEventListener('input', () => { check(true); view.on('name', input.value); });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !action.disabled) action.click(); });
      check(false);
      if (!input.value) input.focus();
    }
  }

  /** Anything with data-id="pickphoto" opens the file picker; the photo is shrunk here and handed on as a data URL. */
  private wirePhotoPicker(on: On) {
    const targets = this.join.querySelectorAll<HTMLElement>('[data-id="pickphoto"]');
    if (!targets.length) return;
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.hidden = true;
    this.join.append(file);
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      try { on('photo', await photoFromFile(f)); } catch (e) { on('photoerror', (e as Error).message); }
    });
    for (const t of targets) {
      t.addEventListener('click', () => file.click());
      if (t.tagName !== 'BUTTON') t.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
    }
  }

  /** End-of-match card: winner, final score and each player's stats. */
  setResults(r: { names: string[]; photos: (string | null)[]; state: GameState; rematch: string; on: (id: string) => void } | null) {
    this.results.style.display = r ? 'flex' : 'none';
    if (!r) { this.resultsKey = ''; return; }
    const { stats, score } = r.state;
    const n = score.length;
    const winner = score.indexOf(Math.max(...score));
    const key = JSON.stringify([r.names, score, stats, r.rematch, r.photos[winner] ?? null]);
    if (key === this.resultsKey) return;
    this.resultsKey = key;
    const pct = (i: number) => (stats.shots[i] ? `${Math.round((100 * stats.hits[i]) / stats.shots[i])}%` : '–');
    const col = (i: number) => `style="--c:${hex(PLAYER_COLORS[i])}"`;
    const rows: [string, (i: number) => string, boolean?][] = [
      ['Accuracy', pct, true],
      ['Shots landed', (i) => `${stats.hits[i]} / ${stats.shots[i]}`],
      ['Empowered hits', (i) => String(stats.charged[i])],
      ['Longest hit', (i) => (stats.hits[i] ? `${stats.longest[i].toFixed(1)} m` : '–')],
    ];
    let table: string;
    if (n === 2) {
      const row = ([label, f, main]: (typeof rows)[number]) =>
        `<tr class="${main ? 'main' : ''}"><td ${col(0)}>${f(0)}</td><th>${label}</th><td ${col(1)}>${f(1)}</td></tr>`;
      table = `<table>
        <tr class="who"><td ${col(0)}>${escapeHtml(r.names[0])}</td><th></th><td ${col(1)}>${escapeHtml(r.names[1])}</td></tr>
        ${rows.map(row).join('')}</table>`;
    } else {
      // Free-for-all: one column per player, best first.
      const order = [...score.keys()].sort((a, b) => score[b] - score[a] || stats.kills[b] - stats.kills[a]);
      const ffaRows: (typeof rows) = [['Rounds won', (i) => String(score[i]), true], ['Eliminations', (i) => String(stats.kills[i])], ...rows.slice(0, 1).map(([l, f]) => [l, f] as (typeof rows)[number]), ...rows.slice(1)];
      table = `<table class="ffa">
        <tr class="who"><th></th>${order.map((i) => `<td ${col(i)}>${escapeHtml(r.names[i])}</td>`).join('')}</tr>
        ${ffaRows.map(([label, f, main]) => `<tr class="${main ? 'main' : ''}"><th>${label}</th>${order.map((i) => `<td ${col(i)}>${f(i)}</td>`).join('')}</tr>`).join('')}</table>`;
    }
    this.results.innerHTML = `<div class="card${n > 2 ? ' wide' : ''}">
      ${r.photos[winner] ? `<div class="winner-photo" ${col(winner)}>${avatar(r.photos[winner], r.names[winner], 'winner')}</div>` : ''}
      <p class="eyebrow">MATCH OVER</p>
      <h1 ${col(winner)}>${escapeHtml(r.names[winner].toUpperCase())} ${r.names[winner].toUpperCase() === 'YOU' ? 'WIN' : 'WINS'}</h1>
      ${n === 2 ? `<div class="final"><span ${col(0)}>${score[0]}</span><i>–</i><span ${col(1)}>${score[1]}</span></div>` : ''}
      ${table}
      <div class="actions"><button data-id="again" class="primary">Play again</button><button data-id="leave">Leave</button></div>
      ${r.rematch ? `<p class="hint">${escapeHtml(r.rematch)}</p>` : ''}</div>`;
    const on = r.on;
    this.results.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) => b.addEventListener('click', () => on(b.dataset.id!)));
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
  setPause(view: { note: string; on: (id: string) => void } | null) {
    this.pause.style.display = view ? 'flex' : 'none';
    if (!view) { this.pauseKey = null; return; }
    if (this.pauseKey === view.note) return;
    this.pauseKey = view.note;
    this.pause.innerHTML = `<div class="card"><h1>MENU</h1>${view.note ? `<p class="hint">${escapeHtml(view.note)}</p>` : ''}
      <button data-id="resume" class="primary">Resume</button><button data-id="settings">Settings</button><button data-id="leave">Leave match</button></div>
      <div class="controls"></div>`;
    this.wireControls(this.pause.querySelector<HTMLElement>('.controls')!);
    this.pause.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) => b.addEventListener('click', () => view.on(b.dataset.id!)));
  }

  private wireControls(box: HTMLElement) {
    box.innerHTML = controlsHtml();
    box.querySelectorAll<HTMLButtonElement>('[data-scheme]').forEach((b) => b.addEventListener('click', () => {
      this.schemePicked = true;
      try { localStorage.setItem(SCHEME_KEY, b.dataset.scheme!); } catch { /* not saved */ }
      this.setControlScheme(b.dataset.scheme as ControlScheme, true);
    }));
    this.controlBoxes = this.controlBoxes.filter((b) => b.isConnected).concat(box);
    this.applyScheme();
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

  hideJoin() {
    this.lobbyKey = '';
    this.scoreKey = '';
    this.feedEl.replaceChildren();
    this.lobbyWrap.style.display = 'none';
    this.score.style.display = 'flex';
  }

  flash(text: string, sub = '', seconds = 1.2, now = performance.now()) {
    this.banner.textContent = text;
    this.sub.textContent = sub;
    this.banner.classList.remove('pop'); void this.banner.offsetWidth; this.banner.classList.add('pop');
    this.bannerUntil = now + seconds * 1000;
  }

  update(state: GameState, toScreen: (x: number, y: number, z: number) => { x: number; y: number }, labels: string[], photos: (string | null)[] = []) {
    const now = performance.now();
    const visible = now < this.bannerUntil;
    this.banner.style.opacity = this.sub.style.opacity = visible ? '1' : '0';

    const dots = (n: number, c: number) => Array.from({ length: config.roundsToWin }, (_, i) =>
      `<span class="dot" style="--c:${hex(c)}" data-on="${i < n}"></span>`).join('');
    const n = state.players.length;
    const name = (i: number) => `<span class="name">${escapeHtml(labels[i] ?? '')}</span>`;
    let html: string;
    if (n === 2) {
      // A duel: one player each side of the round, facing each other.
      const side = (i: number, right: boolean) => `<div class="side" style="--c:${hex(PLAYER_COLORS[i])}">${right
        ? `${dots(state.score[i], PLAYER_COLORS[i])} ${name(i)}` : `${name(i)} ${dots(state.score[i], PLAYER_COLORS[i])}`}</div>`;
      html = `${side(0, false)}<div class="round">ROUND ${state.round}</div>${side(1, true)}`;
    } else {
      // Free-for-all: the round first, then every player the same way, so nobody looks paired up.
      html = `<div class="round">ROUND ${state.round}<small>FIRST TO ${config.roundsToWin}</small></div>${state.players.map((p) =>
        `<div class="side${p.hp > 0 ? '' : ' out'}" style="--c:${hex(PLAYER_COLORS[p.id])}">${name(p.id)} ${dots(state.score[p.id], PLAYER_COLORS[p.id])}</div>`).join('')}`;
    }
    if (this.scoreKey !== html) { this.scoreKey = html; this.score.innerHTML = html; }
    this.score.style.display = state.sandbox ? 'none' : 'flex'; // the practice sandbox has no rounds
    this.score.classList.toggle('many', n > 2);

    this.tags.forEach((el, i) => { if (i >= n) el.style.display = 'none'; });
    state.players.forEach((p, i) => {
      const s = toScreen(p.x, 2.2, p.z);
      const el = this.tags[i];
      // Someone knocked out of a free-for-all round has no body to hang a tag over.
      el.style.display = p.hp > 0 || (n === 2 && !state.sandbox) ? 'flex' : 'none';
      el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -100%)`;
      el.style.setProperty('--c', hex(PLAYER_COLORS[i]));
      const [row, pips] = el.children as unknown as HTMLElement[];
      const [av, who] = row.children as unknown as HTMLElement[];
      const label = labels[i] ?? '';
      if (who.textContent !== label) who.textContent = label;
      const photo = photos[i] ?? null;
      av.style.display = photo ? '' : 'none';
      const img = av.firstElementChild as HTMLImageElement;
      if (photo && img.getAttribute('src') !== photo) img.src = photo;
      const html = Array.from({ length: config.maxHp }, (_, h) => `<span data-on="${h < p.hp}"></span>`).join('');
      if (pips.innerHTML !== html) pips.innerHTML = html;
    });
  }
}

function el(tag: string, cls: string, parent: HTMLElement) {
  const e = document.createElement(tag);
  e.className = cls;
  parent.appendChild(e);
  return e;
}
