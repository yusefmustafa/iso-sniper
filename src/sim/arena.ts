import { datan2, dcos, dhypot, dsin } from './dmath';
import { THEMED_MAPS } from './maps';
import { MAP_IDS, PRACTICE_MAP, type Arena, type Box, type MoverDef } from './types';

/**
 * A map: its size, cover, where players start and where Blitz respawns them.
 * Every map lives in MAPS. The themed ones (Barn, Highway, ...) are in sim/maps.ts.
 */
export interface MapDef {
  id: string;
  name: string;
  width: number; // along X
  depth: number; // along Z
  boxes: Box[];
  /** Match starts: a duel uses `duel`; three or four players use the first n of `corners`. */
  duel: { x: number; z: number; aim: number }[];
  corners: { x: number; z: number }[];
  /** Blitz respawn points: open ground, spread over the whole map, symmetric so no side is favored. */
  respawns: { x: number; z: number }[];
  /** Pool Brawl tables: pockets along the rails. */
  pockets?: { x: number; z: number; r: number }[];
  /** Open air players can't walk into but shots fly over (see Arena.holes). */
  holes?: Box[];
  /** Moving cover (see MoverDef). */
  movers?: MoverDef[];
  /** Brush that hides players (see Arena.brush). */
  brush?: Box[];
  /** Where power-ups appear (random clear spots when missing). Symmetric, like the respawns. */
  powerSpots?: { x: number; z: number }[];
  /** Floor outside the arena's rectangle (the Highrise crane's jib), joined to it. See Arena.decks. */
  decks?: Box[];
  /** A spot a new power-up goes to whenever it is free (the Highrise crane tip); otherwise powerSpots. */
  powerFirst?: { x: number; z: number };
  /** Power-ups never spawn on their own here: they only drop from killed zombies (the Haunted Manor). */
  powerDrops?: boolean;
  /** Practice: where you stand. The power-up pads run in a row from here (see practicePads). */
  practice?: { x: number; z: number };
  /** Practice: how far ahead of you the first dummy stands (default 8 m), for a map whose movers drive past 8 m. */
  dummyAhead?: number;
  /** How the two halves match up: turned 180 degrees (default), or mirrored across x = 0 or z = 0. */
  symmetry?: 'rot' | 'mirrorX' | 'mirrorZ';
  /** With BIG_FROM or more players the whole map grows by this much each way (default BIG_SCALE). */
  big?: number;
}

/**
 * Bigger lobbies get bigger maps (yusef, 2026-12-01): up to four players a map plays at its own
 * size; with five or six it grows by its `big` scale, cover and all, so each player keeps about the
 * floor space they have in a four-player game. The 2026-12-01 stress test (six bots) found ~1.25x
 * each way brought lives, spawn deaths and engagement range back to four-player levels.
 */
export const BIG_FROM = 5;
export const BIG_SCALE = 1.25;
const bigMaps = new Map<string, MapDef>();
export function mapForPlayers(map: MapDef, players: number): MapDef {
  const s = map.big ?? BIG_SCALE;
  if (players < BIG_FROM || s === 1) return map;
  let m = bigMaps.get(map.id);
  if (m) return m;
  const q = (v: number) => Math.round(v * s * 100) / 100 || 0;
  const pt = <T extends { x: number; z: number }>(p: T): T => ({ ...p, x: q(p.x), z: q(p.z) });
  const box = <T extends { x: number; z: number; w: number; d: number }>(b: T): T => ({ ...pt(b), w: q(b.w), d: q(b.d) });
  m = {
    ...map, width: q(map.width), depth: q(map.depth), boxes: map.boxes.map(box), duel: map.duel.map(pt), corners: map.corners.map(pt),
    respawns: map.respawns.map(pt),
    ...(map.holes ? { holes: map.holes.map(box) } : {}),
    ...(map.brush ? { brush: map.brush.map(box) } : {}),
    ...(map.powerSpots ? { powerSpots: map.powerSpots.map(pt) } : {}),
    ...(map.powerFirst ? { powerFirst: pt(map.powerFirst) } : {}),
    ...(map.decks ? { decks: map.decks.map(box) } : {}),
    ...(map.practice ? { practice: pt(map.practice) } : {}),
    // Vehicles drive the longer path at the same speed.
    ...(map.movers ? { movers: map.movers.map((v) => v.keys
      // A struck ball keeps its timing: the bigger table, and the ball, are scaled with it (it rolls a touch faster).
      ? { ...v, len: q(v.len), wid: q(v.wid), h: q(v.h), keys: v.keys.map((k) => ({ ...k, x: Math.round(k.x * s * 1000) / 1000 || 0, z: Math.round(k.z * s * 1000) / 1000 || 0 })) }
      : { ...v, path: v.path.map(pt), period: Math.round(v.period * s), ...(v.sounds ? { sounds: v.sounds.map((c) => ({ ...c, t: Math.round(c.t * s) })) } : {}) }) } : {}),
  };
  bigMaps.set(map.id, m);
  return m;
}

const H = 1.6;

/**
 * yusef, 2026-12-01: anything that blocks your movement blocks your shots too; there's no
 * shoot-over cover. So every box stops bullets, and must look like it: at least TALL_COVER tall
 * (the rifle sits at 1.38 m). Only drops (Arena.holes) let shots across where feet can't go.
 */
export const TALL_COVER = 1.5;
export const blocksShots = (_b: Box) => true;

/**
 * The Practice Range (was the Arena, before that the Yard): Practice only, 40 x 25 m, dressed like
 * the Firing Range (yusef, 2026-12-01). You start on the left; the dummy stands in the open in the
 * middle; the power-up pads run along the far right side (see ARENA_PADS_AT); pop-up targets you
 * can shoot slide along the far edge (sim/rangeTargets.ts), clear of all cover.
 */
const YARD: MapDef = {
  id: 'yard', // still 'yard' inside, so saved Practice settings keep working
  name: 'Firing Range', // the mode is Practice, the map is always the Firing Range (yusef, 2026-12-03)
  width: 40,
  depth: 25,
  boxes: [
    // Tall cover to duel a bot around. Nothing low: whatever stops your feet stops bullets (yusef, 2026-12-01).
    { x: -9, z: 6, w: 4, d: 1.5, h: H, kind: 'hesco' },
    { x: 0, z: 9, w: 6, d: 1.2, h: H, kind: 'sandbags' },
    { x: 8, z: 8, w: 2, d: 4, h: H, kind: 'ammo' },
    { x: 14, z: 9, w: 2, d: 2, h: H, kind: 'drums' },
  ],
  // A duel starts on the left and right edges; three or four players in the corners, the first two diagonally opposite.
  duel: [{ x: -16, z: 0, aim: 0 }, { x: 16, z: 0, aim: Math.PI }],
  corners: [{ x: -16, z: -9 }, { x: 16, z: 9 }, { x: 16, z: -9 }, { x: -16, z: 9 }],
  respawns: [
    { x: -16, z: 0 }, { x: 16, z: 0 },
    { x: -16, z: -9 }, { x: 16, z: 9 }, { x: 16, z: -9 }, { x: -16, z: 9 },
    { x: -6, z: -10 }, { x: 6, z: 10 }, { x: -6, z: 10 }, { x: 6, z: -10 },
    { x: -4, z: 4 }, { x: 4, z: -4 },
    { x: -12, z: 1 }, { x: 12, z: -1 },
  ],
};

/**
 * The Pool Brawl table: a 40 x 22 m felt with six pockets (four corners, two in the middle of the
 * long rails) and no cover (the balls are the cover). Symmetric under a 180 degree rotation.
 */
const TABLE: MapDef = {
  id: 'table',
  name: 'Table',
  width: 40,
  depth: 22,
  boxes: [],
  duel: [{ x: -15, z: 0, aim: 0 }, { x: 15, z: 0, aim: Math.PI }],
  corners: [{ x: -15, z: -6.5 }, { x: 15, z: 6.5 }, { x: 15, z: -6.5 }, { x: -15, z: 6.5 }],
  respawns: [
    { x: -15, z: 0 }, { x: 15, z: 0 },
    { x: -15, z: -6.5 }, { x: 15, z: 6.5 }, { x: 15, z: -6.5 }, { x: -15, z: 6.5 },
    { x: -8, z: -6 }, { x: 8, z: 6 }, { x: -8, z: 6 }, { x: 8, z: -6 },
    { x: -9, z: 0 }, { x: 9, z: 0 },
  ],
  pockets: [
    { x: -20, z: -11, r: 1.7 }, { x: 0, z: -11, r: 1.35 }, { x: 20, z: -11, r: 1.7 },
    { x: -20, z: 11, r: 1.7 }, { x: 0, z: 11, r: 1.35 }, { x: 20, z: 11, r: 1.7 },
  ],
};

export const MAPS: Record<string, MapDef> = { yard: YARD, table: TABLE, ...Object.fromEntries(THEMED_MAPS.map((m) => [m.id, m])) };
export const DEFAULT_MAP = PRACTICE_MAP;

/** The maps a room can pick, in menu order (the pool table is Pool Brawl's own). */
export const MAP_ORDER: MapDef[] = MAP_IDS.map((id) => MAPS[id]).filter(Boolean);
/**
 * Practice can go anywhere: its own Firing Range first, then every other match map. The match
 * Firing Range is left out so the picker never shows two maps of the same name (yusef, 2026-12-03).
 */
export const PRACTICE_MAPS: MapDef[] = [YARD, ...MAP_ORDER.filter((m) => m.id !== 'range')];

/** The map a match plays on: the room's pick, or for 'random' one picked from the match seed (the same on every peer). */
export function pickMap(map: string | undefined, seed: number): string {
  if (map === 'random') {
    // Mix the seed a little so neighbouring seeds don't walk the list in order.
    const h = Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
    return MAP_IDS[h % MAP_IDS.length];
  }
  return map && MAPS[map] && map !== 'table' ? map : DEFAULT_MAP;
}

/** The map every Blitz starts on (yusef, 2026-11-30). */
export const FIRST_MAP = 'range';

/** Maps the Blitz rotation draws from: the online maps, less the Firing Range (always first). */
export const ROTATION_MAPS: readonly string[] = MAP_IDS.filter((id) => id !== FIRST_MAP);

/**
 * A Blitz's maps. With the host's `picked` list (yusef 2026-12-05) the series plays exactly those,
 * looping in order (one pick = that map every game). Without one: `first`, then different maps
 * drawn from ROTATION_MAPS with the match seed (so every peer draws the same ones).
 */
export function seriesMaps(first: string, seed: number, games: number, picked: readonly string[] = []): string[] {
  if (picked.length) return Array.from({ length: games }, (_, i) => picked[i % picked.length]);
  const pool = ROTATION_MAPS.filter((id) => id !== first);
  let h = Math.imul((seed >>> 0) ^ 0x2545f491, 0x9e3779b1) >>> 0;
  const next = () => { h = (Math.imul(h ^ (h >>> 15), 0x85ebca6b) + 0x6d2b79f5) >>> 0; return h; };
  for (let i = pool.length - 1; i > 0; i--) { const j = next() % (i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  // Six players can need more games than there are maps: go round the shuffled list again.
  const out = [first];
  for (let i = 0; out.length < games && pool.length; i++) out.push(pool[i % pool.length]);
  return out;
}

/**
 * Start points for a match of `players`, every one facing the middle. A duel uses the map's two
 * duel spots; three or four players its corners. Five or six (2026-12-02) add the respawn points
 * farthest from everyone placed so far. A team match (`team`: each slot's team) puts each team
 * together: around a duel spot each with two teams, around a corner each with three.
 */
export function spawnsFor(players: number, map: MapDef = YARD, team?: number[]): Arena['spawns'] {
  const face = ({ x, z }: { x: number; z: number }) => ({ x, z, aim: datan2(-z, -x) });
  if (team && team.length >= players) return teamSpawns(players, map, team).map(face);
  if (players <= 2) return map.duel.map((s) => ({ ...s }));
  const out = map.corners.slice(0, players).map(face);
  const pool = [...map.respawns];
  while (out.length < players && pool.length) {
    let best = 0, bestD = -1;
    pool.forEach((r, i) => {
      const d = Math.min(...out.map((o) => (o.x - r.x) ** 2 + (o.z - r.z) ** 2));
      if (d > bestD + 1e-9) { bestD = d; best = i; }
    });
    out.push(face(pool.splice(best, 1)[0]));
  }
  return out;
}

/**
 * Team starts: each team's first player on its anchor, teammates in a loose group around it
 * (2.2 m apart, on open ground the anchor can see), else on the nearest open respawn point.
 */
function teamSpawns(players: number, map: MapDef, team: number[]): { x: number; z: number }[] {
  const count = Math.max(...team.slice(0, players)) + 1;
  const anchors = count <= 2 ? map.duel.map(({ x, z }) => ({ x, z })) : map.corners.slice(0, count);
  const used: { x: number; z: number }[] = [];
  const free = (p: { x: number; z: number }) => used.every((u) => (u.x - p.x) ** 2 + (u.z - p.z) ** 2 > 1.9 * 1.9);
  const solid = [...map.boxes, ...(map.holes ?? [])];
  const hx = map.width / 2 - 1, hz = map.depth / 2 - 1;
  const open = (p: { x: number; z: number }) => Math.abs(p.x) < hx && Math.abs(p.z) < hz
    && solid.every((b) => Math.max(Math.abs(p.x - b.x) - b.w / 2, Math.abs(p.z - b.z) - b.d / 2) > 0.7);
  const walls: Arena = { map: map.id, width: map.width, depth: map.depth, boxes: solid, spawns: [], respawns: [] };
  const seen = (a: { x: number; z: number }, p: { x: number; z: number }) => {
    const d = dhypot(p.x - a.x, p.z - a.z);
    return d < 1e-6 || rayToWorld(walls, a.x, a.z, (p.x - a.x) / d, (p.z - a.z) / d, d) >= d - 1e-6;
  };
  const respawns = [...map.corners, ...map.respawns];
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < players; i++) {
    const a = anchors[team[i]] ?? anchors[0];
    let at: { x: number; z: number } | undefined = free(a) ? a : undefined;
    // Rings around the anchor, nearest first; on each ring, the spots across the line to the middle first.
    const toMid = datan2(-a.z, -a.x);
    for (let ring = 1; !at && ring <= 3; ring++) {
      for (let k = 0; k < 12 && !at; k++) {
        const turn = (Math.PI / 2) * (k % 2 ? -1 : 1) + Math.floor(k / 2) * (Math.PI / 6) * (k % 2 ? 1 : -1);
        const p = { x: Math.round((a.x + dcos(toMid + turn) * 2.2 * ring) * 100) / 100, z: Math.round((a.z + dsin(toMid + turn) * 2.2 * ring) * 100) / 100 };
        if (free(p) && open(p) && seen(a, p)) at = p;
      }
    }
    at ??= respawns.filter(free).sort((p, q) => ((p.x - a.x) ** 2 + (p.z - a.z) ** 2) - ((q.x - a.x) ** 2 + (q.z - a.z) ** 2))[0] ?? a;
    used.push(at);
    out.push(at);
  }
  return out;
}

export function defaultArena(players = 2, mapId = DEFAULT_MAP, team?: number[]): Arena {
  const map = mapForPlayers(MAPS[mapId] ?? YARD, players);
  const arena: Arena = {
    map: map.id,
    width: map.width,
    depth: map.depth,
    boxes: map.boxes.map((b) => ({ ...b })),
    spawns: spawnsFor(players, map, team),
    respawns: map.respawns.map((r) => ({ ...r })),
    ...(map.pockets ? { pockets: map.pockets.map((k) => ({ ...k })) } : {}),
    ...(map.holes ? { holes: map.holes.map((k) => ({ ...k })) } : {}),
    ...(map.brush ? { brush: map.brush.map((k) => ({ ...k })) } : {}),
    ...(map.powerSpots ? { powerSpots: map.powerSpots.map((k) => ({ ...k })) } : {}),
    ...(map.powerFirst ? { powerFirst: { ...map.powerFirst } } : {}),
    ...(map.powerDrops ? { powerDrops: true } : {}),
    ...(map.decks ? { decks: map.decks.map((k) => ({ ...k })) } : {}),
  };
  if (map.movers?.length) {
    arena.movers = map.movers;
    arena.moverBase = arena.boxes.length;
    for (const m of map.movers) arena.boxes.push({ x: 0, z: 0, w: m.len, d: m.wid, h: m.h, kind: m.kind });
    updateMovers(arena, 0);
  }
  return arena;
}

/** Total length of a mover's path. */
function pathLength(m: MoverDef): number {
  const n = m.path.length, legs = m.closed ? n : n - 1;
  let total = 0;
  for (let i = 0; i < legs; i++) {
    const a = m.path[i], b = m.path[(i + 1) % n];
    total += Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.z - a.z) * (b.z - a.z));
  }
  return total;
}
const lengths = new WeakMap<MoverDef, number>();

/**
 * Where a mover is at tick t (fractional for drawing between ticks): its center, its heading
 * (a unit vector along the leg it is on) and its box, which turns with the leg.
 */
export function moverAt(m: MoverDef, t: number) {
  if (m.keys) return keyedAt(m, m.keys, t);
  let total = lengths.get(m);
  if (total === undefined) { total = pathLength(m); lengths.set(m, total); }
  if (m.from !== undefined && t < m.from) t = m.from;
  const phase = (((t + m.offset) % m.period) + m.period) % m.period;
  let u = (phase / m.period) * total;
  const n = m.path.length, legs = m.closed ? n : n - 1;
  for (let i = 0; i < legs; i++) {
    const a = m.path[i], b = m.path[(i + 1) % n];
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (u <= len || i === legs - 1) {
      const k = len > 0 ? Math.min(1, u / len) : 0;
      const hx = len > 0 ? dx / len : 1, hz = len > 0 ? dz / len : 0;
      const ax = Math.abs(hx), az = Math.abs(hz);
      // Along X, along Z, or a diagonal (a square box that covers it turning).
      const w = ax >= 2 * az ? m.len : az >= 2 * ax ? m.wid : (m.len + m.wid) / 2;
      const d = ax >= 2 * az ? m.wid : az >= 2 * ax ? m.len : (m.len + m.wid) / 2;
      return { x: a.x + dx * k, z: a.z + dz * k, hx, hz, w, d, leg: i, along: u };
    }
    u -= len;
  }
  const a = m.path[0];
  return { x: a.x, z: a.z, hx: 1, hz: 0, w: m.len, d: m.wid, leg: 0, along: 0 };
}

/** Where in its period a mover is at tick t. */
export function moverPhase(m: MoverDef, t: number): number {
  if (m.from !== undefined && t < m.from) t = m.from;
  return (((t + m.offset) % m.period) + m.period) % m.period;
}

/** A keyed mover (see MoverDef.keys): straight between the two keys either side of tick t. */
function keyedAt(m: MoverDef, ks: NonNullable<MoverDef['keys']>, t: number) {
  const phase = moverPhase(m, t);
  let lo = 0, hi = ks.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ks[mid].t <= phase) lo = mid; else hi = mid - 1; }
  const a = ks[lo], b = ks[lo + 1] ?? { t: m.period, x: ks[0].x, z: ks[0].z };
  const k = b.t > a.t ? (phase - a.t) / (b.t - a.t) : 0;
  const dx = b.x - a.x, dz = b.z - a.z;
  const len = Math.sqrt(dx * dx + dz * dz);
  return { x: a.x + dx * k, z: a.z + dz * k, hx: len > 0 ? dx / len : 1, hz: len > 0 ? dz / len : 0, w: m.len, d: m.wid, leg: lo, along: 0 };
}

/** A keyed mover rolling slower than this (m/s) is at rest: it blocks, but runs nobody over. */
export const KEYED_ROLL = 1;
/** Is this mover on the move at tick t (always, for one on a path; a struck ball only while it rolls)? */
export function moverMoving(m: MoverDef, t: number, tickRate = 60): boolean {
  if (!m.keys) return true;
  const a = moverAt(m, t), b = moverAt(m, t - 1);
  const dx = a.x - b.x, dz = a.z - b.z;
  return (dx * dx + dz * dz) * tickRate * tickRate >= KEYED_ROLL * KEYED_ROLL;
}

/** Put every mover's box where its path has it at this tick. Called at the start of each sim step. */
/** Where a ghost mover's box waits (MoverDef.ghost): far off any map. */
const GHOST_PARK = 900;
export function updateMovers(arena: Arena, tick: number): void {
  const ms = arena.movers;
  if (!ms) return;
  const base = arena.moverBase ?? 0;
  let rafts: Box[] | undefined;
  for (let i = 0; i < ms.length; i++) {
    const at = moverAt(ms[i], tick);
    const b = arena.boxes[base + i];
    b.x = at.x; b.z = at.z; b.w = at.w; b.d = at.d;
    if (ms[i].raft) (rafts ??= []).push({ x: at.x, z: at.z, w: at.w, d: at.d, h: 0, kind: ms[i].kind });
    if (ms[i].ghost) { b.x = GHOST_PARK; b.z = GHOST_PARK + i * 4; } // not cover (MoverDef.ghost)
  }
  if (rafts) arena.rafts = rafts;
}

/** A drop with a rectangle cut out of it: up to four drops round the hole (a raft's deck). */
function cutOut(h: Box, r: Box): Box[] {
  const hx0 = h.x - h.w / 2, hx1 = h.x + h.w / 2, hz0 = h.z - h.d / 2, hz1 = h.z + h.d / 2;
  const rx0 = r.x - r.w / 2, rx1 = r.x + r.w / 2, rz0 = r.z - r.d / 2, rz1 = r.z + r.d / 2;
  if (rx0 >= hx1 || rx1 <= hx0 || rz0 >= hz1 || rz1 <= hz0) return [h];
  const out: Box[] = [];
  const add = (x0: number, x1: number, z0: number, z1: number) => { if (x1 - x0 > 1e-6 && z1 - z0 > 1e-6) out.push({ ...h, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 }); };
  add(hx0, rx0, hz0, hz1); add(rx1, hx1, hz0, hz1);
  const cx0 = Math.max(hx0, rx0), cx1 = Math.min(hx1, rx1);
  add(cx0, cx1, hz0, rz0); add(cx0, cx1, rz1, hz1);
  return out;
}

/** The drops right now: the map's, less wherever a raft floats over them. */
export function liveHoles(arena: Arena): Box[] | undefined {
  if (!arena.holes || !arena.rafts?.length) return arena.holes;
  let hs = arena.holes;
  for (const r of arena.rafts) hs = hs.flatMap((h) => cutOut(h, r));
  return hs;
}

/**
 * Anyone standing on a raft (their center on its deck last tick) moves with it this tick. Called
 * right after updateMovers, so a rider and the raft's cabin move together.
 */
export function carryRiders(arena: Arena, tick: number, bodies: { x: number; z: number; hp: number }[]): void {
  for (const m of arena.movers ?? []) {
    if (!m.raft) continue;
    const a = moverAt(m, tick - 1), b = moverAt(m, tick);
    const dx = b.x - a.x, dz = b.z - a.z;
    if (dx === 0 && dz === 0) continue;
    for (const p of bodies) {
      if (p.hp <= 0) continue;
      if (Math.abs(p.x - a.x) <= a.w / 2 && Math.abs(p.z - a.z) <= a.d / 2) { p.x += dx; p.z += dz; }
    }
  }
}

/** Push a circle out of every box and keep it inside the arena. Mutates p. */
export function resolveCircle(arena: Arena, p: { x: number; z: number }, r: number): void {
  pushOut(arena.boxes, p, r);
  const holes = liveHoles(arena); // a raft's deck is floor where it floats
  if (holes) { pushOut(holes, p, r); pushOut(holes, p, r); } // twice: out of one drop can be into the one next to it
  // Eight-ball: the table blocks players (shots fly over it). Pushed out the nearest side.
  const t = arena.table;
  if (t) {
    const ex = t.w / 2 + t.rail + r, ez = t.d / 2 + t.rail + r;
    if (Math.abs(p.x) < ex && Math.abs(p.z) < ez) {
      if (ex - Math.abs(p.x) < ez - Math.abs(p.z)) p.x = p.x < 0 ? -ex : ex;
      else p.z = p.z < 0 ? -ez : ez;
    }
  }
  keepOnFloor(arena, p, r);
}

/** Whether a body of radius r at (x, z) stands on the floor: inside the arena's rectangle or on a deck. */
export function onFloor(arena: Arena, x: number, z: number, r: number): boolean {
  if (Math.abs(x) <= arena.width / 2 - r && Math.abs(z) <= arena.depth / 2 - r) return true;
  for (const d of arena.decks ?? []) if (Math.abs(x - d.x) <= d.w / 2 - r && Math.abs(z - d.z) <= d.d / 2 - r) return true;
  return false;
}

/** Back onto the floor (the rectangle, or a deck if that's nearer). Mutates p. */
function keepOnFloor(arena: Arena, p: { x: number; z: number }, r: number) {
  const hx = arena.width / 2 - r, hz = arena.depth / 2 - r;
  let bx = Math.max(-hx, Math.min(hx, p.x)), bz = Math.max(-hz, Math.min(hz, p.z));
  if (arena.decks && (bx !== p.x || bz !== p.z)) {
    let bd = (bx - p.x) * (bx - p.x) + (bz - p.z) * (bz - p.z);
    for (const d of arena.decks) {
      const ex = d.w / 2 - r, ez = d.d / 2 - r;
      const x = Math.max(d.x - ex, Math.min(d.x + ex, p.x)), z = Math.max(d.z - ez, Math.min(d.z + ez, p.z));
      const dd = (x - p.x) * (x - p.x) + (z - p.z) * (z - p.z);
      if (dd < bd) { bd = dd; bx = x; bz = z; }
    }
  }
  p.x = bx; p.z = bz;
}

function pushOut(boxes: Box[], p: { x: number; z: number }, r: number): void {
  for (const b of boxes) {
    const minX = b.x - b.w / 2, maxX = b.x + b.w / 2;
    const minZ = b.z - b.d / 2, maxZ = b.z + b.d / 2;
    const cx = Math.max(minX, Math.min(p.x, maxX));
    const cz = Math.max(minZ, Math.min(p.z, maxZ));
    let dx = p.x - cx, dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      p.x = cx + (dx / d) * r;
      p.z = cz + (dz / d) * r;
    } else {
      // Center is inside the box: push out along the shallowest axis.
      const pushes = [p.x - minX + r, maxX - p.x + r, p.z - minZ + r, maxZ - p.z + r];
      const m = Math.min(...pushes);
      if (m === pushes[0]) p.x = minX - r;
      else if (m === pushes[1]) p.x = maxX + r;
      else if (m === pushes[2]) p.z = minZ - r;
      else p.z = maxZ + r;
    }
  }
}

/** Is (x, z) inside a patch of brush? */
export function inBrush(arena: Arena, x: number, z: number): boolean {
  if (!arena.brush) return false;
  for (const b of arena.brush) if (Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - b.z) <= b.d / 2) return true;
  return false;
}

/**
 * Brush (yusef 2026-12-01): a player standing in it is hard to see. Others see only a faint shape
 * and no laser, and bots lose them unless they're close. Firing gives you away while the bolt
 * cycles. Nothing about bullets or movement changes: it's only what others can see.
 */
export const BRUSH_SEE = 4.5; // meters: closer than this, brush doesn't hide you
export function concealed(arena: Arena, p: { x: number; z: number; hp: number; boltTicks: number }): boolean {
  return p.hp > 0 && p.boltTicks <= 0 && inBrush(arena, p.x, p.z);
}

/** Distance along a ray (unit dir) to the first box or arena wall. */
export function rayToWorld(arena: Arena, ox: number, oz: number, dx: number, dz: number, maxDist: number): number {
  return rayHitWorld(arena, ox, oz, dx, dz, maxDist).dist;
}

/**
 * Like rayToWorld, plus the surface it hit: (nx, nz) is the outward normal of the face the ray
 * struck (0, 0 when it ran the full maxDist or started inside a box). Ricochets bounce off it.
 */
export function rayHitWorld(arena: Arena, ox: number, oz: number, dx: number, dz: number, maxDist: number) {
  let best = maxDist, nx = 0, nz = 0;
  const test = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    let tmin = -Infinity, tmax = Infinity;
    let ax = 0, az = 0; // normal of the face that set tmin
    if (Math.abs(dx) < 1e-9) { if (ox < minX || ox > maxX) return; }
    else {
      let t1 = (minX - ox) / dx, t2 = (maxX - ox) / dx;
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tmin) { tmin = t1; ax = dx > 0 ? -1 : 1; az = 0; }
      tmax = Math.min(tmax, t2);
    }
    if (Math.abs(dz) < 1e-9) { if (oz < minZ || oz > maxZ) return; }
    else {
      let t1 = (minZ - oz) / dz, t2 = (maxZ - oz) / dz;
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tmin) { tmin = t1; ax = 0; az = dz > 0 ? -1 : 1; }
      tmax = Math.min(tmax, t2);
    }
    if (tmax < Math.max(tmin, 0)) return;
    const t = tmin >= 0 ? tmin : 0;
    if (t < best) { best = t; nx = tmin >= 0 ? ax : 0; nz = tmin >= 0 ? az : 0; }
  };
  for (const b of arena.boxes) if (blocksShots(b)) test(b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2);
  // Arena walls: distance to leaving the inner rectangle.
  const hx = arena.width / 2, hz = arena.depth / 2;
  const wall = (t: number, wx: number, wz: number) => { if (t < best) { best = t; nx = wx; nz = wz; } };
  if (!arena.decks) {
    if (dx > 1e-9) wall((hx - ox) / dx, -1, 0);
    if (dx < -1e-9) wall((-hx - ox) / dx, 1, 0);
    if (dz > 1e-9) wall((hz - oz) / dz, 0, -1);
    if (dz < -1e-9) wall((-hz - oz) / dz, 0, 1);
  } else {
    // With decks the shot may start out on one: each edge of the rectangle is a wall (the
    // parapet) where it's crossed, except across a deck's gap; out over the drop nothing stops it.
    const gap = (x: number, z: number, alongX: boolean, line: number) => arena.decks!.some((d) => alongX
      ? Math.abs(x - d.x) < d.w / 2 && Math.abs(line - d.z) < d.d / 2
      : Math.abs(z - d.z) < d.d / 2 && Math.abs(line - d.x) < d.w / 2);
    if (Math.abs(dx) > 1e-9) for (const lx of [-hx, hx]) {
      const t = (lx - ox) / dx, z = oz + dz * t;
      if (t > 1e-9 && Math.abs(z) <= hz && !gap(lx, z, false, lx)) wall(t, dx > 0 ? -1 : 1, 0);
    }
    if (Math.abs(dz) > 1e-9) for (const lz of [-hz, hz]) {
      const t = (lz - oz) / dz, x = ox + dx * t;
      if (t > 1e-9 && Math.abs(x) <= hx && !gap(x, lz, true, lz)) wall(t, 0, dz > 0 ? -1 : 1);
    }
  }
  return { dist: Math.max(0, best), nx, nz };
}

/** Distance along a ray (unit dir) to a circle, or Infinity. */
export function rayToCircle(ox: number, oz: number, dx: number, dz: number, cx: number, cz: number, r: number): number {
  const fx = ox - cx, fz = oz - cz;
  const b = fx * dx + fz * dz;
  const c = fx * fx + fz * fz - r * r;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc);
  const t0 = -b - s;
  if (t0 >= 0) return t0;
  const t1 = -b + s;
  return t1 >= 0 ? 0 : Infinity;
}
