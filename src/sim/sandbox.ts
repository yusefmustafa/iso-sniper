import { config as defaultConfig, type Config } from '../config';
import { defaultArena, MAPS, resolveCircle } from './arena';
import { datan2 } from './dmath';
import { restoreCover } from './cover';
import { practicePickups } from './powerups';
import { rangeTargets } from './rangeTargets';
import { newPlayer } from './sim';
import { MAX_PLAYERS, emptyStats, type GameState } from './types';

/**
 * The practice sandbox: you (slot 0) plus up to three targets, dummies or bots,
 * added and removed on the fly. There are no rounds: a knocked-out player comes
 * back after a moment where they were placed. Each player's spawn in
 * `arena.spawns` is that placement, so the spawn pads mark it.
 *
 * Offline only. Online matches never set `state.sandbox`.
 */

const YOU = { x: -14, z: 0, aim: 0 };
const FIRST_DUMMY = { x: 0, z: 0 }; // the Arena's open middle

export function createSandbox(seed: number, cfg: Config = defaultConfig, testPads = true, mapId = 'yard'): GameState {
  const arena = defaultArena(2, MAPS[mapId] && mapId !== 'table' ? mapId : 'yard');
  const map = MAPS[arena.map!];
  const you = map.practice ?? YOU;
  arena.spawns = [{ x: you.x, z: you.z, aim: 0 }];
  const state: GameState = {
    tick: 0, seed, phase: 'playing', phaseTicks: 0, round: 1, score: [0], hitstop: 0, slowmoTicks: 0,
    players: [], stats: emptyStats(1), arena, events: [], rules: { mode: 'hp', hp: cfg.maxHp, minutes: 1 },
    sandbox: { youTakeDamage: true, targetsTakeDamage: true, respawnTicks: [0], testPads, ...(arena.map === 'yard' ? { targets: rangeTargets(cfg.tickRate) } : {}) },
    pickups: practicePickups(testPads, arena, you), pickupClock: 0, padNext: -1, padLast: -1, padWait: 0, padClocks: [], padWaits: [], nextPickupId: 100, wires: [], rails: [], grenades: [], rockets: [], waiting: 0,
  };
  state.players.push(newPlayer(0, state, false, cfg));
  // The first dummy stands in the middle of the Arena (8 m ahead of you on a themed map), slid out of any cover.
  addPlayer(state, map.practice ? { x: you.x + (map.dummyAhead ?? 8), z: you.z } : FIRST_DUMMY, true, cfg);
  return state;
}

/** Practice stays at you plus three (the room holds six since 2026-12-02; Practice wasn't asked to grow). */
export const PRACTICE_MAX = Math.min(4, MAX_PLAYERS);

/** Add a dummy or a bot standing at `at`, facing you. Returns its slot, or null when the arena is full. */
export function addPlayer(state: GameState, at: { x: number; z: number }, dummy: boolean, cfg: Config = defaultConfig): number | null {
  const id = state.players.length;
  if (id >= PRACTICE_MAX || !state.sandbox) return null;
  const spot = { x: at.x, z: at.z };
  resolveCircle(state.arena, spot, cfg.playerRadius); // never inside a box or past the walls
  const you = state.players[0];
  const aim = you ? datan2(you.z - spot.z, you.x - spot.x) : Math.PI;
  state.arena.spawns = [...state.arena.spawns, { ...spot, aim }];
  state.players.push(newPlayer(id, state, dummy, cfg));
  state.score.push(0);
  for (const k of ['shots', 'hits', 'charged', 'longest', 'kills', 'deaths', 'pickups'] as const) state.stats[k].push(0);
  state.sandbox.respawnTicks.push(0);
  return id;
}

/** Remove a target. Later slots move down one so slot numbers stay 0..n-1. You (slot 0) can't be removed. */
export function removePlayer(state: GameState, id: number): boolean {
  if (id <= 0 || id >= state.players.length || !state.sandbox) return false;
  state.players.splice(id, 1);
  state.players.forEach((p, i) => (p.id = i));
  state.arena.spawns = state.arena.spawns.filter((_, i) => i !== id);
  state.score.splice(id, 1);
  for (const k of ['shots', 'hits', 'charged', 'longest', 'kills', 'deaths', 'pickups'] as const) state.stats[k].splice(id, 1);
  state.sandbox.respawnTicks.splice(id, 1);
  // Their wires go with them; later owners move down a slot like the players did.
  state.wires = state.wires.filter((w) => w.owner !== id);
  for (const w of state.wires) { if (w.owner > id) w.owner--; w.caught = 0; }
  state.rails = state.rails.filter((w) => w.owner !== id);
  for (const w of state.rails) { if (w.owner > id) w.owner--; w.caught = 0; }
  return true;
}

/** Everyone back to full health at their spawn, and fresh stats. */
export function resetSandbox(state: GameState, cfg: Config = defaultConfig) {
  state.players = state.players.map((p) => newPlayer(p.id, state, p.dummy, cfg));
  state.stats = emptyStats(state.players.length);
  state.hitstop = 0;
  state.pickups = practicePickups(state.sandbox?.testPads ?? true, state.arena, state.arena.spawns[0]);
  state.wires = [];
  state.rails = [];
  restoreCover(state);
  if (state.sandbox) state.sandbox.respawnTicks = state.players.map(() => 0);
  for (const t of state.sandbox?.targets ?? []) t.down = 0;
}
