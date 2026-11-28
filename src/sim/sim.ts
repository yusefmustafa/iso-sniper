import { config as defaultConfig, type Config } from '../config';
import { defaultArena, rayToCircle, rayToWorld, resolveCircle } from './arena';
import { datan2, dcos, dhypot, dsin } from './dmath';
import { nextRandom } from './rng';
import { emptyStats, MAX_PLAYERS, type Command, type GameState, type PlayerState } from './types';

/**
 * The game rules. step() is a pure function of (state, commands, config):
 * no clocks, no Math.random, no DOM. That makes it deterministic, testable
 * headless, and runnable on a server later for online play.
 */

const DEG = Math.PI / 180;
export const MUZZLE_OFFSET = 0.6; // muzzle distance in front of the body center
export const MUZZLE_SIDE = 0.13; // the rifle sits on the right shoulder: shots travel this far right of the body's center line

/**
 * Where a shot starts. Shots go along the rifle's line, a little right of the body's center,
 * and the laser and the mouse aim use this same line, so what the laser touches is what gets hit.
 */
export function shotOrigin(x: number, z: number, aim: number) {
  const fx = dcos(aim), fz = dsin(aim);
  return { x: x + fx * MUZZLE_OFFSET * 0.5 - fz * MUZZLE_SIDE, z: z + fz * MUZZLE_OFFSET * 0.5 + fx * MUZZLE_SIDE };
}

/** The aim angle whose shot line (see shotOrigin) passes through the point (px, pz). */
export function aimThrough(x: number, z: number, px: number, pz: number): number {
  const dx = px - x, dz = pz - z;
  const d = Math.hypot(dx, dz);
  const toward = Math.atan2(dz, dx);
  // The line runs MUZZLE_SIDE to the right of center, so turn a little left to put it on the point.
  return d > MUZZLE_SIDE * 2 ? toward - Math.asin(MUZZLE_SIDE / d) : toward;
}

export const secToTicks = (s: number, cfg: Config = defaultConfig) => Math.round(s * cfg.tickRate);

/**
 * Which spawn a player uses this round. In a free-for-all the spawns rotate
 * every round so nobody keeps the best corner; a duel keeps its two sides.
 */
export const spawnIndex = (id: number, state: Pick<GameState, 'arena' | 'round'>) => {
  const n = state.arena.spawns.length; // one spawn per player
  return n > 2 ? (id + state.round - 1) % n : id;
};

export function newPlayer(id: number, state: GameState, dummy: boolean, cfg: Config): PlayerState {
  const s = state.arena.spawns[spawnIndex(id, state)];
  return {
    id, x: s.x, z: s.z, vx: 0, vz: 0, aim: s.aim, hp: cfg.maxHp,
    stance: 'normal', ads: false, adsTicks: 0, boltTicks: 0, gunRaiseTicks: 0,
    rollTicks: 0, rollDirX: 0, rollDirZ: 0, rollCooldownTicks: 0, sinceRollTicks: 9999,
    fireBuffer: 0, rollBuffer: 0, knockX: 0, knockZ: 0, knockTicks: 0, stunTicks: 0, invulnTicks: 0, adsLock: false, sprintRamp: 0,
    prevFire: false, prevRoll: false, dummy,
  };
}

/**
 * A new match. `players` is 2 (a duel) to 4 (free-for-all). `dummyP2` makes
 * every player but the first a practice dummy.
 */
export function createGame(opts: { seed?: number; dummyP2?: boolean; players?: number } = {}, cfg: Config = defaultConfig): GameState {
  const n = Math.max(2, Math.min(MAX_PLAYERS, opts.players ?? 2));
  const state: GameState = {
    tick: 0, seed: opts.seed ?? 12345, phase: 'countdown', phaseTicks: secToTicks(cfg.countdownTime, cfg),
    round: 1, score: Array(n).fill(0), hitstop: 0, slowmoTicks: 0, players: [], stats: emptyStats(n), arena: defaultArena(n), events: [],
  };
  for (let i = 0; i < n; i++) state.players.push(newPlayer(i, state, i > 0 && !!opts.dummyP2, cfg));
  state.events.push({ type: 'roundStart', round: 1 });
  return state;
}

export function resetRound(state: GameState, cfg: Config = defaultConfig) {
  state.players = state.players.map((p) => newPlayer(p.id, state, p.dummy, cfg));
  state.phase = 'countdown';
  state.phaseTicks = secToTicks(cfg.countdownTime, cfg);
  state.events.push({ type: 'roundStart', round: state.round });
}

export const hitRadius = (p: PlayerState, cfg: Config = defaultConfig) =>
  p.stance === 'kneel' ? cfg.kneelRadius : cfg.playerRadius;

/**
 * The empowered (2 HP) shot only charges in a kneel, i.e. after rolling
 * straight into focus. Standing focus is accurate but never empowered.
 */
export const chargeTicksFor = (_p: PlayerState, cfg: Config = defaultConfig) =>
  secToTicks(cfg.kneelChargeTime, cfg);

/** 0..1 progress of the empowered charge; 0 unless kneeling in focus. */
export const chargeProgress = (p: PlayerState, cfg: Config = defaultConfig) =>
  p.ads && p.stance === 'kneel' ? Math.min(1, p.adsTicks / Math.max(1, chargeTicksFor(p, cfg))) : 0;

export const isCharged = (p: PlayerState, cfg: Config = defaultConfig) =>
  p.ads && p.stance === 'kneel' && p.adsTicks >= chargeTicksFor(p, cfg);

/** Can this player's gun fire or aim right now (ignoring the bolt)? */
export const gunUp = (p: PlayerState) => p.stance !== 'roll' && p.stance !== 'sprint' && p.gunRaiseTicks === 0;

/** Advance the game by one tick. Mutates state; read state.events afterwards for effects. */
export function step(state: GameState, commands: Command[], cfg: Config = defaultConfig): void {
  state.events = [];
  state.tick++;

  if (state.slowmoTicks > 0) state.slowmoTicks--;

  // Hitstop freezes the whole world for a few frames on impact. Input presses
  // still land in the buffer, so nothing the player does is lost.
  if (state.hitstop > 0) {
    state.hitstop--;
    state.players.forEach((p, i) => bufferPresses(p, commands[i], cfg));
    return;
  }

  switch (state.phase) {
    case 'countdown': {
      const before = Math.ceil(state.phaseTicks / cfg.tickRate);
      state.phaseTicks--;
      const after = Math.ceil(state.phaseTicks / cfg.tickRate);
      if (after !== before && after > 0) state.events.push({ type: 'countdown', secondsLeft: after });
      // Players can aim during the countdown but not move or shoot.
      state.players.forEach((p, i) => {
        const c = commands[i];
        if (!p.dummy && c && c.aimActive) p.aim = c.aim;
        if (c) { p.prevFire = c.fire; p.prevRoll = c.roll; }
      });
      if (state.phaseTicks <= 0) {
        state.phase = 'playing';
        state.events.push({ type: 'countdown', secondsLeft: 0 });
      }
      return;
    }
    case 'roundEnd': {
      state.phaseTicks -= timeScale(state, cfg);
      state.players.forEach((p) => integrate(state, p, cfg, true));
      if (state.phaseTicks <= 0) {
        state.round++;
        resetRound(state, cfg);
      }
      return;
    }
    case 'matchEnd':
      state.players.forEach((p) => integrate(state, p, cfg, true));
      // Either player can call the rematch. It goes through the sim so both
      // machines restart on the same tick.
      if (state.slowmoTicks === 0 && commands.some((c) => c?.start)) restartMatch(state, cfg);
      return;
    case 'playing':
      break;
  }

  // The practice dummy normally gets empty commands; the dev toggle can make it shoot.
  // Players who are out this round (free-for-all) do nothing until the next one.
  for (const p of state.players) {
    if (state.phase !== 'playing') break; // the round was just won
    if (p.hp > 0) updatePlayer(state, p, commands[p.id], cfg);
    else if (state.sandbox && --state.sandbox.respawnTicks[p.id] <= 0) respawn(state, p.id, cfg);
  }
  separatePlayers(state, cfg);
}

function bufferPresses(p: PlayerState, c: Command | undefined, cfg: Config) {
  if (!c) return;
  if (c.fire && !p.prevFire) p.fireBuffer = secToTicks(cfg.inputBuffer, cfg);
  if (c.roll && !p.prevRoll) p.rollBuffer = secToTicks(cfg.inputBuffer, cfg);
  p.prevFire = c.fire;
  p.prevRoll = c.roll;
}

function updatePlayer(state: GameState, p: PlayerState, c: Command | undefined, cfg: Config) {
  // Timers
  if (p.fireBuffer > 0) p.fireBuffer--;
  if (p.rollBuffer > 0) p.rollBuffer--;
  if (p.rollCooldownTicks > 0) p.rollCooldownTicks--;
  if (p.gunRaiseTicks > 0) p.gunRaiseTicks--;
  if (p.boltTicks > 0) {
    p.boltTicks--;
    if (p.boltTicks === 0) state.events.push({ type: 'boltReady', player: p.id });
  }
  if (p.stance !== 'roll') p.sinceRollTicks++;
  if (p.invulnTicks > 0) p.invulnTicks--;

  // A hit cancels focus until the button is let go (checked on the raw input, before the stun hides it).
  if (!c?.ads) p.adsLock = false;

  // Hit stun: input is ignored for a moment (aim still follows the cursor). Held buttons are
  // tracked so nothing fires the instant the stun ends, and buffered presses are dropped.
  if (p.stunTicks > 0) {
    p.stunTicks--;
    if (c) { if (c.aimActive) p.aim = c.aim; p.prevFire = c.fire; p.prevRoll = c.roll; }
    p.fireBuffer = 0; p.rollBuffer = 0;
    c = undefined;
  }

  bufferPresses(p, c, cfg);

  // Move input, clamped to the unit circle
  let mx = c?.moveX ?? 0, mz = c?.moveZ ?? 0;
  const mlen = dhypot(mx, mz);
  if (mlen > 1) { mx /= mlen; mz /= mlen; }
  const moving = mlen > 0.15;
  const wantsAds = !!c?.ads;

  // Aim: explicit aim input wins. A gamepad with an idle right stick faces the move direction.
  // Aim keeps tracking during a roll (the flip is drawn along the roll direction).
  if (c) {
    if (c.aimActive) p.aim = c.aim;
    else if (moving && !wantsAds && p.stance !== 'kneel' && p.stance !== 'roll') p.aim = datan2(mz, mx);
  }

  // Roll start (buffered press)
  if (p.rollBuffer > 0 && p.rollCooldownTicks === 0 && p.stance !== 'roll') {
    p.rollBuffer = 0;
    // Roll toward the move direction (falls back to the aim when standing still), or always toward the aim.
    const towardAim = cfg.rollTowardCursor >= 0.5 || !moving;
    const dx = towardAim ? dcos(p.aim) : mx / Math.max(mlen, 1e-6);
    const dz = towardAim ? dsin(p.aim) : mz / Math.max(mlen, 1e-6);
    const n = dhypot(dx, dz) || 1;
    p.rollDirX = dx / n; p.rollDirZ = dz / n;
    p.stance = 'roll';
    p.rollTicks = secToTicks(cfg.rollTime, cfg);
    p.ads = false; p.adsTicks = 0;
    p.gunRaiseTicks = 0;
    state.events.push({ type: 'roll', player: p.id });
  }

  // Roll end: ADS held (or pressed shortly after) drops you into a kneel.
  if (p.stance === 'roll' && p.rollTicks === 0) {
    p.stance = 'normal';
    p.sinceRollTicks = 0;
    p.rollCooldownTicks = secToTicks(cfg.rollCooldown, cfg);
  }
  // The kneel (and with it the empowered shot) needs the roll button still held.
  const holdingRoll = !!c?.roll;
  if (p.stance === 'normal' && wantsAds && holdingRoll && !p.ads && p.sinceRollTicks <= secToTicks(cfg.kneelWindow, cfg)) {
    p.stance = 'kneel';
    state.events.push({ type: 'kneel', player: p.id });
  }

  // Kneel exit: letting go of focus or of the roll button stands you up. Move
  // input is ignored while kneeling, so a player still holding the stick stays planted.
  if (p.stance === 'kneel' && (!wantsAds || !holdingRoll)) p.stance = 'normal';

  // Sprint: needs movement, and ADS overrides it.
  if (p.stance === 'normal' && c?.sprint && moving && !wantsAds) p.stance = 'sprint';
  else if (p.stance === 'sprint' && (!c?.sprint || !moving || wantsAds)) {
    p.stance = 'normal';
    p.gunRaiseTicks = secToTicks(cfg.gunRaiseTime, cfg);
  }
  p.sprintRamp = p.stance === 'sprint'
    ? Math.min(1, p.sprintRamp + 1 / Math.max(1, secToTicks(cfg.sprintRampTime, cfg)))
    : 0;

  // ADS and charge
  const canAds = wantsAds && !p.adsLock && gunUp(p);
  if (canAds) {
    if (!p.ads) { p.ads = true; p.adsTicks = 0; }
    const wasCharged = isCharged(p, cfg);
    // The charge only builds while the chamber is loaded.
    if (p.boltTicks === 0) p.adsTicks++;
    if (!wasCharged && isCharged(p, cfg)) state.events.push({ type: 'charged', player: p.id });
  } else {
    p.ads = false; p.adsTicks = 0;
  }

  // Fire (buffered press)
  if (p.fireBuffer > 0 && p.boltTicks === 0 && gunUp(p)) {
    p.fireBuffer = 0;
    fire(state, p, cfg);
  }

  // Movement velocity
  let speed = cfg.walkSpeed;
  if (p.stance === 'sprint') speed = cfg.walkSpeed + (cfg.sprintSpeed - cfg.walkSpeed) * p.sprintRamp;
  if (p.ads) speed = cfg.adsSpeed;
  if (p.stance === 'kneel') speed = 0;

  const dt = 1 / cfg.tickRate;
  if (p.stance === 'roll') {
    const total = secToTicks(cfg.rollTime, cfg);
    const t = (total - p.rollTicks) / total; // 0..1 through the roll
    // Full speed for the first half, then a smooth ease down to rollEndSpeedFactor,
    // which is close to walking speed so the roll hands its momentum to the run.
    const end = cfg.rollEndSpeedFactor;
    const hold = 0.5;
    const peak = cfg.rollDistance / (cfg.rollTime * (hold + (1 - hold) * (1 + end) / 2));
    const u = t < hold ? 0 : (t - hold) / (1 - hold);
    const f = 1 - (1 - end) * u * u * (3 - 2 * u);
    p.vx = p.rollDirX * peak * f;
    p.vz = p.rollDirZ * peak * f;
    p.rollTicks--;
  } else {
    const tx = mx * speed, tz = mz * speed;
    const accelerating = tx * p.vx + tz * p.vz >= 0 && dhypot(tx, tz) > 1e-6;
    const rate = (accelerating ? cfg.walkSpeed / cfg.accelTime : cfg.walkSpeed / cfg.stopTime) * dt;
    const dx = tx - p.vx, dz = tz - p.vz;
    const dl = dhypot(dx, dz);
    if (dl <= rate) { p.vx = tx; p.vz = tz; }
    else { p.vx += (dx / dl) * rate; p.vz += (dz / dl) * rate; }
  }

  integrate(state, p, cfg, false);
}

/**
 * Slow motion after a round-winning shot. Ticks keep their real-time pace (both
 * online peers must tick at the same rate), so slow motion shrinks the time step
 * instead of slowing the tick loop.
 */
export const timeScale = (state: GameState, cfg: Config = defaultConfig) =>
  state.slowmoTicks > 0 ? cfg.finalShotSlowmo : 1;

function integrate(state: GameState, p: PlayerState, cfg: Config, frictionOnly: boolean) {
  const scale = timeScale(state, cfg);
  const dt = scale / cfg.tickRate;
  if (frictionOnly) {
    // Outside of play, players slide to a stop but keep their knockback.
    const k = Math.max(0, 1 - (cfg.walkSpeed / cfg.stopTime) * dt / Math.max(dhypot(p.vx, p.vz), 1e-6));
    p.vx *= k; p.vz *= k;
  }
  let kx = 0, kz = 0;
  if (p.knockTicks > 0) {
    const f = p.knockTicks / secToTicks(cfg.knockbackTime, cfg);
    kx = p.knockX * f * 2; kz = p.knockZ * f * 2; // linear decay, integrates to the knockback distance
    p.knockTicks = Math.max(0, p.knockTicks - scale);
  }
  p.x += (p.vx + kx) * dt;
  p.z += (p.vz + kz) * dt;
  resolveCircle(state.arena, p, hitRadius(p, cfg));
}

function separatePlayers(state: GameState, cfg: Config) {
  const ps = state.players;
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i], b = ps[j];
    if (a.hp <= 0 || b.hp <= 0) continue;
    const ra = hitRadius(a, cfg), rb = hitRadius(b, cfg);
    const dx = b.x - a.x, dz = b.z - a.z;
    const d = dhypot(dx, dz);
    const min = ra + rb;
    if (d >= min || d < 1e-6) continue;
    const push = (min - d) / 2;
    a.x -= (dx / d) * push; a.z -= (dz / d) * push;
    b.x += (dx / d) * push; b.z += (dz / d) * push;
    resolveCircle(state.arena, a, ra);
    resolveCircle(state.arena, b, rb);
  }
}

function fire(state: GameState, p: PlayerState, cfg: Config) {
  const aimed = p.ads;
  const charged = isCharged(p, cfg);
  // Hip-fire spreads randomly inside the cone; an aimed shot goes exactly down the laser.
  const spread = aimed ? 0 : (nextRandom(state) - 0.5) * cfg.hipSpreadDeg * DEG;
  const ang = p.aim + spread;
  const dx = dcos(ang), dz = dsin(ang);
  const { x: ox, z: oz } = shotOrigin(p.x, p.z, p.aim);

  const wallDist = rayToWorld(state.arena, ox, oz, dx, dz, cfg.shotRange);
  let hit: number | null = null;
  let dist = wallDist;
  for (const o of state.players) {
    if (o.id === p.id || o.hp <= 0) continue;
    const t = rayToCircle(ox, oz, dx, dz, o.x, o.z, hitRadius(o, cfg));
    if (t < dist) { dist = t; hit = o.id; }
  }

  state.events.push({
    type: 'shot', player: p.id, fromX: ox, fromZ: oz,
    toX: ox + dx * dist, toZ: oz + dz * dist, charged, aimed, hit,
    blocked: hit !== null && state.players[hit].invulnTicks > 0,
  });

  p.boltTicks = secToTicks(cfg.boltTime, cfg);
  p.adsTicks = 0; // the next charge starts over

  // The empowered shot kicks the shooter back out of the kneel (Graves-style, short).
  // To empower again you roll into focus again.
  if (charged) {
    p.stance = 'normal';
    p.knockX = -dx * cfg.selfKnockback / cfg.knockbackTime;
    p.knockZ = -dz * cfg.selfKnockback / cfg.knockbackTime;
    p.knockTicks = secToTicks(cfg.knockbackTime, cfg);
  }

  // A shot that hits an invulnerable player stops on them but does nothing.
  state.stats.shots[p.id]++;
  if (hit !== null && state.players[hit].invulnTicks === 0) {
    const o = state.players[hit];
    state.stats.hits[p.id]++;
    if (charged) state.stats.charged[p.id]++;
    state.stats.longest[p.id] = Math.max(state.stats.longest[p.id], dist);
    const damage = charged ? cfg.chargedDamage : 1;
    // Sandbox "no damage": the hit lands (knockback, stun, flash) but takes no HP and grants no invulnerability.
    const sb = state.sandbox;
    const harmless = !!sb && !(o.id === 0 ? sb.youTakeDamage : sb.targetsTakeDamage);
    if (!harmless) o.hp = Math.max(0, o.hp - damage);
    o.knockX = dx * cfg.knockback / cfg.knockbackTime;
    o.knockZ = dz * cfg.knockback / cfg.knockbackTime;
    o.knockTicks = secToTicks(cfg.knockbackTime, cfg);
    o.stunTicks = secToTicks(cfg.hitStunTime, cfg);
    o.invulnTicks = harmless ? 0 : secToTicks(cfg.invulnTime, cfg);
    // Getting shot breaks your aim.
    // Getting hit cancels focus and any charge (empowered shot included); focus needs a fresh press.
    o.ads = false; o.adsTicks = 0; o.adsLock = true;
    if (o.stance === 'kneel') o.stance = 'normal';
    state.hitstop = charged ? cfg.chargedHitstopFrames : cfg.hitstopFrames;
    state.events.push({ type: 'hit', player: o.id, by: p.id, damage, dirX: dx, dirZ: dz });

    if (o.hp === 0) {
      // Last one standing wins the round. In a duel that is the first kill.
      state.stats.kills[p.id]++;
      if (sb) { sb.respawnTicks[o.id] = secToTicks(SANDBOX_RESPAWN_TIME, cfg); return; } // no rounds in the sandbox
      const standing = state.players.filter((q) => q.hp > 0);
      state.events.push({ type: 'eliminated', player: o.id, by: p.id, left: standing.length });
      if (standing.length > 1) return;
      const winner = standing[0]?.id ?? p.id;
      state.score[winner]++;
      // finalShotSlowmoTime is game time; in real time it lasts 1/finalShotSlowmo longer.
      state.slowmoTicks = secToTicks(cfg.finalShotSlowmoTime / cfg.finalShotSlowmo, cfg);
      state.events.push({ type: 'roundWon', player: winner, score: [...state.score] });
      if (state.score[winner] >= cfg.roundsToWin) {
        state.phase = 'matchEnd';
        state.events.push({ type: 'matchWon', player: winner });
      } else {
        state.phase = 'roundEnd';
        state.phaseTicks = secToTicks(cfg.roundEndTime, cfg);
      }
    }
  }
}

/** Seconds a knocked-out player stays down in the practice sandbox. */
export const SANDBOX_RESPAWN_TIME = 1.5;

/** Bring a sandbox player back at full health where they were placed (their spawn), briefly invulnerable. */
export function respawn(state: GameState, id: number, cfg: Config = defaultConfig) {
  const old = state.players[id];
  const p = newPlayer(id, state, old.dummy, cfg);
  p.invulnTicks = secToTicks(1, cfg);
  state.players[id] = p;
  if (state.sandbox) state.sandbox.respawnTicks[id] = 0;
}

/** Start a fresh match keeping the same players (and dummy setting). */
export function restartMatch(state: GameState, cfg: Config = defaultConfig): void {
  state.score = state.players.map(() => 0);
  state.stats = emptyStats(state.players.length);
  state.round = 1;
  state.hitstop = 0;
  state.slowmoTicks = 0;
  resetRound(state, cfg);
}
