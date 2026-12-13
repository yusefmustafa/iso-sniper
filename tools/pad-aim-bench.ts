// Controller Aim (laser) bench, 2026-12-06 (yusef: "ADS sensitivity was way too high", set to 50%, still high).
// Drives the real Gamepad class with LT held and a scripted thumb, 60 ticks a second, no browser.
//   npx vite-node tools/pad-aim-bench.ts           SENS=0.5,1 to pick sensitivities
//
// The thumb ("hand") sees the laser 150 ms late, like a person. Two hands, one per stick model:
//  - point model (the old one): you point the stick where you want the laser (THUMB deg sd, default 4), then turns
//    the thumb by error / sens (it learns the sensitivity), each move off by THUMB/2 + 10%. A held thumb trembles ~0.5 deg.
//  - rate model (new): the push is a speed. It learns the response curve and pushes for the speed that would close
//    the error in 0.4 s, sideways toward the target, 15% push error; lets go once it sees itself on.
// A target 15 m out is "on" within atan(0.45 / 15) = 1.7 deg (the bullet hitbox half-width).
import * as newPad from '../src/input/gamepad';
import { aimSens } from '../src/input/sensitivity';
import { CAMERA_YAW } from '../src/input/devices';

// OLD=/path/to/an/old/gamepad.ts benches another copy (the "before").
const padMod: typeof newPad = process.env.OLD ? await import(/* @vite-ignore */ process.env.OLD) : newPad;
const { Gamepad } = padMod;
const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
const fake = { index: 0, id: 'bench', axes: [0, 0, 0, 0], buttons };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [fake] }, configurable: true });
let now = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });

const deg = Math.PI / 180;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
let seed = 7;
const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());

/** Stick axes that point the aim at world angle a (inverse of screenToWorldDir) with push m. */
function axesFor(a: number, m: number): [number, number] {
  const wx = Math.cos(a), wz = Math.sin(a);
  const c = Math.cos(CAMERA_YAW), s = Math.sin(CAMERA_YAW);
  // world = (sx c - sy s, -sx s - sy c)  =>  sx = wx c - wz s, sy = -wx s - wz c
  const sx = wx * c - wz * s, sy = -wx * s - wz * c;
  return [sx * m, -sy * m];
}

const padCfg = (padMod as unknown as { padAim?: { style: string; speed: number; curve: number; deadzone: number } }).padAim;
const model = padCfg?.style ?? 'point';

const TOL = Math.atan(0.45 / 15);
const DELAY = 9; // ticks (150 ms)
/** How precisely a thumb points a stick at a direction (sd). */
const THUMB = +(process.env.THUMB ?? 4) * deg;

/** Curve inverse for the rate hand: push needed for a turn speed (rad/s). */
function pushFor(rate: number): number {
  if (!padCfg) return 0;
  const max = padCfg.speed * deg * aimSens.value;
  const u = Math.min(1, rate / max);
  const m = Math.pow(u, 1 / padCfg.curve);
  return padCfg.deadzone + (1 - padCfg.deadzone) * m;
}

function trial(err0: number, hand: 'auto') {
  const pad = new Gamepad(0, 'bench');
  fake.axes = [0, 0, 0, 0];
  buttons[6] = { pressed: true, value: 1 }; // LT held from the start: laser up at aim 0
  pad.poll(); pad.endTick(); // (Aim pressed a tick before the thumb moves)
  const hist: number[] = [];
  let thumb: number | null = null, thumbAt = -1e9, tremor = 0;
  let firstOn: number | null = null, settled: number | null = null, onRun = 0, overshoot = 0;
  let fired: boolean | null = null, looksOn = 0;
  const T = err0;
  let L = 0;
  for (let t = 0; t < 180; t++) {
    now = t * (1000 / 60);
    const seen = hist.length > DELAY ? hist[hist.length - 1 - DELAY] : 0;
    const e = wrap(T - seen);
    if (model === 'point') {
      if (thumb === null) { thumb = T + gauss() * THUMB; thumbAt = t; }
      else if (t - thumbAt >= 15 && Math.abs(e) > TOL) { const mv = e / aimSens.value; thumb += mv + gauss() * (THUMB * 0.5 + 0.1 * Math.abs(mv)); thumbAt = t; }
      tremor = tremor * 0.9 + gauss() * 0.5 * deg * 0.44;
      const [x, y] = axesFor(thumb + tremor, 1);
      fake.axes = [0, 0, x, y];
    } else {
      if (Math.abs(e) < TOL * 0.6) fake.axes = [0, 0, 0, 0];
      else {
        const want = Math.abs(e) / 0.4;
        const m = Math.min(1, pushFor(want) * (1 + 0.15 * gauss()));
        // Push sideways from the laser, toward the target.
        const [x, y] = axesFor(seen + Math.sign(e) * Math.PI / 2, m);
        fake.axes = [0, 0, x, y];
      }
    }
    const c = pad.poll();
    pad.endTick();
    L = c.aim;
    hist.push(L);
    const off = wrap(T - L);
    if (Math.sign(off) !== Math.sign(T) && Math.abs(off) > overshoot) overshoot = Math.abs(off);
    if (Math.abs(off) <= TOL) { if (firstOn === null) firstOn = t; onRun++; if (onRun >= 12 && settled === null) settled = t - 11; } else onRun = 0;
    // A person fires once they have SEEN the laser on for 100 ms (and they see 150 ms late).
    looksOn = Math.abs(e) <= TOL && t > DELAY ? looksOn + 1 : 0;
    if (fired === null && looksOn >= 6) fired = Math.abs(off) <= TOL;
  }
  buttons[6] = { pressed: false, value: 0 };
  return { firstOn, settled, overshoot: overshoot / deg, fired };
}

function steady(): number {
  // Hold the laser on a target with the thumb resting on the stick at a full push (point) / near centre (rate).
  const pad = new Gamepad(0, 'bench');
  buttons[6] = { pressed: true, value: 1 };
  let tremor = 0, sum = 0, n = 0;
  const base = 0;
  for (let t = 0; t < 120; t++) {
    now = t * (1000 / 60);
    tremor = tremor * 0.9 + gauss() * 0.5 * deg * 0.44;
    if (model === 'point') { const [x, y] = axesFor(base + tremor, 1); fake.axes = [0, 0, x, y]; }
    else { const [x, y] = axesFor(base + Math.PI / 2 + tremor * 20, 0.1 + Math.abs(tremor) * 5); fake.axes = [0, 0, x, y]; }
    const c = pad.poll(); pad.endTick();
    if (t > 30) { sum += Math.abs(wrap(c.aim - base)); n++; }
  }
  buttons[6] = { pressed: false, value: 0 };
  return sum / n / deg;
}

function sweep(): number {
  const pad = new Gamepad(0, 'bench');
  buttons[6] = { pressed: true, value: 1 };
  fake.axes = [0, 0, 0, 0];
  now = 0; pad.poll(); pad.endTick();
  // Full push 90 deg to the side, 0.5 s.
  let a0 = 0, a1 = 0;
  for (let t = 1; t <= 30; t++) {
    now = t * (1000 / 60);
    const [x, y] = model === 'point' ? axesFor(Math.min(1, t / 3) * Math.PI / 2, 1) : axesFor(Math.PI / 2, 1);
    fake.axes = [0, 0, x, y];
    const c = pad.poll(); pad.endTick();
    if (t === 6) a0 = c.aim; if (t === 30) a1 = c.aim;
  }
  buttons[6] = { pressed: false, value: 0 };
  return model === 'point' ? Infinity : (wrap(a1 - a0) / deg) / (24 / 60);
}

/** Keep the laser on a target strafing across you at walk speed (4.7 m/s) 12 m out (~22 deg/s) for 2 s. */
function track(): number {
  const pad = new Gamepad(0, 'bench');
  buttons[6] = { pressed: true, value: 1 };
  fake.axes = [0, 0, 0, 0];
  pad.poll(); pad.endTick();
  const w = Math.atan(4.725 / 12), tol = Math.atan(0.45 / 12);
  const hist: number[] = [];
  let thumb: number | null = null, thumbAt = -1e9, on = 0, n = 0;
  for (let t = 0; t < 150; t++) {
    now = t * (1000 / 60);
    const T = (w * t) / 60;
    const seenL = hist.length > DELAY ? hist[hist.length - 1 - DELAY] : 0;
    const seenT = Math.max(0, (w * (t - DELAY)) / 60);
    const e = wrap(seenT - seenL);
    if (model === 'point') {
      // Point the thumb where the target will be (leads by the reaction time), re-aim every 150 ms.
      if (thumb === null || t - thumbAt >= 9) { thumb = (thumb ?? 0) + (e + w * 0.15) / (thumb === null ? 1 : aimSens.value) + gauss() * THUMB * 0.5; thumbAt = t; }
      const [x, y] = axesFor(thumb, 1); fake.axes = [0, 0, x, y];
    } else {
      const want = w + e / 0.25;
      const m = Math.min(1, pushFor(Math.abs(want)) * (1 + 0.15 * gauss()));
      const [x, y] = axesFor(seenL + Math.sign(want) * Math.PI / 2, m); fake.axes = [0, 0, x, y];
    }
    const c = pad.poll(); pad.endTick();
    hist.push(c.aim);
    if (t >= 30) { n++; if (Math.abs(wrap(T - c.aim)) <= tol) on++; }
  }
  buttons[6] = { pressed: false, value: 0 };
  return on / n;
}

const sensList = (process.env.SENS ?? '0.5,1').split(',').map(Number);
console.log(`thumb pointing error ${THUMB / deg} deg; model: ${model}${padCfg ? ` (speed ${padCfg.speed} deg/s at 100%, curve x^${padCfg.curve}, deadzone ${padCfg.deadzone})` : ''}`);
for (const s of sensList) {
  aimSens.value = s;
  const sw = sweep();
  console.log(`\nsensitivity ${Math.round(s * 100)}%`);
  console.log(`  full-push sweep            ${isFinite(sw) ? `${Math.round(sw)} deg/s` : 'instant (laser jumps to the thumb)'}`);
  console.log(`  laser wobble holding still ${steady().toFixed(2)} deg avg  (target 1.7 deg wide each side at 15 m)`);
  const tr = Array.from({ length: 100 }, track).reduce((a, b) => a + b, 0) / 100;
  console.log(`  tracking a walking target  on target ${Math.round(tr * 100)}% of the time (12 m)`);
  for (const e of [3, 8, 25]) {
    const rs = Array.from({ length: 200 }, () => trial(e * deg, 'auto'));
    const on = rs.filter((r) => r.settled !== null).map((r) => r.settled!).sort((a, b) => a - b);
    const med = on.length ? Math.round((on[on.length >> 1] * 1000) / 60) : NaN;
    const ov = rs.map((r) => r.overshoot).sort((a, b) => a - b);
    const hit = rs.filter((r) => r.fired).length / rs.length;
    console.log(`  correct ${String(e).padStart(2)} deg: settles ${Math.round((100 * on.length) / rs.length)}% in 3 s, median ${med} ms; overshoot median ${ov[100].toFixed(1)} / p90 ${ov[180].toFixed(1)} deg; shot when it looks on hits ${Math.round(hit * 100)}%`);
  }
}
