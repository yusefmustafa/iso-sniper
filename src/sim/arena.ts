import { datan2 } from './dmath';
import type { Arena, Box } from './types';

/**
 * A map: its size, cover, where players start and where Blitz respawns them.
 * Every map lives in MAPS; only one exists so far, more come later.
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
}

const H = 1.4;

/** A 40 x 25 m yard, symmetric under a 180 degree rotation so neither spawn is favored. */
const YARD: MapDef = {
  id: 'yard',
  name: 'Yard',
  width: 40,
  depth: 25,
  boxes: [
    { x: 0, z: 0, w: 2.5, d: 2.5, h: H },
    { x: -9, z: -5, w: 2, d: 4, h: H },
    { x: 9, z: 5, w: 2, d: 4, h: H },
    { x: -9, z: 6, w: 4, d: 1.5, h: H },
    { x: 9, z: -6, w: 4, d: 1.5, h: H },
    { x: 0, z: -9, w: 6, d: 1.2, h: H },
    { x: 0, z: 9, w: 6, d: 1.2, h: H },
    { x: -14, z: -9, w: 2, d: 2, h: H },
    { x: 14, z: 9, w: 2, d: 2, h: H },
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

export const MAPS: Record<string, MapDef> = { yard: YARD, table: TABLE };
export const DEFAULT_MAP = 'yard';

/** Start points for a match of `players`, every one facing the middle. */
export function spawnsFor(players: number, map: MapDef = YARD): Arena['spawns'] {
  if (players <= 2) return map.duel.map((s) => ({ ...s }));
  return map.corners.slice(0, players).map(({ x, z }) => ({ x, z, aim: datan2(-z, -x) }));
}

export function defaultArena(players = 2, mapId = DEFAULT_MAP): Arena {
  const map = MAPS[mapId] ?? YARD;
  return {
    width: map.width,
    depth: map.depth,
    boxes: map.boxes.map((b) => ({ ...b })),
    spawns: spawnsFor(players, map),
    respawns: map.respawns.map((r) => ({ ...r })),
    ...(map.pockets ? { pockets: map.pockets.map((k) => ({ ...k })) } : {}),
  };
}

/** Push a circle out of every box and keep it inside the arena. Mutates p. */
export function resolveCircle(arena: Arena, p: { x: number; z: number }, r: number): void {
  const hx = arena.width / 2 - r;
  const hz = arena.depth / 2 - r;
  for (const b of arena.boxes) {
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
  // Eight-ball: the table blocks players (shots fly over it). Pushed out the nearest side.
  const t = arena.table;
  if (t) {
    const ex = t.w / 2 + t.rail + r, ez = t.d / 2 + t.rail + r;
    if (Math.abs(p.x) < ex && Math.abs(p.z) < ez) {
      if (ex - Math.abs(p.x) < ez - Math.abs(p.z)) p.x = p.x < 0 ? -ex : ex;
      else p.z = p.z < 0 ? -ez : ez;
    }
  }
  p.x = Math.max(-hx, Math.min(hx, p.x));
  p.z = Math.max(-hz, Math.min(hz, p.z));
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
  for (const b of arena.boxes) test(b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2);
  // Arena walls: distance to leaving the inner rectangle.
  const hx = arena.width / 2, hz = arena.depth / 2;
  const wall = (t: number, wx: number, wz: number) => { if (t < best) { best = t; nx = wx; nz = wz; } };
  if (dx > 1e-9) wall((hx - ox) / dx, -1, 0);
  if (dx < -1e-9) wall((-hx - ox) / dx, 1, 0);
  if (dz > 1e-9) wall((hz - oz) / dz, 0, -1);
  if (dz < -1e-9) wall((-hz - oz) / dz, 0, 1);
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
