/**
 * Hipfire vs Aim stress test (yusef, 2026-12-05). Measurement only: it changes no game rules.
 *
 *   node_modules/.bin/vite-node tools/shot-test/hipfire-vs-aim.ts [trialsPerCell] [out.json]
 *
 * Every shot goes through the real sim (step / fire / traceShot / the hip spread RNG), on an
 * empty arena with a shooter standing still and a target at a set distance that is standing,
 * walking, sprinting or mid-roll. Three parts:
 *   A. Hit rate by distance x target movement x shot type x aim model.
 *   B. What each shot costs the shooter: time until the shot leaves, and distance lost over 1 s
 *      compared with not shooting, from walking and from sprinting.
 *   C. How far apart players are when shots are fired in real bot Blitz games (what range matters).
 *
 * Aim models (the shooter's own error, applied the same way to hipfire and Aim):
 *   perfect  - the aim line is dead on the target's center when the shot goes off. This is what the
 *              rules and geometry allow, and what controller lock-on gives hipfire.
 *   touch    - touch hipfire's always-on lock with its default 0.08 s trail (it chases the target).
 *   sharp    - mouse: sideways miss ~ N(0, 0.15 m + 0.05 s x target's sideways speed) at the target.
 *   average  - mouse: same with 0.30 m.
 * These error sizes are assumptions, not measured human aim.
 */
import { writeFileSync } from 'node:fs';
import { config as base, type Config } from '../../src/config';
import { aimThrough, createGame, step } from '../../src/sim/sim';
import { emptyCommand, type Command, type GameState } from '../../src/sim/types';
import { BotBrain } from '../../src/bot/brain';

const live: Config = { ...base, powerups: 0 };
// Part A measures where shots land, so Aim fires the tick it goes up (the settle, aimInTime, only delays it; part B counts that).
let cfg: Config = { ...live, aimInTime: 0 };
const T = cfg.tickRate;
const N = Number(process.argv[2] ?? 4000);
const OUT = process.argv[3] ?? 'stress-out/hipfire-vs-aim.json';

// ---------------------------------------------------------------- helpers
let seedCounter = 1;
function rand() { // deterministic test RNG (separate from the sim's own)
  let t = (seedCounter = (seedCounter + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());

const template = (() => {
  const g = createGame({ seed: 1, players: 2, rules: { mode: 'hp', hp: 3, minutes: 9, map: 'range' } }, cfg);
  g.arena = { ...g.arena, width: 400, depth: 400, boxes: [], movers: undefined, moverBase: undefined, holes: undefined, rafts: undefined };
  g.phase = 'playing'; g.phaseTicks = 1e9;
  g.pickups = []; g.pickupClock = -1e9;
  return g;
})();

function fresh(): GameState {
  const g = structuredClone(template) as GameState;
  g.seed = (rand() * 2 ** 31) | 0;
  for (const p of g.players) { p.x = 0; p.z = 0; p.vx = 0; p.vz = 0; p.invulnTicks = 0; p.boltTicks = 0; p.hp = 3; p.stance = 'normal'; }
  return g;
}

const MOTIONS = ['still', 'walk', 'sprint', 'roll'] as const;
type Motion = typeof MOTIONS[number];
const DISTS = [3, 5, 8, 12, 16, 22];
const MODELS = ['perfect', 'touch', 'sharp', 'average'] as const;
type Model = typeof MODELS[number];

/** One shot. Returns true if it landed on the target. */
function trial(d: number, motion: Motion, aimed: boolean, model: Model): boolean {
  const g = fresh();
  const s = g.players[0], t = g.players[1];
  // The target runs in a random direction (toward, away, across: all equally likely).
  const dir = rand() * Math.PI * 2;
  const mx = Math.cos(dir), mz = Math.sin(dir);
  const tc: Command = { ...emptyCommand(), moveX: motion === 'still' ? 0 : mx, moveZ: motion === 'still' ? 0 : mz, sprint: motion === 'sprint' };
  const idle = emptyCommand();
  // Warm up to full speed (sprint ramp included), keeping the shooter out of the way.
  s.x = 1000; s.z = 1000;
  const warm = motion === 'still' ? 1 : motion === 'sprint' ? 30 : 20;
  for (let i = 0; i < warm; i++) step(g, [idle, tc], cfg);
  let rollTicks = 0;
  if (motion === 'roll') {
    // Press roll, then the shot goes off at a random moment of the roll.
    step(g, [idle, { ...tc, roll: true }], cfg);
    rollTicks = Math.floor(rand() * Math.max(1, t.rollTicks));
    for (let i = 0; i < rollTicks; i++) step(g, [idle, { ...tc, roll: true }], cfg);
  }
  // Make sure the target updates before the shooter on the firing tick (the order alternates).
  if ((g.tick + 1) % 2 !== 1) step(g, [idle, tc], cfg);
  // Put the shooter at distance d from the target, at a random bearing, standing still.
  const bear = rand() * Math.PI * 2;
  s.x = t.x - Math.cos(bear) * d; s.z = t.z - Math.sin(bear) * d; s.vx = 0; s.vz = 0;
  // Touch lock: the aim point has been chasing the target (default trail 0.08 s); replay its lag.
  let lagX = t.x, lagZ = t.z;
  if (model === 'touch') {
    // The chase (lockOn.ts) settles to a steady lag of velocity x trail behind a target moving in a straight line.
    const trail = 0.08;
    lagX = t.x - t.vx * trail; lagZ = t.z - t.vz * trail;
  }
  // Sideways aim error for the mouse models, scaled by how fast the target moves across the line.
  const ux = t.x - s.x, uz = t.z - s.z, ul = Math.hypot(ux, uz);
  const px = -uz / ul, pz = ux / ul; // perpendicular
  const vPerp = Math.abs(t.vx * px + t.vz * pz);
  const sigma = model === 'sharp' ? 0.15 + 0.05 * vPerp : model === 'average' ? 0.3 + 0.05 * vPerp : 0;
  const err = sigma * gauss();
  const sc = {
    ...emptyCommand(), ads: aimed, fire: true, aimActive: true, aimDist: d,
    // Read live, after the target has moved this tick: the aim line through where it is now.
    get aim() {
      const cx = model === 'touch' ? lagX + t.vx / T : t.x, cz = model === 'touch' ? lagZ + t.vz / T : t.z;
      return aimThrough(s.x, s.z, cx + px * err, cz + pz * err);
    },
  } as Command;
  step(g, [sc, tc], cfg);
  const shot = g.events.find((e) => e.type === 'shot') as { hit: number | null; aimed: boolean } | undefined;
  if (!shot) throw new Error('no shot fired');
  if (shot.aimed !== aimed) throw new Error('shot type mismatch');
  return shot.hit === 1;
}

// ---------------------------------------------------------------- A. hit rates
const hitRates: Record<string, number> = {};
const t0 = Date.now();
for (const model of MODELS) for (const motion of MOTIONS) for (const d of DISTS) for (const aimed of [false, true]) {
  if (model === 'touch' && aimed) continue; // the touch lock never holds the laser
  let hits = 0;
  for (let i = 0; i < N; i++) if (trial(d, motion, aimed, model)) hits++;
  hitRates[`${model}|${motion}|${d}|${aimed ? 'aim' : 'hip'}`] = hits / N;
}
console.log(`A: ${Object.keys(hitRates).length} cells x ${N} shots in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

// Theory check for perfect hipfire on a still target: P = 2 asin(r/d) / spread.
const theory = Object.fromEntries(DISTS.map((d) => [d, Math.min(1, (2 * Math.asin(Math.min(1, (cfg.playerRadius + cfg.shotHitPad) / d)) * 180 / Math.PI) / cfg.hipSpreadDeg)]));

// Break-even distance where a perfect hipfire lands 50% / 80%.
const rangeFor = (p: number) => (cfg.playerRadius + cfg.shotHitPad) / Math.sin((p * cfg.hipSpreadDeg / 2) * Math.PI / 180);

// ---------------------------------------------------------------- B. cost to the shooter
type CostRow = { from: string; shot: string; ticksToShot: number; aimed: boolean | null; meters1s: number; lostM: number; speedAt: number[] };
// aimTap: Aim and click together; the click only counts once the laser is up (from a sprint the gun
// has to come up first, gunRaiseTime). aimHold0.3: hold Aim 0.3 s to line up, then click.
function cost(from: 'walk' | 'sprint', shot: 'none' | 'hip' | 'aimTap' | 'aimHold0.3'): CostRow {
  const g = fresh();
  const s = g.players[0], t = g.players[1];
  t.x = 0; t.z = 50;
  const idle = emptyCommand();
  const run: Command = { ...emptyCommand(), moveX: 1, aim: 0, aimActive: true, sprint: from === 'sprint' };
  for (let i = 0; i < 40; i++) step(g, [run, idle], cfg);
  const x0 = s.x;
  let shotAt = -1, aimed: boolean | null = null, adsAt = -1;
  const speeds: number[] = [];
  for (let i = 0; i < T; i++) {
    const c = { ...run };
    if (shot === 'hip') c.fire = i === 0;
    if (shot === 'aimTap') { c.ads = shotAt < 0; c.fire = shotAt < 0 && adsAt >= 0; }
    if (shot === 'aimHold0.3') { c.ads = shotAt < 0; c.fire = shotAt < 0 && adsAt >= 0 && i >= 0.3 * T; }
    step(g, [c, idle], cfg);
    if (adsAt < 0 && s.ads) adsAt = i;
    const ev = g.events.find((e) => e.type === 'shot') as { aimed: boolean } | undefined;
    if (shotAt < 0 && ev) { shotAt = i; aimed = ev.aimed; }
    if (i % 6 === 5) speeds.push(+Math.hypot(s.vx, s.vz).toFixed(2));
  }
  return { from, shot, ticksToShot: shotAt, aimed, meters1s: +(s.x - x0).toFixed(3), lostM: 0, speedAt: speeds };
}
// Rule sets: before the 2026-12-05 Aim nerf, the live config, and the live config with Hipfire keeps sprint.
const RULES: Record<string, Partial<Config>> = { before: { adsSpeed: 3.3075, aimInTime: 0, sprintHipfire: 0 }, now: {}, nowSprintHip: { sprintHipfire: 1 } };
const costs: (CostRow & { rules: string })[] = [];
for (const [rules, over] of Object.entries(RULES)) {
  cfg = { ...live, ...over };
  for (const from of ['walk', 'sprint'] as const) {
    const rows = (['none', 'hip', 'aimTap', 'aimHold0.3'] as const).map((sh) => cost(from, sh));
    for (const r of rows) r.lostM = +(rows[0].meters1s - r.meters1s).toFixed(3);
    costs.push(...rows.map((r) => ({ ...r, rules })));
  }
}
cfg = { ...live, aimInTime: 0 };

// ---------------------------------------------------------------- C. real engagement distances
// Hard bots, 1v1 Blitz on the prod maps: distance to the nearest enemy each time anyone fires.
const PROD_MAPS = ['range', 'highrise', 'airport', 'train', 'temple', 'west', 'lab', 'pool', 'mansion', 'garden', 'venice'];
const shotDists: number[] = [];
const hipShotDists: number[] = [];
const mapIds = new Set<string>();
for (let m = 0; m < PROD_MAPS.length * 4; m++) {
  const map = PROD_MAPS[m % PROD_MAPS.length];
  let g: GameState;
  try { g = createGame({ seed: 100 + m, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 1.25, map } }, cfg); } catch { continue; }
  mapIds.add(g.arena.map ?? '?');
  const bots = [new BotBrain('hard'), new BotBrain('hard')];
  for (let i = 0; i < T * 75 && g.phase !== 'matchEnd' && !(g.series && g.series.game > 0); i++) {
    const before = g.players.map((p) => ({ x: p.x, z: p.z }));
    step(g, bots.map((b, k) => b.think(g, k, cfg)), cfg);
    for (const e of g.events as { type: string; player: number; aimed: boolean; railshot?: boolean }[]) {
      if (e.type !== 'shot' || e.railshot) continue;
      const me = before[e.player], o = before[1 - e.player];
      const d = Math.hypot(o.x - me.x, o.z - me.z);
      (e.aimed ? shotDists : hipShotDists).push(d);
    }
  }
}
const pct = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? +s[Math.floor(q * (s.length - 1))].toFixed(1) : NaN; };
const band = (a: number[]) => {
  const edges = [0, 4, 6.5, 10, 14, 19, 99];
  return edges.slice(1).map((hi, i) => ({ band: `${edges[i]}-${hi}`, share: +(a.filter((x) => x >= edges[i] && x < hi).length / Math.max(1, a.length)).toFixed(3) }));
};
const engagement = {
  maps: [...mapIds], aimShots: shotDists.length, hipShots: hipShotDists.length,
  aim: { p10: pct(shotDists, 0.1), p25: pct(shotDists, 0.25), median: pct(shotDists, 0.5), p75: pct(shotDists, 0.75), p90: pct(shotDists, 0.9), bands: band(shotDists) },
  hip: { median: pct(hipShotDists, 0.5) },
};

// What a narrower hip spread would do (pure geometry, perfect aim, any target speed: shots are instant).
const spreadTable = [12.9, 10, 8, 6, 4].map((sp) => ({ spreadDeg: sp, ...Object.fromEntries(DISTS.map((d) => [`${d}m`, +Math.min(1, (2 * Math.asin(Math.min(1, (cfg.playerRadius + cfg.shotHitPad) / d)) * 180 / Math.PI) / sp).toFixed(3)])) }));

const out = {
  config: { hipSpreadDeg: cfg.hipSpreadDeg, hipBloom: cfg.hipBloom, shotRadius: cfg.playerRadius + cfg.shotHitPad, aimShotRadius: cfg.aimShotRadius, walkSpeed: cfg.walkSpeed, sprintSpeed: cfg.sprintSpeed, adsSpeed: cfg.adsSpeed, gunRaiseTime: cfg.gunRaiseTime, sprintShotPause: cfg.sprintShotPause, boltTime: cfg.boltTime },
  trialsPerCell: N, hitRates, theoryStillPerfectHip: theory,
  hipRangeFor: { p80: +rangeFor(0.8).toFixed(2), p50: +rangeFor(0.5).toFixed(2), p33: +rangeFor(1 / 3).toFixed(2) },
  costs, engagement, spreadTable,
};
writeFileSync(OUT, JSON.stringify(out, null, 1));

// ---------------------------------------------------------------- print
const f = (x: number) => `${Math.round(x * 100)}%`.padStart(5);
for (const model of MODELS) {
  console.log(`\n== ${model} aim ==   distance: ${DISTS.map((d) => `${d}m`.padStart(11)).join('')}`);
  for (const motion of MOTIONS) {
    const row = DISTS.map((d) => {
      const h = hitRates[`${model}|${motion}|${d}|hip`], a = hitRates[`${model}|${motion}|${d}|aim`];
      return `${f(h)}/${a === undefined ? '  -  ' : f(a)}`;
    }).join(' ');
    console.log(`${motion.padEnd(8)} hip/aim ${row}`);
  }
}
console.log('\ntheory (perfect hip, still):', theory);
console.log('hip range for 80/50/33%:', out.hipRangeFor);
console.log('\ncosts:'); for (const c of costs) console.log(c.rules.padEnd(13), c.from.padEnd(7), c.shot.padEnd(11), 'shot at tick', String(c.ticksToShot).padStart(3), c.aimed === null ? '    ' : c.aimed ? 'AIM ' : 'HIP ', ' meters in 1s', c.meters1s.toFixed(2), ' lost', c.lostM.toFixed(2), ' speeds', c.speedAt.join(' '));
console.log('\nspread table:'); console.table(spreadTable);
console.log('\nengagement:', JSON.stringify(engagement));
