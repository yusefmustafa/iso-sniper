import type { Arena, Box } from '../sim/types';

/**
 * A walking grid for the bots: the map cut into half-meter cells, each open or blocked by cover,
 * drops or the walls. Bots use it to find their way around cover (to a power-up, or to an enemy
 * out of sight) instead of walking into boxes. Only fixed cover is baked in; moving vehicles and
 * tripwires are added per search (see `flowTo`).
 */
export interface NavGrid {
  cell: number;
  nx: number;
  nz: number;
  x0: number; // world x of cell column 0's center
  z0: number;
  blocked: Uint8Array; // 1 = a body can't stand here
}

const CELL = 0.5;
const BODY = 0.45; // a little more than the player radius, so paths keep off the corners
const grids = new WeakMap<Arena, NavGrid>();
const onDeck = (arena: Arena, x: number, z: number) => !!arena.decks?.some((d) => Math.abs(x - d.x) <= d.w / 2 - BODY + 0.1 && Math.abs(z - d.z) <= d.d / 2 - BODY + 0.1);

function touches(boxes: Box[], x: number, z: number, r: number) {
  for (const b of boxes) {
    const cx = Math.max(b.x - b.w / 2, Math.min(x, b.x + b.w / 2));
    const cz = Math.max(b.z - b.d / 2, Math.min(z, b.z + b.d / 2));
    if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r * r) return true;
  }
  return false;
}

/** The arena's grid (built once per arena and cached). */
export function navGrid(arena: Arena): NavGrid {
  let g = grids.get(arena);
  if (g) return g;
  // The grid spans the rectangle and any decks out past it (the Highrise crane's jib).
  let minX = -arena.width / 2, maxX = arena.width / 2, minZ = -arena.depth / 2, maxZ = arena.depth / 2;
  for (const d of arena.decks ?? []) { minX = Math.min(minX, d.x - d.w / 2); maxX = Math.max(maxX, d.x + d.w / 2); minZ = Math.min(minZ, d.z - d.d / 2); maxZ = Math.max(maxZ, d.z + d.d / 2); }
  const nx = Math.max(1, Math.floor((maxX - minX) / CELL)), nz = Math.max(1, Math.floor((maxZ - minZ) / CELL));
  const x0 = minX + CELL / 2, z0 = minZ + CELL / 2;
  const fixed = arena.boxes.slice(0, arena.moverBase ?? arena.boxes.length);
  const blocked = new Uint8Array(nx * nz);
  const hx = arena.width / 2 - BODY + 0.1, hz = arena.depth / 2 - BODY + 0.1;
  const t = arena.table;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * CELL, z = z0 + j * CELL;
    let b = ((Math.abs(x) > hx || Math.abs(z) > hz) && !onDeck(arena, x, z)) || touches(fixed, x, z, BODY) || (!!arena.holes && touches(arena.holes, x, z, BODY));
    if (!b && t) b = Math.abs(x) < t.w / 2 + t.rail + BODY && Math.abs(z) < t.d / 2 + t.rail + BODY;
    blocked[j * nx + i] = b ? 1 : 0;
  }
  g = { cell: CELL, nx, nz, x0, z0, blocked };
  grids.set(arena, g);
  return g;
}

export const cellIndex = (g: NavGrid, x: number, z: number) => {
  const i = Math.max(0, Math.min(g.nx - 1, Math.round((x - g.x0) / g.cell)));
  const j = Math.max(0, Math.min(g.nz - 1, Math.round((z - g.z0) / g.cell)));
  return j * g.nx + i;
};
export const cellX = (g: NavGrid, k: number) => g.x0 + (k % g.nx) * g.cell;
export const cellZ = (g: NavGrid, k: number) => g.z0 + Math.floor(k / g.nx) * g.cell;

/** A blocked mask the same size as the grid, for things that move (vehicles, wires). */
export const emptyMask = (g: NavGrid) => new Uint8Array(g.nx * g.nz);

/** Mark every cell within r of the segment a-b. */
export function markSegment(g: NavGrid, mask: Uint8Array, ax: number, az: number, bx: number, bz: number, r: number) {
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(len / (g.cell * 0.5)));
  for (let s = 0; s <= n; s++) markDisc(g, mask, ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n, r);
}

/** Mark every cell within r of (x, z). */
export function markDisc(g: NavGrid, mask: Uint8Array, x: number, z: number, r: number) {
  const i0 = Math.max(0, Math.floor((x - r - g.x0) / g.cell)), i1 = Math.min(g.nx - 1, Math.ceil((x + r - g.x0) / g.cell));
  const j0 = Math.max(0, Math.floor((z - r - g.z0) / g.cell)), j1 = Math.min(g.nz - 1, Math.ceil((z + r - g.z0) / g.cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const cx = g.x0 + i * g.cell, cz = g.z0 + j * g.cell;
    if ((cx - x) * (cx - x) + (cz - z) * (cz - z) <= r * r) mask[j * g.nx + i] = 1;
  }
}

/** Mark every cell within r of an axis-aligned box. */
export function markBox(g: NavGrid, mask: Uint8Array, b: { x: number; z: number; w: number; d: number }, r: number) {
  const i0 = Math.max(0, Math.floor((b.x - b.w / 2 - r - g.x0) / g.cell)), i1 = Math.min(g.nx - 1, Math.ceil((b.x + b.w / 2 + r - g.x0) / g.cell));
  const j0 = Math.max(0, Math.floor((b.z - b.d / 2 - r - g.z0) / g.cell)), j1 = Math.min(g.nz - 1, Math.ceil((b.z + b.d / 2 + r - g.z0) / g.cell));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) mask[j * g.nx + i] = 1;
}

const open = (g: NavGrid, mask: Uint8Array | null, k: number) => !g.blocked[k] && !(mask && mask[k]);

/** The open cell nearest to (x, z) (searching outward a few rings), or -1. */
export function nearestOpen(g: NavGrid, mask: Uint8Array | null, x: number, z: number): number {
  const k0 = cellIndex(g, x, z);
  if (open(g, mask, k0)) return k0;
  const i0 = k0 % g.nx, j0 = Math.floor(k0 / g.nx);
  let best = -1, bd = Infinity;
  for (let ring = 1; ring <= 8 && best < 0; ring++) {
    for (let dj = -ring; dj <= ring; dj++) for (let di = -ring; di <= ring; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) continue;
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) continue;
      const k = j * g.nx + i;
      if (!open(g, mask, k)) continue;
      const d = (cellX(g, k) - x) ** 2 + (cellZ(g, k) - z) ** 2;
      if (d < bd) { bd = d; best = k; }
    }
  }
  return best;
}

const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/**
 * Steps (in cells) from every open cell to the goal: a flow field. Walk downhill to get there.
 * A breadth-first fill (a diagonal step counts as one, which the steering smooths out), so it is
 * cheap enough to redo several times a second. Diagonal steps never cut a blocked corner.
 * Unreachable cells stay at Infinity.
 */
export function flowTo(g: NavGrid, mask: Uint8Array | null, gx: number, gz: number): Float32Array {
  const size = g.nx * g.nz;
  const dist = new Float32Array(size).fill(Infinity);
  const start = nearestOpen(g, mask, gx, gz);
  if (start < 0) return dist;
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  queue[tail++] = start;
  dist[start] = 0;
  while (head < tail) {
    const k = queue[head++];
    const i = k % g.nx, j = (k - i) / g.nx;
    const nd = dist[k] + 1;
    for (const [di, dj] of N8) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= g.nx || nj >= g.nz) continue;
      const nk = nj * g.nx + ni;
      if (dist[nk] <= nd || !open(g, mask, nk)) continue;
      if (di && dj && (!open(g, mask, j * g.nx + ni) || !open(g, mask, nj * g.nx + i))) continue;
      dist[nk] = nd;
      queue[tail++] = nk;
    }
  }
  return dist;
}

/**
 * The point to walk toward from (x, z) to follow the flow field: `look` cells downhill. Null when
 * there is no way there (or we're already at the goal).
 */
export function steerAlong(g: NavGrid, mask: Uint8Array | null, dist: Float32Array, x: number, z: number, look = 5): { x: number; z: number; left: number } | null {
  let k = nearestOpen(g, mask, x, z);
  if (k < 0 || !Number.isFinite(dist[k])) return null;
  const left = dist[k] * g.cell;
  if (dist[k] === 0) return null;
  for (let s = 0; s < look; s++) {
    const i = k % g.nx, j = Math.floor(k / g.nx);
    let best = k;
    for (const [di, dj] of N8) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= g.nx || nj >= g.nz) continue;
      const nk = nj * g.nx + ni;
      if (dist[nk] < dist[best]) best = nk;
    }
    if (best === k) break;
    k = best;
  }
  return { x: cellX(g, k), z: cellZ(g, k), left };
}

/** Can a body walk straight from a to b (every half cell along the line open)? */
export function walkable(g: NavGrid, mask: Uint8Array | null, ax: number, az: number, bx: number, bz: number): boolean {
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.ceil(len / (g.cell * 0.5)));
  for (let s = 1; s <= n; s++) {
    const k = cellIndex(g, ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n);
    if (!open(g, mask, k)) return false;
  }
  return true;
}
