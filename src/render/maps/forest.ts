import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { beamCone, canvasTex, css, floorMesh, Kit, rng, speckle, tickWind, windMat } from './kit';
import { shade, tree } from './props';
import { CREEK } from '../../sim/maps';
import type { ThemeFn } from './theme';

/**
 * Forest: a clearing in an old wood around one giant oak. Its trunk is the big cover in the
 * middle; fallen logs, mossy rocks and dead snags are the rest, brush to hide in, a creek you can't wade (log bridges are the only ways over). Crowns sway, leaves
 * drift down through shafts of light, butterflies wander.
 */

const BARK = 0x5b4332, MOSS = 0x5f7a34;

/**
 * The giant: an ancient oak in the middle of the clearing. Its trunk fills the cover box and
 * never fades, so you can always see it's there; only the crown, high overhead, goes see-through
 * when someone's under it.
 */
function giantTrunk(k: Kit, up: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const R = b.w / 2;
  // The base (the cover, chest high and a bit) is solid; everything above it is `up`, which fades
  // so a player behind the tree still shows.
  k.cyl(b.x, 0, b.z, R * 1.05, 1.2, shade(BARK, 0.85), { seg: 14, r2: R * 1.25, mat: 'rough' }); // root flare
  k.cyl(b.x, 1.2, b.z, R * 0.98, 1.0, BARK, { seg: 14, r2: R * 1.05, mat: 'rough' });
  up.cyl(b.x, 2.2, b.z, R * 0.82, 6.8, BARK, { seg: 14, r2: R * 0.98, mat: 'rough' });
  // Buttress roots spreading over the ground, inside the box's corners.
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + r() * 0.4;
    k.atR(b.x + Math.cos(a) * R * 0.85, 0, b.z + Math.sin(a) * R * 0.85, 0, -a, 0, () => k.box(0, 0, 0, R * 0.55, 0.55 + r() * 0.3, 0.26, shade(BARK, 0.75 + r() * 0.15), { mat: 'rough', rz: -0.35 }));
  }
  // Bark ridges up the trunk, a hollow knot, moss on the north side, a few shelf mushrooms.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    k.box(b.x + Math.cos(a) * R * 0.97, 0.6, b.z + Math.sin(a) * R * 0.97, 0.14, 1.6, 0.14, shade(BARK, 0.7), { ry: -a, mat: 'rough' });
    up.box(b.x + Math.cos(a) * R * 0.85, 2.2, b.z + Math.sin(a) * R * 0.85, 0.14, 4.5 + r() * 2, 0.14, shade(BARK, 0.7), { ry: -a, mat: 'rough' });
  }
  k.sphere(b.x + R * 1.0, 1.3, b.z + 0.3, 0.38, 0x1e140c, { seg: 10, sy: 1.3 });
  k.box(b.x - R * 0.2, 0.4, b.z - R * 1.0, R * 1.2, 1.8, 0.2, MOSS, { mat: 'rough' });
  for (let i = 0; i < 5; i++) {
    const a = r() * Math.PI * 2;
    k.cyl(b.x + Math.cos(a) * R * 1.02, 0.8 + r() * 1.2, b.z + Math.sin(a) * R * 1.02, 0.28, 0.06, 0xd8b884, { seg: 10, mat: 'satin' });
  }
  // Big limbs heading up into the crown.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    up.atR(b.x + Math.cos(a) * R * 0.5, 7.6, b.z + Math.sin(a) * R * 0.5, Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7, () => up.cyl(0, 0, 0, 0.4, 3.6, BARK, { seg: 8, r2: 0.55, mat: 'rough' }));
  }
}

function giantCrown(k: Kit, b: Box, seed: number, leafMat: THREE.Material) {
  const r = rng(seed);
  for (let i = 0; i < 14; i++) {
    const a = r() * Math.PI * 2, d = i === 0 ? 0 : 2 + r() * 2.8;
    const rr = i === 0 ? 3.6 : 2 + r() * 1.2;
    k.sphere(b.x + Math.cos(a) * d, 11.5 + (i === 0 ? 0.8 : r() * 1.6), b.z + Math.sin(a) * d, rr, shade(0x4a7a30, 0.75 + r() * 0.4), { seg: 10, sy: 0.7, mat: leafMat });
  }
}

/** A snag: a dead tree snapped off at head height, jagged top, bracket fungus. Blocks shots. */
function snag(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const R = b.w / 2;
  k.cyl(b.x, 0, b.z, R * 0.82, b.h - 0.25, shade(BARK, 0.85), { seg: 11, r2: R, mat: 'rough' });
  // The break: splintered spikes of pale wood round the rim.
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + r() * 0.3, hgt = 0.18 + r() * 0.4;
    k.atR(b.x + Math.cos(a) * R * 0.55, b.h - 0.27, b.z + Math.sin(a) * R * 0.55, Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25, () => k.cone(0, 0, 0, 0.12, hgt, 0xb8955e, { seg: 5, mat: 'rough' }));
  }
  k.part(new THREE.CircleGeometry(R * 0.7, 12), 0x8a6a40, b.x, b.h - 0.25, b.z, { rx: -Math.PI / 2, mat: 'rough' });
  for (let i = 0; i < 3; i++) {
    const a = r() * Math.PI * 2;
    k.cyl(b.x + Math.cos(a) * R * 0.92, 0.4 + r() * 0.8, b.z + Math.sin(a) * R * 0.92, 0.2, 0.05, 0xd8b884, { seg: 9, mat: 'satin' });
  }
  k.box(b.x - R * 0.3, 0.1, b.z - R * 0.85, R * 0.9, b.h * 0.6, 0.12, MOSS, { mat: 'rough' });
}

function log(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const alongX = b.w >= b.d, len = Math.max(b.w, b.d), rad = Math.min(b.w, b.d) / 2;
  k.at(b.x, rad, b.z, alongX ? 0 : Math.PI / 2, () => {
    k.rod(0, 0, 0, rad, len, shade(BARK, 0.95), { seg: 12, mat: 'rough' });
    for (const s of [-1, 1]) {
      k.part(new THREE.CircleGeometry(rad * 0.96, 12), 0xb8955e, s * (len / 2 + 0.005), 0, 0, { ry: s * Math.PI / 2, mat: 'rough' });
      k.part(new THREE.RingGeometry(rad * 0.3, rad * 0.36, 12), 0x8a6a40, s * (len / 2 + 0.01), 0, 0, { ry: s * Math.PI / 2, mat: 'rough' });
    }
    // Moss along the top, a broken branch stub, a few mushrooms.
    k.box(0, rad * 0.62, 0, len * 0.8, rad * 0.5, rad * 1.1, MOSS, { mat: 'rough' });
    k.box((r() - 0.5) * len * 0.5, rad * 0.4, rad * 0.8, 0.12, 0.5, 0.12, BARK, { rx: 0.9, mat: 'rough' });
    for (let i = 0; i < 3; i++) {
      const x = (r() - 0.5) * len * 0.7;
      k.cyl(x, -rad * 0.2, rad * 0.95, 0.03, 0.12, 0xe8e0d0, { seg: 5 });
      k.sphere(x, -rad * 0.2 + 0.13, rad * 0.95, 0.07, 0xc84030, { seg: 7, sy: 0.6, mat: 'satin' });
    }
  });
}

/** A walkable log bridge across the creek at (x, z): split logs, flat side up, along z. */
function logBridge(k: Kit, x: number, z: number, hw: number, hl: number, seed: number) {
  const r = rng(seed);
  const n = 3, rad = (hw * 2 * 0.98) / n / 2;
  for (let i = 0; i < n; i++) {
    const ox = x - hw + rad * (1 + 2 * i) + (r() - 0.5) * 0.04, len = hl * 2 + (r() - 0.5) * 0.5;
    // Half a cylinder lying along z, the cut face up just above the ground.
    const g = new THREE.CylinderGeometry(rad, rad, len, 10, 1, false, Math.PI / 2, Math.PI);
    k.part(g, shade(BARK, 0.9 + r() * 0.2), ox, 0.1, z, { rx: Math.PI / 2, rz: Math.PI, mat: 'rough' });
    k.box(ox, 0.09, z, rad * 1.85, 0.02, len, shade(0xa88a58, 0.85 + r() * 0.2), { mat: 'rough' }); // the cut face
    for (const s of [-1, 1]) k.part(new THREE.CircleGeometry(rad * 0.96, 10, 0, Math.PI), 0xb8955e, ox, 0.1, z + s * (len / 2 + 0.005), { ry: s > 0 ? 0 : Math.PI, rz: Math.PI, mat: 'rough' });
  }
  // Rope lashings near each end, and moss.
  for (const s of [-1, 1]) k.box(x, 0.06, z + s * (hl - 0.35), hw * 2 + 0.06, 0.1, 0.08, 0xc8b080, { mat: 'rough' });
  k.box(x + (r() - 0.5) * hw, 0.105, z + (r() - 0.5) * hl, 0.4, 0.015, 0.6, MOSS, { mat: 'rough' });
}

function mossRock(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  for (let i = 0; i < 3; i++) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const sx = b.w * (0.4 + r() * 0.1), sy = b.h * (0.55 + r() * 0.2), sz = b.d * (0.4 + r() * 0.1);
    g.scale(sx, sy, sz);
    const ox = (r() - 0.5) * b.w * 0.25, oz = (r() - 0.5) * b.d * 0.25;
    k.part(g, shade(0x80827c, 0.8 + r() * 0.3), b.x + ox, sy * 0.75, b.z + oz, { mat: 'rough', ry: r() * 3 });
    const cap = new THREE.SphereGeometry(1, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.32);
    cap.scale(sx * 0.95, sy * 0.95, sz * 0.95);
    k.part(cap, shade(MOSS, 0.9 + r() * 0.2), b.x + ox, sy * 0.78, b.z + oz, { mat: 'rough' });
  }
}

function fern(k: Kit, x: number, z: number, s: number, seed: number, mat: THREE.Material) {
  const r = rng(seed);
  const n = 6 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.4;
    k.atR(x, 0.05, z, 0, a, 0, () => k.box(0.32 * s, 0.12 * s, 0, 0.75 * s, 0.03, 0.2 * s, shade(0x4f8a34, 0.85 + r() * 0.3), { mat, rz: 0.5 }));
  }
}

export const forest: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const leafMat = windMat('matte', 0.006, 1.1);
  const fernMat = windMat('matte', 0.25, 2.2);

  // The creek: the sim's S curve (sim/maps CREEK), scaled with the map. You can't wade it.
  const cs = W / 42, half = CREEK.half * cs;
  const creek = (t: number) => { const x = -hx + t * W; return { x, z: CREEK.z(x, cs) }; };
  const wet = (x: number, z: number, m: number) => Math.abs(z - CREEK.z(x, cs)) < (half + m) * Math.sqrt(1 + CREEK.slope(x, cs) ** 2);
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0x62783e, [
      { color: 0x4a6232, n: 2400, size: [1, 4], alpha: 0.55 },
      { color: 0x7a6a40, n: 1400, size: [1, 3], alpha: 0.5 }, // leaf litter
      { color: 0xa87a3a, n: 500, size: [1, 2], alpha: 0.5 },
      { color: 0x6e8a44, n: 1400, size: [1, 3], alpha: 0.45 },
    ], 11);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    // A worn trail between the spawns.
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = css(0x8a7450, 0.65); g.lineWidth = (1.6 / W) * w;
    g.beginPath(); g.moveTo(px(-hx), pz(0.5)); g.bezierCurveTo(px(-8), pz(8), px(-4), pz(-9), px(0), pz(-1.5)); g.bezierCurveTo(px(4), pz(9), px(8), pz(-8), px(hx), pz(-0.5)); g.stroke();
    // Creek bed: a damp dark band under the water.
    g.strokeStyle = css(0x3c4a2c, 0.9); g.lineWidth = ((2 * half + 0.7) / W) * w;
    g.beginPath();
    for (let i = 0; i <= 60; i++) { const p = creek(i / 60); if (i) g.lineTo(px(p.x), pz(p.z)); else g.moveTo(px(p.x), pz(p.z)); }
    g.stroke();
  });
  group.add(floorMesh(W, D, tex));
  const outside = floorMesh(220, 220, canvasTex(256, 256, (g, w, h) => speckle(g, w, h, 0x3e5430, [{ color: 0x34482a, n: 900, size: [2, 5], alpha: 0.6 }, { color: 0x5e5a36, n: 600, size: [1, 3], alpha: 0.5 }], 6), [26, 26]), 0xffffff, 1, -0.03);
  group.add(outside);

  // Water: a ribbon along the creek, its ripples drifting downstream.
  const waterTex = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = 'rgba(120,170,190,0.0)'; g.fillRect(0, 0, w, h);
    const r = rng(4);
    for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(230,245,255,${0.15 + r() * 0.3})`; g.lineWidth = 1.5; g.beginPath(); const y = r() * h, x = r() * w; g.moveTo(x, y); g.quadraticCurveTo(x + 10, y - 3, x + 20, y); g.stroke(); }
  }, [14, 1]);
  {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 80; i++) { const p = creek(i / 80); pts.push(new THREE.Vector3(p.x, 0.03, p.z)); }
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l, nz = dx / l;
      pos.push(pts[i].x + nx * half, 0.03, pts[i].z + nz * half, pts[i].x - nx * half, 0.03, pts[i].z - nz * half);
      uv.push(i / 80, 0, i / 80, 1);
      if (i) { const o = (i - 1) * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const water = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x5a9ab0, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    water.receiveShadow = true;
    group.add(water);
    const ripples = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: waterTex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    ripples.position.y = 0.005;
    group.add(ripples);
    // Pebbles along the banks.
    const r = rng(8);
    for (let i = 0; i < 90; i++) {
      const p = creek(r()), s = r() < 0.5 ? 1 : -1;
      if (CREEK.bridges.some((b) => Math.abs(p.x - b * cs) < (CREEK.bridgeHalf + 0.2) * cs)) continue;
      kit.sphere(p.x + s * (0.9 + r() * 0.4) * 0.3, 0.03, p.z + s * (half + r() * 0.4), 0.07 + r() * 0.09, shade(0x9a9890, 0.8 + r() * 0.4), { seg: 5, sy: 0.5, shadow: false });
    }
    // Reeds along the banks.
    for (let i = 0; i < (low ? 30 : 70); i++) {
      const p = creek(r()), s = r() < 0.5 ? 1 : -1;
      if (CREEK.bridges.some((b) => Math.abs(p.x - b * cs) < (CREEK.bridgeHalf + 0.4) * cs)) continue;
      const z = p.z + s * (half + 0.05 + r() * 0.25) * Math.sqrt(1 + CREEK.slope(p.x, cs) ** 2);
      for (let j = 0; j < 4; j++) kit.box(p.x + (r() - 0.5) * 0.3, 0, z + (r() - 0.5) * 0.2, 0.03, 0.4 + r() * 0.4, 0.03, shade(0x6a8a3a, 0.8 + r() * 0.3), { mat: fernMat, shadow: false, rx: (r() - 0.5) * 0.4, rz: (r() - 0.5) * 0.4 });
    }
    // The bridges: split logs laid flat side up across the water, lashed together, ends dug into the banks.
    CREEK.bridges.forEach((b, i) => logBridge(kit, b * cs, CREEK.z(b * cs, cs), CREEK.bridgeHalf * cs, (half + 0.55) * Math.sqrt(1 + CREEK.slope(b * cs, cs) ** 2) + 0.35, 700 + i));
    (waterTex as THREE.Texture & { tick?: (t: number) => void }).tick = (t) => { waterTex.offset.x = -t * 0.12; };
  }

  // The giant: a solid trunk (never fades) and a crown high above that goes see-through over you.
  // The base stays solid (it's the cover); the trunk above it and the crown fade when they'd hide someone.
  ctx.boxes('giant').forEach((b, i) => {
    const trunk = ctx.sub();
    giantTrunk(kit, trunk.kit, b, 300 + i);
    trunk.kit.flush();
    ctx.occluder(trunk.obj, b, 9.5);
    const crown = ctx.sub();
    giantCrown(crown.kit, b, 310 + i, leafMat);
    crown.kit.flush();
    ctx.occluder(crown.obj, { x: b.x, z: b.z, w: 10, d: 10 }, 15);
  });
  ctx.boxes('snag').forEach((b, i) => snag(kit, b, 640 + i));
  // Brush: thick tall grass and ferns, swaying, that you can crouch in (see sim concealed()).
  {
    const grass = windMat('matte', 0.09, 1.7);
    const r = rng(77);
    for (const b of arena.brush ?? []) {
      const n = Math.round(b.w * b.d * (low ? 22 : 40));
      for (let i = 0; i < n; i++) {
        // Denser in the middle, ragged at the edges.
        const u = (r() + r() - 1) * 0.55 + (r() - 0.5) * 0.45, v = (r() + r() - 1) * 0.55 + (r() - 0.5) * 0.45;
        const x = b.x + u * b.w, z = b.z + v * b.d;
        const edge = Math.max(Math.abs(u) * 2, Math.abs(v) * 2);
        const hgt = b.h * (1.05 - edge * 0.45) * (0.75 + r() * 0.45);
        const c = shade([0x5a8a34, 0x6e9a3a, 0x4a7a2e, 0x8a9a44][Math.floor(r() * 4)], 0.8 + r() * 0.35);
        kit.atR(x, 0, z, (r() - 0.5) * 0.5, r() * Math.PI, (r() - 0.5) * 0.5, () => kit.box(0, 0, 0, 0.07, hgt, 0.03, c, { mat: grass, shadow: false }));
      }
      // A few ferns and seed heads poking out.
      for (let i = 0; i < 5; i++) fern(kit, b.x + (r() - 0.5) * b.w * 0.8, b.z + (r() - 0.5) * b.d * 0.8, 1.2 + r() * 0.4, 950 + i, fernMat);
      for (let i = 0; i < 8; i++) {
        const x = b.x + (r() - 0.5) * b.w * 0.8, z = b.z + (r() - 0.5) * b.d * 0.8, hgt = b.h * (1 + r() * 0.2);
        kit.box(x, 0, z, 0.03, hgt, 0.03, 0x9aa04a, { mat: grass, shadow: false });
        kit.box(x, hgt, z, 0.06, 0.22, 0.06, 0xc8b060, { mat: grass, shadow: false });
      }
    }
  }
  ctx.boxes('log', 'logv').forEach((b, i) => log(kit, b, 500 + i));
  ctx.boxes('rock', 'boulder').forEach((b, i) => mossRock(kit, b, 600 + i));

  // Ferns, mushrooms and flowers scattered where nobody's cover is.
  const r = rng(21);
  for (let i = 0; i < (low ? 40 : 80); i++) {
    const x = (r() * 2 - 1) * (hx - 0.6), z = (r() * 2 - 1) * (hz - 0.6);
    if (arena.boxes.some((b) => Math.abs(b.x - x) < b.w / 2 + 0.6 && Math.abs(b.z - z) < b.d / 2 + 0.6)) continue;
    if (wet(x, z, 0.4)) continue;
    if (r() < 0.55) fern(kit, x, z, 0.6 + r() * 0.5, 900 + i, fernMat);
    else kit.sphere(x, 0.05, z, 0.06, [0xf0e070, 0xe8e8f0, 0xc070d0][i % 3], { seg: 5, shadow: false });
  }
  // The wood all around: dense trees just outside the clearing, ferns and boulders on the edge.
  for (let i = 0; i < (low ? 70 : 120); i++) {
    const side = i % 4, t = r() * 2 - 1, depth = 1.5 + r() * 14;
    const x = side < 2 ? t * (hx + 12) : (side === 2 ? -1 : 1) * (hx + depth);
    const z = side < 2 ? (side === 0 ? -1 : 1) * (hz + depth) : t * (hz + 12);
    const near = side === 1 || side === 3;
    if (near && depth < 9) continue; // the camera side stays open: nothing tall in front of the clearing
    const autumn = r() < 0.22;
    tree(kit, x, z, near ? 4 + r() * 2 : 7 + r() * 5, 2000 + i, { pine: !autumn && r() < 0.45, leaf: autumn ? shade(r() < 0.5 ? 0xc88a2a : 0xb8562a, 0.8 + r() * 0.3) : shade(0x3f6a2e, 0.75 + r() * 0.4), trunk: BARK, leafMat });
  }
  for (let i = 0; i < 46; i++) {
    const side = i % 4, t = r() * 2 - 1;
    const x = side < 2 ? t * hx : (side === 2 ? -1 : 1) * (hx + 0.4 + r() * 0.8);
    const z = side < 2 ? (side === 0 ? -1 : 1) * (hz + 0.4 + r() * 0.8) : t * hz;
    if (r() < 0.6) fern(kit, x, z, 0.9 + r() * 0.6, 4000 + i, fernMat);
    else mossRock(kit, { x, z, w: 0.7 + r() * 0.8, d: 0.6 + r() * 0.7, h: 0.4 + r() * 0.4 }, 4100 + i);
  }

  // Shafts of sunlight slanting through the canopy.
  const shafts: THREE.Mesh[] = [];
  for (let i = 0; i < 7; i++) {
    const m = beamCone(16, 1.6 + r() * 1.4, 0xfff0c0, 0.07);
    m.position.set((r() * 2 - 1) * hx * 0.9, 14, (r() * 2 - 1) * hz * 0.9);
    m.rotation.set(0.25, 0, -0.35);
    group.add(m);
    shafts.push(m);
  }

  // Falling leaves.
  const N = low ? 40 : 90;
  const leafGeo = new THREE.PlaneGeometry(0.14, 0.1);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 1 }), N);
  const lf = Array.from({ length: N }, (_, i) => ({ x: (r() * 2 - 1) * hx, y: r() * 7, z: (r() * 2 - 1) * hz, s: 0.4 + r() * 0.6, ph: r() * 6, c: [0xc8902a, 0xa85a20, 0x8aa030, 0xd8b040][i % 4] }));
  lf.forEach((l, i) => leaves.setColorAt(i, new THREE.Color(l.c)));
  group.add(leaves);
  // Butterflies.
  const flies = Array.from({ length: 5 }, (_, i) => {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: [0xf0c030, 0xffffff, 0x60a0f0][i % 3], side: THREE.DoubleSide });
    const wl = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.12), mat); wl.position.x = -0.08; wl.rotation.x = -Math.PI / 2;
    const wr = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.12), mat); wr.position.x = 0.08; wr.rotation.x = -Math.PI / 2;
    const pl = new THREE.Group(); pl.add(wl); const pr = new THREE.Group(); pr.add(wr);
    g.add(pl, pr);
    group.add(g);
    return { g, pl, pr, cx: (r() * 2 - 1) * hx * 0.8, cz: (r() * 2 - 1) * hz * 0.8, ph: r() * 9 };
  });

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
  return {
    look: { bg: 0xa8b894, fog: [0x9aac88, 50, 115], hemi: [0xf4f0d8, 0x40482a, 1.2], sun: [0xffe6b8, 2.7], sunPos: [-14, 24, 10], exposure: 1.05 },
    update: (f) => {
      tickWind(f.time);
      (waterTex as THREE.Texture & { tick?: (t: number) => void }).tick?.(f.time);
      shafts.forEach((m, i) => { (m.material as THREE.ShaderMaterial).uniforms.uOpacity.value = 0.05 + 0.03 * Math.sin(f.time * 0.4 + i * 1.7); });
      lf.forEach((l, i) => {
        l.y -= f.dt * 0.55 * l.s;
        if (l.y < 0.02) { l.y = 7; l.x = (r() * 2 - 1) * hx; l.z = (r() * 2 - 1) * hz; }
        v.set(l.x + Math.sin(f.time * 1.3 + l.ph) * 0.6, l.y, l.z + Math.cos(f.time * 1.1 + l.ph) * 0.4);
        q.setFromEuler(e.set(f.time * 2 + l.ph, l.ph, f.time * 1.5));
        leaves.setMatrixAt(i, m4.compose(v, q, sc));
      });
      leaves.instanceMatrix.needsUpdate = true;
      for (const b of flies) {
        const t = f.time * 0.4 + b.ph;
        b.g.position.set(b.cx + Math.sin(t) * 3, 0.9 + Math.sin(t * 3.1) * 0.3, b.cz + Math.sin(t * 0.7) * 2.2);
        b.g.rotation.y = -t;
        const flap = Math.sin(f.time * 22 + b.ph) * 0.9;
        b.pl.rotation.z = flap; b.pr.rotation.z = -flap;
      }
    },
  };
};
