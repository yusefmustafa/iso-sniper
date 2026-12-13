import type { MapDef } from './arena';
import { dcos, dhypot, dsin } from './dmath';
import type { Box, MoverDef } from './types';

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
 * Farmyard (yusef, 2026-11-30): tractors and hay out in the open, a farmer zigzagging his tractor across the front. The barn is a small
 * hideout on the far edge with one door, to slip into and camp. Mirrored left to right, so the
 * barn sits once, in the middle of the back edge.
 */
// The horses are gone (yusef 2026-12-02): a farmer drives his tractor back and forth across the
// front of the yard in a zigzag instead, and it kills you if it runs you down. The zigzag is its own
// mirror image, so the way back is the way out mirrored: over a run both halves of the yard see it the same.
const ZIG: P[] = [-15, -10, -5, 0, 5, 10, 15].map((x, i) => ({ x, z: i % 2 ? 11.4 : 8.2 }));
export const TRACTOR_ROUTE: P[] = [...ZIG, ...ZIG.slice(1, -1).reverse()];
const TRACTOR_LEN = TRACTOR_ROUTE.reduce((s, p, i) => { const q = TRACTOR_ROUTE[(i + 1) % TRACTOR_ROUTE.length]; return s + dhypot(q.x - p.x, q.z - p.z); }, 0);
export const TRACTOR_SPEED = 3.6; // m/s: a walk is 4.7, so you can step out of its way
const tractors: MoverDef[] = [{ kind: 'farmer', len: 3.2, wid: 1.8, h: 2.2, closed: true, period: Math.round((TRACTOR_LEN / TRACTOR_SPEED) * 60), offset: 0, variant: 0, bump: 1, path: TRACTOR_ROUTE }];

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
  movers: tractors,
  duel: [{ x: -17.6, z: -1.2, aim: 0 }, { x: 17.6, z: -1.2, aim: Math.PI }],
  corners: [{ x: -17.5, z: 5.5 }, { x: 17.5, z: 5.5 }, { x: -13.5, z: -11.5 }, { x: 13.5, z: -11.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -17.6, z: -1.2 }, { x: -17.6, z: -10.6 }, { x: -17.6, z: 6.2 }, { x: -7.2, z: -8.8 }, { x: -7.6, z: 1.2 }, { x: -1.8, z: 3.4 }, { x: -12.8, z: 6.4 }, { x: 0, z: -10.6 }], flipX),
  powerSpots: symPts([{ x: 0, z: -11.4 }, { x: 0, z: 3.2 }, { x: -13.2, z: -3.6 }, { x: -2.4, z: 5.4 }], flipX), // the last was on the tractor's run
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
  z: (x: number, s = 1) => s * CREEK.amp * dsin((Math.PI * (x / s)) / CREEK.len),
  slope: (x: number, s = 1) => ((CREEK.amp * Math.PI) / CREEK.len) * dcos((Math.PI * (x / s)) / CREEK.len),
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
 * An interstate pile-up (yusef 2026-12-04: "more like an interstate accident with some cars speeding
 * by"). The middle lanes are a wreck field (a jackknifed semi, a car on its roof, a rear-ender, spilled
 * cargo) while the outer lanes stay open and traffic still screams through them: per lane, every
 * HIGHWAY_TRAFFIC.lap ticks, a pair of cars nose to tail and then a truck, at 26 m/s. Cars and lanes run
 * opposite ways in step, so the map stays symmetric. A vehicle is telegraphed: its headlights wash down
 * the lane and glare at the edge it comes in from (render/maps/highway.ts), and you hear it coming
 * (MoverDef.sounds). Getting hit kills you, and in Blitz costs you a point.
 */
export const HIGHWAY_LANE_Z = 9.6;
const ROAD_END = 156; // the path runs from -156 to 156: 312 m
export const HIGHWAY_SPEED = 26;
const LANE_PERIOD = Math.round(((2 * ROAD_END) / HIGHWAY_SPEED) * 60); // 720 ticks: 12 s a lap
/** The lead car, its tailgater 0.9 s behind it, and the truck half a lap later (ticks behind the lead). */
const PLATOON = [{ kind: 'car', lag: 0, v: 0 }, { kind: 'car', lag: 54, v: 1 }, { kind: 'truck', lag: LANE_PERIOD / 2, v: 0 }];
/** Ticks into a vehicle's run when it reaches the arena edge (four-player size): the swell of its engine leads that a little. */
const ENTER = Math.round(((ROAD_END - 22) / HIGHWAY_SPEED) * 60);
const traffic: MoverDef[] = PLATOON.flatMap((v) => {
  const len = v.kind === 'truck' ? 6.4 : 4.3;
  const base = {
    kind: v.kind, len, wid: 2, h: v.kind === 'truck' ? 2.6 : 1.5, closed: false, period: LANE_PERIOD, offset: (LANE_PERIOD - v.lag) % LANE_PERIOD, variant: v.v, bump: 1,
    // Heard: a lead car or the truck roaring up the lane (once per lane pair: both lanes run in step).
    ...(v.v === 0 ? { sounds: [{ t: ENTER - 40, what: v.kind === 'truck' ? 'truckPass' as const : 'carPass' as const }] } : {}),
  };
  return [
    { ...base, path: [{ x: ROAD_END, z: -HIGHWAY_LANE_Z }, { x: -ROAD_END, z: -HIGHWAY_LANE_Z }] },
    { ...base, path: [{ x: -ROAD_END, z: HIGHWAY_LANE_Z }, { x: ROAD_END, z: HIGHWAY_LANE_Z }], sounds: undefined },
  ];
});

const HIGHWAY: MapDef = {
  id: 'highway', name: 'Highway', big: 1.3, width: 44, depth: 26,
  boxes: sym([
    { x: 0, z: 0, w: 5, d: 0.6, h: 1.6, kind: 'barrier' }, // a median barrier shoved across the lanes
    { x: -5.4, z: -4.4, w: 4.3, d: 2, h: 1.6, kind: 'flipped' }, // a car on its roof, burning
    { x: 6, z: -4.9, w: 7, d: 2.5, h: 2.9, kind: 'trailer' }, // the jackknifed semi's trailer (doors toward the middle),
    { x: 10.7, z: -6, w: 2.4, d: 3.3, h: 2.4, kind: 'cab' }, // and its cab, folded off the front toward the traffic
    { x: -12.2, z: -5.4, w: 4.3, d: 2, h: 1.6, kind: 'wreck' }, // the rear-ender, crumpled into the pile
    { x: 13, z: -1.4, w: 1.6, d: 1.6, h: 1.6, kind: 'cargo' }, // pallets spilled out where the trailer's side split
  ]),
  movers: traffic,
  duel: duelAt(18.5),
  corners: [{ x: -20.5, z: -3.5 }, { x: 20.5, z: 3.5 }, { x: -1.5, z: 5.5 }, { x: 1.5, z: -5.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -18.5, z: 0 }, { x: -18.5, z: -6.6 }, { x: -18.5, z: 6.6 }, { x: -11, z: -12 }, { x: -9.6, z: 2.4 }, { x: -1, z: -2.4 }, { x: 2, z: -11.8 }]),
  powerSpots: symPts([{ x: 0, z: -2.2 }, { x: -14.4, z: -2.2 }, { x: -6, z: 12 }]),
  powerPads: symPts([{ x: 0, z: -2.2 }]), // the two power-up pads (yusef 2026-12-05)
  practice: { x: -11.5, z: 2 },
};

// ---------------------------------------------------------------- Highrise (rooftop)

/**
 * The helicopter crash (yusef 2026-12-02, replacing the crane): the helicopter circling the tower
 * loses its tail rotor, spirals in and crash-lands on the helipad in the middle, HELI.crash ticks
 * into each round (the 3 s countdown and 20 s of play). The wreck skids to a stop on the pad and
 * stays there as round cover for the rest of the round. Landing on you kills you; the pad flashes
 * red for HELI.warn ticks before (render/maps/highrise.ts). What it kills on the way in is
 * the whole helipad, HELI.pad round its middle (yusef 2026-12-13: "Heli crash should take the entire heli pad"; was
 * 1.3x then 1.95x the wreck's box), the red ring drawn on its rim. A keyed mover that plays once a round
 * (MoverDef.once): off the map until the crash, then a short skid, then at rest (plain cover).
 */
export const HELI = { crash: 180 + 20 * 60, fall: 6 * 60, skid: 24, warn: 3 * 60, size: 4.2, pad: 7.6, from: { x: -1.2, z: 0 }, period: 6 * 60 * 60 * 60 };
const HELI_OFF = { x: 0, z: -80 }; // out past the far side, off the roof: where its box waits
export const HELI_WRECK: MoverDef = {
  kind: 'heli', len: HELI.size, wid: HELI.size, h: 2.4, closed: false, path: [], variant: 0, bump: 1.3, once: true, zone: { x: 0, z: 0, r: HELI.pad },
  period: HELI.period, offset: 0,
  // Heard: the stricken rotor as it starts spiralling in (HELI.fall before), then the crash.
  sounds: [{ t: HELI.crash - HELI.fall, what: 'heliFall' }, { t: HELI.crash, what: 'heliCrash' }],
  keys: [
    { t: 0, ...HELI_OFF },
    { t: HELI.crash - 1, ...HELI_OFF },
    { t: HELI.crash, ...HELI.from }, // it hits the pad,
    { t: HELI.crash + HELI.skid, x: 0, z: 0 }, // skids to the middle,
    { t: HELI.period - 1, x: 0, z: 0 }, // and lies there for the rest of the round
  ],
};

/**
 * Rubble thrown clear by the crash (yusef 2026-12-13: "make the helicopter rubble also scatter to
 * introduce more barriers... on the heli pad specifically"): two pairs of big pieces, each turned
 * 180 degrees from its partner so both sides get the same cover, land on the helipad outside the
 * wreck `at` ticks after it hits and stay as round cover (1.6 m tall: blocks you and shots). They
 * never shove or kill (the red ring is the whole kill zone), and they keep clear of the power-up
 * pads and spots and the respawns. Variant 0/2: a torn-off fuselage panel / the tail; 1/3: the engine.
 * They break off the moment it hits and fall out of it onto the pad (yusef 2026-12-13: "Barriers should
 * fall out of the heli as soon as it hits the ground... even if engulfed in the flame"), landing 0.3-0.5 s later.
 */
export const HELI_RUBBLE = [
  { x: 3.8, z: 4.2, len: 2.4, wid: 0.8, at: 20, variant: 0 },
  { x: -4.7, z: 1.9, len: 1.2, wid: 1.4, at: 26, variant: 1 },
].flatMap((p) => [p, { ...p, ...rot(p), at: p.at + 4, variant: p.variant + 2 }]);
const HELI_RUBBLE_MOVERS: MoverDef[] = HELI_RUBBLE.map((p, i) => {
  const t = HELI.crash + p.at, off = { x: 80 + i * 4, z: -80 }; // waits off the roof like the wreck
  return {
    kind: 'heliBit', len: p.len, wid: p.wid, h: 1.6, closed: false, path: [], variant: p.variant, bump: 0, harmless: true, once: true,
    period: HELI.period, offset: 0,
    keys: [{ t: 0, ...off }, { t: t - 1, ...off }, { t, x: p.x, z: p.z }, { t: HELI.period - 1, x: p.x, z: p.z }],
  };
});

const HIGHRISE: MapDef = {
  id: 'highrise', name: 'Highrise', width: 40, depth: 26,
  boxes: sym([
    // No stairwell houses (2026-12-05): they were the biggest blocks near the middle and 1v1s spent about half their time
    // with nobody in sight. (The AC units by the pad stay: they keep the four start corners hidden from each other.)
    { x: -4.2, z: 5.6, w: 2.2, d: 1.6, h: 1.8, kind: 'ac' },
    { x: -12.6, z: 3.4, w: 1.6, d: 2.2, h: 1.8, kind: 'ac' },
    { x: -1.6, z: -9.6, w: 6, d: 0.9, h: 1.7, kind: 'duct' },
    { x: -15.6, z: -8.6, w: 2.6, d: 2.6, h: 2.0, kind: 'watertower' },
    { x: -17.4, z: 9.4, w: 1.4, d: 1.4, h: 1.6, kind: 'dish' },
    { x: -9.2, z: 0.8, w: 0.9, d: 3.2, h: 1.7, kind: 'ductv' },
    { x: -5.8, z: 10.6, w: 2.4, d: 1.4, h: 1.8, kind: 'ac' },
  ]),
  movers: [HELI_WRECK, ...HELI_RUBBLE_MOVERS],
  duel: duelAt(16.8),
  corners: [{ x: -18.5, z: -11.5 }, { x: 18.5, z: 11.5 }, { x: -8.5, z: 10.5 }, { x: 8.5, z: -10.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -16.8, z: 0 }, { x: -16.6, z: -5.4 }, { x: -16.6, z: 5.4 }, { x: -11.5, z: -11.2 }, { x: -2.4, z: 8.8 }, { x: -8.8, z: -3.2 }, { x: -12.8, z: 10.6 }]), // none on the helipad (the crash kills all of it)
  powerSpots: symPts([{ x: 0, z: 4.6 }, { x: -12.2, z: -1.4 }, { x: -9, z: 9.8 }]), // (0, 0) is under the wreck
  powerPads: symPts([{ x: 8.4, z: -4.6 }]), // off the helipad (2026-12-13; were at its rim, 0 +-6.5) // the two power-up pads, far apart: one player can't run both, and no cover between them and the camera (yusef 2026-12-05)
  practice: { x: -14, z: 0 },
};

// ---------------------------------------------------------------- Concert

/**
 * The falling lighting rig (yusef 2026-12-03: "the stage catwalk, lights area, fall from above onto
 * the stage, making new barriers to play around"; 2026-12-04: "wayyy more destruction and
 * barriers"; then moved from the Wrestling Ring to the Concert). The whole rig over the field comes
 * down RIG.fall ticks into each round, a cascade of pieces a beat apart, and the wreckage lies there
 * for the rest of the round as cover. Landing on you kills you; the floor flashes red under each
 * piece for RIG.warn ticks before, while the rig sways and sparks up above (render/maps/rig.ts).
 * Keyed, once-a-round movers like the Highrise helicopter: parked out of sight until they land.
 * Each piece and its partner turned 180 degrees land together.
 */
export const RIG = { fall: 180 + 35 * 60, warn: 3 * 60, drop: 24, h: 1.6, hang: 7.5 };
/** One pair of rig pieces: where one lands (its partner at -x, -z), its footprint, and ticks after RIG.fall. */
export interface RigPiece { x: number; z: number; len: number; wid: number; at: number }
function rigPiece(p: RigPiece, side: 1 | -1, i: number): MoverDef {
  const t = RIG.fall + p.at + (side > 0 ? 6 : 0);
  const off = { x: side * 80, z: -80 - i * 4 };
  const x = side * -p.x, z = side * -p.z; // side -1 is the piece as listed
  return {
    kind: 'truss', len: p.len, wid: p.wid, h: RIG.h, closed: false, path: [], variant: i, bump: 1.3, once: true,
    period: 2 * 60 * 60 * 60, offset: 0, // two hours: a round never comes round again
    sounds: [{ t, what: 'heliCrash' }],
    keys: [{ t: 0, ...off }, { t: t - 1, ...off }, { t, x, z }, { t: 2 * 60 * 60 * 60 - 1, x, z }],
  };
}
export const rigMovers = (pieces: RigPiece[]): MoverDef[] => pieces.flatMap((p, i) => [rigPiece(p, -1, i * 2), rigPiece(p, 1, i * 2 + 1)]);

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
  // The lighting rig over the field comes down mid-round (yusef 2026-12-04): long spans either
  // side of the sound desk, sections by the barricades, lamp banks out by the speakers.
  movers: rigMovers([
    { x: -15, z: -6, len: 1.2, wid: 1.2, at: 0 }, // lamp banks
    { x: -8.6, z: -4.2, len: 0.8, wid: 3.4, at: 14 },
    { x: -2, z: 7, len: 3.6, wid: 0.8, at: 26 },
    { x: -5.4, z: 0, len: 5.6, wid: 0.8, at: 40 }, // the main spans, either side of the sound desk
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
 * flattening anyone in his path) and his tag partner The Surge (2026-12-02: "add more wrestlers").
 *
 * The show (yusef 2026-12-03: "wrestlers appear way too much", and once in a while they should
 * fight): one wrestler act every RING_EVERY ticks, not one every 5 s. Most acts are a lone charge
 * down a lane; every third one is a fight: both come through the ropes at opposite ends of the
 * same lane, run at each other, clash in the middle, and the winner hoists the other overhead and
 * hurls him down the lane and out of the ring. Then the winner plays to the crowd and runs back out.
 *
 * Six acts make a cycle, the last three the first three turned 180 degrees (the other lane, the
 * other way, the other winner), so over a match both sides face the same. It is all worked out
 * here as keys (MoverDef.keys) counted from the start of each round (MoverDef.once), so it is a
 * pure function of the tick (rollback safe). A wrestler standing still (the clinch, the flex) is
 * plain cover; anything on the move kills, the thrown one too. The lane lights up 2.2 s before
 * anyone comes through the ropes (render/maps/ring.ts).
 */
export const BULL_Z = 2.18; // his two lanes, z = +BULL_Z and -BULL_Z
export const BULL_SPEED = 17; // m/s: a full charge, across the mat in about 2.5 s (was 11, read as a jog)
export const RING_EVERY = 15 * 60; // ticks between acts (was a wrestler every 5 s)
export const RING_FIRST = 180 + 10 * 60; // the first act: 10 s after the 3 s countdown
/** Kept for anything that still means "the first charge". */
export const BULL_FIRST = RING_FIRST;
const BULL_IN = 22; // the lane runs from x = -22 to 22, past the ropes at 18
const RING_PARK = 60; // where a wrestler waits between acts, far out of sight
const RING_PERIOD = 2 * 60 * 60 * 60; // two hours: a round never comes round again
/** A fight, in ticks from when both come through the ropes. */
export const FIGHT = (() => {
  const meet = Math.round(((BULL_IN - 0.75) / BULL_SPEED) * 60); // they collide in the middle,
  const shove = meet + 30; // lock up and shove (the winner drives him back 0.4 m),
  const lift = shove + 30; // the winner hoists him overhead,
  const hold = lift + 24; // holds him up there for the crowd,
  const fly = hold + 44; // and throws him down the lane, out over the ropes,
  const flex = fly + 50; // plays to the crowd,
  const out = flex + Math.round(((BULL_IN - 0.35) / BULL_SPEED) * 60); // and runs back out the way he came.
  return { meet, shove, lift, hold, fly, flex, out };
})();
export const RUN_TICKS = Math.round(((2 * BULL_IN) / BULL_SPEED) * 60);
const THROW_TO = BULL_IN + 8; // the thrown one lands out past the ring

/** One act of the show: a lone charge by `who` (0 The Bull, 1 The Surge), or a fight `who` wins. */
export interface RingAct { t: number; fight: boolean; who: 0 | 1; z: number; d: 1 | -1 }
const ACTS: Omit<RingAct, 't'>[] = [
  { fight: false, who: 0, z: BULL_Z, d: 1 },
  { fight: false, who: 1, z: -BULL_Z, d: -1 },
  { fight: true, who: 0, z: BULL_Z, d: 1 },
  { fight: false, who: 0, z: -BULL_Z, d: -1 },
  { fight: false, who: 1, z: BULL_Z, d: 1 },
  { fight: true, who: 1, z: -BULL_Z, d: -1 },
];
export const RING_SHOW: RingAct[] = [];
for (let t = RING_FIRST, i = 0; t + RING_EVERY < RING_PERIOD; t += RING_EVERY, i++) RING_SHOW.push({ t, ...ACTS[i % ACTS.length] });

/** What a wrestler is doing at a tick into the round (fractional is fine), for drawing him. */
export type RingPose =
  | { pose: 'off' }
  | { pose: 'run'; d: number } // charging toward +x (d 1) or -x (d -1)
  | { pose: 'clash'; d: number; k: number } // locked up, k 0..1 through it
  | { pose: 'lift'; d: number; k: number; up: boolean } // up: the one being hoisted
  | { pose: 'thrown'; d: number; k: number } // flying out of the ring
  | { pose: 'flex'; d: number; k: number };
export function ringPose(variant: number, phase: number): RingPose {
  // The act on now: the last one that has started.
  let lo = 0, hi = RING_SHOW.length - 1;
  if (!RING_SHOW.length || phase < RING_SHOW[0].t) return { pose: 'off' };
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (RING_SHOW[mid].t <= phase) lo = mid; else hi = mid - 1; }
  const a = RING_SHOW[lo], u = phase - a.t;
  if (!a.fight) return a.who === variant && u < RUN_TICKS ? { pose: 'run', d: a.d } : { pose: 'off' };
  const won = a.who === variant, d = won ? a.d : -a.d; // the way he faces: at the other one
  const F = FIGHT;
  if (u < F.meet) return { pose: 'run', d };
  if (u < F.shove) return { pose: 'clash', d, k: (u - F.meet) / (F.shove - F.meet) };
  if (u < F.hold) return { pose: 'lift', d, k: Math.min(1, (u - F.shove) / (F.lift - F.shove)), up: !won };
  if (!won) return u < F.fly ? { pose: 'thrown', d, k: (u - F.hold) / (F.fly - F.hold) } : { pose: 'off' };
  if (u < F.flex) return { pose: 'flex', d: a.d, k: (u - F.hold) / (F.flex - F.hold) };
  if (u < F.out) return { pose: 'run', d: -a.d };
  return { pose: 'off' };
}

/** A wrestler's keys for the whole show. */
function ringKeys(variant: 0 | 1): NonNullable<MoverDef['keys']> {
  const park = { x: variant ? RING_PARK : -RING_PARK, z: 0 };
  const ks: NonNullable<MoverDef['keys']> = [{ t: 0, ...park }];
  const go = (t: number, x: number, z: number) => ks.push({ t, x: Math.round(x * 1000) / 1000 || 0, z });
  for (const a of RING_SHOW) {
    const { t, z, d } = a;
    if (!a.fight) {
      if (a.who !== variant) continue;
      go(t - 1, park.x, park.z); go(t, -d * BULL_IN, z); go(t + RUN_TICKS, d * BULL_IN, z); go(t + RUN_TICKS + 1, park.x, park.z);
      continue;
    }
    const F = FIGHT;
    go(t - 1, park.x, park.z);
    if (a.who === variant) { // the winner: in from -d, meets him, drives him back, lifts, throws, flexes, runs back out
      go(t, -d * BULL_IN, z); go(t + F.meet, -d * 0.75, z); go(t + F.shove, -d * 0.35, z);
      go(t + F.flex, -d * 0.35, z); go(t + F.out, -d * BULL_IN, z);
      go(t + F.out + 1, park.x, park.z);
    } else { // the loser: in from +d, meets him, driven back, hoisted onto the winner, thrown out past +d
      go(t, d * BULL_IN, z); go(t + F.meet, d * 0.75, z); go(t + F.shove, d * 1.15, z);
      go(t + F.lift, -d * 0.35, z); go(t + F.hold, -d * 0.35, z); go(t + F.fly, d * THROW_TO, z);
      go(t + F.fly + 1, park.x, park.z);
    }
  }
  return ks;
}

const WRESTLER = { len: 1.5, wid: 1.3, h: 2.3, closed: true, bump: 1.3, path: [], period: RING_PERIOD, offset: 0, once: true } as const;
export const BULL: MoverDef = { ...WRESTLER, path: [], kind: 'bull', variant: 0, keys: ringKeys(0) };
export const SURGE: MoverDef = { ...WRESTLER, path: [], kind: 'bull', variant: 1, keys: ringKeys(1) };


const RING: MapDef = {
  id: 'ring', name: 'Wrestling Ring', big: 1.35, width: 36, depth: 24,
  boxes: sym([
    { x: -6, z: -4.4, w: 2.1, d: 0.8, h: 1.6, kind: 'table' },
    { x: -10.4, z: 4.8, w: 0.8, d: 2.1, h: 1.6, kind: 'tablev' },
    { x: -3.6, z: 5, w: 1.7, d: 1.0, h: 2.6, kind: 'ladder' },
    { x: -13.4, z: -5.6, w: 1.6, d: 1.3, h: 1.5, kind: 'steps' },
    { x: -9.6, z: -8.4, w: 1.0, d: 1.0, h: 1.6, kind: 'chairs' },
    { x: -2.8, z: -8.6, w: 3, d: 0.9, h: 1.6, kind: 'announce' },
    { x: -15.6, z: 6.8, w: 1.0, d: 1.0, h: 1.6, kind: 'chairs' },
  ]),
  movers: [BULL, SURGE],
  duel: duelAt(14.8),
  corners: [{ x: -16.5, z: -6.5 }, { x: 16.5, z: 6.5 }, { x: -1.5, z: -10.5 }, { x: 1.5, z: 10.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -14.8, z: 0 }, { x: -14.6, z: -8.6 }, { x: -14.6, z: 8.6 }, { x: -6.4, z: -10 }, { x: -7.4, z: 0 }, { x: 0, z: -4.4 }, { x: -12.6, z: 9.8 }]),
  powerSpots: symPts([{ x: 0, z: -4.2 }, { x: -9.2, z: 0 }, { x: -6.4, z: 9.6 }]),
  practice: { x: -12, z: 0 },
};

// ---------------------------------------------------------------- Airport (inside the terminal)

/**
 * Inside the terminal at sunset (yusef, 2026-11-30: indoors, not the apron). The middle is
 * baggage claim (yusef 2026-12-04: "a bit boring, especially the center"; the circling carts are
 * gone): a big carousel, its steel feed island in the middle with the chute and the claim board.
 * The belt round the island is a drop (Arena.holes): you can't walk on it, shots fly over it, so the
 * island is the only cover in the middle and you fight round it.
 *
 * yusef 2026-12-04: no more thrown suitcases; the carousel is a grand one instead, like the big
 * international-arrivals belts. yusef 2026-12-13: the thrown suitcases are back, each throw down a
 * random lane (sim/bags.ts). The belt is still a drop, the island the cover.
 */
export const CAROUSEL = { hw: 6.4, hd: 2.3, island: { w: 8.4, d: 1.2, h: 1.6 } };

/**
 * The carousel's thrown suitcases (sim/bags.ts; yusef 2026-12-13: back, with random directions).
 */
export const BAGS = {
  every: 8 * 60, // ticks between throws
  warn: 2 * 60, // the lane lights up, the beacons spin and the horn goes this long before
  first: 4 * 60, // the first throw: 4 s after GO
  throws: 30, // throws rolled at a time (4 minutes); then they come round again
  v0: 16, v1: 8, // m/s off the belt, and when it hits what stops it
  size: 1.0, // its box (square: it tumbles)
  danger: 1.3, // what it runs into: 1.3x its box, like the helicopter
  clear: 2, // lanes keep this far (m) from spawns, respawns and power-up pads
  minLen: 4, // and run at least this far
} as const;

/** Where a ghost bag waits between throws (off any map). */
export const bagPark = (side: number) => ({ x: (side ? 1 : -1) * 40, z: 90 });

/** The two suitcases before sim/bags.ts rolls their throws: parked, never moving. */
export const PARKED_BAGS: MoverDef[] = [0, 1].map((side) => ({
  kind: 'bag', len: BAGS.size, wid: BAGS.size, h: 0.9, closed: false, path: [], variant: side, bump: 1.3,
  ghost: true, danger: BAGS.danger, period: 1, offset: 0, keys: [{ t: 0, ...bagPark(side) }],
}));

const AIRPORT_BOXES: Box[] = sym([
  { x: -14.2, z: 0.2, w: 1.2, d: 1.2, h: 5, kind: 'pillar' },
  { x: -8.2, z: -4.8, w: 2.4, d: 0.8, h: 1.6, kind: 'kiosk' },
  { x: -9.4, z: 5.4, w: 4.0, d: 1.4, h: 1.5, kind: 'seats' },
  { x: -14.8, z: -9.6, w: 4.4, d: 1.2, h: 1.5, kind: 'checkin' },
  { x: -19.6, z: -6.4, w: 0.8, d: 3, h: 1.9, kind: 'shelves' },
  { x: -6.4, z: -10.6, w: 1.6, d: 0.9, h: 1.5, kind: 'bags' },
  { x: -15.2, z: 7.6, w: 4.4, d: 1.4, h: 1.5, kind: 'seats' },
  { x: -3.6, z: 10.4, w: 2.4, d: 0.9, h: 1.5, kind: 'planter' },
]);

const AIRPORT_W = 46, AIRPORT_D = 28;

const AIRPORT: MapDef = {
  id: 'airport', name: 'Airport', big: 1.15, width: AIRPORT_W, depth: AIRPORT_D,
  // The claim island in the middle of the carousel (kept once: it sits on the middle).
  boxes: [{ x: 0, z: 0, ...CAROUSEL.island, kind: 'claim' }, ...AIRPORT_BOXES],
  holes: [{ x: 0, z: 0, w: 2 * CAROUSEL.hw, d: 2 * CAROUSEL.hd, h: 0, kind: 'carousel' }],
  movers: PARKED_BAGS, // the thrown suitcases (sim/bags.ts picks their lanes on the first tick played)
  duel: duelAt(19.2),
  corners: [{ x: -21.5, z: -8.5 }, { x: 21.5, z: 8.5 }, { x: -6.5, z: 12.5 }, { x: 6.5, z: -12.5 }], // hidden from each other at the start (2026-12-01)
  respawns: symPts([{ x: -19.2, z: 0 }, { x: -19.2, z: -11 }, { x: -19.2, z: 11 }, { x: -11.8, z: -2.6 }, { x: 1.4, z: -11.6 }, { x: -7.6, z: -3.2 }, { x: -13.8, z: 12 }]),
  powerSpots: symPts([{ x: 0, z: -3.6 }, { x: -12.6, z: 3.4 }, { x: -9.6, z: -12 }]),
  powerPads: symPts([{ x: 0, z: -8 }]), // the two power-up pads, far apart: one player can't run both (yusef 2026-12-05)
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
 * Two trains side by side, flat out (bullet trains since 2026-12-04, render/maps/train.ts). Each car's roof is 5.6 m wide; between the two
 * trains is a 3.2 m drop with planks across in three places, and between cars a narrow
 * coupling. Symmetric under a 180 degree turn (one train's car gaps are the other's mirrored).
 */
// Narrowed from 48 m to 38 m (yusef 2026-12-04: "the map feels very... wide"): the same layout, pulled in toward the middle.
const TRAIN_W = 38, TRAIN_D = 14.4;
/** Where the bridge plates cross between the two trains (render/maps/train.ts draws them). */
export const TRAIN_PLANKS = [-8.6, 0, 8.6];
const trainWalk = (() => {
  const hx = TRAIN_W / 2, hz = TRAIN_D / 2;
  const r: { x0: number; x1: number; z0: number; z1: number }[] = [];
  const gapsA = [-12, -2.4, 7.2]; // car gaps on the train at -z; the +z train has them at -x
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
  for (const x of TRAIN_PLANKS) r.push({ x0: x - 0.85, x1: x + 0.85, z0: -1.7, z1: 1.7 }); // planks
  return r;
})();

/**
 * Bullet Train (yusef 2026-12-04: "make this a bullet train(s)"): the two trains are bullet trains
 * now. Every TRAIN_PASS.period an oncoming bullet train screams past on the next track out, beyond
 * the far train: off the roofs, so it never touches anyone (harmless) and it's only there for the
 * look, the horn and the rush of air. It's a keyed mover so its timing doesn't stretch on the
 * bigger six-player map (keys keep their ticks), and its horn (sounds) lands just before it arrives.
 * At rest it waits far off one end; it flies past at TRAIN_PASS.speed from `go` and stays off the
 * other end until the period comes round.
 */
export const TRAIN_PASS = { z: -11, from: 170, len: 140, wid: 5.2, go: 90, speed: 130, period: 14 * 60 };
const passTicks = Math.round(((2 * TRAIN_PASS.from) / TRAIN_PASS.speed) * 60);
export const TRAIN_PASS_MOVER: MoverDef = {
  kind: 'passtrain', len: TRAIN_PASS.len, wid: TRAIN_PASS.wid, h: 3, closed: false, path: [], variant: 0, bump: 1, harmless: true,
  period: TRAIN_PASS.period, offset: 0,
  keys: [
    { t: 0, x: TRAIN_PASS.from, z: TRAIN_PASS.z },
    { t: TRAIN_PASS.go, x: TRAIN_PASS.from, z: TRAIN_PASS.z },
    { t: TRAIN_PASS.go + passTicks, x: -TRAIN_PASS.from, z: TRAIN_PASS.z },
    { t: TRAIN_PASS.period - 1, x: -TRAIN_PASS.from, z: TRAIN_PASS.z },
  ],
  // The horn about a second before its nose reaches the middle of the map.
  sounds: [{ t: TRAIN_PASS.go + Math.round(((TRAIN_PASS.from - TRAIN_PASS.len / 2) / TRAIN_PASS.speed) * 60) - 60, what: 'trainPass' }],
};

const TRAIN: MapDef = {
  id: 'train', name: 'Bullet Train', width: TRAIN_W, depth: TRAIN_D,
  movers: [TRAIN_PASS_MOVER],
  boxes: sym([
    { x: -7.2, z: -4.4, w: 6, d: 2.6, h: 2.6, kind: 'container' },
    { x: -16.2, z: -3.4, w: 1.3, d: 1.3, h: 1.7, kind: 'crate' },
    { x: 2.6, z: -5.4, w: 1.3, d: 1.3, h: 1.7, kind: 'crate' },
    { x: 12.2, z: -4.6, w: 2.6, d: 1.6, h: 1.7, kind: 'crate2' },
  ]),
  holes: holesFrom(trainWalk, TRAIN_W, TRAIN_D),
  // The trains run on past both ends of the arena, so its edges are invisible walls. Those stopped
  // shots (yusef 2026-12-05: at the right end, Aiming at someone on the other train put the laser into
  // that train's side): the arena edge is open air here, so only cover and range stop a shot.
  openEdges: true,
  duel: [{ x: -16.6, z: -5.4, aim: 0 }, { x: 16.6, z: 5.4, aim: Math.PI }],
  corners: [{ x: -5.2, z: 3.3 }, { x: 5.2, z: -3.3 }, { x: 16.6, z: -5.7 }, { x: -16.6, z: 5.7 }], // hidden from each other at the start (2026-12-01)
  // One end spot on each side moved into cover (design review 2026-12-05: most spawn deaths in 4p): 16.6,-5.4 -> 14.8,-5, seen from 14% of the floor (was 25%).
  respawns: symPts([{ x: -16.6, z: -5.4 }, { x: 14.8, z: -5 }, { x: -10.2, z: -2.6 }, { x: -4.6, z: -6.2 }, { x: 1.1, z: -2.6 }, { x: 9.6, z: -6.2 }, { x: 5, z: -4.4 }]),
  powerSpots: symPts([{ x: 0, z: 0 }, { x: -7.2, z: -2.4 }, { x: 15, z: -2.6 }]),
  powerPads: symPts([{ x: 5, z: -4.7 }]), // the two power-up pads, far apart: one player can't run both, and no cover between them and the camera (yusef 2026-12-05)
  practice: { x: -9.6, z: 4.4 },
};

// ---------------------------------------------------------------- Temple

/**
 * Temple (yusef 2026-12-02, replacing the Airplane: "why would there be anything on top of a
 * plane?"): a Japanese shrine courtyard among cherry trees, on a soft spring day. It keeps what
 * played well on the plane: a long central lane (the stone approach from the torii gate to the
 * shrine), two big flank courtyards where the wings were (bigger, as asked), and a back area cut
 * off from the flanks by koi ponds you can't wade but can shoot across, so the long shots between
 * the flanks and the back are still there. A stone bridge crosses each pond. No cargo.
 * Mirrored across the lane (z = 0), so the duel starts flank to flank.
 */
export const TEMPLE_POND = { x0: -11.5, x1: -6.5, z0: 4.6, bridge0: 9.4, bridge1: 11 };
const templePonds: Box[] = [-1, 1].flatMap((s) => {
  const P = TEMPLE_POND, d = 16;
  const pond = (z0: number, z1: number): Box => ({ x: (P.x0 + P.x1) / 2, z: s * (z0 + z1) / 2, w: P.x1 - P.x0, d: z1 - z0, h: 0, kind: 'pond' });
  return [pond(P.z0, P.bridge0), pond(P.bridge1, d)];
});

const TEMPLE: MapDef = {
  id: 'temple', name: 'Sakura', width: 46, depth: 32, symmetry: 'mirrorZ',
  boxes: sym([
    // The back: the purification fountain's pavilion on the lane, stone lanterns, the bell tower.
    { x: -17, z: 0, w: 2.6, d: 2.2, h: 2.4, kind: 'chozuya' },
    { x: -14, z: -3.6, w: 0.9, d: 0.9, h: 1.8, kind: 'lantern' },
    { x: -19.6, z: -11.4, w: 2.6, d: 2.6, h: 3.2, kind: 'bell' },
    { x: -15.6, z: -8.2, w: 0.7, d: 0.7, h: 3, kind: 'sakura' },
    // The flank courtyards (where the wings were): cherry trees, lanterns, a small shrine, a
    // rack of prayer plaques.
    { x: 3.4, z: -9.6, w: 0.7, d: 0.7, h: 3, kind: 'sakura' },
    { x: 7.6, z: -6.2, w: 0.9, d: 0.9, h: 1.8, kind: 'lantern' },
    { x: -3.4, z: -13.2, w: 0.9, d: 0.9, h: 1.8, kind: 'lantern' },
    { x: 10, z: -12.6, w: 2.2, d: 1.8, h: 2.2, kind: 'hokora' },
    { x: -2.2, z: -7.4, w: 2.2, d: 0.5, h: 1.7, kind: 'ema' },
    // The lane: the offering box before the steps, guardian lion-dogs and the torii at the front.
    { x: 4, z: 0, w: 2.0, d: 1.1, h: 1.5, kind: 'saisen' },
    { x: 15.4, z: -4.4, w: 1.1, d: 1.1, h: 1.7, kind: 'komainu' },
    { x: 20, z: -3.4, w: 0.7, d: 0.7, h: 4.6, kind: 'torii' },
    { x: 18.4, z: -11.2, w: 0.7, d: 0.7, h: 3, kind: 'sakura' },
    { x: 13, z: -14.2, w: 0.9, d: 0.9, h: 1.8, kind: 'lantern' },
  ], flipZ),
  holes: templePonds,
  duel: [{ x: 0, z: -13.6, aim: Math.PI / 2 }, { x: 0, z: 13.6, aim: -Math.PI / 2 }],
  corners: [{ x: -21, z: -14 }, { x: -21, z: 14 }, { x: 16, z: -14.4 }, { x: 16, z: 14.4 }],
  respawns: symPts([{ x: 0, z: -13.6 }, { x: -21, z: -6 }, { x: -14.4, z: -13.8 }, { x: 10.6, z: -8.8 }, { x: -3.4, z: -10.2 }, { x: 20.6, z: -8 }, { x: -9, z: -2.4 }, { x: 11.4, z: -2.6 }], flipZ),
  powerSpots: symPts([{ x: 0, z: -2.6 }, { x: -18, z: -5.4 }, { x: 5.4, z: -13.8 }, { x: 21, z: -1 }], flipZ),
  powerPads: [{ x: -6.5, z: 0 }, { x: 9.5, z: 0 }], // the two power-up pads, far apart: one player can't run both (yusef 2026-12-05)
  practice: { x: -11, z: -1.6 },
};

// ---------------------------------------------------------------- Old West

/**
 * A frontier main street at high noon (yusef 2026-12-02: "dust balls, the whole shebang"). A
 * stagecoach broken down in the middle of the street, water troughs, barrels, crates off the
 * freight wagon, hay, a well, saguaros. The storefronts (saloon, bank, sheriff, general store)
 * line the far sides; the near sides are a low rail fence and open desert. Tumbleweeds roll
 * across the street but they're harmless (render only).
 */
const WEST: MapDef = {
  id: 'west', name: 'Old West', big: 1.2, width: 40, depth: 26,
  boxes: sym([
    { x: 0, z: 0, w: 3.6, d: 1.6, h: 2.4, kind: 'stagecoach' },
    { x: -6.2, z: -4.4, w: 1.4, d: 1.4, h: 1.6, kind: 'barrels' },
    { x: -10.6, z: 4.2, w: 1, d: 3, h: 1.6, kind: 'crates' },
    { x: -4.4, z: 6.6, w: 1.6, d: 1.6, h: 1.6, kind: 'well' },
    { x: -7.6, z: -9.4, w: 2.6, d: 1.2, h: 1.6, kind: 'hay' },
    { x: -14.4, z: -3.6, w: 0.8, d: 0.8, h: 2.6, kind: 'cactus' },
    { x: -16.4, z: 8.8, w: 0.8, d: 0.8, h: 2.6, kind: 'cactus' },
    { x: -3, z: 11.6, w: 2.4, d: 0.8, h: 1.6, kind: 'lumber' },
    { x: -12.4, z: -8.6, w: 1.2, d: 1.2, h: 1.6, kind: 'crate' },
    { x: -16, z: 3.4, w: 1.2, d: 1.2, h: 1.6, kind: 'barrel' },
  ]),
  duel: duelAt(16.8),
  corners: [{ x: -17.5, z: -11.5 }, { x: 17.5, z: 11.5 }, { x: -8, z: 11.5 }, { x: 8, z: -11.5 }],
  respawns: symPts([{ x: -16.8, z: 0 }, { x: -18, z: -11 }, { x: -18, z: 11 }, { x: -10.4, z: -11.2 }, { x: -7.4, z: 9.6 }, { x: -2.2, z: -3.6 }, { x: -12.4, z: 0.6 }]),
  powerSpots: symPts([{ x: 0, z: -2.2 }, { x: -10.4, z: -5.4 }, { x: -11.2, z: 10.6 }]),
  powerPads: symPts([{ x: 0, z: -8 }]), // the two power-up pads, far apart: one player can't run both (yusef 2026-12-05)
  practice: { x: -13, z: 0.6 },
};

// ---------------------------------------------------------------- Lab

/**
 * A secret bio lab (yusef 2026-12-02): something grotesque floats in the containment tank in the
 * middle. Halfway through the game the glass gives, the emergency lights go red and the thing gets
 * out and hunts (sim/beast.ts). Benches, consoles, cryo pods, chemical drums and server racks for
 * cover. The shattered tank's base stays standing in the middle.
 */
// The tank stands off the middle, toward the back wall (screen right; yusef 2026-12-02: "I don't want
// the tube in the middle"). It's on the line between the two duel spawns, so neither is nearer it.
export const LAB_TANK = { x: 0, z: -9, r: 1.3 };
const LAB: MapDef = {
  id: 'lab', name: 'Experiment', // the map id stays 'lab' (saved picks, links, thumbnails); yusef 2026-12-05 renamed it
  big: 1.2, width: 38, depth: 26,
  boxes: sym([
    { x: LAB_TANK.x, z: LAB_TANK.z, w: 1.8, d: 1.8, h: 3.6, kind: 'tank' }, // its partner across the room is a sample freezer
    { x: 0, z: 0, w: 2.6, d: 1, h: 1.5, kind: 'bench' }, // the middle: a lab bench
    { x: -4.2, z: -8.8, w: 3.2, d: 1, h: 1.5, kind: 'console' },
    // (The benches at -7.4, -3.6 and 7.4, 3.6 came out 2026-12-05 to open the middle up for 1v1.)
    { x: -10.6, z: 4.2, w: 1, d: 3, h: 1.5, kind: 'bench' },
    { x: -15.2, z: -6.6, w: 1, d: 2.4, h: 2.2, kind: 'rack' },
    { x: -13.6, z: 10, w: 1.4, d: 1.4, h: 2.4, kind: 'pod' },
    { x: -4, z: 6.8, w: 1.4, d: 1.4, h: 1.5, kind: 'drums' },
    { x: -16.4, z: 3.2, w: 1.6, d: 1.6, h: 1.6, kind: 'crate' },
    { x: -9.6, z: -10.4, w: 1, d: 1, h: 3, kind: 'pillar' },
    { x: -3, z: 11.6, w: 2.4, d: 0.8, h: 1.6, kind: 'cabinet' },
  ]).map((b) => (b.kind === 'tank' && b.z > 0 ? { ...b, kind: 'freezer' } : b)),
  duel: duelAt(16.4),
  corners: [{ x: -17, z: -11.5 }, { x: 17, z: 11.5 }, { x: -8, z: 11.5 }, { x: 8, z: -11.5 }],
  respawns: symPts([{ x: -16.4, z: 0 }, { x: -17.4, z: -11.2 }, { x: -17.4, z: 11.2 }, { x: -12, z: -11.2 }, { x: -7.4, z: 9.6 }, { x: -7.4, z: -1.6 }, { x: -12.8, z: 0.4 }]),
  powerSpots: symPts([{ x: -3, z: -3 }, { x: -12.4, z: -3.6 }, { x: -10.6, z: 10.8 }]),
  powerPads: symPts([{ x: -0.5, z: -6.5 }]), // the two power-up pads, far apart: one player can't run both, and no cover between them and the camera (yusef 2026-12-05)
  practice: { x: -13, z: 0.4 },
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
  powerPads: symPts([{ x: -2.5, z: -6.5 }]), // the two power-up pads, far apart: one player can't run both, and no cover between them and the camera (yusef 2026-12-05)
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
  warn: 2 * 60, // the route lights up this long before the strike (the cue only shows for the hit)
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
  // -16,0 (open felt, seen from 56% of the floor) moved behind the chalk cube to -12.6,-1.5 (22%), design review 2026-12-05.
  respawns: symPts([{ x: -12.6, z: -1.5 }, { x: -18, z: -5 }, { x: -13, z: 2.5 }, { x: -9, z: -5 }, { x: -0.5, z: -4.5 }, { x: 2.5, z: -5.2 }]),
  powerSpots: symPts([{ x: 1.5, z: -3.5 }, { x: -12, z: -6 }]),
  powerPads: symPts([{ x: 0, z: -8 }]), // the two power-up pads, far apart: one player can't run both (yusef 2026-12-05)
  practice: { x: -14, z: 3 },
};

// ---------------------------------------------------------------- Haunted Manor

/**
 * A haunted mansion's great hall at night (yusef 2026-12-02): moonlight through boarded-up windows,
 * candles, lightning. Zombies keep climbing in through the boarded windows all round the hall and
 * shamble at whoever is nearest (sim/zombies.ts). Cover: a coffin on its trestles in the middle,
 * barricades of piled-up furniture, a grand piano, steamer trunks, stone columns; bookcases, a
 * grandfather clock and a china cabinet against the far walls.
 */
const MANSION_W = 40, MANSION_D = 26;
/** Where the zombies come in: a window in an outer wall (x, z on the wall line) and the way into the room. */
export const MANSION_WINDOWS: { x: number; z: number; nx: number; nz: number }[] = (() => {
  const back = [-12, -1, 10].map((x) => ({ x, z: -MANSION_D / 2, nx: 0, nz: 1 }));
  const left = [-5.5, 6].map((z) => ({ x: -MANSION_W / 2, z, nx: 1, nz: 0 }));
  const half = [...back, ...left];
  return [...half, ...half.map((w) => ({ x: -w.x || 0, z: -w.z || 0, nx: -w.nx || 0, nz: -w.nz || 0 }))];
})();
const MANSION: MapDef = {
  id: 'mansion', name: 'Haunted Manor', powerDrops: true, width: MANSION_W, depth: MANSION_D,
  boxes: sym([
    { x: 0, z: 0, w: 2.6, d: 1.1, h: 1.5, kind: 'coffin' }, // the middle: a coffin on trestles, candles round it
    { x: -6.6, z: -4.2, w: 2.6, d: 1.6, h: 1.5, kind: 'piano' },
    { x: -9.4, z: 4.6, w: 1.2, d: 3, h: 1.6, kind: 'barricade' },
    { x: -3.6, z: 7.4, w: 3, d: 1.1, h: 1.6, kind: 'barricade' },
    { x: -14.6, z: -1.6, w: 1.4, d: 1.4, h: 1.5, kind: 'trunk' },
    { x: -4.6, z: -9.6, w: 0.9, d: 0.9, h: 3.2, kind: 'column' },
    { x: -12.6, z: -8.4, w: 0.9, d: 0.9, h: 3.2, kind: 'column' },
    { x: -16.8, z: -11.9, w: 3, d: 0.8, h: 3, kind: 'bookcase' }, // the far corner (tall things only on the far sides)
    { x: -19.2, z: -9.4, w: 0.8, d: 0.8, h: 2.6, kind: 'clock' },
    { x: 5, z: -11.9, w: 2.4, d: 0.8, h: 2.4, kind: 'cabinet' },
    { x: -14, z: 9.2, w: 2.4, d: 1.1, h: 1.5, kind: 'trunk' },
  ]).map((b) => (b.kind === 'bookcase' && b.z > 0 ? { ...b, kind: 'sideboard', h: 1.5 } : b.kind === 'clock' && b.x > 0 ? { ...b, kind: 'barricade', h: 1.6 } : b)),
  duel: duelAt(16.8),
  corners: [{ x: -18.4, z: -6 }, { x: 18.4, z: 6 }, { x: -7.5, z: 8 }, { x: 7.5, z: -8 }],
  respawns: symPts([{ x: -17, z: 1.4 }, { x: -17.6, z: -7 }, { x: -11.8, z: 11 }, { x: -8.4, z: -11 }, { x: -6.4, z: 10.6 }, { x: -2.6, z: -4.6 }, { x: -12, z: 1.6 }]),
  powerSpots: symPts([{ x: 0, z: -3.2 }, { x: -11.6, z: -4.2 }, { x: -10.8, z: 10.4 }]),
  practice: { x: -12.6, z: 1.6 },
};


// ---------------------------------------------------------------- Garden Maze

/**
 * Garden Maze (yusef 2026-12-04): a hedge maze that sinks into the lawn every so often, leaves the
 * garden bare for 3 s, then a different maze grows up. Four layouts, in turn, each up for the same
 * share of a 1:15 Blitz game (then round again for longer games).
 *
 * The maze is drawn on a grid with a 4 m pitch: cells (where you stand) and the lines between them
 * (where hedges grow). In each layout below a row of the grid is a string: even rows and columns are
 * cells, odd ones hedge lines; '#' is hedge. Only rows 0 to 6 are written; rows 7 to 12 are the
 * first ones turned 180 degrees, so every layout is fair. Hedges never grow on a cell's middle, so
 * spawns, respawns and power-up spots (all on cell middles) are never covered. A hedge growing up
 * under someone pushes them out to the nearer side; it never hurts.
 */
export const MAZE = {
  pitch: 4, cols: 19, rows: 13, thick: 0.8, h: 1.6,
  /** Ticks one layout lasts, its 3 s gap included: a 75 s game split four ways. */
  cycle: 1125,
  /** Ticks of bare lawn between one maze sinking and the next rising. */
  gap: 180,
  /** The countdown: the first maze is already up through it, and its time counts from play. */
  lead: 180,
  /** Ticks before a maze sinks that it starts to shake and shed leaves (render; and a rustle). */
  warn: 120,
  /** Layout windows a round's keys run for before going round again (100 x 18.75 s, over half an hour). */
  windows: 100,
};
const HALF_LAYOUTS: string[][] = [
  // 0, Rings: two hedge rings round an open plaza in the middle, two ways through each. The inner ring
  // came out 2026-12-05 (1v1s spent two thirds of their time with nobody in sight); one short hedge
  // stays in the middle so the four start corners stay hidden from each other.
  [
    '...................',
    '.####.##.####.####.',
    '.#...............#.',
    '...#.##......###.#.',
    '.#.#...........#...',
    '.#.#...........#.#.',
    '.#.......#.......#.',
  ],
  // 1, Lanes: long hedges across the garden, gaps staggered, long sightlines down the rows, open in the middle.
  [
    '...................',
    '...##.##...##.##...',
    '...................',
    '##.##......##.#####',
    '...............#...',
    '...................',
    '...#...........#...',
  ],
  // 2, Crosses: open lawn dotted with plus-shaped hedges, none in the middle.
  [
    '...................',
    '...................',
    '.....#.......#.....',
    '....###.....###....',
    '.....#.......#.....',
    '#.##...............',
    '...................',
  ],
  // 3, Stairs: two staircase hedges stepping in from the corners, with a gap in the middle.
  [
    '...............#...',
    '...##.##...........',
    '.......#.......#...',
    '.......##..........',
    '...................',
    '...#..........##...',
    '...#...........#...',
  ],
];
/** The four layouts, every row (13 strings of 19). */
export const MAZE_LAYOUTS: string[][] = HALF_LAYOUTS.map((half) => [...half, ...half.slice(0, 6).reverse().map((r) => [...r].reverse().join(''))]);

/** A hedge: the box it fills (four-player meters). */
function mazeBoxes(rows: string[]): { x: number; z: number; w: number; d: number }[] {
  const P = MAZE.pitch, C = MAZE.cols, R = MAZE.rows, t = MAZE.thick / 2;
  const hx = ((C + 1) / 2) * P / 2, hz = ((R + 1) / 2) * P / 2; // 20, 14
  const pos = (i: number, _n: number, half: number) => -half + P / 2 + i * (P / 2);
  // How far a grid square reaches either way: a cell to the next hedge line (or the edge), a line its thickness.
  const lo = (i: number, n: number, half: number) => (i % 2 ? pos(i, n, half) - t : i === 0 ? -half : pos(i, n, half) - (P / 2 - t));
  const hi = (i: number, n: number, half: number) => (i % 2 ? pos(i, n, half) + t : i === n - 1 ? half : pos(i, n, half) + (P / 2 - t));
  const out: { x: number; z: number; w: number; d: number }[] = [];
  const wall = (r: number, c: number) => rows[r]?.[c] === '#';
  // A slit: a single hedge-line junction left open between two hedges in line. Each hedge stops
  // SLIT short of it, so the slit is 2 x (thick/2 + SLIT) wide (1.2 m; yusef 2026-12-04: a bit bigger).
  const SLIT = 0.2;
  const slit = (r: number, c: number) => r % 2 === 1 && c % 2 === 1 && !wall(r, c)
    && ((wall(r, c - 1) && wall(r, c + 1) && !wall(r - 1, c) && !wall(r + 1, c)) || (wall(r - 1, c) && wall(r + 1, c) && !wall(r, c - 1) && !wall(r, c + 1)));
  // Runs along the hedge rows (odd r) that pass at least one cell column, and down the hedge columns.
  for (let r = 1; r < R; r += 2) {
    for (let c = 0; c < C;) {
      if (!wall(r, c)) { c++; continue; }
      let e = c; while (e + 1 < C && wall(r, e + 1)) e++;
      let cell = false; for (let k = c; k <= e; k++) if (k % 2 === 0) cell = true;
      if (cell) { const x0 = lo(c, C, hx) + (slit(r, c - 1) ? SLIT : 0), x1 = hi(e, C, hx) - (slit(r, e + 1) ? SLIT : 0); out.push({ x: (x0 + x1) / 2, z: pos(r, R, hz), w: x1 - x0, d: 2 * t }); }
      c = e + 1;
    }
  }
  for (let c = 1; c < C; c += 2) {
    for (let r = 0; r < R;) {
      if (!wall(r, c)) { r++; continue; }
      let e = r; while (e + 1 < R && wall(e + 1, c)) e++;
      let cell = false; for (let k = r; k <= e; k++) if (k % 2 === 0) cell = true;
      if (cell) { const z0 = lo(r, R, hz) + (slit(r - 1, c) ? SLIT : 0), z1 = hi(e, R, hz) - (slit(e + 1, c) ? SLIT : 0); out.push({ x: pos(c, C, hx), z: (z0 + z1) / 2, w: 2 * t, d: z1 - z0 }); }
      r = e + 1;
    }
  }
  return out.map((b) => ({ x: Math.round(b.x * 1000) / 1000 || 0, z: Math.round(b.z * 1000) / 1000 || 0, w: Math.round(b.w * 1000) / 1000, d: Math.round(b.d * 1000) / 1000 }));
}
export const MAZE_HEDGES = MAZE_LAYOUTS.map(mazeBoxes);

/**
 * Which layout is up at round tick `t` (ticks since the round's countdown began), or -1 in a gap,
 * and the window it belongs to: `left` ticks until it sinks (or, in a gap, until the next rises).
 */
export function mazeAt(t: number): { layout: number; next: number; up: boolean; left: number; since: number } {
  const M = MAZE, period = M.lead + M.windows * M.cycle;
  t = ((t % period) + period) % period;
  // Window n covers lead + n*cycle .. lead + (n+1)*cycle; window 0 also has the countdown before it.
  const n = t < M.lead ? 0 : Math.min(M.windows - 1, Math.floor((t - M.lead) / M.cycle));
  const start = n === 0 ? 0 : M.lead + n * M.cycle, end = M.lead + (n + 1) * M.cycle, drop = end - M.gap;
  const layout = n % 4, next = (n + 1) % 4;
  return t < drop ? { layout, next, up: true, left: drop - t, since: t - start } : { layout: -1, next, up: false, left: end - t, since: t - drop };
}

/** One keyed mover per hedge, parked far off the lawn except while its layout is up (MoverDef.once: timed from each round). */
const MAZE_PARK = { x: 0, z: -90 };
const mazeMovers: MoverDef[] = MAZE_HEDGES.flatMap((hedges, k) => hedges.map((b): MoverDef => {
  const M = MAZE, period = M.lead + M.windows * M.cycle;
  const keys: { t: number; x: number; z: number }[] = [];
  const at = (t: number, up: boolean) => keys.push({ t, ...(up ? { x: b.x, z: b.z } : MAZE_PARK) });
  if (k !== 0) at(0, false);
  for (let n = k; n < M.windows; n += 4) {
    const s = n === 0 ? 0 : M.lead + n * M.cycle, e = M.lead + (n + 1) * M.cycle - M.gap;
    if (s > 0) at(s - 1, false);
    at(s, true); at(e - 1, true); at(e, false);
  }
  if (keys[keys.length - 1].t < period - 1) at(period - 1, false);
  return { kind: 'hedge', len: b.w, wid: b.d, h: M.h, closed: false, path: [], variant: k, once: true, period, offset: 0, keys };
}));

const GARDEN: MapDef = {
  id: 'garden', name: 'Garden Maze', big: 1.2, width: 40, depth: 28,
  boxes: [],
  movers: mazeMovers,
  duel: duelAt(18),
  // Inside the maze, not on the lawn around it (yusef 2026-12-04: it felt like you only ever spawned outside).
  corners: [{ x: -14, z: -8 }, { x: 14, z: 8 }, { x: 10, z: -4 }, { x: -10, z: 4 }], // out of each other's sight in the first maze
  respawns: symPts([{ x: -18, z: 0 }, { x: -14, z: -8 }, { x: -14, z: 8 }, { x: -10, z: -8 }, { x: -10, z: 8 }, { x: -6, z: 0 }, { x: -2, z: -8 }, { x: -14, z: 4 }]),
  powerSpots: symPts([{ x: -2, z: 0 }, { x: -10, z: -4 }, { x: -6, z: 12 }]),
  powerPads: symPts([{ x: -1.5, z: -8.5 }]), // the two power-up pads, far apart: one player can't run both, and no cover between them and the camera (yusef 2026-12-05)
  practice: { x: -14, z: 0 },
};

// ---------------------------------------------------------------- Heist

/**
 * Heist (yusef 2026-12-04): inside a bank vault. A laser grid in the middle of the floor, a
 * pylon that throws a red laser fence out both ways to the walls, now and then powers on and
 * slowly turns a quarter of the way round, like a revolving door: it splits the vault in two and
 * whoever is in front of it has to keep walking. It's lethal to touch (an environment death, -1 in
 * Blitz). Cover stops it: a player tucked behind something is in its shadow.
 *
 * Timed from each round: first power-on HEIST_LASER.first ticks in (with HEIST_LASER.warn of
 * flicker before it), then one every HEIST_LASER.cycle. Each run turns it `sweep` radians, from
 * where the last one stopped, so the runs take turns sweeping the left-right and front-back halves.
 * The far end moves at most ~4.2 m/s (the corners): a walk (4.7) stays ahead of it.
 */
export const HEIST_LASER = {
  // yusef 2026-12-04: faster and on for longer. A half turn (the whole vault, as it's a line both
  // ways) in 12 s = 15 deg/s (was a quarter turn in 9 s = 10 deg/s); then 5 s off and 2 s of warning.
  first: 180 + 5 * 60, warn: 120, on: 12 * 60, cycle: 19 * 60,
  sweep: Math.PI, start: Math.PI / 4,
  /** The pylon in the middle (its cover box is this wide) and where the beam leaves it. */
  hub: 1.8, from: 1.35,
  /** Half the beam's thickness: a body this close to it is caught. */
  half: 0.05,
};

/** The laser at round tick t: off, flickering a warning, or on; and where it points (radians, a line both ways). */
export function laserAt(t: number): { state: 'off' | 'warn' | 'on'; angle: number; run: number; u: number } {
  const L = HEIST_LASER, g = t - L.first;
  if (g < 0) return { state: 'off', angle: L.start, run: -1, u: 0 };
  const n = Math.floor(g / L.cycle), u = g - n * L.cycle;
  const a = L.start + n * L.sweep;
  if (u < L.warn) return { state: 'warn', angle: a, run: n, u: u / L.warn };
  if (u < L.warn + L.on) { const k = (u - L.warn) / L.on; return { state: 'on', angle: a + L.sweep * k, run: n, u: k }; }
  return { state: 'off', angle: a + L.sweep, run: n, u: 0 };
}

/** The pylon: cover in the middle that never moves; a once mover only so the laser can be timed from the round (moverPhase). */
export const LASER_HUB: MoverDef = {
  kind: 'laserhub', len: HEIST_LASER.hub, wid: HEIST_LASER.hub, h: 1.6, closed: false, path: [], once: true, variant: 0,
  period: 6 * 60 * 60 * 60, offset: 0, keys: [{ t: 0, x: 0, z: 0 }],
};

const HEIST: MapDef = {
  id: 'heist', name: 'Heist', big: 1.2, width: 40, depth: 26,
  boxes: sym([
    { x: -8.4, z: -4.6, w: 2.4, d: 1.4, h: 1.5, kind: 'gold' }, // a pallet of gold bars
    { x: -13.6, z: 3.8, w: 1.4, d: 2.6, h: 1.6, kind: 'cart' }, // a cash cart
    { x: -4.4, z: 7.4, w: 2.6, d: 1.2, h: 1.5, kind: 'cash' }, // shrink-wrapped bricks of notes
    { x: -16.8, z: -7.4, w: 1.4, d: 1.4, h: 1.6, kind: 'safe' },
    { x: -5.6, z: -11.6, w: 4.4, d: 1.2, h: 2.6, kind: 'deposit' }, // safe deposit boxes on the back wall
    { x: -13.8, z: 11.6, w: 1.2, d: 1.2, h: 1.6, kind: 'safe' },
  ]).map((b) => (b.kind === 'deposit' && b.z > 0 ? { ...b, kind: 'teller', h: 1.5 } : b)),
  movers: [LASER_HUB],
  duel: duelAt(17),
  corners: [{ x: -18.4, z: -11.4 }, { x: 18.4, z: 11.4 }, { x: 7, z: -11.4 }, { x: -7, z: 11.4 }], // out of each other's sight at the start
  respawns: symPts([{ x: -17, z: 0 }, { x: -17.6, z: -10.6 }, { x: -17.6, z: 10.6 }, { x: -10, z: -9.6 }, { x: -10.6, z: 8.6 }, { x: -6, z: 0 }, { x: 0, z: -8 }, { x: -12, z: -2 }]),
  powerSpots: symPts([{ x: 0, z: -5 }, { x: -10.4, z: 0.4 }, { x: -9, z: 11 }]),
  powerPads: symPts([{ x: 0, z: -5 }]), // the two power-up pads (yusef 2026-12-05)
  practice: { x: -14, z: 0 },
};

// ---------------------------------------------------------------- Venice

/**
 * Venice (yusef 2026-12-04: "a Venice themed map with the water streets"; v2 the same day: "too
 * plain, bluer water, a brighter day, at least 2 streets of water"). A bright summer day where the
 * Grand Canal (along x) crosses a narrower rio (along z) in the middle, cutting the map into four
 * campi. You can't swim but you can shoot over the water; four stone bridges, one over each arm, are
 * the only ways across, so the campi join in a ring. Each campo has its own landmark: the winged
 * lion, a Carnival mask stall, the well, a gelato cart, a fruit stall, a newsstand.
 *
 * A ferry plies the Grand Canal between its bridges, through the crossing: board it from the small
 * docks at either landing and ride it across (VENICE_FERRY). Turned 180 degrees about the middle.
 */
export const VENICE = {
  width: 40, depth: 28,
  canal: 3.6, // half the Grand Canal's width (along x); wider since 2026-12-05 to give the ferry room
  rio: 1.8, // half the rio's width (along z)
  bridgeX: 14, // the Grand Canal's bridges, at x = +-14
  bridgeZ: 8.5, // the rio's bridges, at z = +-8.5
  bridgeHalf: 1.5, // every bridge is 3 m wide
};
/** The bridges: walkable decks over the water. `along` is the way you walk over it. */
export const VENICE_BRIDGES: { x: number; z: number; w: number; d: number; along: 'x' | 'z' }[] = [
  ...[-1, 1].map((s) => ({ x: s * VENICE.bridgeX, z: 0, w: 2 * VENICE.bridgeHalf, d: 2 * VENICE.canal, along: 'z' as const })),
  ...[-1, 1].map((s) => ({ x: 0, z: s * VENICE.bridgeZ, w: 2 * VENICE.rio, d: 2 * VENICE.bridgeHalf, along: 'x' as const })),
];
/**
 * The ferry (yusef 2026-12-04: "make it bigger and you can get on it, it just moves you across";
 * "go for the more iconic look": a traghetto, a big gondola; then "keep the wooden part stationary
 * so the boat leaves and goes between them... a point of entry. Then you're stuck on the boat till
 * it reaches the other side"). Narrower than the Grand Canal, so open water runs down both its
 * sides; a small wooden dock juts out from each bank at each landing (x = +-dock) to meet it. Walk
 * out onto a dock and step aboard while it waits (3 s); once it pulls away you ride it the whole
 * crossing (5 s, through the crossing: 16 s a round trip) and step off onto the far landing's docks.
 * The deck is open floor, not cover (its felze cabin came off 2026-12-06), and it runs silently.
 * The gondola's tips stop just short of the bridges.
 */
// 2026-12-05 (yusef: "make the boat a higher impact spot... maybe thinner but longer, you can make the
// water bigger"): 10 m x 3 m (was 5.6 x 3.6) on a wider canal, and new power-ups go to its deck first
// (MapDef.powerRaft) and ride along with it.
export const VENICE_FERRY = { dock: 6.8, wait: 180, cruise: 300, len: 10, beam: 3.0, pier: 2.6 };
const VF = VENICE_FERRY, VF_PERIOD = 2 * (VF.wait + VF.cruise);
/** The fixed wooden docks, two at each landing (one from each bank), reaching from the bank to the moored boat's side. */
export const VENICE_PIERS: Box[] = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => ({
  x: sx * VF.dock, z: sz * (VF.beam / 2 + VENICE.canal) / 2, w: VF.pier, d: VENICE.canal - VF.beam / 2, h: 0, kind: 'pier',
})));
/** The water, as drops: the Grand Canal in three pieces (the middle one takes in the crossing), the rio's four arms. */
export const VENICE_WATER: Box[] = (() => {
  const V = VENICE, hx = V.width / 2, hz = V.depth / 2, bx0 = V.bridgeX - V.bridgeHalf, bx1 = V.bridgeX + V.bridgeHalf;
  const bz0 = V.bridgeZ - V.bridgeHalf, bz1 = V.bridgeZ + V.bridgeHalf;
  const r = (x0: number, x1: number, z0: number, z1: number, kind: string): Box => ({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, h: 0, kind });
  return [
    r(-hx, -bx1, -V.canal, V.canal, 'canal'), r(-bx0, bx0, -V.canal, V.canal, 'canal'), r(bx1, hx, -V.canal, V.canal, 'canal'),
    r(-V.rio, V.rio, -hz, -bz1, 'rio'), r(-V.rio, V.rio, -bz0, -V.canal, 'rio'), r(-V.rio, V.rio, V.canal, bz0, 'rio'), r(-V.rio, V.rio, bz1, hz, 'rio'),
  ];
})();
/** A drop less a rectangle: up to four drops round it. */
function cutRect(h: Box, r: Box): Box[] {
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
/** The drops the sim uses: the water less the docks (you can walk out on those). */
const veniceWater: Box[] = VENICE_PIERS.reduce((hs, p) => hs.flatMap((h) => cutRect(h, p)), VENICE_WATER);
const ferryKeys = [
  { t: 0, x: -VF.dock, z: 0 }, { t: VF.wait, x: -VF.dock, z: 0 },
  { t: VF.wait + VF.cruise, x: VF.dock, z: 0 }, { t: 2 * VF.wait + VF.cruise, x: VF.dock, z: 0 },
];
export const VENICE_FERRY_MOVER: MoverDef = {
  kind: 'ferry', len: VF.len, wid: VF.beam, h: 0, closed: true, path: [], variant: 0, harmless: true, ghost: true, raft: true,
  period: VF_PERIOD, offset: 0, keys: ferryKeys, // silent, and an open deck (yusef 2026-12-06: no horn, no cabin)
};

const VENICE_MAP: MapDef = {
  id: 'venice', name: 'Venice', big: 1.2, width: VENICE.width, depth: VENICE.depth,
  boxes: sym([
    // The near-left campo: the winged lion, the Carnival mask stall, a stone bench, wine crates.
    { x: -8, z: 7.2, w: 1.0, d: 1.0, h: 4.2, kind: 'column' },
    { x: -14, z: 10.4, w: 2.8, d: 1.3, h: 2.3, kind: 'masks' },
    { x: -16.6, z: 4.9, w: 2.4, d: 0.8, h: 1.5, kind: 'planter' }, // a stone bench block
    { x: -4.6, z: 12.2, w: 1.6, d: 1.2, h: 1.6, kind: 'crates' },
    // The near-right campo: the well, a gelato cart, a fruit stall, the newsstand, a stone bench.
    { x: 8.4, z: 9.2, w: 1.4, d: 1.4, h: 1.5, kind: 'well' },
    { x: 17.4, z: 6.6, w: 2.0, d: 1.2, h: 2.0, kind: 'gelato' },
    { x: 5, z: 12.2, w: 2.8, d: 1.3, h: 2.3, kind: 'stall' },
    { x: 17.6, z: 12, w: 1.6, d: 1.6, h: 2.3, kind: 'kiosk' },
    { x: 4.6, z: 4.9, w: 2.4, d: 0.8, h: 1.5, kind: 'planter' },
  ]),
  holes: veniceWater,
  movers: [VENICE_FERRY_MOVER],
  powerRaft: true,
  duel: [{ x: -17, z: 8, aim: -0.39 }, { x: 17, z: -8, aim: Math.PI - 0.39 }],
  corners: [{ x: -19, z: 13.2 }, { x: 19, z: -13.2 }, { x: 14, z: 12.5 }, { x: -14, z: -12.5 }], // out of each other's sight at the start
  respawns: symPts([{ x: -17, z: 8 }, { x: -18.4, z: 13 }, { x: -11, z: 5.4 }, { x: -9.6, z: 12.6 }, { x: -4.2, z: 7.4 }, { x: 4.2, z: 8.4 }, { x: 11.4, z: 12.6 }, { x: 11.4, z: 5.6 }, { x: 18.4, z: 9.2 }]),
  powerSpots: symPts([{ x: VENICE.bridgeX, z: 0 }, { x: 0, z: VENICE.bridgeZ }, { x: -11, z: 8.6 }, { x: 11.6, z: 9.2 }]),
  practice: { x: -14, z: 7.2 },
};

export const THEMED_MAPS: MapDef[] = [RANGE, BARN, FOREST, HIGHWAY, HIGHRISE, CONCERT, RING, AIRPORT, DINER, SLUMS, TRAIN, TEMPLE, WEST, LAB, POOL, MANSION, GARDEN, HEIST, VENICE_MAP];
