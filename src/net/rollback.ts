import { config as defaultConfig, type Config } from '../config';
import { step } from '../sim/sim';
import { emptyCommand, type Command, type GameState, type SimEvent } from '../sim/types';
import type { NetMessage } from './channel';
import { decodeCommand, EMPTY_WIRE, encodeCommand, wireEq, type WireCmd } from './codec';
import type { Mesh } from './mesh';
import { cloneState, hashState } from './snapshot';
import { packState, unpackState } from './stateWire';

/**
 * Rollback netcode for 2 to 4 players over a full mesh (the GGPO model).
 *
 * Every peer runs the full deterministic sim. Each tick a peer:
 *  1. stamps its own players' inputs for frame `frame + inputDelay` and sends
 *     them straight to every other peer,
 *  2. simulates the next frame with every other player's real input when it
 *     has arrived, or a prediction (their last known input) when it has not,
 *  3. when a real input arrives that differs from what was predicted, rewinds
 *     to that frame and re-simulates up to the present.
 *
 * Nobody waits for the network until they run `maxPrediction` frames ahead of
 * the slowest player's inputs. Hitscan shots are resolved inside the sim on
 * the frame they were fired, so the shooter's laser is the truth.
 *
 * Keeping one bad connection from ruining the match for everyone:
 *  - Input delay is per peer. A peer whose links are all slow (the laggy one)
 *    takes up to `maxSelfDelay` frames of delay itself, so the others rarely
 *    have to guess its inputs. A peer with just one slow link stays at
 *    `maxInputDelay` or below.
 *  - Time sync only slows a peer that runs ahead of the others' clocks.
 *  - The host drops a player whose inputs keep the others waiting (or who
 *    went silent or left). From an agreed frame on, the host plays that slot
 *    with a bot, and every peer rolls back to that frame. The drop list rides
 *    on every host message, so all peers apply the same drops at the same frames.
 *
 * Seats: every slot has an owner timeline. A takeover ([slot, frame, owner, human]) says
 * who sends that slot's inputs from a frame on: the host with a bot (a drop), or a player
 * who rejoined. The host keeps the list and sends it reliably ('seats'); everyone builds the
 * same timelines from it.
 *
 * Keeping a match alive when things go wrong:
 *  - Host leaves: the remaining peers all pick the same new host (the lowest seat still held
 *    by a player), and it takes over the old host's seats and bots like any drop.
 *  - Desync: the host compares state hashes with every peer. A peer that differs gets the
 *    host's state at a fully confirmed frame ('state', ~7 KB) and re-simulates from there.
 *  - Rejoin: a player who comes back (same link) gets a seat that a bot is playing. The host
 *    sends them a confirmed state and a takeover a moment ahead; they catch up and play on.
 */

/** From `frame` on, `owner` sends slot `slot`'s inputs; `human` 1 = its own player, 0 = a bot it runs. */
export type Takeover = [slot: number, frame: number, owner: string, human: number];
interface Seat { from: number; owner: string; human: boolean }
/** Frames between a rejoin being granted and the player taking their seat: time to connect and catch up. */
export const REJOIN_LEAD = 90;

export interface RollbackOptions {
  inputDelay?: number; // starting frames of local input delay
  /** Most input delay a peer takes because of one slow link. */
  maxInputDelay?: number;
  /** Most input delay a peer takes when its links to everyone are slow (it's the laggy one). */
  maxSelfDelay?: number;
  maxPrediction?: number; // frames we may run ahead of the slowest confirmed input before waiting
  hashInterval?: number; // frames between desync checks
  /** Host only: replace players who stall the match or go silent with a bot. */
  dropLaggers?: boolean;
  /** Seconds of waiting on one player (inside a short window) before they are dropped. */
  dropAfterStall?: number;
  /** Seconds without a packet before a player is dropped. */
  dropAfterSilence?: number;
  /** The same for a player who said their app went to the background (a phone suspends the page). */
  dropAfterAway?: number;
  /** Seconds at the start of a match when nobody is dropped for being slow (browsers are still loading). */
  dropGrace?: number;
  /** Rejoining a running match: the seat list the host sent. The initial state is the host's, at its tick. */
  resume?: { takeovers: Takeover[] };
  /** Run up to 4 extra frames a tick while far behind the others (a rejoin, a throttled tab). Default on. */
  catchUp?: boolean;
  clock?: () => number; // ms; injectable for tests
}

export interface SessionSetup {
  self: string; // this peer's id
  host: string; // the peer that decides drops
  owners: string[]; // per player slot: the peer that sends its inputs at the start
  local: number; // the slot this peer's human plays, or -1
  bots?: boolean[]; // per slot: a bot from the start (its owner, the host, plays it)
}

export interface PeerStats { id: string; rttMs: number; lastHeardMs: number; inputDelay: number }

export interface NetStats {
  rttMs: number; // worst round trip to any peer still in the match
  rollbackFrames: number; // depth of the last rollback
  rollbacks: number; // total rollbacks so far
  rollbacksPerSec: number;
  stalled: boolean;
  waitingFor: number | null; // slot whose inputs we are waiting on
  advantage: number; // frames we are ahead of the furthest-behind peer (smoothed)
  desyncFrame: number | null;
  lastHeardMs: number; // longest silence of a peer still in the match
  inputDelay: number; // frames of local input delay right now
  stalls: number; // ticks spent waiting for inputs
  droppedSelf: boolean; // the host replaced us with a bot
  drops: number;
  resyncs: number; // host: states sent to repair a peer; others: repairs received
}

interface Peer {
  id: string;
  ack: number[]; // what they have confirmed, per slot
  d: number; // drops they have applied
  frame: number; frameAt: number; // their last reported frame and when we heard it
  ts: number; tsAt: number; // their last clock stamp, for the rtt echo
  rtt: number;
  heardAt: number;
  advantage: number;
  hashes: Map<number, number>;
  inputDelay: number;
  known: boolean; // heard from at least once (a peer that joins mid-match isn't sent inputs before)
  late: boolean; // joined mid-match (a rejoin): dropped if it goes silent, even in a duel
  badFrame: number | null; // newest hash frame where our states differed (host <-> this peer)
  resyncAt: number; // host: when we last sent this peer a state
  away: boolean; // said its app went to the background
}

/**
 * An event's identity for firing it once across rollbacks: its frame, type, player, and for events with no
 * player the sub-kind and slot (the Experiment's 'hit' and 'die' land on the same tick; several zombies act at
 * once), plus how many such events came before it on that frame.
 */
const keyOf = (frame: number, e: SimEvent, seen: Map<string, number>) => {
  const base = `${frame}:${e.type}:${'player' in e ? e.player : ''}:${'what' in e ? e.what : ''}:${'i' in e ? e.i : ''}`;
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  return n ? `${base}#${n}` : base;
};
/** Frames of history kept for rolling back past confirmed inputs (a drop can rewind to an agreed frame). */
const SNAP_KEEP = 180;

export class RollbackSession {
  state: GameState;
  /** Player positions one frame before `state`, for render interpolation. */
  prevPositions: { x: number; z: number }[];
  readonly local: number;
  readonly self: string;
  readonly stats: NetStats = {
    rttMs: 0, rollbackFrames: 0, rollbacks: 0, rollbacksPerSec: 0, stalled: false, waitingFor: null, advantage: 0,
    desyncFrame: null, lastHeardMs: 0, inputDelay: 0, stalls: 0, droppedSelf: false, drops: 0, resyncs: 0,
  };
  /** The original owner of each slot (owners after a takeover: see ownerAt). */
  readonly owners: string[];
  /** The peer that decides drops and repairs desyncs. Changes when the host leaves. */
  host: string;
  /** [slot, frame] of every player a bot took over, in order. */
  drops: [number, number][] = [];
  /** Every seat change so far, as the host announced them. */
  takeovers: Takeover[] = [];
  /** The last time this tab stopped running for a while (a frozen or suspended page, a long block): how long, and when it woke. */
  lastFreeze: { ms: number; at: number } | null = null;
  /** Host: nobody is dropped for being slow or silent (the results are up and every browser is making its highlight reel). */
  holdDrops = false;
  private lastTickAt = 0;

  private n: number;
  private cfg: Config;
  private inputDelay: number;
  private minInputDelay: number;
  private maxInputDelay: number;
  private maxSelfDelay: number;
  private delayCooldown = 0;
  private bots: boolean[];
  private seats: Seat[][]; // per slot: who sends its inputs from which frame (see Takeover)
  private gone = new Set<string>(); // peers that left the room
  private seatsDirty = false; // host: the seat list changed, send it now
  private forced: { f: number; st: GameState } | null = null; // the host's state at frame f (a desync repair)
  private brokenAt: number | null = null; // a rollback we couldn't do: our state is wrong from here
  private stampedTo: number;
  private readonly base: number; // the first frame this session simulated (0, or a rejoin's starting state) // newest frame stamped for our own slots
  private latched = { fire: false, roll: false, start: false, next: 0 }; // presses seen on ticks that stamped nothing
  private maxPrediction: number;
  private hashInterval: number;
  private nextHashFrame: number;
  private inputs: Map<number, WireCmd>[];
  private confirmed: number[]; // per slot: highest contiguous frame with a real input
  private predicted: Map<number, WireCmd>[];
  private snapshots = new Map<number, GameState>(); // state at the start of each frame
  private peers = new Map<string, Peer>();
  private rollbackFrom = Infinity;
  private fired = new Set<string>();
  private latestLocalHash: [number, number] | undefined;
  private skipCooldown = 0;
  private rollbackTimes: number[] = [];
  private stallScore: number[]; // host: recent ticks someone waited on each slot
  private readonly startedAt: number;
  private opts: RollbackOptions;
  private clock: () => number;
  private unsubscribe: () => void;
  /** Inputs each frame was last simulated with (`?debug` keeps them all; the highlight recorder takes settled frames out as it goes). */
  history: Map<number, WireCmd[]> | null = null;
  readonly hashes = { local: new Map<number, number>(), remote: new Map<number, number>() };

  constructor(initial: GameState, setup: SessionSetup, private mesh: Mesh, cfg: Config = defaultConfig, opts: RollbackOptions = {}) {
    this.state = initial;
    this.n = initial.players.length;
    this.local = setup.local;
    this.self = setup.self;
    this.host = setup.host;
    this.owners = [...setup.owners];
    this.bots = setup.owners.map((_, s) => !!setup.bots?.[s]);
    this.cfg = cfg;
    this.opts = opts;
    this.inputDelay = this.minInputDelay = opts.inputDelay ?? 2;
    this.maxInputDelay = Math.max(this.inputDelay, opts.maxInputDelay ?? 4);
    this.maxSelfDelay = Math.max(this.maxInputDelay, opts.maxSelfDelay ?? 7);
    this.stats.inputDelay = this.inputDelay;
    // 12 frames (200 ms) of guessing before the game waits: a short freeze is worse than a correction.
    this.maxPrediction = opts.maxPrediction ?? 12;
    this.hashInterval = opts.hashInterval ?? 60;
    const base = initial.tick;
    this.base = base;
    this.nextHashFrame = Math.max(1, Math.ceil(base / this.hashInterval)) * this.hashInterval;
    this.clock = opts.clock ?? (() => performance.now());
    this.prevPositions = initial.players.map((p) => ({ x: p.x, z: p.z }));
    this.inputs = Array.from({ length: this.n }, () => new Map());
    this.predicted = Array.from({ length: this.n }, () => new Map());
    this.stallScore = Array(this.n).fill(0);
    this.seats = this.owners.map((o, s) => [{ from: -Infinity, owner: o, human: !this.bots[s] }]);
    const now = this.clock();
    this.startedAt = now;
    if (base === 0) {
      // The first inputDelay frames have no input yet: everyone agrees they are empty.
      for (const m of this.inputs) for (let f = 0; f < this.inputDelay; f++) m.set(f, EMPTY_WIRE);
      this.confirmed = Array(this.n).fill(this.inputDelay - 1);
      this.stampedTo = this.inputDelay - 1;
    } else {
      // Rejoining: the state is the host's at a frame where every input before it was confirmed.
      this.confirmed = Array(this.n).fill(base - 1);
      this.stampedTo = base - 1;
    }
    for (const id of new Set(this.owners)) this.addPeer(id, this.confirmed[0], base === 0);
    if (opts.resume) this.setTakeovers(opts.resume.takeovers);
    this.unsubscribe = mesh.onMessage((from, m) => this.receive(from, m));
  }

  get frame() { return this.state.tick; }
  get isHost() { return this.self === this.host; }
  /** Frames before this one were simulated with every player's real input: they won't change (the highlight recorder reads them from `history`). */
  get settledFrame() {
    let minConfirmed = Infinity;
    for (let s = 0; s < this.n; s++) minConfirmed = Math.min(minConfirmed, this.confirmed[s]);
    return Math.min(minConfirmed + 1, this.frame);
  }

  private addPeer(id: string, ack: number, known: boolean) {
    if (id === this.self || this.peers.has(id)) return;
    this.peers.set(id, {
      id, ack: Array(this.n).fill(ack), d: known ? 0 : -1, frame: 0, frameAt: 0, ts: 0, tsAt: 0, rtt: 0,
      heardAt: this.clock(), advantage: 0, hashes: new Map(), inputDelay: this.inputDelay, known, late: !known, badFrame: null, resyncAt: -1e9, away: false,
    });
  }

  private seatAt(s: number, f: number): Seat {
    const t = this.seats[s];
    for (let i = t.length - 1; i > 0; i--) if (t[i].from <= f) return t[i];
    return t[0];
  }

  /** Who sends slot `s`'s input for frame `f`. */
  ownerAt(s: number, f: number) { return this.seatAt(s, f).owner; }

  /** The seat's latest holder. */
  private current(s: number): Seat { return this.seats[s][this.seats[s].length - 1]; }

  /** The peer who holds seat `s` now (its player, or the host running a bot). */
  holder(s: number): string { return this.current(s).owner; }

  /** A bot plays this slot now (from the start, or since its player left). */
  isBot(s: number) { return !this.current(s).human; }

  /** Slots this peer sends inputs for right now (its human, plus bots and dropped players on the host). */
  ownedSlots(): number[] {
    const out: number[] = [];
    for (let s = 0; s < this.n; s++) if (this.ownerAt(s, this.stampedTo + 1) === this.self) out.push(s);
    return out;
  }

  /** Slots the host plays with a bot because their player was dropped. */
  droppedSlots(): number[] { return this.drops.map(([s]) => s); }

  /** Every peer whose player holds a seat now (including us). */
  humanPeers(): Set<string> {
    const out = new Set<string>();
    for (let s = 0; s < this.n; s++) { const c = this.current(s); if (c.human && !this.gone.has(c.owner)) out.add(c.owner); }
    return out;
  }

  /** Peers still in the match. */
  private livePeers(): Peer[] {
    return [...this.peers.values()].filter((p) => !this.gone.has(p.id) && (p.id === this.host || this.seats.some((t) => t[t.length - 1].owner === p.id)));
  }

  peerStats(): PeerStats[] {
    const now = this.clock();
    return this.livePeers().map((p) => ({ id: p.id, rttMs: p.rtt, lastHeardMs: now - p.heardAt, inputDelay: p.inputDelay }));
  }

  stop() { this.unsubscribe(); }

  /** Rebuild every seat timeline from the takeover list (and the drops the feed shows). */
  private rebuildSeats() {
    this.seats = this.owners.map((o, s) => [{ from: -Infinity, owner: o, human: !this.bots[s] }]);
    this.drops = [];
    for (const [s, f, owner, human] of this.takeovers) {
      if (!(s >= 0 && s < this.n)) continue;
      const before = this.seatAt(s, f - 1);
      if (before.human && !human) this.drops.push([s, f]);
      this.seats[s] = [...this.seats[s].filter((x) => x.from < f), { from: f, owner, human: !!human }];
      this.addPeer(owner, -1, false);
    }
    this.stats.drops = this.drops.length;
    if (this.local >= 0 && this.local < this.n && this.current(this.local).owner !== this.self) this.stats.droppedSelf = true;
  }

  /**
   * Take a new seat list (the host's). For every slot whose owners changed from frame g on,
   * the inputs from g are thrown away and the state is rebuilt from g.
   */
  private setTakeovers(list: Takeover[]) {
    const old = this.seats;
    this.takeovers = list.map((e) => [...e] as Takeover);
    this.rebuildSeats();
    let earliest = Infinity;
    for (let s = 0; s < this.n; s++) {
      const g = firstDifference(old[s], this.seats[s]);
      if (g === Infinity) continue;
      earliest = Math.min(earliest, g);
      const lo = Math.max(this.base, Number.isFinite(g) ? g : 0); // nothing before our first state matters
      for (const k of [...this.inputs[s].keys()]) if (k >= lo) this.inputs[s].delete(k);
      for (const k of [...this.predicted[s].keys()]) if (k >= lo) this.predicted[s].delete(k);
      // Frames we already stamped for a seat that is ours from g: that player stands still for those.
      for (let k = lo; k <= this.stampedTo; k++) if (this.ownerAt(s, k) === this.self) this.inputs[s].set(k, EMPTY_WIRE);
      this.confirmed[s] = Math.min(this.confirmed[s], lo - 1);
      while (this.inputs[s].has(this.confirmed[s] + 1)) this.confirmed[s]++;
    }
    if (earliest === Infinity) return;
    const g = Math.max(this.base, Number.isFinite(earliest) ? earliest : 0);
    if (g < this.frame) this.rollbackFrom = Math.min(this.rollbackFrom, g);
    this.forgetHashesFrom(g);
  }

  /** Host: add seat changes and tell everyone. */
  private addTakeovers(list: Takeover[]) {
    if (!list.length) return;
    this.setTakeovers([...this.takeovers, ...list]);
    this.seatsDirty = true;
  }

  /** Hashes from frame f on were made from a past that just changed. */
  private forgetHashesFrom(f: number) {
    for (const map of [this.hashes.local, this.hashes.remote, ...[...this.peers.values()].map((p) => p.hashes)]) {
      for (const k of [...map.keys()]) if (k >= f) map.delete(k);
    }
    if (this.latestLocalHash && this.latestLocalHash[0] >= f) this.latestLocalHash = undefined;
    this.nextHashFrame = Math.min(this.nextHashFrame, Math.max(1, Math.ceil(f / this.hashInterval)) * this.hashInterval);
  }

  /**
   * A peer left the room (closed the tab, or the connection dropped). If it was the host,
   * everyone left picks the same new host. The host replaces the leaver's seats with bots.
   */
  peerGone(id: string) {
    if (id === this.self || this.gone.has(id)) return;
    this.gone.add(id);
    if (id === this.host) this.host = this.pickHost();
    if (this.isHost) for (const g of this.gone) this.dropPeer(g);
  }

  /** The next host: whoever holds the lowest seat that a player (not a bot) still holds. */
  private pickHost(): string {
    for (let s = 0; s < this.n; s++) {
      const c = this.current(s);
      if (c.human && !this.gone.has(c.owner)) return c.owner;
    }
    return this.self;
  }

  /**
   * Host: give a player who came back a seat that a bot is playing. They take it REJOIN_LEAD
   * frames from now. Returns what they need to start: the state at a fully confirmed frame and
   * the seat list. null when the seat isn't free.
   */
  admit(peer: string, slot: number): { base: number; state: string; takeovers: Takeover[] } | null {
    if (!this.isHost || slot < 0 || slot >= this.n || this.bots[slot] || !this.isBot(slot)) return null;
    const base = this.confirmedBase();
    const st = base === this.frame ? this.state : this.snapshots.get(base);
    if (!st) return null;
    this.gone.delete(peer);
    this.addTakeovers([[slot, Math.max(this.stampedTo + 1, this.frame + REJOIN_LEAD), peer, 1]]);
    const p = this.peers.get(peer);
    if (p) { p.heardAt = this.clock(); p.late = true; }
    return { base, state: packState(st), takeovers: this.takeovers.map((e) => [...e] as Takeover) };
  }

  /** The newest frame whose state depends only on confirmed inputs. */
  private confirmedBase(): number {
    let minConfirmed = Infinity;
    for (let s = 0; s < this.n; s++) minConfirmed = Math.min(minConfirmed, this.confirmed[s]);
    return Math.min(minConfirmed + 1, this.frame);
  }

  /** How many frames we trail the furthest-ahead peer (estimated from their reports and the ping). */
  private behind(now: number): number {
    const frameMs = 1000 / this.cfg.tickRate;
    let worst = 0;
    for (const p of this.livePeers()) {
      if (!p.known || p.frameAt === 0) continue;
      worst = Math.max(worst, p.frame + (p.rtt / 2 + (now - p.frameAt)) / frameMs - this.frame);
    }
    return worst;
  }

  /**
   * Call once per fixed tick with this peer's human input. `botFor` gives the
   * input for any other slot this peer owns (bots, and dropped players on the host).
   * Returns the sim events produced this tick (including events from
   * re-simulated frames that were not shown before).
   */
  tick(localCommand: Command, botFor?: (slot: number) => Command): SimEvent[] {
    const now = this.clock();
    const events: SimEvent[] = [];
    this.noteFreeze(now);
    this.updateLiveness(now);

    // 1. Roll back if a confirmed input contradicted a prediction (or a drop rewrote the past).
    if (this.rollbackFrom < this.frame) this.rollback(this.rollbackFrom, events, now);
    this.rollbackFrom = Infinity;

    // 2. Decide whether to advance.
    const [slowest, slowestFrame] = this.slowestRemote();
    const ahead = this.frame - slowestFrame;
    this.stats.stalled = ahead > this.maxPrediction;
    this.stats.waitingFor = this.stats.stalled ? slowest : null;
    let advance = !this.stats.stalled;
    if (advance && this.shouldWaitForRemote(now)) advance = false;

    if (advance) {
      this.adaptInputDelay();
      this.stamp(localCommand, botFor);
      this.simulateFrame(events);
      // Far behind (just rejoined, or the tab was throttled): run a few extra frames to catch up.
      for (let k = 0; this.opts.catchUp !== false && k < 4 && this.behind(now) > 6; k++) {
        if (this.frame - this.slowestRemote()[1] > this.maxPrediction) break;
        this.stamp(localCommand, botFor);
        this.simulateFrame(events);
      }
    } else {
      // Nothing new to show: hold everyone still rather than replaying the last step's motion.
      this.prevPositions = this.state.players.map((p) => ({ x: p.x, z: p.z }));
      this.latch(localCommand);
      this.stats.stalls++;
    }

    if (this.isHost) this.checkLaggers(now, !!this.opts.dropLaggers);
    this.checkHashes();
    this.send(now);
    this.prune();
    return events;
  }

  /** A peer left the room (see peerGone). */
  peerLeft(id: string) { this.peerGone(id); }

  /**
   * Our own tab stopped for a while (the page was frozen or suspended, or the main thread was busy).
   * Nothing could arrive in that time, so the others' silence during it doesn't count against them:
   * only the part before our freeze does.
   */
  private noteFreeze(now: number) {
    const last = this.lastTickAt;
    this.lastTickAt = now;
    const gap = now - last;
    if (!last || gap < 1000) return;
    for (const p of this.peers.values()) if (p.heardAt < last) p.heardAt = Math.min(now, p.heardAt + gap);
    this.lastFreeze = { ms: gap, at: now };
  }

  /** The peer said its app is in the background. */
  isAway(id: string): boolean { return !!this.peers.get(id)?.away; }

  /** Host: a bot takes over a player who went silent for too long. They stay linked, so they hear it and can rejoin. */
  dropSilent(id: string) {
    if (this.isHost && id !== this.self && !this.gone.has(id)) this.dropPeer(id);
  }

  /** The remote slot whose confirmed inputs are furthest behind. */
  private slowestRemote(): [number | null, number] {
    let slot: number | null = null, frame = Infinity;
    for (let s = 0; s < this.n; s++) {
      if (this.ownerAt(s, this.confirmed[s] + 1) === this.self) continue;
      if (this.confirmed[s] < frame) { frame = this.confirmed[s]; slot = s; }
    }
    return [slot, frame];
  }

  /** Record our slots' inputs for frame + inputDelay (filling any frames a delay increase skipped). */
  private stamp(cmd: Command, botFor?: (slot: number) => Command) {
    const target = this.frame + this.inputDelay;
    if (target <= this.stampedTo) { this.latch(cmd); return; } // the delay just went down: this tick's frame is already taken
    const l = this.latched;
    const human = { ...cmd, fire: cmd.fire || l.fire, roll: cmd.roll || l.roll, start: cmd.start || l.start, next: cmd.next || l.next };
    this.latched = { fire: false, roll: false, start: false, next: 0 };
    for (let s = 0; s < this.n; s++) {
      if (this.ownerAt(s, target) !== this.self) continue;
      const seat = this.seatAt(s, target);
      const w = encodeCommand(s === this.local && seat.human ? human : botFor?.(s) ?? emptyCommand());
      for (let f = this.stampedTo + 1; f <= target; f++) if (this.ownerAt(s, f) === this.self) this.inputs[s].set(f, w);
      while (this.inputs[s].has(this.confirmed[s] + 1)) this.confirmed[s]++;
    }
    this.stampedTo = target;
  }

  /** A click or tap on a tick that records no input still counts on the next one. */
  private latch(cmd: Command) {
    this.latched.fire ||= cmd.fire;
    this.latched.roll ||= cmd.roll;
    this.latched.start ||= cmd.start;
    this.latched.next ||= cmd.next;
  }

  /**
   * Match the input delay to the ping. Each frame of delay is a frame the
   * others don't have to guess. A peer only goes past `maxInputDelay` when
   * even its best link is slow: then it is the laggy one, and the extra delay
   * is felt by it alone instead of as corrections on everyone else's screen.
   */
  private adaptInputDelay() {
    if (this.delayCooldown > 0) { this.delayCooldown--; return; }
    if (this.minInputDelay === this.maxInputDelay) return;
    const rtts = this.livePeers().map((p) => p.rtt).filter((r) => r > 0);
    if (!rtts.length) return;
    const frameMs = 1000 / this.cfg.tickRate;
    const worst = Math.max(...rtts) / 2 / frameMs, best = Math.min(...rtts) / 2 / frameMs;
    // With one other peer there is no telling whose link is slow, so a duel stays at maxInputDelay.
    const selfMax = rtts.length >= 2 ? this.maxSelfDelay : this.maxInputDelay;
    // Hysteresis: go up while more than a frame would still be guessed, down once the ping is well under the delay.
    const toward = (oneWay: number, max: number) => {
      let w = this.inputDelay;
      if (oneWay > w + 1) w++;
      else if (oneWay < w - 1) w--;
      return Math.max(this.minInputDelay, Math.min(max, w));
    };
    const want = Math.max(toward(worst, this.maxInputDelay), toward(best, selfMax));
    if (want === this.inputDelay) return;
    this.inputDelay = want;
    this.stats.inputDelay = want;
    this.delayCooldown = 30;
  }

  private commandsFor(frame: number): Command[] {
    const cmds: Command[] = [];
    for (let s = 0; s < this.n; s++) {
      let w = this.inputs[s].get(frame);
      if (!w) {
        // Predict: the player keeps doing what they last did.
        w = this.inputs[s].get(this.confirmed[s]) ?? EMPTY_WIRE;
        this.predicted[s].set(frame, w);
      } else {
        this.predicted[s].delete(frame);
      }
      cmds.push(decodeCommand(w));
    }
    return cmds;
  }

  private simulateFrame(events: SimEvent[]) {
    const f = this.frame;
    // A repair from the host: its state at this frame is the truth.
    if (this.forced && this.forced.f === f) this.state = cloneState(this.forced.st);
    this.snapshots.set(f, cloneState(this.state));
    this.prevPositions = this.state.players.map((p) => ({ x: p.x, z: p.z }));
    const cmds = this.commandsFor(f);
    this.history?.set(f, cmds.map(encodeCommand));
    step(this.state, cmds, this.cfg);
    const seen = new Map<string, number>();
    for (const e of this.state.events) {
      const k = keyOf(this.state.tick, e, seen);
      if (this.fired.has(k)) continue;
      this.fired.add(k);
      events.push(e);
    }
  }

  private rollback(from: number, events: SimEvent[], now: number) {
    const snap = this.snapshots.get(from);
    if (!snap) {
      // Can't rewind that far: our state can no longer match the others' (the host will send its own).
      if (this.brokenAt === null) this.brokenAt = from;
      this.updateDesync();
      return;
    }
    const to = this.frame;
    this.state = cloneState(snap);
    while (this.frame < to) this.simulateFrame(events);
    this.stats.rollbackFrames = to - from;
    this.stats.rollbacks++;
    this.rollbackTimes.push(now);
  }

  /**
   * Time sync. If we are consistently ahead of another peer, our inputs reach
   * them late and *they* roll back a lot. A peer that is ahead of anyone idles
   * for a single tick now and then, which is invisible but keeps everyone in step.
   */
  private shouldWaitForRemote(now: number): boolean {
    const frameMs = 1000 / this.cfg.tickRate;
    let adv = -Infinity;
    for (const p of this.livePeers()) {
      if (p.frameAt === 0) continue;
      const remoteNow = p.frame + (p.rtt / 2 + (now - p.frameAt)) / frameMs;
      p.advantage += (this.frame - remoteNow - p.advantage) * 0.1;
      adv = Math.max(adv, p.advantage);
    }
    if (adv === -Infinity) return false;
    this.stats.advantage = adv;
    if (this.skipCooldown > 0) { this.skipCooldown--; return false; }
    if (adv > 1) {
      this.skipCooldown = 6;
      for (const p of this.livePeers()) p.advantage -= 1;
      return true;
    }
    return false;
  }

  private receive(from: string, m: NetMessage) {
    if (m.t === 'seats') {
      // Only the host's list counts. After a host leaves, everyone picks the same new host.
      if (from === this.host && !this.isHost && Array.isArray(m.list)) this.setTakeovers(m.list.filter(validTakeover));
      return;
    }
    if (m.t === 'state') {
      if (from === this.host && !this.isHost) this.applyRepair(m.f, m.s);
      return;
    }
    if (m.t === 'away') {
      const p = this.peers.get(from);
      if (p) { p.away = !!m.on; p.heardAt = Math.max(p.heardAt, this.clock()); }
      return;
    }
    if (m.t !== 'in') return;
    const peer = this.peers.get(from);
    if (!peer || this.gone.has(from)) return;
    const now = this.clock();
    peer.heardAt = now;
    peer.known = true;
    for (const [s, f0, cmds] of m.c) {
      if (s < 0 || s >= this.n) continue;
      const before = this.confirmed[s];
      cmds.forEach((w, i) => {
        const f = f0 + i;
        if (f > this.confirmed[s] && this.ownerAt(s, f) === from && !this.inputs[s].has(f)) this.inputs[s].set(f, w);
      });
      while (this.inputs[s].has(this.confirmed[s] + 1)) this.confirmed[s]++;
      for (let f = before + 1; f <= this.confirmed[s]; f++) {
        const guess = this.predicted[s].get(f);
        if (guess && f < this.frame && !wireEq(guess, this.inputs[s].get(f)!)) this.rollbackFrom = Math.min(this.rollbackFrom, f);
        this.predicted[s].delete(f);
      }
    }
    if (Array.isArray(m.ack) && m.ack.length === this.n) peer.ack = m.ack.map((a, s) => Math.max(peer.d === m.d ? peer.ack[s] : -1, a));
    peer.d = m.d;
    if (m.fr >= peer.frame) { peer.frame = m.fr; peer.frameAt = now; }
    if (m.echo > 0) {
      const rtt = now - m.echo - m.hold;
      if (rtt >= 0) peer.rtt = peer.rtt === 0 ? rtt : peer.rtt + (rtt - peer.rtt) * 0.1;
    }
    peer.ts = m.ts;
    peer.tsAt = now;
    if (m.h && m.d === this.takeovers.length) {
      peer.hashes.set(m.h[0], m.h[1]);
      this.hashes.remote.set(m.h[0], m.h[1]);
      this.compareHash(m.h[0]);
    }
  }

  /** Host: give every seat a peer holds to a bot, at the newest frame everyone still in the match has its inputs for. */
  private dropPeer(id: string) {
    const list: Takeover[] = [];
    for (let s = 0; s < this.n; s++) {
      if (this.current(s).owner !== id) continue;
      let f = this.confirmed[s];
      for (const p of this.livePeers()) {
        if (p.id === id || !p.known) continue;
        f = Math.min(f, p.ack[s]);
      }
      const from = Math.max(this.inputDelay, f + 1, this.current(s).from);
      list.push([s, from, this.self, 0]);
    }
    this.addTakeovers(list);
  }

  /** Someone whose state differs from ours (a desync): send them our state at a fully confirmed frame. */
  private repair(p: Peer, now: number) {
    if (now - p.resyncAt < 1500 || !this.mesh.peers().includes(p.id)) return;
    const base = this.confirmedBase();
    const st = base === this.frame ? this.state : this.snapshots.get(base);
    if (!st) return;
    p.resyncAt = now;
    this.stats.resyncs++;
    this.mesh.sendReliable(p.id, { t: 'state', f: base, s: packState(st) });
  }

  /** The host's state at frame f replaces ours; everything after it is re-simulated. */
  private applyRepair(f: number, text: string) {
    const st = typeof text === 'string' ? unpackState(text) : null;
    if (!st || st.tick !== f || st.players.length !== this.n) return;
    this.forced = { f, st };
    if (f < this.frame) {
      this.snapshots.set(f, cloneState(st));
      this.rollbackFrom = Math.min(this.rollbackFrom, f);
    } else {
      // We're a frame or two behind the repair: jump there.
      this.state = cloneState(st);
      this.prevPositions = this.state.players.map((p) => ({ x: p.x, z: p.z }));
    }
    this.forgetHashesFrom(f);
    this.brokenAt = null;
    for (const p of this.peers.values()) p.badFrame = null;
    this.stats.resyncs++;
    this.updateDesync();
  }

  private updateDesync() {
    let f: number | null = this.brokenAt;
    for (const p of this.peers.values()) if (p.badFrame !== null && (f === null || p.badFrame < f)) f = p.badFrame;
    this.stats.desyncFrame = f;
  }

  /**
   * Host: drop a player who went silent, or whose inputs have kept someone
   * waiting for `dropAfterStall` seconds within the last few seconds.
   * Only the player furthest behind is blamed: the others are often just
   * waiting on them too. Nobody is dropped while the match is still loading.
   * With `laggers` off (a duel), only a player who rejoined and then went silent is dropped.
   */
  private checkLaggers(now: number, laggers: boolean) {
    if (this.holdDrops) { this.stallScore.fill(0); return; }
    const base = (this.opts.dropAfterSilence ?? 2.5) * 1000;
    const away = (this.opts.dropAfterAway ?? 10) * 1000;
    const limitFor = (p: Peer) => Math.max(p.away ? away : base, p.late ? 5000 : 0);
    if (!laggers) {
      for (const p of this.livePeers()) if (p.late && now - p.heardAt > limitFor(p)) this.dropPeer(p.id);
      return;
    }
    const grace = (this.opts.dropGrace ?? 10) * 1000;
    if (now - this.startedAt < grace) return;
    const limit = (this.opts.dropAfterStall ?? 2.5) * this.cfg.tickRate;
    const slowBy = Array(this.n).fill(0);
    // How far behind each slot's inputs are, for us and as each peer last told us.
    for (let s = 0; s < this.n; s++) {
      if (this.ownerAt(s, this.frame) === this.self) continue;
      slowBy[s] = this.frame - this.confirmed[s];
    }
    for (const p of this.livePeers()) {
      if (now - p.heardAt > 500) continue; // a frozen peer's last report is stale: don't let it blame others
      for (let s = 0; s < this.n; s++) {
        const owner = this.ownerAt(s, p.frame);
        if (owner === p.id || owner === this.self) continue;
        slowBy[s] = Math.max(slowBy[s], p.frame - p.ack[s]);
      }
    }
    const playing = (s: number) => { const c = this.current(s); return c.human && c.owner !== this.self && !this.gone.has(c.owner); };
    let worst = 0;
    for (let s = 0; s < this.n; s++) if (playing(s)) worst = Math.max(worst, slowBy[s]);
    for (let s = 0; s < this.n; s++) {
      const owner = this.current(s).owner;
      if (!playing(s)) { this.stallScore[s] = 0; continue; }
      const peer = this.peers.get(owner);
      // A player we haven't heard from at all (a frozen page, a phone app in the background) is judged by
      // the silence rule, which gives them longer: the stall rule is for a link that keeps sending, late.
      const quiet = !!peer && now - peer.heardAt > 500;
      const toBlame = !quiet && slowBy[s] > this.maxPrediction && slowBy[s] > worst - this.maxPrediction;
      this.stallScore[s] = toBlame ? this.stallScore[s] + 1 : quiet ? this.stallScore[s] : Math.max(0, this.stallScore[s] - 0.25);
      const silent = peer && now - peer.heardAt > limitFor(peer);
      if (this.stallScore[s] > limit || silent) this.dropPeer(owner);
    }
  }

  private updateLiveness(now: number) {
    let rtt = 0, heard = 0;
    for (const p of this.livePeers()) { rtt = Math.max(rtt, p.rtt); heard = Math.max(heard, now - p.heardAt); }
    this.stats.rttMs = rtt;
    this.stats.lastHeardMs = heard;
  }

  /** The first frame at or after `f` when we send slot `s`'s inputs (Infinity if never). */
  private nextOwned(s: number, f: number): number {
    const t = this.seats[s];
    for (let i = 0; i < t.length; i++) {
      if (t[i].owner !== this.self) continue;
      const start = Math.max(t[i].from, f), end = i + 1 < t.length ? t[i + 1].from : Infinity;
      if (start < end) return start;
    }
    return Infinity;
  }

  private send(now: number) {
    const linked = this.mesh.peers();
    if (this.isHost && this.takeovers.length && (this.seatsDirty || this.frame % 60 === 0)) {
      // The seat list goes reliably; it is repeated now and then for anyone who joined late.
      this.seatsDirty = false;
      for (const p of this.peers.values()) if (!this.gone.has(p.id) && linked.includes(p.id)) this.mesh.sendReliable(p.id, { t: 'seats', list: this.takeovers });
    }
    for (const p of this.peers.values()) {
      if (this.gone.has(p.id) || !linked.includes(p.id)) continue;
      const c: [number, number, WireCmd[]][] = [];
      if (p.known) {
        for (let s = 0; s < this.n; s++) {
          // A peer that hasn't taken the newest seat changes yet may count inputs from before them; resend from there.
          let ack = p.ack[s];
          for (let i = Math.max(0, p.d); i < this.takeovers.length; i++) if (this.takeovers[i][0] === s) ack = Math.min(ack, this.takeovers[i][1] - 1);
          const from = this.nextOwned(s, ack + 1);
          if (from === Infinity) continue;
          const cmds: WireCmd[] = [];
          for (let f = from; cmds.length < 60 && this.ownerAt(s, f) === this.self; f++) {
            const w = this.inputs[s].get(f);
            if (!w) break;
            cmds.push(w);
          }
          if (cmds.length) c.push([s, from, cmds]);
        }
      }
      this.mesh.sendFast(p.id, {
        t: 'in', c, ack: [...this.confirmed], fr: this.frame, ts: now,
        echo: p.ts, hold: p.ts ? now - p.tsAt : 0,
        h: this.latestLocalHash, d: this.takeovers.length,
      });
    }
  }

  /** Hash every Nth frame once all inputs before it are confirmed, and compare with the others' hashes. */
  private checkHashes() {
    if (this.rollbackFrom !== Infinity) return; // a drop this tick rewrote the past: hash after the re-simulation
    let minConfirmed = Infinity;
    for (let s = 0; s < this.n; s++) minConfirmed = Math.min(minConfirmed, this.confirmed[s]);
    const limit = Math.min(minConfirmed + 1, this.frame); // state at this frame depends only on confirmed inputs
    for (let f = this.nextHashFrame; f <= limit; f += this.hashInterval) {
      this.nextHashFrame = f + this.hashInterval;
      const s = f === this.frame ? this.state : this.snapshots.get(f);
      if (!s) continue;
      const h = hashState(s);
      this.hashes.local.set(f, h);
      this.latestLocalHash = [f, h];
      this.compareHash(f);
    }
  }

  /** The host checks everyone against itself (and repairs whoever differs); the others check against the host. */
  private compareHash(f: number) {
    const a = this.hashes.local.get(f);
    if (a === undefined) return;
    for (const p of this.peers.values()) {
      if (this.gone.has(p.id) || (!this.isHost && p.id !== this.host)) continue;
      const b = p.hashes.get(f);
      if (b === undefined) continue;
      if (a !== b) {
        p.badFrame = p.badFrame === null ? f : Math.min(p.badFrame, f);
        if (this.isHost) this.repair(p, this.clock());
      } else if (p.badFrame !== null && f > p.badFrame) {
        p.badFrame = null; // agreeing again
        if (this.brokenAt !== null && f > this.brokenAt && p.id === this.host) this.brokenAt = null;
      }
    }
    this.updateDesync();
  }

  private prune() {
    let minConfirmed = Infinity;
    for (let s = 0; s < this.n; s++) if (this.ownerAt(s, this.confirmed[s] + 1) !== this.self) minConfirmed = Math.min(minConfirmed, this.confirmed[s]);
    if (minConfirmed === Infinity) minConfirmed = this.frame;
    if (this.forced && this.forced.f < Math.min(minConfirmed, this.frame - SNAP_KEEP)) this.forced = null;
    // Keep snapshots from the oldest frame we might still roll back to (a drop can rewind a little past it).
    const keepFrom = Math.min(minConfirmed + 1, this.frame - SNAP_KEEP);
    for (const f of this.snapshots.keys()) if (f < keepFrom - 1) this.snapshots.delete(f);
    let minAck = Infinity;
    for (const p of this.livePeers()) if (p.known) for (const a of p.ack) minAck = Math.min(minAck, a);
    const old = Math.min(minConfirmed, minAck, this.frame - SNAP_KEEP) - 120;
    this.inputs.forEach((m, s) => { for (const f of m.keys()) if (f < old && f !== this.confirmed[s]) m.delete(f); });
    if (this.fired.size > 4000) {
      for (const k of this.fired) if (parseInt(k, 10) < keepFrom - 30) this.fired.delete(k);
    }
    for (const map of [this.hashes.local, this.hashes.remote, ...[...this.peers.values()].map((p) => p.hashes)]) {
      for (const f of map.keys()) if (f < this.frame - 600) map.delete(f);
    }
    const now = this.rollbackTimes.at(-1) ?? 0;
    while (this.rollbackTimes.length && this.rollbackTimes[0] < now - 1000) this.rollbackTimes.shift();
    this.stats.rollbacksPerSec = this.rollbackTimes.length;
  }
}

const validTakeover = (e: unknown): e is Takeover => Array.isArray(e) && e.length === 4 && Number.isInteger(e[0]) && Number.isInteger(e[1]) && typeof e[2] === 'string' && (e[3] === 0 || e[3] === 1);

/** The first frame where two seat timelines disagree on who plays (-Infinity: from the start; Infinity: never). */
function firstDifference(a: Seat[], b: Seat[]): number {
  const at = (t: Seat[], f: number) => { let x = t[0]; for (const e of t) if (e.from <= f) x = e; return x; };
  const marks = [...new Set([...a, ...b].map((e) => e.from))].sort((x, y) => x - y);
  for (const f of marks) {
    const x = at(a, f), y = at(b, f);
    if (x.owner !== y.owner || x.human !== y.human) return f;
  }
  return Infinity;
}
