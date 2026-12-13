import { bodyHex } from '../colors';
import * as THREE from 'three';
import { config } from '../config';
import { settings } from '../settings';
import { chargeProgress, fpsScoped, isCharged, secToTicks } from '../sim/sim';
import type { PlayerState } from '../sim/types';
import { buildCyber, type CyberLook } from './cyber';
import { buildMech, type MechLook, type MechVariant } from './mech';
import { buildSoldier, type SoldierVariant } from './soldier';
import { buildSuit, buildHeavyRifle, type SuitVariant } from './suit';
import { buildNinja, type NinjaVariant } from './ninja';
import { buildOperator, type OperatorVariant } from './operator';
import { buildSpartan, type SpartanVariant } from './spartan';
import { buildTrooper, TROOPER_VARIANTS } from './troopers';
import { buildRogue, ROGUE_VARIANTS } from './rogues';
import { buildSkin, SKIN_VARIANTS } from './skins';
import { withDetail, SHADOW_DETAIL } from './detail';
import { Ragdoll, R, RAGDOLL_POINTS } from './ragdoll';
import type { Arena } from '../sim/types';
import { rigidSkin, shadowProxy, rebindClone, lightenGroup, SHADOW_PROXY } from './rigidSkin';

type LookBones = Parameters<typeof buildMech>[2];
/** The armored looks (over the Tactical body) and the human soldier looks (on their own), by F2 'Body' id. */
const LOOKS: Record<string, { overTac: boolean; build: (color: number, b: LookBones) => MechLook }> = {
  ...Object.fromEntries((['heavy', 'mech', 'exo'] as MechVariant[]).map((v) => [v, { overTac: true, build: (c: number, b: LookBones) => buildMech(v, c, b) }])),
  ...Object.fromEntries((['vanguard', 'ranger', 'cyborg'] as SoldierVariant[]).map((v) => [v, { overTac: false, build: (c: number, b: LookBones) => buildSoldier(v, c, b) }])),
  ...Object.fromEntries((['vigil', 'hawk', 'raptor'] as SpartanVariant[]).map((v) => [v, { overTac: false, build: (c: number, b: LookBones) => buildSpartan(v, c, b) }])),
  ...Object.fromEntries(ROGUE_VARIANTS.map((v) => [v, { overTac: false, build: (c: number, b: LookBones) => buildRogue(v, c, b) }])),
  ...Object.fromEntries(TROOPER_VARIANTS.map((v) => [v, { overTac: false, build: (c: number, b: LookBones) => buildTrooper(v, c, b) }])),
  ...Object.fromEntries(SKIN_VARIANTS.map((v) => [v, { overTac: false, build: (c: number, b: LookBones) => buildSkin(v, c, b) }])),
  ...Object.fromEntries((['wraith', 'marshal', 'lancer'] as OperatorVariant[]).map((v) => [v, { overTac: false, build: (c: number, b: LookBones) => buildOperator(v, c, b) }])),
  ...Object.fromEntries((['ronin', 'shade'] as NinjaVariant[]).map((v) => [v, { overTac: false, build: (c: number, b: LookBones) => buildNinja(v, c, b) }])),
  ...Object.fromEntries((['specter', 'warden', 'titan'] as SuitVariant[]).map((v) => [v, { overTac: false, build: (c: number, b: LookBones) => buildSuit(v, c, b) }])),
};

/**
 * A procedural robot rifleman (segmented limbs and joints, in the spirit of a
 * Mixamo test robot) plus its animation. Render only: it reads player state
 * and never feeds anything back into the sim, so rollback is unaffected.
 *
 * Local frame: +X is where the player aims, +Y up, +Z the character's right.
 *
 *   root (position, yaw) -> body (lean, crouch) -> pivot (roll flip) -> model (legs, pelvis)
 *                                                                      -> spine (curl) -> upper (torso, head, arms, rifle)
 */

/** The Shield power-up's bubble (render/powerIcons POWERUP_COLORS.shield matches). */
const SHIELD_COLOR = 0x5b8cff;
const SHIELD_RADIUS = 1.05;
export const SHOULDER_HEIGHT = 1.38; // where the rifle sits; the aim plane uses this
const HIP_Y = 0.92;
const THIGH = 0.44;
const SHIN = 0.42;
const PIVOT_Y = 0.95; // roll pivot: the middle of the tucked ball
const WAIST_Y = 1.04; // the upper body curls forward around this
const BALL_HEIGHT = 0.55; // pivot height above the floor at full tuck
const UPPER_ARM = 0.35;
const FOREARM = 0.35;
const TAU = Math.PI * 2;

const Y_AXIS = new THREE.Vector3(0, 1, 0);

interface Leg { hip: THREE.Group; knee: THREE.Group; ankle: THREE.Group }
interface ArmMeshes { upper: THREE.Object3D; fore: THREE.Object3D; elbow: THREE.Object3D; hand: THREE.Object3D }
interface Arm extends ArmMeshes { shoulder: THREE.Vector3; grip: THREE.Vector3; pole: THREE.Vector3; tac: ArmMeshes; cyber: ArmMeshes; mech: ArmMeshes[] }

export class Character {
  readonly root = new THREE.Group();
  /** Hit flash and Phase shimmer: every team-color glowing material, with its resting glow. */
  private materials: { mat: THREE.MeshStandardMaterial; base: number; shimmer: number }[];
  /** Body parts per look (F2 'Body'), toggled by visibility; the rifle and the pivots are shared. */
  private robotParts: THREE.Object3D[] = [];
  private tacParts: THREE.Object3D[] = [];
  private look: string | null = null;
  /** The skin this player wears (Locker, src/skins.ts); null or 'raptor': the F2 'Body' look. Set with wear(). */
  private skin: string | null = null;
  /** The cyber sniper look (F2 'Body': Cyber) and its matching rifle (F2 'Rifle model'). */
  private cyber: CyberLook;
  /** Heavy armored looks over the Tactical body (F2 'Body': Heavy, Mech, Exo). */
  /** Armored looks (over the Tactical body) and human soldier looks (on their own). */
  private mechs: { variant: string; look: MechLook; overTac: boolean }[] = [];
  private lookBones!: LookBones;
  private env: THREE.Texture | null = null;
  /** The Tactical head, hidden under the armored looks' helmets. */
  private tacHead: THREE.Object3D[] = [];
  private cyberRifle: string | null = null;
  private heavyRifle!: ReturnType<typeof buildHeavyRifle>;
  /** Cloth tails: per tail, per segment, [swing back, its speed, swing sideways, its speed]. */
  private tailState: number[][][] = [];
  private rangeAmt = 0;
  private body = new THREE.Group();
  private pivot = new THREE.Group();
  private model = new THREE.Group();
  private spine = new THREE.Group();
  private upper = new THREE.Group();
  private gun = new THREE.Group();
  private rifle = new THREE.Group();
  private launcher: THREE.Group;
  private rpg: RpgModel;
  /** Menu showcase pose: where the rifle sits (character space, as a GunPose) and, if set, where the free left hand goes. */
  showcase: { pos: [number, number, number]; rot: [number, number, number]; leftHand?: [number, number, number]; rightHand?: [number, number, number] } | null = null;
  private rpgAmt = 0; // 0..1: the Rocket Launcher up on the shoulder (kneeling with it)
  /** Phase afterimages: copies of the body, posed when a blink happens. The scene adds them to the world. */
  readonly ghosts: { root: THREE.Group; parts: THREE.Object3D[]; mat: THREE.MeshBasicMaterial; life: number; max: number; peak: number }[] = [];
  private legs: Leg[] = [];
  private arms: Arm[] = [];
  readonly glint: THREE.Sprite;
  /** Shield power-up: a bubble around the body while it is up, and a quick pop when it breaks. */
  private shieldBubble: THREE.Mesh;
  private shieldMat: THREE.ShaderMaterial;
  private shieldUp = 0; // 0..1, eases in when you take one
  private shieldPop = 0; // 1 -> 0 after it breaks

  flash = 0; // seconds of white hit flash left
  /** Hot streak tier (0..3), set by the renderer each frame. With the Surge look: electricity crawls over the body and the colour parts pulse. */
  hot = 0;
  hotSurge = false;
  private hotSkin: THREE.Group | null = null; // a copy of the body drawn over it in the electric shader
  private hotSkinParts: THREE.Object3D[] = [];
  private hotAmt = 0;
  private hotMat = new THREE.ShaderMaterial({
    vertexShader: HOT_SKIN_VERT, fragmentShader: HOT_SKIN_FRAG,
    uniforms: { uTime: { value: 0 }, uAmt: { value: 0 }, uTier: { value: 1 }, uColor: { value: new THREE.Color() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  phaseFlash = 0; // 0..1, the body glows as it comes out of a Phase blink
  private pendingTrail: { fromX: number; fromZ: number; toX: number; toZ: number } | null = null;
  private skid = 0; // 0..1, the low skid pose right after a blink
  recoil = 0; // 0..1 (empowered shots kick to >1)
  glintBurst = 0; // 0..1, flares when the empowered shot becomes ready
  private rollSpin = 0;
  private wasRolling = false;
  private tuck = 0; // 0..1 legs tucked (rolling)
  private curl = 0; // radians the upper body curls forward (rolling)
  private yaw = 0; // where the body faces (the aim, unless rolling or sprinting)
  private recovering = false; // turning back to the aim after a roll or sprint
  private sprintAmt = 0; // 0..1 smoothed sprint
  private cadence = 1; // stride phase rate, rad/s
  private barrel!: THREE.Mesh;
  private brake!: THREE.Mesh;
  private shortRifle = false;
  private bob = 0;
  private lean = new THREE.Vector2();
  private kneel = 0;
  private gunDown = 0;
  private walk = 0;
  private idleAmt = 0;
  private stepDir = new THREE.Vector2(1, 0);
  private head = new THREE.Group(); // head + visor, pivots at the neck (drops onto the scope while aiming)
  private aimAmt = 0; // 0..1 smoothed: rifle up at the eye (aimPose 'eye')
  private slideAge = SLIDE_DONE; // seconds since a Phase blink landed (phaseLand 'slide')
  private slideAmt = 0; // 0..1 the slide-to-stop pose
  private slideDir = new THREE.Vector2(1, 0);
  private sparkClock = 0;
  /** World-space effects (slide sparks and skid marks). The scene adds them to the world. */
  readonly fx = new THREE.Group();
  private sparks: { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; size: number }[] = [];
  /** Sprint wind: thin streaks of air rushing past the body. */
  private winds: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; vel: THREE.Vector3; age: number; life: number; len: number }[] = [];
  private windDebt = 0;
  private marks: { mesh: THREE.Mesh; from: THREE.Vector3; life: number }[] = [];
  private sparkMat: THREE.MeshBasicMaterial;
  private markMat: THREE.MeshBasicMaterial;

  /** Change the player color (picked in the lobby). */
  readonly recolor: (hex: number) => void;

  /**
   * `lite`: a body for a match (render/scene.ts). Built lighter (render/detail.ts) and casting its shadow
   * from a much lighter copy in one draw call. Close-ups (the lobby stage, the dev pose tools) leave it off.
   */
  /** The body's color (dark palette picks stay dark); `fxColor` is the bright one for sparks, afterimages and the hot aura. */
  private color: number;
  private fxColor: number;

  constructor(fx: number, glintTexture: THREE.Texture, private readonly lite = false) {
    const color = bodyHex(fx);
    this.color = color; this.fxColor = fx;
    const c = new THREE.Color(color);
    const shell = new THREE.MeshStandardMaterial({ color: 0xd4d8e0, roughness: 0.45, metalness: 0.25, emissive: c, emissiveIntensity: 0.12 });
    const accent = new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.3, emissive: c, emissiveIntensity: 0.6 });
    const joint = new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.6, metalness: 0.4 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.45, metalness: 0.7 });
    const tan = new THREE.MeshStandardMaterial({ color: 0xa48d62, roughness: 0.75, metalness: 0.05 });
    const launcherOlive = new THREE.MeshStandardMaterial({ color: 0x4a5236, roughness: 0.7, metalness: 0.15 });
    const lens = new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.1, metalness: 0.9, emissive: c, emissiveIntensity: 0.35 });
    // Tactical look: a faceted mannequin in a muted take on your color, with dark joints and a plate carrier.
    const tacTint = (hex: number) => new THREE.Color(hex).lerp(new THREE.Color(0x3a4048), 0.48);
    const tShell = new THREE.MeshStandardMaterial({ color: tacTint(color), roughness: 0.72, metalness: 0.08, flatShading: true, emissive: c, emissiveIntensity: 0.04 });
    const tBand = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.8, metalness: 0.15, flatShading: true });
    // Visor: brighter than the other color trim, with an additive halo around it.
    const visorMat = new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.1, emissive: c, emissiveIntensity: 2.2 });
    const visorHalo = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
    this.materials = [{ mat: shell, base: 0.12, shimmer: 0 }, { mat: accent, base: 0.6, shimmer: 1 }, { mat: tShell, base: 0.04, shimmer: 0.25 }];
    this.recolor = (fxHex: number) => {
      const hex = bodyHex(fxHex);
      this.color = hex; this.fxColor = fxHex; accent.color.setHex(hex); lens.emissive.setHex(hex); tShell.color.copy(tacTint(hex)); visorMat.color.setHex(hex); visorMat.emissive.setHex(hex); visorHalo.color.setHex(hex);
      this.cyber.recolor(hex);
      for (const mk of this.mechs) mk.look.recolor(hex);
      this.heavyRifle.recolor(hex);
      this.sparkMat?.color.setHex(fxHex); this.markMat?.color.setHex(fxHex);
      for (const gh of this.ghosts) gh.mat.color.setHex(fxHex);
    };

    this.root.add(this.body);
    this.body.add(this.pivot);

    // Shield bubble: a see-through sphere with a bright rim (fresnel), a few slow bands of
    // light sliding over it, and a soft fill. Additive, so it glows over the floor.
    this.shieldMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(SHIELD_COLOR) }, uTime: { value: 0 }, uAlpha: { value: 1 } },
      vertexShader: `
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
          vV = normalize(cameraPosition - wp.xyz);
          vP = position;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        uniform vec3 uColor; uniform float uTime; uniform float uAlpha;
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.4);
          float bands = smoothstep(0.82, 1.0, sin(vP.y * 9.0 - uTime * 2.6)) * 0.35;
          float a = (0.07 + rim * 0.95 + bands * (0.3 + rim)) * uAlpha;
          gl_FragColor = vec4(mix(uColor, vec3(1.0), rim * 0.45) * a, a);
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.FrontSide,
    });
    this.shieldBubble = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), this.shieldMat);
    this.shieldBubble.position.y = 0.92;
    this.shieldBubble.scale.setScalar(SHIELD_RADIUS);
    this.shieldBubble.renderOrder = 5;
    this.shieldBubble.visible = false;
    this.root.add(this.shieldBubble);
    this.pivot.position.y = PIVOT_Y;
    this.pivot.add(this.model);
    this.model.position.y = -PIVOT_Y;
    const m = this.model;
    this.spine.position.y = WAIST_Y;
    m.add(this.spine);
    this.upper.position.y = -WAIST_Y;
    this.spine.add(this.upper);
    const u = this.upper; // upper-body parts use model coordinates too

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const ellipsoid = (rx: number, ry: number, rz: number) => new THREE.SphereGeometry(1, 20, 14).scale(rx, ry, rz);
    const alongX = (geo: THREE.BufferGeometry) => geo.rotateZ(-Math.PI / 2);

    const robot = (o: THREE.Object3D) => { this.robotParts.push(o); return o; };
    const tac = (o: THREE.Object3D) => { this.tacParts.push(o); return o; };
    const facet = (rx: number, ry: number, rz: number, w = 16, h = 12) => new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz);
    const taper = (top: number, bottom: number, height: number, sides = 14) => new THREE.CylinderGeometry(top, bottom, height, sides);

    // ---- torso (robot)
    robot(add(m, ellipsoid(0.17, 0.11, 0.2), shell, 0, HIP_Y + 0.02, 0)); // pelvis
    robot(add(m, new THREE.CylinderGeometry(0.1, 0.12, 0.2, 14), joint, 0, HIP_Y + 0.16, 0)); // waist
    robot(add(u, ellipsoid(0.19, 0.25, 0.25), shell, 0, 1.3, 0)); // chest
    robot(add(u, new THREE.BoxGeometry(0.06, 0.16, 0.24), accent, 0.17, 1.33, 0)); // chest plate
    robot(add(u, ellipsoid(0.12, 0.08, 0.1), joint, -0.17, 1.3, 0)); // back pack
    robot(add(u, new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10), joint, 0, 1.55, 0)); // neck
    this.head.position.set(0, NECK_Y, 0);
    u.add(this.head);
    robot(add(this.head, ellipsoid(0.14, 0.16, 0.13), shell, 0.01, 1.68 - NECK_Y, 0)); // head
    robot(add(this.head, new THREE.BoxGeometry(0.05, 0.06, 0.2), accent, 0.13, 1.7 - NECK_Y, 0)); // visor
    for (const side of [-1, 1]) robot(add(u, new THREE.SphereGeometry(0.085, 14, 10), shell, 0, SHOULDER_HEIGHT + 0.06, side * 0.25)); // shoulder caps

    // ---- torso (tactical): V-taper chest under a plate carrier, belt, faceless head
    tac(add(m, facet(0.15, 0.11, 0.18), tShell, 0, HIP_Y + 0.03, 0)); // pelvis
    tac(add(m, taper(0.125, 0.135, 0.06, 16), tBand, 0, HIP_Y + 0.11, 0)); // belt
    tac(add(u, taper(0.13, 0.12, 0.14, 16), tShell, 0, 1.09, 0)); // abdomen
    tac(add(u, taper(0.16, 0.135, 0.05, 16), tBand, 0, 1.175, 0)); // band under the chest
    tac(add(u, taper(0.27, 0.165, 0.3, 12).scale(0.66, 1, 1), tShell, 0, 1.34, 0)); // chest, wide at the shoulders
    tac(add(u, taper(0.11, 0.27, 0.08, 12).scale(0.66, 1, 1), tShell, 0, 1.53, 0)); // shoulder slope up to the neck
    tac(add(u, new THREE.BoxGeometry(0.05, 0.21, 0.25), tBand, 0.145, 1.3, 0)); // plate carrier, front
    tac(add(u, new THREE.BoxGeometry(0.06, 0.24, 0.27), tBand, -0.15, 1.31, 0)); // plate carrier, back
    tac(add(u, taper(0.05, 0.062, 0.09, 12), tBand, 0, 1.585, 0)); // neck
    this.tacHead.push(tac(add(this.head, facet(0.125, 0.155, 0.115, 18, 14), tShell, 0.015, 1.69 - NECK_Y, 0))); // head
    this.tacHead.push(tac(add(this.head, new THREE.BoxGeometry(0.05, 0.05, 0.19), visorMat, 0.12, 1.705 - NECK_Y, 0))); // glowing visor
    const halo = tac(add(this.head, new THREE.BoxGeometry(0.075, 0.085, 0.24), visorHalo, 0.118, 1.705 - NECK_Y, 0)) as THREE.Mesh; // its soft glow
    halo.castShadow = false;
    this.tacHead.push(halo);
    for (const side of [-1, 1]) {
      tac(add(u, facet(0.075, 0.075, 0.075), tBand, 0, SHOULDER_HEIGHT + 0.04, side * 0.25)); // shoulder joint
      tac(add(u, facet(0.09, 0.085, 0.08), tShell, -0.005, SHOULDER_HEIGHT + 0.08, side * 0.275)); // deltoid
      tac(add(u, new THREE.BoxGeometry(0.07, 0.05, 0.02), accent, 0, SHOULDER_HEIGHT + 0.05, side * 0.36)); // patch in your color
    }

    // ---- legs: hip -> knee -> ankle, each a pivot
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(0, HIP_Y, side * 0.11);
      robot(add(hip, new THREE.SphereGeometry(0.075, 12, 10), joint));
      robot(add(hip, new THREE.CapsuleGeometry(0.075, THIGH - 0.15, 4, 10), shell, 0, -THIGH / 2, 0));
      tac(add(hip, facet(0.072, 0.072, 0.072), tBand));
      tac(add(hip, taper(0.07, 0.088, THIGH - 0.05, 14), tShell, 0, -THIGH / 2, 0)); // thigh
      const knee = new THREE.Group();
      knee.position.y = -THIGH;
      hip.add(knee);
      robot(add(knee, new THREE.SphereGeometry(0.065, 12, 10), joint));
      robot(add(knee, new THREE.CapsuleGeometry(0.065, SHIN - 0.13, 4, 10), shell, 0, -SHIN / 2, 0));
      tac(add(knee, facet(0.062, 0.062, 0.062), tBand));
      tac(add(knee, facet(0.035, 0.06, 0.055, 10, 8), tBand, 0.06, -0.03, 0)); // knee pad
      tac(add(knee, taper(0.048, 0.066, SHIN - 0.05, 14), tShell, 0, -SHIN / 2, 0)); // shin
      const ankle = new THREE.Group();
      ankle.position.y = -SHIN;
      knee.add(ankle);
      robot(add(ankle, new THREE.BoxGeometry(0.24, 0.08, 0.12), joint, 0.05, -0.02, 0)); // boot
      robot(add(ankle, new THREE.BoxGeometry(0.1, 0.03, 0.125), accent, 0.12, -0.05, 0)); // toe cap
      tac(add(ankle, new THREE.BoxGeometry(0.25, 0.09, 0.115), tBand, 0.05, -0.025, 0)); // boot
      m.add(hip);
      this.legs.push({ hip, knee, ankle });
    }

    // ---- rifle: a chassis bolt-action sniper. Pivot at the right shoulder pocket, barrel along +X.
    // Tan furniture and a fat scope so it reads as a sniper (not a stick) against the floor and the white body.
    const g = this.gun;
    g.position.set(0.2, SHOULDER_HEIGHT, 0.13);
    g.scale.set(1, 1.3, 1.3); // chunkier cross-section so it still reads at game zoom (length unchanged)
    const r = this.rifle;
    g.add(r);
    add(r, new THREE.BoxGeometry(0.04, 0.17, 0.07), joint, -0.25, -0.04, 0); // butt pad
    add(r, new THREE.BoxGeometry(0.24, 0.05, 0.06), tan, -0.12, -0.095, 0); // stock, lower spine
    add(r, new THREE.BoxGeometry(0.22, 0.06, 0.065), tan, -0.11, 0.04, 0); // stock, cheek riser (gap below = thumbhole)
    add(r, new THREE.BoxGeometry(0.05, 0.19, 0.06), tan, -0.2, -0.03, 0); // stock, rear upright
    add(r, new THREE.BoxGeometry(0.06, 0.12, 0.06), tan, 0.03, -0.04, 0); // stock, wrist
    add(r, new THREE.BoxGeometry(0.42, 0.095, 0.078), tan, 0.27, 0, 0); // chassis / receiver
    const grip = add(r, new THREE.BoxGeometry(0.05, 0.13, 0.05), metal, 0.1, -0.1, 0);
    grip.rotation.z = 0.35;
    add(r, new THREE.BoxGeometry(0.09, 0.012, 0.03), metal, 0.17, -0.07, 0); // trigger guard
    const mag = add(r, new THREE.BoxGeometry(0.09, 0.12, 0.062), metal, 0.31, -0.1, 0); // box magazine
    mag.rotation.z = 0.08;
    add(r, new THREE.CylinderGeometry(0.01, 0.01, 0.08, 8).rotateX(Math.PI / 2), metal, 0.2, 0.025, 0.07); // bolt
    add(r, new THREE.SphereGeometry(0.024, 10, 8), metal, 0.2, 0.025, 0.11); // bolt knob
    add(r, new THREE.BoxGeometry(0.36, 0.08, 0.072), tan, 0.66, -0.005, 0); // handguard
    add(r, new THREE.BoxGeometry(0.36, 0.016, 0.04), metal, 0.66, 0.042, 0); // top rail
    add(r, new THREE.BoxGeometry(0.2, 0.022, 0.074), accent, 0.66, -0.01, 0); // player-color band
    for (const z of [-0.022, 0.022]) add(r, alongX(new THREE.CylinderGeometry(0.011, 0.011, 0.3, 8)), metal, 0.68, -0.06, z); // folded bipod legs
    add(r, new THREE.BoxGeometry(0.04, 0.03, 0.06), metal, 0.83, -0.05, 0); // bipod hinge
    this.barrel = add(r, alongX(new THREE.CylinderGeometry(0.019, 0.023, 0.56, 12)), metal, 1.12, 0, 0); // barrel
    this.brake = add(r, new THREE.BoxGeometry(0.12, 0.055, 0.06), metal, 1.45, 0, 0); // muzzle brake
    // Scope: big objective bell, turrets, two rings
    add(r, alongX(new THREE.CylinderGeometry(0.033, 0.033, 0.36, 16)), metal, 0.31, 0.11, 0);
    add(r, alongX(new THREE.CylinderGeometry(0.042, 0.035, 0.09, 16)), metal, 0.1, 0.11, 0); // eyepiece
    add(r, alongX(new THREE.CylinderGeometry(0.058, 0.034, 0.11, 16)), metal, 0.54, 0.11, 0); // objective bell
    add(r, alongX(new THREE.CylinderGeometry(0.052, 0.052, 0.006, 16)), lens, 0.597, 0.11, 0);
    add(r, new THREE.CylinderGeometry(0.02, 0.02, 0.045, 10), metal, 0.31, 0.155, 0); // elevation turret
    add(r, new THREE.CylinderGeometry(0.018, 0.018, 0.04, 10).rotateX(Math.PI / 2), metal, 0.31, 0.11, 0.05); // windage turret
    for (const x of [0.22, 0.4]) add(r, new THREE.BoxGeometry(0.03, 0.06, 0.05), metal, x, 0.065, 0); // rings
    // Grenade Launcher (the power-up): same pivot and hand holds, shown instead of the rifle while you have grenades.
    this.launcher = buildLauncher({ joint, metal, accent, body: launcherOlive });
    this.launcher.visible = false;
    g.add(this.launcher);
    // Rocket Launcher (the power-up): a shoulder-fired tube on the same pivot and hand holds.
    this.rpg = buildRpg({ joint, metal, accent, body: launcherOlive });
    this.rpg.group.visible = false;
    g.add(this.rpg.group);
    u.add(g);

    // Scope glint (shows when the empowered shot is ready)
    this.glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTexture, color: 0xffffff, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.glint.position.set(0.62, 0.11, 0);
    this.glint.renderOrder = 10;
    this.glint.visible = false;
    g.add(this.glint);

    // ---- cyber sniper look: its own body parts on the same bones, and its own rifle on the same pivot.
    this.cyber = buildCyber(color, {
      model: m, upper: u, head: this.head, neckY: NECK_Y, legs: this.legs, rifleParent: g,
      upperArm: UPPER_ARM, foreArm: FOREARM, hipY: HIP_Y, thigh: THIGH, shin: SHIN, shoulderY: SHOULDER_HEIGHT,
    });
    this.materials.push(...this.cyber.flash);
    this.lookBones = {
      model: m, upper: u, head: this.head, neckY: NECK_Y, legs: this.legs,
      upperArm: UPPER_ARM, foreArm: FOREARM, hipY: HIP_Y, thigh: THIGH, shin: SHIN, shoulderY: SHOULDER_HEIGHT,
    };
    // Only the body you wear is built (the rest of the F2 'Body' looks are built the first time you pick
    // one): building all eighteen made each player cost a big stall when a match started.
    this.buildLook(settings.bodyStyle, false);
    if (lite) lightenGroup(this.cyber.rifle.group); // the default rifle: a few draw calls instead of a dozen
    this.heavyRifle = buildHeavyRifle(color, g);
    this.materials.push(...this.heavyRifle.flash);
    this.tailState = this.cyber.tails.map((chain) => chain.map(() => [0, 0, 0, 0]));

    // ---- arms: solved each frame from shoulder to the hand holds on the rifle (two-bone IK)
    const armSeg = (r: number) => robot(add(u, new THREE.CylinderGeometry(r, r * 0.9, 1, 10), shell)) as THREE.Mesh;
    // Tactical arms taper from shoulder to wrist (the cylinder's +Y end points down the arm).
    const tacSeg = (r: number) => tac(add(u, taper(r * 0.8, r, 1, 14), tShell)) as THREE.Mesh;
    for (const side of [1, -1]) {
      this.arms.push({
        shoulder: new THREE.Vector3(0, SHOULDER_HEIGHT + 0.04, side * 0.25),
        upper: armSeg(0.055),
        fore: armSeg(0.048),
        elbow: robot(add(u, new THREE.SphereGeometry(0.055, 10, 8), joint)) as THREE.Mesh,
        hand: robot(add(u, new THREE.SphereGeometry(0.05, 10, 8), joint)) as THREE.Mesh,
        tac: {
          upper: tacSeg(0.062), fore: tacSeg(0.052),
          elbow: tac(add(u, facet(0.05, 0.05, 0.05), tBand)) as THREE.Mesh,
          hand: tac(add(u, facet(0.05, 0.045, 0.045, 12, 8), tBand)) as THREE.Mesh,
        },
        cyber: this.cyber.arms[side === 1 ? 0 : 1],
        mech: this.mechs.map((mk) => mk.look.arms[side === 1 ? 0 : 1]),
        // Right hand on the pistol grip, left hand under the handguard.
        grip: side === 1 ? new THREE.Vector3(0.11, -0.08, 0.0) : new THREE.Vector3(0.44, -0.06, 0),
        pole: side === 1 ? new THREE.Vector3(-0.4, -1, 0.35) : new THREE.Vector3(0.1, -1, -0.5),
      });
    }

    // Phase afterimages: the whole body cloned (geometry shared) in one flat glowing material.
    for (let i = 0; i < GHOSTS; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: fx, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const root = new THREE.Group();
      const body = this.ghostBody(mat);
      root.add(body);
      root.visible = false;
      this.ghosts.push({ root, parts: flatten(body), mat, life: 0, max: 1, peak: 0 });
    }

    // Phase slide: sparks off the dragging knee and hand, and two skid marks on the floor.
    this.sparkMat = new THREE.MeshBasicMaterial({ color: fx, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.markMat = new THREE.MeshBasicMaterial({ color: fx, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const sparkGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(sparkGeo, i % 3 ? this.sparkMat : _whiteSpark);
      mesh.visible = false;
      this.fx.add(mesh);
      this.sparks.push({ mesh, vel: new THREE.Vector3(), life: 0, size: 1 });
    }
    // Sprint wind: tapered spindles (a stretched low-poly sphere), additive so they read as air, not objects.
    const windGeo = new THREE.SphereGeometry(0.5, 6, 3);
    for (let i = 0; i < 40; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xeaf4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(windGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 2;
      this.fx.add(mesh);
      this.winds.push({ mesh, mat, vel: new THREE.Vector3(), age: 0, life: 0, len: 1 });
    }
    const markGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0); // along +X from its start
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(markGeo, this.markMat);
      mesh.visible = false;
      mesh.renderOrder = 1;
      this.fx.add(mesh);
      this.marks.push({ mesh, from: new THREE.Vector3(), life: 0 });
    }
  }

  /**
   * A Phase blink from one spot to another. The afterimages are posed on the next update, in the
   * skid pose the body snaps into: a bright shell left standing where you were, a few stretched
   * smears along the path that vanish almost at once, and the body flashing where it lands.
   */
  phaseTrail(fromX: number, fromZ: number, toX: number, toZ: number) {
    this.pendingTrail = { fromX, fromZ, toX, toZ };
    this.phaseFlash = 1;
    const len = Math.hypot(toX - fromX, toZ - fromZ);
    if (len > 1e-3) this.slideDir.set((toX - fromX) / len, (toZ - fromZ) / len);
    this.slideAge = 0;
    this.marks.forEach((m) => { m.life = 0; m.mesh.visible = false; });
  }

  private placeTrail(t: { fromX: number; fromZ: number; toX: number; toZ: number }) {
    const src = flatten(this.body);
    const yaw = Math.atan2(t.toZ - t.fromZ, t.toX - t.fromX);
    const n = this.ghosts.length;
    this.ghosts.forEach((gh, i) => {
      const f = i / (n - 1); // 0 = where the blink started, 1 = where it landed
      gh.parts.forEach((o, j) => {
        const s = src[j];
        if (!s) return;
        o.position.copy(s.position); o.quaternion.copy(s.quaternion); o.scale.copy(s.scale); o.visible = s.visible;
      });
      gh.root.position.set(t.fromX + (t.toX - t.fromX) * f * 0.92, 0, t.fromZ + (t.toZ - t.fromZ) * f * 0.92);
      gh.root.rotation.y = -yaw;
      gh.mat.color.setHex(this.fxColor);
      if (i === 0) {
        // The shell left behind: holds for a beat, white-hot, then fades.
        gh.mat.color.lerp(_white, 0.55);
        gh.root.scale.set(1.04, 1.04, 1.04);
        gh.max = gh.life = 0.42; gh.peak = 0.95;
      } else {
        // Smears along the path: stretched along the travel and gone in a blink.
        gh.root.scale.set(1.9, 1, 0.85);
        gh.max = gh.life = 0.09 + 0.1 * f; gh.peak = 0.3 + 0.25 * f;
      }
      gh.root.visible = true;
    });
  }

  private updateGhosts(dt: number) {
    for (const gh of this.ghosts) {
      if (!gh.root.visible) continue;
      gh.life -= dt;
      const f = Math.max(0, gh.life / gh.max);
      gh.mat.opacity = gh.peak * f * f;
      if (gh.life <= 0) gh.root.visible = false;
    }
  }

  /** A leg's place in its stride, 0..1: 0 = foot lands (in front), RUN_STANCE = toe-off (behind), then the swing forward. */
  private legPhase(i: number) {
    const u = (this.bob - Math.PI / 2 + (i === 0 ? 0 : Math.PI)) / TAU;
    return u - Math.floor(u);
  }

  /** How far the planted foot travels under the hip during one stance (it stays put on the floor, the body moves over it). */
  private stanceReach(speed: number) {
    return Math.min(1.25, (speed * RUN_STANCE * TAU) / Math.max(1, this.cadence));
  }

  /** Two-bone leg IK in the leg's plane: thigh pitch from straight down (+ = forward) and knee bend that put the ankle at (fwd, down) from the hip. */
  private legIk(fwd: number, down: number) {
    const L = Math.min(Math.hypot(fwd, down), (THIGH + SHIN) * 0.999);
    const cosK = (L * L - THIGH * THIGH - SHIN * SHIN) / (2 * THIGH * SHIN);
    const knee = Math.acos(Math.max(-1, Math.min(1, cosK)));
    const beta = Math.atan2(SHIN * Math.sin(knee), THIGH + SHIN * Math.cos(knee)); // the shin trails the thigh line
    return { pitch: Math.atan2(fwd, down) + beta, knee };
  }

  /** Sprint leg pose. Stance: the foot is locked to the floor while the body passes over it. Swing: heel kicks up, the foot comes through and reaches out to land. */
  private runLeg(u: number, speed: number) {
    const G = GAITS[settings.sprintGait] ?? GAITS.current;
    const D = this.stanceReach(speed);
    const lean = this.lean.x; // the body pitches forward by this, so the thigh angle in the body frame is larger
    const hipUp = this.runHeight(speed) + HIP_Y * Math.cos(lean) - ANKLE_UP; // hip height above a planted ankle
    let fwd: number, up: number, toe = 0;
    if (u < RUN_STANCE) {
      fwd = D * (0.5 - u / RUN_STANCE);
      up = 0;
    } else {
      const t = (u - RUN_STANCE) / (1 - RUN_STANCE);
      const ease = 1 - Math.pow(1 - t, 2.2); // the foot comes through under the hip right away (heel to the seat), then reaches out
      fwd = -D / 2 + D * ease;
      up = (0.42 + 0.16 * G.lift) * Math.sin(Math.PI * Math.pow(t, 0.6)); // heel folds up under the hip early, then the shin opens to land
      toe = 0.4 * Math.sin(Math.PI * t);
    }
    if ((settings.sprintGait === 'stride' || settings.sprintGait === 'sprint') && u >= RUN_STANCE) return this.strideSwing((u - RUN_STANCE) / (1 - RUN_STANCE), D, hipUp, lean);
    const r = this.legIk(fwd, hipUp - up);
    const hip = r.pitch + lean;
    return { hip, knee: r.knee, ankle: -(r.pitch - r.knee) - toe };
  }

  /**
   * Long-stride swing (sprintGait 'stride'): a pendulum, not a pedal. The leg leaves the floor straight out behind,
   * the heel lifts behind it (thigh still back), then the thigh swings through and the shin opens out long to land.
   * Thigh (world pitch, + = forward) and knee are keyed; the ends come from the planted poses so it meets the stance.
   */
  private strideSwing(t: number, D: number, hipUp: number, lean: number) {
    const off = this.legIk(-D / 2, hipUp), on = this.legIk(D / 2, hipUp);
    // Full sprint: a harder push-off, heel snapped up tight, and a high knee drive before the shin punches out to land.
    const full = settings.sprintGait === 'sprint';
    const thighKeys = full ? [off.pitch, off.pitch - 0.2, 0.15, 0.95, 0.95, on.pitch] : [off.pitch, off.pitch - 0.15, -0.05, 0.55, 0.8, on.pitch];
    const kneeKeys = full ? [off.knee, 0.9, 2.0, 1.55, 0.5, on.knee] : [off.knee, 0.55, 1.5, 1.3, 0.45, on.knee];
    const times = full ? [0, 0.16, 0.42, 0.66, 0.84, 1] : [0, 0.2, 0.45, 0.65, 0.82, 1];
    const pitch = keyed(times, thighKeys, t), knee = keyed(times, kneeKeys, t);
    const hip = pitch + lean;
    return { hip, knee, ankle: -(pitch - knee) - 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.3)) }; // toe trails behind, then levels to land
  }

  /** Body height for the sprint: the knee gives a little under each landing; between steps the body floats on a short arc. */
  private runHeight(speed: number) {
    const G = GAITS[settings.sprintGait] ?? GAITS.current;
    const D = this.stanceReach(speed);
    const kBase = 0.08 + G.knee * 0.2; // knee bend at touchdown and toe-off
    const R = Math.hypot(THIGH + SHIN * Math.cos(kBase), SHIN * Math.sin(kBase));
    const edge = Math.sqrt(Math.max(0.01, R * R - (D / 2) ** 2)); // hip height above the ankle at touchdown
    const base = edge + ANKLE_UP - HIP_Y * Math.cos(this.lean.x);
    const u0 = this.legPhase(0) % 0.5; // both legs share the same rhythm, half a stride apart
    if (u0 < RUN_STANCE) return base - (0.02 + 0.05 * G.flex) * Math.sin(Math.PI * u0 / RUN_STANCE);
    const t = (u0 - RUN_STANCE) / (0.5 - RUN_STANCE);
    const flight = ((0.5 - RUN_STANCE) * TAU) / Math.max(1, this.cadence);
    return base + (9.8 * flight * flight / 8) * Math.sin(Math.PI * t);
  }

  /** Sprint wind: streaks spawn just ahead of and around the body and rush back past it, fading in and out. */
  private updateWind(p: PlayerState, dt: number, speed: number, sprinting: boolean) {
    const level = WIND_LEVEL[settings.sprintWind] ?? 0;
    const fast = Math.min(1, speed / config.sprintSpeed);
    const amt = sprinting && p.hp > 0 ? level * fast * fast : 0;
    if (amt > 0.05 && speed > 0.5) {
      this.windDebt += dt * (10 + 26 * amt);
      const dx = p.vx / speed, dz = p.vz / speed;
      while (this.windDebt >= 1) {
        this.windDebt -= 1;
        const w = this.winds.find((q) => q.age >= q.life);
        if (!w) break;
        const side = (Math.random() < 0.5 ? -1 : 1) * (0.32 + Math.random() * 0.4);
        const ahead = 0.2 + Math.random() * 0.8;
        const y = 0.3 + Math.random() * 1.6;
        w.mesh.position.set(p.x + dx * ahead - dz * side, y, p.z + dz * ahead + dx * side);
        w.vel.set(-p.vx * 0.6, 0, -p.vz * 0.6); // drifts back, so it streams past at well over your speed
        w.mesh.rotation.set(0, -Math.atan2(dz, dx), 0);
        w.age = 0;
        w.life = 0.22 + Math.random() * 0.12;
        w.len = (0.5 + Math.random() * 0.7) * (0.6 + 0.4 * fast);
        w.mat.userData.peak = (0.25 + Math.random() * 0.25) * Math.min(1, amt * 1.4);
        w.mesh.visible = true;
      }
    } else this.windDebt = 0;
    for (const w of this.winds) {
      if (w.age >= w.life) continue;
      w.age += dt;
      if (w.age >= w.life) { w.mesh.visible = false; continue; }
      const t = w.age / w.life;
      w.mesh.position.addScaledVector(w.vel, dt);
      // Grows out to full length, then thins away.
      w.mesh.scale.set(w.len * (0.4 + 0.6 * Math.min(1, t * 3)), 0.026 * (1 - 0.5 * t), 0.026 * (1 - 0.5 * t));
      w.mat.opacity = (w.mat.userData.peak as number) * Math.sin(Math.PI * t);
    }
  }

  /** Slide sparks off the back knee and the dragging hand, and the skid marks they leave. */
  private updateFx(dt: number) {
    const big = settings.phaseLand === 'slide';
    const skate = settings.phaseLand === 'skate';
    const SLIDE_HOLD = big ? SLIDE_HOLD_BIG : skate ? SLIDE_HOLD_SKATE : SLIDE_HOLD_REC;
    const sliding = this.slideAmt > 0.4 && this.slideAge < SLIDE_HOLD;
    if (sliding) {
      this.root.updateMatrixWorld(true);
      const knee = this.legs[1].knee.getWorldPosition(_p1);
      const hand = this.arms[1].hand.getWorldPosition(_p2);
      const heel = this.legs[0].ankle.getWorldPosition(_p3);
      // Marks: one under the dragging knee, one under the braced front heel.
      const otherHeel = this.legs[1].ankle.getWorldPosition(_p4);
      (big ? [knee, heel] : skate ? [] : [heel]).forEach( // skate: sparks only, no scuff lines
        (pt, j, list) => {
        const i = list.length === 1 ? 1 : j;
        const m = this.marks[i];
        if (m.life <= 0) { m.from.set(pt.x, 0.012 + i * 0.002, pt.z); m.life = 1; }
        const dx = pt.x - m.from.x, dz = pt.z - m.from.z;
        const len = Math.hypot(dx, dz);
        m.mesh.position.copy(m.from);
        m.mesh.rotation.y = -Math.atan2(dz, dx);
        m.mesh.scale.set(Math.max(0.05, len), 1, big ? (i === 0 ? 0.2 : 0.14) : skate ? 0.1 : 0.08);
        m.mesh.visible = true;
      });
      this.sparkClock += dt;
      const every = big ? 0.008 : skate ? 0.02 : 0.045; // recover and skate: a few flecks off the feet, not a grind
      while (this.sparkClock > every) {
        this.sparkClock -= every;
        const from = skate ? (Math.random() < 0.5 ? heel : otherHeel) : !big ? heel : Math.random() < 0.6 ? knee : hand;
        const s = this.sparks.find((q) => q.life <= 0);
        if (!s) break;
        s.mesh.position.set(from.x, 0.06, from.z);
        // Thrown back along the slide and up, fanned out.
        const a = Math.atan2(-this.slideDir.y, -this.slideDir.x) + (Math.random() - 0.5) * 1.3;
        const sp = skate ? 1 + Math.random() * 2 : 2 + Math.random() * 4;
        s.vel.set(Math.cos(a) * sp, (skate ? 0.6 : 1.5) + Math.random() * (skate ? 1.4 : 3), Math.sin(a) * sp);
        s.life = skate ? 0.12 + Math.random() * 0.12 : 0.18 + Math.random() * 0.2;
        s.size = skate ? 0.5 : 1; // skate: small, faint flecks
        s.mesh.visible = true;
      }
    }
    for (const s of this.sparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.vel.y -= 14 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      if (s.mesh.position.y < 0.03) { s.mesh.position.y = 0.03; s.vel.y *= -0.3; }
      s.mesh.scale.setScalar(s.size * Math.max(0, s.life / 0.3));
      if (s.life <= 0) s.mesh.visible = false;
    }
    let markLife = 0;
    for (const m of this.marks) {
      if (m.life <= 0) continue;
      if (!sliding) m.life -= dt / (big ? 0.9 : skate ? 0.6 : 0.4);
      if (m.life <= 0) m.mesh.visible = false;
      markLife = Math.max(markLife, m.life);
    }
    this.markMat.opacity = (big ? 0.9 : skate ? 0.45 : 0.35) * markLife * markLife;
  }

  /** The body to show: the worn skin, or (Raptor, the default) the F2 'Body' look. */
  private lookId() { return this.skin && this.skin !== 'raptor' ? this.skin : settings.bodyStyle; }

  /** Put on a skin (src/skins.ts) now, building it if needed, so a loading screen can compile its shaders. */
  wear(skin: string | null) {
    this.skin = skin;
    const look = this.lookId();
    if (look !== this.look) this.applyLook(look);
  }

  private applyLook(look: string) {
    this.look = look;
    this.buildLook(look);
    for (const o of this.robotParts) o.visible = look === 'robot';
    const armored = this.mechs.some((mk) => mk.variant === look && mk.overTac);
    for (const o of this.tacParts) o.visible = look === 'tactical' || armored;
    for (const o of this.tacHead) o.visible = look === 'tactical';
    for (const o of this.cyber.parts) o.visible = look === 'cyber';
    for (const mk of this.mechs) for (const o of mk.look.parts) o.visible = mk.variant === look;
  }

  /** Show every afterimage once (for shader prewarming). */
  showGhosts(on: boolean) { for (const gh of this.ghosts) gh.root.visible = on; }

  /** Called once per frame. */
  update(p: PlayerState, dt: number, frozen: boolean, time: number) {
    const k = (rate: number) => 1 - Math.exp(-rate * dt); // framerate-independent smoothing
    // A Phase blink uses the roll stance for its short recovery, but the body doesn't tumble.
    const rolling = p.stance === 'roll' && !p.rollPhased;
    const rifleStyle = settings.rifleStyle;
    // Launcher (yusef 2026-12-05): you keep carrying the rifle; the tube only comes out for the Aim
    // kneel, swung up onto the shoulder (rpgAmt), and goes with the shot.
    const rocket = (p.rocketShots ?? 0) > 0 && (p.stance === 'kneel' || this.rpgAmt > 0.3);
    const rifleOut = p.grenadeShots === 0 && !rocket;
    this.rifle.visible = rifleOut && rifleStyle === 'classic';
    this.cyber.rifle.group.visible = rifleOut && rifleStyle === 'cyber';
    this.heavyRifle.group.visible = rifleOut && rifleStyle === 'heavy';
    this.launcher.visible = p.grenadeShots > 0 && !rocket;
    this.rpg.group.visible = rocket;
    this.rpg.warhead.visible = rocket && p.boltTicks === 0; // loaded (the next one slides in after the reload)
    if (!frozen) this.updateGhosts(dt);
    const look = this.lookId();
    if (look !== this.look) this.applyLook(look);
    const shortRifle = settings.rifleLength === 'short';
    if (shortRifle !== this.shortRifle || rifleStyle !== this.cyberRifle) {
      // Short: half the barrel (the brake moves in with it); the chassis and scope stay.
      this.shortRifle = shortRifle;
      this.cyberRifle = rifleStyle;
      for (const [barrel, brake] of [[this.barrel, this.brake], [this.cyber.rifle.barrel, this.cyber.rifle.brake], [this.heavyRifle.barrel, this.heavyRifle.brake]]) {
        barrel.scale.x = shortRifle ? 0.5 : 1;
        barrel.position.x = shortRifle ? 0.98 : 1.12;
        brake.position.x = shortRifle ? 1.17 : 1.45;
      }
    }
    const tactical = settings.walkStyle === 'tactical';
    const G = GAITS[settings.sprintGait] ?? GAITS.current;
    const swayAmt = SWAY[settings.sprintSway] ?? 0;
    const eyeAim = settings.aimPose === 'eye';
    const slideOn = settings.phaseLand !== 'old';
    const bigSlide = settings.phaseLand === 'slide';
    const skate = settings.phaseLand === 'skate';
    const SLIDE_HOLD = bigSlide ? SLIDE_HOLD_BIG : skate ? SLIDE_HOLD_SKATE : SLIDE_HOLD_REC;
    const SLIDE_END = bigSlide ? SLIDE_DONE_BIG : skate ? SLIDE_DONE_SKATE : SLIDE_DONE_REC;
    const W = bigSlide ? 1 : skate ? 0 : 0.4; // recover: a much lighter version of the heel-slide pose; skate has its own
    const skidding = p.stance === 'roll' && p.rollPhased;
    if (!frozen) {
      // The slide plays out on its own clock, a beat longer than the sim's skid. Moving off or aiming cuts it short.
      const cut = !skidding && (p.ads || Math.hypot(p.vx, p.vz) > config.walkSpeed * 0.5 || p.stance === 'roll' || p.stance === 'sprint');
      this.slideAge = Math.min(SLIDE_DONE, this.slideAge + dt * (cut ? 3 : 1));
      if (this.slideAge >= SLIDE_END) this.slideAge = SLIDE_DONE;
      if (skidding) this.slideAge = Math.min(this.slideAge, SLIDE_HOLD - 0.06); // hold for as long as the sim's slide lasts
      if (!slideOn) this.slideAge = SLIDE_DONE;
    }
    // Pose amount: snaps in on landing, holds through the slide, then lets go (the spring up is in the rise term).
    const sa = this.slideAge;
    this.slideAmt = sa >= SLIDE_DONE ? 0 : ramp(sa, 0, SLIDE_IN) * (1 - ramp(sa, SLIDE_HOLD, SLIDE_END));
    // Skate: turned side-on, feet wide, sliding to a stop like on a skateboard.
    const sk = skate ? this.slideAmt : 0;
    // Spring out of it: a quick rise that overshoots tall, then settles.
    const rise = sa > SLIDE_HOLD && sa < SLIDE_END ? W * Math.sin(Math.PI * (sa - SLIDE_HOLD) / (SLIDE_END - SLIDE_HOLD)) : 0;

    // ---- roll phase, 0..1, straight from the sim's roll timer so it lines up with the movement.
    const total = p.rollTotalTicks > 1 ? p.rollTotalTicks : secToTicks(config.rollTime);
    const t = rolling ? Math.min(1, 1 - p.rollTicks / total) : 1;

    // ---- facing. The aim (cone, laser) always tracks the cursor; only the body turns:
    // into the roll, toward the run while sprinting (per settings), then back to the aim.
    const speed = Math.hypot(p.vx, p.vz);
    const sprinting = p.stance === 'sprint';
    if (!frozen) {
      const rollYaw = Math.atan2(p.rollDirZ, p.rollDirX);
      const runYaw = speed > 0.5 ? Math.atan2(p.vz, p.vx) : this.yaw;
      if (p.stance === 'roll' && p.rollPhased && skate) {
        this.yaw = approachAngle(this.yaw, rollYaw + SKATE_TURN, 26 * dt); // the blink lands you turning side-on
        this.recovering = true;
      } else if (p.stance === 'roll' && p.rollPhased) {
        this.yaw = rollYaw; // a blink faces where it went, then turns back to the aim
        this.recovering = true;
      } else if (skate && this.slideAmt > 0.3 && !p.ads && this.slideAge < SLIDE_HOLD) {
        // Swing side-on to the slide (left shoulder leading), fast, as you land.
        this.yaw = approachAngle(this.yaw, Math.atan2(this.slideDir.y, this.slideDir.x) + SKATE_TURN, 26 * dt);
        this.recovering = true;
      } else if (this.slideAmt > 0.5 && !p.ads && this.slideAge < SLIDE_HOLD) {
        this.yaw = Math.atan2(this.slideDir.y, this.slideDir.x); // still sliding: keep facing the way you went
        this.recovering = true;
      } else if (rolling) {
        this.yaw = approachAngle(this.yaw, rollYaw, 40 * dt);
        this.recovering = true;
      } else if (sprinting && settings.sprintFacing !== 'aim') {
        this.yaw = settings.sprintFacing === 'snap' ? runYaw : approachAngle(this.yaw, runYaw, 9.5 * dt); // ~540 deg/s
        this.recovering = true;
      } else if (this.recovering) {
        this.yaw = approachAngle(this.yaw, p.aim, 16 * dt); // ~0.2 s for a half turn, inside the gun-raise time
        if (Math.abs(wrapAngle(p.aim - this.yaw)) < 0.03) this.recovering = false;
      } else {
        this.yaw = p.aim;
      }
    }
    const yaw = this.yaw;
    this.root.rotation.y = -yaw;

    const fwdX = Math.cos(yaw), fwdZ = Math.sin(yaw);
    // Velocity in the body's local frame.
    const localFwd = (p.vx * fwdX + p.vz * fwdZ) / config.sprintSpeed;
    const localSide = (-p.vx * fwdZ + p.vz * fwdX) / config.sprintSpeed;

    // ---- roll shape. A ground roll, not a flip in the air:
    //   dive (body pitches forward, knees come up) -> roll over the shoulders as a tight ball
    //   -> come up with the legs already reaching into the run.
    if (rolling) {
      this.rollSpin = TAU * smoothstep(t / 0.86);
      this.tuck = ramp(t, 0, 0.16) - ramp(t, 0.58, 0.94);
      this.curl = 1.05 * (ramp(t, 0, 0.18) - ramp(t, 0.6, 0.92));
    } else if (!frozen) {
      // Normally already settled when the roll ends; this only smooths an early end (e.g. a rollback correction).
      if (this.wasRolling) { this.rollSpin %= TAU; if (this.rollSpin > Math.PI) this.rollSpin -= TAU; }
      this.rollSpin -= this.rollSpin * k(18);
      this.tuck -= this.tuck * k(18);
      this.curl -= this.curl * k(18);
    }
    this.wasRolling = rolling;
    this.pivot.rotation.set(0, 0, -this.rollSpin);

    if (!frozen) {
      this.sprintAmt += ((sprinting ? 1 : 0) - this.sprintAmt) * k(10);
      this.lean.x += ((rolling ? 0 : localFwd * (sprinting ? G.lean : 0.28)) - this.lean.x) * k(10);
      this.lean.y += ((rolling ? 0 : localSide * 0.28) - this.lean.y) * k(10);
      // Tactical: longer, calmer steps (a slow creep while aiming), so the legs stop windmilling.
      const cadence = (tactical ? 3.6 + Math.min(speed, config.sprintSpeed) * 1.5 : 6 + Math.min(speed, config.sprintSpeed) * 1.6) * (1 + (G.cadence - 1) * this.sprintAmt);
      this.bob += dt * cadence * (speed > 0.3 ? 1 : 0);
      this.cadence = cadence;
      this.aimAmt += ((eyeAim && p.ads && !sprinting && !rolling ? 1 : 0) - this.aimAmt) * k(16);
      this.kneel += ((p.stance === 'kneel' ? 1 : 0) - this.kneel) * k(16);
      // The tube swings up over the whole shoulder time (rocketShoulderTime), so it lands as the rocket is ready.
      const rpgCp = p.ads ? chargeProgress(p) : 1;
      const rpgTo = (p.rocketShots ?? 0) > 0 && p.stance === 'kneel' ? 1 - (1 - rpgCp) * (1 - rpgCp) : 0;
      this.rpgAmt += (rpgTo - this.rpgAmt) * k(rpgTo > this.rpgAmt ? 30 : 15);
      // Blink skid: snaps low (one knee nearly down, leaning back against the slide), then rises out of it.
      this.skid += ((skidding && !slideOn ? 1 : 0) - this.skid) * k(skidding ? 60 : 10);
      this.gunDown += ((sprinting || rolling || p.gunRaiseTicks > 0 ? 1 : 0) - this.gunDown) * k(rolling ? 24 : 12);
      this.recoil = Math.max(0, this.recoil - dt * 5);
      this.glintBurst = Math.max(0, this.glintBurst - dt / 0.35);
      // The stride keeps running through the roll (hidden by the tuck), so the legs come out of it mid-step.
      const moving = speed > 0.3;
      this.walk += ((moving ? Math.min(1, speed / config.walkSpeed) : 0) - this.walk) * k(rolling ? 30 : 8);
      if (rolling) {
        this.stepDir.set(1, 0); // rolling straight ahead in the body frame
      } else if (moving) {
        const n = Math.hypot(localFwd, localSide) || 1;
        this.stepDir.x += (localFwd / n - this.stepDir.x) * k(12);
        this.stepDir.y += (localSide / n - this.stepDir.y) * k(12);
      }
    }

    // ---- body: lean, kneel crouch, step bob, and lowered to the floor while tucked.
    const sl = this.slideAmt * W;
    // Tactical: a low, smooth glide (a small dip as each foot passes) instead of a hop on every step.
    const bobY = tactical
      ? (0.5 - 0.5 * Math.cos(this.bob * 2)) * (0.014 + G.bob * this.sprintAmt) * this.walk * (1 - this.tuck) - 0.07 * this.walk * (1 - this.sprintAmt)
      : Math.abs(Math.sin(this.bob)) * (0.05 + 0.04 * this.sprintAmt) * this.walk * (1 - this.tuck);
    const low = Math.max(this.kneel, 0.6 * this.skid);
    // Idle 'ready' stance: only while standing still (fades out as soon as you move, aim, roll or kneel).
    if (!frozen) this.idleAmt += ((settings.idleStance === 'ready' && !rolling && !sprinting && p.stance !== 'kneel' && speed < 0.3 ? 1 : 0) - this.idleAmt) * k(speed < 0.3 ? 5 : 14);
    const idle = this.idleAmt * (1 - this.tuck) * (1 - low) * (1 - this.slideAmt) * (1 - 0.6 * this.aimAmt);
    const breath = Math.sin(time * 1.9); // about 18 breaths a minute
    const sprintLow = G.crouch * this.sprintAmt * this.walk * (1 - this.tuck);
    // Sprint: feet locked to the floor while planted, so the body rides the legs (and floats a little between steps).
    const runW = tactical ? this.sprintAmt * this.walk * (1 - low) * (1 - this.tuck) * (1 - sl) * (1 - sk) : 0;
    const runY = runW > 0 ? this.runHeight(speed) : 0;
    this.body.position.y = (bobY - sprintLow) * (1 - runW) + runY * runW - low * THIGH - (PIVOT_Y - BALL_HEIGHT) * this.tuck - 0.36 * sl + 0.05 * rise - 0.2 * sk - (0.035 - 0.004 * breath) * idle;
    // Tactical: the hips shift over the planted foot.
    this.body.position.z = (tactical ? Math.sin(this.bob) * 0.025 * this.walk * (1 - this.sprintAmt) : 0) + 0.035 * idle; // weight over the back (right) leg
    // Long stride: lean from the hips, not the floor, so the body stays over its feet.
    this.body.position.x = settings.sprintGait === 'stride' || settings.sprintGait === 'sprint' ? -HIP_Y * Math.sin(this.lean.x) * runW : 0;
    // Hit stun: rock back from the impact, easing out as the stun ends.
    const stun = Math.min(1, p.stunTicks / Math.max(1, secToTicks(config.hitStunTime)));
    // (Skate leans away from the slide, toward the trailing right side.)
    this.body.rotation.set(this.lean.y + 0.2 * sk - 0.05 * idle, 0, -this.lean.x + 0.35 * stun * stun + 0.32 * this.skid + 0.42 * sl - 0.12 * rise);
    // Tactical: the pelvis turns with the stride and the chest turns back against it, so the rifle stays on the aim.
    // (Sprinting with planted feet, the pelvis stays square (the shoulders still turn): a hip turn swings the locked feet out sideways, like skating.)
    const twist = tactical ? Math.sin(this.bob) * (0.2 + G.twist * this.sprintAmt) * this.walk * (1 - this.tuck) * (1 - low) * (1 - runW) : 0;
    this.model.rotation.y = twist + 0.32 * idle; // hips bladed (left side toward the aim)
    const hunch = (tactical ? 0.1 * this.walk * (1 - this.sprintAmt) : 0) + G.hunch * this.sprintAmt * (1 - this.tuck) + 0.08 * this.aimAmt + 0.5 * sl + 0.1 * sk + (0.09 + 0.012 * breath) * idle;
    // Sprint sway: the chest and arms swing the rifle across the body with each stride
    // (a beat behind the step, so it reads as the rifle's weight being carried, not a twitch).
    // Torso-led gaits (graceful): the shoulders turn against the hips with each stride and carry the rifle with them,
    // so the sway comes from the body, not the arms.
    const torsoLed = G.torso > 0;
    const swayPhase = torsoLed ? -Math.sin(this.bob - 0.25) : Math.sin(this.bob - 0.5);
    const sway = swayAmt * this.sprintAmt * this.gunDown * this.walk * (1 - this.tuck) * (1 - sl) * (1 - sk);
    this.spine.rotation.set(0.25 * sway * swayPhase + 0.05 * idle, -twist - 0.32 * idle + (torsoLed ? G.torso : 0.55) * sway * swayPhase + Math.sin(this.bob) * (tactical ? G.sway : 0.14) * this.sprintAmt * (1 - this.tuck), -this.curl - 0.06 * this.sprintAmt - hunch);
    // Head: drops onto the scope while aiming (cheek on the stock, tilted toward the rifle); looks up out of a slide.
    this.head.position.set(0.06 * this.aimAmt, NECK_Y - 0.05 * this.aimAmt, 0.035 * this.aimAmt);
    this.head.rotation.set(0.18 * this.aimAmt - 0.05 * idle, 0, -0.32 * this.aimAmt + 0.35 * sl + 0.07 * idle); // ready: chin up toward the aim
    // Landing squash, then a stretch as you spring up.
    const squash = sa < SLIDE_DONE ? 0.16 * W * (1 - ramp(sa, 0, 0.12)) * ramp(sa, 0, 0.02) : 0;
    this.pivot.scale.set(1 - 0.1 * this.tuck + squash, 1 - 0.1 * this.tuck - squash + 0.06 * rise, 1 - 0.1 * this.tuck);

    // ---- legs
    const walkAmt = this.walk * (1 - low) * (1 - this.tuck) * (1 - sl) * (1 - sk);
    // Tactical: shorter swing and a low foot (it rolls heel to toe), knees always a little bent.
    const swingAmp = tactical ? 0.46 + G.swing * this.sprintAmt : 0.55 + 0.1 * this.sprintAmt;
    const liftAmp = tactical ? 0.5 + G.lift * this.sprintAmt : 0.9 + 0.5 * this.sprintAmt;
    const softKnee = tactical ? 0.32 * this.walk * (1 - this.sprintAmt) * (1 - low) * (1 - sl) : 0;
    this.legs.forEach((leg, i) => {
      const sign = i === 0 ? 1 : -1; // i 0 = left leg
      const swing = Math.sin(this.bob) * sign * swingAmp * walkAmt;
      const liftPhase = Math.max(0, Math.cos(this.bob) * sign);
      const dir = this.stepDir;
      // Forward pitch = +rotation.z on the hip; knees bend with -rotation.z.
      let hipPitch = 1.9 * this.tuck + softKnee * 0.5;
      let kneeBend = -2.2 * this.tuck - (liftPhase * liftAmp + (0.3 + G.knee) * this.sprintAmt) * walkAmt - softKnee;
      hipPitch += G.knee * 0.5 * this.sprintAmt * walkAmt; // a lower run: hips and knees stay bent
      // Planted leg: the knee gives as the weight lands on it and pushes off again (sinks, then drives).
      const plant = Math.max(0, -Math.cos(this.bob) * sign) * G.flex * this.sprintAmt * walkAmt;
      kneeBend -= plant; hipPitch += plant * 0.5;
      // Kneel: left foot planted in front, right knee on the ground.
      if (i === 0) { hipPitch += 1.45 * low; kneeBend += -1.45 * low; }
      else { hipPitch += -0.05 * low; kneeBend += -1.5 * low; }
      // Slide: front leg kicked out straight and braced, back leg folded under with the knee dragging.
      if (i === 0) { hipPitch += 1.05 * sl; kneeBend += -0.15 * sl; }
      else { hipPitch += -0.55 * sl; kneeBend += -1.75 * sl; }
      // Skate: feet planted wide along the slide, knees bent in a low athletic stance.
      hipPitch += 0.55 * sk; kneeBend += -1.0 * sk;
      // Ready stance: left foot forward, right foot back and out, knees soft.
      if (i === 0) { hipPitch += 0.3 * idle; kneeBend += -0.28 * idle; }
      else { hipPitch += -0.16 * idle; kneeBend += -0.26 * idle; }
      let hipZ = swing * dir.x + hipPitch;
      let ankleZ = -(hipPitch + kneeBend + swing * dir.x) * 0.85 + (i === 0 ? 0.55 : -0.4) * sl;
      if (runW > 0) {
        const r = this.runLeg(this.legPhase(i), speed);
        hipZ += (r.hip - hipZ) * runW;
        kneeBend += (-r.knee - kneeBend) * runW;
        ankleZ += (r.ankle - ankleZ) * runW;
      }
      leg.hip.rotation.set(-swing * dir.y * (1 - runW) + (i === 0 ? -0.12 : 0.18) * sl + (i === 0 ? 0.42 : -0.42) * sk + (i === 0 ? 0.04 : -0.1) * idle, 0, hipZ);
      leg.knee.rotation.z = kneeBend;
      // Keep the boot roughly flat (in a slide the front toe points up, the back one trails).
      leg.ankle.rotation.z = ankleZ;
      leg.ankle.rotation.x = -(i === 0 ? 0.42 : -0.42) * sk; // boots flat on the floor
    });

    // ---- rifle: blend between the aim pose, the sprint carry pose (per settings) and the roll pose.
    const kick = Math.min(1.6, this.recoil);
    const carry = CARRY_POSES[settings.sprintCarry];
    // Aim pose 'eye': hip fire rides a little lower; aiming brings it up to the eye.
    const a = this.aimAmt;
    const rest = eyeAim ? HIP_POSE : AIM_POSE;
    const aimPose = (which: 'pos' | 'rot', i: number) => rest[which][i] + (EYE_POSE[which][i] - rest[which][i]) * a;
    const c = Math.max(this.gunDown * (1 - sk), sl); // skate: rifle held ready across the body, not pointed at the floor
    const carryPose = sl > 0 ? SLIDE_POSE : carry;
    const pose = (i: number, which: 'pos' | 'rot') => {
      const base = aimPose(which, i) + (carryPose[which][i] - aimPose(which, i)) * c;
      return base + (ROLL_POSE[which][i] - base) * this.tuck;
    };
    const bounce = Math.sin(this.bob * 2) * (tactical ? G.bounce : 0.025) * this.sprintAmt;
    // Sway: the muzzle sweeps across (yaw), the rifle rolls with it and rides a little side to side;
    // the muzzle also dips at each footfall.
    const swayDip = sway * (0.5 - 0.5 * Math.cos(this.bob * 2));
    this.gun.position.set(pose(0, 'pos') - kick * 0.1, pose(1, 'pos') + bounce + (p.ads && !eyeAim ? 0.02 : 0) - 0.06 * swayDip, pose(2, 'pos') - (torsoLed ? 0.03 : 0.12) * sway * swayPhase);
    this.gun.rotation.set(pose(0, 'rot') + (torsoLed ? 0.3 : 0.6) * sway * swayPhase, pose(1, 'rot') + (torsoLed ? 0.15 : 0.9) * sway * swayPhase, pose(2, 'rot') + kick * 0.22 - 0.35 * swayDip + (0.09 + 0.012 * breath - 0.05) * idle);
    // Rocket Launcher: kneeling, the tube goes up onto the right shoulder, level, cheek on the sight.
    if (this.rpgAmt > 0.001) {
      const r = this.rpgAmt;
      this.gun.position.set(
        this.gun.position.x + (SHOULDER_POSE.pos[0] - kick * 0.12 - this.gun.position.x) * r,
        this.gun.position.y + (SHOULDER_POSE.pos[1] - this.gun.position.y) * r,
        this.gun.position.z + (SHOULDER_POSE.pos[2] - this.gun.position.z) * r);
      this.gun.rotation.set(this.gun.rotation.x * (1 - r), this.gun.rotation.y * (1 - r) + SHOULDER_POSE.rot[1] * r, this.gun.rotation.z * (1 - r) + (SHOULDER_POSE.rot[2] + kick * 0.18) * r);
      this.head.position.x += 0.04 * r; this.head.position.z += 0.05 * r;
      this.head.rotation.z += -0.22 * r; this.head.rotation.x += 0.15 * r;
    }
    // Menu showcase pose (the front screen's character, lobbyStage.ts): the rifle placed by hand, the left hand optionally free.
    const show = this.showcase;
    if (show) { this.gun.position.set(...show.pos); this.gun.rotation.set(...show.rot); }
    this.gun.updateMatrix();
    // One-hand carry frees the left arm to swing with the stride.
    // In a slide the left hand lets go and drags on the floor out to the side.
    // (Recover keeps both hands on the rifle.)
    const freeLeft = show?.leftHand ? 1 : Math.max((settings.sprintCarry === 'onehand' ? this.gunDown : 0) * (1 - this.tuck), bigSlide ? sl : 0);
    this.arms.forEach((arm, i) => {
      if (i === 1 && freeLeft > 0.01) {
        const swingFwd = -Math.sin(this.bob) * 0.26 * this.walk; // opposite the left leg
        _free.set(arm.shoulder.x + swingFwd, arm.shoulder.y - 0.5, arm.shoulder.z - 0.05);
        if (show?.leftHand) _free.set(...show.leftHand);
        if (sl > 0) _free.lerp(_slideHand, Math.min(1, sl * 1.5));
        this.solveArm(arm, freeLeft);
      } else if (i === 0 && show?.rightHand) {
        _free.set(...show.rightHand);
        this.solveArm(arm, 1);
      } else this.solveArm(arm, 0);
    });

    // ---- scope glint: steady twinkle while the empowered shot is ready, a flare when it arrives.
    const ready = isCharged(p);
    const building = chargeProgress(p);
    const twinkle = 0.85 + Math.sin(time * 9) * 0.15;
    const size = ready ? 0.55 * twinkle + this.glintBurst * 1.3 : building * 0.18;
    this.glint.visible = size > 0.02 && !rocket; // (the rocket tube has no scope to glint)
    this.glint.scale.setScalar(size);
    this.glint.material.rotation = time * 1.5;
    this.glint.material.opacity = ready ? 1 : 0.5 * building;

    // ---- hit flash, then a white blink for as long as the player is invulnerable
    this.flash = Math.max(0, this.flash - (frozen ? dt * 0.3 : dt));
    const blink = p.invulnTicks > 0 && !fpsScoped(p) && Math.floor(time * 12) % 2 === 0; // the FPS Railgun shell shows its own look
    if (!frozen) this.phaseFlash = Math.max(0, this.phaseFlash - dt / 0.25);
    // Phase active: the color parts shimmer, and the body glows in your color right after a blink.
    const shimmer = p.phaseCharges > 0 ? 0.6 + 0.6 * (0.5 + 0.5 * Math.sin(time * 14)) : 0;
    // Cyber trim brightens as the Rail Gun charges.
    const charge = Math.max(building, ready ? 1 : 0);
    this.materials.forEach(({ mat, base, shimmer: sh }) => {
      const white = this.flash > 0 || blink;
      const glow = !white && this.phaseFlash > 0;
      mat.emissive.setHex(white ? 0xffffff : this.color);
      const rest = base + shimmer * sh + (mat === this.cyber.glow || this.mechs.some((mk) => mk.look.glow === mat) ? 1.6 * charge : 0);
      const hotGlow = this.hot > 0 && this.hotSurge ? sh * (0.5 + 0.3 * this.hot) * (0.75 + 0.25 * Math.sin(time * 7)) : 0;
      mat.emissiveIntensity = this.flash > 0 ? 3 : blink ? 1.1 : glow ? Math.max(rest, 0.6 + 2.4 * this.phaseFlash) : rest + hotGlow;
    });
    if (look === 'cyber') this.updateCloth(dt, frozen, localFwd, localSide);
    // Rangefinder flips down over the right eye while aiming.
    if (!frozen) this.rangeAmt += ((p.ads && !sprinting && !rolling ? 1 : 0) - this.rangeAmt) * k(14);
    this.cyber.rangefinder.rotation.z = 0.35 - 0.77 * this.rangeAmt; // up on the brow at rest
    if (!frozen) this.updateFx(dt);
    if (!frozen) this.updateWind(p, dt, speed, sprinting);
    this.updateShield(p, frozen ? 0 : dt, time);
    // Afterimages take the pose just computed (the skid), so they read as the body mid-blink.
    if (this.pendingTrail) {
      this.root.updateMatrixWorld(true);
      this.placeTrail(this.pendingTrail);
      this.pendingTrail = null;
    }
    this.updateHotSkin(frozen ? 0 : dt, time);
  }

  // ---- ragdoll (render only; see ragdoll.ts)
  private rag: Ragdoll | null = null;
  /** True from a death until endRagdoll(): the body is posed from the ragdoll, not the animation. */
  ragdolling = false;
  private gunHomeScale = new THREE.Vector3();

  /** Where the ragdoll's chest is (world), for the pop and the camera. */
  ragdollCenter(out: THREE.Vector3) {
    if (!this.rag) return out.copy(this.root.position);
    return out.copy(this.rag.pos[R.ShL]).add(this.rag.pos[R.ShR]).add(this.rag.pos[R.HipL]).add(this.rag.pos[R.HipR]).multiplyScalar(0.25);
  }
  get ragdollAge() { return this.rag?.age ?? 0; }
  get ragdollStill() { return this.rag?.still ?? 0; }
  get ragdollGone() { return this.rag?.gone ?? false; }

  /**
   * Go limp from the pose the body is in right now. `vel`: how it was moving (m/s); `hit`: the
   * killing shot's push (m/s, along the shot); `up`: how much it lifts the chest.
   */
  startRagdoll(vel: { x: number; z: number }, hit: { x: number; z: number }, up: number) {
    this.root.updateMatrixWorld(true);
    const w = (o: THREE.Object3D, x: number, y: number, z: number) => o.localToWorld(new THREE.Vector3(x, y, z));
    const pts: THREE.Vector3[] = new Array(RAGDOLL_POINTS);
    pts[R.HipL] = w(this.model, 0, HIP_Y, -0.11);
    pts[R.HipR] = w(this.model, 0, HIP_Y, 0.11);
    pts[R.ShL] = w(this.upper, 0, SHOULDER_HEIGHT + 0.04, -0.25);
    pts[R.ShR] = w(this.upper, 0, SHOULDER_HEIGHT + 0.04, 0.25);
    pts[R.Chest] = w(this.upper, 0.18, 1.2, 0);
    pts[R.Head] = w(this.head, 0.01, 1.68 - NECK_Y, 0);
    pts[R.KneeL] = this.legs[0].knee.getWorldPosition(new THREE.Vector3());
    pts[R.FootL] = this.legs[0].ankle.getWorldPosition(new THREE.Vector3());
    pts[R.KneeR] = this.legs[1].knee.getWorldPosition(new THREE.Vector3());
    pts[R.FootR] = this.legs[1].ankle.getWorldPosition(new THREE.Vector3());
    // arms[0] is the right arm (on the grip), arms[1] the left; their elbow/hand sit in upper-body space.
    pts[R.ElbowR] = this.upper.localToWorld(this.arms[0].elbow.position.clone());
    pts[R.HandR] = this.upper.localToWorld(this.arms[0].hand.position.clone());
    pts[R.ElbowL] = this.upper.localToWorld(this.arms[1].elbow.position.clone());
    pts[R.HandL] = this.upper.localToWorld(this.arms[1].hand.position.clone());
    this.rag ??= new Ragdoll(RAGDOLL_REST);
    this.rag.start(pts, vel, hit, up);
    if (!this.ragdolling) this.gunHomeScale.copy(this.gun.scale);
    this.rag.dropGun(this.gun.matrixWorld, vel, hit);
    this.ragdolling = true;
    // Everything between the root and the bones goes back to rest: the root carries the torso now.
    this.body.position.set(0, 0, 0); this.body.rotation.set(0, 0, 0);
    this.pivot.rotation.set(0, 0, 0); this.pivot.scale.set(1, 1, 1);
    this.model.rotation.set(0, 0, 0); this.spine.rotation.set(0, 0, 0);
    this.head.position.set(0, NECK_Y, 0);
    for (const leg of this.legs) leg.ankle.rotation.set(0, 0, 0);
    this.glint.visible = false;
    this.shieldBubble.visible = false;
    if (this.hotSkin) this.hotSkin.visible = false;
    this.updateRagdoll(0, null);
  }

  /** Back to the animated body (respawn, new round, or a rollback that undid the death). */
  endRagdoll() {
    if (!this.ragdolling) return;
    this.ragdolling = false;
    this.root.quaternion.identity();
    for (const leg of this.legs) { leg.knee.rotation.set(0, 0, 0); leg.ankle.rotation.set(0, 0, 0); }
    this.head.quaternion.identity();
    this.gun.scale.copy(this.gunHomeScale);
  }

  /** Step the ragdoll (dt 0 while the game is frozen) and pose the bones from it. `sink`: metres to lower it into the floor. */
  updateRagdoll(dt: number, arena: Arena | null, sink = 0) {
    const rag = this.rag;
    if (!rag || !this.ragdolling) return;
    if (dt > 0) rag.update(dt, arena);
    const P = rag.pos;
    // The torso's frame: +X forward, +Y up, +Z right, as the rig's local frame.
    _rRight.copy(P[R.HipR]).sub(P[R.HipL]).add(P[R.ShR]).sub(P[R.ShL]).normalize();
    _rUp.copy(P[R.ShL]).add(P[R.ShR]).sub(P[R.HipL]).sub(P[R.HipR]);
    _rFwd.crossVectors(_rUp, _rRight).normalize();
    _rUp.crossVectors(_rRight, _rFwd).normalize();
    _rM.makeBasis(_rFwd, _rUp, _rRight);
    this.root.quaternion.setFromRotationMatrix(_rM);
    // The four torso corners' middle sits at (0, TORSO_MID, 0) in the rig.
    _rV.copy(P[R.HipL]).add(P[R.HipR]).add(P[R.ShL]).add(P[R.ShR]).multiplyScalar(0.25);
    this.root.position.copy(_rV).addScaledVector(_rUp, -TORSO_MID);
    this.root.position.y -= sink;
    _rInv.copy(this.root.quaternion).invert();
    const local = (i: number, out: THREE.Vector3) => out.copy(P[i]).sub(this.root.position).applyQuaternion(_rInv);
    const toWorld = (v: THREE.Vector3) => v.applyQuaternion(this.root.quaternion).add(this.root.position);

    // Head: turns toward its point from the neck.
    local(R.Head, _rA);
    _rA.y -= NECK_Y;
    this.head.quaternion.setFromUnitVectors(HEAD_REST, _rA.normalize());

    // Legs: the thigh points at the knee; the knee is a hinge (it can't bend backward).
    this.legs.forEach((leg, i) => {
      const hip = i === 0 ? HIP_L : HIP_R;
      local(i === 0 ? R.KneeL : R.KneeR, _rA);
      local(i === 0 ? R.FootL : R.FootR, _rB);
      const d1 = _rC.copy(_rA).sub(hip).normalize();
      const yh = _rY.copy(d1).negate();
      const zh = _rZ.set(0, 0, 1).addScaledVector(d1, -d1.z);
      if (zh.lengthSq() < 0.04) zh.set(1, 0, 0).addScaledVector(d1, -d1.x);
      zh.normalize();
      const xh = _rX.crossVectors(yh, zh);
      _rM.makeBasis(xh, yh, zh);
      leg.hip.quaternion.setFromRotationMatrix(_rM);
      const sh = _rD.copy(_rB).sub(_rA);
      let theta = Math.atan2(sh.dot(xh), -sh.dot(yh));
      theta = Math.max(-2.5, Math.min(0.05, theta));
      leg.knee.rotation.set(0, 0, theta);
      // Hold the foot to that hinge (half way each frame, so it stays soft).
      _rB.copy(_rA).addScaledVector(xh, Math.sin(theta) * SHIN).addScaledVector(yh, -Math.cos(theta) * SHIN);
      const foot = P[i === 0 ? R.FootL : R.FootR];
      foot.lerp(toWorld(_rB), 0.5);
    });

    // Arms: shoulder -> elbow -> hand, straight from the points.
    this.arms.forEach((arm, i) => {
      local(i === 0 ? R.ElbowR : R.ElbowL, _rA);
      local(i === 0 ? R.HandR : R.HandL, _rB);
      for (const set of [arm, arm.tac, arm.cyber, ...arm.mech]) {
        placeSegment(set.upper, arm.shoulder, _rA);
        placeSegment(set.fore, _rA, _rB);
        set.elbow.position.copy(_rA);
        set.hand.position.copy(_rB);
      }
    });

    // The rifle, flying free: its world transform brought into the body's space.
    this.root.updateMatrix();
    _rM.compose(rag.gunPos, rag.gunQuat, rag.gunScale);
    _rM2.copy(this.root.matrix).invert().multiply(_rM);
    _rM2.decompose(this.gun.position, this.gun.quaternion, this.gun.scale);
    this.gun.updateMatrix();

    // The kill's white flash fades off.
    this.flash = Math.max(0, this.flash - dt);
    for (const { mat, base } of this.materials) {
      mat.emissive.setHex(this.flash > 0 ? 0xffffff : this.color);
      mat.emissiveIntensity = this.flash > 0 ? 3 : base;
    }
  }

  /** The hot streak's electric copy of the body, built (hidden) the first time it's needed. */
  private buildHotSkin(): THREE.Group {
    if (!this.hotSkin) {
      this.hotSkin = this.ghostBody(this.hotMat);
      this.hotSkin.traverse((o) => { if (o instanceof THREE.Mesh) o.renderOrder = 4; });
      this.hotSkinParts = flatten(this.hotSkin);
      this.hotSkin.visible = false;
      this.root.add(this.hotSkin);
    }
    return this.hotSkin;
  }

  /** Build the effects this body only makes on first use (the hot streak's electric copy), so their shaders compile behind the loading screen. */
  warmFx() { this.buildHotSkin(); }

  /**
   * Hot streak (Surge): electric veins crawl over the body's surface, white-hot in your colour,
   * thicker and busier each tier. Drawn by a copy of the body (built the first time) that takes
   * the body's pose every frame.
   */
  private updateHotSkin(dt: number, time: number) {
    const want = this.hot > 0 && this.hotSurge && this.root.visible ? 1 : 0;
    this.hotAmt += (want - this.hotAmt) * Math.min(1, dt * (want ? 10 : 6));
    if (this.hotAmt < 0.01 && !want) { this.hotAmt = 0; if (this.hotSkin) this.hotSkin.visible = false; return; }
    const skin = this.buildHotSkin();
    const src = flatten(this.body);
    this.hotSkinParts.forEach((o, j) => {
      const q = src[j];
      if (!q) return;
      o.position.copy(q.position); o.quaternion.copy(q.quaternion); o.scale.copy(q.scale); o.visible = q.visible;
    });
    skin.visible = true;
    const u = this.hotMat.uniforms;
    u.uTime.value = time;
    u.uAmt.value = this.hotAmt;
    if (this.hot > 0) u.uTier.value = this.hot;
    (u.uColor.value as THREE.Color).setHex(this.fxColor);
  }

  /** Image-based reflections for the cyber look's metal and glass (made by the renderer that draws this character). */
  setEnvironment(tex: THREE.Texture | null) { this.env = tex; this.cyber.setEnvironment(tex); for (const mk of this.mechs) mk.look.setEnvironment(tex); this.heavyRifle.setEnvironment(tex); }

  /** Build an armored or soldier look (F2 'Body') the first time it's worn. `later`: the arms and Phase afterimages already exist. */
  private buildLook(look: string, later = true) {
    const def = LOOKS[look];
    if (!def || this.mechs.some((mk) => mk.variant === look)) return;
    const build = () => def.build(this.color, this.lookBones);
    const built = withDetail(this.lite ? BODY_DETAIL : 1, build);
    // One skinned mesh per material instead of one mesh per bone per material (render/rigidSkin.ts).
    let proxy: THREE.Object3D | null = null;
    if (this.lite) {
      const light = withDetail(SHADOW_DETAIL, build);
      const armMap = new Map<THREE.Object3D, THREE.Object3D>();
      light.arms.forEach((a, i) => {
        const r = built.arms[i];
        armMap.set(a.upper, r.upper); armMap.set(a.fore, r.fore); armMap.set(a.elbow, r.elbow); armMap.set(a.hand, r.hand);
      });
      proxy = shadowProxy(light, armMap, this.model);
    }
    built.parts = rigidSkin(built.parts, this.model, !proxy).parts;
    if (proxy) built.parts.push(proxy);
    const mk = { variant: look, look: built, overTac: def.overTac };
    for (const o of mk.look.parts) o.visible = false;
    mk.look.setEnvironment(this.env);
    this.mechs.push(mk);
    this.materials.push(...mk.look.flash);
    if (!later) return;
    this.arms.forEach((a, i) => a.mech.push(mk.look.arms[i]));
    // The hot-streak skin copies the body too: rebuilt the next time it shows.
    if (this.hotSkin) { this.hotSkin.removeFromParent(); this.hotSkin = null; }
    // The afterimages copy the body part for part: copy it again with the new look in it.
    for (const gh of this.ghosts) {
      gh.root.clear();
      const body = this.ghostBody(gh.mat);
      gh.root.add(body);
      gh.parts = flatten(body);
    }
  }

  /** The whole body cloned (geometry shared) in one flat glowing material, for a Phase afterimage. */
  private ghostBody(mat: THREE.Material) {
    const body = this.body.clone(true);
    rebindClone(this.body, body);
    const sprites: THREE.Object3D[] = [];
    body.traverse((o) => {
      // The shadow-only copy keeps its no-pixels material (it stays in so the parts line up with the body's).
      if (o.userData[SHADOW_PROXY]) { (o as THREE.Mesh).castShadow = false; return; }
      if (o instanceof THREE.Mesh) { o.material = mat; o.castShadow = false; }
      if (o instanceof THREE.Sprite) sprites.push(o);
    });
    for (const o of sprites) o.removeFromParent();
    return body;
  }

  /**
   * Cloth tails: each segment springs toward hanging straight down (against the body's lean and hunch),
   * blown back by the body's speed, flapping with the stride; lower segments lag and swing further.
   */
  private updateCloth(dt: number, frozen: boolean, localFwd: number, localSide: number) {
    if (frozen) return;
    const h = Math.min(dt, 1 / 30);
    // How far the upper body is pitched forward (so the cloth can keep hanging toward the floor).
    const pitch = -this.body.rotation.z - this.spine.rotation.z * 0.9;
    const run = Math.max(0, localFwd);
    const flutter = Math.sin(this.bob * 2) * (0.06 + 0.12 * this.sprintAmt) * this.walk;
    this.cyber.tails.forEach((chain, ti) => {
      chain.forEach((seg, i) => {
        const st = this.tailState[ti][i];
        const lag = 1 + i * 0.6;
        // back swing (radians, +: tip away behind the body)
        const want = (i === 0 ? 0.3 - pitch * 0.85 + run * 0.5 : 0.05 + run * 0.12) + this.tuck * 0.4 * (i === 0 ? 1 : 0) + flutter * lag * (ti ? 1 : -0.8);
        const wantSide = -localSide * (0.35 + 0.25 * i) + (ti ? 1 : -1) * 0.04 * (1 + run);
        const kk = 140 / lag, damp = 2 * Math.sqrt(kk) * 0.55;
        st[1] += ((want - st[0]) * kk - st[1] * damp) * h;
        st[0] += st[1] * h;
        st[3] += ((wantSide - st[2]) * kk - st[3] * damp) * h;
        st[2] += st[3] * h;
        st[0] = Math.max(i === 0 ? -0.7 : -0.35, Math.min(i === 0 ? 0.85 : 0.35, st[0]));
        seg.rotation.set(st[2], 0, -st[0]);
      });
    });
  }

  /** The shield just broke: the bubble swells and fades out. */
  shieldBreak() { this.shieldPop = 1; this.shieldUp = 0; }

  private updateShield(p: PlayerState, dt: number, time: number) {
    const has = p.shield > 0 && p.hp > 0;
    this.shieldUp = has ? Math.min(1, this.shieldUp + dt / 0.18) : 0;
    this.shieldPop = Math.max(0, this.shieldPop - dt / 0.28);
    const m = this.shieldBubble;
    m.visible = has || this.shieldPop > 0;
    if (!m.visible) return;
    this.shieldMat.uniforms.uTime.value = time;
    if (has) {
      // Pops in with a little overshoot, then breathes.
      const t = this.shieldUp;
      const ease = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
      const breathe = 1 + 0.025 * Math.sin(time * 3.1);
      m.scale.set(SHIELD_RADIUS * ease * breathe, SHIELD_RADIUS * ease * (2 - breathe), SHIELD_RADIUS * ease * breathe);
      this.shieldMat.uniforms.uAlpha.value = 0.85 + 0.15 * Math.sin(time * 5.3);
    } else {
      const t = 1 - this.shieldPop;
      m.scale.setScalar(SHIELD_RADIUS * (1 + 0.55 * t));
      this.shieldMat.uniforms.uAlpha.value = 2.2 * this.shieldPop;
    }
  }

  /** Two-bone IK from the shoulder to a hold point on the rifle, both in model space. */
  private solveArm(arm: Arm, free: number) {
    const s = arm.shoulder;
    const h = arm.grip.clone().applyMatrix4(this.gun.matrix);
    if (free > 0) h.lerp(_free, free);
    const toHand = h.clone().sub(s);
    const d = Math.min(toHand.length(), (UPPER_ARM + FOREARM) * 0.999);
    const dir = toHand.normalize();
    const cosA = (UPPER_ARM * UPPER_ARM + d * d - FOREARM * FOREARM) / (2 * UPPER_ARM * d);
    const a = Math.acos(Math.max(-1, Math.min(1, cosA)));
    const perp = arm.pole.clone().sub(dir.clone().multiplyScalar(arm.pole.dot(dir))).normalize();
    const elbow = s.clone().addScaledVector(dir, Math.cos(a) * UPPER_ARM).addScaledVector(perp, Math.sin(a) * UPPER_ARM);
    const hand = s.clone().addScaledVector(dir, d);
    for (const set of [arm, arm.tac, arm.cyber, ...arm.mech]) {
      placeSegment(set.upper, s, elbow);
      placeSegment(set.fore, elbow, hand);
      set.elbow.position.copy(elbow);
      set.hand.position.copy(hand);
    }
  }
}

/** Stretch a limb piece from a to b. Its geometry runs along +Y, `userData.len` long (1 if unset). */
function placeSegment(mesh: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  const v = b.clone().sub(a);
  const len = v.length();
  mesh.position.copy(a).addScaledVector(v, 0.5);
  mesh.quaternion.setFromUnitVectors(Y_AXIS, v.divideScalar(len || 1));
  mesh.scale.set(1, len / ((mesh.userData.len as number | undefined) ?? 1), 1);
}

/** A four-point star with a soft core, drawn once and shared by every scope glint. */
export function makeGlintTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const core = g.createRadialGradient(64, 64, 0, 64, 64, 40);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.25, 'rgba(255,250,230,0.8)');
  core.addColorStop(1, 'rgba(255,240,200,0)');
  g.fillStyle = core;
  g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'lighter';
  const ray = (angle: number, length: number, width: number) => {
    g.save();
    g.translate(64, 64);
    g.rotate(angle);
    const grad = g.createLinearGradient(-length, 0, length, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(-length, 0); g.lineTo(0, -width); g.lineTo(length, 0); g.lineTo(0, width);
    g.closePath();
    g.fill();
    g.restore();
  };
  ray(0, 64, 4);
  ray(Math.PI / 2, 64, 4);
  ray(Math.PI / 4, 34, 2.5);
  ray(-Math.PI / 4, 34, 2.5);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const smoothstep = (x: number) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };
/** 0 before a, 1 after b, smooth in between. */
const ramp = (t: number, a: number, b: number) => smoothstep((t - a) / (b - a));
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Turn angle a toward b by at most maxStep radians, the short way round. */
function approachAngle(a: number, b: number, maxStep: number) {
  const d = wrapAngle(b - a);
  return Math.abs(d) <= maxStep ? b : a + Math.sign(d) * maxStep;
}

const _free = new THREE.Vector3();
const _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3(), _p3 = new THREE.Vector3(), _p4 = new THREE.Vector3();
/** Where the free left hand reaches in a slide (upper-body space): down and out to the side, trailing. */
const _slideHand = new THREE.Vector3(-0.35, 0.55, -0.75);
const _whiteSpark = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
const NECK_Y = 1.55;

// Ragdoll rest layout, in the rig's local frame (see ragdoll.ts for the points).
const TORSO_MID = (HIP_Y + SHOULDER_HEIGHT + 0.04) / 2;
const HIP_L = new THREE.Vector3(0, HIP_Y, -0.11);
const HIP_R = new THREE.Vector3(0, HIP_Y, 0.11);
const HEAD_REST = new THREE.Vector3(0.01, 1.68 - NECK_Y, 0).normalize();
const RAGDOLL_REST = {
  local: [
    HIP_L, HIP_R,
    new THREE.Vector3(0, SHOULDER_HEIGHT + 0.04, -0.25), new THREE.Vector3(0, SHOULDER_HEIGHT + 0.04, 0.25),
    new THREE.Vector3(0.18, 1.2, 0), new THREE.Vector3(0.01, 1.68, 0),
    ...Array.from({ length: 8 }, () => new THREE.Vector3()), // limbs: only their lengths are used
  ],
  thigh: THIGH, shin: SHIN, upperArm: UPPER_ARM, foreArm: FOREARM,
};
const _rRight = new THREE.Vector3(), _rUp = new THREE.Vector3(), _rFwd = new THREE.Vector3(), _rV = new THREE.Vector3();
const _rA = new THREE.Vector3(), _rB = new THREE.Vector3(), _rC = new THREE.Vector3(), _rD = new THREE.Vector3();
const _rX = new THREE.Vector3(), _rY = new THREE.Vector3(), _rZ = new THREE.Vector3();
const _rM = new THREE.Matrix4(), _rM2 = new THREE.Matrix4(), _rInv = new THREE.Quaternion();
/** Segment detail of a body in a match, and of its shadow-only copy (render/detail.ts). */
const BODY_DETAIL = 0.4;
/** Phase slide timeline (seconds after landing): snap into the pose, hold it sliding, spring up. */
const SLIDE_IN = 0.035;
/** Big slide: hold it, then spring up. Recover (default): a short settle out of the blink. */
const SLIDE_HOLD_BIG = 0.26, SLIDE_DONE_BIG = 0.56, SLIDE_HOLD_REC = 0.1, SLIDE_DONE_REC = 0.34;
const SLIDE_HOLD_SKATE = 0.11, SLIDE_DONE_SKATE = 0.35;
/** Skate: how far the body turns from the slide direction (left shoulder leading). */
const SKATE_TURN = 1.35;
const SLIDE_DONE = SLIDE_DONE_BIG; // the longest, for "not sliding" 
const GHOSTS = 7;

/** Hot streak skin: electric veins in world space (so they crawl as you move), plus a bright rim. */
const HOT_SKIN_VERT = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>
  varying vec3 vWorld; varying vec3 vN;
  void main() {
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    vec4 wp = modelMatrix * vec4(transformed, 1.0);
    vWorld = wp.xyz;
    vN = normalize(mat3(modelMatrix) * objectNormal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const HOT_SKIN_FRAG = /* glsl */ `
  uniform float uTime; uniform float uAmt; uniform float uTier; uniform vec3 uColor;
  varying vec3 vWorld; varying vec3 vN;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(17.1, 113.7, 51.3))) * 43758.5453); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), u.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), u.x), u.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), u.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), u.x), u.y), u.z);
  }
  void main() {
    // The current jumps: the vein pattern snaps to a new shape several times a second.
    float jump = floor(uTime * (9.0 + 3.0 * uTier));
    vec3 off = vec3(hash(vec3(jump, 1.0, 2.0)), hash(vec3(jump, 3.0, 4.0)), hash(vec3(jump, 5.0, 6.0))) * 40.0;
    float n1 = noise(vWorld * 6.5 + off + vec3(0.0, -uTime * 2.0, 0.0));
    float n2 = noise(vWorld * 12.0 + off.zxy);
    float w = 0.07 + 0.025 * uTier;
    float vein = 1.0 - smoothstep(0.0, w, abs(n1 - 0.5));
    float fine = uTier >= 1.5 ? 1.0 - smoothstep(0.0, w * 0.6, abs(n2 - 0.5)) : 0.0;
    vec3 view = normalize(cameraPosition - vWorld);
    float rim = pow(1.0 - abs(dot(normalize(vN), view)), 2.5);
    float flick = 0.7 + 0.3 * hash(vec3(floor(uTime * 30.0), 7.0, 9.0));
    float a = (vein + 0.6 * fine) * flick + rim * (0.25 + 0.1 * uTier);
    vec3 col = mix(uColor, vec3(1.0), 0.45 + 0.5 * vein);
    gl_FragColor = vec4(col * a * uAmt * (0.9 + 0.25 * uTier), 1.0);
  }`;
const _white = new THREE.Color(0xffffff);

/** Every object under root, in a fixed order (a clone lists its parts in the same order). */
function flatten(root: THREE.Object3D) {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => { if (!(o instanceof THREE.Sprite)) out.push(o); });
  return out;
}

/**
 * The Grenade Launcher power-up, in the rifle's frame (barrel along +X, pivot at the shoulder
 * pocket). Short and chunky: a fat barrel, a revolving six-round drum under the receiver (it
 * reads as "launcher" from above), a stock and a player-color band. Also used for the launcher
 * dropped on the floor after the last grenade.
 */
export function buildLauncher(m: { joint: THREE.Material; metal: THREE.Material; accent: THREE.Material; body: THREE.Material }) {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    g.add(mesh);
    return mesh;
  };
  const alongX = (geo: THREE.BufferGeometry) => geo.rotateZ(-Math.PI / 2);
  add(new THREE.BoxGeometry(0.04, 0.15, 0.07), m.joint, -0.24, -0.04); // butt pad
  const stock = add(new THREE.BoxGeometry(0.22, 0.06, 0.05), m.metal, -0.12, -0.03); // skeleton stock
  stock.rotation.z = 0.1;
  add(new THREE.BoxGeometry(0.24, 0.1, 0.08), m.body, 0.1, 0.0); // receiver
  add(new THREE.BoxGeometry(0.05, 0.11, 0.045), m.joint, 0.06, -0.09).rotation.z = -0.25; // grip
  add(alongX(new THREE.CylinderGeometry(0.105, 0.105, 0.17, 6)).rotateX(0), m.body, 0.27, -0.035); // the drum
  add(alongX(new THREE.CylinderGeometry(0.11, 0.11, 0.035, 6)), m.accent, 0.27, -0.035); // player-color band round it
  add(alongX(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 14)), m.metal, 0.56, 0.035); // the fat barrel
  add(alongX(new THREE.CylinderGeometry(0.062, 0.058, 0.07, 14)), m.joint, 0.78, 0.035); // muzzle
  add(alongX(new THREE.CylinderGeometry(0.036, 0.036, 0.02, 14)), new THREE.MeshBasicMaterial({ color: 0x07080a }), 0.815, 0.035); // the bore
  add(new THREE.BoxGeometry(0.16, 0.05, 0.06), m.body, 0.5, -0.03); // fore grip
  add(new THREE.BoxGeometry(0.06, 0.06, 0.015), m.metal, 0.45, 0.1); // ladder sight
  return g;
}

export interface RpgModel { group: THREE.Group; warhead: THREE.Group }
/**
 * The Rocket Launcher power-up, in the rifle's frame (+X forward, pivot at the shoulder pocket):
 * an original shoulder-fired tube. A long olive tube with a flared back end and a heat shield
 * where it sits on the shoulder, a pistol grip and a fore grip under it (the same hand holds as
 * the rifle), an optic on the left, and the rocket's warhead sticking out the front with a
 * player-color band (hidden while reloading). Also used for the tube dropped on the floor.
 */
export function buildRpg(m: { joint: THREE.Material; metal: THREE.Material; accent: THREE.Material; body: THREE.Material }): RpgModel {
  const g = new THREE.Group();
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const alongX = (geo: THREE.BufferGeometry) => geo.rotateZ(-Math.PI / 2);
  const Y = 0.04; // the tube's center line, just above the hands
  add(g, alongX(new THREE.CylinderGeometry(0.055, 0.055, 0.98, 14)), m.body, 0.06, Y); // the tube
  add(g, alongX(new THREE.CylinderGeometry(0.06, 0.095, 0.2, 14)), m.body, -0.52, Y); // flared back end (the venturi)
  add(g, alongX(new THREE.CylinderGeometry(0.068, 0.068, 0.2, 14)), m.joint, 0.02, Y); // heat shield where it rests on the shoulder
  for (const x of [-0.26, 0.42]) add(g, alongX(new THREE.CylinderGeometry(0.062, 0.062, 0.03, 14)), m.metal, x, Y); // clamp rings
  add(g, alongX(new THREE.CylinderGeometry(0.062, 0.058, 0.05, 14)), m.metal, 0.57, Y); // muzzle lip
  add(g, new THREE.BoxGeometry(0.05, 0.12, 0.045), m.joint, 0.11, -0.065).rotation.z = 0.3; // pistol grip
  add(g, new THREE.BoxGeometry(0.06, 0.03, 0.04), m.metal, 0.17, -0.03); // trigger housing
  add(g, new THREE.BoxGeometry(0.05, 0.1, 0.045), m.joint, 0.44, -0.06).rotation.z = 0.15; // fore grip
  add(g, new THREE.BoxGeometry(0.12, 0.06, 0.04), m.metal, 0.22, Y + 0.05, -0.07); // optic, on the left side
  add(g, alongX(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 10)), m.metal, 0.15, Y + 0.05, -0.07); // its eyepiece
  // The rocket, loaded: motor, then the bulging warhead with a pointed nose.
  const warhead = new THREE.Group();
  add(warhead, alongX(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 12)), m.metal, 0.64, Y);
  add(warhead, alongX(new THREE.CylinderGeometry(0.085, 0.045, 0.12, 14)), m.body, 0.75, Y);
  add(warhead, alongX(new THREE.CylinderGeometry(0.05, 0.085, 0.1, 14)), m.body, 0.86, Y);
  add(warhead, alongX(new THREE.CylinderGeometry(0.087, 0.087, 0.025, 14)), m.accent, 0.8, Y); // player-color band
  add(warhead, alongX(new THREE.ConeGeometry(0.05, 0.1, 12)), m.metal, 0.96, Y); // nose
  g.add(warhead);
  return { group: g, warhead };
}

interface GunPose { pos: [number, number, number]; rot: [number, number, number] }
/** Rocket Launcher, kneeling: the tube up on the right shoulder, level with the aim. */
const SHOULDER_POSE: GunPose = { pos: [0.02, SHOULDER_HEIGHT + 0.02, 0.17], rot: [0, 0, 0] };
/** Shouldered, barrel along the aim. */
const AIM_POSE: GunPose = { pos: [0.2, SHOULDER_HEIGHT, 0.13], rot: [0, 0, 0] };
/** Aim pose 'eye', hip fire: a touch lower and canted down, so raising it to aim reads. */
const HIP_POSE: GunPose = { pos: [0.2, SHOULDER_HEIGHT - 0.07, 0.15], rot: [0, 0, -0.08] };
/** Aim pose 'eye', aiming: up at the eye and pulled in under the cheek (the head drops onto the scope). */
const EYE_POSE: GunPose = { pos: [0.17, SHOULDER_HEIGHT + 0.06, 0.08], rot: [0, 0.03, 0] };
/** Phase slide: one-handed, swept back and low on the right while the left hand drags the floor. */
const SLIDE_POSE: GunPose = { pos: [0.1, SHOULDER_HEIGHT - 0.12, 0.3], rot: [0.2, -0.35, 0.15] };
/** Tucked across the chest during a roll so it rolls with the body. */
const ROLL_POSE: GunPose = { pos: [0.05, SHOULDER_HEIGHT, 0.13], rot: [0, -1.25, -0.5] };
/** Sprint body styles (settings.sprintGait). Values are what sprinting adds on top of the tactical walk. */
interface Gait { lean: number; crouch: number; hunch: number; bob: number; twist: number; sway: number; bounce: number; swing: number; lift: number; knee: number; cadence: number; torso: number; flex: number }
const GAITS: Record<'current' | 'tactical' | 'charge' | 'graceful' | 'stride' | 'sprint', Gait> = {
  current: { lean: 0.24, crouch: 0, hunch: 0, bob: 0.05, twist: 0.1, sway: 0.06, bounce: 0.012, swing: 0.16, lift: 0.8, knee: 0, cadence: 1, torso: 0, flex: 0 },
  // Graceful: same ground speed with far fewer, longer strides; leaning into it; the shoulders turn
  // against the hips each step and the rifle at the chest rides that turn.
  // Long stride: a big forward lean, the push-off leg straight out behind, long pendulum swings and a real float between steps.
  // Full sprint: long stride, pushed harder: deeper lean, quicker turnover, high knees, more shoulder drive.
  sprint: { lean: 0.72, crouch: 0, hunch: 0.1, bob: 0.06, twist: 0.18, sway: 0, bounce: 0.006, swing: 0.4, lift: 1.2, knee: 0.1, cadence: 0.84, torso: 1.7, flex: 0.3 },
  stride: { lean: 0.55, crouch: 0, hunch: 0.06, bob: 0.05, twist: 0.18, sway: 0, bounce: 0.006, swing: 0.4, lift: 1.0, knee: 0.1, cadence: 0.74, torso: 1.45, flex: 0.35 },
  graceful: { lean: 0.4, crouch: 0.11, hunch: 0.1, bob: 0.07, twist: 0.12, sway: 0, bounce: 0.006, swing: 0.4, lift: 1.1, knee: 0.32, cadence: 0.66, torso: 1.25, flex: 0.45 },
  // Low and compact: sunk hips, chest over the knees, shoulders square, quick short steps, the rifle barely moves.
  tactical: { lean: 0.22, crouch: 0.09, hunch: 0.14, bob: 0.02, twist: -0.06, sway: 0.012, bounce: 0.004, swing: 0.06, lift: 0.5, knee: 0.22, cadence: 1.2, torso: 0, flex: 0 },
  // Driving forward: a deep lean, long strides, a bit more push in each step.
  charge: { lean: 0.38, crouch: 0.05, hunch: 0.08, bob: 0.04, twist: 0.14, sway: 0.04, bounce: 0.01, swing: 0.28, lift: 1.0, knee: 0.1, cadence: 0.92, torso: 0, flex: 0 },
};
/** Smooth (cosine-eased) interpolation through keyframes at `times` (0..1, ascending). */
function keyed(times: number[], vals: number[], t: number) {
  let i = 0;
  while (i < times.length - 2 && t > times[i + 1]) i++;
  const f = Math.max(0, Math.min(1, (t - times[i]) / (times[i + 1] - times[i])));
  // Catmull-Rom through the keys, so the motion flows through them instead of stopping at each one.
  const p0 = vals[Math.max(0, i - 1)], p1 = vals[i], p2 = vals[i + 1], p3 = vals[Math.min(vals.length - 1, i + 2)];
  return 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
}

/** Fraction of each leg's stride spent with the foot on the floor while sprinting (the rest is the swing; both feet are up in between). */
const RUN_STANCE = 0.16;
/** Ankle joint height above the floor when the boot is flat. */
const ANKLE_UP = HIP_Y - THIGH - SHIN;
/** Sprint wind strength (settings.sprintWind). */
const WIND_LEVEL: Record<'off' | 'subtle' | 'strong', number> = { off: 0, subtle: 0.55, strong: 1 };
/** Sprint rifle sway strength (settings.sprintSway), radians of chest swing before the per-part multipliers. */
const SWAY: Record<'off' | 'light' | 'medium' | 'heavy', number> = { off: 0, light: 0.16, medium: 0.28, heavy: 0.42 };
/** Sprint carries. Euler order XYZ: rot[2] pitches the barrel, then rot[1] swings it (positive = toward the left side). */
export const CARRY_POSES: Record<'port' | 'portBack' | 'portTight' | 'high' | 'sling' | 'compact' | 'low' | 'onehand', GunPose> = {
  portBack: { pos: [0.14, SHOULDER_HEIGHT - 0.16, 0.3], rot: [0.3, 1.55, 0.38] }, // across the chest, slid back: stock out past the right hip, barrel up behind the left shoulder
  portTight: { pos: [0.22, SHOULDER_HEIGHT - 0.16, 0.0], rot: [0.2, 1.45, 0.95] }, // across the chest, pulled in tight and steeper
  high: { pos: [0.16, SHOULDER_HEIGHT - 0.16, 0.08], rot: [0, 0.25, 1.05] }, // high ready: stock low at the chest, muzzle up in front
  sling: { pos: [0.22, SHOULDER_HEIGHT - 0.14, 0.04], rot: [0.15, 0.85, -0.8] }, // muzzle down, hung across the body on the sling
  compact: { pos: [0.16, SHOULDER_HEIGHT - 0.06, 0.05], rot: [0.05, 0.55, -0.3] }, // compact: stock tucked high, elbows in, muzzle down and in
  port: { pos: [0.24, SHOULDER_HEIGHT - 0.18, 0.04], rot: [0.25, 1.3, 0.32] }, // across the chest, muzzle up and to the left
  low: { pos: [0.16, SHOULDER_HEIGHT - 0.03, 0.13], rot: [0, 0, -0.62] }, // low ready, muzzle down in front
  onehand: { pos: [0.2, SHOULDER_HEIGHT - 0.4, 0.27], rot: [0, 0, -0.25] }, // in the right hand at the hip
};
