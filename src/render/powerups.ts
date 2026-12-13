import * as THREE from 'three';
import { config } from '../config';
import { POWERUP_KINDS, powerupsOn, type GameState, type PowerupKind } from '../sim/types';
import { padSpots } from '../sim/powerups';
import { drawFloatRing, drawPad, FLOAT_PX, PAD_CANVAS_M, PAD_PX, type PadLook } from './padLooks';
import { buildLauncher, buildRpg } from './character';
import { settings } from '../settings';
import { CAMERA_YAW } from '../input/devices';
import { badgeCanvas, bubbleIconCanvas, nameCanvas, POWERUP_COLORS, sparkleCanvas } from './powerIcons';
import { uiFontReady } from './uiFont';

/**
 * Power-ups in the world: the bubbles on the floor, the practice section's floor marking,
 * the Phase streak, pickup bursts and the launcher dropped after its last grenade.
 * Render only, like the rest of render/: it reads state and events and never changes the sim.
 * Everything is built up front so no shader compiles mid-match.
 */

const POOL = 8;
const BOB_Y = 0.85;
const BADGE_Y = 1.05; // the badge floats a little higher than the old bubble so it clears heads less often
const BADGE_SIZE = 1.5; // meters across: bigger than the pickup radius so the picture reads from across the map

const SPARKLES = 3;
const SPARKLE_ORBIT = BADGE_SIZE / 2 + 0.12; // just outside the badge's rim
/**
 * One power-up on the floor. Two looks (F2 "Power-up look"): badge = a big sticker that bobs, wobbles,
 * hops and twinkles over a glow on the floor, with its name under it; bubble = the first look.
 */
interface BubbleView {
  group: THREE.Group; shell: THREE.Mesh; rim: THREE.Mesh; icon: THREE.Sprite; ring: THREE.Mesh;
  glow: THREE.Mesh; label: THREE.Sprite; sparkles: THREE.Sprite[];
  kind: PowerupKind | null; look: string; id: number; spawnedAt: number;
}
interface Fading { mesh: THREE.Mesh | THREE.Sprite; life: number; max: number; peak: number; grow: number; squash?: boolean; vel?: THREE.Vector3 }
/**
 * A tripwire, in its owner's player colour so it reads on any floor: a solid core inside a dark
 * outline (bright maps), a pulsing glow around it (dark maps), a dark stripe on the floor under it,
 * a spike at each end and a bright head while it is still growing.
 */
interface WireView { group: THREE.Group; glow: THREE.Mesh; outline: THREE.Mesh; core: THREE.Mesh; shadow: THREE.Mesh; spikeA: THREE.Group; spikeB: THREE.Group; head: THREE.Mesh; color: number; done: boolean; seen: number }
const WIRE_Y = 0.32; // shin height
const WHITE = new THREE.Color(0xffffff);
/**
 * A power-up pad (yusef 2026-12-05): a flat marking on the floor, never raised, so it can't read as
 * cover. A dark disc with a white rim and four ticks; while its countdown runs a white arc sweeps
 * round it and the disc lights up, then flashes as the power-up appears.
 */
interface PadView { group: THREE.Group; disc: THREE.Mesh; rim: THREE.Mesh; ticks: THREE.Mesh; arc: THREE.Mesh; arcBack: THREE.Mesh; fill: THREE.Mesh; was: boolean; plate: THREE.Mesh; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; drawn: string; float: THREE.Sprite; floatCanvas: HTMLCanvasElement; floatTex: THREE.CanvasTexture; floatDrawn: number; glow: THREE.Mesh; beam: THREE.Mesh }
const PAD_R = 1.05; // the pad's radius on the floor (a power-up's pickup reach is ~0.95 m)
const PAD_Y = 0.035;
const ARC_SEGS = 64;
const PAD_LIT = 0xffffff; // white, not red: red is a player colour (and the crosshair)
interface Dropped { group: THREE.Group; launcher: THREE.Group; rpg: THREE.Group; accent: THREE.MeshStandardMaterial; vel: THREE.Vector3; spin: THREE.Vector3; life: number; landed: boolean }

export class PowerupFx {
  private bubbles: BubbleView[] = [];
  private icons: Record<PowerupKind, THREE.Texture>; // the old bubble look
  private badges: Record<PowerupKind, THREE.Texture>;
  private labels: Record<PowerupKind, THREE.Texture>;
  private sparkleTex: THREE.Texture;
  private fades: Fading[] = [];
  private drops: Dropped[] = [];
  private section: THREE.Group | null = null;
  private sectionKey = '';
  private wires = new Map<number, WireView>();
  private wireGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateZ(-Math.PI / 2).translate(0.5, 0, 0); // unit length along +X, from 0
  private spikeGeo = new THREE.ConeGeometry(0.07, 0.45, 8).rotateX(Math.PI).translate(0, 0.2, 0);
  private capGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.07, 10);
  private stripeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0); // flat on the floor, unit length along +X
  private time = 0;
  private pads: PadView[] = [];

  constructor(private scene: THREE.Scene, private playerColors: number[] = []) {
    const tex = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
    const each = (f: (k: PowerupKind) => HTMLCanvasElement) => Object.fromEntries(POWERUP_KINDS.map((k) => [k, tex(f(k))])) as unknown as Record<PowerupKind, THREE.Texture>;
    this.icons = each(bubbleIconCanvas);
    this.badges = each(badgeCanvas);
    this.labels = each(nameCanvas);
    // Draw the floor names again once the tactical font has loaded.
    void uiFontReady.then(() => { for (const k of POWERUP_KINDS) { nameCanvas(k, this.labels[k].image as HTMLCanvasElement); this.labels[k].needsUpdate = true; } });
    this.sparkleTex = tex(sparkleCanvas());
    // A soft round glow for the floor under a badge.
    const gc = document.createElement('canvas');
    gc.width = gc.height = 64;
    const gx = gc.getContext('2d')!;
    const rg = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, 'rgba(255,255,255,0.9)'); rg.addColorStop(0.5, 'rgba(255,255,255,0.35)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    gx.fillStyle = rg; gx.fillRect(0, 0, 64, 64);
    const glowTex = tex(gc);
    const glowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const shellGeo = new THREE.SphereGeometry(1, 28, 18);
    const ringGeo = new THREE.RingGeometry(0.85, 1, 40);
    for (let i = 0; i < POOL; i++) {
      const group = new THREE.Group();
      // Glassy bubble: a faint tinted shell plus a brighter rim seen from behind.
      const shell = new THREE.Mesh(shellGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0.25, depthWrite: false }));
      const rim = new THREE.Mesh(shellGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      rim.scale.setScalar(1.06);
      const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.icons.phase, transparent: true, depthWrite: false }));
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      icon.renderOrder = 1; // drawn after the glass, so the icon stays crisp inside it
      const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffffff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.labels.phase, transparent: true, depthWrite: false, depthTest: false, toneMapped: false }));
      label.renderOrder = 3;
      const sparkles = Array.from({ length: SPARKLES }, () => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.sparkleTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        sp.renderOrder = 2;
        return sp;
      });
      group.add(shell, rim, icon, ...sparkles);
      group.visible = false;
      ring.visible = glow.visible = label.visible = false;
      scene.add(group, ring, glow, label);
      this.bubbles.push({ group, shell, rim, icon, ring, glow, label, sparkles, kind: null, look: '', id: -1, spawnedAt: 0 });
    }
    // The two power-up pads.
    const flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2);
    const discGeo = flat(new THREE.CircleGeometry(PAD_R, 48));
    const rimGeo = flat(new THREE.RingGeometry(PAD_R - 0.07, PAD_R, 64));
    const tickGeo = (() => {
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        parts.push(flat(new THREE.PlaneGeometry(0.26, 0.07)).rotateY(-a).translate(Math.cos(a) * (PAD_R - 0.27), 0, Math.sin(a) * (PAD_R - 0.27)));
      }
      return mergeFlat(parts);
    })();
    const arcGeo = flat(new THREE.RingGeometry(PAD_R + 0.06, PAD_R + 0.26, ARC_SEGS, 1, Math.PI / 2, -Math.PI * 2)); // from the top of the screen, clockwise
    const fillGeo = flat(new THREE.CircleGeometry(PAD_R - 0.1, 48));
    for (let i = 0; i < 2; i++) {
      const mat = (color: number, opacity: number, additive = false) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, ...(additive ? { blending: THREE.AdditiveBlending } : {}) });
      const disc = new THREE.Mesh(discGeo, mat(0x0b0b0d, 0.55));
      const rim = new THREE.Mesh(rimGeo, mat(0xffffff, 0.75));
      const ticks = new THREE.Mesh(tickGeo, mat(0xffffff, 0.6));
      const arcBack = new THREE.Mesh(arcGeo, mat(0x000000, 0.35));
      const arc = new THREE.Mesh(arcGeo.clone(), mat(PAD_LIT, 1)); // its own copy: the draw range grows with the countdown
      const fill = new THREE.Mesh(fillGeo, mat(PAD_LIT, 0, true));
      disc.position.y = PAD_Y; fill.position.y = PAD_Y + 0.003; rim.position.y = ticks.position.y = arcBack.position.y = PAD_Y + 0.006; arc.position.y = PAD_Y + 0.009;
      [disc, fill, rim, ticks, arcBack, arc].forEach((m, k) => { m.renderOrder = -2 + k * 0.01; });
      // The other looks (F2 'Power-up pad look', padLooks.ts) are drawn on a canvas lying on the floor.
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = PAD_PX;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const plate = new THREE.Mesh(flat(new THREE.PlaneGeometry(PAD_CANVAS_M, PAD_CANVAS_M)).rotateY(Math.PI / 4), // canvas up = away from the camera
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
      plate.position.y = PAD_Y + 0.004;
      plate.renderOrder = -2;
      // The 'clock' look's progress ring floats where the power-up will appear, facing the camera.
      const floatCanvas = document.createElement('canvas');
      floatCanvas.width = floatCanvas.height = FLOAT_PX;
      const floatTex = new THREE.CanvasTexture(floatCanvas);
      floatTex.colorSpace = THREE.SRGBColorSpace;
      const float = new THREE.Sprite(new THREE.SpriteMaterial({ map: floatTex, transparent: true, opacity: 0.72, depthWrite: false, toneMapped: false })); // a little see-through, like a ghost
      float.position.y = BADGE_Y;
      float.scale.setScalar(BADGE_SIZE);
      float.visible = false;
      // Optional glow (yusef 2026-12-06 "a shader of sorts to the bottom and top", F2 'Pad glow'): a soft
      // white pool on the floor and a faint light column up to the meter, with bands drifting up. Two
      // cheap additive meshes on shared textures; white, never red (red reads as danger).
      const glow = new THREE.Mesh(flat(new THREE.PlaneGeometry(PAD_R * 2.6, PAD_R * 2.6)), new THREE.MeshBasicMaterial({ map: padGlowTex(), transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
      glow.position.y = PAD_Y + 0.006;
      glow.renderOrder = -1.5;
      const beamTex = padBeamTex().clone();
      beamTex.wrapT = THREE.RepeatWrapping; beamTex.needsUpdate = true;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.62, BADGE_Y + 0.4, 24, 1, true).translate(0, (BADGE_Y + 0.4) / 2, 0),
        new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      const group = new THREE.Group();
      group.add(disc, fill, rim, ticks, arcBack, arc, plate, glow, beam, float);
      group.visible = false;
      scene.add(group);
      this.pads.push({ group, disc, rim, ticks, arc, arcBack, fill, was: false, plate, canvas, tex, drawn: '', float, floatCanvas, floatTex, floatDrawn: -1, glow, beam });
    }
    // One dropped launcher (grenades) or empty rocket tube per player, reused.
    for (let i = 0; i < 6; i++) {
      const accent = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.3, emissive: 0xffffff, emissiveIntensity: 0.4 });
      const mats = {
        joint: new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.6, metalness: 0.4 }),
        metal: new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.45, metalness: 0.7 }),
        body: new THREE.MeshStandardMaterial({ color: 0x4a5236, roughness: 0.7, metalness: 0.15 }),
        accent,
      };
      const launcher = buildLauncher(mats);
      const tube = buildRpg(mats);
      tube.warhead.visible = false; // spent
      const group = new THREE.Group();
      group.add(launcher, tube.group);
      group.scale.set(1.15, 1.5, 1.5); // the held one is scaled like the rifle
      group.visible = false;
      scene.add(group);
      this.drops.push({ group, launcher, rpg: tube.group, accent, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0, landed: true });
    }
  }

  /** Show everything once so its shaders compile before the match (see GameRenderer.prewarm). */
  setWarm(on: boolean) {
    for (const p of this.pads) p.group.visible = on;
    for (const b of this.bubbles) { b.group.visible = b.ring.visible = b.glow.visible = b.label.visible = on; }
    for (const d of this.drops) d.group.visible = on;
    if (!on) for (const b of this.bubbles) b.id = -1;
  }

  /** A burst when someone takes a bubble. */
  pickup(kind: PowerupKind, x: number, z: number) {
    const c = POWERUP_COLORS[kind];
    this.flatRing(x, z, c, 0.4, 0.45, 0.9, 4);
    if (settings.powerupLook === 'bubble') {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(config.pickupRadius, 20, 14), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      orb.position.set(x, BOB_Y, z);
      this.scene.add(orb);
      this.fades.push({ mesh: orb, life: 0.25, max: 0.25, peak: 0.8, grow: 3 });
      return;
    }
    // Badge look: the badge swells and fades like a popped balloon, a white flash, a second ring,
    // and a spray of sparkles in its color that arc up and fall.
    const ghost = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.badges[kind], transparent: true, depthWrite: false, toneMapped: false }));
    ghost.position.set(x, BADGE_Y, z);
    ghost.scale.setScalar(BADGE_SIZE);
    ghost.renderOrder = 4;
    this.scene.add(ghost);
    this.fades.push({ mesh: ghost, life: 0.22, max: 0.22, peak: 1, grow: 4 });
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.sparkleTex, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    flash.position.set(x, BADGE_Y, z);
    flash.scale.setScalar(2.4);
    this.scene.add(flash);
    this.fades.push({ mesh: flash, life: 0.16, max: 0.16, peak: 1, grow: 3 });
    this.flatRing(x, z, 0xffffff, 0.3, 0.3, 0.9, 7);
    for (let i = 0; i < 14; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.sparkleTex, color: i % 3 ? c : 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.position.set(x, BADGE_Y, z);
      sp.scale.setScalar(0.25 + Math.random() * 0.3);
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.4, v = 3 + Math.random() * 3.5;
      this.scene.add(sp);
      const life = 0.45 + Math.random() * 0.3;
      this.fades.push({ mesh: sp, life, max: life, peak: 1, grow: -1.2, vel: new THREE.Vector3(Math.cos(a) * v, 3 + Math.random() * 4, Math.sin(a) * v) });
    }
  }

  /**
   * Phase blink. It should read as a hard cut, not a slide: a white pop where you vanish, a
   * tapered streak (thin where you left, thick where you arrive) that thins out in a tenth of
   * a second, speed lines either side, and a shockwave plus a spray of dust where you land and skid.
   * The afterimages are on the character.
   */
  phase(fromX: number, fromZ: number, toX: number, toZ: number, color: number) {
    const len = Math.hypot(toX - fromX, toZ - fromZ);
    const dx = len > 1e-3 ? (toX - fromX) / len : 1, dz = len > 1e-3 ? (toZ - fromZ) / len : 0;
    const yaw = -Math.atan2(dz, dx);
    const mat = (c: number, o: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
    if (len > 0.05) {
      // Tapered streak along X: radius `r0` at the start, `r1` at the end.
      const streak = (c: number, r0: number, r1: number, y: number, side: number, life: number, peak: number) => {
        const geo = new THREE.CylinderGeometry(r1, r0, len, 10, 1, true).rotateZ(-Math.PI / 2);
        const m = new THREE.Mesh(geo, mat(c, peak));
        m.position.set((fromX + toX) / 2 - dz * side, y, (fromZ + toZ) / 2 + dx * side);
        m.rotation.y = yaw;
        this.scene.add(m);
        this.fades.push({ mesh: m, life, max: life, peak, grow: 0, squash: true });
      };
      streak(color, 0.04, 0.42, 0.95, 0, 0.2, 0.5); // body-wide glow
      streak(0xffffff, 0.015, 0.12, 1.0, 0, 0.14, 1); // white-hot core
      for (const [y, side] of [[1.55, 0.28], [0.45, -0.3], [1.25, -0.42], [0.7, 0.4]]) streak(color, 0.006, 0.03, y, side, 0.16, 0.9); // speed lines
    }
    // Where you vanish: a quick white pop and a ring that sucks in.
    const pop = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), mat(0xffffff, 0.85));
    pop.position.set(fromX, 0.95, fromZ);
    pop.scale.set(0.6, 1.6, 0.6);
    this.scene.add(pop);
    this.fades.push({ mesh: pop, life: 0.1, max: 0.1, peak: 0.85, grow: 5 });
    this.flatRing(fromX, fromZ, color, 1.1, 0.18, 0.6, -4);
    // Where you land: shockwave, a white ring, and a flash.
    this.flatRing(toX, toZ, color, 0.35, 0.32, 1, 7);
    this.flatRing(toX, toZ, 0xffffff, 0.25, 0.18, 1, 10);
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.7, 16, 12), mat(color, 0.6));
    flash.position.set(toX, 0.95, toZ);
    this.scene.add(flash);
    this.fades.push({ mesh: flash, life: 0.12, max: 0.12, peak: 0.6, grow: 3 });
    // Dust kicked forward and up by the skid.
    for (let i = 0; i < 10; i++) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), mat(i < 4 ? 0xffffff : color, 0.9));
      d.position.set(toX + (Math.random() - 0.5) * 0.4, 0.08, toZ + (Math.random() - 0.5) * 0.4);
      const sp = 3 + Math.random() * 4, a = Math.atan2(dz, dx) + (Math.random() - 0.5) * 1.6;
      this.scene.add(d);
      this.fades.push({ mesh: d, life: 0.35, max: 0.35, peak: 0.9, grow: 0, vel: new THREE.Vector3(Math.cos(a) * sp, 1 + Math.random() * 2.5, Math.sin(a) * sp) });
    }
  }

  /** The launcher leaves the player's hands after its last grenade: it flips away and lands on the floor. */
  dropGun(player: number, x: number, z: number, aim: number, color: number, rpg = false) {
    const d = this.drops[player];
    if (!d) return;
    d.launcher.visible = !rpg; d.rpg.visible = rpg;
    d.accent.color.setHex(color); d.accent.emissive.setHex(color);
    d.group.visible = true;
    d.group.position.set(x + Math.cos(aim) * 0.4, 1.35, z + Math.sin(aim) * 0.4);
    d.group.rotation.set(0, -aim, 0);
    // Tossed to the left of the aim, a little up, spinning.
    const sx = Math.sin(aim), sz = -Math.cos(aim);
    d.vel.set(sx * 2.2 + Math.cos(aim) * 0.6, 2.6, sz * 2.2 + Math.sin(aim) * 0.6);
    d.spin.set(7, 4, 0);
    d.life = 3.5;
    d.landed = false;
  }

  /** A Ricochet shot glancing off a wall: a quick green ring standing on the wall. */
  bounce(x: number, z: number) {
    const c = POWERUP_COLORS.ricochet;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 8), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.set(x, 1.45, z);
    this.scene.add(m);
    this.fades.push({ mesh: m, life: 0.16, max: 0.16, peak: 0.9, grow: 9 });
  }

  /** A Tripwire shot lands: the spike punches in with a flash (the wire then zips out of it, see update). */
  /** A Shield bubble broke: a fast ring out along the floor. */
  shieldBreak(x: number, z: number) {
    this.flatRing(x, z, POWERUP_COLORS.shield, 0.9, 0.35, 1, 6);
    this.flatRing(x, z, 0xffffff, 0.7, 0.22, 0.9, 9);
  }

  wireShot(x: number, z: number) {
    const c = POWERUP_COLORS.tripwire;
    this.flatRing(x, z, c, 0.25, 0.3, 1, 7);
    this.flatRing(x, z, 0xffffff, 0.15, 0.16, 1, 9);
  }

  /** Someone walked into a wire: it snaps at (x, z) and both halves whip back and fade. */
  snap(id: number, x: number, z: number) {
    const v = this.wires.get(id);
    this.flatRing(x, z, v?.color ?? POWERUP_COLORS.tripwire, 0.3, 0.3, 1, 8);
    if (!v) return;
    this.wires.delete(id);
    this.scene.remove(v.group);
    const a = v.spikeA.position, b = v.spikeB.position;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const along = ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / len;
    const yaw = -Math.atan2(b.z - a.z, b.x - a.x);
    // Each half recoils toward its spike: a piece that shrinks and fades.
    for (const [from, l] of [[a, along], [b, len - along]] as const) {
      if (l < 0.05) continue;
      const m = new THREE.Mesh(this.wireGeo.clone(), new THREE.MeshBasicMaterial({ color: v.color, transparent: true, opacity: 1, depthWrite: false }));
      m.position.set(from.x, WIRE_Y, from.z);
      m.rotation.y = from === a ? yaw : yaw + Math.PI;
      m.scale.set(l, 0.025, 0.025);
      this.scene.add(m);
      this.fades.push({ mesh: m, life: 0.3, max: 0.3, peak: 1, grow: -6 });
    }
    // Spikes fade out where they stand.
    for (const s of [v.spikeA, v.spikeB]) {
      const m = new THREE.Mesh(this.spikeGeo.clone(), new THREE.MeshBasicMaterial({ color: v.color, transparent: true, opacity: 0.9, depthWrite: false }));
      m.position.copy(s.position);
      this.scene.add(m);
      this.fades.push({ mesh: m, life: 0.4, max: 0.4, peak: 0.9, grow: 0 });
    }
    this.disposeWire(v);
  }

  private wireColor(owner: number) { return this.playerColors[owner] ?? POWERUP_COLORS.tripwire; }

  private newWire(owner: number): WireView {
    const c = this.wireColor(owner);
    const group = new THREE.Group();
    const glow = new THREE.Mesh(this.wireGeo, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    // Dark sleeve: what makes the wire stand out on white and sunlit floors, where additive glow vanishes.
    const outline = new THREE.Mesh(this.wireGeo, new THREE.MeshBasicMaterial({ color: 0x07070a, transparent: true, opacity: 0.9, depthWrite: false }));
    const core = new THREE.Mesh(this.wireGeo, new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
    // A soft dark stripe on the floor right under the wire ties it to the ground in the iso view.
    const shadow = new THREE.Mesh(this.stripeGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    outline.renderOrder = 1; core.renderOrder = 2; glow.renderOrder = 3;
    const spike = () => {
      const s = new THREE.Group();
      s.add(new THREE.Mesh(this.spikeGeo, new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.4, metalness: 0.8 })));
      const rim = new THREE.Mesh(this.capGeo, new THREE.MeshBasicMaterial({ color: 0x07070a }));
      rim.position.y = WIRE_Y;
      rim.scale.set(1.45, 1.6, 1.45);
      const cap = new THREE.Mesh(this.capGeo, new THREE.MeshBasicMaterial({ color: c }));
      cap.position.y = WIRE_Y;
      s.add(rim, cap);
      return s;
    };
    const spikeA = spike(), spikeB = spike();
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ color: c }));
    group.add(shadow, glow, outline, core, spikeA, spikeB, head);
    this.scene.add(group);
    return { group, glow, outline, core, shadow, spikeA, spikeB, head, color: c, done: false, seen: 0 };
  }

  private disposeWire(v: WireView) {
    this.scene.remove(v.group);
    v.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.material) (m.material as THREE.Material).dispose();
    });
    (v.head.geometry as THREE.BufferGeometry).dispose();
  }

  /** Tripwires: one view per wire in the sim. Grows with `grown`; blinks in its last two seconds. */
  private updateWires(state: GameState) {
    const live = new Set<number>();
    for (const w of state.wires) {
      live.add(w.id);
      let v = this.wires.get(w.id);
      if (!v) { v = this.newWire(w.owner); this.wires.set(w.id, v); }
      const ux = (w.bx - w.ax) / w.len, uz = (w.bz - w.az) / w.len;
      const yaw = -Math.atan2(uz, ux);
      const g = Math.max(0.01, w.grown);
      // A slow pulse (glow swells, core brightens) so a finished wire reads as live, on any floor.
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 6 + w.id);
      for (const [m, r] of [[v.glow, 0.1 + 0.04 * pulse], [v.outline, 0.058], [v.core, 0.034]] as const) {
        m.position.set(w.ax, WIRE_Y, w.az);
        m.rotation.y = yaw;
        m.scale.set(g, r, r);
      }
      v.shadow.position.set(w.ax, 0.02, w.az);
      v.shadow.rotation.y = yaw;
      v.shadow.scale.set(g, 1, 0.22);
      (v.glow.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.3 * pulse;
      (v.core.material as THREE.MeshBasicMaterial).color.setHex(v.color).lerp(WHITE, 0.15 + 0.3 * pulse);
      v.spikeA.position.set(w.ax, 0, w.az);
      v.spikeB.position.set(w.bx, 0, w.bz);
      const growing = w.grown < w.len;
      v.head.visible = growing;
      v.head.position.set(w.ax + ux * w.grown, WIRE_Y, w.az + uz * w.grown);
      v.spikeB.visible = !growing;
      if (!growing && !v.done) {
        // The wire reaches the far wall: the second spike clamps on with a flash.
        v.done = true;
        this.flatRing(w.bx, w.bz, v.color, 0.25, 0.25, 1, 7);
      }
      const ending = w.life > 0 && w.life < 2 * config.tickRate;
      v.group.visible = !ending || Math.floor(this.time * 8) % 2 === 0;
    }
    for (const [id, v] of this.wires) {
      if (live.has(id)) continue;
      // Gone without being tripped (it timed out, or a newer one took it down).
      this.wires.delete(id);
      this.disposeWire(v);
    }
  }

  /** Clear one-off effects (a new round). */
  clear() {
    for (const v of this.wires.values()) this.disposeWire(v);
    this.wires.clear();
    for (const f of this.fades) this.disposeFade(f);
    this.fades = [];
    for (const d of this.drops) d.group.visible = false;
  }

  private flatRing(x: number, z: number, color: number, size: number, life: number, peak: number, grow: number) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: peak, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.05, z);
    m.scale.setScalar(size);
    this.scene.add(m);
    this.fades.push({ mesh: m, life, max: life, peak, grow });
  }

  private disposeFade(f: Fading) {
    this.scene.remove(f.mesh);
    if (!(f.mesh instanceof THREE.Sprite)) f.mesh.geometry.dispose(); // sprites share one geometry
    (f.mesh.material as THREE.Material).dispose();
  }

  /**
   * The power-up pads, and the countdown ring on the one about to spawn. Returns that pad's
   * spot while its countdown runs (the camera keeps it in the shot).
   */
  private updatePads(state: GameState): { x: number; z: number } | null {
    const pads = !state.sandbox && state.phase !== 'vote' && config.powerups >= 0.5 && powerupsOn(state.rules) ? padSpots(state.arena, config) : undefined;
    let next: { x: number; z: number } | null = null;
    const playing = state.phase === 'playing';
    this.pads.forEach((v, i) => {
      const at = pads?.[i];
      v.group.visible = !!at;
      if (!at) return;
      v.group.position.set(at.x, 0, at.z);
      const warn = Math.max(1, Math.round(config.padWarnTime * config.tickRate));
      // The next pad is known for its whole wait (state.padNext, state.padWait); the countdown looks
      // only show its last padWarnTime, the grey circle (default) fills over all of it.
      // With own timers (Config.padTimers 1) every empty pad runs its own meter (state.padClocks).
      const own = config.padTimers >= 0.5 && state.padClocks?.length === pads!.length;
      const clock = own ? state.padClocks![i] : state.pickupClock;
      const nextUp = (own ? clock > 0 : state.padNext === i) && playing;
      const counting = nextUp && clock <= warn;
      const wait = Math.max(1, (own ? state.padWaits?.[i] : state.padWait) || warn);
      const whole = nextUp ? Math.min(1, Math.max(0, 1 - clock / wait)) : 0;
      const held = state.pickups.some((k) => (k.x - at.x) ** 2 + (k.z - at.z) ** 2 < 0.36);
      const t = counting ? Math.min(1, Math.max(0, 1 - clock / warn)) : 0;
      // The arc fills clockwise over the countdown; each second the pad gives a beat.
      const n = Math.round(t * ARC_SEGS);
      v.arc.visible = v.arcBack.visible = counting;
      v.arc.geometry.setDrawRange(0, n * 6); // RingGeometry: 6 indices a segment, in order round the ring
      const sec = (clock / config.tickRate) % 1;
      const beat = counting ? Math.max(0, 1 - (1 - sec) * 4) : 0; // a pulse as each second turns over
      (v.fill.material as THREE.MeshBasicMaterial).opacity = counting ? 0.06 + 0.22 * t * t + beat * 0.18 : 0;
      (v.rim.material as THREE.MeshBasicMaterial).color.setHex(counting ? PAD_LIT : 0xffffff);
      (v.rim.material as THREE.MeshBasicMaterial).opacity = counting ? 0.95 : held ? 0.85 : 0.55 + 0.1 * Math.sin(this.time * 2 + i);
      (v.ticks.material as THREE.MeshBasicMaterial).opacity = counting ? 0.9 : 0.5;
      const look = (settings.padStyle ?? 'clock') as PadLook;
      const scope = look === 'scope';
      v.disc.visible = v.rim.visible = v.ticks.visible = scope;
      v.fill.visible = scope;
      if (!scope) v.arc.visible = v.arcBack.visible = false;
      v.plate.visible = !scope;
      if (!scope) {
        const secsLeft = Math.ceil(clock / config.tickRate);
        const key = look === 'clock' ? `${look}|${nextUp ? Math.round(whole * 240) : -1}|${+held}` : `${look}|${counting ? Math.round(t * 120) : -1}|${Math.round(beat * 10)}|${+held}|${counting ? 0 : Math.round(this.time * 8)}`;
        if (key !== v.drawn) {
          v.drawn = key;
          drawPad(v.canvas.getContext('2d')!, look, { counting, t, secsLeft, beat, held, time: this.time + i, next: nextUp, whole });
          v.tex.needsUpdate = true;
        }
      }
      const floatOn = (look === 'clock' || look === 'hexagon') && nextUp && !held;
      v.float.visible = floatOn;
      if (floatOn) {
        const k = Math.round(whole * 360) + (look === 'hexagon' ? 1000 : 0);
        if (k !== v.floatDrawn) {
          v.floatDrawn = k;
          drawFloatRing(v.floatCanvas.getContext('2d')!, whole, look === 'hexagon');
          v.floatTex.needsUpdate = true;
        }
        // A see-through ghost drifting slowly up and down (yusef 2026-12-06).
        v.float.position.y = BADGE_Y + Math.sin(this.time * 1.6 + i) * 0.11;
      }
      const glowAmt = { off: 0, soft: 1, strong: 1.8 }[settings.padGlow ?? 'soft'] ?? 1;
      const glowOn = floatOn && glowAmt > 0;
      v.glow.visible = v.beam.visible = glowOn;
      if (glowOn) {
        const breathe = 0.85 + 0.15 * Math.sin(this.time * 1.6 + i);
        (v.glow.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (0.18 + 0.22 * whole) * glowAmt * breathe);
        (v.beam.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (0.1 + 0.14 * whole) * glowAmt * breathe);
        ((v.beam.material as THREE.MeshBasicMaterial).map as THREE.Texture).offset.y = -this.time * 0.35;
      }
      v.group.scale.setScalar(scope ? 1 + beat * 0.04 : 1);
      if (v.was && !nextUp && held && look !== 'clock') this.flatRing(at.x, at.z, PAD_LIT, PAD_R * 1.2, 0.45, 0.9, 3); // it appeared
      v.was = nextUp;
      if (counting) next = at;
    });
    return next;
  }

  /** The pad whose countdown is running (set each update), for the camera. */
  padFocus: { x: number; z: number } | null = null;

  update(state: GameState, dt: number) {
    this.time += dt;
    this.padFocus = this.updatePads(state);
    this.updateSection(state);
    this.updateWires(state);
    // Bubbles: one pooled view per pickup on the floor.
    const live = state.pickups.filter((k) => k.cooldown === 0).slice(0, POOL);
    const used = new Set<BubbleView>();
    for (const k of live) {
      const b = this.bubbles.find((v) => v.id === k.id && !used.has(v)) ?? this.bubbles.find((v) => !used.has(v) && !live.some((q) => q.id === v.id))!;
      used.add(b);
      if (b.id !== k.id) { b.id = k.id; b.spawnedAt = this.time; }
      const look = settings.powerupLook;
      if (b.kind !== k.kind || b.look !== look) {
        b.kind = k.kind;
        b.look = look;
        const c = POWERUP_COLORS[k.kind];
        const badge = look === 'badge';
        (b.shell.material as THREE.MeshStandardMaterial).color.setHex(c);
        (b.shell.material as THREE.MeshStandardMaterial).emissive.setHex(c);
        (b.shell.material as THREE.MeshStandardMaterial).opacity = badge ? 0.07 : 0.18;
        (b.rim.material as THREE.MeshBasicMaterial).color.setHex(c);
        (b.rim.material as THREE.MeshBasicMaterial).opacity = badge ? 0.22 : 0.35;
        (b.ring.material as THREE.MeshBasicMaterial).color.setHex(c);
        (b.glow.material as THREE.MeshBasicMaterial).color.setHex(c);
        const im = b.icon.material as THREE.SpriteMaterial;
        im.map = badge ? this.badges[k.kind] : this.icons[k.kind];
        im.toneMapped = !badge; // stickers keep their true colors
        im.needsUpdate = true;
        (b.label.material as THREE.SpriteMaterial).map = this.labels[k.kind];
        for (const sp of b.sparkles) (sp.material as THREE.SpriteMaterial).color.setHex(c).lerp(new THREE.Color(0xffffff), 0.5);
      }
      const r = config.pickupRadius;
      const age = this.time - b.spawnedAt;
      const phase = k.id * 1.7;
      // About to pop on its own: blink.
      const ending = k.life > 0 && k.life < 3 * config.tickRate;
      const blinkOn = !ending || Math.floor(this.time * 8) % 2 === 0;
      if (look === 'bubble') {
        const pop = Math.min(1, age / 0.25); // grows in when it appears
        const ease = 1 - (1 - pop) * (1 - pop);
        b.group.position.set(k.x, BOB_Y + Math.sin(this.time * 2.4 + phase) * 0.08, k.z);
        b.group.scale.setScalar(ease * (1 + Math.sin(this.time * 4 + phase) * 0.03));
        b.shell.scale.setScalar(r);
        b.rim.scale.setScalar(r * 1.06);
        b.icon.scale.setScalar(r * 1.35);
        b.icon.position.set(0, 0, 0);
        (b.icon.material as THREE.SpriteMaterial).rotation = 0;
        for (const sp of b.sparkles) sp.visible = false;
        b.group.visible = blinkOn;
        b.glow.visible = b.label.visible = false;
        b.ring.visible = true;
        b.ring.position.set(k.x, 0.03, k.z);
        b.ring.scale.setScalar(r * (1.05 + 0.08 * Math.sin(this.time * 3 + phase)));
        continue;
      }
      // Badge look. Pops in with an elastic overshoot.
      const pop = Math.min(1, age / 0.45);
      const ease = pop >= 1 ? 1 : 1 - Math.exp(-6 * pop) * Math.cos(pop * 11);
      // Every 2.6 s it does a little hop: up, then a squash as it lands.
      const hopT = ((this.time + phase) % 2.6) / 0.42;
      const hop = hopT < 1 ? Math.sin(hopT * Math.PI) * 0.22 : 0;
      const land = hopT >= 1 && hopT < 1.5 ? Math.sin((hopT - 1) * 2 * Math.PI) * 0.16 : 0; // squash after landing
      const stretch = hopT < 1 ? Math.sin(hopT * Math.PI) * 0.08 : 0;
      const breathe = Math.sin(this.time * 3.2 + phase) * 0.03;
      const y = BADGE_Y + Math.sin(this.time * 2.2 + phase) * 0.07 + hop;
      b.group.position.set(k.x, y, k.z);
      b.group.scale.setScalar(Math.max(0.001, ease));
      b.group.visible = blinkOn;
      b.shell.scale.setScalar(r * 1.05);
      b.rim.scale.setScalar(r * 1.1);
      b.icon.position.set(0, 0, 0);
      b.icon.scale.set(BADGE_SIZE * (1 + breathe + land - stretch * 0.5), BADGE_SIZE * (1 + breathe - land + stretch), 1);
      (b.icon.material as THREE.SpriteMaterial).rotation = Math.sin(this.time * 1.9 + phase) * 0.13;
      // Sparkles circle it and twinkle in turn.
      b.sparkles.forEach((sp, i) => {
        const a = this.time * 1.3 + phase + (i / SPARKLES) * Math.PI * 2;
        const tw = Math.max(0, Math.sin(this.time * 4.5 + i * 2.1 + phase));
        sp.visible = true;
        // Round the rim, outside the badge (1.5 m across), so a twinkle never lands on the icon (yusef 2026-12-13).
        // The circle faces the camera like the badge: across = screen right, up = world up (which the
        // 35 deg camera shortens to ~0.82, so it's stretched back).
        const rx = Math.cos(a) * SPARKLE_ORBIT, ry = (Math.sin(a) * SPARKLE_ORBIT) / 0.82;
        sp.position.set(Math.cos(CAMERA_YAW) * rx, ry, -Math.sin(CAMERA_YAW) * rx);
        sp.scale.setScalar(0.08 + tw * tw * 0.3);
      });
      // Floor: a pulsing ring and a soft glow that shrinks while the badge is up in a hop.
      b.ring.visible = true;
      b.ring.position.set(k.x, 0.03, k.z);
      b.ring.scale.setScalar(ease * r * (1.15 + 0.1 * Math.sin(this.time * 3 + phase)));
      b.glow.visible = blinkOn;
      b.glow.position.set(k.x, 0.025, k.z);
      b.glow.scale.setScalar(ease * (2.1 - hop * 1.5));
      // Its name on the floor just in front of it (toward the camera, so under it on screen).
      b.label.visible = blinkOn && settings.powerupNames === 'on';
      // Toward the camera whichever way it's turned (Practice can turn it; 8-Ball faces square).
      b.label.position.set(k.x + Math.sin(CAMERA_YAW) * 0.88, 0.12, k.z + Math.cos(CAMERA_YAW) * 0.88);
      b.label.scale.set(1.5 * ease, 0.375 * ease, 1);
    }
    for (const b of this.bubbles) if (!used.has(b)) { b.group.visible = b.ring.visible = b.glow.visible = b.label.visible = false; b.id = -1; }

    // Fading one-offs.
    this.fades = this.fades.filter((f) => {
      f.life -= dt;
      const t = Math.max(0, f.life / f.max);
      (f.mesh.material as THREE.MeshBasicMaterial | THREE.SpriteMaterial).opacity = f.peak * t;
      if (f.grow) f.mesh.scale.multiplyScalar(Math.max(0.01, 1 + f.grow * dt));
      if (f.squash) { f.mesh.scale.y = f.mesh.scale.z = 0.25 + 0.75 * t; } // the streak thins out as it fades
      if (f.vel) { f.vel.y -= 12 * dt; f.vel.multiplyScalar(Math.max(0, 1 - 4 * dt)); f.mesh.position.addScaledVector(f.vel, dt); }
      if (f.life > 0) return true;
      this.disposeFade(f);
      return false;
    });

    // Dropped launchers: fall, bounce once, lie on the floor, then sink away.
    for (const d of this.drops) {
      if (!d.group.visible || d.life <= 0) { if (d.life <= 0) d.group.visible = false; continue; }
      d.life -= dt;
      const g = d.group;
      if (!d.landed) {
        d.vel.y -= 14 * dt;
        g.position.addScaledVector(d.vel, dt);
        g.rotation.x += d.spin.x * dt;
        g.rotation.y += d.spin.y * dt;
        if (g.position.y <= 0.08) {
          g.position.y = 0.08;
          if (d.vel.y < -3) { d.vel.y *= -0.3; d.vel.x *= 0.5; d.vel.z *= 0.5; d.spin.multiplyScalar(0.4); }
          else { d.landed = true; g.rotation.x = Math.PI / 2; } // settles on its side
        }
      } else if (d.life < 0.6) {
        g.position.y = 0.08 - (0.6 - d.life) * 0.3; // sinks into the floor
      }
      if (d.life <= 0) g.visible = false;
    }
  }

  /** Practice: a marked-out "POWER-UPS" area on the floor around the pads. */
  private updateSection(state: GameState) {
    const pads = state.sandbox ? state.pickups.filter((k) => k.pad) : [];
    if (!pads.length) { if (this.section) this.section.visible = false; return; }
    const key = pads.map((k) => `${k.x},${k.z}`).join(';');
    if (this.section && key !== this.sectionKey) {
      // The pads moved (another map): build the strip again where they are now.
      this.scene.remove(this.section);
      this.section.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); const mat = m.material as THREE.MeshBasicMaterial | undefined; mat?.map?.dispose(); mat?.dispose(); });
      this.section = null;
    }
    if (!this.section) {
      this.sectionKey = key;
      // A strip along the row of pads (the row runs left to right on screen), with a label above it.
      const a = pads[0], z = pads[pads.length - 1];
      const len = Math.hypot(z.x - a.x, z.z - a.z);
      const w = len + 2.8, d = 2.9;
      const g = new THREE.Group();
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.05, depthWrite: false }));
      floor.rotation.x = -Math.PI / 2;
      g.add(floor);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, d)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }));
      edge.rotation.x = -Math.PI / 2;
      g.add(edge);
      // Label painted on the floor along the section's top edge.
      const c = document.createElement('canvas');
      c.width = 512; c.height = 64;
      const x = c.getContext('2d')!;
      x.fillStyle = 'rgba(255,255,255,0.75)';
      x.font = '700 40px system-ui, sans-serif';
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText('P O W E R - U P S', 256, 34);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const label = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 0.6), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      label.rotation.x = -Math.PI / 2;
      label.position.set(0, 0.001, -d / 2 - 0.45); // just outside the strip, on the side away from the camera
      g.add(label);
      g.position.set((a.x + z.x) / 2, 0.015, (a.z + z.z) / 2);
      g.rotation.y = -Math.atan2(z.z - a.z, z.x - a.x);
      this.scene.add(g);
      this.section = g;
    }
    this.section.visible = true;
  }
}

/** Join flat pieces into one geometry (position + uv + normal, all non-indexed). */
function mergeFlat(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const ni = parts.map((g) => g.toNonIndexed());
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const size = ni[0].getAttribute(name).itemSize;
    const arr = new Float32Array(ni.reduce((n, g) => n + g.getAttribute(name).array.length, 0));
    let o = 0;
    for (const g of ni) { arr.set(g.getAttribute(name).array as Float32Array, o); o += g.getAttribute(name).array.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

let glowTex: THREE.Texture | null = null;
/** A soft white pool of light for the pad glow. */
function padGlowTex(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(0.45, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}
let beamTexBase: THREE.Texture | null = null;
/** The light column: bright at the floor, gone at the top, with soft bands that drift up. */
function padBeamTex(): THREE.Texture {
  if (beamTexBase) return beamTexBase;
  const c = document.createElement('canvas'); c.width = 4; c.height = 128;
  const g = c.getContext('2d')!;
  for (let y = 0; y < 128; y++) {
    const up = 1 - y / 127; // canvas top = column top
    const fade = Math.pow(1 - up, 1.6); // strongest at the floor
    const band = 0.65 + 0.35 * Math.sin((y / 128) * Math.PI * 2 * 4);
    g.fillStyle = `rgba(255,255,255,${(fade * band).toFixed(3)})`;
    g.fillRect(0, y, 4, 1);
  }
  beamTexBase = new THREE.CanvasTexture(c);
  return beamTexBase;
}
