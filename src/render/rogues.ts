import * as THREE from 'three';
import { Kit, taper, ball, plate, type V3, type CyberArm } from './cyber';
import { patch, lerp, rbox, type SuitLook } from './suit';
import { curve } from './ninja';

/**
 * Three characters with a strong identity (yusef 2026-12-05: "the default snipers have no identity"), each with
 * one concept, its own silhouette and one or two signature features. Original designs.
 *   static:  STATIC, a netrunner sniper. A stiff techwear hood with a lit rim over a black respirator mask with two
 *            narrow glowing eye slits, a cropped high-collar jacket in your color over a gunmetal plate vest, and a
 *            bare cybernetic left arm (black alloy, glowing joints). Broad and street-tough, no robes or tails.
 *   bramble: BRAMBLE, a cybernetic ghillie sniper. A shaggy ghillie mantle (strands over the head, shoulders, back and
 *            hips, some of them dyed your color) over armored plates in your color; one big glowing optic and a
 *            steel jaw look out from the shag; chrome piston shins.
 *   hollow:  HOLLOW, a phantom marksman. A tall high-collared cloak in your color with a torn, jagged hem that hangs
 *            off the shoulders and back (open at the front so the legs are free), a close black cowl, and a long
 *            ivory mask with one glowing vertical slit and two glowing tear lines. Lean, tall, quiet.
 * Model space as in character.ts: +X forward, +Y up, +Z the character's right.
 */
export type RogueVariant = 'static' | 'bramble' | 'hollow';
export const ROGUE_VARIANTS: RogueVariant[] = ['static', 'bramble', 'hollow'];

type Bones = {
  model: THREE.Object3D; upper: THREE.Object3D; head: THREE.Object3D; neckY: number;
  legs: { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D }[];
  upperArm: number; foreArm: number; hipY: number; thigh: number; shin: number; shoulderY: number;
};

const SY = [0.96, 1.04, 1.12, 1.2, 1.28, 1.36, 1.44, 1.5, 1.55, 1.59, 1.625];
const SR = [0.15, 0.13, 0.13, 0.145, 0.18, 0.215, 0.236, 0.24, 0.22, 0.16, 0.07];
const SF = [0.11, 0.1, 0.1, 0.115, 0.145, 0.17, 0.178, 0.168, 0.135, 0.095, 0.062];
const SB = [0.105, 0.095, 0.095, 0.108, 0.13, 0.145, 0.15, 0.142, 0.12, 0.088, 0.06];

/** A small deterministic random sequence, so every player's ghillie and cloak look the same. */
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export function buildRogue(variant: RogueVariant, color: number, bones: Bones): SuitLook {
  const V = variant;
  const PI = Math.PI;
  const DS = THREE.DoubleSide;
  const c = new THREE.Color(color);

  const W = V === 'static' ? 1.08 : V === 'hollow' ? 0.92 : 1.02;
  const body = (a: number, y: number, off: number): V3 => {
    const ca = Math.cos(a), sa = Math.sin(a);
    const k = V === 'hollow' ? 1 - 0.1 * Math.max(0, Math.min(1, (1.34 - y) / 0.22)) : 1;
    const d = (ca >= 0 ? curve(SY, SF, y) : curve(SY, SB, y)) * k * (V === 'static' ? 1.06 : 1);
    return [(d + off) * ca, y, (curve(SY, SR, y) * W * k + off) * sa];
  };
  const shaped = (ys: number[], rs: number[], y0: number, y1: number, off: number, th: number, a0 = 0, a1 = PI * 2) =>
    patch((uu, vv, o) => {
      const a = lerp(a0, a1, uu), y = lerp(y0, y1, vv), r = curve(ys, rs, y) + o;
      return [r * Math.cos(a), y, r * Math.sin(a)];
    }, Math.max(4, Math.ceil(Math.abs(a1 - a0) * 4)), Math.max(4, Math.ceil(Math.abs(y1 - y0) * 30)), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6);

  // Your color: satin paint for hard plates, a matte deep fabric for cloth.
  const paintTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x40444a), 0.22).multiplyScalar(0.5);
  const fabricTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x2a2c30), 0.25).multiplyScalar(0.55);
  const paint = new THREE.MeshStandardMaterial({ color: paintTint(color), roughness: 0.48, metalness: 0.5, emissive: c, emissiveIntensity: 0.02, side: DS, envMapIntensity: 0.9 });
  const fabric = new THREE.MeshStandardMaterial({ color: fabricTint(color), roughness: 0.88, metalness: 0.02, emissive: c, emissiveIntensity: 0.03, side: DS, envMapIntensity: 0.4 });
  const gun = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.38, metalness: 0.7, side: DS, envMapIntensity: 0.9 });
  const alloy = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.22, metalness: 0.85, side: DS, envMapIntensity: 1.4 }); // cybernetics
  const chrome = new THREE.MeshStandardMaterial({ color: 0x9aa2ac, roughness: 0.18, metalness: 1, side: DS, envMapIntensity: 1.6 });
  const under = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.75, metalness: 0.15, side: DS, envMapIntensity: 0.4 });
  const rib = new THREE.MeshStandardMaterial({ color: 0x2a2d32, roughness: 0.6, metalness: 0.3, side: DS, envMapIntensity: 0.5 });
  const mask = new THREE.MeshStandardMaterial({ color: V === 'hollow' ? 0xd8d2c4 : 0x0d0e10, roughness: V === 'hollow' ? 0.32 : 0.4, metalness: V === 'hollow' ? 0.05 : 0.5, side: DS, envMapIntensity: 1 });
  const glow = new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 1.6, side: DS });
  const hot = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55), roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 2.6, side: DS });
  // Ghillie strands: three natural tones (the player's color is on the dyed strands and the plates).
  const shag = [0x3a4428, 0x4a4430, 0x2c3322].map((h) => new THREE.MeshStandardMaterial({ color: h, roughness: 0.95, metalness: 0, side: DS, envMapIntensity: 0.3 }));
  glow.userData.noShadow = hot.userData.noShadow = true;
  const envMats = [paint, fabric, gun, alloy, chrome, under, rib, mask, ...shag];

  const kit = new Kit();
  const { model: m, upper: u, head: h } = bones;
  const S = bones.shoulderY;
  const hy = 1.69 - bones.neckY;
  const HY = bones.hipY;
  const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, mat: THREE.Material, p?: V3, r?: V3, s?: V3) => kit.add(parent, g, mat, p, r, s);
  const tp = (a0: number, a1: number, y0: number, y1: number, off: number, th: number) =>
    patch((uu, vv, o) => body(lerp(a0, a1, uu), lerp(y0, y1, vv), o), Math.max(4, Math.ceil(Math.abs(a1 - a0) * 10)), Math.max(3, Math.ceil((y1 - y0) * 70)), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6);
  const both = (a0: number, a1: number, y0: number, y1: number, off: number, th: number) => [tp(a0, a1, y0, y1, off, th), tp(-a1, -a0, y0, y1, off, th)];
  const addAll = (parent: THREE.Object3D, gs: THREE.BufferGeometry[], mat: THREE.Material) => gs.forEach((g) => add(parent, g, mat));
  /** A hanging strip (ghillie strand or cloak tatter): top at p, hanging along dir, length len. */
  const strand = (parent: THREE.Object3D, p: V3, dir: V3, len: number, wid: number, mat: THREE.Material) => {
    const g = new THREE.BoxGeometry(0.008, len, wid).translate(0, -len / 2, 0);
    const d = new THREE.Vector3(-dir[0], -dir[1], -dir[2]).normalize(); // geometry hangs along -Y; turn -Y onto dir
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    const twist = new THREE.Quaternion().setFromAxisAngle(d, Math.atan2(p[2], p[0]));
    const e = new THREE.Euler().setFromQuaternion(twist.multiply(q));
    add(parent, g, mat, p, [e.x, e.y, e.z]);
  };

  // ================= torso base =================
  add(u, tp(-PI, PI, 0.97, 1.625, 0, 0), under);
  for (let i = 0; i < 5; i++) add(u, tp(-PI, PI, 1.0 + i * 0.045, 1.018 + i * 0.045, 0.006, 0.008), rib);
  add(u, taper(0.075, 0.088, 0.1, 20), under, [0.004, 1.6, 0]);

  if (V === 'static') {
    // Cropped techwear jacket in your color: thick fabric shell, high split collar, a zip seam.
    add(u, tp(-PI, PI, 1.16, 1.62, 0.028, 0.03), fabric);
    add(u, tp(-PI, PI, 1.13, 1.17, 0.034, 0.03), rib); // hem band
    add(u, patch((uu, vv, o) => { const a = lerp(0.35, 2 * PI - 0.35, uu), r = lerp(0.115, 0.13, vv) + o; return [r * Math.cos(a), lerp(1.58, 1.71, vv), r * Math.sin(a) * 1.15]; }, 22, 3, 0.0, 0.03), fabric); // collar
    add(u, tp(-0.012, 0.012, 1.17, 1.6, 0.06, 0.004), glow); // zip
    // Gunmetal plate vest over it: chest plates, a back plate, side straps.
    addAll(u, both(0.12, 1.25, 1.3, 1.53, 0.06, 0.03), gun);
    add(u, tp(PI - 1.0, PI + 1.0, 1.28, 1.56, 0.06, 0.03), gun);
    addAll(u, both(1.25, PI - 1.0, 1.36, 1.42, 0.05, 0.02), rib);
    for (const side of [-1, 1]) add(u, tp(side * 0.68 - 0.1, side * 0.68 + 0.1, 1.44, 1.47, 0.092, 0.004), glow); // chest lights
    // A spine of three status LEDs on the back plate.
    for (let k = 0; k < 3; k++) add(u, tp(PI - 0.05, PI + 0.05, 1.34 + k * 0.06, 1.37 + k * 0.06, 0.092, 0.004), hot);
  } else if (V === 'bramble') {
    // Armored plates in your color under the shag: a chest plate that stays clear of strands.
    add(u, tp(-1.1, 1.1, 1.26, 1.58, 0.035, 0.04), paint);
    add(u, tp(-1.1, 1.1, 1.24, 1.28, 0.03, 0.03), gun);
    for (let r = 0; r < 2; r++) add(u, tp(-0.9, 0.9, 1.12 - r * 0.08, 1.2 - r * 0.08, 0.03, 0.03), r ? gun : paint);
    add(u, tp(PI - 1.2, PI + 1.2, 1.26, 1.6, 0.03, 0.03), gun);
    add(u, tp(-0.03, 0.03, 1.3, 1.56, 0.078, 0.004), glow);
  } else {
    // Hollow: a lean black coat body with a narrow paint breastplate and a glowing sigil seam.
    add(u, tp(-1.0, 1.0, 1.3, 1.58, 0.03, 0.03), paint);
    add(u, tp(-PI, PI, 1.0, 1.3, 0.02, 0.02), under);
    for (let k = 0; k < 4; k++) add(u, tp(-0.85, 0.85, 1.04 + k * 0.06, 1.08 + k * 0.06, 0.03, 0.02), rib); // buckled straps
    add(u, tp(-0.015, 0.015, 1.34, 1.56, 0.064, 0.004), hot);
  }

  // ================= shoulders =================
  const capGeo = (r: number, t1: number, off: number, th: number) =>
    patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), t = lerp(0, t1, vv), st = Math.sin(t); return [(r + o) * st * Math.cos(a), (r * 0.8 + o) * Math.cos(t), (r + o) * st * Math.sin(a)]; }, 18, 8, off, th, true, true);
  for (const side of [-1, 1]) {
    const sc: V3 = [-0.005, S + 0.04, side * 0.27 * (V === 'static' ? 1.05 : V === 'hollow' ? 0.94 : 1)];
    add(u, ball(0.09, 0.09, 0.09, 16, 12), V === 'static' && side < 0 ? alloy : under, sc);
    if (V === 'static') {
      if (side > 0) add(u, capGeo(0.11, 1.3, 0.012, 0.03), fabric, sc, [0.45, 0, 0]); // jacket shoulder
      else { add(u, capGeo(0.1, 1.2, 0.01, 0.03), alloy, sc, [-0.4, 0, 0]); add(u, capGeo(0.1, 1.2, 0.022, 0.004).scale(1, 1, 1), alloy, sc, [-0.4, 0, 0]); add(u, ball(0.03, 0.03, 0.03, 10, 8), hot, [sc[0], sc[1] - 0.02, sc[2] - 0.095]); }
    } else if (V === 'bramble') {
      add(u, capGeo(0.11, 1.25, 0.012, 0.034), paint, sc, [side * 0.45, 0, 0]);
    } else {
      add(u, capGeo(0.095, 1.2, 0.01, 0.024), gun, sc, [side * 0.5, 0, 0]);
    }
  }

  // ================= signature pieces on the body =================
  if (V === 'bramble') {
    // The ghillie mantle: strands over shoulders and back (the chest plate and arms stay clear).
    const r = rng(7);
    for (let i = 0; i < 230; i++) {
      const a = (r() < 0.5 ? -1 : 1) * lerp(0.75, PI, r() ** 0.8), y = lerp(1.3, 1.64, r());
      const p = body(a, Math.min(y, 1.62), 0.035);
      if (y > 1.6) { p[1] = y; }
      const out: V3 = [Math.cos(a) * 0.35, -1, Math.sin(a) * 0.35];
      const mat = r() < 0.28 ? fabric : shag[Math.floor(r() * 3)];
      const tilt = (r() - 0.5) * 0.5;
      strand(u, p, [out[0] + tilt, out[1], out[2] - tilt], lerp(0.12, 0.36, r()), lerp(0.02, 0.05, r()), mat);
    }
    for (const side of [-1, 1]) for (let i = 0; i < 18; i++) { // over the shoulder caps
      const a = r() * PI * 2, rr = 0.1 * Math.sqrt(r());
      strand(u, [-0.005 + rr * Math.cos(a), S + 0.12, side * 0.28 + rr * Math.sin(a)], [Math.cos(a) * 0.3, -1, side * 0.5], lerp(0.1, 0.2, r()), 0.03, r() < 0.3 ? fabric : shag[i % 3]);
    }
    // Hip skirt of strands on the pelvis (sides and back).
    for (let i = 0; i < 60; i++) {
      const a = (r() < 0.5 ? -1 : 1) * lerp(1.0, PI, r());
      strand(m, [0.16 * Math.cos(a), HY + 0.1, 0.17 * Math.sin(a)], [Math.cos(a) * 0.25, -1, Math.sin(a) * 0.25], lerp(0.15, 0.3, r()), 0.035, r() < 0.25 ? fabric : shag[i % 3]);
    }
  } else if (V === 'hollow') {
    // The cloak: hangs from the shoulders around the back and sides, high stand-up collar, torn hem.
    const r = rng(11);
    const NU = 44, jag: number[] = [];
    for (let i = 0; i <= NU; i++) jag.push(i % 2 ? 0.05 + r() * 0.16 : r() * 0.05);
    const cloak = (off: number, th: number) => patch((uu, vv, o) => {
      const a = lerp(PI - 2.05, PI + 2.05, uu), i = Math.round(uu * NU);
      const top = 1.62, bot = 0.42 - jag[i] - 0.1 * Math.abs(Math.cos(a));
      const y = lerp(top, bot, vv);
      const flare = Math.min(1, (top - y) / 1.1);
      const fold = 1 + 0.07 * Math.sin(a * 11) * flare; // hanging folds
      const rz = lerp(0.27, 0.37, flare) * fold + o, rx = lerp(0.2, 0.33, flare) * fold + o;
      return [rx * Math.cos(a) - 0.02, y, rz * Math.sin(a)];
    }, NU, 16, off, th);
    add(u, cloak(0.0, 0.012), fabric);
    add(u, cloak(-0.012, 0.004), under); // dark lining
    // Stand-up collar.
    add(u, patch((uu, vv, o) => { const a = lerp(0.75, 2 * PI - 0.75, uu), rr = lerp(0.14, 0.2, vv) + o; return [rr * Math.cos(a) - 0.03, lerp(1.56, 1.74, vv), rr * Math.sin(a) * 1.15]; }, 24, 4, 0, 0.02), fabric);
    add(u, patch((uu, vv, o) => { const a = lerp(0.75, 2 * PI - 0.75, uu), rr = 0.2 + o; return [rr * Math.cos(a) - 0.03, lerp(1.725, 1.74, vv), rr * Math.sin(a) * 1.15]; }, 24, 1, 0.004, 0.004), glow);
    // A clasp across the chest holding the cloak.
    add(u, rbox(0.02, 0.02, 0.3, 0.006), gun, [0.18, 1.56, 0]);
    add(u, rbox(0.02, 0.03, 0.03, 0.006), hot, [0.19, 1.56, 0]);
  }

  // ================= waist =================
  add(m, taper(0.13, 0.16, 0.16, 20), under, [0, HY + 0.045, 0]);
  add(m, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), rr = 0.15 + o; return [rr * Math.cos(a) * 1.02, HY + lerp(0.065, 0.12, vv), rr * 1.06 * Math.sin(a)]; }, 24, 2, 0.008, 0.03, true), gun);
  add(m, rbox(0.05, 0.12, 0.12, 0.015), under, [0.13, HY, 0], [0, 0, -0.15]);
  if (V === 'static') for (const side of [-1, 1]) add(m, rbox(0.1, 0.13, 0.05, 0.012), rib, [0.0, HY - 0.06, side * 0.19], [side * 0.15, 0, 0]); // thigh pouches

  // ================= head =================
  const hc: V3 = [0.01, hy + 0.012, 0];
  const sphere = (r: V3, a0: number, a1: number, t0: number, t1: number, off: number, th: number, push?: (a: number, t: number) => V3, nu = 0, nv = 0) =>
    patch((uu, vv, o) => {
      const a = lerp(a0, a1, uu), t = lerp(t0, t1, vv), st = Math.sin(t);
      const p: V3 = [hc[0] + (r[0] + o) * st * Math.cos(a), hc[1] + (r[1] + o) * Math.cos(t), hc[2] + (r[2] + o) * st * Math.sin(a)];
      if (push) { const q = push(a, t); p[0] += q[0]; p[1] += q[1]; p[2] += q[2]; }
      return p;
    }, nu || Math.max(6, Math.ceil(Math.abs(a1 - a0) * 7)), nv || Math.max(4, Math.ceil(Math.abs(t1 - t0) * 8)), off, th, Math.abs(a1 - a0) >= 2 * PI - 1e-6, t0 === 0);
  const HEAD: V3 = [0.115, 0.13, 0.1];
  add(h, sphere(HEAD, -PI, PI, 0, PI * 0.82, 0, 0, undefined, 24, 14), under); // the head under everything
  if (V === 'static') {
    // Black respirator mask with two narrow slanted eye slits and a vented jaw.
    const jaw = (a: number, t: number): V3 => [0.02 * Math.max(0, Math.cos(a)) * Math.max(0, t - 1.6), 0, 0];
    add(h, sphere(HEAD, -1.5, 1.5, 0.9, 2.45, 0.012, 0.02, jaw, 20, 10), mask);
    for (const side of [-1, 1]) add(h, sphere(HEAD, side > 0 ? 0.2 : -0.75, side > 0 ? 0.75 : -0.2, 1.38, 1.46, 0.03, 0.004, (a) => [0, 0.03 * Math.abs(a) - 0.008, 0], 8, 1), hot);
    add(h, sphere(HEAD, -0.6, 0.6, 1.85, 2.35, 0.03, 0.03, jaw, 10, 4), gun);
    for (let k = -2; k <= 2; k++) add(h, sphere(HEAD, k * 0.18 - 0.04, k * 0.18 + 0.04, 1.95, 2.25, 0.064, 0.004, jaw, 2, 3), glow);
    // The hood: stiff techwear shell, open at the front, a lit rim around the opening and a shallow peak.
    const HR: V3 = [0.16, 0.165, 0.15];
    const hood = (off: number, th: number, a0: number, a1: number, t0: number, t1: number, mat: THREE.Material, nu = 26, nv = 12) =>
      add(h, sphere(HR, a0, a1, t0, t1, off, th, (a, t) => {
        const back = Math.max(0, -Math.cos(a));
        return [-0.02 - 0.03 * back * Math.sin(t) + 0.03 * Math.max(0, Math.cos(a)) * Math.max(0, 1 - t), 0.01 + 0.02 * back * Math.max(0, Math.cos(t)), 0];
      }, nu, nv), mat);
    const g = 0.95; // half-angle of the face opening
    hood(0, 0.022, g, 2 * PI - g, 0, 2.35, fabric);
    hood(0, 0.022, -g, g, 0, 0.62, fabric, 10, 4); // the peak over the brow
    hood(0.004, 0.006, g - 0.04, g + 0.02, 0.6, 2.3, glow, 1, 10);
    hood(0.004, 0.006, -g - 0.02, -g + 0.04, 0.6, 2.3, glow, 1, 10);
    hood(0.004, 0.006, -g, g, 0.6, 0.64, glow, 10, 1);
  } else if (V === 'bramble') {
    // One big glowing optic and a steel jaw look out from a shaggy hood.
    add(h, sphere(HEAD, -1.4, 1.4, 1.0, 2.5, 0.01, 0.02, undefined, 18, 10), alloy);
    const eye: V3 = [hc[0] + 0.118, hc[1] + 0.01, hc[2] + 0.03];
    add(h, new THREE.CylinderGeometry(0.036, 0.04, 0.04, 16).rotateZ(-PI / 2), gun, eye);
    add(h, new THREE.CylinderGeometry(0.027, 0.027, 0.044, 16).rotateZ(-PI / 2), hot, [eye[0] + 0.004, eye[1], eye[2]]);
    add(h, new THREE.CylinderGeometry(0.01, 0.01, 0.046, 10).rotateZ(-PI / 2), alloy, [eye[0] + 0.006, eye[1], eye[2]]);
    add(h, sphere(HEAD, -0.9, 0.9, 1.9, 2.5, 0.022, 0.03, undefined, 12, 4), chrome); // steel jaw
    add(h, sphere([0.15, 0.16, 0.14], 0.9, 2 * PI - 0.9, 0, 2.2, 0, 0.02, (a) => [-0.015 * Math.max(0, -Math.cos(a)), 0.01, 0]), shag[2]); // hood cloth
    add(h, sphere([0.15, 0.16, 0.14], -0.9, 0.9, 0, 0.75, 0, 0.02), shag[2]);
    const r = rng(3);
    for (let i = 0; i < 110; i++) {
      const a = r() * 2 * PI, t = lerp(0.05, 2.0, r());
      if (Math.cos(a) > 0.35 && t > 0.75) continue; // keep the face clear
      const st = Math.sin(t);
      const n: V3 = [st * Math.cos(a), Math.cos(t), st * Math.sin(a)];
      const p: V3 = [hc[0] + 0.155 * n[0], hc[1] + 0.165 * n[1], hc[2] + 0.145 * n[2]];
      strand(h, p, [n[0] * 0.6, -1 + Math.max(0, n[1]) * 0.3, n[2] * 0.6], lerp(0.08, 0.18, r()), lerp(0.025, 0.04, r()), r() < 0.22 ? fabric : shag[i % 3]);
    }
  } else {
    // A close black cowl and a long ivory mask: one vertical glowing slit and two glowing tear lines.
    add(h, sphere([0.128, 0.142, 0.112], 0.7, 2 * PI - 0.7, 0, 2.5, 0, 0.012), under);
    const long = (a: number, t: number): V3 => [0.016 * Math.max(0, Math.cos(a)) * Math.sin(t), -0.04 * Math.max(0, t - 1.4), 0];
    const MR: V3 = [0.122, 0.14, 0.108];
    add(h, sphere(MR, -1.25, 1.25, 0.35, 2.55, 0.012, 0.022, long, 20, 14), mask);
    add(h, sphere(MR, -0.035, 0.035, 0.75, 2.1, 0.034, 0.004, long, 1, 10), hot); // the slit
    for (const side of [-1, 1]) add(h, sphere(MR, side * 0.42 - 0.02, side * 0.42 + 0.02, 1.5, 2.35, 0.034, 0.004, (a, t) => { const q = long(a, t); q[2] += side * 0.012 * (t - 1.5); return q; }, 1, 8), glow); // tear lines
    for (const side of [-1, 1]) add(h, sphere(MR, side > 0 ? 0.25 : -0.62, side > 0 ? 0.62 : -0.25, 1.3, 1.36, 0.034, 0.004, long, 6, 1), rib); // carved brows
  }

  // ================= legs =================
  for (const [i, leg] of bones.legs.entries()) {
    const side = i === 0 ? -1 : 1;
    const T = bones.thigh, SH = bones.shin;
    const TY = [0, -0.1, -0.22, -0.34, -T], TRr = [0.1, 0.104, 0.09, 0.072, 0.064].map((x) => x * (V === 'hollow' ? 0.92 : 1));
    const CY = [0, -0.08, -0.16, -0.28, -0.38, -SH], CR = [0.066, 0.076, 0.072, 0.058, 0.05, 0.052].map((x) => x * (V === 'hollow' ? 0.92 : 1));
    add(leg.hip, ball(0.096, 0.08, 0.096, 16, 12), under);
    add(leg.knee, ball(0.07, 0.07, 0.07, 14, 10), rib);
    if (V === 'static') {
      // Baggy cargo pants (dark) with knee pads in your color.
      add(leg.hip, shaped(TY, TRr.map((x) => x * 1.12), -T, 0, 0, 0), rib);
      add(leg.knee, shaped(CY, CR.map((x) => x * 1.08), -SH + 0.05, -0.01, 0, 0), rib);
      add(leg.hip, rbox(0.07, 0.1, 0.06, 0.012), under, [0, -0.2, side * 0.105]); // cargo pocket
      add(leg.knee, patch((uu, vv, o) => { const a = lerp(-1.2, 1.2, uu), t = lerp(0.3, 2.3, vv), rr = 0.08 + o; return [0.01 + rr * Math.sin(t) * Math.cos(a), rr * 1.1 * Math.cos(t), rr * Math.sin(t) * Math.sin(a)]; }, 10, 6, 0.008, 0.03), paint);
    } else if (V === 'bramble') {
      add(leg.hip, shaped(TY, TRr, -T, 0, 0, 0), under);
      add(leg.hip, shaped(TY, TRr, -T + 0.08, -0.05, 0.012, 0.03, -1.0, 1.0), paint);
      // Chrome piston shins: an exposed alloy frame with a piston rod down the front.
      add(leg.knee, shaped(CY, CR.map((x) => x * 0.8), -SH + 0.02, -0.01, 0, 0), alloy);
      add(leg.knee, new THREE.CylinderGeometry(0.014, 0.014, SH * 0.7, 10), chrome, [0.06, -SH * 0.45, 0]);
      add(leg.knee, new THREE.CylinderGeometry(0.022, 0.022, SH * 0.3, 10), gun, [0.06, -SH * 0.25, 0]);
      add(leg.knee, shaped(CY, CR, -0.32, -0.08, 0.01, 0.024, PI - 1.0, PI + 1.0), paint);
      add(leg.knee, ball(0.03, 0.03, 0.03, 10, 8), hot, [0.07, -0.02, 0]);
    } else {
      add(leg.hip, shaped(TY, TRr, -T, 0, 0, 0), under);
      add(leg.knee, shaped(CY, CR, -SH + 0.02, -0.01, 0, 0), under);
      add(leg.knee, shaped(CY, CR, -SH + 0.12, -0.05, 0.01, 0.024, -1.1, 1.1), gun); // greaves
    }
    // Boots
    add(leg.ankle, taper(0.06, 0.066, 0.13, 16), V === 'static' ? under : gun, [-0.005, 0.03, 0]);
    add(leg.ankle, rbox(0.24, 0.08, 0.12, 0.03), under, [0.05, -0.035, 0]);
    add(leg.ankle, rbox(0.09, 0.05, 0.122, 0.02), V === 'hollow' ? gun : paint, [0.12, -0.03, 0]);
    add(leg.ankle, plate([[-0.09, -0.086], [0.18, -0.086], [0.2, -0.07], [0.18, -0.058], [-0.085, -0.058]], 0.128, 0.008), V === 'static' ? glow : rib);
  }

  // ================= arms =================
  const UA = bones.upperArm, FA = bones.foreArm;
  const arms: CyberArm[] = [];
  const armKit = new Kit();
  for (let i = 0; i < 2; i++) {
    const upper = new THREE.Group(); upper.userData.len = UA;
    const fore = new THREE.Group(); fore.userData.len = FA;
    const elbow = new THREE.Group(), hand = new THREE.Group();
    const UY = [-UA / 2, -0.06, 0.08, UA / 2], UR = [0.066, 0.074, 0.062, 0.052];
    const FY = [-FA / 2, -0.1, 0.06, FA / 2], FR = [0.054, 0.06, 0.05, 0.044];
    const ua = (y0: number, y1: number, off: number, th: number, mat: THREE.Material, k = 1) => armKit.add(upper, shaped(UY, UR.map((x) => x * k), y0, y1, off, th), mat);
    const fa = (y0: number, y1: number, off: number, th: number, mat: THREE.Material, k = 1) => armKit.add(fore, shaped(FY, FR.map((x) => x * k), y0, y1, off, th), mat);
    const cyberArm = V === 'static' && i === 1; // the left arm
    if (cyberArm) {
      // Bare cybernetic arm: slim black alloy segments, chrome rods, glowing joints.
      ua(-UA / 2, UA / 2, 0, 0, alloy, 0.78);
      fa(-FA / 2, FA / 2, 0, 0, alloy, 0.8);
      for (const k of [-1, 1]) armKit.add(fore, new THREE.CylinderGeometry(0.008, 0.008, FA * 0.8, 8), chrome, [k * 0.02, 0, 0.045]);
      ua(-0.02, 0.0, 0.006, 0.004, glow, 0.78);
      fa(0.06, 0.075, 0.006, 0.004, glow, 0.8);
      armKit.add(elbow, ball(0.05, 0.05, 0.05, 14, 10), alloy);
      armKit.add(elbow, ball(0.026, 0.026, 0.026, 10, 8), hot, [0, 0, 0.04]);
      armKit.add(hand, ball(0.05, 0.044, 0.05, 14, 10), alloy);
      armKit.add(hand, ball(0.034, 0.024, 0.044, 10, 6), chrome, [0.024, 0.024, 0]);
    } else {
      const sleeve = V === 'static' ? fabric : under;
      ua(-UA / 2, UA / 2, 0, 0, sleeve, V === 'static' ? 1.12 : 1);
      fa(-FA / 2, FA / 2, 0, 0, sleeve, V === 'static' ? 1.08 : 1);
      if (V === 'static') { fa(0.12, 0.17, 0.016, 0.02, rib, 1.08); }
      else if (V === 'bramble') { ua(-0.06, 0.1, 0.012, 0.026, paint); fa(-0.12, 0.15, 0.014, 0.03, paint); fa(0.12, 0.16, 0.03, 0.016, gun); fa(-0.02, -0.008, 0.032, 0.004, glow); }
      else { fa(-0.14, 0.16, 0.012, 0.026, gun); fa(-0.04, -0.03, 0.03, 0.004, glow); ua(0.06, 0.13, 0.01, 0.02, gun); }
      armKit.add(elbow, ball(0.064, 0.064, 0.064, 14, 10), V === 'static' ? fabric : gun);
      armKit.add(hand, ball(0.054, 0.048, 0.054, 14, 10), under);
      armKit.add(hand, ball(0.036, 0.026, 0.046, 10, 6), gun, [0.024, 0.026, 0]);
    }
    for (const o of [upper, fore, elbow, hand]) u.add(o);
    arms.push({ upper, fore, elbow, hand });
  }
  armKit.build(() => {});

  const parts: THREE.Object3D[] = [];
  kit.build((mesh) => parts.push(mesh));
  for (const a of arms) parts.push(a.upper, a.fore, a.elbow, a.hand);
  return {
    parts, arms, glow,
    flash: [{ mat: paint, base: 0.02, shimmer: 0.3 }, { mat: fabric, base: 0.03, shimmer: 0.3 }, { mat: glow, base: 1.6, shimmer: 1 }, { mat: hot, base: 2.6, shimmer: 1 }],
    recolor(hex: number) {
      const cc = new THREE.Color(hex);
      paint.color.copy(paintTint(hex)); paint.emissive.copy(cc);
      fabric.color.copy(fabricTint(hex)); fabric.emissive.copy(cc);
      glow.color.copy(cc); glow.emissive.copy(cc);
      hot.color.copy(new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.55)); hot.emissive.copy(cc);
    },
    setEnvironment(tex) { for (const mat of envMats) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}
