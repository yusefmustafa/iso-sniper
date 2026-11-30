import * as THREE from 'three';
import type { Box, MoverDef } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, rng, speckle, tickWind, windMat } from './kit';
import { jet, wheelZ } from './props';
import type { ThemeFn } from './theme';

/**
 * Airport: the apron at a busy gate. Two baggage trains loop the middle (they shove you aside
 * if you stand in their way); containers, a fuel truck and a stairs truck give cover. A jet
 * waits at the gate up the back, the terminal glints, and planes take off from the runway.
 */

const SUITCASES = [0x2a4a8a, 0xc83a30, 0x2a2a2e, 0xd8a030, 0x4a8a5a, 0x8a5a9a, 0x9aa0a8];

function uld(k: Kit, b: Box) {
  // An aluminium cargo container: one side slopes in (the hull contour), a fabric door.
  const sx = b.x < 0 ? 1 : -1;
  k.box(b.x, 0, b.z, b.w, 0.12, b.d, 0x5a5e64, { mat: 'metal' });
  k.box(b.x - sx * b.w * 0.1, 0.12, b.z, b.w * 0.8, b.h - 0.12, b.d, 0xc4c8cc, { mat: 'metal' });
  k.box(b.x + sx * b.w * 0.36, 0.12, b.z, b.w * 0.24, (b.h - 0.12) * 0.55, b.d, 0xc4c8cc, { mat: 'metal' });
  k.box(b.x + sx * b.w * 0.27, b.h * 0.48, b.z, 0.04, b.h * 0.6, b.d - 0.02, 0xb4b8bc, { mat: 'metal', rz: sx * -0.55 });
  for (const s of [-1, 1]) k.box(b.x - sx * b.w * 0.1, 0.3, b.z + s * (b.d / 2 + 0.01), b.w * 0.62, b.h * 0.6, 0.02, 0x2f5fb8, { mat: 'satin' });
  for (let i = 0; i < 4; i++) k.box(b.x - sx * b.w * 0.1, 0.12 + (b.h - 0.12) * (i + 1) / 5, b.z, b.w * 0.8 + 0.02, 0.03, b.d + 0.02, 0x9a9ea4, { mat: 'metal' });
}

function fuelTruck(k: Kit, b: Box) {
  const L = b.w, Wd = b.d;
  k.at(b.x, 0, b.z, b.x < 0 ? 0 : Math.PI, () => {
    k.box(L * 0.36, 0.5, 0, L * 0.26, 1.6, Wd * 0.94, 0xe8e4dc, { mat: 'glossy' });
    k.box(L * 0.49, 1.2, 0, 0.05, 0.6, Wd * 0.8, 0x1c2633, { mat: 'glossy' });
    k.box(-L * 0.1, 0.45, 0, L * 0.76, 0.2, Wd * 0.8, 0x3a3e44, { mat: 'metal' });
    k.at(-L * 0.12, 1.45, 0, 0, () => k.rod(0, 0, 0, Wd * 0.46, L * 0.66, 0xe8e8e4, { seg: 18, mat: 'metal' }));
    k.box(-L * 0.12, 1.4, -Wd * 0.47, L * 0.6, 0.3, 0.02, 0xd02a2a);
    k.box(-L * 0.12, 1.4, Wd * 0.47, L * 0.6, 0.3, 0.02, 0xd02a2a);
    k.box(-L * 0.12, 2.42, 0, L * 0.5, 0.06, 0.4, 0xb8bcc4, { mat: 'metal' }); // walkway on top
    k.box(L * 0.36, 2.1, 0, 0.3, 0.12, 0.4, 0xffa020, { mat: 'glow' }); // beacon
    for (const sz of [-1, 1]) for (const x of [L * 0.36, -L * 0.25, -L * 0.38]) wheelZ(k, x, 0.45, sz * (Wd / 2 - 0.15), 0.45, 0.3);
  });
}

function stairTruck(k: Kit, b: Box) {
  const L = b.w, Wd = b.d;
  k.at(b.x, 0, b.z, b.x < 0 ? Math.PI : 0, () => {
    k.box(0, 0.3, 0, L, 0.4, Wd, 0xe8b830, { mat: 'satin' });
    k.box(L * 0.38, 0.7, 0, L * 0.22, 1.0, Wd * 0.9, 0xe8e4dc, { mat: 'glossy' });
    k.box(L * 0.47, 1.1, 0, 0.04, 0.5, Wd * 0.75, 0x1c2633, { mat: 'glossy' });
    // The stairs climbing back over the bed to a platform.
    const n = 10;
    for (let i = 0; i < n; i++) k.box(L * 0.22 - i * (L * 0.62 / n), 0.7 + i * 0.19, 0, L * 0.62 / n + 0.02, 0.06, Wd * 0.72, 0xa8acb4, { mat: 'metal' });
    for (const s of [-1, 1]) k.at(-L * 0.08, 1.6, s * Wd * 0.38, 0, () => k.box(0, 0, 0, L * 0.72, 0.06, 0.06, 0xd8dce4, { mat: 'metal', rz: -0.42 }));
    k.box(-L * 0.42, 2.55, 0, L * 0.18, 0.08, Wd * 0.78, 0xa8acb4, { mat: 'metal' });
    for (const sz of [-1, 1]) for (const x of [L * 0.34, -L * 0.3]) wheelZ(k, x, 0.32, sz * (Wd / 2 - 0.1), 0.32, 0.22);
  });
}

function luggage(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  let x = b.x - b.w / 2;
  while (x < b.x + b.w / 2 - 0.3) {
    const w = 0.32 + r() * 0.25, h = 0.5 + r() * 0.3, d = 0.25 + r() * 0.15;
    const c = SUITCASES[Math.floor(r() * SUITCASES.length)];
    for (const zz of [-1, 1]) {
      const z = b.z + zz * b.d * 0.24 + (r() - 0.5) * 0.08;
      k.box(x + w / 2, 0, z, w, h, d, c, { mat: 'satin', ry: (r() - 0.5) * 0.3 });
      if (r() < 0.6) k.box(x + w / 2, h, z, w * 0.9, 0.35, d * 1.3, SUITCASES[Math.floor(r() * SUITCASES.length)], { mat: 'satin', ry: (r() - 0.5) * 0.6, rz: Math.PI / 2 * 0.98 });
    }
    x += w + 0.04;
  }
}

function beltLoader(k: Kit, b: Box) {
  k.box(b.x, 0.25, b.z, b.w, 0.45, b.d, 0xe8e4dc, { mat: 'satin' });
  k.at(b.x, 0.7, b.z, 0, () => k.box(0, 0.2, 0, b.w * 1.1, 0.12, b.d * 0.6, 0x2a2a2e, { mat: 'rough', rz: 0.25 }));
  k.box(b.x - b.w * 0.3, 0.7, b.z, 0.6, 0.6, b.d * 0.8, 0xe8b830, { mat: 'satin' });
  for (const sz of [-1, 1]) for (const x of [-0.4, 0.4]) wheelZ(k, b.x + x * b.w, 0.25, b.z + sz * (b.d / 2 - 0.1), 0.25, 0.2);
}

/** The baggage tug and its carts. */
function tug(k: Kit, m: MoverDef) {
  const L = m.len, Wd = m.wid;
  k.box(0, 0.3, 0, L, 0.6, Wd, 0xe8b830, { mat: 'satin' });
  k.box(-L * 0.1, 0.9, 0, L * 0.45, 0.06, Wd * 0.9, 0x2a2a2e, { mat: 'satin' });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(-L * 0.1 + sx * L * 0.2, 0.9, sz * Wd * 0.4, 0.05, 0.6, 0.05, 0x2a2a2e, { mat: 'metal' });
  k.box(-L * 0.1, 1.5, 0, L * 0.5, 0.06, Wd * 0.95, 0x2a2a2e, { mat: 'satin' });
  k.box(-L * 0.1, 0.9, 0, 0.4, 0.4, 0.5, 0x3a3a40);
  k.box(L / 2 - 0.02, 0.6, 0, 0.04, 0.12, Wd * 0.7, 0xfff4d8, { mat: 'glow' });
  k.box(-L * 0.1, 1.56, 0, 0.2, 0.1, 0.2, 0xffa020, { mat: 'glow' });
  for (const sz of [-1, 1]) for (const x of [L * 0.32, -L * 0.32]) wheelZ(k, x, 0.28, sz * (Wd / 2 - 0.08), 0.28, 0.18);
}
function cart(k: Kit, m: MoverDef, seed: number) {
  const r = rng(seed);
  const L = m.len, Wd = m.wid;
  k.box(0, 0.32, 0, L, 0.08, Wd, 0x3a3e44, { mat: 'metal' });
  for (const s of [-1, 1]) k.box(s * (L / 2 - 0.03), 0.4, 0, 0.05, 0.95, Wd, 0x9aa0a8, { mat: 'metal' });
  k.box(0, 1.33, 0, L, 0.05, Wd, 0x2f5fb8, { mat: 'satin' }); // canopy
  k.box(L / 2 + 0.25, 0.3, 0, 0.5, 0.04, 0.06, 0x2a2a2e); // tow bar
  // Bags piled in it.
  for (let i = 0; i < 6; i++) k.box((i % 3 - 1) * L * 0.3, 0.4 + Math.floor(i / 3) * 0.3, (r() - 0.5) * Wd * 0.4, 0.45, 0.3, 0.6, SUITCASES[Math.floor(r() * SUITCASES.length)], { mat: 'satin', ry: (r() - 0.5) * 0.5 });
  for (const sz of [-1, 1]) for (const x of [L * 0.34, -L * 0.34]) wheelZ(k, x, 0.18, sz * (Wd / 2 - 0.06), 0.18, 0.12);
}

export const airport: ThemeFn = (ctx) => {
  const { arena, kit, group } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;

  // Apron concrete: big slabs, the yellow guide lines, the gate's stand markings, a hatched zone.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0xa8aaa6, [{ color: 0x989a96, n: 3000, size: [0.6, 2], alpha: 0.5 }, { color: 0xb8bab6, n: 2000, size: [0.6, 1.6], alpha: 0.5 }], 51);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    g.strokeStyle = css(0x8a8c88, 0.8); g.lineWidth = 1.5;
    for (let x = -hx; x <= hx; x += 5) { g.beginPath(); g.moveTo(px(x), 0); g.lineTo(px(x), h); g.stroke(); }
    for (let z = -hz; z <= hz; z += 5) { g.beginPath(); g.moveTo(0, pz(z)); g.lineTo(w, pz(z)); g.stroke(); }
    // The baggage loop's lane, painted.
    g.strokeStyle = css(0xf0f0ec, 0.85); g.lineWidth = (0.12 / W) * w; g.setLineDash([(1 / W) * w, (0.8 / W) * w]);
    for (const o of [-1, 1]) {
      const a = 9.2 + o * 1.05, c = 6.6 + o * 1.05;
      g.beginPath(); g.moveTo(px(-a + 1.7), pz(-c)); g.lineTo(px(a - 1.7), pz(-c)); g.lineTo(px(a), pz(-c + 1.7)); g.lineTo(px(a), pz(c - 1.7)); g.lineTo(px(a - 1.7), pz(c)); g.lineTo(px(-a + 1.7), pz(c)); g.lineTo(px(-a), pz(c - 1.7)); g.lineTo(px(-a), pz(-c + 1.7)); g.closePath(); g.stroke();
    }
    g.setLineDash([]);
    // Taxi guide lines in yellow, sweeping in from the far edge.
    g.strokeStyle = css(0xf2c030, 0.95); g.lineWidth = (0.22 / W) * w;
    g.beginPath(); g.moveTo(px(-hx), pz(-11)); g.lineTo(px(hx), pz(-11)); g.stroke();
    g.beginPath(); g.moveTo(px(-hx), pz(11)); g.lineTo(px(hx), pz(11)); g.stroke();
    g.beginPath(); g.moveTo(px(0), pz(-hz)); g.lineTo(px(0), pz(-8.6)); g.stroke();
    g.beginPath(); g.moveTo(px(0), pz(hz)); g.lineTo(px(0), pz(8.6)); g.stroke();
    // Red hatched no-parking boxes by the trucks.
    g.strokeStyle = css(0xd02a2a, 0.7); g.lineWidth = 2;
    for (const s of [-1, 1]) {
      const x0 = px(s * 15.4 - 3.4), x1 = px(s * 15.4 + 3.4), z0 = pz(s * 8.4 - 1.8), z1 = pz(s * 8.4 + 1.8);
      g.strokeRect(Math.min(x0, x1), Math.min(z0, z1), Math.abs(x1 - x0), Math.abs(z1 - z0));
      for (let t = 0; t < Math.abs(x1 - x0) + Math.abs(z1 - z0); t += 12) { g.beginPath(); g.moveTo(Math.min(x0, x1) + t, Math.min(z0, z1)); g.lineTo(Math.min(x0, x1) + t - Math.abs(z1 - z0), Math.max(z0, z1)); g.stroke(); }
    }
    // Oil stains.
    const rr = rng(2);
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(40,40,40,${0.06 + rr() * 0.1})`; g.beginPath(); g.ellipse(rr() * w, rr() * h, 6 + rr() * 22, 4 + rr() * 12, rr() * 3, 0, Math.PI * 2); g.fill(); }
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 0.9));
  group.add(floorMesh(300, 300, canvasTex(128, 128, (g, w, h) => speckle(g, w, h, 0x9a9c98, [{ color: 0x8a8c88, n: 400, size: [1, 3], alpha: 0.5 }], 4), [60, 60]), 0xffffff, 0.95, -0.03));
  // A painted red border round the play area, and cones at the corners.
  for (const [x, z, w, d] of [[0, -hz, W, 0.25], [0, hz, W, 0.25], [-hx, 0, 0.25, D], [hx, 0, 0.25, D]] as const) kit.flat(x, 0.012, z, w, d, 0xd02a2a);
  for (const [x, z] of [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]] as const) { kit.cone(x, 0, z, 0.16, 0.6, 0xf06a1a, { seg: 10, mat: 'satin' }); kit.cyl(x, 0.28, z, 0.09, 0.08, 0xf4f4f4, { seg: 10 }); }

  // Cover.
  ctx.boxes('uld', 'uldsmall').forEach((b) => uld(kit, b));
  for (const b of ctx.boxes('fueltruck')) { const s = ctx.sub(); fuelTruck(s.kit, b); s.kit.flush(); ctx.occluder(s.obj, b, b.h); }
  for (const b of ctx.boxes('stairtruck')) { const s = ctx.sub(); stairTruck(s.kit, b); s.kit.flush(); ctx.occluder(s.obj, b, b.h); }
  ctx.boxes('luggage').forEach((b, i) => luggage(kit, b, 200 + i));
  ctx.boxes('beltloader').forEach((b) => beltLoader(kit, b));

  // The jet at the gate, nose in toward the play area, up the back.
  kit.at(-6, 0, -hz - 13, Math.PI / 2, () => jet(kit, 34, 0x2f5fb8));
  // The jet bridge reaching out to its door, and the terminal behind.
  kit.box(-12.5, 3.3, -hz - 10.5, 9, 2.6, 2.4, 0xb8bcc4, { mat: 'metal' });
  kit.box(-8.2, 0, -hz - 10.5, 0.5, 3.3, 0.5, 0x6a6e74, { mat: 'metal' });
  const glassTex = canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#5a7a9a'; g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, 'rgba(255,255,255,0.35)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.2)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3a4a5a'; for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 2, h); g.fillRect(0, h / 2, w, 2);
  }, [14, 2]);
  const terminal = new THREE.Mesh(new THREE.BoxGeometry(120, 9, 12), [
    new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.6 }), new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.6 }),
    new THREE.MeshStandardMaterial({ color: 0xd8dce0, roughness: 0.5 }), new THREE.MeshStandardMaterial({ color: 0xc8ccd0 }),
    new THREE.MeshStandardMaterial({ map: glassTex, roughness: 0.15, metalness: 0.4 }), new THREE.MeshStandardMaterial({ color: 0xc8ccd0 }),
  ]);
  terminal.position.set(-10, 4.5, -hz - 23);
  group.add(terminal);
  kit.box(-10, 9, -hz - 23, 121, 0.6, 13, 0xe8eaec, { mat: 'satin', shadow: false });
  // The control tower.
  kit.cyl(-hx - 18, 0, -hz - 18, 1.6, 26, 0xd8dce0, { seg: 16, mat: 'satin' });
  kit.cyl(-hx - 18, 26, -hz - 18, 3.4, 2.4, 0x2a4a6a, { seg: 16, mat: 'glossy', r2: 3.8 });
  kit.cyl(-hx - 18, 28.4, -hz - 18, 3.9, 0.4, 0xc8ccd0, { seg: 16, mat: 'satin' });
  const towerLight = glowSprite(-hx - 18, 30.5, -hz - 18, 2, 0xff3030, 1);
  group.add(towerLight);
  kit.box(-hx - 18, 28.8, -hz - 18, 0.1, 1.8, 0.1, 0x4a4e54);
  // Wind sock on a pole.
  kit.box(-hx - 3, 0, hz - 3, 0.1, 5, 0.1, 0xd8d8d8, { mat: 'metal' });
  const sockMat = windMat('satin', 0.1, 3.4);
  const sock = ctx.sub();
  for (let i = 0; i < 5; i++) sock.kit.part(new THREE.CylinderGeometry(0.26 - i * 0.03, 0.29 - i * 0.03, 0.4, 10, 1, true), i % 2 ? 0xf4f4f4 : 0xf06a1a, -hx - 3 + 0.25 + i * 0.4, 4.8 - i * 0.05, hz - 3, { rz: Math.PI / 2 + 0.08, mat: sockMat, shadow: false });
  sock.kit.flush();

  // The runway past the far side, and a plane that takes off down it every so often.
  const RZ = -hz - 42;
  kit.flat(0, -0.02, RZ, 400, 14, 0x3a3c40);
  for (let x = -190; x < 190; x += 12) kit.flat(x, -0.01, RZ, 6, 0.4, 0xf0f0ec);
  for (const s of [-1, 1]) for (let x = -190; x < 190; x += 6) group.add(glowSprite(x, 0.2, RZ + s * 7.2, 0.6, 0xfff0c0, 0.7));
  const plane = new THREE.Group();
  { const k = new Kit(plane); jet(k, 30, 0xd02a2a); k.flush(); }
  group.add(plane);

  // Baggage trains.
  const mover = (m: MoverDef, i: number) => {
    const g = new THREE.Group();
    const k = new Kit(g);
    if (m.kind === 'tug') tug(k, m); else cart(k, m, 300 + i);
    k.flush();
    return g;
  };

  return {
    look: { bg: 0xb8d0e4, fog: [0xc0d2e2, 60, 160], hemi: [0xf0f6ff, 0x6a6a64, 1.25], sun: [0xfff2e0, 2.7], sunPos: [-14, 28, 10], exposure: 1.0 },
    mover,
    update: (f) => {
      tickWind(f.time);
      (towerLight.material as THREE.SpriteMaterial).opacity = Math.sin(f.time * 2.5) > 0.3 ? 1 : 0.15;
      // Takeoff roll: 26 s cycle. Accelerates down the runway, rotates and climbs away.
      const T = 26, t = f.time % T;
      const x = -160 + 2.2 * t * t; // a steady push
      const lift = Math.max(0, x + 10);
      plane.position.set(x, Math.min(60, lift * 0.12 + lift * lift * 0.0009), RZ);
      plane.rotation.z = lift > 0 ? Math.min(0.2, lift * 0.004) : 0;
      plane.visible = x < 200;
    },
  };
};
