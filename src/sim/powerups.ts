import type { Config } from '../config';
import { dcos, dsin } from './dmath';
import { nextRandom } from './rng';
import { liveHoles, onFloor } from './arena';
import { riftLine, riftSide } from './tornado';
import { POWERUP_CATEGORY, POWERUP_FIELD, POWERUP_KINDS, powerupsOn, type Arena, type Box, type GameState, type Pickup, type PlayerState, type PowerupKind } from './types';

/**
 * Power-ups: bubbles on the floor that you run into to take.
 *
 *   Phase    your next phaseCharges (3) rolls are blinks: most of phaseDistance instantly, then a
 *            short skid. It can cross cover when there is room on the far side.
 *   Rail Gun  Aim kneels and charges (kneelChargeTime, no shot until then); the next railshotShots
 *            charged shots are huge beams: through every player and all cover
 *            (not the arena's outer walls), lethal, and the line burns for railTrailTime after.
 *   Grenade Launcher  the next grenadeShots shots are grenades lobbed in a high arc (over cover) to
 *            where you point; each blows up where it lands, hitting anyone inside grenadeRadius.
 *            A marker on the floor shows where it will land, to you while aiming it and to
 *            everyone once it is in the air.
 *   Launcher rocketShots rockets, like the Rail Gun: hip fire shoots normal bullets; holding Aim kneels and
 *            shoulders the tube (rocketShoulderTime), and a shot from there sends a fast rocket straight
 *            along the aim. It goes off on the first thing it meets (or at rocketRange), killing every
 *            enemy inside rocketRadius. Never its shooter.
 *   Ricochet the next ricochetShots rifle shots bounce once off the first wall they hit, like a
 *            ball off a cushion (angle in = angle out), and fly on.
 *   Tripwire the next AIMED rifle shot strings a deadly wire (hip fire stays a plain bullet): it anchors where the shot lands, then
 *            grows back along the shot's line, past the shooter, to the wall behind them.
 *   Shield   a bubble around you that takes the next hit for you, then breaks.
 *
 * Each kind has a category (bullet: Rail Gun, Grenade Launcher, Ricochet, Tripwire; dash: Phase; shield:
 * Shield). You hold one per category: a new pickup replaces the old one in its category, and
 * power-ups from different categories work together.
 *
 * Online matches spawn them on each map's two fixed pads (padSpots, since 2026-12-05): a 3 s countdown
 * ring on the pad first, so everyone knows when and where the next one comes. F2 'Power-up pads' Off
 * goes back to random clear spots from the match seed (deterministic, so every peer agrees). The practice sandbox has a fixed row of pads that refill instead.
 */

const secToTicks = (s: number, cfg: Config) => Math.round(s * cfg.tickRate);

/** True when a circle of radius r at (x, z) is inside the arena and touches no cover. */
export function clearSpot(arena: Arena, x: number, z: number, r: number): boolean {
  if (!onFloor(arena, x, z, r)) return false;
  const holes = liveHoles(arena); // a raft's deck is floor
  return clearOf(arena.boxes, x, z, r) && (!holes || clearOf(holes, x, z, r));
}

function clearOf(boxes: Box[], x: number, z: number, r: number): boolean {
  for (const b of boxes) {
    const cx = Math.max(b.x - b.w / 2, Math.min(x, b.x + b.w / 2));
    const cz = Math.max(b.z - b.d / 2, Math.min(z, b.z + b.d / 2));
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz < r * r) return false;
  }
  return true;
}

/**
 * Where a Phase blink from (x, z) along the unit direction (dx, dz) lands: the farthest clear
 * spot along the line, up to `dist`. Cover in between doesn't matter (you blink over it, like a
 * flash); if the far side has no room, you land short of the wall instead.
 */
export function phaseTarget(arena: Arena, x: number, z: number, dx: number, dz: number, dist: number, r: number) {
  const steps = Math.max(1, Math.ceil(dist / 0.1));
  // The Old West tornado's chasm: a blink never takes you across it (yusef: "there is no way to cross over").
  const rift = arena.rift ? riftLine(arena) : null;
  const side = rift ? riftSide(rift, x, z) : 0;
  for (let i = steps; i > 0; i--) {
    const d = (dist * i) / steps;
    const tx = x + dx * d, tz = z + dz * d;
    if (rift && riftSide(rift, tx, tz) !== side) continue;
    if (clearSpot(arena, tx, tz, r)) return { x: tx, z: tz };
  }
  return { x, z };
}

/**
 * The practice power-up section: a row of pads one per kind, just past where you start (-14, 0)
 * toward the top of the screen, laid out left to right as the camera sees it.
 */
export const PRACTICE_PADS: { kind: PowerupKind; x: number; z: number }[] = [
  { kind: 'railshot', x: -16.8, z: -2.8 },
  { kind: 'grenade', x: -15, z: -4.6 },
  { kind: 'rocket', x: -13.2, z: -6.4 },
  { kind: 'ricochet', x: -11.4, z: -8.2 },
  { kind: 'tripwire', x: -9.6, z: -10 },
  { kind: 'shield', x: -7.8, z: -11.8 },
  { kind: 'fpsrail', x: -6, z: -13.6 }, // a practice-only test: never spawns in matches
];

/** Kinds that are internal tests: only dev builds give them a practice pad. */
export const TEST_KINDS: readonly PowerupKind[] = ['fpsrail'];

/** Where practice starts you on the Arena; PRACTICE_PADS are laid out from here on themed maps. */
export const PRACTICE_HOME = { x: -14, z: 0 };

/**
 * On the Arena the pads sit on the far side, past the dummy in the middle (yusef, 2026-12-01):
 * the same row, left to right on screen, centered on (13, 0).
 */
const ARENA_PADS_AT = { x: 13, z: 0 };
const ARENA_PAD_STEP = 1.5;

/**
 * The practice pads for a player starting at `you`: on the Arena, a row on the far side; on a
 * themed map, the row moved along with you. On a
 * themed map, a pad that would land in cover slides to the nearest clear spot.
 */
export function practicePads(arena: Arena | undefined, you = PRACTICE_HOME) {
  if (!arena || arena.map === 'yard') {
    const mid = (PRACTICE_PADS.length - 1) / 2;
    return PRACTICE_PADS.map((p, i) => ({ kind: p.kind, x: ARENA_PADS_AT.x + (i - mid) * ARENA_PAD_STEP, z: ARENA_PADS_AT.z - (i - mid) * ARENA_PAD_STEP }));
  }
  const ox = you.x - PRACTICE_HOME.x, oz = you.z - PRACTICE_HOME.z;
  return PRACTICE_PADS.map((p) => {
    let x = p.x + ox, z = p.z + oz;
    if (arena && !clearSpot(arena, x, z, 0.8)) {
      search: for (let ring = 1; ring <= 24; ring++) {
        for (let k = 0; k < 8 * ring; k++) {
          const a = (k / (8 * ring)) * Math.PI * 2;
          const tx = Math.round((x + dcos(a) * ring * 0.4) * 20) / 20, tz = Math.round((z + dsin(a) * ring * 0.4) * 20) / 20;
          if (clearSpot(arena, tx, tz, 0.8)) { x = tx; z = tz; break search; }
        }
      }
    }
    return { kind: p.kind, x, z };
  });
}

export function practicePickups(testPads = true, arena?: Arena, you?: { x: number; z: number }): Pickup[] {
  return practicePads(arena, you).filter((p) => testPads || !TEST_KINDS.includes(p.kind)).map((p, i) => ({ id: i + 1, kind: p.kind, x: p.x, z: p.z, life: 0, pad: true, cooldown: 0 }));
}

/** Pickup state for the start of a match or HP round. */
export function resetPickups(state: GameState, cfg: Config) {
  state.wires = [];
  state.rails = [];
  state.grenades = [];
  state.rockets = [];
  state.strikes = [];
  if (state.sandbox) {
    for (const k of state.pickups) k.cooldown = 0;
    return;
  }
  state.pickups = [];
  state.pickupClock = secToTicks(cfg.pickupFirstDelay, cfg);
  state.padNext = -1;
  state.padLast = -1;
  state.padWait = 0;
  state.padClocks = [];
  state.padWaits = [];
}

/**
 * Where the power-up pads are right now (yusef 2026-12-05): the map's two fixed pads, or on Venice
 * the two ends of the ferry's deck, riding with it. Undefined when this map has none, or the F2
 * 'Power-up pads' rule is off (then spawns go to random spots as before).
 */
export function padSpots(arena: Arena, cfg: Config): { x: number; z: number }[] | undefined {
  if (cfg.powerPads < 0.5 || arena.powerDrops) return undefined;
  const raft = arena.powerRaft ? arena.rafts?.[0] : undefined;
  if (raft) return [-1, 1].map((s) => ({ x: raft.x + s * (raft.w / 2 - 1), z: raft.z })); // each end of the deck
  return arena.powerPads?.length ? arena.powerPads : undefined;
}

/** A pad is taken while a power-up sits on it. */
const PAD_HELD = 0.6 * 0.6;
const padFree = (state: GameState, pad: { x: number; z: number }) => !state.pickups.some((k) => (k.x - pad.x) ** 2 + (k.z - pad.z) ** 2 < PAD_HELD);

/**
 * Pads: the spawn clock only runs while a pad has room. When it starts, the next pad is picked
 * (state.padNext, its wait in state.padWait), and at zero the power-up appears there.
 * A power-up on a pad never pops on its own: it waits for someone to take it.
 */
/**
 * Seconds between pad power-ups (the clock only runs while no power-up waits on a pad, so it starts
 * the moment the last one is taken). Bigger lobbies restock faster so each player still sees about
 * one or two a game (yusef 2026-12-06 'balance it'; bot games, 1:15 Blitz: 2p ~4 a game, 4p ~5, 6p ~5).
 */
export function padInterval(players: number, cfg: Config): number {
  const scale = cfg.padCrowd < 0.5 || players <= 2 ? 1 : players <= 4 ? 0.8 : 0.65;
  return cfg.pickupInterval * scale;
}

/** Seconds a pad takes to refill after its power-up is taken, with its own timer (Config.padTimers 1). */
export function padRestock(players: number, cfg: Config): number {
  return cfg.padRestock * (padInterval(players, cfg) / Math.max(0.001, cfg.pickupInterval));
}

/**
 * Each pad on its own timer (yusef 2026-12-13: "power ups should always be on a timer"). A pad's meter
 * starts the moment its power-up is taken and fills on that same pad; when it runs out the power-up
 * appears there. So a pad is always either holding a power-up or counting down. At the start of a
 * game the first pad fills after pickupFirstDelay and the other half a restock later, so they don't
 * pop together.
 */
function tickPadTimers(state: GameState, cfg: Config, pads: { x: number; z: number }[]) {
  const restock = Math.max(1, secToTicks(padRestock(state.players.length, cfg), cfg));
  if (state.padClocks?.length !== pads.length || state.padWaits?.length !== pads.length) {
    const first = Math.max(1, secToTicks(cfg.pickupFirstDelay, cfg));
    const lead = ((state.seed >>> 0) + state.round) % pads.length; // no RNG draw
    state.padClocks = pads.map((_, i) => first + Math.round((((i - lead + pads.length) % pads.length) * restock) / pads.length));
    state.padWaits = [...state.padClocks];
  }
  const clocks = state.padClocks!, waits = state.padWaits!;
  const q = (v: number) => Math.round(v * 20) / 20 || 0;
  pads.forEach((pad, i) => {
    if (!padFree(state, pad)) { clocks[i] = 0; return; } // holding one: no meter
    if (clocks[i] <= 0) clocks[i] = waits[i] = restock; // just taken: the meter starts now, on this pad
    if (--clocks[i] > 0) return;
    state.pickups.push({ id: state.nextPickupId++, kind: pickSpawnKind(nextRandom(state)), x: q(pad.x), z: q(pad.z), life: 0, pad: false, cooldown: 0 });
  });
}

function tickPads(state: GameState, cfg: Config, pads: { x: number; z: number }[]) {
  if (cfg.padTimers >= 0.5) return tickPadTimers(state, cfg, pads);
  const free = pads.map((_, i) => i).filter((i) => padFree(state, pads[i]));
  // One out at a time by default (yusef 2026-12-05: with two out, one player could grab both).
  const room = state.pickups.filter((k) => !k.pad).length < Math.min(pads.length, Math.max(1, cfg.pickupMax), Math.max(1, cfg.padMax));
  if (state.padNext >= 0 && (!room || !free.includes(state.padNext))) state.padNext = -1; // (can't happen: only spawns fill a pad)
  if (!room || !free.length) return; // every pad is full: the clock waits
  // The next pad is picked as soon as its wait starts (yusef 2026-12-05: a grey circle fills over the
  // whole wait, then becomes the power-up), and padWait keeps how long that wait is, for the fill.
  if (state.padNext < 0) {
    state.padWait = Math.max(1, state.pickupClock);
    // Pads take turns: the next one goes to a pad other than the last one's, so neither side owns them.
    const pick = free.filter((i) => i !== state.padLast);
    const from = pick.length ? pick : free;
    state.padNext = from[((state.seed >>> 0) + state.round) % from.length]; // no RNG draw: the first pick comes from the seed
  }
  if (--state.pickupClock > 0) return;
  state.pickupClock = Math.max(1, secToTicks(padInterval(state.players.length, cfg), cfg));
  const at = state.padNext >= 0 ? state.padNext : free[0];
  const pad = pads[at];
  state.padNext = -1;
  state.padLast = at;
  const q = (v: number) => Math.round(v * 20) / 20 || 0;
  state.pickups.push({ id: state.nextPickupId++, kind: pickSpawnKind(nextRandom(state)), x: q(pad.x), z: q(pad.z), life: 0, pad: false, cooldown: 0 });
}

/** Uses a fresh pickup of this kind gives. */
export function usesFor(kind: PowerupKind, cfg: Config): number {
  const n = { phase: cfg.phaseCharges, railshot: cfg.railshotShots, grenade: cfg.grenadeShots, ricochet: cfg.ricochetShots, tripwire: cfg.tripwireShots, shield: cfg.shieldHits, fpsrail: cfg.railshotShots, rocket: cfg.rocketShots }[kind];
  return Math.max(1, Math.round(n));
}

/**
 * Give a player a power-up. Taking one you already have refills it. Anything else held in the
 * same category is dropped. Returns the kinds that were dropped.
 */
export function grant(p: PlayerState, kind: PowerupKind, cfg: Config): PowerupKind[] {
  const dropped: PowerupKind[] = [];
  for (const k of POWERUP_KINDS) {
    if (k === kind || POWERUP_CATEGORY[k] !== POWERUP_CATEGORY[kind] || p[POWERUP_FIELD[k]] <= 0) continue;
    p[POWERUP_FIELD[k]] = 0;
    dropped.push(k);
  }
  p[POWERUP_FIELD[kind]] = usesFor(kind, cfg);
  return dropped;
}

/**
 * Whether a player this far (dx, dz) from a power-up is touching it. yusef 2026-12-07: "the player
 * should still have to run into the physical sphere", not overlap it on screen. The power-up is a
 * sphere the size of its badge (Config.pickupReach, 0.75 m) floating at badge height (1.05 m); the
 * body is an upright capsule (Config.playerRadius) from the floor to head height, which spans that
 * height, so they touch when the flat distance is under body + sphere radius (1.15 m).
 * Config.pickupScreen: 1 sphere (default), 2 the screen-overlap oval tried first, 0 the old 0.95 m.
 */
export function touchesPickup(dx: number, dz: number, cfg: Config): boolean {
  if (cfg.pickupScreen > 1.5) {
    const across = (dx - dz) * Math.SQRT1_2, along = (dx + dz) * Math.SQRT1_2;
    const a = cfg.playerRadius + cfg.pickupReach, b = cfg.pickupDepth;
    return (across * across) / (a * a) + (along * along) / (b * b) <= 1;
  }
  const r = cfg.playerRadius + (cfg.pickupScreen > 0.5 ? cfg.pickupReach : cfg.pickupRadius);
  return dx * dx + dz * dz <= r * r;
}

/** One tick of power-ups during play: timers, random spawns, and players running into bubbles. */
export function tickPickups(state: GameState, cfg: Config) {
  if (state.sandbox) {
    for (const k of state.pickups) if (k.cooldown > 0) k.cooldown--;
    state.pickups = state.pickups.filter((k) => k.pad || k.life <= 0 || --k.life > 0); // zombie drops
  } else if (cfg.powerups >= 0.5 && powerupsOn(state.rules)) {
    // Untaken bubbles pop after a while, so the map keeps changing (not on a pad: life 0).
    state.pickups = state.pickups.filter((k) => k.life <= 0 || --k.life > 0);
    const pads = padSpots(state.arena, cfg);
    // The Haunted Manor has no spawns: its power-ups drop from zombies (dropPickup).
    if (pads) tickPads(state, cfg, pads);
    else if (--state.pickupClock <= 0 && !state.arena.powerDrops) {
      state.pickupClock = Math.max(1, secToTicks(cfg.pickupInterval, cfg));
      if (state.pickups.length < cfg.pickupMax) spawnRandom(state, cfg);
    }
  }

  // Players run into them. Dummies stand still, so they never take one.
  for (const k of state.pickups) {
    if (k.cooldown > 0) continue;
    for (const p of state.players) {
      if (p.hp <= 0 || p.dummy) continue;
      if (!touchesPickup(p.x - k.x, p.z - k.z, cfg)) continue;
      const dropped = grant(p, k.kind, cfg);
      state.events.push({ type: 'pickup', player: p.id, kind: k.kind, x: k.x, z: k.z });
      state.stats.pickups[p.id]++;
      // Swapping the launcher for another gun power-up drops the launcher on the floor.
      if (dropped.includes('grenade')) state.events.push({ type: 'gunDrop', player: p.id, x: p.x, z: p.z, aim: p.aim });
      if (dropped.includes('rocket')) state.events.push({ type: 'gunDrop', player: p.id, x: p.x, z: p.z, aim: p.aim, rpg: true });
      if (k.pad) k.cooldown = Math.max(1, secToTicks(cfg.pickupPadRespawn, cfg));
      else k.life = -1; // taken: removed below
      break;
    }
  }
  state.pickups = state.pickups.filter((k) => k.pad || k.life >= 0);
}

/**
 * The kinds that spawn in online matches. (FMJ was left out; the Rail Gun that replaced it spawns, 2026-11-29.)
 * The FPS Railgun is a practice-only test (2026-11-30): it only has a practice pad.
 */
// Phase is no longer a pickup (yusef, 2026-12-02): a hot streak's tier 2 gives a Phase dash instead.
export const MATCH_SPAWN_KINDS: readonly PowerupKind[] = POWERUP_KINDS.filter((k) => k !== 'fpsrail' && k !== 'phase');

/**
 * How often each kind spawns, relative to the others (yusef, 2026-12-02): every power-up equally
 * often, except the Shield, which shows up half as often.
 */
// The Rocket Launcher (2026-12-05) is the strongest pickup, so it comes a little less often.
export const SPAWN_WEIGHTS: Partial<Record<PowerupKind, number>> = { shield: 0.5, rocket: 0.75 };
const spawnWeight = (k: PowerupKind) => SPAWN_WEIGHTS[k] ?? 1;

/** The kind a match spawn is, from one random number in [0, 1). */
export function pickSpawnKind(r: number): PowerupKind {
  const total = MATCH_SPAWN_KINDS.reduce((sum, k) => sum + spawnWeight(k), 0);
  let x = r * total;
  for (const k of MATCH_SPAWN_KINDS) {
    x -= spawnWeight(k);
    if (x < 0) return k;
  }
  return MATCH_SPAWN_KINDS[MATCH_SPAWN_KINDS.length - 1];
}

/**
 * A power-up dropped where a zombie fell (the Haunted Manor). Returns false when none can drop:
 * power-ups are off for the match, or the floor already has the most it can hold.
 */
export function dropPickup(state: GameState, cfg: Config, x: number, z: number): boolean {
  if (!state.sandbox && (cfg.powerups < 0.5 || !powerupsOn(state.rules))) return false;
  if (state.pickups.filter((k) => !k.pad).length >= cfg.pickupMax) return false;
  const q = (v: number) => Math.round(v * 20) / 20 || 0;
  state.pickups.push({ id: state.nextPickupId++, kind: pickSpawnKind(nextRandom(state)), x: q(x), z: q(z), life: Math.max(1, secToTicks(cfg.pickupLifetime, cfg)), pad: false, cooldown: 0 });
  return true;
}

/**
 * A new bubble at a random open spot: clear of cover, a few meters from every living player
 * and from the other bubbles. Uses the match RNG, so every peer picks the same spot.
 */
function spawnRandom(state: GameState, cfg: Config) {
  const kind = pickSpawnKind(nextRandom(state));
  const a = state.arena;
  const spots = a.powerSpots;
  for (let tries = 0; tries < 16; tries++) {
    // The map's favored spot first (the Highrise crane tip), whenever it is free; then the map's
    // power-up spots; otherwise anywhere open.
    const raft = tries === 0 && a.powerRaft ? a.rafts?.[0] : undefined;
    const raftSpot = raft && { x: raft.x + (nextRandom(state) < 0.5 ? -1 : 1) * (raft.w / 2 - 1), z: raft.z }; // one end of the deck
    const spot = raftSpot ? raftSpot : tries === 0 && a.powerFirst ? a.powerFirst : spots?.length ? spots[Math.min(spots.length - 1, Math.floor(nextRandom(state) * spots.length))] : null;
    const x = spot ? spot.x : (nextRandom(state) * 2 - 1) * (a.width / 2 - 2);
    const z = spot ? spot.z : (nextRandom(state) * 2 - 1) * (a.depth / 2 - 2);
    if (!clearSpot(a, x, z, 1)) continue;
    if (state.players.some((p) => p.hp > 0 && (p.x - x) ** 2 + (p.z - z) ** 2 < 25)) continue;
    if (state.pickups.some((k) => (k.x - x) ** 2 + (k.z - z) ** 2 < 16)) continue;
    // Snap to a 5 cm grid so the position is a short, exact number on every machine.
    const q = (v: number) => Math.round(v * 20) / 20 || 0; // `|| 0` turns -0 into 0
    state.pickups.push({ id: state.nextPickupId++, kind, x: q(x), z: q(z), life: Math.max(1, secToTicks(cfg.pickupLifetime, cfg)), pad: false, cooldown: 0 });
    return;
  }
}
