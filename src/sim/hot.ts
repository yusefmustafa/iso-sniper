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
/** What players see for each tier (yusef 2026-12-03). */
/** Tier names exactly as players see them (yusef 2026-12-05: "Amped Up! -> In the Static! -> Storm Surging!", then "capitalize the hotness levels... like AMPED UP!"). */
export const HOT_NAMES = ['', 'AMPED UP!', 'IN THE STATIC!', 'STORM SURGING!'];
/** The over-head tag's colour per tier, the same for every player: thunder yellow, deep electric blue (IN THE STATIC!; light blue #38b6ff was hard to read, yusef 2026-12-06; yusef 2026-12-05: red was hard to see), white hot. */
export const HOT_TAG_COLORS = ['#ffffff', '#ffd31a', '#1f74ff', '#ffffff'];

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
 * Lightning strikes called by the storm (tickSurgers): the mark shows on the floor for about stormWarn, then
 * lightning hits it and kills anyone inside stormRadius (the caller's kill). The caller and their
 * team are never hit. All from the seeded RNG, so every peer sees the same storm. `kill` lands a
 * lethal hit (sim's applyHit); true when it ended the round.
 */
export function tickStorms(state: GameState, cfg: Config, kill: (owner: PlayerState, q: PlayerState, dx: number, dz: number) => boolean) {
  const list = (state.strikes ??= []);
  for (let i = list.length - 1; i >= 0; i--) {
    const s = list[i];
    if (--s.ticks > 0) continue;
    list.splice(i, 1);
    const hits: number[] = [];
    for (const q of state.players) {
      if (q.hp <= 0 || q.id === s.owner || allies(state, s.owner, q.id) || q.invulnTicks > 0 || q.rollGuardTicks > 0) continue; // a roll's i-frames dodge it
      const dx = q.x - s.x, dz = q.z - s.z, d = dhypot(dx, dz);
      if (d > cfg.stormRadius + (q.shield > 0 ? Math.max(cfg.playerRadius, cfg.shieldRadius) : cfg.playerRadius)) continue; // a Shield bubble in reach takes it (sim attackRadius)
      hits.push(q.id);
    }
    state.events.push({ type: 'stormStrike', strike: s.id, owner: s.owner, x: s.x, z: s.z, hits });
    // Lightning kills (yusef 2026-12-02: "they instakill enemies"). The kill is the caller's.
    const owner = state.players[s.owner];
    for (const id of hits) {
      const q = state.players[id];
      const dx = q.x - s.x, dz = q.z - s.z, d = dhypot(dx, dz);
      if (kill(owner ?? q, q, d > 1e-6 ? dx / d : 1, d > 1e-6 ? dz / d : 0)) return; // the round or match just ended
    }
  }
}

/**
 * Tier 3 (lightning, yusef 2026-12-05): the storm strikes intermittently round the tier-3 player, on an
 * irregular timer, now and then two at once, at the spot inside stormSpread nearest the closest enemy
 * (scattered a little). Not tied to dashing; a strike kills whoever it catches (never them or their team).
 */
export function tickSurgers(state: GameState, cfg: Config) {
  for (const p of state.players) {
    if (cfg.hotStorm < 0.5 || hotTier(p, cfg) < 3) { p.stormTicks = 0; continue; }
    if (p.stormTicks === 0) { p.stormTicks = Math.max(1, ticks(cfg.stormFirst, cfg)); continue; }
    if (--p.stormTicks > 0) continue;
    const r = nextRandom(state);
    // Irregular, not a metronome: mostly quick, now and then a longer lull (r squared leans short).
    p.stormTicks = Math.max(1, ticks(cfg.stormInterval + r * r * cfg.stormJitter, cfg));
    const calls = nextRandom(state) < cfg.stormDouble ? 2 : 1;
    for (let c = 0; c < calls; c++) callStrike(state, p, cfg);
  }
}

function callStrike(state: GameState, p: PlayerState, cfg: Config) {
  const list = (state.strikes ??= []);
  // Aimed (yusef 2026-12-05): the spot inside the radius nearest the closest enemy standing.
  let at: PlayerState | null = null, best = Infinity;
  for (const q of state.players) {
    if (q.hp <= 0 || q.id === p.id || allies(state, p.id, q.id)) continue;
    const d = dhypot(q.x - p.x, q.z - p.z);
    if (d < best) { best = d; at = q; }
  }
  let x: number, z: number;
  const a = nextRandom(state) * Math.PI * 2, u = nextRandom(state);
  if (at) {
    const k = best > cfg.stormSpread ? cfg.stormSpread / best : 1;
    // Scattered a little round that spot (area-even), then kept inside the radius.
    const s = Math.sqrt(u) * cfg.stormScatter;
    x = p.x + (at.x - p.x) * k + dcos(a) * s; z = p.z + (at.z - p.z) * k + dsin(a) * s;
    const d = dhypot(x - p.x, z - p.z);
    if (d > cfg.stormSpread) { x = p.x + ((x - p.x) * cfg.stormSpread) / d; z = p.z + ((z - p.z) * cfg.stormSpread) / d; }
  } else {
    // Nobody to aim at: anywhere in the ring round them (area-even).
    const lo = cfg.stormMin * cfg.stormMin, hi = cfg.stormSpread * cfg.stormSpread;
    const r = Math.sqrt(lo + u * (hi - lo));
    x = p.x + dcos(a) * r; z = p.z + dsin(a) * r;
  }
  const hw = state.arena.width / 2 - 0.8, hd = state.arena.depth / 2 - 0.8;
  x = Math.max(-hw, Math.min(hw, x)); z = Math.max(-hd, Math.min(hd, z));
  const warn = Math.max(1, ticks(cfg.stormWarn * (0.75 + 0.6 * nextRandom(state)), cfg));
  const id = state.nextPickupId++;
  list.push({ id, owner: p.id, x, z, ticks: warn, total: warn });
  state.events.push({ type: 'stormMark', strike: id, owner: p.id, x, z, ticks: warn });
}
