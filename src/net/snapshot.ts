import { clonePool, hashPool } from '../sim/pool';
import { cloneStats, MAP_IDS, POWERUP_KINDS, type GameState, type Phase, type Stance } from '../sim/types';

/** Copy everything the sim mutates. The arena is static during a match, so it is shared. */
export function cloneState(s: GameState): GameState {
  return {
    ...s, score: [...s.score], players: s.players.map((p) => ({ ...p })), events: [], pickups: s.pickups.map((k) => ({ ...k })), padClocks: s.padClocks ? [...s.padClocks] : undefined, padWaits: s.padWaits ? [...s.padWaits] : undefined, wires: s.wires.map((w) => ({ ...w })), rails: s.rails.map((w) => ({ ...w })), grenades: s.grenades.map((g) => ({ ...g })), rockets: s.rockets.map((r) => ({ ...r })), strikes: s.strikes?.map((k) => ({ ...k })), beast: s.beast ? { ...s.beast } : undefined, horde: s.horde ? { ...s.horde, z: s.horde.z.map((z) => ({ ...z })) } : undefined,
    blitz: s.blitz ? { ...s.blitz, respawnTicks: [...s.blitz.respawnTicks] } : undefined,
    pool: s.pool ? clonePool(s.pool) : undefined,
    eight: s.eight ? {
      ...s.eight, balls: s.eight.balls.map((b) => ({ ...b })), groups: [...s.eight.groups], rot: [...s.eight.rot], sunk: [...s.eight.sunk],
      potted: [...s.eight.potted], fouls: [...s.eight.fouls],
    } : undefined,
    stats: cloneStats(s.stats),
    series: s.series ? {
      ...s.series, maps: [...s.series.maps], votes: [...s.series.votes], wins: [...s.series.wins], winners: [...s.series.winners], scores: s.series.scores.map((x) => [...x]), totals: cloneStats(s.series.totals),
    } : undefined,
  };
}

const PHASES: Phase[] = ['countdown', 'playing', 'roundEnd', 'matchEnd', 'vote'];
const STANCES: Stance[] = ['normal', 'sprint', 'roll', 'kneel'];

/** 32-bit FNV-1a over every simulated number, used to detect desyncs between peers. */
export function hashState(s: GameState): number {
  const nums: number[] = [s.tick, s.seed, PHASES.indexOf(s.phase), s.phaseTicks, s.round, ...s.score, s.hitstop, s.slowmoTicks,
    ...s.stats.shots, ...s.stats.hits, ...s.stats.charged, ...s.stats.longest, ...s.stats.kills, ...s.stats.deaths, ...s.stats.pickups, s.players.length, s.waiting];
  if (s.blitz) nums.push(s.blitz.clock, +s.blitz.overtime, ...s.blitz.respawnTicks);
  const sr = s.series;
  if (sr) {
    nums.push(sr.game, +sr.done, sr.pick, ...sr.votes, ...sr.wins, ...sr.winners, ...sr.maps.map((m) => MAP_IDS.indexOf(m)), ...sr.totals.kills, ...sr.totals.shots, ...sr.totals.pickups);
    for (const g of sr.scores) nums.push(...g);
  }
  if (s.pool) hashPool(s.pool, nums);
  const pl = s.eight;
  if (pl) {
    nums.push(pl.turn, +pl.rolling, pl.clock, pl.visits, ...pl.groups, ...pl.rot, pl.first, pl.sunk.length, ...pl.sunk, pl.foul, +pl.breakShot, pl.shooter, ...pl.potted, ...pl.fouls);
    for (const b of pl.balls) nums.push(b.x, b.z, b.vx, b.vz, +b.down);
  }
  nums.push(s.pickupClock, s.padNext ?? -1, s.padLast ?? -1, s.padWait ?? 0, s.padClocks?.length ?? 0, ...(s.padClocks ?? []), ...(s.padWaits ?? []), s.nextPickupId, s.pickups.length);
  for (const k of s.pickups) nums.push(k.id, POWERUP_KINDS.indexOf(k.kind), k.x, k.z, k.life, +k.pad, k.cooldown);
  nums.push(s.wires.length);
  for (const w of s.wires) nums.push(w.id, w.owner, w.ax, w.az, w.bx, w.bz, w.len, w.grown, w.life, w.caught);
  nums.push(s.rails.length);
  for (const w of s.rails) nums.push(w.id, w.owner, w.ax, w.az, w.bx, w.bz, w.life, w.total, w.caught);
  nums.push(s.strikes?.length ?? 0);
  for (const k of s.strikes ?? []) nums.push(k.id, k.owner, k.x, k.z, k.ticks, k.total);
  nums.push(s.grenades.length);
  for (const g of s.grenades) nums.push(g.id, g.owner, g.ox, g.oz, g.tx, g.tz, g.ticks, g.total);
  nums.push(s.broken?.length ?? 0, ...(s.broken ?? []), s.coverBack ?? 0);
  nums.push(s.rockets.length);
  for (const r of s.rockets) nums.push(r.id, r.owner, r.ox, r.oz, r.x, r.z, r.dx, r.dz, r.left);
  const b = s.beast;
  if (b) nums.push(b.phase, b.t, b.x, b.z, b.facing, b.target, b.retarget, b.act, b.actTicks, b.dirX, b.dirZ, b.aimX, b.aimZ, b.chargeCd, b.spitCd, b.volley, b.hp, b.hpMax, b.wx, b.wz, b.nav, b.owed);
  for (const m of s.arena.movers ?? []) if (m.lanes) { nums.push(m.offset, m.lanes.length); for (const l of m.lanes) nums.push(l.from.x, l.from.z, l.dir.x, l.dir.z); }
  if (s.tornado) nums.push(s.tornado.at, s.arena.rift?.stage ?? 0);
  const hd = s.horde;
  if (hd) { nums.push(hd.next, hd.n, hd.dry); for (const z of hd.z) nums.push(z.on, z.phase, z.t, z.x, z.z, z.facing, z.win, z.target, z.retarget, z.act, z.actTicks, z.hp, z.wx, z.wz, z.nav); }
  for (const p of s.players) {
    nums.push(p.x, p.z, p.vx, p.vz, p.aim, p.hp, STANCES.indexOf(p.stance), +p.ads, p.adsTicks, p.boltTicks, p.boltTotalTicks, p.gunRaiseTicks,
      p.rollTicks, p.rollDirX, p.rollDirZ, p.rollCooldownTicks, p.sinceRollTicks, p.fireBuffer, p.rollBuffer,
      p.knockX, p.knockZ, p.knockTicks, p.stunTicks, p.invulnTicks, +p.adsLock, p.sprintRamp, p.sprintBlockTicks, +p.prevFire, +p.prevRoll,
      p.phaseCharges, +p.rollPhased, p.railshotShots, p.grenadeShots, p.ricochetShots, p.tripwireShots, p.shield, p.fpsrailShots, p.railWindTicks, p.aimDist, p.rollTotalTicks, p.streak, p.stormTicks, p.bloom, p.rollStale, p.rollLevel, p.rollRestTicks, p.rollGuardTicks, p.rocketShots, p.rocketQueued, p.shovedBy, p.shovedTicks, p.ammo, p.reloading);
  }
  const bytes = new Uint8Array(new Float64Array(nums).buffer);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
