import * as THREE from 'three';
import { moverAt } from '../../sim/arena';
import type { Box, MoverDef } from '../../sim/types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VENICE, VENICE_BRIDGES, VENICE_PIERS, VENICE_WATER } from '../../sim/maps';
import { canvasTex, css, glowSprite, Kit, rng, speckle } from './kit';
import { shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Venice (sim/maps.ts VENICE) on a bright summer day (yusef 2026-12-04 v2: "too plain, bluer
 * water, a brighter day, at least 2 streets of water"). The Grand Canal crosses a narrower rio in
 * the middle, both a clear Venetian blue, sunk between brick walls with white Istrian kerbs; four
 * stone bridges with white balustrades and flower pots. Grey trachyte paving laid out in Istrian
 * squares, a different landmark in each campo: the winged lion, a Carnival mask stall, the well, a
 * gelato cart, a fruit stall, a newsstand. Palazzi in terracotta, ochre and rose line the far sides,
 * washing strung over the water between them, a brick campanile over the far corner. Gondolas bob at
 * the striped poles and quays; pigeons burst up when someone runs through. The water taxi (a mover)
 * cruises the Grand Canal through the crossing and turns round at each landing.
 */

const ISTRIA = 0xf2ede2, TRACHYTE = 0x8a877f, BRICK = 0xa8523a, WATER = 0x2a8cc0;
const PLASTERS = [0xe8925a, 0xf0c070, 0xe4908a, 0xf2dcbc, 0xd8664a, 0xf2b08a, 0xe8c898, 0xc84a3a, 0xf0d8a0];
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
function gondola(k: Kit, oarsman: boolean, cushion = 0x8a1c26) {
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
  k.box(-0.3, y0 + 0.38, 0, 1.0, 0.2, 0.82, cushion, { mat: 'satin' }); // the seat cushion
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
  k.cyl(b.x, b.h - 0.02, b.z, R * 0.82, 0.06, 0x6a7a6a, { seg: 16, mat: 'metal' }); // the bronze lid, gone green
  k.box(b.x, b.h + 0.04, b.z, R * 1.3, 0.05, 0.08, 0x4a5a4a, { mat: 'metal' });
  k.box(b.x, b.h + 0.04, b.z, 0.08, 0.05, R * 1.3, 0x4a5a4a, { mat: 'metal' });
}

/** A Carnival mask stall: a cart below, a tall board hung with masks in white, gold, red and black, a striped awning. */
function maskStall(k: Kit, b: Box, seed: number) {
  const r = rng(seed), along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    k.box(0, 0, 0, L, 1.0, T, 0x5a2a3a, { mat: 'satin' });
    k.box(0, 1.0, 0, L + 0.06, 0.06, T + 0.06, 0xc8a040, { mat: 'metal' });
    // The mask board: both faces hung with masks (it's the cover above the cart).
    k.box(0, 1.06, 0, L - 0.1, b.h - 1.36, 0.14, 0x2a1a22, { mat: 'satin' });
    const faces = [0xf4f0e8, 0xe8c040, 0xc8202a, 0x1a1a1a, 0xf4f0e8, 0x2a5ac8];
    for (const sz of [-1, 1]) for (let row = 0; row < 2; row++) for (let i = 0; i < 5; i++) {
      const x = -L / 2 + 0.35 + i * ((L - 0.7) / 4), y = 1.35 + row * 0.42, z = sz * 0.09;
      const c = faces[Math.floor(r() * faces.length)];
      k.sphere(x, y, z, 0.15, c, { seg: 8, sy: 1.2, mat: 'glossy', shadow: false });
      k.box(x, y + 0.03, z + sz * 0.12, 0.2, 0.05, 0.02, 0x1a1a1a, { shadow: false }); // eye slot
      if (r() < 0.5) k.cone(x + 0.1, y + 0.16, z, 0.04, 0.3, [0xe8c040, 0xc8202a, 0x2a5ac8][Math.floor(r() * 3)], { seg: 5, rz: -0.5, shadow: false }); // a feather
    }
    // Masks on sticks laid out on the counter.
    for (let i = 0; i < 6; i++) k.sphere(-L / 2 + 0.3 + i * ((L - 0.6) / 5), 1.08, T / 2 - 0.2, 0.11, faces[i], { seg: 7, sy: 0.5, mat: 'glossy', shadow: false });
    for (const sx of [-1, 1]) k.box(sx * (L / 2 - 0.05), 1.0, 0, 0.08, b.h - 1.0, 0.08, 0xc8a040, { mat: 'metal' });
    const stripes = 9;
    for (let i = 0; i < stripes; i++) k.box(-L / 2 - 0.15 + (i + 0.5) * ((L + 0.3) / stripes), b.h - 0.02, 0, (L + 0.3) / stripes + 0.005, 0.06, T + 0.5, i % 2 ? 0xe8c040 : 0x5a1a3a, { mat: 'satin' });
  });
}

/** A gelato cart: a white and pastel cart with tubs of colour under a big striped parasol. */
function gelato(k: Kit, b: Box) {
  const along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    for (const sx of [-1, 1]) k.cyl(sx * (L / 2 - 0.3), 0.28, T / 2 - 0.02, 0.28, 0.08, 0x3a3a3a, { seg: 14, rx: Math.PI / 2 });
    k.box(0, 0.1, 0, L, 1.2, T, 0xf4f0e8, { mat: 'glossy' });
    k.box(0, 0.5, T / 2 + 0.005, L * 0.9, 0.3, 0.01, 0x8ad0e0, { shadow: false });
    k.box(0, 1.3, 0, L, 0.1, T, 0xc0c4c8, { mat: 'metal' });
    // A glass hood over the tubs, then the tubs: pistachio, strawberry, lemon, chocolate, blue, stracciatella.
    k.box(0, 1.4, 0, L - 0.1, 0.3, T - 0.1, 0x2a3a48, { mat: 'glossy' });
    const tubs = [0x9ac870, 0xf28aa8, 0xf6e27a, 0x6a3a22, 0x6ab8f0, 0xf4f0e0];
    for (let i = 0; i < 6; i++) k.sphere(-L / 2 + 0.3 + (i % 3) * ((L - 0.6) / 2), 1.62, (Math.floor(i / 3) - 0.5) * T * 0.45, 0.17, tubs[i], { seg: 8, sy: 0.6, mat: 'satin', shadow: false });
    // Cover reads to chest height; the parasol stands above.
    k.box(0, 1.4, 0, L, 0.4, 0.06, 0xf4f0e8, { mat: 'glossy' });
    k.cyl(0, 1.4, 0, 0.04, b.h + 0.6 - 1.4, 0xd8d8d8, { seg: 6, mat: 'metal' });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      k.part(new THREE.ConeGeometry(1.4, 0.45, 3, 1, true, a, Math.PI / 4), i % 2 ? 0xf4f0e8 : 0x3a9ad8, 0, b.h + 0.75, 0, { mat: 'satin', shadow: i % 2 === 0 });
    }
  });
}

/** A small stone footbridge over the outer canal, along local z (turned by ry). Decor only. */
function outerBridge(k: Kit, x: number, z: number, span: number, ry: number) {
  const bw = 2.2, len = span + 0.8;
  k.at(x, 0, z, ry, () => {
    for (let i = 0; i < 8; i++) { const t = (i + 0.5) / 8, zz = -len / 2 + t * len, y = Math.sin(t * Math.PI) * 0.3; k.box(0, y - 0.14, zz, bw, 0.14, len / 8 + 0.01, shade(ISTRIA, i % 2 ? 0.9 : 0.96), { mat: 'rough' }); }
    k.box(0, WATER_Y, 0, bw - 0.2, -WATER_Y - 0.15, span * 0.5, BRICK, { mat: 'rough', shadow: false });
    for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) { const t = (i + 0.5) / 6, zz = -len / 2 + t * len, y = Math.sin(t * Math.PI) * 0.3; k.box(sx * (bw / 2 - 0.08), y, zz, 0.14, 0.7, len / 6 + 0.01, ISTRIA, { mat: 'rough' }); }
  });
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
function palazzi(k: Kit, x0: number, z0: number, x1: number, z1: number, seed: number, skip?: (u: number) => boolean, o: { floors?: number; shops?: boolean; base?: number } = {}) {
  const r = rng(seed);
  const len = Math.hypot(x1 - x0, z1 - z0), ry = -Math.atan2(z1 - z0, x1 - x0);
  k.at(x0, 0, z0, ry, () => {
    let u = 0;
    while (u < len - 2) {
      const w = Math.min(len - u, 5 + Math.floor(r() * 4)), x = u + w / 2;
      u += w;
      if (skip?.(x)) continue;
      const floors = o.floors ?? 3 + Math.floor(r() * 2), fh = 2.9, H = floors * fh + 0.6, D = 8, y0 = o.base ?? WATER_Y;
      const col = PLASTERS[Math.floor(r() * PLASTERS.length)];
      const zf = D / 2; // the front is at +z in this frame (toward the arena)
      k.box(x, y0, 0, w - 0.04, H - y0, D, col, { mat: 'rough' });
      k.box(x, y0, zf + 0.02, w, 0.9 + WATER_Y - y0, 0.06, shade(BRICK, 0.8), { mat: 'rough', shadow: false }); // stained base
      if (y0 < 0) k.box(x, y0, zf + 0.03, w, 0.35, 0.07, 0x3e5a40, { mat: 'rough', shadow: false });
      if (o.shops) {
        // Shop fronts on the ground floor: big windows under striped awnings.
        const aw = [0xc8202a, 0x1a6a4a, 0x2a4a8a, 0x6a1a2a, 0xd88a20][Math.floor(r() * 5)];
        k.box(x, 0.2, zf + 0.03, w - 0.8, 2.2, 0.05, 0x3a3028, { shadow: false });
        for (let i = 0; i < Math.round(w / 1.4); i++) k.box(x - w / 2 + 0.7 + i * 1.4, 0.5, zf + 0.06, 1.0, 1.5, 0.02, 0xf0d8a8, { mat: 'glow', emissive: 0xc8a878, shadow: false });
        const stripes = Math.round(w / 0.5);
        for (let i = 0; i < stripes; i++) k.box(x - w / 2 + 0.25 + i * ((w - 0.5) / stripes) + (w - 0.5) / stripes / 2, 2.55, zf + 0.45, (w - 0.5) / stripes + 0.005, 0.05, 0.95, i % 2 ? 0xf4f0e8 : aw, { mat: 'satin', rx: 0.35 });
      }
      for (let f = 1; f < floors; f++) k.box(x, f * fh + 0.2, zf + 0.04, w, 0.14, 0.12, ISTRIA, { mat: 'rough', shadow: false });
      const nwin = Math.max(2, Math.round(w / 1.6)), gothic = r() < 0.5, shutters = r() < 0.6;
      for (let f = 0; f < floors; f++) {
        const wy = f * fh + 1.0, wh = f === 0 ? 1.5 : 1.7;
        const balcony = f === 1 && r() < 0.6;
        for (let i = 0; i < nwin; i++) {
          const wx = x - w / 2 + (i + 0.5) * (w / nwin);
          if (f === 0 && o.shops) continue;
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
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2, sc = W / VENICE.width;
  // The water whole (the sim's drops have the docks cut out of them; the docks are drawn on top).
  const sw0 = arena.width / VENICE.width;
  const water = VENICE_WATER.map((h) => ({ ...h, x: h.x * sw0, z: h.z * sw0, w: h.w * sw0, d: h.d * sw0 }));
  const cz = VENICE.canal * sc, rx = VENICE.rio * sc; // the Grand Canal's and the rio's half widths
  const bridges = VENICE_BRIDGES.map((b) => ({ ...b, x: b.x * sc, z: b.z * sc, w: b.w * sc, d: b.d * sc }));
  const wet = (x: number, z: number) => water.some((h) => Math.abs(x - h.x) < h.w / 2 && Math.abs(z - h.z) < h.d / 2);
  const inside = (x: number, z: number) => Math.abs(x) < hx && Math.abs(z) < hz;

  // The paving: big grey trachyte slabs in rows, white Istrian stone along the water and in lines
  // across the campi, worn paler where feet go.
  const tex = canvasTex(2048, Math.round(2048 * (D / W)), (g, w, h) => {
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    speckle(g, w, h, 0x958d80, [{ color: 0x7c766c, n: 9000, size: [1, 2], alpha: 0.5 }, { color: 0xa8a49a, n: 6000, size: [1, 2], alpha: 0.5 }], 11);
    const r = rng(5), sw = 0.9, sd = 0.6;
    for (let z = -hz; z < hz; z += sd) {
      const off = (Math.round((z + hz) / sd) % 2) * sw * 0.5;
      for (let x = -hx - off; x < hx; x += sw) {
        g.fillStyle = css(shade(r() < 0.12 ? 0xb8a890 : 0xa49d90, 0.88 + r() * 0.2)); g.fillRect(px(x) + 1.5, pz(z) + 1.5, (sw / W) * w - 3, (sd / D) * h - 3);
      }
    }
    // Istrian stone guide lines across each campo, in a big square pattern.
    g.fillStyle = css(ISTRIA);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x0 = sx > 0 ? rx : -hx, x1 = sx > 0 ? hx : -rx, z0 = sz > 0 ? cz : -hz, z1 = sz > 0 ? hz : -cz;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      g.fillRect(px(mx) - 3, pz(z0), 6, pz(z1) - pz(z0));
      g.fillRect(px(x0), pz(mz) - 3, px(x1) - px(x0), 6);
      g.strokeStyle = css(ISTRIA); g.lineWidth = 5;
      g.strokeRect(px(mx - 2.6), pz(mz - 2.2), px(mx + 2.6) - px(mx - 2.6), pz(mz + 2.2) - pz(mz - 2.2));
    }
    // The white kerb all along the water.
    for (const q of water) g.fillRect(px(q.x - q.w / 2 - 0.45), pz(q.z - q.d / 2 - 0.45), px(q.x + q.w / 2 + 0.45) - px(q.x - q.w / 2 - 0.45), pz(q.z + q.d / 2 + 0.45) - pz(q.z - q.d / 2 - 0.45));
  });
  // The floor: every piece of the map that isn't water (the bridges draw their own decks over theirs).
  {
    const uniq = (v: number[]) => [...new Set(v.map((n) => Math.round(n * 1000) / 1000))].sort((a, b) => a - b);
    const xs = uniq([-hx, hx, ...water.flatMap((q) => [q.x - q.w / 2, q.x + q.w / 2])].filter((v) => v >= -hx && v <= hx));
    const zs = uniq([-hz, hz, ...water.flatMap((q) => [q.z - q.d / 2, q.z + q.d / 2])].filter((v) => v >= -hz && v <= hz));
    const geos: THREE.BufferGeometry[] = [];
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
      const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
      if (wet((x0 + x1) / 2, (z0 + z1) / 2)) continue;
      const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
      geo.rotateX(-Math.PI / 2);
      geo.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute, uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) uv.setXY(k, (pos.getX(k) + hx) / W, 1 - (pos.getZ(k) + hz) / D);
      geos.push(geo);
    }
    const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    for (const g of geos) g.dispose();
    m.receiveShadow = true;
    group.add(m);
  }

  // Water: the canals, out past the map, and the lagoon all round the island. Bright Venetian blue.
  const waterTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = css(WATER); g.fillRect(0, 0, w, h);
    const r = rng(3);
    for (let i = 0; i < 300; i++) {
      const x = r() * w, y = r() * h, l = 6 + r() * 22;
      g.strokeStyle = r() < 0.6 ? 'rgba(190,240,255,0.45)' : 'rgba(10,70,120,0.35)'; g.lineWidth = 1 + r() * 1.5;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 2, x + l, y); g.stroke();
    }
  }, [1, 1]);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: waterTex, roughness: 0.08, metalness: 0.2 });
  waterTex.repeat.set(60, 60);
  const lagoon = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), waterMat);
  lagoon.rotation.x = -Math.PI / 2; lagoon.position.y = WATER_Y; lagoon.receiveShadow = true;
  group.add(lagoon);
  // Outside the map it's city, not open sea (yusef 2026-12-04: "a lot of water on the bottom... looks
  // like you're in an ocean"). A narrow canal runs round the near edges, both water streets run on out
  // between the houses, and everywhere else is paved fondamenta and low houses with shop fronts.
  const FAR = 120, STRIP = 3, QUAY = 2.5;
  const outWater = [
    { x0: -FAR, x1: FAR, z0: hz, z1: hz + STRIP }, { x0: hx, x1: hx + STRIP, z0: -FAR, z1: FAR },
    { x0: hx, x1: FAR, z0: -cz, z1: cz }, { x0: -FAR, x1: -hx, z0: -cz, z1: cz },
    { x0: -rx, x1: rx, z0: hz, z1: FAR }, { x0: -rx, x1: rx, z0: -FAR, z1: -hz },
    { x0: -hx - 1.5, x1: -hx, z0: -FAR, z1: FAR },
  ];
  const outWet = (x: number, z: number) => outWater.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1);
  const groundOut = (x: number, z: number) => Math.abs(x) <= FAR && Math.abs(z) <= FAR && !inside(x, z) && !outWet(x, z);
  {
    const uniq = (v: number[]) => [...new Set(v.map((n) => Math.round(n * 1000) / 1000))].sort((a, b) => a - b);
    const xs = uniq([-FAR, FAR, -hx, hx, ...outWater.flatMap((q) => [q.x0, q.x1])]);
    const zs = uniq([-FAR, FAR, -hz, hz, ...outWater.flatMap((q) => [q.z0, q.z1])]);
    const paveTex = canvasTex(256, 256, (g, w, h) => {
      speckle(g, w, h, 0x958d80, [{ color: 0x7c766c, n: 1200, size: [1, 2], alpha: 0.5 }], 13);
      const r = rng(8);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) { g.fillStyle = css(shade(0xa49d90, 0.86 + r() * 0.22)); g.fillRect(x * (w / 3) + (y % 2) * (w / 6) + 2, y * (h / 4) + 2, w / 3 - 4, h / 4 - 4); g.fillRect(x * (w / 3) + (y % 2) * (w / 6) + 2 - w, y * (h / 4) + 2, w / 3 - 4, h / 4 - 4); }
    }, [1, 1]);
    const geos: THREE.BufferGeometry[] = [];
    for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
      const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
      if (!groundOut((x0 + x1) / 2, (z0 + z1) / 2)) continue;
      const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
      geo.rotateX(-Math.PI / 2);
      geo.translate((x0 + x1) / 2, -0.01, (z0 + z1) / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute, uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < pos.count; k++) uv.setXY(k, pos.getX(k) / 2.7, pos.getZ(k) / 2.4);
      geos.push(geo);
    }
    paveTex.wrapS = paveTex.wrapT = THREE.RepeatWrapping;
    const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ map: paveTex, roughness: 0.92, color: 0xf0ece4 }));
    for (const g of geos) g.dispose();
    m.receiveShadow = true;
    group.add(m);
  }

  // Sun sparkle on the water.
  const glints: THREE.Sprite[] = [];
  {
    const r = rng(21);
    let n = 0;
    for (let i = 0; i < 400 && n < (low ? 24 : 50); i++) {
      const x = (r() * 2 - 1) * (hx + 10), z = (r() * 2 - 1) * (hz + 10);
      if (!wet(x, z) && !outWet(x, z)) continue;
      const s = glowSprite(x, WATER_Y + 0.03, z, 0.4 + r() * 0.5, 0xffffff, 0.0);
      s.userData.ph = r() * 6; glints.push(s); group.add(s); n++;
    }
  }

  // Walls wherever water meets ground: brick dropping to the water, a green tide line, the white
  // kerb on top. Along each side of each piece of water, in runs where ground is on the other side.
  const wall = (x: number, z: number, w: number, d: number) => {
    kit.box(x, WATER_Y - 0.4, z, w, -WATER_Y + 0.4 - 0.02, d, BRICK, { mat: 'rough', shadow: false });
    kit.box(x, WATER_Y - 0.02, z, w + 0.02, 0.28, d + 0.02, 0x3e6a4a, { mat: 'rough', shadow: false });
  };
  const kerb = (x: number, z: number, w: number, d: number) => kit.box(x, -0.08, z, w, 0.1, d, ISTRIA, { mat: 'rough', shadow: false });
  const step = 0.25;
  const runs = (x0: number, z0: number, x1: number, z1: number, ground: (x: number, z: number) => boolean, draw: (a: number, b: number) => void) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / step);
    let start = -1;
    for (let i = 0; i <= n; i++) {
      const t = (i + 0.5) / n, ok = i < n && ground(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
      if (ok && start < 0) start = i;
      if (!ok && start >= 0) { draw(start / n, i / n); start = -1; }
    }
  };
  for (const q of water) {
    const L = q.x - q.w / 2, Rr = q.x + q.w / 2, T = q.z - q.d / 2, B = q.z + q.d / 2, o = 0.05;
    const ground = (x: number, z: number) => inside(x, z) && !wet(x, z);
    // Sides along x (top and bottom), then along z.
    for (const [z, s] of [[T, -1], [B, 1]] as const) runs(L, z + s * o, Rr, z + s * o, ground, (a, b) => {
      const xa = L + (Rr - L) * a, xb = L + (Rr - L) * b;
      wall((xa + xb) / 2, z + s * 0.1, xb - xa, 0.2); kerb((xa + xb) / 2, z + s * 0.2, xb - xa, 0.42);
    });
    for (const [x, s] of [[L, -1], [Rr, 1]] as const) runs(x + s * o, T, x + s * o, B, ground, (a, b) => {
      const za = T + (B - T) * a, zb = T + (B - T) * b;
      wall(x + s * 0.1, (za + zb) / 2, 0.2, zb - za); kerb(x + s * 0.2, (za + zb) / 2, 0.42, zb - za);
    });
  }
  // The map's edges: a quay dropping to the lagoon, iron bollards (the water openings left open).
  {
    const ground = (x: number, z: number) => !wet(x, z);
    for (const s of [-1, 1]) {
      runs(-hx, s * (hz - 0.05), hx, s * (hz - 0.05), ground, (a, b) => {
        const xa = -hx + W * a, xb = -hx + W * b;
        wall((xa + xb) / 2, s * (hz + 0.1), xb - xa, 0.2);
        if (s > 0) kerb((xa + xb) / 2, s * (hz - 0.1), xb - xa, 0.42);
        if (s > 0) for (let x = xa + 1.5; x < xb - 0.5; x += 4) kit.cyl(x, 0, hz - 0.15, 0.1, 0.5, 0x2a2a2a, { seg: 8, mat: 'metal' });
      });
      runs(s * (hx - 0.05), -hz, s * (hx - 0.05), hz, ground, (a, b) => {
        const za = -hz + D * a, zb = -hz + D * b;
        wall(s * (hx + 0.1), (za + zb) / 2, 0.2, zb - za);
        if (s > 0) kerb(s * (hx - 0.1), (za + zb) / 2, 0.42, zb - za);
        if (s > 0) for (let z = za + 1.5; z < zb - 0.5; z += 4) kit.cyl(hx - 0.15, 0, z, 0.1, 0.5, 0x2a2a2a, { seg: 8, mat: 'metal' });
      });
    }
  }

  // The outer canals' walls, on the city side (the map's own edge has its quay above).
  for (const q of outWater) {
    const near = 40; // walls far out of sight aren't worth drawing
    const L = Math.max(q.x0, -near), Rr = Math.min(q.x1, near), T = Math.max(q.z0, -near), B = Math.min(q.z1, near), o = 0.05;
    for (const [z, s] of [[T, -1], [B, 1]] as const) runs(L, z + s * o, Rr, z + s * o, groundOut, (a, b) => {
      const xa = L + (Rr - L) * a, xb = L + (Rr - L) * b;
      wall((xa + xb) / 2, z + s * 0.1, xb - xa, 0.2); kerb((xa + xb) / 2, z + s * 0.2, xb - xa, 0.42);
    });
    for (const [x, s] of [[L, -1], [Rr, 1]] as const) runs(x + s * o, T, x + s * o, B, groundOut, (a, b) => {
      const za = T + (B - T) * a, zb = T + (B - T) * b;
      wall(x + s * 0.1, (za + zb) / 2, 0.2, zb - za); kerb(x + s * 0.2, (za + zb) / 2, 0.42, zb - za);
    });
  }
  // Bridges over the outer canal where each campo's lane would carry on (decor: the map ends at the water).
  for (const bx of [-hx * 0.55, hx * 0.5]) outerBridge(kit, bx, hz + STRIP / 2, STRIP, 0);
  for (const bz of [-hz * 0.5, hz * 0.55]) outerBridge(kit, hx + STRIP / 2, bz, STRIP, Math.PI / 2);

  // The bridges: a stone deck with a gentle hump, an arch below, white balustrades along both sides.
  // Built along local z (the way you walk over), turned for the rio's bridges.
  for (const b of bridges) {
    const turn = b.along === 'x';
    const bw = turn ? b.d : b.w, span = (turn ? b.w : b.d), len = span + 0.6, steps = 12;
    kit.at(b.x, 0, b.z, turn ? Math.PI / 2 : 0, () => {
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps, z = -len / 2 + t * len, y = Math.sin(t * Math.PI) * 0.12;
        kit.box(0, y - 0.14, z, bw, 0.14, len / steps + 0.01, shade(ISTRIA, i % 2 ? 0.9 : 0.96), { mat: 'rough' });
      }
      for (let i = 0; i < 10; i++) {
        const t = (i + 0.5) / 10, z = -span / 2 + t * span, y = -0.3 - (1 - Math.sin(t * Math.PI)) * 0.6;
        kit.box(0, y, z, bw - 0.1, -0.12 - y, span / 10 + 0.02, BRICK, { mat: 'rough', shadow: false });
      }
      for (const sx of [-1, 1]) {
        const x = sx * (bw / 2 - 0.1);
        for (let z = -len / 2 + 0.25; z <= len / 2 - 0.2; z += 0.28) {
          const y = Math.sin(((z + len / 2) / len) * Math.PI) * 0.12;
          kit.cyl(x, y, z, 0.06, 0.68, ISTRIA, { seg: 6, r2: 0.045, mat: 'rough' });
        }
        for (let i = 0; i < 8; i++) {
          const t0 = i / 8, t1 = (i + 1) / 8, z = -len / 2 + ((t0 + t1) / 2) * len, y = Math.sin(((t0 + t1) / 2) * Math.PI) * 0.12 + 0.66;
          kit.box(x, y, z, 0.2, 0.1, len / 8 + 0.02, ISTRIA, { mat: 'rough', rx: -Math.cos(((t0 + t1) / 2) * Math.PI) * 0.03 });
        }
        for (const sz of [-1, 1]) {
          kit.box(x, 0, sz * (len / 2 - 0.12), 0.26, 0.88, 0.26, ISTRIA, { mat: 'rough' });
          kit.sphere(x, 0.98, sz * (len / 2 - 0.12), 0.11, ISTRIA, { seg: 8, mat: 'rough' });
          // A flower pot on each end post.
          kit.sphere(x, 1.12, sz * (len / 2 - 0.12), 0.1, [0xe83a5a, 0xf08a2a][(sx + 1) / 2], { seg: 6, shadow: false });
        }
      }
    });
  }

  // Cover.
  const seen = new Set<string>();
  const uniq = (bs: Box[]) => bs.filter((b) => { const key = `${b.kind}:${b.x}:${b.z}`; if (seen.has(key)) return false; seen.add(key); return true; });
  uniq(ctx.boxes('planter')).forEach((b, i) => planter(kit, b, 30 + i));
  uniq(ctx.boxes('palina')).forEach((b, i) => palina(kit, b, [0xc8202a, 0x1a3a8a, 0x1a7a4a][i % 3]));
  uniq(ctx.boxes('well')).forEach((b) => well(kit, b));
  uniq(ctx.boxes('crates')).forEach((b, i) => crates(kit, b, 60 + i));
  for (const b of uniq(ctx.boxes('column'))) {
    const c = ctx.sub();
    column(c.kit, b);
    c.kit.flush();
    ctx.occluder(c.obj, b, 4.6);
  }
  const tall = (kind: string, fn: (k: Kit, b: Box, seed: number) => void, pad = 0.6) => uniq(ctx.boxes(kind)).forEach((b, i) => {
    const c = ctx.sub();
    fn(c.kit, b, 80 + i);
    c.kit.flush();
    ctx.occluder(c.obj, { x: b.x, z: b.z, w: b.w + pad, d: b.d + pad }, b.h);
  });
  tall('stall', stall);
  tall('masks', maskStall);
  tall('gelato', gelato, 1.4);
  tall('kiosk', kiosk, 0);

  // The ferry docks (yusef 2026-12-04: "keep the wooden part stationary so the boat leaves and goes
  // between them... a point of entry"): a small timber jetty from each bank at each landing, on
  // piles, with a yellow edge where you step aboard and a lamp-topped mooring post either side.
  for (const pr of VENICE_PIERS) {
    const x = pr.x * sc, z = pr.z * sc, w = pr.w * sc, d = pr.d * sc, sz = Math.sign(z);
    const zIn = z - sz * d / 2, zOut = z + sz * d / 2 + 0.35; // boat side, and a little over the kerb
    const zc = (zIn + zOut) / 2, dd = Math.abs(zOut - zIn), top = -0.02;
    kit.box(x, top - 0.12, zc, w, 0.12, dd, 0x8a5e36, { mat: 'satin' });
    for (let i = 0; i < 7; i++) kit.box(x - w / 2 + (i + 0.5) * (w / 7), top - 0.004, zc, 0.03, 0.01, dd, 0x5a3c22, { shadow: false });
    kit.box(x, top - 0.002, zIn + sz * 0.06, w, 0.012, 0.12, 0xf4c020, { shadow: false }); // step aboard here
    for (const ex of [-1, 1]) {
      kit.box(x + ex * (w / 2 - 0.12), top - 0.12, zc, 0.12, 0.14, dd, 0x5a3c22, { mat: 'satin' }); // side beams
      for (const f of [0.15, 0.85]) kit.cyl(x + ex * (w / 2 + 0.12), WATER_Y - 0.4, zIn + sz * dd * f, 0.12, -WATER_Y + 0.38, 0x4a3220, { seg: 8, mat: 'satin' }); // piles
      // A striped mooring post on the outer corner, a lantern on top.
      const px = x + ex * (w / 2 + 0.25), pz = zIn + sz * 0.1;
      for (let i = 0; i < 4; i++) kit.cyl(px, WATER_Y + i * 0.35, pz, 0.09, 0.35, i % 2 ? ISTRIA : 0x1a3a8a, { seg: 10, mat: 'satin' });
      kit.cyl(px, WATER_Y + 1.4, pz, 0.12, 0.06, 0x2a2a2a, { seg: 10, mat: 'metal' });
    }
  }

  // Gondolas moored at the poles, along the quay and in the rio; one rowing along the lagoon.
  const boats: { obj: THREE.Group; ph: number; drift?: { x0: number; x1: number; z: number; sp: number } }[] = [];
  const addGondola = (x: number, z: number, ry: number, oarsman: boolean, drift?: { x0: number; x1: number; z: number; sp: number }, cushion?: number) => {
    const g = new THREE.Group();
    const k = new Kit(g);
    gondola(k, oarsman, cushion);
    k.flush();
    g.position.set(x, 0, z); g.rotation.y = ry;
    group.add(g);
    boats.push({ obj: g, ph: x * 0.7 + z, drift });
  };
  const bx1 = VENICE.bridgeX * sc + VENICE.bridgeHalf * sc;
  for (const s of [-1, 1]) addGondola(s * (bx1 + 4.1), s * (cz - 1.1), s > 0 ? 0 : Math.PI, false, undefined, s > 0 ? 0x8a1c26 : 0x1a3a8a);
  addGondola(0, hz + 9, Math.PI / 2, false, undefined, 0x1a6a4a); // up the rio, between the houses
  addGondola(hx + 1.5, -hz * 0.15, Math.PI / 2, false, undefined, 0x2a4a8a);
  addGondola(hx + 1.5, hz * 0.2 + 3, -Math.PI / 2, false, undefined, 0xe8c040);
  addGondola(-hx - 10, hz + 1.5, 0, true, { x0: -hx - 14, x1: hx - 2, z: hz + 1.5, sp: 1.1 });

  // Far sides: palazzi along the back (with a gap where the rio runs out between them) and down the
  // far end either side of the Grand Canal, standing in the water; a campanile over the far corner;
  // washing strung over both water streets where they leave between the houses.
  {
    palazzi(kit, -hx - 40, -hz - 5.5, hx + 40, -hz - 5.5, 7, (u) => Math.abs(u - (hx + 40)) < rx + 3.5);
    for (const s of [-1, 1]) palazzi(kit, -hx - 5.5, s > 0 ? hz + 4 : -cz - 1.5, -hx - 5.5, s > 0 ? cz + 1.5 : -hz - 1.5, 13 + s * 4);
    kit.box(0, WATER_Y, -hz - 1.25, W + 80, -WATER_Y, 2.5, shade(TRACHYTE, 1.1), { mat: 'rough', shadow: false });
    const px = -hx - 9, pz = -hz - 12;
    kit.box(px, WATER_Y, pz, 6, 1.0 - WATER_Y, 6, ISTRIA, { mat: 'rough' });
    kit.box(px, 1, pz, 5, 22, 5, BRICK, { mat: 'rough' });
    for (const [nx, nz] of [[1, 0], [0, 1]]) for (let i = 0; i < 3; i++) kit.box(px + nx * 2.52 + (nz ? (i - 1) * 1.4 : 0), 3, pz + nz * 2.52 + (nx ? (i - 1) * 1.4 : 0), nx ? 0.04 : 0.5, 17, nz ? 0.04 : 0.5, shade(BRICK, 0.85), { mat: 'rough' });
    kit.box(px, 23, pz, 5.6, 0.4, 5.6, ISTRIA, { mat: 'rough' });
    kit.box(px, 23.4, pz, 5.2, 3.6, 5.2, ISTRIA, { mat: 'rough' });
    for (const [nx, nz] of [[1, 0], [0, 1]]) for (let i = 0; i < 4; i++) kit.box(px + nx * 2.62 + (nz ? (i - 1.5) * 1.15 : 0), 24, pz + nz * 2.62 + (nx ? (i - 1.5) * 1.15 : 0), nx ? 0.04 : 0.6, 2.4, nz ? 0.04 : 0.6, 0x2a2420, { shadow: false });
    kit.box(px, 27, pz, 5.6, 0.4, 5.6, ISTRIA, { mat: 'rough' });
    kit.box(px, 27.4, pz, 4.4, 3.4, 4.4, shade(BRICK, 1.05), { mat: 'rough' });
    kit.cone(px, 30.8, pz, 3.3, 8, 0x5a9a7a, { seg: 4, ry: Math.PI / 4, mat: 'satin' });
    kit.sphere(px, 39, pz, 0.4, 0xe8c040, { seg: 10, mat: 'metal' });
    const r = rng(19);
    const washing = (x0: number, z0: number, x1: number, z1: number, y: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0), ry = -Math.atan2(z1 - z0, x1 - x0);
      kit.at((x0 + x1) / 2, y, (z0 + z1) / 2, ry, () => {
        kit.box(0, 0, 0, len, 0.02, 0.02, 0x2a2a2a, { shadow: false });
        for (let u = -len / 2 + 0.4; u < len / 2 - 0.3; u += 0.5) if (r() < 0.75) kit.box(u, -0.5 - r() * 0.2, 0, 0.36, 0.48 + r() * 0.2, 0.02, [0xf4f0e8, 0xc8202a, 0x6a9ac8, 0xf4d040, 0xe8a0b0, 0x5aa04a][Math.floor(r() * 6)], { shadow: false });
      });
    };
    for (const lx of [-hx - 2.5, -hx - 3.8]) washing(lx, -cz - 1.5, lx, cz + 1.5, 6.4 + (lx + hx) * 0.15);
    for (const lz of [-hz - 2.4, -hz - 4]) washing(-rx - 3.5, lz, rx + 3.5, lz, 6.2 + (lz + hz) * 0.15);
  }

  // The near sides: a quay, café tables under white parasols, then a row of low houses with shop
  // fronts (one storey, so the camera still sees into the map over them).
  {
    const zc = hz + STRIP + QUAY + 4, xc = hx + STRIP + QUAY + 4;
    palazzi(kit, hx + 60, zc, -hx - 60, zc, 31, (u) => { const x = hx + 60 - u; return Math.abs(x) < rx + 3 || x > hx - 1; }, { floors: 1, shops: true, base: 0 });
    palazzi(kit, xc, -hz - 60, xc, hz + 60, 37, (u) => Math.abs(-hz - 60 + u) < cz + 3, { floors: 1, shops: true, base: 0 });
    const r = rng(57);
    const cafe = (x: number, z: number) => {
      kit.cyl(x, 0, z, 0.35, 0.74, 0x2a2a2a, { seg: 10, r2: 0.06, mat: 'metal' });
      kit.cyl(x, 0.72, z, 0.38, 0.04, 0xf4f0e8, { seg: 14 });
      for (let i = 0; i < 2; i++) { const a = r() * Math.PI; kit.box(x + Math.cos(a) * (i ? -0.6 : 0.6), 0, z + Math.sin(a) * (i ? -0.6 : 0.6), 0.4, 0.45, 0.4, 0x3a3a3a, { mat: 'metal' }); }
      kit.cyl(x, 0.74, z, 0.03, 1.3, 0xd8d8d8, { seg: 6 });
      kit.part(new THREE.ConeGeometry(1.0, 0.35, 8, 1, true), 0xf4f0e8, x, 2.2, z, { mat: 'satin' });
    };
    for (const x of [-hx + 3, -hx + 6, -hx + 9, 5, 8, 11]) cafe(x, hz + STRIP + 1.3);
    for (const z of [-9, -6, 6, 9.5]) cafe(hx + STRIP + 1.3, z);
  }

  // Pigeons in the campi: they peck about, and burst up and circle off when someone comes close.
  const FLOCK_R = 2.6;
  const flocks: { x: number; z: number; birds: THREE.Group[]; up: number; t: number; ph: number[] }[] = [];
  {
    const r = rng(44);
    const spots = [{ x: -10.6, z: 10.4 }, { x: 11.6, z: 5.8 }, { x: -3.6, z: 8.4 }, { x: 13.6, z: 9.6 }];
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

  // The ferry: a flat deck as wide as the canal that you walk onto (a raft mover) and a cabin on it
  // (cover, its own mover on the same keys). Double ended, so it never turns: it just runs back and forth.
  const ferry: { obj: THREE.Object3D; hull: THREE.Group; wakes: THREE.Mesh[]; m: MoverDef }[] = [];
  const foam = canvasTex(128, 64, (g, w, h) => {
    const gr = g.createLinearGradient(w, 0, 0, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(w, h * 0.1); g.lineTo(0, 0); g.lineTo(0, h); g.lineTo(w, h * 0.9); g.fill();
  });

  return {
    look: { bg: 0x8ec8ee, fog: [0xb8def4, 90, 240], hemi: [0xe8f4ff, 0x9a8a70, 1.3], sun: [0xfff4e2, 2.9], sunPos: [-14, 30, 12], exposure: 1.0 },
    mover: (m) => {
      const outer = new THREE.Group();
      const hull = new THREE.Group();
      outer.add(hull);
      const k = new Kit(hull);
      if (m.kind === 'ferry') {
        // A traghetto (yusef 2026-12-04: "go for the more iconic look"; then, with the docks apart
        // from it, "a singular color like white"; then "give it its own color, but keep it Venice"): a big
        // gondola in the classic glossy black, thin gold trim and the steel ferro, ends
        // sweeping up into the steel ferro at one end and the curl at the other, a gondolier standing
        // on each, passengers on the boards between. You board it from the fixed docks at each landing.
        const L = m.len, beam = m.wid, top = -0.04, BLACK = 0x141418, GOLD = 0xc8a040, STEEL = 0xdcdcdc, len = L + 2.3;
        k.part(hullGeo(len, beam, 0.55, 1), BLACK, 0, WATER_Y - 0.12, 0, { mat: 'glossy' });
        k.part(hullGeo(len - 0.3, beam - 0.2, 0.06, 1), 0x1c1c22, 0, top - 0.06, 0, { mat: 'glossy' }); // the gunwale band
        // The boards passengers stand on.
        const planks = 8;
        for (let i = 0; i < planks; i++) k.box(0, top - 0.08, -beam / 2 + 0.25 + (i + 0.5) * ((beam - 0.5) / planks), L, 0.08, (beam - 0.5) / planks - 0.03, shade(0x26262c, 0.94 + (i % 2) * 0.08), { mat: 'satin' });
        // The ends rise in a long sweep (beyond the boards: you can't walk there).
        for (const e of [-1, 1]) for (let i = 0; i < 9; i++) {
          const u = i / 8, x = e * (L / 2 + u * 1.2), y = top - 0.1 + u * u * 1.1, w = (beam - 0.4) * (1 - u * 0.85);
          k.box(x, y, 0, 0.18, 0.24, Math.max(0.12, w), BLACK, { mat: 'glossy' });
        }
        // The ferro at the bow: the comb of six teeth under a rounded blade. A small curl at the stern.
        const fx = L / 2 + 1.25;
        k.box(fx, top + 0.85, 0, 0.12, 0.9, 0.06, STEEL, { mat: 'metal' });
        k.sphere(fx + 0.05, top + 1.8, 0, 0.16, STEEL, { seg: 8, sy: 1.3, mat: 'metal' });
        for (let i = 0; i < 6; i++) k.box(fx + 0.12, top + 0.95 + i * 0.12, 0, 0.26, 0.05, 0.06, STEEL, { mat: 'metal', shadow: false });
        k.part(new THREE.TorusGeometry(0.16, 0.05, 6, 10, Math.PI * 1.4), BLACK, -fx, top + 1.2, 0, { mat: 'glossy' });
        // Raised black rails with a gold cap on the gunwales, black benches along the sides.
        for (const sz of [-1, 1]) {
          k.box(0, top, sz * (beam / 2 - 0.18), L * 0.5, 0.3, 0.14, BLACK, { mat: 'glossy' });
          k.box(0, top + 0.3, sz * (beam / 2 - 0.18), L * 0.5, 0.03, 0.15, GOLD, { mat: 'metal', shadow: false });
          for (const ex of [-1, 1]) k.box(ex * (L / 2 - 0.6), top, sz * (beam / 2 - 0.3), 0.9, 0.36, 0.34, BLACK, { mat: 'satin' });
        }
        // A gondolier on each end, in the striped shirt and straw boater, leaning on a long oar.
        for (const e of [-1, 1]) {
          const x = e * (L / 2 + 0.5), y = top + 0.06;
          k.box(x, y, 0, 0.22, 0.72, 0.3, 0x1a1a22);
          for (let i = 0; i < 4; i++) k.box(x, y + 0.72 + i * 0.13, 0, 0.32, 0.07, 0.38, i % 2 ? 0xf4f4f4 : 0x1a2a6a);
          k.sphere(x, y + 1.4, 0, 0.13, 0xe0a882, { seg: 8 });
          k.cyl(x, y + 1.49, 0, 0.27, 0.04, 0xe8d08a, { seg: 12 });
          k.cyl(x, y + 1.53, 0, 0.16, 0.11, 0xe8d08a, { seg: 12 });
          k.cyl(x, y + 1.55, 0, 0.165, 0.035, 0xc8202a, { seg: 12, shadow: false });
          k.part(new THREE.CylinderGeometry(0.03, 0.03, 3.6, 6), 0xc8a878, x - e * 0.4, y + 0.9, 0.9, { rx: 0.6, rz: e * 0.35, mat: 'satin' });
        }
        k.flush();
        const wakes = [-1, 1].map((e) => {
          const w = new THREE.Mesh(new THREE.PlaneGeometry(4, beam + 0.4), new THREE.MeshBasicMaterial({ map: foam, transparent: true, depthWrite: false, opacity: 0 }));
          w.rotation.x = -Math.PI / 2; w.rotation.z = e > 0 ? Math.PI : 0;
          w.position.set(e * (len / 2 + 1.9), WATER_Y + 0.03, 0);
          hull.add(w);
          return w;
        });
        ferry.push({ obj: outer, hull, wakes, m });
        return outer;
      }
      if (m.kind === 'cabin') {
        // The felze: the gondola's little cabin, black like the boat, with a rounded roof, small
        // windows and thin gold trim (the cover that rides along).
        const top = m.h, F = 0x16161c, T = 0xc8a040;
        k.box(0, 0, 0, m.len, top - 0.4, m.wid, F, { mat: 'satin' });
        k.part(new THREE.CylinderGeometry(m.wid / 2, m.wid / 2, m.len, 16), F, 0, top - 0.4, 0, { rz: Math.PI / 2, mat: 'satin' }); // the rounded roof (its lower half sits in the box)
        for (const sz of [-1, 1]) for (let i = 0; i < 2; i++) {
          k.box(-m.len / 4 + i * (m.len / 2), top - 1.0, sz * (m.wid / 2 + 0.01), 0.5, 0.36, 0.02, 0x3a4a58, { mat: 'glossy', shadow: false });
          k.box(-m.len / 4 + i * (m.len / 2), top - 1.04, sz * (m.wid / 2 + 0.015), 0.6, 0.04, 0.02, T, { mat: 'metal', shadow: false });
        }
        for (const e of [-1, 1]) {
          k.box(e * (m.len / 2 + 0.01), 0.3, 0, 0.02, top - 0.9, m.wid * 0.5, 0x2a1a1a, { shadow: false }); // the door
          k.box(e * (m.len / 2 + 0.015), top - 0.5, 0, 0.02, 0.06, m.wid, T, { mat: 'metal', shadow: false });
        }
        for (const sz of [-1, 1]) k.box(0, top - 0.44, sz * (m.wid / 2 + 0.02), m.len + 0.04, 0.05, 0.03, T, { mat: 'metal', shadow: false });
        k.sphere(0, top + 0.32, 0, 0.09, T, { seg: 8, mat: 'metal' });
        k.flush();
        ferry.push({ obj: outer, hull, wakes: [], m });
        return outer;
      }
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
      // The ferry and its cabin: always square to the canal, bobbing together, a wake off the stern.
      for (const v of ferry) {
        v.obj.rotation.y = 0;
        const now = f.movers?.find((m) => m.kind === v.m.kind) ?? v.m;
        const a = moverAt(now, f.tick), b = moverAt(now, f.tick - 6);
        const vx = (a.x - b.x) * 10, moving = Math.min(1, Math.abs(vx) / 2.5);
        v.hull.position.y = Math.sin(f.time * 1.6) * 0.015;
        v.hull.rotation.x = Math.sin(f.time * 1.2) * 0.006;
        v.wakes.forEach((w, i) => { (w.material as THREE.MeshBasicMaterial).opacity = (i === 0 ? (vx > 0 ? 1 : 0) : (vx < 0 ? 1 : 0)) * moving * 0.7; });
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

