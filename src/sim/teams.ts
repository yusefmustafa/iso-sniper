import type { GameState, MatchRules } from './types';

/**
 * Team play (yusef, 2026-12-02): Blitz and HP have Teams on or off (yusef: not a pick of 2 or 3).
 * With Teams on (MatchRules.teams = TEAM_PICKS), every player picks Red, Blue or Green in the
 * room; MatchRules.team is each player slot's team, fixed when the match starts. Only the teams
 * someone is on take part, so 3v3, 2v2v2, 2v2 and even 4v2 all come out of the same switch.
 * Teammates can't hurt each other (yusef): bullets, Rail Gun beams and trails, tripwires and
 * grenades all pass through them. The map can still kill you (movers, The Bull...).
 * A team's score is its players' kills added up (Blitz) or a round won together (HP).
 */
/** How many teams a player can pick from (rules.teams when Teams is on). */
export const TEAM_PICKS = 3;
/** New seats are dealt between the first two teams (most rooms play two teams). */
export const TEAM_DEAL = 2;
/** Each team's color is the palette color of the same index (Red, Blue, Green). */
export const TEAM_NAMES = ['Red', 'Blue', 'Green'];
export const TEAM_COLOR = [0, 1, 2]; // indices into PALETTE

type HasRules = Pick<GameState, 'rules'>;

/** Is this a team match (with every slot given a team)? */
export const teamsOn = (r: Pick<MatchRules, 'teams' | 'team'>): boolean => (r.teams ?? 0) >= 2 && Array.isArray(r.team) && r.team.length > 0;

/** The team of a player slot, or -1 in a free-for-all. */
export const teamOf = (s: HasRules, id: number): number => (teamsOn(s.rules) ? s.rules.team![id] ?? -1 : -1);

/** Two different players on the same team (who can't hurt each other). */
export const allies = (s: HasRules, a: number, b: number): boolean => a !== b && teamsOn(s.rules) && s.rules.team![a] === s.rules.team![b];

/** What a player plays for: their team in a team match, else themselves (by slot). */
export const sideOf = (s: HasRules, id: number): number => (teamsOn(s.rules) ? s.rules.team![id] ?? id : id);

/** Every slot on the same side as `id` (just `id` in a free-for-all). */
export function sideMembers(s: HasRules & Pick<GameState, 'players'>, id: number): number[] {
  if (!teamsOn(s.rules)) return [id];
  const t = s.rules.team![id];
  return s.players.filter((p) => s.rules.team![p.id] === t).map((p) => p.id);
}

/** The sides in play: each team that has someone on it, or every player in a free-for-all. */
export function sides(s: HasRules & Pick<GameState, 'players'>): number[] {
  if (!teamsOn(s.rules)) return s.players.map((p) => p.id);
  return [...new Set(s.players.map((p) => s.rules.team![p.id]))].sort((a, b) => a - b);
}

/** A side's total of a per-slot count (kills, score...). */
export function sideTotal(s: HasRules & Pick<GameState, 'players'>, side: number, per: number[]): number {
  if (!teamsOn(s.rules)) return per[side] ?? 0;
  return s.players.reduce((sum, p) => sum + (s.rules.team![p.id] === side ? per[p.id] ?? 0 : 0), 0);
}

/**
 * Teams for a room's seats: everyone keeps the team they picked if it still exists, and anyone
 * without one joins the smallest team (the lowest numbered on a tie). `wanted` is by seat.
 */
export function balanceTeams(wanted: (number | null | undefined)[], picks: number, deal = picks): number[] {
  const out: number[] = [];
  const size = Array(picks).fill(0);
  wanted.forEach((w, i) => { if (Number.isInteger(w) && w! >= 0 && w! < picks) { out[i] = w!; size[w!]++; } });
  wanted.forEach((_, i) => {
    if (out[i] !== undefined) return;
    const dealt = size.slice(0, deal);
    const t = dealt.indexOf(Math.min(...dealt));
    out[i] = t; size[t]++;
  });
  return out;
}
