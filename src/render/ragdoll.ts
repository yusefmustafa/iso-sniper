import * as THREE from 'three';
import type { Arena } from '../sim/types';
import { liveHoles, onFloor } from '../sim/arena';

/**
 * Ragdoll on death (yusef 2026-12-09: "players should ragdoll when taking a shot that kills them").
 *
 * Render only, like the rest of the death effect: it reads the pose and the killing shot and never
 * feeds anything back into the sim, so rollback and every peer are unaffected (two screens may see
 * the body land a little differently; nothing in the game depends on where it lands).
 *
 * A small Verlet body: a rigid torso (five points), a head that can nod, knees and feet, elbows and
 * hands, 14 points in all. It collides with the floor and with every box on the map (it can drape
 * over low cover), and falls through drops (a canal, off a train). The Character turns the points
 * back into its own bones, so every look and skin ragdolls the same way.
 *
 * Points are in world space. Rest lengths come from the rig's local layout (see LOCAL below).
 */

export const R = {
  HipL: 0, HipR: 1, ShL: 2, ShR: 3, Chest: 4, Head: 5,
  KneeL: 6, FootL: 7, KneeR: 8, FootR: 9,
  ElbowR: 10, HandR: 11, ElbowL: 12, HandL: 13,
} as const;
export const RAGDOLL_POINTS = 14;

interface Link { a: number; b: number; len: number; min?: number; max?: number; w: number }

const GRAVITY = 15;
const STEP = 1 / 120;
const ITER = 6;
const AIR_DAMP = 0.996;

export interface RagdollRest {
  /** Rest position of each point in the character's local frame (+X forward, +Y up, +Z right). */
  local: THREE.Vector3[];
  thigh: number; shin: number; upperArm: number; foreArm: number;
}

export class Ragdoll {
  readonly pos: THREE.Vector3[] = [];
  readonly prev: THREE.Vector3[] = [];
  private links: Link[] = [];
  private radius: number[] = [];
  private acc = 0;
  age = 0;
  /** Seconds the whole body has been nearly still (the pop waits for it, or for its time). */
  still = 0;
  /** Lowest point fell out of the world (into a drop): stop drawing it. */
  gone = false;

  // The dropped rifle: its own little rigid body.
  readonly gunPos = new THREE.Vector3();
  readonly gunQuat = new THREE.Quaternion();
  readonly gunScale = new THREE.Vector3(1, 1, 1);
  private gunVel = new THREE.Vector3();
  private gunSpin = new THREE.Vector3();
  private gunRest = false;

  constructor(rest: RagdollRest) {
    for (let i = 0; i < RAGDOLL_POINTS; i++) { this.pos.push(new THREE.Vector3()); this.prev.push(new THREE.Vector3()); }
    const L = rest.local;
    const d = (a: number, b: number) => L[a].distanceTo(L[b]);
    const rigid = (a: number, b: number, w = 1) => this.links.push({ a, b, len: d(a, b), w });
    // Torso: every pair of its five points, so it can't fold.
    const torso = [R.HipL, R.HipR, R.ShL, R.ShR, R.Chest];
    for (let i = 0; i < torso.length; i++) for (let j = i + 1; j < torso.length; j++) rigid(torso[i], torso[j]);
    // Head: held at the shoulders (it nods about them), with some give toward the chest.
    rigid(R.Head, R.ShL); rigid(R.Head, R.ShR);
    const hc = d(R.Head, R.Chest);
    this.links.push({ a: R.Head, b: R.Chest, len: hc, min: hc * 0.8, max: hc * 1.12, w: 1 });
    // Legs and arms.
    for (const [hip, knee, foot] of [[R.HipL, R.KneeL, R.FootL], [R.HipR, R.KneeR, R.FootR]]) {
      this.links.push({ a: hip, b: knee, len: rest.thigh, w: 1 });
      this.links.push({ a: knee, b: foot, len: rest.shin, w: 1 });
      // The knee can't fold the foot all the way back into the hip.
      const full = rest.thigh + rest.shin;
      this.links.push({ a: hip, b: foot, len: full, min: full * 0.45, max: full, w: 1 });
    }
    for (const [sh, el, hand] of [[R.ShR, R.ElbowR, R.HandR], [R.ShL, R.ElbowL, R.HandL]]) {
      this.links.push({ a: sh, b: el, len: rest.upperArm, w: 1 });
      this.links.push({ a: el, b: hand, len: rest.foreArm, w: 1 });
      const full = rest.upperArm + rest.foreArm;
      this.links.push({ a: sh, b: hand, len: full, min: full * 0.35, max: full, w: 1 });
    }
    // Keep the knees and hands off each other a little (no limbs passing through the chest).
    this.links.push({ a: R.KneeL, b: R.KneeR, len: 0, min: 0.14, w: 0.5 });
    this.links.push({ a: R.FootL, b: R.FootR, len: 0, min: 0.12, w: 0.5 });
    for (let i = 0; i < RAGDOLL_POINTS; i++) {
      this.radius.push(i === R.Head ? 0.13 : i <= R.Chest ? 0.11 : i === R.FootL || i === R.FootR ? 0.06 : 0.055);
    }
  }

  /**
   * Start from the pose the body is in (points in world space), each point moving at `vel` (m/s).
   * `hit`: the killing shot's push (m/s, horizontal), strongest on the chest and head so the body
   * goes over backward along the shot instead of sliding.
   */
  start(points: THREE.Vector3[], vel: { x: number; z: number }, hit: { x: number; z: number }, up: number) {
    this.age = 0; this.still = 0; this.gone = false; this.acc = 0;
    // How much of the shot each point takes: chest and head most, the feet least (they stay planted a beat).
    const share = [0.55, 0.55, 1, 1, 0.9, 1.15, 0.35, 0.15, 0.35, 0.15, 0.95, 1.05, 0.95, 1.05];
    const wob = () => 0.85 + Math.random() * 0.3;
    // A little sideways twist so no two deaths look the same.
    const twist = (Math.random() - 0.5) * 0.5;
    const sx = -hit.z * twist, sz = hit.x * twist;
    for (let i = 0; i < RAGDOLL_POINTS; i++) {
      const p = points[i];
      const s = share[i] * wob();
      const side = i === R.ShL || i === R.ElbowL || i === R.HandL || i === R.HipL ? -1 : 1;
      const vx = vel.x + hit.x * s + sx * side;
      const vz = vel.z + hit.z * s + sz * side;
      const vy = up * share[i] * (i <= R.Head ? 1 : 0.6);
      this.pos[i].copy(p);
      this.prev[i].set(p.x - vx * STEP, p.y - vy * STEP, p.z - vz * STEP);
    }
  }

  /** Drop the rifle: from where it was held (world), thrown with the body plus a spin. */
  dropGun(world: THREE.Matrix4, vel: { x: number; z: number }, hit: { x: number; z: number }) {
    world.decompose(this.gunPos, this.gunQuat, this.gunScale);
    this.gunVel.set(vel.x + hit.x * 0.7 + (Math.random() - 0.5) * 1.5, 2.2 + Math.random() * 1.5, vel.z + hit.z * 0.7 + (Math.random() - 0.5) * 1.5);
    this.gunSpin.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 10);
    this.gunRest = false;
  }

  update(dt: number, arena: Arena | null) {
    this.age += dt;
    if (this.gone) return;
    this.acc = Math.min(this.acc + dt, STEP * 8);
    let moved = 0, steps = 0;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      moved += this.step(arena);
      this.stepGun(arena);
      steps++;
    }
    // "Still" once the body's points move under ~0.3 m/s on average.
    if (steps && moved / (steps * RAGDOLL_POINTS * STEP) < 0.3) this.still += dt; else if (steps) this.still = 0;
  }

  private step(arena: Arena | null): number {
    const g = GRAVITY * STEP * STEP;
    let moved = 0;
    for (let i = 0; i < RAGDOLL_POINTS; i++) {
      const p = this.pos[i], q = this.prev[i];
      const vx = (p.x - q.x) * AIR_DAMP, vy = (p.y - q.y) * AIR_DAMP, vz = (p.z - q.z) * AIR_DAMP;
      q.copy(p);
      p.x += vx; p.y += vy - g; p.z += vz;
      moved += Math.hypot(vx, vy, vz);
    }
    const holes = arena ? liveHoles(arena) : undefined;
    for (let it = 0; it < ITER; it++) {
      for (const l of this.links) this.solve(l);
      for (let i = 0; i < RAGDOLL_POINTS; i++) this.collide(i, arena, holes);
    }
    let low = Infinity;
    for (const p of this.pos) low = Math.min(low, p.y);
    if (low < -6) this.gone = true;
    return moved;
  }

  private solve(l: Link) {
    const a = this.pos[l.a], b = this.pos[l.b];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const d = Math.hypot(dx, dy, dz) || 1e-6;
    let target = l.len;
    if (l.min !== undefined || l.max !== undefined) {
      if (l.min !== undefined && d < l.min) target = l.min;
      else if (l.max !== undefined && d > l.max) target = l.max;
      else return;
    }
    const k = ((d - target) / d) * 0.5 * l.w;
    a.x += dx * k; a.y += dy * k; a.z += dz * k;
    b.x -= dx * k; b.y -= dy * k; b.z -= dz * k;
  }

  /** Floor (where there is one), then every box: pushed out of the nearest face, top included. */
  private collide(i: number, arena: Arena | null, holes: ReturnType<typeof liveHoles>) {
    const p = this.pos[i], q = this.prev[i], r = this.radius[i];
    let ground = 0;
    if (arena) {
      const overDrop = !onFloor(arena, p.x, p.z, 0) || !!holes?.some((h) => Math.abs(p.x - h.x) < h.w / 2 && Math.abs(p.z - h.z) < h.d / 2);
      if (overDrop) ground = -Infinity;
      for (const b of arena.boxes) {
        const hx = b.w / 2 + r, hz = b.d / 2 + r;
        const ox = p.x - b.x, oz = p.z - b.z;
        if (Math.abs(ox) >= hx || Math.abs(oz) >= hz || p.y >= b.h + r || b.h <= 0.05) continue;
        // Inside: out through whichever face is nearest (sides or top).
        const px = hx - Math.abs(ox), pz = hz - Math.abs(oz), py = b.h + r - p.y;
        if (py <= px && py <= pz) { p.y = b.h + r; this.friction(p, q); }
        else if (px <= pz) { p.x = b.x + Math.sign(ox || 1) * hx; q.x = p.x + (p.x - q.x) * 0.3; }
        else { p.z = b.z + Math.sign(oz || 1) * hz; q.z = p.z + (p.z - q.z) * 0.3; }
      }
    }
    if (p.y < ground + r) {
      p.y = ground + r;
      if (q.y < p.y) q.y = p.y + (p.y - q.y) * 0.25; // a small bounce
      this.friction(p, q);
    }
  }

  private friction(p: THREE.Vector3, q: THREE.Vector3) {
    // Sliding on the floor loses most of its speed each step.
    q.x = p.x - (p.x - q.x) * 0.82;
    q.z = p.z - (p.z - q.z) * 0.82;
  }

  private stepGun(arena: Arena | null) {
    if (this.gunRest) return;
    const v = this.gunVel;
    v.y -= GRAVITY * STEP;
    v.multiplyScalar(AIR_DAMP);
    this.gunPos.addScaledVector(v, STEP);
    const s = this.gunSpin;
    _q.setFromEuler(_e.set(s.x * STEP, s.y * STEP, s.z * STEP));
    this.gunQuat.multiply(_q);
    let ground = 0;
    if (arena) {
      if (!onFloor(arena, this.gunPos.x, this.gunPos.z, 0)) ground = -Infinity;
      for (const b of arena.boxes) {
        if (Math.abs(this.gunPos.x - b.x) < b.w / 2 && Math.abs(this.gunPos.z - b.z) < b.d / 2 && this.gunPos.y < b.h + 0.08) {
          // On top if it came down onto it, else stopped against the side.
          if (this.gunPos.y > b.h - 0.25) ground = Math.max(ground, b.h);
          else { v.x *= -0.3; v.z *= -0.3; this.gunPos.addScaledVector(v, STEP * 2); }
        }
      }
    }
    if (this.gunPos.y < -6) { this.gunRest = true; return; }
    if (this.gunPos.y < ground + 0.06) {
      this.gunPos.y = ground + 0.06;
      if (v.y < 0) v.y = -v.y * 0.3;
      v.x *= 0.6; v.z *= 0.6;
      s.multiplyScalar(0.55);
      // Settle flat on the floor, keeping which way it points.
      _fwd.set(1, 0, 0).applyQuaternion(this.gunQuat);
      _flat.setFromAxisAngle(_up, Math.atan2(-_fwd.z, _fwd.x));
      this.gunQuat.slerp(_flat, 0.25);
      if (Math.abs(v.y) < 0.5 && Math.hypot(v.x, v.z) < 0.3) { this.gunRest = true; this.gunQuat.copy(_flat); }
    }
  }
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _fwd = new THREE.Vector3();
const _flat = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
