import type { Config } from '../config';
import type { GameState, PlayerState } from './types';
import { sideOf } from './teams';

/**
 * Hot streak (yusef, 2026-12-02): kills in a row without dying make a player "hot". Each tier
 * runs, rolls and reloads a little faster, and the renderer wraps them in a flaming aura that
 * grows with the tier. Everything here is a pure function of the player's streak and the config,
 * so every peer agrees and rollback replays it exactly. Dying (or a new Blitz game) ends it.
 */
export const HOT_TIERS = 3;
export const HOT_NAMES = ['', 'HOT', 'ON FIRE', 'BLAZING'];

/** 0 (not hot) to 3 for this many kills in a row. */
export function tierFor(streak: number, cfg: Config): number {
  if (cfg.hotStreak < 0.5) return 0;
  if (streak >= cfg.hotKills3) return 3;
  if (streak >= cfg.hotKills2) return 2;
  if (streak >= cfg.hotKills1) return 1;
  return 0;
}

export const hotTier = (p: Pick<PlayerState, 'streak' | 'hp'>, cfg: Config) => (p.hp > 0 ? tierFor(p.streak, cfg) : 0);

/** Run speed multiplier. */
export const hotRun = (p: PlayerState, cfg: Config) => 1 + cfg.hotSpeed * hotTier(p, cfg);
/** Roll speed multiplier: the roll and its cooldown take 1/this as long. */
export const hotRoll = (p: PlayerState, cfg: Config) => 1 + cfg.hotRoll * hotTier(p, cfg);
/** Reload speed multiplier: the bolt takes 1/this as long. */
export const hotReload = (p: PlayerState, cfg: Config) => 1 + cfg.hotReload * hotTier(p, cfg);

/** p killed o: o's streak ends, p's grows (not for a kill by the map, a teammate, or from beyond the grave). */
export function countKill(state: GameState, p: PlayerState, o: PlayerState, cfg: Config) {
  o.streak = 0;
  if (p.id === o.id || p.hp <= 0 || sideOf(state, p.id) === sideOf(state, o.id)) return;
  const before = tierFor(p.streak, cfg);
  p.streak++;
  const after = tierFor(p.streak, cfg);
  if (after > before) state.events.push({ type: 'hot', player: p.id, tier: after, streak: p.streak });
}
