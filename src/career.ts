/**
 * Career stats: every online match you finish, added up in this browser's localStorage (no account, nothing
 * sent anywhere). Head-to-head records are kept by the other player's name, since there are no accounts:
 * someone who changes their name starts a new record, and two people with one name share it.
 */
import type { KillMoment } from './replay/recorder';
import { sideOf, teamsOn } from './sim/teams';
import type { GameState, GameMode } from './sim/types';

const KEY = 'snipefight:career';
const RECENT_MAX = 12;
const RIVALS_MAX = 60;

export interface Rival { name: string; wins: number; losses: number; draws: number; kills: number; deaths: number; last: number }
export interface RecentMatch { at: number; mode: GameMode; result: Result; place: number; players: number; kills: number; deaths: number; map?: string; teams?: boolean }
export type Result = 'win' | 'loss' | 'draw';

export interface Career {
  v: 1;
  matches: number; wins: number; losses: number; draws: number;
  kills: number; deaths: number; shots: number; hits: number; railHits: number; pickups: number;
  longest: number; // meters
  bestKills: number; // most kills in one match
  bestStreak: number; // most kills in a row without dying
  gamesWon: number; // Blitz games (each map) won
  since: number; // first match, ms since epoch
  rivals: Record<string, Rival>;
  recent: RecentMatch[];
}

export const emptyCareer = (): Career => ({
  v: 1, matches: 0, wins: 0, losses: 0, draws: 0, kills: 0, deaths: 0, shots: 0, hits: 0, railHits: 0, pickups: 0,
  longest: 0, bestKills: 0, bestStreak: 0, gamesWon: 0, since: 0, rivals: {}, recent: [],
});

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

export function loadCareer(): Career {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!raw || raw.v !== 1) return emptyCareer();
    const c = emptyCareer();
    for (const k of Object.keys(c) as (keyof Career)[]) if (typeof c[k] === 'number') (c as unknown as Record<string, number>)[k] = num(raw[k]);
    c.v = 1;
    if (raw.rivals && typeof raw.rivals === 'object') {
      for (const [k, r] of Object.entries(raw.rivals as Record<string, Partial<Rival>>)) {
        if (!r || typeof r.name !== 'string') continue;
        c.rivals[k] = { name: r.name.slice(0, 24), wins: num(r.wins), losses: num(r.losses), draws: num(r.draws), kills: num(r.kills), deaths: num(r.deaths), last: num(r.last) };
      }
    }
    if (Array.isArray(raw.recent)) c.recent = raw.recent.filter((m: RecentMatch) => m && ['win', 'loss', 'draw'].includes(m.result)).slice(0, RECENT_MAX);
    return c;
  } catch { return emptyCareer(); }
}

function save(c: Career) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* full or blocked: kept for this visit */ }
}

/** One finished match from your side. */
export interface MatchSummary {
  mode: GameMode;
  map?: string;
  result: Result;
  place: number; // 1 = first (ties share a place)
  players: number;
  teams: boolean;
  kills: number; deaths: number; shots: number; hits: number; railHits: number; pickups: number; longest: number;
  gamesWon: number;
  bestStreak: number;
  /** Everyone you played against (not teammates, not bots): your result against each. */
  versus: { name: string; result: Result; kills: number; deaths: number }[];
}

export const rivalKey = (name: string) => name.trim().toLowerCase();

/**
 * Who placed where: Blitz by games won (then kills, then fewest deaths), other modes by score then kills.
 * A team counts as one side (Blitz series: games won are shared; otherwise the team's score adds up).
 */
function standings(s: GameState): (i: number) => number[] {
  const sr = s.series;
  const n = s.players.length;
  const own = (i: number) => (sr ? [sr.wins[i], sr.totals.kills[i], -sr.totals.deaths[i]] : [s.score[i], s.stats.kills[i]]);
  if (!teamsOn(s.rules)) return own;
  const members = (side: number) => [...Array(n).keys()].filter((j) => sideOf(s, j) === side);
  return (i: number) => {
    const m = members(sideOf(s, i));
    return sr ? [Math.max(...m.map((j) => sr.wins[j]))] : [m.reduce((t, j) => t + s.score[j], 0)];
  };
}

const cmp = (a: number[], b: number[]) => { for (let k = 0; k < Math.max(a.length, b.length); k++) if ((a[k] ?? 0) !== (b[k] ?? 0)) return (a[k] ?? 0) - (b[k] ?? 0); return 0; };
const resultOf = (d: number): Result => (d > 0 ? 'win' : d < 0 ? 'loss' : 'draw');

/** Your side of a finished match. `bots[i]`: that seat was a bot (left out of head-to-head). */
export function summarizeMatch(s: GameState, me: number, names: string[], bots: boolean[], kills: KillMoment[]): MatchSummary {
  const n = s.players.length;
  const val = standings(s);
  const teams = teamsOn(s.rules);
  const mine = val(me);
  const others = [...Array(n).keys()].filter((j) => j !== me && (!teams || sideOf(s, j) !== sideOf(s, me)));
  const place = 1 + others.filter((j) => cmp(val(j), mine) > 0).length;
  const best = others.length ? others.map(val).sort((a, b) => cmp(b, a))[0] : mine;
  const result = resultOf(cmp(mine, best));
  const t = s.series?.totals ?? s.stats;
  let streak = 0, bestStreak = 0;
  for (const k of kills) {
    if (k.victim === me) streak = 0;
    else if (k.by === me) bestStreak = Math.max(bestStreak, ++streak);
  }
  const versus = others.filter((j) => !bots[j] && names[j]).map((j) => ({
    name: names[j],
    result: resultOf(cmp(mine, val(j))),
    kills: kills.filter((k) => k.by === me && k.victim === j).length,
    deaths: kills.filter((k) => k.by === j && k.victim === me).length,
  }));
  return {
    mode: s.rules.mode, map: s.series ? undefined : s.arena.map, result, place, players: n, teams,
    kills: t.kills[me] ?? 0, deaths: t.deaths[me] ?? 0, shots: t.shots[me] ?? 0, hits: t.hits[me] ?? 0, railHits: t.charged[me] ?? 0,
    pickups: t.pickups[me] ?? 0, longest: t.longest[me] ?? 0, gamesWon: s.series?.wins[me] ?? 0, bestStreak, versus,
  };
}

/** Add a finished match to the career and save it. */
export function recordMatch(m: MatchSummary, now = Date.now()): Career {
  const c = loadCareer();
  c.matches++;
  if (m.result === 'win') c.wins++; else if (m.result === 'loss') c.losses++; else c.draws++;
  c.kills += m.kills; c.deaths += m.deaths; c.shots += m.shots; c.hits += m.hits; c.railHits += m.railHits; c.pickups += m.pickups;
  c.gamesWon += m.gamesWon;
  c.longest = Math.max(c.longest, m.longest);
  c.bestKills = Math.max(c.bestKills, m.kills);
  c.bestStreak = Math.max(c.bestStreak, m.bestStreak);
  if (!c.since) c.since = now;
  for (const v of m.versus) {
    const k = rivalKey(v.name);
    if (!k) continue;
    const r = c.rivals[k] ?? { name: v.name, wins: 0, losses: 0, draws: 0, kills: 0, deaths: 0, last: 0 };
    r.name = v.name;
    if (v.result === 'win') r.wins++; else if (v.result === 'loss') r.losses++; else r.draws++;
    r.kills += v.kills; r.deaths += v.deaths; r.last = now;
    c.rivals[k] = r;
  }
  // Keep the most recent rivals.
  const keys = Object.keys(c.rivals);
  if (keys.length > RIVALS_MAX) keys.sort((a, b) => c.rivals[b].last - c.rivals[a].last).slice(RIVALS_MAX).forEach((k) => delete c.rivals[k]);
  c.recent.unshift({ at: now, mode: m.mode, result: m.result, place: m.place, players: m.players, kills: m.kills, deaths: m.deaths, map: m.map, teams: m.teams || undefined });
  c.recent = c.recent.slice(0, RECENT_MAX);
  save(c);
  return c;
}

/** Your record against someone, by name (null: never played them). */
export const rivalOf = (c: Career, name: string): Rival | null => c.rivals[rivalKey(name)] ?? null;

export const accuracy = (c: Pick<Career, 'shots' | 'hits'>) => (c.shots ? Math.round((100 * c.hits) / c.shots) : 0);
export const kd = (c: Pick<Career, 'kills' | 'deaths'>) => (c.deaths ? (c.kills / c.deaths).toFixed(2) : c.kills ? c.kills.toFixed(2) : '0.00');
export const recordText = (r: Pick<Rival, 'wins' | 'losses' | 'draws'>) => `${r.wins}–${r.losses}${r.draws ? `–${r.draws}` : ''}`;
