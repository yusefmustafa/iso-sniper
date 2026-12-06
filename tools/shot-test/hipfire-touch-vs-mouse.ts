/**
 * Hipfire only: phone (touch) vs desktop (mouse) (yusef, 2026-12-06: "on mobile I can rely pretty
 * much only on hip fire to hit shots"). Measurement only: it changes no game rules.
 *
 *   node_modules/.bin/vite-node tools/shot-test/hipfire-touch-vs-mouse.ts [trialsPerCell] [out.json]
 *
 * Every shot goes through the real sim (step / fire / the hip spread RNG). The target moves the way
 * people move in a duel (standing, walking straight, strafing back and forth, sprint-strafing,
 * strafing with rolls) for a random 0.6-1.6 s, then the shooter fires one hip shot from a set distance.
 *
 * How each input aims, every tick, from the state before the tick (what the screen shows):
 *   touch       - the REAL always-on lock (src/input/lockOn.ts) with the live F2 trail (Normal, 0.08 s).
 *                 The thumb does nothing: lifting SHOOT fires along the lock.
 *   touch-off   - same lock with trail Off (dead centre, the rule before 2026-12-04).
 *   touch-strong- same lock with trail Strong (0.13 s).
 *   mouse-ideal - a mouse that is never late and never shakes: the cursor is dead on every frame.
 *                 Same as touch-off. Shows the spread itself is identical on both.
 *   mouse-sharp - a good mouse player: sees the target 0.15 s late, leads half of what they saw,
 *                 and the cursor rests within N(0, 0.12 m) of where they meant.
 *   mouse-avg   - an average mouse player: 0.22 s late, leads 30%, N(0, 0.25 m).
 *   *-mid       - the same hands, but the crosshair goes on the middle of the body as seen on screen
 *                 instead of at rifle height (see Mouse.body).
 * The mouse numbers are assumptions (typical visual-motor tracking lag), not measured hands; the
 * sweep at the end shows how the gap moves with them. The cursor is treated as fixed on the floor
 * (the camera holds the arena), so the shooter's own movement is not counted against the mouse.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config as base, type Config } from '../../src/config';
import { aimThrough, createGame, step } from '../../src/sim/sim';
import { emptyCommand, type Command, type GameState } from '../../src/sim/types';
import { LockOn } from '../../src/input/lockOn';

const cfg: Config = { ...base, powerups: 0 };
const T = cfg.tickRate;
const N = Number(process.argv[2] ?? 3000);
const OUT = process.argv[3] ?? 'stress-out/hipfire-touch-vs-mouse.json';

// The lock's chase reads performance.now(): drive it from the tick clock instead.
let clockMs = 0;
(globalThis as { performance: { now: () => number } }).performance = { now: () => clockMs };

let seedCounter = 7;
function rand() {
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

const MOTIONS = ['still', 'walk', 'strafe', 'sprintStrafe', 'rollStrafe'] as const;
type Motion = typeof MOTIONS[number];
const DISTS = [5, 8, 12, 16, 22];
/** body: where on the body the crosshair goes. 'rifle' = always at rifle height (1.38 m, upper chest),
 * 'middle' = the middle of what they see, height ~ N(1.0 m, 0.25 m). The mouse aims on the rifle-height
 * plane through a 35 deg camera (PR #88/#89, pure projection), so a crosshair at another height on screen
 * aims (1.38 - h) / tan 35 deg off toward or away from the camera. */
type Mouse = { lag: number; lead: number; sigma: number; body?: 'rifle' | 'middle' };
type Model = { kind: 'lock'; trail: number } | ({ kind: 'mouse' } & Mouse);
const MODELS: Record<string, Model> = {
  'touch': { kind: 'lock', trail: 0.08 },
  'touch-off': { kind: 'lock', trail: 0 },
  'touch-strong': { kind: 'lock', trail: 0.13 },
  'mouse-ideal': { kind: 'mouse', lag: 0, lead: 0, sigma: 0 },
  'mouse-sharp': { kind: 'mouse', lag: 0.15, lead: 0.5, sigma: 0.12 },
  'mouse-avg': { kind: 'mouse', lag: 0.22, lead: 0.3, sigma: 0.25 },
  'mouse-sharp-mid': { kind: 'mouse', lag: 0.15, lead: 0.5, sigma: 0.12, body: 'middle' },
  'mouse-avg-mid': { kind: 'mouse', lag: 0.22, lead: 0.3, sigma: 0.25, body: 'middle' },
};
const RIFLE_H = 1.38, TILT = (35 * Math.PI) / 180;
// Toward the camera on the floor (live camera sits at +x, +z from what it looks at, yaw 45 deg).
const CAM_X = Math.SQRT1_2, CAM_Z = Math.SQRT1_2;

/** The target's move command for this tick (strafe patterns pick a new direction every 0.25-0.8 s). */
function mover(motion: Motion) {
  let dir = rand() * Math.PI * 2, left = 0, rollIn = 0.5 + rand() * 0.6;
  // Strafing: mostly back and forth along one line (side to side in front of the shooter), sometimes a new line.
  const line = rand() * Math.PI * 2;
  return (): Command => {
    const c = emptyCommand();
    if (motion === 'still') return c;
    if (motion !== 'walk' && (left -= 1 / T) <= 0) {
      left = 0.25 + rand() * 0.55;
      dir = rand() < 0.75 ? line + (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 0.6 : rand() * Math.PI * 2;
    }
    c.moveX = Math.cos(dir); c.moveZ = Math.sin(dir);
    c.sprint = motion === 'sprintStrafe';
    if (motion === 'rollStrafe' && (rollIn -= 1 / T) <= 0) { c.roll = true; rollIn = 0.9 + rand() * 0.6; }
    return c;
  };
}

/** One hip shot. Returns true if it landed. */
function trial(d: number, motion: Motion, model: Model): boolean {
  const g = fresh();
  const s = g.players[0], t = g.players[1];
  s.x = 1000; s.z = 1000; // out of the way while the target gets moving
  const move = mover(motion);
  const idle = emptyCommand();
  const lock = new LockOn();
  if (model.kind === 'lock') lock.trail = model.trail;
  clockMs = 0;
  const hist: { x: number; z: number; vx: number; vz: number }[] = [];
  const fireAt = Math.round((0.6 + rand() * 1.0) * T);
  // Mouse: where the hand puts the cursor, off from what it meant (one rest error per shot, plus a
  // little shake each frame).
  let restX = model.kind === 'mouse' ? model.sigma * gauss() : 0, restZ = model.kind === 'mouse' ? model.sigma * gauss() : 0;
  if (model.kind === 'mouse' && model.body === 'middle') {
    const h = Math.min(1.8, Math.max(0.3, 1.0 + 0.25 * gauss()));
    const off = (RIFLE_H - h) / Math.tan(TILT); // the rifle plane is above the spot they point at: the aim lands nearer the camera
    restX += CAM_X * off; restZ += CAM_Z * off;
  }
  for (let i = 0; i <= fireAt; i++) {
    const tc = move();
    hist.push({ x: t.x, z: t.z, vx: t.vx, vz: t.vz });
    if (i < fireAt) {
      // Keep the lock chasing every tick, as the game does (it updates on every poll).
      if (model.kind === 'lock') lock.update(0, { x: s.x, z: s.z }, null, [{ x: s.x, z: s.z, alive: true }, { x: t.x, z: t.z, alive: true }], true);
      step(g, [idle, tc], cfg);
      clockMs += 1000 / T;
      continue;
    }
    // Firing tick: put the shooter at distance d at a random bearing (the target's path is what matters).
    const bear = rand() * Math.PI * 2;
    s.x = t.x - Math.cos(bear) * d; s.z = t.z - Math.sin(bear) * d; s.vx = 0; s.vz = 0;
    let aim: number;
    if (model.kind === 'lock') {
      aim = lock.update(0, { x: s.x, z: s.z }, null, [{ x: s.x, z: s.z, alive: true }, { x: t.x, z: t.z, alive: true }], true)!;
    } else {
      const k = Math.max(0, hist.length - 1 - Math.round(model.lag * T));
      const seen = hist[k];
      const cx = seen.x + seen.vx * model.lag * model.lead + restX + 0.03 * gauss();
      const cz = seen.z + seen.vz * model.lag * model.lead + restZ + 0.03 * gauss();
      aim = aimThrough(s.x, s.z, cx, cz);
    }
    const sc: Command = { ...emptyCommand(), fire: true, aimActive: true, aimDist: d, aim };
    step(g, [sc, tc], cfg);
  }
  const shot = g.events.find((e) => e.type === 'shot') as { hit: number | null; aimed: boolean } | undefined;
  if (!shot) throw new Error('no shot fired');
  if (shot.aimed) throw new Error('expected a hip shot');
  return shot.hit === 1;
}

const t0 = Date.now();
const rates: Record<string, Record<string, Record<number, number>>> = {};
for (const [name, model] of Object.entries(MODELS)) {
  rates[name] = {};
  for (const motion of MOTIONS) {
    rates[name][motion] = {};
    for (const d of DISTS) {
      let hits = 0;
      for (let i = 0; i < N; i++) if (trial(d, motion, model)) hits++;
      rates[name][motion][d] = +(hits / N).toFixed(3);
    }
  }
}
// "Duel mix": what a fight looks like (target still 15%, walking 15%, strafing 35%, sprint-strafing 15%, rolling 20%).
const MIX: Record<Motion, number> = { still: 0.15, walk: 0.15, strafe: 0.35, sprintStrafe: 0.15, rollStrafe: 0.2 };
const mix = Object.fromEntries(Object.keys(MODELS).map((m) => [m, Object.fromEntries(DISTS.map((d) => [d, +MOTIONS.reduce((a, mo) => a + MIX[mo] * rates[m][mo][d], 0).toFixed(3)]))]));

// Sweep: how late / how shaky would a mouse player have to be for touch to be ahead, at 12 m, duel mix.
const sweep: { lag: number; sigma: number; hit12: number }[] = [];
const SN = Math.max(500, Math.round(N / 3));
for (const lag of [0, 0.1, 0.15, 0.2, 0.25]) for (const sigma of [0, 0.12, 0.25]) {
  let tot = 0;
  for (const mo of MOTIONS) { let h = 0; for (let i = 0; i < SN; i++) if (trial(12, mo, { kind: 'mouse', lag, lead: 0.4, sigma })) h++; tot += MIX[mo] * h / SN; }
  sweep.push({ lag, sigma, hit12: +tot.toFixed(3) });
}
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${N} shots per cell`);

const out = { config: { hipSpreadDeg: cfg.hipSpreadDeg, shotRadius: cfg.playerRadius + cfg.shotHitPad, walkSpeed: cfg.walkSpeed, sprintSpeed: cfg.sprintSpeed }, trialsPerCell: N, models: MODELS, mixWeights: MIX, rates, duelMix: mix, mouseSweep12m: sweep };
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 1));

const f = (x: number) => `${Math.round(x * 100)}%`.padStart(5);
for (const m of Object.keys(MODELS)) {
  console.log(`\n== ${m} ==`.padEnd(30) + DISTS.map((d) => `${d}m`.padStart(6)).join(''));
  for (const mo of MOTIONS) console.log(`  ${mo}`.padEnd(28) + DISTS.map((d) => f(rates[m][mo][d]).padStart(6)).join(''));
  console.log(`  DUEL MIX`.padEnd(28) + DISTS.map((d) => f(mix[m][d]).padStart(6)).join(''));
}
console.log('\nmouse sweep at 12 m (duel mix):'); console.table(sweep);
