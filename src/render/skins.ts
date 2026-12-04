import * as THREE from 'three';
import { Kit, taper, ball, plate, cable, type V3, type P2, type CyberArm } from './cyber';
import { patch, lerp, rbox, type SuitLook } from './suit';
import { curve } from './ninja';

/**
 * Character skins (the Locker): seven costumes over the same skeleton and animation as the Raptor,
 * each holding the sniper. Built from procedural pieces like the other looks (render/spartan.ts):
 *   cowboy:   Cowboy, a gunslinger: wide-brim hat, long duster with a shoulder cape, a bandana mask
 *             and eyes that glow under the brim, heeled boots with spurs.
 *   ape:      a silverback gorilla with a bandolier, a headband and a banana in its teeth.
 *   hobo:     a patched long coat, a beanie, a scraggly beard and a bindle.
 *   santa:    the suit, the fur trim, the belly, the beard, the hat with the pom-pom.
 *   wizard:   a floor-length robe and a tall bent hat, both covered in stars, a long white beard.
 *   fishbowl: a retro tin robot whose head is a glass fishbowl with a goldfish in it.
 *   farmer:   denim overalls over a shirt, a straw hat, a stalk of wheat in the mouth.
 *   dino:     a scaly raptor-ish dinosaur in your color: long toothy snout, back spikes, a tail, clawed feet.
 *   alien:    the classic big-head grey: huge black eyes, thin neck, long fingers, a flight suit in your color.
 * Every skin wears the player's color in a big readable piece (hat band, bandana, suit, robe, shirt...)
 * so teams and colors still read at game zoom, and a small glowing comm bead (the Rail Gun charge glow).
 *   ratking:  a big sewer rat in a royal robe and cape in your color, ermine trim, a gold crown, a long pink tail.
 * Model space as in character.ts: +X forward, +Y up, +Z the character's right.
 */
export const SKIN_VARIANTS = ['cowboy', 'ape', 'hobo', 'santa', 'wizard', 'fishbowl', 'farmer', 'dino', 'alien', 'ratking'] as const;
export type SkinVariant = (typeof SKIN_VARIANTS)[number];

type Bones = {
  model: THREE.Object3D; upper: THREE.Object3D; head: THREE.Object3D; neckY: number;
  legs: { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D }[];
  upperArm: number; foreArm: number; hipY: number; thigh: number; shin: number; shoulderY: number;
};

/** A torso profile: half width (r), front depth (f), back depth (b) at heights y; e < 1 squares it off. */
interface Prof { y: number[]; r: number[]; f: number[]; b: number[]; e?: number }
const TY = [0.96, 1.04, 1.12, 1.2, 1.28, 1.36, 1.44, 1.5, 1.55, 1.59, 1.625];
const HUMAN: Prof = {
  y: TY,
  r: [0.15, 0.13, 0.13, 0.142, 0.17, 0.2, 0.222, 0.226, 0.205, 0.15, 0.066],
  f: [0.105, 0.095, 0.095, 0.108, 0.132, 0.152, 0.158, 0.15, 0.125, 0.09, 0.06],
  b: [0.1, 0.09, 0.09, 0.1, 0.12, 0.134, 0.14, 0.134, 0.115, 0.085, 0.058],
};
// Santa's round belly (drawing only: the hitbox is the sim's, the same for every skin).
const BELLY: Prof = {
  y: TY,
  r: [0.2, 0.215, 0.225, 0.225, 0.218, 0.222, 0.232, 0.232, 0.21, 0.152, 0.066],
  f: [0.17, 0.235, 0.275, 0.28, 0.255, 0.21, 0.175, 0.155, 0.128, 0.09, 0.06],
  b: [0.13, 0.13, 0.13, 0.13, 0.135, 0.14, 0.142, 0.135, 0.116, 0.085, 0.058],
};
const APE: Prof = {
  y: TY,
  r: [0.17, 0.165, 0.18, 0.21, 0.25, 0.285, 0.3, 0.29, 0.25, 0.18, 0.08],
  f: [0.13, 0.13, 0.14, 0.155, 0.175, 0.19, 0.19, 0.175, 0.145, 0.105, 0.07],
  b: [0.12, 0.12, 0.13, 0.15, 0.18, 0.21, 0.225, 0.225, 0.2, 0.15, 0.08],
};
const BOT: Prof = {
  y: TY,
  r: [0.15, 0.14, 0.17, 0.2, 0.21, 0.215, 0.22, 0.22, 0.2, 0.15, 0.07],
  f: [0.11, 0.1, 0.12, 0.15, 0.155, 0.158, 0.158, 0.15, 0.13, 0.1, 0.06],
  b: [0.1, 0.095, 0.11, 0.13, 0.135, 0.138, 0.14, 0.136, 0.12, 0.09, 0.058],
  e: 0.45,
};

const pw = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
/** Cheap smooth noise for fur and rags (deterministic, so every build matches). */
const shag = (a: number, y: number) => Math.sin(a * 13.1 + y * 41.7) * Math.sin(a * 7.3 - y * 29.9 + 1.7);

function torsoAt(P: Prof, a: number, y: number, off: number, flare = 0): V3 {
  const ca = Math.cos(a), sa = Math.sin(a), e = P.e ?? 1;
  const d = ca >= 0 ? curve(P.y, P.f, y) : curve(P.y, P.b, y);
  const fl = Math.max(0, flare * (1.15 - y));
  return [(d + off + fl * 0.75) * pw(ca, e), y, (curve(P.y, P.r, y) + off + fl) * pw(sa, e)];
}

/** A five-point star in the XY plane. */
function star(r: number): P2[] {
  const pts: P2[] = [];
  for (let k = 0; k < 10; k++) {
    const a = Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? r * 0.42 : r;
    pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  return pts;
}

export function buildSkin(V: SkinVariant, color: number, bones: Bones): SuitLook {
  const PI = Math.PI;
  const DS = THREE.DoubleSide;
  const c = new THREE.Color(color);

  const std = (hex: number, rough = 0.8, metal = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal, side: DS, ...extra });
  // The player's color as cloth: a touch deeper than the raw color, so it reads as fabric, not plastic.
  const sink = V === 'wizard' ? 0.42 : V === 'santa' ? 0.12 : 0.2;
  const clothTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x1c1a22), sink).multiplyScalar(V === 'wizard' ? 0.75 : 0.88);
  const team = std(0, 0.82, 0, { emissive: c, emissiveIntensity: 0.03 });
  team.color.copy(clothTint(color));
  const glow = std(0, 0.3, 0, { emissive: c, emissiveIntensity: 1.6 });
  glow.color.copy(c);
  glow.userData.noShadow = true;
  const skinHex = V === 'santa' ? 0xe8b496 : V === 'farmer' ? 0xc98f66 : V === 'hobo' ? 0xc9977a : 0xd9a07a;
  const skin = std(skinHex, 0.7);
  const dark = std(0x16171a, 0.6); // eyes, nostrils
  const envMats: THREE.MeshStandardMaterial[] = [];
  const recolors: ((hex: number) => void)[] = [];
  const metal = (hex: number, rough = 0.35) => { const m = std(hex, rough, 0.85); envMats.push(m); return m; };

  const kit = new Kit();
  const { model: m, upper: u, head: h } = bones;
  const S = bones.shoulderY;
  const hy = 1.69 - bones.neckY;
  const HY = bones.hipY;
  const add = (parent: THREE.Object3D, gs: THREE.BufferGeometry | THREE.BufferGeometry[], mat: THREE.Material, p?: V3, r?: V3, s?: V3) => {
    for (const g of Array.isArray(gs) ? gs : [gs]) kit.add(parent, g, mat, p, r, s);
  };
  const P = V === 'santa' ? BELLY : V === 'ape' ? APE : V === 'fishbowl' ? BOT : HUMAN;
  /** A piece of the torso surface: angles a0..a1 (0 = front, +PI/2 = right), heights y0..y1. */
  const tp = (a0: number, a1: number, y0: number, y1: number, off: number, th: number, flare = 0, jag = 0) =>
    patch((uu, vv, o) => {
      const a = lerp(a0, a1, uu), y = lerp(y0, y1, vv);
      return torsoAt(P, a, y, o + jag * shag(a, y), flare);
    }, Math.max(4, Math.ceil(Math.abs(a1 - a0) * 10)), Math.max(3, Math.ceil((y1 - y0) * 60)), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6);
  /** A point on the torso surface, and the turn that faces a flat piece out of it there. */
  const onTorso = (a: number, y: number, off: number, flare = 0): { p: V3; r: (spin: number) => V3 } =>
    ({ p: torsoAt(P, a, y, off, flare), r: (spin) => [0, PI / 2 - a, spin] });
  /** A band around the hips (the top of a coat skirt, a belt). */
  const hipBand = (y0: number, y1: number, rx: number, rz: number, mat: THREE.Material, th = 0.02) =>
    add(m, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return [(rx + o) * Math.cos(a), HY + lerp(y0, y1, vv), (rz + o) * Math.sin(a)]; }, 24, 2, 0, th, true), mat);
  /** A limb piece along +Y with a curved profile. */
  const shaped = (ys: number[], rs: number[], y0: number, y1: number, off: number, th: number, a0 = 0, a1 = PI * 2, jag = 0, sx = 1) =>
    patch((uu, vv, o) => {
      const a = lerp(a0, a1, uu), y = lerp(y0, y1, vv), r = curve(ys, rs, y) + o + jag * shag(a * 1.7, y * 2.3);
      return [r * Math.cos(a) * sx, y, r * Math.sin(a)];
    }, Math.max(4, Math.ceil(Math.abs(a1 - a0) * 4)), Math.max(4, Math.ceil(Math.abs(y1 - y0) * 26)), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6);
  /**
   * Half a coat skirt hung off one thigh (so it swings with the leg and splits at the seams like a real coat):
   * leg space, the body's center line at z = -side * hipZ. From y0 (near the hip) down to y1, flaring out.
   */
  const skirt = (leg: THREE.Object3D, side: number, y0: number, y1: number, r0: [number, number], r1: [number, number], mat: THREE.Material, th = 0.014, jag = 0) =>
    add(leg, patch((uu, vv, o) => {
      const a = side * lerp(0.02, PI - 0.02, uu), y = lerp(y0, y1, vv), t = vv;
      const n = jag * shag(a, y) * t;
      return [(lerp(r0[0], r1[0], t) + o + n) * Math.cos(a), y + (jag ? Math.abs(shag(a * 3, 1)) * jag * 1.5 * t * t : 0), (lerp(r0[1], r1[1], t) + o + n) * Math.sin(a) - side * 0.11];
    }, 14, 6, 0, th), mat);

  // ================= the head =================
  const hc: V3 = V === 'ape' ? [0.05, hy - 0.035, 0] : [0.015, hy + 0.005, 0];
  const HR: V3 = V === 'ape' ? [0.125, 0.13, 0.118] : [0.1, 0.118, 0.095];
  const at = (x: number, y: number, z: number): V3 => [hc[0] + x, hc[1] + y, hc[2] + z];
  /** A human head: face, ears, nose, eyes (each skin adds hair, hats and beards). */
  const humanHead = (eyes = true, brows: THREE.Material | null = null) => {
    add(h, ball(HR[0], HR[1], HR[2], 18, 14), skin, hc);
    add(h, ball(0.02, 0.026, 0.022, 8, 6), skin, at(0.1, -0.012, 0)); // nose
    for (const s of [-1, 1]) {
      add(h, ball(0.016, 0.03, 0.022, 8, 6), skin, at(-0.005, 0.0, s * 0.095)); // ears
      if (eyes) add(h, ball(0.011, 0.014, 0.011, 6, 5), dark, at(0.088, 0.022, s * 0.038));
      if (brows) add(h, rbox(0.02, 0.014, 0.04, 0.005), brows, at(0.094, 0.048, s * 0.04), [s * 0.12, 0, 0]);
    }
    add(u, taper(0.048, 0.056, 0.12, 12), skin, [0.006, 1.6, 0]); // neck
    // The comm bead every duelist wears: the glowing charge light (it brightens as the Rail Gun winds up).
    add(h, ball(0.013, 0.013, 0.013, 8, 6), glow, at(0.0, -0.005, 0.108));
  };
  /** A beard hanging from the jaw: `len` down, `w` wide, following the chest. */
  const beard = (len: number, w: number, depth: number, mat: THREE.Material, jag = 0, round = 0.6) => {
    add(h, patch((uu, vv, o) => {
      const y = hc[1] - 0.03 - len * vv, half = w * (1 - vv) ** round + 0.012;
      const z = lerp(-half, half, uu), across = 1 - (2 * uu - 1) ** 2;
      const x = hc[0] + 0.06 + depth * across + 0.05 * vv + o + jag * shag(uu * 5, vv * 3) * vv;
      return [x - 0.04 * (1 - across), y + jag * 0.6 * Math.abs(shag(uu * 9, 2)) * (vv > 0.95 ? 1 : 0), z];
    }, 10, 8, 0, 0.03), mat);
  };
  /** A mustache: two drooping lobes under the nose. */
  const mustache = (mat: THREE.Material, w = 0.045, droop = 0.02) => {
    for (const s of [-1, 1]) add(h, ball(0.034, 0.014, w / 1.3, 8, 6), mat, at(0.098, -0.04 - droop * 0.4, s * w * 0.6), [s * 0.4, 0, 0]);
  };
  /** A brimmed hat: a brim ring (curled up at the sides by `curl`) and a crown. */
  const hatBrim = (y: number, r0: number, r1: number, curl: number, mat: THREE.Material, droop = 0, tilt = 0) =>
    add(h, patch((uu, vv, o) => {
      const a = lerp(-PI, PI, uu), r = lerp(r0, r1, vv), t = vv;
      const sides = Math.sin(a) ** 2;
      return [hc[0] + r * Math.cos(a) * 1.04 + tilt * 0.3, hc[1] + y + o + curl * sides * t * t - droop * t * t * (1 - sides) + tilt * r * Math.cos(a), hc[2] + r * Math.sin(a)];
    }, 32, 3, 0, 0.012, true), mat);
  const crown = (y0: number, h0: number, rx: number, rz: number, mat: THREE.Material, dent = 0, top = 0.85) =>
    add(h, patch((uu, vv, o) => {
      const a = lerp(-PI, PI, uu), t = vv;
      const shrink = t < 0.8 ? 1 - 0.08 * t : lerp(0.94, top, (t - 0.8) / 0.2);
      const y = hc[1] + y0 + h0 * Math.min(1, t / 0.8) - (t > 0.8 ? dent * Math.max(0, Math.cos(a)) * 0.3 : 0) - (t > 0.8 ? 0 : 0);
      const flat = t > 0.8 ? (t - 0.8) / 0.2 : 0;
      const k = 1 - flat * (1 - 0.0);
      return [hc[0] + (rx + o) * Math.cos(a) * shrink * (t > 0.8 ? k : 1), y - dent * flat * (1 - Math.abs(Math.cos(a))) * 0.5, hc[2] + (rz + o) * Math.sin(a) * shrink * (t > 0.8 ? k : 1)];
    }, 24, 6, 0, 0.012, true, false), mat);

  // ================= arms and legs =================
  const UA = bones.upperArm, FA = bones.foreArm;
  const arms: CyberArm[] = [];
  const armKit = new Kit();
  const UY = [-UA / 2, -0.06, 0.08, UA / 2];
  const FY = [-FA / 2, -0.1, 0.06, FA / 2];
  type ArmDress = (i: number, ua: (rs: number[], y0: number, y1: number, off: number, th: number, mat: THREE.Material, jag?: number) => void,
    fa: (rs: number[], y0: number, y1: number, off: number, th: number, mat: THREE.Material, jag?: number) => void,
    g: { upper: THREE.Group; fore: THREE.Group; elbow: THREE.Group; hand: THREE.Group }) => void;
  const buildArms = (dress: ArmDress) => {
    for (let i = 0; i < 2; i++) {
      const upper = new THREE.Group(); upper.userData.len = UA;
      const fore = new THREE.Group(); fore.userData.len = FA;
      const elbow = new THREE.Group(), hand = new THREE.Group();
      const ua = (rs: number[], y0: number, y1: number, off: number, th: number, mat: THREE.Material, jag = 0) => armKit.add(upper, shaped(UY, rs, y0, y1, off, th, 0, PI * 2, jag), mat);
      const fa = (rs: number[], y0: number, y1: number, off: number, th: number, mat: THREE.Material, jag = 0) => armKit.add(fore, shaped(FY, rs, y0, y1, off, th, 0, PI * 2, jag), mat);
      dress(i, ua, fa, { upper, fore, elbow, hand });
      for (const o of [upper, fore, elbow, hand]) u.add(o);
      arms.push({ upper, fore, elbow, hand });
    }
    armKit.build(() => {});
  };
  const ARM_U = [0.058, 0.064, 0.055, 0.047], ARM_F = [0.048, 0.052, 0.045, 0.04];
  const LEG_T = [0.098, 0.098, 0.086, 0.07, 0.062], LEG_C = [0.064, 0.072, 0.066, 0.054, 0.046, 0.048];
  type LegDress = (leg: Bones['legs'][number], side: number, thigh: (rs: number[], y0: number, y1: number, off: number, th: number, mat: THREE.Material, jag?: number) => void,
    shin: (rs: number[], y0: number, y1: number, off: number, th: number, mat: THREE.Material, jag?: number) => void) => void;
  const buildLegs = (dress: LegDress) => {
    const T = bones.thigh, SH = bones.shin;
    const LY = [0, -0.1, -0.22, -0.34, -T], CY = [0, -0.08, -0.16, -0.28, -0.38, -SH];
    for (const [i, leg] of bones.legs.entries()) {
      const side = i === 0 ? -1 : 1;
      dress(leg, side,
        (rs, y0, y1, off, th, mat, jag = 0) => kit.add(leg.hip, shaped(LY, rs, y0, y1, off, th, 0, PI * 2, jag), mat),
        (rs, y0, y1, off, th, mat, jag = 0) => kit.add(leg.knee, shaped(CY, rs, y0, y1, off, th, 0, PI * 2, jag), mat));
    }
  };
  const T = bones.thigh, SH = bones.shin;
  /** A plain boot: shaft, foot and sole. */
  const boot = (ankle: THREE.Object3D, mat: THREE.Material, sole: THREE.Material, shaftH = 0.12, toe = 0.17) => {
    add(ankle, taper(0.058, 0.062, shaftH, 12), mat, [-0.005, shaftH / 2 - 0.03, 0]);
    add(ankle, rbox(0.22, 0.08, 0.115, 0.03), mat, [0.045, -0.035, 0]);
    add(ankle, plate([[-0.085, -0.086], [toe, -0.086], [toe + 0.02, -0.07], [toe, -0.058], [-0.08, -0.058]], 0.12, 0.006), sole);
  };

  // =========================================================================================
  if (V === 'cowboy') {
    // ---------- Cowboy: a long dark duster with a shoulder cape, a vest, a gun belt, heeled boots.
    const duster = std(0x3a2a20, 0.72);
    const leather = std(0x5a3a24, 0.6);
    const felt = std(0x231b17, 0.85);
    const shirt = std(0xcfc3a8, 0.85);
    const jeans = std(0x2c303a, 0.85);
    const silver = metal(0xc9ccd2, 0.3);
    const brass = metal(0xc79a3c, 0.35);
    add(u, tp(-PI, PI, 0.97, 1.625, 0, 0), shirt);
    add(u, [tp(0.22, PI, 0.97, 1.58, 0.022, 0.014, 0.4), tp(-PI, -0.22, 0.97, 1.58, 0.022, 0.014, 0.4)], duster); // open duster
    add(u, [tp(0.06, 0.24, 1.1, 1.5, 0.012, 0.01), tp(-0.24, -0.06, 1.1, 1.5, 0.012, 0.01)], leather); // vest fronts
    for (const y of [1.18, 1.27, 1.36]) add(u, ball(0.008, 0.008, 0.008, 6, 4), brass, torsoAt(P, 0.07, y, 0.016));
    // The cape: a short shoulder cape over the duster, flaring out, in your color.
    add(u, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), y = lerp(1.6, 1.33, vv); return torsoAt(P, a, y, o + 0.05 + 0.07 * vv); }, 26, 4, 0, 0.012, true), team); // in your color
    add(u, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), y = lerp(1.67, 1.56, vv); return torsoAt(P, a, Math.min(1.62, y), o + 0.03 + 0.03 * (1 - vv)); }, 22, 2, 0, 0.012, true), duster); // turned-up collar
    // The bandana mask in your color, and its knot tails on the back of the neck.
    add(h, patch((uu, vv, o) => {
      const a = lerp(-1.75, 1.75, uu), t = lerp(1.62, 2.55, vv), st = Math.sin(t);
      const point = Math.max(0, 1 - Math.abs(a) / 1.2) * Math.max(0, t - 2.0) * 0.35;
      return [hc[0] + (HR[0] + 0.012 + o) * st * Math.cos(a) + point * 0.5, hc[1] + (HR[1] + 0.012 + o) * Math.cos(t) - point, hc[2] + (HR[2] + 0.012 + o) * st * Math.sin(a)];
    }, 16, 6, 0, 0.01), team);
    add(u, taper(0.072, 0.09, 0.07, 14), team, [0.0, 1.6, 0]); // neckerchief
    add(h, plate([[0, 0], [-0.07, -0.05], [-0.06, -0.11], [-0.01, -0.03]], 0.012, 0.003), team, at(-0.1, -0.06, 0.02), [0, PI / 2, 0]);
    add(h, plate([[0, 0], [-0.05, -0.06], [-0.02, -0.12], [0.01, -0.03]], 0.012, 0.003), team, at(-0.1, -0.06, -0.02), [0, PI / 2, 0]);
    add(h, ball(HR[0], HR[1], HR[2], 18, 14), skin, hc);
    for (const s of [-1, 1]) {
      add(h, ball(0.016, 0.03, 0.022, 8, 6), skin, at(-0.005, 0.0, s * 0.095));
      add(h, rbox(0.012, 0.009, 0.036, 0.003), glow, at(0.094, 0.026, s * 0.038), [s * -0.18, 0, 0]); // eyes: glowing slits under the brim
      add(h, rbox(0.02, 0.012, 0.045, 0.004), felt, at(0.096, 0.044, s * 0.04), [s * -0.2, 0, 0]);
    }
    add(u, taper(0.048, 0.056, 0.12, 12), skin, [0.006, 1.6, 0]);
    // The hat: a wide brim curled up at the sides, a pinched crown, a band in your color with silver conchos.
    hatBrim(0.075, 0.09, 0.235, 0.075, felt, 0.025);
    crown(0.07, 0.115, 0.098, 0.088, felt, 0.03, 0.8);
    add(h, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return [hc[0] + (0.1 + o) * Math.cos(a) * 0.99, hc[1] + lerp(0.078, 0.108, vv), hc[2] + (0.09 + o) * Math.sin(a) * 0.99]; }, 24, 1, 0.004, 0.006, true), team);
    for (const a of [-0.5, 0.5]) add(h, new THREE.CylinderGeometry(0.012, 0.012, 0.005, 10).rotateZ(PI / 2), silver, [hc[0] + 0.108 * Math.cos(a), hc[1] + 0.093, hc[2] + 0.098 * Math.sin(a)], [0, -a, 0]);
    // Gun belt slung low with bullet loops and a big buckle.
    hipBand(0.06, 0.12, 0.158, 0.218, leather, 0.02);
    add(m, rbox(0.02, 0.05, 0.07, 0.008), silver, [0.16, HY + 0.09, 0]);
    for (let k = -5; k <= 5; k++) if (Math.abs(k) > 1) add(m, new THREE.CylinderGeometry(0.006, 0.006, 0.03, 6), brass, [0.16 * Math.cos(k * 0.22), HY + 0.09, 0.22 * Math.sin(k * 0.22)]);
    // The duster's skirts, one per thigh, to mid-shin.
    hipBand(-0.02, 0.06, 0.162, 0.222, duster, 0.014);
    buildLegs((leg, side, thigh, shin) => {
      thigh(LEG_T, -T, 0, 0, 0, jeans);
      thigh(LEG_T, -T + 0.06, -0.05, 0.012, 0.012, leather, 0); // chaps
      add(leg.knee, ball(0.068, 0.068, 0.068, 12, 9), jeans);
      shin(LEG_C, -SH + 0.04, -0.01, 0, 0, jeans);
      skirt(leg.hip, side, 0.0, -0.66, [0.165, 0.225], [0.25, 0.28], duster);
      // Tall boots with a stacked heel (raised arch, pointed toe) and spurs.
      const a = leg.ankle;
      shin([0.07, 0.074, 0.072, 0.066, 0.062, 0.064], -SH + 0.02, -SH + 0.24, 0.006, 0.012, leather);
      // One side profile for the whole boot: a tall stacked heel, the arch lifted off the floor, a pointed toe.
      add(a, plate([[-0.072, 0.05], [-0.074, -0.022], [-0.06, -0.032], [0.0, -0.032], [0.05, -0.06], [0.17, -0.07], [0.222, -0.064], [0.2, -0.04], [0.12, -0.012], [0.05, 0.03], [0.035, 0.06]], 0.104, 0.014), leather);
      add(a, plate([[0.05, -0.062], [0.17, -0.068], [0.224, -0.064], [0.218, -0.08], [0.17, -0.086], [0.06, -0.08]], 0.098, 0.004), felt); // sole
      add(a, plate([[-0.072, -0.026], [-0.004, -0.026], [0.006, -0.088], [-0.058, -0.088]], 0.084, 0.005), felt); // the stacked heel
      add(a, new THREE.TorusGeometry(0.075, 0.006, 4, 16, PI).rotateX(PI / 2).rotateY(PI / 2), silver, [-0.0, -0.035, 0]); // spur strap
      add(a, new THREE.CylinderGeometry(0.004, 0.004, 0.05, 6).rotateZ(PI / 2), silver, [-0.09, -0.035, 0]);
      add(a, plate(star(0.022), 0.006, 0), silver, [-0.115, -0.035, 0], [0, 0, 0]); // the rowel
    });
    buildArms((_i, ua, fa, g) => {
      ua(ARM_U, -UA / 2, UA / 2, 0.016, 0, duster);
      fa(ARM_F, -FA / 2, FA / 2, 0.016, 0, duster);
      fa([0.06, 0.064, 0.064, 0.07], 0.1, FA / 2 + 0.01, 0.024, 0.012, leather); // turned-back cuff
      armKit.add(g.elbow, ball(0.06, 0.06, 0.06, 10, 8), duster);
      armKit.add(g.hand, ball(0.048, 0.044, 0.05, 10, 8), leather);
      armKit.add(g.hand, taper(0.05, 0.062, 0.05, 10), leather, [0, 0.03, 0]); // gauntlet glove
    });
  } else if (V === 'ape') {
    // ---------- A silverback gorilla: shaggy black fur, a silver saddle, a leathery face, a bandolier and a headband.
    const fur = std(0x3b3532, 0.95, 0, { flatShading: true });
    const silverFur = std(0x9a9590, 0.95, 0, { flatShading: true });
    const hide = std(0x5e5450, 0.6);
    const brass = metal(0xc8a24a, 0.35);
    add(u, tp(-PI, PI, 0.97, 1.63, 0, 0, 0, 0.012), fur);
    add(u, tp(PI - 1.1, PI + 1.1, 1.06, 1.46, 0.018, 0.012, 0, 0.012), silverFur); // the silver saddle on the back
    add(u, [tp(0.18, 0.95, 1.36, 1.52, 0.005, 0.012), tp(-0.95, -0.18, 1.36, 1.52, 0.005, 0.012)], hide); // bare chest pads
    // The bandolier, left shoulder to right hip, in your color, with brass rounds.
    const band = (front: boolean) => add(u, patch((uu, vv, o) => {
      const a = front ? lerp(-1.25, 1.35, vv) : PI + lerp(1.25, -1.35, vv), y = lerp(1.55, 1.08, vv) + (uu - 0.5) * 0.075;
      return torsoAt(P, a, y, o + 0.022);
    }, 2, 14, 0, 0.014), team);
    band(true); band(false);
    for (let k = 1; k < 9; k++) { const v = k / 9, a = lerp(-1.25, 1.35, v), y = lerp(1.55, 1.08, v); add(u, taper(0.009, 0.009, 0.05, 6), brass, torsoAt(P, a, y, 0.04), [0, 0, 0.6]); }
    add(u, tp(-PI, PI, 1.6, 1.66, 0.01, 0, 0, 0.01), fur); // the neck is all shoulders
    // Head: low and forward, a big brow ridge, a muzzle, small deep-set eyes, a crest on top.
    add(h, ball(HR[0], HR[1], HR[2], 18, 14), fur, hc);
    add(h, ball(0.07, 0.075, 0.07, 10, 8), fur, at(-0.02, 0.1, 0)); // the sagittal crest
    add(h, ball(0.075, 0.062, 0.1, 14, 10), hide, at(0.075, 0.01, 0)); // face
    add(h, ball(0.07, 0.055, 0.085, 14, 10), hide, at(0.095, -0.05, 0)); // muzzle
    add(h, rbox(0.045, 0.03, 0.17, 0.014), hide, at(0.105, 0.04, 0)); // brow ridge
    for (const s of [-1, 1]) {
      add(h, ball(0.011, 0.012, 0.011, 6, 5), dark, at(0.122, 0.018, s * 0.036));
      add(h, ball(0.012, 0.009, 0.012, 6, 5), dark, at(0.158, -0.035, s * 0.02)); // nostrils
      add(h, ball(0.02, 0.026, 0.012, 8, 6), hide, at(0.0, 0.0, s * 0.122)); // ears
    }
    add(h, ball(0.013, 0.013, 0.013, 8, 6), glow, at(0.0, -0.01, 0.13));
    // A banana clamped crosswise in the teeth: curved up at both ends like a grin, with brown tips.
    const banana = std(0xf2cf3a, 0.55);
    const stem = std(0x5a4024, 0.8);
    const bz = (t: number): V3 => at(0.158 - 0.035 * t * t, -0.082 + 0.045 * t * t, 0.15 * t);
    add(h, patch((uu, vv, o) => {
      const t = lerp(-1, 1, vv), a = lerp(0, 2 * PI, uu), r = 0.028 * Math.pow(Math.max(0, 1 - t * t), 0.45) + o, c = bz(t);
      return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a) * 0.9, c[2]];
    }, 10, 12, 0, 0, true), banana);
    for (const t of [-1, 1]) add(h, taper(0.006, 0.005, 0.03, 5), stem, bz(t * 1.02), [t * 0.5, 0, 0]);
    // Headband in your color with its tails.
    add(h, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return [hc[0] + (HR[0] + 0.012 + o) * Math.cos(a), hc[1] + lerp(0.045, 0.085, vv), hc[2] + (HR[2] + 0.012 + o) * Math.sin(a)]; }, 22, 1, 0, 0.008, true), team);
    for (const s of [-1, 1]) add(h, plate([[0, 0.02], [-0.1, 0.0], [-0.11, -0.03], [0, 0]], 0.01, 0.002), team, at(-0.12, 0.06, s * 0.02), [0, PI / 2, s * 0.35]);
    hipBand(0.0, 0.1, 0.17, 0.215, fur, 0.02);
    buildLegs((leg, _side, thigh, shin) => {
      thigh([0.112, 0.112, 0.1, 0.082, 0.074], -T, 0.02, 0, 0, fur, 0.01);
      add(leg.knee, ball(0.08, 0.08, 0.08, 12, 9), fur);
      shin([0.08, 0.084, 0.078, 0.066, 0.06, 0.06], -SH + 0.04, -0.01, 0, 0, fur, 0.01);
      // Big dark feet with a splayed big toe.
      add(leg.ankle, rbox(0.25, 0.07, 0.14, 0.035), hide, [0.05, -0.05, 0]);
      add(leg.ankle, ball(0.035, 0.025, 0.03, 8, 6), hide, [0.15, -0.065, -0.06]);
      add(leg.ankle, ball(0.07, 0.06, 0.07, 10, 8), fur, [-0.01, 0.0, 0]);
    });
    buildArms((_i, ua, fa, g) => {
      ua([0.085, 0.095, 0.088, 0.078], -UA / 2, UA / 2, 0, 0, fur, 0.012);
      fa([0.075, 0.088, 0.09, 0.08], -FA / 2, FA / 2, 0, 0, fur, 0.012); // forearms thicker toward the wrist
      armKit.add(g.elbow, ball(0.085, 0.085, 0.085, 10, 8), fur);
      armKit.add(g.hand, ball(0.068, 0.058, 0.07, 10, 8), hide);
      fa([0.084, 0.084, 0.094, 0.094], FA / 2 - 0.11, FA / 2 - 0.01, 0.006, 0.012, team); // wrist wraps in your color
      armKit.add(g.hand, ball(0.07, 0.04, 0.072, 10, 6), fur, [-0.02, 0.035, 0]);
    });
    add(u, ball(0.11, 0.1, 0.11, 12, 9), fur, [-0.005, S + 0.05, 0.25]);
    add(u, ball(0.11, 0.1, 0.11, 12, 9), fur, [-0.005, S + 0.05, -0.25]);
  } else if (V === 'hobo') {
    // ---------- A down-and-out junkie: a ripped tank top in your color over bare, grubby arms, messy hair and stubble,
    // a cigarette with a glowing ember, rolled-up jeans, one flip-flop and one bare foot.
    const tank = team;
    const hair = std(0x3a2c22, 0.95, 0, { flatShading: true });
    const stubble = std(0x8f6c58, 0.95);
    const jeans = std(0x4b6587, 0.9);
    const jeansDk = std(0x3a5070, 0.9);
    const grime = std(0x9a7560, 0.85); // dirt smudges
    const flop = std(0x2a2c30, 0.8);
    const paper = std(0xeeeae0, 0.8);
    const ember = std(0xff7a2a, 0.4, 0, { emissive: new THREE.Color(0xff5010), emissiveIntensity: 1.8 });
    ember.userData.noShadow = true;
    add(u, tp(-PI, PI, 0.97, 1.625, 0, 0), skin); // bare skin under the tank top
    // The tank top: a ragged hem, deep arm holes, thin straps, a couple of tears showing skin.
    add(u, tp(-PI, PI, 0.97, 1.4, 0.006, 0.006, 0, 0.006), tank);
    add(u, tp(-0.55, 0.55, 1.39, 1.53, 0.006, 0.006), tank); // scoop neck front
    add(u, tp(PI - 0.6, PI + 0.6, 1.39, 1.58, 0.006, 0.006), tank);
    for (const s2 of [-1, 1]) add(u, patch((uu, vv, o) => torsoAt(P, s2 * lerp(0.45, 0.6, uu) + s2 * vv * 1.9, lerp(1.53, 1.62, Math.sin(vv * PI)) , o + 0.008), 2, 8, 0, 0.004), tank); // straps over the shoulders
    // Holes all over it: skin showing through, each with a frayed dark edge so it reads at game zoom.
    const fray = std(0, 0.9);
    recolors.push((hex) => fray.color.copy(clothTint(hex)).multiplyScalar(0.35));
    recolors[recolors.length - 1](color);
    const hole = (w: number, k: number): P2[] => Array.from({ length: 9 }, (_, i) => {
      const t = (i / 9) * PI * 2, r = w * (0.75 + 0.35 * Math.abs(Math.sin(i * 2.3 + k)));
      return [Math.cos(t) * r * 1.15, Math.sin(t) * r * 0.85];
    });
    for (const [k, [a2, y2, w]] of ([[0.3, 1.22, 0.05], [-0.55, 1.08, 0.042], [0.75, 1.02, 0.03], [-0.2, 1.33, 0.034], [-1.35, 1.24, 0.045],
      [1.4, 1.14, 0.04], [2.55, 1.27, 0.052], [-2.6, 1.1, 0.044], [PI, 1.36, 0.032]] as V3[]).entries()) {
      const o = onTorso(a2, y2, 0.0125), i = onTorso(a2, y2, 0.0145);
      add(u, plate(hole(w * 1.28, k), 0.003, 0), fray, o.p, o.r(k));
      add(u, plate(hole(w, k), 0.003, 0), skin, i.p, i.r(k));
    }
    for (const [a2, y2] of [[0.9, 1.33], [-1.2, 1.05]] as [number, number][]) { const o = onTorso(a2, y2, 0.016); add(u, plate(star(0.03).map(([x, y]) => [x * 1.2, y * 0.7]), 0.003, 0), grime, o.p, o.r(1)); } // stains
    // Head: messy hair, stubble, bags under the eyes, a cigarette hanging from the lip.
    humanHead(true, hair);
    add(h, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), t = lerp(0, 1.75, vv), st = Math.sin(t); const jag = 0.014 * shag(a * 2.3, t * 3) + 0.01 * Math.max(0, Math.sin(a * 9 + t * 5)); return [hc[0] - 0.01 + (HR[0] + 0.012 + o + jag) * st * Math.cos(a) * (Math.cos(a) > 0.2 && t > 1.0 ? 0.9 : 1), hc[1] + 0.01 + (HR[1] + 0.012 + o + jag) * Math.cos(t), hc[2] + (HR[2] + 0.014 + o + jag) * st * Math.sin(a)]; }, 22, 10, 0, 0.012, true, true), hair);
    add(h, patch((uu, vv, o) => { const a = lerp(-1.5, 1.5, uu), t = lerp(2.05, 2.7, vv), st = Math.sin(t); return [hc[0] + (HR[0] + 0.003 + o) * st * Math.cos(a), hc[1] + (HR[1] + 0.004 + o) * Math.cos(t), hc[2] + (HR[2] + 0.004 + o) * st * Math.sin(a)]; }, 14, 4, 0, 0.004), stubble);
    add(h, new THREE.CylinderGeometry(0.0055, 0.0055, 0.07, 6).rotateZ(PI / 2 + 0.35), paper, at(0.13, -0.058, 0.02), [0, -0.3, 0]);
    add(h, new THREE.CylinderGeometry(0.006, 0.006, 0.012, 6).rotateZ(PI / 2 + 0.35), ember, at(0.165, -0.071, 0.031), [0, -0.3, 0]);
    // Jeans, rolled up to mid-shin.
    hipBand(0.0, 0.11, 0.16, 0.215, jeans, 0.014);
    buildLegs((leg, side, thigh, shin) => {
      thigh([0.104, 0.104, 0.092, 0.078, 0.072], -T, 0.02, 0, 0, jeans);
      add(leg.knee, ball(0.07, 0.07, 0.07, 12, 9), jeans);
      add(leg.knee, rbox(0.012, 0.05, 0.06, 0.004), skin, [0.07, -0.0, 0]); // a ripped knee
      shin([0.07, 0.074, 0.07, 0.064, 0.06, 0.06], -0.2, -0.01, 0, 0, jeans);
      add(leg.knee, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return [(0.08 + o) * Math.cos(a), lerp(-0.25, -0.19, vv), (0.08 + o) * Math.sin(a)]; }, 14, 1, 0, 0.02, true), jeansDk); // the roll
      shin([0.05, 0.054, 0.05, 0.044, 0.04, 0.042], -SH, -0.18, 0, 0, skin); // bare shins
      const a2 = leg.ankle;
      add(a2, rbox(0.2, 0.06, 0.095, 0.028), skin, [0.04, -0.05, 0]); // bare foot
      for (let k = 0; k < 4; k++) add(a2, ball(0.014, 0.012, 0.012, 6, 4), skin, [0.145, -0.07, (k - 1.5) * 0.022]);
      if (side > 0) {
        // One flip-flop (the other one's long gone): a thin sole and a thong strap.
        add(a2, plate([[-0.08, -0.08], [0.16, -0.08], [0.18, -0.085], [0.16, -0.09], [-0.08, -0.09]], 0.11, 0.003), flop);
        add(a2, new THREE.TorusGeometry(0.045, 0.006, 4, 12, PI).rotateY(PI / 2), flop, [0.07, -0.08, 0]);
      } else {
        add(a2, rbox(0.06, 0.006, 0.05, 0.002), grime, [0.02, -0.081, 0]); // the dirty sole
      }
    });
    buildArms((_i, ua, fa, g) => {
      ua(ARM_U, -UA / 2, UA / 2, 0, 0, skin);
      fa(ARM_F, -FA / 2, FA / 2, 0, 0, skin);
      armKit.add(g.fore, rbox(0.02, 0.06, 0.03, 0.006), grime, [0.04, 0.02, 0]);
      armKit.add(g.elbow, ball(0.052, 0.052, 0.052, 10, 8), skin);
      armKit.add(g.hand, ball(0.046, 0.042, 0.048, 10, 8), skin);
    });
    add(u, ball(0.07, 0.065, 0.07, 10, 8), skin, [-0.005, S + 0.05, 0.25]);
    add(u, ball(0.07, 0.065, 0.07, 10, 8), skin, [-0.005, S + 0.05, -0.25]);
  } else if (V === 'santa') {
    // ---------- The suit (in your color), white fur trim, a black belt with a gold buckle, the beard, the hat.
    const fur = std(0xf3efe6, 0.97, 0, { flatShading: true });
    const belt = std(0x141414, 0.35, 0.2);
    const gold = metal(0xe0b440, 0.25);
    const bootM = std(0x101012, 0.3, 0.1);
    const gloveM = std(0x111214, 0.6);
    const beardM = std(0xf6f4ef, 0.95, 0, { flatShading: true });
    const cheek = std(0xe58b7a, 0.7);
    add(u, tp(-PI, PI, 0.97, 1.625, 0.004, 0), team);
    add(u, tp(-0.07, 0.07, 1.0, 1.58, 0.012, 0.014, 0, 0.006), fur); // the fur placket down the front
    add(u, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return torsoAt(P, a, lerp(1.56, 1.63, vv), o + 0.03 + 0.005 * shag(a * 2, vv)); }, 22, 2, 0, 0.03, true), fur); // collar
    add(u, tp(-PI, PI, 1.0, 1.07, 0.012, 0.016), belt); // the belt rides under the belly
    { const bp = torsoAt(P, 0, 1.035, 0.03); add(u, rbox(0.022, 0.085, 0.1, 0.01), gold, bp, [0, 0, -0.35]); add(u, rbox(0.024, 0.05, 0.06, 0.008), belt, [bp[0] + 0.004, bp[1], 0], [0, 0, -0.35]); }
    hipBand(-0.02, 0.1, 0.19, 0.245, team, 0.014);
    humanHead(true, fur);
    for (const s of [-1, 1]) add(h, ball(0.026, 0.02, 0.02, 8, 6), cheek, at(0.082, -0.012, s * 0.05));
    add(h, ball(0.024, 0.024, 0.024, 8, 6), cheek, at(0.104, -0.008, 0));
    beard(0.21, 0.11, 0.05, beardM, 0.01, 0.45);
    mustache(beardM, 0.06, 0.03);
    add(h, patch((uu, vv, o) => { const a = lerp(-2.2, 2.2, uu), t = lerp(0.95, 1.7, vv), st = Math.sin(t); return [hc[0] + (HR[0] + 0.006 + o) * st * Math.cos(a), hc[1] + (HR[1] + 0.006 + o) * Math.cos(t) - 0.0, hc[2] + (HR[2] + 0.01 + o) * st * Math.sin(a)]; }, 12, 4, 0, 0.012), beardM); // side whiskers
    // The hat: a soft cone flopping back and to the side, a fur band, a pom-pom.
    const hatPath = (t: number): V3 => [hc[0] - 0.02 - 0.16 * t * t, hc[1] + 0.07 + 0.2 * Math.sin(t * 1.8) * (1 - 0.6 * t), hc[2] - 0.12 * t * t];
    add(h, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), t = vv, q = hatPath(t), r = (0.112 + o) * (1 - t) ** 0.9 + 0.012; return [q[0] + r * Math.cos(a), q[1], q[2] + r * Math.sin(a) * 0.95]; }, 18, 10, 0, 0.012, true), team);
    add(h, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return [hc[0] - 0.02 + (0.124 + o + 0.006 * shag(a * 2, vv)) * Math.cos(a), hc[1] + lerp(0.035, 0.1, vv), hc[2] + (0.114 + o) * Math.sin(a)]; }, 22, 2, 0, 0.03, true), fur);
    add(h, ball(0.045, 0.045, 0.045, 10, 8), fur, hatPath(1));
    buildLegs((leg, side, thigh, shin) => {
      thigh([0.122, 0.118, 0.104, 0.086, 0.076], -T, 0.02, 0, 0, team);
      add(leg.knee, ball(0.074, 0.074, 0.074, 12, 9), team);
      shin(LEG_C, -SH + 0.1, -0.01, 0.006, 0, team);
      skirt(leg.hip, side, 0.02, -0.17, [0.19, 0.245], [0.235, 0.27], team);
      skirt(leg.hip, side, -0.15, -0.22, [0.24, 0.274], [0.248, 0.28], fur, 0.03, 0.004); // the coat's fur hem
      // Shiny black boots with a fur cuff.
      shin([0.074, 0.074, 0.074, 0.07, 0.066, 0.068], -SH + 0.02, -SH + 0.18, 0.004, 0.01, bootM);
      add(leg.knee, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return [(0.084 + o) * Math.cos(a), -SH + lerp(0.15, 0.21, vv), (0.084 + o) * Math.sin(a)]; }, 16, 1, 0, 0.02, true), fur);
      boot(leg.ankle, bootM, bootM, 0.1, 0.17);
    });
    buildArms((_i, ua, fa, g) => {
      ua([0.064, 0.07, 0.062, 0.054], -UA / 2, UA / 2, 0.006, 0, team);
      fa([0.054, 0.058, 0.052, 0.048], -FA / 2, FA / 2, 0.006, 0, team);
      fa([0.07, 0.07, 0.07, 0.07], FA / 2 - 0.06, FA / 2 + 0.01, 0, 0.03, fur, 0.004); // fur cuff
      armKit.add(g.elbow, ball(0.064, 0.064, 0.064, 10, 8), team);
      armKit.add(g.hand, ball(0.05, 0.045, 0.052, 10, 8), gloveM);
    });
    add(u, ball(0.085, 0.08, 0.085, 10, 8), team, [-0.005, S + 0.05, 0.25]);
    add(u, ball(0.085, 0.08, 0.085, 10, 8), team, [-0.005, S + 0.05, -0.25]);
  } else if (V === 'wizard') {
    // ---------- A floor-length robe and a tall bent hat in your color, both covered in gold stars; a long white beard.
    const gold = std(0xffd24a, 0.4, 0.3, { emissive: new THREE.Color(0xffb020), emissiveIntensity: 0.35 });
    const beardM = std(0xeeeae2, 0.95, 0, { flatShading: true });
    const cord = std(0xd7b04a, 0.6, 0.2);
    const shoe = std(0x2b2238, 0.7);
    add(u, tp(-PI, PI, 0.97, 1.625, 0.01, 0, 0.3), team);
    add(u, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return torsoAt(P, a, lerp(1.56, 1.64, vv), o + 0.025); }, 20, 2, 0, 0.02, true), team);
    hipBand(0.07, 0.11, 0.17, 0.225, cord, 0.014);
    add(m, cable([[0.17, HY + 0.09, 0.07], [0.19, HY - 0.05, 0.09], [0.2, HY - 0.2, 0.08]], 0.008, 6), cord); // cord tails
    add(m, ball(0.016, 0.022, 0.016, 6, 5), cord, [0.2, HY - 0.21, 0.08]);
    hipBand(-0.02, 0.07, 0.17, 0.225, team, 0.014);
    const starAt = (parent: THREE.Object3D, p: V3, a: number, r: number, spin: number) => add(parent, plate(star(r), 0.006, 0), gold, p, [0, PI / 2 - a, spin]);
    // Stars over the robe (front, sides and back).
    for (const [a, y, r] of [[0.5, 1.47, 0.03], [-0.6, 1.3, 0.024], [0.75, 1.13, 0.022], [-0.15, 1.08, 0.02], [1.7, 1.4, 0.026], [-1.6, 1.2, 0.028], [2.6, 1.45, 0.03], [-2.5, 1.12, 0.026], [PI, 1.32, 0.022]] as V3[]) {
      starAt(u, torsoAt(P, a, y, 0.018, 0.3), a, r, a * 3);
    }
    humanHead(true, beardM);
    beard(0.42, 0.075, 0.035, beardM, 0.01, 0.9);
    mustache(beardM, 0.055, 0.035);
    // The hat: a wide soft brim, a tall cone bending back near the tip, a gem on the band.
    hatBrim(0.06, 0.08, 0.24, 0.0, team, 0.03);
    const hatPath = (t: number): V3 => [hc[0] - 0.01 - 0.17 * t ** 3, hc[1] + 0.06 + 0.4 * t - 0.08 * t ** 4, hc[2]];
    add(h, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), t = vv, q = hatPath(t), r = (0.11 + o) * (1 - t) + 0.004; return [q[0] + r * Math.cos(a), q[1], q[2] + r * Math.sin(a)]; }, 18, 12, 0, 0.012, true), team);
    add(h, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return [hc[0] - 0.01 + (0.106 + o) * Math.cos(a), hc[1] + lerp(0.065, 0.1, vv), hc[2] + (0.106 + o) * Math.sin(a)]; }, 22, 1, 0.006, 0.008, true), cord);
    add(h, ball(0.016, 0.02, 0.012, 8, 6), glow, at(0.1, 0.083, 0));
    for (const [t, a, r] of [[0.25, 0.4, 0.026], [0.5, -0.7, 0.02], [0.4, 2.4, 0.022], [0.68, 0.9, 0.016], [0.15, -2.2, 0.024]] as V3[]) {
      const q = hatPath(t), rr = 0.11 * (1 - t) + 0.006;
      starAt(h, [q[0] + rr * Math.cos(a), q[1], q[2] + rr * Math.sin(a)], a, r, t * 7);
    }
    for (const a of [0.6, -1.2, 2.0]) starAt(h, [hc[0] - 0.01 + 0.19 * Math.cos(a), hc[1] + 0.067, hc[2] + 0.19 * Math.sin(a)], 0, 0.02, a); // on the brim
    buildLegs((leg, side, thigh, shin) => {
      thigh(LEG_T, -T, 0, 0, 0, shoe);
      add(leg.knee, ball(0.066, 0.066, 0.066, 12, 9), shoe);
      shin(LEG_C, -SH + 0.04, -0.01, 0, 0, shoe);
      skirt(leg.hip, side, 0.0, -0.84, [0.17, 0.228], [0.25, 0.27], team);
      // Stars down the skirt.
      for (const [y, a, r] of [[-0.2, 0.6, 0.026], [-0.45, 1.6, 0.03], [-0.68, 0.5, 0.024], [-0.3, 2.6, 0.026], [-0.62, 2.3, 0.022]] as V3[]) {
        const t = -y / 0.84, rx = lerp(0.17, 0.25, t) + 0.014, rz = lerp(0.228, 0.27, t) + 0.014, aa = side * a;
        starAt(leg.hip, [rx * Math.cos(aa), y, rz * Math.sin(aa) - side * 0.11], Math.atan2(rz * Math.sin(aa) / rz, rx * Math.cos(aa) / rx), r, y * 9 + side);
      }
      // Pointed slippers curling up at the toe.
      add(leg.ankle, rbox(0.2, 0.06, 0.1, 0.03), shoe, [0.04, -0.055, 0]);
      add(leg.ankle, taper(0.0, 0.035, 0.09, 8).rotateZ(-PI / 2 - 0.5), shoe, [0.16, -0.045, 0]);
    });
    buildArms((_i, ua, _fa, g) => {
      ua([0.062, 0.068, 0.07, 0.074], -UA / 2, UA / 2, 0.01, 0, team);
      // Bell sleeves: wide open toward the wrist.
      armKit.add(g.fore, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), y = lerp(-FA / 2, FA / 2 + 0.03, vv), r = lerp(0.07, 0.115, vv ** 1.6) + o; return [r * Math.cos(a), y, r * Math.sin(a)]; }, 16, 4, 0, 0.012, true), team);
      armKit.add(g.fore, plate(star(0.022), 0.006, 0), gold, [0, 0.02, 0.095], [0, 0, 0.4]);
      armKit.add(g.elbow, ball(0.07, 0.07, 0.07, 10, 8), team);
      armKit.add(g.hand, ball(0.046, 0.042, 0.048, 10, 8), skin);
    });
    add(u, ball(0.085, 0.08, 0.085, 10, 8), team, [-0.005, S + 0.05, 0.25]);
    add(u, ball(0.085, 0.08, 0.085, 10, 8), team, [-0.005, S + 0.05, -0.25]);
  } else if (V === 'fishbowl') {
    // ---------- A gunmetal work robot: riveted plate body with your color on the chest, shoulders and shins,
    // hydraulic arms and legs with brass pistons and dark joints, coolant hoses up to its head: a glass fishbowl
    // with a goldfish swimming in it (the pilot).
    const tin = metal(0x646b74, 0.38); // gunmetal plate
    const dkTin = metal(0x34383e, 0.45); // joints, frame
    const rubber = std(0x1e2024, 0.7);
    const brass = metal(0xc39a44, 0.3);
    const hose = std(0x2a2d33, 0.55);
    const glass = new THREE.MeshStandardMaterial({ color: 0xcfe8ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false, envMapIntensity: 1.6 });
    glass.userData.noShadow = true;
    envMats.push(glass);
    const water = new THREE.MeshStandardMaterial({ color: 0x3a9ad9, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.35, depthWrite: false });
    water.userData.noShadow = true;
    const fish = std(0xff8a1e, 0.45, 0, { emissive: new THREE.Color(0xff6a00), emissiveIntensity: 0.25 });
    const lamp = std(0xffe08a, 0.4, 0, { emissive: new THREE.Color(0xffc040), emissiveIntensity: 1.2 });
    const paint = std(0, 0.5, 0.35, { emissive: c, emissiveIntensity: 0.03 }); // your color as enamel on steel
    const paintTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x40444a), 0.18).multiplyScalar(0.7);
    paint.color.copy(paintTint(color));
    recolors.push((hex) => { paint.color.copy(paintTint(hex)); paint.emissive.setHex(hex); });
    add(u, tp(-PI, PI, 0.97, 1.6, 0, 0.0), tin);
    add(u, tp(-0.85, 0.85, 1.18, 1.52, 0.014, 0.02), paint); // the chest plate in your color
    add(u, tp(PI - 0.9, PI + 0.9, 1.2, 1.5, 0.014, 0.02), paint); // and the back plate
    add(u, tp(-0.38, 0.38, 1.24, 1.36, 0.036, 0.008), dkTin); // vent grille
    for (const y of [1.265, 1.29, 1.315, 1.34]) add(u, tp(-0.34, 0.34, y, y + 0.008, 0.046, 0.004), rubber);
    for (const [k, z] of [-0.05, 0, 0.05].entries()) add(u, new THREE.CylinderGeometry(0.013, 0.013, 0.012, 10).rotateZ(PI / 2), k === 1 ? glow : lamp, [torsoAt(P, 0, 1.44, 0.036)[0], 1.44, z]);
    for (const a of [-0.8, -0.5, 0.5, 0.8]) for (const y of [1.2, 1.5]) add(u, ball(0.009, 0.009, 0.009, 6, 4), brass, torsoAt(P, a, y, 0.034)); // rivets
    for (const y of [1.02, 1.06, 1.1, 1.14]) add(u, tp(-PI, PI, y, y + 0.022, 0.006, 0.008), dkTin); // ribbed waist
    add(u, tp(-PI, PI, 1.57, 1.63, 0.02, 0.02), dkTin); // neck collar
    // Coolant hoses from the back up into the bowl's seat.
    for (const s of [-1, 1]) add(u, cable([[-0.16, 1.4, s * 0.1], [-0.2, 1.58, s * 0.11], [-0.1, 1.7, s * 0.08], [-0.02, 1.68, s * 0.07]], 0.016, 8), hose);
    hipBand(-0.02, 0.12, 0.16, 0.215, tin, 0.02);
    hipBand(0.08, 0.1, 0.165, 0.222, brass, 0.01);
    for (const s of [-1, 1]) {
      add(u, rbox(0.19, 0.13, 0.14, 0.03), paint, [-0.005, S + 0.07, s * 0.275]); // shoulder blocks
      add(u, rbox(0.2, 0.025, 0.15, 0.01), dkTin, [-0.005, S + 0.005, s * 0.275]);
      add(u, new THREE.CylinderGeometry(0.03, 0.03, 0.04, 12).rotateX(PI / 2), brass, [-0.005, S + 0.07, s * 0.355]);
    }
    // The bowl: glass, water up to the brim's line, a goldfish, a pebble floor, a rim.
    const bc = at(0.0, 0.015, 0);
    add(h, ball(0.16, 0.155, 0.16, 22, 16), glass, bc);
    add(h, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), t = lerp(1.25, PI, vv), st = Math.sin(t); return [bc[0] + (0.15 + o) * st * Math.cos(a), bc[1] + (0.145 + o) * Math.cos(t), bc[2] + (0.15 + o) * st * Math.sin(a)]; }, 20, 8, 0, 0, true), water);
    add(h, patch((uu, vv) => { const a = lerp(-PI, PI, uu), r = 0.143 * vv; return [bc[0] + r * Math.cos(a), bc[1] + 0.145 * Math.cos(1.25), bc[2] + r * Math.sin(a)]; }, 20, 2, 0, 0, true), water); // the surface
    add(h, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return [bc[0] + (0.12 + o) * Math.cos(a), bc[1] + 0.13 + lerp(0, 0.025, vv), bc[2] + (0.12 + o) * Math.sin(a)]; }, 20, 1, 0, 0.01, true), glass); // rim lip
    add(h, ball(0.035, 0.026, 0.016, 10, 8), fish, at(0.04, 0.0, 0.02), [0, -0.4, 0]);
    add(h, plate([[0, 0], [-0.04, 0.025], [-0.035, 0], [-0.04, -0.025]], 0.006, 0), fish, at(0.008, 0.0, 0.034), [0, -0.4, 0]); // tail
    add(h, plate([[-0.012, 0], [0.012, 0], [-0.006, 0.02]], 0.004, 0), fish, at(0.04, 0.024, 0.02), [0, -0.4, 0]); // dorsal fin
    for (const s of [-1, 1]) add(h, ball(0.005, 0.005, 0.005, 6, 4), dark, at(0.068, 0.006, 0.02 + s * 0.012 - 0.014 * 0.4));
    for (let k = 0; k < 7; k++) add(h, ball(0.02, 0.012, 0.02, 6, 4), [std(0x6f8f5a, 0.9), std(0xb9a27a, 0.9), dkTin][k % 3], at(0.07 * Math.cos(k * 0.9), -0.11, 0.07 * Math.sin(k * 0.9)));
    add(h, taper(0.11, 0.12, 0.05, 20), dkTin, at(0, -0.135, 0)); // the bowl's seat
    buildLegs((leg, _side, thigh, shin) => {
      thigh([0.07, 0.07, 0.066, 0.062, 0.06], -T + 0.06, -0.04, 0, 0, dkTin);
      thigh([0.09, 0.09, 0.084, 0.076, 0.07], -T + 0.12, -0.06, 0.004, 0.02, tin, 0); // thigh plate
      add(leg.hip, new THREE.CylinderGeometry(0.012, 0.012, 0.3, 8), brass, [-0.085, -0.22, 0]); // hydraulic piston
      add(leg.hip, ball(0.08, 0.06, 0.08, 10, 8), dkTin);
      add(leg.knee, ball(0.072, 0.072, 0.072, 12, 9), dkTin);
      add(leg.knee, new THREE.CylinderGeometry(0.03, 0.03, 0.12, 12).rotateX(PI / 2), brass, [0, 0, 0]); // knee axle
      shin([0.06, 0.068, 0.072, 0.075, 0.078, 0.08], -SH + 0.06, -0.04, 0, 0, tin);
      add(leg.knee, rbox(0.035, 0.22, 0.1, 0.012), paint, [0.07, -0.2, 0]); // shin guard in your color
      add(leg.ankle, rbox(0.27, 0.09, 0.15, 0.025), dkTin, [0.05, -0.04, 0]);
      add(leg.ankle, rbox(0.1, 0.06, 0.152, 0.015), tin, [0.14, -0.04, 0]);
      add(leg.ankle, ball(0.06, 0.05, 0.06, 10, 8), brass, [0, 0.02, 0]);
    });
    buildArms((_i, ua, fa, g) => {
      // Hydraulic arms: a steel frame, a plate on each segment, a brass piston along it, claw hands.
      ua([0.045, 0.045, 0.045, 0.045], -UA / 2, UA / 2, 0, 0, dkTin);
      ua([0.064, 0.066, 0.06, 0.056], -UA / 2 + 0.05, UA / 2 - 0.05, 0.002, 0.016, tin);
      fa([0.04, 0.04, 0.04, 0.04], -FA / 2, FA / 2, 0, 0, dkTin);
      fa([0.054, 0.058, 0.062, 0.064], -FA / 2 + 0.05, FA / 2 - 0.03, 0.002, 0.016, paint);
      armKit.add(g.upper, new THREE.CylinderGeometry(0.01, 0.01, UA * 0.8, 6), brass, [-0.07, 0, 0]);
      armKit.add(g.fore, new THREE.CylinderGeometry(0.01, 0.01, FA * 0.7, 6), brass, [0.0, 0, -0.07]);
      armKit.add(g.elbow, ball(0.058, 0.058, 0.058, 10, 8), dkTin);
      armKit.add(g.hand, ball(0.045, 0.04, 0.048, 10, 8), dkTin);
      for (const z of [-0.025, 0.025]) armKit.add(g.hand, rbox(0.07, 0.018, 0.016, 0.005), tin, [0.035, -0.02, z]); // claw fingers
    });
  } else if (V === 'dino') {
    // ---------- A dinosaur: scaly hide in your color with a cream belly, a long toothy snout, spikes down the back,
    // a heavy tail, clawed hands and big three-toed feet.
    const hide = std(0, 0.7, 0, { flatShading: true, emissive: c, emissiveIntensity: 0.03 });
    const hideTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x2a3a20), 0.3).multiplyScalar(0.8);
    hide.color.copy(hideTint(color));
    recolors.push((hex) => { hide.color.copy(hideTint(hex)); hide.emissive.setHex(hex); });
    const belly = std(0xd9cf9a, 0.8, 0, { flatShading: true });
    const spike = std(0x3a3226, 0.6);
    const tooth = std(0xf2ecd8, 0.5);
    const eye = std(0xffcf3a, 0.3, 0, { emissive: new THREE.Color(0xffa000), emissiveIntensity: 0.4 });
    const mouth = std(0x5a1a1a, 0.7);
    add(u, tp(-PI, PI, 0.97, 1.63, 0, 0, 0, 0.006), hide);
    add(u, tp(-0.75, 0.75, 0.98, 1.5, 0.008, 0.006, 0, 0.005), belly);
    for (const y of [1.04, 1.12, 1.2, 1.28, 1.36, 1.44]) add(u, tp(-0.7, 0.7, y, y + 0.01, 0.016, 0.004), spike); // belly scales
    for (let k = 0; k < 6; k++) { // back spikes, down the spine
      const y = 1.62 - k * 0.11, h0 = 0.075 - k * 0.006;
      const p = torsoAt(P, PI, y, 0.0);
      add(u, plate([[0.035, 0], [0, h0], [-0.035, 0]], 0.022, 0.004), spike, [p[0] + 0.01, y, 0], [0, PI / 2, PI / 2 + 0.25]);
    }
    // Head: a long snout on a thick neck, a lower jaw with teeth, brow ridges, side eyes, nostrils.
    add(u, taper(0.075, 0.095, 0.14, 12), hide, [0.01, 1.6, 0]);
    add(h, ball(0.11, 0.105, 0.1, 16, 12), hide, at(-0.015, 0.0, 0));
    add(h, rbox(0.2, 0.085, 0.15, 0.04), hide, at(0.12, 0.0, 0)); // upper snout
    add(h, rbox(0.17, 0.04, 0.12, 0.018), hide, at(0.11, -0.065, 0), [0, 0, -0.12]); // jaw
    add(h, rbox(0.15, 0.012, 0.115, 0.004), mouth, at(0.12, -0.045, 0), [0, 0, -0.06]);
    for (const sd of [-1, 1]) {
      for (let k = 0; k < 5; k++) add(h, taper(0, 0.008, 0.024, 4), tooth, at(0.05 + k * 0.04, -0.05, sd * 0.066), [PI, 0, 0]); // upper teeth
      add(h, ball(0.022, 0.02, 0.012, 8, 6), eye, at(0.06, 0.05, sd * 0.07));
      add(h, ball(0.008, 0.016, 0.006, 6, 4), dark, at(0.068, 0.05, sd * 0.081));
      add(h, rbox(0.06, 0.02, 0.03, 0.008), hide, at(0.06, 0.075, sd * 0.06), [sd * 0.2, 0, 0]); // brow ridge
      add(h, ball(0.008, 0.008, 0.008, 6, 4), dark, at(0.215, 0.03, sd * 0.03)); // nostril
    }
    for (let k = 0; k < 3; k++) add(h, plate([[0.025, 0], [0, 0.045 - k * 0.01], [-0.025, 0]], 0.016, 0.003), spike, at(-0.02 - k * 0.06, 0.1 - k * 0.025, 0), [0, PI / 2, 0.3 + k * 0.4]);
    add(h, ball(0.013, 0.013, 0.013, 8, 6), glow, at(-0.02, -0.02, 0.1));
    // The tail: thick at the hips, tapering back and down, with spikes along the top.
    const tailPath = (t: number): V3 => [-0.12 - 0.62 * t, HY + 0.08 - 0.38 * t * t - 0.12 * t, 0];
    add(m, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), q = tailPath(vv), r = (0.13 + o) * (1 - vv) ** 0.85 + 0.012; return [q[0] - r * 0.25 * Math.sin(a), q[1] + r * Math.cos(a), q[2] + r * Math.sin(a)]; }, 14, 10, 0, 0, true), hide);
    for (let k = 1; k < 6; k++) { const t = k / 6.5, q = tailPath(t), r = 0.13 * (1 - t) ** 0.85; add(m, plate([[0.03, 0], [0, 0.05 * (1 - t) + 0.015], [-0.03, 0]], 0.018, 0.003), spike, [q[0], q[1] + r - 0.005, 0], [0, 0, -0.5 * t]); }
    hipBand(-0.02, 0.12, 0.16, 0.215, hide, 0.02);
    buildLegs((leg, _side, thigh, shin) => {
      thigh([0.12, 0.118, 0.1, 0.082, 0.07], -T, 0.03, 0, 0, hide, 0.004);
      add(leg.knee, ball(0.075, 0.075, 0.075, 12, 9), hide);
      shin([0.072, 0.074, 0.066, 0.058, 0.054, 0.056], -SH + 0.04, -0.01, 0, 0, hide, 0.004);
      // Three-toed foot with claws.
      add(leg.ankle, rbox(0.14, 0.07, 0.12, 0.03), hide, [0.02, -0.045, 0]);
      for (const z of [-0.04, 0, 0.04]) {
        add(leg.ankle, rbox(0.09, 0.045, 0.034, 0.014), hide, [0.12, -0.062, z], [0, z * 4, 0]);
        add(leg.ankle, taper(0, 0.012, 0.04, 4).rotateZ(-PI / 2 - 0.4), spike, [0.18, -0.068, z * 1.2]);
      }
    });
    buildArms((_i, ua, fa, g) => {
      ua([0.058, 0.062, 0.054, 0.046], -UA / 2, UA / 2, 0, 0, hide, 0.003);
      fa([0.046, 0.05, 0.044, 0.04], -FA / 2, FA / 2, 0, 0, hide, 0.003);
      armKit.add(g.elbow, ball(0.052, 0.052, 0.052, 10, 8), hide);
      armKit.add(g.hand, ball(0.045, 0.04, 0.046, 10, 8), hide);
      for (const z of [-0.022, 0, 0.022]) armKit.add(g.hand, taper(0, 0.009, 0.035, 4).rotateZ(-PI / 2 - 0.6), spike, [0.04, -0.02, z]);
    });
    add(u, ball(0.08, 0.075, 0.08, 10, 8), hide, [-0.005, S + 0.05, 0.25]);
    add(u, ball(0.08, 0.075, 0.08, 10, 8), hide, [-0.005, S + 0.05, -0.25]);
  } else if (V === 'alien') {
    // ---------- The classic grey: a huge bulbous head, big black almond eyes, a tiny mouth, a thin neck,
    // long three-fingered hands, a skinny body in a flight suit in your color with a silver belt and collar.
    const grey = std(0xa9b5ae, 0.55);
    const eyeM = std(0x050607, 0.05, 0.3, { envMapIntensity: 2 });
    envMats.push(eyeM);
    const silver = metal(0xc7ccd3, 0.25);
    add(u, tp(-PI, PI, 0.97, 1.6, -0.012, 0), team); // a slim flight suit
    add(u, tp(-PI, PI, 1.56, 1.62, 0.0, 0.016), silver); // collar ring
    add(u, tp(-0.06, 0.06, 1.05, 1.55, 0.004, 0.006), silver); // front seam
    { const o = onTorso(-0.55, 1.42, 0.006); add(u, plate([[0, 0.03], [0.026, -0.016], [-0.026, -0.016]], 0.006, 0.002), glow, o.p, o.r(0)); } // chest emblem
    add(u, taper(0.03, 0.036, 0.16, 10), grey, [0.012, 1.63, 0]); // thin neck
    hipBand(0.05, 0.11, 0.15, 0.2, silver, 0.016);
    hipBand(-0.02, 0.06, 0.148, 0.2, team, 0.012);
    // The head: wide and tall at the crown, narrowing to a small chin; eyes wrap around the sides.
    const hc2: V3 = at(0.0, 0.05, 0);
    const headAt = (a: number, t: number, o: number): V3 => {
      const st = Math.sin(t), ct = Math.cos(t);
      const low = Math.max(0, -ct); // lower half narrows into the chin
      const sx = 0.13 * (1 - 0.35 * low), sz = 0.13 * (1 - 0.55 * low * low), sy = ct > 0 ? 0.15 : 0.16;
      return [hc2[0] + (sx + o) * st * Math.cos(a) + 0.02 * low * Math.max(0, Math.cos(a)), hc2[1] + (sy + o) * ct, hc2[2] + (sz + o) * st * Math.sin(a)];
    };
    add(h, patch((uu, vv, o) => headAt(lerp(-PI, PI, uu), lerp(0, PI, vv), o), 22, 16, 0, 0, true, true), grey);
    // Big black almond eyes wrapping round the front, slanted up toward the sides.
    for (const sd of [-1, 1]) {
      add(h, patch((uu, vv, o) => {
        const f = uu, a = sd * lerp(0.12, 1.05, f), mid = lerp(1.66, 1.48, f), half = 0.27 * Math.sin(PI * Math.min(1, f * 1.05)) ** 0.7 + 0.01;
        return headAt(a, mid + lerp(-half, half, vv), o);
      }, 12, 6, 0.008, 0.01), eyeM);
      add(h, ball(0.004, 0.004, 0.004, 4, 3), dark, headAt(sd * 0.09, 2.0, 0.002)); // nostrils
    }
    add(h, rbox(0.006, 0.004, 0.024, 0.002), dark, headAt(0, 2.3, 0.002)); // tiny mouth
    add(h, ball(0.012, 0.012, 0.012, 8, 6), glow, [hc2[0] - 0.01, hc2[1] - 0.06, 0.122]);
    buildLegs((leg, _side, thigh, shin) => {
      thigh([0.07, 0.068, 0.06, 0.052, 0.048], -T, 0.02, 0, 0, team);
      add(leg.knee, ball(0.052, 0.052, 0.052, 12, 9), team);
      shin([0.05, 0.052, 0.048, 0.044, 0.04, 0.04], -SH + 0.06, -0.01, 0, 0, team);
      add(leg.ankle, taper(0.045, 0.05, 0.08, 10), silver, [0, 0.0, 0]); // boot cuff
      add(leg.ankle, rbox(0.2, 0.06, 0.09, 0.028), silver, [0.045, -0.055, 0]);
    });
    buildArms((_i, ua, fa, g) => {
      ua([0.044, 0.046, 0.04, 0.036], -UA / 2, UA / 2, 0, 0, team);
      fa([0.034, 0.036, 0.032, 0.03], -FA / 2, FA / 2, 0, 0, grey);
      armKit.add(g.fore, taper(0.042, 0.042, 0.03, 10), silver, [0, -FA / 2 + 0.03, 0]);
      armKit.add(g.elbow, ball(0.042, 0.042, 0.042, 10, 8), team);
      armKit.add(g.hand, ball(0.036, 0.03, 0.04, 10, 8), grey);
      for (const z of [-0.022, 0, 0.022]) { // long fingers with round tips
        armKit.add(g.hand, taper(0.007, 0.008, 0.075, 6).rotateZ(-PI / 2 - 0.3), grey, [0.05, -0.02, z]);
        armKit.add(g.hand, ball(0.011, 0.011, 0.011, 6, 4), grey, [0.085, -0.032, z]);
      }
    });
    add(u, ball(0.062, 0.058, 0.062, 10, 8), team, [-0.005, S + 0.04, 0.23]);
    add(u, ball(0.062, 0.058, 0.062, 10, 8), team, [-0.005, S + 0.04, -0.23]);
  } else if (V === 'ratking') {
    // ---------- The Rat King: a big sewer rat in a royal robe and cape in your color with ermine trim, a gold crown
    // between his ears, a pointed snout with whiskers and buck teeth, and a long bare pink tail.
    const fur = std(0x6f6760, 0.92, 0, { flatShading: true });
    const furDk = std(0x544d48, 0.92, 0, { flatShading: true });
    const pink = std(0xd99aa0, 0.6);
    const ermine = std(0xf1ede4, 0.9);
    const gold = metal(0xd8a93a, 0.28);
    const jewel = std(0xd01a2a, 0.2, 0, { emissive: new THREE.Color(0x900010), emissiveIntensity: 0.5 });
    const tooth = std(0xf2e6b8, 0.4);
    const whisker = std(0x2a2624, 0.6);
    const eyeM = std(0x08090a, 0.08, 0.3);
    const crease = std(0xc4848c, 0.6);
    // The robe in your color, open down the front over his furry belly, with an ermine edge.
    add(u, tp(-PI, PI, 0.97, 1.625, 0, 0), team);
    add(u, tp(-0.32, 0.32, 0.98, 1.5, 0.006, 0.006, 0, 0.006), fur);
    for (const sd of [-1, 1]) {
      add(u, tp(sd > 0 ? 0.3 : -0.42, sd > 0 ? 0.42 : -0.3, 0.97, 1.56, 0.012, 0.01), ermine);
      for (const y of [1.08, 1.24, 1.4]) add(u, ball(0.007, 0.012, 0.007, 5, 4), dark, torsoAt(P, sd * 0.36, y, 0.02));
    }
    // The ermine mantle over the shoulders, spotted.
    add(u, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), y = lerp(1.63, 1.47, vv); return torsoAt(P, a, y, o + 0.03 + 0.035 * vv); }, 26, 4, 0, 0.014, true), ermine);
    for (let k = 0; k < 12; k++) { const a = -PI + (k + 0.5) * PI / 6; add(u, ball(0.008, 0.014, 0.008, 5, 4), dark, torsoAt(P, a, 1.5 + 0.04 * (k % 2), 0.068 - 0.012 * (k % 2))); }
    // The royal cape down the back to mid-thigh, flaring, hemmed in ermine.
    const capeAt = (uu: number, vv: number, o: number): V3 => { const a = lerp(PI - 1.35, PI + 1.35, uu), y = lerp(1.52, 0.62, vv); return torsoAt(P, a, y, o + 0.04 + 0.13 * vv * vv + 0.02 * Math.sin(uu * PI * 5) * vv); };
    add(u, patch(capeAt, 18, 10, 0, 0.012), team);
    add(u, patch((uu, vv, o) => capeAt(uu, lerp(0.93, 1.0, vv), o + 0.004), 18, 1, 0, 0.016), ermine);
    // Head: a furry skull, a long pointed snout with a pink nose, buck teeth, whiskers, beady eyes, big round ears.
    add(u, taper(0.06, 0.075, 0.12, 12), fur, [0.01, 1.6, 0]);
    add(h, ball(0.1, 0.098, 0.092, 16, 12), fur, at(0, 0.005, 0));
    add(h, taper(0.022, 0.075, 0.17, 12).rotateZ(-PI / 2), fur, at(0.12, -0.025, 0));
    add(h, ball(0.065, 0.03, 0.06, 10, 6), furDk, at(0.1, -0.06, 0)); // chin
    add(h, ball(0.022, 0.019, 0.024, 8, 6), pink, at(0.207, -0.022, 0)); // nose
    for (const sd of [-1, 1]) {
      add(h, rbox(0.012, 0.03, 0.013, 0.004), tooth, at(0.18, -0.058, sd * 0.008)); // buck teeth
      add(h, ball(0.014, 0.016, 0.012, 8, 6), eyeM, at(0.085, 0.032, sd * 0.052));
      add(h, ball(0.004, 0.004, 0.004, 4, 3), ermine, at(0.096, 0.038, sd * 0.054)); // eye glint
      // Big round ears: fur outside, pink inside.
      add(h, ball(0.016, 0.062, 0.056, 10, 8), fur, at(-0.015, 0.1, sd * 0.078), [sd * 0.45, 0.35 * sd, 0]);
      add(h, ball(0.008, 0.046, 0.04, 10, 8), pink, at(-0.003, 0.1, sd * 0.082), [sd * 0.45, 0.35 * sd, 0]);
      for (const k of [-1, 0, 1]) add(h, cable([at(0.175, -0.03, sd * 0.03), at(0.19, -0.03 + k * 0.012, sd * 0.09), at(0.2, -0.035 + k * 0.03, sd * 0.15)], 0.0018, 3), whisker);
    }
    add(h, ball(0.013, 0.013, 0.013, 8, 6), glow, at(-0.01, -0.035, 0.092));
    // The crown: a gold band between the ears with five points, a red jewel at the front, a velvet cap in your color.
    const CR = 0.062, cy = 0.085;
    add(h, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return [hc[0] + 0.005 + (CR + o) * Math.cos(a), hc[1] + cy + lerp(0, 0.04, vv), hc[2] + (CR + o) * Math.sin(a)]; }, 20, 1, 0, 0.008, true), gold);
    add(h, ball(CR - 0.004, 0.035, CR - 0.004, 12, 6), team, at(0.005, cy + 0.035, 0));
    for (let k = 0; k < 5; k++) { const a = k * 2 * PI / 5; add(h, taper(0, 0.016, 0.05, 4), gold, [hc[0] + 0.005 + CR * Math.cos(a), hc[1] + cy + 0.06, hc[2] + CR * Math.sin(a)]); add(h, ball(0.008, 0.008, 0.008, 6, 4), gold, [hc[0] + 0.005 + CR * Math.cos(a), hc[1] + cy + 0.087, hc[2] + CR * Math.sin(a)]); }
    add(h, ball(0.012, 0.014, 0.008, 8, 6), jewel, at(0.005 + CR + 0.006, cy + 0.02, 0));
    // The tail: bare and pink, from under the cape back and down to the floor, curling to one side.
    const tailPath = (t: number): V3 => { const drop = Math.min(1, t / 0.7), curl = Math.max(0, t - 0.65) / 0.35; return [-0.16 - 0.75 * Math.min(t, 0.7) - 0.12 * Math.sin(curl * 2.2), Math.max(0.03, HY - 0.12 - (HY - 0.15) * drop ** 1.4), 0.04 * t + 0.18 * (1 - Math.cos(curl * 2.2))]; };
    add(m, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), q = tailPath(vv), r = (0.024 + o) * (1 - vv * 0.8); return [q[0], q[1] + r * Math.cos(a), q[2] + r * Math.sin(a)]; }, 8, 20, 0, 0, true), pink);
    for (let k = 1; k < 10; k++) { const q = tailPath(k / 10); add(m, taper(0.024 * (1 - k * 0.08) + 0.002, 0.024 * (1 - k * 0.08) + 0.002, 0.004, 8).rotateZ(PI / 2), crease, q); } // ring creases
    // The robe's skirt, one half per thigh, to mid-thigh.
    hipBand(-0.02, 0.1, 0.165, 0.225, team, 0.016);
    buildLegs((leg, side, thigh, shin) => {
      thigh(LEG_T, -T, 0.02, 0, 0, fur, 0.006);
      skirt(leg.hip, side, 0.0, -0.32, [0.17, 0.23], [0.205, 0.255], team);
      add(leg.hip, patch((uu, vv, o) => { const a = side * lerp(0.02, PI - 0.02, uu), y = lerp(-0.3, -0.34, vv); return [(0.208 + o) * Math.cos(a), y, (0.258 + o) * Math.sin(a) - side * 0.11]; }, 14, 1, 0.004, 0.014), ermine);
      add(leg.knee, ball(0.066, 0.066, 0.066, 12, 9), fur);
      shin([0.066, 0.07, 0.062, 0.052, 0.045, 0.045], -SH + 0.05, -0.01, 0, 0, fur, 0.005);
      // Long pink rat feet with little toes and claws.
      add(leg.ankle, rbox(0.2, 0.045, 0.085, 0.02), pink, [0.05, -0.06, 0]);
      for (const z of [-0.028, -0.01, 0.01, 0.028]) add(leg.ankle, ball(0.016, 0.012, 0.011, 6, 4), pink, [0.155, -0.068, z]);
    });
    buildArms((_i, ua, fa, g) => {
      ua(ARM_U, -UA / 2, UA / 2, 0.016, 0, team); // robe sleeves
      fa(ARM_F, -FA / 2, FA / 2, 0, 0, fur, 0.004);
      fa([0.062, 0.066, 0.06, 0.056], -FA / 2, -FA / 2 + 0.05, 0.012, 0.016, ermine); // ermine cuffs
      armKit.add(g.elbow, ball(0.062, 0.062, 0.062, 10, 8), team);
      armKit.add(g.hand, ball(0.042, 0.036, 0.044, 10, 8), pink);
      for (const z of [-0.02, 0, 0.02]) armKit.add(g.hand, taper(0, 0.006, 0.025, 4).rotateZ(-PI / 2 - 0.5), tooth, [0.045, -0.02, z]);
    });
    add(u, ball(0.08, 0.075, 0.08, 10, 8), team, [-0.005, S + 0.05, 0.25]);
    add(u, ball(0.08, 0.075, 0.08, 10, 8), team, [-0.005, S + 0.05, -0.25]);
  } else {
    // ---------- Farmer: denim overalls over a shirt in your color, a straw hat, work boots, a stalk of wheat.
    const denim = std(0x3f5f8c, 0.88);
    const darkDenim = std(0x2f4a70, 0.9);
    const brass = metal(0xc8a050, 0.35);
    const straw = std(0xd8b968, 0.9, 0, { flatShading: true });
    const strawDk = std(0xb8964a, 0.9);
    const bootM = std(0x6a4528, 0.75);
    const soleM = std(0x2a1f17, 0.9);
    const stache = std(0x5a3a22, 0.9);
    const check = std(0x000000, 0.9, 0, { transparent: false });
    recolors.push((hex) => check.color.copy(clothTint(hex)).multiplyScalar(0.45)); // the shirt's plaid lines
    recolors[recolors.length - 1](color);
    add(u, tp(-PI, PI, 0.97, 1.625, 0, 0), team);
    for (const y of [1.48, 1.32]) add(u, tp(-PI, PI, y, y + 0.025, 0.004, 0.003), check);
    for (let k = 0; k < 8; k++) add(u, tp(k * PI / 4 - 0.04, k * PI / 4 + 0.04, 1.1, 1.6, 0.004, 0.003), check);
    // The bib and the back panel, the straps over the shoulders, brass buttons.
    add(u, tp(-0.62, 0.62, 0.97, 1.42, 0.014, 0.012), denim);
    add(u, tp(PI - 0.6, PI + 0.6, 0.97, 1.3, 0.014, 0.012), denim);
    add(u, tp(-PI, PI, 0.97, 1.08, 0.016, 0.012), denim);
    add(u, rbox(0.012, 0.09, 0.12, 0.004), darkDenim, [torsoAt(P, 0, 1.3, 0.03)[0], 1.3, 0]); // bib pocket
    for (const s of [-1, 1]) {
      add(u, patch((uu, vv, o) => { const a = s * lerp(0.42 + uu * 0.12, 0.62 + uu * 0.1, 0) + s * 0, y = lerp(1.4, 1.62, vv); const aa = s * (0.4 + uu * 0.12) + s * vv * 0.35; return torsoAt(P, aa, y, o + 0.02 + a * 0); }, 2, 5, 0, 0.012), denim);
      add(u, patch((uu, vv, o) => { const aa = s * (PI - 0.45 - uu * 0.12 - vv * 0.35), y = lerp(1.28, 1.62, vv); return torsoAt(P, aa, y, o + 0.02); }, 2, 6, 0, 0.012), denim);
      add(u, ball(0.014, 0.014, 0.008, 8, 6), brass, torsoAt(P, s * 0.46, 1.4, 0.03), [0, PI / 2 - s * 0.46, 0]);
    }
    hipBand(-0.02, 0.12, 0.162, 0.222, denim, 0.016);
    humanHead(true, stache);
    mustache(stache, 0.05, 0.01);
    add(h, cable([at(0.1, -0.05, 0.03), at(0.16, -0.06, 0.08), at(0.22, -0.04, 0.14)], 0.004, 4), strawDk); // the stalk of wheat
    add(h, ball(0.008, 0.008, 0.02, 6, 4), straw, at(0.225, -0.038, 0.148), [0, -0.7, 0]);
    // The straw hat: a wide brim drooping a little, a low round crown, a band in your color.
    hatBrim(0.058, 0.09, 0.26, 0.01, straw, 0.035);
    crown(0.055, 0.09, 0.108, 0.1, straw, 0.0, 0.7);
    add(h, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return [hc[0] + (0.11 + o) * Math.cos(a), hc[1] + lerp(0.06, 0.088, vv), hc[2] + (0.102 + o) * Math.sin(a)]; }, 24, 1, 0.004, 0.006, true), team);
    buildLegs((leg, _side, thigh, shin) => {
      thigh([0.104, 0.104, 0.092, 0.078, 0.072], -T, 0.02, 0, 0, denim);
      add(leg.knee, ball(0.072, 0.072, 0.072, 12, 9), denim);
      shin([0.07, 0.076, 0.072, 0.068, 0.066, 0.066], -SH + 0.06, -0.01, 0, 0, denim);
      add(leg.knee, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu); return [(0.075 + o) * Math.cos(a), -SH + lerp(0.05, 0.09, vv), (0.075 + o) * Math.sin(a)]; }, 14, 1, 0, 0.014, true), darkDenim); // rolled cuff
      boot(leg.ankle, bootM, soleM, 0.12, 0.17);
    });
    buildArms((_i, ua, fa, g) => {
      ua(ARM_U, -UA / 2, UA / 2, 0.008, 0, team);
      armKit.add(g.upper, taper(0.064, 0.064, 0.012, 12), check, [0, -0.02, 0]);
      fa(ARM_F, -FA / 2, FA / 2, 0, 0, skin); // sleeves rolled up: bare forearms
      fa([0.064, 0.066, 0.06, 0.056], -FA / 2, -FA / 2 + 0.06, 0.006, 0.02, team); // the roll
      armKit.add(g.elbow, ball(0.06, 0.06, 0.06, 10, 8), team);
      armKit.add(g.hand, ball(0.048, 0.044, 0.05, 10, 8), skin);
    });
    add(u, ball(0.08, 0.075, 0.08, 10, 8), team, [-0.005, S + 0.05, 0.25]);
    add(u, ball(0.08, 0.075, 0.08, 10, 8), team, [-0.005, S + 0.05, -0.25]);
  }

  const parts: THREE.Object3D[] = [];
  kit.build((mesh) => parts.push(mesh));
  for (const a of arms) parts.push(a.upper, a.fore, a.elbow, a.hand);
  return {
    parts, arms, glow,
    flash: [{ mat: team, base: 0.03, shimmer: 0.3 }, { mat: glow, base: 1.6, shimmer: 1 }],
    recolor(hex: number) {
      const cc = new THREE.Color(hex);
      team.color.copy(clothTint(hex)); team.emissive.copy(cc);
      glow.color.copy(cc); glow.emissive.copy(cc);
      for (const f of recolors) f(hex);
    },
    setEnvironment(tex) { for (const mat of envMats) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}
