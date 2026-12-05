import type { KillMoment } from './recorder';

/** One stretch of the match in the reel. */
export interface Clip {
  start: number; // first frame shown
  end: number; // last frame shown
  kills: KillMoment[];
  /** Player slots the camera frames (the killers and their victims). */
  focus: number[];
  score: number;
}

/** A run of kills by one player, each within this long of the last, is a multi-kill. */
export const MULTI_WINDOW = 4; // seconds
/** Each kill plays in slow motion for this many frames around it (from SLOW_FROM before), at SLOW_RATE. */
export const SLOW_FROM = 10;
export const SLOW_FRAMES = 32;
export const SLOW_RATE = 0.35;

const HOW_BONUS: Record<KillMoment['how'], number> = { shot: 0, rail: 1, ricochet: 2, grenade: 1, rocket: 1.2, lightning: 1.5, trail: 0.5, wire: 1, env: 0 };

/** How many kills in a row this kill completes (1: a single), by the same killer within MULTI_WINDOW each, and the frame of the first. */
export function multiRun(kills: KillMoment[], i: number, tickRate: number): { n: number; from: number } {
  const k = kills[i];
  if (k.by === k.victim) return { n: 1, from: k.frame };
  let n = 1;
  let at = k.frame;
  for (let j = i - 1; j >= 0; j--) {
    const o = kills[j];
    if (o.by !== k.by || o.by === o.victim) continue;
    if (at - o.frame > MULTI_WINDOW * tickRate || o.game !== k.game) break;
    n++;
    at = o.frame;
  }
  return { n, from: at };
}
export const multiCount = (kills: KillMoment[], i: number, tickRate: number) => multiRun(kills, i, tickRate).n;

/** How much skill one kill shows, on its own (the window around it adds the rest: see playScore). */
export function killValue(k: KillMoment): number {
  if (k.by === k.victim) return 0;
  let v = 1 + HOW_BONUS[k.how];
  if (k.how === 'shot' || k.how === 'rail' || k.how === 'ricochet') {
    if (k.dist >= 18) v += 1.5;
    else if (k.dist >= 12) v += 0.75;
    if (!k.aimed && k.dist >= 10) v += 1; // a long hipfire
    if (k.mobile) v += 0.75; // out of a roll, a sprint or a Phase blink
  }
  if (k.victimStreak >= 3) v += 1; // shut down a hot streak
  if (k.killerMaxHp > 1 && k.killerHp === 1) v += 1; // clutch: on their last hit point
  if (k.decider === 'match') v += 3;
  else if (k.decider === 'game') v += 1.5;
  if (k.overtime) v += 1.5;
  return v;
}

/** Kept for the share text and tests: the best single kill score. */
export const killScore = (kills: KillMoment[], i: number, tickRate: number) => killValue(kills[i]) + 1.5 * (multiCount(kills, i, tickRate) - 1);

/** Seconds a clip takes in the reel, slow motion included. */
export function clipSeconds(c: Clip, tickRate: number): number {
  return (c.end - c.start + 1) / tickRate + c.kills.length * (SLOW_FRAMES / tickRate) * (1 / SLOW_RATE - 1);
}

/** A play: one player's kills close together. */
export const PLAY_WINDOW = 8; // seconds from the first kill to the last
export const PLAY_GAP = 4; // ...and at most this long between two of them

/**
 * How good one player's run of kills is, the way a play of the game is judged: each kill's skill, more for
 * every extra kill (escalating), more when they came fast, and more when the player lived through it.
 */
export function playScore(run: KillMoment[], all: KillMoment[], tickRate: number): number {
  const n = run.length;
  const first = run[0].frame, last = run[n - 1].frame;
  let s = run.reduce((t, k) => t + killValue(k), 0);
  if (n >= 2) s += 1.5 * (n - 1) + 1.5 * Math.max(0, n - 2);
  if (n >= 2 && last - first <= 3 * tickRate) s += 1;
  // Traded: they went down during it, or right after.
  const died = all.some((k) => k.victim === run[0].by && k.frame >= first && k.frame <= last + 1.5 * tickRate && !run.includes(k));
  s += died ? -1 : 0.5;
  return s;
}

const LEAD = 2.2; // seconds before the first kill: the build-up
const FOLLOW = 1.6; // seconds after the last: the payoff

/**
 * The reel, picked like a play of the game: every player's runs of kills (one player, kills close
 * together) are scored as plays. Each Blitz game's best play goes in, then the best of the rest, without
 * overlapping, until the reel is about `maxSeconds` long. They play in order, with the best play of the
 * whole match saved for last. Each clip follows the one player making the play.
 */
export function pickHighlights(kills: KillMoment[], tickRate: number, opts: { maxSeconds?: number; maxClips?: number; endFrame?: number } = {}): Clip[] {
  const maxSeconds = opts.maxSeconds ?? 30;
  const maxClips = opts.maxClips ?? 7;
  const real = kills.filter((k) => k.by !== k.victim);
  if (!real.length) return [];
  const plays: Clip[] = [];
  const players = [...new Set(real.map((k) => k.by))];
  for (const p of players) {
    const mine = real.filter((k) => k.by === p);
    for (let i = 0; i < mine.length; i++) {
      for (let j = i; j < mine.length; j++) {
        if (j > i && (mine[j].game !== mine[i].game || mine[j].frame - mine[j - 1].frame > PLAY_GAP * tickRate || mine[j].frame - mine[i].frame > PLAY_WINDOW * tickRate)) break;
        const run = mine.slice(i, j + 1);
        const k0 = run[0], kn = run[run.length - 1];
        const lead = LEAD + (k0.how === 'rail' ? 0.6 : k0.how === 'grenade' ? 0.8 : k0.how === 'rocket' ? 0.8 : 0); // the Rail Gun's charge, a grenade's flight
        const follow = FOLLOW + (run.some((k) => k.decider === 'match') ? 1 : 0);
        let end = kn.frame + Math.round(follow * tickRate);
        if (opts.endFrame !== undefined) end = Math.min(end, opts.endFrame + Math.round(2.6 * tickRate));
        plays.push({
          start: Math.max(0, k0.frame - Math.round(lead * tickRate)), end, kills: run,
          focus: [p, ...new Set(run.map((k) => k.victim))], score: playScore(run, kills, tickRate),
        });
      }
    }
  }
  plays.sort((a, b) => b.score - a.score || b.kills.length - a.kills.length || a.start - b.start);
  const chosen: Clip[] = [];
  let total = 0;
  const overlaps = (c: Clip) => chosen.some((o) => c.start <= o.end && o.start <= c.end);
  const take = (c: Clip, force = false) => {
    if (chosen.length >= maxClips || overlaps(c)) return;
    const t = clipSeconds(c, tickRate);
    if (!force && chosen.length && total + t > maxSeconds) return;
    chosen.push(c);
    total += t;
  };
  take(plays[0], true); // the play of the match
  // Each game's own best play (a Blitz series), if it is more than a lone plain kill.
  for (const g of [...new Set(real.map((k) => k.game))]) {
    const best = plays.find((c) => c.kills[0].game === g && !overlaps(c));
    if (best && best.score >= 2.5 && !chosen.some((c) => c.kills[0].game === g)) take(best);
  }
  for (const c of plays) take(c);
  const top = chosen[0];
  return [...chosen.slice(1).sort((a, b) => a.start - b.start), top];
}

/** The caption under a kill: what made it special. */
export function killTag(kills: KillMoment[], i: number, tickRate: number): string {
  const k = kills[i];
  // Plain words, not "DOUBLE KILL" (yusef 2026-12-03 found it unclear): "2 KILLS IN 3 S", counted from this player's first kill of the run.
  const { n, from } = multiRun(kills, i, tickRate);
  const multi = n >= 2 ? `${n} KILLS IN ${Math.max(1, Math.round((k.frame - from) / tickRate))} S` : '';
  const how = k.how === 'rail' ? 'RAILGUN' : k.how === 'ricochet' ? 'RICOCHET' : k.how === 'grenade' ? 'GRENADE' : k.how === 'rocket' ? 'ROCKET' : k.how === 'lightning' ? 'LIGHTNING'
    : k.how === 'trail' ? 'RAILGUN TRAIL' : k.how === 'wire' ? 'TRIPWIRE' : k.how === 'env' ? '' : k.dist >= 12 ? `${Math.round(k.dist)} M${k.aimed ? '' : ' NO-SCOPE'}` : k.dist > 0 && k.dist < 3.5 ? 'POINT BLANK' : '';
  const end = k.decider === 'match' ? 'MATCH POINT' : k.overtime ? 'OVERTIME' : '';
  return [multi, how, end].filter(Boolean).join(' · ');
}
