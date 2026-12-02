import type { MapDef } from './arena';
import type { Box, MoverDef, WalkPoly } from './types';

/**
 * The themed maps (yusef, 2026-11-30). Each is laid out as one half; `sym` adds the other half
 * turned 180 degrees about the middle (or mirrored, for the plane), so no spawn, sightline or
 * power-up spot favors a side. `kind` only tells the renderer what to draw (render/maps/).
 *
 * Rules of thumb for every map:
 *  - Duel spawns face each other down a lane with cover on both sides of it, not in the open.
 *  - Walkways are at least 1.4 m wide (a player is 0.8 m across, rolling needs room).
 *  - Nothing tall stands right in front of a spawn (the camera looks over the +x +z side).
 *  - Power-up spots sit where taking one means stepping into a sightline.
 */

type P = { x: number; z: number };
const rot = (p: P): P => ({ x: -p.x || 0, z: -p.z || 0 });
const flipZ = (p: P): P => ({ x: p.x, z: -p.z || 0 });
const flipX = (p: P): P => ({ x: -p.x || 0, z: p.z });

/** Half of a map's boxes plus their partners. Boxes centered on the middle are kept once. */
function sym(boxes: Box[], f: (p: P) => P = rot): Box[] {
  const out: Box[] = [];
  for (const b of boxes) {
    out.push(b);
    const q = f(b);
    if (Math.abs(q.x - b.x) > 1e-6 || Math.abs(q.z - b.z) > 1e-6) out.push({ ...b, ...q });
  }
  return out;
}
function symPts(pts: P[], f: (p: P) => P = rot): P[] {
  const out: P[] = [];
  for (const p of pts) {
    out.push(p);
    const q = f(p);
    if (Math.abs(q.x - p.x) > 1e-6 || Math.abs(q.z - p.z) > 1e-6) out.push(q);
  }
  return out;
}

/**
 * Drops (open air) for a map whose floor is only some rectangles (train roofs, a plane):
 * everything inside the arena that no walkable rectangle covers, as boxes.
 */
export function holesFrom(walk: { x0: number; x1: number; z0: number; z1: number }[], width: number, depth: number): Box[] {
  const hx = width / 2, hz = depth / 2;
  const uniq = (v: number[]) => [...new Set(v.map((n) => Math.round(n * 1000) / 1000))].sort((a, b) => a - b);
  const xs = uniq([-hx, hx, ...walk.flatMap((r) => [r.x0, r.x1])].filter((v) => v >= -hx && v <= hx));
  const zs = uniq([-hz, hz, ...walk.flatMap((r) => [r.z0, r.z1])].filter((v) => v >= -hz && v <= hz));
  const covered = (x: number, z: number) => walk.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
  const out: Box[] = [];
  for (let j = 0; j + 1 < zs.length; j++) {
    const z0 = zs[j], z1 = zs[j + 1], zc = (z0 + z1) / 2;
    let start: number | null = null;
    for (let i = 0; i <= xs.length - 1; i++) {
      const open = i + 1 < xs.length && !covered((xs[i] + xs[i + 1]) / 2, zc);
      if (open && start === null) start = xs[i];
      if (!open && start !== null) {
        out.push({ x: (start + xs[i]) / 2, z: zc, w: xs[i] - start, d: z1 - z0, h: 0, kind: 'drop' });
        start = null;
      }
    }
  }
  return out;
}

/** Duel spawns at (±x, z) facing each other. */
const duelAt = (x: number, z = 0) => [{ x: -x, z: -z, aim: 0 }, { x, z, aim: Math.PI }];

// ---------------------------------------------------------------- Barn

/**
 * Farmyard (yusef, 2026-11-30): tractors, hay and horses out in the open. The barn is a small
 * hideout on the far edge with one door, to slip into and camp. Mirrored left to right, so the
 * barn sits once, in the middle of the back edge.
 */
const PADDOCK: P[] = [{ x: -15.2, z: 8.6 }, { x: -6.4, z: 8.6 }, { x: -6.4, z: 10.8 }, { x: -15.2, z: 10.8 }];
const PADDOCK_LEN = 2 * 8.8 + 2 * 2.2;
const HORSE_PERIOD = Math.round((PADDOCK_LEN / 1.3) * 60); // a slow walk, 1.3 m/s
// One horse a paddock (was two; yusef 2026-11-30: fewer, now that they kill). The right-hand paddock
// is the left one mirrored, so the two horses are always each other's mirror image.
const HORSE = { kind: 'horse', len: 2.2, wid: 0.8, h: 1.7, closed: true, period: HORSE_PERIOD, offset: 0, variant: 0, bump: 0.6 };
const horses: MoverDef[] = [{ ...HORSE, path: PADDOCK }, { ...HORSE, variant: 2, path: PADDOCK.map(flipX) }];

const BARN: MapDef = {
  id: 'barn', name: 'Barn', big: 1.2, width: 42, depth: 26, symmetry: 'mirrorX',
  boxes: sym([
    // The hideout: three walls against the back fence, one door facing the yard.
    { x: -4.25, z: -10.8, w: 0.5, d: 4.4, h: 3.2, kind: 'barnwall' },
    { x: -2.6, z: -8.35, w: 2.8, d: 0.5, h: 3.2, kind: 'barnwall' },
    { x: -2.7, z: -12.4, w: 1.2, d: 1.2, h: 1.6, kind: 'hay' },
    // The yard.
    { x: 0, z: 0.6, w: 4.2, d: 1.9, h: 2.2, kind: 'haywagon' },
    { x: -8.2, z: -4.4, w: 3.4, d: 1.8, h: 2.1, kind: 'tractor' },
    { x: -15.6, z: -6.6, w: 3.4, d: 1.8, h: 2.1, kind: 'tractor' },
    { x: -12.6, z: 3.4, w: 1.5, d: 1.5, h: 1.5, kind: 'roundbale' },
    { x: -10.9, z: 4.1, w: 1.5, d: 1.5, h: 1.5, kind: 'roundbale' },
    { x: -4.8, z: 5.4, w: 2.4, d: 1.2, h: 1.6, kind: 'hay' },
    { x: -18.2, z: 2.6, w: 1.2, d: 2.4, h: 1.6, kind: 'hay' },
    { x: -11.4, z: -1.2, w: 1.2, d: 1.2, h: 1.6, kind: 'hay' },
    { x: -3.8, z: -3.6, w: 1.2, d: 1.2, h: 1.6, kind: 'hay' },
    { x: -10.8, z: -11.2, w: 2.4, d: 1.8, h: 1.8, kind: 'coop' },
  ], flipX),
  movers: horses,
  duel: [{ x: -17.6, z: -1.2, aim: 0 }, { x: 17.6, z: -1.2, aim: Math.PI }],
  corners: [{ x: -17.5, z: 5.5 }, { x: 17.5, z: 5.5 }, { x: -13.5, z: -11.5 }, { x: 13.5, z: -11.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -17.6, z: -1.2 }, { x: -17.6, z: -10.6 }, { x: -17.6, z: 6.2 }, { x: -7.2, z: -8.8 }, { x: -7.6, z: 1.2 }, { x: -1.8, z: 3.4 }, { x: -12.8, z: 6.4 }, { x: 0, z: -10.6 }], flipX),
  powerSpots: symPts([{ x: 0, z: -11.4 }, { x: 0, z: 3.2 }, { x: -13.2, z: -3.6 }, { x: -3, z: 11.4 }], flipX),
  practice: { x: -14, z: -1.2 },
};

// ---------------------------------------------------------------- Forest

/**
 * The creek (yusef 2026-12-01): you can't wade it, the logs across it are the only ways over.
 * An S through the middle, z = AMP sin(pi x / LEN), so it's the same turned 180 degrees and it runs
 * under the giant's roots. Shots fly over the water like over any drop; the bridges block nothing.
 * Everything is in four-player meters; the six-player map scales it all by `big`.
 */
export const CREEK = {
  amp: 5, len: 14,
  /** Half the water's width (3.2 m wide since yusef 2026-12-02: wider river); the hole is a touch narrower so you stop with your feet at the edge. */
  half: 1.6, holeHalf: 1.45,
  /** Log bridges: their middle (x) and half their width. N-S logs, so the hole stops either side. */
  bridges: [-18.6, -7, 3.6, 18.6, 7, -3.6],
  bridgeHalf: 0.9,
  z: (x: number, s = 1) => s * CREEK.amp * Math.sin((Math.PI * (x / s)) / CREEK.len),
  slope: (x: number, s = 1) => ((CREEK.amp * Math.PI) / CREEK.len) * Math.cos((Math.PI * (x / s)) / CREEK.len),
};

/** The water as drops: thin slices along x, each tall enough to cover the band where it slants. */
function creekHoles(width: number): Box[] {
  const hx = width / 2, out: Box[] = [];
  const cuts = [-hx, hx, ...CREEK.bridges.flatMap((b) => [b - CREEK.bridgeHalf, b + CREEK.bridgeHalf])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i], b = cuts[i + 1];
    if (CREEK.bridges.some((x) => Math.abs((a + b) / 2 - x) < CREEK.bridgeHalf)) continue; // a bridge
    const n = Math.max(1, Math.ceil((b - a) / 0.5));
    for (let j = 0; j < n; j++) {
      const x0 = a + ((b - a) * j) / n, x1 = a + ((b - a) * (j + 1)) / n;
      const zs = [x0, (x0 + x1) / 2, x1].map((x) => CREEK.z(x));
      const k = Math.max(...[x0, (x0 + x1) / 2, x1].map((x) => Math.abs(CREEK.slope(x))));
      const e = CREEK.holeHalf * Math.sqrt(1 + k * k);
      const z0 = Math.min(...zs) - e, z1 = Math.max(...zs) + e;
      out.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, h: 0, kind: 'water' });
    }
  }
  return out;
}

const FOREST: MapDef = {
  id: 'forest', name: 'Forest', big: 1.2, width: 42, depth: 27,
  // One giant tree in the middle and fallen logs for cover (yusef, 2026-11-30: the many trees,
  // fading in and out, made it hard to tell when you were covered). Logs, rocks, snags (broken
  // trunks) and the giant's base are all chest high or more, and all block (no shoot-over cover).
  boxes: sym([
    { x: 0, z: 0, w: 3.4, d: 3.4, h: 14, kind: 'giant' },
    { x: -8.6, z: 1.2, w: 4.2, d: 1.5, h: 1.5, kind: 'log' },
    { x: -11.6, z: 6, w: 1.5, d: 4.2, h: 1.5, kind: 'logv' },
    { x: -15.6, z: -6.6, w: 4, d: 1.5, h: 1.5, kind: 'log' },
    { x: -5.2, z: 8.2, w: 4.4, d: 1.5, h: 1.5, kind: 'log' },
    { x: -9.8, z: -9.6, w: 1.5, d: 3.6, h: 1.5, kind: 'logv' },
    { x: -15.6, z: -3.4, w: 1.8, d: 1.5, h: 1.6, kind: 'rock' },
    { x: -3.4, z: -9.4, w: 1.7, d: 1.4, h: 1.6, kind: 'rock' },
    { x: -12.6, z: 3.2, w: 1.0, d: 1.0, h: 1.7, kind: 'snag' },
    { x: -16, z: 8.2, w: 0.9, d: 0.9, h: 1.6, kind: 'snag' },
  ]),
  // Brush (yusef 2026-12-01): tall grass and ferns that hide you (and your laser) from anyone
  // further than BRUSH_SEE. Blocks nothing.
  brush: sym([
    { x: -12.4, z: -9.2, w: 3.2, d: 2.6, h: 1.4, kind: 'brush' },
    { x: -4.4, z: 4.6, w: 3.4, d: 2.4, h: 1.4, kind: 'brush' },
    { x: -16.4, z: 9.4, w: 3.2, d: 2.6, h: 1.4, kind: 'brush' },
    { x: -6.6, z: -11.2, w: 3, d: 2, h: 1.4, kind: 'brush' },
  ]),
  holes: creekHoles(42),
  duel: duelAt(17.6),
  corners: [{ x: -19.5, z: -10 }, { x: 19.5, z: 10 }, { x: -6.5, z: 12 }, { x: 6.5, z: -12 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -17.6, z: 0 }, { x: -17.4, z: -10.6 }, { x: -17.4, z: 10.6 }, { x: -9, z: 7.4 }, { x: -6.4, z: -8 }, { x: 0, z: -11 }, { x: -13.2, z: -4.6 }]),
  powerSpots: symPts([{ x: 0, z: -4.6 }, { x: -9.6, z: 3.4 }, { x: -9.4, z: 10.6 }]),
  practice: { x: -14.5, z: 4.6 },
};

// ---------------------------------------------------------------- Highway

/**
 * Traffic (yusef 2026-11-30: faster, less often): 20 m/s, one vehicle through each lane every 7 s,
 * a car and then a truck. The road runs 140 m off each end, so most of the time the lanes are clear
 * and you can cross, if you time it. The two lanes run opposite ways, in step, so the map stays
 * symmetric. Getting hit kills you, and in Blitz costs you a point.
 */
const LANE_Z = 9.6;
const ROAD_END = 140; // the path runs from -140 to 140: 280 m
const LANE_SPEED = 20;
const LANE_PERIOD = Math.round(((2 * ROAD_END) / LANE_SPEED) * 60); // 840 ticks: 14 s, two vehicles a lap
const traffic: MoverDef[] = [0, 1].flatMap((k) => {
  const kind = k === 1 ? 'truck' : 'car';
  const len = kind === 'truck' ? 6.4 : 4.3;
  const base = { kind, len, wid: 2, h: kind === 'truck' ? 2.6 : 1.5, closed: false, period: LANE_PERIOD, offset: k * (LANE_PERIOD / 2), variant: k, bump: 1 };
  return [
    { ...base, path: [{ x: ROAD_END, z: -LANE_Z }, { x: -ROAD_END, z: -LANE_Z }] },
    { ...base, path: [{ x: -ROAD_END, z: LANE_Z }, { x: ROAD_END, z: LANE_Z }] },
  ];
});

const HIGHWAY: MapDef = {
  id: 'highway', name: 'Highway', big: 1.3, width: 44, depth: 26,
  boxes: sym([
    { x: 0, z: 0, w: 5, d: 0.6, h: 1.6, kind: 'barrier' },
    { x: -5.4, z: -4.4, w: 4.3, d: 2, h: 1.6, kind: 'wreck' },
    { x: 6, z: -4.9, w: 7, d: 2.5, h: 2.9, kind: 'boxtruck' },
  ]),
  movers: traffic,
  duel: duelAt(18.5),
  corners: [{ x: -20.5, z: -3.5 }, { x: 20.5, z: 3.5 }, { x: -1.5, z: 5.5 }, { x: 1.5, z: -5.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -18.5, z: 0 }, { x: -18.5, z: -6.6 }, { x: -18.5, z: 6.6 }, { x: -11, z: -12 }, { x: -9.6, z: 2.4 }, { x: -1, z: -2.4 }, { x: 2, z: -11.8 }]),
  powerSpots: symPts([{ x: 0, z: -2.2 }, { x: -14.4, z: -2.2 }, { x: -6, z: 12 }]),
  practice: { x: -11.5, z: 2 },
};

// ---------------------------------------------------------------- Highrise (rooftop)

const HIGHRISE: MapDef = {
  id: 'highrise', name: 'Highrise', width: 40, depth: 26,
  boxes: sym([
    { x: -8.4, z: -6.4, w: 3.4, d: 3, h: 2.8, kind: 'stairhouse' },
    { x: -4.2, z: 5.6, w: 2.2, d: 1.6, h: 1.8, kind: 'ac' },
    { x: -12.6, z: 3.4, w: 1.6, d: 2.2, h: 1.8, kind: 'ac' },
    { x: -1.6, z: -9.6, w: 6, d: 0.9, h: 1.7, kind: 'duct' },
    { x: -15.6, z: -8.6, w: 2.6, d: 2.6, h: 2.0, kind: 'watertower' },
    { x: -17.4, z: 9.4, w: 1.4, d: 1.4, h: 1.6, kind: 'dish' },
    { x: -9.2, z: 0.8, w: 0.9, d: 3.2, h: 1.7, kind: 'ductv' },
    { x: -5.8, z: 10.6, w: 2.4, d: 1.4, h: 1.8, kind: 'ac' },
  ]),
  duel: duelAt(16.8),
  corners: [{ x: -18.5, z: -11.5 }, { x: 18.5, z: 11.5 }, { x: -8.5, z: 10.5 }, { x: 8.5, z: -10.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -16.8, z: 0 }, { x: -16.6, z: -5.4 }, { x: -16.6, z: 5.4 }, { x: -11.5, z: -11.2 }, { x: -1, z: 8.2 }, { x: -6.4, z: -1.8 }, { x: -12.8, z: 10.6 }]),
  powerSpots: symPts([{ x: 0, z: 0 }, { x: -12.2, z: -1.4 }, { x: -9, z: 9.8 }]),
  practice: { x: -14, z: 0 },
};

// ---------------------------------------------------------------- Concert

const CONCERT: MapDef = {
  id: 'concert', name: 'Concert', width: 42, depth: 26,
  boxes: sym([
    { x: 0, z: 0, w: 3.4, d: 2.4, h: 1.6, kind: 'foh' },
    { x: -9, z: -7.8, w: 1.8, d: 1.6, h: 2.6, kind: 'speaker' },
    { x: -6, z: 4.6, w: 5, d: 0.5, h: 1.5, kind: 'barricade' },
    { x: -14.2, z: -1.8, w: 0.5, d: 4.6, h: 1.5, kind: 'barricadev' },
    { x: -16, z: 7.2, w: 0.8, d: 0.8, h: 6, kind: 'truss' },
    { x: -11.8, z: -10.6, w: 3, d: 2, h: 2.4, kind: 'merch' },
    { x: -4.2, z: -4.6, w: 1.6, d: 1.0, h: 1.5, kind: 'case' },
    { x: -10.6, z: 1.8, w: 1.0, d: 1.6, h: 1.5, kind: 'case' },
    { x: -2.6, z: 10.4, w: 2.2, d: 1.2, h: 1.5, kind: 'case' },
  ]),
  duel: duelAt(17.6),
  corners: [{ x: -19.5, z: -10.5 }, { x: 19.5, z: 10.5 }, { x: -6.5, z: 11.5 }, { x: 6.5, z: -11.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -17.6, z: 0 }, { x: -17.6, z: -10.2 }, { x: -17.6, z: 10.2 }, { x: -7, z: -11.2 }, { x: -8.6, z: 7.6 }, { x: -4.6, z: -1.6 }, { x: -12.6, z: 4.4 }]),
  powerSpots: symPts([{ x: 0, z: 2.4 }, { x: -12, z: -5 }, { x: -6.6, z: 11.2 }]),
  practice: { x: -10, z: 3.5 },
};

// ---------------------------------------------------------------- Wrestling ring

/**
 * The Bull (yusef 2026-11-30: a stage hazard, a big wrestler charging across at full speed,
 * flattening anyone in his path; 2026-12-02: every 30 s was too rare, now every 10 s). He storms
 * down one lane, then 10 s later back along the other: the second run is the first one turned 180
 * degrees, so over a match both sides face the same. Off the mat he loops far out of sight, which
 * is what spaces the runs. The lane lights up 2.2 s before each run (render/maps/ring.ts).
 */
export const BULL_Z = 2.18; // his two lanes, z = +BULL_Z (running +x) and -BULL_Z (running -x)
export const BULL_SPEED = 17; // m/s: a full charge, across the mat in about 2 s (was 11, read as a jog)
export const BULL_EVERY = 10 * 60; // ticks between charges
export const BULL_FIRST = 180 + BULL_EVERY; // the first charge: 10 s after the 3 s countdown
const BULL_IN = 22; // the lane runs from x = -22 to 22, past the ropes at 18
const BULL_OUT = 22 + ((2 * BULL_EVERY / 60) * BULL_SPEED - 4 * BULL_IN - 4 * BULL_Z) / 4; // the loop out of sight
export const BULL: MoverDef = {
  kind: 'bull', len: 1.5, wid: 1.3, h: 2.3, closed: true, bump: 1.3, variant: 0,
  path: [
    { x: -BULL_IN, z: BULL_Z }, { x: BULL_IN, z: BULL_Z }, { x: BULL_OUT, z: BULL_Z }, { x: BULL_OUT, z: -BULL_Z },
    { x: BULL_IN, z: -BULL_Z }, { x: -BULL_IN, z: -BULL_Z }, { x: -BULL_OUT, z: -BULL_Z }, { x: -BULL_OUT, z: BULL_Z },
  ],
  period: 2 * BULL_EVERY,
  // First charge at BULL_FIRST, then every 10 s. Until BULL_EVERY he waits out of sight
  // (otherwise the run on the other beat would come right as the countdown ends).
  offset: 2 * BULL_EVERY - BULL_FIRST,
  from: BULL_EVERY,
};

const RING: MapDef = {
  id: 'ring', name: 'Wrestling Ring', big: 1.35, width: 36, depth: 24,
  boxes: sym([
    { x: 0, z: 0, w: 2.4, d: 1.2, h: 1.6, kind: 'tablepile' },
    { x: -6, z: -4.4, w: 2.1, d: 0.8, h: 1.6, kind: 'table' },
    { x: -10.4, z: 4.8, w: 0.8, d: 2.1, h: 1.6, kind: 'tablev' },
    { x: -3.6, z: 5, w: 1.7, d: 1.0, h: 2.6, kind: 'ladder' },
    { x: -13.4, z: -5.6, w: 1.6, d: 1.3, h: 1.5, kind: 'steps' },
    { x: -9.6, z: -8.4, w: 1.0, d: 1.0, h: 1.6, kind: 'chairs' },
    { x: -2.8, z: -8.6, w: 3, d: 0.9, h: 1.6, kind: 'announce' },
    { x: -15.6, z: 6.8, w: 1.0, d: 1.0, h: 1.6, kind: 'chairs' },
  ]),
  movers: [BULL],
  duel: duelAt(14.8),
  corners: [{ x: -16.5, z: -6.5 }, { x: 16.5, z: 6.5 }, { x: -1.5, z: -10.5 }, { x: 1.5, z: 10.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -14.8, z: 0 }, { x: -14.6, z: -8.6 }, { x: -14.6, z: 8.6 }, { x: -6.4, z: -10 }, { x: -7.4, z: 0 }, { x: 0, z: -4.4 }, { x: -12.6, z: 9.8 }]),
  powerSpots: symPts([{ x: 0, z: -4.2 }, { x: -9.2, z: 0 }, { x: -6.4, z: 9.6 }]),
  practice: { x: -12, z: 0 },
};

// ---------------------------------------------------------------- Airport (inside the terminal)

/**
 * Inside the terminal (yusef, 2026-11-30: indoors, not the apron). A security checkpoint in the
 * middle, gate seating, check-in desks, duty free, big columns. Two electric passenger carts
 * loop the concourse, half a lap apart so the map is symmetric at every tick.
 */
const CART_PATH: P[] = [
  { x: -7.5, z: -6.6 }, { x: 7.5, z: -6.6 }, { x: 9.2, z: -4.9 }, { x: 9.2, z: 4.9 },
  { x: 7.5, z: 6.6 }, { x: -7.5, z: 6.6 }, { x: -9.2, z: 4.9 }, { x: -9.2, z: -4.9 },
];
const CART_LEN = 2 * 15 + 2 * 9.8 + 4 * Math.SQRT2 * 1.7;
const CART_PERIOD = Math.round((CART_LEN / 2.6) * 60); // 2.6 m/s, beeping
const carts: MoverDef[] = [0, 1].map((k): MoverDef => ({
  kind: 'buggy', len: 2.8, wid: 1.4, h: 1.6, path: CART_PATH, closed: true, period: CART_PERIOD,
  offset: k * Math.round(CART_PERIOD / 2), variant: k, bump: 1,
}));

const AIRPORT: MapDef = {
  id: 'airport', name: 'Airport', big: 1.15, width: 46, depth: 28,
  boxes: sym([
    { x: -2.6, z: 0, w: 3.2, d: 0.9, h: 1.5, kind: 'xray' },
    { x: -5.2, z: -3.4, w: 1.2, d: 1.2, h: 5, kind: 'pillar' },
    { x: -3.8, z: 3.2, w: 4.0, d: 1.4, h: 1.5, kind: 'seats' },
    { x: -14.8, z: -9.6, w: 4.4, d: 1.2, h: 1.5, kind: 'checkin' },
    { x: -14.2, z: 0.2, w: 1.2, d: 1.2, h: 5, kind: 'pillar' },
    { x: -19.6, z: -6.4, w: 0.8, d: 3, h: 1.9, kind: 'shelves' },
    { x: -4.4, z: -10.6, w: 1.6, d: 0.9, h: 1.5, kind: 'bags' },
    { x: -15.2, z: 7.6, w: 4.4, d: 1.4, h: 1.5, kind: 'seats' },
    { x: -8.6, z: 11.2, w: 2.4, d: 0.9, h: 1.5, kind: 'planter' },
  ]),
  movers: carts,
  duel: duelAt(19.2),
  corners: [{ x: -21.5, z: -8.5 }, { x: 21.5, z: 8.5 }, { x: -6.5, z: 12.5 }, { x: 6.5, z: -12.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -19.2, z: 0 }, { x: -19.2, z: -11 }, { x: -19.2, z: 11 }, { x: -12.2, z: -1.6 }, { x: 0, z: -11.6 }, { x: -3.6, z: -2.6 }, { x: -13.8, z: 12 }]),
  powerSpots: symPts([{ x: 0, z: -3 }, { x: -13.2, z: 3.6 }, { x: -7.4, z: -12 }]),
  practice: { x: -16.5, z: 3 },
};

// ---------------------------------------------------------------- Diner

/**
 * A spaced-out 90s diner (yusef, 2026-11-30; it was a coffee shop): a chrome counter in the
 * middle, high-backed vinyl booths along the windows, a jukebox, arcade cabinets, a pie case.
 * Every piece of cover stands at least chest high, so what stops a bullet looks like it would.
 */
const DINER: MapDef = {
  id: 'diner', name: 'Diner', big: 1.3, width: 34, depth: 22,
  boxes: sym([
    { x: 0, z: 0, w: 6, d: 1.2, h: 1.5, kind: 'counter' },
    { x: -1.6, z: -3.6, w: 2, d: 0.8, h: 1.5, kind: 'piecase' },
    { x: -11, z: -9.4, w: 3, d: 2, h: 1.5, kind: 'booth' },
    { x: -5.4, z: -9.4, w: 3, d: 2, h: 1.5, kind: 'booth' },
    { x: -9.6, z: 5.6, w: 3, d: 2, h: 1.5, kind: 'booth' },
    { x: -10.6, z: -4.4, w: 0.9, d: 2.4, h: 1.5, kind: 'planter' },
    { x: -14.8, z: -4.2, w: 1.1, d: 0.8, h: 1.7, kind: 'jukebox' },
    { x: -5.6, z: 1.2, w: 0.9, d: 2.0, h: 1.9, kind: 'arcade' },
    { x: -15.4, z: 9.4, w: 0.9, d: 0.9, h: 1.6, kind: 'plant' },
  ]),
  duel: duelAt(14.6),
  corners: [{ x: -15.5, z: -9.5 }, { x: 15.5, z: 9.5 }, { x: -6.5, z: 9.5 }, { x: 6.5, z: -9.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -14.6, z: 0 }, { x: -14.4, z: -7.4 }, { x: -14.4, z: 7.4 }, { x: -8.2, z: -7 }, { x: -1, z: 8.6 }, { x: -8.4, z: 1.6 }, { x: -4.2, z: -6 }]),
  powerSpots: symPts([{ x: 0, z: -1.8 }, { x: -8.2, z: -1.4 }, { x: -13.2, z: 7.4 }]),
  practice: { x: -12, z: 0.4 },
};

// ---------------------------------------------------------------- Slums

const SLUMS: MapDef = {
  id: 'slums', name: 'Slums', big: 1.15, width: 42, depth: 27,
  boxes: sym([
    { x: -3.2, z: -3.8, w: 4, d: 3, h: 2.8, kind: 'shack', },
    { x: -9.4, z: 2.4, w: 3.4, d: 4, h: 3.1, kind: 'shack2' },
    { x: -14.6, z: -6.2, w: 4, d: 3, h: 2.6, kind: 'shack3' },
    { x: -8, z: -9.8, w: 3.6, d: 3, h: 3.0, kind: 'shack2' },
    { x: -15.6, z: 8.8, w: 3.2, d: 3, h: 2.7, kind: 'shack' },
    { x: -3.4, z: 9.4, w: 3, d: 2.4, h: 2.6, kind: 'shack3' },
    { x: -6.6, z: -1.4, w: 1.1, d: 1.1, h: 1.5, kind: 'barrel' },
    { x: -11.6, z: 6.2, w: 3.2, d: 0.3, h: 1.6, kind: 'tinwall' },
    { x: -19.4, z: -2.2, w: 1.0, d: 1.0, h: 1.5, kind: 'barrel' },
  ]),
  duel: duelAt(17.6),
  corners: [{ x: -19.5, z: -10 }, { x: 19.5, z: 10 }, { x: -6.5, z: 12 }, { x: 6.5, z: -12 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -17.6, z: 0 }, { x: -18.2, z: -11.2 }, { x: -18.2, z: 11.2 }, { x: -11.4, z: -11.6 }, { x: -6.4, z: 6.4 }, { x: -0.4, z: -0.2 }, { x: -12.8, z: 2.6 }]),
  powerSpots: symPts([{ x: 0, z: 0 }, { x: -11.4, z: -3.4 }, { x: -9.6, z: 11.8 }]),
  practice: { x: -6.5, z: 10.5 },
};

// ---------------------------------------------------------------- Train roof

/**
 * Two freight trains side by side, flat out. Each car's roof is 5.6 m wide; between the two
 * trains is a 3.2 m drop with planks across in three places, and between cars a narrow
 * coupling. Symmetric under a 180 degree turn (one train's car gaps are the other's mirrored).
 */
const TRAIN_W = 48, TRAIN_D = 14.4;
const trainWalk = (() => {
  const hx = TRAIN_W / 2, hz = TRAIN_D / 2;
  const r: { x0: number; x1: number; z0: number; z1: number }[] = [];
  const gapsA = [-15, -3, 9]; // car gaps on the train at -z; the +z train has them at -x
  for (const [side, gaps] of [[-1, gapsA], [1, gapsA.map((g) => -g)]] as const) {
    const z0 = side < 0 ? -hz : 1.6, z1 = side < 0 ? -1.6 : hz;
    const cuts = [-hx, ...[...gaps].sort((a, b) => a - b), hx];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = i === 0 ? cuts[i] : cuts[i] + 0.6, b = i + 1 === cuts.length - 1 ? cuts[i + 1] : cuts[i + 1] - 0.6;
      r.push({ x0: a, x1: b, z0, z1 });
    }
    // The coupling across each gap, down the middle of the car.
    const mid = (z0 + z1) / 2;
    for (const g of gaps) r.push({ x0: g - 0.7, x1: g + 0.7, z0: mid - 0.75, z1: mid + 0.75 });
  }
  for (const x of [-11, 0, 11]) r.push({ x0: x - 0.85, x1: x + 0.85, z0: -1.7, z1: 1.7 }); // planks
  return r;
})();

const TRAIN: MapDef = {
  id: 'train', name: 'Train', width: TRAIN_W, depth: TRAIN_D,
  boxes: sym([
    { x: -9, z: -4.4, w: 6, d: 2.6, h: 2.6, kind: 'container' },
    { x: -20.4, z: -3.4, w: 1.3, d: 1.3, h: 1.7, kind: 'crate' },
    { x: 3.2, z: -5.4, w: 1.3, d: 1.3, h: 1.7, kind: 'crate' },
    { x: 15.4, z: -4.6, w: 2.6, d: 1.6, h: 1.7, kind: 'crate2' },
  ]),
  holes: holesFrom(trainWalk, TRAIN_W, TRAIN_D),
  duel: [{ x: -20.6, z: -5.4, aim: 0 }, { x: 20.6, z: 5.4, aim: Math.PI }],
  corners: [{ x: -6.5, z: 3.3 }, { x: 6.5, z: -3.3 }, { x: 20.5, z: -5.7 }, { x: -20.5, z: 5.7 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -20.6, z: -5.4 }, { x: 20.6, z: -5.4 }, { x: -12.8, z: -2.6 }, { x: -5.8, z: -6.2 }, { x: 1.4, z: -2.6 }, { x: 12, z: -6.2 }, { x: 6.4, z: -4.4 }]),
  powerSpots: symPts([{ x: 0, z: 0 }, { x: -9, z: -2.4 }, { x: 18.6, z: -2.6 }]),
  practice: { x: -12, z: 4.4 },
};

// ---------------------------------------------------------------- Top of a plane in flight

/**
 * The top of a big jet in flight: the fuselage nose to tail along x (nose at +x), swept wings,
 * the tail's stabilizers. Mirrored left wing to right (not turned: a plane has a front), so
 * the duel starts wingtip to wingtip, across the fuselage.
 */
const SKY_W = 44, SKY_D = 30;
/**
 * A swept surface between root (z0) and tip (z1): its leading and trailing edges at the root and
 * the tip. The renderer draws exactly this outline, and the walkable part is the same outline cut
 * into thin strips, so the edge you see is the edge you stop at (no stair-step walls on the wings).
 */
export interface Swept { z0: number; z1: number; lead0: number; lead1: number; trail0: number; trail1: number }
export const SKY_WING: Swept = { z0: 2.4, z1: 14.2, lead0: 6.4, lead1: -1.2, trail0: -3.8, trail1: -7.6 };
export const SKY_TAIL: Swept = { z0: 2.4, z1: 7.6, lead0: -14.4, lead1: -17.6, trail0: -19.8, trail1: -20.6 };
function sweptStrips(w: Swept, side: number, step = 0.3) {
  const r: { x0: number; x1: number; z0: number; z1: number }[] = [];
  const at = (a: number, b: number, z: number) => a + (b - a) * ((z - w.z0) / (w.z1 - w.z0));
  for (let z = w.z0; z < w.z1 - 1e-6; z += step) {
    const za = z, zb = Math.min(w.z1, z + step);
    const x0 = Math.max(at(w.trail0, w.trail1, za), at(w.trail0, w.trail1, zb));
    const x1 = Math.min(at(w.lead0, w.lead1, za), at(w.lead0, w.lead1, zb));
    const q = (v: number) => Math.round(v * 1000) / 1000;
    r.push({ x0: q(x0), x1: q(x1), z0: q(Math.min(side * za, side * zb)), z1: q(Math.max(side * za, side * zb)) });
  }
  return r;
}
const skyWalk = (() => {
  const r: { x0: number; x1: number; z0: number; z1: number }[] = [
    { x0: -20, x1: 16.5, z0: -2.6, z1: 2.6 }, // fuselage
    { x0: 16.5, x1: 19.4, z0: -1.8, z1: 1.8 }, // the nose narrows
    { x0: 19.4, x1: 21, z0: -0.9, z1: 0.9 },
  ];
  for (const s of [-1, 1]) r.push(...sweptStrips(SKY_WING, s), ...sweptStrips(SKY_TAIL, s));
  return r;
})();

/**
 * The same floor as convex pieces for walking (yusef 2026-12-02: running around the plane felt
 * wonky; the strips' stair-stepped edges snagged you). You slide along a swept edge in one smooth
 * line. Each wing piece starts inside the fuselage, so they join without a seam.
 */
function sweptPiece(w: Swept, side: number, root = 1.8): WalkPoly {
  const at = (a: number, b: number, z: number) => a + (b - a) * ((z - w.z0) / (w.z1 - w.z0));
  return {
    pts: [{ x: at(w.lead0, w.lead1, root), z: side * root }, { x: w.lead1, z: side * w.z1 }, { x: w.trail1, z: side * w.z1 }, { x: at(w.trail0, w.trail1, root), z: side * root }],
    air: [true, true, true, false],
  };
}
export const SKY_FUSELAGE = [[-20, -2.6], [16.5, -2.6], [19.4, -1.8], [21, -0.9], [21, 0.9], [19.4, 1.8], [16.5, 2.6], [-20, 2.6]] as const;
const skyFloor: WalkPoly[] = [
  { pts: SKY_FUSELAGE.map(([x, z]) => ({ x, z })), air: SKY_FUSELAGE.map(() => true) },
  ...[-1, 1].flatMap((s) => [sweptPiece(SKY_WING, s), sweptPiece(SKY_TAIL, s)]),
];

const SKYJACK: MapDef = {
  id: 'skyjack', name: 'Airplane', width: SKY_W, depth: SKY_D, symmetry: 'mirrorZ',
  boxes: sym([
    { x: -18.6, z: 0, w: 3.6, d: 0.7, h: 4.2, kind: 'tailfin' },
    { x: -7.6, z: 0, w: 2.6, d: 1.8, h: 1.6, kind: 'dome' },
    { x: 1.2, z: -6.2, w: 3.4, d: 1.5, h: 1.5, kind: 'engine' },
    { x: 9.6, z: -1.2, w: 1.5, d: 1.5, h: 1.7, kind: 'crate' },
    { x: 13.6, z: 1.3, w: 1.3, d: 1.3, h: 1.6, kind: 'crate' },
    { x: -16.8, z: -5, w: 1.2, d: 1.2, h: 1.6, kind: 'crate' },
    { x: 3.8, z: 0, w: 1.0, d: 1.0, h: 1.6, kind: 'antenna' },
    { x: -1.4, z: -10.2, w: 1.2, d: 1.2, h: 1.6, kind: 'crate' }, // cover out on the wings (2026-12-02)
  ], flipZ),
  holes: holesFrom(skyWalk, SKY_W, SKY_D), // bots and power-up spots; players use `walk`
  walk: skyFloor,
  duel: [{ x: -3.4, z: -12.6, aim: Math.PI / 2 }, { x: -3.4, z: 12.6, aim: -Math.PI / 2 }],
  corners: [{ x: -18.5, z: -6.5 }, { x: -18.5, z: 6.5 }, { x: 0.5, z: -8.5 }, { x: 0.5, z: 8.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -3.4, z: -12.6 }, { x: 1.4, z: -8 }, { x: -17.4, z: -3.4 }, { x: 18.6, z: 0.9 }, { x: 4, z: -3.8 }, { x: -11.6, z: -1.6 }, { x: 11.6, z: -1.8 }], flipZ),
  powerSpots: symPts([{ x: 0, z: -1.6 }, { x: -2, z: -8.6 }, { x: 15.2, z: -1 }, { x: -12.8, z: 1.6 }], flipZ),
  practice: { x: -12, z: 1.2 },
};

// ---------------------------------------------------------------- Firing Range

/**
 * Military firing range (yusef, 2026-11-30): the Arena's layout dressed as an army range. Every
 * Blitz starts here. Sandbags, Hesco walls, ammo crates and fuel drums stand where the Arena's
 * blocks do. Nothing low: everything that stands on the field blocks shots and looks it (yusef,
 * 2026-12-01). Night, floodlights and holo targets: a dark, advanced-warfare look.
 */
const RANGE: MapDef = {
  id: 'range', name: 'Firing Range', width: 40, depth: 25,
  boxes: sym([
    { x: 0, z: 0, w: 2.5, d: 2.5, h: 1.6, kind: 'bunker' },
    { x: -9, z: -5, w: 2, d: 4, h: 1.6, kind: 'ammo' },
    { x: -9, z: 6, w: 4, d: 1.5, h: 1.6, kind: 'hesco' },
    { x: 0, z: -9, w: 6, d: 1.2, h: 1.6, kind: 'sandbags' },
    { x: -14, z: -9, w: 2, d: 2, h: 1.6, kind: 'drums' },
  ]),
  duel: duelAt(16),
  corners: [{ x: -18.5, z: -9 }, { x: 18.5, z: 9 }, { x: -5.5, z: 11 }, { x: 5.5, z: -11 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -16, z: 0 }, { x: -16, z: -9 }, { x: -16, z: 9 }, { x: -6, z: -10 }, { x: -6, z: 10 }, { x: -4, z: 4 }, { x: -12, z: 1 }]),
  powerSpots: symPts([{ x: 0, z: 4.6 }, { x: -12.5, z: -3 }]),
  practice: { x: -11.5, z: 2 },
};


// ---------------------------------------------------------------- 8 Ball map, was Pool Hall (on the table)

/**
 * The top of a pool table (yusef 2026-12-01: "an 8-ball map"), the 8-Ball and Pool Brawl felt
 * as a regular map. You're tiny; the balls are 1.6 m boulders and the cover. Every few seconds
 * an unseen cue strikes one (or a mirrored pair): its whole route lights up on the felt and the
 * cue lines up behind it for two seconds, then it's sent rolling, banks off the cushions and
 * slows to a stop. A rolling ball kills (every mover kills; -1 in Blitz), a resting one is cover.
 *
 * Every roll is worked out here, once, as keys (MoverDef.keys), so the balls are a pure function
 * of the tick like every other mover. Most strikes hit a pair of balls, each the other's turn by
 * 180 degrees, at the same moment; the 8 rolls alone, out one way and back, then out the other
 * way and back, so over a cycle both halves of the table face the same.
 */
export const POOL_HALL = {
  width: 40, depth: 22,
  ball: 0.8, // radius
  speed: 15, // m/s off the cue; it slows evenly to a stop where the roll ends
  every: 7 * 60, // ticks between strikes
  warn: 2 * 60, // the route lights up and the cue lines up this long before the strike
  first: 7 * 60, // the first strike: 4 s after the countdown
  strikes: 8, // the cycle: 8 strikes, then it all starts over (every ball back where it began)
};

/** A roll from `from` along `dir` for `dist` meters, off the cushions: the corners of its route. */
export function poolRoll(from: P, dir: P, dist: number, width = POOL_HALL.width, depth = POOL_HALL.depth, r = POOL_HALL.ball): { pts: P[]; at: number[] } {
  const ax = width / 2 - r, az = depth / 2 - r;
  const l = Math.sqrt(dir.x * dir.x + dir.z * dir.z);
  let x = from.x, z = from.z, dx = dir.x / l, dz = dir.z / l, left = dist, done = 0;
  const pts: P[] = [{ x, z }], at: number[] = [0];
  while (left > 1e-9) {
    const tx = dx > 0 ? (ax - x) / dx : dx < 0 ? (-ax - x) / dx : Infinity;
    const tz = dz > 0 ? (az - z) / dz : dz < 0 ? (-az - z) / dz : Infinity;
    const t = Math.min(tx, tz, left);
    x += dx * t; z += dz * t; left -= t; done += t;
    pts.push({ x, z }); at.push(done);
    if (left > 1e-9) { if (tx <= tz) dx = -dx; if (tz <= tx) dz = -dz; }
  }
  return { pts, at };
}

interface PoolBallDef { n: number; start: P; rolls: { strike: number; pts: P[]; at: number[] }[] }

/** One strike out, and later the same route back (so the ball ends up where it started). */
function outAndBack(start: P, dir: P, dist: number, out: number, back: number) {
  const o = poolRoll(start, dir, dist);
  const total = o.at[o.at.length - 1];
  return [{ strike: out, ...o }, { strike: back, pts: [...o.pts].reverse(), at: [...o.at].reverse().map((a) => total - a) }];
}
const rotRolls = (rs: PoolBallDef['rolls']) => rs.map((r) => ({ ...r, pts: r.pts.map(rot) }));

/** Keys for a ball: still until each strike, then rolling, slowing evenly to rest. */
function poolKeys(b: PoolBallDef): { keys: NonNullable<MoverDef['keys']>; hits: NonNullable<MoverDef['hits']> } {
  const { every, speed } = POOL_HALL;
  const q = (v: number) => Math.round(v * 1000) / 1000 || 0;
  const keys: NonNullable<MoverDef['keys']> = [{ t: 0, x: b.start.x, z: b.start.z }];
  const hits: NonNullable<MoverDef['hits']> = [];
  for (const r of [...b.rolls].sort((u, v) => u.strike - v.strike)) {
    const t0 = r.strike * every;
    const dist = r.at[r.at.length - 1];
    const T = (2 * dist / speed) * 60; // ticks: it covers dist slowing evenly from `speed` to 0
    const along = (tau: number) => dist * (1 - (1 - tau / T) * (1 - tau / T));
    const point = (s: number): P => {
      for (let i = 1; i < r.pts.length; i++) {
        if (s <= r.at[i] || i === r.pts.length - 1) {
          const a = r.pts[i - 1], c = r.pts[i], k = r.at[i] > r.at[i - 1] ? Math.min(1, (s - r.at[i - 1]) / (r.at[i] - r.at[i - 1])) : 1;
          return { x: a.x + (c.x - a.x) * k, z: a.z + (c.z - a.z) * k };
        }
      }
      return r.pts[r.pts.length - 1];
    };
    if (keys[keys.length - 1].t < t0) keys.push({ t: t0, x: q(r.pts[0].x), z: q(r.pts[0].z) });
    hits.push({ t: t0, speed, cue: true });
    const taus: number[] = [];
    for (let tau = 3; tau < T; tau += 3) taus.push(tau);
    for (let i = 1; i < r.pts.length - 1; i++) {
      const tau = T * (1 - Math.sqrt(1 - r.at[i] / dist)); // when it reaches the cushion
      taus.push(tau);
      hits.push({ t: Math.round(t0 + tau), speed: speed * (1 - tau / T), cue: false });
    }
    taus.sort((u, v) => u - v);
    for (const tau of taus) { const p = point(along(tau)); keys.push({ t: t0 + tau, x: q(p.x), z: q(p.z) }); }
    const end = r.pts[r.pts.length - 1];
    keys.push({ t: t0 + Math.ceil(T), x: q(end.x), z: q(end.z) });
  }
  return { keys, hits };
}

const half = { x: 0, z: 0 };
void half;
// The 8: out one way and back, then out the other way and back.
const EIGHT_DIR = { x: 0.8, z: -0.6 }, EIGHT_DIST = 26;
const eightOut = poolRoll({ x: 0, z: 0 }, EIGHT_DIR, EIGHT_DIST);
const eightRolls = [...outAndBack({ x: 0, z: 0 }, EIGHT_DIR, EIGHT_DIST, 1, 3), ...rotRolls(outAndBack({ x: 0, z: 0 }, EIGHT_DIR, EIGHT_DIST, 5, 7))];
void eightOut;
const pairA = outAndBack({ x: -16, z: -8.8 }, { x: 1, z: 0 }, 24, 0, 4);
const pairB = outAndBack({ x: -4, z: -4.5 }, { x: -0.5, z: 0.866 }, 22, 2, 6);
export const POOL_BALLS: PoolBallDef[] = [
  { n: 8, start: { x: 0, z: 0 }, rolls: eightRolls },
  { n: 3, start: pairA[0].pts[0], rolls: pairA }, { n: 11, start: rot(pairA[0].pts[0]), rolls: rotRolls(pairA) },
  { n: 2, start: pairB[0].pts[0], rolls: pairB }, { n: 10, start: rot(pairB[0].pts[0]), rolls: rotRolls(pairB) },
];

const poolMovers: MoverDef[] = POOL_BALLS.map((b) => {
  const r = POOL_HALL.ball;
  return {
    kind: b.n === 8 ? 'eightball' : 'ball', variant: b.n, len: 2 * r, wid: 2 * r, h: 2 * r,
    path: [b.start], closed: true, period: POOL_HALL.strikes * POOL_HALL.every,
    // Strike 0 lands at tick `first`; until the warning before it everything sits still.
    offset: -POOL_HALL.first, from: POOL_HALL.first - POOL_HALL.warn - 60, bump: 1.1,
    ...poolKeys(b),
  };
});

/** Pockets: you can't step in (they're drops); the four corners and the middle of each long rail. */
const POCKET_C = 1.7, POCKET_S = { w: 2.6, d: 1.1 };
const POOL: MapDef = {
  id: 'pool', name: '8 Ball', width: POOL_HALL.width, depth: POOL_HALL.depth,
  // Giant bar clutter left on the felt: a chalk cube and a stack of quarters on each side.
  boxes: sym([
    { x: -11, z: -1.5, w: 1.6, d: 1.6, h: 1.6, kind: 'chalk' },
    { x: -15.5, z: -4.5, w: 1.8, d: 1.8, h: 2.0, kind: 'coins' },
  ]),
  holes: sym([
    { x: -20 + POCKET_C / 2, z: -11 + POCKET_C / 2, w: POCKET_C, d: POCKET_C, h: 0, kind: 'pocket' },
    { x: 20 - POCKET_C / 2, z: -11 + POCKET_C / 2, w: POCKET_C, d: POCKET_C, h: 0, kind: 'pocket' },
    { x: 0, z: -11 + POCKET_S.d / 2, w: POCKET_S.w, d: POCKET_S.d, h: 0, kind: 'pocket' },
  ]),
  movers: poolMovers,
  duel: duelAt(16),
  corners: [{ x: -18, z: -5 }, { x: 18, z: 5 }, { x: 2.5, z: -5.2 }, { x: -2.5, z: 5.2 }], // an open table: one pair can see each other (the resting balls hide more)
  respawns: symPts([{ x: -16, z: 0 }, { x: -18, z: -5 }, { x: -13, z: 2.5 }, { x: -9, z: -5 }, { x: -0.5, z: -4.5 }, { x: 2.5, z: -5.2 }]),
  powerSpots: symPts([{ x: 1.5, z: -3.5 }, { x: -12, z: -6 }]),
  practice: { x: -14, z: 3 },
};

export const THEMED_MAPS: MapDef[] = [RANGE, BARN, FOREST, HIGHWAY, HIGHRISE, CONCERT, RING, AIRPORT, DINER, SLUMS, TRAIN, SKYJACK, POOL];
