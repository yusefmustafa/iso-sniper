import * as THREE from 'three';
import { config } from '../config';
import { POWERUP_KINDS, type GameState, type PowerupKind } from '../sim/types';
import { buildShotgun } from './character';
import { iconCanvas, POWERUP_COLORS } from './powerIcons';

/**
 * Power-ups in the world: the bubbles on the floor, the practice section's floor marking,
 * the Phase streak, pickup bursts and the shotgun dropped after its last shell.
 * Render only, like the rest of render/: it reads state and events and never changes the sim.
 * Everything is built up front so no shader compiles mid-match.
 */

const POOL = 8;
const BOB_Y = 0.85;

interface BubbleView { group: THREE.Group; shell: THREE.Mesh; rim: THREE.Mesh; icon: THREE.Sprite; ring: THREE.Mesh; kind: PowerupKind | null; id: number; spawnedAt: number }
interface Fading { mesh: THREE.Mesh; life: number; max: number; peak: number; grow: number; squash?: boolean; vel?: THREE.Vector3 }
/** A tripwire: a glowing line, a spike at each end and a bright head while it is still growing. */
interface WireView { group: THREE.Group; glow: THREE.Mesh; core: THREE.Mesh; spikeA: THREE.Group; spikeB: THREE.Group; head: THREE.Mesh; done: boolean; seen: number }
const WIRE_Y = 0.32; // shin height
interface Dropped { group: THREE.Group; accent: THREE.MeshStandardMaterial; vel: THREE.Vector3; spin: THREE.Vector3; life: number; landed: boolean }

export class PowerupFx {
  private bubbles: BubbleView[] = [];
  private icons: Record<PowerupKind, THREE.Texture>;
  private fades: Fading[] = [];
  private drops: Dropped[] = [];
  private section: THREE.Group | null = null;
  private wires = new Map<number, WireView>();
  private wireGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateZ(-Math.PI / 2).translate(0.5, 0, 0); // unit length along +X, from 0
  private spikeGeo = new THREE.ConeGeometry(0.07, 0.45, 8).rotateX(Math.PI).translate(0, 0.2, 0);
  private capGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.07, 10);
  private time = 0;

  constructor(private scene: THREE.Scene) {
    this.icons = Object.fromEntries(POWERUP_KINDS.map((k) => {
      const t = new THREE.CanvasTexture(iconCanvas(k));
      t.colorSpace = THREE.SRGBColorSpace;
      return [k, t];
    })) as unknown as Record<PowerupKind, THREE.Texture>;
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
      group.add(shell, rim, icon);
      group.visible = false;
      ring.visible = false;
      scene.add(group, ring);
      this.bubbles.push({ group, shell, rim, icon, ring, kind: null, id: -1, spawnedAt: 0 });
    }
    // One dropped shotgun per player, reused.
    for (let i = 0; i < 4; i++) {
      const accent = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.3, emissive: 0xffffff, emissiveIntensity: 0.4 });
      const group = buildShotgun({
        joint: new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.6, metalness: 0.4 }),
        metal: new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.45, metalness: 0.7 }),
        wood: new THREE.MeshStandardMaterial({ color: 0x5a3a24, roughness: 0.7, metalness: 0.05 }),
        accent,
      });
      group.scale.set(1.15, 1.5, 1.5); // the held one is scaled like the rifle
      group.visible = false;
      scene.add(group);
      this.drops.push({ group, accent, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0, landed: true });
    }
  }

  /** Show everything once so its shaders compile before the match (see GameRenderer.prewarm). */
  setWarm(on: boolean) {
    for (const b of this.bubbles) { b.group.visible = on; b.ring.visible = on; }
    for (const d of this.drops) d.group.visible = on;
    if (!on) for (const b of this.bubbles) b.id = -1;
  }

  /** A burst when someone takes a bubble. */
  pickup(kind: PowerupKind, x: number, z: number) {
    const c = POWERUP_COLORS[kind];
    this.flatRing(x, z, c, 0.4, 0.45, 0.9, 4);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(config.pickupRadius, 20, 14), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    orb.position.set(x, BOB_Y, z);
    this.scene.add(orb);
    this.fades.push({ mesh: orb, life: 0.25, max: 0.25, peak: 0.8, grow: 3 });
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

  /** The shotgun leaves the player's hands after its last shell: it flips away and lands on the floor. */
  dropGun(player: number, x: number, z: number, aim: number, color: number) {
    const d = this.drops[player];
    if (!d) return;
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
  wireShot(x: number, z: number) {
    const c = POWERUP_COLORS.tripwire;
    this.flatRing(x, z, c, 0.25, 0.3, 1, 7);
    this.flatRing(x, z, 0xffffff, 0.15, 0.16, 1, 9);
  }

  /** Someone walked into a wire: it snaps at (x, z) and both halves whip back and fade. */
  snap(id: number, x: number, z: number) {
    const v = this.wires.get(id);
    this.flatRing(x, z, POWERUP_COLORS.tripwire, 0.3, 0.3, 1, 8);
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
      const m = new THREE.Mesh(this.wireGeo.clone(), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.position.set(from.x, WIRE_Y, from.z);
      m.rotation.y = from === a ? yaw : yaw + Math.PI;
      m.scale.set(l, 0.025, 0.025);
      this.scene.add(m);
      this.fades.push({ mesh: m, life: 0.3, max: 0.3, peak: 1, grow: -6 });
    }
    // Spikes fade out where they stand.
    for (const s of [v.spikeA, v.spikeB]) {
      const m = new THREE.Mesh(this.spikeGeo.clone(), new THREE.MeshBasicMaterial({ color: POWERUP_COLORS.tripwire, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.position.copy(s.position);
      this.scene.add(m);
      this.fades.push({ mesh: m, life: 0.4, max: 0.4, peak: 0.9, grow: 0 });
    }
    this.disposeWire(v);
  }

  private newWire(): WireView {
    const c = POWERUP_COLORS.tripwire;
    const add = () => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false });
    const group = new THREE.Group();
    const glow = new THREE.Mesh(this.wireGeo, add());
    const core = new THREE.Mesh(this.wireGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }));
    const spike = () => {
      const s = new THREE.Group();
      s.add(new THREE.Mesh(this.spikeGeo, new THREE.MeshStandardMaterial({ color: 0xc9ced8, roughness: 0.4, metalness: 0.8 })));
      const cap = new THREE.Mesh(this.capGeo, new THREE.MeshBasicMaterial({ color: c }));
      cap.position.y = WIRE_Y;
      s.add(cap);
      return s;
    };
    const spikeA = spike(), spikeB = spike();
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
    group.add(glow, core, spikeA, spikeB, head);
    this.scene.add(group);
    return { group, glow, core, spikeA, spikeB, head, done: false, seen: 0 };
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
      if (!v) { v = this.newWire(); this.wires.set(w.id, v); }
      const ux = (w.bx - w.ax) / w.len, uz = (w.bz - w.az) / w.len;
      const yaw = -Math.atan2(uz, ux);
      const g = Math.max(0.01, w.grown);
      for (const [m, r] of [[v.glow, 0.06], [v.core, 0.018]] as const) {
        m.position.set(w.ax, WIRE_Y, w.az);
        m.rotation.y = yaw;
        m.scale.set(g, r, r);
      }
      // A faint shimmer runs along a finished wire so it reads as live.
      (v.glow.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.15 * Math.sin(this.time * 9 + w.id);
      v.spikeA.position.set(w.ax, 0, w.az);
      v.spikeB.position.set(w.bx, 0, w.bz);
      const growing = w.grown < w.len;
      v.head.visible = growing;
      v.head.position.set(w.ax + ux * w.grown, WIRE_Y, w.az + uz * w.grown);
      v.spikeB.visible = !growing;
      if (!growing && !v.done) {
        // The wire reaches the far wall: the second spike clamps on with a flash.
        v.done = true;
        this.flatRing(w.bx, w.bz, POWERUP_COLORS.tripwire, 0.25, 0.25, 1, 7);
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
    f.mesh.geometry.dispose();
    (f.mesh.material as THREE.Material).dispose();
  }

  update(state: GameState, dt: number) {
    this.time += dt;
    this.updateSection(state);
    this.updateWires(state);
    // Bubbles: one pooled view per pickup on the floor.
    const live = state.pickups.filter((k) => k.cooldown === 0).slice(0, POOL);
    const used = new Set<BubbleView>();
    for (const k of live) {
      const b = this.bubbles.find((v) => v.id === k.id && !used.has(v)) ?? this.bubbles.find((v) => !used.has(v) && !live.some((q) => q.id === v.id))!;
      used.add(b);
      if (b.id !== k.id) { b.id = k.id; b.spawnedAt = this.time; }
      if (b.kind !== k.kind) {
        b.kind = k.kind;
        const c = POWERUP_COLORS[k.kind];
        (b.shell.material as THREE.MeshStandardMaterial).color.setHex(c);
        (b.shell.material as THREE.MeshStandardMaterial).emissive.setHex(c);
        (b.rim.material as THREE.MeshBasicMaterial).color.setHex(c);
        (b.ring.material as THREE.MeshBasicMaterial).color.setHex(c);
        (b.icon.material as THREE.SpriteMaterial).map = this.icons[k.kind];
      }
      const r = config.pickupRadius;
      const pop = Math.min(1, (this.time - b.spawnedAt) / 0.25); // grows in when it appears
      const ease = 1 - (1 - pop) * (1 - pop);
      const phase = k.id * 1.7;
      b.group.position.set(k.x, BOB_Y + Math.sin(this.time * 2.4 + phase) * 0.08, k.z);
      b.group.scale.setScalar(ease * (1 + Math.sin(this.time * 4 + phase) * 0.03));
      b.shell.scale.setScalar(r);
      b.rim.scale.setScalar(r * 1.06);
      b.icon.scale.setScalar(r * 1.35);
      // About to pop on its own: blink.
      const ending = k.life > 0 && k.life < 3 * config.tickRate;
      b.group.visible = !ending || Math.floor(this.time * 8) % 2 === 0;
      b.ring.visible = true;
      b.ring.position.set(k.x, 0.03, k.z);
      b.ring.scale.setScalar(r * (1.05 + 0.08 * Math.sin(this.time * 3 + phase)));
    }
    for (const b of this.bubbles) if (!used.has(b)) { b.group.visible = false; b.ring.visible = false; b.id = -1; }

    // Fading one-offs.
    this.fades = this.fades.filter((f) => {
      f.life -= dt;
      const t = Math.max(0, f.life / f.max);
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = f.peak * t;
      if (f.grow) f.mesh.scale.multiplyScalar(Math.max(0.01, 1 + f.grow * dt));
      if (f.squash) { f.mesh.scale.y = f.mesh.scale.z = 0.25 + 0.75 * t; } // the streak thins out as it fades
      if (f.vel) { f.vel.y -= 12 * dt; f.vel.multiplyScalar(Math.max(0, 1 - 4 * dt)); f.mesh.position.addScaledVector(f.vel, dt); }
      if (f.life > 0) return true;
      this.disposeFade(f);
      return false;
    });

    // Dropped shotguns: fall, bounce once, lie on the floor, then sink away.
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
    if (!this.section) {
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
