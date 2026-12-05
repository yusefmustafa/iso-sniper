import type { Config } from '../config';
import { decodeCommand, type WireCmd } from '../net/codec';
import { cloneState } from '../net/snapshot';
import { createGame, startHp, step } from '../sim/sim';
import type { Command, GameState, MatchRules, SimEvent } from '../sim/types';

/** How a player went down, for the highlight captions and picks. */
export type KillHow = 'shot' | 'rail' | 'ricochet' | 'grenade' | 'rocket' | 'lightning' | 'trail' | 'wire' | 'env';

export interface KillMoment {
  frame: number; // the sim frame the elimination happened on
  by: number; // the killer's slot (the victim's own slot: the map got them)
  victim: number;
  how: KillHow;
  dist: number; // meters from the shooter, for shots (0 otherwise)
  aimed: boolean; // a shot fired in Aim
  mobile: boolean; // fired on the move: out of a roll, a sprint or a Phase blink
  killerHp: number; // the killer's health right after (0: they went down too)
  killerMaxHp: number; // ...out of this (1 in Blitz)
  victimStreak: number; // kills in a row the victim had: ending a hot streak is a shutdown
  game: number; // Blitz: which game of the series (0 otherwise)
  overtime: boolean;
  /** The kill that ended a game (or the whole match). */
  decider: 'game' | 'match' | null;
}

/** One finished match, ready to replay any moment of. */
export interface MatchRecording {
  players: number;
  startFrame: number;
  endFrame: number; // the frame the match was won on
  /** Frames recorded so far: recording goes on past the win until the rematch. */
  readonly recordedTo: number;
  kills: KillMoment[];
  winner: number;
  /** The game state at `frame`, rebuilt from the nearest snapshot and the recorded inputs. */
  stateAt(frame: number): GameState;
  /** The inputs every player sent for `frame`. */
  commandsAt(frame: number): Command[];
  config: Config;
}

const SNAP_EVERY = 120; // frames between kept snapshots (2 s)

interface Damage { by: number; how: KillHow; dist: number; aimed: boolean; mobile: boolean; frame: number }

/**
 * Follows an online match frame by frame, using only inputs every player has confirmed, and runs its own
 * copy of the (deterministic) sim on them. It keeps what the highlight reel needs: every kill and how it
 * happened, snapshots every two seconds and the inputs, so any moment can be rebuilt exactly and drawn
 * again from any angle. A rematch starts a new recording; the last finished match is kept.
 */
export class MatchRecorder {
  private state: GameState;
  private cfg: Config;
  private frame = 0;
  private cur: Building;
  /** The last match that ended (its results card is up, or was). */
  finished: MatchRecording | null = null;
  private lastDamage = new Map<number, Damage>();

  /** `cfg`: the live config the match's session runs on (a finished match keeps a copy of it). `from`: a rejoin's starting state. */
  constructor(seed: number, players: number, rules: MatchRules, cfg: Config, from?: GameState) {
    this.cfg = cfg;
    this.state = from ? cloneState(from) : createGame({ seed, players, rules }, this.cfg);
    this.frame = from?.tick ?? 0;
    this.cur = new Building(this.state, this.frame);
  }

  /** The next frame's inputs, in order from frame 0. */
  feed(cmds: WireCmd[]) {
    const s = this.state;
    const f = this.frame;
    // After the win, a few more seconds for the reel's last shot (the results card can stay up a long time).
    if (!this.cur.ended || f < (this.finished?.endFrame ?? 0) + this.cfg.tickRate * 6) {
      if ((f - this.cur.startFrame) % SNAP_EVERY === 0) this.cur.snaps.set(f, cloneState(s));
      this.cur.push(cmds);
    }
    const before = s.players.map((p) => ({ stance: p.stance, streak: p.streak, phased: p.rollPhased }));
    step(s, cmds.map(decodeCommand), this.cfg);
    this.frame++;
    this.scan(s.events, f, before);
    // A rematch: the next match's recording starts where the results card went away.
    if (this.cur.ended && s.phase !== 'matchEnd') this.cur = new Building(s, this.frame);
  }

  get nextFrame() { return this.frame; }

  private scan(events: SimEvent[], frame: number, before: { stance: string; streak: number; phased: boolean }[]) {
    const s = this.state;
    const maxHp = startHp(s, this.cfg);
    const note = (victims: number[], d: Omit<Damage, 'frame'>) => { for (const v of victims) this.lastDamage.set(v, { ...d, frame }); };
    for (const e of events) {
      if (e.type === 'shot') {
        const p = s.players[e.player];
        const how: KillHow = e.railshot ? 'rail' : e.bounces?.length || e.bounce ? 'ricochet' : 'shot';
        for (const v of e.hits) {
          const q = s.players[v];
          const b = before[e.player];
          note([v], { by: e.player, how, dist: p && q ? Math.hypot(q.x - e.fromX, q.z - e.fromZ) : 0, aimed: e.aimed, mobile: !!b && (b.stance === 'roll' || b.stance === 'sprint' || b.phased) });
        }
      } else if (e.type === 'blast') note(e.hits, { by: e.player, how: 'grenade', dist: 0, aimed: false, mobile: false });
      else if (e.type === 'rocketBlast') note(e.hits.filter((v) => v !== e.player), { by: e.player, how: 'rocket', dist: 0, aimed: false, mobile: false });
      else if (e.type === 'stormStrike') note(e.hits, { by: e.owner, how: 'lightning', dist: 0, aimed: false, mobile: false });
      else if (e.type === 'railBurn') note([e.player], { by: e.owner, how: 'trail', dist: 0, aimed: false, mobile: false });
      else if (e.type === 'tripped') note([e.player], { by: e.owner, how: 'wire', dist: 0, aimed: false, mobile: false });
      else if (e.type === 'eliminated') {
        const d = this.lastDamage.get(e.player);
        const fresh = d && d.by === e.by && frame - d.frame < this.cfg.tickRate * 2;
        this.cur.kills.push({
          frame, by: e.by, victim: e.player, how: e.by === e.player ? 'env' : fresh ? d.how : 'shot', dist: fresh ? d.dist : 0, aimed: !!(fresh && d.aimed),
          mobile: !!(fresh && d.mobile), killerHp: Math.max(0, s.players[e.by]?.hp ?? 0), killerMaxHp: maxHp, victimStreak: before[e.player]?.streak ?? 0,
          game: s.series?.game ?? 0, overtime: !!s.blitz?.overtime, decider: null,
        });
        this.lastDamage.delete(e.player);
      } else if (e.type === 'matchWon') {
        const final = !s.series || s.series.done;
        const last = this.cur.kills[this.cur.kills.length - 1];
        if (last && frame - last.frame < this.cfg.tickRate * 3) last.decider = final ? 'match' : 'game';
        if (final && !this.cur.ended) {
          this.cur.ended = true;
          this.finished = this.cur.finish(frame, e.player, s.players.length, { ...this.cfg });
        }
      }
    }
  }
}

/** The match being recorded. */
class Building {
  snaps = new Map<number, GameState>();
  kills: KillMoment[] = [];
  ended = false;
  private data = new Int32Array(1 << 16);
  private len = 0;
  private width: number;

  constructor(start: GameState, readonly startFrame: number) {
    this.width = start.players.length * 4;
  }

  push(cmds: WireCmd[]) {
    if (this.len + this.width > this.data.length) {
      const grown = new Int32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    for (const w of cmds) for (let k = 0; k < 4; k++) this.data[this.len++] = w[k];
  }

  /** Frames recorded so far (the match keeps recording until the rematch, so the reel can show the moments after the win). */
  get recordedTo() { return this.startFrame + this.len / this.width; }

  finish(endFrame: number, winner: number, players: number, config: Config): MatchRecording {
    const { snaps, startFrame, width } = this;
    const commandsAt = (frame: number): Command[] => {
      const f = Math.min(frame, this.recordedTo - 1);
      const o = (f - startFrame) * width;
      const out: Command[] = [];
      for (let p = 0; p < players; p++) {
        const i = o + p * 4;
        out.push(decodeCommand([this.data[i], this.data[i + 1], this.data[i + 2], this.data[i + 3]] as WireCmd));
      }
      return out;
    };
    const self = this;
    return {
      players, startFrame, endFrame, kills: this.kills, winner, config,
      get recordedTo() { return self.recordedTo; },
      commandsAt,
      stateAt(frame: number) {
        const at = Math.max(startFrame, Math.min(frame, self.recordedTo));
        let base = startFrame + Math.floor((at - startFrame) / SNAP_EVERY) * SNAP_EVERY;
        while (!snaps.has(base) && base > startFrame) base -= SNAP_EVERY;
        const s = cloneState(snaps.get(base)!);
        for (let f = base; f < at; f++) step(s, commandsAt(f), config);
        return s;
      },
    };
  }
}
