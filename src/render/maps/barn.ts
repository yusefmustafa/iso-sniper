import * as THREE from 'three';
import type { Box, MoverDef } from '../../sim/types';
import { clearSpot } from '../../sim/powerups';
import { canvasTex, css, floorMesh, Kit, rng, speckle, tickWind, windMat } from './kit';
import { fence, shade, tree } from './props';
import type { ThemeFn } from './theme';

/**
 * Barn: a farmyard in late afternoon sun. A red barn you can run through (its roof lifts away
 * when you're inside or behind it), hay, a tractor, a coop with chickens pecking about, corn
 * fields and a windmill turning in the distance.
 */

const RED = 0x9c3426, TRIM = 0xeee6d4;

function planks(k: Kit, b: Box, color: number) {
  // Vertical boards, every other one a touch darker.
  const along = b.w >= b.d ? 'x' : 'z';
  const len = along === 'x' ? b.w : b.d;
  const n = Math.max(2, Math.round(len / 0.32));
  for (let i = 0; i < n; i++) {
    const t = -len / 2 + (i + 0.5) * (len / n);
    const c = shade(color, i % 2 ? 0.9 : 1.02);
    if (along === 'x') k.box(b.x + t, 0, b.z, len / n - 0.015, b.h, b.d, c, { mat: 'rough' });
    else k.box(b.x, 0, b.z + t, b.w, b.h, len / n - 0.015, c, { mat: 'rough' });
  }
  // White trim along the top and the ends.
  k.box(b.x, b.h - 0.12, b.z, b.w + 0.04, 0.14, b.d + 0.04, TRIM, { mat: 'rough' });
  k.box(b.x, 0, b.z, b.w + 0.04, 0.16, b.d + 0.04, shade(TRIM, 0.85), { mat: 'rough' });
}

function hayBales(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const unitW = 0.9, unitD = 0.55, unitH = 0.5;
  const nx = Math.max(1, Math.round(b.w / unitW)), nz = Math.max(1, Math.round(b.d / unitD));
  const levels = Math.max(1, Math.round(b.h / unitH));
  for (let l = 0; l < levels; l++) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (l === levels - 1 && r() < 0.18) continue;
    const w = b.w / nx, d = b.d / nz;
    const x = b.x - b.w / 2 + w * (i + 0.5) + (r() - 0.5) * 0.05, z = b.z - b.d / 2 + d * (j + 0.5) + (r() - 0.5) * 0.05;
    const c = shade(0xd8b45c, 0.9 + r() * 0.18);
    k.box(x, l * (b.h / levels), z, w - 0.03, b.h / levels - 0.02, d - 0.03, c, { mat: 'rough', ry: (r() - 0.5) * 0.06 });
    for (const s of [-0.25, 0.25]) k.box(x + s * w, l * (b.h / levels), z, 0.035, b.h / levels - 0.01, d - 0.01, 0x9a7a3a, { mat: 'rough' });
  }
}

function roundBale(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const rad = Math.min(b.w, b.d) / 2, along = r() < 0.5;
  k.at(b.x, rad * 0.98, b.z, along ? 0 : Math.PI / 2, () => {
    k.rod(0, 0, 0, rad, Math.max(b.w, b.d) * 0.92, 0xcf9e4c, { seg: 18, mat: 'rough' });
    for (const s of [-1, 1]) k.part(new THREE.CircleGeometry(rad * 0.98, 18), 0xb8863a, s * Math.max(b.w, b.d) * 0.461, 0, 0, { ry: s * Math.PI / 2, mat: 'rough' });
    k.part(new THREE.TorusGeometry(rad * 0.98, 0.03, 4, 18), 0xe8e2d0, 0.25, 0, 0, { ry: Math.PI / 2, mat: 'satin' });
  });
}

function tractor(k: Kit, b: Box) {
  const G = 0x3a7a3a, Y = 0xe8b830;
  k.at(b.x, 0, b.z, 0, () => {
    const L = b.w, W = b.d;
    k.box(L * 0.12, 0.55, 0, L * 0.55, 0.65, W * 0.42, G, { mat: 'glossy' }); // hood
    k.box(L * 0.36, 1.05, 0.18, 0.09, 0.6, 0.09, 0x2a2a2a, { mat: 'metal' }); // exhaust
    k.box(-L * 0.18, 0.5, 0, L * 0.36, 0.5, W * 0.62, G, { mat: 'glossy' }); // body
    k.box(-L * 0.2, 1.0, 0, L * 0.3, 0.06, W * 0.6, 0x2a2a2a, { mat: 'satin' }); // floor
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(-L * 0.2 + sx * L * 0.14, 1.05, sz * W * 0.27, 0.06, 0.95, 0.06, 0x222222, { mat: 'metal' }); // cab posts
    k.box(-L * 0.2, 1.98, 0, L * 0.36, 0.1, W * 0.66, G, { mat: 'glossy' }); // roof
    k.box(-L * 0.24, 1.05, 0, 0.36, 0.36, 0.42, 0x333333, { mat: 'satin' }); // seat
    // Big rear wheels and small front ones (yellow hubs).
    for (const sz of [-1, 1]) {
      k.part(new THREE.CylinderGeometry(0.78, 0.78, 0.42, 20), 0x1c1c1c, -L * 0.24, 0.78, sz * (W / 2 - 0.21), { rx: Math.PI / 2, mat: 'rough' });
      k.part(new THREE.CylinderGeometry(0.42, 0.42, 0.44, 14), Y, -L * 0.24, 0.78, sz * (W / 2 - 0.21), { rx: Math.PI / 2, mat: 'satin' });
      k.part(new THREE.CylinderGeometry(0.4, 0.4, 0.28, 16), 0x1c1c1c, L * 0.3, 0.4, sz * (W / 2 - 0.3), { rx: Math.PI / 2, mat: 'rough' });
      k.part(new THREE.CylinderGeometry(0.2, 0.2, 0.3, 12), Y, L * 0.3, 0.4, sz * (W / 2 - 0.3), { rx: Math.PI / 2, mat: 'satin' });
    }
    k.box(L * 0.42, 0.62, 0, 0.08, 0.4, W * 0.36, 0x333333, { mat: 'metal' }); // grille
  });
}

function coop(k: Kit, b: Box) {
  k.box(b.x, 0.3, b.z, b.w, b.h - 0.75, b.d, 0xc9b48a, { mat: 'rough' });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(b.x + sx * (b.w / 2 - 0.06), 0, b.z + sz * (b.d / 2 - 0.06), 0.12, 0.32, 0.12, 0x6a4a2a, { mat: 'rough' });
  // Sloped tin roof.
  k.box(b.x, b.h - 0.48, b.z, b.w + 0.3, 0.08, b.d + 0.3, 0x8a8f94, { mat: 'metal', rx: 0.2 });
  k.box(b.x, b.h - 0.45, b.z, b.w * 0.2, 0.3, 0.05, 0x6a4a2a, { mat: 'rough' });
  k.box(b.x - b.w * 0.2, 0.6, b.z + b.d / 2 + 0.01, 0.5, 0.5, 0.02, 0x2a1c10); // door hole
  k.box(b.x - b.w * 0.2, 0, b.z + b.d / 2 + 0.45, 0.42, 0.06, 0.9, 0x8a6a40, { rx: -0.6, mat: 'rough' }); // ramp
}

function trough(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, b.h, b.d, 0xb4bcc2, { mat: 'satin' });
  for (let i = 1; i < 4; i++) k.box(b.x, (b.h * i) / 4, b.z, b.w + 0.02, 0.03, b.d + 0.02, 0x8e969c, { mat: 'satin' });
  k.box(b.x, b.h - 0.12, b.z, b.w - 0.12, 0.06, b.d - 0.12, 0x5a8aa0, { mat: 'glossy' });
  for (const s of [-1, 1]) k.box(b.x + s * (b.w / 2 - 0.2), 0, b.z, 0.12, 0.12, b.d + 0.1, 0x5a5f64, { mat: 'metal' });
}

const HORSE_COATS = [0x7a4a2a, 0x3a2a22, 0xc8b8a0, 0x9a6a3a];

/** A horse facing +x, legs as separate pivots so it can walk. */
function horse(m: MoverDef): { obj: THREE.Group; legs: THREE.Object3D[]; head: THREE.Object3D } {
  const obj = new THREE.Group();
  const coat = HORSE_COATS[(m.variant ?? 0) % HORSE_COATS.length], dark = shade(coat, 0.55);
  const k = new Kit(obj);
  k.sphere(0, 1.2, 0, 0.5, coat, { seg: 12, sy: 0.75 });
  k.part(new THREE.CylinderGeometry(0.42, 0.42, 1.1, 12), coat, 0, 1.2, 0, { rz: Math.PI / 2, mat: 'satin' });
  k.sphere(-0.55, 1.22, 0, 0.44, coat, { seg: 12, sy: 0.85, mat: 'satin' });
  k.sphere(0.55, 1.2, 0, 0.42, coat, { seg: 12, sy: 0.85, mat: 'satin' });
  k.box(-0.95, 0.75, 0, 0.12, 0.6, 0.14, dark, { rz: -0.35, mat: 'rough' }); // tail
  k.flush();
  const head = new THREE.Group();
  head.position.set(0.8, 1.45, 0);
  const hk = new Kit(head);
  hk.box(0.15, 0, 0, 0.3, 0.75, 0.28, coat, { rz: -0.55, mat: 'satin' }); // neck
  hk.box(0.12, 0.05, 0, 0.12, 0.7, 0.06, dark, { rz: -0.55, mat: 'rough' }); // mane
  hk.box(0.55, 0.42, 0, 0.55, 0.24, 0.22, coat, { rz: 0.5, mat: 'satin' }); // head
  hk.box(0.3, 0.68, 0.06, 0.05, 0.14, 0.04, dark); hk.box(0.3, 0.68, -0.06, 0.05, 0.14, 0.04, dark); // ears
  hk.flush();
  obj.add(head);
  const legs: THREE.Object3D[] = [];
  for (const [x, z] of [[0.55, 0.18], [0.55, -0.18], [-0.55, 0.18], [-0.55, -0.18]] as const) {
    const leg = new THREE.Group();
    leg.position.set(x, 0.95, z);
    const lk = new Kit(leg);
    lk.box(0, -0.95, 0, 0.13, 0.95, 0.13, coat, { mat: 'satin' });
    lk.box(0, -0.95, 0, 0.15, 0.12, 0.15, 0x2a2420, { mat: 'rough' }); // hoof
    lk.flush();
    obj.add(leg); legs.push(leg);
  }
  return { obj, legs, head };
}

/** A chicken (a few ellipsoids), facing +x. Its own little kit so it can walk. */
function chicken(k: Kit, white: boolean) {
  const body = white ? 0xf2ede2 : 0xa8653a;
  k.sphere(0, 0.26, 0, 0.17, body, { seg: 8, sy: 0.8 });
  k.sphere(0.13, 0.4, 0, 0.09, body, { seg: 8 });
  k.box(0.2, 0.38, 0, 0.06, 0.03, 0.03, 0xe8a830);
  k.box(0.13, 0.47, 0, 0.06, 0.06, 0.02, 0xc8202a);
  k.box(-0.15, 0.3, 0, 0.1, 0.14, 0.12, shade(body, 0.85));
  for (const s of [-1, 1]) k.box(0, 0, s * 0.05, 0.02, 0.14, 0.02, 0xe8a830);
}

export const barn: ThemeFn = (ctx) => {
  const { arena, kit, group } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;

  // Ground: grass worn to dirt along the tracks between the barn door, the wagon and the paddocks.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0x6f8d40, [
      { color: 0x5a7a30, n: 2600, size: [1, 3], alpha: 0.6 },
      { color: 0x8aa850, n: 1600, size: [1, 2.5], alpha: 0.5 },
    ], 3);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    g.lineCap = 'round';
    for (const [a, b, c, d, wd] of [[0, -8, 0, 2, 2.6], [-hx, -1.2, hx, -1.2, 2.2], [-12, -1.2, -11, 9.6, 1.6], [12, -1.2, 11, 9.6, 1.6]] as const) {
      g.strokeStyle = css(0x8a7048, 0.85); g.lineWidth = (wd / W) * w;
      g.beginPath(); g.moveTo(px(a), pz(b)); g.lineTo(px(c), pz(d)); g.stroke();
    }
    // The paddocks: trampled dirt where the horses walk their rounds.
    g.fillStyle = css(0x8a7048, 0.6);
    for (const sx of [-1, 1]) { const x0 = px(sx < 0 ? -16.2 : 5.4), x1 = px(sx < 0 ? -5.4 : 16.2); g.fillRect(x0, pz(7.8), x1 - x0, pz(11.6) - pz(7.8)); }
    const r = rng(9);
    for (let i = 0; i < 900; i++) { g.fillStyle = css(r() < 0.5 ? 0x6a5434 : 0xa08860, 0.5); g.fillRect(r() * w, r() * h, 2 + r() * 3, 2 + r() * 2); }
    // The hideout's floor: straw-strewn boards.
    g.fillStyle = css(0x9a7a4a); g.fillRect(px(-4.5), pz(-hz), px(4.5) - px(-4.5), pz(-8.1) - pz(-hz));
    g.strokeStyle = css(0x7a5a34, 0.8); g.lineWidth = 1.5;
    for (let x = -4.5; x < 4.5; x += 0.35) { g.beginPath(); g.moveTo(px(x), pz(-hz)); g.lineTo(px(x), pz(-8.1)); g.stroke(); }
    for (let i = 0; i < 160; i++) { g.strokeStyle = css(0xe0c070, 0.7); g.beginPath(); const x = px(-4 + r() * 8), z = pz(-12.6 + r() * 4.2); g.moveTo(x, z); g.lineTo(x + (r() - 0.5) * 14, z + (r() - 0.5) * 6); g.stroke(); }
  });
  group.add(floorMesh(W, D, tex));
  // Mown pasture all around: wide light and dark stripes.
  const field = floorMesh(240, 240, canvasTex(256, 256, (g, w, h) => {
    speckle(g, w, h, 0x6f9040, [{ color: 0x5f7e36, n: 900, size: [2, 5], alpha: 0.5 }, { color: 0x8aa452, n: 500, size: [1, 3], alpha: 0.5 }], 5);
    g.fillStyle = 'rgba(255,255,230,0.07)'; g.fillRect(0, 0, w / 2, h);
  }, [24, 24]), 0xffffff, 1, -0.03);
  group.add(field);

  // The hideout: its walls and roof go see-through together when you're inside or behind it.
  {
    const s = ctx.sub();
    const k = s.kit;
    for (const b of ctx.boxes('barnwall')) planks(k, b, RED);
    // The back wall is the barn's long side: it rises above the fence line.
    planks(k, { x: 0, z: -hz - 0.25, w: 9, d: 0.5, h: 3.2 }, RED);
    const x0 = -4.5, x1 = 4.5, zf = -8.1, zb = -hz - 0.5, ridge = 2.0;
    const half = (zf - zb) / 2, zc = (zf + zb) / 2;
    const slope = Math.atan2(ridge, half), run = Math.hypot(half, ridge) + 0.35;
    for (const side of [-1, 1]) k.box(0, 3.2 + ridge / 2 - 0.12, zc + side * half / 2, x1 - x0 + 0.6, 0.14, run, 0x5d2a22, { mat: 'rough', rx: side * slope });
    for (const ex of [x0, x1]) {
      const shape = new THREE.Shape([new THREE.Vector2(-half, 0), new THREE.Vector2(half, 0), new THREE.Vector2(0, ridge)]);
      k.part(new THREE.ShapeGeometry(shape), RED, ex, 3.2, zc, { ry: ex < 0 ? -Math.PI / 2 : Math.PI / 2, mat: 'rough' });
    }
    k.box(0, 3.2 + ridge - 0.02, zc, x1 - x0 + 0.6, 0.16, 0.3, 0x4a2018, { mat: 'rough' });
    // A white X over the door, a lamp, the loft hatch in the gable.
    k.box(0, 2.75, zf - 0.02, 2.4, 0.14, 0.06, TRIM, { mat: 'rough' });
    k.box(0, 3.0, zf - 0.05, 0.3, 0.2, 0.2, 0xffe8a0, { mat: 'glow' });
    k.box(0, 3.2 + ridge, zc, 0.05, 0.8, 0.05, 0x333333, { mat: 'metal' });
    k.box(0, 3.2 + ridge + 0.65, zc, 0.6, 0.03, 0.03, 0x333333, { mat: 'metal' });
    k.flush();
    ctx.occluder(s.obj, { x: 0, z: zc, w: 9.4, d: zf - zb + 0.4 }, 5.4);
  }
  // Its big doors swung open against the front wall.
  for (const sx of [-1, 1]) kit.at(sx * 1.6, 0, -7.9, 0, () => {
    kit.box(sx * 0.55, 0, 0, 1.1, 2.8, 0.1, RED, { mat: 'rough', ry: sx * 0.25 });
    kit.box(sx * 0.55, 0.2, 0.06, 0.95, 2.4, 0.02, TRIM, { ry: sx * 0.25 });
  });

  // The hay wagon in the middle of the yard: a flatbed piled with bales.
  for (const b of ctx.boxes('haywagon')) {
    kit.box(b.x, 0.62, b.z, b.w, 0.14, b.d, 0x8a6440, { mat: 'rough' });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      kit.part(new THREE.CylinderGeometry(0.4, 0.4, 0.16, 16), 0x2a2a2a, b.x + sx * b.w * 0.32, 0.4, b.z + sz * (b.d / 2 - 0.05), { rx: Math.PI / 2, mat: 'rough' });
      kit.part(new THREE.CylinderGeometry(0.16, 0.16, 0.18, 10), 0xc8302a, b.x + sx * b.w * 0.32, 0.4, b.z + sz * (b.d / 2 - 0.05), { rx: Math.PI / 2, mat: 'satin' });
    }
    kit.box(b.x + b.w / 2 + 0.6, 0.5, b.z, 1.2, 0.08, 0.08, 0x5a4030, { mat: 'rough' }); // tongue
    kit.at(0, 0.76, 0, 0, () => hayBales(kit, { x: b.x, z: b.z, w: b.w - 0.2, d: b.d - 0.1, h: b.h - 0.76 }, 78));
  }

  ctx.boxes('hay').forEach((b, i) => hayBales(kit, b, 20 + i));
  ctx.boxes('roundbale').forEach((b, i) => roundBale(kit, b, 40 + i));
  ctx.boxes('tractor').forEach((b) => kit.at(b.x, 0, b.z, b.x > 0 ? Math.PI : 0, () => tractor(kit, { ...b, x: 0, z: 0 })));
  ctx.boxes('coop').forEach((b) => coop(kit, b));
  ctx.boxes('trough').forEach((b) => trough(kit, b));
  for (const b of ctx.boxes('fence')) fence(kit, b.x, b.z - b.d / 2, b.x, b.z + b.d / 2, b.h, 0x9a7650, 1.5);

  // The yard's fence on the arena edge, with a few posts leaning.
  const fc = 0x8f6b46;
  fence(kit, -hx, -hz, hx, -hz, 1.1, fc, 2.6);
  fence(kit, -hx, hz, hx, hz, 0.9, fc, 2.6);
  fence(kit, -hx, -hz, -hx, hz, 1.1, fc, 2.6);
  fence(kit, hx, -hz, hx, hz, 0.9, fc, 2.6);

  // Set dressing just outside: a silo and a shed up the back, trees, corn, a scarecrow.
  kit.cyl(-9, 0, -hz - 5, 2.6, 9, 0xb8b8b0, { seg: 24, mat: 'metal' });
  kit.sphere(-9, 9, -hz - 5, 2.6, 0x9aa0a6, { seg: 20, sy: 0.55, mat: 'metal' });
  for (let i = 0; i < 6; i++) kit.cyl(-9, 1.4 * i + 0.6, -hz - 5, 2.62, 0.06, 0x8a8a84, { seg: 24, mat: 'metal' });
  kit.cyl(-3.4, 0, -hz - 4.6, 1.8, 6.5, 0xa8a8a0, { seg: 20, mat: 'metal' });
  kit.cone(-3.4, 6.5, -hz - 4.6, 1.9, 1.2, 0x8a9096, { seg: 20, mat: 'metal' });
  kit.box(8, 0, -hz - 4.5, 7, 3, 4, 0x8a6a48, { mat: 'rough' });
  kit.box(8, 3, -hz - 4.5, 7.4, 0.15, 4.6, 0x6a6e72, { mat: 'metal', rx: 0.12 });
  const r = rng(77);
  for (let i = 0; i < 34; i++) {
    const side = i % 4;
    const t = r() * 2 - 1;
    const x = side < 2 ? t * (hx + 10) : (side === 2 ? -1 : 1) * (hx + 3 + r() * 10);
    const z = side < 2 ? (side === 0 ? -1 : 1) * (hz + 3 + r() * 9) : t * (hz + 8);
    if (side === 0 && Math.abs(x + 6) < 9) continue; // the silo and shed
    if ((side === 1 || side === 3) && r() < 0.6) continue; // keep the near side low
    tree(kit, x, z, 5 + r() * 3.5, i, { leaf: shade(0x4c7a32, 0.85 + r() * 0.3) });
  }
  // Corn rows past the left edge and the near corner: a wind-swayed field.
  const corn = windMat('matte', 0.03, 1.4);
  for (let row = 0; row < 14; row++) for (let i = 0; i < 30; i++) {
    const x = -hx - 2.5 - row * 0.9, z = -hz + 1 + i * 0.9 + (row % 2) * 0.45;
    if (z > hz + 4) continue;
    const hgt = 1.9 + r() * 0.5;
    kit.box(x + (r() - 0.5) * 0.2, 0, z, 0.08, hgt, 0.08, 0x7a9a3a, { mat: corn });
    kit.box(x, hgt * 0.5, z, 0.5, 0.04, 0.12, 0x8aac44, { mat: corn, ry: r() * 3, rz: 0.4 });
    kit.box(x, hgt * 0.75, z, 0.45, 0.04, 0.1, 0x9ab24c, { mat: corn, ry: r() * 3, rz: -0.4 });
    kit.box(x, hgt, z, 0.05, 0.25, 0.05, 0xd8c060, { mat: corn });
  }
  // A scarecrow in the corn.
  kit.at(-hx - 6, 0, -2, 0.6, () => {
    kit.box(0, 0, 0, 0.1, 2.6, 0.1, 0x6a4a2a, { mat: 'rough' });
    kit.box(0, 1.9, 0, 1.6, 0.08, 0.08, 0x6a4a2a, { mat: 'rough' });
    kit.box(0, 1.3, 0, 0.5, 0.8, 0.3, 0x7a5a8a, { mat: 'rough' });
    kit.sphere(0, 2.45, 0, 0.2, 0xd8c08a, { seg: 8 });
    kit.cone(0, 2.55, 0, 0.36, 0.3, 0x8a6a30, { seg: 10 });
  });
  // Crates and a wheelbarrow near the barn.
  for (const [x, z] of [[-17.6, 11.8], [11, -12], [2, 12.2]] as const) {
    for (let i = 0; i < 3; i++) kit.sphere(x + i * 0.35, 0.16, z + (i % 2) * 0.3, 0.2, 0xd86a1a, { seg: 10, sy: 0.75, mat: 'satin' }); // pumpkins
  }

  // The windmill: a lattice tower and a turning wheel up the back left.
  const mill = new THREE.Group();
  const millKit = ctx.sub();
  const mk = millKit.kit;
  const mx = -hx - 6, mz = -hz - 7;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mk.box(mx + sx * 0.9, 0, mz + sz * 0.9, 0.12, 10, 0.12, 0x9a9ea4, { mat: 'metal', rx: -sz * 0.08, rz: sx * 0.08 });
  for (let i = 1; i < 5; i++) mk.box(mx, i * 2, mz, 1.8 - i * 0.28, 0.06, 1.8 - i * 0.28, 0x9a9ea4, { mat: 'metal' });
  mk.flush();
  mill.position.set(mx, 10.2, mz);
  mill.rotation.y = Math.PI / 4;
  const wheel = new THREE.Group();
  const wk = new Kit(wheel);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    wk.atR(0, 0, 0, a, 0, 0, () => wk.box(0, 0.4, 0, 0.04, 1.9, 0.32, 0xd8d8d0, { mat: 'metal', ry: 0.35 }));
  }
  wk.part(new THREE.CylinderGeometry(0.25, 0.25, 0.3, 12), 0x6a6e72, 0, 0, 0, { rz: Math.PI / 2, mat: 'metal' });
  wk.flush();
  wheel.position.x = 0.3;
  mill.add(wheel);
  const vane = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.8, 0.04), new THREE.MeshStandardMaterial({ color: 0xc8c8c0, metalness: 0.5, roughness: 0.5 }));
  vane.position.x = -1.3;
  mill.add(vane);
  group.add(mill);

  // Chickens peck around the coops: walk a little, stop, peck. Purely for show.
  const coops = ctx.boxes('coop');
  const hens = coops.flatMap((c, ci) => [0, 1, 2].map((i) => {
    const g = new THREE.Group();
    const ck = new Kit(g);
    chicken(ck, (ci + i) % 3 !== 0);
    ck.flush();
    group.add(g);
    const home = { x: c.x + (c.x < 0 ? 1.6 : -1.6), z: c.z + (c.z < 0 ? 1.8 : -1.8) };
    return { g, home, x: home.x, z: home.z, tx: home.x, tz: home.z, wait: i * 0.7, seed: rng(100 + ci * 3 + i) };
  }));

  const herd: { legs: THREE.Object3D[]; head: THREE.Object3D; ph: number }[] = [];
  const mover = (m: MoverDef, i: number) => {
    const h = horse(m);
    herd.push({ legs: h.legs, head: h.head, ph: i * 1.7 });
    return h.obj;
  };

  return {
    mover,
    look: { bg: 0xc8d4c0, fog: [0xc4cfb8, 55, 130], hemi: [0xfff0d8, 0x5a6a34, 1.25], sun: [0xffdcae, 2.7], sunPos: [-16, 26, 6], exposure: 1.02 },
    update: (f) => {
      tickWind(f.time);
      wheel.rotation.x = f.time * 1.3;
      // The horses' walk: legs swing in diagonal pairs, the head nods with each step.
      for (const h of herd) {
        const t = f.time * 5.2 + h.ph;
        h.legs.forEach((l, j) => { l.rotation.z = Math.sin(t + (j === 0 || j === 3 ? 0 : Math.PI)) * 0.35; });
        h.head.rotation.z = Math.sin(t * 2) * 0.05;
      }
      for (const h of hens) {
        const dx = h.tx - h.x, dz = h.tz - h.z, d = Math.hypot(dx, dz);
        if (d > 0.05) {
          const sp = Math.min(d, f.dt * 1.1);
          h.x += (dx / d) * sp; h.z += (dz / d) * sp;
          h.g.rotation.y = Math.atan2(-dz, dx);
          h.g.position.y = Math.abs(Math.sin(f.time * 14)) * 0.03;
          h.g.rotation.z = 0;
        } else {
          h.wait -= f.dt;
          h.g.rotation.z = Math.sin(f.time * 9 + h.home.x) > 0.6 ? -0.5 : 0; // peck
          if (h.wait <= 0) {
            // Next spot nearby, away from any player.
            const a = h.seed() * Math.PI * 2, rr = 0.5 + h.seed() * 2.2;
            h.tx = h.home.x + Math.cos(a) * rr; h.tz = h.home.z + Math.sin(a) * rr;
            for (const p of f.players) if (Math.hypot(p.x - h.tx, p.z - h.tz) < 2.5) { h.tx = h.home.x; h.tz = h.home.z; }
            if (!clearSpot(arena, h.tx, h.tz, 0.25)) { h.tx = h.home.x; h.tz = h.home.z; }
            h.wait = 0.8 + h.seed() * 2.4;
          }
        }
        // Scatter from players who come close.
        for (const p of f.players) {
          const ex = h.x - p.x, ez = h.z - p.z, ed = Math.hypot(ex, ez);
          if (p.alive && ed < 1.4 && ed > 0.01 && clearSpot(arena, h.x + (ex / ed) * 2, h.z + (ez / ed) * 2, 0.25)) { h.tx = h.x + (ex / ed) * 2; h.tz = h.z + (ez / ed) * 2; h.wait = 0.4; }
        }
        h.tx = Math.max(-hx + 0.5, Math.min(hx - 0.5, h.tx)); h.tz = Math.max(-hz + 0.5, Math.min(hz - 0.5, h.tz));
        h.g.position.x = h.x; h.g.position.z = h.z;
      }
    },
  };
};
