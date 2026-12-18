import * as THREE from 'three';

/**
 * Spent brass (yusef 2026-12-18: "Maybe some bullet casing animation?"). After each rifle shot, once the bolt is
 * worked, a casing flips out of the right side of the rifle, spins, bounces twice on the floor with a tink, lies
 * there a moment and sinks away. Render only (F2 'Casings').
 */
const MAX = 40;
type Casing = { m: THREE.Mesh; vx: number; vy: number; vz: number; sx: number; sy: number; sz: number; life: number; bounces: number; delay: number };

export class Casings {
  private list: Casing[] = [];
  private geo = new THREE.CylinderGeometry(0.03, 0.03, 0.13, 8);
  private mat = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.85, roughness: 0.3, emissive: 0x3a2508 });
  onBounce: ((x: number, z: number, first: boolean) => void) | null = null;

  constructor(private scene: THREE.Scene) {}

  /** A casing from a rifle at (x, z) aimed along `aim`, leaving after `delay` s (the bolt being worked). */
  eject(x: number, z: number, aim: number, height: number, delay = 0.22) {
    const fx = Math.cos(aim), fz = Math.sin(aim);
    const rx = -fz, rz = fx; // right side of the rifle
    let c = this.list.length >= MAX ? this.list.shift()! : null;
    if (!c) {
      const m = new THREE.Mesh(this.geo, this.mat);
      m.castShadow = false;
      c = { m, vx: 0, vy: 0, vz: 0, sx: 0, sy: 0, sz: 0, life: 0, bounces: 0, delay: 0 };
    }
    const side = 2.2 + Math.random() * 0.8, back = -0.6 - Math.random() * 0.5;
    c.m.position.set(x + fx * 0.35 + rx * 0.12, height, z + fz * 0.35 + rz * 0.12);
    c.m.rotation.set(Math.random() * 3, aim, Math.PI / 2);
    c.vx = rx * side + fx * back; c.vz = rz * side + fz * back; c.vy = 2.4 + Math.random() * 0.8;
    c.sx = 14 + Math.random() * 8; c.sy = (Math.random() - 0.5) * 10; c.sz = 18 + Math.random() * 8;
    c.life = 0; c.bounces = 0; c.delay = delay;
    c.m.visible = false; c.m.scale.setScalar(1);
    this.scene.add(c.m);
    this.list.push(c);
  }

  update(dt: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      if (c.delay > 0) { c.delay -= dt; if (c.delay > 0) continue; c.m.visible = true; }
      c.life += dt;
      const p = c.m.position;
      if (c.bounces < 3) {
        c.vy -= 14 * dt;
        p.x += c.vx * dt; p.y += c.vy * dt; p.z += c.vz * dt;
        c.m.rotation.x += c.sx * dt; c.m.rotation.y += c.sy * dt; c.m.rotation.z += c.sz * dt;
        if (p.y < 0.03 && c.vy < 0) {
          p.y = 0.03;
          this.onBounce?.(p.x, p.z, c.bounces === 0);
          c.bounces++;
          c.vy = -c.vy * 0.35; c.vx *= 0.45; c.vz *= 0.45; c.sx *= 0.4; c.sz *= 0.4;
          if (c.bounces >= 3) { c.m.rotation.z = Math.PI / 2; c.m.rotation.x = 0; }
        }
      }
      // Lie on the floor, then sink away.
      if (c.life > 2.4) p.y -= dt * 0.15;
      if (c.life > 3) { this.scene.remove(c.m); this.list.splice(i, 1); }
    }
  }
}
