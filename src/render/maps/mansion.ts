import * as THREE from 'three';
import type { Box, HordeState, SimEvent } from '../../sim/types';
import { MANSION_WINDOWS } from '../../sim/maps';
import { ZAct, ZOMBIE } from '../../sim/zombies';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, softGlow, speckle } from './kit';
import { shade } from './props';
import type { FrameCtx, ThemeFn } from './theme';

/**
 * The Haunted Manor (yusef 2026-12-02): a great hall at night. Peeling damask wallpaper over
 * dark wood panelling, a worn rug, dust and old blood on the parquet, candles guttering, cobwebs.
 * Moonlight leaks round the boards nailed over the windows, and now and then lightning whites
 * the whole room out. The zombies (sim/zombies.ts) tear a board off and climb in over the sill,
 * then shamble at you with their arms out.
 */

const WOOD = 0x4a2e1e, WOOD_D = 0x2a1a12, WOOD_L = 0x6a4a32, BOARD = 0x6a5a48, STONE = 0x6a6660, BRASS = 0xb8903a, CLOTH = 0x5a1a22;
const MOON = 0x6a8ad8;

// ---------------------------------------------------------------- cover

function coffin(k: Kit, b: Box, candles: THREE.Vector3[]) {
  const along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    // Trestles draped in a black cloth, the coffin on top (a long hexagon), its lid slid half off.
    k.box(0, 0, 0, L * 0.94, 0.75, T * 0.96, 0x14100e, { mat: 'rough' });
    for (const s of [-1, 1]) k.box(s * L * 0.38, 0, 0, 0.12, 0.75, T, WOOD_D, { mat: 'rough' });
    const hex = (w: number, h: number, y: number, c: number, dx = 0, rz = 0) => {
      const sh = new THREE.Shape();
      const l = L * 0.48;
      sh.moveTo(-l, -w * 0.32); sh.lineTo(-l * 0.4, -w * 0.5); sh.lineTo(l, -w * 0.36); sh.lineTo(l, w * 0.36); sh.lineTo(-l * 0.4, w * 0.5); sh.lineTo(-l, w * 0.32); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2);
      k.part(g, c, dx, y, 0, { mat: 'satin', rz });
    };
    hex(T * 0.9, 0.55, 0.75, 0x3a1e14);
    hex(T * 0.9, 0.06, 1.3, 0x2a140e);
    hex(T * 0.94, 0.08, 1.36, 0x4a2a1a, L * 0.22, 0.05); // the lid, shoved over
    for (const s of [-1, 1]) k.box(L * 0.1, 0.95, s * T * 0.46, 0.5, 0.06, 0.05, BRASS, { mat: 'metal' }); // handles
    k.box(-L * 0.25, 1.36, 0, 0.4, 0.02, 0.06, BRASS, { mat: 'metal' }); // a little cross
    k.box(-L * 0.25, 1.36, 0, 0.06, 0.02, 0.26, BRASS, { mat: 'metal' });
  });
  // Candle stands at the head and foot.
  for (const s of [-1, 1]) {
    const cx = b.x + (along ? s * (L / 2 + 0.35) : 0), cz = b.z + (along ? 0 : s * (L / 2 + 0.35));
    k.cyl(cx, 0, cz, 0.16, 0.06, BRASS, { mat: 'metal' });
    k.cyl(cx, 0.06, cz, 0.04, 1.2, BRASS, { mat: 'metal' });
    k.cyl(cx, 1.26, cz, 0.12, 0.05, BRASS, { mat: 'metal' });
    k.cyl(cx, 1.31, cz, 0.05, 0.22, 0xe8dcc0, { mat: 'satin' });
    candles.push(new THREE.Vector3(cx, 1.6, cz));
  }
}

function piano(k: Kit, b: Box) {
  const along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    // A grand piano, black lacquer gone dull with dust, its lid propped open.
    const sh = new THREE.Shape();
    sh.moveTo(-L / 2, -T / 2); sh.lineTo(L * 0.1, -T / 2);
    sh.bezierCurveTo(L * 0.45, -T / 2, L / 2, -T * 0.1, L / 2, T * 0.15);
    sh.bezierCurveTo(L / 2, T * 0.4, L * 0.3, T / 2, 0, T / 2);
    sh.lineTo(-L / 2, T / 2); sh.closePath();
    k.part(new THREE.ExtrudeGeometry(sh, { depth: 0.38, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI / 2), 0x161414, 0, 0.72, 0, { mat: 'glossy' });
    k.part(new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI / 2), 0x1a1816, 0, 1.1, 0, { mat: 'glossy', rx: 0 });
    // Lid up on its stick.
    k.atR(0, 1.12, T / 2 - 0.05, -0.75, 0, 0, () => k.part(new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI / 2).translate(0, 0, -T / 2), 0x1e1c1a, 0, 0, 0, { mat: 'glossy' }));
    k.box(0.2, 1.1, 0, 0.03, 0.6, 0.03, WOOD_D);
    for (const [x, z] of [[-L * 0.42, -T * 0.4], [-L * 0.42, T * 0.4], [L * 0.35, 0]]) k.cyl(x, 0, z, 0.07, 0.72, 0x161414, { mat: 'glossy', r2: 0.09 });
    // Keys along the flat end, a few missing; the bench.
    k.box(-L / 2 - 0.12, 0.72, 0, 0.26, 0.1, T * 0.92, 0x161414, { mat: 'glossy' });
    for (let i = 0; i < 26; i++) if (i % 7 !== 3) k.box(-L / 2 - 0.16, 0.82, -T * 0.43 + (i / 25) * T * 0.86, 0.16, 0.03, T * 0.028, 0xe8dcc0);
    k.box(-L / 2 - 0.7, 0, 0, 0.4, 0.5, 0.9, 0x161414, { mat: 'glossy' });
    k.box(-L / 2 - 0.7, 0.5, 0, 0.42, 0.06, 0.92, CLOTH, { mat: 'satin' });
  });
}

/** Furniture piled up against them: a table on its side, chairs, a door, planks. */
function barricade(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    // The base: a dresser and a table tipped on its side (solid enough to hide behind).
    k.box(-L * 0.22, 0, 0, L * 0.52, 0.95, T * 0.8, shade(WOOD, 0.9 + r() * 0.2), { mat: 'satin' });
    for (let i = 0; i < 3; i++) k.box(-L * 0.22, 0.12 + i * 0.28, T * 0.41, L * 0.46, 0.22, 0.02, shade(WOOD_L, 0.8), { mat: 'satin' });
    k.box(L * 0.25, 0, 0, L * 0.48, 1.25, 0.12, shade(WOOD_L, 0.85 + r() * 0.2), { mat: 'satin', rz: 0.04 }); // the table top, standing
    for (const s of [-1, 1]) k.rod(L * 0.25 + s * L * 0.18, 1.0, -0.4, 0.04, 0.7, WOOD_D, { ry: Math.PI / 2 }); // its legs sticking out
    // A door laid across and chairs thrown on top.
    k.box(0, 0.95, 0, L * 0.9, 0.08, T * 0.7, shade(0x5a3a26, 0.9 + r() * 0.2), { mat: 'satin', rz: (r() - 0.5) * 0.12, rx: (r() - 0.5) * 0.1 });
    for (let i = 0; i < 2; i++) {
      k.atR(-L * 0.3 + i * L * 0.5, 1.05, (r() - 0.5) * T * 0.3, (r() - 0.5) * 1.2, r() * 3, 0.9 + r() * 0.6, () => {
        k.box(0, 0, 0, 0.45, 0.05, 0.45, WOOD, { mat: 'satin' });
        for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) k.box(x, -0.45, z, 0.04, 0.45, 0.04, WOOD_D);
        k.box(-0.2, 0.05, 0, 0.04, 0.5, 0.45, WOOD, { mat: 'satin' });
      });
    }
    // Planks nailed across.
    for (let i = 0; i < 3; i++) k.box((r() - 0.5) * L * 0.3, 0.3 + i * 0.4, T / 2 + 0.03, L * (0.7 + r() * 0.3), 0.14, 0.04, BOARD, { mat: 'rough', rz: (r() - 0.5) * 0.4 });
  });
}

function trunk(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  // Steamer trunks stacked: leather, brass corners, straps.
  const n = b.w * b.d > 2.4 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const w = n > 1 ? b.w / 2 - 0.05 : b.w, x = b.x + (n > 1 ? (i - 0.5) * (b.w / 2) : 0);
    const c = shade([0x5a3a22, 0x3a2a3a, 0x2a3a2a][Math.floor(r() * 3)], 0.85 + r() * 0.3);
    k.box(x, 0, b.z, w, 0.8, b.d, c, { mat: 'satin' });
    k.box(x, 0.8, b.z, w * 0.92, 0.7, b.d * 0.9, shade(c, 1.1), { mat: 'satin', ry: (r() - 0.5) * 0.2 });
    for (const y of [0.4, 1.15]) k.box(x, y, b.z, w + 0.02, 0.06, b.d + 0.02, 0x2a1a10, { mat: 'rough' });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(x + sx * w * 0.46, 0, b.z + sz * b.d * 0.46, 0.1, 0.8, 0.1, BRASS, { mat: 'metal' });
  }
}

function column(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w + 0.3, 0.3, b.d + 0.3, STONE, { mat: 'satin' });
  k.cyl(b.x, 0.3, b.z, b.w * 0.42, b.h - 0.6, shade(STONE, 1.05), { seg: 16, mat: 'satin' });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; k.box(b.x + Math.cos(a) * b.w * 0.42, 0.3, b.z + Math.sin(a) * b.w * 0.42, 0.04, b.h - 0.6, 0.04, shade(STONE, 0.8)); }
  k.box(b.x, b.h - 0.3, b.z, b.w + 0.3, 0.3, b.d + 0.3, STONE, { mat: 'satin' });
  k.part(new THREE.TorusGeometry(b.w * 0.45, 0.06, 6, 16).rotateX(Math.PI / 2), shade(STONE, 0.9), b.x, b.h - 0.35, b.z);
  k.flat(b.x + 0.4, b.h + 0.01, b.z, 0.3, 0.4, 0xd8d0c0); // a stub of candle wax spilled on top
}

function bookcase(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  k.box(b.x, 0, b.z, b.w, b.h, b.d, WOOD_D, { mat: 'satin' });
  k.box(b.x, b.h, b.z, b.w + 0.15, 0.12, b.d + 0.1, WOOD, { mat: 'satin' });
  const front = b.z + b.d / 2 + 0.005;
  for (let y = 0.25; y < b.h - 0.3; y += 0.55) {
    k.box(b.x, y - 0.04, front - 0.1, b.w - 0.1, 0.04, 0.2, WOOD);
    let x = b.x - b.w / 2 + 0.1;
    while (x < b.x + b.w / 2 - 0.15) {
      const w = 0.05 + r() * 0.06, hh = 0.3 + r() * 0.18, lean = r() < 0.08 ? 0.3 : 0;
      if (r() < 0.12) { x += 0.2; continue; } // gaps
      k.box(x + w / 2, y, front - 0.1, w, hh, 0.18, shade([0x5a1a1a, 0x1a3a2a, 0x2a2a4a, 0x6a5a3a, 0x3a2a1a][Math.floor(r() * 5)], 0.7 + r() * 0.5), { rz: lean });
      x += w + 0.005;
    }
  }
}

function clock(k: Kit, b: Box, faces: THREE.Mesh[]) {
  k.box(b.x, 0, b.z, b.w, 0.5, b.d, WOOD_D, { mat: 'satin' });
  k.box(b.x, 0.5, b.z, b.w * 0.7, b.h - 1.2, b.d * 0.7, WOOD, { mat: 'satin' });
  k.box(b.x, b.h - 0.7, b.z, b.w, 0.7, b.d, WOOD_D, { mat: 'satin' });
  k.cone(b.x, b.h, b.z, b.w * 0.55, 0.25, WOOD_D, { seg: 4, ry: Math.PI / 4 });
  // The pendulum window and the face (turned to the room).
  k.box(b.x + b.w * 0.36, 0.8, b.z, 0.02, 0.9, b.d * 0.4, 0x1a1410, { mat: 'glossy' });
  k.cyl(b.x + b.w * 0.36, 1.0, b.z, 0.07, 0.02, BRASS, { mat: 'metal', rz: Math.PI / 2 });
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.24, 24), new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.6 }));
  face.position.set(b.x + b.w / 2 + 0.01, b.h - 0.35, b.z); face.rotation.y = Math.PI / 2;
  faces.push(face);
}

function cabinet(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  // A china cabinet: glass doors, cracked plates and teacups.
  k.box(b.x, 0, b.z, b.w, 0.9, b.d, WOOD_D, { mat: 'satin' });
  k.box(b.x, 0.9, b.z, b.w, b.h - 0.9, b.d * 0.8, WOOD, { mat: 'satin' });
  k.box(b.x, b.h, b.z, b.w + 0.12, 0.1, b.d + 0.05, WOOD_D, { mat: 'satin' });
  const front = b.z + (b.z < 0 ? 1 : -1) * (b.d * 0.4 + 0.01);
  k.box(b.x, 0.95, front, b.w - 0.15, b.h - 1.0, 0.01, 0x2a3a3a, { mat: 'glossy' });
  for (let y = 1.2; y < b.h - 0.2; y += 0.42) for (let x = b.x - b.w / 2 + 0.25; x < b.x + b.w / 2 - 0.2; x += 0.3) {
    if (r() < 0.25) continue;
    k.part(new THREE.CylinderGeometry(0.12, 0.12, 0.015, 14).rotateX(Math.PI / 2), shade(0xe8e4dc, 0.8 + r() * 0.3), x, y + 0.12, front - Math.sign(front - b.z) * 0.06, { mat: 'glossy', rz: (r() - 0.5) * 0.4 });
  }
}

function sideboard(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, b.h - 0.1, b.d, WOOD_D, { mat: 'satin' });
  k.box(b.x, b.h - 0.1, b.z, b.w + 0.08, 0.1, b.d + 0.06, WOOD, { mat: 'satin' });
  for (let i = 0; i < 3; i++) k.box(b.x - b.w / 3 + (i * b.w) / 3, 0.2, b.z - b.d / 2 - 0.01, b.w / 3 - 0.08, b.h - 0.5, 0.02, WOOD_L, { mat: 'satin' });
  k.box(b.x - 0.6, b.h, b.z, 0.3, 0.4, 0.2, 0x2a3a2a, { mat: 'glossy' }); // a jar of something
  k.box(b.x + 0.5, b.h, b.z, 0.5, 0.06, 0.35, 0xe8dcc0); // an open book
}

// ---------------------------------------------------------------- zombies

interface Limb { root: THREE.Group; low: THREE.Group }
interface Zombie { g: THREE.Group; hips: THREE.Group; torso: THREE.Group; head: THREE.Group; jaw: THREE.Group; arms: Limb[]; legs: Limb[] }

/** An original shambler: gaunt, dark green and rotten, in the rags of what it wore to its funeral. */
function zombie(seed: number): Zombie {
  const r = rng(seed);
  const skin = shade([0x3e5c30, 0x4a6634, 0x36522c, 0x52683a][Math.floor(r() * 4)], 0.9 + r() * 0.2); // dark green (yusef 2026-12-02)
  const rot = shade(skin, 0.55), wound = 0x4a0e12;
  const outfit = Math.floor(r() * 4);
  const top = [0x3a3a44, 0xd8d0c0, 0x6a4a32, 0x5a7088][outfit], bottom = [0x2a2a30, 0xc8c0b0, 0x4a3424, 0x3a4a5a][outfit];
  const g = new THREE.Group();
  const G = (parent: THREE.Object3D, x: number, y: number, z: number) => { const o = new THREE.Group(); o.position.set(x, y, z); parent.add(o); return o; };
  const K = (parent: THREE.Object3D, fn: (k: Kit) => void) => { const o = new THREE.Group(); const k = new Kit(o); fn(k); k.flush(); o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = true; }); parent.add(o); };
  const hips = G(g, 0, 0.95, 0);
  K(hips, (k) => {
    k.box(0, -0.12, 0, 0.3, 0.22, 0.36, bottom, { mat: 'rough' });
    if (outfit === 1) k.part(new THREE.CylinderGeometry(0.24, 0.34, 0.6, 9), bottom, 0, -0.35, 0, { mat: 'rough' }); // a nightgown's hem, torn
  });
  const legs: Limb[] = [-1, 1].map((s) => {
    const root = G(hips, 0, -0.1, s * 0.1);
    K(root, (k) => k.box(0, -0.44, 0, 0.13, 0.44, 0.13, bottom, { mat: 'rough' }));
    const low = G(root, 0, -0.44, 0);
    K(low, (k) => {
      k.box(0, -0.44, 0, 0.11, 0.4, 0.11, s < 0 && outfit !== 1 ? bottom : skin, { mat: 'rough' });
      k.box(0, -0.42, 0, 0.12, 0.12, 0.12, rot); // a bare, rotten ankle
      k.box(0.06, -0.5, 0, 0.24, 0.07, 0.11, s < 0 ? 0x1a1410 : skin, { mat: 'satin' }); // one shoe left
    });
    return { root, low };
  });
  const torso = G(hips, 0, 0, 0);
  K(torso, (k) => {
    k.box(0, 0, 0, 0.26, 0.56, 0.4, top, { mat: 'rough' });
    k.box(0.135, 0.12, 0.05, 0.01, 0.22, 0.16, skin); // torn open: skin and ribs show
    for (let i = 0; i < 3; i++) k.box(0.14, 0.15 + i * 0.06, 0.05, 0.015, 0.02, 0.14, 0xd8ccb0);
    k.box(0.135, 0.02, -0.1, 0.012, 0.12, 0.1, wound);
    if (outfit === 0) { k.box(0.135, 0.3, 0, 0.01, 0.2, 0.08, 0xd8d0c0); k.box(0.14, 0.32, 0, 0.012, 0.14, 0.03, 0x5a1a1a); } // shirt and tie
    k.box(0, 0.5, 0, 0.12, 0.1, 0.12, skin); // neck
    // Rags hanging off.
    for (let i = 0; i < 4; i++) k.box(0.13 - r() * 0.26, -0.05 - r() * 0.15, -0.2 + r() * 0.4, 0.04, 0.22, 0.06, shade(top, 0.8), { rz: (r() - 0.5) * 0.6 });
  });
  const head = G(torso, 0.02, 0.66, 0);
  K(head, (k) => {
    k.box(0, 0, 0, 0.22, 0.24, 0.2, skin, { mat: 'satin' });
    k.box(0.112, 0.03, 0.05, 0.01, 0.05, 0.05, 0x0a0606); // sunken eye sockets
    k.box(0.112, 0.03, -0.05, 0.01, 0.05, 0.05, 0x0a0606);
    k.box(0.112, -0.02, 0, 0.012, 0.05, 0.03, rot);
    k.box(-0.02, 0.12, 0, 0.24, 0.05, 0.22, [0x2a2a2a, 0x8a8a80, 0x3a2a1a, 0x5a4a3a][Math.floor(r() * 4)], { mat: 'rough' }); // matted hair
    k.box(0.03, 0.1, 0.07, 0.12, 0.03, 0.06, skin); // a bald patch
    k.box(0.02, 0.05, -0.11, 0.08, 0.08, 0.02, wound); // a gash
  });
  const glint = new THREE.MeshBasicMaterial({ color: 0xd8e8c8, toneMapped: false });
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.018, 0.018), glint); e.position.set(0.12, 0.03, s * 0.05); head.add(e); }
  const jaw = G(head, 0.04, -0.1, 0);
  K(jaw, (k) => {
    k.box(0.03, -0.05, 0, 0.14, 0.06, 0.16, skin);
    for (let i = 0; i < 4; i++) k.box(0.1, -0.01, -0.05 + i * 0.033, 0.015, 0.025, 0.018, 0xd8ccaa);
  });
  const arms: Limb[] = [-1, 1].map((s) => {
    const root = G(torso, 0, 0.42, s * 0.24);
    K(root, (k) => {
      k.box(0, -0.34, 0, 0.1, 0.34, 0.1, outfit === 1 ? skin : top, { mat: 'rough' });
      if (s > 0 && r() < 0.6) k.box(0, -0.3, 0.051, 0.06, 0.1, 0.005, wound); // a bite
    });
    const low = G(root, 0, -0.34, 0);
    K(low, (k) => {
      k.box(0, -0.32, 0, 0.085, 0.32, 0.085, skin);
      k.box(0.02, -0.4, 0, 0.1, 0.1, 0.08, rot); // a hand, fingers curled into claws
      for (let i = 0; i < 3; i++) k.box(0.07, -0.44, -0.025 + i * 0.025, 0.06, 0.02, 0.015, shade(rot, 0.8), { rz: -0.5 });
    });
    return { root, low };
  });
  return { g, hips, torso, head, jaw, arms, legs };
}

/** Pose a zombie. `gait` advances with distance walked; `u` is 0 to 1 through its act; `climb` 0 to 1 over the sill. */
function poseZombie(z: Zombie, t: number, gait: number, speed: number, act: number, u: number, climb: number, seed: number, dead = 0) {
  const run = Math.min(1, speed / ZOMBIE.speed), ph = seed * 1.7;
  // A dragging limp: one leg swings, the other drags; the head lolls; the arms reach out.
  let lean = 0.18, armUp = 1.25, armSpread = 0.1, elbow = -0.25, crouch = 0, lurch = 0, jaw = 0.25 + 0.15 * Math.sin(t * 2 + ph);
  if (act === ZAct.SwipeWind) { const k = Math.min(1, u * 1.5); armUp = 1.25 + 1.5 * k; elbow = -0.25 - 0.9 * k; lean = 0.18 - 0.3 * k; jaw = 0.7 * k + 0.2; }
  else if (act === ZAct.Recover) { const k = Math.max(0, 1 - u * 2.2); armUp = 0.5 + 1.0 * (1 - k); lean = 0.5 * k + 0.15; elbow = -0.1; jaw = 0.5; }
  else if (act === ZAct.Stagger) { lean = -0.3 + 0.4 * u; armUp = 0.6; armSpread = 0.4; jaw = 0.8; }
  if (climb < 1) {
    // Over the sill: hunched, a knee up on it, arms grabbing the frame, then the drop down inside.
    const k = Math.sin(climb * Math.PI);
    crouch = 0.35 * k; lean = 0.6 * k + 0.2 * (1 - k); armUp = 1.6; armSpread = 0.35; elbow = -0.6;
    lurch = Math.sin(climb * Math.PI * 2) * 0.12;
  }
  z.legs.forEach((l, i) => {
    const p = gait + i * Math.PI, drag = i === 0 ? 0.45 : 1;
    l.root.rotation.z = Math.sin(p) * 0.45 * run * drag + crouch * 1.2 * (i ? 1 : 0.3);
    l.low.rotation.z = -Math.max(0, Math.cos(p)) * 0.6 * run * drag - crouch * 1.4 * (i ? 1 : 0.2);
  });
  z.hips.position.y = 0.95 - crouch * 0.3 + Math.abs(Math.cos(gait)) * 0.04 * run;
  z.hips.rotation.x = Math.sin(gait) * 0.08 * run + lurch; // lopsided
  z.torso.rotation.z = -lean - Math.abs(Math.sin(gait)) * 0.06 * run;
  z.torso.rotation.x = Math.sin(gait + 0.6) * 0.1 * run + 0.06 * Math.sin(t * 0.7 + ph);
  z.head.rotation.z = 0.25 + 0.15 * Math.sin(t * 0.9 + ph);
  z.head.rotation.x = 0.35 * Math.sin(t * 0.6 + ph) + 0.2; // lolling
  z.jaw.rotation.z = -jaw;
  z.arms.forEach((a, i) => {
    const s = i ? 1 : -1, sway = Math.sin(gait + i * Math.PI) * 0.12 * run;
    a.root.rotation.z = armUp + sway + (i ? 0.12 : -0.08) * Math.sin(t * 1.3 + ph);
    a.root.rotation.x = s * armSpread;
    a.low.rotation.z = elbow - 0.1 * Math.sin(t * 1.7 + i + ph);
  });
  // Dead: it pitches over backwards and lies there.
  if (dead > 0) {
    const k = Math.min(1, dead / 0.55);
    z.g.rotation.z = -k * k * (Math.PI / 2 - 0.08);
    z.hips.position.y = 0.95 * (1 - k * 0.5) + 0.12 * k;
    z.arms.forEach((a) => { a.root.rotation.z = 2.6 * k + armUp * (1 - k); a.low.rotation.z = -0.4 * k; });
  } else z.g.rotation.z = 0;
}

// ---------------------------------------------------------------- the map

export const mansion: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const r = rng(6601);

  // Floor: dark parquet, a worn red rug over the middle, dust, old blood dragged across it.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0x5a3a26, [{ color: 0x2a180e, n: 1400, size: [1, 3], alpha: 0.5 }, { color: 0x5a3a26, n: 900, size: [1, 2], alpha: 0.4 }], 21);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    const rr = rng(4);
    // Herringbone-ish boards.
    for (let z = -hz; z < hz; z += 0.5) for (let x = -hx + ((z * 2) % 2) * 0.6; x < hx; x += 1.2) {
      g.fillStyle = css(shade(0x6a4630, 0.75 + rr() * 0.45), 0.55);
      g.fillRect(px(x) + 1, pz(z) + 1, px(x + 1.2) - px(x) - 2, pz(z + 0.5) - pz(z) - 2);
    }
    // The rug.
    const rx0 = px(-9), rz0 = pz(-5.6), rx1 = px(9), rz1 = pz(5.6);
    g.fillStyle = '#7a1c22'; g.fillRect(rx0, rz0, rx1 - rx0, rz1 - rz0);
    g.strokeStyle = '#b8903a'; g.lineWidth = 6; g.strokeRect(rx0 + 14, rz0 + 14, rx1 - rx0 - 28, rz1 - rz0 - 28);
    g.strokeStyle = '#2a0a0e'; g.lineWidth = 10; g.strokeRect(rx0 + 30, rz0 + 30, rx1 - rx0 - 60, rz1 - rz0 - 60);
    g.fillStyle = 'rgba(184,144,58,0.35)';
    for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) {
      const cx = rx0 + ((i + 0.5) / 9) * (rx1 - rx0), cz = rz0 + ((j + 0.5) / 5) * (rz1 - rz0);
      g.beginPath(); g.moveTo(cx, cz - 14); g.lineTo(cx + 14, cz); g.lineTo(cx, cz + 14); g.lineTo(cx - 14, cz); g.closePath(); g.fill();
    }
    // Wear and dust on the rug, a frayed corner.
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(30,20,16,${0.1 + rr() * 0.2})`; g.fillRect(rx0 + rr() * (rx1 - rx0), rz0 + rr() * (rz1 - rz0), 2 + rr() * 8, 2 + rr() * 8); }
    // Old blood: pools and drag marks from the windows.
    for (const wv of MANSION_WINDOWS) {
      if (rr() < 0.4) continue;
      g.strokeStyle = 'rgba(70,8,12,0.55)'; g.lineWidth = 6 + rr() * 8; g.lineCap = 'round';
      g.beginPath(); g.moveTo(px(wv.x + wv.nx * 0.5), pz(wv.z + wv.nz * 0.5));
      g.quadraticCurveTo(px(wv.x + wv.nx * 3 + (rr() - 0.5) * 3), pz(wv.z + wv.nz * 3 + (rr() - 0.5) * 3), px(wv.x + wv.nx * (4 + rr() * 3)), pz(wv.z + wv.nz * (4 + rr() * 3)));
      g.stroke();
    }
    for (let i = 0; i < 7; i++) { g.fillStyle = 'rgba(60,6,10,0.5)'; g.beginPath(); g.ellipse(px((rr() - 0.5) * W * 0.8), pz((rr() - 0.5) * D * 0.8), 8 + rr() * 22, 6 + rr() * 14, rr() * 3, 0, Math.PI * 2); g.fill(); }
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 0.75));
  group.add(floorMesh(300, 300, canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#0a0c12'; g.fillRect(0, 0, w, h); }), 0xffffff, 1, -0.03));

  // ---------------------------------------------------------------- cover
  const candles: THREE.Vector3[] = [];
  const faces: THREE.Mesh[] = [];
  ctx.boxes('coffin').forEach((b) => coffin(kit, b, candles));
  ctx.boxes('piano').forEach((b) => piano(kit, b));
  ctx.boxes('barricade').forEach((b, i) => barricade(kit, b, 70 + i));
  ctx.boxes('trunk').forEach((b, i) => trunk(kit, b, 90 + i));
  ctx.boxes('sideboard').forEach((b) => sideboard(kit, b));
  for (const b of ctx.boxes('column')) { const s = ctx.sub(); column(s.kit, b); s.kit.flush(); ctx.occluder(s.obj, b, b.h + 0.4); }
  for (const b of ctx.boxes('bookcase')) { const s = ctx.sub(); bookcase(s.kit, b, 31); s.kit.flush(); ctx.occluder(s.obj, b, b.h + 0.4); }
  for (const b of ctx.boxes('clock')) { const s = ctx.sub(); clock(s.kit, b, faces); s.kit.flush(); for (const f of faces) s.obj.add(f); ctx.occluder(s.obj, b, b.h + 0.5); }
  for (const b of ctx.boxes('cabinet')) { const s = ctx.sub(); cabinet(s.kit, b, 41); s.kit.flush(); ctx.occluder(s.obj, b, b.h + 0.3); }
  const handMat = new THREE.MeshBasicMaterial({ color: 0x1a1410 });
  const hands = faces.map((f) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.2, 0.02).translate(0, 0.09, 0), handMat); m.position.copy(f.position); m.position.x += 0.01; m.rotation.y = Math.PI / 2; group.add(m); return m; });

  // ---------------------------------------------------------------- walls (far sides), low walls (near sides), windows
  const wallH = 5.4, backZ = -hz - 0.25, leftX = -hx - 0.25;
  const paper = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#34443a'; g.fillRect(0, 0, w, h);
    // Damask: a repeating ornament, faded.
    g.fillStyle = 'rgba(120,130,96,0.28)';
    for (const [cx, cy] of [[w / 2, h / 2], [0, 0], [w, 0], [0, h], [w, h]]) {
      g.beginPath(); g.ellipse(cx, cy, 34, 58, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(38,48,42,1)'; g.beginPath(); g.ellipse(cx, cy, 18, 38, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(120,130,96,0.28)'; g.beginPath(); g.arc(cx, cy, 8, 0, Math.PI * 2); g.fill();
    }
    // Stains and damp.
    const rr = rng(8);
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(20,14,8,${0.08 + rr() * 0.12})`; g.beginPath(); g.ellipse(rr() * w, rr() * h, 6 + rr() * 30, 10 + rr() * 50, 0, 0, Math.PI * 2); g.fill(); }
  }, [W / 3, wallH / 3]);
  const paperMat = new THREE.MeshStandardMaterial({ map: paper, roughness: 0.95 });
  const paperL = paper.clone(); paperL.repeat.set(D / 3, wallH / 3); paperL.needsUpdate = true;
  const paperMatL = new THREE.MeshStandardMaterial({ map: paperL, roughness: 0.95 });
  // Window openings in the far walls: a gap the wall pieces go round (x or z centers, 2 m wide, 1.0 to 3.2 m up).
  const WIN_W = 2, WIN_Y0 = 1.0, WIN_Y1 = 3.2;
  const wallRun = (along: 'x' | 'z', at: number, from: number, to: number, cuts: number[], mat: THREE.Material) => {
    const pieces: [number, number, number, number][] = []; // [a0, a1, y0, y1]
    const sorted = [...cuts].sort((a, b) => a - b);
    let a = from;
    for (const c of sorted) { pieces.push([a, c - WIN_W / 2, 0, wallH]); pieces.push([c - WIN_W / 2, c + WIN_W / 2, 0, WIN_Y0]); pieces.push([c - WIN_W / 2, c + WIN_W / 2, WIN_Y1, wallH]); a = c + WIN_W / 2; }
    pieces.push([a, to, 0, wallH]);
    for (const [a0, a1, y0, y1] of pieces) {
      if (a1 - a0 < 0.01) continue;
      const m = new THREE.Mesh(new THREE.BoxGeometry(along === 'x' ? a1 - a0 : 0.4, y1 - y0, along === 'x' ? 0.4 : a1 - a0), mat);
      m.position.set(along === 'x' ? (a0 + a1) / 2 : at, (y0 + y1) / 2, along === 'x' ? at : (a0 + a1) / 2);
      m.receiveShadow = true; m.castShadow = true; group.add(m);
    }
  };
  const backWins = MANSION_WINDOWS.filter((w) => w.nz === 1), leftWins = MANSION_WINDOWS.filter((w) => w.nx === 1);
  wallRun('x', backZ - 0.2, -hx - 0.6, hx + 0.6, backWins.map((w) => w.x), paperMat);
  wallRun('z', leftX - 0.2, -hz - 0.6, hz + 0.6, leftWins.map((w) => w.z), paperMatL);
  // Wainscot panelling, skirting and crown moulding on the far walls.
  kit.box(0, 0, backZ + 0.02, W + 0.6, 1.0, 0.06, WOOD_D, { mat: 'satin' });
  kit.box(leftX + 0.02, 0, 0, 0.06, 1.0, D + 0.6, WOOD_D, { mat: 'satin' });
  for (let x = -hx + 1; x < hx; x += 1.6) if (!backWins.some((w) => Math.abs(w.x - x) < WIN_W / 2 + 0.3)) kit.box(x, 0.15, backZ + 0.06, 1.2, 0.7, 0.02, WOOD, { mat: 'satin' });
  for (let z = -hz + 1; z < hz; z += 1.6) if (!leftWins.some((w) => Math.abs(w.z - z) < WIN_W / 2 + 0.3)) kit.box(leftX + 0.06, 0.15, z, 0.02, 0.7, 1.2, WOOD, { mat: 'satin' });
  kit.box(0, 1.0, backZ + 0.05, W + 0.6, 0.08, 0.1, WOOD, { mat: 'satin' });
  kit.box(leftX + 0.05, 1.0, 0, 0.1, 0.08, D + 0.6, WOOD, { mat: 'satin' });
  kit.box(0, wallH - 0.3, backZ + 0.08, W + 0.6, 0.3, 0.16, WOOD_D, { mat: 'satin' });
  kit.box(leftX + 0.08, wallH - 0.3, 0, 0.16, 0.3, D + 0.6, WOOD_D, { mat: 'satin' });
  // Portraits between the windows, a cracked mirror, cobwebs in the corner.
  const portrait = (x: number, z: number, ry: number, seed: number) => {
    const t = canvasTex(64, 96, (g, w, h) => {
      const rr = rng(seed);
      g.fillStyle = '#1a140e'; g.fillRect(0, 0, w, h);
      g.fillStyle = css(shade(0x3a2a1a, 0.8 + rr() * 0.4)); g.fillRect(6, 6, w - 12, h - 12);
      g.fillStyle = '#c8a888'; g.beginPath(); g.ellipse(w / 2, h * 0.4, 12, 16, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#1a1a1a'; g.fillRect(w / 2 - 18, h * 0.58, 36, h * 0.4);
      g.fillStyle = '#0a0606'; g.fillRect(w / 2 - 7, h * 0.36, 4, 3); g.fillRect(w / 2 + 3, h * 0.36, 4, 3); // the eyes have been scratched out
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.6), new THREE.MeshStandardMaterial({ map: t, roughness: 0.7 }));
    m.position.set(x, 2.6, z); m.rotation.y = ry; group.add(m);
    kit.at(x, 2.6 - 0.9, z, ry, () => { kit.box(0, 0, 0, 1.3, 0.1, 0.06, BRASS, { mat: 'metal' }); kit.box(0, 1.7, 0, 1.3, 0.1, 0.06, BRASS, { mat: 'metal' }); for (const s of [-1, 1]) kit.box(s * 0.6, 0, 0, 0.1, 1.8, 0.06, BRASS, { mat: 'metal' }); });
  };
  portrait(-6.5, backZ + 0.04, 0, 3); portrait(4.5, backZ + 0.04, 0, 5); portrait(15.5, backZ + 0.04, 0, 7);
  portrait(leftX + 0.04, 0.3, Math.PI / 2, 9); portrait(leftX + 0.04, 11, Math.PI / 2, 11);
  const web = canvasTex(128, 128, (g, w, h) => {
    g.strokeStyle = 'rgba(220,220,210,0.55)'; g.lineWidth = 1;
    for (let i = 0; i <= 8; i++) { const a = (i / 8) * (Math.PI / 2); g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * w, Math.sin(a) * h); g.stroke(); }
    for (let rr = 14; rr < w; rr += 14) { g.beginPath(); for (let i = 0; i <= 8; i++) { const a = (i / 8) * (Math.PI / 2); const x = Math.cos(a) * rr, y = Math.sin(a) * rr; if (i) g.quadraticCurveTo(Math.cos(a - 0.1) * rr * 0.9, Math.sin(a - 0.1) * rr * 0.9, x, y); else g.moveTo(x, y); } g.stroke(); }
  });
  const webMat = new THREE.MeshBasicMaterial({ map: web, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  for (const [x, y, z, ry] of [[leftX + 0.3, wallH - 0.5, backZ + 0.3, Math.PI / 4], [hx - 0.8, wallH - 0.5, backZ + 0.3, -Math.PI / 4]] as const) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.2), webMat);
    m.position.set(x, y, z); m.rotation.set(0, ry, ry > 0 ? Math.PI : -Math.PI / 2); group.add(m);
  }
  // Near sides: a low panelled wall (cut away so the room shows), its windows' sills and frames.
  kit.box(hx + 0.25, 0, 0, 0.4, 0.95, D + 0.9, WOOD_D, { mat: 'satin' });
  kit.box(0, 0, hz + 0.25, W + 0.9, 0.95, 0.4, WOOD_D, { mat: 'satin' });
  kit.box(hx + 0.25, 0.95, 0, 0.5, 0.06, D + 0.9, WOOD, { mat: 'satin' });
  kit.box(0, 0.95, hz + 0.25, W + 0.9, 0.06, 0.5, WOOD, { mat: 'satin' });

  // The windows: frame, sill, moonlit night behind, boards nailed over (zombies tear them off).
  interface Win { boards: THREE.Mesh[]; flying: { m: THREE.Mesh; vx: number; vy: number; vz: number; s: number }[]; off: number; glow: THREE.Mesh }
  const boardMat = new THREE.MeshStandardMaterial({ color: BOARD, roughness: 1 });
  const night = new THREE.MeshBasicMaterial({ color: 0x0c1428, toneMapped: false });
  const wins: Win[] = MANSION_WINDOWS.map((w, wi) => {
    const far = w.nz === 1 || w.nx === 1; // in a tall wall (the near walls are cut down)
    const ry = w.nx !== 0 ? Math.PI / 2 : 0;
    const out = { x: -w.nx, z: -w.nz };
    const wx = w.x + out.x * 0.25, wz = w.z + out.z * 0.25;
    const y0 = far ? WIN_Y0 : 0.95, y1 = far ? WIN_Y1 : 2.4;
    kit.at(wx, 0, wz, ry, () => {
      kit.box(0, y0 - 0.08, 0, WIN_W + 0.3, 0.1, 0.6, WOOD, { mat: 'satin' }); // sill
      for (const s of [-1, 1]) kit.box(s * (WIN_W / 2 + 0.06), y0, 0, 0.14, y1 - y0, 0.5, WOOD_D, { mat: 'satin' });
      kit.box(0, y1, 0, WIN_W + 0.3, 0.16, 0.5, WOOD_D, { mat: 'satin' });
      kit.box(0, y0, 0, 0.06, y1 - y0, 0.06, WOOD_D); // the mullion
    });
    // Night outside (only behind the far walls: the near ones look out past the camera).
    let glow: THREE.Mesh;
    if (far) {
      const n = new THREE.Mesh(new THREE.PlaneGeometry(WIN_W, y1 - y0), night);
      n.position.set(wx + out.x * 0.3, (y0 + y1) / 2, wz + out.z * 0.3); n.rotation.y = ry; group.add(n);
      glow = lightPool(w.x + w.nx * 1.8, w.z + w.nz * 1.8, 2.6, MOON, 0.22);
      glow.scale.set(w.nx ? 1.4 : 0.8, 1, w.nz ? 1.4 : 0.8);
    } else glow = lightPool(w.x + w.nx * 1.2, w.z + w.nz * 1.2, 1.8, MOON, 0.12);
    group.add(glow);
    const rr = rng(300 + wi);
    const boards: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(WIN_W + 0.3, 0.2, 0.05), boardMat);
      const y = y0 + 0.25 + i * ((y1 - y0 - 0.4) / 3);
      m.position.set(wx + w.nx * 0.05, y, wz + w.nz * 0.05);
      m.rotation.set(0, ry, (rr() - 0.5) * 0.5);
      m.castShadow = true; group.add(m); boards.push(m);
      m.userData.home = { p: m.position.clone(), r: m.rotation.clone() };
    }
    return { boards, flying: [], off: 0, glow };
  });
  const knockBoard = (wi: number) => {
    const wv = wins[wi], w = MANSION_WINDOWS[wi];
    if (!wv || wv.off >= wv.boards.length) return;
    const m = wv.boards[wv.off++];
    wv.flying.push({ m, vx: w.nx * (2 + Math.random() * 2) + (Math.random() - 0.5), vy: 2 + Math.random() * 2, vz: w.nz * (2 + Math.random() * 2) + (Math.random() - 0.5), s: (Math.random() - 0.5) * 12 });
  };
  const resetBoards = () => {
    for (const wv of wins) {
      wv.off = 0; wv.flying = [];
      for (const m of wv.boards) { const hm = m.userData.home as { p: THREE.Vector3; r: THREE.Euler }; m.position.copy(hm.p); m.rotation.copy(hm.r); m.visible = true; }
    }
  };

  // ---------------------------------------------------------------- light
  // Candles: warm, guttering. A few candelabras along the far walls too (none over the field).
  for (const [x, z] of [[-12, backZ + 0.35], [-1, backZ + 0.35], [10, backZ + 0.35], [leftX + 0.35, -1.5], [leftX + 0.35, 10]] as const) {
    kit.box(x, 1.8, z, 0.12, 0.3, 0.12, BRASS, { mat: 'metal' });
    for (const s of [-1, 0, 1]) { kit.box(x + (z === backZ + 0.35 ? s * 0.22 : 0), 2.1, z + (z === backZ + 0.35 ? 0 : s * 0.22), 0.05, 0.18, 0.05, 0xe8dcc0); }
    candles.push(new THREE.Vector3(x, 2.4, z));
  }
  const flames: THREE.Sprite[] = [], candleLights: THREE.PointLight[] = [];
  candles.forEach((p, i) => {
    const s = glowSprite(p.x, p.y - 0.05, p.z, 0.35, 0xffb050, 0.9); group.add(s); flames.push(s);
    if (i < (low ? 3 : 7)) { const l = new THREE.PointLight(0xff9a40, 6, 7, 1.6); l.position.copy(p); group.add(l); candleLights.push(l); }
  });
  const candlePools = candles.map((p) => { const m = lightPool(p.x, p.z, 2.4, 0xff9a40, 0.12); group.add(m); return m; });
  // Moonlight wash and the lightning.
  let flash = 0, nextFlash = 4 + r() * 5, flashes = 0;
  const lightningPool = lightPool(0, 0, 26, 0xc8d8ff, 0);
  group.add(lightningPool);
  // Drifting dust motes in the moonbeams.
  const motes: THREE.Sprite[] = [];
  for (let i = 0; i < (low ? 14 : 36); i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softGlow(), color: 0xb8c8ff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.scale.setScalar(0.05 + r() * 0.05);
    const w = MANSION_WINDOWS[i % MANSION_WINDOWS.length];
    s.userData = { w, a: r() * 6, d: 0.5 + r() * 3, y: 0.5 + r() * 2.6, sp: 0.2 + r() * 0.4 };
    group.add(s); motes.push(s);
  }

  // ---------------------------------------------------------------- zombies
  const zs = Array.from({ length: ZOMBIE.slots }, (_, i) => {
    const m = zombie(1000 + i * 37);
    m.g.visible = false; m.g.scale.setScalar(1.05);
    group.add(m.g);
    return { m, x: 0, z: 0, lastX: 0, lastZ: 0, facing: 0, gait: 0, speed: 0, on: false, win: -1, born: -1 };
  });
  // The fallen: a few bodies left where zombies went down (they fall, lie a while, then sink away).
  const bodies = Array.from({ length: low ? 3 : 6 }, (_, i) => { const m = zombie(2000 + i * 53); m.g.visible = false; group.add(m.g); return { m, t: -1, x: 0, z: 0, facing: 0 }; });
  let nextBody = 0;
  const fall = (slot: number, x: number, z: number) => {
    const b = bodies[nextBody++ % bodies.length], src = zs[slot];
    b.t = 0; b.x = x; b.z = z; b.facing = src ? src.facing : 0;
    if (src) { src.on = false; src.m.g.visible = false; }
  };

  let started = false;
  const drawZombies = (f: FrameCtx, h: HordeState | undefined) => {
    const dt = Math.min(0.05, f.dt);
    if (!h) { if (started) { resetBoards(); for (const z of zs) { z.on = false; z.m.g.visible = false; } started = false; } return; }
    started = true;
    h.z.forEach((s, i) => {
      const v = zs[i];
      if (!s.on) { v.on = false; v.m.g.visible = false; return; }
      if (!v.on || v.win !== s.win || Math.hypot(s.x - v.x, s.z - v.z) > 3) { v.x = v.lastX = s.x; v.z = v.lastZ = s.z; v.facing = s.facing; v.win = s.win; }
      if (!v.on && s.phase === 0 && wins[s.win] && wins[s.win].off === 0) knockBoard(s.win); // missed the event (a late join)
      v.on = true; v.m.g.visible = true;
      const k = 1 - Math.exp(-dt * 24);
      v.x += (s.x - v.x) * k; v.z += (s.z - v.z) * k;
      const moved = Math.hypot(v.x - v.lastX, v.z - v.lastZ);
      v.lastX = v.x; v.lastZ = v.z;
      v.speed += (moved / Math.max(1e-3, dt) - v.speed) * Math.min(1, dt * 8);
      v.gait += moved * 3.2;
      let d = s.facing - v.facing; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      v.facing += d * Math.min(1, dt * 10);
      const climb = s.phase === 0 ? Math.min(1, s.t / (ZOMBIE.climbTime * 60)) : 1;
      const n = s.act === ZAct.SwipeWind ? ZOMBIE.swipeWindup : s.act === ZAct.Recover ? ZOMBIE.swipeRecover : s.act === ZAct.Stagger ? ZOMBIE.stagger : 1;
      const u = Math.max(0, Math.min(1, 1 - s.actTicks / Math.max(1, n * 60)));
      poseZombie(v.m, f.time, v.gait, s.phase === 0 ? 0 : v.speed, s.phase === 0 ? 0 : s.act, u, climb, i);
      // Over the sill it rises up onto it, then drops down inside.
      const w = MANSION_WINDOWS[s.win], far = w.nz === 1 || w.nx === 1, sill = far ? WIN_Y0 : 0.95;
      const y = climb < 1 ? sill * Math.min(1, Math.sin(Math.min(1, climb * 1.6) * Math.PI * 0.5)) * (climb < 0.65 ? 1 : 1 - (climb - 0.65) / 0.35) : 0;
      v.m.g.position.set(v.x, y, v.z);
      v.m.g.rotation.y = -v.facing;
    });
    for (const b of bodies) {
      if (b.t < 0) { b.m.g.visible = false; continue; }
      b.t += dt;
      b.m.g.visible = true;
      poseZombie(b.m, f.time, 0, 0, 0, 0, 1, 0, b.t);
      const sink = Math.max(0, b.t - 3.5);
      b.m.g.position.set(b.x, -sink * 0.4, b.z);
      b.m.g.rotation.y = -b.facing;
      if (sink > 1.5) { b.t = -1; b.m.g.visible = false; }
    }
  };

  return {
    look: { bg: 0x06080e, fog: [0x0a0e18, 45, 110], hemi: [0x9aaad8, 0x3a2a22, 1.5], sun: [0xb8c8f0, 1.7], sunPos: [-14, 24, 10], exposure: 1.25 },
    lighting: () => ({ k: 1 + flash * 2.4, red: 0 }),
    onZombie: (e: Extract<SimEvent, { type: 'zombie' }>) => {
      if (e.what === 'climb') { const s = MANSION_WINDOWS.findIndex((w) => Math.abs(w.x - e.x) < 0.01 && Math.abs(w.z - e.z) < 0.01); if (s >= 0) knockBoard(s); }
      if (e.what === 'die') fall(e.i, e.x, e.z);
    },
    update: (f) => {
      const dt = Math.min(0.05, f.dt);
      // Candles flicker.
      flames.forEach((s, i) => { const k = 0.8 + 0.2 * Math.sin(f.time * 13 + i * 2.1) * Math.sin(f.time * 7.3 + i); s.material.opacity = 0.9 * k; s.scale.setScalar(0.3 + 0.08 * k); });
      candleLights.forEach((l, i) => { l.intensity = 5 + 1.6 * Math.sin(f.time * 11 + i * 1.7) * Math.sin(f.time * 5.1 + i); });
      candlePools.forEach((m, i) => { (m.material as THREE.MeshBasicMaterial).opacity = 0.1 + 0.03 * Math.sin(f.time * 9 + i); });
      // Lightning: a double flash every 7 to 14 s.
      nextFlash -= dt;
      if (nextFlash <= 0) { flashes = 2; nextFlash = 7 + Math.random() * 7; flash = 1; }
      flash = Math.max(0, flash - dt * 7);
      if (flash === 0 && flashes > 1 && Math.random() < dt * 8) { flashes--; flash = 0.8; }
      if (flash === 0 && flashes === 1) flashes = 0;
      (lightningPool.material as THREE.MeshBasicMaterial).opacity = flash * 0.25;
      for (const wv of wins) (wv.glow.material as THREE.MeshBasicMaterial).opacity = (wv.off > 0 ? 0.3 : 0.16) + flash * 0.4;
      night.color.setHex(flash > 0.2 ? 0x8aa0d8 : 0x0c1428);
      // Boards flying off.
      for (const wv of wins) for (const b of wv.flying) {
        if (!b.m.visible) continue;
        b.vy -= 12 * dt; b.m.position.x += b.vx * dt; b.m.position.y += b.vy * dt; b.m.position.z += b.vz * dt; b.m.rotation.z += b.s * dt;
        if (b.m.position.y < 0.05) { b.m.position.y = 0.05; b.vx *= 0.4; b.vz *= 0.4; b.vy = 0; b.s = 0; b.m.rotation.x = Math.PI / 2; }
      }
      // Dust in the moonlight.
      for (const s of motes) {
        const u = s.userData as { w: (typeof MANSION_WINDOWS)[number]; a: number; d: number; y: number; sp: number };
        u.a += dt * u.sp;
        s.position.set(u.w.x + u.w.nx * u.d + Math.sin(u.a) * 0.6 * (u.w.nz ? 1 : 0.2), u.y + Math.sin(u.a * 0.7) * 0.2, u.w.z + u.w.nz * u.d + Math.sin(u.a) * 0.6 * (u.w.nx ? 1 : 0.2));
      }
      // The clocks' hands creep round (stuck at a few minutes to midnight, twitching).
      hands.forEach((m, i) => { m.rotation.x = -0.3 + Math.sin(f.time * 0.5 + i) * 0.02; });
      drawZombies(f, f.horde);
    },
  };
};
