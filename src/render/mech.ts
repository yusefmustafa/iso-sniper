import * as THREE from 'three';
import { Kit, plate, frontPlate, lathe, taper, alongX, alongZ, box, ball, ring, cable, type V3, type P2, type CyberArm } from './cyber';

/**
 * Heavy armored sniper looks, built over the Tactical body (F2 'Body'): hard plates, a helmet
 * instead of a hood, no cloth. Three variants to compare:
 *   heavy:  Juggernaut. Thick chest plate, big boxy layered pauldrons, a heavy helmet with a wide visor slit.
 *   mech:   Monocle. Stepped shoulder blocks, exposed pistons, a round helmet with one big glowing sniper lens.
 *   exo:    Exo frame. The plate carrier stays, with an exoskeleton (spine rail, leg struts) and a wraparound visor.
 * Everything is faceted (flat shaded) to match the Tactical body, and merged per bone and material.
 * Model space as in character.ts: +X forward, +Y up, +Z the character's right.
 */
export type MechVariant = 'heavy' | 'mech' | 'exo';

export interface MechLook {
  parts: THREE.Object3D[];
  arms: CyberArm[]; // [right, left]
  flash: { mat: THREE.MeshStandardMaterial; base: number; shimmer: number }[];
  glow: THREE.MeshStandardMaterial;
  recolor(hex: number): void;
  setEnvironment(tex: THREE.Texture | null): void;
}

export function buildMech(variant: MechVariant, color: number, bones: {
  model: THREE.Object3D; upper: THREE.Object3D; head: THREE.Object3D; neckY: number;
  legs: { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D }[];
  upperArm: number; foreArm: number; hipY: number; thigh: number; shin: number; shoulderY: number;
}): MechLook {
  const c = new THREE.Color(color);
  // Plates: a touch more saturated than the Tactical body's muted tint, so the armor carries the team color.
  const plateTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x3a4048), variant === 'exo' ? 0.4 : 0.28);
  const armor = new THREE.MeshStandardMaterial({ color: plateTint(color), roughness: 0.55, metalness: 0.3, flatShading: true, emissive: c, emissiveIntensity: 0.04, envMapIntensity: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.62, metalness: 0.4, flatShading: true, envMapIntensity: 0.5 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x565c66, roughness: 0.32, metalness: 0.85, flatShading: true, envMapIntensity: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x07090c, roughness: 0.1, metalness: 0.9, envMapIntensity: 1.2 });
  const glow = new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 1.5 });
  const hotTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.55);
  const hot = new THREE.MeshStandardMaterial({ color: hotTint(color), roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 2.6 });
  glow.userData.noShadow = hot.userData.noShadow = true;
  const envMats = [armor, dark, metal, glass];

  const kit = new Kit();
  const { model: m, upper: u, head: h, neckY: NY } = bones;
  const S = bones.shoulderY;
  const hy = 1.69 - NY;
  const heavy = variant === 'heavy', mech = variant === 'mech', exo = variant === 'exo';
  const facet = (rx: number, ry: number, rz: number, w = 8, hh = 6) => ball(rx, ry, rz, w, hh);

  // ================= torso =================
  if (!exo) {
    // Chest: one thick plate wrapping the front, wider than the shoulders' Tactical chest.
    const chest: P2[] = [[-0.21, 0.12], [0.21, 0.12], [0.255, 0.03], [0.2, -0.08], [0.1, -0.145], [-0.1, -0.145], [-0.2, -0.08], [-0.255, 0.03]];
    kit.add(u, frontPlate(chest, 0.06, 0.012), armor, [0.165, 1.37, 0], [0, 0, -0.2]);
    kit.add(u, plate([[-0.03, 0.15], [0.05, 0.12], [0.05, -0.14], [-0.03, -0.15]], 0.27, 0.012), dark, [-0.17, 1.34, 0]); // back plate
    if (heavy) {
      // two vent slits across the chest
      for (const y of [1.335, 1.3]) { kit.add(u, box(0.012, 0.016, 0.12), dark, [0.206, y, 0], [0, 0, -0.2]); kit.add(u, box(0.006, 0.006, 0.1), glow, [0.213, y, 0], [0, 0, -0.2]); }
      // chest side plates (lats)
      for (const side of [-1, 1]) kit.add(u, plate([[-0.08, 0.06], [0.1, 0.07], [0.08, -0.1], [-0.06, -0.12]], 0.03, 0.006), dark, [0.02, 1.3, side * 0.2], [side * -0.12, 0, 0]);
    } else {
      // a round core in the middle of the chest
      kit.add(u, new THREE.CylinderGeometry(0.05, 0.05, 0.03, 8).rotateZ(Math.PI / 2), metal, [0.205, 1.33, 0], [0, 0, -0.2]);
      kit.add(u, new THREE.CylinderGeometry(0.033, 0.033, 0.03, 12).rotateZ(Math.PI / 2), hot, [0.212, 1.33, 0], [0, 0, -0.2]);
    }
    // Ab plates: two rows, dark.
    for (let row = 0; row < 2; row++) for (const side of [-1, 1]) {
      kit.add(u, frontPlate([[0.01, 0.028], [0.085, 0.026], [0.08, -0.028], [0.01, -0.03]].map(([x, y]) => [x * side, y] as P2), 0.03, 0.006), dark, [0.12, 1.15 - row * 0.065, 0], [0, side * -0.3, 0]);
    }
    // High armored collar.
    kit.add(u, taper(0.115, 0.165, 0.075, 8).scale(0.85, 1, 1), dark, [-0.01, 1.565, 0]);
  } else {
    // Exo: the plate carrier stays; add a lighter chest plate and the exoskeleton frame.
    kit.add(u, frontPlate([[-0.13, 0.09], [0.13, 0.09], [0.15, 0.0], [0.09, -0.1], [-0.09, -0.1], [-0.15, 0.0]], 0.035, 0.008), armor, [0.18, 1.36, 0], [0, 0, -0.18]);
    kit.add(u, box(0.006, 0.006, 0.12), glow, [0.2, 1.4, 0], [0, 0, -0.18]);
    // spine rail with vertebrae, up from the belt to the neck
    kit.add(u, box(0.03, 0.42, 0.04), metal, [-0.205, 1.32, 0], [0, 0, 0.05]);
    for (let i = 0; i < 6; i++) kit.add(u, box(0.05, 0.03, 0.09), dark, [-0.21 + i * 0.003, 1.14 + i * 0.07, 0], [0, 0, 0.05]);
    // shoulder frame: a bar across the back to each shoulder
    for (const side of [-1, 1]) kit.add(u, cable([[-0.2, 1.48, 0], [-0.17, 1.5, side * 0.15], [-0.06, 1.5, side * 0.27]], 0.016, 8), metal);
    kit.add(u, taper(0.1, 0.13, 0.05, 8), dark, [-0.01, 1.575, 0]); // collar
  }
  // Back: a power pack with glowing cell windows (heavy, mech), or a slim battery (exo).
  if (heavy || mech) {
    kit.add(u, box(0.12, 0.3, 0.24), dark, [-0.24, 1.33, 0]);
    kit.add(u, box(0.02, 0.24, 0.18), metal, [-0.305, 1.33, 0]);
    for (const side of [-1, 1]) kit.add(u, box(0.008, 0.18, 0.02), glow, [-0.318, 1.33, side * 0.045]);
    if (heavy) for (const side of [-1, 1]) kit.add(u, alongZ(new THREE.CylinderGeometry(0.045, 0.045, 0.06, 8)).rotateX(Math.PI / 2), metal, [-0.24, 1.25, side * 0.14]); // canisters
    if (mech) {
      for (let i = 0; i < 5; i++) kit.add(u, box(0.1, 0.008, 0.22), metal, [-0.24, 1.495 + i * 0.016, 0]); // radiator fins
      kit.add(u, taper(0.006, 0.01, 0.32, 5), metal, [-0.27, 1.62, -0.09]); // antenna mast
      kit.add(u, facet(0.014, 0.014, 0.014, 6, 4), hot, [-0.27, 1.78, -0.09]);
    }
  } else {
    kit.add(u, box(0.07, 0.2, 0.14), dark, [-0.24, 1.3, 0]);
    kit.add(u, box(0.006, 0.14, 0.016), glow, [-0.276, 1.3, 0]);
  }
  // Belt plate and hip armor.
  kit.add(m, taper(0.13, 0.14, 0.06, 10), metal, [0, bones.hipY + 0.11, 0]);
  kit.add(m, frontPlate([[-0.06, 0.03], [0.06, 0.03], [0.04, -0.09], [0, -0.12], [-0.04, -0.09]], 0.035, 0.008), exo ? dark : armor, [0.13, bones.hipY + 0.07, 0], [0, 0, -0.12]);
  kit.add(m, box(0.006, 0.012, 0.05), glow, [0.15, bones.hipY + 0.11, 0]);

  // ================= shoulders =================
  for (const side of [-1, 1]) {
    if (heavy) {
      // Big boxy pauldron, two layers, a glow line along the top.
      const tilt: V3 = [side * 0.3, 0, 0];
      kit.add(u, plate([[-0.15, -0.05], [0.13, -0.05], [0.16, 0.04], [0.1, 0.115], [-0.11, 0.115], [-0.17, 0.03]], 0.17, 0.012), armor, [0, S + 0.07, side * 0.3], tilt);
      kit.add(u, plate([[-0.13, -0.04], [0.11, -0.04], [0.13, 0.03], [-0.14, 0.03]], 0.1, 0.01), dark, [0, S - 0.02, side * 0.355], [side * 0.55, 0, 0]);
      kit.add(u, box(0.18, 0.008, 0.012), glow, [-0.005, S + 0.186, side * 0.334], tilt);
    } else if (mech) {
      // Stepped blocks: a thick upper block with a smaller one stacked on top, and an exposed actuator.
      kit.add(u, plate([[-0.13, -0.06], [0.12, -0.06], [0.13, 0.06], [-0.12, 0.07]], 0.14, 0.01), armor, [0, S + 0.06, side * 0.3], [side * 0.22, 0, 0]);
      kit.add(u, plate([[-0.09, 0], [0.08, 0], [0.07, 0.05], [-0.08, 0.05]], 0.1, 0.008), dark, [-0.01, S + 0.12, side * 0.31], [side * 0.22, 0, 0]);
      kit.add(u, box(0.12, 0.006, 0.012), glow, [-0.01, S + 0.175, side * 0.32], [side * 0.22, 0, 0]);
      kit.add(u, alongZ(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 8)), metal, [0, S + 0.01, side * 0.37]);
    } else {
      // Exo: a compact pad over the shoulder actuator.
      kit.add(u, facet(0.1, 0.075, 0.09), armor, [-0.005, S + 0.09, side * 0.285]);
      kit.add(u, alongZ(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 8)), metal, [0, S + 0.03, side * 0.35]);
      kit.add(u, alongZ(ring(0.03, 0.006, 10).rotateX(-Math.PI / 2)), glow, [0, S + 0.03, side * 0.372]);
    }
  }

  // ================= head (helmet; the Tactical head is hidden) =================
  kit.add(u, taper(0.05, 0.062, 0.09, 8), dark, [0, 1.585, 0]); // neck
  if (heavy) {
    kit.add(h, facet(0.138, 0.148, 0.128), armor, [0.005, hy + 0.012, 0]); // helmet
    kit.add(h, frontPlate([[-0.1, 0.03], [0.1, 0.03], [0.11, -0.04], [0.05, -0.115], [-0.05, -0.115], [-0.11, -0.04]], 0.05, 0.01), dark, [0.105, hy - 0.01, 0], [0, 0, -0.1]); // faceplate
    kit.add(h, box(0.03, 0.04, 0.215), dark, [0.12, hy + 0.028, 0]); // visor recess
    kit.add(h, box(0.012, 0.022, 0.19), hot, [0.135, hy + 0.028, 0]); // visor slit
    kit.add(h, box(0.09, 0.03, 0.25), armor, [0.09, hy + 0.068, 0], [0, 0, -0.28]); // brow
    for (const side of [-1, 1]) {
      kit.add(h, box(0.1, 0.095, 0.035), dark, [-0.005, hy, side * 0.135]); // ear block
      kit.add(h, box(0.03, 0.012, 0.006), glow, [0.01, hy + 0.01, side * 0.154]);
    }
    kit.add(h, box(0.22, 0.03, 0.035), dark, [-0.01, hy + 0.15, 0]); // crest
    kit.add(h, frontPlate([[-0.12, 0.02], [0.12, 0.02], [0.1, -0.06], [-0.1, -0.06]], 0.04, 0.008), dark, [-0.11, hy - 0.06, 0], [0, 0, 0.35]); // neck guard
  } else if (mech) {
    kit.add(h, facet(0.13, 0.14, 0.122, 10, 8), dark, [0.005, hy + 0.01, 0]); // helmet
    kit.add(h, new THREE.SphereGeometry(0.135, 10, 4, Math.PI - 1.4, 2.8, 0.15, 0.85), armor, [0.005, hy + 0.012, 0]); // crown plate
    // the sniper lens: a big round glowing eye over the right eye, in a heavy housing
    kit.add(h, alongX(new THREE.CylinderGeometry(0.05, 0.056, 0.05, 10)), metal, [0.115, hy + 0.01, 0.045]);
    kit.add(h, alongX(new THREE.CylinderGeometry(0.036, 0.036, 0.01, 14)), hot, [0.142, hy + 0.01, 0.045]);
    kit.add(h, box(0.012, 0.012, 0.05), glow, [0.128, hy + 0.01, -0.045]); // small left eye slit
    kit.add(h, frontPlate([[-0.08, 0.0], [0.08, 0.0], [0.06, -0.07], [-0.06, -0.07]], 0.04, 0.008), armor, [0.105, hy - 0.045, 0], [0, 0, -0.15]); // jaw
    for (const z of [-0.03, 0, 0.03]) kit.add(h, box(0.01, 0.04, 0.012), dark, [0.13, hy - 0.07, z], [0, 0, -0.15]); // jaw vents
    for (const side of [-1, 1]) kit.add(h, alongZ(new THREE.CylinderGeometry(0.045, 0.05, 0.04, 8)), metal, [-0.01, hy, side * 0.125]); // ear pods
  } else {
    kit.add(h, facet(0.13, 0.145, 0.12, 10, 8), armor, [0.008, hy + 0.01, 0]); // helmet
    kit.add(h, frontPlate([[-0.09, 0.02], [0.09, 0.02], [0.08, -0.06], [0.03, -0.1], [-0.03, -0.1], [-0.08, -0.06]], 0.04, 0.008), dark, [0.1, hy - 0.03, 0], [0, 0, -0.12]); // lower mask
    kit.add(h, new THREE.TorusGeometry(0.128, 0.011, 4, 16, 2.4).rotateX(Math.PI / 2).rotateY(1.2), glass, [0.008, hy + 0.02, 0], [0, 0, 0], [1.02, 2.6, 0.98]); // visor glass
    kit.add(h, new THREE.TorusGeometry(0.131, 0.005, 4, 16, 2.2).rotateX(Math.PI / 2).rotateY(1.1), hot, [0.008, hy + 0.02, 0], [0, 0, 0], [1.02, 1.6, 0.98]); // visor glow line
    for (const side of [-1, 1]) {
      kit.add(h, alongZ(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 8)), dark, [-0.01, hy, side * 0.122]);
      kit.add(h, taper(0.004, 0.007, 0.16, 4), metal, [-0.06, hy + 0.16, side * 0.08], [side * 0.25, 0, 0.5]); // twin antennae
    }
  }

  // ================= legs =================
  for (const [i, leg] of bones.legs.entries()) {
    const side = i === 0 ? -1 : 1;
    const big = heavy ? 1.12 : 1;
    kit.add(leg.hip, plate([[0.04, -0.05], [0.105 * big, -0.07], [0.1 * big, -0.3], [0.085, -0.37], [0.05, -0.34], [0.055, -0.06]], 0.13 * big, 0.01), armor); // thigh plate
    kit.add(leg.hip, plate([[-0.07, -0.0], [0.08, -0.02], [0.065, -0.2], [-0.05, -0.17]], 0.03, 0.006), heavy ? armor : dark, [0, 0, side * 0.095], [side * 0.15, 0, 0]); // hip plate
    kit.add(leg.knee, plate([[0.03, 0.06], [0.1, 0.035], [0.12, -0.03], [0.095, -0.09], [0.05, -0.08], [0.035, -0.02]], 0.11 * big, 0.012), heavy ? armor : dark); // knee
    kit.add(leg.knee, plate([[0.03, -0.08], [0.088 * big, -0.09], [0.085 * big, -0.3], [0.07, -0.37], [0.03, -0.35]], 0.12 * big, 0.01), armor); // shin
    kit.add(leg.knee, box(0.006, 0.1, 0.012), glow, [0.088 * big + 0.006, -0.19, 0], [0, 0, 0.02]);
    if (mech || exo) {
      // exposed struts: a piston down the back of the shin (mech) or a strut down the outside of the leg (exo)
      if (mech) for (const dz of [-0.025, 0.025]) kit.add(leg.knee, taper(0.01, 0.01, 0.26, 6), metal, [-0.065, -0.19, dz]);
      if (exo) {
        kit.add(leg.hip, box(0.024, 0.4, 0.02), metal, [-0.01, -0.22, side * 0.1]);
        kit.add(leg.hip, alongZ(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 8)), metal, [0, 0, side * 0.105]);
        kit.add(leg.knee, box(0.022, 0.36, 0.02), metal, [-0.02, -0.2, side * 0.07]);
        kit.add(leg.knee, alongZ(new THREE.CylinderGeometry(0.032, 0.032, 0.03, 8)), metal, [0, 0, side * 0.075]);
      }
    }
    // Boot: an armored shell over the Tactical boot.
    kit.add(leg.ankle, plate([[-0.085, -0.075], [0.18, -0.075], [0.19, -0.05], [-0.08, -0.05]], 0.13, 0.006), dark);
    kit.add(leg.ankle, plate([[0.07, -0.05], [0.185, -0.055], [0.17, -0.015], [0.09, 0.01]], 0.125, 0.008), armor);
    kit.add(leg.ankle, plate([[-0.08, -0.05], [0.0, -0.05], [0.02, 0.06], [-0.06, 0.065]], 0.12, 0.008), heavy ? armor : dark); // heel and ankle guard
  }

  // ================= arms (IK pieces, long axis +Y) =================
  const UA = bones.upperArm, FA = bones.foreArm;
  const arms: CyberArm[] = [];
  const armKit = new Kit();
  const thick = heavy ? 1.15 : 1;
  for (let i = 0; i < 2; i++) {
    const upper = new THREE.Group(); upper.userData.len = UA;
    const fore = new THREE.Group(); fore.userData.len = FA;
    const elbow = new THREE.Group(), hand = new THREE.Group();
    armKit.add(upper, lathe([[0.001, -0.12], [0.07 * thick, -0.12], [0.075 * thick, -0.06], [0.068 * thick, 0.05], [0.058, 0.08], [0.001, 0.08]], 8), exo ? dark : armor); // sleeve
    armKit.add(fore, lathe([[0.001, -0.14], [0.062 * thick, -0.14], [0.078 * thick, -0.09], [0.074 * thick, 0.07], [0.058 * thick, 0.14], [0.001, 0.14]], 8), armor); // gauntlet
    armKit.add(fore, ring(0.078 * thick, 0.006, 8), glow, [0, -0.04, 0]);
    if (mech) armKit.add(fore, box(0.016, 0.22, 0.016), metal, [0.07, 0, 0]); // forearm piston
    armKit.add(elbow, facet(0.055, 0.055, 0.055), metal);
    armKit.add(hand, facet(0.056, 0.05, 0.052), dark);
    for (const o of [upper, fore, elbow, hand]) u.add(o);
    arms.push({ upper, fore, elbow, hand });
  }
  armKit.build(() => {});

  const parts: THREE.Object3D[] = [];
  kit.build((mesh) => parts.push(mesh));
  for (const a of arms) parts.push(a.upper, a.fore, a.elbow, a.hand);
  return {
    parts, arms, glow,
    flash: [{ mat: armor, base: 0.04, shimmer: 0.3 }, { mat: glow, base: 1.5, shimmer: 1 }, { mat: hot, base: 2.6, shimmer: 1 }],
    recolor(hex: number) {
      const cc = new THREE.Color(hex);
      armor.color.copy(plateTint(hex)); armor.emissive.copy(cc);
      glow.color.copy(cc); glow.emissive.copy(cc);
      hot.color.copy(hotTint(hex)); hot.emissive.copy(cc);
    },
    setEnvironment(tex) { for (const mat of envMats) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}

