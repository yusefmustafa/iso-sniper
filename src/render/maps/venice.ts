import * as THREE from 'three';
import { moverPhase } from '../../sim/arena';
import type { Box, MoverDef } from '../../sim/types';
import { canvasTex, css, glowSprite, Kit, rng, speckle } from './kit';
import { shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Venice (sim/maps.ts VENICE): a stretch of the Grand Canal in the gold of a late afternoon. Grey
 * trachyte paving edged in white Istrian stone, the canal sunk between mossy brick walls, two
 * stone bridges with white balustrades. Palazzi in faded terracotta, ochre and rose line the far
 * sides with pointed windows, green shutters and flower boxes, and a brick campanile stands over
 * the far corner. Gondolas bob at the striped mooring poles; pigeons peck in the campi and burst
 * up when someone runs through. The water taxi (a mover) cruises between the bridges and turns
 * round at each landing.
 */

const ISTRIA = 0xece6da, TRACHYTE = 0x8a877f, BRICK = 0x9a4a36, WATER = 0x3e7a72, MAHOGANY = 0x7a3a1e;
const PLASTERS = [0xd88a5a, 0xe0b070, 0xd4867a, 0xe8d0b0, 0xc8624a, 0xe6a882, 0xd8b890];
const WATER_Y = -0.55;

/**
 * A hull seen from above: a smooth outline (pointed bow at +x; a pointed or square stern), extruded
 * up `h` from y = 0. Faces +x.
 */
function hullGeo(L: number, B: number, h: number, sternPoint: number): THREE.BufferGeometry {
  const sh = new THREE.Shape(), n = 14;
  const half = (t: number) => {
    // t from 0 (stern) to 1 (bow): full beam through the middle, tapering to a point at the bow.
    const bow = Math.max(0, (t - 0.55) / 0.45), st = Math.max(0, (0.3 - t) / 0.3) * sternPoint;
    return (B / 2) * Math.sqrt(Math.max(0, 1 - bow * bow)) * Math.sqrt(Math.max(0, 1 - st * st));
  };
  sh.moveTo(-L / 2, -Math.max(0.001, half(0)));
  for (let i = 1; i <= n; i++) { const t = i / n; sh.lineTo(-L / 2 + t * L, -Math.max(0.001, half(t))); }
  for (let i = n; i >= 0; i--) { const t = i / n; sh.lineTo(-L / 2 + t * L, Math.max(0.001, half(t))); }
  const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  return g;
}

/** A gondola: long black hull, both ends sweeping up, the steel ferro at the bow. Faces +x. */
function gondola(k: Kit, oarsman: boolean) {
  const L = 7.2, B = 1.35, y0 = WATER_Y - 0.08, BLACK = 0x111114;
  k.part(hullGeo(L, B, 0.4, 1), BLACK, 0, y0, 0, { mat: 'glossy' });
  k.part(hullGeo(L - 0.5, B - 0.25, 0.02, 1), 0x5a3a22, 0, y0 + 0.36, 0, { mat: 'satin', shadow: false }); // the floorboards
  // The tips rise in a sweep at both ends.
  for (const e of [-1, 1]) for (let i = 0; i < 5; i++) {
    const x = e * (L / 2 - 0.1 + i * 0.1), y = y0 + 0.3 + i * i * 0.04;
    k.box(x, y, 0, 0.14, 0.16, 0.08, BLACK, { mat: 'glossy', shadow: false });
  }
  const fx = L / 2 + 0.35;
  k.box(fx, y0 + 1.1, 0, 0.1, 0.55, 0.05, 0xdadada, { mat: 'metal' }); // the ferro
  for (let i = 0; i < 6; i++) k.box(fx - 0.06, y0 + 1.15 + i * 0.07, 0, 0.16, 0.03, 0.05, 0xdadada, { mat: 'metal', shadow: false });
  k.box(-0.3, y0 + 0.38, 0, 1.0, 0.2, 0.82, 0x8a1c26, { mat: 'satin' }); // the red seat cushion
  k.box(0.55, y0 + 0.38, 0, 0.45, 0.42, 0.66, 0xb8902a, { mat: 'metal' }); // the gilt chair
  if (oarsman) {
    // The gondolier at the stern: striped shirt, straw hat, oar into the water.
    const x = -L / 2 + 1.1, y = y0 + 0.4;
    k.box(x, y, 0, 0.22, 0.7, 0.28, 0x22222a);
    for (let i = 0; i < 4; i++) k.box(x, y + 0.72 + i * 0.12, 0, 0.3, 0.06, 0.36, i % 2 ? 0xf2f2f2 : 0x1a2a5a);
    k.sphere(x, y + 1.36, 0, 0.13, 0xe0a882, { seg: 8 });
    k.cyl(x, y + 1.44, 0, 0.26, 0.04, 0xe8d08a, { seg: 12 });
    k.cyl(x, y + 1.48, 0, 0.15, 0.1, 0xe8d08a, { seg: 12 });
    k.box(x, y + 1.48, 0, 0.31, 0.03, 0.31, 0xc8202a, { shadow: false });
    k.part(new THREE.CylinderGeometry(0.03, 0.03, 3.4, 6), 0xb89a6a, x + 0.6, y + 0.6, 0.5, { rz: 0.9, rx: 0.3, mat: 'satin' });
  }
}

/** A striped mooring pole rising out of the water, its square box fully inside the round. */
function palina(k: Kit, b: Box, color: number) {
  const R = Math.max(b.w, b.d) * 0.74, H = b.h - WATER_Y, bands = 7;
  for (let i = 0; i < bands; i++) k.cyl(b.x, WATER_Y + (i * H) / bands, b.z, R, H / bands, i % 2 ? ISTRIA : color, { seg: 12, mat: 'satin' });
  k.sphere(b.x, b.h, b.z, R * 1.05, 0xd8b040, { seg: 10, sy: 0.7, mat: 'metal' });
  k.cyl(b.x, WATER_Y - 0.05, b.z, R * 1.2, 0.3, 0x3a5a3a, { seg: 12 }); // weed at the waterline
}

/** A stone planter of oleander along the water: a trough the size of the box, dense pink bushes to the top. */
function planter(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  k.box(b.x, 0, b.z, b.w, 0.62, b.d, ISTRIA, { mat: 'rough' });
  k.box(b.x, 0.6, b.z, b.w + 0.06, 0.06, b.d + 0.06, shade(ISTRIA, 0.92), { mat: 'rough' });
  // A solid hedge core (it's cover), then leafy lumps and blossom over it.
  k.box(b.x, 0.66, b.z, b.w - 0.12, b.h - 0.86, b.d - 0.12, 0x3a6a32, { mat: 'matte' });
  const n = Math.round(b.w * 7);
  for (let i = 0; i < n; i++) {
    const x = b.x + (r() - 0.5) * (b.w - 0.3), z = b.z + (r() - 0.5) * (b.d - 0.25), y = 0.85 + r() * (b.h - 1.0);
    k.sphere(x, y, z, 0.2 + r() * 0.12, shade(0x467a3a, 0.85 + r() * 0.3), { seg: 7 });
    if (r() < 0.75) k.sphere(x + (r() - 0.5) * 0.2, y + 0.12, z + (r() - 0.5) * 0.2, 0.08 + r() * 0.05, [0xf06a9a, 0xf890b4, 0xe84a7a, 0xfbe8ee][Math.floor(r() * 4)], { seg: 6, shadow: false });
  }
}

/** The winged lion of St Mark on his column: a square stone pedestal (the cover), shaft, capital, lion. */
function column(k: Kit, b: Box) {
  const w = b.w;
  k.box(b.x, 0, b.z, w + 0.2, 0.18, w + 0.2, shade(ISTRIA, 0.9), { mat: 'rough' });
  k.box(b.x, 0.18, b.z, w, 1.42, w, ISTRIA, { mat: 'rough' });
  k.box(b.x, 1.6, b.z, w + 0.08, 0.12, w + 0.08, shade(ISTRIA, 0.92), { mat: 'rough' });
  k.cyl(b.x, 1.72, b.z, 0.28, 1.9, 0xcfc4b4, { seg: 16, r2: 0.24, mat: 'satin' });
  k.box(b.x, 3.6, b.z, 0.66, 0.22, 0.66, ISTRIA, { mat: 'rough' });
  k.box(b.x, 3.82, b.z, 0.5, 0.1, 0.8, ISTRIA, { mat: 'rough' });
  // The lion (bronze, gone green-gold): body, head with mane, wings swept up, a paw on the book.
  const L = 0x8a7a40, y = 3.92;
  k.box(b.x, y + 0.08, b.z, 0.26, 0.24, 0.6, L, { mat: 'metal' });
  k.sphere(b.x, y + 0.38, b.z + 0.3, 0.16, shade(L, 1.1), { seg: 10, mat: 'metal' });
  k.box(b.x, y + 0.3, b.z + 0.42, 0.1, 0.1, 0.08, L, { mat: 'metal' });
  for (const s of [-1, 1]) k.box(b.x + s * 0.2, y + 0.42, b.z - 0.02, 0.04, 0.3, 0.42, shade(L, 1.15), { mat: 'metal', rz: s * 0.5, rx: -0.3 });
  k.box(b.x + 0.08, y + 0.08, b.z + 0.36, 0.14, 0.12, 0.1, 0xb8a05a, { mat: 'metal' });
}

/** A market stall: a cart heaped with fruit and veg under a red and white striped awning. Solid to chest height. */
function stall(k: Kit, b: Box, seed: number) {
  const r = rng(seed), along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    for (const sx of [-1, 1]) k.cyl(sx * (L / 2 - 0.35), 0.32, T / 2 - 0.02, 0.32, 0.08, 0x4a3020, { seg: 14, rx: Math.PI / 2 });
    k.box(0, 0.12, 0, L, 1.0, T, 0x6a4a30, { mat: 'rough' });
    for (let x = -L / 2 + 0.1; x < L / 2; x += 0.22) for (const sz of [-1, 1]) k.box(x, 0.16, sz * (T / 2 + 0.005), 0.16, 0.92, 0.01, shade(0x8a6040, 0.9 + r() * 0.2), { mat: 'rough', shadow: false });
    // Tilted crates of produce on top.
    const fruit = [0xf08a20, 0xd82a20, 0xf4d040, 0x5aa040, 0x8a2a6a, 0xe86a30];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
      const cx = -L / 2 + 0.35 + i * ((L - 0.7) / 3), cz = (j - 0.5) * (T * 0.48), c = fruit[(i * 2 + j) % fruit.length];
      k.box(cx, 1.12, cz, 0.6, 0.16, T * 0.45, 0x9a7040, { mat: 'rough', rx: j ? -0.12 : 0.12 });
      for (let n = 0; n < 7; n++) k.sphere(cx + (r() - 0.5) * 0.45, 1.3 + r() * 0.12, cz + (r() - 0.5) * T * 0.35, 0.07 + r() * 0.03, shade(c, 0.9 + r() * 0.2), { seg: 6, mat: 'satin', shadow: false });
    }
    // Back board up to the cover height, then poles and the striped awning.
    k.box(0, 1.12, -T / 2 + 0.04, L, 0.42, 0.08, 0x6a4a30, { mat: 'rough' });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * (L / 2 - 0.05), 1.12, sz * (T / 2 - 0.05), 0.06, b.h - 1.12, 0.06, 0x3a2a1a);
    const stripes = 9;
    for (let i = 0; i < stripes; i++) k.box(-L / 2 - 0.15 + (i + 0.5) * ((L + 0.3) / stripes), b.h - 0.02, 0.1, (L + 0.3) / stripes + 0.005, 0.05, T + 0.7, i % 2 ? 0xf4f0e8 : 0xc8202a, { mat: 'satin', rx: 0.16 });
    for (let i = 0; i < stripes; i++) k.box(-L / 2 - 0.15 + (i + 0.5) * ((L + 0.3) / stripes), b.h - 0.36, T / 2 + 0.43, (L + 0.3) / stripes + 0.005, 0.28, 0.03, i % 2 ? 0xf4f0e8 : 0xc8202a, { mat: 'satin', shadow: false });
  });
}

/** The campo's well head: a carved stone drum with an iron lid (round, its square inside it). */
function well(k: Kit, b: Box) {
  const R = Math.max(b.w, b.d) * 0.76;
  k.cyl(b.x, 0, b.z, R + 0.25, 0.16, shade(ISTRIA, 0.85), { seg: 8, mat: 'rough' });
  k.cyl(b.x, 0.16, b.z, R + 0.12, 0.14, shade(ISTRIA, 0.9), { seg: 8, mat: 'rough' });
  k.cyl(b.x, 0.3, b.z, R, b.h - 0.48, ISTRIA, { seg: 16, r2: R * 1.04, mat: 'rough' });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    k.box(b.x + Math.cos(a) * (R + 0.01), 0.55, b.z + Math.sin(a) * (R + 0.01), 0.05, b.h - 1.0, 0.36, shade(ISTRIA, 0.82), { ry: -a, mat: 'rough', shadow: false }); // carved panels
  }
  k.cyl(b.x, b.h - 0.18, b.z, R * 1.08, 0.18, shade(ISTRIA, 0.95), { seg: 16, mat: 'rough' });
  k.cyl(b.x, b.h - 0.02, b.z, R * 0.82, 0.06, 0x3a3a3a, { seg: 16, mat: 'metal' });
}

/** A green newsstand: magazines racked on its sides, a little roof. */
function kiosk(k: Kit, b: Box, seed: number) {
  const r = rng(seed), G = 0x2e5a3e;
  k.box(b.x, 0, b.z, b.w, b.h - 0.3, b.d, G, { mat: 'satin' });
  for (const [nx, nz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) {
      const u = (i - 1.5) * ((nx ? b.d : b.w) / 4.4);
      const x = b.x + nx * (b.w / 2 + 0.02) + (nz ? u : 0), z = b.z + nz * (b.d / 2 + 0.02) + (nx ? u : 0);
      k.box(x, 0.7 + row * 0.38, z, nz ? 0.3 : 0.02, 0.34, nx ? 0.3 : 0.02, [0xe84a3a, 0xf4f0e8, 0x2a6ac8, 0xf4c040, 0x1a1a1a][Math.floor(r() * 5)], { shadow: false });
    }
  }
  k.box(b.x, b.h - 0.3, b.z, b.w + 0.5, 0.1, b.d + 0.5, shade(G, 0.85), { mat: 'satin' });
  k.box(b.x, b.h - 0.2, b.z, b.w + 0.2, 0.2, b.d + 0.2, shade(G, 0.95), { mat: 'satin' });
  k.box(b.x, b.h - 0.62, b.z + b.d / 2 + 0.03, b.w * 0.8, 0.18, 0.02, 0xf4f0e8, { mat: 'glow', emissive: 0xfff4dc, shadow: false });
}

/** Wine crates off a barge, stacked, a few bottle necks showing. */
function crates(k: Kit, b: Box, seed: number) {
  const r = rng(seed), layers = 3, lh = b.h / layers;
  for (let y = 0; y < layers; y++) {
    const nx = Math.max(1, Math.round(b.w / 0.6)), nz = Math.max(1, Math.round(b.d / 0.6));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const w = b.w / nx, d = b.d / nz, x = b.x - b.w / 2 + (i + 0.5) * w, z = b.z - b.d / 2 + (j + 0.5) * d;
      k.box(x, y * lh, z, w - 0.03, lh - 0.02, d - 0.03, shade(0xa47a4a, 0.85 + r() * 0.25), { mat: 'rough', ry: (r() - 0.5) * 0.05 });
      k.box(x, y * lh + lh * 0.55, z, w + 0.005 - 0.03, 0.05, d + 0.005 - 0.03, 0x5a3a20, { mat: 'rough', shadow: false });
      if (y === layers - 1) for (let n = 0; n < 4; n++) k.cyl(x + (n % 2 - 0.5) * w * 0.45, b.h - 0.04, z + (Math.floor(n / 2) - 0.5) * d * 0.45, 0.04, 0.12, 0x1e3a22, { seg: 6, mat: 'glossy', shadow: false });
    }
  }
}

/**
 * A row of palazzi along a far side, from (x0, z0) to (x1, z1), fronts facing `face` (the arena).
 * Each house: plaster in its own colour, stone string courses, pointed windows with green
 * shutters, flower boxes, a balcony, a tiled roof and the funnel chimneys Venice is known for.
 */
function palazzi(k: Kit, x0: number, z0: number, x1: number, z1: number, seed: number, skip?: (u: number) => boolean) {
  const r = rng(seed);
  const len = Math.hypot(x1 - x0, z1 - z0), ry = -Math.atan2(z1 - z0, x1 - x0);
  k.at(x0, 0, z0, ry, () => {
    let u = 0;
    while (u < len - 2) {
      const w = Math.min(len - u, 5 + Math.floor(r() * 4)), x = u + w / 2;
      u += w;
      if (skip?.(x)) continue;
      const floors = 3 + Math.floor(r() * 2), fh = 2.9, H = floors * fh + 0.6, D = 8;
      const col = PLASTERS[Math.floor(r() * PLASTERS.length)];
      const zf = D / 2; // the front is at +z in this frame (toward the arena)
      k.box(x, WATER_Y, 0, w - 0.04, H - WATER_Y, D, col, { mat: 'rough' });
      k.box(x, WATER_Y, zf + 0.02, w, 0.9, 0.06, shade(BRICK, 0.8), { mat: 'rough', shadow: false }); // tide-stained base
      k.box(x, WATER_Y, zf + 0.03, w, 0.35, 0.07, 0x3e5a40, { mat: 'rough', shadow: false });
      for (let f = 1; f < floors; f++) k.box(x, f * fh + 0.2, zf + 0.04, w, 0.14, 0.12, ISTRIA, { mat: 'rough', shadow: false });
      const nwin = Math.max(2, Math.round(w / 1.6)), gothic = r() < 0.5, shutters = r() < 0.6;
      for (let f = 0; f < floors; f++) {
        const wy = f * fh + 1.0, wh = f === 0 ? 1.5 : 1.7;
        const balcony = f === 1 && r() < 0.6;
        for (let i = 0; i < nwin; i++) {
          const wx = x - w / 2 + (i + 0.5) * (w / nwin);
          if (f === 0 && i === Math.floor(nwin / 2)) { k.box(wx, 0, zf + 0.03, 1.1, 2.2, 0.05, 0x3a2418, { shadow: false }); continue; } // the door
          k.box(wx, wy, zf + 0.03, 0.62, wh, 0.05, 0x2a2420, { shadow: false });
          k.box(wx, wy - 0.06, zf + 0.05, 0.76, 0.08, 0.1, ISTRIA, { shadow: false });
          if (gothic) k.part(new THREE.ConeGeometry(0.42, 0.42, 4, 1, false, Math.PI / 4), ISTRIA, wx, wy + wh + 0.16, zf + 0.04, { shadow: false, rx: 0 });
          else k.box(wx, wy + wh, zf + 0.04, 0.76, 0.1, 0.08, ISTRIA, { shadow: false });
          if (shutters && f > 0) for (const s of [-1, 1]) k.box(wx + s * 0.44, wy, zf + 0.06, 0.26, wh, 0.04, 0x3a6a4a, { shadow: false });
          if (f > 0 && !balcony && r() < 0.45) {
            k.box(wx, wy - 0.02, zf + 0.2, 0.7, 0.2, 0.26, 0x8a5a3a, { shadow: false });
            for (let n = 0; n < 4; n++) k.sphere(wx - 0.27 + n * 0.18, wy + 0.22, zf + 0.22, 0.09, [0xd82a3a, 0xf06a9a, 0xe84a2a, 0x5a9a40][Math.floor(r() * 4)], { seg: 6, shadow: false });
          }
        }
        if (balcony) {
          k.box(x, wy - 0.12, zf + 0.45, w * 0.6, 0.1, 0.9, ISTRIA, { mat: 'rough' });
          for (let bx = -w * 0.3 + 0.1; bx <= w * 0.3; bx += 0.2) k.box(x + bx, wy - 0.02, zf + 0.86, 0.06, 0.8, 0.06, ISTRIA, { shadow: false });
          k.box(x, wy + 0.78, zf + 0.86, w * 0.6, 0.08, 0.1, ISTRIA, { shadow: false });
        }
      }
      // Roof: terracotta, hipped, with a funnel chimney or two.
      k.box(x, H, 0, w + 0.3, 0.16, D + 0.3, shade(ISTRIA, 0.85), { mat: 'rough' });
      k.part(new THREE.ConeGeometry(Math.hypot(w, D) / 2, 1.6, 4, 1, false, Math.PI / 4), 0xb4583a, x, H + 0.96, 0, { mat: 'rough' });
      for (let c = 0; c < (r() < 0.5 ? 2 : 1); c++) {
        const cx = x + (r() - 0.5) * (w - 1.6), cz = (r() - 0.5) * (D - 3);
        k.box(cx, H, cz, 0.4, 1.8, 0.4, shade(col, 0.9), { mat: 'rough' });
        k.cone(cx, H + 1.8, cz, 0.42, 0.6, shade(BRICK, 1.1), { seg: 10, mat: 'rough', rx: Math.PI });
        k.cyl(cx, H + 2.4, cz, 0.42, 0.12, shade(BRICK, 0.9), { seg: 10, mat: 'rough' });
      }
    }
  });
}

export const venice: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const canal = (arena.holes ?? []).filter((h) => h.kind === 'canal');
  const cz = canal.length ? canal[0].d / 2 : 3; // the canal's half width
  // Bridges: the gaps between canal pieces.
  const bridges: { x0: number; x1: number }[] = [];
  const sorted = [...canal].sort((a, b) => a.x - b.x);
  for (let i = 0; i + 1 < sorted.length; i++) bridges.push({ x0: sorted[i].x + sorted[i].w / 2, x1: sorted[i + 1].x - sorted[i + 1].w / 2 });
  const inCanal = (x: number, z: number) => Math.abs(z) < cz && !bridges.some((b) => x > b.x0 && x < b.x1);

  // The paving: big grey trachyte slabs in rows, white Istrian stone along the water and in lines
  // across the campi, worn paler where feet go.
  const tex = canvasTex(2048, Math.round(2048 * (D / W)), (g, w, h) => {
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    speckle(g, w, h, 0x7e7b74, [{ color: 0x6a6862, n: 9000, size: [1, 2], alpha: 0.5 }, { color: 0x9a968c, n: 6000, size: [1, 2], alpha: 0.5 }], 11);
    const r = rng(5), sw = 0.9, sd = 0.6;
    for (let z = -hz; z < hz; z += sd) {
      const off = (Math.round((z + hz) / sd) % 2) * sw * 0.5;
      for (let x = -hx - off; x < hx; x += sw) {
        g.fillStyle = css(shade(TRACHYTE, 0.86 + r() * 0.22)); g.fillRect(px(x) + 1.5, pz(z) + 1.5, (sw / W) * w - 3, (sd / D) * h - 3);
      }
    }
    // Istrian stone lines across the campi (the old guide lines), and the white kerb on the water.
    g.fillStyle = css(ISTRIA);
    for (const s of [-1, 1]) {
      for (let x = -hx + 4; x < hx; x += 8) g.fillRect(px(x) - 3, pz(s > 0 ? cz : -hz), 6, pz(s > 0 ? hz : -cz) - pz(s > 0 ? cz : -hz));
      g.fillRect(0, pz(s * (cz + 0.25)) - (0.25 / D) * h, w, (0.5 / D) * h);
    }
    // Pale wear in the middle of each bank and across the bridges.
    for (const s of [-1, 1]) {
      const gr = g.createLinearGradient(0, pz(s * (cz + 1)), 0, pz(s * (hz - 1)));
      gr.addColorStop(0, 'rgba(230,220,200,0.18)'); gr.addColorStop(0.5, 'rgba(230,220,200,0.05)'); gr.addColorStop(1, 'rgba(230,220,200,0.12)');
      g.fillStyle = gr; g.fillRect(0, pz(Math.min(s * cz, s * hz)), w, Math.abs(pz(hz) - pz(cz)));
    }
    // A low warm glow on the stone from the sun.
    const sun = g.createLinearGradient(0, 0, w, h);
    sun.addColorStop(0, 'rgba(255,190,120,0.16)'); sun.addColorStop(1, 'rgba(255,190,120,0)');
    g.fillStyle = sun; g.fillRect(0, 0, w, h);
  });
  // The banks only (the canal is cut out: the water shows there, below).
  for (const s of [-1, 1]) {
    const z0 = s > 0 ? cz : -hz, z1 = s > 0 ? hz : -cz;
    const geo = new THREE.PlaneGeometry(W, z1 - z0);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - ((z0 + (1 - uv.getY(i)) * (z1 - z0)) + hz) / D);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 }));
    m.rotation.x = -Math.PI / 2; m.position.set(0, 0, (z0 + z1) / 2); m.receiveShadow = true;
    group.add(m);
  }

  // Water: the canal, out past both ends, and the lagoon all round the island.
  const waterTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = css(WATER); g.fillRect(0, 0, w, h);
    const r = rng(3);
    for (let i = 0; i < 260; i++) {
      const x = r() * w, y = r() * h, l = 6 + r() * 22;
      g.strokeStyle = r() < 0.6 ? 'rgba(150,210,200,0.35)' : 'rgba(20,60,60,0.35)'; g.lineWidth = 1 + r() * 1.5;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 2, x + l, y); g.stroke();
    }
  }, [1, 1]);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: waterTex, roughness: 0.12, metalness: 0.25 });
  waterTex.repeat.set(60, 60);
  const lagoon = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), waterMat);
  lagoon.rotation.x = -Math.PI / 2; lagoon.position.y = WATER_Y; lagoon.receiveShadow = true;
  group.add(lagoon);
  // Sun glitter on the water.
  const glints: THREE.Sprite[] = [];
  {
    const r = rng(21);
    for (let i = 0; i < (low ? 14 : 30); i++) {
      const x = (r() * 2 - 1) * (hx + 6), z = (r() * 2 - 1) * (cz - 0.5);
      if (!inCanal(x, z) && Math.abs(x) < hx) continue;
      const s = glowSprite(x, WATER_Y + 0.03, z, 0.5 + r() * 0.5, 0xfff0c8, 0.0);
      s.userData.ph = r() * 6; glints.push(s); group.add(s);
    }
  }

  // The island's edges: the canal walls (brick, a green tide line), and a quay all round.
  const wall = (x: number, z: number, w: number, d: number) => {
    kit.box(x, WATER_Y - 0.4, z, w, -WATER_Y + 0.4 - 0.02, d, BRICK, { mat: 'rough', shadow: false });
    kit.box(x, WATER_Y - 0.02, z, w + 0.02, 0.28, d + 0.02, 0x3e5a3a, { mat: 'rough', shadow: false });
  };
  for (const c of canal) for (const s of [-1, 1]) {
    const ext = c.x - c.w / 2 <= -hx + 0.01 || c.x + c.w / 2 >= hx - 0.01 ? 30 : 0; // the walls run on past the map edge
    const x0 = c.x - c.w / 2 - (c.x < 0 ? ext : 0), x1 = c.x + c.w / 2 + (c.x > 0 ? ext : 0);
    wall((x0 + x1) / 2, s * (cz + 0.1), x1 - x0, 0.2);
    // The white kerb along the top.
    kit.box((x0 + x1) / 2, -0.08, s * (cz + 0.2), x1 - x0, 0.1, 0.42, ISTRIA, { mat: 'rough', shadow: false });
  }
  // The near edges: a quay dropping to the lagoon, with iron bollards.
  wall(0, hz + 0.1, W + 0.4, 0.2);
  kit.box(0, -0.08, hz - 0.1, W, 0.1, 0.42, ISTRIA, { mat: 'rough', shadow: false });
  for (const s of [-1, 1]) {
    for (const zz of [[cz, hz], [-hz, -cz]]) {
      wall(s * (hx + 0.1), (zz[0] + zz[1]) / 2, 0.2, zz[1] - zz[0]);
      kit.box(s * (hx - 0.1), -0.08, (zz[0] + zz[1]) / 2, 0.42, 0.1, zz[1] - zz[0], ISTRIA, { mat: 'rough', shadow: false });
    }
  }
  for (let x = -hx + 2; x < hx; x += 4) kit.cyl(x, 0, hz - 0.15, 0.1, 0.5, 0x2a2a2a, { seg: 8, mat: 'metal' });
  for (let z = cz + 2; z < hz; z += 4) kit.cyl(hx - 0.15, 0, z, 0.1, 0.5, 0x2a2a2a, { seg: 8, mat: 'metal' });
  for (let z = -cz - 2; z > -hz; z -= 4) kit.cyl(hx - 0.15, 0, z, 0.1, 0.5, 0x2a2a2a, { seg: 8, mat: 'metal' });

  // The bridges: a stone deck with a gentle hump, an arch below, white balustrades along both sides.
  for (const b of bridges) {
    const bx = (b.x0 + b.x1) / 2, bw = b.x1 - b.x0, len = cz * 2 + 0.6, steps = 12;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps, z = -len / 2 + t * len, y = Math.sin(t * Math.PI) * 0.12;
      kit.box(bx, y - 0.14, z, bw, 0.14, len / steps + 0.01, shade(ISTRIA, i % 2 ? 0.9 : 0.96), { mat: 'rough' });
    }
    // The arch, seen from the canal: a curved soffit and brick spandrels.
    for (let i = 0; i < 10; i++) {
      const t = (i + 0.5) / 10, z = -cz + t * cz * 2, y = -0.3 - (1 - Math.sin(t * Math.PI)) * 0.6;
      kit.box(bx, y, z, bw - 0.1, -0.12 - y, cz * 0.2 + 0.02, BRICK, { mat: 'rough', shadow: false });
    }
    for (const sx of [-1, 1]) {
      kit.box(bx + sx * (bw / 2 - 0.05), WATER_Y, 0, 0.12, -WATER_Y - 0.1, cz * 2, shade(BRICK, 0.9), { mat: 'rough', shadow: false });
      // The balustrade: rail on top, round balusters, end posts.
      const rx = bx + sx * (bw / 2 - 0.1);
      for (let z = -len / 2 + 0.25; z <= len / 2 - 0.2; z += 0.28) {
        const y = Math.sin(((z + len / 2) / len) * Math.PI) * 0.12;
        kit.cyl(rx, y, z, 0.06, 0.68, ISTRIA, { seg: 6, r2: 0.045, mat: 'rough' });
      }
      for (let i = 0; i < 8; i++) {
        const t0 = i / 8, t1 = (i + 1) / 8, z = -len / 2 + ((t0 + t1) / 2) * len, y = Math.sin(((t0 + t1) / 2) * Math.PI) * 0.12 + 0.66;
        kit.box(rx, y, z, 0.2, 0.1, len / 8 + 0.02, ISTRIA, { mat: 'rough', rx: -Math.cos(((t0 + t1) / 2) * Math.PI) * 0.03 });
      }
      for (const sz of [-1, 1]) kit.box(rx, 0, sz * (len / 2 - 0.12), 0.26, 0.88, 0.26, ISTRIA, { mat: 'rough' });
    }
  }

  // Cover.
  const seen = new Set<string>();
  const uniq = (bs: Box[]) => bs.filter((b) => { const key = `${b.kind}:${b.x}:${b.z}`; if (seen.has(key)) return false; seen.add(key); return true; });
  uniq(ctx.boxes('planter')).forEach((b, i) => planter(kit, b, 30 + i));
  uniq(ctx.boxes('palina')).forEach((b, i) => palina(kit, b, [0xc8202a, 0x1a3a8a][Math.floor(i / 2) % 2]));
  uniq(ctx.boxes('well')).forEach((b) => well(kit, b));
  uniq(ctx.boxes('crates')).forEach((b, i) => crates(kit, b, 60 + i));
  for (const b of uniq(ctx.boxes('column'))) {
    const c = ctx.sub();
    column(c.kit, b);
    c.kit.flush();
    ctx.occluder(c.obj, b, 4.6);
  }
  uniq(ctx.boxes('stall')).forEach((b, i) => {
    const c = ctx.sub();
    stall(c.kit, b, 80 + i);
    c.kit.flush();
    ctx.occluder(c.obj, { x: b.x, z: b.z, w: b.w + 0.3, d: b.d + 0.7 }, b.h);
  });
  uniq(ctx.boxes('kiosk')).forEach((b, i) => {
    const c = ctx.sub();
    kiosk(c.kit, b, 90 + i);
    c.kit.flush();
    ctx.occluder(c.obj, b, b.h);
  });

  // Gondolas moored at the poles and along the lagoon quay, bobbing; one rowing out on the lagoon.
  const boats: { obj: THREE.Group; ph: number; y: number; roll: number; drift?: { x0: number; x1: number; z: number; sp: number } }[] = [];
  const addGondola = (x: number, z: number, ry: number, oarsman: boolean, drift?: { x0: number; x1: number; z: number; sp: number }) => {
    const g = new THREE.Group();
    const k = new Kit(g);
    gondola(k, oarsman);
    k.flush();
    g.position.set(x, 0, z); g.rotation.y = ry;
    group.add(g);
    boats.push({ obj: g, ph: x * 0.7 + z, y: 0, roll: 0, drift });
  };
  for (const s of [-1, 1]) {
    const poles = uniq(ctx.boxes('palina').map((b) => ({ ...b, kind: 'mooring' }))).filter((b) => Math.sign(b.z) === s && Math.abs(b.x) > bridges[bridges.length - 1].x1);
    if (poles.length) {
      const x = Math.sign(poles[0].x) * (bridges[bridges.length - 1].x1 + 4.1); // runs on past the map edge
      addGondola(x, s * (cz - 1.4), s > 0 ? 0 : Math.PI, false);
    }
  }
  addGondola(-hx * 0.45, hz + 1.6, 0, false);
  addGondola(hx * 0.2, hz + 1.6, Math.PI, false);
  addGondola(0, hz + 6, 0, true, { x0: -hx - 8, x1: hx + 8, z: hz + 6, sp: 1.1 });

  // Far sides: palazzi along the back (stopping at the canal, which runs on between them) and down
  // the far end, standing in the water; a brick campanile over the far corner.
  {
    palazzi(kit, -hx - 40, -hz - 5.5, hx + 40, -hz - 5.5, 7);
    for (const s of [-1, 1]) {
      // Down the far (-x) end, on both banks either side of the canal, fronts facing the canal.
      palazzi(kit, -hx - 5.5, s > 0 ? hz + 4 : -cz - 1.5, -hx - 5.5, s > 0 ? cz + 1.5 : -hz - 1.5, 13 + s * 4);
    }
    // A fondamenta in front of the back row (the camera sees its edge past the arena).
    kit.box(0, WATER_Y, -hz - 1.25, W + 80, -WATER_Y, 2.5, shade(TRACHYTE, 1.05), { mat: 'rough', shadow: false });
    const px = -hx - 9, pz = -hz - 12;
    kit.box(px, WATER_Y, pz, 6, 1.0 - WATER_Y, 6, ISTRIA, { mat: 'rough' });
    kit.box(px, 1, pz, 5, 22, 5, BRICK, { mat: 'rough' });
    for (const [nx, nz] of [[1, 0], [0, 1]]) for (let i = 0; i < 3; i++) kit.box(px + nx * 2.52 + (nz ? (i - 1) * 1.4 : 0), 3, pz + nz * 2.52 + (nx ? (i - 1) * 1.4 : 0), nx ? 0.04 : 0.5, 17, nz ? 0.04 : 0.5, shade(BRICK, 0.85), { mat: 'rough' });
    kit.box(px, 23, pz, 5.6, 0.4, 5.6, ISTRIA, { mat: 'rough' });
    kit.box(px, 23.4, pz, 5.2, 3.6, 5.2, ISTRIA, { mat: 'rough' }); // the belfry
    for (const [nx, nz] of [[1, 0], [0, 1]]) for (let i = 0; i < 4; i++) kit.box(px + nx * 2.62 + (nz ? (i - 1.5) * 1.15 : 0), 24, pz + nz * 2.62 + (nx ? (i - 1.5) * 1.15 : 0), nx ? 0.04 : 0.6, 2.4, nz ? 0.04 : 0.6, 0x2a2420, { shadow: false });
    kit.box(px, 27, pz, 5.6, 0.4, 5.6, ISTRIA, { mat: 'rough' });
    kit.box(px, 27.4, pz, 4.4, 3.4, 4.4, shade(BRICK, 1.05), { mat: 'rough' });
    kit.cone(px, 30.8, pz, 3.3, 8, 0x5a9a7a, { seg: 4, ry: Math.PI / 4, mat: 'satin' }); // green copper spire
    kit.sphere(px, 39, pz, 0.4, 0xe8c040, { seg: 10, mat: 'metal' });
    // Laundry strung across the side canal between the far end's two rows.
    const r = rng(19);
    for (const lx of [-hx - 2.5, -hx - 3.6]) {
      const y = 6.2 + (lx + hx) * 0.2;
      kit.box(lx, y, 0, 0.02, 0.02, cz * 2 + 3, 0x2a2a2a, { shadow: false });
      for (let z = -cz - 1; z < cz + 1; z += 0.55) if (r() < 0.7) kit.box(lx, y - 0.45, z, 0.02, 0.45 + r() * 0.2, 0.36, [0xf4f0e8, 0xc8202a, 0x6a9ac8, 0xf4d040, 0xe8a0b0][Math.floor(r() * 5)], { shadow: false });
    }
  }

  // Pigeons in the campi: they peck about, and burst up and circle off when someone comes close.
  const FLOCK_R = 2.6;
  const flocks: { x: number; z: number; birds: THREE.Group[]; up: number; t: number; ph: number[] }[] = [];
  {
    const r = rng(44);
    const spots = [{ x: 4.2, z: 10.6 }, { x: -12, z: 7.8 }, { x: 0.5, z: 6.4 }];
    const birdGeo = (() => {
      const g = new THREE.Group();
      const k = new Kit(g);
      k.sphere(0, 0.12, 0, 0.09, 0x7a7e88, { seg: 6, sy: 0.8, shadow: false });
      k.sphere(0.09, 0.2, 0, 0.05, 0x5a6070, { seg: 6, shadow: false });
      k.box(-0.11, 0.1, 0, 0.1, 0.03, 0.06, 0x5a5e68, { shadow: false });
      k.box(0, 0.15, 0, 0.08, 0.02, 0.28, 0x8a8e98, { shadow: false }); // wings
      k.flush();
      return g;
    })();
    for (const sp of spots) for (const s of [1, -1]) {
      const x = sp.x * s * (W / 40), z = sp.z * s * (D / 26);
      const birds: THREE.Group[] = [], ph: number[] = [];
      for (let i = 0; i < (low ? 5 : 9); i++) {
        const b = birdGeo.clone();
        b.position.set(x + (r() - 0.5) * 2, 0, z + (r() - 0.5) * 1.6);
        b.rotation.y = r() * Math.PI * 2;
        b.userData.home = b.position.clone();
        group.add(b); birds.push(b); ph.push(r() * 6);
      }
      flocks.push({ x, z, birds, up: 0, t: 0, ph });
    }
  }

  let taxi: { obj: THREE.Object3D; hull: THREE.Group; wake: THREE.Mesh; m: MoverDef } | null = null;

  return {
    // Golden hour: a low warm sun from across the far palazzi, long soft shadows, a peach sky.
    look: { bg: 0xf2b88c, fog: [0xeab090, 80, 220], hemi: [0xffe4c8, 0x4a5a64, 1.25], sun: [0xffc48a, 2.5], sunPos: [-22, 18, -16], exposure: 1.02 },
    mover: (m) => {
      if (m.kind !== 'taxi') return new THREE.Group();
      // The water taxi: a varnished mahogany runabout with a cream cabin. Its hull sits low on the
      // water; the cabin (the cover box, m.len x m.wid) stands up to m.h.
      const outer = new THREE.Group();
      const hull = new THREE.Group();
      outer.add(hull);
      const k = new Kit(hull);
      const L = m.len * 1.62, B = m.wid * 1.15, base = WATER_Y - 0.15;
      k.part(hullGeo(L, B, 0.62, 0.25), MAHOGANY, 0, base, 0, { mat: 'glossy' });
      k.part(hullGeo(L + 0.04, B + 0.04, 0.05, 0.25), ISTRIA, 0, base + 0.6, 0, { mat: 'satin', shadow: false }); // the white gunwale
      for (let i = 0; i < 6; i++) k.part(hullGeo(L - 0.3 - i * 0.02, B - 0.2, 0.012, 0.25), shade(MAHOGANY, 0.8), 0, base + 0.1 + i * 0.085, 0, { shadow: false }); // varnished planks
      k.box(-L / 2 + 0.18, base, 0, 0.2, 0.5, B * 0.7, 0x1a1a1a);
      // The cabin: varnished base, cream sides, a row of windows, a white roof with a little mast.
      const cx = -L * 0.06, top = m.h;
      k.box(cx, base + 0.6, 0, m.len, top - base - 0.6 - 0.12, m.wid, 0xe8dcc0, { mat: 'satin' });
      k.box(cx, base + 0.6, 0, m.len + 0.02, 0.5, m.wid + 0.02, MAHOGANY, { mat: 'glossy' });
      for (const sz of [-1, 1]) for (let i = 0; i < 4; i++) k.box(cx - m.len / 2 + 0.45 + i * ((m.len - 0.9) / 3), top - 0.85, sz * (m.wid / 2 + 0.01), 0.55, 0.42, 0.02, 0x2a3a48, { mat: 'glossy', shadow: false });
      k.box(cx + m.len / 2 + 0.01, top - 0.85, 0, 0.02, 0.42, m.wid * 0.8, 0x2a3a48, { mat: 'glossy', shadow: false });
      k.box(cx, top - 0.12, 0, m.len + 0.12, 0.12, m.wid + 0.12, 0xf4f0e8, { mat: 'satin' });
      k.cyl(cx + m.len / 2 - 0.2, top, 0, 0.03, 0.6, 0xd8d8d8, { seg: 6, mat: 'metal' });
      k.box(cx + m.len / 2 - 0.2, top + 0.5, 0.08, 0.02, 0.18, 0.26, 0x2a8a3a, { shadow: false }); // a little Italian flag
      k.box(cx + m.len / 2 - 0.2, top + 0.5, 0.34, 0.02, 0.18, 0.26, 0xf4f0e8, { shadow: false });
      k.box(cx + m.len / 2 - 0.2, top + 0.5, 0.6, 0.02, 0.18, 0.26, 0xc8202a, { shadow: false });
      k.box(L / 2 - 0.6, base + 0.64, 0, 0.5, 0.06, 0.3, 0xd8d8d8, { mat: 'metal' }); // bow cleat
      k.flush();
      // The wake: a pale V of foam behind the stern while it moves.
      const foam = canvasTex(128, 64, (g, w, h) => {
        const gr = g.createLinearGradient(w, 0, 0, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.beginPath(); g.moveTo(w, h * 0.35); g.lineTo(0, 0); g.lineTo(0, h); g.lineTo(w, h * 0.65); g.fill();
      });
      const wake = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.6), new THREE.MeshBasicMaterial({ map: foam, transparent: true, depthWrite: false, opacity: 0 }));
      wake.rotation.x = -Math.PI / 2; wake.position.set(-L / 2 - 2.4, WATER_Y + 0.03, 0);
      hull.add(wake);
      taxi = { obj: outer, hull, wake, m };
      return outer;
    },
    update: (f) => {
      waterTex.offset.set((f.time * 0.006) % 1, (f.time * 0.004) % 1);
      for (const s of glints) (s.material as THREE.SpriteMaterial).opacity = Math.max(0, Math.sin(f.time * 2.2 + s.userData.ph) * 0.8 - 0.2);
      for (const b of boats) {
        if (b.drift) {
          const span = b.drift.x1 - b.drift.x0, u = ((f.time * b.drift.sp) % (2 * span)), fw = u < span;
          b.obj.position.x = fw ? b.drift.x0 + u : b.drift.x1 - (u - span);
          b.obj.rotation.y = fw ? 0 : Math.PI;
        }
        b.obj.position.y = Math.sin(f.time * 1.3 + b.ph) * 0.04;
        b.obj.rotation.z = Math.sin(f.time * 1.1 + b.ph) * 0.025;
      }
      // The taxi turns round at each landing (the sim's box stays put while it waits) and leaves a wake.
      const tm = f.movers?.find((m) => m.kind === 'taxi') ?? taxi?.m;
      if (taxi && tm?.keys && tm.keys.length >= 4) {
        const ks = tm.keys, ph = moverPhase(tm, f.tick), w1 = ks[1].t, c1 = ks[2].t, w2 = ks[3].t, P = tm.period;
        const turn = (u: number) => { const k = Math.min(1, Math.max(0, (u - 0.2) / 0.6)); return k * k * (3 - 2 * k); };
        let heading: number, moving = 0;
        if (ph < w1) heading = Math.PI + Math.PI * turn(ph / w1); // at the first landing: from facing back to facing out
        else if (ph < c1) { heading = 0; moving = Math.min(1, (ph - w1) / 40, (c1 - ph) / 40); }
        else if (ph < w2) heading = Math.PI * turn((ph - c1) / (w2 - c1));
        else { heading = Math.PI; moving = Math.min(1, (ph - w2) / 40, (P - ph) / 40); }
        taxi.obj.rotation.y = heading;
        taxi.hull.position.y = Math.sin(f.time * 1.6) * 0.035;
        taxi.hull.rotation.z = Math.sin(f.time * 1.2) * 0.02 + moving * 0.03;
        (taxi.wake.material as THREE.MeshBasicMaterial).opacity = moving * 0.7;
      }
      // Pigeons.
      for (const fl of flocks) {
        const near = f.players.some((p) => p.alive && Math.hypot(p.x - fl.x, p.z - fl.z) < FLOCK_R);
        if (near && fl.up === 0) { fl.up = 1; fl.t = 0; }
        if (fl.up) fl.t += f.dt;
        if (fl.up && fl.t > 7 && !near) { fl.up = 0; fl.t = 0; }
        fl.birds.forEach((b, i) => {
          const home = b.userData.home as THREE.Vector3;
          if (!fl.up) {
            // Back home (landing), pecking.
            b.position.lerp(home, Math.min(1, f.dt * 3));
            b.position.y = Math.max(0, b.position.y - f.dt * 3);
            b.rotation.x = Math.sin(f.time * 6 + fl.ph[i]) > 0.6 ? 0.5 : 0;
          } else {
            const t = fl.t, a = fl.ph[i] + t * 1.6, rad = 2 + t * 1.2;
            const tx = fl.x + Math.cos(a) * rad, tz = fl.z + Math.sin(a) * rad * 0.7, ty = Math.min(9, 0.6 + t * 2.2 + Math.sin(t * 8 + i) * 0.2);
            b.position.lerp(new THREE.Vector3(tx, ty, tz), Math.min(1, f.dt * 4));
            b.rotation.y = -a - Math.PI / 2;
            b.rotation.x = 0;
            b.rotation.z = Math.sin(f.time * 30 + i) * 0.5; // flapping
          }
        });
      }
    },
  };
};

