import * as THREE from 'three';
import { Act, BEAST } from '../../sim/beast';
import type { BeastState, Box } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, softGlow, speckle } from './kit';
import { drum, shade } from './props';
import type { FrameCtx, ThemeFn } from './theme';

/**
 * The Lab (yusef 2026-12-02): a sealed bio facility. White epoxy floor, steel benches, consoles,
 * server racks, cryo pods, chemical drums. In the middle, a containment tank of glowing green
 * fluid with something floating in it (sim/beast.ts). Halfway through the game the glass cracks,
 * the alarms go, the lights turn red, the scientists run for the doors, and it gets out.
 *
 * The creature is an original design: a hunched, pale, wet thing on two thick hind legs and two
 * long knuckled forelimbs, ridged spine plates, a swollen acid sac on its back that glows before
 * it spits, a cluster of small eyes, and a jaw that splits open in four petals.
 */

const STEEL = 0xb8bec6, STEEL_D = 0x5a626c, WHITE = 0xe8ecf0, DARK = 0x22262c, HAZ = 0xf0c020, GLASS = 0x9ad8c8;
const GOO = 0x5aff6a, ACID = 0x9aff2a;

// ---------------------------------------------------------------- cover

function console_(k: Kit, b: Box, screens: THREE.Mesh[], tex: THREE.Texture) {
  const along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    k.box(0, 0, 0, L, 0.9, T, DARK, { mat: 'satin' });
    k.box(0, 0.9, -T * 0.05, L + 0.06, 0.06, T * 0.95, STEEL, { mat: 'metal' });
    // A raised back panel with screens on both faces, so it stops a bullet and looks like it.
    k.box(0, 0.96, 0, L - 0.1, b.h - 0.96, 0.22, STEEL_D, { mat: 'metal' });
    for (let x = -L / 2 + 0.35; x < L / 2 - 0.2; x += 0.6) for (const s of [-1, 1]) k.box(x, 0.94, s * T * 0.3, 0.42, 0.03, 0.16, 0x1a1a1a); // keyboards
    for (let i = 0; i < 6; i++) k.box(-L / 2 + 0.3 + i * 0.12, 0.9, -T * 0.45, 0.05, 0.02, 0.05, [0xff3a3a, 0x3aff6a, 0xffd03a][i % 3], { mat: 'glow' });
  });
  const n = Math.max(1, Math.floor(L / 1.0));
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.42), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    const t = -L / 2 + (L / n) * (i + 0.5);
    if (along) { m.position.set(b.x + t, 1.22, b.z + s * 0.115); m.rotation.y = s < 0 ? Math.PI : 0; }
    else { m.position.set(b.x + s * 0.115, 1.22, b.z + t); m.rotation.y = s < 0 ? -Math.PI / 2 : Math.PI / 2; }
    screens.push(m);
  }
}

function bench(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    k.box(0, 0, 0, L, 0.86, T, WHITE, { mat: 'satin' });
    for (let x = -L / 2 + 0.3; x < L / 2; x += 0.6) for (const s of [-1, 1]) k.box(x, 0.12, s * (T / 2 + 0.005), 0.5, 0.6, 0.01, shade(WHITE, 0.9)); // drawers
    k.box(0, 0.86, 0, L + 0.04, 0.05, T + 0.04, 0x2a2e34, { mat: 'glossy' }); // black resin top
    // A reagent shelf down the middle up to chest height.
    k.box(0, 0.91, 0, L - 0.2, b.h - 0.91, 0.1, STEEL, { mat: 'metal' });
    k.box(0, 1.2, 0, L - 0.2, 0.03, 0.34, STEEL, { mat: 'metal' });
    for (let i = 0; i < 9; i++) {
      const x = -L / 2 + 0.3 + r() * (L - 0.6), s = r() < 0.5 ? -1 : 1, c = [0x5aff8a, 0x3ac8ff, 0xff5a8a, 0xffd03a, 0xd8e8f0][Math.floor(r() * 5)];
      if (r() < 0.5) { k.cyl(x, 0.91, s * T * 0.3, 0.05, 0.2, c, { seg: 8, mat: 'glossy' }); k.cyl(x, 1.11, s * T * 0.3, 0.02, 0.06, 0xd8e8f0, { seg: 6, mat: 'glossy' }); }
      else { k.cone(x, 0.91, s * T * 0.3, 0.08, 0.18, c, { seg: 8, mat: 'glossy' }); }
      k.cyl(x * 0.9, 1.23, (r() - 0.5) * 0.2, 0.04, 0.14, c, { seg: 6, mat: 'glow' });
    }
    // A microscope at one end.
    k.box(L / 2 - 0.4, 0.91, -T * 0.25, 0.2, 0.04, 0.25, DARK);
    k.box(L / 2 - 0.45, 0.95, -T * 0.32, 0.05, 0.35, 0.05, DARK, { rx: 0.2 });
    k.cyl(L / 2 - 0.4, 1.2, -T * 0.26, 0.035, 0.18, 0x1a1a1a, { rx: 0.4 });
  });
}

function rack(k: Kit, b: Box, leds: THREE.Mesh[], ledMat: THREE.MeshBasicMaterial) {
  k.box(b.x, 0, b.z, b.w, b.h, b.d, 0x1a1d22, { mat: 'satin' });
  const along = b.w >= b.d;
  for (const s of [-1, 1]) {
    const fx = along ? 0 : s * (b.w / 2 + 0.005), fz = along ? s * (b.d / 2 + 0.005) : 0;
    for (let y = 0.2; y < b.h - 0.2; y += 0.17) {
      k.box(b.x + fx, y, b.z + fz, along ? b.w - 0.1 : 0.01, 0.13, along ? 0.01 : b.d - 0.1, 0x2a2e36, { mat: 'metal' });
    }
  }
  // Blinking lights: a mesh of its own so they can flicker.
  const g = new THREE.BufferGeometry();
  const pos: number[] = [];
  const r = rng(Math.round(b.x * 13 + b.z * 7));
  for (const s of [-1, 1]) for (let y = 0.25; y < b.h - 0.2; y += 0.17) for (let i = 0; i < 4; i++) {
    if (r() < 0.4) continue;
    const t = (i - 1.5) * 0.12 * (along ? b.w : b.d) / 1;
    const x = b.x + (along ? t * 0.5 : s * (b.w / 2 + 0.02)), z = b.z + (along ? s * (b.d / 2 + 0.02) : t * 0.5);
    const q = new THREE.PlaneGeometry(0.03, 0.03);
    if (!along) q.rotateY(Math.PI / 2);
    q.translate(x, y, z);
    pos.push(...(q.toNonIndexed().attributes.position.array as Float32Array));
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const m = new THREE.Mesh(g, ledMat);
  leds.push(m);
}

function pod(k: Kit, b: Box, glass: THREE.Material, glows: THREE.Mesh[]) {
  const R = Math.max(b.w, b.d) * 0.72, H = b.h;
  k.cyl(b.x, 0, b.z, R, 0.35, STEEL_D, { seg: 20, mat: 'metal' });
  k.cyl(b.x, H - 0.4, b.z, R, 0.4, STEEL_D, { seg: 20, mat: 'metal' });
  k.sphere(b.x, H, b.z, R * 0.95, STEEL, { seg: 20, sy: 0.35, mat: 'metal' });
  for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; k.box(b.x + Math.cos(a) * R * 0.94, 0.35, b.z + Math.sin(a) * R * 0.94, 0.12, H - 0.75, 0.12, STEEL, { mat: 'metal' }); }
  // Frosted glass with a cold blue glow, a dark shape frozen inside.
  k.cyl(b.x, 0.35, b.z, R * 0.55, H - 0.75, 0x1a2a3a, { seg: 10 });
  k.sphere(b.x, H - 0.8, b.z, R * 0.4, 0x1a2a3a, { seg: 10 });
  const gl = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.9, R * 0.9, H - 0.75, 24, 1, true), glass);
  gl.position.set(b.x, 0.35 + (H - 0.75) / 2, b.z);
  glows.push(gl);
  k.cyl(b.x, 0.36, b.z, R * 0.96, 0.03, 0x6ac8ff, { seg: 20, mat: 'glow' });
  k.box(b.x + R, 1.2, b.z, 0.05, 0.3, 0.2, 0x6ac8ff, { mat: 'glow' });
}

function drums(k: Kit, b: Box) {
  const n = 2, cr = Math.min(b.w, b.d) / (2 * n) + 0.05;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = b.x - b.w / 2 + (b.w / n) * (i + 0.5), z = b.z - b.d / 2 + (b.d / n) * (j + 0.5);
    drum(k, x, z, cr, b.h - (i + j === 1 ? 0.15 : 0), (i + j) % 2 ? 0xe8c020 : 0x3a7ad8);
    k.box(x, b.h * 0.45, z + cr + 0.002, 0.24, 0.24, 0.005, (i + j) % 2 ? 0x1a1a1a : 0xf0f0f0, { rz: Math.PI / 4, shadow: false }); // a hazard diamond
  }
}

function hazCrate(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, 0.85, b.d, 0x5a6a5a, { mat: 'satin' });
  k.box(b.x + 0.1, 0.85, b.z - 0.05, b.w * 0.8, b.h - 0.85, b.d * 0.8, 0x6a7a6a, { mat: 'satin', ry: 0.2 });
  for (const yy of [0.1, 0.7]) k.box(b.x, yy, b.z, b.w + 0.02, 0.06, b.d + 0.02, HAZ, { mat: 'satin' });
  k.box(b.x, 0.35, b.z + b.d / 2 + 0.005, 0.5, 0.3, 0.01, HAZ, { shadow: false });
  k.box(b.x, 0.39, b.z + b.d / 2 + 0.01, 0.2, 0.2, 0.01, 0x1a1a1a, { shadow: false, rz: Math.PI / 4 });
}

function pillar(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, b.h + 1.6, b.d, 0xc8ccd0, { mat: 'rough' });
  for (let y = 0.1; y < 1.0; y += 0.3) k.box(b.x, y, b.z, b.w + 0.02, 0.15, b.d + 0.02, (y * 10) % 6 < 3 ? HAZ : 0x1a1a1a, { mat: 'satin' });
  k.box(b.x + b.w / 2 + 0.08, 0.9, b.z, 0.12, 0.4, 0.12, 0xd02a1a, { mat: 'glossy' }); // extinguisher
  k.box(b.x, 2.4, b.z + b.d / 2 + 0.01, 0.4, 0.3, 0.02, 0x1a8a3a, { mat: 'glow' }); // exit arrow
}

function cabinet(k: Kit, b: Box, glass: THREE.Material, glows: THREE.Mesh[]) {
  const along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  // Its glass front (local -z) faces the middle of the room.
  const ry = along ? (b.z > 0 ? 0 : Math.PI) : (b.x > 0 ? -Math.PI / 2 : Math.PI / 2);
  k.at(b.x, 0, b.z, ry, () => {
    k.box(0, 0, 0, L, b.h, T, 0xd8dce0, { mat: 'satin' });
    for (let x = -L / 2 + 0.3; x < L / 2; x += 0.6) for (const y of [0.2, 0.6, 1.0, 1.35]) {
      k.box(x, y, -T / 2 - 0.005, 0.5, 0.03, 0.01, 0x8a9098, { mat: 'metal' });
      k.cyl(x - 0.1, y + 0.03, -T / 2 + 0.1, 0.05, 0.18, [0x5aff8a, 0x3ac8ff, 0xff5a8a][Math.floor(Math.abs(x * 7 + y * 3)) % 3], { seg: 6, mat: 'glossy' });
    }
    k.box(0, b.h - 0.12, -T / 2 - 0.02, 0.9, 0.18, 0.02, HAZ, { shadow: false });
  });
  const g = new THREE.Mesh(new THREE.PlaneGeometry(L - 0.1, b.h - 0.1), glass);
  const off = T / 2 + 0.03;
  g.position.set(b.x + (along ? 0 : (b.x > 0 ? -off : off)), b.h / 2, b.z + (along ? (b.z > 0 ? -off : off) : 0));
  g.rotation.y = ry + Math.PI;
  glows.push(g);
}

// ---------------------------------------------------------------- the creature

interface Limb { root: THREE.Group; mid: THREE.Group; end: THREE.Group }
interface Creature {
  root: THREE.Group; hips: THREE.Group; body: THREE.Group; neck: THREE.Group; head: THREE.Group; jaw: THREE.Group; sac: THREE.Mesh; sacMat: THREE.MeshStandardMaterial;
  legs: Limb[]; big: Limb; small: Limb; eyes: THREE.MeshBasicMaterial; strands: THREE.Group[]; tumors: THREE.Mesh[];
}

/**
 * A lumpy organic shape: an ellipsoid pushed in and out by smooth noise, mottled in its vertex
 * colors (dark in the creases, raw wet patches here and there, paler skin where it's stretched).
 */
function blob(rx: number, ry: number, rz: number, seed: number, base: number, o: { noise?: number; freq?: number; mottle?: number; raw?: number; seg?: number; dark?: number; rawC?: number; pale?: number } = {}): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, o.seg ?? 22, Math.round((o.seg ?? 22) * 0.75));
  const p = g.attributes.position, n = p.count;
  const col = new Float32Array(n * 3);
  const c0 = new THREE.Color(base), dark = new THREE.Color(o.dark ?? 0x12040a), rawC = new THREE.Color(o.rawC ?? 0xd890b0), pale = new THREE.Color(o.pale ?? 0xc8a8b0);
  const s = seed * 1.37, f = o.freq ?? 2.6, amp = o.noise ?? 0.14;
  const tmp = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nz = Math.sin(x * f * 1.7 + s) * Math.sin(y * f * 2.3 + s * 2) * Math.sin(z * f * 1.9 + s * 3) + 0.5 * Math.sin(x * f * 3.1 + z * f * 2.7 + s);
    const k = 1 + amp * nz;
    p.setXYZ(i, x * rx * k, y * ry * k, z * rz * k);
    tmp.copy(c0);
    const m = Math.sin(x * 7 + s) * Math.sin(y * 6 + s * 0.7) * Math.sin(z * 8 + s * 1.3);
    if (m > 0.2) tmp.lerp(dark, Math.min(1, (m - 0.2) * 2) * (o.mottle ?? 0.7));
    if (m < -0.45) tmp.lerp(o.raw ? rawC : pale, Math.min(1, (-m - 0.45) * 2.5) * (o.raw ?? 0.5));
    const streak = Math.sin(y * 3 + Math.sin(x * 9 + s) * 1.5 + z * 11 + s * 2); // sinew running along it
    if (o.raw && streak > 0.86) tmp.lerp(rawC, (streak - 0.86) * 5 * o.raw);
    if (streak < -0.9) tmp.lerp(dark, 0.6);
    tmp.multiplyScalar(0.72 + 0.28 * (nz * 0.5 + 0.5)); // creases darker
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The creature (yusef 2026-12-02: "a Resident Evil freak alien zombie", not a dog). An original
 * design: what used to be a lab subject, standing upright and lopsided. Torn scrub trousers and
 * bare feet; a steel restraint collar with a snapped chain. Its left arm has swollen into a
 * huge club of flesh ending in five long bone hooks; the right arm is still a man's, withered.
 * The ribcage has split down the middle into a second mouth with the acid glowing inside; green
 * tumors bulge up the back and over the swollen shoulder. The head hangs to one side, the jaw
 * unhinged.
 */
export function creature(): Creature {
  // Wet tissue: glossy, with a faint glow of its own so it reads in the dark and under the red alarm.
  const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, metalness: 0.12, emissive: 0x1a050c, emissiveIntensity: 1 });
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const flesh = 0x7a1a2c, purple = 0x4a2248, pale = 0xb89ca0, bone = 0xe0d0b8, claw = 0xd8c8a8, scrubs = 0x6a7a8a;
  const B = (parent: THREE.Object3D, geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, mat: THREE.Material = skin) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; parent.add(m); return m;
  };
  const K = (parent: THREE.Object3D, fn: (k: Kit) => void) => { const g = new THREE.Group(); const k = new Kit(g); fn(k); k.flush(); for (const c of g.children) c.castShadow = true; parent.add(g); return g; };
  const G = (parent: THREE.Object3D, x: number, y: number, z: number) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const tumorMat = new THREE.MeshStandardMaterial({ color: 0x6aa83a, emissive: ACID, emissiveIntensity: 0.5, roughness: 0.15, transparent: true, opacity: 0.85 });
  const tumors: THREE.Mesh[] = [];
  const tumor = (parent: THREE.Object3D, x: number, y: number, z: number, r: number, seed: number) => {
    const m = new THREE.Mesh(blob(r, r * 0.85, r, seed, 0xffffff, { noise: 0.2, mottle: 0, raw: 0 }), tumorMat);
    // Pushed out from the body's middle so they bulge out of the flesh rather than sink into it.
    const l = Math.hypot(x, z) || 1;
    m.position.set(x + (x / l) * r * 0.6, y, z + (z / l) * r * 0.6); parent.add(m); tumors.push(m);
  };

  const root = new THREE.Group();
  const hips = G(root, 0, 1.05, 0);
  B(hips, blob(0.24, 0.2, 0.3, 1, scrubs, { noise: 0.08, mottle: 0.5, dark: 0x3a2a2a, raw: 0.4, rawC: 0x6a1a22 }), 0, 0, 0, 0, 0, 0, cloth); // trousers' seat
  // Legs: torn scrub trousers to mid-shin, bare raw feet.
  const legs: Limb[] = [];
  for (const s of [-1, 1]) {
    const root2 = G(hips, 0, -0.05, s * 0.17);
    B(root2, blob(0.13, 0.3, 0.13, 3 + s, scrubs, { noise: 0.1, mottle: 0.5, dark: 0x2a2a30, raw: 0.5, rawC: 0x6a1a22 }), 0, -0.26, 0, 0, 0, 0, cloth);
    const mid = G(root2, 0, -0.52, 0);
    B(mid, blob(0.1, 0.27, 0.1, 5 + s, scrubs, { noise: 0.1, mottle: 0.4, dark: 0x2a2a30 }), 0, -0.14, 0, 0, 0, 0, cloth);
    K(mid, (k) => { for (let i = 0; i < 6; i++) k.part(new THREE.ConeGeometry(0.035, 0.12, 3), scrubs, Math.cos(i) * 0.08, -0.34, Math.sin(i * 1.7) * 0.08, { mat: cloth, rx: Math.PI }); }); // ragged hem
    B(mid, blob(0.07, 0.2, 0.07, 7 + s, s < 0 ? flesh : purple, { raw: 0.6 }), 0, -0.36, 0);
    const end = G(mid, 0, -0.5, 0);
    B(end, blob(0.16, 0.05, 0.07, 9 + s, pale, { raw: 0.6 }), 0.07, 0.0, 0);
    K(end, (k) => { for (let i = 0; i < 5; i++) k.part(new THREE.SphereGeometry(0.022, 6, 4), pale, 0.22, -0.02, (i - 2) * 0.025, { mat: skin }); });
    legs.push({ root: root2, mid, end });
  }

  // The torso pivots at the waist; it hunches forward and to its heavy side.
  const body = G(hips, 0, 0.1, 0);
  B(body, blob(0.28, 0.32, 0.34, 11, flesh, { raw: 0.6 }), 0.02, 0.22, 0); // gut
  B(body, blob(0.36, 0.38, 0.46, 12, purple, { raw: 0.7, noise: 0.18 }), 0.04, 0.62, 0.04); // chest
  B(body, blob(0.2, 0.26, 0.2, 13, pale, { raw: 0.4, mottle: 0.5 }), 0.18, 0.5, -0.24); // a patch of the old skin
  // The split ribcage: rib bones prised open around a glowing mouth full of teeth.
  const sacMat = new THREE.MeshStandardMaterial({ color: 0x3a6a1a, emissive: ACID, emissiveIntensity: 0.6, roughness: 0.1 });
  const sac = new THREE.Mesh(blob(0.14, 0.22, 0.16, 14, 0xffffff, { noise: 0.25, mottle: 0, raw: 0 }), sacMat);
  sac.position.set(0.28, 0.6, 0); body.add(sac);
  K(body, (k) => {
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      // Each rib curls out from the breastbone's split edge, like fingers holding the mouth open.
      k.part(new THREE.TorusGeometry(0.16, 0.022, 5, 10, Math.PI * 0.8), bone, 0.3, 0.42 + i * 0.1, s * 0.12, { mat: skin, ry: s * 0.9, rx: s > 0 ? 0 : Math.PI, rz: -0.2 });
      k.part(new THREE.ConeGeometry(0.02, 0.09, 4), bone, 0.36, 0.46 + i * 0.09, s * 0.05, { mat: skin, rx: s * Math.PI / 2 });
    }
    k.part(new THREE.SphereGeometry(0.12, 10, 8).scale(1, 2, 0.6), 0x1a0408, 0.3, 0.6, 0, { mat: skin }); // the dark of the mouth
  });
  // The swollen left shoulder (z+): a mass of tumorous flesh over the huge arm.
  B(body, blob(0.36, 0.34, 0.34, 15, flesh, { raw: 0.8, noise: 0.22 }), -0.02, 0.86, 0.42);
  B(body, blob(0.22, 0.2, 0.2, 16, purple, { raw: 0.5, noise: 0.25 }), -0.15, 1.08, 0.34);
  tumor(body, -0.12, 0.98, 0.6, 0.16, 17); tumor(body, 0.08, 1.1, 0.46, 0.11, 18); tumor(body, -0.28, 0.8, 0.52, 0.13, 19);
  // Up the back: a ridge of spine knuckles poking through and more tumors.
  K(body, (k) => { for (let i = 0; i < 6; i++) k.part(new THREE.SphereGeometry(0.06, 8, 6).scale(1, 0.7, 1), bone, -0.3, 0.25 + i * 0.13, -0.02, { mat: skin }); });
  tumor(body, -0.36, 0.55, -0.15, 0.14, 20); tumor(body, -0.34, 0.78, 0.12, 0.12, 21); tumor(body, -0.3, 0.38, 0.15, 0.09, 22);
  // Hanging strands of tissue (they sway).
  const strands: THREE.Group[] = [];
  for (const [x, y, z] of [[0.3, 0.32, 0.18], [0.25, 0.3, -0.14], [-0.05, 0.6, 0.62], [0.1, 0.74, 0.6]] as const) {
    const g = G(body, x, y, z);
    for (let i = 0; i < 4; i++) B(g, blob(0.025, 0.06, 0.025, 30 + i + x * 10, i % 2 ? flesh : purple, { raw: 0.5, noise: 0.1, seg: 8 }), 0, -0.05 - i * 0.1, 0);
    strands.push(g);
  }

  // Neck, with the restraint collar and a snapped chain; the head hangs off to its light side.
  const neck = G(body, 0.04, 1.0, -0.1);
  B(neck, blob(0.1, 0.12, 0.1, 40, pale, { raw: 0.5 }), 0.02, 0.05, 0);
  K(neck, (k) => {
    k.part(new THREE.TorusGeometry(0.12, 0.03, 6, 16).rotateX(Math.PI / 2), 0x6a6e74, 0.02, 0.04, 0, { mat: 'metal' });
    k.box(0.12, 0.0, 0, 0.05, 0.06, 0.06, 0xd02a1a, { mat: 'glow' }); // its tracking light, still blinking
    for (let i = 0; i < 4; i++) k.part(new THREE.TorusGeometry(0.03, 0.009, 4, 8), 0x6a6e74, -0.1 - i * 0.04, -0.02 - i * 0.05, 0, { mat: 'metal', ry: i % 2 ? Math.PI / 2 : 0 });
  });
  const head = G(neck, 0.06, 0.18, -0.02);
  B(head, blob(0.15, 0.16, 0.13, 41, pale, { raw: 0.6, mottle: 0.6, noise: 0.16 }), 0, 0.04, 0);
  B(head, blob(0.1, 0.08, 0.12, 42, flesh, { raw: 0.7, noise: 0.2 }), -0.04, 0.15, 0.06); // the scalp torn back
  K(head, (k) => { for (let i = 0; i < 5; i++) k.part(new THREE.ConeGeometry(0.012, 0.08, 3), 0x2a1a14, -0.04 + (i % 3) * 0.04, 0.2, -0.05 + i * 0.025, { mat: skin, rz: (i - 2) * 0.3 }); }); // tufts of hair
  const eyes = new THREE.MeshBasicMaterial({ color: 0xffe24a, toneMapped: false });
  K(head, (k) => { k.part(new THREE.SphereGeometry(0.026, 8, 6), 0xffffff, 0.13, 0.07, -0.05, { mat: eyes }); k.part(new THREE.SphereGeometry(0.018, 8, 6), 0xffffff, 0.135, 0.05, 0.06, { mat: eyes }); });
  // The jaw hangs open from the skull, teeth along it.
  const jaw = G(head, 0.04, -0.04, 0);
  B(jaw, blob(0.1, 0.04, 0.1, 43, pale, { raw: 0.8 }), 0.06, -0.04, 0);
  K(jaw, (k) => { for (let i = 0; i < 7; i++) k.part(new THREE.ConeGeometry(0.01, 0.04, 3), bone, 0.1 + Math.cos((i / 6) * Math.PI - Math.PI / 2) * 0.04, -0.0, (i - 3) * 0.025, { mat: skin }); });
  K(head, (k) => k.part(new THREE.SphereGeometry(0.015, 6, 6).scale(1, 3, 1), GOO, 0.14, -0.12, 0, { mat: 'glow' })); // drool

  // Arms. The small right one (z-): thin, the hand hooked. The huge left one (z+): a shoulder
  // like a boulder, a forearm thicker than a man, five long bone hooks for fingers.
  const arm = (at: THREE.Vector3, a: number, b: number, ra: number, rb: number, hookL: number, hooks: number, seed: number, c1: number, c2: number): Limb => {
    const r0 = G(body, at.x, at.y, at.z);
    B(r0, blob(ra, a / 2 + ra * 0.4, ra, seed, c1, { raw: 0.7, noise: 0.2 }), 0, -a / 2, 0);
    const mid = G(r0, 0, -a, 0);
    B(mid, blob(rb, b / 2 + rb * 0.3, rb, seed + 1, c2, { raw: 0.8, noise: 0.22 }), 0, -b / 2, 0);
    if (hooks > 3) { tumor(mid, 0.1, -b * 0.4, rb * 0.6, rb * 0.45, seed + 5); B(mid, blob(rb * 0.8, rb * 0.6, rb * 0.8, seed + 6, purple, { raw: 0.6 }), -0.05, -b * 0.7, 0); }
    const end = G(mid, 0, -b, 0);
    B(end, blob(rb * 0.9, rb * 0.5, rb * 1.1, seed + 2, c1, { raw: 0.6 }), 0.02, -0.02, 0);
    K(end, (k) => {
      for (let i = 0; i < hooks; i++) {
        // A hook: a long cone, then a shorter one curling in at the tip.
        const z = (i - (hooks - 1) / 2) * (hooks > 3 ? 0.09 : 0.035), L = hookL * (1 - Math.abs(i - (hooks - 1) / 2) * 0.12);
        k.part(new THREE.ConeGeometry(hooks > 3 ? 0.035 : 0.012, L, 6), claw, 0.06, -L / 2, z, { mat: 'glossy', rz: 0.25 });
        k.part(new THREE.ConeGeometry(hooks > 3 ? 0.022 : 0.008, L * 0.45, 5), claw, 0.06 + L * 0.2, -L - L * 0.12, z, { mat: 'glossy', rz: 0.9 });
      }
    });
    return { root: r0, mid, end };
  };
  const big = arm(new THREE.Vector3(0, 0.84, 0.66), 0.55, 0.62, 0.18, 0.22, 0.55, 5, 50, flesh, purple);
  big.root.rotation.order = 'YXZ'; // yaw last, so the swipe can swing the raised arm flat around it
  const small = arm(new THREE.Vector3(0.02, 0.9, -0.4), 0.38, 0.36, 0.065, 0.055, 0.1, 3, 60, pale, flesh);
  return { root, hips, body, neck, head, jaw, sac, sacMat, legs, big, small, eyes, strands, tumors };
}

/** Its size in the tank: small enough, hunched and folded up, that nothing pokes through the glass (tests/labTank.test.ts). */
export const CAGED_SCALE = 0.88;

/** Swipe timing, as fractions of its wind-up and its recovery: it cocks back over the first SLASH_WIND of the
 * wind-up, the slash starts there (the sim lands the hit at the end of the wind-up) and its follow-through ends
 * SLASH_REC into the recovery. */
const SLASH_WIND = 0.68, SLASH_REC = 0.3;
export const SLASH_FROM = -0.75, SLASH_TO = 2.6; // arm yaw: behind its side -> across its front -> past the far side
/** Where the swipe is: p 0 (cocked) .. 1 (follow-through done), how far the arm is out level, its yaw and the torso twist. */
export function slash(act: number, u: number, swiped: boolean): { p: number; out: number; yaw: number; twist: number } | null {
  let p: number, out: number;
  if (act === Act.SwipeWind) {
    out = 1 - (1 - Math.min(1, u / SLASH_WIND)) ** 2;
    p = u < SLASH_WIND ? 0 : ((u - SLASH_WIND) / (1 - SLASH_WIND)) ** 2 * 0.45; // accelerating into the hit
  } else if (act === Act.Recover && swiped) {
    const k = Math.min(1, u / SLASH_REC);
    p = 0.45 + 0.55 * (1 - (1 - k) ** 3); // whipping on through, slowing at the end
    out = u < SLASH_REC ? 1 : 1 - ((u - SLASH_REC) / (1 - SLASH_REC)) ** 1.5;
  } else return null;
  return { p, out, yaw: SLASH_FROM + (SLASH_TO - SLASH_FROM) * p, twist: -0.6 + 1.25 * p };
}

/** Pose the creature for this frame. `gait` is a walking phase; `act`/`u` what it's doing and how far in. */
export function pose(c: Creature, t: number, gait: number, speed: number, act: number, u: number, caged: boolean, sacGlow: number, swiped = false) {
  const run = Math.min(1, speed / BEAST.speed), fast = act === Act.Pounce;
  // A lurching, lopsided gait: the heavy side drags.
  let lean = 0.35, tilt = 0.12, headR = 0.35, jawOpen = 0.35 + 0.1 * Math.sin(t * 2.3), crouch = 0;
  let bigUp = 0, bigFwd = 0, smallFwd = 0, rise = 0;
  if (caged) { lean = 0.5; crouch = 0.6; jawOpen = 0.15; headR = 0.6; }
  else if (act === Act.PounceWind) { const k = Math.min(1, u * 1.6); lean = 0.35 + 0.5 * k; crouch = 0.7 * k; bigUp = k; jawOpen = 1; headR = -0.4 * k; } // coiled to spring, claw back
  else if (act === Act.Pounce) { lean = 0.7 - 0.3 * u; crouch = 0.4 * Math.max(0, 1 - u * 2); bigUp = 1 - u; bigFwd = u * 1.3; jawOpen = 1; } // flying, the claw coming down
  else if (act === Act.Recover && swiped) { const r = Math.max(0, (u - SLASH_REC) / (1 - SLASH_REC)); lean = 0.75 - 0.35 * r; jawOpen = 0.9 - 0.3 * r; headR = 0.25; }
  else if (act === Act.Recover) { lean = 0.5; headR = 0.5 + Math.sin(t * 18) * 0.25; }
  else if (act === Act.SpitWind) { const k = Math.min(1, u * 1.4); lean = 0.35 - 0.45 * k; jawOpen = 0.8; headR = -0.3 * k; }
  else if (act === Act.Stagger) { lean = 0.35 - 0.55 * (1 - u); tilt = 0.12 + 0.3 * (1 - u); jawOpen = 1; }
  else if (act === Act.SwipeWind) { const k = 1 - (1 - Math.min(1, u / SLASH_WIND)) ** 2; lean = 0.35 - 0.25 * k + 0.4 * Math.max(0, (u - SLASH_WIND) / (1 - SLASH_WIND)); crouch = 0.25 * k; jawOpen = 0.6 + 0.4 * k; headR = -0.3 * k; }
  else if (act === Act.Feed) { lean = 0.85; crouch = 0.3; bigUp = Math.abs(Math.sin(t * 9)); bigFwd = 0.6; jawOpen = 0.7 + 0.3 * Math.sin(t * 14); }
  else if (act === Act.Leap) { lean = 0.8 - 0.4 * u; crouch = 0.5 * (1 - u); rise = Math.sin(u * Math.PI) * 0.55; bigFwd = 1 - u; }
  const step = fast ? 0.85 : 0.6;
  // Legs: alternate, knees bending on the swing; crouching folds them.
  c.legs.forEach((l, i) => {
    const ph = gait + i * Math.PI, sw = Math.sin(ph) * step * run;
    l.root.rotation.z = (caged ? 1.2 : sw + crouch * 0.9) + lean * 0.3;
    l.mid.rotation.z = caged ? -1.9 : -Math.max(0, Math.cos(ph)) * 0.9 * run - crouch * 1.6 - 0.08;
    l.end.rotation.z = caged ? 0.6 : crouch * 0.7 - l.root.rotation.z - l.mid.rotation.z; // the foot stays flat
  });
  const bob = Math.abs(Math.cos(gait)) * 0.06 * run;
  c.hips.position.y = 1.05 - crouch * 0.38 + bob + rise;
  c.hips.rotation.y = Math.sin(gait) * 0.15 * run;
  c.hips.rotation.x = Math.sin(gait) * 0.06 * run;
  c.body.rotation.z = -lean;
  c.body.rotation.x = tilt + Math.sin(gait + 0.5) * 0.08 * run; // leaning to its heavy side
  c.body.rotation.y = -Math.sin(gait) * 0.2 * run;
  c.neck.rotation.x = -0.4 + Math.sin(t * 0.7) * 0.1; // the head hangs to one side
  c.neck.rotation.z = lean * 0.6 - 0.2 + headR * 0.6;
  c.head.rotation.z = headR * 0.4 + Math.sin(t * 1.9) * 0.08;
  c.head.rotation.x = Math.sin(t * 1.1) * 0.12;
  c.jaw.rotation.z = -0.15 - jawOpen * 0.7;
  // In the tank the huge arm is folded up against its chest, hooks curled in: anything looser pokes
  // out through the glass (yusef 2026-12-05; tests/labTank.test.ts keeps it inside).
  // The huge arm hangs and drags, swings up overhead to rear, forward to charge, down to maul.
  const bigSw = -Math.sin(gait) * 0.35 * run;
  c.big.root.rotation.z = caged ? 0 : bigSw + lean * 0.7 - 0.15 + bigUp * 2.6 + bigFwd * 1.1;
  c.big.root.rotation.x = caged ? 0.3 : -0.25 - bigUp * 0.3;
  c.big.mid.rotation.z = caged ? 1.8 : 0.35 + bigUp * 0.6 + bigFwd * 0.2 + Math.sin(t * 1.7) * 0.05;
  c.big.root.rotation.y = 0;
  // The swipe (yusef 2026-12-05: "a side to side actual brutal swipe"): the huge arm comes up level and out
  // to its side, cocked back behind it with the torso wound away, then whips flat across its front and on
  // past the other side, the torso unwinding with it, before it all sags back.
  const sw = caged ? null : slash(act, u, swiped);
  if (sw) {
    const o = sw.out, mix = (a: number, b: number) => a + (b - a) * o;
    c.big.root.rotation.z = mix(c.big.root.rotation.z, 0.15 + sw.p * 0.35);
    c.big.root.rotation.x = mix(c.big.root.rotation.x, -1.35);
    c.big.root.rotation.y = sw.yaw * o;
    c.big.mid.rotation.z = mix(c.big.mid.rotation.z, 1.1 - sw.p * 0.95); // elbow cocked, then flung straight
    c.body.rotation.y += sw.twist * o;
    c.hips.rotation.y += sw.twist * 0.35 * o;
  }
  c.big.end.rotation.z = caged ? 1.8 : 0.2 + Math.sin(t * 3) * 0.1;
  smallFwd = act === Act.SpitWind ? 1 : 0;
  c.small.root.rotation.z = caged ? 1.4 : Math.sin(gait) * 0.5 * run + lean * 0.6 + smallFwd * 0.8 + (act === Act.PounceWind ? 1.8 * Math.min(1, u * 2) : 0);
  c.small.root.rotation.x = caged ? 0.4 : 0.2 + Math.sin(t * 7) * 0.05;
  c.small.mid.rotation.z = caged ? 2 : 0.6 + Math.sin(t * 5) * 0.15;
  c.strands.forEach((g, i) => { g.rotation.x = Math.sin(t * 2.1 + i) * 0.35; g.rotation.z = Math.sin(t * 1.6 + i * 2) * 0.3 + lean * 0.8 + run * 0.4; });
  // The chest mouth glows and swells before it spits; the tumors pulse.
  const pulse = sacGlow + 0.15 * Math.sin(t * 4);
  c.sac.scale.set(1 + sacGlow * 0.5, 1 + sacGlow * 0.6, 1 + sacGlow * 0.5);
  c.sacMat.emissiveIntensity = 0.6 + pulse * 2.6;
  c.tumors.forEach((m, i) => m.scale.setScalar(1 + 0.06 * Math.sin(t * 3 + i * 1.7) + sacGlow * 0.15));
}

// ---------------------------------------------------------------- people

interface Sci { g: THREE.Group; legs: THREE.Object3D[]; arms: THREE.Object3D[]; x: number; z: number; home: { x: number; z: number }; exit: { x: number; z: number }; face: number; gone: boolean; idle: number }

function scientist(seed: number): Omit<Sci, 'x' | 'z' | 'home' | 'exit' | 'face' | 'gone' | 'idle'> {
  const r = rng(seed);
  const g = new THREE.Group();
  const k = new Kit(g);
  const skinC = [0xe8c0a0, 0xc89a78, 0x8a5a3a, 0xf0d0b8][Math.floor(r() * 4)];
  k.box(0, 0.78, 0, 0.36, 0.62, 0.24, 0xf4f6f8, { mat: 'satin' }); // the coat
  k.part(new THREE.CylinderGeometry(0.2, 0.25, 0.4, 8), 0xf4f6f8, 0, 0.62, 0, { mat: 'satin' }); // its skirt
  k.box(0, 1.25, 0.13, 0.16, 0.14, 0.02, 0x6a8ad8); // a shirt and tie under it
  k.sphere(0, 1.55, 0, 0.13, skinC, { seg: 10 });
  k.sphere(0, 1.62, -0.01, 0.135, [0x2a1a10, 0x6a4a2a, 0xd8d0c0, 0x1a1a1a][Math.floor(r() * 4)], { seg: 10, sy: 0.6 }); // hair
  k.box(0.11, 1.56, 0, 0.03, 0.05, 0.2, 0x1a1a1a); // glasses
  if (r() < 0.6) k.box(0.18, 1.0, 0.05, 0.02, 0.28, 0.2, 0x2a6aa8); // a clipboard
  k.flush();
  const limb = (x: number, y: number, z: number, len: number, w: number, c: number) => {
    const p = new THREE.Group(); p.position.set(x, y, z);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, w), new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }));
    m.position.y = -len / 2; m.castShadow = true; p.add(m); g.add(p); return p;
  };
  const legs = [limb(0, 0.5, 0.09, 0.5, 0.11, 0x2a3040), limb(0, 0.5, -0.09, 0.5, 0.11, 0x2a3040)];
  const arms = [limb(0, 1.36, 0.22, 0.55, 0.09, 0xf4f6f8), limb(0, 1.36, -0.22, 0.55, 0.09, 0xf4f6f8)];
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  return { g, legs, arms };
}

// ---------------------------------------------------------------- the map

export const lab: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const r = rng(2187);

  // Floor: white epoxy panels, hazard striping and a containment ring around the tank, drains.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0xd8dce0, [{ color: 0xc8ccd2, n: 1600, size: [1, 3], alpha: 0.4 }, { color: 0xe8ecf0, n: 900, size: [1, 2], alpha: 0.5 }], 11);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    g.strokeStyle = css(0xa8aeb6, 0.8); g.lineWidth = 1.2;
    for (let x = -hx; x <= hx; x += 2) { g.beginPath(); g.moveTo(px(x), 0); g.lineTo(px(x), h); g.stroke(); }
    for (let z = -hz; z <= hz; z += 2) { g.beginPath(); g.moveTo(0, pz(z)); g.lineTo(w, pz(z)); g.stroke(); }
    // Containment ring: yellow/black chevrons round the tank, a red keep-out circle.
    const tk = arena.boxes.find((b) => b.kind === 'tank') ?? { x: 0, z: 0 };
    const cx = px(tk.x), cz = pz(tk.z), R1 = (2.9 / W) * w, R2 = (3.4 / W) * w;
    for (let i = 0; i < 40; i++) {
      const a0 = (i / 40) * Math.PI * 2, a1 = ((i + 1) / 40) * Math.PI * 2;
      g.fillStyle = i % 2 ? '#1a1a1a' : '#f0c020';
      g.beginPath(); g.arc(cx, cz, R2, a0, a1); g.arc(cx, cz, R1, a1, a0, true); g.closePath(); g.fill();
    }
    g.strokeStyle = css(0xd02a1a, 0.8); g.lineWidth = (0.08 / W) * w; g.beginPath(); g.arc(cx, cz, (2.4 / W) * w, 0, Math.PI * 2); g.stroke();
    // Walkway lines and stencils.
    g.fillStyle = css(0x3a7ad8, 0.55);
    for (const zz of [-hz + 0.9, hz - 0.9]) g.fillRect(px(-hx + 1), pz(zz) - 2, px(hx - 1) - px(-hx + 1), 4);
    g.fillStyle = css(0x1a1a1a, 0.5); g.font = `bold ${Math.round(h * 0.03)}px monospace`; g.textAlign = 'center';
    for (const [x, z, t] of [[-10, 0, 'SECTOR 7'], [10, 0, 'SECTOR 7'], [tk.x, tk.z + 4, 'KEEP CLEAR'], [-tk.x, -tk.z - 3.4, 'COLD STORAGE']] as const) g.fillText(t, px(x), pz(z));
    // Drain grates.
    for (const [x, z] of [[-6, -6], [6, 6], [-13, 6], [13, -6]]) { g.fillStyle = '#5a626c'; g.fillRect(px(x) - 10, pz(z) - 10, 20, 20); g.strokeStyle = '#2a2e34'; for (let i = -8; i <= 8; i += 4) { g.beginPath(); g.moveTo(px(x) + i, pz(z) - 9); g.lineTo(px(x) + i, pz(z) + 9); g.stroke(); } }
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 0.35));
  group.add(floorMesh(300, 300, canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#2a2e34'; g.fillRect(0, 0, w, h); g.strokeStyle = '#3a4048'; g.lineWidth = 2; g.strokeRect(0, 0, w, h);
  }, [75, 75]), 0xffffff, 0.6, -0.03));

  // Screens: normal readouts, and an alarm version for after the breach.
  const screenTex = (alarm: boolean) => canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = alarm ? '#3a0606' : '#06141a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = alarm ? '#ff3a2a' : '#3affb0'; g.lineWidth = 2;
    if (alarm) {
      g.fillStyle = '#ff3a2a'; g.font = 'bold 30px monospace'; g.textAlign = 'center';
      g.fillText('CONTAINMENT', w / 2, h * 0.42); g.fillText('BREACH', w / 2, h * 0.75);
    } else {
      g.beginPath(); for (let x = 0; x < w; x += 4) g.lineTo(x, h * 0.4 + Math.sin(x * 0.12) * 14 + Math.sin(x * 0.41) * 5); g.stroke();
      g.fillStyle = '#3affb0'; g.font = '14px monospace';
      for (let i = 0; i < 4; i++) g.fillText(['VITALS 112', 'TEMP 4.1C', 'SEDATION 98%', 'SUBJECT 07'][i], 8, h * 0.68 + i * 13);
    }
  });
  const calm = screenTex(false), alarmTex = screenTex(true);
  const screens: THREE.Mesh[] = [];
  const glass = new THREE.MeshStandardMaterial({ color: GLASS, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  const podGlass = new THREE.MeshStandardMaterial({ color: 0x9ad8ff, emissive: 0x2a6aa8, emissiveIntensity: 0.6, roughness: 0.3, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
  const ledMat = new THREE.MeshBasicMaterial({ color: 0x3aff8a, toneMapped: false, side: THREE.DoubleSide });
  const leds: THREE.Mesh[] = [];

  // ---------------------------------------------------------------- cover
  ctx.boxes('console').forEach((b) => console_(kit, b, screens, calm));
  ctx.boxes('bench').forEach((b, i) => bench(kit, b, 40 + i));
  ctx.boxes('rack').forEach((b) => rack(kit, b, leds, ledMat));
  for (const b of ctx.boxes('pod')) { const glows: THREE.Mesh[] = []; const s = ctx.sub(); pod(s.kit, b, podGlass, glows); s.kit.flush(); for (const g of glows) s.obj.add(g); ctx.occluder(s.obj, b, b.h + 0.2); }
  ctx.boxes('drums').forEach((b) => drums(kit, b));
  ctx.boxes('crate').forEach((b) => hazCrate(kit, b));
  // The tank's partner across the room: a walk-in sample freezer, frosted, breathing cold vapor.
  const vapor: THREE.Sprite[] = [];
  for (const b of ctx.boxes('freezer')) {
    const s = ctx.sub(), k = s.kit;
    k.box(b.x, 0, b.z, b.w, b.h, b.d, 0xd8e0e8, { mat: 'metal' });
    k.box(b.x, b.h, b.z, b.w + 0.1, 0.12, b.d + 0.1, STEEL_D, { mat: 'metal' });
    const fz = b.z - b.d / 2 - 0.01; // its door faces the middle
    k.box(b.x, 0.1, fz, b.w - 0.3, b.h - 0.5, 0.04, 0xc8d4e0, { mat: 'satin' });
    k.box(b.x + b.w * 0.3, 1.2, fz - 0.04, 0.08, 0.5, 0.06, 0x2a2e34, { mat: 'metal' });
    k.box(b.x, 2.2, fz - 0.03, 0.9, 0.5, 0.02, 0x9ad8ff, { mat: 'glow' });
    k.box(b.x, 0.5, fz - 0.03, b.w - 0.3, 0.12, 0.02, HAZ, { shadow: false });
    for (const sx of [-1, 1]) k.box(b.x + sx * (b.w / 2 + 0.15), 0, b.z, 0.3, 2.6, 0.5, STEEL, { mat: 'metal' }); // compressors
    k.flush();
    ctx.occluder(s.obj, b, b.h + 0.3);
    for (let i = 0; i < 5; i++) {
      const v = glowSprite(b.x + (i - 2) * 0.35, 0.3, fz - 0.3, 1.2, 0xd8f0ff, 0.15);
      v.material.blending = THREE.NormalBlending; v.userData = { ph: i * 1.3, x: v.position.x, z: fz - 0.3 };
      group.add(v); vapor.push(v);
    }
  }
  for (const b of ctx.boxes('pillar')) { const s = ctx.sub(); pillar(s.kit, b); s.kit.flush(); ctx.occluder(s.obj, b, b.h + 1.6); }
  for (const b of ctx.boxes('cabinet')) { const glows: THREE.Mesh[] = []; cabinet(kit, b, glass, glows); for (const g of glows) group.add(g); }
  for (const m of [...screens, ...leds]) group.add(m);

  // ---------------------------------------------------------------- the tank
  const tankBox = ctx.boxes('tank')[0] ?? { x: 0, z: 0, w: 1.8, d: 1.8, h: 3.6 };
  const TR = Math.max(tankBox.w, tankBox.d) * 0.73, TH = tankBox.h, base = 0.55, cap = TH - 0.45;
  const tank = ctx.sub();
  {
    const k = tank.kit;
    k.cyl(tankBox.x, 0, tankBox.z, TR + 0.12, base, STEEL_D, { seg: 28, mat: 'metal' });
    k.cyl(tankBox.x, base - 0.08, tankBox.z, TR + 0.16, 0.1, STEEL, { seg: 28, mat: 'metal' });
    k.cyl(tankBox.x, cap, tankBox.z, TR + 0.12, TH - cap, STEEL_D, { seg: 28, mat: 'metal' });
    k.cyl(tankBox.x, cap, tankBox.z, TR + 0.16, 0.08, STEEL, { seg: 28, mat: 'metal' });
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; k.box(tankBox.x + Math.cos(a) * (TR + 0.08), base, tankBox.z + Math.sin(a) * (TR + 0.08), 0.12, cap - base, 0.12, STEEL, { mat: 'metal', ry: -a }); }
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2; k.box(tankBox.x + Math.cos(a) * (TR + 0.13), 0.2, tankBox.z + Math.sin(a) * (TR + 0.13), 0.08, 0.14, 0.08, i % 2 ? HAZ : 0x1a1a1a); }
    // Hoses and cables off the top, running off to the back wall.
    for (let i = 0; i < 3; i++) {
      const pts = [new THREE.Vector3(tankBox.x + (i - 1) * 0.4, TH, tankBox.z - 0.2), new THREE.Vector3(tankBox.x + (i - 1) * 0.6 - 2, TH + 1.6, tankBox.z - 3), new THREE.Vector3(-hx * 0.3 + i, 4.8, -hz - 0.4)];
      k.part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.06 + i * 0.01, 6), [0x1a1a1a, 0x2a4a8a, 0x8a2a1a][i], 0, 0, 0, { mat: 'satin', shadow: false });
    }
    k.box(tankBox.x + TR + 0.13, 1.0, tankBox.z, 0.06, 0.4, 0.5, 0x1a1a1a, { mat: 'satin' }); // a control panel on the side
    k.box(tankBox.x + TR + 0.17, 1.1, tankBox.z, 0.01, 0.2, 0.36, 0x3affb0, { mat: 'glow' });
    k.flush();
  }
  const fluidMat = new THREE.MeshStandardMaterial({ color: 0x3ab84a, emissive: GOO, emissiveIntensity: 0.55, roughness: 0.1, transparent: true, opacity: 0.42, depthWrite: false });
  const fluid = new THREE.Mesh(new THREE.CylinderGeometry(TR - 0.02, TR - 0.02, cap - base - 0.2, 28, 1), fluidMat);
  fluid.position.set(tankBox.x, base + (cap - base - 0.2) / 2, tankBox.z);
  fluid.renderOrder = 5;
  const tankGlass = new THREE.Mesh(new THREE.CylinderGeometry(TR, TR, cap - base, 28, 1, true), glass.clone());
  tankGlass.position.set(tankBox.x, base + (cap - base) / 2, tankBox.z);
  tankGlass.renderOrder = 6;
  const crackTex = canvasTex(512, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const rr = rng(5);
    g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 1.6;
    for (let n = 0; n < 7; n++) {
      const cx = w * (0.1 + n * 0.13), cy = h * (0.35 + rr() * 0.4);
      for (let s = 0; s < 9; s++) {
        let x = cx, y = cy; const a = rr() * Math.PI * 2;
        g.beginPath(); g.moveTo(x, y);
        for (let t = 0; t < 6; t++) { x += Math.cos(a + (rr() - 0.5) * 0.9) * (10 + rr() * 22); y += Math.sin(a + (rr() - 0.5) * 0.9) * (10 + rr() * 22); g.lineTo(x, y); }
        g.stroke();
      }
    }
  });
  const crackMat = new THREE.MeshBasicMaterial({ map: crackTex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const cracks = new THREE.Mesh(new THREE.CylinderGeometry(TR + 0.01, TR + 0.01, cap - base, 28, 1, true), crackMat);
  cracks.position.copy(tankGlass.position); cracks.renderOrder = 7;
  for (const m of [fluid, tankGlass, cracks]) tank.obj.add(m);
  // What's left once it's out: jagged glass teeth round the base.
  const remains = new THREE.Group();
  {
    const k = new Kit(remains);
    const rr = rng(9);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2, hgt = 0.3 + rr() * 1.1;
      const g = new THREE.ConeGeometry(0.16 + rr() * 0.1, hgt, 3); g.scale(1, 1, 0.12);
      k.part(g, GLASS, tankBox.x + Math.cos(a) * TR, base + hgt / 2, tankBox.z + Math.sin(a) * TR, { mat: glass, ry: -a + Math.PI / 2, rz: (rr() - 0.5) * 0.3 });
    }
    for (let i = 0; i < 6; i++) { const a = rr() * Math.PI * 2; k.part(new THREE.ConeGeometry(0.2, 0.5 + rr() * 0.6, 3).scale(1, 1, 0.12), GLASS, tankBox.x + Math.cos(a) * TR, cap - 0.3, tankBox.z + Math.sin(a) * TR, { mat: glass, rx: Math.PI, ry: -a + Math.PI / 2 }); }
    k.flush();
    remains.visible = false;
    tank.obj.add(remains);
  }
  ctx.occluder(tank.obj, tankBox, TH + 0.6);
  const tankGlow = lightPool(tankBox.x, tankBox.z, 4.5, GOO, 0.3);
  group.add(tankGlow);
  const tankLight = new THREE.PointLight(GOO, 14, 9, 1.6);
  tankLight.position.set(tankBox.x, 2.0, tankBox.z);
  group.add(tankLight);
  const bubbles: THREE.Sprite[] = [];
  for (let i = 0; i < (low ? 10 : 22); i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softGlow(), color: 0xc8ffd0, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.scale.setScalar(0.06 + r() * 0.08); s.userData = { a: r() * Math.PI * 2, rad: r() * (TR - 0.15), y: r(), sp: 0.3 + r() * 0.6 };
    group.add(s); bubbles.push(s);
  }
  // Green slime spilled across the floor once it breaks out (grows in).
  const spill = new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3aa83a, emissive: GOO, emissiveIntensity: 0.35, roughness: 0.05, transparent: true, opacity: 0.75 }));
  spill.position.set(tankBox.x + 0.4, 0.015, tankBox.z + 0.3); spill.scale.set(0.01, 1, 0.01); spill.visible = false;
  group.add(spill);

  // ---------------------------------------------------------------- the creature
  const beast = creature();
  group.add(beast.root);
  beast.root.position.set(tankBox.x, 0, tankBox.z);
  // The swipe's streak: a flat arc at claw height that trails the claw as it whips across, then fades.
  const ARC_FROM = SLASH_FROM - 0.6, ARC_TO = SLASH_TO + 0.65, ARC_SEG = 32, ARC_TAIL = 1.7;
  const slashArc = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.6, ARC_SEG, 1, ARC_FROM - Math.PI / 2, ARC_TO - ARC_FROM),
    new THREE.MeshBasicMaterial({ color: 0xffe2c8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  slashArc.rotation.x = -Math.PI / 2; slashArc.position.y = 1.15; slashArc.visible = false;
  beast.root.add(slashArc);
  // A sickly green light rides with it (so it stands out of the red), and a glow on the floor under it.
  const beastLight = new THREE.PointLight(ACID, 0, 7, 1.6);
  const beastPool = lightPool(0, 0, 2.2, ACID, 0);
  group.add(beastLight, beastPool);
  const shown = { x: tankBox.x, z: tankBox.z, facing: Math.PI / 2, gait: 0, speed: 0, lastX: tankBox.x, lastZ: tankBox.z, sac: 0, swiped: false };

  // ---------------------------------------------------------------- walls (far sides), rail (near sides)
  const wallH = 5.2;
  const backZ = -hz - 0.3, leftX = -hx - 0.3;
  // The back wall, open where the observation window is (x0..x1, y 2.5..4.5).
  const WX0 = -9, WX1 = 5, WY0 = 2.5, WY1 = 4.5, wl = -hx - 0.7, wr = hx + 0.7;
  kit.box(0, 0, backZ - 0.2, W + 1.4, WY0, 0.4, 0xd8dce0, { mat: 'satin' });
  kit.box(0, WY1, backZ - 0.2, W + 1.4, wallH - WY1, 0.4, 0xd8dce0, { mat: 'satin' });
  kit.box((wl + WX0) / 2, WY0, backZ - 0.2, WX0 - wl, WY1 - WY0, 0.4, 0xd8dce0, { mat: 'satin' });
  kit.box((WX1 + wr) / 2, WY0, backZ - 0.2, wr - WX1, WY1 - WY0, 0.4, 0xd8dce0, { mat: 'satin' });
  // The observation room behind it: a dim floor and back wall, desks.
  kit.box((WX0 + WX1) / 2, 0, backZ - 2.2, WX1 - WX0 + 0.4, 2.0, 3.6, 0x1a1e24, { mat: 'satin', shadow: false });
  kit.box((WX0 + WX1) / 2, 0, backZ - 4.1, WX1 - WX0 + 0.4, wallH, 0.2, 0x2a3038, { mat: 'satin', shadow: false });
  for (let x = WX0 + 1; x < WX1; x += 3.4) kit.box(x + 1, 2.0, backZ - 1.6, 1.6, 0.75, 0.7, 0x3a4048, { mat: 'satin', shadow: false });
  for (let x = WX0 + 1.5; x < WX1; x += 3.4) kit.box(x, 3.9, backZ - 4.0, 1.2, 0.5, 0.02, 0x3affb0, { mat: 'glow', shadow: false });
  kit.box(leftX - 0.2, 0, 0, 0.4, wallH, D + 1.0, 0xd8dce0, { mat: 'satin' });
  kit.box(0, 0, backZ, W + 1.2, 0.25, 0.06, 0x3a4048, { mat: 'satin' });
  kit.box(leftX, 0, 0, 0.06, 0.25, D, 0x3a4048, { mat: 'satin' });
  for (let x = -hx; x <= hx; x += 3) kit.box(x, 0, backZ, 0.24, wallH, 0.16, STEEL, { mat: 'metal' });
  for (let z = -hz; z <= hz; z += 3) kit.box(leftX, 0, z, 0.16, wallH, 0.24, STEEL, { mat: 'metal' });
  // The observation room: a long window high on the back wall, people looking down.
  {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(WX1 - WX0, WY1 - WY0), new THREE.MeshStandardMaterial({ color: 0x7ab8c8, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.28, depthWrite: false }));
    win.position.set((WX0 + WX1) / 2, (WY0 + WY1) / 2, backZ + 0.01); group.add(win);
  }
  kit.box(-2, 2.5, backZ + 0.04, 14.4, 0.12, 0.12, STEEL_D, { mat: 'metal' });
  kit.box(-2, 4.5, backZ + 0.04, 14.4, 0.12, 0.12, STEEL_D, { mat: 'metal' });
  for (let x = -9; x <= 5; x += 3.5) kit.box(x, 2.5, backZ + 0.05, 0.1, 2.1, 0.1, STEEL_D, { mat: 'metal' });
  // Blast doors (the scientists' way out), pipes along the walls, a biohazard sign, wall screens.
  const doorsAt = [{ x: hx - 3, z: backZ }, { x: leftX, z: hz - 3.5 }, { x: -hx + 3.5, z: backZ }];
  for (const d of doorsAt) {
    const alongX = d.z === backZ;
    kit.at(d.x, 0, d.z, alongX ? 0 : Math.PI / 2, () => {
      kit.box(0, 0, 0.05, 2.6, 3.0, 0.12, 0x5a626c, { mat: 'metal' });
      for (let y = 0.2; y < 2.9; y += 0.5) kit.box(0, y, 0.12, 2.6, 0.22, 0.02, y % 1 < 0.5 ? HAZ : 0x1a1a1a, { shadow: false, rz: 0 });
      kit.box(0, 3.0, 0.1, 3.0, 0.3, 0.2, STEEL_D, { mat: 'metal' });
      kit.box(1.6, 1.2, 0.1, 0.2, 0.3, 0.06, 0x1a1a1a);
    });
  }
  for (const y of [4.7, 4.95]) {
    kit.rod(0, y, backZ + 0.25, 0.07, W + 1, y < 4.8 ? 0x8a9098 : 0x2a6aa8, { mat: 'metal' });
    kit.part(new THREE.CylinderGeometry(0.07, 0.07, D + 0.6, 10), y < 4.8 ? 0x8a9098 : 0xd8a020, leftX + 0.25, y, 0, { mat: 'metal', rx: Math.PI / 2 });
  }
  const wallScreens: THREE.Mesh[] = [];
  for (const [x, z, ry] of [[6, backZ + 0.03, 0], [12, backZ + 0.03, 0], [leftX + 0.03, -6, Math.PI / 2], [leftX + 0.03, 3, Math.PI / 2]] as const) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshBasicMaterial({ map: calm, toneMapped: false }));
    m.position.set(x, 2.9, z); m.rotation.y = ry; group.add(m); wallScreens.push(m);
  }
  {
    const bio = canvasTex(128, 128, (g, w, h) => {
      g.fillStyle = '#f0c020'; g.beginPath(); g.moveTo(w / 2, 4); g.lineTo(w - 4, h - 8); g.lineTo(4, h - 8); g.closePath(); g.fill();
      g.strokeStyle = '#1a1a1a'; g.lineWidth = 6; g.stroke();
      g.lineWidth = 7; for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + (i / 3) * Math.PI * 2; g.beginPath(); g.arc(w / 2 + Math.cos(a) * 14, h * 0.62 + Math.sin(a) * 14, 12, 0, Math.PI * 2); g.stroke(); }
    });
    for (const [x, z, ry] of [[-12, backZ + 0.03, 0], [leftX + 0.03, -1.5, Math.PI / 2]] as const) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: bio, transparent: true }));
      m.position.set(x, 2.2, z); m.rotation.y = ry; group.add(m);
    }
  }
  // Near sides: a low glass-and-steel rail, the floor going on past it into the dark.
  for (const [x0, z0, x1, z1] of [[hx + 0.3, -hz, hx + 0.3, hz + 0.3], [-hx, hz + 0.3, hx + 0.3, hz + 0.3]] as const) {
    const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(-(z1 - z0), x1 - x0);
    kit.at((x0 + x1) / 2, 0, (z0 + z1) / 2, ang, () => {
      kit.box(0, 0.95, 0, len, 0.06, 0.08, STEEL, { mat: 'metal' });
      for (let t = -len / 2; t <= len / 2; t += 2) kit.box(t, 0, 0, 0.06, 0.98, 0.06, STEEL, { mat: 'metal' });
      kit.box(0, 0.12, 0, len, 0.08, 0.04, 0x3a7ad8, { mat: 'glow' });
    });
  }
  // Ceiling lamps over the far walls only (anything over the field would hide it).
  const lampPools: THREE.Mesh[] = [];
  for (let x = -hx + 3; x < hx; x += 6) {
    kit.box(x, 4.6, backZ + 0.9, 2.4, 0.08, 0.3, 0xf0f8ff, { mat: 'glow' });
    const p = lightPool(x, backZ + 2.5, 3.4, 0xd8ecff, 0.18); group.add(p); lampPools.push(p);
  }
  // Red alarm beacons on the walls, dark until the breach: a lamp, a spinning beam, a light.
  const beacons: { lamp: THREE.Sprite; cone: THREE.Mesh; light: THREE.PointLight; ph: number }[] = [];
  const beaconAt = low ? [[-6, backZ + 0.3], [leftX + 0.3, 4]] : [[-12, backZ + 0.3], [3, backZ + 0.3], [14, backZ + 0.3], [leftX + 0.3, -7], [leftX + 0.3, 6]];
  for (const [i, [x, z]] of beaconAt.entries()) {
    kit.cyl(x, 4.0, z, 0.14, 0.12, 0x2a2a2a, { mat: 'metal' });
    kit.cyl(x, 4.12, z, 0.12, 0.2, 0x6a1010, { mat: 'glossy' });
    const lamp = glowSprite(x, 4.22, z, 0.9, 0xff2a1a, 0);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(1.4, 6, 16, 1, true).translate(0, -3, 0).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    cone.position.set(x, 4.2, z);
    const light = new THREE.PointLight(0xff2a1a, 0, 18, 1.4);
    light.position.set(x + (z === backZ + 0.3 ? 0 : 1.5), 3.6, z + (z === backZ + 0.3 ? 1.5 : 0));
    group.add(lamp, cone, light);
    beacons.push({ lamp, cone, light, ph: i * 1.3 });
  }
  // A big red wash over the floor once the alarm is on (sweeps with the beacons).
  const redPools: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) { const p = lightPool(0, 0, 7, 0xff2a1a, 0); group.add(p); redPools.push(p); }

  // ---------------------------------------------------------------- scientists
  // The scientists work round the tank.
  const sc = W / 38, sciSpots = [{ x: -2.4, z: -7.2 }, { x: 2.4, z: -7.4 }, { x: 2.6, z: -10.5 }, { x: -1.9, z: -11 }, { x: 5.6, z: -7.6 }, { x: -6.6, z: -10 }].map((p) => ({ x: p.x * sc, z: p.z * sc }));
  const sci: Sci[] = sciSpots.map((p, i) => {
    const s = scientist(31 + i * 7);
    group.add(s.g);
    const exit = doorsAt.reduce((a, d) => (Math.hypot(d.x - p.x, d.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? d : a));
    const face = Math.atan2(tankBox.z - p.z, tankBox.x - p.x);
    return { ...s, x: p.x, z: p.z, home: p, exit: { x: exit.x + (exit.z === backZ ? 0 : 1), z: exit.z + (exit.z === backZ ? 1 : 0) }, face, gone: false, idle: r() * 10 };
  });
  // The ones up in the observation room (only their top halves show through the window).
  const watchers: THREE.Group[] = [];
  for (let i = 0; i < (low ? 2 : 4); i++) {
    const s = scientist(91 + i * 5);
    s.g.position.set(-7 + i * 3.4, 2.0, backZ - 0.9); s.g.rotation.y = -Math.PI / 2;
    group.add(s.g); watchers.push(s.g);
  }

  // ---------------------------------------------------------------- state over time
  let alarm = 0; // 0..1 fades in on the breach
  let broke = false, crackU = 0;
  // The glass going (yusef: "make sure the glass breaks when the alien crawls out"): the tube
  // bursts outward in big glinting pieces, mostly on the side it climbs out, with a white flash
  // and a gush of fluid; the pieces stay strewn across the floor until the next game.
  interface Shard { m: THREE.Mesh; vx: number; vy: number; vz: number; sx: number; sz: number; rest: boolean }
  let shards: Shard[] = [];
  const shardMat = new THREE.MeshStandardMaterial({ color: 0xe8fff4, emissive: 0x4a8a7a, emissiveIntensity: 0.5, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
  const shardGeos = Array.from({ length: 6 }, (_, i) => {
    const rr = rng(200 + i), g = new THREE.BufferGeometry(), w = 0.12 + rr() * 0.3, h = 0.15 + rr() * 0.45;
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, w, rr() * 0.1, 0, w * (0.2 + rr() * 0.6), h, 0], 3));
    g.computeVertexNormals();
    return g;
  });
  const flash = glowSprite(tankBox.x, 2, tankBox.z, 0.1, 0xe8fff0, 0);
  group.add(flash);
  let flashT = 0, gush = 0;
  const shatter = (towardX: number, towardZ: number) => {
    const ta = Math.atan2(towardZ - tankBox.z, towardX - tankBox.x);
    for (let i = 0; i < (low ? 40 : 90); i++) {
      // Most of it blows out the way it's coming through; some goes every way.
      const a = i % 3 ? ta + (Math.random() - 0.5) * 2.2 : Math.random() * Math.PI * 2, y = base + Math.random() * (cap - base);
      const m = new THREE.Mesh(shardGeos[i % shardGeos.length], shardMat);
      m.position.set(tankBox.x + Math.cos(a) * TR, y, tankBox.z + Math.sin(a) * TR);
      m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      const k = 0.6 + Math.random() * 0.9; m.scale.setScalar(k);
      group.add(m);
      const sp = (i % 3 ? 4 : 2) + Math.random() * 5;
      shards.push({ m, vx: Math.cos(a) * sp, vy: 1.5 + Math.random() * 4, vz: Math.sin(a) * sp, sx: (Math.random() - 0.5) * 18, sz: (Math.random() - 0.5) * 18, rest: false });
    }
    flashT = 0.35; gush = 1;
  };
  // Its landing ring: where a pounce comes down (red, filling as it gets close), on the floor from
  // the crouch until it lands. Follows you during the crouch, then holds still.
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const ringFillMat = new THREE.MeshBasicMaterial({ color: 0xe0142a, transparent: true, opacity: 0, depthWrite: false });
  const pounceRing = new THREE.Mesh(new THREE.RingGeometry(BEAST.pounceRadius - 0.14, BEAST.pounceRadius, 48), ringMat);
  const pounceFill = new THREE.Mesh(new THREE.CircleGeometry(1, 48), ringFillMat);
  for (const m of [pounceRing, pounceFill]) { m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 3; group.add(m); }
  const ringShown = { x: 0, z: 0 };

  // Its death (yusef 2026-12-05): the game freezes with the camera on it; it thrashes and swells for
  // BEAST.deathBurst s, then bursts (a flash, chunks of it everywhere, an acid splash where it stood).
  // Look only: the blast hurts nobody.
  const splat = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshStandardMaterial({ color: 0x5aa01a, emissive: 0x3a7a0a, emissiveIntensity: 0.8, roughness: 0.1, transparent: true, opacity: 0.8, depthWrite: false }));
  splat.rotation.x = -Math.PI / 2; splat.visible = false; group.add(splat);
  const boomFlash = glowSprite(0, 1.5, 0, 1, 0xf0ffd0, 0);
  group.add(boomFlash);
  const gibMats = [0x7a1a2c, 0x4a2248, 0xb89ca0, 0x9aff3a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.25, metalness: 0.1, emissive: c === 0x9aff3a ? 0x4a8a1a : 0x1a050c }));
  const gibGeo = new THREE.IcosahedronGeometry(0.16, 0);
  const BOOM_T = 0.45;
  let dead = false, burst = false, boomT = 0;
  const blowUp = (x: number, z: number) => {
    burst = true; boomT = BOOM_T;
    boomFlash.position.set(x, 1.5, z);
    splat.position.set(x, 0.03, z); splat.scale.setScalar(0.3); splat.visible = true;
    for (let i = 0; i < (low ? 30 : 70); i++) {
      const a = Math.random() * Math.PI * 2, sp = 3 + Math.random() * 9;
      const m = new THREE.Mesh(gibGeo, gibMats[i % gibMats.length]);
      m.position.set(x, 0.8 + Math.random() * 2, z);
      m.scale.set(0.6 + Math.random() * 1.6, 0.5 + Math.random(), 0.6 + Math.random() * 1.4);
      group.add(m);
      shards.push({ m, vx: Math.cos(a) * sp, vy: 3 + Math.random() * 7, vz: Math.sin(a) * sp, sx: (Math.random() - 0.5) * 14, sz: (Math.random() - 0.5) * 14, rest: false });
    }
  };

  const resetTank = () => {
    dead = burst = false; boomT = 0; splat.visible = false; (boomFlash.material as THREE.SpriteMaterial).opacity = 0;
    broke = false; crackU = 0; alarm = 0;
    tankGlass.visible = fluid.visible = cracks.visible = true; remains.visible = false; spill.visible = false; spill.scale.set(0.01, 1, 0.01);
    crackMat.opacity = 0;
    for (const s of shards) group.remove(s.m);
    shards = [];
    for (const s of sci) { s.gone = false; s.x = s.home.x; s.z = s.home.z; s.g.visible = true; }
    for (const m of [...screens, ...wallScreens]) (m.material as THREE.MeshBasicMaterial).map = calm;
  };

  let lastPlayers: FrameCtx['players'] = [];
  const nearestTo = (x: number, z: number) => lastPlayers.filter((p) => p.alive).sort((p, q) => Math.hypot(p.x - x, p.z - z) - Math.hypot(q.x - x, q.z - z))[0] ?? { x: x + 1, z };
  const drawBeast = (f: FrameCtx, b: BeastState | undefined) => {
    const dt = Math.min(0.05, f.dt);
    const phase = b?.phase ?? 0;
    const caged = phase < 2;
    const tx = b ? b.x : tankBox.x, tz = b ? b.z : tankBox.z;
    // Smooth toward the sim's position (it moves 0.1 m a tick; frames fall between ticks).
    const k = 1 - Math.exp(-dt * 28);
    shown.x += (tx - shown.x) * k; shown.z += (tz - shown.z) * k;
    if (Math.hypot(tx - shown.x, tz - shown.z) > 3) { shown.x = tx; shown.z = tz; }
    const moved = Math.hypot(shown.x - shown.lastX, shown.z - shown.lastZ);
    shown.lastX = shown.x; shown.lastZ = shown.z;
    shown.speed += (moved / Math.max(1e-3, dt) - shown.speed) * Math.min(1, dt * 10);
    shown.gait += moved * 2.6;
    const want = b ? b.facing : Math.PI / 2 + f.time * 0.05;
    let dd = want - shown.facing; while (dd > Math.PI) dd -= 2 * Math.PI; while (dd < -Math.PI) dd += 2 * Math.PI;
    shown.facing += dd * Math.min(1, dt * 12);
    const act = b?.act ?? 0;
    const n = act === Act.PounceWind ? BEAST.pounceWindup : act === Act.Pounce ? BEAST.pounceTime : act === Act.SpitWind ? BEAST.spitWindup : act === Act.Leap ? BEAST.leapTime : act === Act.Stagger ? BEAST.railStagger : act === Act.Feed ? BEAST.feed : act === Act.SwipeWind ? BEAST.swipeWindup : act === Act.Recover ? (shown.swiped ? BEAST.swipeRecover : BEAST.pounceRecover) : 1;
    const u = b ? Math.max(0, Math.min(1, 1 - b.actTicks / Math.max(1, n * 60))) : 0;
    shown.sac += ((act === Act.SpitWind ? 1 : 0) - shown.sac) * Math.min(1, dt * 8);
    if (act === Act.SwipeWind) shown.swiped = true; else if (act !== Act.Recover) shown.swiped = false;
    dead = phase === 3;
    const deathT = dead && b ? b.t / 60 : 0;
    if (dead && !burst && deathT >= BEAST.deathBurst) blowUp(shown.x, shown.z);
    if (!dead && burst) { burst = false; splat.visible = false; } // a rollback undid the kill
    pose(beast, f.time, shown.gait, caged || dead ? 0 : shown.speed, caged || dead ? 0 : act, u, caged, dead ? 0 : shown.sac, shown.swiped);
    const sl = caged || dead ? null : slash(act, u, shown.swiped);
    slashArc.visible = !!sl && sl.p > 0.02 && sl.out > 0.05;
    if (sl && slashArc.visible) {
      const head = (sl.yaw + sl.twist - ARC_FROM) / (ARC_TO - ARC_FROM), tail = head - ARC_TAIL / (ARC_TO - ARC_FROM);
      const a = Math.max(0, Math.floor(tail * ARC_SEG)), z = Math.min(ARC_SEG, Math.ceil(head * ARC_SEG));
      slashArc.geometry.setDrawRange(a * 6, Math.max(0, z - a) * 6);
      const gone = act === Act.Recover ? Math.max(0, 1 - u / (SLASH_REC * 1.5)) : 1; // gone soon after the follow-through
      (slashArc.material as THREE.MeshBasicMaterial).opacity = 0.38 * Math.min(1, sl.p * 4) * gone;
    }
    // In a pounce it flies: a high arc from where it sprang to the ring.
    const arc = act === Act.Pounce && !dead ? Math.sin(u * Math.PI) * 2.6 : 0;
    beast.root.position.set(shown.x, caged ? 0.25 + Math.sin(f.time * 0.8) * 0.12 + (phase === 1 ? Math.sin(f.time * 30) * 0.04 : 0) : arc, shown.z);
    beast.root.rotation.set(caged ? Math.sin(f.time * 0.5) * 0.1 : 0, -shown.facing, phase === 1 ? Math.sin(f.time * 17) * 0.12 : 0);
    // Dying: it thrashes and swells, then bursts.
    const swell = dead && !burst ? Math.min(1, deathT / BEAST.deathBurst) : 0;
    if (swell > 0) {
      beast.root.position.x += Math.sin(f.time * 61) * 0.06 * swell; beast.root.position.z += Math.sin(f.time * 47) * 0.06 * swell;
      beast.root.rotation.z = Math.sin(f.time * 37) * 0.15 * swell;
    }
    beast.root.scale.setScalar(caged ? CAGED_SCALE : 1.46 * (1 + 0.22 * swell * swell));
    if (boomT > 0 || splat.visible) {
      boomT = Math.max(0, boomT - dt);
      (boomFlash.material as THREE.SpriteMaterial).opacity = (boomT / BOOM_T) ** 1.2;
      boomFlash.scale.setScalar(4 + (1 - boomT / BOOM_T) * 12);
      splat.scale.setScalar(splat.scale.x + (2.8 - splat.scale.x) * Math.min(1, dt * 6));
    }
    beastLight.position.set(shown.x, 2.2, shown.z);
    beastLight.intensity = caged ? 0 : 9 + shown.sac * 20;
    beastPool.position.set(shown.x, 0.025, shown.z);
    (beastPool.material as THREE.MeshBasicMaterial).opacity = caged ? 0 : 0.22 + shown.sac * 0.3;
    beast.eyes.color.setHex(caged && phase === 0 ? 0x8a7a3a : 0xffd23a);
    beast.root.visible = !burst;
    if (burst) beastLight.intensity = 0;
    else if (dead) beastLight.intensity = 12 + 30 * swell; // the acid glow builds up before it bursts
    beastPool.visible = !burst;
    // The pounce's landing ring.
    const ringOn = !dead && !!b && (act === Act.PounceWind || act === Act.Pounce);
    pounceRing.visible = pounceFill.visible = ringOn;
    if (ringOn) {
      if (act === Act.PounceWind) { ringShown.x += (b.aimX - ringShown.x) * k; ringShown.z += (b.aimZ - ringShown.z) * k; }
      else { ringShown.x = b.aimX; ringShown.z = b.aimZ; }
      const total = BEAST.pounceWindup + BEAST.pounceTime;
      const done = act === Act.PounceWind ? u * BEAST.pounceWindup : BEAST.pounceWindup + u * BEAST.pounceTime;
      const g = Math.min(1, done / total);
      pounceRing.position.set(ringShown.x, 0.05, ringShown.z);
      pounceFill.position.set(ringShown.x, 0.04, ringShown.z);
      pounceFill.scale.setScalar(Math.max(0.05, g) * BEAST.pounceRadius);
      ringMat.opacity = 0.65 + 0.35 * Math.max(0, Math.sin(f.time * 22));
      ringFillMat.opacity = 0.18 + 0.25 * g;
    } else { ringShown.x = shown.x; ringShown.z = shown.z; }
  };

  return {
    look: { bg: 0x0e1216, fog: [0x10161c, 45, 110], hemi: [0xd8ecff, 0x2a3038, 1.15], sun: [0xe8f4ff, 1.9], sunPos: [-10, 26, 12], exposure: 1.05 },
    lighting: () => ({ k: 1 - alarm * 0.62, red: alarm * 0.55 }),
    onBeast: (e) => {
      if (e.what === 'loose' && !broke) { broke = true; const q = nearestTo(e.x, e.z); shatter(q.x, q.z); }
    },
    update: (f) => {
      const dt = Math.min(0.05, f.dt);
      const b = f.beast;
      lastPlayers = f.players;
      const phase = b?.phase ?? 0;
      if (phase === 0 && (broke || alarm > 0 || crackU > 0)) resetTank();
      // The glass: whole, cracking (spreading cracks, the thing thrashing), gone.
      if (phase === 1) {
        crackU = Math.min(1, crackU + dt / BEAST.crackTime);
        crackMat.opacity = 0.25 + crackU * 0.75;
      }
      if (phase >= 2 && !broke) { broke = true; shatter(b ? b.aimX : tankBox.x + 1, b ? b.aimZ : tankBox.z); }
      if (phase >= 1) {
        alarm = Math.min(1, alarm + dt * 1.5);
        for (const m of [...screens, ...wallScreens]) (m.material as THREE.MeshBasicMaterial).map = alarmTex;
      }
      if (broke) {
        tankGlass.visible = fluid.visible = cracks.visible = false; remains.visible = true;
        spill.visible = true;
        const sNow = spill.scale.x + (3.6 - spill.scale.x) * Math.min(1, dt * (1.2 + gush * 5));
        spill.scale.set(sNow, 1, sNow * 0.8);
      }
      fluidMat.emissiveIntensity = 0.5 + 0.12 * Math.sin(f.time * 2) + (phase === 1 ? 0.4 * Math.abs(Math.sin(f.time * 13)) : 0);
      tankLight.intensity = broke ? 4 : 14 + 3 * Math.sin(f.time * 2);
      (tankGlow.material as THREE.MeshBasicMaterial).opacity = broke ? 0.12 : 0.3;
      for (const s of bubbles) {
        const u = s.userData as { a: number; rad: number; y: number; sp: number };
        u.y = (u.y + dt * u.sp * (phase === 1 ? 3 : 1) / (cap - base)) % 1;
        s.visible = !broke;
        s.position.set(tankBox.x + Math.cos(u.a + f.time * 0.3) * u.rad, base + 0.1 + u.y * (cap - base - 0.3), tankBox.z + Math.sin(u.a + f.time * 0.3) * u.rad);
      }
      for (const s of shards) {
        if (s.rest) continue;
        s.vy -= 14 * dt;
        s.m.position.x += s.vx * dt; s.m.position.y += s.vy * dt; s.m.position.z += s.vz * dt;
        s.m.rotation.x += s.sx * dt; s.m.rotation.z += s.sz * dt;
        if (s.m.position.y <= 0.02) {
          // Hit the floor: skitter, then lie flat where it stopped.
          s.m.position.y = 0.02; s.vx *= 0.45; s.vz *= 0.45; s.vy = Math.abs(s.vy) * 0.2; s.sx *= 0.4; s.sz *= 0.4;
          if (Math.hypot(s.vx, s.vz) < 0.3) { s.rest = true; s.m.rotation.set(-Math.PI / 2, 0, Math.random() * 6); }
        }
        const hx2 = arena.width / 2 - 0.1, hz2 = arena.depth / 2 - 0.1;
        if (Math.abs(s.m.position.x) > hx2) { s.vx = -s.vx * 0.3; s.m.position.x = Math.sign(s.m.position.x) * hx2; }
        if (Math.abs(s.m.position.z) > hz2) { s.vz = -s.vz * 0.3; s.m.position.z = Math.sign(s.m.position.z) * hz2; }
      }
      flashT = Math.max(0, flashT - dt);
      (flash.material as THREE.SpriteMaterial).opacity = (flashT / 0.35) ** 1.5;
      flash.scale.setScalar(2 + (1 - flashT / 0.35) * 6);
      gush = Math.max(0, gush - dt * 0.8);
      drawBeast(f, b);
      // Alarm: beacons spin, red light sweeps the floor; the white lamps die down.
      beacons.forEach((bc, i) => {
        const a = f.time * 4.2 + bc.ph;
        (bc.lamp.material as THREE.SpriteMaterial).opacity = alarm * (0.6 + 0.4 * Math.max(0, Math.sin(a * 2)));
        (bc.cone.material as THREE.MeshBasicMaterial).opacity = alarm * 0.16;
        bc.cone.rotation.y = a;
        bc.light.intensity = alarm * (22 + 18 * Math.max(0, Math.sin(a + i)));
      });
      redPools.forEach((p, i) => {
        const a = f.time * 0.9 + (i * Math.PI) / 2;
        p.position.set(Math.cos(a) * hx * 0.55, 0.03, Math.sin(a * 1.3) * hz * 0.55);
        (p.material as THREE.MeshBasicMaterial).opacity = alarm * (0.16 + 0.1 * Math.max(0, Math.sin(f.time * 8 + i)));
      });
      for (const p of lampPools) (p.material as THREE.MeshBasicMaterial).opacity = 0.18 * (1 - alarm * 0.8);
      ledMat.color.setHex(alarm > 0.5 ? (Math.sin(f.time * 12) > 0 ? 0xff2a1a : 0x3a0a0a) : Math.sin(f.time * 3) > -0.6 ? 0x3aff8a : 0x1a6a3a);
      // Scientists: at work (shuffling, turning to the tank), then running for the doors.
      for (const s of sci) {
        if (s.gone) continue;
        let tx = s.home.x, tz = s.home.z, sp = 0.6, panic = phase >= 1;
        if (panic) { tx = s.exit.x; tz = s.exit.z; sp = 4.5; }
        else { s.idle += dt; tx += Math.sin(s.idle * 0.3) * 0.6; tz += Math.cos(s.idle * 0.23) * 0.4; }
        const dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz);
        const step = Math.min(d, sp * dt);
        if (d > 0.05) { s.x += (dx / d) * step; s.z += (dz / d) * step; s.face = Math.atan2(dz, dx); }
        else if (!panic) s.face = Math.atan2(tankBox.z - s.z, tankBox.x - s.x);
        if (panic && d < 0.4) { s.gone = true; s.g.visible = false; continue; }
        const moving = d > 0.05 ? Math.min(1, sp / 2) : 0, sw = Math.sin(f.time * (panic ? 14 : 6) + s.home.x) * 0.7 * moving;
        s.g.position.set(s.x, panic ? Math.abs(sw) * 0.05 : 0, s.z);
        s.g.rotation.y = -s.face;
        s.legs[0].rotation.z = sw; s.legs[1].rotation.z = -sw;
        // Panicking: arms up and flailing.
        s.arms[0].rotation.z = panic ? Math.PI * 0.85 + Math.sin(f.time * 17) * 0.3 : -sw * 0.6;
        s.arms[1].rotation.z = panic ? Math.PI * 0.85 + Math.sin(f.time * 15 + 1) * 0.3 : sw * 0.6;
        // Out of the way of the players: anyone right on top of one doesn't see them.
        s.g.visible = !f.players.some((p) => p.alive && Math.hypot(p.x - s.x, p.z - s.z) < 0.7);
      }
      vapor.forEach((v) => {
        const u = (f.time * 0.4 + (v.userData.ph as number)) % 1;
        v.position.set(v.userData.x as number, 0.15 + u * 0.5, (v.userData.z as number) - u * 0.6);
        v.scale.setScalar(0.6 + u * 1.4);
        (v.material as THREE.SpriteMaterial).opacity = 0.22 * Math.sin(u * Math.PI);
      });
      watchers.forEach((w, i) => {
        w.position.x = -7 + i * 3.4 + (phase >= 1 ? Math.sin(f.time * 6 + i) * 1.2 : Math.sin(f.time * 0.3 + i) * 0.3);
        w.rotation.y = phase >= 1 ? f.time * 3 + i : -Math.PI / 2;
      });
    },
  };
};
