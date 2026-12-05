import * as THREE from 'three';
import { moverAt } from '../../sim/arena';
import type { Arena, BeastState, Box, HordeState, MoverDef, SimEvent } from '../../sim/types';
import { Kit } from './kit';

/**
 * A map's look: how its world is lit and what fills it. Each themed map (render/maps/*.ts)
 * builds its floor, cover, surroundings and animations into `group`; the renderer swaps the
 * lights and sky for its Look, moves its vehicles, and fades cover that stands between the
 * camera and a player.
 */
export interface Look {
  bg: number; // sky / void color
  fog: [number, number, number]; // color, near, far
  hemi: [number, number, number]; // sky color, ground color, intensity
  sun: [number, number]; // color, intensity
  sunPos?: [number, number, number];
  exposure?: number;
  /** First person (FPS Railgun) sky. */
  fpsBg?: number;
}

export const DEFAULT_LOOK: Look = { bg: 0x14161c, fog: [0x14161c, 40, 80], hemi: [0xbcd4ff, 0x2a2420, 1.1], sun: [0xfff1dd, 2.2], sunPos: [-12, 30, 8], exposure: 1 };

export interface BuildCtx {
  arena: Arena;
  group: THREE.Group;
  kit: Kit; // static parts: flushed by the framework after build()
  low: boolean; // a phone or weak GPU: go easy on particles and crowds
  /** Register something tall that should go see-through when a player is behind it. */
  occluder(obj: THREE.Object3D, box: { x: number; z: number; w: number; d: number }, h: number): void;
  /** A kit whose parts become their own object (for an occluder or an animated part). */
  sub(): { kit: Kit; obj: THREE.Group };
  /** Boxes of the given kinds (static cover only). */
  boxes(...kinds: string[]): Box[];
}

export interface FrameCtx {
  time: number; // seconds since the map was built
  dt: number;
  tick: number; // sim tick (fractional between ticks), for anything that must line up with the sim
  players: { x: number; z: number; alive: boolean }[];
  beast?: BeastState; // the Lab's creature (the sim's, this tick)
  horde?: HordeState; // the Mansion's zombies (the sim's, this tick)
  /** The arena's movers as the sim has them now (a once-a-round mover is re-timed each round). */
  movers?: MoverDef[];
  /** The Old West tornado (sim/tornado.ts) and the arena as the sim has it now (torn or not). */
  tornado?: { at: number };
  arena?: Arena;
}

export interface ThemeBuild {
  look: Look;
  /** Called every frame: animations, crowds, lights. */
  update?(f: FrameCtx): void;
  /** A vehicle's model, built once per mover. Faces +x; the framework turns and moves it. */
  mover?(m: MoverDef, index: number): THREE.Object3D;
  /** Screen shake this map wants right now (0 to 1): something huge thundering past. */
  rumble?(): number;
  /** An event from the sim on this map (a car shoving someone): horn, sparks. */
  onBump?(x: number, z: number, kind: string): void;
  /** The map's own lighting right now: `k` scales the sky light and sun, `red` (0 to 1) turns them alarm red. */
  lighting?(): { k: number; red: number };
  /** The Lab's creature did something (sim/beast.ts): cracked its tank, charged, spat. */
  onBeast?(e: Extract<SimEvent, { type: 'beast' }>): void;
  /** One of the Mansion's zombies did something (sim/zombies.ts): climbed in, swiped, went down. */
  onZombie?(e: Extract<SimEvent, { type: 'zombie' }>): void;
}

export type ThemeFn = (ctx: BuildCtx) => ThemeBuild;

interface Occluder { obj: THREE.Object3D; mats: THREE.Material[]; depth: THREE.Mesh[]; x: number; z: number; hw: number; hd: number; h: number; fade: number }

/**
 * Faded cover draws only its nearest surface: a depth-only copy goes first, so the walls behind,
 * the inside and the roof's underside never show through (yusef: "the inside of the homes are
 * shown"). It's one shared material; the copies share their mesh's geometry.
 */
const DEPTH_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true });
DEPTH_ONLY.userData.shared = true;
interface MoverView { m: MoverDef; obj: THREE.Object3D; heading: number; i: number }

/**
 * A built themed map, owned by the renderer. Rebuilt whenever the map changes.
 */
export class ThemeInstance {
  readonly group = new THREE.Group();
  readonly look: Look;
  private build: ThemeBuild;
  private occluders: Occluder[] = [];
  private movers: MoverView[] = [];
  private time = 0;

  constructor(fn: ThemeFn, arena: Arena, low: boolean, private yaw: () => number, private pitch: () => number) {
    const kit = new Kit(this.group);
    const statics = arena.boxes.slice(0, arena.moverBase ?? arena.boxes.length);
    const ctx: BuildCtx = {
      arena, group: this.group, kit, low,
      occluder: (obj, b, h) => {
        const mats: THREE.Material[] = [];
        const depth: THREE.Mesh[] = [];
        const meshes: THREE.Mesh[] = [];
        obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
        for (const mesh of meshes) {
          // Swaying parts (leaves, cloth) move in their shader, so a still depth copy would not match them.
          const sways = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some((m) => m.userData?.wind);
          const pre = new THREE.Mesh(mesh.geometry, DEPTH_ONLY);
          pre.userData.sharedGeometry = true;
          pre.renderOrder = 20; pre.visible = false;
          pre.position.copy(mesh.position); pre.quaternion.copy(mesh.quaternion); pre.scale.copy(mesh.scale);
          if (!sways) { mesh.parent!.add(pre); depth.push(pre); }
          mesh.renderOrder = 21;
          const list = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map((m) => {
            const c = m.clone();
            // See-through parts (a glass) keep their own opacity and fade from there.
            c.userData = { ...c.userData, shared: false, ...(m.transparent ? { glass: m.opacity, glassDepth: m.depthWrite } : {}) };
            mats.push(c);
            return c;
          });
          mesh.material = Array.isArray(mesh.material) ? list : list[0];
        }
        this.occluders.push({ obj, mats, depth, x: b.x, z: b.z, hw: b.w / 2, hd: b.d / 2, h, fade: 1 });
      },
      sub: () => {
        const obj = new THREE.Group();
        this.group.add(obj);
        const k = new Kit(obj);
        return { kit: k, obj };
      },
      boxes: (...kinds) => statics.filter((b) => kinds.includes(b.kind ?? '')),
    };
    this.build = fn(ctx);
    kit.flush();
    this.look = this.build.look;
    arena.movers?.forEach((m, i) => {
      const obj = this.build.mover?.(m, i);
      if (!obj) return;
      this.group.add(obj);
      this.movers.push({ m, obj, heading: 0, i });
    });
  }

  /** The fading cover pieces (each drawn over one box), for hiding the ones a rocket blew up (render/coverBreak.ts). */
  get coverObjects(): { obj: THREE.Object3D; x: number; z: number }[] { return this.occluders; }

  /** How hard the map is shaking the camera right now (0 to 1). */
  rumble(): number { return this.build.rumble?.() ?? 0; }

  update(dt: number, tick: number, players: FrameCtx['players'], beast?: BeastState, horde?: HordeState, movers?: MoverDef[], tornado?: { at: number }, arena?: Arena) {
    this.time += dt;
    // Vehicles: where the sim has them, turned smoothly through corners.
    for (const v of this.movers) { const now = movers?.[v.i]; if (now?.kind === v.m.kind) v.m = now; }
    for (const v of this.movers) {
      const at = moverAt(v.m, tick);
      const ahead = moverAt(v.m, tick + 14), behind = moverAt(v.m, tick - 14);
      // A one-way lane jumps back to its start: don't swing the model round when it does.
      const jump = Math.abs(ahead.x - behind.x) + Math.abs(ahead.z - behind.z) > 8;
      const dx = jump ? at.hx : ahead.x - behind.x, dz = jump ? at.hz : ahead.z - behind.z;
      v.heading = Math.atan2(-dz, dx);
      v.obj.position.set(at.x, 0, at.z);
      v.obj.rotation.y = v.heading;
    }
    // See-through cover: anything tall between the camera and a player fades out.
    const yaw = this.yaw(), pitch = this.pitch();
    const cx = Math.sin(yaw), cz = Math.cos(yaw); // toward the camera, along the ground
    const reach = 1 / Math.tan(Math.max(0.2, pitch)); // ground meters behind per meter of height
    for (const o of this.occluders) {
      let hide = false;
      for (const p of players) {
        if (!p.alive) continue;
        // Distance from the player toward the camera to the cover, and across.
        const rx = o.x - p.x, rz = o.z - p.z;
        const along = rx * cx + rz * cz, across = Math.abs(rx * cz - rz * cx);
        const ext = Math.abs(cx) * o.hw + Math.abs(cz) * o.hd; // half the cover's footprint along the view
        const extA = Math.abs(cz) * o.hw + Math.abs(cx) * o.hd;
        if (along > -ext - 0.2 && along < o.h * reach + ext && across < extA + 0.9) { hide = true; break; }
      }
      const want = hide ? 0.28 : 1;
      o.fade += (want - o.fade) * Math.min(1, dt * 10);
      const faded = o.fade < 0.99;
      for (const m of o.mats) {
        // The shader bakes in whether it's opaque, so flipping this needs a recompile (a cached one).
        const glass = m.userData.glass as number | undefined;
        const see = faded || glass !== undefined;
        if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; }
        m.opacity = o.fade * (glass ?? 1);
        m.depthWrite = glass === undefined || (m.userData.glassDepth as boolean);
      }
      for (const d of o.depth) d.visible = faded;
    }
    this.build.update?.({ time: this.time, dt, tick, players, beast, horde, movers, tornado, arena });
  }

  /** The cover's materials that turn see-through when a player is behind it (GameRenderer compiles that look ahead). */
  seeThroughMats(): THREE.Material[] { return this.occluders.flatMap((o) => o.mats).filter((m) => !m.transparent); }

  bump(x: number, z: number, kind: string) { this.build.onBump?.(x, z, kind); }
  beastEvent(e: Extract<SimEvent, { type: 'beast' }>) { this.build.onBeast?.(e); }
  zombieEvent(e: Extract<SimEvent, { type: 'zombie' }>) { this.build.onZombie?.(e); }
  lighting() { return this.build.lighting?.(); }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.userData?.sharedGeometry) m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) {
        if (x.userData?.shared) continue;
        for (const v of Object.values(x as unknown as Record<string, unknown>)) if (v instanceof THREE.Texture) v.dispose();
        x.dispose();
      }
    });
    this.group.removeFromParent();
  }
}
