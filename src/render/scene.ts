import * as THREE from 'three';
import { isTouchDevice } from '../input/touch';
import { CAMERA_ZOOM, fitsInView, screenSpread, viewHeight } from './framing';
import { settings, shakeScale } from '../settings';
import { BEAST } from '../sim/beast';
import { config } from '../config';
import { PALETTE } from '../colors';
import { aimSettle, chargeProgress, fpsScoped, hitRadius, isCharged, MUZZLE_OFFSET, pathLegs, secToTicks, shotMods, shotOrigin, shotPath, shotRadius, spawnIndex, traceShot } from '../sim/sim';
import { BRUSH_SEE, concealed, defaultArena, rayToWorld } from '../sim/arena';
import { PowerupFx } from './powerups';
import { RailFx } from './rail';
import { GrenadeFx } from './grenades';
import { RocketFx } from './rockets';
import { CoverBreaker } from './coverBreak';
import { pristine } from '../sim/cover';
import { PoolFx } from './pool';
import { POWERUP_COLORS } from './powerIcons';
import { MAX_PLAYERS, POWERUP_KINDS, type Arena, type GameState, type PlayerState, type SimEvent } from '../sim/types';
import { Character, makeGlintTexture, SHOULDER_HEIGHT } from './character';
import { characterEnv } from './cyber';
import { DeathFx } from './death';
import { KillerFx } from './killerFx';
import { EightFx } from './eightball';
import { firstBall, eightCanShoot, eightPower } from '../sim/eightball';
import { setCameraYaw } from '../input/devices';
import { BODY_TOP, pickBody, type AimBody } from '../input/aimPick';
import { CAM_DIST, camTune, OLD_PITCH, pitchRad } from './camTune';
import { DEFAULT_LOOK, ThemeInstance, type Look } from './maps/theme';
import { THEMES } from './maps';
import { RangeTargetsFx } from './rangeTargets';
import { HotAuraFx } from './hotAura';
import { StormFx } from './storm';
import { hotTier } from '../sim/hot';
import { shotHitsTarget } from '../sim/rangeTargets';

/**
 * The renderer only reads game state and sim events. It never changes the
 * simulation, so it can be swapped or run at any frame rate.
 */

/** Each seat's color for the current match. Everything that draws a player reads it, so changing it recolors them. */
export const PLAYER_COLORS: number[] = PALETTE.slice(0, MAX_PLAYERS).map((c) => c.hex);
/** Each seat's skin (src/skins.ts) for the current match. */
export const PLAYER_SKINS: string[] = Array(MAX_PLAYERS).fill('raptor');
export function setPlayerSkins(skins: string[]) { for (let i = 0; i < MAX_PLAYERS; i++) PLAYER_SKINS[i] = skins[i] ?? 'raptor'; }
export function setPlayerColors(colors: number[]) { colors.slice(0, MAX_PLAYERS).forEach((c, i) => (PLAYER_COLORS[i] = c)); }
export const AIM_HEIGHT = SHOULDER_HEIGHT; // rifle height: lasers, tracers and the mouse aim plane
const CAM_OFFSET = new THREE.Vector3(20, 24, 20); // isometric: yaw 45 degrees (the first frame tilts it to the live 35, see render/camTune.ts)
const CAM_FLAT = Math.hypot(20, 20); // the offset's length along the ground

/** Ricochet sightline: the most dots drawn, and the gap between them (meters). */
const BOUNCE_DOTS_MAX = 160;
const BOUNCE_DOT_STEP = 0.35;

interface PlayerView {
  char: Character; // body, rifle and animation
  laserOuter: THREE.Mesh;
  laserCore: THREE.Mesh;
  ring: THREE.Mesh;
  alive: boolean; // last frame's state, to catch the moment of death
  hitDir: { x: number; z: number }; // direction of the last shot that hit, to throw the debris
  hitAt: number; // this.time of that hit (a death right after it is a killing shot)
  hitPower: number; // how hard it was: 1 a rifle shot, more for a Rail Gun beam or a blast
  vel: { x: number; z: number }; // how the body was moving last frame alive (the ragdoll keeps it)
  popped: boolean; // the ragdoll has burst (F2 Death 'Ragdoll + pop')
  color: number;
  glow: THREE.Mesh;
  shell: THREE.Group; // FPS Railgun: the invulnerable shell while scoped
  hide: number; // 0..1, how hidden in the brush this player is drawn (eased)
  bodyMats: THREE.MeshStandardMaterial[] | null; // the body's own materials, faded in the brush
  shellAmt: number; // 0..1, grows in when the scope goes up
}

/** Ragdoll timing (F2 'Death'): the pop waits for the body to land, between these (s); 'ragdoll' lies this long, then sinks. */
const POP_MIN = 0.55;
const POP_MAX = 1.25;
const RAGDOLL_LINGER = 3;
const RAGDOLL_FORCE: Record<string, number> = { soft: 0.6, normal: 1, big: 1.6 };
const _ragC = new THREE.Vector3();

/** Seconds the camera keeps a Rail Gun beam's far end in view after the blast. */
const BEAM_FOCUS_TIME = 1.3;

/** FPS Railgun: eye height in first person (just over the 1.4 m cover, so heads show over it). */
const FPS_EYE = 1.62;
/** Vertical field of view through the scope, degrees (zoomed in, like a sniper scope). */
export const FPS_FOV = 34;

const SHELL_VERT = `varying vec3 vN; varying vec3 vP;
void main() { vN = normalize(normalMatrix * normal); vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SHELL_FRAG = `uniform vec3 uColor; uniform float uTime; uniform float uAmt; varying vec3 vN; varying vec3 vP;
void main() {
  float rim = pow(1.0 - abs(vN.z), 2.2);
  float bands = 0.5 + 0.5 * sin(vP.y * 26.0 - uTime * 7.0);
  float a = (0.08 + rim * 0.75 + bands * 0.12 * (0.4 + rim)) * uAmt;
  gl_FragColor = vec4(uColor * (0.8 + rim), a);
}`;

const MUZZLE_REACH = 1.68; // muzzle distance in front of the character, for the laser

interface Tracer { mesh: THREE.Mesh; life: number; max: number; peak: number }
interface Spark { mesh: THREE.Mesh; vel: THREE.Vector3; life: number }

const ALARM_RED = new THREE.Color(0xff2a1a);

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;
  private views: PlayerView[] = [];
  private tracers: Tracer[] = [];
  private sparks: Spark[] = [];
  private muzzleLight = new THREE.PointLight(0xffd8a0, 0, 8, 2);
  private camTarget = new THREE.Vector3();
  private camVel = new THREE.Vector3();
  /** Dev clip tools only: frame the Experiment up close at this zoom. */
  devCam: { zoom: number; dx?: number; dz?: number } | null = null;
  /** Dev clip tools only (tools/ad-clip.cjs): hold the camera on this spot at this zoom, set every frame by the script. */
  adCam: { x: number; z: number; zoom: number } | null = null;
  private zoom = 14;
  private zoomVel = 0;
  /** Kill cam (2026-12-17): until this.time reaches cineUntil, effects run at cineSlow speed; cinePush leans the camera in on cineAt. */
  private cineUntil = 0;
  private cineSlow = 1;
  private cinePush = 0;
  private cineAt = { x: 0, z: 0 };
  private fxDt = 0;
  /** Steady Aim reached (per player), for the laser's tighten pulse. */
  private steadyAt: number[] = [];
  private trauma = 0;
  private ringGeoms: THREE.RingGeometry[] = [];
  private raycaster = new THREE.Raycaster();
  private aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -AIM_HEIGHT);
  private time = 0;
  private glintTexture: THREE.Texture | null = null;
  private deaths = new DeathFx(this.scene);
  private killerFx = new KillerFx(this.scene); // the kill, shown on the killer (F2 'Killer flair')
  private powerups = new PowerupFx(this.scene, PLAYER_COLORS);
  private rangeTargets = new RangeTargetsFx(this.scene);
  private grenades = new GrenadeFx(this.scene);
  private rockets = new RocketFx(this.scene);
  private readonly ownerColor = (owner: number) => PLAYER_COLORS[owner] ?? 0xffffff;
  private cover = new CoverBreaker();
  private rail: RailFx;
  private eight = new EightFx(this.scene);
  private hot = new HotAuraFx(this.scene, PLAYER_COLORS);
  private storm = new StormFx(this.scene);
  private baseExposure = 1;
  private yaw = Math.PI / 4;
  private pitch = (OLD_PITCH * Math.PI) / 180; // CAM_OFFSET starts at the original camera
  /** How much screen-up shrinks ground distance at this pitch (0.78 live), for framing. */
  private foreshorten = 0.78;
  /** The living players' bodies as drawn last frame, for mouse aim at the body under the cursor (practice test). */
  private aimBodies: AimBody[] = [];
  /** Practice: each player's real hit circle at rifle height, drawn when the sandbox asks. */
  private hitDiscs: THREE.Group[] = [];
  /** Interpolated player positions from the last render, for overlays. */
  positions: { x: number; z: number }[] = [];
  private arenaKey = ''; // the map the floor, cover and walls were built for (rebuilt when it changes)
  private arenaGroup = new THREE.Group();
  private pool = new PoolFx(this.scene, PLAYER_COLORS);
  private pads: THREE.Mesh[] = [];
  private padsKey = '';
  private warmed = false;
  /** A map built ahead of time (the next Blitz map, during the standings), swapped in when the match gets there. */
  private spare: { key: string; theme: ThemeInstance } | null = null;
  /** FPS Railgun (practice): this player sees in first person while scoped. Set by main. */
  fpsPlayer: number | null = null;
  /** Whose eyes the match is seen through (brush hides the others from them); null sees everyone. */
  viewer: number | null = null;
  /**
   * Ricochet: the dotted line your shot takes after each bounce, while you Aim. Yours only (yusef
   * 2026-12-03): nobody else in the match sees where your bank shot is going, and you don't see theirs.
   */
  private bounceDots: THREE.InstancedMesh | null = null;
  private bounceMatrix = new THREE.Matrix4();
  private bounceDrawn = false;
  /** Players drawn hidden in the brush this frame (the HUD hides their tags too). */
  readonly hiddenInBrush: boolean[] = [];
  readonly fpsCamera = new THREE.PerspectiveCamera(FPS_FOV, 1, 0.05, 140);
  /**
   * Rail Gun beams (both kinds) the camera keeps in the shot for a moment after the blast, so a
   * long shot shows where it landed and whether the target went down (yusef 2026-11-30).
   */
  private beamFocus: { x: number; z: number; life: number }[] = [];
  /** True while the last frame was drawn in first person. */
  firstPerson = false;
  private sceneBg = new THREE.Color(0x0d0d0e);
  private hemi = new THREE.HemisphereLight(0xbcd4ff, 0x2a2420, 1.1);
  private sun = new THREE.DirectionalLight(0xfff1dd, 2.2);
  /** The themed map being drawn (null on the Yard, the pool tables and 8-Ball). */
  private theme: ThemeInstance | null = null;

  private fpsBg = new THREE.Color(0x2b3342); // first person: a lighter sky, so the horizon reads

  /**
   * `size`: draw off screen at a fixed size (the highlight reel, replay/reel.ts) instead of filling the window;
   * it then never touches the page (no rail flash overlay, no resize listener).
   */
  constructor(private canvas: HTMLCanvasElement, private fixed: { w: number; h: number } | null = null) {
    this.grenades.colorOf = this.rockets.colorOf = this.ownerColor; // a player's markers in their own colour
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: fixed ? 'default' : 'high-performance' });
    this.rail = new RailFx(this.scene, !fixed && typeof document !== 'undefined' ? document.body : null);
    // Phones and tablets start lighter (fewer pixels, smaller shadow map); see also adaptQuality.
    this.light = isTouchDevice();
    this.pixelRatio = fixed ? 1 : Math.min(window.devicePixelRatio, this.light ? 1.5 : 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.rockets.viewH = () => this.renderer.domElement.height;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene.background = new THREE.Color(0x0d0d0e);
    this.scene.fog = new THREE.Fog(0x0d0d0e, 40, 80);

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    this.scene.add(this.hemi);
    const sun = this.sun;
    sun.position.set(-12, 30, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.light ? 1024 : 2048, this.light ? 1024 : 2048);
    const sc = sun.shadow.camera;
    sc.left = -26; sc.right = 26; sc.top = 20; sc.bottom = -20; sc.near = 1; sc.far = 80;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.025; // no acne bands across big flat tops (Train's containers)
    this.scene.add(sun);
    this.scene.add(this.muzzleLight);

    for (let i = 0; i <= 32; i++) this.ringGeoms.push(new THREE.RingGeometry(0.55, 0.68, 40, 1, 0, Math.max(0.001, (i / 32) * Math.PI * 2)));

    if (!fixed) window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** The drawing size in CSS pixels: the window, or the fixed size of an off-screen renderer. */
  private get vw(): number { return this.fixed?.w ?? window.innerWidth; }
  private get vh(): number { return this.fixed?.h ?? window.innerHeight; }

  private light: boolean;
  private pixelRatio: number;
  /** Drawing the menu background clips (dev/reel.ts, tools/record-menu-reel.cjs): a slow, steady broadcast camera. */
  attract = false;
  /** Dev screenshots (reel.html?cam=wide): hold the camera on the middle at this zoom; 0 = off. */
  shotZoom = 0;
  private camSnap = false;
  private cutNext = false;
  /** Highlight reel: frame only these player slots (null: everyone, as in a match). */
  focus: number[] | null = null;

  /** Highlight reel: the next frame starts framed on the action, not gliding in from the last shot. */
  cut() { this.camSnap = this.cutNext = true; }

  /** World position to pixels on this renderer's own canvas (the highlight reel's name tags). */
  project(x: number, y: number, z: number) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x + 1) / 2 * this.vw, y: (1 - v.y) / 2 * this.vh };
  }

  /** Free the GPU (an off-screen highlight renderer is done). */
  dispose() {
    this.theme?.dispose();
    this.spare?.theme.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private slowFrames = 0;
  private sampledFrames = 0;
  /** How many quality steps adaptQuality has taken (see stepQualityDown); null once there are none left. */
  qualityStep: number | null = 0;
  private shadowHalved = false;
  /** The extra point lights (muzzle flash, blasts, map lamps) are left out of the lighting. */
  private extraLightsOff = false;

  /**
   * Called every frame during a match: if the frame rate stays low (a weak phone or laptop), take the
   * next step down (stepQualityDown). Each step needs its own slow stretch, and it never steps back up.
   */
  adaptQuality(dt: number) {
    if (this.qualityStep === null || dt <= 0 || dt > 0.25) return; // a long pause is a hitch, not a slow GPU
    this.sampledFrames++;
    if (dt > 1 / 45) this.slowFrames++;
    if (this.sampledFrames < 120) return;
    const slow = this.slowFrames > this.sampledFrames * 0.4;
    this.sampledFrames = this.slowFrames = 0;
    if (slow) this.stepQualityDown();
  }

  /**
   * One step lighter, cheapest loss first: fewer pixels (down to 1x, in up to two steps), then a shadow map
   * half the size (softer shadow edges), then no extra point lights (each one is paid for by every lit
   * pixel, even when it is dark), then no shadows. Returns what it changed, or null at the bottom.
   */
  stepQualityDown(): string | null {
    let did: string | null = null;
    if (this.pixelRatio > 1) {
      this.pixelRatio = this.pixelRatio > 1.25 ? Math.max(1, this.pixelRatio - 0.5) : 1;
      this.resize();
      did = `pixels ${this.pixelRatio}x`;
    } else if (!this.shadowHalved && this.sun.castShadow) {
      this.shadowHalved = true;
      const size = Math.max(512, this.sun.shadow.mapSize.x / 2);
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null; // made again at the new size on the next draw
      did = `shadow map ${size}`;
    } else if (!this.extraLightsOff) {
      this.extraLightsOff = true;
      this.hideExtraLights();
      did = 'extra lights off';
    } else if (this.sun.castShadow) {
      this.sun.castShadow = false; // the shaders are rebuilt once without shadows
      this.renderer.shadowMap.enabled = false;
      did = 'shadows off';
    }
    if (!did) { this.qualityStep = null; return null; }
    this.qualityStep = (this.qualityStep ?? 0) + 1;
    console.info(`[quality] ${did}`);
    return did;
  }

  /**
   * Point and spot lights are put on a layer the camera doesn't see, which leaves them out of the lighting
   * (the maps that turn a lamp on and off with .visible can't bring it back). Called again for each new map.
   */
  private hideExtraLights() {
    if (!this.extraLightsOff) return;
    this.scene.traverse((o) => { if ((o as THREE.PointLight).isPointLight || (o as THREE.SpotLight).isSpotLight) o.layers.set(31); });
  }

  private resize() {
    const w = this.vw, h = this.vh;
    if (this.renderer.getPixelRatio() !== this.pixelRatio) this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    if (!this.fixed) {
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
    }
    this.applyZoom();
  }

  private applyZoom() {
    const aspect = this.vw / Math.max(1, this.vh);
    const halfH = this.zoom / 2;
    this.camera.left = -halfH * aspect; this.camera.right = halfH * aspect;
    this.camera.top = halfH; this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
    if (this.fpsCamera.aspect !== aspect) { this.fpsCamera.aspect = aspect; this.fpsCamera.updateProjectionMatrix(); }
  }

  /**
   * Screen position to a point on the aim plane, used for mouse aiming. With the practice test
   * "Mouse aims at: body under cursor", a cursor over a player's body aims inside their hit circle
   * instead (input/aimPick.ts); `from` is the aiming player, whose own body is skipped.
   */
  screenToWorld = (clientX: number, clientY: number, from?: { x: number; z: number }) => {
    const ndc = new THREE.Vector2((clientX / this.vw) * 2 - 1, -(clientY / this.vh) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    if (camTune.mouseAim === 'body' && from && this.aimBodies.length) {
      let bodies = this.aimBodies, self = -1, best = Infinity;
      bodies.forEach((b, i) => { const d = (b.x - from.x) ** 2 + (b.z - from.z) ** 2; if (d < best) { best = d; self = i; } });
      if (best < 1) bodies = bodies.filter((_, i) => i !== self);
      const body = pickBody(this.raycaster.ray.origin, this.raycaster.ray.direction, bodies);
      if (body) return body;
    }
    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.aimPlane, hit) ? { x: hit.x, z: hit.z } : null;
  };

  /** The point on the floor (y = 0) under a screen position: where a lobbed grenade would land. */
  screenToFloor = (clientX: number, clientY: number) => {
    const ndc = new THREE.Vector2((clientX / this.vw) * 2 - 1, -(clientY / this.vh) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit) ? { x: hit.x, z: hit.z } : null;
  };

  /** World position to screen pixels through the isometric camera, even while in first person. */
  isoToScreen(x: number, y: number, z: number) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x + 1) / 2 * this.vw, y: (1 - v.y) / 2 * this.vh };
  }

  /** World position to screen pixels, used to place HUD elements over heads. */
  /** Where player `i`'s body is drawn this frame (interpolated between sim ticks, rollback offsets in), for HUD bits that follow it. */
  drawnAt(i: number): { x: number; z: number } | null {
    const v = this.views[i];
    return v ? { x: v.char.root.position.x, z: v.char.root.position.z } : null;
  }

  worldToScreen(x: number, y: number, z: number) {
    if (this.firstPerson) {
      // Behind the eye (or your own head, right at it): off screen.
      const c = this.fpsCamera.position;
      if (Math.hypot(x - c.x, z - c.z) < 1.5) return { x: -9999, y: -9999 };
      const v = new THREE.Vector3(x, y, z).project(this.fpsCamera);
      if (v.z > 1) return { x: -9999, y: -9999 };
      return { x: (v.x + 1) / 2 * this.vw, y: (1 - v.y) / 2 * this.vh };
    }
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (v.x + 1) / 2 * this.vw, y: (1 - v.y) / 2 * this.vh };
  }

  /** Light the world for a map: sky, fog, the sun and the sky light. */
  private applyLook(l: Look) {

    this.sceneBg.setHex(l.bg);
    this.fpsBg.setHex(l.fpsBg ?? (l === DEFAULT_LOOK ? 0x2b3342 : l.bg));
    const fog = this.scene.fog as THREE.Fog;
    fog.color.setHex(l.fog[0]); fog.near = l.fog[1]; fog.far = l.fog[2];
    this.hemi.color.setHex(l.hemi[0]); this.hemi.groundColor.setHex(l.hemi[1]); this.hemi.intensity = l.hemi[2];
    this.sun.color.setHex(l.sun[0]); this.sun.intensity = l.sun[1];
    const sp = l.sunPos ?? DEFAULT_LOOK.sunPos!;
    this.sun.position.set(sp[0], sp[1], sp[2]);
    this.renderer.toneMappingExposure = this.baseExposure = l.exposure ?? 1;
  }

  private buildArena(state: GameState) {
    const { arena } = state;
    // Clear the last map's floor, cover and walls (the pool table is a different size from the yard).
    this.arenaGroup.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
    });
    this.arenaGroup.clear();
    this.theme?.dispose();
    this.theme = null;
    const themeFn = !arena.table && arena.map ? THEMES[arena.map] : undefined;
    const spare = this.spare;
    this.spare = null;
    if (spare && (!themeFn || spare.key !== this.arenaKey)) spare.theme.dispose();
    if (themeFn) {
      this.theme = spare && spare.key === this.arenaKey ? spare.theme : new ThemeInstance(themeFn, arena, this.light, () => this.yaw, () => this.pitch);
      this.scene.add(this.theme.group);
      this.applyLook(this.theme.look);
      return;
    }
    this.applyLook(DEFAULT_LOOK);
    if (!this.arenaGroup.parent) this.scene.add(this.arenaGroup);
    // Floor with a subtle 1 m grid
    const tex = this.gridTexture();
    tex.repeat.set(arena.width / 2, arena.depth / 2);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(arena.width, arena.depth),
      new THREE.MeshStandardMaterial({ color: 0x3a3f4a, map: tex, roughness: 0.95 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.arenaGroup.add(floor);

    // Ground beyond the arena
    const outside = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x1b1e25, roughness: 1 }));
    outside.rotation.x = -Math.PI / 2;
    outside.position.y = -0.02;
    outside.receiveShadow = true;
    this.arenaGroup.add(outside);

    const coverMat = new THREE.MeshStandardMaterial({ color: 0x8a8f99, roughness: 0.8 });
    const edgeMat = new THREE.LineBasicMaterial({ color: 0xc9ced8, transparent: true, opacity: 0.35 });
    const addBlock = (x: number, z: number, w: number, d: number, h: number, mat: THREE.Material) => {
      const g = new THREE.BoxGeometry(w, h, d);
      const m = new THREE.Mesh(g, mat);
      m.position.set(x, h / 2, z);
      m.castShadow = true; m.receiveShadow = true;
      this.arenaGroup.add(m);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), edgeMat);
      e.position.copy(m.position);
      this.arenaGroup.add(e);
    };
    for (const b of arena.boxes) addBlock(b.x, b.z, b.w, b.d, b.h, coverMat);

    // Border walls
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x555b66, roughness: 0.9 });
    const t = 0.5, wh = 0.8, hw = arena.width / 2, hd = arena.depth / 2;
    addBlock(0, -hd - t / 2, arena.width + 2 * t, t, wh, wallMat);
    addBlock(0, hd + t / 2, arena.width + 2 * t, t, wh, wallMat);
    addBlock(-hw - t / 2, 0, t, arena.depth, wh, wallMat);
    addBlock(hw + t / 2, 0, t, arena.depth, wh, wallMat);

  }

  /** Spawn pads, tinted with the color of whoever starts there this round. Rebuilt when the spawns change (duel or free-for-all). */
  private updatePads(state: GameState) {
    const spawns = state.arena.spawns;
    const key = JSON.stringify(spawns);
    if (key !== this.padsKey) {
      this.padsKey = key;
      for (const p of this.pads) { this.scene.remove(p); p.geometry.dispose(); (p.material as THREE.Material).dispose(); }
      this.pads = spawns.map((s) => {
        const pad = new THREE.Mesh(new THREE.CircleGeometry(1.2, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12 }));
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(s.x, 0.01, s.z);
        this.scene.add(pad);
        return pad;
      });
    }
    state.players.forEach((p) => {
      const pad = this.pads[spawnIndex(p.id, state)];
      if (pad) (pad.material as THREE.MeshBasicMaterial).color.setHex(PLAYER_COLORS[p.id]);
    });
  }

  private gridTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#c9ccd4'; g.lineWidth = 2;
    g.strokeRect(0, 0, 128, 128);
    g.strokeStyle = '#e4e6ea'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 128); g.moveTo(0, 64); g.lineTo(128, 64); g.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  private buildPlayer(i: number): PlayerView {
    const color = new THREE.Color(PLAYER_COLORS[i]);
    this.glintTexture ??= makeGlintTexture();
    const char = new Character(PLAYER_COLORS[i], this.glintTexture, true);
    char.setEnvironment(characterEnv(this.renderer));
    const root = char.root;

    // Lasers live in world space (not under root) so they can be any length.
    const laserOuter = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    const laserCore = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false }));
    laserOuter.visible = laserCore.visible = false;
    this.scene.add(laserOuter, laserCore);

    // Ground ring: bolt cycle (grey) and charge (player color)
    const ring = new THREE.Mesh(this.ringGeoms[0], new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    root.add(ring);

    // Soft player-colored ground glow for readability
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.75, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false }));
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.02;
    root.add(glow);

    // FPS Railgun: a shimmering shell (rim glow and rising bands) while scoped and untouchable.
    // Mint, so it never reads as the blue Shield bubble or the white hit blink.
    const shell = new THREE.Group();
    const shellMat = new THREE.ShaderMaterial({
      vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(0x8fffe0) }, uTime: { value: 0 }, uAmt: { value: 0 } },
    });
    const fill = new THREE.Mesh(new THREE.SphereGeometry(0.95, 32, 20), shellMat);
    fill.scale.y = 1.1;
    const cage = new THREE.Mesh(new THREE.IcosahedronGeometry(1.0, 1), new THREE.MeshBasicMaterial({ color: 0xc8fff0, wireframe: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    cage.scale.y = 1.12;
    shell.add(fill, cage);
    shell.visible = false;
    this.scene.add(shell);

    this.scene.add(root);
    for (const gh of char.ghosts) this.scene.add(gh.root); // Phase afterimages live in world space
    this.scene.add(char.fx); // and the Phase slide sparks and skid marks
    return { char, laserOuter, laserCore, ring, glow, alive: true, hitDir: { x: 1, z: 0 }, hitAt: -1, hitPower: 1, vel: { x: 0, z: 0 }, popped: false, color: PLAYER_COLORS[i], shell, shellAmt: 0, hide: 0, bodyMats: null };
  }

  /** React to sim events with one-off effects. */
  onEvents(events: SimEvent[], state: GameState) {
    // Who got a kill this batch: a hit that left the target down (the Firing Range sends no 'eliminated') or a kill.
    const killers = new Set<number>();
    for (const e of events) {
      if (e.type === 'hit' && e.by !== e.player && (state.players[e.player]?.hp ?? 1) <= 0) killers.add(e.by);
      if (e.type === 'eliminated' && e.by !== e.player) killers.add(e.by);
    }
    for (const id of killers) if (this.views[id]) this.killerFx.spawn(id, PLAYER_COLORS[id]);
    // Who fired a payoff shot this batch: whoever it hits is thrown harder.
    const payoffBy = new Set<number>();
    for (const e of events) if (e.type === 'shot' && e.payoff) payoffBy.add(e.player);
    for (const e of events) {
      // A player with no view yet (rejoining a running match: the sim runs while the map and bodies load) has
      // nothing to show it on.
      if ('player' in e && typeof e.player === 'number' && !this.views[e.player]) continue;
      if (e.type === 'shot' && e.railshot) {
        // Whoever it hit (to see them go down), else where it stopped (to see the miss).
        const hit = e.hits.map((id) => state.players[id]).filter(Boolean).map((o) => ({ x: o.x, z: o.z }));
        for (const q of hit.length ? hit : [{ x: e.toX, z: e.toZ }]) this.beamFocus.push({ ...q, life: BEAM_FOCUS_TIME });
        for (const id of e.hits) if (this.views[id]) { this.views[id].hitDir = { x: e.toX - e.fromX, z: e.toZ - e.fromZ }; this.views[id].hitAt = this.time; this.views[id].hitPower = 1.6; }
        if (e.bounce && !hit.length) this.beamFocus.push({ x: e.bounce.x, z: e.bounce.z, life: BEAM_FOCUS_TIME });
      }
      if (e.type === 'grenade') {
        // Lobbed: a thump, a puff at the muzzle, the launcher kicks up.
        this.views[e.player].char.recoil = 1.3;
        this.muzzleLight.position.set(e.fromX, AIM_HEIGHT + 0.2, e.fromZ);
        this.muzzleLight.intensity = 20;
        this.spawnSparks(e.fromX, e.fromZ, 0xffd08a, 5);
        this.addTrauma(0.12);
      } else if (e.type === 'rocket') {
        // Fired off the shoulder: a big backblast, the tube kicks, the camera jolts.
        this.views[e.player].char.recoil = 1.6;
        this.muzzleLight.position.set(e.fromX, 1, e.fromZ);
        this.muzzleLight.intensity = 40;
        this.spawnSparks(e.fromX, e.fromZ, 0xfff0d0, 8);
        this.spawnSparks(e.fromX - e.dirX * 1.1, e.fromZ - e.dirZ * 1.1, 0xc9ccd2, 10); // the backblast out the back of the tube
        this.addTrauma(0.25);
      } else if (e.type === 'shoved') {
        // Thrown back by a rocket's blast: a kick of dust where they were, a jolt.
        const o = state.players[e.player];
        if (o) { this.spawnSparks(o.x, o.z, 0xd8d0c4, 10); const v = this.views[e.player]; v.hitDir = { x: e.dirX, z: e.dirZ }; v.hitAt = this.time; v.hitPower = 1.8; }
        this.addTrauma(0.2);
      } else if (e.type === 'mover' && e.what === 'heliCrash') {
        // The Highrise helicopter hits the pad: the Launcher's fire, as big as the red warning ring.
        const zn = state.arena.movers?.find((m) => m.kind === 'heli')?.zone;
        if (zn) this.rockets.fireball(zn.x, zn.z, zn.r); // exactly what it kills: the whole pad
      } else if (e.type === 'rocketBlast') {
        this.rockets.blast(e.x, e.z, e.dirX, e.dirZ, state.arena);
        this.spawnSparks(e.x, e.z, 0xffffff, 26);
        this.spawnSparks(e.x, e.z, POWERUP_COLORS.rocket, 20);
        for (const id of e.hits) {
          const o = state.players[id];
          if (o) this.spawnSparks(o.x, o.z, o.invulnTicks > 0 ? 0xffffff : PLAYER_COLORS[id], 16);
        }
        this.addTrauma(1);
        if (shakeScale() > 0) this.zoomVel -= 14 * shakeScale(); // a hard zoom-in punch that springs back
      } else if (e.type === 'blast') {
        this.grenades.blast(e.x, e.z, state.arena, e.player < 0);
        this.spawnSparks(e.x, e.z, e.player < 0 ? 0x9aff3a : 0xffb04a, 22);
        for (const id of e.hits) {
          const o = state.players[id];
          if (o) this.spawnSparks(o.x, o.z, o.invulnTicks > 0 ? 0xffffff : PLAYER_COLORS[id], 14);
        }
        this.addTrauma(e.hits.length ? 0.6 : 0.4);
      } else if (e.type === 'shot' && e.bounce) {
        // Ricochet: a green streak on each leg, and a spray of sparks off each wall it glanced off.
        const kind = e.railshot ? 'railshot' : 'ricochet';
        const pts = [{ x: e.fromX, z: e.fromZ }, ...(e.bounces ?? [e.bounce]), { x: e.toX, z: e.toZ }];
        for (let i = 1; i < pts.length; i++) {
          this.spawnTracer(pts[i - 1].x, pts[i - 1].z, pts[i].x, pts[i].z, e.charged, e.player, kind, i === 1);
          if (e.railshot) this.coverBurn(pts[i - 1].x, pts[i - 1].z, pts[i].x, pts[i].z, state);
          if (i < pts.length - 1) { this.spawnSparks(pts[i].x, pts[i].z, POWERUP_COLORS.ricochet, 12); this.powerups.bounce(pts[i].x, pts[i].z); }
        }
        this.shotKick(e.player, e.fromX, e.fromZ, e.charged, !!e.railshot);
        for (const id of e.hits) this.spawnSparks(state.players[id].x, state.players[id].z, e.blocked ? 0xffffff : PLAYER_COLORS[id], 14);
        if (e.hit === null || e.hits.length > 1) this.spawnSparks(e.toX, e.toZ, 0xffe2b0, 8);
      } else if (e.type === 'tripwire') {
        this.powerups.wireShot(e.ax, e.az);
      } else if (e.type === 'railBurn') {
        this.rail.burn(e.x, e.z);
        this.spawnSparks(e.x, e.z, POWERUP_COLORS.railshot, 22);
        this.addTrauma(0.5);
      } else if (e.type === 'tripped') {
        this.powerups.snap(e.wire, e.x, e.z);
        this.spawnSparks(e.x, e.z, POWERUP_COLORS.tripwire, 18);
        this.addTrauma(0.4);
      } else if (e.type === 'shot') {
        const steady = !!e.steady && settings.steadyAim !== 'off';
        this.spawnTracer(e.fromX, e.fromZ, e.toX, e.toZ, e.charged, e.player, e.railshot ? 'railshot' : e.payoff ? 'payoff' : steady ? 'steady' : 'normal');
        if (e.railshot) this.coverBurn(e.fromX, e.fromZ, e.toX, e.toZ, state);
        this.shotKick(e.player, e.fromX, e.fromZ, e.charged, !!e.railshot, !!e.payoff, steady);
        // A shot into an invulnerable player stops in a burst of white: no damage.
        const pierced = e.hits.length > 0 && Math.hypot(e.toX - state.players[e.hits[0]].x, e.toZ - state.players[e.hits[0]].z) > 1.5;
        if (pierced) {
          // A piercing shot bursts through each body it passes and still hits the wall behind.
          for (const id of e.hits) this.spawnSparks(state.players[id].x, state.players[id].z, PLAYER_COLORS[id], 14);
          this.spawnSparks(e.toX, e.toZ, 0xffe2b0, 8);
        } else {
          this.spawnSparks(e.toX, e.toZ, e.blocked ? 0xffffff : e.hit !== null ? PLAYER_COLORS[e.hit] : 0xffe2b0, e.hit !== null ? 14 : 8);
        }
      } else if (e.type === 'zombie') {
        this.theme?.zombieEvent(e);
        if (e.what === 'hit' || e.what === 'die') this.spawnSparks(e.x, e.z, 0x8a2a2a, e.what === 'die' ? 18 : 8);
        if (e.what === 'maul') this.addTrauma(0.3);
      } else if (e.type === 'beast') {
        // The Experiment: the map draws it; the camera feels it.
        this.theme?.beastEvent(e);
        const kick = { crack: 0.35, loose: 0.7, land: 0.55, maul: 0.45, pounce: 0.15, spit: 0.1, die: 0.6, swipe: 0.2 } as Record<string, number>;
        if (kick[e.what]) this.addTrauma(kick[e.what]);
        if (e.what === 'hit') this.spawnSparks(e.x, e.z, 0x9aff3a, 10);
        if (e.what === 'spit') this.spawnSparks(e.x, e.z, 0x9aff3a, 8);
        if (e.what === 'land') this.spawnSparks(e.x, e.z, 0xd8d0c0, 16); // debris off the floor
        if (e.what === 'die') this.spawnSparks(e.x, e.z, 0x9aff3a, 24);
      } else if (e.type === 'bumped') {
        this.theme?.bump(e.x, e.z, e.kind);
        this.spawnSparks(e.x, e.z, 0xffe2b0, 8);
        this.addTrauma(0.3);
      } else if (e.type === 'targetHit') {
        this.rangeTargets.hit(e.target);
        this.spawnSparks(e.x, e.z, 0x7ff0ff, 12);
      } else if (e.type === 'hit') {
        this.views[e.player].char.flash = 0.12;
        this.views[e.player].hitDir = { x: e.dirX, z: e.dirZ };
        this.views[e.player].hitAt = this.time;
        // Heavier shot (2026-12-17): bodies are thrown harder, and much harder by the payoff shot.
        const heavy = settings.shotFeel !== 'old';
        this.views[e.player].hitPower = (e.damage > 1 ? 1.5 : heavy ? 1.3 : 1) * (payoffBy.has(e.by) ? 1.6 : 1);
        this.addTrauma(e.damage > 1 ? 0.8 : payoffBy.has(e.by) ? 0.7 : heavy ? 0.6 : 0.5);
      } else if (e.type === 'bigKill') {
        this.bigKill(e, state);
      } else if (e.type === 'shieldBreak') {
        this.views[e.player].char.shieldBreak();
        const o = state.players[e.player];
        this.spawnSparks(o.x, o.z, POWERUP_COLORS.shield, 22);
        this.spawnSparks(o.x, o.z, 0xffffff, 10);
        this.powerups.shieldBreak(o.x, o.z);
        this.addTrauma(0.35);
      } else if (e.type === 'pickup') {
        this.powerups.pickup(e.kind, e.x, e.z);
        this.spawnSparks(e.x, e.z, POWERUP_COLORS[e.kind], 12);
      } else if (e.type === 'phase') {
        this.views[e.player].char.phaseTrail(e.fromX, e.fromZ, e.toX, e.toZ);
        this.powerups.phase(e.fromX, e.fromZ, e.toX, e.toZ, PLAYER_COLORS[e.player]);
        this.addTrauma(0.3);
        this.zoomVel -= 9; // a quick zoom-in punch that springs back
      } else if (e.type === 'gunDrop') {
        this.powerups.dropGun(e.player, e.x, e.z, e.aim, PLAYER_COLORS[e.player], !!e.rpg);
      } else if (e.type === 'eightHit') {
        this.spawnSparks(e.x, e.z, e.ball === 0 ? 0xffffff : 0xff5050, e.rail ? 20 : 8);
        this.addTrauma(e.rail ? 0.45 : 0.1 + 0.15 * Math.min(1, e.power));
      } else if (e.type === 'pocket') {
        this.spawnSparks(e.x, e.z, e.ball === 0 ? 0xff5050 : 0xfff1c0, 10);
        this.addTrauma(0.12);
      } else if (e.type === 'hot') {
        // A kill streak reached a new tier: the flames flare up around them.
        this.hot.flareUp(e.player);
        const o = state.players[e.player];
        const amp = settings.hotLevelUp !== 'normal'; // yusef 2026-12-15: more aggressive
        if (o) this.spawnSparks(o.x, o.z, 0xffffff, (10 + 6 * e.tier) * (amp ? 2 : 1));
        if (o && amp) this.spawnSparks(o.x, o.z, PLAYER_COLORS[e.player], 12 + 6 * e.tier);
        this.addTrauma(amp ? 0.28 + 0.1 * e.tier : 0.12 + 0.06 * e.tier);
        if (amp && shakeScale() > 0) this.zoomVel -= (3 + 1.5 * e.tier) * shakeScale(); // a small zoom punch
      } else if (e.type === 'stormMark' || e.type === 'stormStrike') {
        if (this.storm.onEvent(e) && e.type === 'stormStrike') {
          // Lightning strikes: a white flash, sparks where it lands, a jolt on everyone it caught.
          this.spawnSparks(e.x, e.z, 0xd8e8ff, 26);
          for (const id of e.hits) { const o = state.players[id]; if (o) this.spawnSparks(o.x, o.z, 0xbcd6ff, 14); }
          this.addTrauma(e.hits.length ? 0.55 : 0.35);
        }
      } else if (e.type === 'charged') {
        this.views[e.player].char.glintBurst = 1;
      } else if (e.type === 'railWindup') {
        // Rail Gun press: a bright flare at the scope and sparks at the muzzle while it winds up.
        const p = state.players[e.player];
        this.views[e.player].char.glintBurst = 1.4;
        const o = shotOrigin(p.x, p.z, p.aim);
        this.spawnSparks(o.x, o.z, 0xffe680, 10);
        this.addTrauma(0.08);
      } else if (e.type === 'roundStart') {
        this.camVel.set(0, 0, 0);
        this.deaths.clear(); this.killerFx.clear();
        for (const v of this.views) v.char.endRagdoll();
        this.powerups.clear();
        this.rail.clear();
        this.grenades.clear();
        this.rockets.clear();
        this.hot.clear();
        this.storm.clear();
      }
    }
    this.eight.onEvents(events);
    void state;
  }

  /**
   * Compile every shader the effects use before the match, so the first glint,
   * tracer or death doesn't stall a frame while the browser compiles it.
   */
  /**
   * Make sure every shader a match can need gets compiled with the match (yusef 2026-12-04: "any shader preloading"),
   * so nothing stalls the first time it shows up mid-fight: one of every one-off effect is set off once (shot, ricochet,
   * sparks, death, Phase, grenades in the air and their blasts, pickups, wires, Rail Gun, a lightning strike), and a
   * hidden copy of each is kept in `fxSamples`; the effects that live on (the shield, the hot streak's aura and electric
   * body, the Phase afterimages) are built ahead. three.js compiles hidden objects too, so every compile of the scene
   * (each loading screen's, with that map's lights: they're part of every shader's recipe) covers them all.
   */
  private prewarm(state: GameState) {
    this.warmed = true;
    const before = new Set(this.scene.children);
    const x = 0, z = 0;
    this.spawnTracer(x, z, 1, 0, true, 0);
    this.spawnTracer(x, z, 1, 0, false, 0, 'ricochet');
    this.spawnSparks(x, z, 0xffffff, 1);
    this.deaths.spawn(x, z, PLAYER_COLORS[0], 1, 0);
    for (const v of this.views) v.char.warmFx();
    this.rail.warm(true);
    this.rail.burn(x, z);
    this.pool.setWarm(true);
    this.powerups.phase(x, z, 1, 0, PLAYER_COLORS[0]);
    for (const k of POWERUP_KINDS) this.powerups.pickup(k, x, z);
    this.powerups.bounce(x, z);
    this.powerups.wireShot(x, z);
    this.powerups.snap(-1, x, z);
    this.powerups.shieldBreak(x, z);
    this.grenades.warm(state.arena);
    this.rockets.warm(state.arena);
    this.hot.warm();
    this.storm.onEvent({ type: 'stormMark', strike: -1, owner: 0, x, z, ticks: 30 });
    this.storm.onEvent({ type: 'stormStrike', strike: -1, owner: 0, x, z, hits: [] });
    this.storm.onEvent({ type: 'stormMark', strike: -2, owner: 0, x, z, ticks: 30 }); // and a mark still waiting
    for (const o of [...this.scene.children]) if (!before.has(o)) this.fxSamples.add(hiddenCopy(o));
    this.pool.setWarm(false);
    this.powerups.clear();
    this.rail.warm(false);
    this.grenades.clear();
    this.rockets.clear();
    this.hot.clear();
    this.storm.clear();
    for (const t of this.tracers) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); (t.mesh.material as THREE.Material).dispose(); }
    for (const sp of this.sparks) { this.scene.remove(sp.mesh); sp.mesh.geometry.dispose(); (sp.mesh.material as THREE.Material).dispose(); }
    this.tracers = []; this.sparks = [];
    this.deaths.clear(); this.killerFx.clear();
    this.muzzleLight.intensity = 0;
    this.trauma = 0;
  }

  /** Hidden copies of the one-off effects, kept so their shaders are compiled with the scene (prewarm). Never drawn. */
  private fxSamples = (() => { const g = new THREE.Group(); g.visible = false; this.scene.add(g); return g; })();

  /**
   * Keep every shader program once it's compiled. three.js deletes a program when the last material using it is
   * disposed, and the one-off effects (tracers, sparks, rings, blasts) dispose theirs as they fade: the next one then
   * compiled the same shader all over again, mid-fight. A few dozen programs is nothing to keep.
   */
  private pinPrograms() {
    const progs = this.renderer.info.programs as unknown as { usedTimes: number }[] | null;
    if (!progs || progs.length === this.pinnedCount) return;
    for (const p of progs) if (!PINNED.has(p)) { PINNED.add(p); p.usedTimes++; }
    this.pinnedCount = progs.length;
  }
  private pinnedCount = 0;

  private addTrauma(t: number) { this.trauma = Math.min(1, this.trauma + t); }

  /** Rail Gun: the structures it blasted through light up, with sparks out of each burn hole. */
  private coverBurn(fx: number, fz: number, tx: number, tz: number, state: GameState) {
    for (const q of this.rail.throughCover(fx, fz, tx, tz, state.arena)) this.spawnSparks(q.x, q.z, 0xff9a3a, 10);
  }

  /** Recoil, muzzle flash and shake for a rifle shot. The Rail Gun hits much harder, and so does the payoff shot. */
  private shotKick(player: number, fx: number, fz: number, charged: boolean, railshot: boolean, payoff = false, steady = false) {
    if (!this.views[player]) return;
    const heavy = settings.shotFeel !== 'old' && !railshot && !charged;
    this.views[player].char.recoil = railshot ? 2.2 : payoff ? 2 : charged ? 1.6 : steady ? 1.5 : heavy ? 1.35 : 1;
    this.muzzleLight.position.set(fx, AIM_HEIGHT + 0.2, fz);
    this.muzzleLight.intensity = railshot ? 110 : payoff ? 90 : charged ? 40 : steady ? 55 : heavy ? 40 : 25;
    this.addTrauma(railshot ? 0.75 : payoff ? 0.55 : charged ? 0.35 : steady ? 0.38 : heavy ? 0.28 : 0.2);
    if (railshot) this.zoomVel -= 2; // a small flinch with the blast (the camera then pulls out to show the beam)
    if (payoff) {
      // The payoff shot (every 4th): a shockwave off the muzzle and a zoom punch.
      this.deaths.shock(fx, fz, PLAYER_COLORS[player], 1.9, 0.36);
      this.deaths.shock(fx, fz, 0xffffff, 1.1, 0.22);
      if (shakeScale() > 0) this.zoomVel -= 6 * shakeScale();
    } else if (steady && shakeScale() > 0) this.zoomVel -= 2.5 * shakeScale();
  }

  /**
   * A kill worth a moment (sim 'bigKill', 2026-12-17). Longshot and clutch: the bodies, sparks and tracers run in slow
   * motion for a second (the sim's freeze covers the start of it) with a hard camera punch. The kill that wins the
   * game or round: the sim is already in slow motion; the camera pushes in on the body until it ends.
   */
  private bigKill(e: Extract<SimEvent, { type: 'bigKill' }>, state: GameState) {
    if (settings.killCam === 'off') return;
    const o = state.players[e.player];
    if (!o) return;
    this.cineAt = { x: o.x, z: o.z };
    if (e.why === 'final') {
      this.cineUntil = this.time + (config.finalShotSlowmoTime / config.finalShotSlowmo);
      this.cineSlow = config.finalShotSlowmo;
      this.cinePush = 1;
    } else {
      this.cineUntil = this.time + 1.05;
      this.cineSlow = 0.3;
      this.cinePush = e.why === 'long' ? 0.35 : 0.2;
    }
    this.addTrauma(0.7);
    if (shakeScale() > 0) this.zoomVel -= 12 * shakeScale();
    this.spawnSparks(o.x, o.z, 0xffffff, 16);
  }

  private spawnTracer(fx: number, fz: number, tx: number, tz: number, charged: boolean, player: number, kind: 'normal' | 'railshot' | 'ricochet' | 'payoff' | 'steady' = 'normal', muzzle = true) {
    const len = Math.hypot(tx - fx, tz - fz);
    const add = (color: number, w: number, h: number, life: number, opacity: number) => {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(len, h, w), mat);
      mesh.position.set((fx + tx) / 2, AIM_HEIGHT, (fz + tz) / 2);
      mesh.rotation.y = -Math.atan2(tz - fz, tx - fx);
      this.scene.add(mesh);
      this.tracers.push({ mesh, life, max: life, peak: opacity });
    };
    if (kind === 'railshot') {
      // The Rail Gun is an energy blast (render/rail.ts); the trail it leaves is drawn from the sim's rails.
      this.rail.blast(fx, fz, tx, tz, muzzle);
      for (let d = 0.5; d < len; d += 1.4) this.spawnSparks(fx + ((tx - fx) * d) / len, fz + ((tz - fz) * d) / len, POWERUP_COLORS.railshot, 2);
    } else if (charged) {
      // The empowered shot is a thick beam: a soft band as wide as what it hits, around a hot white core.
      const beamW = Math.max(0.2, config.chargedBeamRadius * 2);
      add(0xcfe6ff, beamW, beamW * 0.5, 0.32, 0.55);
      add(0xffffff, 0.16, 0.16, 0.24, 1);
    } else if (kind === 'ricochet') {
      add(0x8dff5a, 0.16, 0.16, 0.3, 0.5); // green glow: this one bounced
      add(0xeaffd8, 0.07, 0.07, 0.22, 1);
    } else if (kind === 'payoff') {
      // The payoff shot: a fat glowing streak in the shooter's colour round a white-hot core that hangs in the air,
      // and sparks shed all along it.
      const c = PLAYER_COLORS[player] ?? 0xffffff;
      add(c, 0.6, 0.3, 0.75, 0.55);
      add(0xfff1d8, 0.22, 0.18, 0.55, 1);
      add(0xffffff, 0.08, 0.08, 0.4, 1);
      for (let d = 1; d < len; d += 1.6) this.spawnSparks(fx + ((tx - fx) * d) / len, fz + ((tz - fz) * d) / len, d % 3.2 < 1.6 ? c : 0xfff1d8, 2);
    } else if (kind === 'steady') {
      // A steady aimed shot: heavier than a plain one, with a glow in the shooter's colour.
      add(PLAYER_COLORS[player] ?? 0xffffff, 0.34, 0.16, 0.5, 0.4);
      add(0xfff1d8, 0.12, 0.12, 0.4, 1);
    } else if (settings.shotFeel !== 'old') {
      // Heavy (2026-12-17): a thicker tracer that lingers, with a warm glow round it.
      add(0xffc98a, 0.3, 0.12, 0.42, 0.3);
      add(0xffe7b8, 0.1, 0.1, 0.3, 1);
    } else {
      add(0xffe7b8, 0.07, 0.07, 0.18, 1);
    }
  }

  /** A burst of sparks; with a direction, most fly along it (a kill sprays out the far side). */
  private spawnSparks(x: number, z: number, color: number, n: number, dirX = 0, dirZ = 0) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < n; i++) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), mat.clone());
      mesh.position.set(x, AIM_HEIGHT, z);
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 5;
      this.scene.add(mesh);
      const d = dirX || dirZ ? 4 + Math.random() * 6 : 0;
      this.sparks.push({ mesh, vel: new THREE.Vector3(Math.cos(a) * s + dirX * d, 1 + Math.random() * 4, Math.sin(a) * s + dirZ * d), life: 0.25 + Math.random() * 0.25 });
    }
  }

  /** Build the map's floor, cover and walls when the map changes (the 8-Ball table has its own room). */
  private syncArena(state: GameState) {
    const key = arenaKeyOf(state.arena);
    if (key === this.arenaKey) return;
    this.arenaKey = key;
    this.buildArena(state);
    this.hideExtraLights();
    this.camSnap = true;
  }

  /**
   * The work before a match can draw without a stall, in pieces to run one per frame behind the loading
   * screen (main.ts): the map, each player not built yet, the effects' shaders, then every shader in the
   * scene compiled (in parallel where the browser can). Only what isn't done yet is listed.
   */
  prepareSteps(state: GameState): (() => void | Promise<unknown>)[] {
    const steps: (() => void | Promise<unknown>)[] = [() => this.syncArena(state)];
    for (let i = this.views.length; i < MAX_PLAYERS; i++) steps.push(() => { if (this.views.length < MAX_PLAYERS) this.views.push(this.buildPlayer(this.views.length)); });
    if (!this.warmed) steps.push(() => { if (!this.warmed) this.prewarm(state); });
    steps.push(() => this.views.forEach((v, i) => v.char.wear(PLAYER_SKINS[i]))); // build the skins being worn before compiling
    steps.push(() => this.compileAll(this.scene));
    steps.push(() => this.compileSeeThrough());
    // One draw out of sight: without parallel shader compiling (Firefox, software GL) the browser finishes
    // linking the shaders and uploads the textures on the first draw, so that stall happens here too.
    steps.push(() => { this.renderer.render(this.scene, this.camera); this.pinPrograms(); });
    return steps;
  }

  /**
   * The menu's warm-up (main.ts runs it a step at a time while the menu sits idle): build the first map (the Firing
   * Range: Practice, the tutorial and every Blitz series start there) and all the players, and compile it all with
   * that map's lights, so the loading screen into the first match has almost nothing left to do.
   */
  warmSteps(state: GameState, map: string, players: number): WarmStep[] {
    const steps: WarmStep[] = [() => this.prefetchMap(map, players)];
    for (let i = this.views.length; i < MAX_PLAYERS; i++) steps.push(() => { if (this.views.length < MAX_PLAYERS) this.views.push(this.buildPlayer(this.views.length)); });
    steps.push(() => this.views.forEach((v, i) => v.char.wear(PLAYER_SKINS[i])));
    steps.push(() => { if (!this.warmed) this.prewarm(state); });
    // The players and effects, lit as on that map: its group joins the scene just while the shaders are picked
    // (the menu doesn't draw the scene; only the theme is left out when a match takes over).
    if (this.parallelCompile) {
      steps.push(() => {
        const spare = this.spare?.theme;
        if (this.theme) return; // a match has been on since: its own loading screen compiled for it
        if (spare) this.scene.add(spare.group);
        const done = Promise.all([this.compileAll(this.scene), this.compileSeeThrough(spare)]);
        if (spare) this.scene.remove(spare.group);
        return done;
      });
    } else {
      // No parallel compiling (Firefox, software GL): every shader links on the page's own thread, ~40 of them, and
      // all in one go froze the menu for seconds (a Create match click waited it out). A few at a time instead.
      let job: CompileJob | null = null;
      const chunk = (): void | typeof WARM_AGAIN => {
        if (this.theme) return; // a match has been on since: its own loading screen compiled for it
        const spare = this.spare?.theme;
        if (spare) this.scene.add(spare.group);
        try {
          job ??= this.compileJob(spare);
          return this.compileChunk(job, 8) ? undefined : WARM_AGAIN;
        } finally { if (spare) this.scene.remove(spare.group); }
      };
      steps.push(chunk);
    }
    return steps;
  }

  /** Can this browser link shaders off the page's thread (KHR_parallel_shader_compile)? Chrome yes; Firefox and software GL no. */
  private get parallelCompile(): boolean {
    return (this.parallelExt ??= !!this.renderer.getContext().getExtension('KHR_parallel_shader_compile'));
  }
  private parallelExt: boolean | null = null;

  /** Every object whose shader the match needs, and the see-through looks (see compileSeeThrough), to compile a few at a time. */
  private compileJob(theme?: ThemeInstance): CompileJob {
    const items: CompileJob['items'] = [];
    const seen = new Set<string>();
    const add = (o: THREE.Object3D, see?: THREE.Material) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      // The program depends on the material and on what kind of object draws it (skinned, instanced, points...).
      const key = `${(Array.isArray(m) ? m : [m]).map((x) => x.uuid).join()}|${o.type}|${see ? see.uuid : ''}`;
      if (seen.has(key)) return;
      seen.add(key);
      items.push({ obj: o, see });
    };
    this.scene.traverse((o) => add(o));
    const see = new Set<THREE.Material>(theme?.seeThroughMats() ?? []);
    for (const v of this.views) v.char.root.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const mm of Array.isArray(m) ? m : m ? [m] : []) if (mm instanceof THREE.MeshStandardMaterial && !mm.transparent) see.add(mm);
    });
    if (see.size) this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const mm of Array.isArray(m) ? m : m ? [m] : []) if (see.has(mm)) add(o, mm);
    });
    return { items, next: 0 };
  }

  /**
   * Compile the job's next objects until about `budgetMs` has passed, and make the browser finish linking each new
   * shader right here (asking for its link status), so that cost lands in this step and not in a later draw or click.
   * True once the whole job is done.
   */
  private compileChunk(job: CompileJob, budgetMs: number): boolean {
    const t0 = performance.now();
    const gl = this.renderer.getContext();
    const progs = this.renderer.info.programs as unknown as { program: WebGLProgram }[] | null;
    while (job.next < job.items.length) {
      const { obj, see } = job.items[job.next++];
      const had = progs?.length ?? 0;
      if (see) { see.transparent = true; see.needsUpdate = true; }
      try { this.renderer.compile(obj, this.camera, this.scene); } finally { if (see) { see.transparent = false; see.needsUpdate = true; } }
      if (progs) for (let i = had; i < progs.length; i++) gl.getProgramParameter(progs[i].program, gl.LINK_STATUS);
      if (performance.now() - t0 > budgetMs) break;
    }
    return job.next >= job.items.length;
  }

  /**
   * The see-through looks: cover a player stands behind, and a faded body. Going see-through is a different shader
   * (three.js builds opaque and transparent apart), which was compiled the first time it happened, a stall right as
   * the match began. Each material is flipped just while its shaders are picked, then put back (both stay cached).
   */
  private compileSeeThrough(theme = this.theme): Promise<unknown> {
    const mats = new Set<THREE.Material>(theme?.seeThroughMats() ?? []);
    for (const v of this.views) {
      v.char.root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        for (const mm of Array.isArray(m) ? m : m ? [m] : []) if (mm instanceof THREE.MeshStandardMaterial && !mm.transparent) mats.add(mm);
      });
    }
    for (const m of mats) { m.transparent = true; m.needsUpdate = true; }
    const done = this.compileAll(this.scene);
    for (const m of mats) { m.transparent = false; m.needsUpdate = true; }
    return done;
  }

  /** Compile every shader `obj` needs (lit as the scene is), without blocking where the browser can do it in parallel. Gives up waiting after 2 s. */
  private compileAll(obj: THREE.Object3D): Promise<unknown> {
    const r = this.renderer as THREE.WebGLRenderer & { compileAsync?: (o: THREE.Object3D, c: THREE.Camera, t?: THREE.Scene) => Promise<unknown> };
    if (!r.compileAsync) { this.renderer.compile(obj, this.camera, this.scene); return Promise.resolve(); }
    return Promise.race([r.compileAsync(obj, this.camera, this.scene).catch(() => undefined), new Promise((res) => setTimeout(res, 2000))]);
  }

  /**
   * Build a map ahead of time, out of sight, and compile its shaders: the next Blitz map while the standings
   * are up, so the next game doesn't open on a stall. Used when the match gets there; replaced by another call.
   */
  prefetchMap(map: string, players: number): Promise<unknown> | undefined {
    const themeFn = THEMES[map];
    if (!themeFn) return;
    const key = arenaKeyOf(defaultArena(players, map));
    if (key === this.arenaKey || this.spare?.key === key) return;
    this.spare?.theme.dispose();
    const theme = new ThemeInstance(themeFn, defaultArena(players, map), this.light, () => this.yaw, () => this.pitch);
    this.spare = { key, theme };
    return this.compileAll(theme.group);
  }

  /**
   * Draw a frame. `prev` and `alpha` interpolate positions between sim ticks,
   * so motion is smooth at any refresh rate.
   */
  render(state: GameState, prev: { x: number; z: number }[], alpha: number, dt: number, frozen: boolean) {
    // The arena is rebuilt when the map changes (the 8-Ball table has its own room).
    const a = state.arena;
    this.syncArena(state);
    // Cover a rocket blew up: gone from the picture, in pieces.
    for (const b of this.cover.sync(state, this.theme?.group ?? this.arenaGroup, this.theme?.coverObjects)) this.rockets.shatter(b);
    // Eight turns the camera square to the table so the whole table fits the screen.
    // Practice can turn and tilt the camera (sandbox sliders, render/camTune.ts); 8-Ball keeps its own view.
    const yaw = a.table ? 0 : Math.PI / 4 + (camTune.yaw * Math.PI) / 180;
    const pitch = a.table ? (OLD_PITCH * Math.PI) / 180 : pitchRad();
    if (yaw !== this.yaw || pitch !== this.pitch) {
      const turned = yaw !== this.yaw;
      this.yaw = yaw; this.pitch = pitch; setCameraYaw(yaw);
      const live = pitch === (OLD_PITCH * Math.PI) / 180;
      // At the original pitch (8-Ball) keep the exact old offset (20, 24, 20 turned).
      const flat = live ? CAM_FLAT : Math.cos(pitch) * CAM_DIST, up = live ? 24 : Math.sin(pitch) * CAM_DIST;
      CAM_OFFSET.set(Math.sin(yaw) * flat, up, Math.cos(yaw) * flat);
      this.foreshorten = live ? 0.78 : (0.78 * Math.sin(pitch)) / Math.sin((OLD_PITCH * Math.PI) / 180);
      if (turned) this.camVel.set(0, 0, 0);
    }
    this.updatePads(state);
    // All four players are built up front (and their shaders prewarmed); the ones not in this match are hidden.
    // The loading screen normally did this already (prepareSteps).
    while (this.views.length < MAX_PLAYERS) this.views.push(this.buildPlayer(this.views.length));
    if (!this.warmed) { this.prewarm(state); this.renderer.compile(this.scene, this.camera); }
    this.pinPrograms();
    this.views.forEach((v, i) => {
      v.char.wear(PLAYER_SKINS[i]);
      if (v.color === PLAYER_COLORS[i]) return;
      v.color = PLAYER_COLORS[i];
      v.char.recolor(v.color);
      for (const m of [v.laserCore, v.ring, v.glow]) (m.material as THREE.MeshBasicMaterial).color.setHex(v.color);
    });
    for (let i = state.players.length; i < this.views.length; i++) {
      const v = this.views[i];
      v.char.root.visible = v.laserOuter.visible = v.laserCore.visible = false;
    }
    this.time += dt;
    // Kill cam: the effects (bodies, sparks, tracers, explosions) run slow for a moment.
    const cine = settings.killCam !== 'off' && this.time < this.cineUntil;
    this.fxDt = cine ? dt * this.cineSlow : dt;
    if (!cine) this.cinePush = 0;

    const positions = this.positions = state.players.map((p, i) => ({
      x: prev[i] ? prev[i].x + (p.x - prev[i].x) * alpha : p.x,
      z: prev[i] ? prev[i].z + (p.z - prev[i].z) * alpha : p.z,
    }));

    this.aimBodies = state.players.filter((p) => p.hp > 0).map((p) => ({
      x: positions[p.id].x, z: positions[p.id].z, r: hitRadius(p),
      top: p.stance === 'kneel' ? BODY_TOP.kneel : p.stance === 'roll' ? BODY_TOP.roll : BODY_TOP.stand,
    }));
    this.updateHitDiscs(state, positions);
    this.theme?.update(dt, state.tick - 1 + alpha, state.players.map((p, i) => ({ x: positions[i].x, z: positions[i].z, alive: p.hp > 0 })), state.beast, state.horde, state.arena.movers, state.tornado, state.arena);
    if (this.theme) this.trauma = Math.max(this.trauma, this.theme.rumble());
    const lit = this.theme?.lighting();
    if (lit && this.theme) {
      // The map dims or reddens its own lights (the Lab's alarm).
      const l = this.theme.look;
      this.hemi.intensity = l.hemi[2] * lit.k;
      this.sun.intensity = l.sun[1] * lit.k;
      this.hemi.color.setHex(l.hemi[0]).lerp(ALARM_RED, lit.red);
      this.sun.color.setHex(l.sun[0]).lerp(ALARM_RED, lit.red);
    }
    this.bounceDrawn = false;
    state.players.forEach((p, i) => this.updatePlayerView(state, p, this.views[i], positions[i], dt, frozen));
    if (!this.bounceDrawn && this.bounceDots) this.bounceDots.visible = false;
    this.updateCamera(state, positions, dt);
    // FPS Railgun: once scoped, this player looks out from the scope (their own body hidden).
    const me = this.fpsPlayer !== null ? state.players[this.fpsPlayer] : undefined;
    const scoped = !!me && fpsScoped(me, config);
    // The moment the shot goes out you're back in the isometric view, to watch the beam.
    this.firstPerson = scoped;
    (this.scene.background as THREE.Color).copy(this.firstPerson ? this.fpsBg : this.sceneBg);
    (this.scene.fog as THREE.Fog).color.copy(this.firstPerson ? this.fpsBg : this.sceneBg);
    // A hot streak darkens the world (and its lightning strikes flash it).
    this.storm.update(state, this.camera, this.camTarget, dt);
    const mood = this.storm.lightScale;
    this.renderer.toneMappingExposure = this.baseExposure * mood;
    if (mood < 1) for (const c of [this.scene.background as THREE.Color, (this.scene.fog as THREE.Fog).color]) c.multiplyScalar(mood);
    if (me && this.firstPerson) {
      const v = this.views[me.id];
      v.char.root.visible = v.laserOuter.visible = v.laserCore.visible = v.shell.visible = false;
    }
    if (me && scoped) {
      const o = shotOrigin(positions[me.id].x, positions[me.id].z, me.aim);
      const s = this.trauma * this.trauma * 0.03 * shakeScale(), t = this.time * 60;
      this.fpsCamera.position.set(o.x, FPS_EYE, o.z);
      const yaw = me.aim + Math.sin(t * 1.3) * s, pitch = Math.sin(t * 1.7 + 1) * s;
      this.fpsCamera.lookAt(o.x + Math.cos(yaw) * 10, FPS_EYE + pitch * 10, o.z + Math.sin(yaw) * 10);
      this.fpsCamera.updateMatrixWorld();
    }
    this.updateEffects(this.fxDt);
    this.powerups.update(state, dt);
    this.rangeTargets.update(state, state.tick - 1 + alpha, dt);
    this.rail.update(state, dt);
    this.grenades.update(state, alpha, dt);
    this.rockets.update(state, alpha, dt);
    this.pool.update(state, alpha, dt);
    this.eight.update(state, alpha, dt);
    this.hot.update(state, positions, this.hiddenInBrush, this.camera, this.renderer.domElement.height, dt);
    this.renderer.render(this.scene, this.firstPerson ? this.fpsCamera : this.camera);
  }

  /** Fade a player's body (its own lit materials) to `a`; 1 puts it back exactly as it was. */
  private fadeBody(v: PlayerView, a: number) {
    if (!v.bodyMats) {
      if (a >= 1) return;
      const set = new Set<THREE.MeshStandardMaterial>();
      v.char.root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        for (const mm of Array.isArray(m) ? m : m ? [m] : []) if (mm instanceof THREE.MeshStandardMaterial && !mm.transparent) set.add(mm);
      });
      v.bodyMats = [...set];
    }
    const faded = a < 0.999;
    for (const m of v.bodyMats) {
      if (m.transparent !== faded) { m.transparent = faded; m.needsUpdate = true; }
      m.opacity = faded ? a : 1;
    }
  }

  /**
   * Ricochet while Aiming: dots along every leg after a bounce, to wherever the shot stops (a wall,
   * cover or a player). Nothing when the shot would stop on a player before any wall.
   */
  private drawBounce(state: GameState, p: PlayerState, ox: number, oz: number, dx: number, dz: number, beamR: number, pierces: boolean, superShot: boolean) {
    const path = shotPath(state, p.id, ox, oz, dx, dz, beamR, config, pierces, superShot, true);
    if (!path.bounces.length) return;
    this.drawDots(pathLegs(ox, oz, path).slice(1), 0x2dff5a);
  }

  /**
   * Tripwire while Aiming, for you only: dots, in your colour, along the rest of the wire the shot
   * would string: from you back to the wall behind (the laser already shows the part in front).
   */
  private drawWire(state: GameState, ox: number, oz: number, dx: number, dz: number, color: number) {
    const back = rayToWorld(state.arena, ox, oz, -dx, -dz, config.shotRange);
    this.drawDots([[ox, oz, ox - dx * back, oz - dz * back]], color);
  }

  /** Marching dots along some legs (Ricochet bounces, the Tripwire's rear half). */
  private drawDots(legs: Array<readonly [number, number, number, number] | number[]>, color: number) {
    if (!this.bounceDots) {
      this.bounceDots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0x2dff5a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), BOUNCE_DOTS_MAX);
      this.bounceDots.frustumCulled = false;
      this.scene.add(this.bounceDots);
    }
    (this.bounceDots.material as THREE.MeshBasicMaterial).color.setHex(color);
    const drift = (this.time * 1.5) % BOUNCE_DOT_STEP; // the dots march outward slowly, so the line reads as live
    const m = this.bounceMatrix;
    let k = 0;
    for (const [ax, az, bx, bz] of legs) {
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-3) continue;
      const ux = (bx - ax) / len, uz = (bz - az) / len;
      for (let t = BOUNCE_DOT_STEP * 0.5 + drift; t <= len && k < BOUNCE_DOTS_MAX; t += BOUNCE_DOT_STEP) {
        m.makeScale(0.06, 0.06, 0.06).setPosition(ax + ux * t, AIM_HEIGHT, az + uz * t);
        this.bounceDots.setMatrixAt(k++, m);
      }
    }
    this.bounceDots.count = k;
    this.bounceDots.instanceMatrix.needsUpdate = true;
    this.bounceDots.visible = k > 0;
    this.bounceDrawn = k > 0;
  }

  /**
   * A player just died. F2 'Death' (yusef 2026-12-09): the body ragdolls off the killing shot, then
   * bursts into the old explosion once it has landed ('pop', default), or just lies there and sinks
   * away ('ragdoll'), or the old explosion straight away ('explode').
   */
  private onDeath(p: PlayerState, v: PlayerView, pos: { x: number; z: number }) {
    const style = settings.deathStyle;
    v.popped = false;
    if (style === 'explode') {
      this.deaths.spawn(pos.x, pos.z, PLAYER_COLORS[p.id], v.hitDir.x, v.hitDir.z);
      return;
    }
    // A shot (or blast) that landed just now throws the body along it; any other death (the map,
    // the boss) just drops it where it was going.
    const shot = this.time - v.hitAt < 0.6;
    if (shot && settings.killPunch === 'on') this.killPunch(p, v, pos);
    const force = RAGDOLL_FORCE[settings.ragdollForce] ?? 1;
    const n = Math.hypot(v.hitDir.x, v.hitDir.z) || 1;
    const push = shot ? 5.2 * v.hitPower * force : 0;
    const hit = { x: (v.hitDir.x / n) * push, z: (v.hitDir.z / n) * push };
    const carry = 0.7; // most of the run carries into the fall
    v.char.root.visible = true;
    v.char.startRagdoll({ x: v.vel.x * carry, z: v.vel.z * carry }, hit, shot ? (1.2 + 0.9 * (v.hitPower - 1)) * force : 0.3);
  }

  /**
   * The instant a shot kills, before the ragdoll lands (yusef 2026-12-10: the ragdoll is good, the old
   * explosion felt more impactful): a flash, floor shockwave, sparks in their colour sprayed along the
   * shot, a camera jolt and a zoom punch. Render only.
   */
  private killPunch(p: PlayerState, v: PlayerView, pos: { x: number; z: number }) {
    const color = PLAYER_COLORS[p.id];
    this.deaths.impact(pos.x, pos.z, color);
    const n = Math.hypot(v.hitDir.x, v.hitDir.z) || 1;
    this.spawnSparks(pos.x, pos.z, color, 18, v.hitDir.x / n, v.hitDir.z / n);
    this.spawnSparks(pos.x, pos.z, 0xffffff, 12, v.hitDir.x / n, v.hitDir.z / n);
    this.addTrauma(0.6);
    if (shakeScale() > 0) this.zoomVel -= 7 * shakeScale();
  }

  private updateRagdoll(state: GameState, p: PlayerState, v: PlayerView, dt: number, frozen: boolean) {
    const ch = v.char;
    const age = ch.ragdollAge;
    const style = settings.deathStyle;
    // 'ragdoll': lies there a few seconds, then sinks through the floor.
    const sink = style === 'ragdoll' ? Math.max(0, age - RAGDOLL_LINGER) * 0.9 : 0;
    ch.updateRagdoll(frozen ? 0 : dt, state.arena, sink);
    if (style === 'ragdoll' && sink > 0.9) { ch.endRagdoll(); return; }
    // 'pop': once it has landed and stopped (or after POP_MAX at the latest), it bursts.
    if (style !== 'ragdoll' && !v.popped && (age > POP_MAX || (age > POP_MIN && ch.ragdollStill > 0.12))) {
      v.popped = true;
      const c = ch.ragdollCenter(_ragC);
      if (!ch.ragdollGone) this.deaths.spawn(c.x, c.z, PLAYER_COLORS[p.id], v.hitDir.x * 0.4, v.hitDir.z * 0.4);
      ch.endRagdoll();
    }
  }

  private updatePlayerView(state: GameState, p: PlayerState, v: PlayerView, pos: { x: number; z: number }, dt: number, frozen: boolean) {
    v.char.root.position.set(pos.x, 0, pos.z);
    // Death: the body is replaced by the explosion until the next round. Driven by hp (not the
    // event), so a rollback correction can't leave a stale body or a double explosion behind.
    const alive = p.hp > 0;
    if (v.alive && !alive) this.onDeath(p, v, pos);
    if (alive && v.char.ragdolling) v.char.endRagdoll(); // respawned (or a rollback undid the death)
    if (alive) { v.vel.x = p.vx; v.vel.z = p.vz; }
    v.alive = alive;
    if (!alive && v.char.ragdolling) {
      v.ring.visible = v.glow.visible = false; // (they hang off the root, which now tumbles with the body)
      // A dead player draws no aim line: the laser (and any FPS Railgun shell) live in world space, so
      // they'd otherwise stay frozen where they were for the whole ragdoll (yusef 2026-12-13).
      v.laserOuter.visible = v.laserCore.visible = v.shell.visible = false;
      v.shellAmt = 0;
      this.updateRagdoll(state, p, v, this.fxDt, frozen);
      v.char.root.visible = v.char.ragdolling && !v.char.ragdollGone;
      return;
    }
    v.char.root.visible = alive;
    v.char.hot = alive && !this.hiddenInBrush[p.id] ? hotTier(p, config) : 0;
    v.char.hotSurge = HotAuraFx.surgeOn();
    v.char.update(p, dt, frozen, this.time);
    const fwdX = Math.cos(p.aim), fwdZ = Math.sin(p.aim);

    // FPS Railgun shell: pops in with a little overshoot, fades out when the scope comes down.
    const scoped = alive && fpsScoped(p, config);
    if (!frozen) v.shellAmt = Math.max(0, Math.min(1, v.shellAmt + (scoped ? dt / 0.18 : -dt / 0.12)));
    v.shell.visible = v.shellAmt > 0.001;
    if (v.shell.visible) {
      const a = v.shellAmt, pop = scoped ? 1 + 0.18 * Math.sin(a * Math.PI) : a;
      v.shell.position.set(pos.x, 0.72, pos.z);
      v.shell.scale.setScalar(pop);
      v.shell.rotation.y = this.time * 0.6;
      const [fill, cage] = v.shell.children as THREE.Mesh[];
      const sm = fill.material as THREE.ShaderMaterial;
      sm.uniforms.uTime.value = this.time; sm.uniforms.uAmt.value = a;
      (cage.material as THREE.MeshBasicMaterial).opacity = a * (0.22 + 0.1 * Math.sin(this.time * 5));
    }

    // Brush: someone else hiding in it shows only faintly, with no laser, ring or tag; you, in
    // it, show half see-through so you know you're hidden. Close up, or after a shot, it doesn't hide.
    const me = this.viewer !== null ? state.players[this.viewer] : undefined;
    const inBush = alive && concealed(state.arena, p);
    const hidden = inBush && !!me && me.id !== p.id && Math.hypot(me.x - p.x, me.z - p.z) > BRUSH_SEE;
    this.hiddenInBrush[p.id] = hidden;
    const wantHide = hidden ? 1 : inBush && me?.id === p.id ? 0.5 : 0;
    v.hide += (wantHide - v.hide) * Math.min(1, dt * 10);
    if (v.hide < 0.003) v.hide = 0;
    this.fadeBody(v, 1 - v.hide * 0.8); // fully hidden: 20% visible
    v.glow.visible = !hidden;

    // Laser: from the muzzle to the first wall or player along the aim.
    const mods = shotMods(p);
    const showLaser = alive && p.ads && state.phase !== 'countdown' && !mods.grenade && !(p.rocketShots > 0 && p.stance === 'kneel') && !hidden; // the grenades show a landing marker, the Launcher's kneel a path (cursor.ts)
    v.laserOuter.visible = v.laserCore.visible = showLaser;
    if (showLaser) {
      // The exact line a shot takes (the sim's), so whatever the laser stops on is what a shot hits,
      // including cover right in front of you. It's drawn from the rifle's tip.
      const o0 = shotOrigin(pos.x, pos.z, p.aim);
      const charged = isCharged(p);
      // A charged Rail Shot with Rail Gun loaded: the laser shows that beam (wide, through cover and players).
      const superShot = mods.railshot && charged;
      const beamR = superShot ? config.railshotBeamRadius : charged ? config.chargedBeamRadius : 0;
      const wide = charged;
      // Once the empowered shot is ready the laser stops where the thick beam would (at the wall when it
      // pierces), and shows its width.
      // In eight the shot ignores players and stops on the first ball.
      const pierces = superShot || (charged && config.chargedPierce >= 0.5);
      let end = state.eight
        ? Math.min(rayToWorld(state.arena, o0.x, o0.z, fwdX, fwdZ, config.shotRange), firstBall(state.eight, o0.x, o0.z, fwdX, fwdZ).dist)
        : traceShot(state, p.id, o0.x, o0.z, fwdX, fwdZ, beamR, config, pierces, { throughCover: superShot }).dist;
      // Practice Range: the laser stops on a standing target the way the shot will.
      if (state.sandbox?.targets && !pierces) end = shotHitsTarget(state, o0.x, o0.z, fwdX, fwdZ, end, beamR)?.t ?? end;
      const tip = Math.min(end, MUZZLE_REACH - (settings.rifleLength === 'short' ? 0.28 : 0) - MUZZLE_OFFSET * 0.5);
      const ox = o0.x + fwdX * tip, oz = o0.z + fwdZ * tip;
      const dist = Math.max(0.001, end - tip);
      // Rail Gun wind-up (0..1): the beam gathers, a fast flicker that tightens then swells to full width.
      const windTotal = Math.max(1, secToTicks(config.railWindupTime, config));
      const wind = p.railWindTicks > 0 ? 1 - p.railWindTicks / windTotal : 0;
      const winding = p.railWindTicks > 0;
      const pulse = winding ? (0.45 + 0.75 * wind) * (1 + Math.sin(this.time * 70) * 0.25) : wide ? 1 + Math.sin(this.time * 30) * 0.12 : 1;
      const progress = chargeProgress(p);
      // Aim settle (aimInTime): the laser comes up thin and faint and firms up once a shot can go.
      const settle = aimSettle(p);
      // Steady Aim (2026-12-17): held well past the settle, the laser draws in tight and bright, with a quick flare as it locks.
      const steadyFrom = secToTicks(config.aimInTime, config), steadyNeed = secToTicks(config.aimInTime + config.steadyTime, config);
      const steadyLook = settings.steadyAim !== 'off' && !wide && !winding && p.stance !== 'kneel' && settle >= 1;
      const steadyGo = steadyLook ? Math.max(0, Math.min(1, (p.adsTicks - steadyFrom) / Math.max(1, steadyNeed - steadyFrom))) : 0;
      const steadyOn = steadyGo >= 1;
      if (steadyOn && !(this.steadyAt[p.id] > 0)) this.steadyAt[p.id] = this.time;
      else if (!steadyOn) this.steadyAt[p.id] = 0;
      const flare = steadyOn ? Math.max(0, 1 - (this.time - this.steadyAt[p.id]) / 0.2) : 0;
      const tight = steadyOn ? 0.5 + 1.4 * flare : 1 - 0.2 * steadyGo;
      const outerW = (wide ? Math.max(0.16, beamR * 2) : 0.07 + progress * 0.04) * pulse * (settle < 1 ? 0.45 + 0.35 * settle : 1) * tight;
      const coreW = (winding ? 0.05 + 0.06 * wind : wide ? 0.05 : 0.025 * (settle < 1 ? 0.5 + 0.3 * settle : 1)) * (steadyOn ? 1.5 : 1);
      for (const [m, w] of [[v.laserOuter, outerW], [v.laserCore, coreW]] as const) {
        m.scale.set(dist, w, w);
        m.position.set(ox + fwdX * dist / 2, AIM_HEIGHT, oz + fwdZ * dist / 2);
        m.rotation.y = -p.aim;
      }
      (v.laserOuter.material as THREE.MeshBasicMaterial).opacity = wide ? (outerW > 0.25 ? 0.5 : 0.85) : steadyOn ? 0.95 : (0.4 + progress * 0.3 + 0.2 * steadyGo) * (settle < 1 ? 0.35 + 0.4 * settle : 1);
      // Gold while a charged Rail Shot is super, green while shots ricochet; otherwise (Tripwire too, since
      // 2026-12-13) the player's own colour, like the Launcher's path.
      if (winding) (v.laserOuter.material as THREE.MeshBasicMaterial).opacity = 0.6 + 0.4 * wind;
      (v.laserOuter.material as THREE.MeshBasicMaterial).color.setHex(winding && Math.sin(this.time * 70) > 0 ? 0xffffff : superShot ? 0xffc21a : mods.ricochet ? 0x2dff5a : v.color); // plain Aim: the player's own colour, never the hazard red (yusef 2026-12-06)
      // Ricochet, for you only: where the shot goes after each wall (the sim's own bounces, so it's exact).
      if (p.id === this.viewer && mods.ricochet && !state.eight && !state.pool) this.drawBounce(state, p, o0.x, o0.z, fwdX, fwdZ, beamR, pierces, superShot);
      // Tripwire, for you only: the wire runs back past you to the wall behind; dot that half in.
      if (p.id === this.viewer && mods.tripwire && !state.eight && !state.pool) this.drawWire(state, o0.x, o0.z, fwdX, fwdZ, v.color);
    }

    // Ground ring: charge progress in ADS (reload shows only on your own crosshair, render/cursor.ts).
    const ringMat = v.ring.material as THREE.MeshBasicMaterial;
    let frac = 0;
    if (state.eight && p.ads && eightCanShoot(state, p) && !isCharged(p)) {
      // Eight-ball: the ring is the power meter, green to red as it fills.
      frac = Math.min(1, eightPower(p));
      ringMat.color.setHSL((1 - frac) * 0.33, 0.9, 0.55);
    } else if (p.ads && p.stance === 'kneel') {
      frac = chargeProgress(p);
      ringMat.color.setHex(isCharged(p) ? 0xffffff : PLAYER_COLORS[p.id]);
    }
    v.ring.geometry = this.ringGeoms[Math.round(frac * 32)];
    v.ring.visible = alive && frac > 0 && !this.hiddenInBrush[p.id];
  }

  /**
   * Practice test: where a shot really has to pass. The sim is flat, so a player is hit when the
   * shot line (at rifle height) crosses this circle; drawn at that height, with a thin post down
   * to the floor so you can see how far in front or behind the body it sits on screen.
   */
  private updateHitDiscs(state: GameState, pos: { x: number; z: number }[]) {
    while (this.hitDiscs.length < MAX_PLAYERS) {
      const g = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.28, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      disc.rotation.x = -Math.PI / 2;
      const edge = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 40), new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      edge.rotation.x = -Math.PI / 2;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, AIM_HEIGHT, 6), new THREE.MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false }));
      post.position.y = -AIM_HEIGHT / 2;
      g.add(disc, edge, post);
      g.renderOrder = 20; disc.renderOrder = edge.renderOrder = post.renderOrder = 20;
      g.visible = false;
      this.scene.add(g);
      this.hitDiscs.push(g);
    }
    this.hitDiscs.forEach((g, i) => {
      const p = state.players[i];
      g.visible = camTune.hitboxes && !!p && p.hp > 0;
      if (!g.visible) return;
      const r = shotRadius(p);
      g.position.set(pos[i].x, AIM_HEIGHT, pos[i].z);
      (g.children[0] as THREE.Mesh).scale.set(r, r, 1);
      (g.children[1] as THREE.Mesh).scale.set(r, r, 1);
    });
  }

  private updateCamera(state: GameState, pos: { x: number; z: number }[], dt: number) {
    // Frame both players, leaning a little toward where each one aims.
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    // Players knocked out of a free-for-all round drop out of the shot.
    // The highlight reel frames just the players in the moment (alive or not), when it says who.
    const focus = this.focus?.map((i) => state.players[i]).filter(Boolean);
    const inShot = focus?.length ? focus : state.players.some((p) => p.hp > 0) ? state.players.filter((p) => p.hp > 0) : state.players;
    pos = inShot.map((p) => pos[p.id]);
    inShot.forEach((p, i) => {
      const lead = p.ads ? 2.5 : 1.2;
      for (const q of [pos[i], { x: pos[i].x + Math.cos(p.aim) * lead, z: pos[i].z + Math.sin(p.aim) * lead }]) {
        minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
        minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z);
      }
    });
    // Power-ups on the floor stay in the shot while they're up, so nobody forgets the one across
    // the map (practice pads don't count: they're always there). The players always come first:
    // a power-up too far away to fit alongside them is left out.
    const aspect = this.vw / Math.max(1, this.vh);
    const maxZoom = state.players.length > 2 ? 36 : 30;
    const extra: { x: number; z: number }[] = [];
    if (settings.cameraPowerups === 'on') {
      for (const k of state.pickups) {
        if (k.pad || k.cooldown > 0) continue;
        if (fitsInView([...pos, ...extra, k], aspect, maxZoom, settings.cameraView, this.yaw, this.foreshorten)) extra.push({ x: k.x, z: k.z });
      }
      // ...and so does the pad whose countdown ring is running, so you see where the next one comes.
      const pad = this.powerups.padFocus;
      if (pad && fitsInView([...pos, ...extra, pad], aspect, maxZoom, settings.cameraView, this.yaw, this.foreshorten)) extra.push({ x: pad.x, z: pad.z });
    }
    // A Rail Gun beam's far end stays in the shot for a moment (as far as the max zoom allows).
    this.beamFocus = this.beamFocus.filter((b) => (b.life -= dt) > 0);
    for (const b of this.beamFocus) extra.push({ x: b.x, z: b.z });
    for (const q of extra) {
      minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
      minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z);
    }
    // Eight-ball: the camera holds still on the whole table (and the walkway around it).
    const table = state.arena.table;
    let cx = table ? 0 : (minX + maxX) / 2, cz = table ? 0.6 : (minZ + maxZ) / 2;
    // The Experiment's death: everyone's camera goes to it and moves in while it blows up, then heads back.
    const boss = state.beast;
    const deathCam = !!boss && boss.phase === 3 && state.phase === 'playing' && boss.t < BEAST.deathCam * config.tickRate;
    if (deathCam) { cx = boss.x; cz = boss.z; }
    const dc = import.meta.env.DEV ? this.devCam : null; // dev clip tools: hold a close-up on the Experiment
    if (dc && boss) { cx = boss.x + (dc.dx ?? 0); cz = boss.z + (dc.dz ?? 0); }
    const ad = import.meta.env.DEV ? this.adCam : null;
    if (ad) { cx = ad.x; cz = ad.z; }

    // Critically damped spring toward the target: smooth, never overshoots.
    // The attract reel's camera eases along much more slowly, like a broadcast camera.
    const omega = this.attract ? 1.4 : 6;
    const spring = (x: number, v: number, target: number) => {
      const f = 1 + 2 * dt * omega, oo = omega * omega, hoo = dt * oo, hhoo = dt * hoo;
      const detInv = 1 / (f + hhoo);
      const nx = (f * x + dt * v + hhoo * target) * detInv;
      const nv = (v + hoo * (target - x)) * detInv;
      return [nx, nv];
    };
    // Kill cam: lean in on the body (all the way for the winning kill).
    if (this.cinePush > 0 && !table) { cx += (this.cineAt.x - cx) * this.cinePush; cz += (this.cineAt.z - cz) * this.cinePush; }
    if (this.shotZoom) { this.camTarget.set(0, this.camTarget.y, 0); this.camVel.set(0, 0, 0); this.zoom = this.shotZoom; this.zoomVel = 0; this.applyZoom(); this.camera.position.copy(this.camTarget).add(CAM_OFFSET); this.camera.lookAt(0, 0, 0); return; }
    [this.camTarget.x, this.camVel.x] = spring(this.camTarget.x, this.camVel.x, cx);
    [this.camTarget.z, this.camVel.z] = spring(this.camTarget.z, this.camVel.z, cz);

    // Zoom: fit the players' (and power-ups') spread in screen space, within limits.
    // A free-for-all can spread across the whole arena, so it may zoom out further than a duel.
    const { sw, sh } = screenSpread([...pos, ...extra], this.yaw, this.foreshorten);
    // Every screen shape sees the same amount of arena (render/framing.ts).
    const want = table
      ? Math.max(state.arena.depth * 0.65 + 2.5, (state.arena.width + 0.5) / aspect)
      : viewHeight(sw, sh, aspect, maxZoom, settings.cameraView, CAMERA_ZOOM[settings.cameraZoom]);
    const zoomTo = ad ? ad.zoom : dc && boss ? dc.zoom : deathCam ? 11 : this.attract ? Math.max(want, 19) + Math.sin(this.time * 0.11) : want; // never a close-up behind the menu, breathing slowly
    if ((this.attract || this.cutNext) && this.camSnap) {
      this.cutNext = false;
      // A new map in the reel: start framed, not gliding in from the last one.
      this.camSnap = false;
      this.camTarget.x = cx; this.camTarget.z = cz; this.camVel.set(0, 0, 0);
      this.zoom = zoomTo; this.zoomVel = 0;
    }
    const cineZoom = this.cinePush >= 1 ? Math.min(zoomTo, 12) : this.cinePush > 0 ? zoomTo * (1 - 0.25 * this.cinePush) : zoomTo;
    [this.zoom, this.zoomVel] = spring(this.zoom, this.zoomVel, cineZoom);
    this.applyZoom();

    // Shake from trauma (squared for a punchy falloff)
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
    const s = this.trauma * this.trauma * (this.attract ? 0.15 : 0.45) * shakeScale();
    const t = this.time * 60;
    const shake = new THREE.Vector3(Math.sin(t * 1.1) * s, Math.sin(t * 1.7 + 1) * s * 0.5, Math.sin(t * 1.3 + 2) * s);
    this.camera.position.copy(this.camTarget).add(CAM_OFFSET).add(shake);
    this.camera.lookAt(this.camTarget.x + shake.x, 0, this.camTarget.z + shake.z);
  }

  private updateEffects(dt: number) {
    this.deaths.update(dt);
    this.killerFx.update(dt, (id) => this.views[id]?.char.root.position ?? null);
    this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 300);
    this.tracers = this.tracers.filter((t) => {
      t.life -= dt;
      const m = t.mesh.material as THREE.MeshBasicMaterial;
      m.opacity = Math.max(0, t.life / t.max) * t.peak;
      t.mesh.scale.y = t.mesh.scale.z = 0.4 + 0.6 * (t.life / t.max);
      if (t.life <= 0) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); m.dispose(); return false; }
      return true;
    });
    this.sparks = this.sparks.filter((s) => {
      s.life -= dt;
      s.vel.y -= 14 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      const m = s.mesh.material as THREE.MeshBasicMaterial;
      m.opacity = Math.max(0, s.life * 3);
      if (s.life <= 0 || s.mesh.position.y < 0) { this.scene.remove(s.mesh); s.mesh.geometry.dispose(); m.dispose(); return false; }
      return true;
    });
  }
}

/** Which map the floor, cover and walls were built for. Moving cover changes every tick, so only the fixed cover counts. */
/**
 * A copy of `o` for GameRenderer.fxSamples: its own materials (the effect disposes its own as it fades), no lights
 * (a light changes every shader's recipe).
 */
function hiddenCopy(o: THREE.Object3D): THREE.Object3D {
  const c = o.clone(true);
  const lights: THREE.Object3D[] = [];
  c.traverse((n) => {
    if ((n as THREE.Light).isLight) { lights.push(n); return; }
    const m = (n as THREE.Mesh).material;
    if (m) (n as THREE.Mesh).material = Array.isArray(m) ? m.map((x) => x.clone()) : m.clone();
  });
  for (const l of lights) l.removeFromParent();
  return c;
}

/** Shader programs kept for good (GameRenderer.pinPrograms). */
/** A menu warm-up step that isn't finished: run it again on the next idle step. */
export const WARM_AGAIN = Symbol('warm-again');
export type WarmStep = () => void | Promise<unknown> | typeof WARM_AGAIN;
type CompileJob = { items: { obj: THREE.Object3D; see?: THREE.Material }[]; next: number };

const PINNED = new WeakSet<object>();

function arenaKeyOf(arena: Arena) {
  // Neither the Old West tornado tearing it (its theme shows the tear) nor cover blown up by rockets builds a new map.
  const a = pristine(arena);
  return `${a.map ?? ''}:${a.width}x${a.depth}:${JSON.stringify(a.moverBase !== undefined ? a.boxes.slice(0, a.moverBase) : a.boxes)}:${a.table ? 'eight' : ''}`;
}
