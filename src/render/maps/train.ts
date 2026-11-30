import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { canvasTex, css, glowSprite, Kit, rng, speckle, tickWind, windMat } from './kit';
import { crate, shade, tree } from './props';
import type { ThemeFn } from './theme';

/**
 * Train: two freight trains running side by side across open country, fighting on the roofs.
 * Boxcars, a hopper, a flatcar with a container. Planks thrown across between the trains.
 * The world rushes by underneath: sleepers, telegraph poles, trees, a farm; wind streaks.
 * The trains themselves stay put in the sim (the ground moves), so nothing here is netcode.
 */

const G = -4.4; // the ground, under the roofs (roofs are the play floor at 0)
const SPEED = 19; // m/s the world scrolls by
const BODY_BOT = G + 1.15;

type Span = { x0: number; x1: number; z0: number; z1: number };

const CAR_COLORS = [0x9a3a26, 0x3a5a7a, 0x6a6e44, 0x8a5a2a, 0x5a3a5a, 0x2f6a5a];

function bogie(k: Kit, x: number, zc: number, wid: number) {
  k.box(x, G + 0.55, zc, 2.2, 0.35, wid * 0.7, 0x2a2a2c, { mat: 'metal' });
  for (const dx of [-0.65, 0.65]) for (const s of [-1, 1]) {
    k.part(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 16), 0x3a3a3c, x + dx, G + 0.46, zc + s * (wid * 0.36), { rx: Math.PI / 2, mat: 'metal' });
  }
  k.box(x, G + 0.9, zc, 2.0, 0.25, wid * 0.8, 0x1e1e20, { mat: 'metal' });
}

/** A car under a stretch of roof. `type` picks the body. The top is flush at y = 0. */
function car(k: Kit, s: Span, type: number, color: number, seed: number) {
  const r = rng(seed);
  const len = s.x1 - s.x0, wid = s.z1 - s.z0, xc = (s.x0 + s.x1) / 2, zc = (s.z0 + s.z1) / 2;
  const h = -BODY_BOT;
  // Underframe and bogies.
  k.box(xc, BODY_BOT - 0.25, zc, len - 0.3, 0.3, wid - 0.6, 0x1a1a1c, { mat: 'metal' });
  for (const bx of [s.x0 + 2.2, s.x1 - 2.2]) if (len > 5) bogie(k, bx, zc, wid);
  if (type === 2) {
    // Flatcar: a thick steel deck at roof height, the frame open underneath.
    k.box(xc, -0.42, zc, len, 0.42, wid, 0x5a4a3a, { mat: 'rough' });
    for (let x = s.x0 + 0.3; x < s.x1; x += 0.34) k.box(x, -0.01, zc, 0.3, 0.012, wid - 0.1, shade(0x7a6248, 0.85 + r() * 0.3), { mat: 'rough', shadow: false });
    for (const sz of [-1, 1]) k.box(xc, -0.9, zc + sz * (wid / 2 - 0.15), len, 0.5, 0.3, color, { mat: 'metal' });
    k.box(xc, BODY_BOT, zc, len - 0.6, 0.35, 0.8, 0x2a2a2c, { mat: 'metal' }); // center sill
    k.box(xc, BODY_BOT, zc, 0.3, -BODY_BOT - 0.9, wid - 0.6, 0x2a2a2c, { mat: 'metal' });
    return;
  }
  if (type === 1) {
    // Hopper: sloped chutes below, ribbed sides, a roof hatch row.
    k.box(xc, BODY_BOT + 0.9, zc, len, h - 0.9, wid, color, { mat: 'satin' });
    for (let i = 0; i < 3; i++) {
      const cx = s.x0 + len * (i + 0.5) / 3;
      k.part(new THREE.CylinderGeometry(wid * 0.42, 0.35, 0.9, 4, 1), shade(color, 0.8), cx, BODY_BOT + 0.45, zc, { ry: Math.PI / 4, mat: 'satin' });
    }
    for (let x = s.x0 + 0.6; x < s.x1 - 0.3; x += 1.1) for (const sz of [-1, 1]) k.box(x, BODY_BOT + 0.9, zc + sz * (wid / 2 + 0.03), 0.12, h - 0.95, 0.06, shade(color, 0.78), { mat: 'satin' });
    for (let x = s.x0 + 1.2; x < s.x1 - 0.8; x += 1.8) k.box(x, -0.005, zc, 1.1, 0.01, wid * 0.5, shade(color, 0.7), { mat: 'satin', shadow: false });
  } else {
    // Boxcar: ribbed sides, a sliding door, a wooden roofwalk down the middle.
    k.box(xc, BODY_BOT, zc, len, h, wid, color, { mat: 'rough' });
    for (let x = s.x0 + 0.45; x < s.x1 - 0.2; x += 0.9) for (const sz of [-1, 1]) k.box(x, BODY_BOT + 0.1, zc + sz * (wid / 2 + 0.03), 0.08, h - 0.2, 0.06, shade(color, 0.78), { mat: 'rough' });
    for (const sz of [-1, 1]) {
      const dx = xc + (r() - 0.5) * len * 0.3;
      k.box(dx, BODY_BOT + 0.15, zc + sz * (wid / 2 + 0.06), 2.4, h - 0.45, 0.05, shade(color, 0.86), { mat: 'rough' });
      k.box(dx, BODY_BOT + h - 0.35, zc + sz * (wid / 2 + 0.1), 3.0, 0.1, 0.06, 0x2a2a2c, { mat: 'metal' });
      // Stenciled reporting marks.
      k.box(xc - len * 0.32, BODY_BOT + h * 0.6, zc + sz * (wid / 2 + 0.04), 1.4, 0.18, 0.01, 0xe8e0d0, { mat: 'matte', shadow: false });
      k.box(xc - len * 0.32, BODY_BOT + h * 0.45, zc + sz * (wid / 2 + 0.04), 0.9, 0.12, 0.01, 0xe8e0d0, { mat: 'matte', shadow: false });
    }
    // Roof seams and the roofwalk.
    for (let x = s.x0 + 1.1; x < s.x1 - 0.5; x += 1.1) k.box(x, -0.02, zc, 0.06, 0.03, wid - 0.1, shade(color, 0.7), { mat: 'rough', shadow: false });
    k.box(xc, 0, zc, len - 0.4, 0.025, 0.9, 0x7a6248, { mat: 'rough', shadow: false });
    for (let x = s.x0 + 0.3; x < s.x1 - 0.3; x += 0.35) k.box(x, 0.025, zc, 0.04, 0.005, 0.9, 0x5a4634, { mat: 'rough', shadow: false });
  }
  // A lip round the roof edge and a ladder at each end.
  for (const sz of [-1, 1]) k.box(xc, -0.12, zc + sz * (wid / 2 - 0.02), len, 0.14, 0.08, shade(color, 0.62), { mat: 'rough' });
  for (const ex of [s.x0, s.x1]) {
    k.box(ex, -0.12, zc, 0.08, 0.14, wid, shade(color, 0.62), { mat: 'rough' });
    const dir = ex === s.x0 ? -1 : 1;
    for (const sz of [-0.35, 0.35]) k.box(ex + dir * 0.06, BODY_BOT, zc + sz * wid, 0.05, h - 0.1, 0.05, 0x2a2a2c, { mat: 'metal' });
    for (let y = BODY_BOT + 0.3; y < -0.2; y += 0.42) k.box(ex + dir * 0.08, y, zc, 0.04, 0.04, wid * 0.7, 0x2a2a2c, { mat: 'metal' });
  }
}

function coupling(k: Kit, x: number, zc: number) {
  // The steel bridge plate over the knuckle, a little lower than the roofs, chains each side.
  k.box(x, -0.08, zc, 1.5, 0.08, 1.5, 0x4a4c50, { mat: 'metal' });
  for (let i = -2; i <= 2; i++) k.box(x + i * 0.28, 0, zc, 0.04, 0.012, 1.4, 0x6a6c70, { mat: 'metal', shadow: false });
  k.box(x, BODY_BOT + 0.2, zc, 1.4, 0.4, 0.45, 0x2a2a2c, { mat: 'metal' }); // knuckle
  for (const s of [-1, 1]) k.rod(x, -0.35, zc + s * 0.78, 0.025, 1.3, 0x8a8c90, { mat: 'metal' });
}

function plank(k: Kit, x: number, seed: number) {
  const r = rng(seed);
  for (let i = 0; i < 4; i++) {
    const dx = -0.66 + i * 0.44 + (r() - 0.5) * 0.05;
    k.box(x + dx, -0.02, (r() - 0.5) * 0.12, 0.4, 0.07, 3.9 + r() * 0.3, shade(0x9a7450, 0.8 + r() * 0.35), { mat: 'rough', ry: (r() - 0.5) * 0.06 });
  }
  for (const z of [-1.3, 1.3]) k.box(x, 0.05, z, 1.8, 0.03, 0.16, 0x5a4634, { mat: 'rough' });
}

function container(k: Kit, b: Box, color: number) {
  k.box(b.x, 0, b.z, b.w, b.h, b.d, color, { mat: 'satin' });
  for (let x = b.x - b.w / 2 + 0.15; x < b.x + b.w / 2; x += 0.3) for (const sz of [-1, 1]) k.box(x, 0.08, b.z + sz * (b.d / 2 + 0.02), 0.13, b.h - 0.16, 0.04, shade(color, 0.82), { mat: 'satin' });
  for (const yy of [0, b.h - 0.1]) k.box(b.x, yy, b.z, b.w + 0.04, 0.1, b.d + 0.04, shade(color, 0.6), { mat: 'metal' });
  for (const sx of [-1, 1]) {
    k.box(b.x + sx * (b.w / 2 + 0.01), 0.1, b.z, 0.04, b.h - 0.2, b.d - 0.1, shade(color, 0.9), { mat: 'satin' });
    for (const zz of [-0.35, 0.35]) k.box(b.x + sx * (b.w / 2 + 0.04), 0.1, b.z + zz, 0.05, b.h - 0.2, 0.05, 0x8a8c90, { mat: 'metal' });
  }
  k.box(b.x - b.w * 0.2, b.h * 0.55, b.z + (b.z < 0 ? 1 : -1) * (b.d / 2 + 0.03), 2.2, 0.4, 0.01, 0xf4f0e8, { mat: 'matte', shadow: false });
}

/** One stretch of passing country, built at local x in [-L/2, L/2]. */
function countryTile(k: Kit, L: number, seed: number, leafMat: THREE.Material) {
  const r = rng(seed);
  const hz = 7.2;
  // Telegraph poles on the far side with their crossarms.
  for (let x = -L / 2 + 4; x < L / 2; x += 16) {
    k.cyl(x, G, -hz - 3.6, 0.13, 9.2, 0x4a3a2a, { seg: 7, mat: 'rough' });
    k.box(x, G + 8.4, -hz - 3.6, 0.12, 0.14, 2.0, 0x4a3a2a, { mat: 'rough' });
    for (const dz of [-0.8, -0.3, 0.3, 0.8]) k.cyl(x, G + 8.54, -hz - 3.6 + dz, 0.05, 0.14, 0x8aa8c0, { seg: 6, mat: 'glossy' });
  }
  // Trees and hedgerows beyond, low brush on the near side (it stays under the roofs).
  for (let i = 0; i < 9; i++) {
    const x = -L / 2 + r() * L, z = -hz - 6 - r() * 24;
    k.at(0, G, 0, 0, () => tree(k, x, z, 5 + r() * 5, seed * 31 + i, { pine: r() < 0.4, leaf: [0x4f7a34, 0x5e8a3a, 0x3f6b2e][i % 3], leafMat }));
  }
  for (let i = 0; i < 14; i++) {
    const x = -L / 2 + r() * L, z = hz + 3 + r() * 14;
    k.sphere(x, G + 0.3, z, 0.6 + r() * 0.8, shade(0x5a7a34, 0.8 + r() * 0.4), { seg: 8, sy: 0.6, mat: leafMat });
  }
  // Fences along the fields.
  for (const z of [-hz - 5.2, hz + 4.2]) for (let x = -L / 2; x < L / 2; x += 2.4) {
    k.box(x, G, z, 0.12, 1.0, 0.12, 0x8a6a48, { mat: 'rough' });
    k.box(x + 1.2, G + 0.7, z, 2.4, 0.08, 0.05, 0x8a6a48, { mat: 'rough' });
  }
  // Now and then a farm: a red barn and a silo far off.
  if (seed % 2 === 0) {
    const x = (r() - 0.5) * L * 0.5, z = -hz - 22;
    k.box(x, G, z, 7, 4, 5, 0xa8402e, { mat: 'rough' });
    k.part(new THREE.CylinderGeometry(0.01, 4.4, 2.6, 4, 1), 0x5a4a44, x, G + 5.3, z, { ry: Math.PI / 4, mat: 'rough' });
    k.cyl(x + 6, G, z - 1, 1.5, 8, 0xc8c4bc, { seg: 14, mat: 'metal' });
    k.sphere(x + 6, G + 8, z - 1, 1.5, 0xa8a49c, { seg: 14, sy: 0.6, mat: 'metal' });
  } else {
    // A road crossing with its signal.
    const x = (r() - 0.5) * L * 0.4;
    k.flat(x, G + 0.03, -hz - 16, 5, 26, 0x4a4a4c);
    k.flat(x, G + 0.03, hz + 11, 5, 14, 0x4a4a4c);
    k.cyl(x - 3.2, G, hz + 2.4, 0.08, 2.8, 0xe8e8e8, { mat: 'metal' });
    k.box(x - 3.2, G + 2.2, hz + 2.4, 1.0, 0.16, 0.06, 0xf0f0f0, { mat: 'satin', rz: 0.7 });
    k.box(x - 3.2, G + 2.2, hz + 2.4, 1.0, 0.16, 0.06, 0xf0f0f0, { mat: 'satin', rz: -0.7 });
  }
}

export const train: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;

  // The rushing ground: grass fields, and a ballast bed with sleepers under each train.
  const groundTex = canvasTex(512, 512, (g, w, h) => {
    speckle(g, w, h, 0x7a9a4a, [{ color: 0x6a8a3e, n: 2200, size: [1, 4], alpha: 0.6 }, { color: 0x94ae5a, n: 1600, size: [1, 3], alpha: 0.5 }, { color: 0xa89a5a, n: 300, size: [1, 3], alpha: 0.5 }], 7);
  });
  groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(16, 8);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(320, 160), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = G - 0.02; ground.receiveShadow = true;
  group.add(ground);
  const bedTex = canvasTex(256, 256, (g, w, h) => {
    speckle(g, w, h, 0x7a746c, [{ color: 0x5a564e, n: 2400, size: [1, 3], alpha: 0.8 }, { color: 0x9a948a, n: 1600, size: [1, 3], alpha: 0.7 }], 9);
    for (let i = 0; i < 4; i++) { g.fillStyle = css(0x4a3a2c); g.fillRect(i * w / 4 + 6, h * 0.08, w / 4 - 30, h * 0.84); g.fillStyle = css(0x3a2e24, 0.6); g.fillRect(i * w / 4 + 6, h * 0.08, w / 4 - 30, 6); }
  });
  bedTex.wrapS = bedTex.wrapT = THREE.RepeatWrapping;
  bedTex.repeat.set(320 / 2.6, 1);
  const bedMat = new THREE.MeshStandardMaterial({ map: bedTex, roughness: 1 });
  const beds: THREE.Mesh[] = [];
  for (const zc of [-hz / 2 - 0.8, hz / 2 + 0.8]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(320, 4.4), bedMat);
    m.rotation.x = -Math.PI / 2; m.position.set(0, G + 0.01, zc); m.receiveShadow = true;
    group.add(m); beds.push(m);
    // The rails are a blur of steel: they look still at speed.
    for (const dz of [-1.0, 1.0]) kit.box(0, G + 0.02, zc + dz, 320, 0.16, 0.12, 0xa8acb0, { mat: 'metal', shadow: false });
  }

  // The trains: one car per stretch of roof the sim walks on, more beyond the ends.
  const walk = (arena.holes ? deriveSpans(arena) : []);
  const ci = { n: 0 };
  const carType = (x0: number, x1: number, zc: number) => {
    if (ctx.boxes('container').some((b) => b.x > x0 && b.x < x1 && Math.sign(b.z) === Math.sign(zc))) return 2;
    return (ci.n++ % 3 === 1) ? 1 : 0;
  };
  const trains: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const s = ctx.sub();
    trains.push(s.obj);
    const z0 = side < 0 ? -hz : 1.6, z1 = side < 0 ? -1.6 : hz, zc = (z0 + z1) / 2;
    const spans = walk.filter((w) => Math.sign(w.z0 + w.z1) === side).sort((a, b) => a.x0 - b.x0);
    spans.forEach((sp, i) => car(s.kit, { x0: sp.x0, x1: sp.x1, z0, z1 }, carType(sp.x0, sp.x1, zc), CAR_COLORS[(i + (side > 0 ? 3 : 0)) % CAR_COLORS.length], 40 + i + side * 10));
    for (let i = 0; i + 1 < spans.length; i++) coupling(s.kit, (spans[i].x1 + spans[i + 1].x0) / 2, zc);
    // Cars beyond the play area, and the locomotive pulling them (at +x, out ahead).
    let x = -hx - 1.2;
    for (let i = 0; i < 3; i++) { const len = 12; car(s.kit, { x0: x - len, x1: x, z0, z1 }, i % 3 === 1 ? 1 : 0, CAR_COLORS[(i + 2 + (side > 0 ? 1 : 0)) % CAR_COLORS.length], 90 + i + side * 5); coupling(s.kit, x + 0.6, zc); x -= len + 1.2; }
    loco(s.kit, hx + 1.2, z0, z1, side > 0 ? 0xd8a020 : 0x2a5a9a);
    coupling(s.kit, hx + 0.6, zc);
    s.kit.flush();
  }
  // The planks across between the trains.
  for (const x of [-11, 0, 11]) plank(kit, x, 300 + x);

  // Cargo on the roofs.
  for (const b of ctx.boxes('container')) { const s = ctx.sub(); container(s.kit, b, b.z < 0 ? 0xc85a2a : 0x2a7a9a); s.kit.flush(); ctx.occluder(s.obj, b, b.h); }
  for (const b of ctx.boxes('crate')) {
    crate(kit, b.x, b.z, b.w, b.d, b.h, 0x9a7046);
    for (const dz of [-0.3, 0.3]) kit.box(b.x, 0, b.z + dz * b.d, b.w + 0.06, b.h + 0.02, 0.05, 0xd8c040, { mat: 'satin' }); // straps
  }
  for (const b of ctx.boxes('crate2')) {
    crate(kit, b.x, b.z, b.w, b.d, b.h, 0x7a8a54);
    kit.box(b.x, b.h, b.z, b.w + 0.1, 0.04, b.d + 0.1, 0x4a5a6a, { mat: 'satin' }); // tarp edge
  }
  for (const b of ctx.boxes('vent')) {
    kit.box(b.x, 0, b.z, b.w, b.h * 0.6, b.d, 0x8a8e94, { mat: 'metal' });
    kit.box(b.x, b.h * 0.6, b.z, b.w + 0.2, b.h * 0.12, b.d + 0.2, 0x6a6e74, { mat: 'metal' });
    for (let i = 0; i < 4; i++) kit.box(b.x - b.w / 2 + 0.15 + i * (b.w - 0.3) / 3, b.h * 0.15, b.z + b.d / 2 + 0.01, 0.06, b.h * 0.35, 0.02, 0x3a3e44, { mat: 'metal' });
    kit.box(b.x, b.h * 0.72, b.z, b.w * 0.5, b.h * 0.28, b.d * 0.5, 0x8a8e94, { mat: 'metal' });
  }
  for (const b of ctx.boxes('brakewheel')) {
    kit.cyl(b.x, 0, b.z, 0.05, b.h * 0.8, 0x2a2a2c, { mat: 'metal' });
    kit.part(new THREE.TorusGeometry(0.32, 0.035, 6, 18), 0x3a3a3c, b.x, b.h * 0.82, b.z, { rx: Math.PI / 2, mat: 'metal' });
    for (let i = 0; i < 3; i++) kit.box(b.x, b.h * 0.82 - 0.015, b.z, 0.62, 0.03, 0.03, 0x3a3a3c, { mat: 'metal', ry: (i / 3) * Math.PI });
  }

  // Passing country, in tiles that wrap round.
  const leafMat = windMat('matte', 0.06, 2.6);
  const TILE = 72, NT = 3;
  const tiles: THREE.Group[] = [];
  for (let i = 0; i < NT; i++) {
    const s = ctx.sub();
    countryTile(s.kit, TILE, 11 + i, leafMat);
    s.kit.flush();
    tiles.push(s.obj);
  }
  // Wires sagging between the poles: a long fixed curve repeating every pole gap (it scrolls too).
  const wireGeo: THREE.BufferGeometry[] = [];
  for (const dz of [-0.8, -0.3, 0.3, 0.8]) {
    const pts: THREE.Vector3[] = [];
    for (let x = -TILE / 2 + 4; x <= TILE / 2 + 4; x += 1) {
      const t = (((x - (-TILE / 2 + 4)) % 16) + 16) % 16 / 16;
      pts.push(new THREE.Vector3(x, G + 8.62 - Math.sin(t * Math.PI) * 0.7, -hz - 3.6 + dz));
    }
    wireGeo.push(new THREE.BufferGeometry().setFromPoints(pts));
  }
  const wireMat = new THREE.LineBasicMaterial({ color: 0x2a2a2a });
  for (const t of tiles) for (const g of wireGeo) t.add(new THREE.Line(g.clone(), wireMat));

  // Distant hills, drifting slowly (parallax).
  const hills = ctx.sub();
  { const r = rng(5); for (let i = 0; i < 14; i++) hills.kit.sphere(-120 + i * 18 + r() * 8, G - 6, -60 - r() * 20, 14 + r() * 10, shade(0x6a8a5a, 0.85 + r() * 0.3), { seg: 12, sy: 0.55, mat: 'matte', shadow: false }); }
  hills.kit.flush();

  // Wind streaks whipping past.
  const streakMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, depthWrite: false });
  const streaks: { m: THREE.Mesh; x: number; y: number; z: number; v: number; len: number; mat: THREE.MeshBasicMaterial }[] = [];
  { const r = rng(77); for (let i = 0; i < (low ? 10 : 26); i++) {
    const mat = streakMat.clone();
    const len = 2 + r() * 4;
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.025, 0.025), mat);
    group.add(m);
    streaks.push({ m, x: -hx + r() * W * 1.4, y: 0.4 + r() * 2.6, z: -hz - 2 + r() * (D + 4), v: 30 + r() * 18, len, mat });
  } }

  // Smoke from the two locomotives' stacks.
  const puffTex = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(230,230,230,0.9)'); gr.addColorStop(1, 'rgba(230,230,230,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
  const puffs: { s: THREE.Sprite; t: number; z: number }[] = [];
  if (!low) for (const zc of [-hz / 2 - 0.8, hz / 2 + 0.8]) for (let i = 0; i < 8; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0x8a8a8a, transparent: true, depthWrite: false, opacity: 0 }));
    group.add(s); puffs.push({ s, t: i / 8, z: zc });
  }
  // Marker lamps on the last cars.
  const lamps = [glowSprite(-hx - 38.4, -0.6, -hz + 0.3, 0.8, 0xff3020), glowSprite(-hx - 38.4, -0.6, hz - 0.3, 0.8, 0xff3020)];
  lamps.forEach((l) => group.add(l));

  let scroll = 0;
  return {
    look: { bg: 0xa8d0ec, fog: [0xb8d8ee, 60, 150], hemi: [0xeaf4ff, 0x5a6a3a, 1.25], sun: [0xfff0d8, 2.8], sunPos: [-16, 30, 12], exposure: 1.02 },
    update: (f) => {
      tickWind(f.time);
      scroll += f.dt * SPEED;
      groundTex.offset.x = (scroll / 20) % 1;
      bedTex.offset.x = (scroll / 2.6) % 1;
      const span = TILE * NT;
      tiles.forEach((t, i) => { t.position.x = ((((i * TILE - scroll) % span) + span) % span) - span / 2 + TILE / 2; });
      hills.obj.position.x = -((scroll * 0.04) % 18);
      // The cars rock a hair on their springs, out of step with each other.
      trains.forEach((t, i) => { t.position.y = Math.sin(f.time * 7.3 + i * 2) * 0.012 + Math.sin(f.time * 2.1 + i) * 0.008; });
      for (const s of streaks) {
        s.x -= s.v * f.dt;
        if (s.x < -hx - 12) s.x = hx + 10 + Math.random() * 10;
        s.m.position.set(s.x, s.y, s.z);
        s.mat.opacity = 0.32 * Math.min(1, Math.max(0, (hx + 10 - s.x) / 8));
      }
      for (const p of puffs) {
        p.t = (p.t + f.dt * 0.8) % 1;
        p.s.position.set(hx + 9 - p.t * 14, 1.6 + p.t * 2.2, p.z + Math.sin(p.t * 5) * 0.4);
        p.s.scale.setScalar(0.8 + p.t * 3.2);
        (p.s.material as THREE.SpriteMaterial).opacity = Math.sin(p.t * Math.PI) * 0.4;
      }
      const blink = Math.floor(f.time * 1.5) % 2 === 0 ? 0.95 : 0.2;
      for (const l of lamps) (l.material as THREE.SpriteMaterial).opacity = blink;
    },
  };
};

/** The locomotive, its tail at x0, pulling toward +x. Its cab rises above the roofs. */
function loco(k: Kit, x0: number, z0: number, z1: number, color: number) {
  const wid = z1 - z0, zc = (z0 + z1) / 2, len = 16, xc = x0 + len / 2;
  k.box(xc, BODY_BOT - 0.25, zc, len, 0.35, wid - 0.4, 0x1a1a1c, { mat: 'metal' });
  for (const bx of [x0 + 3, x0 + len - 3]) bogie(k, bx, zc, wid);
  // Long hood, walkways either side, the cab up front.
  k.box(xc - 1.5, BODY_BOT + 0.1, zc, len - 5, -BODY_BOT - 0.4, wid - 1.4, color, { mat: 'satin' });
  k.box(xc, -0.5, zc, len, 0.12, wid, 0x3a3a3c, { mat: 'metal' });
  for (let x = x0 + 1; x < x0 + len - 5; x += 1.4) for (const s of [-1, 1]) k.box(x, -0.3, zc + s * (wid / 2 - 0.7), 0.6, 0.02, 0.04, 0x2a2a2c, { mat: 'metal' });
  k.box(x0 + len - 3, BODY_BOT + 0.1, zc, 4.2, -BODY_BOT + 1.4, wid - 0.6, color, { mat: 'satin' });
  k.box(x0 + len - 3, 1.5, zc, 4.4, 0.16, wid - 0.4, shade(color, 0.6), { mat: 'satin' });
  for (const s of [-1, 1]) k.box(x0 + len - 2.6, 0.2, zc + s * (wid / 2 - 0.29), 2.2, 0.8, 0.02, 0x1e2a36, { mat: 'glossy' });
  k.box(x0 + len - 0.88, 0.2, zc, 0.02, 0.8, wid - 1.4, 0x1e2a36, { mat: 'glossy' });
  for (const s of [-1, 1]) k.box(xc - 1.5, -1.2, zc + s * (wid / 2 - 0.69), len - 5, 0.22, 0.02, 0xf0f0e8, { mat: 'satin', shadow: false }); // stripe
  k.cyl(x0 + 5, -0.4, zc, 0.3, 0.5, 0x2a2a2c, { mat: 'metal' }); // stack
  k.box(x0 + len + 0.1, BODY_BOT + 0.8, zc, 0.12, 0.3, 0.3, 0xfff4d0, { mat: 'glow' });
  // Railings.
  for (const s of [-1, 1]) k.box(xc - 2, 0.5, zc + s * (wid / 2 - 0.05), len - 6, 0.04, 0.04, 0xe8c040, { mat: 'metal' });
}

/** The roof stretches: the walkable parts that are not couplings or planks (wide, long ones). */
function deriveSpans(arena: { width: number; depth: number; holes?: Box[] }): Span[] {
  // Rebuild the walk from the hole grid: sample the play floor in x every 0.1 m along each train's
  // middle line and cut where it drops. The couplings are narrow, so sample off center.
  const hx = arena.width / 2, hz = arena.depth / 2;
  const out: Span[] = [];
  for (const side of [-1, 1]) {
    const z = side * (hz / 2 + 0.8) + side * 1.4; // off the coupling strip
    let start: number | null = null;
    for (let x = -hx; x <= hx + 0.05; x += 0.05) {
      const inHole = x > hx || (arena.holes ?? []).some((h) => Math.abs(x - h.x) < h.w / 2 && Math.abs(z - h.z) < h.d / 2);
      if (!inHole && start === null) start = x;
      if (inHole && start !== null) { out.push({ x0: start, x1: x, z0: 0, z1: 0 }); start = null; }
    }
    for (const s of out.filter((s) => s.z0 === 0 && s.z1 === 0)) { s.z0 = side < 0 ? -hz : 1.6; s.z1 = side < 0 ? -1.6 : hz; }
  }
  return out.map((s) => ({ ...s, x0: Math.round(s.x0 * 10) / 10, x1: Math.round(Math.min(s.x1, hx) * 10) / 10 }));
}
