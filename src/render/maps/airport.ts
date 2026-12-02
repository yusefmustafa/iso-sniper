import * as THREE from 'three';
import type { Box, MoverDef } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, speckle, tickWind, windMat } from './kit';
import { jet, shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Airport: inside the terminal at sunset (yusef 2026-12-02: the bright morning was too bright). A security checkpoint across the middle
 * (x-ray belts with bags riding through), rows of gate seating, check-in desks, a duty free
 * shop, big columns. A wall of glass on the far side looks out on jets at their gates and, past
 * them, jets climbing out and coming in low over the gates (visual only; the camera only sees
 * a strip past the glass, so they pass close). The departures
 * board flips; electric carts beep their way round the concourse.
 */

const STEEL = 0xb8c0c8, DARKSTEEL = 0x4a5058, BLUE = 0x2a6ab8, SEAT = 0x2a3a5a;
const SUITCASES = [0x2a2a30, 0x8a2a2a, 0x2a4a8a, 0x3a6a4a, 0xd8a030, 0x6a6e74, 0xc85a8a];

function xray(k: Kit, b: Box) {
  // The scanner tunnel in the middle of a belt: rollers in, rollers out, a screen for the agent.
  const tunnel = b.w * 0.42;
  k.box(b.x, 0, b.z, b.w, 0.7, b.d, DARKSTEEL, { mat: 'satin' });
  k.box(b.x, 0.7, b.z, b.w, 0.03, b.d * 0.8, 0x2a2a2e, { mat: 'rough' }); // belt
  k.box(b.x, 0.7, b.z, tunnel, b.h - 0.7, b.d + 0.06, 0xe4e6e8, { mat: 'satin' });
  k.box(b.x, b.h - 0.05, b.z, tunnel + 0.06, 0.06, b.d + 0.1, BLUE, { mat: 'satin' });
  for (const s of [-1, 1]) {
    k.box(b.x + s * tunnel / 2, 0.73, b.z, 0.02, 0.5, b.d * 0.8, 0x1a1a1e); // lead curtain
    // The agent's monitor on a stalk, and a stack of grey trays.
    k.box(b.x + s * (b.w / 2 - 0.3), 0.73, b.z + s * (b.d / 2 - 0.12), 0.05, 0.5, 0.05, DARKSTEEL, { mat: 'metal' });
    k.box(b.x + s * (b.w / 2 - 0.3), 1.2, b.z + s * (b.d / 2 - 0.12), 0.45, 0.3, 0.04, 0x1a1a1e, { mat: 'satin' });
    k.box(b.x + s * (b.w / 2 - 0.3), 1.22, b.z + s * (b.d / 2 - 0.1), 0.4, 0.25, 0.01, 0x5ac8ff, { mat: 'glow' });
  }
  for (let i = 0; i < 4; i++) k.box(b.x - b.w / 2 + 0.35, 0.73 + i * 0.06, b.z - 0.1, 0.5, 0.05, 0.4, 0x8a8e94, { mat: 'satin' });
}

function seats(k: Kit, b: Box) {
  // Two rows of linked gate seats back to back, an ad panel standing between them.
  const n = Math.round(b.w / 0.62);
  k.box(b.x, 0, b.z, b.w * 0.92, 0.08, 0.3, DARKSTEEL, { mat: 'metal' });
  k.box(b.x, 0.08, b.z, 0.12, b.h - 0.08, 0.12, DARKSTEEL, { mat: 'metal' });
  k.box(b.x, 0.5, b.z, b.w, b.h - 0.5, 0.14, 0xe8eaec, { mat: 'satin' }); // panel
  for (const s of [-1, 1]) {
    k.box(b.x, 0.62, b.z + s * 0.08, b.w * 0.86, b.h - 0.85, 0.01, [0x2a8ad8, 0xe86a2a][s < 0 ? 0 : 1], { mat: 'glow' }); // backlit ad
    for (let i = 0; i < n; i++) {
      const x = b.x - b.w / 2 + (i + 0.5) * (b.w / n);
      k.box(x, 0.42, b.z + s * (b.d / 2 - 0.3), b.w / n - 0.06, 0.08, 0.48, SEAT, { mat: 'satin' });
      k.box(x, 0.48, b.z + s * 0.16, b.w / n - 0.06, 0.5, 0.06, SEAT, { mat: 'satin', rx: s * 0.12 });
      k.box(x + b.w / n / 2, 0.42, b.z + s * (b.d / 2 - 0.3), 0.04, 0.22, 0.44, STEEL, { mat: 'metal' }); // armrest
    }
    for (const x of [-b.w / 2 + 0.3, b.w / 2 - 0.3]) k.box(b.x + x, 0, b.z + s * (b.d / 2 - 0.3), 0.06, 0.42, 0.06, STEEL, { mat: 'metal' });
  }
}

function checkin(k: Kit, b: Box) {
  // A desk with screens and a bag scale, a backlit airline wall behind it.
  const front = b.z < 0 ? 1 : -1;
  k.box(b.x, 0, b.z + front * 0.2, b.w, 1.1, b.d - 0.4, 0xe8eaec, { mat: 'satin' });
  k.box(b.x, 1.1, b.z + front * 0.2, b.w + 0.06, 0.05, b.d - 0.34, DARKSTEEL, { mat: 'metal' });
  k.box(b.x, 0, b.z - front * (b.d / 2 - 0.1), b.w, b.h, 0.2, BLUE, { mat: 'satin' });
  k.box(b.x, b.h - 0.4, b.z - front * (b.d / 2 - 0.21), b.w * 0.7, 0.28, 0.01, 0xffffff, { mat: 'glow' });
  for (let i = 0; i < 3; i++) {
    const x = b.x - b.w / 2 + 0.8 + i * (b.w - 1.6) / 2;
    k.box(x, 1.15, b.z + front * 0.1, 0.4, 0.28, 0.03, 0x1a1a1e, { mat: 'satin' });
    k.box(x, 1.17, b.z + front * 0.12, 0.36, 0.24, 0.01, 0x5ac8ff, { mat: 'glow' });
    k.box(x + 0.55, 0, b.z + front * (b.d / 2 + 0.25), 0.6, 0.2, 0.6, DARKSTEEL, { mat: 'metal' }); // bag scale
  }
}

function pillar(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, 6, b.d, 0xd8dade, { mat: 'satin' });
  k.box(b.x, 0, b.z, b.w + 0.06, 0.2, b.d + 0.06, DARKSTEEL, { mat: 'metal' });
  // A wayfinding band round it: dark with a yellow stripe.
  k.box(b.x, 2.4, b.z, b.w + 0.04, 0.5, b.d + 0.04, 0x2a2e36, { mat: 'satin' });
  k.box(b.x, 2.52, b.z, b.w + 0.06, 0.1, b.d + 0.06, 0xf2c230, { mat: 'glow' });
}

function shelves(k: Kit, b: Box, seed: number) {
  // Duty free: perfume and bottles on glass shelves, lit.
  const r = rng(seed);
  k.box(b.x, 0, b.z, b.w, b.h, b.d, 0x2a2a30, { mat: 'glossy' });
  for (const f of [-1, 1]) for (let s = 0; s < 4; s++) {
    const y = 0.25 + s * 0.4;
    k.box(b.x + f * (b.w / 2 + 0.01), y - 0.02, b.z, 0.02, 0.02, b.d - 0.1, 0xffe8c0, { mat: 'glow' });
    for (let z = -b.d / 2 + 0.15; z < b.d / 2 - 0.1; z += 0.18 + r() * 0.08) {
      const c = [0xd8a030, 0xc83a5a, 0x5ac8e8, 0xe8e8f0, 0x6a3aa8, 0x2a2a30][Math.floor(r() * 6)];
      k.box(b.x + f * (b.w / 2 - 0.1), y, b.z + z, 0.1, 0.16 + r() * 0.1, 0.08, c, { mat: 'glossy' });
    }
  }
}

function bags(k: Kit, b: Box, seed: number) {
  // A luggage trolley piled with suitcases.
  const r = rng(seed);
  k.box(b.x, 0.12, b.z, b.w, 0.06, b.d, DARKSTEEL, { mat: 'metal' });
  k.box(b.x - b.w / 2 + 0.04, 0.12, b.z, 0.06, 1.0, b.d, STEEL, { mat: 'metal' });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.cyl(b.x + sx * (b.w / 2 - 0.15), 0, b.z + sz * (b.d / 2 - 0.1), 0.08, 0.12, 0x1a1a1e, { seg: 8 });
  let y = 0.18;
  while (y < b.h - 0.2) {
    const h = 0.28 + r() * 0.18;
    k.box(b.x + (r() - 0.5) * 0.1, y, b.z + (r() - 0.5) * 0.06, b.w * (0.8 + r() * 0.15), h, b.d * (0.8 + r() * 0.15), SUITCASES[Math.floor(r() * SUITCASES.length)], { mat: 'satin', ry: (r() - 0.5) * 0.15 });
    y += h + 0.01;
  }
}

function planter(k: Kit, b: Box, mat: THREE.Material, seed: number) {
  const r = rng(seed);
  k.box(b.x, 0, b.z, b.w, 0.8, b.d, 0xe8eaec, { mat: 'satin' });
  k.box(b.x, 0.8, b.z, b.w + 0.04, 0.04, b.d + 0.04, DARKSTEEL, { mat: 'metal' });
  for (let i = 0; i < 14; i++) {
    const x = b.x + (r() - 0.5) * (b.w - 0.3), z = b.z + (r() - 0.5) * (b.d - 0.2);
    k.box(x, 0.8, z, 0.1, 0.75 + r() * 0.2, 0.32, shade(0x3a8a4a, 0.8 + r() * 0.4), { mat, ry: r() * 3, rz: (r() - 0.5) * 0.6 });
  }
}

/** The electric passenger cart: a driver's seat, two benches, an orange beacon on a pole. */
function buggy(k: Kit, m: MoverDef) {
  const L = m.len, Wd = m.wid;
  k.box(0, 0.25, 0, L, 0.35, Wd, 0xe8eaec, { mat: 'glossy' });
  k.box(L * 0.42, 0.25, 0, L * 0.16, 0.65, Wd * 0.95, 0xe8eaec, { mat: 'glossy' }); // nose
  k.box(L * 0.42, 0.55, 0, 0.04, 0.12, Wd * 0.6, 0xfff4d8, { mat: 'glow' });
  for (let i = 0; i < 3; i++) {
    const x = L * 0.22 - i * L * 0.3;
    k.box(x, 0.6, 0, 0.5, 0.12, Wd * 0.9, BLUE, { mat: 'satin' });
    k.box(x - 0.24, 0.6, 0, 0.08, 0.5, Wd * 0.9, BLUE, { mat: 'satin' });
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.part(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 12), 0x1a1a1e, sx * L * 0.33, 0.2, sz * (Wd / 2 - 0.06), { rx: Math.PI / 2 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * (L / 2 - 0.1), 0.6, sz * (Wd / 2 - 0.06), 0.05, m.h - 0.7, 0.05, STEEL, { mat: 'metal' });
  k.box(0, m.h - 0.1, 0, L, 0.08, Wd, 0xe8eaec, { mat: 'satin' }); // canopy
  k.cyl(-L / 2 + 0.2, m.h - 0.02, 0, 0.1, 0.16, 0xff8a1a, { mat: 'glow', seg: 10 });
}

export const airport: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;

  // Floor: polished terrazzo with a blue wayfinding stripe and a moving walkway path marked out.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0xd6d8dc, [{ color: 0xc4c6ca, n: 4000, size: [1, 2], alpha: 0.6 }, { color: 0xe8eaee, n: 2400, size: [1, 2], alpha: 0.6 }, { color: 0x9aa0a8, n: 600, size: [1, 2], alpha: 0.4 }], 3);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    g.strokeStyle = css(0xb8bcc2, 0.8); g.lineWidth = 1.5;
    for (let x = -hx; x <= hx; x += 3) { g.beginPath(); g.moveTo(px(x), 0); g.lineTo(px(x), h); g.stroke(); }
    for (let z = -hz; z <= hz; z += 3) { g.beginPath(); g.moveTo(0, pz(z)); g.lineTo(w, pz(z)); g.stroke(); }
    // The carts' lane: a blue line round the concourse.
    g.strokeStyle = css(BLUE, 0.55); g.lineWidth = (0.25 / W) * w;
    g.beginPath();
    for (const [i, p] of [[-7.5, -6.6], [7.5, -6.6], [9.2, -4.9], [9.2, 4.9], [7.5, 6.6], [-7.5, 6.6], [-9.2, 4.9], [-9.2, -4.9], [-7.5, -6.6]].entries()) (i ? g.lineTo : g.moveTo).call(g, px(p[0]), pz(p[1]));
    g.stroke();
    // Checkpoint queue: a darker carpet band across the middle.
    g.fillStyle = css(0x3a4a6a, 0.85); g.fillRect(px(-6), pz(-1.6), px(6) - px(-6), pz(1.6) - pz(-1.6));
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 0.25));
  // The concourse carries on past the near rails.
  const hall = floorMesh(240, 120, canvasTex(64, 64, (g, w, h) => speckle(g, w, h, 0xb8bcc2, [{ color: 0xa8acb2, n: 300, size: [1, 2], alpha: 0.6 }], 8), [60, 30]), 0xffffff, 0.4, -0.03);
  hall.position.z = -hz + 60; // inside only: the apron shows past the glass
  group.add(hall);

  // The far wall: floor-to-ceiling glass in steel mullions, looking out at the gates.
  const H = 6;
  for (let x = -hx; x <= hx + 0.01; x += 3) kit.box(x, 0, -hz - 0.15, 0.16, H, 0.2, DARKSTEEL, { mat: 'metal' });
  kit.box(0, 0, -hz - 0.15, W + 0.4, 0.3, 0.3, DARKSTEEL, { mat: 'metal' });
  kit.box(0, H, -hz - 0.15, W + 0.4, 0.3, 0.3, DARKSTEEL, { mat: 'metal' });
  kit.box(0, 2.6, -hz - 0.15, W + 0.4, 0.08, 0.16, DARKSTEEL, { mat: 'metal' });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ color: 0xf8c8a0, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.16, depthWrite: false }));
  glass.position.set(0, H / 2, -hz - 0.16);
  group.add(glass);
  // Outside: the apron, jets nosed in at their gates, jet bridges, a tug.
  kit.flat(0, -0.06, -hz - 30, 200, 60, 0x8a8e92, { mat: 'rough' });
  for (let x = -60; x < 60; x += 4) kit.flat(x, -0.05, -hz - 9, 2.4, 0.2, 0xf2c230);
  for (const [x, liv] of [[-16, 0x2a5ab8], [6, 0xc8302a], [28, 0x2a8a6a]] as const) {
    kit.at(x, 0, -hz - 22, -Math.PI / 2, () => jet(kit, 26, liv), 1);
    kit.box(x + 2.6, 3.6, -hz - 4.5, 2.6, 2.6, 8, 0xc8ccd2, { mat: 'satin' }); // jet bridge
    kit.box(x + 2.6, 0, -hz - 6, 0.5, 3.6, 0.5, DARKSTEEL, { mat: 'metal' });
  }
  // The left wall: departures board and the duty free front.
  kit.box(-hx - 0.25, 0, 0, 0.5, H, D + 1, 0xe8eaec, { mat: 'satin' });
  const boardTex = canvasTex(512, 256, () => undefined);
  const boardCtx = (boardTex.image as HTMLCanvasElement).getContext('2d')!;
  const flights = ['LISBON', 'OSAKA', 'NAIROBI', 'REYKJAVIK', 'LIMA', 'OSLO', 'CAIRO', 'DENVER', 'SEOUL', 'PERTH'];
  const status = ['ON TIME', 'BOARDING', 'DELAYED', 'GATE OPEN', 'FINAL CALL'];
  const drawBoard = (t: number) => {
    const g = boardCtx;
    g.fillStyle = '#0e1218'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#f2c230'; g.font = '700 22px monospace'; g.fillText('DEPARTURES', 16, 28);
    g.font = '18px monospace';
    for (let i = 0; i < 8; i++) {
      const f = flights[(i + Math.floor(t / 6)) % flights.length], st = status[(i * 3 + Math.floor(t / 4)) % status.length];
      g.fillStyle = '#e8eef4'; g.fillText(`${String(9 + i).padStart(2, '0')}:${(i * 7) % 6}0  ${f.padEnd(10)}`, 16, 58 + i * 24);
      g.fillStyle = st === 'DELAYED' || st === 'FINAL CALL' ? '#ff5a4a' : '#5ae88a'; g.fillText(st, 360, 58 + i * 24);
    }
    boardTex.needsUpdate = true;
  };
  drawBoard(0);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false }));
  board.position.set(-hx + 0.03, 3.2, -4); board.rotation.y = Math.PI / 2;
  group.add(board);
  kit.box(-hx + 0.05, 1.6, -4, 0.1, 0.12, 6.3, DARKSTEEL, { mat: 'metal' });
  const dfTex = canvasTex(512, 96, (g, w, h) => { g.fillStyle = '#1a1a22'; g.fillRect(0, 0, w, h); g.fillStyle = '#f2e8d0'; g.font = '700 54px Georgia, serif'; g.textAlign = 'center'; g.fillText('DUTY FREE', w / 2, 68); });
  const df = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.95), new THREE.MeshBasicMaterial({ map: dfTex, toneMapped: false }));
  df.position.set(-hx + 0.03, 3.6, 6.5); df.rotation.y = Math.PI / 2;
  group.add(df);
  // Near sides: a knee-high glass balustrade so you can see in.
  for (const [x, z, w, d] of [[0, hz + 0.15, W + 0.4, 0.1], [hx + 0.15, 0, 0.1, D + 0.4]] as const) {
    kit.box(x, 0, z, w, 0.12, d, DARKSTEEL, { mat: 'metal' });
    kit.box(x, 0.65, z, w + 0.04, 0.06, d + 0.06, STEEL, { mat: 'metal' });
  }
  // The roof structure overhead: big white trusses along the far wall only (they'd hide the floor elsewhere).
  for (let x = -hx; x <= hx; x += 6) kit.box(x, H, -hz + 1.5, 0.4, 0.5, 3, 0xf2f2f4, { mat: 'satin' });

  // Cover.
  ctx.boxes('xray').forEach((b) => xray(kit, b));
  ctx.boxes('seats').forEach((b) => seats(kit, b));
  ctx.boxes('checkin').forEach((b) => checkin(kit, b));
  for (const b of ctx.boxes('pillar')) { const s = ctx.sub(); pillar(s.kit, b); s.kit.flush(); ctx.occluder(s.obj, b, 6); }
  ctx.boxes('shelves').forEach((b, i) => shelves(kit, b, 50 + i));
  ctx.boxes('bags').forEach((b, i) => bags(kit, b, 70 + i));
  const leaf = windMat('satin', 0.015, 0.7);
  ctx.boxes('planter').forEach((b, i) => planter(kit, b, leaf, 90 + i));
  // Walk-through metal detectors between the x-ray belts (open frames: you walk through them).
  kit.box(-0.55, 0, 0, 0.12, 2.2, 0.5, 0xd8dade, { mat: 'satin' });
  kit.box(0.55, 0, 0, 0.12, 2.2, 0.5, 0xd8dade, { mat: 'satin' });
  kit.box(0, 2.2, 0, 1.22, 0.16, 0.5, 0xd8dade, { mat: 'satin' });
  const detLight = glowSprite(0, 2.45, 0, 0.5, 0x5aff8a, 0.9);
  group.add(detLight);

  // Bags riding through the x-ray tunnels.
  const belts = ctx.boxes('xray');
  const riders: { m: THREE.Group; b: Box; t: number }[] = [];
  const rr = rng(33);
  for (const b of belts) for (let i = 0; i < 3; i++) {
    const g = new THREE.Group();
    const k = new Kit(g);
    k.box(0, 0, 0, 0.4 + rr() * 0.2, 0.25 + rr() * 0.15, 0.3, SUITCASES[Math.floor(rr() * SUITCASES.length)], { mat: 'satin' });
    k.flush();
    group.add(g);
    riders.push({ m: g, b, t: i / 3 });
  }
  // Low sun through the glass: long warm patches on the floor, and the sun itself on the horizon.
  for (let x = -hx + 1.5; x < hx; x += 6) group.add(lightPool(x + 2, -hz + 4.5, 3.6, 0xffa860, 0.14));
  group.add(glowSprite(-70, 6, -hz - 130, 70, 0xffa050, 0.75));
  group.add(glowSprite(-70, 6, -hz - 130, 22, 0xfff0c0, 0.9));

  // Jets climbing out and coming in, low over the gates (visual only): one every 10 s, alternating.
  // Each crosses in 9 s, just over the jet bridges; the camera barely sees past the glass, but the
  // low sun throws their long shadows in across the terminal floor.
  const FLY_Z = -hz - 12, PER = 20, CROSS = 9;
  const jets = [0x2a5ab8, 0xe8a020].map((liv, i) => {
    const g = new THREE.Group();
    const k = new Kit(g);
    jet(k, 22, liv);
    k.flush();
    g.add(glowSprite(22 * 0.46, 1.9, 0, 3, 0xfff0d0, 0.9)); // landing light
    const strobe = glowSprite(-22 * 0.02, 1.9, 22 * 0.44, 1.4, 0xffffff, 0);
    g.add(strobe);
    group.add(g);
    g.visible = false;
    return { g, strobe, dep: i === 0, off: i * 10 };
  });
  void low;

  const mover = (m: MoverDef) => {
    const g = new THREE.Group();
    const k = new Kit(g);
    buggy(k, m);
    k.flush();
    const beacon = glowSprite(-m.len / 2 + 0.2, m.h + 0.15, 0, 0.7, 0xff8a1a, 0.9);
    g.add(beacon);
    g.userData.beacon = beacon;
    beacons.push(beacon);
    return g;
  };
  const beacons: THREE.Sprite[] = [];

  let boardT = 0;
  return {
    // Sunset: a low warm sun from the far side, through the glass; a dusky fill.
    look: { bg: 0xd8875e, fog: [0xc8805e, 70, 180], hemi: [0xffe2cc, 0x4a4250, 1.15], sun: [0xffb070, 2.3], sunPos: [-18, 12, -26], exposure: 1.0 },
    mover,
    update: (f) => {
      tickWind(f.time);
      for (const fl of jets) {
        const u = (((f.time - 1 - fl.off) % PER) + PER) % PER / CROSS; // 0..1 while crossing
        fl.g.visible = u < 1;
        if (!fl.g.visible) continue;
        if (fl.dep) { // climbing out to the right
          const x = -60 + 130 * u;
          fl.g.position.set(x, 6 + 6 * u, FLY_Z);
          fl.g.rotation.set(0, 0, 0.16);
        } else { // coming in from the right, nose a touch up
          const x = 70 - 130 * u;
          fl.g.position.set(x, 12 - 5 * u, FLY_Z - 2);
          fl.g.rotation.set(0, Math.PI, 0.06);
        }
        (fl.strobe.material as THREE.SpriteMaterial).opacity = (f.time * 1.3 + fl.off) % 1 < 0.08 ? 1 : 0;
      }
      for (const r of riders) {
        r.t = (r.t + f.dt * 0.12) % 1;
        r.m.position.set(r.b.x - r.b.w / 2 + 0.25 + r.t * (r.b.w - 0.5), 0.73, r.b.z);
      }
      for (const b of beacons) (b.material as THREE.SpriteMaterial).opacity = Math.sin(f.time * 8) > 0 ? 0.95 : 0.15;
      (detLight.material as THREE.SpriteMaterial).color.set(Math.sin(f.time * 0.7) > 0.95 ? 0xff4a4a : 0x5aff8a);
      boardT += f.dt;
      if (Math.floor(boardT) !== Math.floor(boardT - f.dt) && Math.floor(boardT) % 2 === 0) drawBoard(boardT);
    },
  };
};
