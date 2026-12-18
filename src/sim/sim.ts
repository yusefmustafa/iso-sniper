import { config as defaultConfig, type Config } from '../config';
import { carryRiders, defaultArena, moverAt, moverMoving, moverPhase, pickMap, rayHitWorld, updateMovers, rayToCircle, rayToWorld, resolveCircle } from './arena';
import { datan2, dcos, dhypot, dsin } from './dmath';
import { nextRandom } from './rng';
import { shotHitsTarget, targetX, tickTargets, TARGET_DOWN_TIME, TARGET_RADIUS } from './rangeTargets';
import { grant, phaseTarget, pickSpawnKind, resetPickups, tickPickups } from './powerups';
import { checkOvertime, newPool, rayToBalls, strikeBall, tickPool } from './pool';
import { newEight, eightArena, eightCanShoot, eightFire, tickEight } from './eightball';
import { blastZombies, hurtZombie, newHorde, rayToZombies, tickHorde, ZOMBIE, type HordeHooks } from './zombies';
import { BEAST, beastLoose, bossFight, deathFrozen, newBeast, rayToBeast, staggerBeast, tickBeast, type BeastHooks } from './beast';
import { hazardClock, hazardCue, laserDist, laserNow, roundTick } from './hazards';
import { HEIST_LASER } from './maps';
import { BAG_MAP, bagsRolled, rollBags, unrollBags } from './bags';
import { inTornadoPath, riftDist, riftLine, riftSide, riftStage, TORNADO, TORNADO_MAP, tornadoAt, tornadoStart, tornArena, untorn, warnTicks } from './tornado';
import { countKill, hotDashes, hotReload, hotRoll, hotRun, tickStorms, tickSurgers } from './hot';
import { breakCover, coverInBlast, restoreCover } from './cover';
import { allies, sideMembers, sideOf, sides, sideTotal, teamsOn } from './teams';
import { emptyStats, powerupsOn, type SeriesState, MAP_IDS, MAX_PLAYERS, seriesGames, seriesWins, SKIP_GAME, type Arena, type Command, type GameState, type MatchRules, type PlayerState, type Tripwire, type Grenade, type Rocket, type MoverDef } from './types';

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
  const d = dhypot(dx, dz);
  const toward = datan2(dz, dx);
  // The line runs MUZZLE_SIDE to the right of center, so turn a little left to put it on the point.
  return d > MUZZLE_SIDE * 2 ? toward - Math.asin(MUZZLE_SIDE / d) : toward;
}

export const secToTicks = (s: number, cfg: Config = defaultConfig) => Math.round(s * cfg.tickRate);

/**
 * Which spawn a player uses this round. In a free-for-all the spawns rotate
 * every round so nobody keeps the best corner; a duel keeps its two sides.
 */
export const spawnIndex = (id: number, state: Pick<GameState, 'arena' | 'round'> & Partial<Pick<GameState, 'rules'>>) => {
  const n = state.arena.spawns.length; // one spawn per player
  if (state.rules && teamsOn(state.rules)) return id; // teams keep their side of the map
  return n > 2 ? (id + state.round - 1) % n : id;
};

/** Health everyone starts with: 1 in Blitz (every shot kills), the room's pick in HP mode, the tuning value in practice. */
export const startHp = (state: Pick<GameState, 'rules' | 'sandbox'>, cfg: Config = defaultConfig) =>
  state.sandbox ? cfg.maxHp : state.rules.mode === 'hp' ? state.rules.hp : 1;

/** Practice dummies die in one shot unless the sandbox panel picks more health. */
export const DUMMY_HP_DEFAULT = 1;

/** Health this player starts (and respawns) with: a Practice dummy has its own, a sandbox bot (not you, slot 0) the tutorial's pick, everyone else startHp. */
export const playerStartHp = (state: Pick<GameState, 'rules' | 'sandbox'>, dummy: boolean, cfg: Config = defaultConfig, id = 0) =>
  state.sandbox && dummy ? state.sandbox.dummyHp ?? DUMMY_HP_DEFAULT : state.sandbox?.botHp && id > 0 ? state.sandbox.botHp : startHp(state, cfg);

export function newPlayer(id: number, state: GameState, dummy: boolean, cfg: Config): PlayerState {
  const s = state.arena.spawns[spawnIndex(id, state)];
  return {
    id, x: s.x, z: s.z, vx: 0, vz: 0, aim: s.aim, hp: playerStartHp(state, dummy, cfg, id),
    stance: 'normal', ads: false, adsTicks: 0, boltTicks: 0, boltTotalTicks: 1, gunRaiseTicks: 0,
    rollTicks: 0, rollTotalTicks: 1, rollDirX: 0, rollDirZ: 0, rollCooldownTicks: 0, sinceRollTicks: 9999, rollStale: 0, rollLevel: 0, rollRestTicks: 0, rollGuardTicks: 0,
    fireBuffer: 0, rollBuffer: 0, knockX: 0, knockZ: 0, knockTicks: 0, stunTicks: 0, invulnTicks: 0, adsLock: false, sprintRamp: 0, sprintBlockTicks: 0,
    prevFire: false, prevRoll: false, dummy,
    phaseCharges: 0, rollPhased: false, railshotShots: 0, grenadeShots: 0, ricochetShots: 0, tripwireShots: 0, shield: 0, fpsrailShots: 0, rocketShots: 0, rocketQueued: 0, shovedBy: -1, shovedTicks: 0, ammo: cfg.magSize, reloading: 0,
    railWindTicks: 0, aimDist: 8, streak: 0, stormTicks: 0, bloom: cfg.hipSpreadStillDeg,
  };
}

/**
 * A new match. `players` is 2 (a duel) to 4 (free-for-all). `dummyP2` makes
 * every player but the first a practice dummy. `rules` default to HP mode with
 * the tuning HP (the room passes the host's pick; Blitz is the room's default).
 */
export function createGame(opts: { seed?: number; dummyP2?: boolean; players?: number; rules?: MatchRules } = {}, cfg: Config = defaultConfig): GameState {
  const n = Math.max(2, Math.min(MAX_PLAYERS, opts.players ?? 2));
  const rules = opts.rules ? { ...opts.rules } : { mode: 'hp' as const, hp: cfg.maxHp, minutes: 1 };
  const seed = opts.seed ?? 12345;
  // Blitz plays a series of maps, each voted on before its game. A room's match opens on the vote (the Firing
  // Range behind it); without rules.vote (tests, tools) the first game starts right away on rules.map.
  const series = rules.mode === 'blitz' ? newSeries(n) : undefined;
  const voteFirst = !!series && !!rules.vote;
  if (series && !voteFirst) { series.maps.push(pickMap(rules.map, seed)); series.game = 0; }
  const state: GameState = {
    tick: 0, seed: opts.seed ?? 12345, phase: voteFirst ? 'vote' : 'countdown', phaseTicks: secToTicks(voteFirst ? FIRST_VOTE_TIME : cfg.countdownTime, cfg),
    round: 1, score: Array(n).fill(0), hitstop: 0, slowmoTicks: 0, players: [], stats: emptyStats(n), arena: rules.mode === 'eight' ? eightArena(n) : defaultArena(n, rules.mode === 'pool' ? 'table' : series ? series.maps[0] ?? VOTE_BACKDROP : pickMap(rules.map, seed), teamList(rules)), events: [],
    rules, blitz: rules.mode === 'blitz' || rules.mode === 'pool' ? newBlitz(n, rules, cfg) : undefined, // Pool Brawl runs on Blitz's clock and respawns
    pool: rules.mode === 'pool' ? newPool(n, cfg) : undefined,
    series,
    pickups: [], pickupClock: 0, padNext: -1, padLast: -1, padWait: 0, padClocks: [], padWaits: [], nextPickupId: 1, wires: [], rails: [], grenades: [], rockets: [], waiting: 0,
  };
  resetPickups(state, cfg);
  for (let i = 0; i < n; i++) state.players.push(newPlayer(i, state, i > 0 && !!opts.dummyP2, cfg));
  if (rules.mode === 'eight') state.eight = newEight(state, cfg);
  state.events.push({ type: 'roundStart', round: 1 });
  return state;
}

/** Each slot's team for the map's start points, in a team match. */
const teamList = (r: MatchRules) => (teamsOn(r) ? r.team : undefined);

const newSeries = (n: number): SeriesState => ({
  maps: [], game: -1, votes: Array(n).fill(-1), pick: -1, wins: Array(n).fill(0), winners: [], scores: [], totals: emptyStats(n), done: false,
});

const newBlitz = (n: number, rules: MatchRules, cfg: Config) =>
  ({ clock: secToTicks(rules.minutes * 60, cfg), overtime: false, respawnTicks: Array(n).fill(0) });

export function resetRound(state: GameState, cfg: Config = defaultConfig) {
  // HP mode: whoever survived the round keeps their hot streak into the next one.
  state.players = state.players.map((p) => ({ ...newPlayer(p.id, state, p.dummy, cfg), streak: p.hp > 0 ? p.streak : 0 }));
  resetPickups(state, cfg); // HP mode: every round starts with a clean floor
  restoreCover(state); // and every piece of cover the rockets blew up is back
  state.beast = undefined; // the Lab's creature is back in its tank (a new one is made on the first tick played)
  state.horde = undefined; // the Mansion's zombies: a fresh night
  // The Old West tornado: the ground is whole again and a new one comes (set on the first tick played).
  state.tornado = undefined;
  if (state.arena.rift) state.arena = untorn(state.arena);
  state.arena = unrollBags(state.arena); // the Airport's suitcases: new lanes next round
  // Movers that play once a round (the Highrise crash) start over. A new arena object, not an
  // edit, so a snapshot from before the reset keeps the old timing (rollback).
  const ms = state.arena.movers;
  if (ms?.some((m) => m.once)) state.arena = { ...state.arena, movers: ms.map((m) => (m.once ? { ...m, offset: -state.tick } : m)) };
  state.phase = 'countdown';
  state.phaseTicks = secToTicks(cfg.countdownTime, cfg);
  state.events.push({ type: 'roundStart', round: state.round });
}

export const hitRadius = (p: PlayerState, cfg: Config = defaultConfig) =>
  p.stance === 'kneel' ? cfg.kneelRadius : cfg.playerRadius;

/**
 * How wide a player is to an attack (a shot, beam, wire, blast or lightning) whose body reach is `r`:
 * with a Shield up, the bubble is the target, so anything that reaches the bubble breaks it, even if
 * it would have missed the body inside (yusef 2026-12-05). Moving, bumping and melee keep the body.
 */
export const attackRadius = (p: PlayerState, r: number, cfg: Config = defaultConfig) => (p.shield > 0 ? Math.max(r, cfg.shieldRadius) : r);

/** How wide a body is to a bullet: its body plus shotHitPad (bodies keep hitRadius for moving and bumping), or the Shield bubble. */
export const shotRadius = (p: PlayerState, cfg: Config = defaultConfig) => attackRadius(p, hitRadius(p, cfg) + cfg.shotHitPad, cfg);

/**
 * The Rail Gun (power-up) shot only charges in its kneel: holding a Rail Gun, Aim drops you into a
 * kneel and you can't fire until it has charged (kneelChargeTime). Without one, Aim never kneels.
 */
export const chargeTicksFor = (p: PlayerState, cfg: Config = defaultConfig) =>
  secToTicks(p.rocketShots > 0 ? cfg.rocketShoulderTime : cfg.kneelChargeTime, cfg); // Rocket Launcher: the shoulder

/** Holding the Rocket Launcher: shooting kneels you and shoulders the tube first. */
export const holdsRocket = (p: Pick<PlayerState, 'rocketShots'>) => p.rocketShots > 0;

/** 0..1 progress of the empowered charge; 0 unless kneeling in focus. */
export const chargeProgress = (p: PlayerState, cfg: Config = defaultConfig) =>
  p.ads && p.stance === 'kneel' ? Math.min(1, p.adsTicks / Math.max(1, chargeTicksFor(p, cfg))) : 0;

export const isCharged = (p: PlayerState, cfg: Config = defaultConfig) =>
  p.ads && p.stance === 'kneel' && p.adsTicks >= chargeTicksFor(p, cfg);

/** Holding a Rail Gun of either kind (the plain one or the FPS Railgun test). */
export const holdsRailGun = (p: PlayerState) => p.railshotShots > 0 || p.fpsrailShots > 0;

/**
 * FPS Railgun (practice test, 2026-11-30): once its kneel has charged you are "scoped". You see
 * the world in first person through a sniper scope and can't be hurt until you fire or let go
 * of Aim. The sim treats it as a plain Rail Gun shot; only the view and the protection differ.
 */
export const fpsScoped = (p: PlayerState, cfg: Config = defaultConfig) =>
  p.fpsrailShots > 0 && p.hp > 0 && isCharged(p, cfg);

/**
 * Aim settle (aimInTime, 2026-12-05): 0..1 how far the laser is into its settle. An aimed rifle shot
 * waits for 1. Kneels (Rail Gun), grenades and the pool modes don't settle.
 */
export const aimSettle = (p: PlayerState, cfg: Config = defaultConfig) => {
  const need = secToTicks(cfg.aimInTime, cfg);
  return !p.ads || need <= 0 || p.stance === 'kneel' ? 1 : Math.min(1, p.adsTicks / need);
};
/**
 * Aim is held but the laser isn't up yet because the gun is still rising after a sprint
 * (gunRaiseTime). A click now is meant as an aimed shot, so it waits rather than hip-firing.
 * A hit (adsLock) cancels Aim, so a click then is a hip shot as before.
 */
export const aimRaising = (state: GameState, p: PlayerState, wantsAds: boolean) =>
  wantsAds && !p.adsLock && !p.ads && p.stance === 'normal' && p.gunRaiseTicks > 0 && !state.eight && !state.pool && p.grenadeShots <= 0 && p.rocketShots <= 0;
const settles = (state: GameState, p: PlayerState) => p.ads && p.stance !== 'kneel' && !state.eight && !state.pool && p.grenadeShots <= 0 && p.rocketShots <= 0;

/** Can this player's gun fire or aim right now (ignoring the bolt)? */
/** Roll back-off (Config.rollStale): share of rollDistance the current roll covers (1 when off or fresh). */
export const rollStaleDist = (p: PlayerState, cfg: Config) =>
  p.rollLevel > 0 ? Math.max(0.3, 1 - cfg.rollStaleDistance * p.rollLevel) : 1;
/** Roll back-off: how much longer the current roll's cooldown is ((1 + rollStaleCooldown) ^ level). */
export function rollStaleCooldown(p: PlayerState, cfg: Config) {
  let m = 1;
  for (let i = 0; i < p.rollLevel; i++) m *= 1 + cfg.rollStaleCooldown;
  return m;
}
/** In a roll's opening i-frames (Config.rollInvulnTime): player attacks pass through or miss. Map hazards don't care. */
export const dodging = (p: PlayerState) => p.rollGuardTicks > 0;
export const gunUp = (p: PlayerState) => p.stance !== 'roll' && p.stance !== 'sprint' && p.gunRaiseTicks === 0;

/** Advance the game by one tick. Mutates state; read state.events afterwards for effects. */
export function step(state: GameState, commands: Command[], cfg: Config = defaultConfig): void {
  state.events = [];
  state.tick++;
  updateMovers(state.arena, state.tick); // moving cover is where this tick puts it, on every peer
  if (state.arena.rafts) { carryRiders(state.arena, state.tick, state.players); carryRiders(state.arena, state.tick, state.pickups); } // riders and power-ups move with the Venice ferry
  if (state.tornado) syncRift(state); // the Old West tornado's chasm opens behind it, on every peer on the same tick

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
      // A phone player still in portrait holds the countdown at the start (only the
      // match's first one: their client stops asking once round 1 is over). Releasing
      // it from one tick over the full time flashes a fresh "3" as it starts.
      state.waiting = 0;
      commands.forEach((c, i) => { if (c?.wait && !state.players[i]?.dummy) state.waiting |= 1 << i; });
      const hold = state.waiting !== 0;
      if (hold) state.phaseTicks = secToTicks(cfg.countdownTime, cfg) + 1;
      else {
        const before = Math.ceil(state.phaseTicks / cfg.tickRate);
        state.phaseTicks--;
        const after = Math.ceil(state.phaseTicks / cfg.tickRate);
        if (after !== before && after > 0) state.events.push({ type: 'countdown', secondsLeft: after });
      }
      // Everyone is frozen in the countdown (yusef 2026-12-13): no moving, Aim, shooting or even turning;
      // they keep facing the way they spawned until SNIPE!. Blitz with Config.countdownMove (F2, off by default):
      // they can walk, sprint, roll and turn once it is counting (not while a phone holds it). Aim and shooting
      // still wait for GO, so nobody has a settled laser parked on a spawn when it ends (design review 2026-12-05).
      const roam = !!cfg.countdownMove && !!state.blitz && !state.pool && !state.eight && !hold;
      state.players.forEach((p, i) => {
        const c = commands[i];
        if (roam && !p.dummy && p.hp > 0) {
          updatePlayer(state, p, c && { ...c, fire: false, ads: false }, cfg);
          if (c) p.prevFire = c.fire;
          p.fireBuffer = 0;
          return;
        }
        if (c) { p.prevFire = c.fire; p.prevRoll = c.roll; }
      });
      if (roam) separatePlayers(state, cfg);
      if (state.phaseTicks <= 0) {
        state.phase = 'playing';
        state.events.push({ type: 'countdown', secondsLeft: 0 });
        // Blitz: everyone starts protected, like a respawn (ends early when you shoot).
        if (state.blitz && !state.pool && !state.eight && cfg.startShieldTime > 0) {
          for (const p of state.players) if (p.hp > 0 && !p.dummy) p.invulnTicks = Math.max(p.invulnTicks, secToTicks(cfg.startShieldTime, cfg));
        }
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
      if (state.pool) tickPool(state, cfg, timeScale(state, cfg) / cfg.tickRate, false); // the balls roll to a stop
      // Either player can call the rematch. It goes through the sim so both
      // machines restart on the same tick. Between Blitz games it starts the next map instead.
      if (state.slowmoTicks !== 0) return;
      if (state.series && !state.series.done) {
        // Straight into the vote on the next map; the game's stats share its screen (yusef 2026-12-06).
        startVote(state, cfg);
      } else if (commands.some((c) => c?.start)) restartMatch(state, cfg);
      return;
    case 'vote':
      tickVote(state, commands, cfg);
      return;
    case 'playing':
      break;
  }

  // The Experiment just died: the whole game holds still while it blows up, then counts back in.
  if (state.beast && deathFrozen(state, cfg)) {
    state.beast.t++;
    if (!deathFrozen(state, cfg)) resumeAfterBoss(state, cfg);
    return;
  }
  if (state.blitz) tickClock(state, cfg);
  // Dev builds: Auto-win game ends a Blitz game now with whoever pressed it as the winner (the lowest slot if two did).
  const auto = cfg.devSkip && state.series && state.phase === 'playing' ? commands.findIndex((c) => c?.next === SKIP_GAME) : -1;
  if (auto >= 0) { endBlitz(state, auto, cfg, true); return; }

  // The practice dummy normally gets empty commands; the dev toggle can make it shoot.
  // Players who are out this round (free-for-all) do nothing until the next one.
  // Whoever goes first each tick takes turns (2026-12-01): with a fixed order, the later slots won
  // 2 to 4 points more of their games (stress test, 2,355 four-bot games; reversing the order flipped it).
  const n = state.players.length;
  for (let k = 0; k < n; k++) {
    const p = state.players[(k + state.tick) % n];
    if (state.phase !== 'playing') break; // the round was just won
    if (p.hp > 0) updatePlayer(state, p, commands[p.id], cfg);
    else if (state.sandbox && --state.sandbox.respawnTicks[p.id] <= 0) respawn(state, p.id, cfg);
    else if (state.blitz && --state.blitz.respawnTicks[p.id] <= 0) blitzRespawn(state, p.id, cfg);
  }
  separatePlayers(state, cfg);
  if (state.sandbox?.targets) tickTargets(state);
  if (state.arena.movers) bumpPlayers(state, cfg);
  if (state.phase === 'playing' && state.arena.map === 'pool') tickPockets(state, cfg);
  if (state.phase === 'playing') tickHazards(state, cfg);
  if (state.phase === 'playing' && state.pool) tickPool(state, cfg, timeScale(state, cfg) / cfg.tickRate, true);
  if (state.eight) { if (state.phase === 'playing') tickEight(state, cfg); return; } // eight: no wires or power-ups
  if (state.phase === 'playing') tickRails(state, cfg);
  if (state.phase === 'playing') tickWires(state, cfg);
  if (state.phase === 'playing') tickGrenades(state, cfg);
  if (state.phase === 'playing' && state.rockets.length && tickRockets(state, cfg)) return;
  if (state.phase === 'playing') tickSurgers(state, cfg); // hot streak tier 3: the storm calls strikes round them
  if (state.phase === 'playing') tickStorms(state, cfg, (owner, q, dx, dz) => applyHit(state, owner, q, false, dx, dz, cfg, cfg.stormKnock, q.hp)); // hot streak tier 3: lightning
  if (state.phase === 'playing' && state.arena.map === 'lab') {
    state.beast ??= labBeast(state);
    if (tickBeast(state, cfg, beastHooks(state, cfg))) return;
  }
  if (state.phase === 'playing' && state.arena.map === 'mansion') {
    state.horde ??= newHorde();
    if (tickHorde(state, cfg, hordeHooks(state, cfg))) return;
  }
  if (state.coverBack && --state.coverBack <= 0) { restoreCover(state); state.events.push({ type: 'coverBroken', boxes: [], x: 0, z: 0 }); } // Practice: the blown-up cover is back
  // The Airport's thrown suitcases: every throw's lane picked by the RNG on the first tick played (sim/bags.ts).
  if (state.phase === 'playing' && state.arena.map === BAG_MAP && !bagsRolled(state.arena)) { rollBags(state); updateMovers(state.arena, state.tick); }
  if (state.phase === 'playing' && state.arena.map === TORNADO_MAP && !state.pool && !state.eight) {
    state.tornado ??= { at: tornadoStart(state) };
    if (tickTornado(state, cfg)) return;
  }
  if (state.phase === 'playing' && !state.pool) tickPickups(state, cfg); // no power-ups on the pool table (yet)
}

// ---------------------------------------------------------------- The Old West tornado

/**
 * The tornado's chasm (sim/tornado.ts): swap in the arena with as many slices open as the funnel
 * has passed, and its sound cues. Runs at the top of every tick (hitstop too), a pure function of
 * the tick. A power-up left in the chasm goes with it; a Practice pad moves to open ground on its side.
 */
function syncRift(state: GameState) {
  const t = state.tornado!;
  if (state.arena.map !== TORNADO_MAP) return;
  const since = state.tick - t.at, warn = warnTicks();
  const at = tornadoAt(state);
  if (since === 0) state.events.push({ type: 'mover', what: 'tornadoWarn', x: at.x, z: at.z });
  else if (since === warn) state.events.push({ type: 'mover', what: 'tornadoTouch', x: at.x, z: at.z });
  else if (at.phase === 'gone' && tornadoAt(state, state.tick - 1).phase === 'run') state.events.push({ type: 'mover', what: 'tornadoLift', x: at.x, z: at.z });
  const stage = riftStage(state);
  if ((state.arena.rift?.stage ?? 0) === stage) return;
  state.arena = tornArena(state.arena, stage);
  const r = riftLine(state.arena);
  const holes = state.arena.holes ?? [];
  const inHole = (x: number, z: number, pad: number) => holes.some((h) => h.kind === 'chasm' && Math.abs(x - h.x) < h.w / 2 + pad && Math.abs(z - h.z) < h.d / 2 + pad);
  state.pickups = state.pickups.filter((k) => {
    if (!inHole(k.x, k.z, 0.5)) return true;
    if (!k.pad) return false;
    // Out across the tear onto its own side, past the rim.
    const side = riftSide(r, k.x, k.z), d = riftDist(r, k.x, k.z);
    const push = side * (r.half + 1.2) - d;
    k.x = Math.round((k.x + r.nx * push) * 20) / 20 || 0;
    k.z = Math.round((k.z + r.nz * push) * 20) / 20 || 0;
    k.x = Math.max(-r.hx + 1, Math.min(r.hx - 1, k.x)); k.z = Math.max(-r.hz + 1, Math.min(r.hz - 1, k.z));
    return true;
  });
}

/** Swept-up check reaches back this many ticks of the funnel's run (a hitstop freezes the check, not the funnel). */
const SWEEP_BACK = 12;
/**
 * The funnel sweeps up everyone it passes over (yusef: "if a player is in the tornado path, they
 * die"). Its path was marked for TORNADO.warn seconds, so respawn protection and a Shield don't
 * save you. A death by the map: -1 in Blitz, cause 'tornado'. Returns true if that ended the game.
 */
function tickTornado(state: GameState, cfg: Config): boolean {
  const now = tornadoAt(state);
  if (now.phase !== 'run' || !now.r) return false;
  const r = now.r;
  const back = Math.max(0, now.along - (SWEEP_BACK / cfg.tickRate) * r.speed);
  for (const p of state.players) {
    if (p.hp <= 0) continue;
    // Distance from the bit of path the funnel swept since the last check.
    const a = Math.max(back, Math.min(now.along, (p.x - r.x0) * r.ux + (p.z - r.z0) * r.uz));
    const cx = r.x0 + r.ux * a, cz = r.z0 + r.uz * a;
    const dx = p.x - cx, dz = p.z - cz, d = Math.sqrt(dx * dx + dz * dz);
    if (d > r.kill) continue;
    // Flung up and out the way it's turning.
    const ox = d > 1e-6 ? dx / d : r.nx, oz = d > 1e-6 ? dz / d : r.nz;
    p.shield = 0; p.invulnTicks = 0;
    if (applyHit(state, p, p, false, ox, oz, cfg, cfg.knockback, p.hp, 'tornado')) return true;
  }
  return false;
}

// ---------------------------------------------------------------- Blitz

/** Blitz: count the match clock down. When it runs out, the most kills wins; a tie goes to overtime. */
function tickClock(state: GameState, cfg: Config) {
  const b = state.blitz!;
  if (b.overtime || b.clock <= 0) return;
  if (bossFight(state)) return; // the Experiment is out: the clock waits until it's dead
  const before = Math.ceil(b.clock / cfg.tickRate);
  b.clock--;
  const after = Math.ceil(b.clock / cfg.tickRate);
  if (after !== before && after > 0 && after <= 10) state.events.push({ type: 'clock', secondsLeft: after });
  if (b.clock > 0) return;
  const w = soleLeader(state);
  if (w !== null) endBlitz(state, w, cfg, true);
  else { b.overtime = true; state.events.push({ type: 'overtime' }); }
}

/**
 * The one player with the most kills, or null on a tie. In a team match, the team with the most
 * kills between them, given as its top scorer (the lowest slot on a tie inside the team).
 */
export function soleLeader(state: GameState): number | null {
  const all = sides(state);
  const totals = all.map((sd) => sideTotal(state, sd, state.score));
  const best = Math.max(...totals);
  const leaders = all.filter((_, k) => totals[k] === best);
  if (leaders.length !== 1) return null;
  return sideCaptain(state, leaders[0]);
}

/** A side's representative slot: the player itself, or a team's top scorer (lowest slot on a tie). */
function sideCaptain(state: GameState, side: number): number {
  if (!teamsOn(state.rules)) return side;
  const members = state.players.filter((p) => state.rules.team![p.id] === side).map((p) => p.id);
  return members.reduce((a, b) => (state.score[b] > state.score[a] ? b : a), members[0]);
}

function endBlitz(state: GameState, winner: number, cfg: Config, timeUp: boolean) {
  state.phase = 'matchEnd';
  const sr = state.series;
  if (sr) {
    for (const id of sideMembers(state, winner)) sr.wins[id]++; // a team's game is a win for each of them
    sr.winners.push(winner);
    sr.scores.push([...state.score]);
    const t = sr.totals, g = state.stats;
    for (let i = 0; i < t.kills.length; i++) {
      t.shots[i] += g.shots[i]; t.hits[i] += g.hits[i]; t.charged[i] += g.charged[i]; t.kills[i] += g.kills[i];
      t.deaths[i] += g.deaths[i]; t.pickups[i] += g.pickups[i]; t.longest[i] = Math.max(t.longest[i], g.longest[i]);
    }
    sr.done = sr.wins[winner] >= seriesWins(state.rules) || sr.game >= seriesGames(seriesWins(state.rules), state.players.length) - 1;
  }
  state.slowmoTicks = secToTicks(cfg.finalShotSlowmoTime / cfg.finalShotSlowmo, cfg);
  state.events.push({ type: 'matchWon', player: winner, timeUp });
}

/**
 * Pick where a Blitz player comes back: one of the map's respawn points out of every living
 * enemy's sight (cover between them), far from everyone. Picked at random (from the match seed)
 * among the three best, so it isn't predictable. When no point is hidden (an open map), the
 * farthest ones, as before. Hidden points closer than RESPAWN_NEAR to someone rank after the
 * rest, so you don't come back right around a corner from them. (2026-12-01: 5.5% of Blitz
 * deaths came within 2 s of respawning, 9 to 11% on Wrestling Ring and Train.)
 */
const RESPAWN_NEAR = 8;
const BEAST_AWAY = 10;
const ZOMBIE_AWAY = 5;
export function respawnPoint(state: GameState, id: number, cfg: Config = defaultConfig): { x: number; z: number } {
  const pts = state.arena.respawns.length ? state.arena.respawns : state.arena.spawns;
  const alive = state.players.filter((q) => q.id !== id && q.hp > 0 && !allies(state, q.id, id)); // teammates are no threat
  // 1v1: the start sides' axis (the duel spots sit at its two ends) and a third of the map along it.
  const a0 = state.arena.spawns[0], alongX = !a0 || Math.abs(a0.x) >= Math.abs(a0.z);
  const middle = cfg.respawnMiddle && state.players.length === 2 && !state.arena.rift ? (alongX ? state.arena.width : state.arena.depth) / 6 : 0;
  const half = state.arena.rift && state.arena.map === TORNADO_MAP ? riftHalf(state, id) : 0;
  const safety = pts.map((r, i) => {
    let d = Infinity, seen = false;
    for (const q of alive) {
      const dx = r.x - q.x, dz = r.z - q.z, d2 = dx * dx + dz * dz;
      d = Math.min(d, d2);
      if (!seen) {
        const l = Math.sqrt(d2);
        seen = l < 1e-6 || rayToWorld(state.arena, q.x, q.z, dx / l, dz / l, l) >= l - 0.05;
      }
    }
    // The Lab's creature, once it's out: never right next to it.
    const bst = state.beast;
    if (bst && beastLoose(state) && (r.x - bst.x) * (r.x - bst.x) + (r.z - bst.z) * (r.z - bst.z) < BEAST_AWAY * BEAST_AWAY) seen = true;
    // The Old West tornado: never in its path or the chasm, and once it has torn the map, on the half this player belongs on.
    const banned = (inTornadoPath(state, r.x, r.z, TORNADO.respawnPad * riftLine(state.arena).s))
      || (!!half && riftSide(riftLine(state.arena), r.x, r.z) !== half);
    // The Mansion's zombies: not into their arms.
    if (state.horde?.z.some((z) => z.on && (r.x - z.x) * (r.x - z.x) + (r.z - z.z) * (r.z - z.z) < ZOMBIE_AWAY * ZOMBIE_AWAY)) seen = true;
    // 0: hidden and not close, 1: hidden but close, 2: in someone's sight. 1v1 (Config.respawnMiddle): within
    // each, a point in the middle third (between the two start sides) beats an outer one, so duels find each other.
    const safe = seen ? 2 : d < RESPAWN_NEAR * RESPAWN_NEAR ? 1 : 0;
    const rank = banned ? 9 : middle ? safe * 2 + (Math.abs(alongX ? r.x : r.z) <= middle ? 0 : 1) : safe;
    return { i, d, rank };
  });
  safety.sort((a, b) => a.rank - b.rank || b.d - a.d || a.i - b.i);
  const best = safety.filter((s) => s.rank === safety[0].rank);
  const pick = best[Math.floor(nextRandom(state) * Math.min(3, best.length))];
  return pts[pick.i];
}

/**
 * Which half of the torn Old West a player comes back on (1 or -1). Two sides (a duel, or two
 * teams): always their own start's half, so each side keeps its ground. More sides (a free-for-all):
 * the half with fewer enemies standing on it, then fewer players, so nobody is left alone on an
 * empty half for long and nobody piles in where everyone already is; an even split is a coin toss.
 */
function riftHalf(state: GameState, id: number): number {
  const r = riftLine(state.arena);
  if (sides(state).length === 2) {
    const s = state.arena.spawns[spawnIndex(id, state)];
    return s ? riftSide(r, s.x, s.z) : 1;
  }
  let a = 0, b = 0, na = 0, nb = 0;
  for (const q of state.players) {
    if (q.id === id || q.hp <= 0) continue;
    const s = riftSide(r, q.x, q.z);
    if (s > 0) na++; else nb++;
    if (allies(state, q.id, id)) continue;
    if (s > 0) a++; else b++;
  }
  if (a !== b) return a < b ? 1 : -1;
  if (na !== nb) return na < nb ? 1 : -1;
  return nextRandom(state) < 0.5 ? 1 : -1;
}

/**
 * Shooting ends your respawn protection, so nobody fires from behind it for long. A shot inside the
 * first respawnShieldMin seconds leaves it up until that mark (you can fire back without dying on the
 * spot to someone who waited the shield out). Measured from respawnInvulnTime, the shield's full length.
 */
function shotEndsShield(p: PlayerState, cfg: Config) {
  const keep = secToTicks(cfg.respawnShieldMin, cfg) - (secToTicks(cfg.respawnInvulnTime, cfg) - p.invulnTicks);
  p.invulnTicks = keep > 0 ? Math.min(p.invulnTicks, keep) : 0;
}

/** Bring a Blitz player back at a respawn point, briefly invulnerable (until the time runs out or they shoot). */
function blitzRespawn(state: GameState, id: number, cfg: Config) {
  const old = state.players[id];
  // Pool Brawl: a shot player comes back where they fell (a pocketed one at a respawn point).
  const pool = state.pool;
  const at = pool?.spot[id] ? { x: pool.spotX[id], z: pool.spotZ[id] } : respawnPoint(state, id, cfg);
  if (pool) pool.spot[id] = 0;
  const p = newPlayer(id, state, old.dummy, cfg);
  p.x = at.x; p.z = at.z;
  p.aim = datan2(-at.z, -at.x); // facing the middle
  if (pool) resolveCircle(state.arena, p, cfg.playerRadius);
  p.invulnTicks = secToTicks(cfg.respawnInvulnTime, cfg);
  // Buttons held through the death don't fire or roll the instant you're back: press again.
  p.prevFire = true; p.prevRoll = true;
  state.players[id] = p;
  state.blitz!.respawnTicks[id] = 0;
  state.events.push({ type: 'respawn', player: id });
}

function bufferPresses(p: PlayerState, c: Command | undefined, cfg: Config) {
  if (!c) return;
  if (c.fire && !p.prevFire) p.fireBuffer = secToTicks(cfg.inputBuffer, cfg);
  if (c.roll && !p.prevRoll) {
    // A roll pressed just before the cooldown is up waits for it, instead of being dropped
    // (a dropped press feels like the roll is broken).
    const early = p.rollCooldownTicks <= secToTicks(cfg.rollEarlyBuffer, cfg) ? p.rollCooldownTicks : 0;
    p.rollBuffer = secToTicks(cfg.inputBuffer, cfg) + early;
  }
  p.prevFire = c.fire;
  p.prevRoll = c.roll;
}

function updatePlayer(state: GameState, p: PlayerState, c: Command | undefined, cfg: Config) {
  // Timers
  if (p.fireBuffer > 0) p.fireBuffer--;
  if (p.rollBuffer > 0) p.rollBuffer--;
  if (p.rollCooldownTicks > 0) p.rollCooldownTicks--;
  if (p.rollGuardTicks > 0) p.rollGuardTicks--;
  if (p.gunRaiseTicks > 0) p.gunRaiseTicks--;
  if (p.sprintBlockTicks > 0) p.sprintBlockTicks--;
  // No reloading mid-roll (yusef 2026-12-18): a roll starts the round being loaded over (rounds already in stay in),
  // and it only runs once the roll ends.
  if (p.reloading && p.stance === 'roll' && p.boltTicks <= roundTicks(p, cfg)) p.boltTicks = p.boltTotalTicks = roundTicks(p, cfg) + 1;
  if (p.boltTicks > 0) {
    p.boltTicks--;
    // The magazine loads one round at a time (yusef 2026-12-18: "Canceling a reload leaves you with that many bullets!").
    if (p.boltTicks === 0 && p.reloading) {
      p.ammo = Math.min(cfg.magSize, p.ammo + 1);
      state.events.push({ type: 'roundIn', player: p.id, full: p.ammo >= cfg.magSize });
      if (p.ammo >= cfg.magSize) p.reloading = 0;
      else p.boltTicks = p.boltTotalTicks = roundTicks(p, cfg);
    }
    if (p.boltTicks === 0 && p.boltTotalTicks > 1) state.events.push({ type: 'boltReady', player: p.id }); // no reload click after a 1-tick bolt (the launcher)
  }
  if (p.stance !== 'roll') p.sinceRollTicks++;
  // Roll back-off wears off a level for every rollStaleWindow the roll sits ready and unused.
  if (p.stance !== 'roll' && p.rollCooldownTicks === 0 && p.rollStale > 0) {
    p.rollRestTicks++;
    if (p.rollRestTicks >= Math.max(1, secToTicks(cfg.rollStaleWindow, cfg))) { p.rollStale--; p.rollRestTicks = 0; }
  }
  updateBloom(p, cfg);
  if (p.invulnTicks > 0) p.invulnTicks--;

  // A hit cancels focus until the button is let go (checked on the raw input, before the stun hides it).
  if (!c?.ads) p.adsLock = false;

  // Hit stun: input is ignored for a moment (aim still follows the cursor). Held buttons are
  // tracked so nothing fires the instant the stun ends, and buffered presses are dropped.
  if (p.shovedTicks > 0 && --p.shovedTicks === 0) p.shovedBy = -1;
  if (p.stunTicks > 0) {
    p.stunTicks--;
    if (c) { if (c.aimActive) p.aim = c.aim; p.aimDist = c.aimDist; p.prevFire = c.fire; p.prevRoll = c.roll; }
    p.fireBuffer = 0; p.rollBuffer = 0;
    c = undefined;
  }

  bufferPresses(p, c, cfg);

  // Move input, clamped to the unit circle
  let mx = c?.moveX ?? 0, mz = c?.moveZ ?? 0;
  const mlen = dhypot(mx, mz);
  if (mlen > 1) { mx /= mlen; mz /= mlen; }
  const moving = mlen > 0.15;
  // Launcher: works like the Rail Gun (yusef 2026-12-05). Hip fire shoots normal bullets; holding
  // Aim kneels and shoulders the tube (rocketShoulderTime), and a press from there fires the rocket.
  const rocketOk = p.rocketShots > 0 && !state.pool && !state.eight;
  p.rocketQueued = 0; // (no queued presses any more; the field stays for the wire layout)
  // Rail Gun wind-up: you stay in the kneel until the shot goes off.
  const winding = p.railWindTicks > 0;
  const wantsAds = !!c?.ads || winding;

  // Aim: explicit aim input wins. A gamepad with an idle right stick faces the move direction.
  // Aim keeps tracking during a roll (the flip is drawn along the roll direction).
  // A Rail Gun wind-up can lock the aim, so the beam goes where the laser froze (a window to dodge).
  if (c) p.aimDist = c.aimDist; // where a grenade would land (the marker follows it)
  if (c && !(winding && cfg.railWindupLockAim >= 0.5)) {
    if (c.aimActive) p.aim = c.aim;
    else if (moving && !wantsAds && p.stance !== 'kneel' && p.stance !== 'roll') p.aim = datan2(mz, mx);
  }

  // Roll start (buffered press)
  if (p.rollBuffer > 0 && p.rollCooldownTicks === 0 && p.stance !== 'roll' && !winding) {
    p.rollBuffer = 0;
    p.rocketQueued = 0; // rolling out of the shoulder drops the press (you keep the rocket)
    // Roll toward the move direction (falls back to the aim when standing still), or always toward the aim.
    const towardAim = cfg.rollTowardCursor >= 0.5 || !moving;
    const dx = towardAim ? dcos(p.aim) : mx / Math.max(mlen, 1e-6);
    const dz = towardAim ? dsin(p.aim) : mz / Math.max(mlen, 1e-6);
    const n = dhypot(dx, dz) || 1;
    p.rollDirX = dx / n; p.rollDirZ = dz / n;
    p.stance = 'roll';
    p.rollGuardTicks = secToTicks(cfg.rollInvulnTime, cfg); // i-frames: counted down from the next tick
    p.ads = false; p.adsTicks = 0;
    p.gunRaiseTicks = 0;
    const hotDash = p.phaseCharges === 0 && hotDashes(p, cfg);
    // Roll back-off: this roll is taken at the current level, and the next one goes up a level.
    // Phase blinks from charges are left alone.
    p.rollLevel = 0;
    if (cfg.rollStale >= 0.5 && p.phaseCharges === 0) {
      p.rollLevel = p.rollStale;
      p.rollRestTicks = 0;
      p.rollStale = Math.min(Math.max(0, Math.round(cfg.rollStaleMax)), p.rollStale + 1);
    }
    const stale = rollStaleDist(p, cfg);
    if (p.phaseCharges > 0 || hotDash) {
      // Phase: the roll becomes a blink. Most of the distance is instant (over cover if there's
      // room on the far side), the rest a quick skid that still counts as a roll (so roll into
      // focus still kneels). Uses one charge. A hot streak's Phase dash (tier 2) is nerfed: it
      // covers a roll's distance and keeps the roll's cooldown, and needs no charges.
      if (!hotDash) p.phaseCharges--;
      const jump = Math.max(0, (hotDash ? cfg.rollDistance * stale : cfg.phaseDistance) - cfg.phaseSlide);
      const to = phaseTarget(state.arena, p.x, p.z, p.rollDirX, p.rollDirZ, jump, cfg.playerRadius);
      state.events.push({ type: 'phase', player: p.id, fromX: p.x, fromZ: p.z, toX: to.x, toZ: to.z });
      p.x = to.x; p.z = to.z;
      p.rollPhased = true;
      p.rollTicks = Math.max(1, secToTicks(cfg.phaseTime, cfg));
    } else {
      p.rollPhased = false;
      p.rollTicks = p.rollTotalTicks = Math.max(1, secToTicks(cfg.rollTime * stale / hotRoll(p, cfg), cfg)); // hot: same distance, quicker. Back-off: shorter, same speed
      state.events.push({ type: 'roll', player: p.id });
    }
  }

  // Roll end: ADS held (or pressed shortly after) drops you into a kneel.
  if (p.stance === 'roll' && p.rollTicks === 0) {
    p.stance = 'normal';
    p.sinceRollTicks = 0;
    const dashed = p.rollPhased && p.phaseCharges === 0 && hotDashes(p, cfg); // a hot dash keeps the roll's cooldown
    p.rollCooldownTicks = secToTicks(p.rollPhased && !dashed ? cfg.phaseCooldown : cfg.rollCooldown * rollStaleCooldown(p, cfg) / hotRoll(p, cfg), cfg);
    p.rollPhased = false;
  }
  // Rail Gun: Aim drops you into the kneel (planted, charging). Letting go of Aim, or the shot
  // going out, stands you up. Move input is ignored while kneeling.
  const railGun = holdsRailGun(p) || rocketOk; // the Rocket Launcher kneels the same way
  if (p.stance === 'normal' && wantsAds && railGun && !p.adsLock && p.gunRaiseTicks === 0) {
    p.stance = 'kneel';
    p.ads = false; // the charge starts with the kneel
    state.events.push({ type: 'kneel', player: p.id });
  }
  if (p.stance === 'kneel' && (!wantsAds || !railGun)) p.stance = 'normal';

  // A hipfire press interrupts a sprint: the gun snaps up and the shot goes out this tick.
  // Sprint resumes on its own after a short pause if the button is still held.
  // With sprintHipfire the shot goes out from the sprint and the sprint carries on (below).
  const sprintHip = cfg.sprintHipfire >= 0.5 && !state.eight && !state.pool;
  if (p.stance === 'sprint' && p.fireBuffer > 0 && p.boltTicks === 0 && !wantsAds && !sprintHip) {
    p.stance = 'normal';
    p.gunRaiseTicks = 0;
    p.sprintBlockTicks = secToTicks(cfg.sprintShotPause, cfg);
  }

  // Reload button: a magazine that isn't full (and isn't already reloading).
  if (c?.reload && usesMag(state, cfg) && !p.reloading && p.ammo < cfg.magSize) startReload(state, p, cfg);
  // Shooting mid-reload cancels it and fires with the rounds loaded so far (yusef 2026-12-18).
  if (p.reloading && p.ammo > 0 && p.fireBuffer > 0 && p.stance !== 'roll') { p.reloading = 0; p.boltTicks = 0; p.boltTotalTicks = 1; }
  // Sprint: needs movement, and ADS overrides it. No sprinting while reloading the magazine.
  if (p.stance === 'normal' && c?.sprint && moving && !wantsAds && p.sprintBlockTicks === 0 && !p.reloading) p.stance = 'sprint';
  else if (p.stance === 'sprint' && (!c?.sprint || !moving || wantsAds || p.reloading)) {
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
    // The charge only builds while the chamber is loaded. Standing Aim keeps counting through the
    // reload, so the settle (aimInTime) is paid once per Aim, not once per shot.
    if (p.boltTicks === 0 || (p.stance !== 'kneel' && !state.eight)) p.adsTicks++;
    if (!wasCharged && isCharged(p, cfg) && p.rocketShots <= 0) state.events.push({ type: 'charged', player: p.id }); // (the rocket's shoulder has no chime)
  } else {
    p.ads = false; p.adsTicks = 0;
  }
  // FPS Railgun: scoped in, nothing can hurt you (drawn as a shell, not the hit blink).
  if (fpsScoped(p, cfg)) p.invulnTicks = Math.max(p.invulnTicks, 1);

  // Eight-ball: only the player whose turn it is can shoot, and only once every ball has stopped.
  if (state.eight && !eightCanShoot(state, p)) p.fireBuffer = 0;
  // Rail Gun: no shot until the kneel has charged (a press before that is dropped).
  if (p.stance === 'kneel' && !isCharged(p, cfg)) p.fireBuffer = 0;
  // Fire (buffered press). The gun-raise delay after a sprint only holds back ADS, not hipfire.
  if (p.railWindTicks > 0) {
    // Rail Gun wind-up: the shot goes off railWindupTime after the press. A hit (which knocks you
    // out of the kneel) cancels it and you keep the shot.
    p.fireBuffer = 0;
    if (!isCharged(p, cfg) || !holdsRailGun(p)) p.railWindTicks = 0;
    else if (--p.railWindTicks === 0) fire(state, p, cfg);
  } else if (p.fireBuffer > 0 && settles(state, p) && aimSettle(p, cfg) < 1) {
    // Aim settle: the press waits (held, not dropped) until the laser has settled.
    p.fireBuffer = Math.max(p.fireBuffer, 2);
  } else if (p.fireBuffer > 0 && aimRaising(state, p, wantsAds)) {
    // Aim held while the gun is still coming up from a sprint: the click waits for the laser
    // (then its settle, above) instead of going out as a hip shot. Same as after a roll (2026-12-05).
    p.fireBuffer = Math.max(p.fireBuffer, 2);
  } else if (p.fireBuffer > 0 && p.boltTicks === 0 && p.stance !== 'roll' && (p.stance !== 'sprint' || (sprintHip && !wantsAds))) {
    p.fireBuffer = 0;
    const windup = secToTicks(cfg.railWindupTime, cfg);
    if (windup > 0 && p.railshotShots > 0 && p.fpsrailShots === 0 && isCharged(p, cfg)) {
      p.railWindTicks = windup;
      state.events.push({ type: 'railWindup', player: p.id });
    } else fire(state, p, cfg);
  }

  // Movement velocity
  const run = hotRun(p, cfg); // a hot streak runs faster (walk and sprint, not Aim)
  let speed = cfg.walkSpeed * run;
  if (p.stance === 'sprint') speed = (cfg.walkSpeed + (cfg.sprintSpeed - cfg.walkSpeed) * p.sprintRamp) * run;
  if (p.ads) speed = cfg.adsSpeed;
  if (p.stance === 'kneel') speed = 0;

  const dt = 1 / cfg.tickRate;
  if (p.stance === 'roll' && p.rollPhased) {
    // The skid after a blink: fast at first, easing down to walking speed, so it covers phaseSlide.
    const total = Math.max(1, secToTicks(cfg.phaseTime, cfg));
    const v0 = Math.max(cfg.walkSpeed, (2 * cfg.phaseSlide) / Math.max(1e-6, cfg.phaseTime) - cfg.walkSpeed);
    const u = (total - p.rollTicks) / total; // 0..1 through the skid
    const v = v0 + (cfg.walkSpeed - v0) * u;
    p.vx = p.rollDirX * v;
    p.vz = p.rollDirZ * v;
    p.rollTicks--;
  } else if (p.stance === 'roll') {
    const total = Math.max(1, p.rollTotalTicks);
    const t = (total - p.rollTicks) / total; // 0..1 through the roll
    const rollSec = total === secToTicks(cfg.rollTime, cfg) ? cfg.rollTime : total / cfg.tickRate;
    // Full speed for the first half, then a smooth ease down to rollEndSpeedFactor,
    // which is close to walking speed so the roll hands its momentum to the run.
    const end = cfg.rollEndSpeedFactor;
    const hold = 0.5;
    const peak = cfg.rollDistance * rollStaleDist(p, cfg) / (rollSec * (hold + (1 - hold) * (1 + end) / 2));
    const u = t < hold ? 0 : (t - hold) / (1 - hold);
    const f = 1 - (1 - end) * u * u * (3 - 2 * u);
    p.vx = p.rollDirX * peak * f;
    p.vz = p.rollDirZ * peak * f;
    p.rollTicks--;
  } else {
    const tx = mx * speed, tz = mz * speed;
    const accelerating = tx * p.vx + tz * p.vz >= 0 && dhypot(tx, tz) > 1e-6;
    const rate = (accelerating ? cfg.walkSpeed / cfg.accelTime : cfg.walkSpeed / cfg.stopTime) * run * dt;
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

/**
 * Moving vehicles (highway traffic, baggage trains) shove anyone in their way out to the side
 * they are on, like a short knockback. Nobody is hurt; it just throws you out of the lane.
 */
const BUMP_DIST = 2.4; // meters a shove carries you
function bumpPlayers(state: GameState, cfg: Config) {
  const ms = state.arena.movers!, base = state.arena.moverBase ?? 0;
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    if (!m.bump) { if (m.raft && m.sounds) moverSounds(state, m); continue; } // a raft never shoves; its horn still sounds
    if (m.hits) poolSounds(state, m, i);
    if (m.sounds) moverSounds(state, m);
    if (m.keys && !moverMoving(m, state.tick, cfg.tickRate)) continue; // a pool ball at rest is just cover
    const at = moverAt(m, state.tick);
    const b = m.ghost ? at : state.arena.boxes[base + i]; // a ghost's box waits off the map (MoverDef.ghost)
    const zn = m.zone;
    if (zn && (at.x - zn.x) * (at.x - zn.x) + (at.z - zn.z) * (at.z - zn.z) > zn.r * zn.r) continue; // not down in its zone yet
    for (const p of state.players) {
      if (p.hp <= 0 || (p.knockTicks > 0 && m.harmless)) continue;
      const r = hitRadius(p, cfg) + 0.12;
      if (zn) {
        const rz = zn.r + r;
        if ((p.x - zn.x) * (p.x - zn.x) + (p.z - zn.z) * (p.z - zn.z) > rz * rz) continue;
      } else {
        const hw = (b.w / 2) * (m.danger ?? 1), hd = (b.d / 2) * (m.danger ?? 1);
        const cx = Math.max(b.x - hw, Math.min(p.x, b.x + hw));
        const cz = Math.max(b.z - hd, Math.min(p.z, b.z + hd));
        if ((p.x - cx) * (p.x - cx) + (p.z - cz) * (p.z - cz) > r * r) continue;
      }
      // Out to the side of the vehicle the player is on (across its heading), and a little forward.
      const side = (p.x - b.x) * -at.hz + (p.z - b.z) * at.hx >= 0 ? 1 : -1;
      const ox = -at.hz * side + at.hx * 0.35, oz = at.hx * side + at.hz * 0.35;
      const ol = dhypot(ox, oz);
      p.knockX = (ox / ol) * m.bump * BUMP_DIST / cfg.knockbackTime;
      p.knockZ = (oz / ol) * m.bump * BUMP_DIST / cfg.knockbackTime;
      p.knockTicks = secToTicks(cfg.knockbackTime, cfg);
      state.events.push({ type: 'bumped', player: p.id, x: p.x, z: p.z, kind: m.kind });
      // Moving things kill outright (yusef 2026-11-30): the player is their own killer, so Blitz
      // takes a point off them (applyHit). Respawn protection and a shield still save you.
      if (!m.harmless && p.invulnTicks <= 0 && applyHit(state, p, p, false, ox / ol, oz / ol, cfg, m.bump * BUMP_DIST, p.hp, moverCause(m))) return;
    }
  }
}

/**
 * The Garden Maze and the Heist laser (sim/hazards.ts): their cues, and the laser burning anyone
 * it touches while it's on. A laser death is the map's (the player is their own killer: -1 in
 * Blitz), like any hazard; respawn protection and a Shield still save you.
 */
function tickHazards(state: GameState, cfg: Config) {
  const h = hazardClock(state.arena);
  if (!h) return;
  const cue = hazardCue(h.kind, roundTick(h.m, state.tick));
  if (cue) state.events.push({ type: 'mover', what: cue, x: 0, z: 0 });
  if (h.kind !== 'laser') return;
  const l = laserNow(state.arena, h.m, state.tick);
  if (l.state !== 'on') return;
  for (const p of state.players) {
    if (p.hp <= 0 || p.invulnTicks > 0) continue;
    const r = hitRadius(p, cfg) + HEIST_LASER.half;
    const line = l.lines.find((q) => laserDist(q, p.x, p.z) < r);
    if (!line) continue;
    // Thrown off it the way it's turning (out of its path), and burnt.
    const lx = line.bx - line.ax, lz = line.bz - line.az, ll = Math.sqrt(lx * lx + lz * lz) || 1;
    const side = (p.x - line.ax) * -lz + (p.z - line.az) * lx >= 0 ? 1 : -1;
    const nx = (-lz / ll) * side, nz = (lx / ll) * side;
    state.events.push({ type: 'mover', what: 'laserZap', x: p.x, z: p.z });
    if (applyHit(state, p, p, false, nx, nz, cfg, cfg.knockback, p.hp, 'laser')) return;
  }
}

/**
 * 8 Ball (yusef 2026-12-13): thrown into a pocket, you fall in. Walking stops at the rim as always;
 * only a knock that is carrying you into one (a Launcher blast, a hit) drops you. A death by the
 * map (-1 in Blitz), or the kill of whoever's rocket threw you (applyHit's shovedBy).
 */
const POCKET_KNOCK = 2; // m/s of knockback toward the pocket that tips you in
function tickPockets(state: GameState, cfg: Config) {
  const holes = state.arena.holes;
  if (!holes) return;
  for (const p of state.players) {
    if (p.hp <= 0 || p.knockTicks <= 0 || p.invulnTicks > 0) continue;
    const kl = Math.sqrt(p.knockX * p.knockX + p.knockZ * p.knockZ);
    if (kl < POCKET_KNOCK) continue;
    const r = hitRadius(p, cfg);
    for (const h of holes) {
      if (h.kind !== 'pocket') continue;
      const cx = Math.max(h.x - h.w / 2, Math.min(p.x, h.x + h.w / 2)), cz = Math.max(h.z - h.d / 2, Math.min(p.z, h.z + h.d / 2));
      const dx = cx - p.x, dz = cz - p.z;
      if (dx * dx + dz * dz > (r + 0.05) * (r + 0.05) || dx * p.knockX + dz * p.knockZ <= 0) continue;
      if (applyHit(state, p, p, false, p.knockX / kl, p.knockZ / kl, cfg, cfg.knockback, p.hp, 'pocket')) return;
      break;
    }
  }
}

/** What the kill feed calls a mover that killed someone (The Ring's two wrestlers share the 'bull' kind). */
export const moverCause = (m: MoverDef) => (m.kind === 'bull' && m.variant === 1 ? 'surge' : m.kind);

/** A mover's sound cues (the Highrise helicopter), heard over the pad (the middle of the map). */
function moverSounds(state: GameState, m: MoverDef) {
  const phase = moverPhase(m, state.tick);
  for (const s of m.sounds!) if (s.t === phase) state.events.push({ type: 'mover', what: s.what, x: 0, z: 0 });
}

/** Pool Hall: the cue's clack and the cushions' thuds, on the ticks the roll was worked out to have them. */
function poolSounds(state: GameState, m: MoverDef, i: number) {
  if (m.from !== undefined && state.tick < m.from) return;
  const phase = moverPhase(m, state.tick);
  for (const h of m.hits!) {
    if (h.t !== phase) continue;
    const at = state.arena.boxes[(state.arena.moverBase ?? 0) + i];
    state.events.push({ type: h.cue ? 'clack' : 'cushion', x: at.x, z: at.z, speed: h.speed });
  }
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

/**
 * Where a shot from (ox, oz) along (dx, dz) stops, and who it hits. `beam` widens the
 * shot (the empowered shot is a thick beam): a player whose body comes within `beam`
 * meters of the line is hit too, as long as cover doesn't hide their body from the shooter.
 * A normal shot stops on the first player. A piercing one runs on to the wall and hits
 * everyone on the way (`hits`, nearest first).
 */
export function traceShot(state: GameState, shooter: number, ox: number, oz: number, dx: number, dz: number, beam: number, cfg: Config = defaultConfig, pierce = false,
  opts: { throughCover?: boolean; range?: number } = {}) {
  // Rail Gun: cover doesn't stop the shot (the arena's outer walls still do).
  const arena = opts.throughCover ? openArena(state.arena) : state.arena;
  let wallDist = rayToWorld(arena, ox, oz, dx, dz, opts.range ?? cfg.shotRange);
  // Pool Brawl: the balls are the cover.
  if (state.pool) wallDist = rayToBalls(state.pool, ox, oz, dx, dz, wallDist, cfg.poolBallRadius).t;
  // The Lab's creature stops bullets (not a Rail Gun beam).
  if (!opts.throughCover && state.beast) wallDist = Math.min(wallDist, rayToBeast(state, ox, oz, dx, dz));
  // So do the Mansion's zombies.
  if (!opts.throughCover && state.horde) wallDist = Math.min(wallDist, rayToZombies(state, ox, oz, dx, dz).t);
  const found: { id: number; t: number }[] = [];
  for (const o of state.players) {
    if (o.id === shooter || o.hp <= 0 || allies(state, shooter, o.id) || dodging(o)) continue; // shots pass through teammates and rollers' i-frames
    // A negative beam trims the body a bullet can hit (hip shots with Config.hipHitTrim).
    const r = shotRadius(o, cfg) + Math.min(0, beam);
    let t = rayToCircle(ox, oz, dx, dz, o.x, o.z, r);
    if (t === Infinity && beam > 0) {
      // Only the beam's edge reaches them: it counts if the line from the muzzle to their body is clear.
      t = rayToCircle(ox, oz, dx, dz, o.x, o.z, r + beam);
      if (t < wallDist) {
        const cx = o.x - ox, cz = o.z - oz;
        const dc = dhypot(cx, cz);
        if (dc > r && rayToWorld(arena, ox, oz, cx / dc, cz / dc, dc - r) < dc - r) t = Infinity;
      }
    }
    if (t < wallDist) found.push({ id: o.id, t });
  }
  found.sort((u, v) => u.t - v.t || u.id - v.id);
  const hits = pierce ? found.map((f) => f.id) : found.slice(0, 1).map((f) => f.id);
  const dist = pierce || !found.length ? wallDist : found[0].t;
  return { hit: hits.length ? hits[0] : null, hits, dist, hitDists: found.slice(0, hits.length).map((f) => f.t) };
}

const openArenas = new WeakMap<Arena, Arena>();
/** The arena without its cover (for Rail Gun beams). Cached per arena. */
export function openArena(arena: Arena): Arena {
  let o = openArenas.get(arena);
  if (!o) { o = { ...arena, boxes: [] }; openArenas.set(arena, o); }
  return o;
}

/** How this player's next shot behaves, for the sim and for the cone, laser and HUD. */
export const shotMods = (p: PlayerState) => {
  const rocket = p.rocketShots > 0;
  const grenade = p.grenadeShots > 0 && !rocket;
  const launcher = grenade || rocket;
  // Ricochet and Tripwire are rifle rounds: they wait while a launcher is out (they share its slot anyway).
  return { railshot: !rocket && (p.railshotShots > 0 || p.fpsrailShots > 0), grenade, rocket, ricochet: !launcher && p.ricochetShots > 0, tripwire: !launcher && p.tripwireShots > 0 };
};

/**
 * The hip spread a player's movement asks for right now: tight standing still, hipSpreadDeg at walking
 * speed, hipSpreadSprintDeg at sprint speed and while sprinting or rolling (CoD-style movement bloom).
 */
export function bloomTarget(p: Pick<PlayerState, 'vx' | 'vz'> & { stance?: PlayerState['stance'] }, cfg: Config = defaultConfig): number {
  if (p.stance === 'sprint' || p.stance === 'roll') return cfg.hipSpreadSprintDeg;
  const v = dhypot(p.vx, p.vz);
  if (v <= cfg.walkSpeed) return cfg.hipSpreadStillDeg + (cfg.hipSpreadDeg - cfg.hipSpreadStillDeg) * (v / cfg.walkSpeed);
  const t = Math.min(1, (v - cfg.walkSpeed) / Math.max(1e-6, cfg.sprintSpeed - cfg.walkSpeed));
  return cfg.hipSpreadDeg + (cfg.hipSpreadSprintDeg - cfg.hipSpreadDeg) * t;
}

/** Once a tick: the spread jumps up to what movement asks for and shrinks back at hipBloomRecover deg/s. */
function updateBloom(p: PlayerState, cfg: Config) {
  if (cfg.hipBloom < 0.5) { p.bloom = cfg.hipSpreadDeg; return; }
  const want = bloomTarget(p, cfg);
  const down = cfg.hipBloomRecover / cfg.tickRate;
  p.bloom = want >= p.bloom ? want : Math.max(want, p.bloom - down);
}

/**
 * Full width, in degrees, of this player's hip-fire spread right now. With hipBloom it follows
 * movement (see updateBloom); the crosshair and cone draw exactly this, so what you see is what you get.
 */
export function hipSpreadDeg(p: Pick<PlayerState, 'vx' | 'vz'> & { bloom?: number; stance?: PlayerState['stance'] }, cfg: Config = defaultConfig): number {
  if (cfg.hipBloom < 0.5) return cfg.hipSpreadDeg;
  return typeof p.bloom === 'number' ? p.bloom : bloomTarget(p, cfg);
}

/**
 * The hip spread a shot actually uses: hipSpreadDeg, widened up close so it never covers less than
 * Config.hipMinWidth meters at the nearest enemy in front (within 60 deg of the aim). Off (0) = the
 * plain angle, which shrinks to nothing as players close in (yusef 2026-12-13: at 18 deg it "closes
 * in very fast as the players run towards each other"). The crosshair draws exactly this.
 */
export function hipSpreadAt(state: GameState, p: PlayerState, cfg: Config = defaultConfig): number {
  const base = hipSpreadDeg(p, cfg);
  if (!(cfg.hipMinWidth > 0)) return base;
  const ax = dcos(p.aim), az = dsin(p.aim);
  let near = Infinity;
  for (const o of state.players) {
    if (o.id === p.id || o.hp <= 0 || allies(state, p.id, o.id)) continue;
    const dx = o.x - p.x, dz = o.z - p.z, d = dhypot(dx, dz);
    if (d < 1e-6 || (dx * ax + dz * az) < 0.5 * d) continue; // behind or off to the side
    near = Math.min(near, d);
  }
  if (near === Infinity) return base;
  const floor = (2 * datan2(cfg.hipMinWidth / 2, Math.max(0.5, near)) * 180) / Math.PI;
  return Math.max(base, floor);
}

function fire(state: GameState, p: PlayerState, cfg: Config) {
  if (state.eight) { eightFire(state, p, cfg); return; }
  const { railshot: superLoaded, grenade, ricochet, tripwire: wireLoaded } = shotMods(p);
  // Tripwire works like the Rail Gun and Launcher (yusef 2026-12-13): only an aimed shot strings the
  // wire. A hip shot while holding it is a normal bullet and keeps the wire for later.
  const tripwire = wireLoaded && p.ads;
  if (p.rocketShots > 0 && !state.pool && isCharged(p, cfg)) { fireRocket(state, p, cfg); return; } // Launcher: only from its kneel; hip fire stays a bullet
  if (grenade && !state.pool) { fireGrenade(state, p, cfg); return; }
  if (state.pool) { firePool(state, p, cfg); return; }
  if (ricochet) p.ricochetShots--;
  if (tripwire) p.tripwireShots--;
  const aimed = p.ads;
  const charged = isCharged(p, cfg);
  // Rail Gun (power-up): the charged shot from its kneel. Hip fire with one held stays normal.
  const railshot = superLoaded && charged;
  if (railshot) { if (p.fpsrailShots > 0) p.fpsrailShots--; else p.railshotShots--; }
  // Hip-fire lands at a random angle within the spread; an aimed shot goes exactly down the laser.
  const spread = aimed ? 0 : (nextRandom(state) - 0.5) * hipSpreadAt(state, p, cfg) * DEG;
  const ang = p.aim + spread;
  const dx = dcos(ang), dz = dsin(ang);
  const { x: ox, z: oz } = shotOrigin(p.x, p.z, p.aim);

  // The empowered shot is a thick beam, and (with chargedPierce) it runs through everyone on its line.
  // Rail Gun: a huge beam through every player and all cover, lethal, that leaves a burning trail.
  const pierce = railshot || (charged && cfg.chargedPierce >= 0.5);
  // Hip shots: Config.hipHitTrim narrows the body they can hit, Config.hipRange makes them fizzle out
  // past that many meters (both off by default; F2 'Hip hitbox' / 'Hip range', 2026-12-12).
  const hip = !aimed && !charged;
  const beam = (railshot ? cfg.railshotBeamRadius : charged ? cfg.chargedBeamRadius : aimed ? cfg.aimShotRadius : -cfg.hipHitTrim);
  const range = hip && cfg.hipRange > 0 ? Math.min(cfg.shotRange, cfg.hipRange) : cfg.shotRange;
  const path = shotPath(state, p.id, ox, oz, dx, dz, beam, cfg, pierce, railshot, ricochet, range);
  // Practice Range: a pop-up target on the line (before whatever stopped the shot) goes down.
  const target = state.sandbox?.targets ? shotTarget(state, p, path, ox, oz, dx, dz, beam, pierce, cfg) : null;
  const { hits, end } = path;
  const hit = hits.length ? hits[0].id : null;

  state.events.push({
    type: 'shot', player: p.id, fromX: ox, fromZ: oz,
    toX: end.x, toZ: end.z, charged, aimed, hit, hits: hits.map((h) => h.id),
    blocked: !pierce && hit !== null && state.players[hit].invulnTicks > 0, railshot,
    ...(path.bounce ? { bounce: path.bounce, bounces: path.bounces } : {}),
  });
  if (tripwire) stringWire(state, p, end.x, end.z, end.dx, end.dz, false, cfg);
  if (state.beast) beastStruck(state, cfg, ox, oz, path, railshot);
  if (state.horde) zombiesStruck(state, cfg, ox, oz, path, railshot);
  if (railshot) leaveRailTrail(state, p, pathLegs(ox, oz, path), cfg);

  p.boltTicks = p.boltTotalTicks = Math.max(1, secToTicks((charged ? cfg.chargedBoltTime : cfg.boltTime) / hotReload(p, cfg), cfg));
  p.adsTicks = 0; // the next charge starts over
  // Magazine (yusef 2026-12-18): every rifle bullet takes a round; the last one goes straight into the reload.
  // Rail Gun beams don't (nor Grenades or the Launcher, which never get here).
  if (usesMag(state, cfg) && !railshot && --p.ammo <= 0) startReload(state, p, cfg);

  // The Rail Gun shot kicks the shooter back out of the kneel (Graves-style, short).
  if (charged) {
    p.stance = 'normal';
    p.knockX = -dx * cfg.selfKnockback / cfg.knockbackTime;
    p.knockZ = -dz * cfg.selfKnockback / cfg.knockbackTime;
    p.knockTicks = secToTicks(cfg.knockbackTime, cfg);
  }

  // A shot that hits an invulnerable player stops on them but does nothing (a piercing one goes on through).
  state.stats.shots[p.id]++;
  // Blitz: shooting ends your respawn protection, so nobody fires from behind it.
  if (state.blitz) shotEndsShield(p, cfg);
  let landed = !!target;
  if (target) { state.stats.hits[p.id]++; state.stats.longest[p.id] = Math.max(state.stats.longest[p.id], target.t); }
  for (const h of hits) {
    const o = state.players[h.id];
    if (o.invulnTicks > 0) continue;
    if (!landed) {
      // Stats count shots, so a double kill is one hit (accuracy stays within 100%).
      landed = true;
      state.stats.hits[p.id]++;
      if (charged) state.stats.charged[p.id]++;
    }
    state.stats.longest[p.id] = Math.max(state.stats.longest[p.id], h.t);
    const ended = applyHit(state, p, o, charged, h.dx, h.dz, cfg, cfg.knockback, railshot ? o.hp : undefined);
    if (o.hp <= 0) longshot(state, p, o, h.t, cfg);
    if (ended) return; // the round or match just ended
  }
}

/** The rifle has a magazine here (not in the pool modes, and not with Config.magSize 0). */
const roundTicks = (p: PlayerState, cfg: Config) => Math.max(1, secToTicks(cfg.magReloadTime / cfg.magSize / hotReload(p, cfg), cfg));
const usesMag = (state: GameState, cfg: Config) => cfg.magSize > 0 && !state.pool && !state.eight;

/**
 * Reload the magazine (yusef 2026-12-18: "5 shots requires reload and you can't run during it"). The reload runs
 * on the bolt timer, so everything that waits for the bolt (shooting, the crosshair's reload ring, bots) waits for
 * it too; `reloading` marks it as a reload (no sprinting; a round goes in each time the timer runs out until the magazine is full).
 */
function startReload(state: GameState, p: PlayerState, cfg: Config) {
  p.reloading = 1;
  // The first round goes in once the bolt has cycled and the action is open (magReloadStart); each round takes
  // magReloadTime / magSize, so shooting each round as it goes in is slower than letting the magazine fill.
  p.boltTicks = p.boltTotalTicks = p.boltTicks + secToTicks(cfg.magReloadStart / hotReload(p, cfg), cfg) + roundTicks(p, cfg);
  if (p.stance === 'sprint') { p.stance = 'normal'; p.gunRaiseTicks = 0; }
  state.events.push({ type: 'reload', player: p.id });
}

/**
 * A LONGSHOT (yusef 2026-12-17, "love it"): a kill from longshotDist or farther freezes the world a little longer
 * (sim state, so every peer freezes the same ticks); the renderer adds the kill cam and the callout.
 */
function longshot(state: GameState, p: PlayerState, o: PlayerState, dist: number, cfg: Config) {
  if (p.id === o.id || allies(state, p.id, o.id) || cfg.longshotDist <= 0 || dist < cfg.longshotDist) return;
  state.hitstop = Math.max(state.hitstop, Math.round(cfg.longshotHitstopFrames));
  state.events.push({ type: 'bigKill', player: o.id, by: p.id, dist: Math.round(dist), why: 'long' });
}

/**
 * Practice Range: knock down the first standing target on the shot's first leg, short of where the
 * shot stopped (cover, a wall, or the first player it hit). A shot that stops on a target ends
 * there: its players and bounce are dropped. A piercing shot goes on through.
 */
function shotTarget(state: GameState, p: PlayerState, path: ReturnType<typeof shotPath>, ox: number, oz: number, dx: number, dz: number,
  beam: number, pierce: boolean, cfg: Config) {
  const legEnd = path.bounce ?? path.end;
  let maxT = (legEnd.x - ox) * dx + (legEnd.z - oz) * dz;
  if (!pierce && path.hits.length && path.hits[0].dx === dx && path.hits[0].dz === dz) maxT = Math.min(maxT, path.hits[0].t);
  const hit = shotHitsTarget(state, ox, oz, dx, dz, maxT, beam);
  if (!hit) return null;
  state.sandbox!.targets![hit.index].down = secToTicks(TARGET_DOWN_TIME, cfg);
  state.events.push({ type: 'targetHit', player: p.id, target: hit.index, x: hit.x, z: hit.z });
  if (!pierce) {
    path.hits.length = 0;
    path.bounce = undefined;
    path.end = { x: ox + dx * hit.t, z: oz + dz * hit.t, dx, dz };
  }
  return hit;
}

/**
 * Pool Brawl: a shot stops on the first ball, player or rail. A ball takes off away from where it
 * was struck; a player is shoved (shots don't hurt here) and stunned. The Rail Shot hits harder.
 */
function firePool(state: GameState, p: PlayerState, cfg: Config) {
  const pool = state.pool!;
  const aimed = p.ads;
  const charged = isCharged(p, cfg);
  const spread = aimed ? 0 : (nextRandom(state) - 0.5) * hipSpreadDeg(p, cfg) * DEG;
  const ang = p.aim + spread;
  const dx = dcos(ang), dz = dsin(ang);
  const { x: ox, z: oz } = shotOrigin(p.x, p.z, p.aim);
  const wall = rayToWorld(state.arena, ox, oz, dx, dz, cfg.shotRange);
  const ball = rayToBalls(pool, ox, oz, dx, dz, wall, cfg.poolBallRadius);
  const { hit, dist } = traceShot(state, p.id, ox, oz, dx, dz, 0, cfg); // stops at the ball, if one is first
  const tx = ox + dx * dist, tz = oz + dz * dist;
  const o = hit !== null ? state.players[hit] : null;
  state.events.push({
    type: 'shot', player: p.id, fromX: ox, fromZ: oz, toX: tx, toZ: tz, charged, aimed, hit, hits: hit !== null ? [hit] : [],
    blocked: !!o && o.invulnTicks > 0,
  });
  p.boltTicks = p.boltTotalTicks = Math.max(1, secToTicks(charged ? cfg.chargedBoltTime : cfg.poolBoltTime, cfg));
  p.adsTicks = 0;
  if (charged) {
    p.stance = 'normal';
    p.knockX = -dx * cfg.selfKnockback / cfg.knockbackTime;
    p.knockZ = -dz * cfg.selfKnockback / cfg.knockbackTime;
    p.knockTicks = secToTicks(cfg.knockbackTime, cfg);
  }
  state.stats.shots[p.id]++;
  p.invulnTicks = 0; // shooting ends your respawn protection
  if (o) {
    if (o.invulnTicks > 0) return;
    state.stats.hits[p.id]++;
    if (charged) state.stats.charged[p.id]++;
    state.stats.longest[p.id] = Math.max(state.stats.longest[p.id], dist);
    // One shot kills (yusef, 2026-11-29): a point for the shooter, and they come back right where they fell.
    o.hp = 0;
    o.ads = false; o.knockTicks = 0; o.vx = 0; o.vz = 0;
    pool.spot[o.id] = 1; pool.spotX[o.id] = o.x; pool.spotZ[o.id] = o.z;
    pool.attacker[o.id] = -1; pool.attackerTicks[o.id] = 0;
    state.score[p.id]++;
    state.stats.kills[p.id]++;
    countKill(state, p, o, cfg);
    state.blitz!.respawnTicks[o.id] = secToTicks(cfg.poolRespawnTime, cfg);
    state.hitstop = charged ? cfg.chargedHitstopFrames : cfg.hitstopFrames;
    state.events.push({ type: 'hit', player: o.id, by: p.id, damage: 1, dirX: dx, dirZ: dz });
    state.events.push({ type: 'eliminated', player: o.id, by: p.id, left: state.players.filter((q) => q.hp > 0).length });
    checkOvertime(state, cfg);
  } else if (ball.index >= 0 && ball.t <= dist + 1e-9) {
    const speed = charged ? cfg.poolRailSpeed : aimed ? cfg.poolShotSpeed : cfg.poolHipShotSpeed;
    strikeBall(pool, ball.index, tx, tz, speed, p.id, cfg);
  }
}

/**
 * Where a rifle shot goes. Without Ricochet: one straight line (traceShot). With it, a shot that
 * reaches a wall without being stopped by a player bounces off it once, mirror-like (angle in =
 * angle out, like a ball off a cushion), and flies on for the rest of its range. Each hit carries
 * the direction it was travelling (for knockback) and how far the bullet had flown.
 * `end` is where it stopped and the direction it was going.
 */
export function shotPath(state: GameState, shooter: number, ox: number, oz: number, dx: number, dz: number, beam: number, cfg: Config,
  pierce: boolean, railshot: boolean, ricochet: boolean, maxRange = cfg.shotRange) {
  // Ricochet: up to cfg.ricochetBounces bounces (2 since 2026-12-02, yusef: "can bounce one more time").
  const maxBounces = ricochet ? Math.max(0, Math.round(cfg.ricochetBounces)) : 0;
  const hits: { id: number; t: number; dx: number; dz: number }[] = [];
  const bounces: { x: number; z: number }[] = [];
  let x = ox, z = oz, ddx = dx, ddz = dz, start = 0;
  let end = { x: ox, z: oz, dx, dz };
  for (;;) {
    const range = maxRange - start;
    const leg = traceShot(state, shooter, x, z, ddx, ddz, beam, cfg, pierce, { throughCover: railshot, range });
    leg.hits.forEach((id, i) => { if (!hits.some((h) => h.id === id)) hits.push({ id, t: start + leg.hitDists[i], dx: ddx, dz: ddz }); });
    end = { x: x + ddx * leg.dist, z: z + ddz * leg.dist, dx: ddx, dz: ddz };
    if (bounces.length >= maxBounces) break;
    // A shot that stops on a player, the creature or a zombie doesn't bounce on.
    if (!pierce && leg.hit !== null) break;
    if (!railshot && ((!!state.beast && rayToBeast(state, x, z, ddx, ddz) <= leg.dist + 1e-6) || (!!state.horde && rayToZombies(state, x, z, ddx, ddz).t <= leg.dist + 1e-6))) break;
    const arena = railshot ? openArena(state.arena) : state.arena;
    const w = rayHitWorld(arena, x, z, ddx, ddz, range);
    const left = range - w.dist;
    if ((w.nx === 0 && w.nz === 0) || left <= 0.05) break;
    // Leave the wall by the bounce rule (Config.ricochetRule; mirror by default). Start a hair off the
    // wall so the new line doesn't hit it again.
    const bx = x + ddx * w.dist, bz = z + ddz * w.dist;
    const [rx, rz] = bounceDir(state, shooter, bx, bz, ddx, ddz, w.nx, w.nz, left, cfg);
    bounces.push({ x: bx, z: bz });
    start += w.dist;
    x = bx + w.nx * 0.01; z = bz + w.nz * 0.01; ddx = rx; ddz = rz;
  }
  return { hits, end, bounce: bounces[0] as { x: number; z: number } | undefined, bounces };
}

// The live camera looks down 35 deg, turned 45 deg (camTune LIVE_PITCH): a floor direction (x, z) is
// drawn on screen as (x - z, (x + z) * sin 35) / sqrt 2. Constants, so every peer gets the same bits.
const SCREEN_SQUASH = 0.573576436351046; // sin 35 deg

/**
 * Which way a Ricochet shot leaves a wall it hit going (dx, dz), the wall's outward normal (nx, nz)
 * (always one of the four axes). Unit vector. See Config.ricochetRule.
 */
export function bounceDir(state: GameState, shooter: number, bx: number, bz: number, dx: number, dz: number, nx: number, nz: number, range: number, cfg: Config): [number, number] {
  const rule = Math.round(cfg.ricochetRule);
  const dn = dx * nx + dz * nz; // < 0: coming into the wall
  const mx = dx - 2 * dn * nx, mz = dz - 2 * dn * nz; // the floor mirror
  const tx = -nz, tz = nx; // along the wall
  const along = dx * tx + dz * tz; // how much of the shot runs along the wall (sign = which way)
  if (rule === 1) {
    // Mirror as seen on screen: squash both into screen space, mirror across the wall's drawn line, unsquash.
    const sx = (dx - dz), sy = (dx + dz) * SCREEN_SQUASH; // incoming, on screen (the 1 / sqrt 2 cancels out)
    const wx = (tx - tz), wy = (tx + tz) * SCREEN_SQUASH; // the wall's line, on screen
    const wl = wx * wx + wy * wy;
    const k = 2 * (sx * wx + sy * wy) / wl;
    const ox = k * wx - sx, oy = k * wy - sy; // reflected on screen
    // Back to the floor: x - z = ox, x + z = oy / squash.
    const p = oy / SCREEN_SQUASH;
    const fx = (ox + p) / 2, fz = (p - ox) / 2;
    const l = dhypot(fx, fz) || 1;
    return [fx / l, fz / l];
  }
  if (rule === 2) {
    // A right angle: turn 90 deg away from the wall, toward the way the shot was sliding along it.
    const sgn = along >= 0 ? 1 : -1;
    // The two perpendiculars of (dx, dz): (-dz, dx) and (dz, -dx). Take the one leaving the wall...
    let px = -dz, pz = dx;
    if (px * nx + pz * nz < 0) { px = dz; pz = -dx; }
    // ...unless the shot hit dead on (no slide): then go along the wall in the slide's direction.
    if (px * nx + pz * nz < 1e-6) { px = tx * sgn; pz = tz * sgn; }
    return [px, pz];
  }
  if (rule === 3) return [nx, nz]; // straight back off the wall
  if (rule === 4) {
    // Mirror snapped to the nearest of 8 floor directions (on screen: the axes and the diagonals).
    const H = 0.7071067811865476;
    const dirs: [number, number][] = [[1, 0], [H, H], [0, 1], [-H, H], [-1, 0], [-H, -H], [0, -1], [H, -H]];
    let best = dirs[0], bd = -2;
    for (const d of dirs) {
      if (d[0] * nx + d[1] * nz <= 1e-6) continue; // never back into (or along) the wall
      const c = d[0] * mx + d[1] * mz;
      if (c > bd + 1e-9) { bd = c; best = d; }
    }
    return best;
  }
  if (rule === 5) {
    // Mirror, bent onto the enemy closest to its line if one is within ricochetBendDeg and in clear sight.
    const minCos = dcos(cfg.ricochetBendDeg * Math.PI / 180);
    let best: [number, number] = [mx, mz], bc = minCos;
    for (const o of state.players) {
      if (o.id === shooter || o.hp <= 0 || allies(state, shooter, o.id)) continue;
      const ex = o.x - bx, ez = o.z - bz, d = dhypot(ex, ez);
      if (d < 0.3 || d > range) continue;
      const ux = ex / d, uz = ez / d;
      if (ux * nx + uz * nz <= 0.02) continue; // behind the wall's face
      const c = ux * mx + uz * mz;
      if (c <= bc) continue;
      if (rayToWorld(state.arena, bx + nx * 0.01, bz + nz * 0.01, ux, uz, d) < d - 0.5) continue; // cover in the way
      bc = c; best = [ux, uz];
    }
    return best;
  }
  return [mx, mz];
}

/** The straight pieces of a shot's path: muzzle -> each bounce -> where it stopped. */
export function pathLegs(ox: number, oz: number, path: { bounces: { x: number; z: number }[]; end: { x: number; z: number } }) {
  const pts = [{ x: ox, z: oz }, ...path.bounces, path.end];
  return pts.slice(1).map((b, i) => [pts[i].x, pts[i].z, b.x, b.z] as [number, number, number, number]);
}

// ---------------------------------------------------------------- Rail Shot trail

/** A Rail Gun's line stays lethal for railTrailTime seconds (one trail per leg of a ricochet). */
function leaveRailTrail(state: GameState, p: PlayerState, legs: [number, number, number, number][], cfg: Config) {
  if (!(cfg.railTrailTime > 0)) return;
  const life = Math.max(1, secToTicks(cfg.railTrailTime, cfg));
  for (const [ax, az, bx, bz] of legs) {
    state.rails.push({ id: state.nextPickupId++, owner: p.id, ax, az, bx, bz, life, total: life, caught: 0 });
  }
}

/** Burn anyone (but the shooter) who touches a live trail, then age the trails. */
function tickRails(state: GameState, cfg: Config) {
  for (const w of [...state.rails]) {
    const lx = w.bx - w.ax, lz = w.bz - w.az;
    const len2 = lx * lx + lz * lz;
    for (const o of state.players) {
      // A roll's i-frames don't dodge a wire (yusef 2026-12-13: crossing a Tripwire always trips it). Hit/respawn protection still does.
      if (o.id === w.owner || o.hp <= 0 || o.invulnTicks > 0 || w.caught & (1 << o.id) || allies(state, w.owner, o.id)) continue;
      const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((o.x - w.ax) * lx + (o.z - w.az) * lz) / len2)) : 0;
      const cx = w.ax + lx * t, cz = w.az + lz * t;
      const ex = o.x - cx, ez = o.z - cz;
      const r = attackRadius(o, hitRadius(o, cfg), cfg) + cfg.railshotBeamRadius; // the trail burns the bubble first
      const d2 = ex * ex + ez * ez;
      if (d2 >= r * r) continue;
      w.caught |= 1 << o.id;
      // Thrown off the beam, to whichever side they came from.
      const d = Math.sqrt(d2), len = Math.sqrt(len2) || 1;
      const nx = d > 1e-6 ? ex / d : -lz / len, nz = d > 1e-6 ? ez / d : lx / len;
      state.events.push({ type: 'railBurn', player: o.id, owner: w.owner, x: cx, z: cz });
      const owner = state.players[w.owner] ?? o;
      if (applyHit(state, owner, o, true, nx, nz, cfg, cfg.knockback, o.hp)) return; // the round or match just ended
    }
    if (--w.life <= 0) state.rails = state.rails.filter((q) => q !== w);
  }
}

// ---------------------------------------------------------------- Tripwire

/**
 * A Tripwire shot strings a wire. It anchors where the shot stopped and runs back the way the
 * bullet came (past the shooter) until it meets a wall: a shot from 5 toward 1 anchors at 1 and
 * runs to 10, or to 7 if there is cover at 7. It isn't live all at once: it grows from the anchor
 * at tripwireSpeed. A wire strung with throughCover passes through cover too.
 */
function stringWire(state: GameState, p: PlayerState, ax: number, az: number, dx: number, dz: number, railshot: boolean, cfg: Config) {
  const arena = railshot ? openArena(state.arena) : state.arena;
  // Back off the anchor a little so the wall the shot hit isn't found again at distance 0.
  const back = 0.02;
  const len = back + rayToWorld(arena, ax - dx * back, az - dz * back, -dx, -dz, cfg.shotRange);
  const wire: Tripwire = {
    id: state.nextPickupId++, owner: p.id, ax, az, bx: ax - dx * len, bz: az - dz * len, len, grown: 0, caught: 0,
    life: cfg.tripwireLifetime > 0 ? Math.max(1, secToTicks(cfg.tripwireLifetime, cfg)) : 0,
  };
  state.wires.push(wire);
  while (state.wires.length > Math.max(1, Math.round(cfg.tripwireMax))) state.wires.shift();
  state.events.push({ type: 'tripwire', wire: wire.id, player: p.id, ax, az, bx: wire.bx, bz: wire.bz });
}

/** Grow the wires, age them, and kill anyone (but the owner) who touches a live part. */
function tickWires(state: GameState, cfg: Config) {
  const grow = cfg.tripwireSpeed / cfg.tickRate;
  for (const w of [...state.wires]) {
    if (w.grown < w.len) w.grown = Math.min(w.len, w.grown + grow);
    if (w.life > 0 && --w.life === 0) { state.wires = state.wires.filter((q) => q !== w); continue; }
    const ux = (w.bx - w.ax) / w.len, uz = (w.bz - w.az) / w.len;
    for (const o of state.players) {
      // A roll's i-frames don't dodge a wire (yusef 2026-12-13: crossing a Tripwire always trips it). Hit/respawn protection still does.
      if (o.id === w.owner || o.hp <= 0 || o.invulnTicks > 0 || w.caught & (1 << o.id) || allies(state, w.owner, o.id)) continue;
      // Distance from their body to the formed part of the wire.
      const t = Math.max(0, Math.min(w.grown, (o.x - w.ax) * ux + (o.z - w.az) * uz));
      const cx = w.ax + ux * t, cz = w.az + uz * t;
      const ex = o.x - cx, ez = o.z - cz;
      const r = attackRadius(o, hitRadius(o, cfg), cfg); // a Shield bubble trips it first
      const d2 = ex * ex + ez * ez;
      if (d2 >= r * r) continue;
      // Thrown off the wire, to whichever side they were on.
      const d = Math.sqrt(d2);
      const nx = d > 1e-6 ? ex / d : -uz, nz = d > 1e-6 ? ez / d : ux;
      const snap = cfg.tripwireSnap >= 0.5;
      if (snap) state.wires = state.wires.filter((q) => q !== w);
      state.events.push({ type: 'tripped', wire: w.id, player: o.id, owner: w.owner, x: cx, z: cz });
      w.caught |= 1 << o.id; // a wire that stays up catches each player once
      const owner = state.players[w.owner] ?? o;
      if (applyHit(state, owner, o, false, nx, nz, cfg, cfg.knockback, o.hp)) return; // the round or match just ended
      if (snap) break;
    }
  }
}

// ---------------------------------------------------------------- Grenade Launcher

/**
 * Where a grenade fired now would land: straight out along the aim, as far as the player is
 * pointing (Command.aimDist), kept between grenadeMinRange and grenadeRange and inside the arena.
 * Cover doesn't matter: it flies over. Deterministic (dmath trig), so every peer agrees.
 */
export function grenadeTarget(state: Pick<GameState, 'arena'>, p: Pick<PlayerState, 'x' | 'z' | 'aim' | 'aimDist'>, cfg: Config = defaultConfig) {
  const o = shotOrigin(p.x, p.z, p.aim);
  const d = Math.max(cfg.grenadeMinRange, Math.min(cfg.grenadeRange, p.aimDist));
  const hx = state.arena.width / 2 - 0.3, hz = state.arena.depth / 2 - 0.3;
  const x = Math.max(-hx, Math.min(hx, o.x + dcos(p.aim) * d));
  const z = Math.max(-hz, Math.min(hz, o.z + dsin(p.aim) * d));
  return { ox: o.x, oz: o.z, x, z, dist: dhypot(x - o.x, z - o.z) };
}

/** Ticks a grenade lobbed `dist` meters stays in the air. */
export const grenadeFlightTicks = (dist: number, cfg: Config = defaultConfig) =>
  Math.max(1, secToTicks(cfg.grenadeFlightTime + cfg.grenadeFlightPerMeter * dist, cfg));

/**
 * The height of a grenade's arc `u` (0 at the muzzle, 1 landing) of the way along a lob of
 * `dist` meters. Render only (the sim never asks how high it is: it flies over all cover), but
 * shared so the aim preview and the shell in the air draw the same curve.
 */
export const grenadeArcHeight = (u: number, dist: number, muzzleY: number) =>
  muzzleY * (1 - u) + 4 * (2.2 + 0.32 * Math.min(dist, 13) + 0.1 * Math.max(0, dist - 13)) * u * (1 - u); // past 13 m it climbs slower, so a whole-map lob stays on screen

/**
 * Grenade Launcher: lob one grenade to where the player points. It goes up in a high arc over
 * any cover and blows up where it lands (tickGrenades). Hip fire and Aim both throw it; there is
 * no spread. After the last one the launcher is dropped.
 */
function fireGrenade(state: GameState, p: PlayerState, cfg: Config) {
  const t = grenadeTarget(state, p, cfg);
  const ticks = grenadeFlightTicks(t.dist, cfg);
  const g: Grenade = { id: state.nextPickupId++, owner: p.id, ox: t.ox, oz: t.oz, tx: t.x, tz: t.z, ticks, total: ticks };
  state.grenades.push(g);
  state.events.push({ type: 'grenade', grenade: g.id, player: p.id, fromX: t.ox, fromZ: t.oz, toX: t.x, toZ: t.z, ticks });
  p.boltTicks = p.boltTotalTicks = Math.max(1, secToTicks(cfg.grenadeBoltTime, cfg));
  p.adsTicks = 0;
  p.grenadeShots--;
  if (p.grenadeShots === 0) state.events.push({ type: 'gunDrop', player: p.id, x: p.x, z: p.z, aim: p.aim });
  state.stats.shots[p.id]++;
  if (state.blitz) shotEndsShield(p, cfg); // shooting ends your respawn protection
}

/**
 * Fly the grenades, and blow up the ones that land. A blast hits everyone (but the one who fired
 * it) whose body is inside grenadeRadius of where it landed, cover or not: it is small, and it
 * came down from above. Each takes one hit (a kill in Blitz), knocked straight away from it.
 */
function tickGrenades(state: GameState, cfg: Config) {
  for (const g of [...state.grenades]) {
    if (--g.ticks > 0) continue;
    state.grenades = state.grenades.filter((q) => q !== g);
    const hits: { o: PlayerState; d: number }[] = [];
    for (const o of state.players) {
      if (o.id === g.owner || o.hp <= 0 || allies(state, g.owner, o.id)) continue;
      const d = dhypot(o.x - g.tx, o.z - g.tz);
      if (d < cfg.grenadeRadius + attackRadius(o, hitRadius(o, cfg), cfg)) hits.push({ o, d });
    }
    state.events.push({ type: 'blast', grenade: g.id, player: g.owner, x: g.tx, z: g.tz, hits: hits.map((h) => h.o.id) });
    const owner = state.players[g.owner];
    // Practice Range: pop-up targets inside the blast go down too.
    let landed = false;
    state.sandbox?.targets?.forEach((tg, index) => {
      if (tg.down > 0) return;
      const x = targetX(tg, state.tick);
      if (dhypot(x - g.tx, tg.z - g.tz) >= cfg.grenadeRadius + TARGET_RADIUS) return;
      tg.down = secToTicks(TARGET_DOWN_TIME, cfg);
      state.events.push({ type: 'targetHit', player: g.owner, target: index, x, z: tg.z });
      landed = true;
    });
    if (landed && owner) state.stats.hits[g.owner]++;
    if (state.beast && beastLoose(state) && dhypot(state.beast.x - g.tx, state.beast.z - g.tz) < cfg.grenadeRadius + BEAST.body) staggerBeast(state, cfg, false, g.tx, g.tz, g.owner >= 0 ? 2 : 0); // its own acid doesn't hurt it
    if (state.horde) blastZombies(state, cfg, g.tx, g.tz, cfg.grenadeRadius, 2);
    if (!owner && g.owner >= 0) continue;
    for (const { o } of hits) {
      if (o.invulnTicks > 0 || dodging(o) || o.hp <= 0) continue;
      if (!landed && owner) { landed = true; state.stats.hits[g.owner]++; }
      if (owner) state.stats.longest[g.owner] = Math.max(state.stats.longest[g.owner], dhypot(o.x - g.ox, o.z - g.oz));
      // Thrown straight out from the blast (a dead-center hit goes along the grenade's flight).
      const ex = o.x - g.tx, ez = o.z - g.tz, ed = dhypot(ex, ez);
      const fx = g.tx - g.ox, fz = g.tz - g.oz, fd = dhypot(fx, fz) || 1;
      const nx = ed > 1e-3 ? ex / ed : fx / fd, nz = ed > 1e-3 ? ez / ed : fz / fd;
      // The Lab creature's acid (no owner) is the map's: an environment death.
      // Its acid kills in one hit whatever your HP (yusef 2026-12-02).
      if (applyHit(state, owner ?? o, o, false, nx, nz, cfg, cfg.grenadeKnockback, owner ? undefined : o.hp, owner ? undefined : 'acid')) return; // the round or match just ended
    }
  }
}

// ---------------------------------------------------------------- Rocket Launcher

/**
 * Where a rocket fired now would go off if nothing got in its way first: straight out along the
 * aim, up to rocketRange.
 * `hit` is how far it really gets: cover, a wall or the Experiment stop it sooner (players move, so
 * they aren't counted here; the flight checks them every tick). Shared with the aim marker.
 */
export function rocketTarget(state: Pick<GameState, 'arena' | 'beast' | 'horde'>, p: Pick<PlayerState, 'x' | 'z' | 'aim' | 'aimDist'>, cfg: Config = defaultConfig) {
  const o = shotOrigin(p.x, p.z, p.aim);
  const dx = dcos(p.aim), dz = dsin(p.aim);
  const dist = cfg.rocketRange; // straight on until it hits something (yusef 2026-12-05: no aimed spot, "just let the user take the shot")
  let hit = rayToWorld(state.arena, o.x, o.z, dx, dz, dist);
  if (state.beast) hit = Math.min(hit, rayToBeast(state as GameState, o.x, o.z, dx, dz));
  if (state.horde) hit = Math.min(hit, rayToZombies(state as GameState, o.x, o.z, dx, dz).t);
  return { ox: o.x, oz: o.z, dx, dz, dist, hit, x: o.x + dx * hit, z: o.z + dz * hit };
}

/** Rocket Launcher: one rocket leaves the shouldered tube along the aim (no spread). After the last one the tube is dropped. */
function fireRocket(state: GameState, p: PlayerState, cfg: Config) {
  const t = rocketTarget(state, p, cfg);
  const r: Rocket = { id: state.nextPickupId++, owner: p.id, ox: t.ox, oz: t.oz, x: t.ox, z: t.oz, dx: t.dx, dz: t.dz, left: t.dist };
  state.rockets.push(r);
  state.events.push({ type: 'rocket', rocket: r.id, player: p.id, fromX: t.ox, fromZ: t.oz, dirX: t.dx, dirZ: t.dz, dist: t.hit });
  p.boltTicks = p.boltTotalTicks = Math.max(1, secToTicks(cfg.rocketBoltTime, cfg));
  p.rocketShots--;
  // A short shove back off the shoulder (the backblast), and up out of the kneel unless Aim is still held.
  p.knockX = -t.dx * 0.35 / cfg.knockbackTime;
  p.knockZ = -t.dz * 0.35 / cfg.knockbackTime;
  p.knockTicks = secToTicks(cfg.knockbackTime, cfg);
  if (p.rocketShots === 0) {
    state.events.push({ type: 'gunDrop', player: p.id, x: p.x, z: p.z, aim: p.aim, rpg: true });
    if (p.stance === 'kneel' && !holdsRailGun(p)) p.stance = 'normal';
  }
  state.stats.shots[p.id]++;
  if (state.blitz) shotEndsShield(p, cfg); // shooting ends your respawn protection
}

/**
 * Fly the rockets: each tick one moves rocketSpeed / tickRate meters, and goes off at the first thing
 * on that stretch (cover, a wall, a player who isn't a teammate or mid-dodge, the Experiment, a
 * zombie) or at the spot it was aimed at. Returns true when a blast ended the round or match.
 */
function tickRockets(state: GameState, cfg: Config): boolean {
  const stepLen = cfg.rocketSpeed / cfg.tickRate;
  for (const r of [...state.rockets]) {
    const seg = Math.min(stepLen, r.left);
    let t = rayToWorld(state.arena, r.x, r.z, r.dx, r.dz, seg);
    let boom = t < seg || seg >= r.left;
    for (const o of state.players) {
      if (o.id === r.owner || o.hp <= 0 || allies(state, r.owner, o.id) || dodging(o)) continue;
      const d = rayToCircle(r.x, r.z, r.dx, r.dz, o.x, o.z, attackRadius(o, hitRadius(o, cfg) + 0.1, cfg)); // a Shield bubble stops it first
      if (d <= t) { t = d; boom = true; }
    }
    if (state.beast) { const d = rayToBeast(state, r.x, r.z, r.dx, r.dz); if (d <= t) { t = d; boom = true; } }
    if (state.horde) { const d = rayToZombies(state, r.x, r.z, r.dx, r.dz).t; if (d <= t) { t = d; boom = true; } }
    r.x += r.dx * t; r.z += r.dz * t; r.left -= t;
    if (!boom) continue;
    state.rockets = state.rockets.filter((q) => q !== r);
    if (rocketBlast(state, r, cfg)) return true;
  }
  return false;
}

/**
 * A rocket goes off at (r.x, r.z): everyone whose body is inside rocketRadius dies, whatever their
 * HP, cover or not (yusef: "killing everything around it"). Teammates are spared (no friendly fire)
 * and so is a roller in their i-frames; a Shield bubble or respawn protection still saves you, and you
 * are thrown clear. The shooter is never hurt by their own blast (yusef 2026-12-05: no power-up hurts its user).
 */
function rocketBlast(state: GameState, r: Rocket, cfg: Config): boolean {
  const R = cfg.rocketRadius;
  const owner = state.players[r.owner];
  const hits: PlayerState[] = [];
  for (const o of state.players) {
    if (o.hp <= 0 || dodging(o)) continue;
    if (o.id === r.owner || allies(state, r.owner, o.id)) continue;
    if (dhypot(o.x - r.x, o.z - r.z) < R + attackRadius(o, hitRadius(o, cfg), cfg)) hits.push(o);
  }
  state.events.push({ type: 'rocketBlast', rocket: r.id, player: r.owner, x: r.x, z: r.z, dirX: r.dx, dirZ: r.dz, hits: hits.map((o) => o.id) });
  // It blows apart every piece of cover it reaches (not walls or set pieces: sim/cover.ts), for the rest of the game.
  if (cfg.rocketBreaks >= 0.5) {
    const broken = coverInBlast(state, r.x, r.z, R);
    if (broken.length) {
      breakCover(state, broken);
      state.events.push({ type: 'coverBroken', boxes: broken, x: r.x, z: r.z });
      if (state.sandbox) state.coverBack = secToTicks(cfg.rocketCoverBack, cfg); // Practice: it comes back after a while
    }
  }
  let landed = false;
  state.sandbox?.targets?.forEach((tg, index) => {
    if (tg.down > 0) return;
    const x = targetX(tg, state.tick);
    if (dhypot(x - r.x, tg.z - r.z) >= R + TARGET_RADIUS) return;
    tg.down = secToTicks(TARGET_DOWN_TIME, cfg);
    state.events.push({ type: 'targetHit', player: r.owner, target: index, x, z: tg.z });
    landed = true;
  });
  if (state.beast && beastLoose(state) && dhypot(state.beast.x - r.x, state.beast.z - r.z) < R + BEAST.body) staggerBeast(state, cfg, false, r.x, r.z, 3);
  if (state.horde) blastZombies(state, cfg, r.x, r.z, R, 2);
  if (!owner) return false;
  // Past the kill ring: the blast throws enemies back (strongest at the ring, fading out), staggers
  // them and cancels Aim. Not teammates or the shooter, not a roller's i-frames. A map death soon
  // after (blown into a train, the laser, traffic) is the shooter's kill (rocketShoveCredit).
  const far = R + cfg.rocketShoveRange;
  for (const o of state.players) {
    if (o.hp <= 0 || o.id === r.owner || hits.includes(o) || allies(state, r.owner, o.id) || dodging(o)) continue;
    const ex = o.x - r.x, ez = o.z - r.z, ed = dhypot(ex, ez), edge = ed - hitRadius(o, cfg);
    if (edge >= far) continue;
    const u = Math.max(0, Math.min(1, (edge - R) / Math.max(0.01, cfg.rocketShoveRange)));
    const dist = cfg.rocketShove * (1 - (2 / 3) * u);
    const nx = ed > 1e-3 ? ex / ed : r.dx, nz = ed > 1e-3 ? ez / ed : r.dz;
    o.knockX = nx * dist / cfg.knockbackTime; o.knockZ = nz * dist / cfg.knockbackTime;
    o.knockTicks = secToTicks(cfg.knockbackTime, cfg);
    o.stunTicks = Math.max(o.stunTicks, secToTicks(cfg.rocketShoveStun, cfg));
    o.ads = false; o.adsTicks = 0; o.adsLock = true; o.railWindTicks = 0; o.rocketQueued = 0;
    if (o.stance === 'kneel' || o.stance === 'sprint') o.stance = 'normal';
    o.shovedBy = r.owner; o.shovedTicks = secToTicks(cfg.rocketShoveCredit, cfg);
    state.events.push({ type: 'shoved', player: o.id, by: r.owner, dirX: nx, dirZ: nz, dist });
  }
  for (const o of hits) {
    if (o.hp <= 0) continue;
    if (o.invulnTicks <= 0 && !landed) { landed = true; state.stats.hits[r.owner]++; }
    if (o.invulnTicks <= 0) state.stats.longest[r.owner] = Math.max(state.stats.longest[r.owner], dhypot(o.x - r.ox, o.z - r.oz));
    if (o.invulnTicks > 0 && o.shield <= 0) {
      // Respawn protection: no harm, but the blast still throws you.
      const ex = o.x - r.x, ez = o.z - r.z, ed = dhypot(ex, ez) || 1;
      o.knockX = ex / ed * cfg.rocketKnockback / cfg.knockbackTime; o.knockZ = ez / ed * cfg.rocketKnockback / cfg.knockbackTime;
      o.knockTicks = secToTicks(cfg.knockbackTime, cfg);
      continue;
    }
    const ex = o.x - r.x, ez = o.z - r.z, ed = dhypot(ex, ez);
    const nx = ed > 1e-3 ? ex / ed : r.dx, nz = ed > 1e-3 ? ez / ed : r.dz;
    if (applyHit(state, owner, o, false, nx, nz, cfg, cfg.rocketKnockback, o.hp)) return true;
  }
  if (landed) state.hitstop = Math.max(state.hitstop, cfg.killHitstopFrames);
  return false;
}

/** One player is struck by p's shot. Returns true when that ended the round or match. */
/** Practice dev tool ("Kill me"): this player dies on the spot, as a map death would (shield and damage toggles ignored). */
export function killPlayer(state: GameState, id: number, cfg: Config = defaultConfig) {
  const o = state.players[id];
  if (!o || o.hp <= 0) return;
  const sb = state.sandbox, keep = sb ? [sb.youTakeDamage, sb.targetsTakeDamage] as const : null;
  if (sb) sb.youTakeDamage = sb.targetsTakeDamage = true;
  o.shield = 0; o.invulnTicks = 0;
  applyHit(state, o, o, false, 0, 0, cfg, 0, o.hp);
  if (sb && keep) [sb.youTakeDamage, sb.targetsTakeDamage] = keep;
}

function applyHit(state: GameState, p: PlayerState, o: PlayerState, charged: boolean, dx: number, dz: number, cfg: Config, knockback = cfg.knockback,
  damage = charged ? cfg.chargedDamage : 1, cause?: string): boolean {
  // Blown into the map's hazard by a rocket a moment ago: that's the shooter's kill (not your own rocket, not the dev "Kill me").
  if (p.id === o.id && cause && cause !== 'rocket' && o.shovedTicks > 0 && state.players[o.shovedBy] && o.shovedBy !== o.id) p = state.players[o.shovedBy];
  // Shield: the bubble takes the hit instead (any hit, empowered shots and tripwires too) and
  // breaks. You keep your HP, aim and footing; the shot only nudges you.
  if (o.shield > 0) {
    o.shield--;
    const push = cfg.shieldKnockback;
    o.knockX = dx * push / cfg.knockbackTime;
    o.knockZ = dz * push / cfg.knockbackTime;
    o.knockTicks = secToTicks(cfg.knockbackTime, cfg);
    state.hitstop = cfg.hitstopFrames;
    state.events.push({ type: 'shieldBreak', player: o.id, by: p.id, dirX: dx, dirZ: dz });
    return false;
  }
  // Sandbox "no damage": the hit lands (knockback, stun, flash) but takes no HP and grants no invulnerability.
  const sb = state.sandbox;
  const harmless = !!sb && !(o.id === 0 ? sb.youTakeDamage : sb.targetsTakeDamage);
  if (!harmless) o.hp = Math.max(0, o.hp - damage);
  o.knockX = dx * knockback / cfg.knockbackTime;
  o.knockZ = dz * knockback / cfg.knockbackTime;
  o.knockTicks = secToTicks(cfg.knockbackTime, cfg);
  o.stunTicks = secToTicks(cfg.hitStunTime, cfg);
  o.invulnTicks = harmless ? 0 : secToTicks(cfg.invulnTime, cfg);
  // Getting shot breaks your aim.
  // Getting hit cancels focus and any charge (empowered shot included); focus needs a fresh press.
  o.ads = false; o.adsTicks = 0; o.adsLock = true; o.railWindTicks = 0; o.rocketQueued = 0;
  if (o.stance === 'kneel') o.stance = 'normal';
  state.hitstop = charged ? cfg.chargedHitstopFrames : cfg.hitstopFrames;
  state.events.push({ type: 'hit', player: o.id, by: p.id, damage, dirX: dx, dirZ: dz });

  if (o.hp > 0) return false;
  // A kill freezes the world longer than a plain hit (killHitstopFrames, 2026-12-05). It's sim state,
  // so every peer freezes on the same ticks and rollback replays it exactly. A map death keeps the short one.
  if (p.id !== o.id) state.hitstop = Math.max(state.hitstop, charged ? Math.max(cfg.chargedHitstopFrames, cfg.killHitstopFrames) : cfg.killHitstopFrames);
  // Dying drops every power-up you held; you come back with a full magazine.
  clearPowerups(o);
  o.ammo = cfg.magSize; o.reloading = 0;
  // Last one standing wins the round. In a duel that is the first kill.
  // Killed by the map (p is o): no kill, and in Blitz a point off (it can go negative).
  const self = p.id === o.id;
  if (!self) state.stats.kills[p.id]++;
  state.stats.deaths[o.id]++;
  countKill(state, p, o, cfg); // hot streak: o's ends, p's grows
  if (sb) { sb.respawnTicks[o.id] = secToTicks(SANDBOX_RESPAWN_TIME, cfg); return false; } // no rounds in the sandbox
  const standing = state.players.filter((q) => q.hp > 0);
  const bz = state.blitz;
  if (bz) {
    // Blitz: a kill is a point, and the player comes back after a moment. In overtime, the kill that breaks the tie wins.
    state.score[p.id] += self ? -1 : 1;
    bz.respawnTicks[o.id] = secToTicks(cfg.respawnTime, cfg);
    state.events.push({ type: 'eliminated', player: o.id, by: p.id, left: standing.length, ...(self && cause ? { cause } : {}) });
    const w = bz.overtime ? soleLeader(state) : null;
    if (w !== null) { endBlitz(state, w, cfg, false); return true; }
    return false;
  }
  state.events.push({ type: 'eliminated', player: o.id, by: p.id, left: standing.length, ...(self && cause ? { cause } : {}) });
  // Teams: the round goes on while two teams have someone standing.
  if (new Set(standing.map((q) => sideOf(state, q.id))).size > 1) return false;
  const winner = standing[0]?.id ?? p.id;
  for (const id of sideMembers(state, winner)) state.score[id]++; // a team's round counts for each of them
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
  return true;
}

/** Take away every power-up a player holds (on death). */
export function clearPowerups(p: PlayerState) {
  p.phaseCharges = 0; p.rollPhased = false; p.railshotShots = 0; p.grenadeShots = 0; p.ricochetShots = 0; p.tripwireShots = 0; p.shield = 0; p.fpsrailShots = 0; p.rocketShots = 0; p.rocketQueued = 0;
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

/**
 * The map vote's longest time, over as soon as everyone has voted. Between games it shares one
 * screen with the game's stats, 25 s in all (yusef 2026-12-06); the first map's vote is 10 s.
 */
export const VOTE_TIME = 25;
export const FIRST_VOTE_TIME = 10;
/** Seconds the vote's result is revealed (the roulette, then the pick lands) before its game starts. */
export const REVEAL_TIME = 2.6;
/** The sim's stand-in arena before the first map vote resolves (the plain practice yard, quick to build). */
const VOTE_BACKDROP = 'yard'; // never seen: the first vote covers the screen (yusef: don't load into the Firing Range first)

/** Blitz: open the vote on the next game's map. */
export function startVote(state: GameState, cfg: Config = defaultConfig): void {
  const sr = state.series;
  if (!sr || sr.done) return;
  state.phase = 'vote';
  state.phaseTicks = secToTicks(sr.game < 0 ? FIRST_VOTE_TIME : VOTE_TIME, cfg);
  sr.votes = state.players.map(() => -1);
  sr.pick = -1;
}

/** The players who vote on maps: everyone but the bots. */
export const voters = (state: GameState) => state.players.map((p) => p.id).filter((i) => !state.rules.bots?.includes(i));

/**
 * One tick of the map vote. A vote is Command.next = 2 + its MAP_IDS index (a later one changes it).
 * When everyone has voted, or time is up: the map with the most votes, a tie drawn at random among
 * the leaders, no votes at all a random map. Then the result is revealed, then its game starts.
 */
function tickVote(state: GameState, commands: (Command | null | undefined)[], cfg: Config) {
  const sr = state.series!;
  if (sr.pick < 0) {
    commands.forEach((c, i) => { if (c && c.next >= 2 && c.next - 2 < MAP_IDS.length && i < sr.votes.length) sr.votes[i] = c.next - 2; });
    const who = voters(state);
    if (who.some((i) => sr.votes[i] < 0) && --state.phaseTicks > 0) return;
    const tally = MAP_IDS.map((_, m) => who.filter((i) => sr.votes[i] === m).length);
    const best = Math.max(...tally);
    const leaders = best > 0 ? MAP_IDS.map((_, m) => m).filter((m) => tally[m] === best) : MAP_IDS.map((_, m) => m);
    sr.pick = leaders[Math.min(leaders.length - 1, Math.floor(nextRandom(state) * leaders.length))];
    state.phaseTicks = secToTicks(REVEAL_TIME, cfg);
    state.events.push({ type: 'mapPicked', map: sr.pick, spin: tally.filter((v) => v > 0).length !== 1 });
    return;
  }
  if (--state.phaseTicks <= 0) playVoted(state, cfg);
}

/** Start the next Blitz game on the voted map. */
function playVoted(state: GameState, cfg: Config) {
  const sr = state.series!;
  const map = MAP_IDS[sr.pick] ?? VOTE_BACKDROP;
  sr.maps.push(map);
  sr.game++;
  sr.pick = -1;
  sr.votes = state.players.map(() => -1);
  state.arena = defaultArena(state.players.length, map, teamList(state.rules));
  updateMovers(state.arena, state.tick);
  newGame(state, cfg);
}

/** Clear the scores and stats and start a game from its countdown. */
function newGame(state: GameState, cfg: Config) {
  for (const p of state.players) p.streak = 0; // every Blitz game starts cold
  state.score = state.players.map(() => 0);
  state.stats = emptyStats(state.players.length);
  state.round = 1;
  state.hitstop = 0;
  if (state.blitz) state.blitz = newBlitz(state.players.length, state.rules, cfg);
  state.slowmoTicks = 0;
  resetRound(state, cfg);
}

/** Start a fresh match keeping the same players (and dummy setting). */
export function restartMatch(state: GameState, cfg: Config = defaultConfig): void {
  if (state.series) {
    // A new Blitz: it opens on the first map vote again (the last map stays behind it).
    state.series = newSeries(state.players.length);
    newGame(state, cfg);
    startVote(state, cfg);
    return;
  }
  for (const p of state.players) p.streak = 0;
  state.score = state.players.map(() => 0);
  state.stats = emptyStats(state.players.length);
  state.round = 1;
  state.hitstop = 0;
  if (state.blitz) state.blitz = newBlitz(state.players.length, state.rules, cfg);
  if (state.pool) state.pool = newPool(state.players.length, cfg);
  state.slowmoTicks = 0;
  state.nextPickupId = 1;
  resetRound(state, cfg);
  if (state.eight) state.eight = newEight(state, cfg);
}

// ---------------------------------------------------------------- The Lab's creature

/**
 * After the Experiment's death freeze: everyone who is down comes back now (so the fight restarts with
 * everybody), everyone gets their power-up, then "The fight continues in" 3-2-1 SNIPE! (the countdown phase).
 */
function resumeAfterBoss(state: GameState, cfg: Config) {
  for (const p of state.players) {
    if (p.hp > 0) continue;
    if (state.blitz) blitzRespawn(state, p.id, cfg);
    else if (state.sandbox) respawn(state, p.id, cfg);
  }
  // Everyone gets their power-up now, as the countdown starts (yusef 2026-12-05: after the death animation).
  const b = state.beast!, hooks = beastHooks(state, cfg);
  for (const p of state.players) if (b.owed & (1 << p.id) && p.hp > 0) { b.owed &= ~(1 << p.id); hooks.reward(p); }
  state.phase = 'countdown';
  state.phaseTicks = secToTicks(cfg.countdownTime, cfg);
  state.events.push({ type: 'countdown', secondsLeft: Math.ceil(cfg.countdownTime) });
}

/** The creature, in its tank (the Lab's middle). */
function labBeast(state: GameState) {
  const tank = state.arena.boxes.find((b) => b.kind === 'tank');
  return newBeast(tank?.x ?? 0, tank?.z ?? 0);
}

function beastHooks(state: GameState, cfg: Config): BeastHooks {
  return {
    kill: (o, cause) => {
      const b = state.beast!;
      const ex = o.x - b.x, ez = o.z - b.z, ed = dhypot(ex, ez) || 1;
      return applyHit(state, o, o, false, ex / ed, ez / ed, cfg, cfg.grenadeKnockback, o.hp, cause ?? 'mutant');
    },
    spit: (ox, oz, tx, tz) => {
      const ticks = Math.round(grenadeFlightTicks(dhypot(tx - ox, tz - oz), cfg) * BEAST.spitSlow);
      state.grenades.push({ id: state.nextPickupId++, owner: -1, ox, oz, tx, tz, ticks, total: ticks });
    },
    hitRadius: (o) => hitRadius(o, cfg),
    settle: (o) => resolveCircle(state.arena, o, cfg.playerRadius),
    dodging: (o) => dodging(o),
    reward: (o) => {
      // Power-ups off for the match: no reward (as with the pads and zombie drops).
      if (!state.sandbox && (cfg.powerups < 0.5 || !powerupsOn(state.rules))) return;
      const kind = pickSpawnKind(nextRandom(state));
      const dropped = grant(o, kind, cfg);
      state.events.push({ type: 'pickup', player: o.id, kind, x: o.x, z: o.z });
      state.stats.pickups[o.id]++;
      if (dropped.includes('grenade')) state.events.push({ type: 'gunDrop', player: o.id, x: o.x, z: o.z, aim: o.aim });
      if (dropped.includes('rocket')) state.events.push({ type: 'gunDrop', player: o.id, x: o.x, z: o.z, aim: o.aim, rpg: true });
    },
  };
}

function hordeHooks(state: GameState, cfg: Config): HordeHooks {
  return {
    hurt: (o, dx, dz) => applyHit(state, o, o, false, dx, dz, cfg, ZOMBIE.swipeKnock, 1, 'zombie'),
    hitRadius: (o) => hitRadius(o, cfg),
    settle: (o) => resolveCircle(state.arena, o, cfg.playerRadius),
  };
}

/** A shot's line ran into the Mansion's zombies: a bullet hurts the first it meets, a Rail Gun beam every one on its line. */
function zombiesStruck(state: GameState, cfg: Config, ox: number, oz: number, path: ReturnType<typeof shotPath>, rail: boolean) {
  const legs = pathLegs(ox, oz, path);
  for (const [ax, az, bx, bz] of legs) {
    const l = dhypot(bx - ax, bz - az);
    if (l < 1e-6) continue;
    const dx = (bx - ax) / l, dz = (bz - az) / l;
    if (rail) {
      state.horde!.z.forEach((z, i) => { if (z.on && rayToCircle(ax, az, dx, dz, z.x, z.z, ZOMBIE.body) <= l + 0.05) hurtZombie(state, cfg, i, 3, ax, az); });
      continue;
    }
    const hit = rayToZombies(state, ax, az, dx, dz);
    if (hit.i >= 0 && hit.t <= l + 0.05) { hurtZombie(state, cfg, hit.i, 1, ax, az); return; }
  }
}

/** A shot's line ran into the creature (either leg of a ricochet; a Rail Gun beam goes through it). */
function beastStruck(state: GameState, cfg: Config, ox: number, oz: number, path: ReturnType<typeof shotPath>, rail: boolean) {
  const legs = pathLegs(ox, oz, path);
  for (const [ax, az, bx, bz] of legs) {
    const l = dhypot(bx - ax, bz - az);
    if (l < 1e-6) continue;
    if (rayToBeast(state, ax, az, (bx - ax) / l, (bz - az) / l) <= l + 0.05) { staggerBeast(state, cfg, rail, ax, az); return; }
  }
}
