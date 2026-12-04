import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, speckle, tickWind, windMat } from './kit';
import { jet, shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Airport: inside the terminal at sunset (yusef 2026-12-02: the bright morning was too bright).
 * Baggage claim in the middle (yusef 2026-12-04: the middle had no character): a big carousel
 * whose belt keeps turning with bags riding it, round a steel island. yusef 2026-12-04: no thrown
 * suitcases, and make it grand, like the big international-arrivals carousels: a long sloped-plate
 * belt, two steep feed belts dropping bags down from a bulkhead in the ceiling onto the island, a big
 * claim board hung over it.
 * Round it: gate seating, check-in desks, a duty free shop, big columns. A wall of glass on the far
 * side looks out on jets at their gates and jets passing low (visual only).
 */

const STEEL = 0xb8c0c8, DARKSTEEL = 0x4a5058, BLUE = 0x2a6ab8, SEAT = 0x2a3a5a;
const SUITCASES = [0x2a2a30, 0x8a2a2a, 0x2a4a8a, 0x3a6a4a, 0xd8a030, 0x6a6e74, 0xc85a8a];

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

function kiosks(k: Kit, b: Box) {
  // A row of self check-in kiosks: white pedestals, tilted touch screens, a printer slot, a lit header.
  const n = 3, w = b.w / n;
  k.box(b.x, 0, b.z, b.w, 0.08, b.d, DARKSTEEL, { mat: 'metal' });
  for (let i = 0; i < n; i++) {
    const x = b.x - b.w / 2 + (i + 0.5) * w;
    k.box(x, 0.08, b.z, w - 0.1, b.h - 0.08, b.d - 0.1, 0xeef0f2, { mat: 'satin' });
    for (const s of [-1, 1]) {
      k.box(x, 0.95, b.z + s * (b.d / 2 - 0.02), w - 0.26, 0.42, 0.04, 0x1a1a1e, { mat: 'glossy', rx: s * 0.25 });
      k.box(x, 0.98, b.z + s * (b.d / 2 + 0.005), w - 0.32, 0.36, 0.01, 0x5ac8ff, { mat: 'glow', rx: s * 0.25 });
      k.box(x, 0.6, b.z + s * (b.d / 2 - 0.03), w - 0.4, 0.04, 0.02, 0x1a1a1e);
    }
    k.box(x, b.h - 0.16, b.z, w - 0.1, 0.16, b.d - 0.08, BLUE, { mat: 'satin' });
    k.box(x, b.h - 0.12, b.z, w - 0.2, 0.08, b.d - 0.06, 0xffffff, { mat: 'glow' });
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

// ------------------------------------------------ baggage claim

const AMBER = 0xffa21a;

/** The belt's middle line round the island: a rounded rectangle, `u` meters along it (0 at +x, going round). */
function beltPath(hw: number, hd: number, r: number) {
  const sx = hw - r, sz = hd - r;
  const legs = [2 * sz, (Math.PI / 2) * r, 2 * sx, (Math.PI / 2) * r, 2 * sz, (Math.PI / 2) * r, 2 * sx, (Math.PI / 2) * r];
  const total = legs.reduce((a, b) => a + b, 0);
  const at = (u: number) => {
    u = ((u % total) + total) % total;
    // Straight up the +x end (+z), round the corner, along +z (-x), and so on.
    const corners = [[sx, sz], [-sx, sz], [-sx, -sz], [sx, -sz]];
    for (let i = 0; i < 4; i++) {
      const L = legs[i * 2];
      const [cx, cz] = corners[(i + 3) % 4], [nx, nz] = corners[i];
      const a0 = (i * Math.PI) / 2; // outward normal at the start of the straight: +x, +z, -x, -z
      const ox = Math.cos(a0) * r, oz = Math.sin(a0) * r;
      if (u <= L) { const k = u / L; return { x: cx + (nx - cx) * k + ox, z: cz + (nz - cz) * k + oz, a: a0 + Math.PI / 2 }; }
      u -= L;
      const C = legs[i * 2 + 1];
      if (u <= C) { const t = a0 + (u / C) * (Math.PI / 2); return { x: nx + Math.cos(t) * r, z: nz + Math.sin(t) * r, a: t + Math.PI / 2 }; }
      u -= C;
    }
    return { x: sx + r, z: -sz, a: Math.PI / 2 };
  };
  return { total, at };
}

/** The island in the middle of the carousel: a long stainless housing with rubber flaps on its sides and the feed belts' landings at its ends. */
function claimIsland(k: Kit, b: Box) {
  const STAINLESS = 0xe4e8ec;
  k.box(b.x, 0, b.z, b.w, b.h - 0.08, b.d, STAINLESS, { mat: 'satin' });
  k.box(b.x, b.h - 0.08, b.z, b.w + 0.06, 0.08, b.d + 0.06, 0xaab2bc, { mat: 'metal' });
  k.box(b.x, 0, b.z, b.w + 0.04, 0.16, b.d + 0.04, DARKSTEEL, { mat: 'metal' });
  for (let x = -b.w / 2 + 0.3; x < b.w / 2 - 0.1; x += 0.6) for (const s of [-1, 1]) k.box(b.x + x, 0.16, b.z + s * (b.d / 2 + 0.01), 0.04, b.h - 0.3, 0.02, 0x9aa2aa, { mat: 'metal' });
  for (const s of [-1, 1]) {
    k.box(b.x, b.h - 0.2, b.z + s * (b.d / 2 + 0.015), b.w - 0.1, 0.06, 0.02, 0xfff0d0, { mat: 'glow' });
    k.box(b.x, 0.18, b.z + s * (b.d / 2 + 0.025), b.w - 0.1, 0.05, 0.02, AMBER, { mat: 'glow' });
  }
  // Rubber flaps on the long sides, where bags come up from below.
  for (const s of [-1, 1]) for (const fx of [-b.w * 0.22, b.w * 0.22]) k.at(b.x + fx * s, 0, b.z + s * (b.d / 2), s > 0 ? 0 : Math.PI, () => {
    k.box(0, 0.45, 0.01, 1.16, 0.86, 0.04, 0x2a2e34, { mat: 'metal' });
    k.box(0, 0.5, 0.03, 1.0, 0.74, 0.02, 0x0c0d10, { mat: 'matte' });
    for (let i = 0; i < 6; i++) k.box(-0.5 + (i + 0.5) * (1 / 6), 0.52, 0.05, 1 / 6 - 0.02, 0.7, 0.015, 0x1a1c20, { mat: 'satin' });
  });
}

/** A steep feed belt from the ceiling bulkhead down onto the island: steel side walls, a dark belt, a hood at the top. Runs from (x0, y0) high to (x1, y1) low, along x. */
function feedBelt(k: Kit, x0: number, y0: number, x1: number, y1: number, z: number, w: number) {
  const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  k.box(mx, my - 0.05, z, L, 0.1, w, 0x22252a, { mat: 'satin', rz: a });
  for (const s of [-1, 1]) {
    k.box(mx, my - 0.12, z + s * (w / 2 + 0.04), L, 0.42, 0.06, 0xd8dde2, { mat: 'satin', rz: a });
    k.box(mx, my + 0.12, z + s * (w / 2 + 0.04), L, 0.04, 0.08, AMBER, { mat: 'glow', rz: a });
  }
  k.box(mx, my - 0.3, z, L, 0.16, w * 0.5, DARKSTEEL, { mat: 'metal', rz: a });
  // The hood where it comes out of the ceiling.
  k.box(x0, y0 - 0.2, z, 1.2, 1.1, w + 0.5, 0xd8dde2, { mat: 'satin' });
  k.box(x0 + Math.sign(dx) * 0.61, y0 - 0.35, z, 0.02, 0.7, w, 0x0c0d10, { mat: 'matte' });
}

/** The carousel round the island: a stainless skirt, a dark belt of overlapping plates (built separately: it turns). */
function carousel(k: Kit, hole: Box) {
  const hw = hole.w / 2, hd = hole.d / 2, x = hole.x, z = hole.z;
  // Outer skirt: a low stainless wall with a rubber bumper; the plates tilt in from it.
  const SK = 0.5;
  for (const s of [-1, 1]) {
    k.box(x, 0, z + s * (hd - 0.08), 2 * hw, SK, 0.16, 0xe4e8ec, { mat: 'satin' });
    k.box(x + s * (hw - 0.08), 0, z, 0.16, SK, 2 * hd - 0.3, 0xe4e8ec, { mat: 'satin' });
    k.box(x, SK, z + s * (hd - 0.06), 2 * hw, 0.06, 0.2, 0x1a1c20, { mat: 'satin' });
    k.box(x + s * (hw - 0.06), SK, z, 0.2, 0.06, 2 * hd - 0.2, 0x1a1c20, { mat: 'satin' });
    k.box(x, 0.12, z + s * (hd + 0.01), 2 * hw, 0.08, 0.02, 0xf2c230, { mat: 'satin' }); // a yellow toe line
  }
  // The pit under the plates.
  k.box(x, 0, z, 2 * hw - 0.3, 0.3, 2 * hd - 0.3, 0x3a3e46, { mat: 'matte' });
}

/** A hard-shell spinner suitcase lying on its back, long side along +x. */
function suitcase(k: Kit, color: number, L = 0.95, W = 0.66, H = 0.42) {
  const dark = shade(color, 0.6);
  k.box(0, 0.05, 0, L, H - 0.05, W, color, { mat: 'glossy' });
  // Shell ribs along its length, the zip seam round the middle, corner guards.
  for (const z of [-W * 0.3, -W * 0.1, W * 0.1, W * 0.3]) k.box(0, H - 0.005, z, L - 0.12, 0.02, 0.05, shade(color, 1.12), { mat: 'glossy' });
  k.box(0, 0.05 + (H - 0.05) * 0.5 - 0.02, 0, L + 0.012, 0.04, W + 0.012, 0x1a1a1e, { mat: 'satin' });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * (L / 2 - 0.04), 0.04, sz * (W / 2 - 0.04), 0.1, H - 0.02, 0.1, dark, { mat: 'satin' });
  // Wheels at one end, the telescopic handle at the other, a carry handle, a tag.
  for (const sz of [-1, 1]) k.cyl(-L / 2 - 0.04, 0.12, sz * (W / 2 - 0.08), 0.05, 0.08, 0x1a1a1e, { seg: 8 });
  k.box(L / 2 + 0.02, 0.12, 0, 0.04, 0.06, W * 0.5, 0x2a2a30, { mat: 'metal' });
  k.box(0, H, W / 2 - 0.02, 0.3, 0.05, 0.05, 0x1a1a1e, { mat: 'satin' });
  k.box(0.2, H + 0.01, W / 2 + 0.02, 0.12, 0.08, 0.01, 0xfff4d8, { mat: 'satin', ry: 0.3 });
}

export const airport: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;

  const S = W / 46; // a bigger lobby's map is this much bigger each way
  const hole = arena.holes!.find((b) => b.kind === 'carousel')!;
  const island = ctx.boxes('claim')[0];

  // Floor: polished terrazzo; a slate claim area round the carousel with a yellow stand-back line.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0xd6d8dc, [{ color: 0xc4c6ca, n: 4000, size: [1, 2], alpha: 0.6 }, { color: 0xe8eaee, n: 2400, size: [1, 2], alpha: 0.6 }, { color: 0x9aa0a8, n: 600, size: [1, 2], alpha: 0.4 }], 3);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    g.strokeStyle = css(0xb8bcc2, 0.8); g.lineWidth = 1.5;
    for (let x = -hx; x <= hx; x += 3) { g.beginPath(); g.moveTo(px(x), 0); g.lineTo(px(x), h); g.stroke(); }
    for (let z = -hz; z <= hz; z += 3) { g.beginPath(); g.moveTo(0, pz(z)); g.lineTo(w, pz(z)); g.stroke(); }
    const rr = (x0: number, z0: number, x1: number, z1: number, r: number) => {
      g.beginPath(); g.roundRect(px(x0), pz(z0), px(x1) - px(x0), pz(z1) - pz(z0), (r / W) * w);
    };
    const chw = hole.w / 2, chd = hole.d / 2;
    g.fillStyle = css(0x7a94bc, 0.4); rr(-chw - 2.4 * S, -chd - 2.2 * S, chw + 2.4 * S, chd + 2.2 * S, 1.6 * S); g.fill();
    g.strokeStyle = css(0x8a93a2, 0.9); g.lineWidth = (0.08 / W) * w; g.stroke();
    // Stand back: a yellow line 0.6 m out from the belt.
    g.strokeStyle = css(0xf2c230, 0.95); g.lineWidth = (0.14 / W) * w;
    rr(-chw - 0.6 * S, -chd - 0.6 * S, chw + 0.6 * S, chd + 0.6 * S, 0.7 * S); g.stroke();
    // A big claim number inlaid at each end, read from the camera.
    g.fillStyle = css(0x2a4a7a, 0.5); g.font = `700 ${Math.round((1.6 * S / D) * h)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const sx of [-1, 1]) g.fillText('3', px(sx * (chw + 1.5 * S)), pz(0));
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
  ctx.boxes('seats').forEach((b) => seats(kit, b));
  ctx.boxes('checkin').forEach((b) => checkin(kit, b));
  ctx.boxes('kiosk').forEach((b) => kiosks(kit, b));
  for (const b of ctx.boxes('pillar')) { const s = ctx.sub(); pillar(s.kit, b); s.kit.flush(); ctx.occluder(s.obj, b, 6); }
  ctx.boxes('shelves').forEach((b, i) => shelves(kit, b, 50 + i));
  ctx.boxes('bags').forEach((b, i) => bags(kit, b, 70 + i));
  const leaf = windMat('satin', 0.015, 0.7);
  ctx.boxes('planter').forEach((b, i) => planter(kit, b, leaf, 90 + i));
  // ------------------------------------------------ baggage claim: the carousel, the island, the claim board
  carousel(kit, hole);
  const FEED_TOP = 5.4, FEED_X0 = island.w / 2 + 1.6 * S, FEED_X1 = island.w * 0.18;
  {
    const s = ctx.sub();
    claimIsland(s.kit, island);
    // Two steep feed belts, one from each end, out of a long bulkhead hung from the ceiling.
    for (const sx of [-1, 1]) feedBelt(s.kit, island.x + sx * FEED_X0, FEED_TOP, island.x + sx * FEED_X1, island.h, island.z, 0.9);
    s.kit.box(island.x, FEED_TOP + 0.3, island.z, 2 * FEED_X0 + 1.6, 0.6, 1.3, 0xe8eaec, { mat: 'satin' });
    for (const sz of [-1, 1]) s.kit.box(island.x, FEED_TOP + 0.26, island.z + sz * 0.66, 2 * FEED_X0 + 1.6, 0.1, 0.02, 0x7ab0ff, { mat: 'glow' });
    for (const sx of [-1, -0.33, 0.33, 1]) s.kit.box(island.x + sx * FEED_X0, FEED_TOP + 0.9, island.z, 0.06, 4, 0.06, DARKSTEEL, { mat: 'metal' }); // hung from the roof
    // The big claim board hung from the bulkhead over the middle.
    for (const sx of [-1, 1]) s.kit.box(island.x + sx * 1.6, FEED_TOP - 0.6, island.z, 0.06, 0.6, 0.06, DARKSTEEL, { mat: 'metal' });
    s.kit.box(island.x, FEED_TOP - 2.0, island.z, 4.6, 1.5, 0.26, 0x1a1c22, { mat: 'satin' });
    s.kit.flush();
    ctx.occluder(s.obj, { x: island.x, z: island.z, w: 2 * FEED_X0 + 1.6, d: 1.4 }, FEED_TOP + 0.6);
    // The board's two faces.
    const face = canvasTex(640, 200, (g, w, h) => {
      g.fillStyle = '#0e1218'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#f2c230'; g.fillRect(0, 0, 130, h);
      g.fillStyle = '#0e1218'; g.font = '700 150px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('3', 65, h / 2 + 8);
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillStyle = '#e8eef4'; g.font = '700 36px monospace'; g.fillText('INTERNATIONAL ARRIVALS', 150, 50);
      g.font = '26px monospace';
      for (const [i, l] of ['SF 714  OSAKA', 'SF 220  LIMA', 'SF 093  OSLO'].entries()) g.fillText(l, 150, 98 + i * 36);
      g.fillStyle = '#5ae88a'; for (let i = 0; i < 3; i++) g.fillText(i ? 'ON BELT' : 'ARRIVED', 440, 98 + i * 36);
    });
    const faceMat = new THREE.MeshBasicMaterial({ map: face, toneMapped: false });
    for (const sz of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.38), faceMat);
      f.position.set(island.x, FEED_TOP - 1.25, island.z + sz * 0.135);
      f.rotation.y = sz > 0 ? 0 : Math.PI;
      group.add(f);
    }
  }

  // The belt: overlapping plates going round, tilted in toward the island, bags riding it.
  const bhw = (island.w / 2 + hole.w / 2 - 0.16) / 2 + 0.03, bhd = (island.d / 2 + hole.d / 2 - 0.16) / 2 + 0.03;
  const belt = beltPath(bhw, bhd, Math.min(bhd, 0.9 * S));
  const slatN = Math.floor(belt.total / 0.3);
  const slats = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.03, Math.min(bhd - island.d / 2, bhw - island.w / 2) * 2 + 0.1), new THREE.MeshStandardMaterial({ color: 0x8a929c, roughness: 0.35, metalness: 0.6 }), slatN);
  slats.receiveShadow = true;
  group.add(slats);
  const dummy = new THREE.Object3D();
  const bag = (i: number) => {
    const g = new THREE.Group();
    const k = new Kit(g);
    const rr = rng(40 + i);
    const c = SUITCASES[i % SUITCASES.length];
    if (i % 3 === 2) { // a duffel
      k.part(new THREE.CapsuleGeometry(0.17, 0.45, 4, 10), c, 0, 0.17, 0, { mat: 'satin', rz: Math.PI / 2 });
      k.box(0, 0.32, 0, 0.3, 0.04, 0.05, 0x1a1a1e);
    } else suitcase(k, c, 0.6 + rr() * 0.15, 0.42, 0.24 + rr() * 0.06);
    k.flush();
    group.add(g);
    return { g, rr };
  };
  const RIDERS = low ? 10 : 20;
  const riders = Array.from({ length: RIDERS }, (_, i) => {
    const { g, rr } = bag(i);
    return { g, u: (i / RIDERS) * belt.total + rr() * 0.6, ry: (rr() - 0.5) * 0.5 };
  });
  // Bags sliding down the feed belts, one after another.
  const DROPS = low ? 2 : 3;
  const drops = [-1, 1].flatMap((sx) => Array.from({ length: DROPS }, (_, i) => ({ ...bag(30 + i * 2 + (sx > 0 ? 1 : 0)), sx, off: i / DROPS + (sx > 0 ? 0.17 : 0) })));
  const feedA = Math.atan2(FEED_TOP - island.h, FEED_X0 - FEED_X1);
  let beltU = 0, feedT = 0;
  const placeBelt = () => {
    for (let i = 0; i < slatN; i++) {
      const p = belt.at(beltU + (i / slatN) * belt.total);
      dummy.position.set(hole.x + p.x, 0.4, hole.z + p.z);
      dummy.rotation.set(0.2, -p.a, 0, 'YXZ');
      dummy.updateMatrix();
      slats.setMatrixAt(i, dummy.matrix);
    }
    slats.instanceMatrix.needsUpdate = true;
    for (const r of riders) {
      const p = belt.at(beltU + r.u);
      r.g.position.set(hole.x + p.x, 0.43, hole.z + p.z);
      r.g.rotation.set(0.2, -p.a + r.ry, 0, 'YXZ');
    }
    for (const d of drops) {
      const u = (feedT * 0.16 + d.off) % 1; // 0 at the top, 1 landing on the island
      const x = d.sx * (FEED_X0 + (FEED_X1 - FEED_X0) * u), y = FEED_TOP + (island.h - FEED_TOP) * u;
      d.g.position.set(island.x + x, y + 0.02, island.z);
      d.g.rotation.set(0, d.sx > 0 ? Math.PI : 0, -feedA, 'YXZ');
      d.g.visible = u > 0.04 && u < 0.97;
    }
  };
  placeBelt();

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

  let boardT = 0;
  return {
    // Sunset: a low warm sun from the far side, through the glass; a dusky fill.
    look: { bg: 0xd8875e, fog: [0xc8805e, 70, 180], hemi: [0xffe2cc, 0x4a4250, 1.15], sun: [0xffb070, 2.3], sunPos: [-18, 12, -26], exposure: 1.0 },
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
      // Baggage claim: the belt turns, bags slide down the feed belts.
      beltU += f.dt * 0.45;
      feedT += f.dt;
      placeBelt();
      boardT += f.dt;
      if (Math.floor(boardT) !== Math.floor(boardT - f.dt) && Math.floor(boardT) % 2 === 0) drawBoard(boardT);
    },
  };
};
