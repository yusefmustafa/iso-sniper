import * as THREE from 'three';
import { Kit, taper, ball, plate, type V3, type CyberArm } from './cyber';
import { patch, lerp, rbox, type SuitLook } from './suit';
import { curve } from './ninja';

/**
 * Three more armored snipers to sit beside Raptor as free default skins (F2 'Body' while yusef picks).
 * Same paint rules as spartan.ts (deep satin player color, gunmetal secondary plates, dark ribbed
 * undersuit, thin glow seams), but each one has its own silhouette, armor proportions and helmet:
 *   bulwark (player-facing "Condor"): the anchor. Wide and heavy: a barrel torso, huge stacked round pauldrons, a tall gorget
 *            collar that rises around a low bucket helmet with a narrow visor slit under a heavy brow and a
 *            ribbed mouth grille, a kneeling plate on the left knee, big boots and gauntlets.
 *   vesper ("Swift"):  the stalker. Lean and long: narrow waist, small flat shoulder caps, segmented (lamellar)
 *            limbs and chest, a vertebra spine down the back, and a smooth swept-back helmet with a visor band
 *            in tinted player-color glass that wraps all the way around to the back.
 *   argus:   the spotter. Angular, faceted armor: tall slab pauldrons standing up past the shoulders, a
 *            hexagonal chest plate, long side tassets, squared gauntlets, and a faceted helmet with a jutting
 *            prow brow over a dark faceplate carrying four glowing optics (two big, two small).
 * Model space as in character.ts: +X forward, +Y up, +Z the character's right.
 */
export type TrooperVariant = 'bulwark' | 'vesper' | 'argus';
export const TROOPER_VARIANTS: TrooperVariant[] = ['bulwark', 'vesper', 'argus'];

type Bones = {
  model: THREE.Object3D; upper: THREE.Object3D; head: THREE.Object3D; neckY: number;
  legs: { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D }[];
  upperArm: number; foreArm: number; hipY: number; thigh: number; shin: number; shoulderY: number;
};

const SY = [0.96, 1.04, 1.12, 1.2, 1.28, 1.36, 1.44, 1.5, 1.55, 1.59, 1.625];
const SR = [0.15, 0.13, 0.13, 0.145, 0.18, 0.215, 0.236, 0.24, 0.22, 0.16, 0.07];
const SF = [0.11, 0.1, 0.1, 0.115, 0.145, 0.17, 0.178, 0.168, 0.135, 0.095, 0.062];
const SB = [0.105, 0.095, 0.095, 0.108, 0.13, 0.145, 0.15, 0.142, 0.12, 0.088, 0.06];
const pw = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
const flat = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; n.computeVertexNormals(); return n; };

export function buildTrooper(variant: TrooperVariant, color: number, bones: Bones): SuitLook {
  const V = variant;
  const PI = Math.PI;
  const DS = THREE.DoubleSide;
  const c = new THREE.Color(color);

  // Torso proportions: Bulwark barrel-chested and wide, Vesper narrow with a wasp waist, Argus broad and square.
  const W = V === 'bulwark' ? 1.14 : V === 'vesper' ? 0.9 : 1.04; // width
  const D = V === 'bulwark' ? 1.14 : V === 'vesper' ? 0.92 : 1.0; // depth
  const waist = (y: number) => (V === 'vesper' ? 1 - 0.14 * Math.max(0, Math.min(1, (1.34 - y) / 0.22)) : V === 'bulwark' ? 1.04 : 1);
  const E = V === 'argus' ? 0.62 : 1; // Argus: squared off
  const body = (a: number, y: number, off: number): V3 => {
    const ca = Math.cos(a), sa = Math.sin(a), k = waist(y);
    const d = (ca >= 0 ? curve(SY, SF, y) : curve(SY, SB, y)) * D * k;
    return [(d + off) * pw(ca, E), y, (curve(SY, SR, y) * W * k + off) * pw(sa, E)];
  };
  const shaped = (ys: number[], rs: number[], y0: number, y1: number, off: number, th: number, a0 = 0, a1 = PI * 2, sx = 1, e = 1) =>
    patch((uu, vv, o) => {
      const a = lerp(a0, a1, uu), y = lerp(y0, y1, vv), r = curve(ys, rs, y) + o;
      return [r * pw(Math.cos(a), e) * sx, y, r * pw(Math.sin(a), e)];
    }, Math.max(4, Math.ceil(Math.abs(a1 - a0) * 4)), Math.max(4, Math.ceil(Math.abs(y1 - y0) * 30)), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6);

  const paintTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x40444a), 0.22).multiplyScalar(0.5);
  const glassTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x101216), 0.55).multiplyScalar(0.3);
  const paint = new THREE.MeshStandardMaterial({ color: paintTint(color), roughness: 0.48, metalness: 0.5, emissive: c, emissiveIntensity: 0.02, side: DS, envMapIntensity: 0.9 });
  const gun = new THREE.MeshStandardMaterial({ color: V === 'argus' ? 0x3c4148 : 0x4a5058, roughness: 0.38, metalness: 0.7, side: DS, envMapIntensity: 0.9 });
  const under = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.75, metalness: 0.15, side: DS, envMapIntensity: 0.4 });
  const rib = new THREE.MeshStandardMaterial({ color: 0x2a2d32, roughness: 0.6, metalness: 0.3, side: DS, envMapIntensity: 0.5 });
  // Bulwark: smoked slit; Vesper: tinted player-color glass (reflective, not glowing); Argus: black faceplate.
  const visor = new THREE.MeshStandardMaterial({
    color: V === 'vesper' ? glassTint(color) : V === 'argus' ? 0x0b0c0e : 0x15181c,
    roughness: V === 'argus' ? 0.25 : 0.06, metalness: 1, emissive: V === 'vesper' ? c : new THREE.Color(0), emissiveIntensity: V === 'vesper' ? 0.05 : 0,
    side: DS, envMapIntensity: V === 'argus' ? 1 : 2.2,
  });
  const glow = new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 1.6, side: DS });
  const hot = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55), roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 2.6, side: DS });
  glow.userData.noShadow = hot.userData.noShadow = true;
  const envMats = [paint, gun, under, rib, visor];

  const kit = new Kit();
  const { model: m, upper: u, head: h } = bones;
  const S = bones.shoulderY;
  const hy = 1.69 - bones.neckY;
  const HY = bones.hipY;
  const add = (parent: THREE.Object3D, gs: THREE.BufferGeometry | THREE.BufferGeometry[], mat: THREE.Material, p?: V3, r?: V3, s?: V3) => {
    for (const g of Array.isArray(gs) ? gs : [gs]) kit.add(parent, V === 'argus' ? flat(g) : g, mat, p, r, s);
  };
  const tp = (a0: number, a1: number, y0: number, y1: number, off: number, th: number, nu = 0) =>
    patch((uu, vv, o) => body(lerp(a0, a1, uu), lerp(y0, y1, vv), o), nu || Math.max(4, Math.ceil(Math.abs(a1 - a0) * (V === 'argus' ? 5 : 10))), Math.max(3, Math.ceil((y1 - y0) * (V === 'argus' ? 30 : 70))), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6);
  const both = (a0: number, a1: number, y0: number, y1: number, off: number, th: number) => [tp(a0, a1, y0, y1, off, th), tp(-a1, -a0, y0, y1, off, th)];
  /** A band around the body whose height follows a chevron (dips at the front center). */
  const chevron = (a0: number, a1: number, y: number, hgt: number, dip: number, off: number, th: number) =>
    patch((uu, vv, o) => { const a = lerp(a0, a1, uu); const yy = y - dip * Math.max(0, 1 - Math.abs(a) / 1.3) + lerp(0, hgt, vv); return body(a, yy, o); }, 22, 3, off, th);
  /** A thick open collar around the neck from y0 to y1 (radius rb at the bottom, rt at the top), open at the front. */
  const collar = (gap: number, y0: number, y1: number, rb: number, rt: number, sz: number, off: number, th: number) =>
    patch((uu, vv, o) => { const a = lerp(gap, 2 * PI - gap, uu), r = lerp(rb, rt, vv) + o; return [r * Math.cos(a) + 0.01, lerp(y0, y1, vv), r * Math.sin(a) * sz]; }, 24, 4, off, th);

  // ================= torso =================
  add(u, tp(-PI, PI, 0.97, 1.625, 0, 0), under);
  for (let i = 0; i < 5; i++) add(u, tp(-PI, PI, 1.0 + i * 0.045, 1.018 + i * 0.045, 0.006, 0.008), rib);
  add(u, taper(0.075, 0.088, 0.1, 20), under, [0.004, 1.6, 0]);
  if (V === 'bulwark') {
    // A barrel cuirass: one big slab over the chest and sides, a short glow bar on each breast.
    add(u, tp(-1.75, 1.75, 1.27, 1.6, 0.04, 0.05), paint);
    add(u, tp(-1.75, 1.75, 1.24, 1.29, 0.036, 0.034), gun);
    for (const side of [-1, 1]) add(u, tp(side > 0 ? 0.35 : -0.75, side > 0 ? 0.75 : -0.35, 1.47, 1.495, 0.092, 0.004), glow);
    // Three thick ab bands, alternating paint/gunmetal.
    for (let r = 0; r < 3; r++) add(u, tp(-1.1 + r * 0.1, 1.1 - r * 0.1, 1.17 - r * 0.075, 1.235 - r * 0.075, 0.034, 0.032), r === 1 ? gun : paint);
    add(u, tp(PI - 1.4, PI + 1.4, 1.27, 1.6, 0.04, 0.05), paint); // back slab
    add(u, tp(PI - 0.5, PI + 0.5, 1.04, 1.27, 0.034, 0.036), gun); // kidney plate
    for (const y of [1.36, 1.44, 1.52]) add(u, tp(PI - 0.6, PI + 0.6, y, y + 0.014, 0.092, 0.005), rib); // back ribs
    add(u, tp(PI - 0.06, PI + 0.06, 1.3, 1.58, 0.096, 0.004), glow);
    add(u, both(1.5, PI - 1.2, 1.1, 1.3, 0.03, 0.03), gun);
    // The gorget: a tall collar rising around the lower helmet, open at the front so the chin can drop.
    add(u, collar(0.75, 1.56, 1.75, 0.2, 0.175, 1.05, 0.0, 0.03), gun);
    add(u, collar(0.75, 1.69, 1.72, 0.175, 0.172, 1.05, 0.006, 0.006), glow);
  } else if (V === 'vesper') {
    // Lamellar chest: four overlapping chevron bands, each lower one tucked under the one above.
    for (let k = 0; k < 4; k++) add(u, chevron(-1.55, 1.55, 1.5 - k * 0.075, 0.1, 0.09, 0.03 - k * 0.004, 0.022), k % 2 ? gun : paint);
    add(u, tp(-1.2, 1.2, 1.53, 1.61, 0.03, 0.024), paint); // collar plate
    add(u, tp(-0.03, 0.03, 1.3, 1.6, 0.05, 0.004), glow); // sternum seam
    // Back: shoulder-blade plates and a vertebra spine of small stacked plates with a glow seam beside it.
    add(u, both(PI - 1.3, PI - 0.25, 1.38, 1.6, 0.03, 0.03), paint);
    for (let k = 0; k < 8; k++) {
      const y = 1.02 + k * 0.072;
      add(u, tp(PI - 0.17 + k * 0.006, PI + 0.17 - k * 0.006, y, y + 0.058, 0.03, 0.032), k % 2 ? paint : gun);
    }
    for (const side of [-1, 1]) add(u, tp(PI + side * 0.24 - 0.012, PI + side * 0.24 + 0.012, 1.04, 1.58, 0.034, 0.004), glow);
    add(u, both(1.6, PI - 1.35, 1.2, 1.46, 0.02, 0.02), gun);
    add(u, tp(-PI, PI, 1.58, 1.66, 0.03, 0.03), gun);
  } else {
    // Faceted cuirass with a raised hexagonal plate in the middle and a glow outline.
    add(u, tp(-1.55, 1.55, 1.28, 1.6, 0.036, 0.04), paint);
    add(u, tp(-1.55, 1.55, 1.25, 1.3, 0.034, 0.03), gun);
    const hex: [number, number][] = [];
    for (let k = 0; k < 6; k++) { const a = k * PI / 3 + PI / 6; hex.push([Math.cos(a) * 0.1, Math.sin(a) * 0.088]); }
    const chestX = body(0, 1.44, 0)[0];
    add(u, plate(hex, 0.03, 0.006).rotateY(-PI / 2), gun, [chestX + 0.05, 1.44, 0]);
    add(u, plate(hex.map(([x, y]) => [x * 0.62, y * 0.62] as [number, number]), 0.01, 0.002).rotateY(-PI / 2), glow, [chestX + 0.067, 1.44, 0]);
    add(u, plate(hex.map(([x, y]) => [x * 0.5, y * 0.5] as [number, number]), 0.012, 0.002).rotateY(-PI / 2), paint, [chestX + 0.07, 1.44, 0]);
    for (let r = 0; r < 2; r++) add(u, tp(-1.0 + r * 0.12, 1.0 - r * 0.12, 1.13 - r * 0.09, 1.24 - r * 0.09, 0.03, 0.03), r ? gun : paint);
    add(u, tp(PI - 1.25, PI + 1.25, 1.3, 1.6, 0.036, 0.04), paint);
    add(u, tp(PI - 1.0, PI + 1.0, 1.04, 1.3, 0.03, 0.03), gun);
    for (const side of [-1, 1]) add(u, tp(PI + side * 0.42 - 0.02, PI + side * 0.42 + 0.02, 1.08, 1.56, 0.075, 0.004), glow);
    add(u, both(1.45, PI - 1.15, 1.12, 1.5, 0.026, 0.026), gun);
    add(u, tp(-PI, PI, 1.58, 1.67, 0.04, 0.036), gun);
  }

  // ================= shoulders =================
  const cap = (r: number, a0: number, a1: number, t0: number, t1: number, off: number, th: number) =>
    patch((uu, vv, o) => {
      const a = lerp(a0, a1, uu), t = lerp(t0, t1, vv), st = Math.sin(t);
      return [(r + o) * pw(st, 0.8) * pw(Math.cos(a), 0.8), (r * 0.85 + o) * pw(Math.cos(t), 0.8), (r + o) * pw(st, 0.8) * pw(Math.sin(a), 0.8)];
    }, 18, 10, off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6, t0 === 0);
  for (const side of [-1, 1]) {
    const sc: V3 = [-0.005, S + 0.04, side * (V === 'bulwark' ? 0.3 : V === 'vesper' ? 0.255 : 0.28)];
    kit.add(u, ball(0.09, 0.09, 0.09, 16, 12), under, sc);
    if (V === 'bulwark') {
      // Huge rounded pauldrons, three stacked shells and a glow stripe, riding high.
      const rot: V3 = [side * 0.38, 0, 0], sz: V3 = [1.12, 1.05, 1.2];
      kit.add(u, cap(0.15, -PI, PI, 0, 1.2, 0.014, 0.04), paint, sc, rot, sz);
      kit.add(u, cap(0.15, -PI, PI, 1.1, 1.45, 0.034, 0.03), gun, sc, rot, sz);
      kit.add(u, cap(0.15, -PI, PI, 1.36, 1.68, 0.05, 0.026), paint, sc, rot, sz);
      kit.add(u, cap(0.15, side > 0 ? 1.35 : -1.79, side > 0 ? 1.79 : -1.35, 0.35, 1.0, 0.058, 0.004), glow, sc, rot, sz);
    } else if (V === 'vesper') {
      // Small, flat caps hugging the shoulder, one lame below.
      const rot: V3 = [side * 0.55, 0, 0];
      kit.add(u, cap(0.095, -PI, PI, 0, 1.15, 0.01, 0.024), paint, sc, rot, [1.05, 0.75, 1]);
      kit.add(u, cap(0.095, -PI, PI, 1.1, 1.5, 0.02, 0.018), gun, sc, rot, [1.05, 0.75, 1]);
      kit.add(u, cap(0.095, side > 0 ? 1.45 : -1.75, side > 0 ? 1.75 : -1.45, 0.35, 1.05, 0.03, 0.004), glow, sc, rot, [1.05, 0.75, 1]);
    } else {
      // Tall slab pauldrons standing up past the shoulder line, tilted out, over a small cap.
      kit.add(u, cap(0.1, -PI, PI, 0, 1.25, 0.012, 0.03), gun, sc, [side * 0.4, 0, 0]);
      const slab = plate([[-0.13, -0.11], [0.12, -0.11], [0.14, 0.06], [0.08, 0.15], [-0.11, 0.15], [-0.14, 0.04]], 0.045, 0.008);
      const p: V3 = [sc[0] - 0.01, sc[1] + 0.02, sc[2] + side * 0.115];
      add(u, slab, paint, p, [side * -0.28, 0, 0]);
      add(u, plate([[-0.012, -0.08], [0.012, -0.08], [0.012, 0.11], [-0.012, 0.11]], 0.01, 0.002), glow, [p[0] + 0.03, p[1], p[2] + side * 0.024], [side * -0.28, 0, 0]);
      add(u, plate([[-0.1, -0.035], [0.1, -0.035], [0.11, 0.0], [-0.1, 0.0]], 0.05, 0.006), gun, [p[0], p[1] - 0.12, p[2] - side * 0.01], [side * -0.28, 0, 0]);
    }
  }

  // ================= waist =================
  add(m, taper(0.13, 0.16, 0.16, 20), under, [0, HY + 0.045, 0]);
  const bw = V === 'bulwark' ? 1.1 : V === 'vesper' ? 0.9 : 1;
  add(m, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), r = 0.15 * bw + o; return [r * Math.cos(a) * 1.02, HY + lerp(0.065, 0.12, vv), r * 1.06 * Math.sin(a)]; }, 24, 2, 0.008, 0.03, true), gun);
  kit.add(m, rbox(0.04, 0.05, 0.08, 0.01), paint, [0.165 * bw, HY + 0.092, 0]);
  kit.add(m, rbox(0.05, 0.01, 0.05, 0.003), glow, [0.188 * bw, HY + 0.092, 0]);
  kit.add(m, rbox(0.05, 0.12, 0.12, 0.015), gun, [0.13 * bw, HY, 0], [0, 0, -0.15]);
  for (const side of [-1, 1]) {
    if (V === 'bulwark') {
      kit.add(m, rbox(0.19, 0.14, 0.036, 0.014), paint, [0.02, HY - 0.01, side * 0.19], [side * 0.22, 0, 0]);
      kit.add(m, rbox(0.17, 0.09, 0.03, 0.012), gun, [0.02, HY - 0.095, side * 0.205], [side * 0.27, 0, 0]);
    } else if (V === 'vesper') {
      kit.add(m, rbox(0.12, 0.1, 0.02, 0.008), paint, [0.02, HY - 0.0, side * 0.15], [side * 0.15, 0, 0]);
    } else {
      // Long side tassets, two plates each, reaching mid-thigh, plus a back plate.
      add(m, plate([[-0.09, 0.06], [0.09, 0.06], [0.08, -0.12], [-0.08, -0.12]], 0.03, 0.006), paint, [0.01, HY - 0.0, side * 0.18], [side * 0.2, 0, 0]);
      add(m, plate([[-0.075, 0.0], [0.075, 0.0], [0.065, -0.1], [-0.065, -0.1]], 0.026, 0.006), gun, [0.01, HY - 0.13, side * 0.195], [side * 0.24, 0, 0]);
      add(m, plate([[-0.012, 0.04], [0.012, 0.04], [0.012, -0.09], [-0.012, -0.09]], 0.008, 0.002), glow, [0.01, HY - 0.0, side * 0.198], [side * 0.2, 0, 0]);
    }
  }
  if (V === 'argus') add(m, plate([[-0.11, 0.05], [0.11, 0.05], [0.09, -0.13], [-0.09, -0.13]], 0.03, 0.006).rotateY(PI / 2), paint, [-0.16, HY - 0.01, 0], [0, 0, -0.18]);

  // ================= head =================
  const hc: V3 = [0.01, hy + (V === 'vesper' ? 0.0 : 0.012), 0];
  const HR: V3 = V === 'bulwark' ? [0.138, 0.13, 0.135] : V === 'vesper' ? [0.13, 0.13, 0.112] : [0.132, 0.152, 0.12];
  const HE = V === 'bulwark' ? 0.8 : V === 'vesper' ? 0.95 : 0.72;
  const helm = (a: number, t: number, off: number): V3 => {
    const st = Math.sin(t), ct = Math.cos(t), ca = Math.cos(a), sa = Math.sin(a);
    const front = Math.max(0, ca), back = Math.max(0, -ca);
    const low = Math.min(1, Math.max(0, (t - 1.65) / 0.9));
    let x = (HR[0] + off) * pw(st, HE) * pw(ca, HE), y = (HR[1] + off) * pw(ct, HE), z = (HR[2] + off) * pw(st, HE) * pw(sa, HE);
    if (V === 'bulwark') { z *= 1 - 0.08 * low; x += 0.012 * low * front; y *= ct > 0 ? 0.88 : 1; } // low flat crown, wide jaw
    else if (V === 'vesper') {
      z *= 1 - 0.28 * low; x += 0.03 * low * front * front; // tapered chin
      // Swept back: the rear of the shell pulls back and down into a short point.
      const tail = back ** 2 * Math.max(0, Math.sin(t)) * Math.min(1, Math.max(0, (t - 0.6) / 0.8));
      x -= 0.1 * tail; y -= 0.03 * tail;
    } else {
      z *= 1 - 0.18 * low; x += 0.02 * low * front;
      // The prow: the brow juts forward over the faceplate.
      const brow = Math.exp(-(((t - 0.95) / 0.22) ** 2)) * front ** 2;
      x += 0.04 * brow;
    }
    return [hc[0] + x, hc[1] + y, hc[2] + z];
  };
  const hseg = V === 'argus' ? 0.45 : 1;
  const hp = (a0: number, a1: number, t0: number, t1: number, off: number, th: number, mat: THREE.Material, nu = 0, nv = 0) =>
    add(h, patch((uu, vv, o) => helm(lerp(a0, a1, uu), lerp(t0, t1, vv), o), Math.max(2, Math.round((nu || Math.max(6, Math.ceil(Math.abs(a1 - a0) * 8))) * hseg)), Math.max(1, Math.round((nv || Math.max(4, Math.ceil(Math.abs(t1 - t0) * 10))) * hseg)), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6, t0 === 0), mat);
  const lens = (a0: number, a1: number, top: (f: number) => number, bot: (f: number) => number, off: number, th: number, mat: THREE.Material) =>
    add(h, patch((uu, vv, o) => { const a = lerp(a0, a1, uu), f = Math.abs(a) / Math.max(Math.abs(a0), Math.abs(a1)); return helm(a, lerp(top(f), bot(f), vv), o); }, 40, 6, off, th), mat);
  hp(-PI, PI, 0, 2.75, 0, 0.016, paint, 34, 24); // the shell
  hp(-PI, PI, 2.3, 2.75, 0.01, 0.02, gun, 34, 4);
  if (V === 'bulwark') {
    // Narrow visor slit under a heavy overhanging brow; a ribbed mouth grille below; flat side plates.
    lens(-1.35, 1.35, () => 1.34, () => 1.62, 0.004, 0.012, visor);
    hp(-1.2, 1.2, 1.5, 1.52, 0.012, 0.004, glow, 24, 1); // ranging line inside the slit
    hp(-1.5, 1.5, 1.05, 1.36, 0.026, 0.036, gun, 24, 4); // brow
    hp(-1.4, 1.4, 1.3, 1.36, 0.048, 0.024, gun, 24, 1); // brow lip
    hp(-1.05, 1.05, 1.62, 2.4, 0.02, 0.026, gun, 16, 6); // mouth plate
    for (let k = -3; k <= 3; k++) hp(k * 0.17 - 0.035, k * 0.17 + 0.035, 1.72, 2.3, 0.04, 0.012, rib, 1, 4); // grille ribs
    for (const side of [-1, 1]) hp(side > 0 ? 1.5 : -2.4, side > 0 ? 2.4 : -1.5, 1.0, 2.25, 0.02, 0.024, gun, 7, 6); // ear slabs
  } else if (V === 'vesper') {
    // A visor band of tinted glass that wraps all the way around, sloping down toward the back.
    lens(-2.9, 2.9, (f) => 1.28 + 0.2 * f * f, (f) => 1.68 + 0.22 * f * f, 0.004, 0.014, visor);
    lens(-2.9, 2.9, (f) => 1.68 + 0.22 * f * f, (f) => 1.7 + 0.22 * f * f, 0.012, 0.004, glow); // glow edge under the band
    hp(-0.22, 0.22, 0.4, 1.2, 0.02, 0.024, gun, 3, 8); // a low wide ridge from the brow over the crown
    hp(PI - 0.22, PI + 0.22, 0.4, 1.9, 0.02, 0.024, gun, 3, 12);
    for (const side of [-1, 1]) for (let k = 0; k < 3; k++) hp(side * (1.15 + k * 0.17) - 0.04, side * (1.15 + k * 0.17) + 0.04, 1.85, 2.25, 0.02, 0.004, glow, 1, 3); // cheek vents
    hp(-1.3, 1.3, 1.16, 1.28, 0.012, 0.016, gun, 16, 2); // brow band
    hp(-1.1, 1.1, 1.72, 2.35, 0.012, 0.02, gun, 16, 5); // chin piece
    hp(PI - 0.04, PI + 0.04, 0.45, 1.8, 0.024, 0.004, glow, 1, 10);
  } else {
    // Black faceplate under the prow, four glowing optics in a cluster, angular cheek plates.
    hp(-0.95, 0.95, 1.2, 2.2, 0.006, 0.014, visor, 12, 8);
    hp(-1.3, 1.3, 0.72, 1.2, 0.02, 0.03, gun, 16, 4); // prow
    hp(-1.3, 1.3, 1.17, 1.2, 0.03, 0.004, glow, 16, 1);
    const optic = (a: number, t: number, r: number) => {
      const p = helm(a, t, 0.012);
      const rot: V3 = [0, -a, -PI / 2];
      add(h, new THREE.CylinderGeometry(r * 1.35, r * 1.5, 0.028, 12), gun, p, rot);
      add(h, new THREE.CylinderGeometry(r, r, 0.03, 12), hot, [p[0] + 0.004 * Math.cos(a), p[1], p[2] + 0.004 * Math.sin(a)], rot);
    };
    // The trigger eye (right) is one big ranging optic; the left carries a tight triangle of three small ones.
    optic(0.36, 1.5, 0.026);
    optic(-0.28, 1.4, 0.011); optic(-0.5, 1.45, 0.011); optic(-0.39, 1.68, 0.011);
    hp(-0.12, 0.12, 1.5, 1.53, 0.012, 0.004, glow, 3, 1);
    for (const side of [-1, 1]) hp(side > 0 ? 0.85 : -2.0, side > 0 ? 2.0 : -0.85, 1.6, 2.45, 0.018, 0.028, paint, 6, 4); // cheek plates
    hp(-0.4, 0.4, 2.15, 2.55, 0.02, 0.026, gun, 4, 2); // chin
    for (const side of [-1, 1]) hp(side > 0 ? 1.75 : -2.15, side > 0 ? 2.15 : -1.75, 0.9, 1.6, 0.02, 0.026, gun, 3, 4); // temple blocks
  }

  // ================= legs =================
  for (const [i, leg] of bones.legs.entries()) {
    const side = i === 0 ? -1 : 1;
    const T = bones.thigh, SH = bones.shin;
    const lk = V === 'bulwark' ? 1.12 : V === 'vesper' ? 0.9 : 1.02;
    const TY = [0, -0.1, -0.22, -0.34, -T], TRr = [0.1, 0.104, 0.09, 0.072, 0.064].map((r) => r * lk);
    const CY = [0, -0.08, -0.16, -0.28, -0.38, -SH], CR = [0.066, 0.076, 0.072, 0.058, 0.05, 0.052].map((r) => r * lk);
    const le = V === 'argus' ? 0.6 : 1;
    kit.add(leg.hip, ball(0.096 * lk, 0.08, 0.096 * lk, 16, 12), under);
    kit.add(leg.hip, shaped(TY, TRr, -T, 0, 0, 0), under);
    kit.add(leg.knee, ball(0.07, 0.07, 0.07, 14, 10), rib);
    kit.add(leg.knee, shaped(CY, CR, -SH + 0.02, -0.01, 0, 0), under);
    if (V === 'vesper') {
      // Segmented thigh: three overlapping lames down the front and outside.
      for (let k = 0; k < 3; k++) kit.add(leg.hip, shaped(TY, TRr, -0.12 - k * 0.1, -0.03 - k * 0.1, 0.012 + k * 0.002, 0.022, -1.0, 1.0 + side * 0.9), k === 1 ? gun : paint);
      kit.add(leg.hip, shaped(TY, TRr, -T + 0.06, -0.06, 0.03, 0.004, side * 1.5 - 0.025, side * 1.5 + 0.025), glow);
    } else {
      add(leg.hip, shaped(TY, TRr, -T + 0.08, -0.05, 0.012, 0.03, -1.05, 1.05, 1, le), paint);
      add(leg.hip, shaped(TY, TRr, -T + 0.1, -0.08, 0.014, 0.026, side * 1.45 - 0.55, side * 1.45 + 0.55, 1, le), gun);
      add(leg.hip, shaped(TY, TRr, -T + 0.14, -0.12, 0.03, 0.004, side * 1.45 - 0.03, side * 1.45 + 0.03, 1, le), glow);
    }
    // Knee
    if (V === 'argus') {
      add(leg.knee, plate([[-0.06, 0.06], [0.06, 0.06], [0.07, -0.02], [0, -0.08], [-0.07, -0.02]], 0.03, 0.006).rotateY(-PI / 2), gun, [0.09, -0.01, 0]);
    } else {
      const kr = V === 'bulwark' ? 0.088 : 0.07;
      kit.add(leg.knee, patch((uu, vv, o) => {
        const a = lerp(-1.2, 1.2, uu), t = lerp(0.25, 2.4, vv), st = Math.sin(t), r = kr + o;
        return [0.014 + r * pw(st, 0.8) * pw(Math.cos(a), 0.8) + 0.02 * Math.max(0, Math.cos(a)) * st ** 4, r * 1.1 * Math.cos(t), r * pw(st, 0.8) * pw(Math.sin(a), 0.8)];
      }, 12, 8, 0.008, 0.03), gun);
      if (V === 'bulwark' && side < 0) {
        // The kneeling plate on the left knee: a broad shield cap with a glow tally.
        kit.add(leg.knee, plate([[-0.08, 0.07], [0.08, 0.07], [0.09, -0.04], [0, -0.11], [-0.09, -0.04]], 0.036, 0.008).rotateY(-PI / 2), paint, [0.12, -0.015, 0]);
        kit.add(leg.knee, rbox(0.006, 0.012, 0.08, 0.002), hot, [0.141, 0.02, 0]);
      }
    }
    // Shin + calf
    add(leg.knee, shaped(CY, CR, -SH + 0.1, -0.09, 0.012, 0.03, -1.25, 1.25, 1, le), paint);
    add(leg.knee, shaped(CY, CR, -0.32, -0.08, 0.01, 0.024, PI - 1.0, PI + 1.0, 1, le), V === 'vesper' ? gun : paint);
    if (V === 'argus') add(leg.knee, shaped(CY, CR, -SH + 0.14, -0.13, 0.04, 0.004, -0.03, 0.03, 1, le), glow);
    // Boots
    const bk = V === 'bulwark' ? 1.15 : V === 'vesper' ? 0.9 : 1.03;
    kit.add(leg.ankle, taper(0.06 * bk, 0.066 * bk, 0.13, 16), gun, [-0.005, 0.03, 0]);
    if (V === 'vesper') {
      kit.add(leg.ankle, rbox(0.24, 0.07, 0.1, 0.03), under, [0.05, -0.04, 0]);
      add(leg.ankle, plate([[-0.03, 0.03], [0.1, 0.02], [0.17, -0.02], [0.1, -0.035], [-0.03, -0.035]], 0.104, 0.008), paint, [0.03, -0.035, 0]);
    } else {
      kit.add(leg.ankle, rbox(0.23 * bk, 0.08 * bk, 0.12 * bk, 0.03), under, [0.05, -0.035, 0]);
      add(leg.ankle, rbox(0.1 * bk, 0.06 * bk, 0.122 * bk, 0.022), paint, [0.12, -0.03, 0]);
      add(leg.ankle, rbox(0.07, 0.07 * bk, 0.11 * bk, 0.02), gun, [-0.04, -0.03, 0]);
    }
    kit.add(leg.ankle, plate([[-0.09, -0.086], [0.17 * bk, -0.086], [0.19 * bk, -0.07], [0.17 * bk, -0.058], [-0.085, -0.058]], 0.128 * bk, 0.008), rib);
  }

  // ================= arms =================
  const UA = bones.upperArm, FA = bones.foreArm;
  const arms: CyberArm[] = [];
  const armKit = new Kit();
  const ak = V === 'bulwark' ? 1.12 : V === 'vesper' ? 0.9 : 1;
  const aadd = (parent: THREE.Object3D, g: THREE.BufferGeometry, mat: THREE.Material, p?: V3, r?: V3) => armKit.add(parent, V === 'argus' ? flat(g) : g, mat, p, r);
  for (let i = 0; i < 2; i++) {
    const upper = new THREE.Group(); upper.userData.len = UA;
    const fore = new THREE.Group(); fore.userData.len = FA;
    const elbow = new THREE.Group(), hand = new THREE.Group();
    const UY = [-UA / 2, -0.06, 0.08, UA / 2], UR = [0.066, 0.074, 0.062, 0.052].map((r) => r * ak);
    const FY = [-FA / 2, -0.1, 0.06, FA / 2], FR = [0.054, 0.06, 0.05, 0.044].map((r) => r * ak);
    const e = V === 'argus' ? 0.6 : 1;
    const ua = (y0: number, y1: number, off: number, th: number, mat: THREE.Material) => aadd(upper, shaped(UY, UR, y0, y1, off, th, 0, PI * 2, 1, e), mat);
    const fa = (y0: number, y1: number, off: number, th: number, mat: THREE.Material) => aadd(fore, shaped(FY, FR, y0, y1, off, th, 0, PI * 2, 1, e), mat);
    armKit.add(upper, shaped(UY, UR, -UA / 2, UA / 2, 0, 0), under);
    armKit.add(fore, shaped(FY, FR, -FA / 2, FA / 2, 0, 0), under);
    if (V === 'bulwark') {
      ua(-0.1, 0.12, 0.014, 0.03, paint);
      ua(0.12, 0.15, 0.012, 0.016, gun);
      fa(-0.15, 0.16, 0.02, 0.04, paint); // heavy gauntlets on both arms
      fa(0.12, 0.17, 0.042, 0.02, gun);
      fa(-0.03, -0.012, 0.062, 0.004, glow);
    } else if (V === 'vesper') {
      for (let k = 0; k < 2; k++) ua(0.1 - k * 0.09, 0.15 - k * 0.09, 0.01 + k * 0.002, 0.018, k ? gun : paint);
      for (let k = 0; k < 3; k++) fa(0.15 - k * 0.09, 0.2 - k * 0.09 - 0.005, 0.01 + k * 0.003, 0.02, k === 1 ? gun : paint);
      fa(-0.012, 0.0, 0.034, 0.004, glow);
    } else {
      ua(-0.06, 0.12, 0.012, 0.026, paint);
      ua(0.12, 0.15, 0.01, 0.014, gun);
      fa(-0.13, 0.16, 0.016, 0.034, paint); // squared gauntlets
      fa(0.12, 0.17, 0.036, 0.018, gun);
      fa(-0.02, -0.006, 0.052, 0.004, glow);
    }
    armKit.add(elbow, ball(0.064 * ak, 0.064 * ak, 0.064 * ak, 14, 10), gun);
    armKit.add(hand, ball(0.054, 0.048, 0.054, 14, 10), under);
    armKit.add(hand, ball(0.036, 0.026, 0.046, 10, 6), gun, [0.024, 0.026, 0]);
    for (const o of [upper, fore, elbow, hand]) u.add(o);
    arms.push({ upper, fore, elbow, hand });
  }
  armKit.build(() => {});

  const parts: THREE.Object3D[] = [];
  kit.build((mesh) => parts.push(mesh));
  for (const a of arms) parts.push(a.upper, a.fore, a.elbow, a.hand);
  return {
    parts, arms, glow,
    flash: [{ mat: paint, base: 0.02, shimmer: 0.3 }, { mat: visor, base: visor.emissiveIntensity, shimmer: 0.4 }, { mat: glow, base: 1.6, shimmer: 1 }, { mat: hot, base: 2.6, shimmer: 1 }],
    recolor(hex: number) {
      const cc = new THREE.Color(hex);
      paint.color.copy(paintTint(hex)); paint.emissive.copy(cc);
      if (V === 'vesper') { visor.color.copy(glassTint(hex)); visor.emissive.copy(cc); }
      glow.color.copy(cc); glow.emissive.copy(cc);
      hot.color.copy(new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.55)); hot.emissive.copy(cc);
    },
    setEnvironment(tex) { for (const mat of envMats) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}
