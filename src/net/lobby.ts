import type { Config } from '../config';
import { cleanRules, DEFAULT_RULES, MAX_PLAYERS, type MatchRules } from '../sim/types';
import { PROTOCOL_VERSION, type BotLevelName, type NetMessage, type StartSlot, type WireSlot } from './channel';
import type { Mesh } from './mesh';
import { cleanName, nameError, sameName } from './names';
import { freeColor, isColor } from '../colors';
import { cleanSkin, isSkin } from '../skins';
import { balanceTeams, TEAM_DEAL } from '../sim/teams';
import { isNativeApp } from '../native';

export interface MatchSetup {
  seed: number;
  config: Config;
  rules: MatchRules; // the host's pick, the same on every peer
  slots: StartSlot[]; // players in slot order, each with their palette color
  self: string;
  host: string;
  local: number; // this peer's own slot
}

/** A seat. `linked`: connected to every other player (always true for the host and bots). */
export type LobbySlot = WireSlot;

export interface LobbyState {
  local: number | null; // our seat, null until the host gives us one
  slots: (LobbySlot | null)[]; // MAX_PLAYERS seats; slot 0 is the host
  nameTaken: boolean; // our name matches someone else's: pick another
  hostFound: boolean; // guests: the host answered
  rules: MatchRules; // the host's pick (guests see it, only the host changes it)
}

export interface LobbyCallbacks {
  onState(s: LobbyState): void;
  onStart(setup: MatchSetup): void;
  onError(why: string, full?: boolean): void;
}

/** Bots get ordinary first names (yusef 2026-12-03); in a match they show as "Name (bot)". */
export const BOT_NAMES = [
  'Marcus', 'Jade', 'Tobi', 'Elena', 'Ravi', 'Nora', 'Diego', 'Mei', 'Sam', 'Priya', 'Owen', 'Lena',
  'Kofi', 'Ines', 'Hugo', 'Zara', 'Felix', 'Amara', 'Theo', 'Yuki', 'Mateo', 'Sofia', 'Jonah', 'Leila',
];
/** A random bot name nobody in `taken` uses. */
export const pickBotName = (taken: string[], rand: () => number = Math.random) => {
  const free = BOT_NAMES.filter((n) => !taken.some((t) => sameName(t, n)));
  return free.length ? free[Math.floor(rand() * free.length)] : `Bot ${taken.length + 1}`;
};
export const FULL_MESSAGE = 'This match already has six players. Ask for a new link, or create your own match.';
export const PLAYING_MESSAGE = 'That match has already started. Ask for a new link, or create your own match.';

/**
 * The pre-match room for up to six players. The player who created the link
 * hosts and owns the room: the seats, names, bots, and the match start
 * (seed + config). There is no ready-up (yusef 2026-12-05): the host starts
 * whenever they like, once every guest has a name and is connected to every
 * other guest. Guests only propose their name. Bots are played by the host's browser.
 */
export class MatchLobby {
  readonly state: LobbyState = { local: null, slots: Array(MAX_PLAYERS).fill(null), nameTaken: false, hostFound: false, rules: { ...DEFAULT_RULES } };
  private hostId: string | null = null;
  private started = false;
  private closed = false;
  private seed = (Math.random() * 2 ** 31) | 0;
  private links = new Map<string, string[]>(); // host: each guest's direct connections
  private gone = new Set<string>(); // host: guests that said go
  private startMsg: NetMessage | null = null;
  private timers: ReturnType<typeof setInterval>[] = [];
  private name: string;
  private unsub: () => void;

  constructor(private mesh: Mesh, private opts: { creator: boolean; name: string; config: Config; color?: number; skin?: string; rules?: MatchRules; lateJoin?: boolean }, private cb: LobbyCallbacks) {
    this.name = cleanName(opts.name);
    this.unsub = mesh.onMessage((from, m) => this.receive(from, m));
    // The mesh can't unsubscribe these, so a closed room ignores them (a rejoin closes the room and plays on).
    mesh.onPeerJoin((id) => { if (this.closed) return; this.hello(id); this.reportLinks(); if (this.isHost) this.broadcast(); });
    mesh.onPeerLeave((id) => { if (!this.closed) this.left(id); });
    if (opts.creator) {
      this.state.rules = cleanRules(opts.rules ?? DEFAULT_RULES);
      this.hostId = mesh.selfId;
      this.state.local = 0;
      this.state.hostFound = true;
      this.state.slots[0] = { name: this.name, peer: mesh.selfId, bot: null, linked: true, color: freeColor([], opts.color ?? 0), skin: cleanSkin(opts.skin) };
      this.dealTeams();
    }
    for (const id of mesh.peers()) this.hello(id);
    // Say hello again now and then until a host answers (a message can pass a peer that is still connecting).
    this.timers.push(setInterval(() => { if (!this.hostId) for (const id of mesh.peers()) this.hello(id); }, 1000));
    queueMicrotask(() => this.emit());
  }

  get isHost() { return this.opts.creator; }
  get host() { return this.hostId; }
  private get humans() { return this.state.slots.filter((s): s is LobbySlot => !!s && !s.bot); }
  get filled() { return this.state.slots.filter(Boolean).length; }
  get canStart() {
    if (!this.isHost || this.started || this.filled < 2) return false;
    // A team match needs at least two teams with someone on them.
    if (this.state.rules.teams && new Set(this.state.slots.flatMap((s) => (s ? [s.team ?? 0] : []))).size < 2) return false;
    return this.state.slots.every((s) => !s || (!!s.name && s.linked));
  }

  stop() { this.timers.forEach(clearInterval); this.timers = []; }
  /** Stop listening entirely (leaving the room). */
  close() { this.closed = true; this.stop(); this.unsub(); }

  /** Guest only: try another name after the host refused one. */
  rename(name: string) {
    this.name = cleanName(name);
    this.state.nameTaken = false;
    if (this.hostId) this.mesh.sendReliable(this.hostId, { t: 'rename', name: this.name });
    this.emit();
  }

  /** Pick our color. The host takes it if nobody else has it; a guest asks the host. */
  setColor(color: number) {
    if (!isColor(color) || this.state.local === null || this.started) return;
    this.opts.color = color;
    if (this.isHost) { this.takeColor(this.mesh.selfId, color); return; }
    if (this.hostId) this.mesh.sendReliable(this.hostId, { t: 'color', color });
  }

  /** Pick our skin. Anyone can wear any skin, so the host just passes it on. */
  setSkin(skin: string) {
    if (!isSkin(skin) || this.state.local === null || this.started) return;
    this.opts.skin = skin;
    if (this.isHost) { this.takeSkin(this.mesh.selfId, skin); return; }
    if (this.hostId) this.mesh.sendReliable(this.hostId, { t: 'skin', skin });
  }

  /** Host: dress a player in the skin they picked. */
  private takeSkin(peer: string, skin: unknown) {
    const i = this.state.slots.findIndex((s) => s?.peer === peer);
    if (i < 0 || !isSkin(skin)) return;
    this.state.slots[i]!.skin = skin;
    this.broadcast();
  }

  private takenColors(except: number) { return this.state.slots.flatMap((s, i) => (s && i !== except ? [s.color] : [])); }

  /** Host: give a player the color they asked for, unless someone else has it. */
  private takeColor(peer: string, color: unknown) {
    const i = this.state.slots.findIndex((s) => s?.peer === peer);
    if (i < 0 || !isColor(color) || this.takenColors(i).includes(color)) { this.broadcast(); return; }
    this.state.slots[i]!.color = color;
    this.broadcast();
  }

  /** Host: change the match rules. Everyone in the room sees them; the match start carries them. */
  setRules(rules: MatchRules) {
    if (!this.isHost || this.started) return;
    const before = this.state.rules.teams ?? 0;
    this.state.rules = cleanRules({ ...rules, team: undefined, bots: undefined, vote: undefined });
    // Turning Teams on deals everyone out, alternating Red and Blue by seat; then they pick.
    if ((this.state.rules.teams ?? 0) !== before) this.dealTeams(true);
    this.broadcast();
  }

  /** Host: give every seat a team (keeping picks unless `fresh`), or clear them in a free-for-all. */
  private dealTeams(fresh = false) {
    const count = this.state.rules.teams ?? 0;
    const seats = this.state.slots;
    if (!count) { seats.forEach((s) => { if (s) delete s.team; }); return; }
    const wanted = seats.filter(Boolean).map((s, k) => (fresh ? k % TEAM_DEAL : s!.team));
    const teams = balanceTeams(wanted, count, TEAM_DEAL);
    let k = 0;
    seats.forEach((s) => { if (s) s.team = teams[k++]; });
  }

  /** Switch a seat's team: the host can move anyone, a guest asks for their own seat. */
  setTeam(slot: number, team: number) {
    const count = this.state.rules.teams ?? 0;
    if (this.started || !count || !Number.isInteger(team) || team < 0 || team >= count) return;
    if (this.isHost) {
      const s = this.state.slots[slot];
      if (!s) return;
      s.team = team;
      this.broadcast();
    } else if (slot === this.state.local && this.hostId) {
      this.mesh.sendReliable(this.hostId, { t: 'team', team });
    }
  }

  /** Host: fill the first free seat with a bot this browser plays. */
  addBot(level: BotLevelName) {
    if (!this.isHost || this.started) return;
    const i = this.state.slots.findIndex((s) => !s);
    if (i < 0) return;
    const name = pickBotName(this.state.slots.flatMap((s) => (s?.name ? [s.name] : [])));
    this.state.slots[i] = { name, peer: null, bot: level, linked: true, color: freeColor(this.takenColors(i), i) };
    this.dealTeams();
    this.broadcast();
  }

  /** Host: empty a bot's seat. */
  removeBot(i: number) {
    if (!this.isHost || this.started || !this.state.slots[i]?.bot) return;
    this.state.slots[i] = null;
    this.compact();
    this.broadcast();
  }

  /** Host only, whenever they like (everyone joined and connected). */
  start() {
    if (!this.canStart) return;
    this.started = true;
    // Seats are packed in order, so a 3-player match is slots 0..2.
    const seated = this.state.slots.filter((s): s is LobbySlot => !!s);
    const slots: StartSlot[] = seated.map((s) => ({ name: s.name, owner: s.bot ? this.mesh.selfId : s.peer!, bot: s.bot, color: s.color, skin: cleanSkin(s.skin) }));
    // A team match carries each player's team (by slot) in the rules, so the sim knows who's on whose side.
    // Bots sit out the Blitz map votes: their seats go in the rules too.
    const bots = seated.flatMap((s, i) => (s.bot ? [i] : []));
    const rules: MatchRules = { ...this.state.rules, ...(this.state.rules.teams ? { team: seated.map((s) => s.team ?? 0) } : {}), ...(bots.length ? { bots } : {}), ...(this.state.rules.mode === 'blitz' ? { vote: true } : {}) };
    this.startMsg = { t: 'start', v: PROTOCOL_VERSION, seed: this.seed, config: this.opts.config, rules, slots };
    this.gone.clear();
    const send = () => { for (const h of this.humans) if (h.peer !== this.mesh.selfId && !this.gone.has(h.peer!)) this.mesh.sendReliable(h.peer!, this.startMsg!); };
    send();
    this.timers.push(setInterval(send, 500));
    this.maybeGo();
  }

  private hello(to: string) {
    this.mesh.sendReliable(to, { t: 'hello', v: PROTOCOL_VERSION, host: this.opts.creator, name: this.name, color: this.opts.color, skin: this.opts.skin });
  }

  private emit() {
    this.cb.onState({ ...this.state, slots: this.state.slots.map((s) => (s ? { ...s } : null)) });
  }

  /** Host: send the seats to every guest. */
  private broadcast() {
    this.refresh();
    const slots: (WireSlot | null)[] = this.state.slots.map((s) => (s ? { ...s } : null));
    const rules = { ...this.state.rules };
    for (const h of this.humans) if (h.peer !== this.mesh.selfId) this.mesh.sendReliable(h.peer!, { t: 'lobby', slots, rules });
    this.emit();
  }

  /** Host: work out which guests are connected to everyone (from their reports and our own links). */
  private refresh() {
    if (!this.isHost) return;
    const mine = new Set(this.mesh.peers());
    const guests = this.humans.map((h) => h.peer!).filter((p) => p !== this.mesh.selfId);
    for (const s of this.state.slots) {
      if (!s || s.bot || s.peer === this.mesh.selfId) { if (s) s.linked = true; continue; }
      const theirs = new Set(this.links.get(s.peer!) ?? []);
      s.linked = mine.has(s.peer!) && guests.every((p) => p === s.peer || theirs.has(p));
    }
  }

  /** Host: close gaps so seats (and colors) stay in join order. */
  private compact() {
    const filled = this.state.slots.filter(Boolean);
    this.state.slots = Array.from({ length: MAX_PLAYERS }, (_, i) => filled[i] ?? null);
  }

  /** Guest: tell the host who we can reach directly. */
  private reportLinks() {
    if (this.hostId && !this.isHost) this.mesh.sendReliable(this.hostId, { t: 'mesh', peers: this.mesh.peers() });
  }

  /** Host: accept or refuse a guest's proposed name. */
  private takeName(peer: string, raw: string) {
    const i = this.state.slots.findIndex((s) => s?.peer === peer);
    if (i < 0) return;
    const n = cleanName(raw);
    const taken = this.state.slots.some((s, k) => k !== i && s?.name && sameName(s.name, n));
    const slot = this.state.slots[i]!;
    if (nameError(n) || taken) {
      slot.name = '';
      this.mesh.sendReliable(peer, { t: 'nameTaken' });
    } else {
      slot.name = n;
    }
    this.broadcast();
  }

  private left(id: string) {
    if (this.isHost) {
      this.links.delete(id);
      const i = this.state.slots.findIndex((s) => s?.peer === id);
      if (i >= 0 && !this.started) { this.state.slots[i] = null; this.compact(); }
      this.broadcast();
      this.maybeGo();
    } else if (id === this.hostId) {
      if (!this.started) { this.close(); this.cb.onError(`${this.state.slots[0]?.name || 'The host'} left, so the match was closed.`); }
    } else {
      this.reportLinks();
    }
  }

  private maybeGo() {
    if (!this.isHost || !this.startMsg || this.timers.length === 0) return;
    if (!this.humans.every((h) => h.peer === this.mesh.selfId || this.gone.has(h.peer!) || !this.mesh.peers().includes(h.peer!))) return;
    this.stop();
    const m = this.startMsg as Extract<NetMessage, { t: 'start' }>;
    this.cb.onStart({ seed: m.seed, config: m.config, rules: cleanRules(m.rules), slots: m.slots, self: this.mesh.selfId, host: this.mesh.selfId, local: 0 });
  }

  private receive(from: string, m: NetMessage) {
    switch (m.t) {
      case 'hello': {
        if (m.v !== PROTOCOL_VERSION) {
          // The host stays put; a guest on another version is told by the host's hello.
          if (!this.isHost && m.host) { this.close(); this.cb.onError(versionMismatchText(m.v > PROTOCOL_VERSION, isNativeApp())); }
          return;
        }
        if (!this.isHost) {
          if (m.host && !this.hostId) {
            this.hostId = from;
            this.state.hostFound = true;
            this.hello(from); // make sure the host has ours
            this.reportLinks();
            this.emit();
          }
          return;
        }
        // A running match: main.ts offers a free seat (a rejoin) or turns them away.
        if (this.started) { if (!this.opts.lateJoin) this.mesh.sendReliable(from, { t: 'full', playing: true }); return; }
        if (!this.state.slots.some((s) => s?.peer === from)) {
          const i = this.state.slots.findIndex((s) => !s);
          if (i < 0) { this.mesh.sendReliable(from, { t: 'full' }); return; }
          this.state.slots[i] = { name: '', peer: from, bot: null, linked: false, color: freeColor(this.takenColors(i), m.color ?? i), skin: cleanSkin(m.skin) };
          this.dealTeams();
        }
        this.takeName(from, m.name);
        return;
      }
      case 'rename':
        if (this.isHost && !this.started) this.takeName(from, m.name);
        return;
      case 'color':
        if (this.isHost && !this.started) this.takeColor(from, m.color);
        return;
      case 'skin':
        if (this.isHost && !this.started) this.takeSkin(from, m.skin);
        return;
      case 'team': {
        const i = this.state.slots.findIndex((s) => s?.peer === from);
        if (this.isHost && i >= 0) this.setTeam(i, Number(m.team));
        return;
      }
      case 'mesh':
        if (this.isHost && Array.isArray(m.peers)) { this.links.set(from, m.peers.map(String)); this.broadcast(); }
        return;
      case 'nameTaken':
        if (from === this.hostId) { this.state.nameTaken = true; this.emit(); }
        return;
      case 'full':
        if (from === this.hostId || (!this.hostId && !this.isHost)) { this.close(); this.cb.onError(m.playing ? PLAYING_MESSAGE : FULL_MESSAGE, true); }
        return;
      case 'lobby': {
        if (from !== this.hostId || this.isHost || !Array.isArray(m.slots)) return;
        // Never trust the other side's strings: show nothing for a name that breaks the rules.
        this.state.slots = Array.from({ length: MAX_PLAYERS }, (_, i) => {
          const s = m.slots[i];
          if (!s) return null;
          const name = s.name && !nameError(s.name) ? cleanName(s.name) : '';
          return { name, peer: s.peer ? String(s.peer) : null, bot: s.bot ? (['easy', 'normal', 'hard'].includes(s.bot) ? s.bot : 'normal') : null, linked: !!s.linked, color: isColor(s.color) ? s.color : i, skin: cleanSkin(s.skin),
            ...(Number.isInteger(s.team) && s.team! >= 0 && s.team! < 3 ? { team: s.team } : {}) };
        });
        this.state.rules = cleanRules(m.rules);
        const i = this.state.slots.findIndex((s) => s?.peer === this.mesh.selfId);
        this.state.local = i >= 0 ? i : null;
        if (i >= 0 && this.state.slots[i]!.name) this.state.nameTaken = false;
        this.emit();
        return;
      }
      case 'start': {
        if (from !== this.hostId || this.isHost) return;
        this.mesh.sendReliable(from, { t: 'go' });
        if (this.started) return;
        const local = m.slots.findIndex((s) => s.owner === this.mesh.selfId && !s.bot);
        if (local < 0) return;
        this.started = true;
        this.stop();
        const slots = m.slots.slice(0, MAX_PLAYERS).map((s, i) => ({
          name: s.name && !nameError(s.name) ? cleanName(s.name) : `Player ${i + 1}`, owner: String(s.owner), bot: s.bot, color: isColor(s.color) ? s.color : i, skin: cleanSkin(s.skin),
        }));
        this.cb.onStart({ seed: m.seed, config: m.config, rules: cleanRules(m.rules), slots, self: this.mesh.selfId, host: from, local });
        return;
      }
      case 'go':
        if (this.isHost && this.startMsg) { this.gone.add(from); this.maybeGo(); }
        return;
    }
  }
}

/** Joining a host on another version of the game: say who has to update, in words that fit a web page or an installed app. */
export function versionMismatchText(hostNewer: boolean, inApp: boolean): string {
  if (hostNewer) return inApp
    ? 'This match is on a newer version of Snipefight. Update the app, then join again.'
    : 'This match is on a newer version of Snipefight. Reload the page, then join again.';
  return 'The host is on an older version of Snipefight. They need to update the app or reload the page, then you can join.';
}
