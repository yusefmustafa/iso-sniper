import type { Config } from '../config';
import { dhypot } from './dmath';
import type { Arena, GameState, PlayerState, PoolBall, PoolState } from './types';

/**
 * Pool Brawl: a live pool table. Everyone moves and shoots in real time on a felt with six
 * pockets, and a rack of balls sits in the middle.
 *
 *   - Each player owns a set of balls (their color). Any of your balls dropping into a pocket
 *     scores you a point, whoever knocked it in, so careful where you shoot the other's balls.
 *   - Shooting a ball sends it rolling away from where the bullet struck it (cut shots work like
 *     real pool). Walking or rolling into a ball shoves it. Balls bounce off the rails and each other.
 *   - Shots don't hurt here: they shove. A fast ball slams a player back and stuns them.
 *   - Fall into a pocket and you're out for a moment. If someone shoved you (shot or ball) in the
 *     last few seconds, it's their kill: a point for them.
 *   - Once all your balls are down, the 8 ball is yours: sink it and you win on the spot.
 *     Sink it earlier and it's a foul: you lose a point and it comes back to the middle.
 *   - The match clock (Blitz's) still runs: when time is up, most points wins (a tie goes to
 *     overtime, and the next point wins).
 *
 * All of it is plain arithmetic on the shared state (no trig, fixed loop order), so every peer
 * simulates exactly the same table.
 */

const secToTicks = (s: number, cfg: Config) => Math.round(s * cfg.tickRate);
const SUBSTEPS = 2;
const EIGHT = 8;

/**
 * The opening rack: a tight hexagonal cluster around the middle with the 8 ball at its center.
 * A duel splits it so each player's balls are the other's turned 180 degrees (no side is favored).
 */
export function rackBalls(players: number, cfg: Config): PoolBall[] {
  const r = cfg.poolBallRadius;
  const s = 2 * r + 0.06;
  const h = s * Math.sqrt(3) / 2;
  // Half of the lattice points around the origin; each comes with its mirror image.
  const half: { x: number; z: number; d: number }[] = [];
  for (let j = -3; j <= 3; j++) for (let i = -4; i <= 4; i++) {
    const x = s * (i + j / 2), z = h * j;
    if (x > 1e-9 || (Math.abs(x) <= 1e-9 && z > 1e-9)) half.push({ x, z, d: x * x + z * z });
  }
  half.sort((a, b) => a.d - b.d || a.z - b.z || a.x - b.x);
  const duel = players <= 2;
  const pairs = duel ? 7 : 6; // 7 balls each in a duel, 12 split between three or four players
  const balls: PoolBall[] = [];
  const next = Array.from({ length: players }, (_, o) => (duel ? (o === 0 ? 1 : 9) : 1 + o));
  const ball = (x: number, z: number, owner: number): PoolBall => {
    let id = EIGHT;
    if (owner >= 0) {
      id = next[owner];
      next[owner] += duel ? 1 : players;
      if (!duel && id >= EIGHT) id++; // FFA numbers skip 8
    }
    return { id, owner, x: q(x), z: q(z), vx: 0, vz: 0, by: -1, down: false };
  };
  balls.push(ball(0, 0, -1));
  let k = 0;
  for (let i = 0; i < pairs; i++) {
    const a = half[i];
    if (duel) {
      // Alternate which player gets which half of each pair, so both sets are spread around the rack.
      const first = i % 2;
      balls.push(ball(a.x, a.z, first), ball(-a.x, -a.z, 1 - first));
    } else {
      balls.push(ball(a.x, a.z, k++ % players), ball(-a.x, -a.z, k++ % players));
    }
  }
  return balls;
}

/** Round to 1 mm so starting positions are short exact numbers (and never -0). */
const q = (v: number) => Math.round(v * 1000) / 1000 || 0;

export function newPool(players: number, cfg: Config): PoolState {
  const balls = rackBalls(players, cfg);
  const owned = Array.from({ length: players }, (_, i) => balls.filter((b) => b.owner === i).length);
  return {
    balls, owned, sunk: Array(players).fill(0),
    attacker: Array(players).fill(-1), attackerTicks: Array(players).fill(0), respot: 0,
  };
}

export function clonePool(p: PoolState): PoolState {
  return { ...p, balls: p.balls.map((b) => ({ ...b })), sunk: [...p.sunk], owned: [...p.owned], attacker: [...p.attacker], attackerTicks: [...p.attackerTicks] };
}

export function hashPool(p: PoolState, nums: number[]) {
  nums.push(p.respot, ...p.sunk, ...p.owned, ...p.attacker, ...p.attackerTicks, p.balls.length);
  for (const b of p.balls) nums.push(b.id, b.owner, b.x, b.z, b.vx, b.vz, b.by, +b.down);
}

/** Distance along a ray (unit dir) to the first ball still on the table, and which one (-1 for none). */
export function rayToBalls(pool: PoolState, ox: number, oz: number, dx: number, dz: number, maxDist: number, r: number) {
  let best = maxDist, index = -1;
  pool.balls.forEach((b, i) => {
    if (b.down) return;
    const fx = ox - b.x, fz = oz - b.z;
    const bb = fx * dx + fz * dz;
    const c = fx * fx + fz * fz - r * r;
    const disc = bb * bb - c;
    if (disc < 0) return;
    const t0 = -bb - Math.sqrt(disc);
    const t = t0 >= 0 ? t0 : -bb + Math.sqrt(disc) >= 0 ? 0 : Infinity;
    if (t < best) { best = t; index = i; }
  });
  return { t: best, index };
}

/**
 * A bullet strikes ball `index` at the point (cx, cz). The ball takes off along the line from that
 * point through its center, like an object ball struck by the cue ball: dead center sends it
 * straight on, a thin edge cuts it away at an angle.
 */
export function strikeBall(pool: PoolState, index: number, cx: number, cz: number, speed: number, by: number, cfg: Config) {
  const b = pool.balls[index];
  let nx = b.x - cx, nz = b.z - cz;
  const d = dhypot(nx, nz);
  if (d < 1e-6) return;
  nx /= d; nz /= d;
  b.vx += nx * speed;
  b.vz += nz * speed;
  capSpeed(b, cfg);
  b.by = by;
}

/** Where a ball that `strikeBall` would hit from (cx, cz) heads (the aiming guide). */
export function cutDirection(b: PoolBall, cx: number, cz: number) {
  const nx = b.x - cx, nz = b.z - cz;
  const d = dhypot(nx, nz) || 1;
  return { x: nx / d, z: nz / d };
}

function capSpeed(b: PoolBall, cfg: Config) {
  const v = dhypot(b.vx, b.vz);
  if (v > cfg.poolMaxSpeed) { b.vx *= cfg.poolMaxSpeed / v; b.vz *= cfg.poolMaxSpeed / v; }
}

/** A player is shoved: knockback (meters, along a unit direction), a stun, and their aim broken. Credit goes to `by`. */
export function shove(state: GameState, o: PlayerState, dx: number, dz: number, dist: number, by: number, cfg: Config) {
  o.knockX = dx * dist / cfg.knockbackTime;
  o.knockZ = dz * dist / cfg.knockbackTime;
  o.knockTicks = secToTicks(cfg.knockbackTime, cfg);
  o.stunTicks = secToTicks(cfg.hitStunTime, cfg);
  o.ads = false; o.adsTicks = 0; o.adsLock = true;
  if (o.stance === 'kneel') o.stance = 'normal';
  const pool = state.pool;
  if (pool && by >= 0 && by !== o.id) {
    pool.attacker[o.id] = by;
    pool.attackerTicks[o.id] = secToTicks(cfg.poolKillCredit, cfg);
  }
}

const radius = (p: PlayerState, cfg: Config) => (p.stance === 'kneel' ? cfg.kneelRadius : cfg.playerRadius);

/** The knockback part of a player's velocity right now (as sim.ts integrates it). */
function knockVel(p: PlayerState, cfg: Config) {
  if (p.knockTicks <= 0) return { x: 0, z: 0 };
  const f = p.knockTicks / Math.max(1, secToTicks(cfg.knockbackTime, cfg));
  return { x: p.knockX * f * 2, z: p.knockZ * f * 2 };
}

/**
 * One tick of the table. `live` is false outside of play (after the match is won): the balls
 * still roll to a stop, but nothing scores. `dt` is the tick's game time (shorter in slow motion).
 */
export function tickPool(state: GameState, cfg: Config, dt: number, live: boolean) {
  const pool = state.pool;
  if (!pool) return;
  const r = cfg.poolBallRadius;
  const h = dt / SUBSTEPS;
  for (let s = 0; s < SUBSTEPS; s++) {
    for (const b of pool.balls) {
      if (b.down) continue;
      b.x += b.vx * h;
      b.z += b.vz * h;
    }
    collideBalls(pool, r, cfg);
    for (const b of pool.balls) {
      if (b.down) continue;
      if (live && pocketBall(state, pool, b, cfg)) continue;
      railBounce(state.arena, b, r, cfg);
    }
  }

  // Rolling resistance plus drag.
  for (const b of pool.balls) {
    if (b.down) continue;
    const v = dhypot(b.vx, b.vz);
    if (v < 1e-9) { b.vx = 0; b.vz = 0; continue; }
    const nv = v - cfg.poolRollDecel * dt - v * cfg.poolDrag * dt;
    if (nv < 0.03) { b.vx = 0; b.vz = 0; continue; }
    b.vx *= nv / v; b.vz *= nv / v;
  }

  hitPlayers(state, pool, r, cfg);
  if (!live) return;

  for (let i = 0; i < pool.attackerTicks.length; i++) if (pool.attackerTicks[i] > 0 && --pool.attackerTicks[i] === 0) pool.attacker[i] = -1;

  // A fouled 8 ball comes back to the middle after a moment.
  if (pool.respot > 0 && --pool.respot === 0) {
    const eight = pool.balls.find((b) => b.id === EIGHT);
    if (eight) { eight.down = false; eight.x = 0; eight.z = 0; eight.vx = 0; eight.vz = 0; eight.by = -1; }
  }

  fallIntoPockets(state, pool, cfg);
}

/** Equal-mass elastic collisions between balls. A struck ball carries the credit of the one that hit it. */
function collideBalls(pool: PoolState, r: number, cfg: Config) {
  const bs = pool.balls;
  const min = 2 * r;
  for (let i = 0; i < bs.length; i++) {
    const a = bs[i];
    if (a.down) continue;
    for (let j = i + 1; j < bs.length; j++) {
      const b = bs[j];
      if (b.down) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min || d2 < 1e-12) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, nz = dz / d;
      const push = (min - d) / 2;
      a.x -= nx * push; a.z -= nz * push;
      b.x += nx * push; b.z += nz * push;
      const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
      if (rel <= 0) continue; // already separating
      const j2 = ((1 + cfg.poolBallBounce) / 2) * rel;
      const aFaster = a.vx * a.vx + a.vz * a.vz >= b.vx * b.vx + b.vz * b.vz;
      a.vx -= nx * j2; a.vz -= nz * j2;
      b.vx += nx * j2; b.vz += nz * j2;
      if (aFaster && a.by >= 0) b.by = a.by;
      else if (!aFaster && b.by >= 0) a.by = b.by;
    }
  }
}

/** Bounce off the rails and any cover. */
function railBounce(arena: Arena, b: PoolBall, r: number, cfg: Config) {
  const e = cfg.poolRailBounce;
  const hx = arena.width / 2 - r, hz = arena.depth / 2 - r;
  if (b.x > hx) { b.x = hx; if (b.vx > 0) b.vx = -b.vx * e; }
  if (b.x < -hx) { b.x = -hx; if (b.vx < 0) b.vx = -b.vx * e; }
  if (b.z > hz) { b.z = hz; if (b.vz > 0) b.vz = -b.vz * e; }
  if (b.z < -hz) { b.z = -hz; if (b.vz < 0) b.vz = -b.vz * e; }
  for (const box of arena.boxes) {
    const minX = box.x - box.w / 2, maxX = box.x + box.w / 2, minZ = box.z - box.d / 2, maxZ = box.z + box.d / 2;
    const cx = Math.max(minX, Math.min(b.x, maxX)), cz = Math.max(minZ, Math.min(b.z, maxZ));
    const dx = b.x - cx, dz = b.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    let nx = 0, nz = 0;
    if (d2 > 1e-12) {
      const d = Math.sqrt(d2);
      nx = dx / d; nz = dz / d;
      b.x = cx + nx * r; b.z = cz + nz * r;
    } else {
      const pushes = [b.x - minX, maxX - b.x, b.z - minZ, maxZ - b.z];
      const m = Math.min(...pushes);
      if (m === pushes[0]) { nx = -1; b.x = minX - r; } else if (m === pushes[1]) { nx = 1; b.x = maxX + r; } else if (m === pushes[2]) { nz = -1; b.z = minZ - r; } else { nz = 1; b.z = maxZ + r; }
    }
    const vn = b.vx * nx + b.vz * nz;
    if (vn < 0) { b.vx -= (1 + e) * vn * nx; b.vz -= (1 + e) * vn * nz; }
  }
}

/** Drop a ball whose center crosses a pocket. Returns true when it went down. */
function pocketBall(state: GameState, pool: PoolState, b: PoolBall, cfg: Config): boolean {
  const pockets = state.arena.pockets ?? [];
  const k = pockets.find((p) => (b.x - p.x) * (b.x - p.x) + (b.z - p.z) * (b.z - p.z) < p.r * p.r);
  if (!k) return false;
  b.down = true;
  b.vx = 0; b.vz = 0;
  const by = b.by;
  if (b.owner >= 0) {
    pool.sunk[b.owner]++;
    state.score[b.owner]++;
    state.events.push({ type: 'potted', ball: b.id, owner: b.owner, by, x: k.x, z: k.z, foul: false });
    if (pool.sunk[b.owner] === pool.owned[b.owner]) state.events.push({ type: 'eightLive', player: b.owner });
    checkOvertime(state, cfg);
    return true;
  }
  // The 8 ball: wins it for a player who has cleared their set, a foul for anyone else.
  if (by >= 0 && pool.sunk[by] >= pool.owned[by]) {
    state.events.push({ type: 'potted', ball: b.id, owner: -1, by, x: k.x, z: k.z, foul: false });
    endMatch(state, by, cfg, false);
    return true;
  }
  if (by >= 0 && state.score[by] > 0) state.score[by]--;
  state.events.push({ type: 'potted', ball: b.id, owner: -1, by, x: k.x, z: k.z, foul: true });
  pool.respot = Math.max(1, secToTicks(cfg.poolRespot, cfg));
  return true;
}

/**
 * Balls and players: a fast ball slams into a player (knockback and stun, the ball bounces off);
 * otherwise the player shoves the ball (walking dribbles it, a roll launches it). Players are heavy:
 * a ball never pushes them except by knockback. A ball pinned between a player and a rail pushes the
 * player back instead, so nobody walks through one.
 */
function hitPlayers(state: GameState, pool: PoolState, r: number, cfg: Config) {
  for (const p of state.players) {
    if (p.hp <= 0) continue;
    const pr = radius(p, cfg);
    const min = r + pr;
    for (const b of pool.balls) {
      if (b.down) continue;
      let dx = b.x - p.x, dz = b.z - p.z;
      let d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      let d = Math.sqrt(d2);
      const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
      b.x = p.x + nx * min; b.z = p.z + nz * min;
      const into = -(b.vx * nx + b.vz * nz); // the ball's own speed toward the player
      if (into > cfg.poolHitSpeed && p.invulnTicks === 0) {
        // Slammed. Knocked along the ball's line of travel into them.
        const dist = Math.min(cfg.poolBallKnockMax, into * cfg.poolBallKnock);
        shove(state, p, -nx, -nz, dist, b.by, cfg);
        state.events.push({ type: 'ballHit', ball: b.id, player: p.id, speed: into });
        if (into > 9) state.hitstop = Math.max(state.hitstop, 3);
        const k = (1 + 0.35) * -into;
        b.vx -= k * nx; b.vz -= k * nz;
      } else {
        const kv = knockVel(p, cfg);
        const vrel = (b.vx - p.vx - kv.x) * nx + (b.vz - p.vz - kv.z) * nz;
        if (vrel < 0) {
          b.vx -= (1 + cfg.poolPushBounce) * vrel * nx;
          b.vz -= (1 + cfg.poolPushBounce) * vrel * nz;
          capSpeed(b, cfg);
          b.by = p.id;
        }
      }
      railBounce(state.arena, b, r, cfg);
      // Pinned against a rail: the player gives way.
      dx = b.x - p.x; dz = b.z - p.z;
      d2 = dx * dx + dz * dz;
      if (d2 < min * min && d2 > 1e-12) {
        d = Math.sqrt(d2);
        const back = min - d;
        p.x -= (dx / d) * back; p.z -= (dz / d) * back;
      }
    }
  }
}

/** Players whose center crosses a pocket fall in: out until they respawn, and a point to whoever shoved them. */
function fallIntoPockets(state: GameState, pool: PoolState, cfg: Config) {
  const pockets = state.arena.pockets ?? [];
  const bz = state.blitz;
  for (const p of state.players) {
    if (p.hp <= 0 || state.phase !== 'playing') continue;
    const k = pockets.find((c) => {
      const rr = Math.max(0.3, c.r - 0.25); // a little inside the rim, so brushing it is safe
      return (p.x - c.x) * (p.x - c.x) + (p.z - c.z) * (p.z - c.z) < rr * rr;
    });
    if (!k) continue;
    p.hp = 0;
    p.vx = 0; p.vz = 0; p.knockTicks = 0; p.ads = false; p.stance = 'normal';
    const by = pool.attackerTicks[p.id] > 0 ? pool.attacker[p.id] : -1;
    pool.attacker[p.id] = -1; pool.attackerTicks[p.id] = 0;
    if (bz) bz.respawnTicks[p.id] = Math.max(1, secToTicks(cfg.respawnTime, cfg));
    state.events.push({ type: 'pocketed', player: p.id, by: by >= 0 ? by : p.id, x: k.x, z: k.z });
    if (by >= 0) {
      state.score[by]++;
      state.stats.kills[by]++;
      checkOvertime(state, cfg);
    }
  }
}

/** In overtime, the first point that breaks the tie wins. */
function checkOvertime(state: GameState, cfg: Config) {
  if (!state.blitz?.overtime || state.phase !== 'playing') return;
  const best = Math.max(...state.score);
  const leaders = state.score.filter((s) => s === best).length;
  if (leaders === 1) endMatch(state, state.score.indexOf(best), cfg, false);
}

function endMatch(state: GameState, winner: number, cfg: Config, timeUp: boolean) {
  if (state.phase !== 'playing') return;
  state.phase = 'matchEnd';
  state.slowmoTicks = secToTicks(cfg.finalShotSlowmoTime / cfg.finalShotSlowmo, cfg);
  state.events.push({ type: 'matchWon', player: winner, timeUp });
}
