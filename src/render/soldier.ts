import * as THREE from 'three';
import { Kit, plate, frontPlate, lathe, taper, alongX, box, ball, cable, type P2, type CyberArm } from './cyber';

/**
 * Human cyber soldier looks (F2 'Body'): a broad, grizzled soldier in a team-color field jacket,
 * a plate carrier with pouches, cargo pants, gloves and boots, with light cyber augments.
 *   vanguard: gray crop, a lower-face mask and a glowing visor band, a cyber left forearm, radio pack.
 *   ranger:   dark hair, a respirator with twin filters and glowing round goggles, a shoulder pad.
 *   cyborg:   a metal jaw plate and one glowing cyber eye, a full cyber left arm.
 * Smooth shaded (cloth and skin), merged per bone and material like the other looks.
 * Model space as in character.ts: +X forward, +Y up, +Z the character's right.
 */
export type SoldierVariant = 'vanguard' | 'ranger' | 'cyborg';

export interface SoldierLook {
  parts: THREE.Object3D[];
  arms: CyberArm[]; // [right, left]
  flash: { mat: THREE.MeshStandardMaterial; base: number; shimmer: number }[];
  glow: THREE.MeshStandardMaterial;
  recolor(hex: number): void;
  setEnvironment(tex: THREE.Texture | null): void;
}

export function buildSoldier(variant: SoldierVariant, color: number, bones: {
  model: THREE.Object3D; upper: THREE.Object3D; head: THREE.Object3D; neckY: number;
  legs: { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D }[];
  upperArm: number; foreArm: number; hipY: number; thigh: number; shin: number; shoulderY: number;
}): SoldierLook {
  const c = new THREE.Color(color);
  // Jacket: the team color, a little dusty so it reads as worn fabric.
  const jacketTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x45423d), 0.5);
  const jacket = new THREE.MeshStandardMaterial({ color: jacketTint(color), roughness: 0.88, metalness: 0.02, emissive: c, emissiveIntensity: 0.03, side: THREE.DoubleSide, envMapIntensity: 0.25 });
  // Trim (collar, cuffs, hem band, shoulder yokes): a deeper shade of the jacket.
  const trimTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x1e1d1b), 0.82);
  const trim = new THREE.MeshStandardMaterial({ color: trimTint(color), roughness: 0.85, metalness: 0.04, side: THREE.DoubleSide, envMapIntensity: 0.25 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.9, metalness: 0.02, envMapIntensity: 0.2 });
  const vest = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.75, metalness: 0.1, envMapIntensity: 0.3 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x1d1c1b, roughness: 0.6, metalness: 0.05, envMapIntensity: 0.4 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x6a707a, roughness: 0.3, metalness: 0.9, envMapIntensity: 1 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xb98563, roughness: 0.7, metalness: 0, envMapIntensity: 0.2 });
  const hair = new THREE.MeshStandardMaterial({ color: variant === 'vanguard' ? 0x9a9894 : 0x2b241e, roughness: 0.95, metalness: 0, envMapIntensity: 0.1 });
  const glow = new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 1.5 });
  const hotTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.55);
  const hot = new THREE.MeshStandardMaterial({ color: hotTint(color), roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 2.6 });
  glow.userData.noShadow = hot.userData.noShadow = true;
  const envMats = [jacket, trim, pants, vest, leather, metal, skin, hair];

  const kit = new Kit();
  const { model: m, upper: u, head: h, neckY: NY } = bones;
  const S = bones.shoulderY;
  const hy = 1.69 - NY;
  const V = variant;
  const sph = (rx: number, ry: number, rz: number) => ball(rx, ry, rz, 16, 12);

  // ================= torso: jacket, plate carrier, belt =================
  kit.add(u, taper(0.142, 0.13, 0.17, 16), jacket, [0, 1.09, 0]); // abdomen (narrow waist under a broad chest)
  kit.add(u, taper(0.27, 0.165, 0.33, 18).scale(0.7, 1, 1), jacket, [0, 1.33, 0]); // chest, broad at the shoulders
  kit.add(u, taper(0.11, 0.26, 0.09, 18).scale(0.72, 1, 1), jacket, [0, 1.535, 0]); // shoulder slope
  for (const side of [-1, 1]) {
    kit.add(u, sph(0.1, 0.095, 0.1), jacket, [-0.005, S + 0.04, side * 0.255]); // deltoids
    // shoulder yoke: a darker panel over the top of each shoulder, with a team glow chevron on the left one
    kit.add(u, new THREE.SphereGeometry(0.104, 14, 6, 0, Math.PI * 2, 0, 0.9), trim, [-0.005, S + 0.042, side * 0.255], [side * 0.5, 0, 0]);
  }
  for (const dz of [0, 0.022]) kit.add(u, box(0.05, 0.006, 0.012), glow, [0.0, S + 0.125, -0.31 + dz], [-0.5, 0, 0]); // chevron
  // Stand collar, open at the front.
  kit.add(u, new THREE.CylinderGeometry(0.095, 0.08, 0.095, 18, 1, true, Math.PI / 2 + 0.55, Math.PI * 2 - 1.1), trim, [-0.012, 1.6, 0]);
  kit.add(u, box(0.006, 0.3, 0.012), leather, [0.17, 1.22, 0.02], [0, 0, -0.17]); // zipper (shows under the carrier)
  // Jacket hem over the hips (rides the pelvis).
  kit.add(m, new THREE.CylinderGeometry(0.152, 0.178, 0.16, 18, 1, true), jacket, [0, bones.hipY + 0.05, 0]);
  kit.add(m, new THREE.CylinderGeometry(0.179, 0.182, 0.025, 18, 1, true), trim, [0, bones.hipY - 0.025, 0]); // hem band
  kit.add(m, taper(0.158, 0.162, 0.035, 18), leather, [0, bones.hipY + 0.1, 0]); // belt
  kit.add(m, box(0.012, 0.03, 0.04), metal, [0.16, bones.hipY + 0.1, 0]); // buckle
  for (const side of [-1, 1]) kit.add(m, box(0.06, 0.07, 0.05), vest, [-0.1, bones.hipY + 0.08, side * 0.12], [0, side * 0.6, 0]); // belt pouches
  // Plate carrier: front and back plates, shoulder straps, magazine pouches, a team glow tag.
  const carrier: P2[] = [[-0.15, 0.2], [-0.075, 0.2], [-0.04, 0.165], [0.04, 0.165], [0.075, 0.2], [0.15, 0.2], [0.175, -0.19], [-0.175, -0.19]];
  kit.add(u, frontPlate(carrier, 0.06, 0.012), vest, [0.17, 1.27, 0], [0, 0, -0.16]);
  // Side panels of the carrier wrapping under the arms.
  for (const side of [-1, 1]) kit.add(u, box(0.3, 0.22, 0.03), vest, [0.0, 1.2, side * 0.175], [side * 0.06, 0, 0]);
  kit.add(u, plate([[-0.03, 0.17], [0.03, 0.17], [0.035, -0.18], [-0.035, -0.18]], 0.34, 0.01), vest, [-0.185, 1.28, 0]);
  for (const side of [-1, 1]) kit.add(u, cable([[0.17, 1.44, 0], [0.1, 1.53, 0], [0, 1.565, 0], [-0.11, 1.53, 0], [-0.18, 1.44, 0]], 0.016, 12), vest, [0, 0, side * 0.135], [0, 0, 0], [1, 1, 2.4]); // padded straps over the shoulders
  for (const z of [-0.085, 0, 0.085]) kit.add(u, box(0.055, 0.1, 0.072), vest, [0.215, 1.15, z], [0, 0, -0.13]); // mag pouches
  for (const z of [-0.085, 0, 0.085]) kit.add(u, box(0.06, 0.024, 0.076), leather, [0.222, 1.205, z], [0, 0, -0.13]); // pouch flaps
  kit.add(u, box(0.035, 0.06, 0.05), leather, [0.225, 1.38, 0.09], [0, 0, -0.13]); // radio pouch
  kit.add(u, box(0.008, 0.012, 0.1), glow, [0.222, 1.38, -0.04], [0, 0, -0.13]); // glow tag across the chest
    if (V === 'vanguard') {
    // Radio pack with a whip antenna.
    kit.add(u, box(0.08, 0.17, 0.15), vest, [-0.235, 1.3, 0.02]);
    kit.add(u, box(0.006, 0.05, 0.03), glow, [-0.276, 1.34, 0.05]);
    kit.add(u, taper(0.004, 0.008, 0.42, 5), metal, [-0.25, 1.58, -0.04], [0.08, 0, 0.12]);
  } else {
    // Hydration pack / battery on the back.
    kit.add(u, box(0.07, 0.22, 0.17), vest, [-0.23, 1.32, 0]);
    kit.add(u, box(0.006, 0.14, 0.012), glow, [-0.267, 1.32, 0]);
  }
  if (V === 'ranger') {
    // A hard pad on the left shoulder.
    kit.add(u, plate([[-0.1, 0], [0.1, 0], [0.08, 0.03], [-0.08, 0.03]], 0.13, 0.01), vest, [0, S + 0.1, -0.29], [-0.55, 0, 0]);
    kit.add(u, box(0.12, 0.006, 0.01), glow, [0, S + 0.13, -0.31], [-0.55, 0, 0]);
  }

  // ================= head =================
  kit.add(u, taper(0.055, 0.065, 0.09, 14), skin, [0.005, 1.585, 0]); // neck
  kit.add(h, sph(0.104, 0.124, 0.098), skin, [0.012, hy, 0]); // head
  for (const side of [-1, 1]) kit.add(h, sph(0.018, 0.03, 0.012), skin, [-0.005, hy - 0.005, side * 0.098]); // ears
  // Short hair: a cap over the crown and back, tilted back to show the forehead.
  kit.add(h, new THREE.SphereGeometry(0.113, 16, 8, 0, Math.PI * 2, 0, 1.35), hair, [0.004, hy + 0.012, 0], [0, 0, 0.18], [1.0, 1.14, 0.94]);
  if (V === 'vanguard') {
    // Lower-face mask with vents, and a glowing visor band in a dark frame over the eyes.
    kit.add(h, new THREE.SphereGeometry(0.11, 16, 8, Math.PI - 1.35, 2.7, 1.5, 0.95), leather, [0.016, hy - 0.004, 0], [0, 0, 0], [1.04, 1, 0.98]);
    for (const side of [-1, 1]) kit.add(h, alongX(new THREE.CylinderGeometry(0.018, 0.02, 0.025, 10)), metal, [0.1, hy - 0.055, side * 0.04], [0, side * -0.5, 0]);
    kit.add(h, new THREE.TorusGeometry(0.108, 0.016, 5, 20, 2.2).rotateX(Math.PI / 2).rotateY(1.1), leather, [0.012, hy + 0.03, 0], [0, 0, -0.05], [1.03, 1.3, 1.0]);
    kit.add(h, new THREE.TorusGeometry(0.122, 0.009, 5, 20, 2.0).rotateX(Math.PI / 2).rotateY(1.0), hot, [0.012, hy + 0.03, 0], [0, 0, -0.05], [1.03, 1.35, 1.0]);
  } else if (V === 'ranger') {
    // Respirator: a snout with two filter canisters, and round glowing goggles on a strap.
    kit.add(h, new THREE.SphereGeometry(0.108, 16, 8, Math.PI - 1.25, 2.5, 1.55, 0.9), leather, [0.018, hy - 0.006, 0]);
    kit.add(h, alongX(new THREE.CylinderGeometry(0.03, 0.04, 0.05, 10)), vest, [0.11, hy - 0.055, 0]);
    for (const side of [-1, 1]) kit.add(h, alongX(new THREE.CylinderGeometry(0.026, 0.026, 0.045, 12)), metal, [0.09, hy - 0.07, side * 0.06], [0, side * -0.7, -0.35]);
    kit.add(h, new THREE.TorusGeometry(0.107, 0.009, 4, 22).rotateX(Math.PI / 2), leather, [0.008, hy + 0.03, 0]); // strap
    for (const side of [-1, 1]) {
      kit.add(h, alongX(new THREE.CylinderGeometry(0.03, 0.032, 0.03, 14)), metal, [0.1, hy + 0.03, side * 0.042], [0, side * -0.25, 0]);
      kit.add(h, alongX(new THREE.CylinderGeometry(0.022, 0.022, 0.006, 14)), hot, [0.116, hy + 0.03, side * 0.046], [0, side * -0.25, 0]);
    }
  } else {
    // Cyborg: a metal jaw plate, one glowing cyber eye in a temple plate, a normal left eye.
    kit.add(h, new THREE.SphereGeometry(0.11, 16, 8, Math.PI - 1.3, 2.6, 1.55, 0.95), metal, [0.016, hy - 0.006, 0]);
    for (const y of [-0.05, -0.07]) kit.add(h, box(0.008, 0.006, 0.07), leather, [0.122, hy + y, 0]);
    kit.add(h, box(0.006, 0.006, 0.05), glow, [0.11, hy - 0.03, 0.05], [0, -0.6, 0]); // glow seam at the jaw hinge
    kit.add(h, new THREE.SphereGeometry(0.112, 10, 6, Math.PI + 0.05, 1.0, 0.95, 0.75), metal, [0.012, hy, 0]); // right temple plate
    kit.add(h, alongX(new THREE.CylinderGeometry(0.02, 0.024, 0.02, 12)), metal, [0.1, hy + 0.03, 0.04]);
    kit.add(h, alongX(new THREE.CylinderGeometry(0.015, 0.015, 0.006, 12)), hot, [0.111, hy + 0.03, 0.04]);
    kit.add(h, sph(0.012, 0.01, 0.014), leather, [0.105, hy + 0.03, -0.04]); // left eye
    kit.add(h, box(0.012, 0.008, 0.04), hair, [0.106, hy + 0.05, -0.04], [0, 0, -0.2]); // brow
  }
  kit.add(h, box(0.02, 0.012, 0.12), hair, [0.1, hy + 0.058, 0], [0, 0, -0.3]); // brow ridge shadow

  // ================= legs: cargo pants, knee pads, boots =================
  for (const [i, leg] of bones.legs.entries()) {
    const side = i === 0 ? -1 : 1;
    const T = bones.thigh, SH = bones.shin;
    kit.add(leg.hip, sph(0.085, 0.07, 0.085), pants);
    kit.add(leg.hip, taper(0.072, 0.092, T - 0.02, 16), pants, [0, -T / 2, 0]);
    kit.add(leg.hip, box(0.08, 0.1, 0.035), pants, [0.0, -0.22, side * 0.088], [side * 0.08, 0, 0]); // cargo pocket
    if (side > 0) {
      kit.add(leg.hip, box(0.06, 0.13, 0.04), leather, [0.01, -0.12, side * 0.1], [side * 0.1, 0, 0]); // thigh holster
      kit.add(leg.hip, box(0.04, 0.008, 0.05), leather, [0.01, -0.05, side * 0.09]);
    }
    kit.add(leg.knee, sph(0.07, 0.07, 0.07), pants);
    kit.add(leg.knee, plate([[0.035, 0.05], [0.09, 0.03], [0.1, -0.03], [0.075, -0.075], [0.04, -0.06]], 0.1, 0.012), vest); // knee pad
    kit.add(leg.knee, box(0.004, 0.006, 0.05), glow, [0.1, 0.0, 0]);
    kit.add(leg.knee, taper(0.06, 0.074, SH - 0.1, 16), pants, [0, -SH / 2 + 0.03, 0]);
    // Boot: shaft, upper, sole.
    kit.add(leg.ankle, taper(0.062, 0.066, 0.13, 14), leather, [-0.005, 0.02, 0]);
    kit.add(leg.ankle, plate([[-0.07, -0.05], [0.08, -0.05], [0.17, -0.052], [0.165, -0.015], [0.08, 0.02], [0.03, 0.05], [-0.06, 0.05]], 0.11, 0.012), leather);
    kit.add(leg.ankle, plate([[-0.08, -0.075], [0.18, -0.075], [0.185, -0.05], [-0.075, -0.05]], 0.12, 0.006), vest);
  }

  // ================= arms =================
  const UA = bones.upperArm, FA = bones.foreArm;
  const arms: CyberArm[] = [];
  const armKit = new Kit();
  for (let i = 0; i < 2; i++) {
    const left = i === 1;
    const upper = new THREE.Group(); upper.userData.len = UA;
    const fore = new THREE.Group(); fore.userData.len = FA;
    const elbow = new THREE.Group(), hand = new THREE.Group();
    const cyberUpper = left && V === 'cyborg';
    const cyberFore = left && V !== 'ranger';
    if (cyberUpper) {
      armKit.add(upper, taper(0.048, 0.058, UA, 10), metal);
      armKit.add(upper, lathe([[0.001, -0.1], [0.064, -0.1], [0.066, 0.02], [0.055, 0.05], [0.001, 0.05]], 10), leather);
      armKit.add(upper, box(0.004, 0.2, 0.012), glow, [0.06, 0, 0]);
    } else {
      armKit.add(upper, taper(0.06, 0.072, UA, 16), jacket); // sleeve
    }
    if (cyberFore) {
      // Cyber forearm: sleeve pushed up to the elbow, metal underneath with glowing seams.
      armKit.add(fore, lathe([[0.001, -0.18], [0.066, -0.18], [0.07, -0.12], [0.062, -0.1], [0.001, -0.1]], 16), trim); // rolled sleeve
      armKit.add(fore, taper(0.044, 0.055, FA - 0.1, 10), metal, [0, 0.02, 0]);
      for (const y of [-0.04, 0.06]) armKit.add(fore, new THREE.TorusGeometry(0.054, 0.005, 4, 14).rotateX(Math.PI / 2), glow, [0, y, 0]);
      armKit.add(fore, box(0.012, 0.18, 0.024), leather, [0.045, 0.0, 0]);
    } else {
      armKit.add(fore, taper(0.054, 0.064, FA - 0.06, 16), jacket, [0, -0.03, 0]); // sleeve
      armKit.add(fore, lathe([[0.001, 0.09], [0.064, 0.09], [0.066, 0.13], [0.001, 0.13]], 14), trim); // cuff
    }
    armKit.add(fore, taper(0.044, 0.05, 0.06, 12), leather, [0, 0.15, 0]); // glove wrist
    armKit.add(elbow, sph(0.062, 0.062, 0.062), cyberUpper ? metal : vest); // elbow pad
    armKit.add(hand, sph(0.052, 0.046, 0.05), leather);
    for (const o of [upper, fore, elbow, hand]) u.add(o);
    arms.push({ upper, fore, elbow, hand });
  }
  armKit.build(() => {});

  const parts: THREE.Object3D[] = [];
  kit.build((mesh) => parts.push(mesh));
  for (const a of arms) parts.push(a.upper, a.fore, a.elbow, a.hand);
  return {
    parts, arms, glow,
    flash: [{ mat: jacket, base: 0.03, shimmer: 0.3 }, { mat: glow, base: 1.5, shimmer: 1 }, { mat: hot, base: 2.6, shimmer: 1 }],
    recolor(hex: number) {
      const cc = new THREE.Color(hex);
      jacket.color.copy(jacketTint(hex)); jacket.emissive.copy(cc);
      trim.color.copy(trimTint(hex));
      glow.color.copy(cc); glow.emissive.copy(cc);
      hot.color.copy(hotTint(hex)); hot.emissive.copy(cc);
    },
    setEnvironment(tex) { for (const mat of envMats) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}
