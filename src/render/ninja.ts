import * as THREE from 'three';
import { Kit, plate, taper, alongX, ball, ring, type V3, type CyberArm } from './cyber';
import { patch, limb, lerp, type SuitLook } from './suit';

/**
 * Sleek cyber ninja snipers (F2 'Body'): a slim, athletic, fully enclosed suit. Glossy black
 * undersuit, thin plates in the player's color that hug the body (pale steel shoulder caps, ridge
 * and knee caps), thin glow seams, a high
 * collar and a smooth full-face helmet. No cloth, no belts full of pouches, no backpack.
 *   ronin: the whole face is one glossy faceplate glowing in the player's color, tapering to an angular chin, under a
 *          steel shell with a center ridge, and layered ear modules.
 *   shade: the face is solid steel with no visor at all, just two thin glowing slits where the
 *          eyes would be and glowing seams down the cheeks.
 * Model space as in character.ts: +X forward, +Y up, +Z the character's right.
 */
export type NinjaVariant = 'ronin' | 'shade';

type Bones = {
  model: THREE.Object3D; upper: THREE.Object3D; head: THREE.Object3D; neckY: number;
  legs: { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D }[];
  upperArm: number; foreArm: number; hipY: number; thigh: number; shin: number; shoulderY: number;
};

// ---- a slimmer torso than the suits: a smooth V from rounded shoulders to a narrow waist.
const NY = [0.96, 1.04, 1.12, 1.2, 1.28, 1.36, 1.44, 1.5, 1.55, 1.59, 1.625];
const NR = [0.132, 0.1, 0.102, 0.122, 0.16, 0.196, 0.218, 0.222, 0.2, 0.138, 0.062]; // half width
const NF = [0.1, 0.082, 0.085, 0.104, 0.134, 0.158, 0.162, 0.15, 0.12, 0.086, 0.058]; // front depth
const NB = [0.098, 0.078, 0.082, 0.1, 0.124, 0.138, 0.142, 0.135, 0.112, 0.082, 0.056]; // back depth
export function curve(ys: number[], vs: number[], y: number) {
  if (y <= ys[0]) return vs[0];
  const n = ys.length - 1;
  if (y >= ys[n]) return vs[n];
  let i = 0;
  while (y > ys[i + 1]) i++;
  const t = (y - ys[i]) / (ys[i + 1] - ys[i]);
  const p0 = vs[Math.max(0, i - 1)], p1 = vs[i], p2 = vs[i + 1], p3 = vs[Math.min(n, i + 2)];
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
function body(a: number, y: number, off: number): V3 {
  const ca = Math.cos(a), sa = Math.sin(a);
  const d = ca >= 0 ? curve(NY, NF, y) : curve(NY, NB, y);
  return [(d + off) * ca, y, (curve(NY, NR, y) + off) * sa];
}
const tp = (a0: number, a1: number, y0: number, y1: number, off: number, th: number) =>
  patch((u, v, o) => body(lerp(a0, a1, u), lerp(y0, y1, v), o), Math.max(4, Math.ceil(Math.abs(a1 - a0) * 10)), Math.max(3, Math.ceil((y1 - y0) * 70)), off, th, Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6);
/** The same plate on both sides: a0..a1 on the right (+Z), mirrored on the left. */
/** A limb piece along +Y with a curved profile (radius rs at heights ys), so it reads muscled, not tubular. */
const shaped = (ys: number[], rs: number[], y0: number, y1: number, off: number, th: number, a0 = 0, a1 = Math.PI * 2) =>
  patch((u, v, o) => {
    const a = lerp(a0, a1, u), y = lerp(y0, y1, v), r = curve(ys, rs, y) + o;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  }, Math.max(4, Math.ceil(Math.abs(a1 - a0) * 4)), Math.max(4, Math.ceil(Math.abs(y1 - y0) * 30)), off, th, Math.abs(a1 - a0) >= Math.PI * 2 - 1e-6);
const both = (a0: number, a1: number, y0: number, y1: number, off: number, th: number) => [tp(a0, a1, y0, y1, off, th), tp(-a1, -a0, y0, y1, off, th)];

export function buildNinja(variant: NinjaVariant, color: number, bones: Bones): SuitLook {
  const V = variant;
  const c = new THREE.Color(color);
  const DS = THREE.DoubleSide;
  const PI = Math.PI;
  // Plates ('steel' below): painted in the player's color, so players don't look alike. A few
  // spots ('accent': the shoulder caps, the helmet ridge, the knee caps) stay pale steel.
  const paintTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x8a9098), 0.1);
  const steel = new THREE.MeshStandardMaterial({ color: paintTint(color), roughness: 0.36, metalness: 0.3, emissive: c, emissiveIntensity: 0.04, side: DS, envMapIntensity: 0.75 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xc4c9cf, roughness: 0.38, metalness: 0.35, side: DS, envMapIntensity: 0.8 });
  const suit = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.35, metalness: 0.4, side: DS, envMapIntensity: 0.7 }); // glossy black undersuit
  const joint = new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.3, metalness: 0.75, side: DS, envMapIntensity: 0.9 });
  // The faceplate is a glossy visor that glows in the player's color.
  const visorTint = (hex: number) => new THREE.Color(0x07080a).lerp(new THREE.Color(hex), 0.06);
  const mirror = new THREE.MeshStandardMaterial({ color: visorTint(color), roughness: 0.12, metalness: 0.85, emissive: c, emissiveIntensity: 0.32, side: DS, envMapIntensity: 2.0 });
  const glow = new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 1.6, side: DS });
  const hotTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.55);
  const hot = new THREE.MeshStandardMaterial({ color: hotTint(color), roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 2.6, side: DS });
  glow.userData.noShadow = hot.userData.noShadow = true;
  const envMats = [steel, accent, suit, joint, mirror];

  const kit = new Kit();
  const { model: m, upper: u, head: h } = bones;
  const S = bones.shoulderY;
  const hy = 1.69 - bones.neckY;
  const HY = bones.hipY;
  const add = (parent: THREE.Object3D, gs: THREE.BufferGeometry | THREE.BufferGeometry[], mat: THREE.Material, p?: V3, r?: V3, s?: V3) => {
    for (const g of Array.isArray(gs) ? gs : [gs]) kit.add(parent, g, mat, p, r, s);
  };

  // ================= torso =================
  add(u, tp(-PI, PI, 0.97, 1.625, 0, 0), suit);
  // High collar, tight to the helmet.
  add(u, taper(0.056, 0.066, 0.11, 18), suit, [0.004, 1.6, 0]);
  add(u, tp(-PI, PI, 1.585, 1.64, 0.018, 0.014), joint);
  add(u, tp(PI * 0.55, PI * 1.45, 1.6, 1.69, 0.012, 0.012), steel); // collar back
  // Chest: one smooth rounded plate with a thin glowing center seam and a glow line under it.
  add(u, tp(-1.15, 1.15, 1.31, 1.585, 0.012, 0.016), steel);
  add(u, tp(-0.02, 0.02, 1.33, 1.58, 0.017, 0.004), joint);
  add(u, tp(-0.9, 0.9, 1.298, 1.306, 0.012, 0.005), glow);
  // Abs: four slim lames wrapping the narrow waist, each a little narrower than the one above.
  for (let r = 0; r < 4; r++) { const w = 0.95 - r * 0.07, y1 = 1.285 - r * 0.058; add(u, tp(-w, w, y1 - 0.05, y1, 0.012 - r * 0.001, 0.012), steel); }
  add(u, both(1.05, 1.5, 1.07, 1.25, 0.004, 0.01), joint);
  // Back: shoulder blade plates and a segmented spine with a glow line.
  add(u, both(PI - 1.25, PI - 0.1, 1.36, 1.56, 0.012, 0.016), steel);
  for (let k = 0; k < 6; k++) add(u, tp(PI - 0.16, PI + 0.16, 1.04 + k * 0.05, 1.08 + k * 0.05, 0.012, 0.014), joint);
  add(u, tp(PI - 0.03, PI + 0.03, 1.04, 1.34, 0.02, 0.006), glow);
  // Ribbing along the flanks.
  for (let i = 0; i < 4; i++) add(u, both(1.3, 1.85, 1.1 + i * 0.05, 1.12 + i * 0.05, 0.004, 0.008), joint);

  // ================= shoulders: small sleek caps, an accent plate and a glow edge =================
  for (const side of [-1, 1]) {
    const sc: V3 = [-0.005, S + 0.035, side * 0.24];
    const rot: V3 = [side * 0.55, 0, 0];
    kit.add(u, ball(0.08, 0.08, 0.08, 16, 12), suit, sc); // deltoid
    const cap = (r: number, a0: number, a1: number, t0: number, t1: number, off: number, th: number) =>
      patch((uu, vv, o) => {
        const a = lerp(a0, a1, uu), t = lerp(t0, t1, vv), st = Math.sin(t);
        return [(r + o) * st * Math.cos(a), (r * 0.9 + o) * Math.cos(t), (r + o) * st * Math.sin(a)];
      }, 14, 8, off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6, t0 === 0);
    // A smooth rounded pauldron and one lame under it.
    kit.add(u, cap(0.095, -PI, PI, 0, 1.1, 0.012, 0.016), accent, sc, rot);
    kit.add(u, cap(0.095, -PI, PI, 1.0, 1.45, 0.022, 0.012), steel, sc, rot);
    kit.add(u, cap(0.095, -PI, PI, 1.05, 1.08, 0.026, 0.004), glow, sc, rot);
  }

  // ================= waist =================
  add(m, taper(0.112, 0.15, 0.16, 20), suit, [0, HY + 0.045, 0]);
  add(m, limb(0.128, 0.118, HY + 0.08, HY + 0.11, 0.006, 0.01), joint); // slim belt
  add(m, limb(0.128, 0.118, HY + 0.088, HY + 0.1, 0.014, 0.004, -0.25, 0.25), glow);
  for (const side of [-1, 1]) add(m, limb(0.158, 0.13, HY - 0.05, HY + 0.075, 0.006, 0.012, side > 0 ? 1.0 : -2.0, side > 0 ? 2.0 : -1.0), steel); // hip plates
  add(m, limb(0.14, 0.142, HY - 0.03, HY + 0.07, 0.01, 0.012, -0.4, 0.4), steel); // front plate

  // ================= head: full-face helmet =================
  // One smooth surface: an egg that narrows and comes forward into an angular chin.
  const hc: V3 = [0.006, hy + 0.014, 0];
  const helm = (a: number, t: number, off: number): V3 => {
    const st = Math.sin(t), ca = Math.cos(a), sa = Math.sin(a);
    const front = Math.max(0, ca);
    const low = Math.min(1, Math.max(0, (t - 1.55) / 0.95)); // 0 above the cheekbones, 1 at the chin
    const rx = 0.122 + off, ry = 0.146 + off, rz = 0.107 + off;
    let x = rx * st * ca, y = ry * Math.cos(t), z = rz * st * sa;
    z *= 1 - 0.42 * low * (0.4 + 0.6 * front); // narrow toward the chin
    x += 0.035 * low * front * front; // the jaw comes forward
    y -= 0.03 * low * low * front; // and down into a point
    // A faint center crease down the face.
    x += 0.006 * front * Math.max(0, 1 - Math.abs(a) / 0.25) * (t > 0.9 ? 1 : 0);
    return [hc[0] + x, hc[1] + y, hc[2] + z];
  };
  const hp = (a0: number, a1: number, t0: number, t1: number, off: number, th: number, nu = 0, nv = 0) =>
    patch((uu, vv, o) => helm(lerp(a0, a1, uu), lerp(t0, t1, vv), o), nu || Math.max(6, Math.ceil(Math.abs(a1 - a0) * 7)), nv || Math.max(4, Math.ceil(Math.abs(t1 - t0) * 9)), off, th, Math.abs(a1 - a0) >= PI * 2 - 1e-6, t0 === 0);
  kit.add(h, ball(0.1, 0.12, 0.094, 14, 10), suit, [0.012, hy, 0]); // inner head (nothing shows through)
  if (V === 'ronin') {
    // Mirror faceplate over the whole face, under a steel shell.
    kit.add(h, hp(-1.3, 1.3, 0.72, 2.5, 0.0, 0.012, 22, 16), mirror);
    kit.add(h, hp(-PI, PI, 0, 0.85, 0.008, 0.014, 26, 8), accent); // crown, its front edge over the faceplate's top
    kit.add(h, hp(1.15, 2 * PI - 1.15, 0.8, 2.35, 0.008, 0.014), accent); // back and sides
    kit.add(h, hp(-1.35, 1.35, 0.84, 0.87, 0.012, 0.004, 22, 1), glow); // glow edge under the crown
    kit.add(h, hp(-0.14, 0.14, 0.05, 0.84, 0.02, 0.012, 4, 8), steel); // center ridge (player color)
    kit.add(h, hp(PI - 0.14, PI + 0.14, 0.05, 1.9, 0.02, 0.012, 4, 10), steel);
    kit.add(h, hp(-0.55, 0.55, 2.38, 2.6, 0.01, 0.016, 10, 3), steel); // chin piece
    for (const side of [-1, 1]) for (const k of [0, 1]) kit.add(h, hp(side * (1.32 + k * 0.07), side * (1.36 + k * 0.07), 1.5, 2.3, 0.006, 0.006, 1, 6), joint); // cheek seams
  } else {
    // Solid steel face, no visor: two thin glowing eye slits and glowing cheek seams.
    kit.add(h, hp(-PI, PI, 0, 2.5, 0.0, 0.014, 28, 18), steel);
    kit.add(h, hp(-0.55, 0.55, 1.44, 1.62, 0.002, 0.008, 10, 3), joint); // brow shadow band
    for (const side of [-1, 1]) {
      kit.add(h, hp(side > 0 ? 0.12 : -0.72, side > 0 ? 0.72 : -0.12, 1.53, 1.555, 0.006, 0.004, 8, 1), hot); // eye slit
      kit.add(h, hp(side * 0.78, side * 0.82, 1.65, 2.3, 0.004, 0.004, 1, 6), glow); // cheek seam
    }
    kit.add(h, hp(-0.04, 0.04, 1.85, 2.45, 0.006, 0.004, 1, 6), glow); // chin seam
    kit.add(h, hp(-0.14, 0.14, 0.05, 1.3, 0.02, 0.012, 4, 10), accent); // center ridge
    kit.add(h, hp(PI - 0.14, PI + 0.14, 0.05, 1.9, 0.02, 0.012, 4, 10), accent);
    for (const side of [-1, 1]) kit.add(h, hp(side * 1.0, side * 1.06, 1.1, 2.2, 0.006, 0.006, 1, 8), joint); // face panel seams
  }
  // Ear modules: layered discs with a glowing ring.
  for (const side of [-1, 1]) {
    const z = side * 0.118;
    kit.add(h, alongX(new THREE.CylinderGeometry(0.04, 0.045, 0.02, 20)).rotateY(PI / 2), joint, [-0.005, hy + 0.005, z]);
    kit.add(h, alongX(new THREE.CylinderGeometry(0.03, 0.034, 0.014, 20)).rotateY(PI / 2), steel, [-0.005, hy + 0.005, z + side * 0.014]);
    kit.add(h, ring(0.033, 0.004, 20).rotateX(PI / 2), glow, [-0.005, hy + 0.005, z + side * 0.012]);
  }

  // ================= legs: slim, long shin guards =================
  for (const [i, leg] of bones.legs.entries()) {
    const side = i === 0 ? -1 : 1;
    const T = bones.thigh, SH = bones.shin;
    kit.add(leg.hip, ball(0.082, 0.07, 0.082, 16, 12), suit);
    const TY = [0, -0.1, -0.22, -0.34, -T], TRr = [0.086, 0.092, 0.078, 0.06, 0.052];
    const CY = [0, -0.08, -0.16, -0.28, -0.38, -SH], CR = [0.056, 0.066, 0.063, 0.047, 0.039, 0.041];
    kit.add(leg.hip, shaped(TY, TRr, -T, 0, 0, 0), suit);
    kit.add(leg.knee, ball(0.062, 0.062, 0.062, 14, 10), joint);
    kit.add(leg.knee, shaped(CY, CR, -SH + 0.02, -0.01, 0, 0), suit);
    kit.add(leg.hip, shaped(TY, TRr, -T + 0.07, -0.05, 0.008, 0.012, -0.9, 0.9), steel); // thigh plate
    kit.add(leg.hip, shaped(TY, TRr, -T + 0.1, -0.1, 0.014, 0.004, side * 0.92, side * 0.97), glow); // outer seam
    kit.add(leg.hip, shaped(TY, TRr, -T + 0.12, -0.08, 0.006, 0.01, PI - 0.7, PI + 0.7), joint); // hamstring plate
    // Pointed knee cap and a long shin guard running down to the instep.
    kit.add(leg.knee, patch((uu, vv, o) => {
      const a = lerp(-1.0, 1.0, uu), t = lerp(0.35, 2.4, vv), st = Math.sin(t);
      const r = 0.064 + o;
      return [0.012 + r * st * Math.cos(a) + 0.02 * Math.max(0, Math.cos(a)) * Math.sin(t) ** 4, 0.01 + r * 1.05 * Math.cos(t), r * st * Math.sin(a)];
    }, 10, 8, 0.008, 0.014), accent);
    kit.add(leg.knee, shaped(CY, CR, -SH + 0.04, -0.07, 0.008, 0.014, -1.1, 1.1), steel);
    kit.add(leg.knee, shaped(CY, CR, -0.3, -0.08, 0.006, 0.012, PI - 0.9, PI + 0.9), steel); // calf plate
    kit.add(leg.knee, shaped(CY, CR, -SH + 0.08, -0.1, 0.022, 0.004, -0.03, 0.03), glow);
    // Slim boot with a pointed toe.
    // Smooth boot: a tapered foot shell with a pointed toe, a player-color instep and a thin sole.
    kit.add(leg.ankle, taper(0.046, 0.054, 0.12, 16), joint, [-0.005, 0.02, 0]);
    kit.add(leg.ankle, ball(0.135, 0.048, 0.052, 18, 10), suit, [0.055, -0.035, 0]);
    kit.add(leg.ankle, ball(0.1, 0.034, 0.048, 16, 8), steel, [0.09, -0.022, 0], [0, 0, -0.18]);
    kit.add(leg.ankle, ball(0.06, 0.03, 0.052, 14, 8), accent, [-0.035, -0.02, 0]); // heel cap
    kit.add(leg.ankle, plate([[-0.08, -0.084], [0.17, -0.084], [0.19, -0.07], [0.17, -0.062], [-0.075, -0.062]], 0.096, 0.006), joint); // sole
  }

  // ================= arms =================
  const UA = bones.upperArm, FA = bones.foreArm;
  const arms: CyberArm[] = [];
  const armKit = new Kit();
  for (let i = 0; i < 2; i++) {
    const upper = new THREE.Group(); upper.userData.len = UA;
    const fore = new THREE.Group(); fore.userData.len = FA;
    const elbow = new THREE.Group(), hand = new THREE.Group();
    const UY = [-UA / 2, -0.06, 0.08, UA / 2], UR = [0.058, 0.066, 0.054, 0.045];
    const FY = [-FA / 2, -0.1, 0.06, FA / 2], FR = [0.046, 0.054, 0.044, 0.038];
    const ua = (y0: number, y1: number, off: number, th: number, mat: THREE.Material) => armKit.add(upper, shaped(UY, UR, y0, y1, off, th), mat);
    const fa = (y0: number, y1: number, off: number, th: number, mat: THREE.Material) => armKit.add(fore, shaped(FY, FR, y0, y1, off, th), mat);
    ua(-UA / 2, UA / 2, 0, 0, suit);
    fa(-FA / 2, FA / 2, 0, 0, suit);
    ua(-0.1, 0.06, 0.008, 0.012, steel); // upper arm sleeve plate
    ua(0.075, 0.085, 0.008, 0.004, glow);
    fa(-0.13, 0.12, 0.008, 0.014, steel); // vambrace
    for (const y of [-0.06, 0.02, 0.1]) fa(y, y + 0.008, 0.016, 0.004, glow); // glow bands
    armKit.add(elbow, ball(0.056, 0.056, 0.056, 14, 10), joint);
    armKit.add(hand, ball(0.046, 0.042, 0.046, 14, 10), suit);
    armKit.add(hand, ball(0.03, 0.022, 0.04, 10, 6), steel, [0.022, 0.024, 0]);
    for (const o of [upper, fore, elbow, hand]) u.add(o);
    arms.push({ upper, fore, elbow, hand });
  }
  armKit.build(() => {});

  const parts: THREE.Object3D[] = [];
  kit.build((mesh) => parts.push(mesh));
  for (const a of arms) parts.push(a.upper, a.fore, a.elbow, a.hand);
  return {
    parts, arms, glow,
    flash: [{ mat: steel, base: 0.04, shimmer: 0.3 }, { mat: mirror, base: 0.32, shimmer: 0.6 }, { mat: glow, base: 1.6, shimmer: 1 }, { mat: hot, base: 2.6, shimmer: 1 }],
    recolor(hex: number) {
      const cc = new THREE.Color(hex);
      steel.color.copy(paintTint(hex)); steel.emissive.copy(cc);
      mirror.color.copy(visorTint(hex)); mirror.emissive.copy(cc);
      glow.color.copy(cc); glow.emissive.copy(cc);
      hot.color.copy(hotTint(hex)); hot.emissive.copy(cc);
    },
    setEnvironment(tex) { for (const mat of envMats) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}
