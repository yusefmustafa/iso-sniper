/**
 * Hipfire nerf candidates (yusef 2026-12-12: "I can reliably hit the enemy after shoot-peeking like 3
 * times"). Measurement only. Same shot model as hipfire-touch-vs-mouse.ts (real sim, real lock, assumed
 * mouse hands, duel-mix target movement); runs it once per candidate rule set and reports the chance
 * one hip shot lands and the chance at least one of 3 peek shots lands (1 - miss^3).
 *
 *   node_modules/.bin/vite-node tools/shot-test/hipfire-nerf.ts [trialsPerCell] [out.json] [floor]
 * ('floor' runs the close-up floor set from 2026-12-13 instead of the first set.)
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config as base, type Config } from '../../src/config';
import { aimThrough, createGame, step } from '../../src/sim/sim';
import { emptyCommand, type Command, type GameState } from '../../src/sim/types';
import { LockOn } from '../../src/input/lockOn';

let cfg: Config = { ...base, powerups: 0 };
const T = cfg.tickRate;
const N = Number(process.argv[2] ?? 2000);
const OUT = process.argv[3] ?? 'stress-out/hipfire-nerf.json';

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
const DISTS = [3, 5, 8, 12, 16];
/** body: where on the body the crosshair goes. 'rifle' = always at rifle height (1.38 m, upper chest),
 * 'middle' = the middle of what they see, height ~ N(1.0 m, 0.25 m). The mouse aims on the rifle-height
 * plane through a 35 deg camera (PR #88/#89, pure projection), so a crosshair at another height on screen
 * aims (1.38 - h) / tan 35 deg off toward or away from the camera. */
type Mouse = { lag: number; lead: number; sigma: number; body?: 'rifle' | 'middle' };
type Model = { kind: 'lock'; trail: number } | ({ kind: 'mouse' } & Mouse);
const MODELS: Record<string, Model> = {
  // Touch and controller hip fire both run the same always-on lock (main.ts lockHook, trail Normal).
  'pad/touch': { kind: 'lock', trail: 0.08 },
  'mouse-sharp': { kind: 'mouse', lag: 0.15, lead: 0.5, sigma: 0.12 },
  'mouse-avg': { kind: 'mouse', lag: 0.22, lead: 0.3, sigma: 0.25 },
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


const MIX: Record<Motion, number> = { still: 0.15, walk: 0.15, strafe: 0.35, sprintStrafe: 0.15, rollStrafe: 0.2 };
const VARIANTS: Record<string, Partial<Config>> = process.argv[4] === 'floor' ? {
  // 2026-12-13 (yusef on 18 deg: "closes in very fast as the players run towards each other"): close-up floor.
  'now (10 deg)': {},
  '18 deg': { hipSpreadDeg: 18 },
  '18 + floor 1.5 m': { hipSpreadDeg: 18, hipMinWidth: 1.5 },
  '18 + floor 2 m': { hipSpreadDeg: 18, hipMinWidth: 2 },
  '18 + floor 2.5 m': { hipSpreadDeg: 18, hipMinWidth: 2.5 },
  '15 + floor 2 m': { hipSpreadDeg: 15, hipMinWidth: 2 },
} : {
  'now (10 deg)': {},
  'spread 12.9': { hipSpreadDeg: 12.9 },
  'spread 15': { hipSpreadDeg: 15 },
  'spread 18': { hipSpreadDeg: 18 },
  'hitbox 0.40': { hipHitTrim: 0.05 },
  'hitbox 0.35': { hipHitTrim: 0.1 },
  'range 12 m': { hipRange: 12 },
  'range 10 m': { hipRange: 10 },
  '12.9 + 0.40': { hipSpreadDeg: 12.9, hipHitTrim: 0.05 },
  '15 + 0.35': { hipSpreadDeg: 15, hipHitTrim: 0.1 },
};
const t0 = Date.now();
const out: Record<string, Record<string, Record<number, { shot: number; peek3: number }>>> = {};
for (const [vname, v] of Object.entries(VARIANTS)) {
  out[vname] = {};
  cfg = { ...base, powerups: 0, ...v };
  for (const [mname, model] of Object.entries(MODELS)) {
    out[vname][mname] = {};
    for (const d of DISTS) {
      let p = 0;
      for (const mo of MOTIONS) { let h = 0; for (let i = 0; i < N; i++) if (trial(d, mo, model)) h++; p += MIX[mo] * h / N; }
      out[vname][mname][d] = { shot: +p.toFixed(3), peek3: +(1 - (1 - p) ** 3).toFixed(3) };
    }
  }
}
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${N} shots per motion per cell`);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ trialsPerCell: N, mixWeights: MIX, variants: VARIANTS, results: out }, null, 1));
const f = (x: number) => `${Math.round(x * 100)}%`;
for (const m of Object.keys(MODELS)) {
  console.log(`\n== ${m}: one shot / 3 peeks ==`.padEnd(32) + DISTS.map((d) => `${d}m`.padStart(11)).join(''));
  for (const v of Object.keys(out)) if (out[v][m]) console.log(`  ${v}`.padEnd(30) + DISTS.map((d) => `${f(out[v][m][d].shot)}/${f(out[v][m][d].peek3)}`.padStart(11)).join(''));
}
