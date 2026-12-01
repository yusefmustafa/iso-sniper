import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { canvasTex, floorMesh, glowSprite, Kit, lightPool, rng, speckle } from './kit';
import { carBody, drum, shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Firing Range: a night-time live-fire range in a near-future army (yusef, 2026-12-01: darker, an
 * advanced-warfare look for the intro map). Every Blitz starts here (yusef,
 * 2026-11-30). The field is the Arena's layout dressed in sandbags, Hesco walls, ammo crates and
 * fuel drums; painted lanes run up the dirt to an earth berm where pop-up targets drop and spring
 * back. The range tower, tents and a parked truck sit off the far edges; shooting benches line
 * the near edge.
 */

const SAND = [0x5a5a52, 0x52534c, 0x605f56, 0x4a4b45, 0x67665c]; // charcoal ballistic bags
const OLIVE = 0x2e3430; // gunmetal crates
const CYAN = 0x38e0ff;

/** A low-poly sandbag: a squashed lump, `len` long along x in the kit frame. */
function bag(k: Kit, x: number, y: number, z: number, len: number, ry: number, color: number, low: boolean) {
  if (low) { k.box(x, y, z, len, 0.19, 0.34, color, { mat: 'rough', ry }); return; }
  const g = new THREE.SphereGeometry(1, 8, 5);
  g.scale(len / 2, 0.11, 0.19);
  k.part(g, color, x, y + 0.1, z, { mat: 'rough', ry });
}

/** A sandbag wall filling a box: courses of bags round the outside, staggered, a full layer on top. */
function sandbags(k: Kit, b: Box, seed: number, low: boolean) {
  const r = rng(seed);
  const BAG = 0.62, BH = 0.2;
  const rows = Math.max(1, Math.round(b.h / BH));
  const hx = b.w / 2, hz = b.d / 2;
  k.box(b.x, 0, b.z, b.w - 0.12, b.h - 0.05, b.d - 0.12, 0x34352f, { mat: 'rough' }); // the fill behind the bags
  const col = () => shade(SAND[Math.floor(r() * SAND.length)], 0.92 + r() * 0.16);
  for (let row = 0; row < rows; row++) {
    const y = row * BH, off = row % 2 ? BAG / 2 : 0;
    if (row === rows - 1) {
      // Top course: bags across the whole top.
      const along = b.w >= b.d;
      const L = along ? b.w : b.d, S = along ? b.d : b.w;
      const nS = Math.max(1, Math.round(S / 0.36));
      for (let j = 0; j < nS; j++) {
        const s = -S / 2 + (j + 0.5) * (S / nS);
        for (let u = -L / 2 + BAG / 2 + (j % 2 ? 0.15 : 0); u <= L / 2 - BAG / 2 + 0.05; u += BAG * 0.96) {
          const jit = (r() - 0.5) * 0.06;
          if (along) bag(k, b.x + u + jit, y, b.z + s, BAG, (r() - 0.5) * 0.12, col(), low);
          else bag(k, b.x + s, y, b.z + u + jit, BAG, Math.PI / 2 + (r() - 0.5) * 0.12, col(), low);
        }
      }
      continue;
    }
    // Long faces along x, short faces along z.
    for (let u = -hx + BAG / 2 - off; u < hx; u += BAG * 0.96) {
      const cx = Math.max(-hx + BAG / 2, Math.min(hx - BAG / 2, u));
      for (const sz of [-1, 1]) bag(k, b.x + cx, y, b.z + sz * (hz - 0.17), BAG, (r() - 0.5) * 0.1, col(), low);
    }
    for (let u = -hz + BAG / 2 + 0.34 - off; u < hz - 0.34; u += BAG * 0.96) {
      const cz = Math.max(-hz + 0.34 + BAG / 2, Math.min(hz - 0.34 - BAG / 2, u));
      if (hz * 2 - 0.68 < BAG * 0.6) break;
      for (const sx of [-1, 1]) bag(k, b.x + sx * (hx - 0.17), y, b.z + cz, BAG, Math.PI / 2 + (r() - 0.5) * 0.1, col(), low);
    }
  }
}

/** Hesco bastions: wire-mesh baskets lined with tan cloth and filled with dirt, a row of cells. */
function hesco(k: Kit, b: Box) {
  const along = b.w >= b.d;
  const L = along ? b.w : b.d, S = along ? b.d : b.w;
  const n = Math.max(1, Math.round(L / 1.0)), cell = L / n;
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    for (let i = 0; i < n; i++) {
      const cx = -L / 2 + (i + 0.5) * cell;
      k.box(cx, 0, 0, cell - 0.04, b.h - 0.02, S - 0.04, i % 2 ? 0x4e5248 : 0x565a50, { mat: 'rough' });
      k.box(cx, b.h - 0.06, 0, cell - 0.12, 0.1, S - 0.12, 0x2e2a24, { mat: 'rough' }); // the dirt fill
      // The mesh: thin wires on every face.
      for (let y = 0.2; y < b.h; y += 0.26) {
        for (const sz of [-1, 1]) k.box(cx, y, sz * (S / 2 - 0.01), cell - 0.02, 0.025, 0.02, 0x7a8088, { mat: 'metal', shadow: false });
      }
      for (let u = -cell / 2 + 0.02; u <= cell / 2; u += cell / 4) {
        for (const sz of [-1, 1]) k.box(cx + u, 0, sz * (S / 2 - 0.01), 0.025, b.h, 0.02, 0x7a8088, { mat: 'metal', shadow: false });
      }
    }
    for (const sx of [-1, 1]) for (let y = 0.2; y < b.h; y += 0.26) k.box(sx * (L / 2 - 0.01), y, 0, 0.02, 0.025, S - 0.02, 0x7a8088, { mat: 'metal', shadow: false });
  });
}

/** Olive ammo crates stacked two high, with yellow stencil bands. */
function ammo(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const tiers = 2, th = b.h / tiers;
  const nx = Math.max(1, Math.round(b.w / 1.0)), nz = Math.max(1, Math.round(b.d / 1.3));
  const cw = b.w / nx, cd = b.d / nz;
  for (let t = 0; t < tiers; t++) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = b.x - b.w / 2 + (i + 0.5) * cw, z = b.z - b.d / 2 + (j + 0.5) * cd;
    const c = shade(OLIVE, 0.88 + r() * 0.2);
    k.at(x, t * th, z, (r() - 0.5) * (t ? 0.08 : 0.03), () => {
      k.box(0, 0, 0, cw - 0.06, th - 0.02, cd - 0.06, c, { mat: 'rough' });
      k.box(0, th - 0.06, 0, cw - 0.02, 0.05, cd - 0.02, shade(c, 0.78), { mat: 'rough' }); // lid rim
      for (const sx of [-1, 1]) k.box(sx * (cw / 2 - 0.03), th * 0.55, 0, 0.012, 0.05, cd * 0.7, CYAN, { mat: 'glow', shadow: false }); // status strip
      for (const sz of [-1, 1]) {
        k.box(0, th * 0.55, sz * (cd / 2 - 0.03), cw * 0.7, 0.05, 0.012, CYAN, { mat: 'glow', shadow: false });
        k.box(0, th * 0.75, sz * (cd / 2 - 0.02), 0.18, 0.05, 0.05, 0x3a3e30, { mat: 'metal' }); // handle
      }
    });
  }
}

/** Fuel drums on a pallet, two tiers. */
function drums(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  k.box(b.x, 0, b.z, b.w - 0.05, 0.12, b.d - 0.05, 0x2a2b2a, { mat: 'rough' });
  const dh = (b.h - 0.12) / 2, rr = Math.min(b.w, b.d) / 4 - 0.03;
  for (let t = 0; t < 2; t++) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const col = [0x2c3230, 0x343a36, 0x262a28, 0x6a1c1a][Math.floor(r() * 4)];
    k.at(b.x + sx * (b.w / 4 - 0.02), 0.12 + t * dh, b.z + sz * (b.d / 4 - 0.02), 0, () => drum(k, 0, 0, rr, dh - 0.01, col, r() < 0.3));
  }
}

/** A cross-section (pairs of [z, y]) extruded `len` along x, centered on x. */
function prism(k: Kit, x: number, z: number, len: number, profile: [number, number][], color: number, mat: 'rough' | 'matte' = 'rough') {
  const shape = new THREE.Shape(profile.map(([pz, py]) => new THREE.Vector2(-pz, py)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false });
  g.rotateY(Math.PI / 2);
  g.translate(-len / 2, 0, 0);
  k.part(g, color, x, 0, z, { mat });
}

/** A paper silhouette target with scoring rings (one shared texture). */
let targetTex: THREE.Texture | null = null;
export function targetMaterial() {
  targetTex ??= canvasTex(128, 192, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#d8c79a';
    g.beginPath(); g.ellipse(w / 2, h * 0.16, w * 0.16, h * 0.13, 0, 0, Math.PI * 2); g.fill(); // head
    g.beginPath(); g.moveTo(w * 0.3, h * 0.3); g.lineTo(w * 0.7, h * 0.3); g.lineTo(w * 0.96, h * 0.52); g.lineTo(w * 0.96, h); g.lineTo(w * 0.04, h); g.lineTo(w * 0.04, h * 0.52); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(30,30,30,0.85)'; g.lineWidth = 3;
    for (const rr of [0.1, 0.2, 0.3]) { g.beginPath(); g.ellipse(w / 2, h * 0.62, w * rr * 1.2, h * rr * 0.8, 0, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = '#b02a20'; g.beginPath(); g.ellipse(w / 2, h * 0.62, w * 0.05, h * 0.035, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(30,30,30,0.8)'; for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(w * (0.35 + ((i * 37) % 30) / 100), h * (0.45 + ((i * 53) % 35) / 100), 2.2, 0, Math.PI * 2); g.fill(); } // holes
  });
  // Holo targets: they glow cyan in the dark.
  const m = new THREE.MeshBasicMaterial({ map: targetTex, color: 0x7ff0ff, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, toneMapped: false });
  m.userData.shared = true;
  return m;
}

/** A flag that flutters: a plane whose vertices ripple away from the pole (animated in update). */
function flag(group: THREE.Group, x: number, y: number, z: number, w: number, h: number, color: number) {
  const g = new THREE.PlaneGeometry(w, h, 12, 2);
  g.translate(w / 2, 0, 0);
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.8 }));
  mesh.position.set(x, y, z);
  mesh.rotation.y = 0.5;
  mesh.castShadow = true;
  group.add(mesh);
  const base = Float32Array.from(g.attributes.position.array as Float32Array);
  return (t: number) => {
    const p = g.attributes.position.array as Float32Array;
    for (let i = 0; i < p.length; i += 3) {
      const u = base[i] / w;
      p[i + 2] = Math.sin(t * 6 - u * 7 + base[i + 1] * 1.5) * 0.12 * u;
      p[i + 1] = base[i + 1] - u * u * 0.08;
    }
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
  };
}

export const range: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const r = rng(404);

  // The field: packed dirt and gravel, tyre tracks, painted lanes running up to the berm, a
  // yellow firing line along the near edge with the lane numbers.
  const LANES = 8, laneW = W / LANES;
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0x2c3034, [
      { color: 0x24272b, n: 3200, size: [1, 5], alpha: 0.5 },
      { color: 0x3a3e43, n: 2400, size: [1, 3], alpha: 0.5 },
      { color: 0x1c1e21, n: 900, size: [1, 2], alpha: 0.6 },
    ], 17);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    // Concrete slabs.
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
    for (let x = -hx; x <= hx; x += 4) { g.beginPath(); g.moveTo(px(x), 0); g.lineTo(px(x), h); g.stroke(); }
    for (let z = -hz; z <= hz; z += 4) { g.beginPath(); g.moveTo(0, pz(z)); g.lineTo(w, pz(z)); g.stroke(); }
    const rr = rng(9);
    // Worn patches and tyre tracks.
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(10,12,14,${0.08 + rr() * 0.1})`; g.beginPath(); g.ellipse(rr() * w, rr() * h, 20 + rr() * 60, 8 + rr() * 30, rr() * 3, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = 'rgba(8,10,12,0.3)'; g.lineWidth = (0.28 / W) * w;
    for (const zz of [-2.6, -1.4]) { g.beginPath(); g.moveTo(0, pz(zz)); g.bezierCurveTo(w * 0.3, pz(zz + 3), w * 0.6, pz(zz - 4), w, pz(zz + 1)); g.stroke(); }
    // Lane lines (chalk), the firing line, the numbers.
    g.strokeStyle = 'rgba(56,224,255,0.5)'; g.lineWidth = (0.12 / W) * w; g.setLineDash([(1.2 / W) * w, (0.6 / W) * w]);
    for (let i = 1; i < LANES; i++) { g.beginPath(); g.moveTo(px(-hx + i * laneW), pz(-hz + 0.4)); g.lineTo(px(-hx + i * laneW), pz(hz - 1.6)); g.stroke(); }
    g.setLineDash([]);
    g.fillStyle = 'rgba(255,170,40,0.8)'; g.fillRect(0, pz(hz - 1.6), w, (0.22 / D) * h);
    g.font = `900 ${Math.round((0.9 / D) * h)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < LANES; i++) { g.fillStyle = 'rgba(56,224,255,0.7)'; g.fillText(String(i + 1), px(-hx + (i + 0.5) * laneW), pz(hz - 0.75)); }
    // Distance markers up the lanes.
    g.font = `800 ${Math.round((0.45 / D) * h)}px system-ui, sans-serif`;
    for (const [zz, label] of [[hz - 7, '25'], [hz - 13, '50'], [hz - 19, '75']] as const) {
      g.fillStyle = 'rgba(56,224,255,0.35)';
      for (let i = 0; i < LANES; i += 2) g.fillText(`${label}m`, px(-hx + (i + 0.5) * laneW), pz(zz));
    }
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 0.96));
  // The land around: dry scrub.
  group.add(floorMesh(260, 260, canvasTex(256, 256, (g, w, h) => speckle(g, w, h, 0x1e2124, [
    { color: 0x16181a, n: 900, size: [1, 4], alpha: 0.5 }, { color: 0x2a2e30, n: 700, size: [1, 3], alpha: 0.5 },
  ], 4), [40, 40]), 0xffffff, 1, -0.02));

  // The edge: wooden stakes and a yellow and black rope, low enough to see over.
  const stakes = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2.5));
    for (let i = 0; i <= n; i++) kit.box(x0 + ((x1 - x0) * i) / n, 0, z0 + ((z1 - z0) * i) / n, 0.08, 0.62, 0.08, 0x3a3e44, { mat: 'metal' });
    kit.at((x0 + x1) / 2, 0.52, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0), () => {
      for (let u = -len / 2; u < len / 2 - 0.01; u += 0.5) kit.rod(u + 0.25, 0, 0, 0.02, 0.5, Math.round((u + len) / 0.5) % 2 ? 0xffaa28 : 0x1a1a1a, { seg: 5, shadow: false, mat: 'glow' });
    });
  };
  const e = 0.25;
  stakes(-hx - e, -hz - e, hx + e, -hz - e); stakes(-hx - e, hz + e, hx + e, hz + e);
  stakes(-hx - e, -hz - e, -hx - e, hz + e); stakes(hx + e, -hz - e, hx + e, hz + e);

  // Cover.
  ctx.boxes('bunker', 'sandbags').forEach((b, i) => sandbags(kit, b, 30 + i, low));
  ctx.boxes('hesco').forEach((b) => hesco(kit, b));
  ctx.boxes('ammo').forEach((b, i) => ammo(kit, b, 50 + i));
  ctx.boxes('drums').forEach((b, i) => drums(kit, b, 60 + i));

  // The berm behind the far edge: an earth backstop, with steel plates and a few scrub bushes.
  prism(kit, 0, -hz - 1.6, W + 46, [[0, 0], [-2.4, 3.2], [-5.2, 3.4], [-8.4, 0]], 0x2a2724);
  prism(kit, 0, -hz - 1.3, W + 46, [[0, 0], [-0.6, 0.35], [-1.0, 0.0]], 0x23211e);
  for (let i = 0; i < 26; i++) {
    const x = -hx - 20 + r() * (W + 40), s = 0.35 + r() * 0.4;
    kit.sphere(x, 3.25, -hz - 4.4 + (r() - 0.5) * 2, s, shade(0x2a3026, 0.8 + r() * 0.4), { seg: 6, sy: 0.6, mat: 'matte' });
  }
  for (let i = 0; i < 6; i++) {
    const x = -hx + 3 + i * 6.8;
    kit.box(x, 0, -hz - 3.2, 0.08, 1.55, 0.08, 0x3a3a3a, { mat: 'metal' });
    kit.part(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 16), 0xe8e4dc, x, 1.75, -hz - 3.15, { rx: Math.PI / 2, mat: 'satin' });
  }

  // Pop-up targets, one per lane, just past the far edge. Each drops when "hit" and springs back.
  // The Practice Range has real ones you can shoot instead (render/rangeTargets.ts).
  const tmat = targetMaterial();
  const targets = Array.from({ length: arena.map === 'yard' ? 0 : LANES }, (_, i) => {
    const s = ctx.sub();
    s.kit.box(0, 0, 0, 1.0, 0.22, 0.3, 0x5a5e5a, { mat: 'metal' }); // the lifter
    for (const sx of [-1, 1]) s.kit.box(sx * 0.38, 0.18, 0, 0.06, 1.0, 0.04, 0x3a3e44, { mat: 'metal' });
    s.kit.box(0, 0.22, 0.16, 0.8, 0.03, 0.02, CYAN, { mat: 'glow', shadow: false }); // projector edge
    s.kit.flush();
    const pivot = new THREE.Group();
    pivot.position.y = 0.2;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 1.3), tmat);
    board.position.set(0, 0.7, 0.03);
    board.castShadow = true;
    pivot.add(board);
    s.obj.add(pivot);
    s.obj.position.set(-hx + (i + 0.5) * laneW, 0, -hz - 0.9);
    return { pivot, up: 1, want: 1, t: 1 + r() * 6 };
  });

  // The range tower at the far left: legs, a cab with windows, stairs, a red range flag on top.
  const T = { x: -hx - 6.5, z: -hz + 4 };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.box(T.x + sx * 1.3, 0, T.z + sz * 1.3, 0.22, 3.2, 0.22, 0x3a3e44, { mat: 'metal' });
  kit.box(T.x, 3.2, T.z, 3.4, 0.2, 3.4, 0x2a2e34, { mat: 'metal' });
  kit.box(T.x, 3.4, T.z, 3.0, 2.0, 3.0, 0x3a4048, { mat: 'satin' });
  for (const [dx, dz, ry] of [[1.51, 0, 0], [0, 1.51, Math.PI / 2], [0, -1.51, Math.PI / 2]] as const) {
    kit.at(T.x + dx, 4.3, T.z + dz, ry, () => kit.box(0, 0, 0, 0.04, 0.8, 2.4, 0x7fe8ff, { mat: 'glow' }));
  }
  prism(kit, T.x, T.z, 3.6, [[1.9, 5.4], [0, 6.3], [-1.9, 5.4]], 0x22262c, 'matte');
  for (let i = 0; i < 9; i++) kit.box(T.x + 1.9 + i * 0.32, 3.1 - i * 0.34, T.z + 1.5, 0.3, 0.06, 0.9, 0x3a3e44, { mat: 'metal' });
  kit.box(T.x - 1.0, 6.0, T.z - 1.0, 0.07, 3.2, 0.07, 0xc8ccd0, { mat: 'metal' });
  const flutters = [flag(group, T.x - 1.0, 8.75, T.z - 1.0, 1.5, 0.9, 0xd0221c)];
  kit.part(new THREE.ConeGeometry(0.22, 0.45, 10, 1, true), 0x8a8e94, T.x + 1.4, 6.0, T.z + 1.4, { rz: -1.2, mat: 'metal' }); // loudspeaker
  kit.part(new THREE.ConeGeometry(0.22, 0.45, 10, 1, true), 0x8a8e94, T.x + 1.4, 6.0, T.z - 1.2, { rz: -1.2, ry: -0.6, mat: 'metal' });
  kit.box(T.x, 5.4, T.z + 1.52, 2.0, 0.42, 0.04, 0xffaa28, { mat: 'glow' }); // RANGE CONTROL sign
  // The red flag on the middle bunker: the range is hot.
  const mid = ctx.boxes('bunker')[0];
  if (mid) {
    kit.box(mid.x + 0.9, mid.h, mid.z - 0.9, 0.06, 2.0, 0.06, 0xc8ccd0, { mat: 'metal' });
    flutters.push(flag(group, mid.x + 0.9, mid.h + 1.75, mid.z - 0.9, 0.9, 0.55, 0xd0221c));
  }

  // Tents and a truck off the left edge.
  const tent = (x: number, z: number, len: number, wid: number, ry: number) => kit.at(x, 0, z, ry, () => {
    kit.box(0, 0, 0, len, 1.1, wid, 0x2e3430, { mat: 'matte' });
    prism(kit, 0, 0, len, [[wid / 2 + 0.15, 1.05], [0, 2.5], [-wid / 2 - 0.15, 1.05]], 0x2a302c, 'matte');
    kit.box(len / 2 + 0.01, 0, 0, 0.02, 1.6, 1.0, 0xffb860, { mat: 'glow' }); // the door, lit inside
  });
  tent(-hx - 6, 5.2, 5, 3.4, Math.PI / 2);
  tent(-hx - 11, -3.5, 6, 3.6, 0);
  kit.at(-hx - 12.5, 0, 6.5, 0.4, () => carBody(kit, 4.8, 2.3, 0x2c3230, { tall: 1.4 }));
  for (let i = 0; i < 5; i++) kit.at(-hx - 3 - r() * 2, 0, 9 + r() * 4, r() * 3, () => drum(kit, 0, 0, 0.3, 0.9, 0x2c3230));

  // Floodlights on the far corners.
  const lamps: THREE.Sprite[] = [];
  for (const [x, z] of [[-hx - 2.5, -hz - 2.5], [hx + 3, -hz - 9.5]] as const) {
    kit.box(x, 0, z, 0.18, 7.2, 0.18, 0x7a7e84, { mat: 'metal' });
    kit.box(x, 7.2, z, 1.6, 0.6, 0.3, 0x3a3e44, { mat: 'metal', ry: -0.7 });
    for (const s of [-0.45, 0.15]) kit.box(x + s * 0.7, 7.25, z + s * 0.7 + 0.1, 0.5, 0.45, 0.06, 0xfff4d0, { mat: 'glow', ry: -0.7, shadow: false });
    const sp = glowSprite(x, 7.5, z + 0.3, 3.2, 0xdff4ff, 0.6);
    group.add(sp); lamps.push(sp);
  }

  // Floodlit field: soft pools of light, cyan marker lights on the cover, red beacons blinking.
  group.add(lightPool(-8, -5, 12, 0xcfe4ff, 0.1), lightPool(9, 5, 12, 0xcfe4ff, 0.1), lightPool(0, 0, 9, 0xcfe4ff, 0.07));
  for (const b of ctx.boxes('hesco', 'drums', 'bunker', 'sandbags')) group.add(glowSprite(b.x, b.h + 0.08, b.z, 0.5, CYAN, 0.7));
  const beacons = [glowSprite(T.x, 6.5, T.z, 1.2, 0xff2a2a, 0.1), glowSprite(-hx - 2.5, 7.9, -hz - 2.5, 1.0, 0xff2a2a, 0.1), glowSprite(hx + 3, 7.9, -hz - 9.5, 1.0, 0xff2a2a, 0.1)];
  for (const b of beacons) group.add(b);

  // The near edge: a bench and a sandbag rest in every lane, spent brass, low concertina wire beyond.
  for (let i = 0; i < LANES; i++) {
    const x = -hx + (i + 0.5) * laneW, z = hz + 1.7;
    kit.box(x, 0.7, z, 1.6, 0.08, 0.7, 0x3a3e44, { mat: 'metal' });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.box(x + sx * 0.7, 0, z + sz * 0.28, 0.07, 0.7, 0.07, 0x26292d, { mat: 'metal' });
    bag(kit, x - 0.2, 0.78, z - 0.1, 0.5, 0.1, SAND[i % SAND.length], low);
    if (!low) for (let k = 0; k < 6; k++) kit.cyl(x + (r() - 0.5) * 2.2, 0.01, hz + 0.6 + r() * 2, 0.012, 0.05, 0xd8a83a, { seg: 5, rz: Math.PI / 2, ry: r() * 3, mat: 'metal', shadow: false });
  }
  const wireAt = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / (low ? 0.5 : 0.3));
    const ry = Math.atan2(-(z1 - z0), x1 - x0);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      kit.part(new THREE.TorusGeometry(0.42, 0.012, 3, 10), 0x6a6e74, x0 + (x1 - x0) * t, 0.4, z0 + (z1 - z0) * t, { ry: ry + Math.PI / 2 + (i % 2 ? 0.25 : -0.25), mat: 'metal', shadow: false });
    }
  };
  wireAt(-hx - 4, hz + 4.2, hx + 4, hz + 4.2);
  wireAt(hx + 4, -hz - 1, hx + 4, hz + 4.2);
  // Scrub out in the dirt.
  for (let i = 0; i < 40; i++) {
    const a = r() * Math.PI * 2, d = 6 + r() * 26;
    const x = Math.cos(a) * (hx + d), z = Math.sin(a) * (hz + d);
    if (Math.abs(x) < hx + 5 && Math.abs(z) < hz + 5) continue;
    kit.sphere(x, 0.15, z, 0.3 + r() * 0.35, shade(0x262c24, 0.8 + r() * 0.4), { seg: 6, sy: 0.55, mat: 'matte', shadow: false });
  }

  return {
    look: { bg: 0x0b1018, fog: [0x101824, 50, 125], hemi: [0x9ab8e0, 0x1c1f26, 1.4], sun: [0xc8dcff, 2.4], sunPos: [-14, 28, 8], exposure: 1.25, fpsBg: 0x101824 },
    update: (f) => {
      for (const fl of flutters) fl(f.time);
      for (const tg of targets) {
        tg.t -= f.dt;
        if (tg.t <= 0) {
          tg.want = tg.want ? 0 : 1;
          tg.t = tg.want ? 2.5 + r() * 6 : 1.2 + r() * 1.6;
        }
        // Down fast (it was hit), back up with a little overshoot.
        const k = tg.want ? 6 : 14;
        tg.up += (tg.want - tg.up) * Math.min(1, f.dt * k);
        tg.pivot.rotation.x = -(1 - tg.up) * (Math.PI / 2) + (tg.want && tg.up > 0.9 ? Math.sin(f.time * 18) * 0.04 * (1 - tg.up) * 10 : 0);
      }
      for (const l of lamps) (l.material as THREE.SpriteMaterial).opacity = 0.55 + Math.sin(f.time * 0.7) * 0.04;
      for (const [i, b] of beacons.entries()) (b.material as THREE.SpriteMaterial).opacity = (f.time + i * 0.37) % 1.4 < 0.18 ? 0.95 : 0.08;
    },
  };
};

