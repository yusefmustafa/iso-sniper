import * as THREE from 'three';
import { seg } from './detail';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const envs = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();
/** A small prefiltered studio environment for the character's metal and glass, made once per renderer. */
export function characterEnv(renderer: THREE.WebGLRenderer) {
  let tex = envs.get(renderer);
  if (!tex) {
    const pm = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    tex = pm.fromScene(room, 0.04).texture;
    room.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    pm.dispose();
    envs.set(renderer, tex);
  }
  return tex;
}

/**
 * The cyber sniper look (F2 'Body': Cyber): layered armor plates over a dark under-suit,
 * a hooded helmet with a glowing visor band and a flip-down rangefinder, tails of cloth
 * off the hood, a glowing power cell on the back, and a matching rail-sniper rifle.
 *
 * Every static part is merged per bone and material, so the detail costs about as many
 * draw calls as the old mannequin. Only the cloth tails and the rangefinder have their
 * own pivots (animated by the Character).
 *
 * Model space as in character.ts: +X forward (the aim), +Y up, +Z the character's right.
 */

export type V3 = [number, number, number];
export type P2 = [number, number];

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

/** Collects transformed geometry per (parent, material) and merges each bucket into one mesh. */
export class Kit {
  private buckets = new Map<THREE.Object3D, Map<THREE.Material, THREE.BufferGeometry[]>>();
  add(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0], s: V3 = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    _m.compose(_p.set(...p), _q.setFromEuler(_e.set(...r)), _s.set(...s));
    g.applyMatrix4(_m);
    let byMat = this.buckets.get(parent);
    if (!byMat) this.buckets.set(parent, (byMat = new Map()));
    let list = byMat.get(mat);
    if (!list) byMat.set(mat, (list = []));
    list.push(g);
  }
  build(onMesh: (m: THREE.Mesh) => void) {
    for (const [parent, byMat] of this.buckets) {
      for (const [mat, list] of byMat) {
        const merged = mergeGeometries(list, false);
        list.forEach((g) => g.dispose());
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, mat);
        mesh.castShadow = !mat.userData.noShadow;
        parent.add(mesh);
        onMesh(mesh);
      }
    }
    this.buckets.clear();
  }
}

// ---- shape helpers
/** A flat profile (x, y) extruded along Z, centered on z = 0, with beveled edges. */
export function plate(pts: P2[], depth: number, bevel = 0.006, holes: P2[][] = []) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const d = Math.max(0.001, depth - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 1, curveSegments: 4 });
  g.translate(0, 0, -d / 2);
  return g;
}
/** The same, turned so the profile is seen from the front: profile x -> model Z, thickness along X. */
export const frontPlate = (pts: P2[], depth: number, bevel = 0.006) => plate(pts, depth, bevel).rotateY(-Math.PI / 2);
/** Mirror a profile left-right (x -> -x). */
export const mirror = (pts: P2[]): P2[] => pts.map(([x, y]) => [-x, y]);
export const lathe = (pts: P2[], seg = 16) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
export const taper = (top: number, bottom: number, h: number, sides = 14) => new THREE.CylinderGeometry(top, bottom, h, seg(sides, 8));
export const alongX = (g: THREE.BufferGeometry) => g.rotateZ(-Math.PI / 2);
export const alongZ = (g: THREE.BufferGeometry) => g.rotateX(Math.PI / 2);
export const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
export const ball = (rx: number, ry: number, rz: number, w = 12, h = 9) => new THREE.SphereGeometry(1, seg(w, 8), seg(h, 6)).scale(rx, ry, rz);
/** A ring lying flat (in the XZ plane), radius r, tube t. */
export const ring = (r: number, t: number, sides = 20, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, 5, sides, arc).rotateX(Math.PI / 2);
/** A thick shell cap: a dome of radius r and thickness th from the pole down to angle a1 (from a0). Axis +Y. */
export function shell(r: number, th: number, a0: number, a1: number, seg = 18, steps = 6) {
  const pts: P2[] = [];
  for (let i = 0; i <= steps; i++) { const a = a0 + (a1 - a0) * (i / steps); pts.push([Math.max(1e-4, r * Math.sin(a)), r * Math.cos(a)]); }
  for (let i = steps; i >= 0; i--) { const a = a0 + (a1 - a0) * (i / steps); pts.push([Math.max(1e-4, (r - th) * Math.sin(a)), (r - th) * Math.cos(a)]); }
  pts.push(pts[0]);
  return lathe(pts, seg);
}
/**
 * Shape a sphere into a hood: the crown swept back into a soft peak, the lower edge flared out
 * where it falls onto the shoulders, and a few shallow folds so it reads as cloth, not a ball.
 */
function drape(g: THREE.BufferGeometry, r: number) {
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const up = y / r; // 1 at the crown, negative below the middle
    const back = Math.max(0, -x / r);
    // crown peak: pulled up and back
    if (up > 0) { x -= 0.32 * r * up * up * (0.4 + back); y += 0.14 * r * up * up * back; }
    // lower edge flares out and drops onto the shoulders
    if (up < 0.1) { const f = (0.1 - up) * 1.3; x *= 1 + 0.4 * f * (0.3 + back); z *= 1 + 0.5 * f; y -= 0.25 * r * f * f; }
    // folds around the back
    const ang = Math.atan2(z, -x);
    const fold = 1 + 0.035 * Math.sin(ang * 7) * Math.max(0, 0.4 - up);
    x *= fold; z *= fold;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}
/** Pull the lower middle of a faceplate forward and down into a chin point. */
function chin(g: THREE.BufferGeometry, r: number) {
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const down = Math.max(0, -y / r), mid = Math.max(0, 1 - Math.abs(z) / (r * 0.8));
    pos.setXYZ(i, x + 0.03 * down * mid * mid, y - 0.025 * down * mid, z * (1 - 0.18 * down));
  }
  g.computeVertexNormals();
  return g;
}
/** A tube along a smooth curve through the points. */
export const cable = (pts: V3[], r: number, seg = 14) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 6, false);

export interface CyberArm { upper: THREE.Object3D; fore: THREE.Object3D; elbow: THREE.Object3D; hand: THREE.Object3D }
export interface CyberLook {
  /** Every mesh of the body (toggled together by F2 'Body'). */
  parts: THREE.Object3D[];
  arms: CyberArm[]; // [right, left], matching Character.arms
  /** Cloth tails off the hood: per tail, its chain of pivots from the top down. */
  tails: THREE.Group[][];
  /** The flip-down rangefinder over the right eye (pivot at the right ear). */
  rangefinder: THREE.Group;
  /** The matching rifle, in the rifle's frame. */
  rifle: { group: THREE.Group; barrel: THREE.Object3D; brake: THREE.Object3D };
  /** Materials with a team-color glow, and their resting emissive intensity (hit flash and Phase shimmer drive them). */
  flash: { mat: THREE.MeshStandardMaterial; base: number; shimmer: number }[];
  /** The glowing trim, which brightens as the Rail Gun charges. */
  glow: THREE.MeshStandardMaterial;
  recolor(hex: number): void;
  setEnvironment(tex: THREE.Texture | null): void;
}

const ARMOR_LIFT = 0; // armor: a touch lighter than the raw team color so it reads as painted plate
const CLOTH_DARK = 0.72; // cloth: the team color sunk toward charcoal

export function buildCyber(color: number, bones: {
  model: THREE.Object3D; upper: THREE.Object3D; head: THREE.Object3D; neckY: number;
  legs: { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D }[];
  rifleParent: THREE.Object3D;
  upperArm: number; foreArm: number; hipY: number; thigh: number; shin: number; shoulderY: number;
}): CyberLook {
  const c = new THREE.Color(color);
  const armorTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0xe8ecf2), ARMOR_LIFT);
  const clothTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x24272d), CLOTH_DARK);
  const armor = new THREE.MeshStandardMaterial({ color: armorTint(color), roughness: 0.42, metalness: 0.4, emissive: c, emissiveIntensity: 0.05, envMapIntensity: 0.45 });
  const ceramic = new THREE.MeshStandardMaterial({ color: 0x80858e, roughness: 0.45, metalness: 0.35, envMapIntensity: 0.5 }); // light secondary plates
  const suitTint = (hex: number) => new THREE.Color(0x1f232a).lerp(new THREE.Color(hex), 0.012);
  const suit = new THREE.MeshStandardMaterial({ color: suitTint(color), roughness: 0.78, metalness: 0.15, envMapIntensity: 0.4 }); // under-suit
  const mech = new THREE.MeshStandardMaterial({ color: 0x343943, roughness: 0.32, metalness: 0.85, envMapIntensity: 1 }); // joints, pistons, cables
  const glass = new THREE.MeshStandardMaterial({ color: 0x07090c, roughness: 0.08, metalness: 0.9, envMapIntensity: 1.3 }); // the faceplate
  const cloth = new THREE.MeshStandardMaterial({ color: clothTint(color), roughness: 0.95, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.3 });
  const glow = new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 1.5 });
  glow.userData.noShadow = true;
  // Hot glow (visor, chest core, scope lens): pushed toward white so it reads as light, not paint.
  const hotTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0xffffff), 0.55);
  const hot = new THREE.MeshStandardMaterial({ color: hotTint(color), roughness: 0.3, metalness: 0, emissive: c, emissiveIntensity: 2.6 });
  hot.userData.noShadow = true;
  const gunBody = new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.36, metalness: 0.7, envMapIntensity: 1 });
  const envMats = [armor, ceramic, suit, mech, glass, cloth, gunBody];

  const kit = new Kit();
  const { model: m, upper: u, head: h, neckY: NY } = bones;
  const S = bones.shoulderY;

  // ================= torso =================
  // Under-suit core: V-taper, a little leaner than the tactical one, the plates bulk it out.
  kit.add(m, ball(0.145, 0.105, 0.17), suit, [0, bones.hipY + 0.03, 0]); // pelvis
  kit.add(u, taper(0.122, 0.112, 0.16, 16), suit, [0, 1.09, 0]); // abdomen
  kit.add(u, taper(0.25, 0.155, 0.3, 14).scale(0.64, 1, 1), suit, [0, 1.33, 0]); // chest
  kit.add(u, taper(0.115, 0.255, 0.085, 10).scale(0.66, 1, 1), ceramic, [0, 1.52, 0]); // yoke over the shoulders
  // Belt: a ring of mech with a glowing buckle and two pouches.
  kit.add(m, taper(0.128, 0.138, 0.055, 18), mech, [0, bones.hipY + 0.11, 0]);
  kit.add(m, frontPlate([[-0.035, -0.022], [0.035, -0.022], [0.04, 0.022], [-0.04, 0.022]], 0.02), ceramic, [0.128, bones.hipY + 0.11, 0]);
  kit.add(m, box(0.006, 0.012, 0.05), glow, [0.14, bones.hipY + 0.11, 0]);
  for (const side of [-1, 1]) kit.add(m, box(0.05, 0.06, 0.05), suit, [-0.07, bones.hipY + 0.1, side * 0.115], [0, side * 0.5, 0]); // pouches
  // Groin plate.
  kit.add(m, frontPlate([[-0.05, 0.02], [0.05, 0.02], [0.03, -0.08], [0, -0.1], [-0.03, -0.08]], 0.022), armor, [0.12, bones.hipY + 0.05, 0], [0, 0, -0.12]);

  // Chest armor: two pectoral plates in a V, a hex core glowing between them, ceramic ab plates.
  const pec: P2[] = [[0.012, 0.115], [0.17, 0.11], [0.215, 0.05], [0.2, -0.03], [0.12, -0.11], [0.03, -0.12], [0.012, -0.05]];
  for (const side of [-1, 1]) {
    kit.add(u, frontPlate(side > 0 ? pec : mirror(pec), 0.03, 0.009), armor, [0.168, 1.36, 0], [0, side * -0.28, -0.2]);
    // a raised trim line along each plate's upper edge
    kit.add(u, box(0.008, 0.008, 0.13), glow, [0.19, 1.455, side * 0.09], [0, side * -0.18, 0]);
  }
  kit.add(u, new THREE.CylinderGeometry(0.044, 0.044, 0.02, 6).rotateZ(Math.PI / 2), mech, [0.17, 1.31, 0]); // core housing
  kit.add(u, new THREE.CylinderGeometry(0.03, 0.03, 0.02, 6).rotateZ(Math.PI / 2), hot, [0.178, 1.31, 0]); // core
  for (let row = 0; row < 3; row++) {
    for (const side of [-1, 1]) {
      const y = 1.175 - row * 0.058;
      kit.add(u, frontPlate([[0.008, 0.024], [0.075 - row * 0.006, 0.022], [0.07 - row * 0.006, -0.024], [0.008, -0.026]].map(([x, yy]) => [x * side, yy] as P2), 0.022, 0.006), ceramic, [0.118 - row * 0.004, y, 0], [0, side * -0.32, 0]);
    }
  }
  // Collar: a high armored ring open at the front, so the head can still drop onto the scope.
  kit.add(u, new THREE.TorusGeometry(0.1, 0.028, 6, 18, Math.PI * 1.35).rotateX(Math.PI / 2).rotateY(Math.PI * 0.325 + Math.PI), mech, [-0.005, 1.565, 0], [0, 0, 0], [0.9, 1.6, 1]);
  // Back: spine plate, a power cell with glowing cell windows and cooling fins, cables up into the collar.
  kit.add(u, plate([[-0.03, 0.17], [0.03, 0.17], [0.045, -0.17], [-0.045, -0.17]], 0.13, 0.01), mech, [-0.19, 1.31, 0], [0, 0, 0]);
  kit.add(u, box(0.07, 0.25, 0.115), gunBody, [-0.235, 1.32, 0]);
  for (const side of [-1, 1]) kit.add(u, box(0.012, 0.17, 0.018), glow, [-0.272, 1.31, side * 0.032]);
  for (let i = 0; i < 4; i++) kit.add(u, box(0.05, 0.008, 0.13), mech, [-0.24, 1.46 + i * 0.016, 0]); // fins
  for (const side of [-1, 1]) {
    kit.add(u, cable([[-0.25, 1.44, side * 0.045], [-0.27, 1.53, side * 0.06], [-0.2, 1.6, side * 0.06], [-0.1, 1.6, side * 0.07]], 0.011), mech);
    kit.add(u, cable([[-0.24, 1.2, side * 0.055], [-0.2, 1.13, side * 0.12], [-0.1, 1.11, side * 0.125]], 0.009, 10), mech);
  }

  // Shoulders: a big layered pauldron on the left (the side facing the target when aiming),
  // a compact one on the right where the stock sits.
  for (const side of [-1, 1]) {
    const big = side < 0;
    const r = big ? 0.135 : 0.115;
    const tilt: V3 = [side * 0.75, 0, 0];
    const at: V3 = [-0.005, S + 0.05, side * 0.255];
    kit.add(u, shell(r, 0.022, 0, 1.05, 8, 4), armor, at, tilt, [1.2, 1, 1]);
    kit.add(u, shell(r + 0.004, 0.026, 0.98, 1.08, 8, 1), ceramic, at, tilt, [1.2, 1, 1]); // ceramic rim
    kit.add(u, shell(r + 0.007, 0.01, 0.34, 0.42, 8, 1), glow, at, tilt, [1.2, 1, 1]); // glow seam around the crown
    // lamellar bands below the cap
    const bands = big ? 2 : 1;
    for (let b = 0; b < bands; b++) {
      const lr = r + 0.008 + b * 0.008;
      kit.add(u, shell(lr, 0.016, 1.0 + b * 0.27, 1.32 + b * 0.27, 8, 2), b ? ceramic : armor, [at[0], at[1] - 0.012 - b * 0.012, at[2] + side * (0.006 + b * 0.006)], tilt, [1.15, 1, 1]);
    }
    kit.add(u, ball(0.068, 0.068, 0.068), mech, [0, S + 0.04, side * 0.25]); // shoulder joint under it
  }

  // ================= head =================
  // A sleek helmet under a hood: dark glass faceplate, a glowing visor band, ear pods,
  // a rangefinder that flips down over the right eye while aiming, and a short antenna.
  const hy = 1.69 - NY; // head center, above the neck pivot
  kit.add(u, taper(0.05, 0.062, 0.09, 12), suit, [0, 1.585, 0]); // neck
  kit.add(h, ball(0.118, 0.135, 0.11, 22, 16), mech, [0.005, hy + 0.005, 0]); // helmet shell
  // Faceplate: dark glass over the lower face, drawn down into a V at the chin.
  kit.add(h, chin(new THREE.SphereGeometry(0.124, 20, 10, Math.PI - 1.25, 2.5, 1.48, 1.05), 0.124), glass, [0.006, hy + 0.005, 0], [0, 0, 0], [1, 1.05, 0.93]);
  // Brow: a dark plate over the eyes, so the visor glows out of shadow.
  kit.add(h, new THREE.SphereGeometry(0.128, 20, 6, Math.PI - 1.35, 2.7, 0.55, 0.78), mech, [0.006, hy + 0.005, 0], [0, 0, 0], [1, 1.05, 0.93]);
  // Visor: a glowing band wrapping the front between brow and faceplate.
  kit.add(h, new THREE.TorusGeometry(0.124, 0.0095, 5, 24, 2.3).rotateX(Math.PI / 2).rotateY(1.15), hot, [0.008, hy + 0.017, 0], [0, 0, -0.08], [1.02, 1.7, 0.94]);
  kit.add(h, box(0.006, 0.024, 0.006), glow, [0.14, hy - 0.075, 0]); // chin light
  kit.add(h, box(0.012, 0.07, 0.01), mech, [0.128, hy - 0.035, 0], [0, 0, -0.35]); // ridge down the faceplate
  for (const side of [-1, 1]) {
    kit.add(h, alongZ(new THREE.CylinderGeometry(0.042, 0.046, 0.03, 14)), mech, [-0.01, hy - 0.005, side * 0.112]); // ear pod
    kit.add(h, alongZ(ring(0.03, 0.005, 16).rotateX(-Math.PI / 2)), glow, [-0.01, hy - 0.005, side * 0.128]);
  }
  kit.add(h, cable([[-0.04, hy + 0.01, -0.12], [-0.1, hy + 0.12, -0.13], [-0.19, hy + 0.2, -0.12]], 0.005, 8), mech); // antenna
  kit.add(h, ball(0.011, 0.011, 0.011, 8, 6), glow, [-0.19, hy + 0.2, -0.12]);
  // Rangefinder: arm off the right ear pod, lens in front of the right eye.
  const rangefinder = new THREE.Group();
  rangefinder.position.set(-0.01, hy + 0.01, 0.13);
  h.add(rangefinder);
  kit.add(rangefinder, box(0.12, 0.016, 0.014), mech, [0.06, 0.035, 0], [0, 0, 0.32]);
  kit.add(rangefinder, alongX(new THREE.CylinderGeometry(0.024, 0.02, 0.04, 12)), mech, [0.13, 0.06, -0.035]);
  kit.add(rangefinder, alongX(new THREE.CylinderGeometry(0.017, 0.017, 0.006, 12)), hot, [0.151, 0.06, -0.035]);
  // Hood: cloth over the helmet, open at the front, its rim edged in armor color.
  const HR = 0.168, gap = 0.95, thetaLen = 2.05;
  const hoodAt: V3 = [-0.015, hy + 0.02, 0];
  const hoodScale: V3 = [1.08, 1.1, 0.98];
  kit.add(h, drape(new THREE.SphereGeometry(HR, 22, 12, Math.PI + gap, Math.PI * 2 - gap * 2, 0, thetaLen), HR), cloth, hoodAt, [0, 0, 0], hoodScale);
  const rim: V3[] = [];
  for (let i = 0; i <= 12; i++) { // down one side of the opening, over the top, down the other
    const t = i / 12;
    const theta = Math.max(0.02, Math.abs(t * 2 - 1)) * thetaLen * 0.85;
    const phi = Math.PI + (t < 0.5 ? gap : -gap);
    rim.push([hoodAt[0] - HR * Math.cos(phi) * Math.sin(theta) * hoodScale[0], hoodAt[1] + HR * Math.cos(theta) * hoodScale[1], hoodAt[2] + HR * Math.sin(phi) * Math.sin(theta) * hoodScale[2]]);
  }
  kit.add(h, cable(rim, 0.011, 20), armor);
  // a seam down the back of the hood
  const seam: V3[] = [];
  for (let i = 0; i <= 8; i++) { const th = 0.15 + (i / 8) * 1.6; seam.push([hoodAt[0] - HR * Math.sin(th) * hoodScale[0] * (1.0 + 0.12 * (i / 8)) - 0.006, hoodAt[1] + HR * Math.cos(th) * hoodScale[1] + 0.004, 0]); }
  kit.add(h, cable(seam, 0.006, 12), suit);
  // A cowl wrapping the neck, joining the hood to the tails.
  kit.add(u, new THREE.TorusGeometry(0.105, 0.05, 8, 18), cloth, [-0.03, 1.565, 0], [Math.PI / 2, 0, 0], [0.95, 1, 0.65]);

  // Cloth tails: two strips off the back of the cowl, three hinged segments each.
  const tails: THREE.Group[][] = [];
  const SEG = [0.2, 0.19, 0.17];
  for (const side of [-1, 1]) {
    const chain: THREE.Group[] = [];
    let parent: THREE.Object3D = u;
    let y0 = 0;
    SEG.forEach((len, i) => {
      const g = new THREE.Group();
      if (i === 0) g.position.set(-0.13, 1.56, side * 0.075);
      else g.position.set(0, -y0, 0);
      parent.add(g);
      const w0 = 0.14 - i * 0.02, w1 = 0.14 - (i + 1) * 0.02;
      const tip = i === SEG.length - 1;
      // a slightly cupped strip hanging down -Y, thin along X
      const prof: P2[] = tip ? [[-w0 / 2, 0], [w0 / 2, 0], [w1 / 2, -len * 0.8], [0, -len], [-w1 / 2, -len * 0.8]] : [[-w0 / 2, 0], [w0 / 2, 0], [w1 / 2, -len], [-w1 / 2, -len]];
      kit.add(g, frontPlate(prof, 0.012, 0.004), cloth, [0, 0, 0]);
      if (i === 0) kit.add(g, frontPlate([[-w0 / 2, 0.01], [w0 / 2, 0.01], [w0 / 2, -0.035], [-w0 / 2, -0.035]], 0.02, 0.004), armor, [0, -0.02, 0]); // clasp
      if (tip) kit.add(g, frontPlate([[-w1 / 2 + 0.004, -len * 0.78], [w1 / 2 - 0.004, -len * 0.78], [0, -len + 0.012]], 0.016, 0.003), glow, [0, 0, 0]); // glowing tip
      chain.push(g);
      parent = g;
      y0 = len;
    });
    tails.push(chain);
  }

  // ================= legs =================
  for (const [i, leg] of bones.legs.entries()) {
    const side = i === 0 ? -1 : 1;
    const T = bones.thigh, SH = bones.shin;
    kit.add(leg.hip, ball(0.07, 0.07, 0.07), mech);
    kit.add(leg.hip, taper(0.068, 0.086, T - 0.05, 14), suit, [0, -T / 2, 0]); // thigh
    kit.add(leg.hip, plate([[0.045, -0.05], [0.104, -0.075], [0.1, -0.3], [0.084, -0.37], [0.05, -0.34], [0.058, -0.06]], 0.13, 0.008), armor); // thigh plate, front
    kit.add(leg.hip, plate([[-0.065, -0.02], [0.07, -0.03], [0.06, -0.24], [-0.04, -0.2]], 0.022, 0.006), armor, [0, 0, side * 0.085], [side * 0.1, 0, 0]); // outer hip plate
    kit.add(leg.hip, box(0.09, 0.008, 0.006), glow, [0.005, -0.12, side * 0.1], [side * 0.1, 0, -0.15]);
    kit.add(leg.knee, ball(0.06, 0.06, 0.06), mech);
    kit.add(leg.knee, plate([[0.035, 0.05], [0.095, 0.03], [0.112, -0.025], [0.09, -0.08], [0.05, -0.07], [0.04, -0.02]], 0.1, 0.01), armor); // knee guard
    kit.add(leg.knee, taper(0.048, 0.066, SH - 0.05, 14), suit, [0, -SH / 2, 0]); // shin
    kit.add(leg.knee, plate([[0.035, -0.075], [0.085, -0.085], [0.082, -0.31], [0.066, -0.37], [0.035, -0.35]], 0.115, 0.008), armor); // shin guard
    kit.add(leg.knee, box(0.006, 0.12, 0.012), glow, [0.088, -0.19, 0], [0, 0, 0.015]);
    for (const dz of [-0.02, 0.02]) kit.add(leg.knee, taper(0.009, 0.009, 0.24, 6), mech, [-0.062, -0.18, dz]); // calf pistons
    kit.add(leg.knee, box(0.03, 0.05, 0.065), mech, [-0.06, -0.06, 0]);
    // Boot: dark sole, ceramic upper, armor toe cap, a glowing heel light.
    kit.add(leg.ankle, plate([[-0.08, -0.072], [0.17, -0.072], [0.182, -0.052], [-0.078, -0.048]], 0.112, 0.006), mech);
    kit.add(leg.ankle, plate([[-0.072, -0.05], [0.06, -0.05], [0.168, -0.052], [0.155, -0.018], [0.07, 0.015], [0.035, 0.06], [-0.055, 0.06], [-0.078, 0.0]], 0.104, 0.01), ceramic);
    kit.add(leg.ankle, plate([[0.08, -0.05], [0.175, -0.054], [0.165, -0.018], [0.1, 0.004]], 0.112, 0.008), armor);
    kit.add(leg.ankle, box(0.006, 0.03, 0.04), glow, [-0.083, -0.02, 0]);
  }

  // ================= arms (two-bone IK segments; long axis +Y, shoulder/elbow end at -Y) =================
  const UA = bones.upperArm, FA = bones.foreArm;
  const arms: CyberArm[] = [];
  const armKit = new Kit();
  for (let i = 0; i < 2; i++) {
    // Each piece is a pivot placed every frame by the IK; its merged meshes ride along as children.
    const upper = new THREE.Group(); upper.userData.len = UA;
    const fore = new THREE.Group(); fore.userData.len = FA;
    const elbow = new THREE.Group(), hand = new THREE.Group();
    armKit.add(upper, taper(0.046, 0.056, UA, 12), suit);
    armKit.add(upper, lathe([[0.001, -0.1], [0.062, -0.1], [0.067, -0.06], [0.064, 0.04], [0.056, 0.06], [0.001, 0.06]], 10), mech); // sleeve plate
    armKit.add(fore, taper(0.04, 0.046, FA, 12), suit);
    armKit.add(fore, lathe([[0.001, -0.13], [0.056, -0.13], [0.068, -0.09], [0.066, 0.07], [0.054, 0.13], [0.001, 0.13]], 16), armor); // bracer
    armKit.add(fore, ring(0.069, 0.0055, 18), glow, [0, -0.05, 0]);
    armKit.add(fore, ring(0.063, 0.007, 16), mech, [0, 0.03, 0]);
    armKit.add(fore, lathe([[0.001, 0.13], [0.052, 0.13], [0.05, 0.17], [0.001, 0.17]], 12), mech); // wrist cuff
    armKit.add(elbow, ball(0.05, 0.05, 0.05), mech);
    armKit.add(hand, ball(0.048, 0.044, 0.046, 12, 8), suit);
    armKit.add(hand, ball(0.03, 0.03, 0.03, 8, 6), mech, [0, 0.02, 0]);
    for (const o of [upper, fore, elbow, hand]) u.add(o);
    arms.push({ upper, fore, elbow, hand });
  }
  armKit.build(() => {});

  // ================= rifle =================
  const rg = new THREE.Group();
  bones.rifleParent.add(rg);
  const R = rg;
  const gun = new Kit();
  // Skeleton stock with a thumbhole; rubber butt pad; armor-color cheek piece.
  gun.add(R, plate([[-0.27, -0.115], [-0.225, -0.135], [-0.06, -0.085], [0.02, -0.07], [0.02, 0.055], [-0.27, 0.06]], 0.05, 0.008, [[[-0.205, -0.075], [-0.085, -0.055], [-0.085, 0.0], [-0.205, 0.012]]]), gunBody);
  gun.add(R, box(0.028, 0.2, 0.062), suit, [-0.282, -0.035, 0]);
  gun.add(R, plate([[-0.22, 0.06], [-0.04, 0.06], [-0.03, 0.09], [-0.2, 0.095]], 0.046, 0.008), armor);
  gun.add(R, box(0.16, 0.006, 0.004), glow, [-0.13, -0.02, 0.026], [0, 0, -0.12]);
  gun.add(R, box(0.16, 0.006, 0.004), glow, [-0.13, -0.02, -0.026], [0, 0, -0.12]);
  // Receiver, angular, with armor-color side panels and a glow line.
  gun.add(R, plate([[0.0, -0.055], [0.5, -0.05], [0.53, -0.02], [0.53, 0.05], [0.09, 0.058], [0.0, 0.04]], 0.076, 0.01), gunBody, [0, 0, 0]);
  for (const side of [-1, 1]) {
    gun.add(R, plate([[0.12, -0.035], [0.43, -0.035], [0.46, 0.018], [0.15, 0.03]], 0.008, 0.002), armor, [0, 0, side * 0.04]);
    gun.add(R, box(0.24, 0.007, 0.004), glow, [0.29, 0.0, side * 0.045]);
  }
  gun.add(R, plate([[0.07, -0.05], [0.135, -0.05], [0.11, -0.175], [0.055, -0.175], [0.045, -0.12]], 0.045, 0.008), suit); // grip
  gun.add(R, new THREE.TorusGeometry(0.035, 0.006, 4, 12, Math.PI), mech, [0.17, -0.055, 0], [Math.PI, 0, 0]); // trigger guard
  // Battery magazine with a glowing cell window.
  gun.add(R, box(0.09, 0.12, 0.062), mech, [0.31, -0.1, 0], [0, 0, 0.08]);
  for (const side of [-1, 1]) gun.add(R, box(0.05, 0.065, 0.004), glow, [0.312, -0.1, side * 0.032], [0, 0, 0.08]);
  // Shroud: a long hex prism with vents, team stripe and a top rail.
  gun.add(R, alongX(new THREE.CylinderGeometry(0.052, 0.052, 0.38, 6)).rotateX(Math.PI / 6), gunBody, [0.69, -0.005, 0], [0, 0, 0], [1, 0.95, 0.85]);
  for (let v = 0; v < 4; v++) for (const side of [-1, 1]) gun.add(R, box(0.05, 0.012, 0.004), suit, [0.58 + v * 0.07, 0.005, side * 0.045]);
  gun.add(R, alongX(new THREE.CylinderGeometry(0.054, 0.054, 0.05, 6)).rotateX(Math.PI / 6), armor, [0.84, -0.005, 0], [0, 0, 0], [1, 0.96, 0.86]);
  gun.add(R, box(0.5, 0.014, 0.034), mech, [0.55, 0.06, 0]);
  for (const z of [-0.02, 0.02]) gun.add(R, alongX(new THREE.CylinderGeometry(0.009, 0.009, 0.28, 6)), mech, [0.7, -0.065, z]); // folded bipod
  gun.add(R, box(0.03, 0.016, 0.016), glow, [0.86, -0.04, 0]); // laser emitter
  // Barrel with glowing coil rings (scaled as one piece for F2 'Rifle': short).
  const barrel = new THREE.Group();
  barrel.position.set(1.12, 0, 0);
  R.add(barrel);
  gun.add(barrel, alongX(new THREE.CylinderGeometry(0.018, 0.022, 0.56, 12)), mech);
  for (const x of [-0.2, -0.12, -0.04]) gun.add(barrel, alongX(new THREE.CylinderGeometry(0.03, 0.03, 0.022, 12)), gunBody, [x, 0, 0]);
  for (const x of [-0.16, -0.08]) gun.add(barrel, alongX(new THREE.TorusGeometry(0.026, 0.006, 4, 14).rotateX(Math.PI / 2)), glow, [x, 0, 0]);
  const brake = new THREE.Group();
  brake.position.set(1.45, 0, 0);
  R.add(brake);
  gun.add(brake, alongX(new THREE.CylinderGeometry(0.036, 0.04, 0.12, 6)), gunBody);
  for (const x of [-0.03, 0.01]) for (const side of [-1, 1]) gun.add(brake, box(0.022, 0.03, 0.01), suit, [x, 0, side * 0.034]);
  gun.add(brake, alongX(new THREE.TorusGeometry(0.03, 0.006, 4, 12).rotateX(Math.PI / 2)), glow, [0.062, 0, 0]);
  // Scope: angular housing, glowing objective, side rangefinder.
  const SY = 0.115;
  gun.add(R, alongX(new THREE.CylinderGeometry(0.032, 0.032, 0.36, 8)), gunBody, [0.31, SY, 0]);
  gun.add(R, alongX(new THREE.CylinderGeometry(0.044, 0.036, 0.09, 8)), gunBody, [0.1, SY, 0]); // eyepiece
  gun.add(R, alongX(new THREE.CylinderGeometry(0.06, 0.034, 0.12, 8)), gunBody, [0.54, SY, 0]); // objective bell
  gun.add(R, alongX(new THREE.CylinderGeometry(0.062, 0.062, 0.02, 8)), armor, [0.6, SY, 0]); // armor ring at the front
  gun.add(R, alongX(new THREE.CylinderGeometry(0.05, 0.05, 0.006, 16)), hot, [0.612, SY, 0]); // lens
  gun.add(R, plate([[0.18, 0.0], [0.44, 0.0], [0.42, 0.03], [0.2, 0.03]], 0.04, 0.006), mech, [0, SY + 0.028, 0]); // top housing
  gun.add(R, box(0.1, 0.035, 0.03), mech, [0.32, SY, -0.045]); // rangefinder box
  gun.add(R, alongX(new THREE.CylinderGeometry(0.01, 0.01, 0.004, 8)), glow, [0.372, SY, -0.045]);
  gun.add(R, new THREE.CylinderGeometry(0.02, 0.02, 0.04, 8), mech, [0.31, SY + 0.05, 0]); // turret
  for (const x of [0.22, 0.4]) gun.add(R, plate([[-0.016, -0.06], [0.016, -0.06], [0.02, 0.0], [-0.02, 0.0]], 0.05, 0.004), mech, [x, SY, 0]); // rings

  const parts: THREE.Object3D[] = [];
  kit.build((mesh) => parts.push(mesh));
  for (const a of arms) parts.push(a.upper, a.fore, a.elbow, a.hand);
  gun.build(() => {});

  return {
    parts, arms, tails, rangefinder,
    rifle: { group: rg, barrel, brake },
    flash: [{ mat: armor, base: 0.05, shimmer: 0.3 }, { mat: glow, base: 1.5, shimmer: 1.0 }, { mat: hot, base: 2.6, shimmer: 1.0 }],
    glow,
    recolor(hex: number) {
      const cc = new THREE.Color(hex);
      armor.color.copy(armorTint(hex)); armor.emissive.copy(cc);
      cloth.color.copy(clothTint(hex));
      suit.color.copy(suitTint(hex));
      glow.color.copy(cc); glow.emissive.copy(cc);
      hot.color.copy(hotTint(hex)); hot.emissive.copy(cc);
    },
    setEnvironment(tex) { for (const mat of envMats) { mat.envMap = tex; mat.needsUpdate = true; } },
  };
}
