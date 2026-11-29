import { config as defaultConfig, type Config } from '../config';
import { rayToCircle, rayToWorld } from './arena';
import { datan2, dcos, dhypot, dsin } from './dmath';
import { nextRandom } from './rng';
import { hipSpreadDeg, isCharged, secToTicks, shotOrigin } from './sim';
import { EIGHT_FOULS, type Arena, type GameState, type PlayerState, type EightBall, type EightFoul, type EightState, type EightTable, type EightWin } from './types';

/**
 * 8-Ball mode: turn-based 8-ball where your bullet is the cue.
 *
 * The arena is a big eight table with a walkway around it. Players walk the walkway (the table
 * blocks them) and take turns: on your turn you get one shot. The bullet flies over the table
 * and strikes the first ball on its line. Hit the cue ball and it rolls off along the bullet's
 * line, hard or soft depending on the power: hip fire is a medium shot, an aimed shot uses the
 * power meter that swings while you hold Aim, and a Rail Shot (roll into a kneel) is a power break.
 *
 * Rules (8-ball, kept simple for a party game):
 * - Sink a ball of your group and you shoot again. Otherwise the turn passes.
 * - The table is open until someone legally sinks a ball: that ball's group (solids 1-7 or
 *   stripes 9-15) becomes theirs, the other group the other side's.
 * - Fouls: missing every ball, shooting an object ball instead of the cue ball, the cue ball
 *   touching nothing, touching the other group (or the 8) first, sinking the cue ball, or the
 *   shot clock running out. A foul passes the turn and the other side gets two shots.
 * - Sink the 8 after clearing your group to win. Sinking it early, or on a foul, loses.
 *   Sinking it on the break (with no foul) wins on the spot: a golden break.
 * - Three or four players play as two teams (slots 0 + 2 against 1 + 3), taking turns in order.
 *
 * Everything here is deterministic (only +, -, *, / and sqrt), so it runs under rollback.
 */

export const EIGHT_TABLE: EightTable = { w: 16, d: 8, rail: 0.5 };
const WALKWAY = 3.4; // room to walk around the table
const SUBSTEPS = 8; // physics steps per tick, so a fast ball can't skip through another

export const eightTeam = (slot: number) => slot % 2;
export const groupOf = (n: number): 0 | 1 | 2 => (n === 8 || n === 0 ? 0 : n < 8 ? 1 : 2);
export const GROUP_NAMES = ['Open table', 'Solids', 'Stripes'] as const;

/** The eight arena: the table in the middle, a walkway around it, no cover. */
export function eightArena(players: number): Arena {
  const t = EIGHT_TABLE;
  const width = t.w + 2 * t.rail + 2 * WALKWAY, depth = t.d + 2 * t.rail + 2 * WALKWAY;
  const ex = width / 2 - 1.6, ez = depth / 2 - 1.5;
  const corners = [{ x: -ex, z: -ez }, { x: ex, z: ez }, { x: ex, z: -ez }, { x: -ex, z: ez }];
  return {
    width, depth, boxes: [], table: { ...t },
    spawns: players <= 2
      ? [{ x: -ex, z: 0, aim: 0 }, { x: ex, z: 0, aim: Math.PI }]
      : corners.slice(0, players).map(({ x, z }) => ({ x, z, aim: datan2(-z, -x) })),
    respawns: [],
  };
}

/** The six pockets: corners and the middle of each long side, with their capture radius. */
export function eightPockets(t: EightTable, cfg: Config = defaultConfig) {
  const hx = t.w / 2 + 0.1, hz = t.d / 2 + 0.1, c = cfg.eightCornerPocket, s = cfg.eightSidePocket;
  return [
    { x: -hx, z: -hz, r: c }, { x: 0, z: -hz, r: s }, { x: hx, z: -hz, r: c },
    { x: -hx, z: hz, r: c }, { x: 0, z: hz, r: s }, { x: hx, z: hz, r: c },
  ];
}

/** Where the cue ball starts (and comes back after a scratch). */
export const headSpot = (t: EightTable) => ({ x: -t.w / 4, z: 0 });

/** A fresh rack: 15 balls in a triangle at the foot spot, the 8 in the middle, one of each group in the back corners. */
function rack(state: GameState, t: EightTable, cfg: Config): EightBall[] {
  const r = cfg.eightBallRadius, gap = 2 * r + 0.002;
  const spots: { x: number; z: number }[] = [];
  const rowStep = gap * Math.sqrt(3) / 2;
  for (let i = 0; i < 5; i++) for (let j = 0; j <= i; j++) spots.push({ x: t.w / 4 + i * rowStep, z: (j - i / 2) * gap });
  const order = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15];
  for (let i = order.length - 1; i > 0; i--) {
    const k = Math.floor(nextRandom(state) * (i + 1));
    [order[i], order[k]] = [order[k], order[i]];
  }
  // spots[4] is the middle of the third row: the 8. The back corners are spots 10 and 14.
  const placed = [...order.slice(0, 4), 8, ...order.slice(4)];
  if (groupOf(placed[10]) === groupOf(placed[14])) {
    const k = placed.findIndex((n, i) => i !== 10 && i !== 14 && n !== 8 && groupOf(n) !== groupOf(placed[14]));
    [placed[14], placed[k]] = [placed[k], placed[14]];
  }
  const balls: EightBall[] = Array.from({ length: 16 }, (_, n) => ({ n, x: 0, z: 0, vx: 0, vz: 0, down: false }));
  placed.forEach((n, i) => { balls[n].x = spots[i].x; balls[n].z = spots[i].z; });
  const h = headSpot(t);
  balls[0].x = h.x; balls[0].z = h.z;
  return balls;
}

/** A new rack. A random player breaks. */
export function newEight(state: GameState, cfg: Config = defaultConfig): EightState {
  const n = state.players.length;
  const t = state.arena.table ?? EIGHT_TABLE;
  const breaker = Math.floor(nextRandom(state) * n);
  const rot = [0, 0];
  rot[eightTeam(breaker)] = teamMembers(n, eightTeam(breaker)).indexOf(breaker) + 1;
  return {
    balls: rack(state, t, cfg), turn: breaker, rolling: false, clock: secToTicks(cfg.eightShotClock, cfg), visits: 1,
    groups: [0, 0], rot, first: -1, sunk: [], foul: 0, breakShot: true, shooter: breaker,
    potted: Array(n).fill(0), fouls: Array(n).fill(0),
  };
}

const teamMembers = (players: number, team: number) => Array.from({ length: players }, (_, i) => i).filter((i) => eightTeam(i) === team);

/** Can this player shoot right now? Only on their turn, with every ball at rest. */
export const eightCanShoot = (state: GameState, p: PlayerState) =>
  !!state.eight && state.phase === 'playing' && !state.eight.rolling && state.eight.turn === p.id && p.hp > 0;

/**
 * How hard this player's next shot strikes, as a share of eightMaxSpeed. Hip fire is a fixed
 * medium shot. Holding Aim swings a power meter from eightMinPower to full and back. A charged
 * Rail Shot breaks harder than full.
 */
export function eightPower(p: PlayerState, cfg: Config = defaultConfig): number {
  if (isCharged(p, cfg)) return cfg.eightRailPower;
  if (!p.ads) return cfg.eightHipPower;
  const cyc = Math.max(1, secToTicks(cfg.eightPowerCycle, cfg));
  const u = p.adsTicks % (2 * cyc);
  const t = u <= cyc ? u / cyc : 2 - u / cyc;
  return cfg.eightMinPower + (1 - cfg.eightMinPower) * t;
}

/** The first ball on a line (and how far along it), or -1. */
export function firstBall(eight: EightState, ox: number, oz: number, dx: number, dz: number, cfg: Config = defaultConfig) {
  let best = Infinity, ball = -1;
  for (const b of eight.balls) {
    if (b.down) continue;
    const t = rayToCircle(ox, oz, dx, dz, b.x, b.z, cfg.eightBallRadius);
    if (t < best) { best = t; ball = b.n; }
  }
  return { ball, dist: best };
}

const DEG = Math.PI / 180;

/** Fire a eight shot (called from the sim's fire() in eight matches). */
export function eightFire(state: GameState, p: PlayerState, cfg: Config) {
  const eight = state.eight!;
  const aimed = p.ads;
  const charged = isCharged(p, cfg);
  const power = eightPower(p, cfg);
  const spread = aimed ? 0 : (nextRandom(state) - 0.5) * hipSpreadDeg(p, cfg) * DEG;
  const ang = p.aim + spread;
  const dx = dcos(ang), dz = dsin(ang);
  const { x: ox, z: oz } = shotOrigin(p.x, p.z, p.aim);
  const wall = rayToWorld(state.arena, ox, oz, dx, dz, cfg.shotRange);
  const hit = firstBall(eight, ox, oz, dx, dz, cfg);
  const struck = hit.ball >= 0 && hit.dist < wall ? hit.ball : -1;
  const dist = struck >= 0 ? hit.dist : wall;

  state.events.push({ type: 'shot', player: p.id, fromX: ox, fromZ: oz, toX: ox + dx * dist, toZ: oz + dz * dist, charged, aimed, hit: null, hits: [], blocked: false });
  state.stats.shots[p.id]++;
  p.boltTicks = p.boltTotalTicks = Math.max(1, secToTicks(charged ? cfg.chargedBoltTime : cfg.boltTime, cfg));
  p.adsTicks = 0;
  if (charged) {
    state.stats.charged[p.id]++;
    p.stance = 'normal';
    p.knockX = -dx * cfg.selfKnockback / cfg.knockbackTime;
    p.knockZ = -dz * cfg.selfKnockback / cfg.knockbackTime;
    p.knockTicks = secToTicks(cfg.knockbackTime, cfg);
  }

  eight.shooter = p.id;
  eight.first = -1;
  eight.sunk = [];
  eight.foul = 0;
  if (struck < 0) {
    eight.foul = EIGHT_FOULS.indexOf('miss') + 1;
    resolveShot(state, cfg);
    return;
  }
  state.stats.hits[p.id]++;
  const b = eight.balls[struck];
  const speed = power * cfg.eightMaxSpeed;
  b.vx = dx * speed; b.vz = dz * speed;
  if (struck !== 0) eight.foul = EIGHT_FOULS.indexOf('objectFirst') + 1;
  eight.rolling = true;
  state.hitstop = charged ? cfg.hitstopFrames : 0;
  state.events.push({ type: 'eightHit', player: p.id, ball: struck, x: b.x, z: b.z, power, rail: charged });
}

/** One tick of eight: roll the balls, or run the shot clock. */
export function tickEight(state: GameState, cfg: Config) {
  const eight = state.eight!;
  if (!eight.rolling) {
    if (--eight.clock > 0) return;
    eight.shooter = eight.turn; eight.first = -1; eight.sunk = [];
    eight.foul = EIGHT_FOULS.indexOf('time') + 1;
    resolveShot(state, cfg);
    return;
  }
  roll(state, cfg);
  if (eight.balls.every((b) => b.down || (b.vx === 0 && b.vz === 0))) resolveShot(state, cfg);
}

/** Ball physics for one tick: move, knock balls together, bounce off cushions, drop into pockets, slow down. */
function roll(state: GameState, cfg: Config) {
  const eight = state.eight!;
  const t = state.arena.table!;
  const r = cfg.eightBallRadius;
  const h = 1 / (cfg.tickRate * SUBSTEPS);
  const hx = t.w / 2 - r, hz = t.d / 2 - r;
  const pockets = eightPockets(t, cfg);
  const live = eight.balls.filter((b) => !b.down);
  let sounds = 0;
  for (let s = 0; s < SUBSTEPS; s++) {
    for (const b of live) { b.x += b.vx * h; b.z += b.vz * h; }
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      if (a.down || b.down) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const d2 = dx * dx + dz * dz;
      if (d2 >= 4 * r * r || d2 === 0) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, nz = dz / d;
      const push = (2 * r - d) / 2;
      a.x -= nx * push; a.z -= nz * push;
      b.x += nx * push; b.z += nz * push;
      const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
      if (rel <= 0) continue;
      const k = rel * (1 + cfg.eightBallBounce) / 2;
      a.vx -= k * nx; a.vz -= k * nz;
      b.vx += k * nx; b.vz += k * nz;
      if (eight.first < 0 && (a.n === 0 || b.n === 0)) eight.first = a.n === 0 ? b.n : a.n;
      if (rel > 0.5 && sounds++ < 4) state.events.push({ type: 'clack', x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, speed: rel });
    }
    for (const b of live) {
      if (b.down) continue;
      let bounced = 0;
      if (b.x > hx) { b.x = 2 * hx - b.x; bounced = Math.abs(b.vx); b.vx = -Math.abs(b.vx) * cfg.eightCushion; b.vz *= 0.97; }
      else if (b.x < -hx) { b.x = -2 * hx - b.x; bounced = Math.abs(b.vx); b.vx = Math.abs(b.vx) * cfg.eightCushion; b.vz *= 0.97; }
      if (b.z > hz) { b.z = 2 * hz - b.z; bounced = Math.max(bounced, Math.abs(b.vz)); b.vz = -Math.abs(b.vz) * cfg.eightCushion; b.vx *= 0.97; }
      else if (b.z < -hz) { b.z = -2 * hz - b.z; bounced = Math.max(bounced, Math.abs(b.vz)); b.vz = Math.abs(b.vz) * cfg.eightCushion; b.vx *= 0.97; }
      // A ball deep in a pocket's mouth drops (checked after the cushion so a ball can't skim past).
      for (let k = 0; k < pockets.length; k++) {
        const q = pockets[k];
        const ex = b.x - q.x, ez = b.z - q.z;
        if (ex * ex + ez * ez >= q.r * q.r) continue;
        b.down = true; b.vx = 0; b.vz = 0; b.x = q.x; b.z = q.z;
        eight.sunk.push(b.n);
        state.events.push({ type: 'pocket', ball: b.n, x: q.x, z: q.z, pocket: k });
        bounced = 0;
        break;
      }
      if (bounced > 1 && sounds++ < 6) state.events.push({ type: 'cushion', x: b.x, z: b.z, speed: bounced });
    }
  }
  for (const b of live) {
    if (b.down) continue;
    const sp = dhypot(b.vx, b.vz);
    if (sp === 0) continue;
    const ns = sp - (cfg.eightFriction + cfg.eightDrag * sp) / cfg.tickRate;
    if (ns <= 0.03) { b.vx = 0; b.vz = 0; continue; }
    b.vx *= ns / sp; b.vz *= ns / sp;
  }
}

/** Whether a team's group is all down, counting (or not) the balls that dropped on this shot. */
function groupCleared(eight: EightState, group: number, countThisShot: boolean) {
  if (group === 0) return false;
  return eight.balls.every((b) => groupOf(b.n) !== group || (b.down && (countThisShot || !eight.sunk.includes(b.n))));
}

/** Balls of this group still on the table. */
export const ballsLeft = (eight: EightState, group: number) => eight.balls.filter((b) => groupOf(b.n) === group && !b.down).length;

/** The balls this team may hit first (and sink) right now: its group, the 8 once that's clear, anything on an open table but the 8. */
export function legalTargets(eight: EightState, team: number): number[] {
  const g = eight.groups[team];
  if (g !== 0 && groupCleared(eight, g, true)) return [8];
  return eight.balls.filter((b) => !b.down && b.n !== 0 && b.n !== 8 && (g === 0 || groupOf(b.n) === g)).map((b) => b.n);
}

/** Every ball has stopped (or the shot never touched one): apply the rules and decide whose turn it is. */
function resolveShot(state: GameState, cfg: Config) {
  const eight = state.eight!;
  eight.rolling = false;
  const shooter = eight.shooter;
  const team = eightTeam(shooter);
  const cue = eight.balls[0];
  let foul: EightFoul | null = eight.foul ? EIGHT_FOULS[eight.foul - 1] : null;
  if (!foul && cue.down) foul = 'scratch';
  if (!foul && eight.first < 0) foul = 'noHit';
  const g = eight.groups[team];
  const clearedBefore = groupCleared(eight, g, false);
  if (!foul && eight.first >= 0) {
    const f = eight.first;
    const wrong = g === 0 ? f === 8 && !eight.breakShot : clearedBefore ? f !== 8 : groupOf(f) !== g;
    if (wrong) foul = 'wrongFirst';
  }
  if (cue.down) respotCue(eight, state.arena.table!, cfg);

  if (eight.sunk.includes(8)) {
    const how: EightWin = eight.breakShot && !foul ? 'golden' : foul ? 'eightFoul' : clearedBefore ? 'eight' : 'eightEarly';
    const won = how === 'golden' || how === 'eight';
    endEight(state, won ? team : 1 - team, how, cfg);
    return;
  }

  // The first legal pot on an open table decides the groups.
  if (!foul && g === 0) {
    const firstPot = eight.sunk.find((n) => n !== 0 && n !== 8);
    if (firstPot !== undefined) {
      const mine = groupOf(firstPot) as 1 | 2;
      eight.groups[team] = mine;
      eight.groups[1 - team] = mine === 1 ? 2 : 1;
      state.events.push({ type: 'eightGroups', team, group: mine });
    }
  }
  const g2 = eight.groups[team];
  for (const n of eight.sunk) if (n !== 0 && n !== 8 && (g2 === 0 || groupOf(n) === g2)) eight.potted[shooter]++;
  const legalPot = !foul && eight.sunk.some((n) => n !== 0 && n !== 8 && (g2 === 0 || groupOf(n) === g2));
  eight.breakShot = false;
  eight.clock = secToTicks(cfg.eightShotClock, cfg);
  if (foul) {
    eight.fouls[shooter]++;
    passTurn(state, 2, foul, shooter);
  } else if (legalPot || eight.visits > 1) {
    if (!legalPot) eight.visits--;
    state.events.push({ type: 'eightTurn', player: shooter, again: true, visits: eight.visits, foul: null, by: shooter });
  } else {
    passTurn(state, 1, null, shooter);
  }
}

function passTurn(state: GameState, visits: number, foul: EightFoul | null, by: number) {
  const eight = state.eight!;
  const n = state.players.length;
  const next = 1 - eightTeam(eight.turn);
  const members = teamMembers(n, next);
  if (members.length) {
    eight.turn = members[eight.rot[next] % members.length];
    eight.rot[next]++;
  }
  eight.visits = visits;
  state.events.push({ type: 'eightTurn', player: eight.turn, again: false, visits, foul, by });
}

/** The cue ball comes back on the head spot, or as close behind it as there's room. */
function respotCue(eight: EightState, t: EightTable, cfg: Config) {
  const cue = eight.balls[0];
  const r = cfg.eightBallRadius;
  const h = headSpot(t);
  cue.down = false; cue.vx = 0; cue.vz = 0;
  const free = (x: number, z: number) => eight.balls.every((b) => b.n === 0 || b.down || (b.x - x) * (b.x - x) + (b.z - z) * (b.z - z) >= 4.4 * r * r);
  for (let i = 0; i < 40; i++) {
    const x = h.x - (i % 10) * 2.2 * r, z = (Math.floor(i / 10) % 2 ? -1 : 1) * Math.floor((i + 10) / 20) * 2.2 * r;
    if (free(x, z)) { cue.x = x; cue.z = z; return; }
  }
  cue.x = h.x; cue.z = h.z;
}

function endEight(state: GameState, team: number, how: EightWin, cfg: Config) {
  const eight = state.eight!;
  const winner = eightTeam(eight.shooter) === team ? eight.shooter : teamMembers(state.players.length, team)[0] ?? 0;
  for (const p of state.players) state.score[p.id] = eightTeam(p.id) === team ? 1 : 0;
  state.phase = 'matchEnd';
  state.slowmoTicks = secToTicks(cfg.finalShotSlowmoTime / cfg.finalShotSlowmo, cfg);
  state.events.push({ type: 'eightWin', team, player: winner, how });
  state.events.push({ type: 'matchWon', player: winner });
}

/**
 * Where the cue ball would go if struck along (dx, dz): the point it first touches another ball
 * (the ghost ball) and that ball's direction, or the cushion it reaches first. For the aim guide.
 */
export function cuePath(eight: EightState, t: EightTable, dx: number, dz: number, cfg: Config = defaultConfig) {
  const cue = eight.balls[0];
  const r = cfg.eightBallRadius;
  let best = Infinity, ball = -1;
  for (const b of eight.balls) {
    if (b.n === 0 || b.down) continue;
    const d = rayToCircle(cue.x, cue.z, dx, dz, b.x, b.z, 2 * r);
    if (d < best) { best = d; ball = b.n; }
  }
  const hx = t.w / 2 - r, hz = t.d / 2 - r;
  let wall = Infinity, nx = 0, nz = 0;
  if (dx > 1e-9) { const d = (hx - cue.x) / dx; if (d < wall) { wall = d; nx = -1; nz = 0; } }
  if (dx < -1e-9) { const d = (-hx - cue.x) / dx; if (d < wall) { wall = d; nx = 1; nz = 0; } }
  if (dz > 1e-9) { const d = (hz - cue.z) / dz; if (d < wall) { wall = d; nx = 0; nz = -1; } }
  if (dz < -1e-9) { const d = (-hz - cue.z) / dz; if (d < wall) { wall = d; nx = 0; nz = 1; } }
  if (ball >= 0 && best <= wall) {
    const gx = cue.x + dx * best, gz = cue.z + dz * best;
    const b = eight.balls[ball];
    const ox = b.x - gx, oz = b.z - gz, ol = Math.hypot(ox, oz) || 1;
    return { ball, x: gx, z: gz, objDx: ox / ol, objDz: oz / ol, cut: Math.abs(dx * (ox / ol) + dz * (oz / ol)) };
  }
  const wx = cue.x + dx * Math.max(0, wall), wz = cue.z + dz * Math.max(0, wall);
  const k = 2 * (dx * nx + dz * nz);
  return { ball: -1, x: wx, z: wz, objDx: dx - k * nx, objDz: dz - k * nz, cut: 0 };
}
