import * as THREE from 'three';
import { Kit, taper, ball, plate, type V3, type CyberArm } from './cyber';
import { patch, lerp, rbox, type SuitLook } from './suit';
import { curve } from './ninja';

/**
 * Three characters with a strong identity (yusef 2026-12-05: "the default snipers have no identity"), each with
 * one concept, its own silhouette and one or two signature features. Original designs.
 *   static:  CYBER, a hooded street sniper with his face showing: white spiky hair under a dark hood lined in your color,
 *            a holographic eyepiece in your color over the right eye, black tactical top and chest rig with a glowing panel,
 *            shoulder plates trimmed in your color, a short cape lined in your color, a cropped high-collar jacket in your color over a gunmetal plate vest, and a
 *            bare cybernetic left arm (black alloy, glowing joints). Broad and street-tough, no robes or tails.
 *   bramble: HIGHLANDER (was "Ghillie"), a cybernetic ghillie sniper. A shaggy ghillie mantle (strands over the head, shoulders, back and
 *            hips, some of them dyed your color) over armored plates in your color; one big glowing optic and a
 *            steel jaw look out from the shag; chrome piston shins.
 *   hollow:  GHOST (was "Drifter"), a wasteland gunfighter (sci-fi gun-world grit). A tattered, sun-faded combat poncho in your color
 *            over a worn plate carrier with pouches, a sand scarf, a hard gunmetal tech mask with a narrow black visor and
 *            twin jaw filters, a low helmet with goggles pushed up, cargo pants with a drop-leg holster.
 *   trench:  TRENCH, a retro wasteland trooper. A domed steel tin hat with a wide brim and a band in your color, a black
 *            rubber gas mask with two round glass eyes glowing your color and a side filter can, a scarf in your color,
 *            a long slate field coat worn open (lapels and lining in your color; the skirt swings with the legs),
 *            a leather harness and belt, an armored left shoulder and steel forearm guards, grey fatigues, big brown boots.
 * Model space as in character.ts: +X forward, +Y up, +Z the character's right.
 */
export type RogueVariant = 'static' | 'bramble' | 'hollow' | 'trench';
export const ROGUE_VARIANTS: RogueVariant[] = ['static', 'bramble', 'hollow', 'trench'];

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

  const W = V === 'static' || V === 'trench' ? 1.04 : V === 'hollow' ? 1.0 : 1.02;
  const body = (a: number, y: number, off: number): V3 => {
    const ca = Math.cos(a), sa = Math.sin(a);
    const k = 1;
    const d = (ca >= 0 ? curve(SY, SF, y) : curve(SY, SB, y)) * k;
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
  const mask = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.12, metalness: 0.9, side: DS, envMapIntensity: 1.6 });
  // Drifter: a dusty, sun-faded version of your color for the poncho, and a sand-colored scarf.
  const dustTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x6a6458), 0.4).multiplyScalar(0.55);
  const dust = new THREE.MeshStandardMaterial({ color: dustTint(color), roughness: 0.95, metalness: 0, emissive: c, emissiveIntensity: 0.02, side: DS, envMapIntensity: 0.3 });
  // Cyber: a real face (warm skin, white hair) and a holographic eyepiece in your color.
  const skin = new THREE.MeshStandardMaterial({ color: 0xc89474, roughness: 0.62, metalness: 0, side: DS, envMapIntensity: 0.5 });
  const hair = new THREE.MeshStandardMaterial({ color: 0xdfe2e8, roughness: 0.55, metalness: 0.1, side: DS, envMapIntensity: 0.8 });
  const holo = new THREE.MeshStandardMaterial({ color: c, roughness: 0.1, metalness: 0, emissive: c, emissiveIntensity: 1.3, transparent: true, opacity: 0.75, side: DS, depthWrite: false });
  holo.userData.noShadow = true;
  const sand = new THREE.MeshStandardMaterial({ color: 0x5a5244, roughness: 0.95, metalness: 0, side: DS, envMapIntensity: 0.3 });
  const glow = new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 1.6, side: DS });
  const hot = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55), roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 2.6, side: DS });
  // Ghillie strands: three natural tones (the player's color is on the dyed strands and the plates).
  const shag = [0x3a4428, 0x4a4430, 0x2c3322].map((h) => new THREE.MeshStandardMaterial({ color: h, roughness: 0.95, metalness: 0, side: DS, envMapIntensity: 0.3 }));
  // Trench: a slate field coat, brown leather, black rubber, grey fatigues.
  const coat = new THREE.MeshStandardMaterial({ color: 0x3c4146, roughness: 0.86, metalness: 0.04, side: DS, envMapIntensity: 0.4 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x4e3322, roughness: 0.62, metalness: 0.05, side: DS, envMapIntensity: 0.5 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x222220, roughness: 0.5, metalness: 0.1, side: DS, envMapIntensity: 0.6 });
  const fatigue = new THREE.MeshStandardMaterial({ color: 0x5a5c57, roughness: 0.9, metalness: 0.02, side: DS, envMapIntensity: 0.35 });
  glow.userData.noShadow = hot.userData.noShadow = true;
  const envMats = [paint, fabric, gun, alloy, chrome, under, rib, mask, dust, sand, skin, hair, coat, leather, rubber, fatigue, ...shag];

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
    // Black short-sleeved tactical top, a chest rig with pouches and a glowing tech panel, a short cape.
    add(u, tp(-PI, PI, 1.12, 1.62, 0.014, 0.02), under);
    add(u, tp(-1.2, 1.2, 1.2, 1.56, 0.04, 0.03), rib); // rig
    addAll(u, both(0.3, 0.55, 1.5, 1.64, 0.05, 0.014), rib); // rig shoulder straps
    for (const k of [-1, 1]) { const p = body(k * 0.45, 1.27, 0.07); add(u, rbox(0.05, 0.1, 0.08, 0.012), under, p, [0, -k * 0.45, 0]); }
    { const p = body(-0.42, 1.45, 0.07); add(u, rbox(0.03, 0.08, 0.1, 0.008), gun, p, [0, 0.42, 0]); add(u, rbox(0.032, 0.05, 0.075, 0.004), glow, [p[0] + 0.004, p[1], p[2]], [0, 0.42, 0]); } // tech panel
    add(u, tp(0.2, 0.6, 1.42, 1.5, 0.074, 0.01), paint); // color tab
    add(u, tp(PI - 1.0, PI + 1.0, 1.22, 1.56, 0.03, 0.02), rib); // back of the rig
    // The cape: hangs off the shoulders down to the thighs, dark outside, lined in your color, a clean hem.
    const cape = (off: number, th: number, mat: THREE.Material) => add(u, patch((uu, vv, o) => {
      const a = lerp(PI - 1.75, PI + 1.75, uu), side = Math.abs(Math.cos(a - PI));
      const top = 1.6, bot = 0.82 + 0.22 * (1 - side) ** 2;
      const y = lerp(top, bot, vv), f = Math.min(1, (top - y) / 0.12);
      const fold = 1 + 0.04 * Math.sin(a * 9) * Math.min(1, (top - y) / 0.4);
      const rz = lerp(0.2, 0.34, Math.sqrt(f)) * fold + o, rx = lerp(0.16, 0.25, Math.sqrt(f)) * fold + o;
      return [rx * Math.cos(a) - 0.03, y, rz * Math.sin(a)];
    }, 30, 14, off, th), mat);
    cape(0, 0.012, under);
    cape(-0.012, 0.004, fabric);
    // Your color on the outside too: a band along the hem and a mark between the shoulders.
    add(u, patch((uu, vv, o) => {
      const a = lerp(PI - 1.75, PI + 1.75, uu), side = Math.abs(Math.cos(a - PI)), bot = 0.82 + 0.22 * (1 - side) ** 2;
      const fold = 1 + 0.04 * Math.sin(a * 9), y = lerp(bot + 0.05, bot, vv);
      return [(0.25 * fold + o) * Math.cos(a) - 0.03, y, (0.34 * fold + o) * Math.sin(a)];
    }, 30, 1, 0.006, 0.004), fabric);
    add(u, plate([[0, 0.07], [0.05, 0], [0, -0.07], [-0.05, 0]], 0.006, 0.001).rotateY(PI / 2), glow, [-0.29, 1.38, 0]);
  } else if (V === 'bramble') {
    // Armored plates in your color under the shag: a chest plate that stays clear of strands.
    add(u, tp(-1.1, 1.1, 1.26, 1.58, 0.035, 0.04), paint);
    add(u, tp(-1.1, 1.1, 1.24, 1.28, 0.03, 0.03), gun);
    for (let r = 0; r < 2; r++) add(u, tp(-0.9, 0.9, 1.12 - r * 0.08, 1.2 - r * 0.08, 0.03, 0.03), r ? gun : paint);
    add(u, tp(PI - 1.2, PI + 1.2, 1.26, 1.6, 0.03, 0.03), gun);
    add(u, tp(-0.03, 0.03, 1.3, 1.56, 0.078, 0.004), glow);
  } else if (V === 'trench') {
    // A field shirt, a leather harness (shoulder straps and a chest strap) and the long coat worn open over it.
    add(u, tp(-PI, PI, 1.0, 1.62, 0.014, 0.02), fatigue);
    addAll(u, both(0.28, 0.42, 1.18, 1.63, 0.038, 0.012), leather); // shoulder straps
    add(u, tp(-0.62, 0.62, 1.36, 1.4, 0.04, 0.012), leather); // chest strap
    add(u, rbox(0.03, 0.04, 0.05, 0.006), gun, body(0, 1.38, 0.055)); // buckle
    add(u, tp(-0.62, 0.62, 1.42, 1.5, 0.05, 0.004), leather); // a little map pouch on the strap
    // The coat: back and sides, open at the front, lined in your color with the lapels folded back to show it.
    add(u, tp(0.62, 2 * PI - 0.62, 0.97, 1.6, 0.052, 0.022), coat);
    add(u, tp(0.62, 2 * PI - 0.62, 0.97, 1.6, 0.046, 0.004), fabric);
    addAll(u, both(0.6, 0.95, 1.3, 1.6, 0.076, 0.008), fabric); // lapels
    addAll(u, both(0.6, 0.64, 0.97, 1.3, 0.074, 0.006), fabric); // lining showing down the open front
    // A tall collar turned up behind the neck.
    add(u, patch((uu, vv, o) => { const a = lerp(1.2, 2 * PI - 1.2, uu), y = lerp(1.58, 1.67, vv), rr = lerp(0.118, 0.135, vv) + o; return [rr * Math.cos(a) - 0.005, y, rr * 1.05 * Math.sin(a)]; }, 20, 3, 0, 0.014), coat);
    add(u, patch((uu, vv, o) => { const a = lerp(1.2, 2 * PI - 1.2, uu), y = lerp(1.59, 1.665, vv), rr = lerp(0.116, 0.133, vv) + o; return [rr * Math.cos(a) - 0.005, y, rr * 1.05 * Math.sin(a)]; }, 20, 3, -0.003, 0.002), fabric);
  } else {
    // Drifter: a worn plate carrier with webbing and magazine pouches over a dark field shirt.
    add(u, tp(-PI, PI, 1.12, 1.62, 0.016, 0.02), rib);
    add(u, tp(-1.15, 1.15, 1.2, 1.55, 0.05, 0.035), gun); // front plate
    add(u, tp(PI - 1.1, PI + 1.1, 1.2, 1.56, 0.05, 0.035), gun); // back plate
    addAll(u, both(1.15, PI - 1.1, 1.3, 1.36, 0.04, 0.016), under); // side straps
    for (let k = -1; k <= 1; k++) { const p = body(k * 0.42, 1.27, 0.09); add(u, rbox(0.05, 0.1, 0.075, 0.012), under, p, [0, k * 0.42 * -1, 0]); add(u, rbox(0.052, 0.02, 0.077, 0.004), rib, [p[0], p[1] + 0.05, p[2]], [0, -k * 0.42, 0]); }
    add(u, tp(0.55, 0.85, 1.4, 1.53, 0.092, 0.006), paint); // a color patch on the right chest
    add(u, tp(0.6, 0.8, 1.455, 1.47, 0.1, 0.004), hot);
    addAll(u, both(0.35, 0.6, 1.54, 1.64, 0.03, 0.016), under); // shoulder straps
  }

  // ================= shoulders =================
  const capGeo = (r: number, t1: number, off: number, th: number) =>
    patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), t = lerp(0, t1, vv), st = Math.sin(t); return [(r + o) * st * Math.cos(a), (r * 0.8 + o) * Math.cos(t), (r + o) * st * Math.sin(a)]; }, 18, 8, off, th, true, true);
  for (const side of [-1, 1]) {
    const sc: V3 = [-0.005, S + 0.04, side * 0.27 * (V === 'static' ? 1.05 : V === 'hollow' ? 0.94 : 1)];
    add(u, ball(0.09, 0.09, 0.09, 16, 12), V === 'static' && side < 0 ? alloy : under, sc);
    if (V === 'static') {
      // Shoulder armor plates with a band of your color on the edge; the cyber arm begins under the left one.
      add(u, capGeo(0.115, 1.25, 0.014, 0.032), gun, sc, [side * 0.45, 0, 0]);
      add(u, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), t = lerp(1.08, 1.25, vv), st = Math.sin(t), r = 0.115; return [(r + o) * st * Math.cos(a), (r * 0.8 + o) * Math.cos(t), (r + o) * st * Math.sin(a)]; }, 18, 1, 0.05, 0.006, true), paint, sc, [side * 0.45, 0, 0]);
      if (side < 0) add(u, ball(0.03, 0.03, 0.03, 10, 8), hot, [sc[0], sc[1] - 0.06, sc[2] - 0.1]);
    } else if (V === 'bramble') {
      add(u, capGeo(0.11, 1.25, 0.012, 0.034), paint, sc, [side * 0.45, 0, 0]);
    } else if (V === 'trench') {
      // The coat over both shoulders; an armored plate in steel over the left one, edged in your color.
      add(u, capGeo(0.098, 1.3, 0.006, 0.018), coat, sc, [side * 0.45, 0, 0]);
      if (side < 0) {
        add(u, capGeo(0.125, 1.2, 0.03, 0.03), gun, sc, [side * 0.5, 0, 0]);
        add(u, capGeo(0.125, 1.0, 0.062, 0.004).translate(0, -0.01, 0), gun, sc, [side * 0.5, 0, 0]);
        add(u, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), t = lerp(1.1, 1.2, vv), st = Math.sin(t), r = 0.125; return [(r + o) * st * Math.cos(a), (r * 0.8 + o) * Math.cos(t), (r + o) * st * Math.sin(a)]; }, 18, 1, 0.064, 0.006, true), paint, sc, [side * 0.5, 0, 0]);
      }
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
    // The poncho: a tattered, sun-faded combat poncho in your color, open at the front over the rig. Longer at the
    // back, torn into strips at the hem, with a few slits.
    const r = rng(11);
    const NU = 48, jag: number[] = [];
    for (let i = 0; i <= NU; i++) jag.push(i % 3 === 1 ? 0.08 + r() * 0.14 : r() * 0.05);
    const poncho = (off: number, th: number, mat: THREE.Material) => add(u, patch((uu, vv, o) => {
      const a = lerp(0.95, 2 * PI - 0.95, uu), i = Math.round(uu * NU), back = Math.max(0, -Math.cos(a));
      const top = 1.66, bot = 1.12 - 0.3 * back ** 1.5 - jag[i];
      const y = lerp(top, bot, vv), f = Math.min(1, (top - y) / 0.16);
      const fold = 1 + 0.05 * Math.sin(a * 13) * Math.min(1, (top - y) / 0.5);
      const rz = lerp(0.14, 0.38, Math.sqrt(f)) * fold + o, rx = lerp(0.13, 0.3, Math.sqrt(f)) * fold + o;
      return [rx * Math.cos(a) - 0.03, y, rz * Math.sin(a)];
    }, NU, 14, off, th), mat);
    poncho(0, 0.012, dust);
    poncho(-0.012, 0.004, under);
    // A thick sand scarf wound round the neck.
    for (let k = 0; k < 3; k++) add(u, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), rr = 0.135 + 0.012 * Math.sin(a * 3 + k * 2) + o; return [rr * Math.cos(a) + 0.01, 1.6 + k * 0.035 + lerp(-0.025, 0.025, vv) + 0.012 * Math.cos(a), rr * Math.sin(a) * 1.08]; }, 24, 3, 0.0, 0.03, true), sand);
  }

  if (V === 'trench') {
    // A scarf in your color, knotted at the throat with two short tails.
    for (let k = 0; k < 2; k++) add(u, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), rr = 0.128 + 0.01 * Math.sin(a * 3 + k * 2) + o; return [rr * Math.cos(a) + 0.012, 1.6 + k * 0.035 + lerp(-0.022, 0.022, vv) + 0.014 * Math.cos(a), rr * Math.sin(a) * 1.08]; }, 24, 3, 0, 0.026, true), fabric);
    add(u, ball(0.03, 0.028, 0.035, 10, 8), fabric, [0.15, 1.6, 0.02]);
    strand(u, [0.155, 1.6, 0.0], [0.35, -1, -0.15], 0.15, 0.055, fabric);
    strand(u, [0.155, 1.6, 0.04], [0.25, -1, 0.25], 0.12, 0.05, fabric);
    // The coat skirt round the pelvis (open at the front); below it panels hang from each thigh so the legs never cut through.
    for (const [off, th, mat] of [[0, 0.016, coat], [-0.012, 0.004, fabric]] as [number, number, THREE.Material][]) {
      add(m, patch((uu, vv, o) => { const a = lerp(0.7, 2 * PI - 0.7, uu), y = lerp(HY + 0.12, HY - 0.05, vv), k = vv; return [(lerp(0.19, 0.2, k) + o) * Math.cos(a) - 0.01, y, (lerp(0.22, 0.25, k) + o) * Math.sin(a)]; }, 24, 4, off, th), mat);
    }
    add(m, patch((uu, vv, o) => { const a = lerp(-PI, PI, uu), rr = 0.155 + o; return [rr * Math.cos(a) * 1.02, HY + lerp(0.04, 0.085, vv), rr * 1.08 * Math.sin(a)]; }, 24, 2, 0.01, 0.026, true), leather); // belt
    // A half-belt across the back of the coat with two buttons, and a vent seam down the back.
    add(u, tp(PI - 0.75, PI + 0.75, 0.99, 1.04, 0.074, 0.012), coat);
    for (const k of [-1, 1]) add(u, ball(0.012, 0.012, 0.008, 8, 6), gun, body(PI + k * 0.6, 1.015, 0.09));
    add(u, tp(PI - 0.012, PI + 0.012, 1.05, 1.3, 0.076, 0.002), rib);
    for (const k of [-1, 1]) add(m, rbox(0.06, 0.08, 0.07, 0.012), leather, [0.12, HY + 0.02, k * 0.13], [0, -k * 0.5, 0]); // belt pouches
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
  /** A deep hood around the head: juts past the face with a pointed peak, so the face sits in shadow. */
  const makeHood = (HR: V3, peakAmt: number, ragged: number, point = 0) => {
    const rr = rng(5); const jagU: number[] = []; for (let i = 0; i <= 30; i++) jagU.push(rr());
    const hoodPt = (a: number, t: number, o: number): V3 => {
      const front = Math.max(0, Math.cos(a)), back = Math.max(0, -Math.cos(a)), st = Math.sin(t);
      const flare = 1 + 0.4 * Math.max(0, t - 2.0);
      let x = (HR[0] + o) * st * Math.cos(a) * flare - 0.02, y = (HR[1] + o) * Math.cos(t) + 0.015, z = (HR[2] + o) * st * Math.sin(a) * flare;
      const peak = Math.exp(-(((t - 0.62) / 0.3) ** 2));
      x += peakAmt * front ** 3 * peak + 0.05 * front ** 2 * Math.min(1, Math.max(0, (t - 0.4) / 0.6)) * Math.max(0, 1 - Math.max(0, t - 2.1) * 2);
      y += 0.3 * peakAmt * front * peak;
      x -= 0.035 * back ** 2 * st ** 2; // a slight point at the back of the crown
      // Techwear point: the crown rises and sweeps back into a hard peak.
      const crown = Math.exp(-(((t - 0.75) / 0.45) ** 2)) * (0.4 + 0.6 * back);
      x -= point * 1.4 * crown * back; y += point * crown * (0.6 + 0.4 * back);
      return [hc[0] + x, hc[1] + y, hc[2] + z];
    };
    return (a0: number, a1: number, t0: number, t1: number, off: number, th: number, mat: THREE.Material, nu = 30, nv = 14) =>
      add(h, patch((uu, vv, o) => {
        const a = lerp(a0, a1, uu);
        let t = lerp(t0, t1, vv);
        if (ragged && vv > 0.999) t += ragged * jagU[Math.round(uu * 30)]; // torn lower edge
        return hoodPt(a, t, o);
      }, nu, nv, off, th, false, t0 === 0), mat);
  };
  const HEAD: V3 = [0.115, 0.13, 0.1];
  if (V !== 'static') add(h, sphere(HEAD, -PI, PI, 0, PI * 0.82, 0, 0, undefined, 24, 14), under); // the head under everything
  if (V === 'static') {
    // A real face: skin, a strong jaw, a nose, a brow, one dark eye; over the right eye a holographic
    // eyepiece in your color on a strap; white spiky hair spilling out of a dark hood.
    const F: V3 = [0.108, 0.125, 0.095];
    const jaw = (a: number, t: number): V3 => [0.012 * Math.max(0, Math.cos(a)) * Math.max(0, t - 1.7), -0.01 * Math.max(0, t - 2.0), 0];
    add(h, sphere(F, -PI, PI, 0, 2.7, 0, 0, jaw, 24, 14), skin);
    add(h, ball(0.014, 0.022, 0.012, 8, 6), skin, [hc[0] + 0.108, hc[1] - 0.02, hc[2]]); // nose
    add(h, sphere(F, -0.6, -0.12, 1.28, 1.34, 0.008, 0.008, undefined, 6, 1), hair); // left brow
    add(h, ball(0.011, 0.008, 0.016, 8, 6), under, [hc[0] + 0.095, hc[1] + 0.012, hc[2] - 0.034]); // left eye
    add(h, sphere(F, -0.28, 0.32, 1.99, 2.02, 0.004, 0.004, (a) => [0, 0.01 * a, 0], 8, 1), under); // mouth, a crooked grin
    // Holo eyepiece: a ring housing at the right eye and a glowing lens disc, with a strap round the head.
    const eye: V3 = [hc[0] + 0.104, hc[1] + 0.012, hc[2] + 0.036];
    add(h, new THREE.TorusGeometry(0.026, 0.006, 6, 18).rotateY(PI / 2), gun, eye);
    add(h, new THREE.CylinderGeometry(0.024, 0.024, 0.004, 18).rotateZ(PI / 2), holo, [eye[0] + 0.006, eye[1], eye[2]]);
    add(h, new THREE.TorusGeometry(0.014, 0.0025, 4, 14).rotateY(PI / 2), hot, [eye[0] + 0.01, eye[1], eye[2]]);
    add(h, rbox(0.03, 0.014, 0.014, 0.004), gun, [eye[0] - 0.02, eye[1] + 0.006, eye[2] + 0.03]);
    add(h, sphere(F, -PI, PI, 1.3, 1.42, 0.006, 0.006, (a) => [0, 0.03 * Math.sin(a), 0], 24, 1), under); // strap
    // Hair: white spikes falling over the brow and out at the sides under the hood.
    const hr = rng(9);
    for (let i = 0; i < 16; i++) {
      const a = lerp(-1.3, 1.3, i / 15) + (hr() - 0.5) * 0.15, t = lerp(0.72, 0.95, hr());
      const p: V3 = [hc[0] + 0.115 * Math.sin(t) * Math.cos(a), hc[1] + 0.13 * Math.cos(t), hc[2] + 0.1 * Math.sin(t) * Math.sin(a)];
      const len = lerp(0.035, 0.06, hr()) * (1 - 0.3 * Math.abs(a) / 1.3);
      const dir = new THREE.Vector3(1.0 * Math.cos(a), -0.7, 0.9 * Math.sin(a) + (hr() - 0.5) * 0.4).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir), e = new THREE.Euler().setFromQuaternion(q);
      add(h, new THREE.ConeGeometry(0.016, len, 5).translate(0, len / 2, 0), hair, p, [e.x, e.y, e.z]);
    }
    add(h, sphere([0.118, 0.135, 0.104], -PI, PI, 0, 0.95, 0.004, 0.01, undefined, 20, 6), hair); // under the hood
    // The hood: soft, dark, worn up with the face open; lined in your color, a real peak over the brow.
    const g = 1.05;
    const hood = makeHood([0.15, 0.16, 0.145], 0.08, 0, 0.03);
    hood(g, 2 * PI - g, 0, 2.5, 0, 0.018, under);
    hood(-g, g, 0, 0.75, 0, 0.018, under, 10, 5);
    hood(g, 2 * PI - g, 0.05, 2.45, -0.02, 0, fabric);
    hood(-g, g, 0.05, 0.72, -0.02, 0, fabric, 10, 5);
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
  } else if (V === 'hollow') {
    // A hard tech mask: angular gunmetal face, a narrow black visor with a glowing ranging line, twin jaw
    // filters; a low helmet shell with field goggles pushed up on it.
    const jut = (a: number, t: number): V3 => [0.03 * Math.max(0, Math.cos(a)) ** 2 * Math.max(0, t - 1.5), -0.012 * Math.max(0, t - 1.9), 0];
    add(h, sphere([0.124, 0.138, 0.108], -1.45, 1.45, 0.95, 2.5, 0.01, 0.024, jut, 14, 8), gun);
    add(h, sphere([0.124, 0.138, 0.108], -1.1, 1.1, 1.35, 1.55, 0.03, 0.012, jut, 14, 2), mask); // visor
    add(h, sphere([0.124, 0.138, 0.108], -0.9, 0.9, 1.44, 1.47, 0.044, 0.004, jut, 12, 1), hot);
    for (const side of [-1, 1]) {
      const p: V3 = [hc[0] + 0.1, hc[1] - 0.075, hc[2] + side * 0.065];
      add(h, new THREE.CylinderGeometry(0.026, 0.026, 0.05, 12), rib, p, [side * 0.5, 0, 0.7]);
      add(h, new THREE.CylinderGeometry(0.02, 0.02, 0.054, 12), under, p, [side * 0.5, 0, 0.7]);
    }
    for (let k = -1; k <= 1; k++) add(h, sphere([0.124, 0.138, 0.108], k * 0.22 - 0.05, k * 0.22 + 0.05, 2.05, 2.35, 0.036, 0.006, jut, 2, 3), rib); // mouth grille
    // A ragged hood off the poncho, torn at the edge, the mask's visor line glowing out of the shadow.
    const g = 0.85;
    const hood = makeHood([0.16, 0.17, 0.155], 0.06, 0.18);
    hood(g, 2 * PI - g, 0, 2.5, 0, 0.016, dust);
    hood(-g, g, 0, 0.7, 0, 0.016, dust, 10, 5);
    hood(g, 2 * PI - g, 0.05, 2.45, -0.02, 0, under);
    hood(-g, g, 0.05, 0.68, -0.02, 0, under, 10, 5);
  } else {
    // Trench: a black rubber gas mask with two round glass eyes glowing your color, a snout with an exhale valve and a
    // filter can on the left cheek; a domed steel tin hat with a wide brim and a band in your color.
    // The mask makes the head an upright cylinder, the hat sits on it like a lid.
    add(h, patch((uu, vv, o) => {
      const a = lerp(-PI, PI, uu), y = lerp(0.15, -0.14, vv), ca = Math.cos(a);
      const f = y < -0.07 ? Math.sqrt(Math.max(0.2, 1 - ((-0.07 - y) / 0.075) ** 2)) : 1;
      const front = 0.022 * Math.max(0, ca) ** 2 * Math.min(1, Math.max(0, (0.05 - y) / 0.1));
      return [hc[0] + ((0.118 + o) * ca + front) * f, hc[1] + y, hc[2] + (0.108 + o) * Math.sin(a) * f];
    }, 28, 12, 0, 0.012, true), rubber);
    add(h, new THREE.CylinderGeometry(0.118, 0.118, 0.01, 28).scale(1, 1, 0.108 / 0.118), rubber, [hc[0], hc[1] + 0.148, hc[2]]);
    // Big round eyes in chrome rims that stand proud of the face, so they show under the brim from above.
    for (const s of [-1, 1]) {
      const e: V3 = [hc[0] + 0.135, hc[1] + 0.022, hc[2] + s * 0.05];
      const r: V3 = [0, -s * 0.42, -0.25];
      add(h, new THREE.CylinderGeometry(0.042, 0.044, 0.036, 20).rotateZ(PI / 2), chrome, e, r); // lens rim
      add(h, new THREE.CylinderGeometry(0.034, 0.034, 0.04, 20).rotateZ(PI / 2), glow, e, r);
      add(h, new THREE.CylinderGeometry(0.014, 0.014, 0.042, 10).rotateZ(PI / 2), hot, e, r);
    }
    // A long snout running forward and down into a big filter can: the gas-mask silhouette.
    const snout: V3 = [hc[0] + 0.15, hc[1] - 0.06, hc[2]];
    const sr: V3 = [0, 0, PI / 2 + 0.75];
    add(h, new THREE.CylinderGeometry(0.03, 0.04, 0.07, 16), rubber, snout, sr);
    for (const d of [-0.02, 0, 0.02]) add(h, new THREE.CylinderGeometry(0.039, 0.039, 0.008, 16).translate(0, d, 0), rib, snout, sr); // ribbing
    const can: V3 = [hc[0] + 0.195, hc[1] - 0.105, hc[2]];
    add(h, new THREE.CylinderGeometry(0.052, 0.052, 0.075, 18), gun, can, sr);
    add(h, new THREE.CylinderGeometry(0.054, 0.054, 0.016, 18), paint, can, sr); // band in your color
    add(h, new THREE.CylinderGeometry(0.044, 0.044, 0.08, 18), chrome, can, sr); // end caps
    for (let k = -1; k <= 1; k++) add(h, rbox(0.006, 0.006, 0.07, 0.002), rib, [can[0] + 0.03, can[1] - 0.026, can[2] + k * 0.0], [0, 0, 0.75 + k * 0.6]); // grille
    // A small second filter on the left cheek.
    const can2: V3 = [hc[0] + 0.09, hc[1] - 0.075, hc[2] - 0.09];
    const cr: V3 = [0.5, 0.6, 1.0];
    add(h, new THREE.CylinderGeometry(0.032, 0.032, 0.05, 14), gun, can2, cr);
    add(h, new THREE.CylinderGeometry(0.034, 0.034, 0.01, 14), rib, can2, cr);
    // The tin hat.
    const lift = (): V3 => [-0.012, 0.092, 0];
    add(h, sphere([0.178, 0.165, 0.172], -PI, PI, 0, 1.38, 0, 0.012, lift, 28, 8), gun);
    add(h, sphere([0.178, 0.165, 0.172], -PI, PI, 1.12, 1.28, 0.012, 0.006, lift, 28, 1), paint); // band in your color
    add(h, patch((uu, vv, o) => {
      const a = lerp(-PI, PI, uu), k = vv;
      const rx = lerp(0.17, Math.cos(a) > 0 ? lerp(0.23, 0.205, Math.cos(a)) : 0.23, k), rz = lerp(0.165, 0.222, k);
      return [hc[0] - 0.012 + rx * Math.cos(a), hc[1] + 0.13 - 0.024 * k * k + o, hc[2] + rz * Math.sin(a)];
    }, 32, 3, 0, 0.008, true), gun); // the wide brim
    add(h, ball(0.012, 0.008, 0.012, 8, 6), gun, [hc[0] - 0.012, hc[1] + 0.26, hc[2]]); // vent knob
    // Mask straps disappearing under the hat, and the neck covered by the scarf.
    for (const s of [-1, 1]) add(h, sphere([0.124, 0.138, 0.108], s > 0 ? 1.1 : -2.0, s > 0 ? 2.0 : -1.1, 1.2, 1.26, 0.006, 0.004, undefined, 8, 1), leather);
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
    } else if (V === 'trench') {
      // Grey fatigues, steel knee pads, a holster on the right thigh; the coat's skirt panel hangs from the thigh.
      add(leg.hip, shaped(TY, TRr.map((x) => x * 1.1), -T, 0, 0, 0), fatigue);
      add(leg.knee, shaped(CY, CR.map((x) => x * 1.06), -SH + 0.05, -0.01, 0, 0), fatigue);
      add(leg.knee, patch((uu, vv, o) => { const a = lerp(-1.2, 1.2, uu), t = lerp(0.3, 2.3, vv), rr = 0.08 + o; return [0.01 + rr * Math.sin(t) * Math.cos(a), rr * 1.1 * Math.cos(t), rr * Math.sin(t) * Math.sin(a)]; }, 10, 6, 0.008, 0.03), gun);
      if (side > 0) { add(leg.hip, rbox(0.085, 0.15, 0.05, 0.014), leather, [0.01, -0.22, 0.115]); add(leg.hip, rbox(0.04, 0.05, 0.03, 0.008), gun, [0.02, -0.12, 0.12]); }
      else add(leg.hip, rbox(0.07, 0.1, 0.05, 0.012), leather, [0.0, -0.2, -0.11]);
      for (const [off, th, mat] of [[0, 0.012, coat], [-0.012, 0.004, fabric]] as [number, number, THREE.Material][]) {
        add(leg.hip, patch((uu, vv, o) => {
          const a = side * lerp(0.8, PI + 0.85, uu), y = lerp(0.04, -T - 0.14, vv), k = vv;
          const r = lerp(0.145, 0.2, k) * (1 + 0.035 * Math.sin(a * 6) * k) + o;
          return [r * Math.cos(a) - 0.01, y, r * Math.sin(a) + side * 0.012];
        }, 16, 10, off, th), mat);
      }
    } else {
      add(leg.hip, shaped(TY, TRr, -T, 0, 0, 0), under);
      add(leg.knee, shaped(CY, CR, -SH + 0.02, -0.01, 0, 0), under);
      // Worn cargo pants, a knee pad and (right leg) a drop-leg holster.
      add(leg.hip, shaped(TY, TRr.map((x) => x * 1.1), -T, 0, 0, 0), rib);
      add(leg.knee, patch((uu, vv, o) => { const a = lerp(-1.2, 1.2, uu), t = lerp(0.3, 2.3, vv), rr = 0.08 + o; return [0.01 + rr * Math.sin(t) * Math.cos(a), rr * 1.1 * Math.cos(t), rr * Math.sin(t) * Math.sin(a)]; }, 10, 6, 0.008, 0.03), gun);
      if (side > 0) { add(leg.hip, rbox(0.08, 0.14, 0.05, 0.012), under, [0.0, -0.22, 0.11]); add(leg.hip, rbox(0.02, 0.1, 0.055, 0.004), dust, [0.0, -0.2, 0.112]); }
      add(leg.knee, shaped(CY, CR.map((x) => x * 1.06), -SH + 0.04, -0.05, 0.004, 0.012), rib);
    }
    // Boots
    if (V === 'trench') {
      // Big laced brown leather boots.
      add(leg.ankle, taper(0.068, 0.074, 0.17, 16), leather, [-0.005, 0.05, 0]);
      add(leg.ankle, rbox(0.25, 0.085, 0.13, 0.034), leather, [0.05, -0.032, 0]);
      add(leg.ankle, rbox(0.1, 0.06, 0.132, 0.026), leather, [0.12, -0.03, 0]);
      for (let k = 0; k < 4; k++) add(leg.ankle, rbox(0.006, 0.006, 0.05, 0.002), rib, [0.06 - k * 0.012, 0.0 + k * 0.035, 0]);
    } else {
      add(leg.ankle, taper(0.06, 0.066, 0.13, 16), V === 'static' ? under : gun, [-0.005, 0.03, 0]);
      add(leg.ankle, rbox(0.24, 0.08, 0.12, 0.03), under, [0.05, -0.035, 0]);
      add(leg.ankle, rbox(0.09, 0.05, 0.122, 0.02), V === 'hollow' ? gun : paint, [0.12, -0.03, 0]);
    }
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
    const cyberArm = V === 'static' && i === 1; // the whole left arm
    if (cyberArm) {
      // Bare cybernetic arm: slim black alloy segments, chrome rods, glowing joints.
      ua(-UA / 2, UA / 2, 0, 0, alloy, 0.78);
      fa(-FA / 2, FA / 2, 0, 0, alloy, 0.8);
      for (const k of [-1, 1]) armKit.add(fore, new THREE.CylinderGeometry(0.008, 0.008, FA * 0.8, 8), chrome, [k * 0.02, 0, 0.045]);
      ua(-0.1, 0.12, 0.004, 0.012, gun, 0.86);
      for (const y of [-0.08, 0.0, 0.08]) ua(y, y + 0.012, 0.018, 0.004, glow, 0.86);
      fa(-0.1, 0.1, 0.004, 0.012, gun, 0.86);
      for (const y of [-0.06, 0.02, 0.1]) fa(y, y + 0.012, 0.018, 0.004, glow, 0.86);
      armKit.add(elbow, ball(0.05, 0.05, 0.05, 14, 10), alloy);
      armKit.add(elbow, ball(0.026, 0.026, 0.026, 10, 8), hot, [0, 0, 0.04]);
      armKit.add(hand, ball(0.05, 0.044, 0.05, 14, 10), alloy);
      armKit.add(hand, ball(0.034, 0.024, 0.044, 10, 6), chrome, [0.024, 0.024, 0]);
    } else {
      const sleeve = V === 'trench' ? coat : under;
      if (V === 'static') { ua(-UA / 2, UA / 2, 0, 0, skin, 0.95); ua(0.02, UA / 2, 0.004, 0, under, 1.05); } // short sleeve, bare arm
      else ua(-UA / 2, UA / 2, 0, 0, sleeve);
      if (V === 'static') { fa(-FA / 2, FA / 2, 0, 0, skin, 0.92); fa(-FA / 2, -0.08, 0.004, 0, under, 0.95); } // forearm + fingerless glove cuff
      else if (V === 'trench') { fa(-FA / 2, FA / 2, 0, 0, fatigue); fa(0.04, FA / 2, 0.004, 0.012, coat, 1.12); }
      else fa(-FA / 2, FA / 2, 0, 0, sleeve);
      if (V === 'bramble') { ua(-0.06, 0.1, 0.012, 0.026, paint); fa(-0.12, 0.15, 0.014, 0.03, paint); fa(0.12, 0.16, 0.03, 0.016, gun); fa(-0.02, -0.008, 0.032, 0.004, glow); }
      else if (V === 'trench') {
        // Steel forearm guards with a stripe of your color; a leather strap round the coat sleeve.
        fa(-FA / 2 + 0.03, 0.06, 0.012, 0.03, gun);
        fa(-0.02, 0.005, 0.042, 0.004, paint);
        ua(-0.02, 0.01, 0.008, 0.01, leather);
        if (i === 1) ua(-0.1, -0.04, 0.008, 0.008, fabric); // an armband in your color on the left arm
      }
      else if (V === 'hollow') { for (let k = 0; k < 3; k++) fa(-0.12 + k * 0.08, -0.07 + k * 0.08, 0.008 + k * 0.002, 0.016, sand); fa(0.12, 0.17, 0.014, 0.016, gun); ua(-0.02, 0.12, 0.008, 0.016, rib); }
      armKit.add(elbow, ball(V === 'static' ? 0.05 : 0.064, V === 'static' ? 0.05 : 0.064, V === 'static' ? 0.05 : 0.064, 14, 10), V === 'static' ? skin : V === 'hollow' ? rib : V === 'trench' ? coat : gun);
      armKit.add(hand, ball(0.054, 0.048, 0.054, 14, 10), V === 'trench' ? leather : under);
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
      dust.color.copy(dustTint(hex)); dust.emissive.copy(cc);
      holo.color.copy(cc); holo.emissive.copy(cc);
      glow.color.copy(cc); glow.emissive.copy(cc);
      hot.color.copy(new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.55)); hot.emissive.copy(cc);
    },
    setEnvironment(tex) { for (const mat of envMats) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}
