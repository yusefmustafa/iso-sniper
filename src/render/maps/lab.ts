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
  root: THREE.Group; body: THREE.Group; neck: THREE.Group; head: THREE.Group; jaw: THREE.Group[]; sac: THREE.Mesh; sacMat: THREE.MeshStandardMaterial;
  hind: Limb[]; fore: Limb[]; eyes: THREE.MeshBasicMaterial; tendrils: THREE.Group[];
}

/**
 * A lumpy organic shape: an ellipsoid pushed in and out by smooth noise, mottled in its vertex
 * colors (lighter on top, darker and bruised in the creases, raw patches here and there).
 */
function blob(rx: number, ry: number, rz: number, seed: number, base: number, o: { noise?: number; freq?: number; under?: number; mottle?: number; raw?: number; seg?: number } = {}): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, o.seg ?? 22, Math.round((o.seg ?? 22) * 0.75));
  const p = g.attributes.position, n = p.count;
  const col = new Float32Array(n * 3);
  const c0 = new THREE.Color(base), dark = new THREE.Color(0x2a2234), rawC = new THREE.Color(0x8a1a34), light = new THREE.Color(0xd8e0c0);
  const s = seed * 1.37, f = o.freq ?? 2.6, amp = o.noise ?? 0.12;
  const tmp = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const nz = Math.sin(x * f * 1.7 + s) * Math.sin(y * f * 2.3 + s * 2) * Math.sin(z * f * 1.9 + s * 3) + 0.5 * Math.sin(x * f * 3.1 + z * f * 2.7 + s);
    const k = 1 + amp * nz;
    p.setXYZ(i, x * rx * k, y * ry * k, z * rz * k);
    tmp.copy(c0);
    if (y < 0) tmp.lerp(light, -y * (o.under ?? 0.35)); // a paler belly
    const m = Math.sin(x * 7 + s) * Math.sin(y * 6 + s * 0.7) * Math.sin(z * 8 + s * 1.3);
    if (m > 0.25) tmp.lerp(dark, Math.min(1, (m - 0.25) * 2.2) * (o.mottle ?? 0.6));
    if (o.raw && m < -0.72) tmp.lerp(rawC, o.raw);
    tmp.multiplyScalar(0.8 + 0.2 * (nz * 0.5 + 0.5)); // creases darker
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export function creature(): Creature {
  // Wet, sickly skin with a faint glow of its own, so it reads under the red alarm lights.
  const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.05, emissive: 0x16300c, emissiveIntensity: 1 });
  const hide = 0x8a9a78, pale = 0xb8c4a0, bone = 0xe0d4b4, raw = 0x9a1e3a, claw = 0x1e1a1a;
  const B = (parent: THREE.Object3D, geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, skin); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; parent.add(m); return m;
  };
  const K = (parent: THREE.Object3D, fn: (k: Kit) => void) => { const g = new THREE.Group(); const k = new Kit(g); fn(k); k.flush(); parent.add(g); return g; };
  const bonePart = { mat: skin };

  const root = new THREE.Group();
  // The pelvis is the pivot: it rears up around it.
  const body = new THREE.Group(); body.position.set(-0.45, 1.0, 0); root.add(body);
  B(body, blob(0.5, 0.42, 0.44, 1, hide, { raw: 0.5 }), 0, 0, 0);
  // Chest: hunched up and forward of the hips, bigger than them.
  B(body, blob(0.78, 0.56, 0.58, 2, pale, { noise: 0.14, raw: 0.6 }), 0.68, 0.34, 0, 0, 0, 0.35);
  B(body, blob(0.5, 0.36, 0.42, 3, hide, { noise: 0.18, under: 0.5 }), 0.5, -0.12, 0, 0, 0, 0.1); // the gut, sagging
  // Ribs showing through on both sides: bone arcs over dark, raw hollows.
  K(body, (k) => {
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const x = 0.35 + i * 0.16, y = 0.32 + i * 0.05;
        k.part(new THREE.TorusGeometry(0.33 - i * 0.02, 0.028, 5, 12, Math.PI * 0.75), bone, x, y, s * 0.42, { mat: skin, rx: s > 0 ? 0 : Math.PI, rz: -Math.PI * 0.62 + 0.35 });
      }
      k.part(new THREE.SphereGeometry(0.2, 12, 8).scale(1.5, 0.8, 0.3), 0x5a1020, 0.62, 0.38, s * 0.5, { mat: skin, rz: 0.35 });
    }
    // Spines down the back, longest over the shoulders, curving back.
    for (let i = 0; i < 9; i++) {
      const t = i / 8, x = -0.35 + t * 1.25, y = 0.4 + Math.sin(t * Math.PI) * 0.5 + t * 0.2, L = 0.18 + Math.sin(t * Math.PI) * 0.38;
      k.part(new THREE.ConeGeometry(0.06 + L * 0.08, L, 5), bone, x, y + L * 0.4, 0, { mat: skin, rz: 0.6 - t * 0.3 });
      if (i % 2) for (const s of [-1, 1]) k.part(new THREE.ConeGeometry(0.04, L * 0.6, 4), bone, x, y + 0.05, s * 0.2, { mat: skin, rz: 0.5, rx: s * 0.6 });
    }
  });
  // The tail: tapering segments that curl, with a barb.
  const tail = new THREE.Group(); tail.position.set(-0.45, -0.05, 0); body.add(tail);
  for (let i = 0; i < 5; i++) B(tail, blob(0.2 - i * 0.03, 0.16 - i * 0.022, 0.16 - i * 0.022, 10 + i, hide, { noise: 0.1 }), -i * 0.22, -i * i * 0.025, 0);
  K(tail, (k) => k.part(new THREE.ConeGeometry(0.05, 0.3, 5), bone, -1.12, -0.42, 0, { mat: skin, rz: 2.3 }));

  // Neck and head, low and forward off the chest.
  const neck = new THREE.Group(); neck.position.set(1.3, 0.55, 0); body.add(neck);
  for (let i = 0; i < 3; i++) B(neck, blob(0.2, 0.2 - i * 0.015, 0.2 - i * 0.015, 20 + i, i % 2 ? hide : pale, { noise: 0.15 }), i * 0.15, -i * 0.05, 0);
  // The throat sac: where the acid comes from. Translucent, veined, it swells and glows before it spits.
  const sacMat = new THREE.MeshStandardMaterial({ color: 0x6aa83a, emissive: ACID, emissiveIntensity: 0.6, roughness: 0.12, transparent: true, opacity: 0.82 });
  const sac = new THREE.Mesh(blob(0.24, 0.2, 0.22, 30, 0xffffff, { noise: 0.2, mottle: 0 }), sacMat);
  sac.position.set(0.2, -0.24, 0); sac.castShadow = true; neck.add(sac);
  K(neck, (k) => { for (let i = 0; i < 4; i++) k.part(new THREE.TorusGeometry(0.22, 0.012, 3, 14, Math.PI * 0.8), 0x2a4a1a, 0.2, -0.24, 0, { mat: skin, ry: (i / 4) * Math.PI, rx: 0.4 }); });
  const head = new THREE.Group(); head.position.set(0.48, -0.05, 0); neck.add(head);
  B(head, blob(0.36, 0.22, 0.26, 40, pale, { noise: 0.12, mottle: 0.4 }), 0, 0.04, 0);
  B(head, blob(0.28, 0.12, 0.3, 41, hide, { noise: 0.2 }), -0.08, 0.2, 0); // a heavy brow
  K(head, (k) => { for (const s of [-1, 1]) for (let i = 0; i < 2; i++) k.part(new THREE.ConeGeometry(0.045, 0.34 - i * 0.12, 5), bone, -0.2 - i * 0.1, 0.24, s * (0.15 + i * 0.06), { mat: skin, rz: 1.95, rx: s * (0.5 + i * 0.3) }); });
  const eyes = new THREE.MeshBasicMaterial({ color: 0xffd23a, toneMapped: false });
  K(head, (k) => {
    for (const [x, y, z, r] of [[0.2, 0.14, 0.13, 0.04], [0.2, 0.14, -0.13, 0.04], [0.14, 0.2, 0.19, 0.03], [0.14, 0.2, -0.19, 0.03], [0.25, 0.08, 0.2, 0.024], [0.25, 0.08, -0.2, 0.024], [0.08, 0.24, 0.1, 0.02], [0.08, 0.24, -0.1, 0.02]] as const) {
      k.part(new THREE.SphereGeometry(r, 8, 6), 0xffffff, x, y, z, { mat: eyes });
    }
  });
  // The maw: a round hole lined with rings of teeth, inside four petal jaws that peel open.
  K(head, (k) => {
    k.part(new THREE.CircleGeometry(0.15, 16).rotateY(Math.PI / 2), 0x3a0812, 0.33, 0, 0, { mat: skin });
    for (const [rr, xx] of [[0.13, 0.32], [0.09, 0.3]] as const) for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; k.part(new THREE.ConeGeometry(0.016, 0.08, 4), bone, xx, Math.sin(a) * rr, Math.cos(a) * rr, { mat: skin, rz: -Math.PI / 2 - Math.sin(a) * 0.7, rx: Math.cos(a) * 0.7 }); }
    for (let i = 0; i < 3; i++) k.part(new THREE.SphereGeometry(0.03, 6, 6).scale(0.8, 2.4, 0.8), GOO, 0.32, -0.14 - i * 0.05, (i - 1) * 0.07, { mat: 'glow' }); // drool
  });
  const jaw: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const p = new THREE.Group(); p.position.set(0.28, 0, 0); p.rotation.x = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const petal = new THREE.Group(); p.add(petal);
    B(petal, blob(0.2, 0.05, 0.12, 50 + i, i % 2 ? hide : pale, { noise: 0.15, mottle: 0.3 }), 0.14, 0.1, 0);
    K(petal, (k) => { for (let t = 0; t < 4; t++) k.part(new THREE.ConeGeometry(0.018, 0.1, 4), bone, 0.06 + t * 0.07, 0.06, (t - 1.5) * 0.045, { mat: skin, rz: Math.PI }); });
    head.add(p); jaw.push(p);
  }
  // Feelers hanging off the jaw.
  const tendrils: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const t = new THREE.Group(); t.position.set(0.22, -0.16, (i - 1.5) * 0.09);
    for (let sgm = 0; sgm < 4; sgm++) B(t, blob(0.03 - sgm * 0.005, 0.06, 0.03 - sgm * 0.005, 60 + i * 4 + sgm, raw, { noise: 0.1, mottle: 0.2 }), 0.03 * sgm, -0.1 * sgm - 0.04, 0);
    head.add(t); tendrils.push(t);
  }

  // Limbs. Hind legs: a heavy thigh, a long shin bent back, a clawed foot. Forelimbs: long and
  // sinewy, knuckle-walking on three scythe claws.
  const limb = (at: THREE.Vector3, a: number, b: number, ra: number, rb: number, c: number, hind: boolean, seed: number): Limb => {
    const root = new THREE.Group(); root.position.copy(at); body.add(root);
    B(root, blob(ra, a / 2 + ra * 0.6, ra, seed, c, { noise: 0.12, raw: 0.3 }), 0, -a / 2, 0);
    if (hind) B(root, blob(ra * 1.5, ra * 1.7, ra * 1.25, seed + 1, c), 0.05, -0.08, 0);
    const mid = new THREE.Group(); mid.position.set(0, -a, 0); root.add(mid);
    B(mid, blob(rb, b / 2 + rb * 0.5, rb, seed + 2, shade(c, 0.9), { noise: 0.1, mottle: 0.7 }), 0, -b / 2, 0);
    K(mid, (k) => k.part(new THREE.ConeGeometry(0.04, 0.2, 5), bone, -0.06, -0.02, 0, { ...bonePart, rz: 1.2 })); // a spur at the joint
    const end = new THREE.Group(); end.position.set(0, -b, 0); mid.add(end);
    B(end, blob(rb * 1.5, rb * 0.8, rb * 1.4, seed + 3, shade(c, 0.75)), 0.06, -0.02, 0);
    K(end, (k) => { for (let i = 0; i < 3; i++) {
      // A claw: a curved hook (two cones), long on the forelimbs.
      const L = hind ? 0.18 : 0.34, z = (i - 1) * 0.08;
      k.part(new THREE.ConeGeometry(0.035, L, 5), claw, 0.08 + L * 0.4, -0.05, z, { mat: 'glossy', rz: -Math.PI / 2 - (hind ? 0.25 : 0.55) });
      k.part(new THREE.ConeGeometry(0.02, L * 0.5, 4), claw, 0.1 + L * 0.85, -0.05 - L * 0.35, z, { mat: 'glossy', rz: -Math.PI + 0.1 });
    } });
    return { root, mid, end };
  };
  const hind: Limb[] = [], fore: Limb[] = [];
  for (const s of [-1, 1]) {
    hind.push(limb(new THREE.Vector3(-0.05, -0.1, s * 0.4), 0.52, 0.6, 0.15, 0.09, hide, true, 70 + (s > 0 ? 5 : 0)));
    fore.push(limb(new THREE.Vector3(1.05, 0.28, s * 0.52), 0.68, 0.8, 0.09, 0.07, pale, false, 80 + (s > 0 ? 5 : 0)));
  }
  return { root, body, neck, head, jaw, sac, sacMat, hind, fore, eyes, tendrils };
}

/** Pose the creature for this frame. `gait` is a running phase; `act`/`u` what it's doing and how far in. */
export function pose(c: Creature, t: number, gait: number, speed: number, act: number, u: number, caged: boolean, sacGlow: number) {
  const run = Math.min(1, speed / BEAST.speed), fast = act === Act.Charge;
  // Defaults: hunched forward, walking.
  let pitch = 0.15, bob = Math.abs(Math.sin(gait)) * 0.08 * run, neckR = -0.25, headR = 0.05, jawOpen = 0.1 + 0.08 * Math.sin(t * 3), rearUp = 0;
  if (caged) { pitch = 0.5 + Math.sin(t * 0.6) * 0.1; neckR = -0.6; jawOpen = 0.05; }
  else if (act === Act.ChargeWind) { rearUp = Math.min(1, u * 1.6); jawOpen = 0.9; }
  else if (act === Act.Charge) { pitch = 0.35; neckR = -0.05; jawOpen = 0.7; }
  else if (act === Act.Recover) { neckR = -0.5 + Math.sin(t * 22) * 0.2; headR = Math.sin(t * 18) * 0.3; }
  else if (act === Act.SpitWind) { neckR = -0.9 * Math.min(1, u * 1.5); jawOpen = 0.4 + u * 0.6; }
  else if (act === Act.Stagger) { pitch = -0.25 * (1 - u); neckR = 0.3 * (1 - u); jawOpen = 0.8; }
  else if (act === Act.Feed) { pitch = 0.55; neckR = -0.9 + Math.sin(t * 16) * 0.15; jawOpen = 0.5 + 0.5 * Math.abs(Math.sin(t * 14)); }
  else if (act === Act.Leap) { pitch = 0.2 - Math.sin(u * Math.PI) * 0.5; jawOpen = 1; }
  c.body.rotation.z = -pitch + rearUp * 0.95;
  c.body.position.y = 1.0 + bob + rearUp * 0.35 + (act === Act.Leap ? Math.sin(u * Math.PI) * 1.3 : 0);
  c.neck.rotation.z = neckR - rearUp * 0.8 + Math.sin(t * 1.3) * 0.05;
  c.head.rotation.z = headR + rearUp * 0.3;
  c.head.rotation.x = Math.sin(t * 0.9) * 0.15;
  c.jaw.forEach((p) => { p.children[0].rotation.z = 0.1 + jawOpen * 0.95; });
  c.tendrils.forEach((g, i) => { g.rotation.x = Math.sin(t * 3 + i) * 0.4; g.rotation.z = Math.sin(t * 2.3 + i * 2) * 0.3 + run * 0.6; });
  // Legs: hind pair push in a gallop (both together when charging), forelimbs reach and pull.
  const stride = fast ? 0.9 : 0.55;
  c.hind.forEach((l, i) => {
    const ph = gait + (fast ? 0 : i * Math.PI);
    const sw = caged ? 0.9 + Math.sin(t * 0.8 + i) * 0.2 : Math.sin(ph) * stride * run;
    l.root.rotation.z = -sw + pitch - 0.25 - rearUp * 0.9;
    l.mid.rotation.z = (caged ? -1.6 : -0.9 - Math.max(0, Math.cos(ph)) * 0.6 * run) + rearUp * 0.3;
    l.end.rotation.z = 1.0 - (caged ? 0.4 : 0);
  });
  c.fore.forEach((l, i) => {
    const ph = gait + Math.PI / 2 + (fast ? 0.3 * i : i * Math.PI);
    const sw = caged ? -1.0 : Math.sin(ph) * stride * 1.2 * run;
    const reach = rearUp ? -1.6 - Math.sin(t * 9 + i) * 0.3 : act === Act.Feed ? -0.9 + Math.sin(t * 12 + i * 2) * 0.4 : 0;
    l.root.rotation.z = sw + pitch + 0.25 + reach;
    l.mid.rotation.z = caged ? 1.8 : 0.7 + Math.max(0, -Math.cos(ph)) * 0.5 * run + (rearUp ? 0.9 : 0);
    l.end.rotation.z = -0.6;
    l.root.rotation.x = (i ? 1 : -1) * (0.15 + rearUp * 0.4);
  });
  const pulse = sacGlow + 0.15 * Math.sin(t * 4);
  c.sac.scale.setScalar(1 + sacGlow * 0.6 + 0.04 * Math.sin(t * 5));
  c.sacMat.emissiveIntensity = 0.5 + pulse * 2.2;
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
  // A sickly green light rides with it (so it stands out of the red), and a glow on the floor under it.
  const beastLight = new THREE.PointLight(ACID, 0, 7, 1.6);
  const beastPool = lightPool(0, 0, 2.2, ACID, 0);
  group.add(beastLight, beastPool);
  const shown = { x: tankBox.x, z: tankBox.z, facing: Math.PI / 2, gait: 0, speed: 0, lastX: tankBox.x, lastZ: tankBox.z, sac: 0 };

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
  interface Shard { m: THREE.Mesh; vx: number; vy: number; vz: number; spin: number; life: number }
  let shards: Shard[] = [];
  const shardGeo = new THREE.ConeGeometry(0.08, 0.25, 3).scale(1, 1, 0.15);
  const shatter = () => {
    for (let i = 0; i < (low ? 24 : 50); i++) {
      const a = Math.random() * Math.PI * 2, y = base + Math.random() * (cap - base);
      const m = new THREE.Mesh(shardGeo, glass);
      m.position.set(tankBox.x + Math.cos(a) * TR, y, tankBox.z + Math.sin(a) * TR);
      group.add(m);
      const sp = 3 + Math.random() * 6;
      shards.push({ m, vx: Math.cos(a) * sp, vy: 1 + Math.random() * 4, vz: Math.sin(a) * sp, spin: (Math.random() - 0.5) * 20, life: 2.5 + Math.random() });
    }
  };
  const resetTank = () => {
    broke = false; crackU = 0; alarm = 0;
    tankGlass.visible = fluid.visible = cracks.visible = true; remains.visible = false; spill.visible = false; spill.scale.set(0.01, 1, 0.01);
    crackMat.opacity = 0;
    for (const s of shards) group.remove(s.m);
    shards = [];
    for (const s of sci) { s.gone = false; s.x = s.home.x; s.z = s.home.z; s.g.visible = true; }
    for (const m of [...screens, ...wallScreens]) (m.material as THREE.MeshBasicMaterial).map = calm;
  };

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
    const n = act === Act.ChargeWind ? BEAST.chargeWindup : act === Act.SpitWind ? BEAST.spitWindup : act === Act.Leap ? BEAST.leapTime : act === Act.Stagger ? BEAST.stagger : act === Act.Feed ? BEAST.feed : act === Act.Recover ? BEAST.chargeRecover : 1;
    const u = b ? Math.max(0, Math.min(1, 1 - b.actTicks / Math.max(1, n * 60))) : 0;
    shown.sac += ((act === Act.SpitWind ? 1 : 0) - shown.sac) * Math.min(1, dt * 8);
    pose(beast, f.time, shown.gait, caged ? 0 : shown.speed, caged ? 0 : act, u, caged, shown.sac);
    beast.root.position.set(shown.x, caged ? 0.25 + Math.sin(f.time * 0.8) * 0.12 + (phase === 1 ? Math.sin(f.time * 30) * 0.04 : 0) : 0, shown.z);
    beast.root.rotation.set(caged ? Math.sin(f.time * 0.5) * 0.1 : 0, -shown.facing, phase === 1 ? Math.sin(f.time * 17) * 0.12 : 0);
    beast.root.scale.setScalar(caged ? 0.86 : 1.3);
    beastLight.position.set(shown.x, 2.2, shown.z);
    beastLight.intensity = caged ? 0 : 9 + shown.sac * 20;
    beastPool.position.set(shown.x, 0.025, shown.z);
    (beastPool.material as THREE.MeshBasicMaterial).opacity = caged ? 0 : 0.22 + shown.sac * 0.3;
    beast.eyes.color.setHex(caged && phase === 0 ? 0x8a7a3a : 0xffd23a);
  };

  return {
    look: { bg: 0x0e1216, fog: [0x10161c, 45, 110], hemi: [0xd8ecff, 0x2a3038, 1.15], sun: [0xe8f4ff, 1.9], sunPos: [-10, 26, 12], exposure: 1.05 },
    lighting: () => ({ k: 1 - alarm * 0.62, red: alarm * 0.55 }),
    onBeast: (e) => {
      if (e.what === 'loose' && !broke) { broke = true; shatter(); }
    },
    update: (f) => {
      const dt = Math.min(0.05, f.dt);
      const b = f.beast;
      const phase = b?.phase ?? 0;
      if (phase === 0 && (broke || alarm > 0 || crackU > 0)) resetTank();
      // The glass: whole, cracking (spreading cracks, the thing thrashing), gone.
      if (phase === 1) {
        crackU = Math.min(1, crackU + dt / BEAST.crackTime);
        crackMat.opacity = 0.25 + crackU * 0.75;
      }
      if (phase === 2 && !broke) { broke = true; shatter(); }
      if (phase >= 1) {
        alarm = Math.min(1, alarm + dt * 1.5);
        for (const m of [...screens, ...wallScreens]) (m.material as THREE.MeshBasicMaterial).map = alarmTex;
      }
      if (broke) {
        tankGlass.visible = fluid.visible = cracks.visible = false; remains.visible = true;
        spill.visible = true;
        const sNow = spill.scale.x + (3.4 - spill.scale.x) * Math.min(1, dt * 1.5);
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
      shards = shards.filter((s) => {
        s.life -= dt; s.vy -= 14 * dt;
        s.m.position.x += s.vx * dt; s.m.position.y = Math.max(0.03, s.m.position.y + s.vy * dt); s.m.position.z += s.vz * dt;
        if (s.m.position.y <= 0.03) { s.vx *= 0.6; s.vz *= 0.6; s.vy = Math.abs(s.vy) * 0.25; s.spin *= 0.5; }
        s.m.rotation.x += s.spin * dt; s.m.rotation.z += s.spin * 0.7 * dt;
        if (s.life <= 0) { group.remove(s.m); return false; }
        return true;
      });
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
