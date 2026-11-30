import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { type Kit, type MatKind, rng } from './kit';

/** Props more than one map uses. Each draws into a kit, at the kit's current frame. */

export function shade(c: number, k: number): number {
  const col = new THREE.Color(c);
  col.multiplyScalar(k);
  return col.getHex();
}

/** A wooden crate filling a box: planks, a darker frame and a cross brace. */
export function crate(k: Kit, x: number, z: number, w: number, d: number, h: number, color = 0x9a7046) {
  k.box(x, 0, z, w, h, d, color, { mat: 'rough' });
  const f = shade(color, 0.7), t = 0.07;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(x + sx * (w / 2 - t / 2), 0, z + sz * (d / 2 - t / 2), t + 0.02, h + 0.01, t + 0.02, f, { mat: 'rough' });
  for (const yy of [0, h - t + 0.012]) {
    k.box(x, yy, z - d / 2, w + 0.02, t, 0.04, f, { mat: 'rough' });
    k.box(x, yy, z + d / 2, w + 0.02, t, 0.04, f, { mat: 'rough' });
    k.box(x - w / 2, yy, z, 0.04, t, d + 0.02, f, { mat: 'rough' });
    k.box(x + w / 2, yy, z, 0.04, t, d + 0.02, f, { mat: 'rough' });
  }
}

/** An oil drum. */
export function drum(k: Kit, x: number, z: number, r: number, h: number, color = 0x2f6fa8, rusty = false) {
  k.cyl(x, 0, z, r, h, color, { mat: rusty ? 'rough' : 'satin', seg: 16 });
  for (const yy of [h * 0.3, h * 0.66]) k.cyl(x, yy, z, r + 0.015, 0.035, shade(color, 0.75), { seg: 16, mat: 'satin' });
  k.cyl(x, h, z, r * 0.92, 0.02, shade(color, 0.6), { seg: 16 });
  if (rusty) k.cyl(x, h * 0.05, z, r + 0.01, h * 0.2, 0x7a4a2a, { seg: 16, mat: 'rough' });
}

/** A post-and-rail fence from (x0, z0) to (x1, z1). */
export function fence(k: Kit, x0: number, z0: number, x1: number, z1: number, h = 1.05, color = 0x8a6440, step = 2.2) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(len / step));
  const ang = Math.atan2(-(z1 - z0), x1 - x0);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    k.box(x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t, 0.16, h, 0.16, shade(color, 0.85), { mat: 'rough' });
  }
  k.at((x0 + x1) / 2, 0, (z0 + z1) / 2, ang, () => {
    for (const yy of [h * 0.38, h * 0.78]) k.box(0, yy, 0, len, 0.1, 0.06, color, { mat: 'rough' });
  });
}

/** A tree: a trunk and a few stacked, slightly offset canopy lumps. `round` for broadleaf, else a pine. */
export function tree(k: Kit, x: number, z: number, h: number, seed: number, o: { pine?: boolean; leaf?: number; trunk?: number; leafMat?: THREE.Material | MatKind } = {}) {
  const r = rng(seed);
  const trunk = o.trunk ?? 0x5a4030, leaf = o.leaf ?? 0x3f6b2e;
  const tr = 0.22 + h * 0.025;
  k.cyl(x, 0, z, tr, h * 0.55, trunk, { seg: 8, r2: tr * 0.7, mat: 'rough' });
  const lm = o.leafMat ?? 'matte';
  if (o.pine) {
    for (let i = 0; i < 4; i++) {
      const yy = h * (0.28 + i * 0.17), rr = h * (0.3 - i * 0.06);
      k.cone(x, yy, z, rr, h * 0.32, shade(leaf, 0.85 + i * 0.06 + r() * 0.06), { seg: 9, mat: lm, ry: r() * 3 });
    }
  } else {
    for (let i = 0; i < 5; i++) {
      const a = r() * Math.PI * 2, d = i === 0 ? 0 : h * 0.12 * (0.6 + r());
      const rr = h * (i === 0 ? 0.27 : 0.17 + r() * 0.06);
      k.sphere(x + Math.cos(a) * d, h * (0.66 + (i === 0 ? 0 : r() * 0.18)), z + Math.sin(a) * d, rr, shade(leaf, 0.82 + r() * 0.3), { seg: 9, sy: 0.82, mat: lm });
    }
  }
}

/** A rounded rock lump filling a box. */
export function rock(k: Kit, b: Box, seed: number, color = 0x7d7f80) {
  const r = rng(seed);
  const n = 3;
  for (let i = 0; i < n; i++) {
    const ox = (r() - 0.5) * b.w * 0.3, oz = (r() - 0.5) * b.d * 0.3;
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.scale(b.w * (0.42 + r() * 0.12), b.h * (0.5 + r() * 0.25), b.d * (0.42 + r() * 0.12));
    k.part(g, shade(color, 0.85 + r() * 0.3), b.x + ox, b.h * 0.42, b.z + oz, { mat: 'rough', ry: r() * 3 });
  }
}

/** A simple car body, facing +x, centered on (0, 0) in the kit frame. len along x, wid along z. */
export function carBody(k: Kit, len: number, wid: number, color: number, o: { wreck?: boolean; tall?: number } = {}) {
  const h0 = 0.32, body = 0.55;
  const glass = 0x1c2633;
  k.box(0, h0, 0, len, body, wid, color, { mat: 'glossy' }); // lower body
  const cab = len * 0.52;
  k.box(-len * 0.05, h0 + body, 0, cab, 0.5 * (o.tall ?? 1), wid * 0.86, glass, { mat: 'glossy' }); // the glasshouse
  k.box(-len * 0.05, h0 + body + 0.5 * (o.tall ?? 1), 0, cab * 0.92, 0.06, wid * 0.82, color, { mat: 'glossy' }); // roof
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    wheelZ(k, sx * len * 0.32, 0.34, sz * (wid / 2 - 0.1), 0.34, 0.26);
  }
  // Lights: headlights at +x, tail lights at -x.
  for (const sz of [-1, 1]) {
    k.box(len / 2 - 0.02, h0 + 0.3, sz * wid * 0.32, 0.06, 0.14, 0.32, 0xfff4d8, { mat: 'glow' });
    k.box(-len / 2 + 0.02, h0 + 0.3, sz * wid * 0.32, 0.06, 0.14, 0.32, 0xc0202a, { mat: 'glow' });
  }
  k.box(len / 2 - 0.05, h0, 0, 0.12, 0.18, wid * 0.9, 0x2a2b2e, { mat: 'satin' }); // bumpers
  k.box(-len / 2 + 0.05, h0, 0, 0.12, 0.18, wid * 0.9, 0x2a2b2e, { mat: 'satin' });
  if (o.wreck) {
    k.box(len * 0.42, h0 + body, 0, len * 0.18, 0.12, wid * 0.8, 0x1a1a1a, { mat: 'rough', rz: -0.25 }); // crumpled hood
  }
}

/** Wheels that read from above, lying along z in the kit frame (for rods turned to z). */
export function wheelZ(k: Kit, x: number, y: number, z: number, r: number, w: number, color = 0x18191c) {
  k.part(new THREE.CylinderGeometry(r, r, w, 16), color, x, y, z, { rx: Math.PI / 2, mat: 'rough' });
  k.part(new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 12), 0x9a9ca2, x, y, z, { rx: Math.PI / 2, mat: 'metal' });
}

/** An airliner facing +x, centered at the kit origin, belly at y = 0. `len` nose to tail. */
export function jet(k: Kit, len: number, livery = 0x2f5fb8) {
  const R = len * 0.055, y = R + len * 0.06;
  k.rod(0, y, 0, R, len * 0.78, 0xf2f2f0, { seg: 16, mat: 'satin' });
  k.sphere(len * 0.39, y, 0, R, 0xf2f2f0, { seg: 16, mat: 'satin' });
  k.part(new THREE.ConeGeometry(R, len * 0.2, 16), 0xf2f2f0, -len * 0.49, y + R * 0.25, 0, { rz: Math.PI / 2, mat: 'satin' });
  k.box(len * 0.4, y + R * 0.3, 0, R * 0.5, R * 0.35, R * 1.3, 0x1c2633, { mat: 'glossy' }); // cockpit windows
  k.box(-len * 0.05, y - R * 0.1, 0, len * 0.72, R * 0.18, R * 2.04, livery, { mat: 'satin' }); // cheat line
  for (let x = -len * 0.32; x < len * 0.32; x += len * 0.03) for (const s of [-1, 1]) k.box(x, y + R * 0.35, s * R * 0.93, len * 0.012, R * 0.14, 0.02, 0x2a3440);
  // Wings, swept back, with engines under them.
  for (const s of [-1, 1]) {
    k.at(-len * 0.02, y - R * 0.45, s * len * 0.24, -s * 0.5, () => k.box(0, 0, 0, len * 0.14, R * 0.18, len * 0.4, 0xe4e4e2, { mat: 'satin' }));
    k.rod(len * 0.04, y - R * 0.95, s * len * 0.17, R * 0.42, len * 0.13, 0xd8d8d6, { seg: 14, mat: 'metal' });
    k.part(new THREE.CircleGeometry(R * 0.36, 14), 0x1a1a1e, len * 0.105, y - R * 0.95, s * len * 0.17, { ry: Math.PI / 2 });
    k.at(-len * 0.43, y + R * 0.3, s * len * 0.08, -s * 0.5, () => k.box(0, 0, 0, len * 0.07, R * 0.12, len * 0.15, 0xe4e4e2, { mat: 'satin' }));
  }
  k.at(-len * 0.42, y + R, 0, 0, () => k.box(0, 0, 0, len * 0.12, len * 0.16, R * 0.16, livery, { mat: 'satin', rz: 0.45 }));
  // Gear.
  for (const [x, s] of [[len * 0.33, 0], [-len * 0.02, -1], [-len * 0.02, 1]] as const) {
    k.box(x, 0, s * R * 0.7, 0.18, y - R * 0.8, 0.18, 0x6a6e74, { mat: 'metal' });
    k.part(new THREE.CylinderGeometry(len * 0.018, len * 0.018, 0.4, 12), 0x18181a, x, len * 0.018, s * R * 0.7, { rx: Math.PI / 2 });
  }
}
