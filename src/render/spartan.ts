import * as THREE from 'three';
import { Kit, taper, ball, plate, type V3, type CyberArm } from './cyber';
import { patch, lerp, rbox, type SuitLook } from './suit';
import { curve } from './ninja';

/**
 * Armored super-soldier snipers (F2 'Body'): heavy powered armor with a strong silhouette. A big
 * chest cuirass, layered pauldrons, thick gauntlets, tassets and armored legs over a dark ribbed
 * undersuit, and a big helmet (bigger than a head) with a large visor. The armor is painted in the
 * player's color (deep, satin), gunmetal on the secondary pieces, thin glow seams in the player's color.
 * All three share the body; the helmet is the character:
 *   vigil:  rounded-square helmet, a wide reflective gold visor under a heavy brow, a vented mouth guard.
 *   hawk:   the sniper: a dark visor and a targeting optic built into the right side of the helmet,
 *           its lens glowing in the player's color; a ranging slit across the brow.
 *   raptor: a Kestrel-pattern marksman (see docs/raptor.md): an angular helmet whose dark V visor is split by a
 *           beak-shaped keel into two eyes with glowing rangefinder slits the Wing (a fan of
 *           armor lames on the left shoulder with glowing duel tallies), a talon emblem on the chest, a heavy brace
 *           gauntlet on the left forearm and a light bracer on the trigger arm.
 * Model space as in character.ts: +X forward, +Y up, +Z the character's right.
 */
export type SpartanVariant = 'vigil' | 'hawk' | 'raptor';

type Bones = {
  model: THREE.Object3D; upper: THREE.Object3D; head: THREE.Object3D; neckY: number;
  legs: { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D }[];
  upperArm: number; foreArm: number; hipY: number; thigh: number; shin: number; shoulderY: number;
};

// A broad chest over a solid waist.
const SY = [0.96, 1.04, 1.12, 1.2, 1.28, 1.36, 1.44, 1.5, 1.55, 1.59, 1.625];
const SR = [0.15, 0.13, 0.13, 0.145, 0.18, 0.215, 0.236, 0.24, 0.22, 0.16, 0.07];
const SF = [0.11, 0.1, 0.1, 0.115, 0.145, 0.17, 0.178, 0.168, 0.135, 0.095, 0.062];
const SB = [0.105, 0.095, 0.095, 0.108, 0.13, 0.145, 0.15, 0.142, 0.12, 0.088, 0.06];
function body(a: number, y: number, off: number): V3 {
  const ca = Math.cos(a), sa = Math.sin(a);
  const d = ca >= 0 ? curve(SY, SF, y) : curve(SY, SB, y);
  return [(d + off) * ca, y, (curve(SY, SR, y) + off) * sa];
}
const shaped = (ys: number[], rs: number[], y0: number, y1: number, off: number, th: number, a0 = 0, a1 = Math.PI * 2, sx = 1) =>
  patch((u, v, o) => {
    const a = lerp(a0, a1, u), y = lerp(y0, y1, v), r = curve(ys, rs, y) + o;
    return [r * Math.cos(a) * sx, y, r * Math.sin(a)];
  }, Math.max(4, Math.ceil(Math.abs(a1 - a0) * 4)), Math.max(4, Math.ceil(Math.abs(y1 - y0) * 30)), off, th, Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6);
const pw = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;

export function buildSpartan(variant: SpartanVariant, color: number, bones: Bones): SuitLook {
  const V = variant;
  const PI = Math.PI;
  const DS = THREE.DoubleSide;
  const c = new THREE.Color(color);

  // Deep satin paint (a bright flat color reads as a costume, not armor).
  const paintTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x40444a), 0.22).multiplyScalar(0.5);
  const paint = new THREE.MeshStandardMaterial({ color: paintTint(color), roughness: 0.48, metalness: 0.5, emissive: c, emissiveIntensity: 0.02, side: DS, envMapIntensity: 0.9 });
  const gun = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.38, metalness: 0.7, side: DS, envMapIntensity: 0.9 }); // gunmetal
  const under = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.75, metalness: 0.15, side: DS, envMapIntensity: 0.4 }); // undersuit
  const rib = new THREE.MeshStandardMaterial({ color: 0x2a2d32, roughness: 0.6, metalness: 0.3, side: DS, envMapIntensity: 0.5 });
  const visorColor = V === 'vigil' ? 0xc89a3c : V === 'raptor' ? 0x6c7682 : 0x0a0b0d;
  const visor = new THREE.MeshStandardMaterial({ color: visorColor, roughness: V === 'hawk' ? 0.06 : 0.12, metalness: 1, emissive: V === 'hawk' ? c : new THREE.Color(0), emissiveIntensity: V === 'hawk' ? 0.06 : 0, side: DS, envMapIntensity: V === 'hawk' ? 2.4 : 1.6 });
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
    for (const g of Array.isArray(gs) ? gs : [gs]) kit.add(parent, g, mat, p, r, s);
  };
  const tp = (a0: number, a1: number, y0: number, y1: number, off: number, th: number) =>
    patch((uu, vv, o) => body(lerp(a0, a1, uu), lerp(y0, y1, vv), o), Math.max(4, Math.ceil(Math.abs(a1 - a0) * 10)), Math.max(3, Math.ceil((y1 - y0) * 70)), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6);
  const both = (a0: number, a1: number, y0: number, y1: number, off: number, th: number) => [tp(a0, a1, y0, y1, off, th), tp(-a1, -a0, y0, y1, off, th)];

  // ================= torso =================
  add(u, tp(-PI, PI, 0.97, 1.625, 0, 0), under);
  for (let i = 0; i < 5; i++) add(u, tp(-PI, PI, 1.0 + i * 0.045, 1.018 + i * 0.045, 0.006, 0.008), rib); // ribbed waist
  // Cuirass: a thick chest plate with a raised center, collar plates and a sternum glow seam.
  add(u, tp(-1.5, 1.5, 1.3, 1.6, 0.035, 0.04), paint);
  add(u, both(0.08, 1.2, 1.37, 1.56, 0.05, 0.016), paint); // raised pectoral plates
  add(u, tp(-0.05, 0.05, 1.34, 1.58, 0.05, 0.006), glow);
  add(u, tp(-1.5, 1.5, 1.27, 1.31, 0.03, 0.03), gun); // lower edge
  if (V === 'raptor') {
    // The talon: the Corps mark, three claw slashes across the left of the chest.
    for (let k = 0; k < 3; k++) {
      const a0 = -0.42 - k * 0.2;
      add(u, patch((uu, vv, o) => body(a0 + lerp(-0.035, 0.035, uu) - 0.28 * vv, lerp(1.53, 1.39, vv), o), 1, 6, 0.068, 0.004), hot);
    }
  }
  // Ab plates: two thick armored bands over the ribbing.
  for (let r = 0; r < 2; r++) add(u, tp(-0.95 + r * 0.12, 0.95 - r * 0.12, 1.13 - r * 0.09, 1.24 - r * 0.09, 0.03, 0.03), r ? gun : paint);
  // Back: a big plate and a flat spine guard (no pack).
  add(u, tp(PI - 1.15, PI + 1.15, 1.34, 1.6, 0.035, 0.04), paint); // upper back plate
  add(u, tp(PI - 1.0, PI + 1.0, 1.27, 1.335, 0.032, 0.03), gun);
  for (const side of [-1, 1]) add(u, tp(PI + side * 0.55 - 0.08, PI + side * 0.55 + 0.08, 1.4, 1.56, 0.075, 0.004), glow); // twin heat vents
  add(u, tp(PI - 0.22, PI + 0.22, 1.02, 1.3, 0.03, 0.03), gun);
  for (const y of [1.08, 1.16, 1.24]) add(u, tp(PI - 0.18, PI + 0.18, y, y + 0.012, 0.062, 0.004), glow);
  // Side plates under the arms.
  add(u, both(1.45, PI - 1.1, 1.12, 1.5, 0.025, 0.025), gun);
  // Neck seal: a thick collar ring.
  add(u, taper(0.075, 0.088, 0.1, 20), under, [0.004, 1.6, 0]);
  add(u, tp(-PI, PI, 1.58, 1.66, 0.04, 0.035), gun);

  // ================= shoulders: big layered pauldrons =================
  const cap = (r: number, a0: number, a1: number, t0: number, t1: number, off: number, th: number) =>
    patch((uu, vv, o) => {
      const a = lerp(a0, a1, uu), t = lerp(t0, t1, vv), st = Math.sin(t);
      return [(r + o) * pw(st, 0.8) * pw(Math.cos(a), 0.8), (r * 0.85 + o) * pw(Math.cos(t), 0.8), (r + o) * pw(st, 0.8) * pw(Math.sin(a), 0.8)];
    }, 18, 10, off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6, t0 === 0);
  for (const side of [-1, 1]) {
    const sc: V3 = [-0.005, S + 0.04, side * 0.27];
    const rot: V3 = [side * 0.45, 0, 0];
    kit.add(u, ball(0.09, 0.09, 0.09, 16, 12), under, sc);
    if (V === 'raptor') {
      if (side < 0) {
        // The Wing: a fan of three long swept lames on the left (the shoulder that faces the target in a shooting
        // stance), the Raptor's only cover when kneeling in the open. Each duel won is burned into it as a tally notch.
        for (let k = 0; k < 3; k++) {
          // Long feather-like strips stacked down the outside of the shoulder, each swept further back.
          const len = 0.34 - k * 0.05;
          const lame = plate([[0.09, 0.03], [-len * 0.6, 0.045], [-len, 0.012], [-len * 0.62, -0.02], [0.07, -0.026]], 0.022, 0.006);
          kit.add(u, lame, k === 1 ? gun : paint, [0.05 - k * 0.012, S + 0.075 - k * 0.05, -0.335 - k * 0.014], [0.3, 0, -0.32 - k * 0.14]);
        }
        for (let n = 0; n < 3; n++) kit.add(u, rbox(0.01, 0.045, 0.008, 0.002), hot, [-0.02 - n * 0.028, S + 0.09 + n * 0.009, -0.35], [0.3, 0, -0.32]); // tally notches
        continue;
      }
      // The right (trigger side) cap stays small so the stock seats cleanly.
      kit.add(u, cap(0.1, -PI, PI, 0, 1.2, 0.012, 0.03), paint, sc, rot);
      kit.add(u, cap(0.1, -PI, PI, 1.1, 1.45, 0.026, 0.02), gun, sc, rot);
      continue;
    }
    kit.add(u, cap(0.12, -PI, PI, 0, 1.15, 0.014, 0.035), paint, sc, rot, [1.05, 1, 1.12]);
    kit.add(u, cap(0.12, -PI, PI, 1.05, 1.42, 0.03, 0.026), gun, sc, rot, [1.05, 1, 1.12]);
    kit.add(u, cap(0.12, -PI, PI, 1.32, 1.62, 0.044, 0.022), paint, sc, rot, [1.05, 1, 1.12]);
    kit.add(u, cap(0.12, side > 0 ? 1.2 : -1.94, side > 0 ? 1.94 : -1.2, 0.5, 1.0, 0.052, 0.004), glow, sc, rot, [1.05, 1, 1.12]); // stripe on the outer face
  }

  // ================= waist: belt, codpiece, tassets =================
  add(m, taper(0.13, 0.16, 0.16, 20), under, [0, HY + 0.045, 0]);
  add(m, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), r = 0.15 + o; return [r * Math.cos(a) * 1.02, HY + lerp(0.065, 0.12, vv), r * 1.06 * Math.sin(a)]; }, 24, 2, 0.008, 0.03, true), gun); // belt
  kit.add(m, rbox(0.04, 0.05, 0.08, 0.01), paint, [0.165, HY + 0.092, 0]); // buckle
  kit.add(m, rbox(0.05, 0.01, 0.05, 0.003), glow, [0.188, HY + 0.092, 0]);
  kit.add(m, rbox(0.05, 0.12, 0.12, 0.015), gun, [0.13, HY + 0.0, 0], [0, 0, -0.15]); // codpiece
  for (const side of [-1, 1]) {
    // Tassets: two thick plates hanging over each hip, flaring out a little.
    kit.add(m, rbox(0.15, 0.13, 0.03, 0.012), paint, [0.02, HY - 0.01, side * 0.17], [side * 0.2, 0, 0]);
    kit.add(m, rbox(0.13, 0.08, 0.026, 0.01), gun, [0.02, HY - 0.085, side * 0.185], [side * 0.25, 0, 0]);
  }

  // ================= head: a big helmet with a big visor =================
  const hc: V3 = [0.01, hy + 0.012, 0];
  const E = V === 'raptor' ? 0.72 : 0.78; // squareness
  const helm = (a: number, t: number, off: number): V3 => {
    const st = Math.sin(t), ct = Math.cos(t), ca = Math.cos(a), sa = Math.sin(a);
    const front = Math.max(0, ca);
    const low = Math.min(1, Math.max(0, (t - 1.65) / 0.9));
    let x = (0.132 + off) * pw(st, E) * pw(ca, E), y = (0.142 + off) * pw(ct, E), z = (0.121 + off) * pw(st, E) * pw(sa, E);
    z *= 1 - 0.22 * low; // jaw narrows
    x += 0.022 * low * front * front; // and comes forward
    if (V === 'raptor') x += 0.02 * front * Math.max(0, 1 - Math.abs(a) / 0.5) * Math.min(1, Math.max(0, (t - 0.3) / 0.5)); // center keel
    return [hc[0] + x, hc[1] + y, hc[2] + z];
  };
  const hp = (a0: number, a1: number, t0: number, t1: number, off: number, th: number, mat: THREE.Material, nu = 0, nv = 0) =>
    kit.add(h, patch((uu, vv, o) => helm(lerp(a0, a1, uu), lerp(t0, t1, vv), o), nu || Math.max(6, Math.ceil(Math.abs(a1 - a0) * 8)), nv || Math.max(4, Math.ceil(Math.abs(t1 - t0) * 10)), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6, t0 === 0), mat);
  const lens = (aw: number, top: (f: number) => number, bot: (f: number) => number, off: number, th: number, mat: THREE.Material) =>
    kit.add(h, patch((uu, vv, o) => { const a = lerp(-aw, aw, uu), f = Math.abs(a) / aw; return helm(a, lerp(top(f), bot(f), vv), o); }, 26, 12, off, th), mat);
  hp(-PI, PI, 0, 2.75, 0, 0.016, paint, 34, 24); // the shell
  hp(-PI, PI, 2.3, 2.75, 0.01, 0.02, gun, 34, 4); // lower rim / neck guard
  if (V === 'vigil') {
    // Wide gold visor under a heavy brow; a vented mouth guard below it.
    const top = (f: number) => 1.12 + 0.1 * f ** 2, bot = (f: number) => 1.78 + 0.05 * f ** 2;
    lens(1.2, top, bot, 0.006, 0.014, visor);
    hp(-1.3, 1.3, 0.95, 1.12, 0.012, 0.018, paint, 22, 3); // brow
    hp(-1.0, 1.0, 1.8, 2.45, 0.018, 0.024, gun, 16, 6); // mouth guard
    for (const k of [-1, 0, 1]) hp(k * 0.22 - 0.06, k * 0.22 + 0.06, 1.95, 2.3, 0.034, 0.006, under, 2, 4); // vents
    for (const side of [-1, 1]) hp(side > 0 ? 1.4 : -2.1, side > 0 ? 2.1 : -1.4, 1.1, 2.1, 0.016, 0.02, gun, 6, 6); // side plates
    hp(-1.15, 1.15, 1.06, 1.1, 0.02, 0.004, glow, 20, 1);
  } else if (V === 'hawk') {
    // Dark visor and a targeting optic built into the right side; a ranging slit across the brow.
    const top = (f: number) => 1.15 + 0.06 * f, bot = (f: number) => 1.95 - 0.12 * f ** 2;
    lens(1.15, top, bot, 0.006, 0.014, visor);
    hp(-1.25, 1.25, 0.98, 1.15, 0.012, 0.018, paint, 22, 3);
    hp(-0.9, 0.9, 1.06, 1.09, 0.03, 0.004, hot, 18, 1); // ranging slit
    hp(-0.95, 0.95, 1.95, 2.45, 0.018, 0.024, gun, 16, 6);
    hp(PI - 2.0, PI - 1.35, 1.1, 2.15, 0.016, 0.02, gun, 6, 6); // left side plate
    // Optic housing on the right temple: a block running forward past the visor, lens at the front.
    kit.add(h, rbox(0.15, 0.06, 0.05, 0.012), gun, [0.06, hy + 0.035, 0.13]);
    kit.add(h, rbox(0.1, 0.04, 0.03, 0.008), paint, [0.03, hy + 0.072, 0.13]);
    kit.add(h, new THREE.CylinderGeometry(0.022, 0.026, 0.03, 16).rotateZ(-PI / 2), gun, [0.145, hy + 0.035, 0.13]);
    kit.add(h, new THREE.CylinderGeometry(0.018, 0.018, 0.006, 16).rotateZ(-PI / 2), hot, [0.162, hy + 0.035, 0.13]);
  } else {
    // Kestrel helmet: the V visor is split by the beak (the keel that houses the ballistic computer runs
    // from the crown down over the visor to a point), so it reads as two angled eyes, each with a glowing
    // rangefinder slit.
    const top = (f: number) => 1.32 - 0.22 * f, bot = (f: number) => 1.85 - 0.25 * f ** 1.5;
    lens(1.25, top, bot, 0.006, 0.014, visor);
    hp(-1.3, 1.3, 1.0, 1.1, 0.02, 0.024, paint, 22, 2);
    // The beak: wide at the brow, narrowing to a point below the visor.
    kit.add(h, patch((uu, vv, o) => { const t = lerp(0.15, 2.15, vv), w = t < 1.2 ? 0.13 : 0.13 * Math.max(0.12, 1 - (t - 1.2) / 1.05); return helm(lerp(-w, w, uu), t, o); }, 4, 16, 0.026, 0.026), gun);
    hp(-0.025, 0.025, 0.3, 1.9, 0.054, 0.004, glow, 1, 12); // the beak's center seam
    for (const side of [-1, 1]) hp(side > 0 ? 0.3 : -0.78, side > 0 ? 0.78 : -0.3, 1.47, 1.5, 0.014, 0.004, hot, 8, 1); // rangefinder slits ("eyes")
    hp(PI - 0.12, PI + 0.12, 0.15, 1.9, 0.024, 0.024, gun, 4, 12);
    for (const side of [-1, 1]) {
      hp(side > 0 ? 0.65 : -1.95, side > 0 ? 1.95 : -0.65, 1.8, 2.5, 0.02, 0.026, gun, 10, 5); // cheek guards
      hp(side > 0 ? 1.3 : -1.36, side > 0 ? 1.36 : -1.3, 1.85, 2.45, 0.048, 0.004, glow, 1, 5);
    }
    hp(-0.5, 0.5, 2.0, 2.5, 0.02, 0.026, gun, 8, 4); // chin
  }

  // ================= legs =================
  for (const [i, leg] of bones.legs.entries()) {
    const side = i === 0 ? -1 : 1;
    const T = bones.thigh, SH = bones.shin;
    const TY = [0, -0.1, -0.22, -0.34, -T], TRr = [0.1, 0.104, 0.09, 0.072, 0.064];
    const CY = [0, -0.08, -0.16, -0.28, -0.38, -SH], CR = [0.066, 0.076, 0.072, 0.058, 0.05, 0.052];
    kit.add(leg.hip, ball(0.096, 0.08, 0.096, 16, 12), under);
    kit.add(leg.hip, shaped(TY, TRr, -T, 0, 0, 0), under);
    kit.add(leg.knee, ball(0.07, 0.07, 0.07, 14, 10), rib);
    kit.add(leg.knee, shaped(CY, CR, -SH + 0.02, -0.01, 0, 0), under);
    kit.add(leg.hip, shaped(TY, TRr, -T + 0.08, -0.05, 0.012, 0.03, -1.0, 1.0), paint); // thigh plate (front)
    kit.add(leg.hip, shaped(TY, TRr, -T + 0.1, -0.08, 0.014, 0.026, side * 1.45 - 0.5, side * 1.45 + 0.5), gun); // outer thigh plate
    kit.add(leg.hip, shaped(TY, TRr, -T + 0.14, -0.12, 0.03, 0.004, side * 1.45 - 0.03, side * 1.45 + 0.03), glow);
    // Knee cap: a thick pointed shell.
    kit.add(leg.knee, patch((uu, vv, o) => {
      const a = lerp(-1.2, 1.2, uu), t = lerp(0.25, 2.4, vv), st = Math.sin(t), r = 0.078 + o;
      return [0.014 + r * pw(st, 0.8) * pw(Math.cos(a), 0.8) + 0.02 * Math.max(0, Math.cos(a)) * st ** 4, r * 1.1 * Math.cos(t), r * pw(st, 0.8) * pw(Math.sin(a), 0.8)];
    }, 12, 8, 0.008, 0.03), gun);
    kit.add(leg.knee, shaped(CY, CR, -SH + 0.1, -0.09, 0.012, 0.03, -1.25, 1.25), paint); // shin guard
    kit.add(leg.knee, shaped(CY, CR, -0.32, -0.08, 0.01, 0.024, PI - 1.0, PI + 1.0), paint); // calf
    // Armored boot: a chunky block with a toe cap and a thick sole.
    kit.add(leg.ankle, taper(0.06, 0.066, 0.13, 16), gun, [-0.005, 0.03, 0]);
    kit.add(leg.ankle, rbox(0.23, 0.08, 0.12, 0.03), under, [0.05, -0.035, 0]);
    kit.add(leg.ankle, rbox(0.1, 0.06, 0.122, 0.022), paint, [0.12, -0.03, 0]);
    kit.add(leg.ankle, rbox(0.07, 0.07, 0.11, 0.02), gun, [-0.04, -0.03, 0]);
    kit.add(leg.ankle, plate([[-0.09, -0.086], [0.17, -0.086], [0.19, -0.07], [0.17, -0.058], [-0.085, -0.058]], 0.128, 0.008), rib); // sole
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
    const ua = (y0: number, y1: number, off: number, th: number, mat: THREE.Material) => armKit.add(upper, shaped(UY, UR, y0, y1, off, th), mat);
    const fa = (y0: number, y1: number, off: number, th: number, mat: THREE.Material) => armKit.add(fore, shaped(FY, FR, y0, y1, off, th), mat);
    ua(-UA / 2, UA / 2, 0, 0, under);
    fa(-FA / 2, FA / 2, 0, 0, under);
    ua(-0.06, 0.1, 0.012, 0.026, paint); // bicep armor
    ua(0.1, 0.13, 0.01, 0.014, gun);
    // Gauntlet: a thick armored forearm, wider at the wrist end, with a glow seam.
    if (V === 'raptor' && i === 0) {
      fa(-0.06, 0.15, 0.01, 0.022, paint); // trigger arm: a light bracer
      fa(0.13, 0.16, 0.02, 0.012, gun);
    } else if (V === 'raptor') {
      // Brace gauntlet on the left: heavy, flat-topped, with a fin along it (the rifle rests on it when kneeling).
      fa(-0.15, 0.16, 0.018, 0.036, paint);
      fa(0.12, 0.17, 0.04, 0.02, gun);
      armKit.add(fore, plate([[-0.13, 0], [0.13, 0], [0.1, 0.035], [-0.1, 0.05]], 0.016, 0.004), gun, [0, 0, 0], [0, PI / 2, PI / 2]);
      fa(-0.06, -0.045, 0.058, 0.004, glow);
      fa(0.04, 0.055, 0.058, 0.004, glow);
    } else {
      fa(-0.12, 0.15, 0.014, 0.03, paint);
      fa(0.12, 0.16, 0.03, 0.016, gun);
      fa(-0.02, -0.008, 0.018, 0.004, glow);
    }
    armKit.add(elbow, ball(0.064, 0.064, 0.064, 14, 10), gun);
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
      if (V === 'hawk') visor.emissive.copy(cc);
      glow.color.copy(cc); glow.emissive.copy(cc);
      hot.color.copy(new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.55)); hot.emissive.copy(cc);
    },
    setEnvironment(tex) { for (const mat of envMats) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}
