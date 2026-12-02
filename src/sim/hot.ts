import type { Config } from '../config';
import type { GameState, PlayerState } from './types';
import { allies, sideOf } from './teams';
import { nextRandom } from './rng';
import { dcos, dhypot, dsin } from './dmath';

/**
 * Hot streak (yusef, 2026-12-02): kills in a row without dying make a player "hot". Each tier
 * runs, rolls and reloads a little faster, and the renderer wraps them in a flaming aura that
 * grows with the tier. Everything here is a pure function of the player's streak and the config,
 * so every peer agrees and rollback replays it exactly. Dying (or a new Blitz game) ends it.
 */
export const HOT_TIERS = 3;
export const HOT_NAMES = ['', 'CHARGED', 'PHASE', 'ZEUS'];

/** 0 (not hot) to 3 for this many kills in a row. */
export function tierFor(streak: number, cfg: Config): number {
  if (cfg.hotStreak < 0.5) return 0;
  if (streak >= cfg.hotKills3) return 3;
  if (streak >= cfg.hotKills2) return 2;
  if (streak >= cfg.hotKills1) return 1;
  return 0;
}

export const hotTier = (p: Pick<PlayerState, 'streak' | 'hp'>, cfg: Config) => (p.hp > 0 ? tierFor(p.streak, cfg) : 0);

/** Run speed multiplier: +hotSpeed once hot (any tier). */
export const hotRun = (p: PlayerState, cfg: Config) => 1 + (hotTier(p, cfg) > 0 ? cfg.hotSpeed : 0);
/** Tier 2 and up: rolls are Phase dashes (a roll's distance and cooldown). */
export const hotDashes = (p: PlayerState, cfg: Config) => cfg.hotDash >= 0.5 && hotTier(p, cfg) >= 2;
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

const ticks = (s: number, cfg: Config) => Math.round(s * cfg.tickRate);

/**
 * Tier 3 (Zeus): a storm follows the player. Every stormInterval (+ jitter) it calls a strike
 * near one of their enemies; the mark shows on the floor for stormWarn, then lightning hits it and
 * stuns anyone inside stormRadius (no damage). The caller and their team are never stunned.
 * All from the seeded RNG, so every peer sees the same storm.
 */
export function tickStorms(state: GameState, cfg: Config) {
  const list = (state.strikes ??= []);
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i];
    if (--s.ticks > 0) continue;
    list.splice(i, 1);
    const hits: number[] = [];
    for (const q of state.players) {
      if (q.hp <= 0 || q.id === s.owner || allies(state, s.owner, q.id) || q.invulnTicks > 0) continue;
      const dx = q.x - s.x, dz = q.z - s.z, d = dhypot(dx, dz);
      if (d > cfg.stormRadius + cfg.playerRadius) continue;
      hits.push(q.id);
      q.stunTicks = Math.max(q.stunTicks, ticks(cfg.stormStun, cfg));
      const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
      q.knockX = nx * cfg.stormKnock / cfg.knockbackTime;
      q.knockZ = nz * cfg.stormKnock / cfg.knockbackTime;
      q.knockTicks = ticks(cfg.knockbackTime, cfg);
      q.ads = false; q.adsTicks = 0; q.adsLock = true; q.railWindTicks = 0;
      if (q.stance === 'kneel') q.stance = 'normal';
    }
    state.events.push({ type: 'stormStrike', strike: s.id, owner: s.owner, x: s.x, z: s.z, hits });
  }
  if (cfg.hotStorm < 0.5) return;
  for (const p of state.players) {
    if (hotTier(p, cfg) < 3) { p.stormTicks = 0; continue; }
    if (p.stormTicks === 0) { p.stormTicks = Math.max(1, ticks(cfg.stormFirst, cfg)); continue; }
    if (--p.stormTicks > 0) continue;
    p.stormTicks = Math.max(1, ticks(cfg.stormInterval + nextRandom(state) * cfg.stormJitter, cfg));
    // Called on a random enemy (alive), landing near them; with nobody around, near the caller.
    const foes = state.players.filter((q) => q.hp > 0 && q.id !== p.id && !allies(state, p.id, q.id));
    const at = foes.length ? foes[Math.floor(nextRandom(state) * foes.length) % foes.length] : p;
    const a = nextRandom(state) * Math.PI * 2;
    const r = foes.length ? nextRandom(state) * cfg.stormSpread : 3 + nextRandom(state) * 4;
    const hw = state.arena.width / 2 - 0.8, hd = state.arena.depth / 2 - 0.8;
    const x = Math.max(-hw, Math.min(hw, at.x + dcos(a) * r)), z = Math.max(-hd, Math.min(hd, at.z + dsin(a) * r));
    const warn = Math.max(1, ticks(cfg.stormWarn, cfg));
    const id = state.nextPickupId++;
    list.push({ id, owner: p.id, x, z, ticks: warn, total: warn });
    state.events.push({ type: 'stormMark', strike: id, owner: p.id, x, z, ticks: warn });
  }
}
