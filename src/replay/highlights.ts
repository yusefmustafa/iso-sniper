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
const PRE = 2.4; // seconds shown before the first kill of a clip
const POST = 1.3; // ...and after the last
/** Each kill plays in slow motion for this many frames around it (from SLOW_FROM before), at SLOW_RATE. */
export const SLOW_FROM = 10;
export const SLOW_FRAMES = 32;
export const SLOW_RATE = 0.35;

const HOW_BONUS: Record<KillMoment['how'], number> = { shot: 0, rail: 2, ricochet: 2.5, grenade: 1.5, zeus: 2, trail: 1, wire: 1.5, env: 0.5 };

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

/** How good a kill is to show. Everyone's plays count the same: the reel is the whole series' best (yusef, 2026-12-03). */
export function killScore(kills: KillMoment[], i: number, tickRate: number): number {
  const k = kills[i];
  let s = 1 + HOW_BONUS[k.how];
  if (k.how === 'shot' || k.how === 'rail' || k.how === 'ricochet') {
    if (k.dist >= 18) s += 1.5;
    else if (k.dist >= 12) s += 0.5;
    else if (k.dist > 0 && k.dist < 3.5) s += 0.5; // point blank
    if (!k.aimed && k.dist >= 12) s += 1; // a long hipfire
  }
  s += 2 * (multiCount(kills, i, tickRate) - 1);
  if (k.decider === 'match') s += 3;
  else if (k.decider === 'game') s += 1.5;
  if (k.overtime) s += 2;
  return s;
}

/** Seconds a clip takes in the reel, slow motion included. */
export function clipSeconds(c: Clip, tickRate: number): number {
  return (c.end - c.start + 1) / tickRate + c.kills.length * (SLOW_FRAMES / tickRate) * (1 / SLOW_RATE - 1);
}

/**
 * The reel: the best plays of the whole match (every game of a Blitz series, every player), in order.
 * Kills close together (a multi-kill, a trade) share a clip. The match-winning kill is always in, then the
 * best play of each game, then the best of the rest, until the reel is about `maxSeconds` long.
 */
export function pickHighlights(kills: KillMoment[], tickRate: number, opts: { maxSeconds?: number; maxClips?: number; endFrame?: number } = {}): Clip[] {
  const maxSeconds = opts.maxSeconds ?? 30;
  const maxClips = opts.maxClips ?? 7;
  if (!kills.length) return [];
  const pre = Math.round(PRE * tickRate), post = Math.round(POST * tickRate);
  // Group: a kill joins the clip before it when their windows touch, in the same game.
  const clips: Clip[] = [];
  kills.forEach((k, i) => {
    const score = killScore(kills, i, tickRate);
    const lead = k.how === 'rail' ? pre + Math.round(0.4 * tickRate) : pre; // the Rail Gun's kneel and charge
    const start = k.frame - lead;
    const end = k.frame + (k.decider === 'match' ? post * 2 : post);
    const last = clips[clips.length - 1];
    if (last && start <= last.end && last.kills[0].game === k.game) {
      last.end = Math.max(last.end, end);
      last.kills.push(k);
      last.score += score;
      for (const p of [k.by, k.victim]) if (!last.focus.includes(p)) last.focus.push(p);
    } else {
      clips.push({ start, end, kills: [k], focus: k.by === k.victim ? [k.victim] : [k.by, k.victim], score });
    }
  });
  for (const c of clips) {
    c.start = Math.max(c.start, 0);
    if (opts.endFrame !== undefined) c.end = Math.min(c.end, opts.endFrame + post * 2);
  }
  // Long clips (a five-kill brawl) are worth a little less per second.
  const ranked = [...clips].sort((a, b) => b.score / Math.sqrt(clipSeconds(b, tickRate)) - a.score / Math.sqrt(clipSeconds(a, tickRate))
    || b.start - a.start);
  const final = clips.find((c) => c.kills.some((k) => k.decider === 'match'));
  const chosen: Clip[] = final ? [final] : [];
  let total = final ? clipSeconds(final, tickRate) : 0;
  // Every game gets its best play in (a Blitz series), as long as it is more than a lone plain kill.
  const games = [...new Set(clips.map((c) => c.kills[0].game))];
  if (games.length > 1) {
    for (const g of games) {
      if (chosen.some((c) => c.kills[0].game === g)) continue;
      const best = ranked.find((c) => c.kills[0].game === g);
      if (!best || best.score < 2 || chosen.length >= maxClips) continue;
      const t = clipSeconds(best, tickRate);
      if (total + t > maxSeconds) continue;
      chosen.push(best);
      total += t;
    }
  }
  for (const c of ranked) {
    if (chosen.length >= maxClips) break;
    if (chosen.includes(c)) continue;
    const t = clipSeconds(c, tickRate);
    if (chosen.length && total + t > maxSeconds) continue;
    chosen.push(c);
    total += t;
  }
  return chosen.sort((a, b) => a.start - b.start);
}

/** The caption under a kill: what made it special. */
export function killTag(kills: KillMoment[], i: number, tickRate: number): string {
  const k = kills[i];
  // Plain words, not "DOUBLE KILL" (yusef 2026-12-03 found it unclear): "2 KILLS IN 3 S", counted from this player's first kill of the run.
  const { n, from } = multiRun(kills, i, tickRate);
  const multi = n >= 2 ? `${n} KILLS IN ${Math.max(1, Math.round((k.frame - from) / tickRate))} S` : '';
  const how = k.how === 'rail' ? 'RAIL GUN' : k.how === 'ricochet' ? 'RICOCHET' : k.how === 'grenade' ? 'GRENADE' : k.how === 'zeus' ? 'ZEUS STRIKE'
    : k.how === 'trail' ? 'RAIL BURN' : k.how === 'wire' ? 'TRIPWIRE' : k.how === 'env' ? '' : k.dist >= 12 ? `${Math.round(k.dist)} M${k.aimed ? '' : ' NO-SCOPE'}` : k.dist > 0 && k.dist < 3.5 ? 'POINT BLANK' : '';
  const end = k.decider === 'match' ? 'MATCH POINT' : k.overtime ? 'OVERTIME' : '';
  return [multi, how, end].filter(Boolean).join(' · ');
}
