/**
 * Roll strength test (yusef, 2026-12-05: "rolling might need to be nerfed"). Measurement only.
 *
 *   node_modules/.bin/vite-node tools/shot-test/roll-strength.ts [runs] [out.json]
 *
 * Everything moves through the real sim (step) on an empty 400 m arena. Rule sets: today, the F2
 * 'Roll back-off' Mild / Strong presets, and the F2 cooldown picks 0.85 s / 1 s.
 *   A. Travel: meters covered in 1, 2, 3 and 5 s by walking, sprinting, and by rolling every time
 *      the roll is ready (sprinting or walking in between), plus how many rolls that is.
 *   B. How hard the mover is to hit: a hitscan Aim shot from 12 m (and 8 m) at a random moment,
 *      with the shooter's aim line set from where the target was a reaction time ago (0.2 s), either
 *      straight at it or leading it by its velocity then. A hit is a line within shotRadius (0.45 m)
 *      of the target's center. Target behaviours: strafing walk / sprint, walk with random direction
 *      changes (juke), and roll spam across the line (random side each roll) with walk or sprint
 *      between. Also how much of the time the target's own gun is up (it can't shoot mid-roll or
 *      sprinting), the price it pays.
 * The shooter model is an assumption (no human aim data), the same for every behaviour.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config as base, type Config } from '../../src/config';
import { createGame, gunUp, step } from '../../src/sim/sim';
import { emptyCommand, type Command, type GameState } from '../../src/sim/types';

const RUNS = Number(process.argv[2] ?? 300);
const OUT = process.argv[3] ?? 'stress-out/roll-strength.json';

// 2026-12-05 evening: the default roll became 4.5 m with 0.12 s i-frames ('now'); 'old' is the roll before.
const RULES: Record<string, Partial<Config>> = {
  old: { rollDistance: 5.25, rollInvulnTime: 0 },
  now: {},
  mild: { rollStale: 1, rollStaleMax: 3, rollStaleWindow: 0.6, rollStaleDistance: 0.1, rollStaleCooldown: 0.5 },
  strong: { rollStale: 1, rollStaleMax: 2, rollStaleWindow: 1, rollStaleDistance: 0.15, rollStaleCooldown: 1 },
  cd085: { rollCooldown: 0.85 },
  cd1: { rollCooldown: 1 },
  m4: { rollDistance: 4 },
};

let seedCounter = 7;
function rand() {
  let t = (seedCounter = (seedCounter + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function fresh(cfg: Config): GameState {
  const g = createGame({ seed: 1, players: 2, rules: { mode: 'hp', hp: 3, minutes: 9, map: 'range' } }, cfg);
  g.arena = { ...g.arena, width: 400, depth: 400, boxes: [], movers: undefined, moverBase: undefined, holes: undefined, rafts: undefined };
  g.phase = 'playing'; g.phaseTicks = 1e9;
  g.pickups = []; g.pickupClock = -1e9;
  for (const p of g.players) { p.x = 0; p.z = 0; p.vx = 0; p.vz = 0; p.invulnTicks = 0; p.stance = 'normal'; }
  g.players[0].x = 1000; g.players[0].z = 1000; // the idle "shooter" stays out of the way
  return g;
}

type Behaviour = 'walk' | 'sprint' | 'juke' | 'rollWalk' | 'rollSprint';
/** A target's command each tick; side is +1/-1 across the line (the z axis), flipped by the behaviour. */
function driver(b: Behaviour) {
  let side = rand() < 0.5 ? 1 : -1, nextFlip = 0, prevStance = 'normal';
  return (g: GameState, tick: number, T: number): Command => {
    const p = g.players[1];
    const c: Command = { ...emptyCommand(), aim: Math.PI / 2, aimActive: true };
    if (b === 'juke' && tick >= nextFlip) { side = rand() < 0.5 ? 1 : -1; nextFlip = tick + Math.round(T * (0.25 + rand() * 0.5)); }
    const rolling = b === 'rollWalk' || b === 'rollSprint';
    // Roll spam: press the moment a roll can go; pick a fresh random side for each roll.
    if (rolling && p.stance !== 'roll' && p.rollCooldownTicks === 0) {
      if (prevStance !== 'pressed') side = rand() < 0.5 ? 1 : -1;
      c.roll = tick % 2 === 0; // fresh presses (a held button only rolls once)
      prevStance = 'pressed';
    } else if (p.stance === 'roll') prevStance = 'roll';
    c.moveZ = side;
    c.sprint = b === 'sprint' || b === 'rollSprint';
    return c;
  };
}

/** Run a behaviour for `secs`, returning the target's path (x, z, vx, vz, gun up) each tick and its roll count. */
function run(cfg: Config, b: Behaviour, secs: number, straight = false) {
  const T = cfg.tickRate;
  const g = fresh(cfg);
  const drive = driver(b);
  const idle = emptyCommand();
  const path: { x: number; z: number; vx: number; vz: number; up: boolean; guard: boolean }[] = [];
  let rolls = 0;
  for (let i = 0; i < secs * T; i++) {
    const c = drive(g, i, T);
    if (straight) { c.moveZ = 1; c.moveX = 0; }
    step(g, [idle, c], cfg);
    const p = g.players[1];
    if (g.events.some((e) => e.type === 'roll' || e.type === 'phase')) rolls++;
    path.push({ x: p.x, z: p.z, vx: p.vx, vz: p.vz, up: gunUp(p), guard: p.rollGuardTicks > 0 });
  }
  return { path, rolls };
}

// ---------------------------------------------------------------- A. travel
const travel: Record<string, Record<string, { m1: number; m2: number; m3: number; m5: number; rolls5: number }>> = {};
for (const [name, over] of Object.entries(RULES)) {
  const cfg = { ...base, powerups: 0, ...over } as Config;
  const T = cfg.tickRate;
  travel[name] = {};
  for (const b of ['walk', 'sprint', 'rollWalk', 'rollSprint'] as Behaviour[]) {
    const { path, rolls } = run(cfg, b, 5, true);
    const at = (s: number) => +(path[s * T - 1].z).toFixed(2);
    travel[name][b] = { m1: at(1), m2: at(2), m3: at(3), m5: at(5), rolls5: rolls };
  }
}

// ---------------------------------------------------------------- B. how hard to hit
const REACT = 0.2;
const hitRates: Record<string, Record<string, Record<string, number>>> = {};
const gunUpShare: Record<string, Record<string, number>> = {};
const guardShare: Record<string, Record<string, number>> = {};
for (const [name, over] of Object.entries(RULES)) {
  const cfg = { ...base, powerups: 0, ...over } as Config;
  const T = cfg.tickRate;
  const r = cfg.playerRadius + cfg.shotHitPad;
  const lag = Math.round(REACT * T);
  hitRates[name] = {}; gunUpShare[name] = {}; guardShare[name] = {};
  for (const b of ['walk', 'sprint', 'juke', 'rollWalk', 'rollSprint'] as Behaviour[]) {
    const cells: Record<string, [number, number]> = {};
    let up = 0, upN = 0, guard = 0;
    for (let k = 0; k < RUNS; k++) {
      const { path } = run(cfg, b, 8);
      for (let s = 0; s < 40; s++) {
        const i = Math.floor((2 + rand() * 6) * T) - 1; // a random moment 2-8 s in
        const now = path[i], then = path[i - lag];
        for (const d of [8, 12]) {
          // Shooter sits d meters away along -x, so the target's z is sideways to the shot line.
          // Aim point: where it was REACT ago (still), or that plus its velocity then x REACT (lead).
          for (const model of ['still', 'lead'] as const) {
            const az = then.z + (model === 'lead' ? then.vz * REACT : 0);
            const ax = then.x + (model === 'lead' ? then.vx * REACT : 0);
            // Line from the shooter (now.x - d, then.z) through the aim point; distance of the target's center from it.
            const sx = then.x - d, sz = then.z;
            const ux = ax - sx, uz = az - sz, ul = Math.hypot(ux, uz);
            const miss = Math.abs((now.x - sx) * uz - (now.z - sz) * ux) / ul;
            const key = `${d}m-${model}`;
            const cell = cells[key] ?? (cells[key] = [0, 0]);
            if (miss <= r && !now.guard) cell[0]++; // a shot in a roll's i-frames passes through
            cell[1]++;
          }
        }
      }
      for (let i = 2 * T; i < path.length; i++) { up += +path[i].up; guard += +path[i].guard; upN++; }
    }
    hitRates[name][b] = Object.fromEntries(Object.entries(cells).map(([k, [h, n]]) => [k, +(h / n).toFixed(3)]));
    gunUpShare[name][b] = +(up / upN).toFixed(3);
    guardShare[name][b] = +(guard / upN).toFixed(3);
  }
}

const out = { runs: RUNS, reactionSec: REACT, travel, hitRates, gunUpShare, guardShare };
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
