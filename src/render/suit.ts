import * as THREE from 'three';
import { seg, lowDetail, shadowDetail } from './detail';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Kit, plate, taper, alongX, box, ball, ring, type V3, type CyberArm } from './cyber';

/**
 * Armored power-suit snipers (F2 'Body'): fully enclosed, no skin or hair anywhere, a full helmet,
 * a dark ribbed undersuit with team-color armor over it. No backpacks, no antennas.
 *   specter: a sleek muscle suit. Segmented team-color muscle plates (pecs, abs, obliques, quads,
 *            forearms) over a ribbed undersuit, a round helmet with a big wraparound visor.
 *   warden:  a special-response trooper. A chest plate and belly lames, stacked shoulder lames,
 *            segmented bracers and shin guards, a load belt with pouches and drop-leg thigh rigs,
 *            a helmet with a respirator and a glowing visor slit.
 *   titan:   a heavy sniper frame. Big rounded shoulder shells, a thick chest plate, chunky gauntlets
 *            and knee guards, waist skirt plates, a helmet with a recessed visor band and a chin guard.
 * Armor plates are offset surfaces of the body (they follow its shape) with a thickness and a
 * rounded rim. Smooth shaded, merged per bone and material like the other looks.
 * Model space as in character.ts: +X forward, +Y up, +Z the character's right.
 */
export type SuitVariant = 'specter' | 'warden' | 'titan';

export interface SuitLook {
  parts: THREE.Object3D[];
  arms: CyberArm[]; // [right, left]
  flash: { mat: THREE.MeshStandardMaterial; base: number; shimmer: number }[];
  glow: THREE.MeshStandardMaterial;
  recolor(hex: number): void;
  setEnvironment(tex: THREE.Texture | null): void;
}

type Bones = {
  model: THREE.Object3D; upper: THREE.Object3D; head: THREE.Object3D; neckY: number;
  legs: { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D }[];
  upperArm: number; foreArm: number; hipY: number; thigh: number; shin: number; shoulderY: number;
};

export const rbox = (x: number, y: number, z: number, r = 0.012) => shadowDetail() ? new THREE.BoxGeometry(x, y, z) : new RoundedBoxGeometry(x, y, z, lowDetail() ? 1 : 2, Math.min(r, x / 2.2, y / 2.2, z / 2.2));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * A plate on a surface: fn(u, v, off) gives the point at (u, v) in [0, 1]^2, pushed `off` out along
 * the surface's normal. Builds the outer face at `off`, the inner face at `off - th`, and the walls;
 * the outer rim is pulled in by half the thickness so the edges read rounded. closedU wraps u.
 */
export function patch(fn: (u: number, v: number, off: number) => V3, nu: number, nv: number, off: number, th: number, closedU = false, pole = false) {
  nu = seg(nu); nv = seg(nv);
  const pos: number[] = [], idx: number[] = [];
  const grid = (o: number, rim: number) => {
    const base = pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const edge = (j === 0 && !pole) || j === nv || (!closedU && (i === 0 || i === nu));
      pos.push(...fn(i / nu, j / nv, edge ? o - rim : o));
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  };
  grid(off, th > 0 && !shadowDetail() ? th * 0.45 : 0);
  if (th > 0 && !shadowDetail()) {
    // The inner face of a plate lying on top of the surface (off >= th) is shut in by the outer face,
    // the walls and the body under it: never seen, so the light build leaves it out.
    if (!(lowDetail() && off - th >= -1e-6)) grid(off - th, 0);
    // Walls along the border (their own vertices so the rim keeps a crease).
    const border: [number, number][] = [];
    if (closedU) {
      for (const j of [0, nv]) { const loop: [number, number][] = []; for (let i = 0; i <= nu; i++) loop.push([i, j]); wall(loop); }
    } else {
      for (let i = 0; i < nu; i++) border.push([i, 0]);
      for (let j = 0; j < nv; j++) border.push([nu, j]);
      for (let i = nu; i > 0; i--) border.push([i, nv]);
      for (let j = nv; j >= 0; j--) border.push([0, j]);
      wall(border);
    }
  }
  function wall(loop: [number, number][]) {
    for (let k = 0; k + 1 < loop.length; k++) {
      const base = pos.length / 3;
      for (const [i, j] of [loop[k], loop[k + 1]]) { pos.push(...fn(i / nu, j / nv, off - th * 0.45)); pos.push(...fn(i / nu, j / nv, off - th)); }
      idx.push(base, base + 2, base + 3, base, base + 3, base + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---- the torso surface (model space). a: angle around +Y from the front (+X), toward +Z at +pi/2.
const TY = [0.96, 1.04, 1.12, 1.2, 1.28, 1.36, 1.44, 1.5, 1.55, 1.59, 1.625];
const TR = [0.15, 0.138, 0.14, 0.158, 0.19, 0.225, 0.248, 0.252, 0.225, 0.15, 0.072]; // half width
const TF = [0.115, 0.11, 0.115, 0.13, 0.158, 0.178, 0.18, 0.168, 0.135, 0.095, 0.068]; // front depth
const TB = [0.11, 0.1, 0.105, 0.125, 0.145, 0.155, 0.158, 0.15, 0.125, 0.09, 0.064]; // back depth
function curve(ys: number[], vs: number[], y: number) {
  if (y <= ys[0]) return vs[0];
  const n = ys.length - 1;
  if (y >= ys[n]) return vs[n];
  let i = 0;
  while (y > ys[i + 1]) i++;
  const t = (y - ys[i]) / (ys[i + 1] - ys[i]);
  const p0 = vs[Math.max(0, i - 1)], p1 = vs[i], p2 = vs[i + 1], p3 = vs[Math.min(n, i + 2)];
  const t2 = t * t, t3 = t2 * t; // Catmull-Rom
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
export function torso(a: number, y: number, off: number, bulk = 1): V3 {
  const ca = Math.cos(a), sa = Math.sin(a);
  const d = (ca >= 0 ? curve(TY, TF, y) : curve(TY, TB, y)) * bulk;
  return [(d + off) * ca, y, (curve(TY, TR, y) * bulk + off) * sa];
}
/** A plate on the torso: angles a0..a1, heights y0..y1. */
export const torsoPlate = (a0: number, a1: number, y0: number, y1: number, off: number, th: number, bulk = 1) =>
  patch((u, v, o) => torso(lerp(a0, a1, u), lerp(y0, y1, v), o, bulk), Math.max(4, Math.ceil(Math.abs(a1 - a0) * 9)), Math.max(3, Math.ceil((y1 - y0) * 60)), off, th, Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6);
/** A limb segment along +Y, radius rBot at y0 to rTop at y1 (a band when a0..a1 is a full turn). */
export const limb = (rBot: number, rTop: number, y0: number, y1: number, off: number, th: number, a0 = 0, a1 = Math.PI * 2, sx = 1) =>
  patch((u, v, o) => {
    const a = lerp(a0, a1, u), r = lerp(rBot, rTop, v) + o;
    return [r * Math.cos(a) * sx, lerp(y0, y1, v), r * Math.sin(a)];
  }, Math.max(4, Math.ceil(Math.abs(a1 - a0) * 4)), 4, off, th, Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6);
/** A plate on an ellipsoid (center c, radii r): a around +Y from the front, t the polar angle from the top. */
export const dome = (c: V3, r: V3, a0: number, a1: number, t0: number, t1: number, off: number, th: number, push?: (a: number, t: number) => V3) =>
  patch((u, v, o) => {
    const a = lerp(a0, a1, u), t = lerp(t0, t1, v);
    const st = Math.sin(t);
    const p: V3 = [c[0] + (r[0] + o) * st * Math.cos(a), c[1] + (r[1] + o) * Math.cos(t), c[2] + (r[2] + o) * st * Math.sin(a)];
    if (push) { const q = push(a, t); p[0] += q[0]; p[1] += q[1]; p[2] += q[2]; }
    return p;
  }, Math.max(4, Math.ceil(Math.abs(a1 - a0) * 6)), Math.max(3, Math.ceil(Math.abs(t1 - t0) * 8)), off, th, Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6, t0 === 0);

export function buildSuit(variant: SuitVariant, color: number, bones: Bones): SuitLook {
  const V = variant;
  const c = new THREE.Color(color);
  const DS = THREE.DoubleSide;
  // Armor: the team color, a little toward steel so it reads as painted plate, not plastic.
  // Most plates are steel with a hint of the team color; the accent plates (shoulders, helmet
  // stripes, knee guards) carry the full team color so you can tell players apart.
  // (Gunmetal first: a warm team color mixed in much further reads as skin.)
  const armorTint = (hex: number) => new THREE.Color(0x5f656e).lerp(new THREE.Color(hex), 0.025);
  const armor = new THREE.MeshStandardMaterial({ color: armorTint(color), roughness: 0.44, metalness: 0.62, emissive: c, emissiveIntensity: 0.0, side: DS, envMapIntensity: 0.8 });
  const accentTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x6b717a), 0.15);
  const accent = new THREE.MeshStandardMaterial({ color: accentTint(color), roughness: 0.36, metalness: 0.35, emissive: c, emissiveIntensity: 0.05, side: DS, envMapIntensity: 0.55 });
  const under = new THREE.MeshStandardMaterial({ color: 0x22252a, roughness: 0.62, metalness: 0.25, side: DS, envMapIntensity: 0.45 }); // undersuit
  const rib = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.42, metalness: 0.55, side: DS, envMapIntensity: 0.7 }); // gunmetal: ribs, faceplates, joints
  const gear = new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.78, metalness: 0.08, side: DS, envMapIntensity: 0.3 }); // belts, pouches, holsters
  const metal = new THREE.MeshStandardMaterial({ color: 0x5d636c, roughness: 0.3, metalness: 0.9, envMapIntensity: 1 });
  const visorTint = (hex: number) => new THREE.Color(0x06080b).lerp(new THREE.Color(hex), 0.1);
  const visor = new THREE.MeshStandardMaterial({ color: visorTint(color), roughness: 0.06, metalness: 0.9, emissive: c, emissiveIntensity: 0.22, side: DS, envMapIntensity: 1.5 });
  const glow = new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 1.5, side: DS });
  const hotTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.55);
  const hot = new THREE.MeshStandardMaterial({ color: hotTint(color), roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 2.6, side: DS });
  glow.userData.noShadow = hot.userData.noShadow = true;
  const envMats = [armor, accent, under, rib, gear, metal, visor];

  const kit = new Kit();
  const { model: m, upper: u, head: h, neckY: NY } = bones;
  const S = bones.shoulderY;
  const hy = 1.69 - NY;
  const HY = bones.hipY;
  const sph = (rx: number, ry: number, rz: number) => ball(rx, ry, rz, 16, 12);
  const titan = V === 'titan', warden = V === 'warden', specter = V === 'specter';
  const B = titan ? 1.06 : 1; // torso bulk
  const PI = Math.PI;

  // ================= undersuit torso, neck, pelvis =================
  kit.add(u, torsoPlate(-PI, PI, 0.97, 1.625, 0, 0, B), under);
  kit.add(u, taper(0.06, 0.07, 0.09, 16), under, [0.005, 1.6, 0]); // neck
  for (const y of [1.575, 1.6, 1.625]) kit.add(u, ring(0.064, 0.007, 16), rib, [0.005, y, 0]);
  // Ribbing along the flanks, where the plates leave the undersuit showing.
  for (let i = 0; i < 5; i++) for (const side of [-1, 1]) kit.add(u, torsoPlate(side * 1.25, side * 1.85, 1.02 + i * 0.045, 1.045 + i * 0.045, 0.006, 0.01, B), rib);
  kit.add(m, taper(0.152, 0.165, 0.15, 20), under, [0, HY + 0.05, 0]);

  // ================= torso armor =================
  if (specter) {
    // Muscle plates following the body: pecs split down the middle, three rows of abs,
    // obliques, lats and an upper back plate. A glow seam down the sternum.
    for (const side of [-1, 1]) {
      const s0 = side * 0.06, s1 = side * 1.05;
      kit.add(u, torsoPlate(Math.min(s0, s1), Math.max(s0, s1), 1.31, 1.57, 0.014, 0.02), armor); // pec
      for (let r = 0; r < 3; r++) {
        const y0 = 1.06 + r * 0.075;
        kit.add(u, torsoPlate(side > 0 ? 0.05 : -0.5, side > 0 ? 0.5 : -0.05, y0, y0 + 0.062, 0.012, 0.018), armor); // abs
      }
      kit.add(u, torsoPlate(side > 0 ? 0.6 : -1.15, side > 0 ? 1.15 : -0.6, 1.03, 1.27, 0.01, 0.016), armor); // oblique
      kit.add(u, torsoPlate(side > 0 ? 1.9 : -PI + 0.08, side > 0 ? PI - 0.08 : -1.9, 1.16, 1.42, 0.012, 0.018), armor); // lat
    }
    kit.add(u, torsoPlate(PI - 1.3, PI + 1.3, 1.44, 1.6, 0.012, 0.02), armor); // upper back and traps
    kit.add(u, torsoPlate(-0.04, 0.04, 1.08, 1.5, 0.006, 0.01), glow); // sternum seam
    kit.add(u, torsoPlate(PI - 0.03, PI + 0.03, 1.1, 1.42, 0.008, 0.01), glow); // spine seam
  } else if (warden) {
    // Chest plate up to the collar, three belly lames, a back plate, a gorget.
    kit.add(u, torsoPlate(-1.2, 1.2, 1.29, 1.585, 0.02, 0.026), armor);
    for (let i = 0; i < 3; i++) {
      const y1 = 1.3 - i * 0.07;
      kit.add(u, torsoPlate(-0.95 + i * 0.05, 0.95 - i * 0.05, y1 - 0.08, y1, 0.026 - i * 0.003, 0.02), armor);
    }
    kit.add(u, torsoPlate(PI - 1.25, PI + 1.25, 1.12, 1.58, 0.02, 0.026), armor); // back plate
    for (const y of [1.33, 1.2]) kit.add(u, torsoPlate(PI - 1.25, PI + 1.25, y, y + 0.006, 0.026, 0.008), gear); // back plate seams
    kit.add(u, torsoPlate(-PI, PI, 1.585, 1.63, 0.03, 0.03), armor); // gorget
    // Glow strips on the chest plate and cummerbund straps under the arms.
    for (const side of [-1, 1]) kit.add(u, torsoPlate(side > 0 ? 0.45 : -0.75, side > 0 ? 0.75 : -0.45, 1.47, 1.48, 0.03, 0.006), glow);
    for (const side of [-1, 1]) for (const y of [1.16, 1.24, 1.32]) kit.add(u, torsoPlate(side > 0 ? 1.15 : -2.0, side > 0 ? 2.0 : -1.15, y, y + 0.03, 0.016, 0.014), gear);
  } else {
    // Titan: a thick chest plate, vents, a belly plate, a thick back plate, a high collar.
    kit.add(u, torsoPlate(-1.35, 1.35, 1.25, 1.6, 0.03, 0.035, B), armor);
    for (const y of [1.32, 1.35, 1.38]) for (const side of [-1, 1]) kit.add(u, torsoPlate(side > 0 ? 0.25 : -0.65, side > 0 ? 0.65 : -0.25, y, y + 0.012, 0.034, 0.008, B), gear); // vents
    kit.add(u, torsoPlate(-0.2, 0.2, 1.285, 1.295, 0.036, 0.008, B), glow);
    kit.add(u, torsoPlate(-0.85, 0.85, 1.06, 1.23, 0.03, 0.03, B), armor); // belly plate
    for (const y of [1.11, 1.17]) kit.add(u, torsoPlate(-0.8, 0.8, y, y + 0.008, 0.032, 0.008, B), rib);
    kit.add(u, torsoPlate(PI - 1.35, PI + 1.35, 1.08, 1.6, 0.035, 0.04, B), armor); // back plate
    kit.add(u, torsoPlate(PI - 0.6, PI + 0.6, 1.2, 1.5, 0.06, 0.03, B), rib); // spine housing
    kit.add(u, torsoPlate(PI - 0.04, PI + 0.04, 1.24, 1.46, 0.064, 0.01, B), glow);
    kit.add(u, torsoPlate(PI * 0.45, PI * 1.55, 1.585, 1.66, 0.04, 0.035, B), armor); // collar, back and sides
  }

  // ================= shoulders =================
  for (const side of [-1, 1]) {
    const sc: V3 = [-0.005, S + 0.035, side * 0.262];
    // Shoulder plates are domes over the deltoid, tilted out, built from the top down as lames.
    const tilt: V3 = [side * 0.45, 0, 0];
    const lame = (r: number, t0: number, t1: number, off: number, th: number, mat: THREE.Material) =>
      kit.add(u, dome([0, 0, 0], [r, r * 0.95, r], -PI, PI, t0, t1, off, th), mat, sc, tilt);
    if (specter) {
      lame(0.1, 0, 1.05, 0.012, 0.018, accent);
      lame(0.1, 0.95, 1.35, 0.022, 0.016, armor);
      kit.add(u, dome([0, 0, 0], [0.1, 0.095, 0.1], -0.35, 0.35, 0.35, 0.95, 0.032, 0.008), glow, sc, [side * 0.45, side > 0 ? -PI / 2 : PI / 2, 0]);
    } else if (warden) {
      lame(0.105, 0, 0.8, 0.014, 0.02, accent);
      lame(0.105, 0.7, 1.12, 0.026, 0.018, armor);
      lame(0.105, 1.02, 1.45, 0.038, 0.018, armor);
    } else {
      // Titan: a big shell with a raised rim, and two lames below it.
      lame(0.125, 0, 1.15, 0.03, 0.03, accent);
      kit.add(u, dome([0, 0, 0], [0.125, 0.12, 0.125], -PI, PI, 1.05, 1.17, 0.05, 0.03), rib, sc, tilt);
      lame(0.125, 1.15, 1.45, 0.05, 0.025, armor);
      lame(0.125, 1.4, 1.7, 0.06, 0.025, armor);
      kit.add(u, dome([0, 0, 0], [0.125, 0.12, 0.125], -0.5, 0.5, 0.6, 0.66, 0.062, 0.008), glow, sc, [side * 0.45, side > 0 ? -PI / 2 : PI / 2, 0]);
    }
  }

  // ================= belt, waist =================
  kit.add(m, limb(0.162, 0.16, HY + 0.075, HY + 0.12, 0.006, 0.012), gear); // belt
  kit.add(m, rbox(0.02, 0.04, 0.06, 0.006), metal, [0.17, HY + 0.098, 0]); // buckle
  if (warden || titan) {
    // Load belt pouches (none over the front of the thighs).
    const pouches = warden ? [0.85, 1.35, 1.9, -0.85, -1.35, -1.9, PI - 0.4, PI + 0.4] : [1.4, -1.4, PI];
    for (const a of pouches) {
      const r = 0.178;
      kit.add(m, rbox(0.04, 0.075, 0.062, 0.01), gear, [r * Math.cos(a), HY + 0.08, r * Math.sin(a)], [0, -a, 0]);
      kit.add(m, rbox(0.046, 0.022, 0.066, 0.006), rib, [r * Math.cos(a) + 0.002, HY + 0.12, r * Math.sin(a)], [0, -a, 0]);
    }
  }
  if (titan) {
    // Skirt plates hung off the belt: a front plate and two hip plates.
    kit.add(m, limb(0.17, 0.168, HY - 0.06, HY + 0.07, 0.006, 0.02, -0.4, 0.4, 1.05), armor);
    for (const side of [-1, 1]) kit.add(m, limb(0.2, 0.172, HY - 0.08, HY + 0.07, 0.006, 0.02, side * 1.15, side * 2.0), armor);
    kit.add(m, limb(0.17, 0.168, HY - 0.02, HY - 0.01, 0.03, 0.008, -0.2, 0.2, 1.05), glow);
  } else {
    kit.add(m, limb(0.16, 0.165, HY - 0.03, HY + 0.07, 0.012, 0.018, -0.45, 0.45), armor); // cod plate
  }

  // ================= head: full helmet =================
  const hc: V3 = [0.008, hy + 0.012, 0];
  kit.add(h, sph(0.104, 0.122, 0.098), under, [0.012, hy, 0]); // dark inner head (nothing shows through the gaps)
  const jaw = (k: number) => (a: number, t: number): V3 => {
    // Push the lower front forward and down into a jaw.
    const f = Math.max(0, Math.cos(a)) ** 2, low = Math.max(0, t - 1.55);
    return [k * low * f, -0.02 * low * f, 0];
  };
  if (specter) {
    const R: V3 = [0.128, 0.14, 0.122];
    kit.add(h, dome(hc, R, -PI, PI, 0, 1.22, 0.004, 0.012), armor); // crown
    kit.add(h, dome(hc, R, 1.25, 2 * PI - 1.25, 1.18, 2.25, 0.004, 0.012), armor); // back and sides
    kit.add(h, dome(hc, R, -1.4, 1.4, 1.2, 1.7, 0.008, 0.01), visor); // wraparound visor
    kit.add(h, dome(hc, R, -1.35, 1.35, 1.69, 1.73, 0.01, 0.006), hot); // glow under the visor
    kit.add(h, dome(hc, R, -1.35, 1.35, 1.72, 2.45, 0.0, 0.012, jaw(0.05)), rib); // jaw
    for (let k = 0; k < 3; k++) kit.add(h, dome(hc, R, -0.5, 0.5, 1.95 + k * 0.1, 1.98 + k * 0.1, 0.008, 0.006, jaw(0.05)), gear); // mouth vents
    kit.add(h, dome(hc, R, -0.12, 0.12, 0.2, 1.2, 0.014, 0.01), accent); // crest ridge, front
    kit.add(h, dome(hc, R, PI - 0.12, PI + 0.12, 0.2, 1.9, 0.014, 0.01), accent); // crest ridge, back
    for (const side of [-1, 1]) {
      kit.add(h, alongX(new THREE.CylinderGeometry(0.038, 0.042, 0.028, 18)).rotateY(PI / 2), rib, [-0.002, hy + 0.0, side * 0.128]); // ear module
      kit.add(h, alongX(new THREE.CylinderGeometry(0.02, 0.02, 0.006, 16)).rotateY(PI / 2), glow, [-0.002, hy + 0.0, side * 0.143]);
    }
  } else if (warden) {
    const R: V3 = [0.13, 0.142, 0.124];
    kit.add(h, dome(hc, R, -PI, PI, 0, 1.36, 0.008, 0.014), accent); // shell
    kit.add(h, dome(hc, R, 1.05, 2 * PI - 1.05, 1.3, 2.2, 0.008, 0.014), armor); // nape and ear guards
    kit.add(h, dome(hc, R, -1.15, 1.15, 1.3, 1.38, 0.018, 0.014), armor); // brow lip
    kit.add(h, dome(hc, R, -1.12, 1.12, 1.36, 2.42, -0.002, 0.012, jaw(0.04)), rib); // faceplate
    kit.add(h, dome(hc, R, -0.9, 0.9, 1.4, 1.62, 0.006, 0.01), visor); // visor
    kit.add(h, dome(hc, R, -0.6, 0.6, 1.49, 1.53, 0.012, 0.004), hot);
    // Respirator snout and two low filters.
    kit.add(h, alongX(new THREE.CylinderGeometry(0.034, 0.05, 0.055, 18)), rib, [0.13, hy - 0.065, 0], [0, 0, -0.35]);
    kit.add(h, alongX(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 18)), gear, [0.158, hy - 0.075, 0], [0, 0, -0.35]);
    for (const side of [-1, 1]) {
      kit.add(h, alongX(new THREE.CylinderGeometry(0.02, 0.022, 0.04, 14)), armor, [0.1, hy - 0.095, side * 0.06], [side * 0.3, side * -0.9, -0.6]);
      kit.add(h, alongX(new THREE.CylinderGeometry(0.016, 0.016, 0.006, 14)), gear, [0.108, hy - 0.108, side * 0.075], [side * 0.3, side * -0.9, -0.6]);
    }
    for (const side of [-1, 1]) kit.add(h, rbox(0.05, 0.06, 0.018, 0.008), rib, [-0.005, hy - 0.005, side * 0.135]); // comms plates
  } else {
    const R: V3 = [0.135, 0.145, 0.13];
    kit.add(h, dome(hc, R, -PI, PI, 0, 1.38, 0.01, 0.018), armor); // shell
    kit.add(h, dome(hc, R, 0.95, 2 * PI - 0.95, 1.3, 2.25, 0.01, 0.018), armor); // back and cheeks
    kit.add(h, dome(hc, R, -1.05, 1.05, 1.38, 1.62, -0.004, 0.012), gear); // visor recess
    kit.add(h, dome(hc, R, -0.95, 0.95, 1.43, 1.57, 0.0, 0.006), visor);
    kit.add(h, dome(hc, R, -0.8, 0.8, 1.48, 1.52, 0.004, 0.004), hot);
    kit.add(h, dome(hc, R, -1.1, 1.1, 1.62, 2.4, 0.014, 0.02, jaw(0.06)), armor); // chin guard
    for (let k = 0; k < 3; k++) kit.add(h, dome(hc, R, -0.45, 0.45, 1.85 + k * 0.1, 1.89 + k * 0.1, 0.034, 0.006, jaw(0.06)), gear);
    kit.add(h, dome(hc, R, -0.14, 0.14, 0.15, 1.36, 0.028, 0.016), accent); // center ridge
  }

  // ================= legs =================
  for (const [i, leg] of bones.legs.entries()) {
    const side = i === 0 ? -1 : 1;
    const T = bones.thigh, SH = bones.shin;
    kit.add(leg.hip, sph(0.092, 0.075, 0.092), under);
    kit.add(leg.hip, limb(0.074, 0.095, -T, 0, 0, 0), under); // thigh
    kit.add(leg.knee, sph(0.072, 0.07, 0.072), rib);
    kit.add(leg.knee, limb(0.056, 0.076, -SH + 0.04, -0.02, 0, 0), under); // calf
    if (specter) {
      for (let k = 0; k < 4; k++) kit.add(leg.hip, limb(0.074, 0.095, -T + 0.06 + k * 0.08, -T + 0.075 + k * 0.08, 0.004, 0.008, 0, 2 * PI), rib); // ribbing
      kit.add(leg.hip, limb(0.074, 0.095, -T + 0.05, -0.04, 0.012, 0.018, -0.75, 0.75), armor); // quad plate
      kit.add(leg.hip, limb(0.074, 0.095, -T + 0.1, -0.06, 0.01, 0.016, PI - 0.6, PI + 0.6), armor); // hamstring plate
      kit.add(leg.knee, dome([0.02, 0, 0], [0.07, 0.07, 0.07], -0.9, 0.9, 0.5, 2.2, 0.01, 0.016), armor); // knee cap
      kit.add(leg.knee, limb(0.056, 0.076, -SH + 0.07, -0.08, 0.012, 0.018, -0.9, 0.9), armor); // shin plate
      kit.add(leg.knee, limb(0.056, 0.076, -SH + 0.1, -0.1, 0.022, 0.006, -0.05, 0.05), glow);
    } else if (warden) {
      kit.add(leg.hip, limb(0.074, 0.095, -T + 0.08, -0.05, 0.012, 0.02, -1.0, 1.0), armor); // thigh plate
      kit.add(leg.knee, dome([0.015, 0, 0], [0.072, 0.075, 0.072], -1.1, 1.1, 0.4, 2.3, 0.012, 0.02), accent); // knee cap
      for (let k = 0; k < 3; k++) {
        const y1 = -0.09 - k * 0.1;
        kit.add(leg.knee, limb(0.056, 0.076, y1 - 0.1, y1, 0.014 + k * 0.004, 0.018, -1.2, 1.2), armor); // shin lames
      }
      for (const y of [-0.12, -0.3]) kit.add(leg.hip, limb(0.074, 0.095, y - 0.02, y, 0.016, 0.01), gear); // rig straps
      if (side > 0) {
        // Drop-leg holster with a sidearm.
        kit.add(leg.hip, rbox(0.1, 0.16, 0.04, 0.014), gear, [-0.01, -0.22, side * 0.102], [side * 0.08, 0, 0]);
        kit.add(leg.hip, rbox(0.04, 0.07, 0.03, 0.008), metal, [-0.03, -0.11, side * 0.1], [side * 0.08, 0, 0]);
      } else {
        // Drop-leg double mag pouch.
        for (const dx of [-0.025, 0.028]) kit.add(leg.hip, rbox(0.048, 0.12, 0.038, 0.01), gear, [dx, -0.22, side * 0.102], [side * 0.08, 0, 0]);
        kit.add(leg.hip, box(0.07, 0.006, 0.006), glow, [0, -0.16, side * 0.123]);
      }
    } else {
      kit.add(leg.hip, limb(0.074, 0.095, -T + 0.06, -0.06, 0.02, 0.028, -1.25, 1.25), armor); // thigh plate
      kit.add(leg.hip, limb(0.074, 0.095, -0.2, -0.05, 0.03, 0.02, side > 0 ? 1.1 : -2.1, side > 0 ? 2.1 : -1.1), armor); // hip plate
      kit.add(leg.knee, dome([0.025, 0.01, 0], [0.08, 0.085, 0.08], -1.2, 1.2, 0.3, 2.3, 0.02, 0.03), accent); // big knee guard
      kit.add(leg.knee, dome([0.025, 0.01, 0], [0.08, 0.085, 0.08], -0.12, 0.12, 0.9, 1.6, 0.052, 0.008), glow);
      kit.add(leg.knee, limb(0.056, 0.078, -SH + 0.05, -0.08, 0.026, 0.03, -1.5, 1.5), armor); // shin guard
      kit.add(leg.knee, limb(0.056, 0.078, -SH + 0.05, -0.1, 0.02, 0.022, PI - 1.0, PI + 1.0), armor); // calf guard
      for (const y of [-0.2, -0.28]) kit.add(leg.knee, limb(0.056, 0.078, y, y + 0.01, 0.058, 0.008, -0.7, 0.7), rib);
    }
    // Armored boot: shaft, upper, toe cap, thick sole.
    const bw = titan ? 0.13 : 0.118;
    kit.add(leg.ankle, taper(0.066, 0.072, 0.13, 16), rib, [-0.005, 0.02, 0]);
    kit.add(leg.ankle, plate([[-0.075, -0.05], [0.08, -0.05], [0.175, -0.052], [0.17, -0.012], [0.09, 0.025], [0.035, 0.06], [-0.065, 0.06]], bw, 0.016), rib);
    kit.add(leg.ankle, plate([[0.07, -0.045], [0.182, -0.048], [0.178, -0.006], [0.1, 0.022]], bw + 0.01, 0.012), armor); // toe cap
    kit.add(leg.ankle, plate([[-0.07, 0.0], [0.0, 0.0], [0.0, 0.08], [-0.07, 0.08]], 0.024, 0.008), armor, [0, 0.0, side * (bw / 2 + 0.004)]); // ankle plate
    kit.add(leg.ankle, plate([[-0.085, -0.082], [0.192, -0.082], [0.197, -0.05], [-0.08, -0.05]], bw + 0.012, 0.006), gear); // sole
  }

  // ================= arms =================
  const UA = bones.upperArm, FA = bones.foreArm;
  const arms: CyberArm[] = [];
  const armKit = new Kit();
  for (let i = 0; i < 2; i++) {
    const upper = new THREE.Group(); upper.userData.len = UA;
    const fore = new THREE.Group(); fore.userData.len = FA;
    const elbow = new THREE.Group(), hand = new THREE.Group();
    // Undersuit (upper: +Y is the elbow end; fore: +Y is the wrist end). The limb pieces twist with the
    // aim, so the armor on them is full bands.
    const ua = (y0: number, y1: number, off: number, th: number, mat: THREE.Material) => armKit.add(upper, limb(0.07, 0.058, y0, y1, off, th), mat);
    const fa = (y0: number, y1: number, off: number, th: number, mat: THREE.Material) => armKit.add(fore, limb(0.058, 0.046, y0, y1, off, th), mat);
    ua(-UA / 2, UA / 2, 0, 0, under);
    fa(-FA / 2, FA / 2, 0, 0, under);
    if (specter) {
      ua(-0.1, 0.09, 0.012, 0.016, armor); // bicep sleeve
      for (const y of [0.11, 0.135]) ua(y, y + 0.012, 0.004, 0.008, rib);
      fa(-0.12, 0.1, 0.012, 0.016, armor); // forearm sleeve
      for (const y of [-0.02, 0.03]) fa(y, y + 0.006, 0.016, 0.006, gear); // grooves
      fa(0.11, 0.13, 0.012, 0.008, glow); // wrist glow
    } else if (warden) {
      ua(-0.11, -0.03, 0.02, 0.016, armor);
      ua(-0.04, 0.04, 0.026, 0.016, armor); // upper arm lames
      for (let k = 0; k < 3; k++) fa(-0.13 + k * 0.075, -0.05 + k * 0.075, 0.014 + k * 0.004, 0.016, armor); // segmented bracer
      fa(0.105, 0.115, 0.022, 0.006, glow);
    } else {
      ua(-0.12, 0.09, 0.022, 0.028, armor); // upper arm plate
      fa(-0.14, 0.11, 0.032, 0.034, armor); // gauntlet
      fa(-0.15, -0.12, 0.044, 0.02, rib); // gauntlet cuff
      for (const y of [-0.04, 0.02]) fa(y, y + 0.01, 0.036, 0.006, glow);
    }
    armKit.add(elbow, sph(0.064, 0.064, 0.064), rib);
    // Armored glove: palm and a knuckle plate.
    armKit.add(hand, sph(0.052, 0.047, 0.05), gear);
    armKit.add(hand, rbox(0.05, 0.04, 0.066, 0.014), armor, [0.02, 0.02, 0]);
    for (const o of [upper, fore, elbow, hand]) u.add(o);
    arms.push({ upper, fore, elbow, hand });
  }
  armKit.build(() => {});

  const parts: THREE.Object3D[] = [];
  kit.build((mesh) => parts.push(mesh));
  for (const a of arms) parts.push(a.upper, a.fore, a.elbow, a.hand);
  return {
    parts, arms, glow,
    flash: [{ mat: armor, base: 0, shimmer: 0.3 }, { mat: accent, base: 0.05, shimmer: 0.3 }, { mat: glow, base: 1.5, shimmer: 1 }, { mat: hot, base: 2.6, shimmer: 1 }, { mat: visor, base: 0.22, shimmer: 0.4 }],
    recolor(hex: number) {
      const cc = new THREE.Color(hex);
      armor.color.copy(armorTint(hex)); armor.emissive.copy(cc);
      accent.color.copy(accentTint(hex)); accent.emissive.copy(cc);
      visor.color.copy(visorTint(hex)); visor.emissive.copy(cc);
      glow.color.copy(cc); glow.emissive.copy(cc);
      hot.color.copy(hotTint(hex)); hot.emissive.copy(cc);
    },
    setEnvironment(tex) { for (const mat of envMats) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}

/**
 * The heavy sniper rifle (F2 'Rifle model': Heavy): a long, chunky anti-materiel build. Boxy receiver
 * and stock, a long square shroud, a big scope, a fat muzzle brake. Same frame and hand holds as the
 * other rifles (pivot at the shoulder pocket, barrel along +X; grip near x 0.11, handguard near x 0.44).
 */
export function buildHeavyRifle(color: number, parent: THREE.Object3D) {
  const c = new THREE.Color(color);
  const body = new THREE.MeshStandardMaterial({ color: 0x2a2d32, roughness: 0.5, metalness: 0.5, envMapIntensity: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.7, metalness: 0.2, envMapIntensity: 0.4 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x5d636c, roughness: 0.28, metalness: 0.9, envMapIntensity: 1 });
  const panelTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x6b717a), 0.35);
  const panel = new THREE.MeshStandardMaterial({ color: panelTint(color), roughness: 0.42, metalness: 0.35, emissive: c, emissiveIntensity: 0.04, envMapIntensity: 0.55 });
  const lens = new THREE.MeshStandardMaterial({ color: c, roughness: 0.1, metalness: 0, emissive: c, emissiveIntensity: 1.2 });
  lens.userData.noShadow = true;
  const g = new THREE.Group();
  parent.add(g);
  const k = new Kit();
  // Stock: a solid block with a thumbhole look (dark insert), a thick butt pad, a cheek riser.
  k.add(g, rbox(0.25, 0.13, 0.064, 0.02), body, [-0.14, -0.035, 0]);
  k.add(g, box(0.12, 0.05, 0.066), dark, [-0.12, -0.04, 0]);
  k.add(g, rbox(0.04, 0.2, 0.07, 0.012), dark, [-0.27, -0.04, 0]);
  k.add(g, rbox(0.17, 0.035, 0.06, 0.01), panel, [-0.14, 0.045, 0]);
  k.add(g, rbox(0.08, 0.04, 0.05, 0.01), body, [-0.18, -0.12, 0]); // monopod spike block
  // Receiver: long and tall, with team-color side panels.
  k.add(g, rbox(0.48, 0.11, 0.082, 0.015), body, [0.27, 0.0, 0]);
  for (const side of [-1, 1]) k.add(g, rbox(0.3, 0.06, 0.008, 0.003), panel, [0.3, 0.005, side * 0.043]);
  const grip = plate([[0.07, -0.05], [0.135, -0.05], [0.115, -0.18], [0.055, -0.18], [0.045, -0.12]], 0.046, 0.008);
  k.add(g, grip, dark);
  k.add(g, new THREE.TorusGeometry(0.035, 0.007, 4, 12, Math.PI), steel, [0.17, -0.055, 0], [Math.PI, 0, 0]); // trigger guard
  k.add(g, rbox(0.1, 0.15, 0.064, 0.01), dark, [0.32, -0.11, 0], [0, 0, 0.06]); // big box magazine
  k.add(g, alongX(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 8)).rotateY(Math.PI / 2), steel, [0.2, 0.03, 0.07]); // bolt
  k.add(g, ball(0.026, 0.026, 0.026), steel, [0.2, 0.03, 0.115]);
  // Shroud: long and square, with vent slots and a top rail.
  k.add(g, rbox(0.46, 0.09, 0.078, 0.014), body, [0.73, -0.004, 0]);
  for (let v = 0; v < 5; v++) for (const side of [-1, 1]) k.add(g, box(0.045, 0.024, 0.006), dark, [0.6 + v * 0.07, 0.0, side * 0.039]);
  k.add(g, rbox(0.12, 0.08, 0.082, 0.012), panel, [0.48, -0.004, 0]); // team band at the support hand
  k.add(g, box(0.62, 0.016, 0.036), steel, [0.62, 0.058, 0]); // rail
  for (const z of [-0.022, 0.022]) k.add(g, alongX(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 8)), steel, [0.76, -0.06, z]); // folded bipod
  // Barrel (scaled as one piece for F2 'Rifle': short) and a fat brake.
  const barrel = new THREE.Group();
  barrel.position.set(1.12, 0, 0);
  g.add(barrel);
  k.add(barrel, alongX(new THREE.CylinderGeometry(0.024, 0.028, 0.56, 14)), steel);
  for (let f = 0; f < 6; f++) k.add(barrel, alongX(new THREE.CylinderGeometry(0.031, 0.031, 0.012, 14)), body, [-0.2 + f * 0.035, 0, 0]); // fluting rings
  const brake = new THREE.Group();
  brake.position.set(1.45, 0, 0);
  g.add(brake);
  k.add(brake, rbox(0.16, 0.07, 0.08, 0.012), body);
  for (const x of [-0.04, 0.0, 0.04]) for (const side of [-1, 1]) k.add(brake, box(0.022, 0.05, 0.01), dark, [x, 0, side * 0.04]);
  // Scope: big tube, chunky bells, boxy turrets, a glowing objective.
  const SY = 0.125;
  k.add(g, alongX(new THREE.CylinderGeometry(0.036, 0.036, 0.4, 18)), body, [0.31, SY, 0]);
  k.add(g, alongX(new THREE.CylinderGeometry(0.048, 0.038, 0.1, 18)), body, [0.08, SY, 0]);
  k.add(g, alongX(new THREE.CylinderGeometry(0.066, 0.038, 0.13, 18)), body, [0.56, SY, 0]);
  k.add(g, alongX(new THREE.CylinderGeometry(0.068, 0.068, 0.025, 18)), panel, [0.63, SY, 0]);
  k.add(g, alongX(new THREE.CylinderGeometry(0.056, 0.056, 0.006, 18)), lens, [0.645, SY, 0]);
  k.add(g, rbox(0.05, 0.045, 0.045, 0.008), steel, [0.31, SY + 0.05, 0]);
  k.add(g, rbox(0.045, 0.045, 0.05, 0.008), steel, [0.31, SY, 0.05]);
  for (const x of [0.2, 0.42]) k.add(g, rbox(0.035, 0.07, 0.056, 0.006), steel, [x, SY - 0.035, 0]); // rings
  k.build(() => {});
  return {
    group: g, barrel, brake,
    flash: [{ mat: panel, base: 0.04, shimmer: 0.3 }, { mat: lens, base: 1.2, shimmer: 1 }],
    recolor(hex: number) {
      const cc = new THREE.Color(hex);
      panel.color.copy(panelTint(hex)); panel.emissive.copy(cc);
      lens.color.copy(cc); lens.emissive.copy(cc);
    },
    setEnvironment(tex: THREE.Texture | null) { for (const mat of [body, dark, steel, panel]) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}
