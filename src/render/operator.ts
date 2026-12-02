import * as THREE from 'three';
import { Kit, taper, ball, plate, type V3, type CyberArm } from './cyber';
import { patch, limb, lerp, rbox, type SuitLook } from './suit';
import { curve } from './ninja';

/**
 * Operator snipers (F2 'Body'): a lean, long-limbed marksman's build with the grounded kit of a
 * field soldier, and a full helmet whose visor covers the whole face. Smooth helmet sides (no ear
 * discs). Most of the outfit is in the player's color so players never look alike.
 *   wraith:  player-color compression suit under a slim black plate carrier (belt, pouches, a thigh holster),
 *            rounded helmet with one wraparound visor and a glowing brow line.
 *   marshal: a player-color field jacket with a high collar and pushed-up sleeves, a pale chest plate and one
 *            big pauldron on the left, dark cargo pants; helmet with a brow brim, a jaw guard and cheek plates.
 *   lancer:  the leanest: a glossy one-piece suit in the player's color with black side panels, long black
 *            gauntlets and knee-high boots; a swept-back helmet with a crest and a tall visor.
 * Model space as in character.ts: +X forward, +Y up, +Z the character's right.
 */
export type OperatorVariant = 'wraith' | 'marshal' | 'lancer';

type Bones = {
  model: THREE.Object3D; upper: THREE.Object3D; head: THREE.Object3D; neckY: number;
  legs: { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D }[];
  upperArm: number; foreArm: number; hipY: number; thigh: number; shin: number; shoulderY: number;
};

// Torso: squarer shoulders than the ninja, chest a little deeper, the same narrow waist.
const OY = [0.96, 1.04, 1.12, 1.2, 1.28, 1.36, 1.44, 1.5, 1.55, 1.59, 1.625];
const OR = [0.134, 0.103, 0.105, 0.125, 0.164, 0.204, 0.228, 0.234, 0.21, 0.142, 0.062];
const OF = [0.102, 0.084, 0.088, 0.108, 0.14, 0.166, 0.17, 0.156, 0.122, 0.088, 0.058];
const OB = [0.1, 0.08, 0.084, 0.102, 0.126, 0.14, 0.145, 0.138, 0.114, 0.083, 0.056];
function body(a: number, y: number, off: number, slim: number): V3 {
  const ca = Math.cos(a), sa = Math.sin(a);
  const d = (ca >= 0 ? curve(OY, OF, y) : curve(OY, OB, y)) * slim;
  return [(d + off) * ca, y, (curve(OY, OR, y) * slim + off) * sa];
}
const shaped = (ys: number[], rs: number[], y0: number, y1: number, off: number, th: number, a0 = 0, a1 = Math.PI * 2) =>
  patch((u, v, o) => {
    const a = lerp(a0, a1, u), y = lerp(y0, y1, v), r = curve(ys, rs, y) + o;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  }, Math.max(4, Math.ceil(Math.abs(a1 - a0) * 4)), Math.max(4, Math.ceil(Math.abs(y1 - y0) * 30)), off, th, Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6);

export function buildOperator(variant: OperatorVariant, color: number, bones: Bones): SuitLook {
  const V = variant;
  const PI = Math.PI;
  const DS = THREE.DoubleSide;
  const c = new THREE.Color(color);
  const slim = V === 'lancer' ? 0.95 : 1;

  // Player color: 'paint' is hard armor, 'cloth' is the suit or jacket fabric (matte, a touch darker).
  const paintTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x8a9098), 0.1);
  const clothTint = (hex: number) => new THREE.Color(hex).multiplyScalar(V === 'lancer' ? 0.5 : 0.36);
  const paint = new THREE.MeshStandardMaterial({ color: paintTint(color), roughness: 0.38, metalness: 0.3, emissive: c, emissiveIntensity: 0.04, side: DS, envMapIntensity: 0.75 });
  const cloth = new THREE.MeshStandardMaterial({ color: clothTint(color), roughness: V === 'lancer' ? 0.34 : 0.72, metalness: V === 'lancer' ? 0.25 : 0.05, emissive: c, emissiveIntensity: 0.03, side: DS, envMapIntensity: 0.6 });
  const pale = new THREE.MeshStandardMaterial({ color: 0xd2d5d9, roughness: 0.42, metalness: 0.2, side: DS, envMapIntensity: 0.7 });
  const black = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5, metalness: 0.3, side: DS, envMapIntensity: 0.6 });
  const gear = new THREE.MeshStandardMaterial({ color: 0x24272c, roughness: 0.7, metalness: 0.1, side: DS, envMapIntensity: 0.5 }); // webbing, straps, pants
  const joint = new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.32, metalness: 0.7, side: DS, envMapIntensity: 0.9 });
  // The visor: smoked black glass with only a faint glow of the player's color in it.
  const visorTint = (hex: number) => new THREE.Color(0x050608).lerp(new THREE.Color(hex), 0.02);
  const visor = new THREE.MeshStandardMaterial({ color: visorTint(color), roughness: 0.08, metalness: 0.9, emissive: c, emissiveIntensity: 0.05, side: DS, envMapIntensity: 2.4 });
  const glow = new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 1.6, side: DS });
  glow.userData.noShadow = true;
  const envMats = [paint, cloth, pale, black, gear, joint, visor];

  const kit = new Kit();
  const { model: m, upper: u, head: h } = bones;
  const S = bones.shoulderY;
  const hy = 1.69 - bones.neckY;
  const HY = bones.hipY;
  const add = (parent: THREE.Object3D, gs: THREE.BufferGeometry | THREE.BufferGeometry[], mat: THREE.Material, p?: V3, r?: V3, s?: V3) => {
    for (const g of Array.isArray(gs) ? gs : [gs]) kit.add(parent, g, mat, p, r, s);
  };
  const tp = (a0: number, a1: number, y0: number, y1: number, off: number, th: number) =>
    patch((uu, vv, o) => body(lerp(a0, a1, uu), lerp(y0, y1, vv), o, slim), Math.max(4, Math.ceil(Math.abs(a1 - a0) * 10)), Math.max(3, Math.ceil((y1 - y0) * 70)), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6);
  const both = (a0: number, a1: number, y0: number, y1: number, off: number, th: number) => [tp(a0, a1, y0, y1, off, th), tp(-a1, -a0, y0, y1, off, th)];

  // ================= torso =================
  const base = V === 'marshal' ? black : cloth;
  add(u, tp(-PI, PI, 0.97, 1.625, 0, 0), base);
  add(u, taper(0.058, 0.068, 0.11, 18), V === 'lancer' ? cloth : black, [0.004, 1.6, 0]); // neck
  if (V === 'wraith') {
    // Black side panels on the suit, then a slim plate carrier: front and back plates in the player's color.
    add(u, both(1.25, 1.95, 1.0, 1.45, 0.003, 0.004), black);
    add(u, tp(-1.0, 1.0, 1.2, 1.53, 0.016, 0.014), gear); // carrier front
    add(u, tp(-0.82, 0.82, 1.25, 1.5, 0.028, 0.012), paint); // front plate
    add(u, tp(PI - 0.8, PI + 0.8, 1.27, 1.5, 0.028, 0.012), paint); // back plate
    add(u, both(0.95, PI - 0.95, 1.2, 1.3, 0.016, 0.012), gear); // cummerbund
    for (const side of [-1, 1]) add(u, tp(side * 0.6 - 0.16, side * 0.6 + 0.16, 1.52, 1.6, 0.012, 0.012), gear); // shoulder straps (front)
    for (const side of [-1, 1]) add(u, tp(PI + side * 0.6 - 0.16, PI + side * 0.6 + 0.16, 1.52, 1.6, 0.012, 0.012), gear);
    for (const z of [-0.06, 0, 0.06]) kit.add(u, rbox(0.03, 0.07, 0.05, 0.008), gear, [0.19, 1.25, z]); // mag pouches on the front
    add(u, tp(-0.5, 0.5, 1.505, 1.512, 0.03, 0.004), glow); // glow edge on the plate
    add(u, tp(PI * 0.55, PI * 1.45, 1.6, 1.68, 0.012, 0.012), black); // collar back
  } else if (V === 'marshal') {
    // Field jacket in the player's color: high open collar, a center zip, a hem just below the waist.
    add(u, tp(-PI + 0.001, PI, 0.97, 1.6, 0.014, 0.012), cloth);
    add(u, tp(-0.03, 0.03, 0.97, 1.56, 0.024, 0.006), gear); // zip
    for (const side of [-1, 1]) add(u, tp(side > 0 ? 0.06 : -1.4, side > 0 ? 1.4 : -0.06, 1.58, 1.7, 0.03, 0.014), cloth); // turned-up collar halves
    add(u, tp(1.4, 2 * PI - 1.4, 1.58, 1.72, 0.03, 0.014), cloth); // collar back
    // Pale chest plate over the jacket, a strap over the right shoulder and a team-color band on it.
    add(u, tp(-0.85, 0.85, 1.26, 1.54, 0.034, 0.016), gear);
    add(u, tp(-0.7, 0.7, 1.3, 1.5, 0.046, 0.012), paint);
    add(u, tp(-0.6, 0.6, 1.47, 1.49, 0.058, 0.004), glow);
    add(u, tp(0.5, 0.75, 1.0, 1.32, 0.028, 0.012), gear); // strap down to the belt
    for (const side of [-1, 1]) add(u, both(1.2 + side * 0.001, 1.28, 1.0, 1.5, 0.026, 0.004), gear); // side seams
  } else {
    // One-piece suit: black side panels sweeping into the waist, a black corset band, a pale chest line.
    add(u, both(1.05, 2.1, 0.97, 1.5, 0.003, 0.004), black);
    add(u, tp(-PI, PI, 1.06, 1.17, 0.008, 0.01), black); // corset band
    for (const y of [1.08, 1.115, 1.15]) add(u, tp(-0.5, 0.5, y, y + 0.008, 0.018, 0.004), joint);
    add(u, tp(-1.0, 1.0, 1.36, 1.56, 0.012, 0.014), paint); // chest plate
    add(u, tp(-0.04, 0.04, 1.37, 1.55, 0.026, 0.004), glow);
    add(u, both(PI - 1.1, PI - 0.15, 1.36, 1.56, 0.012, 0.014), paint);
    add(u, tp(PI - 0.03, PI + 0.03, 1.0, 1.36, 0.012, 0.006), glow); // spine line
    add(u, tp(-PI, PI, 1.585, 1.64, 0.018, 0.012), black);
    add(u, tp(PI * 0.5, PI * 1.5, 1.6, 1.72, 0.012, 0.012), paint); // tall collar back
  }

  // ================= shoulders =================
  for (const side of [-1, 1]) {
    const sc: V3 = [-0.005, S + 0.035, side * 0.245];
    const rot: V3 = [side * 0.55, 0, 0];
    const cap = (r: number, a0: number, a1: number, t0: number, t1: number, off: number, th: number) =>
      patch((uu, vv, o) => {
        const a = lerp(a0, a1, uu), t = lerp(t0, t1, vv), st = Math.sin(t);
        return [(r + o) * st * Math.cos(a), (r * 0.9 + o) * Math.cos(t), (r + o) * st * Math.sin(a)];
      }, 14, 8, off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6, t0 === 0);
    kit.add(u, ball(0.08, 0.08, 0.08, 16, 12), V === 'marshal' ? cloth : base, sc);
    if (V === 'marshal' && side < 0) {
      // One big pauldron on the left (the side that faces the target), two lames and a stripe.
      kit.add(u, cap(0.11, -PI, PI, 0, 1.2, 0.012, 0.018), pale, sc, rot);
      kit.add(u, cap(0.11, -PI, PI, 1.1, 1.5, 0.024, 0.014), pale, sc, rot);
      kit.add(u, cap(0.11, -0.22, 0.22, 0.15, 1.25, 0.032, 0.006), paint, sc, rot);
    } else if (V === 'wraith') {
      kit.add(u, cap(0.092, -PI, PI, 0, 1.05, 0.012, 0.014), gear, sc, rot);
      kit.add(u, cap(0.092, -PI, PI, 0, 0.8, 0.022, 0.012), paint, sc, rot);
    } else if (V === 'lancer') {
      kit.add(u, cap(0.088, -PI, PI, 0, 1.1, 0.01, 0.012), paint, sc, rot);
      kit.add(u, cap(0.088, -PI, PI, 1.05, 1.08, 0.016, 0.004), glow, sc, rot);
    }
  }

  // ================= waist and belt =================
  add(m, taper(0.114, 0.152, 0.16, 20), V === 'marshal' ? gear : base, [0, HY + 0.045, 0]);
  if (V !== 'lancer') {
    add(m, limb(0.135, 0.124, HY + 0.07, HY + 0.115, 0.006, 0.012), gear); // belt
    kit.add(m, rbox(0.02, 0.04, 0.06, 0.006), joint, [0.15, HY + 0.093, 0]); // buckle
    kit.add(m, rbox(0.05, 0.06, 0.05, 0.01), gear, [-0.06, HY + 0.07, 0.13]); // pouches on the hips
    kit.add(m, rbox(0.05, 0.06, 0.05, 0.01), gear, [-0.06, HY + 0.07, -0.13]);
  } else {
    add(m, limb(0.13, 0.12, HY + 0.075, HY + 0.1, 0.004, 0.008), black);
  }
  if (V === 'marshal') add(m, limb(0.165, 0.14, HY - 0.05, HY + 0.07, 0.02, 0.012), cloth); // jacket hem

  // ================= head: full helmet, the visor covers the whole face =================
  const hc: V3 = [0.006, hy + 0.014, 0];
  const helm = (a: number, t: number, off: number): V3 => {
    const st = Math.sin(t), ca = Math.cos(a), sa = Math.sin(a);
    const front = Math.max(0, ca), back = Math.max(0, -ca);
    const low = Math.min(1, Math.max(0, (t - 1.6) / 0.9));
    const rx = 0.124 + off, ry = 0.142 + off, rz = (V === 'lancer' ? 0.1 : 0.108) + off;
    let x = rx * st * ca, y = ry * Math.cos(t), z = rz * st * sa;
    z *= 1 - 0.28 * low; // the jaw narrows a little: rounded, not a point
    x += 0.016 * low * front * front;
    x += 0.012 * front * Math.max(0, 1 - Math.abs(a) / 0.7) * Math.min(1, Math.max(0, (t - 0.8) / 0.4)); // a faint V down the face
    if (V === 'lancer') x -= 0.04 * back * st * st * Math.max(0, 1 - low * 1.6); // swept-back skull
    return [hc[0] + x, hc[1] + y, hc[2] + z];
  };
  const hp = (a0: number, a1: number, t0: number, t1: number, off: number, th: number, mat: THREE.Material, nu = 0, nv = 0) =>
    kit.add(h, patch((uu, vv, o) => helm(lerp(a0, a1, uu), lerp(t0, t1, vv), o), nu || Math.max(6, Math.ceil(Math.abs(a1 - a0) * 7)), nv || Math.max(4, Math.ceil(Math.abs(t1 - t0) * 9)), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6, t0 === 0), mat);
  kit.add(h, ball(0.1, 0.12, 0.094, 14, 10), black, [0.012, hy, 0]); // inner head
  /** A visor lens on the shell, its top and bottom edges shaped along the angle around the head (so it narrows toward the sides). */
  const lens = (aw: number, top: (f: number) => number, bot: (f: number) => number, off: number, th: number, mat: THREE.Material, nu = 24, nv = 12) =>
    kit.add(h, patch((uu, vv, o) => {
      const a = lerp(-aw, aw, uu), f = Math.abs(a) / aw;
      return helm(a, lerp(top(f), bot(f), vv), o);
    }, nu, nv, off, th), mat);
  const edge = (aw: number, at: (f: number) => number, w: number, off: number, mat: THREE.Material) =>
    kit.add(h, patch((uu, vv, o) => { const a = lerp(-aw, aw, uu), f = Math.abs(a) / aw; return helm(a, at(f) + w * vv, o); }, 24, 1, off, 0.004), mat);
  if (V === 'wraith') {
    // Black shell, a wraparound visor whose brow angles down to the sides, a glow line along it, a player-color stripe.
    const top = (f: number) => 1.02 + 0.32 * f ** 1.6, bot = (f: number) => 2.12 - 0.42 * f ** 2;
    hp(-PI, PI, 0, 2.66, 0, 0.014, black, 30, 20);
    lens(1.4, top, bot, 0.008, 0.01, visor);
    edge(1.4, (f) => top(f) - 0.05, 0.03, 0.01, glow);
    hp(-0.14, 0.14, 0.05, 0.92, 0.012, 0.01, paint, 4, 8); // center stripe
    hp(PI - 0.14, PI + 0.14, 0.05, 1.8, 0.012, 0.01, paint, 4, 10);
    for (const side of [-1, 1]) hp(side > 0 ? 1.55 : -2.15, side > 0 ? 2.15 : -1.55, 1.3, 2.1, 0.01, 0.012, paint, 6, 6); // flush side plates
  } else if (V === 'marshal') {
    // Pale shell with a brow brim, a jaw guard and cheek plates; a flat-topped visor between them.
    const top = (f: number) => 1.08 + 0.12 * f ** 2, bot = (f: number) => 2.12 - 0.3 * f ** 1.5;
    hp(-PI, PI, 0, 2.66, 0, 0.014, pale, 30, 20);
    lens(1.3, top, bot, 0.008, 0.01, visor);
    hp(-1.3, 1.3, 0.98, 1.08, 0.014, 0.016, pale, 20, 2); // brow ridge
    hp(-1.0, 1.0, 2.12, 2.62, 0.016, 0.018, gear, 12, 4); // jaw guard
    hp(-0.8, 0.8, 2.2, 2.24, 0.03, 0.004, glow, 12, 1); // glow line on the jaw guard
    for (const side of [-1, 1]) hp(side > 0 ? 1.25 : -1.95, side > 0 ? 1.95 : -1.25, 1.2, 2.35, 0.016, 0.016, paint, 8, 8); // cheek plates
    for (const k of [0, 1, 2]) hp(PI - 1.0, PI + 1.0, 2.15 + k * 0.12, 2.28 + k * 0.12, 0.02 + k * 0.012, 0.012, k === 1 ? paint : gear, 12, 2); // neck guard lames
  } else {
    // Swept-back shell in the player's color with a black crest, and a tall kite-shaped visor.
    const top = (f: number) => 0.88 + 0.42 * f ** 1.3, bot = (f: number) => 2.3 - 0.62 * f ** 1.6;
    hp(-PI, PI, 0, 2.66, 0, 0.014, paint, 30, 20);
    lens(1.15, top, bot, 0.008, 0.01, visor);
    hp(-0.95, 0.95, 2.36, 2.66, 0.012, 0.012, black, 12, 3); // chin
    hp(-0.07, 0.07, 0.15, 0.86, 0.022, 0.02, black, 3, 8); // crest
    hp(PI - 0.07, PI + 0.07, 0, 1.9, 0.022, 0.02, black, 3, 12);
    for (const side of [-1, 1]) hp(side > 0 ? 1.2 : -1.4, side > 0 ? 1.4 : -1.2, 1.6, 2.4, 0.012, 0.01, black, 3, 6); // cheek panels
  }

  // ================= legs =================
  for (const [i, leg] of bones.legs.entries()) {
    const side = i === 0 ? -1 : 1;
    const T = bones.thigh, SH = bones.shin;
    const legMat = V === 'marshal' ? gear : cloth;
    const thick = V === 'marshal' ? 1.08 : V === 'lancer' ? 0.94 : 1;
    const TY = [0, -0.1, -0.22, -0.34, -T], TRr = [0.086, 0.092, 0.078, 0.06, 0.052].map((r) => r * thick);
    const CY = [0, -0.08, -0.16, -0.28, -0.38, -SH], CR = [0.056, 0.066, 0.063, 0.047, 0.039, 0.041].map((r) => r * thick);
    kit.add(leg.hip, ball(0.082 * thick, 0.07, 0.082 * thick, 16, 12), legMat);
    kit.add(leg.hip, shaped(TY, TRr, -T, 0, 0, 0), legMat);
    kit.add(leg.knee, ball(0.062, 0.062, 0.062, 14, 10), legMat);
    kit.add(leg.knee, shaped(CY, CR, -SH + 0.02, -0.01, 0, 0), legMat);
    // Knee pad.
    kit.add(leg.knee, patch((uu, vv, o) => {
      const a = lerp(-1.1, 1.1, uu), t = lerp(0.3, 2.3, vv), st = Math.sin(t), r = 0.066 + o;
      return [0.01 + r * st * Math.cos(a), r * 1.1 * Math.cos(t) - 0.01, r * st * Math.sin(a)];
    }, 10, 8, 0.008, 0.016), V === 'lancer' ? paint : V === 'marshal' ? paint : pale);
    if (V === 'wraith') {
      kit.add(leg.hip, shaped(TY, TRr, -T + 0.06, -0.04, 0.003, 0.004, side * 0.9 - 0.35, side * 0.9 + 0.35), black); // outer panel
      if (side > 0) { // drop-leg holster on the right
        kit.add(leg.hip, shaped(TY, TRr, -0.3, -0.24, 0.006, 0.01), gear);
        kit.add(leg.hip, rbox(0.05, 0.16, 0.04, 0.01), gear, [0, -0.2, 0.1]);
        kit.add(leg.hip, rbox(0.03, 0.06, 0.03, 0.008), joint, [0, -0.12, 0.115]);
      }
    } else if (V === 'marshal') {
      kit.add(leg.hip, rbox(0.07, 0.09, 0.03, 0.01), gear, [0, -0.2, side * 0.095]); // cargo pockets
      if (side > 0) kit.add(leg.hip, shaped(TY, TRr, -0.18, -0.13, 0.006, 0.008), cloth); // team-color thigh band
    } else {
      kit.add(leg.hip, shaped(TY, TRr, -T + 0.05, -0.03, 0.003, 0.004, PI - 0.6, PI + 0.6), black); // black back of the leg
      kit.add(leg.hip, shaped(TY, TRr, -T + 0.06, -0.04, 0.003, 0.004, side * 1.2 - 0.5, side * 1.2 + 0.5), black);
      kit.add(leg.hip, shaped(TY, TRr, -T + 0.06, -0.06, 0.008, 0.003, side * 0.68 - 0.02, side * 0.68 + 0.02), glow);
    }
    // Boots: knee-high and slim for the lancer, ankle boots for the others.
    if (V === 'lancer') kit.add(leg.knee, shaped(CY, CR, -SH + 0.02, -0.1, 0.006, 0.01), black);
    else kit.add(leg.knee, shaped(CY, CR, -SH + 0.02, -SH + 0.13, 0.008, 0.012), black);
    kit.add(leg.ankle, taper(0.048, 0.056, 0.12, 16), black, [-0.005, 0.02, 0]);
    kit.add(leg.ankle, ball(0.135, 0.05, 0.054, 18, 10), black, [0.055, -0.034, 0]);
    kit.add(leg.ankle, ball(0.08, 0.03, 0.05, 14, 8), V === 'marshal' ? gear : paint, [0.1, -0.02, 0], [0, 0, -0.18]);
    kit.add(leg.ankle, plate([[-0.08, -0.084], [0.17, -0.084], [0.19, -0.07], [0.17, -0.06], [-0.075, -0.06]], 0.1, 0.006), joint); // sole
  }

  // ================= arms =================
  const UA = bones.upperArm, FA = bones.foreArm;
  const arms: CyberArm[] = [];
  const armKit = new Kit();
  for (let i = 0; i < 2; i++) {
    const upper = new THREE.Group(); upper.userData.len = UA;
    const fore = new THREE.Group(); fore.userData.len = FA;
    const elbow = new THREE.Group(), hand = new THREE.Group();
    const thin = V === 'lancer' ? 0.82 : V === 'wraith' ? 0.88 : 0.84;
    const UY = [-UA / 2, -0.06, 0.08, UA / 2], UR = [0.058, 0.066, 0.054, 0.045].map((r) => r * thin);
    const FY = [-FA / 2, -0.1, 0.06, FA / 2], FR = [0.046, 0.054, 0.044, 0.038].map((r) => r * thin);
    const ua = (y0: number, y1: number, off: number, th: number, mat: THREE.Material) => armKit.add(upper, shaped(UY, UR, y0, y1, off, th), mat);
    const fa = (y0: number, y1: number, off: number, th: number, mat: THREE.Material) => armKit.add(fore, shaped(FY, FR, y0, y1, off, th), mat);
    ua(-UA / 2, UA / 2, 0, 0, V === 'marshal' ? black : cloth);
    fa(-FA / 2, FA / 2, 0, 0, V === 'marshal' ? black : cloth);
    if (V === 'wraith') {
      ua(-0.06, 0.04, 0.006, 0.01, gear); // arm band
      fa(-0.1, 0.13, 0.008, 0.014, paint); // forearm guard
      fa(0.0, 0.008, 0.016, 0.004, glow);
    } else if (V === 'marshal') {
      ua(-UA / 2, UA / 2, 0.01, 0.008, cloth); // sleeve
      fa(-FA / 2, -0.02, 0.016, 0.012, cloth); // pushed-up sleeve, bunched at the forearm
      fa(-0.04, -0.0, 0.022, 0.012, cloth);
      fa(0.02, 0.15, 0.006, 0.012, gear); // bracer
      if (i === 1) ua(-0.02, 0.03, 0.026, 0.004, glow); // glowing band on the left arm
    } else {
      fa(-FA / 2 + 0.01, FA / 2, 0.006, 0.012, black); // long gauntlet
      fa(-FA / 2 + 0.01, -FA / 2 + 0.03, 0.014, 0.004, glow);
      ua(-0.08, 0.06, 0.006, 0.012, paint);
    }
    armKit.add(elbow, ball(0.056, 0.056, 0.056, 14, 10), V === 'marshal' ? cloth : joint);
    armKit.add(hand, ball(0.046, 0.042, 0.046, 14, 10), black);
    armKit.add(hand, ball(0.03, 0.022, 0.04, 10, 6), V === 'marshal' ? gear : paint, [0.022, 0.024, 0]);
    for (const o of [upper, fore, elbow, hand]) u.add(o);
    arms.push({ upper, fore, elbow, hand });
  }
  armKit.build(() => {});

  const parts: THREE.Object3D[] = [];
  kit.build((mesh) => parts.push(mesh));
  for (const a of arms) parts.push(a.upper, a.fore, a.elbow, a.hand);
  return {
    parts, arms, glow,
    flash: [{ mat: paint, base: 0.04, shimmer: 0.3 }, { mat: cloth, base: 0.03, shimmer: 0.25 }, { mat: visor, base: 0.05, shimmer: 0.5 }, { mat: glow, base: 1.6, shimmer: 1 }],
    recolor(hex: number) {
      const cc = new THREE.Color(hex);
      paint.color.copy(paintTint(hex)); paint.emissive.copy(cc);
      cloth.color.copy(clothTint(hex)); cloth.emissive.copy(cc);
      visor.color.copy(visorTint(hex)); visor.emissive.copy(cc);
      glow.color.copy(cc); glow.emissive.copy(cc);
    },
    setEnvironment(tex) { for (const mat of envMats) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}
