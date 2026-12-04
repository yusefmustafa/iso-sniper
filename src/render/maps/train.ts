import * as THREE from 'three';
import { moverAt } from '../../sim/arena';
import { TRAIN_PASS, TRAIN_PLANKS } from '../../sim/maps';
import type { Box, MoverDef } from '../../sim/types';
import { canvasTex, css, glowSprite, Kit, rng, tickWind, windMat } from './kit';
import { shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Bullet Train (yusef 2026-12-04: "make this a bullet train(s)"; then sunset, a bullet-train country
 * that isn't Japan): two Japanese bullet trains racing side by side along a high viaduct over
 * rice paddies at sunset (briefly Italy, then Japan again by yusef's call), fighting on the roofs. Sleek rounded cars (pearl white and silver, red stripes), long duckbill noses out ahead, rubber gangways between cars,
 * steel bridge plates clamped across between the trains. Rooftop cover is the trains' own gear:
 * equipment pods, insulator cabinets and AC units.
 *
 * The world rushes by at bullet speed: the slab track, the sound barrier, the fields far below,
 * catenary masts and farmhouses. Every TRAIN_PASS.period an oncoming bullet train screams past on
 * the far track (a harmless keyed mover in the sim, so every viewer sees and hears it together).
 * The two trains stay put in the sim (the world moves), so nothing else here is netcode.
 */

const G = -4.4; // the rails, under the roofs (the roofs are the play floor at 0)
const BODY_BOT = G + 1.0; // the bottom of a car body
const DROP = 9; // the fields lie this far under the viaduct deck
const SPEED = 72; // m/s the world rushes by (about 260 km/h)

type Span = { x0: number; x1: number; z0: number; z1: number };
/** A livery: body, the dark window band, the stripe under it and a pinstripe. */
type Livery = { body: number; band: number; stripe: number; pin: number; skirt: number; roof?: number };
// Japanese bullet trains at sunset (yusef 2026-12-04: "Actually, make it Japanese themed", keeping the
// sunset and the narrower map): the far train pearl white with a red stripe, the near one silver.
const PEARL: Livery = { body: 0xf2f1ee, band: 0x141821, stripe: 0xd21f2b, pin: 0xd21f2b, skirt: 0x8c9097 };
const SILVER: Livery = { body: 0x7a828c, band: 0x101216, stripe: 0xd21f2b, pin: 0xf4f4f4, skirt: 0x50545b };
const NIGHT: Livery = { body: 0x2b2e35, band: 0x0b0c0f, stripe: 0xd21f2b, pin: 0xe8e8e8, skirt: 0x1c1e22 };

// ---------------------------------------------------------------- lofted shapes

/** A cross-section of a body: centered at z = 0, flat on top (`top`) down to `bot`, half width `hw`, shoulder radius `r`. */
interface Section { x: number; hw: number; top: number; bot: number; r: number }

/** The right half of a car's cross-section, from the top center round the shoulder, down the side, tucked in at the bottom. */
function halfProfile(s: Section): [number, number][] {
  const r = Math.max(0.02, Math.min(s.r, s.hw * 0.9, (s.top - s.bot) * 0.45));
  const out: [number, number][] = [[0, s.top]];
  const cz = s.hw - r, cy = s.top - r;
  for (let i = 0; i <= 5; i++) { const a = (Math.PI / 2) * (1 - i / 5); out.push([cz + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  const h = s.top - s.bot;
  const side = Math.min(s.bot + h * 0.32, cy);
  out.push([s.hw, side]);
  const tuck = Math.min(0.42, s.hw * 0.25);
  out.push([s.hw - tuck * 0.2, s.bot + (side - s.bot) * 0.55]);
  out.push([s.hw - tuck * 0.55, s.bot + (side - s.bot) * 0.2]);
  out.push([s.hw - tuck, s.bot]);
  out.push([0, s.bot]);
  return out;
}

/** A body lofted through cross-sections along x (smooth normals), capped at both ends. */
function loft(sections: Section[], caps = true): THREE.BufferGeometry {
  const rings = sections.map((s) => {
    const h = halfProfile(s);
    const ring: [number, number][] = [...h];
    for (let i = h.length - 2; i >= 1; i--) ring.push([-h[i][0], h[i][1]]);
    return ring;
  });
  const n = rings[0].length;
  const pos: number[] = [];
  const idx: number[] = [];
  sections.forEach((s, i) => { for (const [z, y] of rings[i]) pos.push(s.x, y, z); });
  for (let i = 0; i + 1 < sections.length; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + ((j + 1) % n), c = (i + 1) * n + j, d = (i + 1) * n + ((j + 1) % n);
      idx.push(a, c, b, b, c, d);
    }
  }
  if (caps) {
    for (const [i, dir] of [[0, -1], [sections.length - 1, 1]] as const) {
      const s = sections[i];
      const ci = pos.length / 3;
      pos.push(s.x, (s.top + s.bot) / 2, 0);
      for (let j = 0; j < n; j++) {
        const a = i * n + j, b = i * n + ((j + 1) % n);
        if (dir < 0) idx.push(ci, a, b); else idx.push(ci, b, a);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Wound so the top faces up; if it came out inside-out, turn every triangle round.
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  if (nrm.getY(0) < 0) {
    for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * A bullet train's nose: from a full car section at x0 out `len` meters toward `dir`, the roof
 * sweeping down into a long flat beak that rounds off at the tip.
 */
function noseSections(x0: number, dir: number, len: number, hw: number, bot: number, top = 0, lift = 0): Section[] {
  const beak = bot + 1.05 + lift;
  const out: Section[] = [];
  const N = 26;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    let y = beak + (top - beak) * (1 - smooth(Math.min(1, t / 0.88)));
    let w = hw * (1 - 0.2 * Math.pow(t, 1.4));
    if (t > 0.78) {
      const k = (t - 0.78) / 0.22;
      w *= Math.sqrt(Math.max(0.0025, 1 - k * k));
      y = y + (bot + 0.5 - y) * k * k * 0.9;
    }
    out.push({ x: x0 + dir * t * len, hw: w, top: y, bot: bot + 0.12 * t, r: 0.62 });
  }
  return out;
}
const noseTop = (t: number, bot: number, top = 0) => { const beak = bot + 1.05; return beak + (top - beak) * (1 - smooth(Math.min(1, t / 0.88))); };

// ---------------------------------------------------------------- the trains

function bogie(k: Kit, x: number, zc: number, wid: number) {
  k.box(x, G + 0.45, zc, 2.6, 0.32, wid * 0.62, 0x26282c, { mat: 'metal' });
  for (const dx of [-0.8, 0.8]) for (const s of [-1, 1]) {
    k.part(new THREE.CylinderGeometry(0.4, 0.4, 0.14, 16), 0x3a3c40, x + dx, G + 0.4, zc + s * (wid * 0.3), { rx: Math.PI / 2, mat: 'metal' });
  }
  k.box(x, G + 0.78, zc, 2.2, 0.2, wid * 0.7, 0x1a1b1e, { mat: 'metal' });
}

/** The body's side bits along a stretch: the window band, the stripe, doors. `sz` is the side. */
function sides(k: Kit, x0: number, x1: number, zc: number, hw: number, liv: Livery, doors: boolean, seed: number) {
  const len = x1 - x0, xc = (x0 + x1) / 2;
  const r = rng(seed);
  for (const sz of [-1, 1]) {
    const z = zc + sz * (hw + 0.012);
    // The dark band of windows, the body showing between them.
    k.box(xc, -1.55, z, len - 0.5, 0.72, 0.02, liv.band, { mat: 'glossy', shadow: false });
    for (let x = x0 + 1.4; x < x1 - 1.2; x += 1.75) k.box(x, -1.55, z + sz * 0.004, 0.22, 0.72, 0.02, liv.body, { mat: 'satin', shadow: false });
    // The stripe under the windows and a pinstripe above them.
    k.box(xc, -2.08, z, len - 0.2, 0.26, 0.02, liv.stripe, { mat: 'satin', shadow: false });
    k.box(xc, -0.66, z, len - 0.4, 0.05, 0.02, liv.pin, { mat: 'satin', shadow: false });
    if (doors) for (const dx of [x0 + 1.5, x1 - 1.5]) {
      const zz = z + sz * 0.006;
      for (const ex of [-0.55, 0.55]) k.box(dx + ex, BODY_BOT + 0.35, zz, 0.04, 2.35, 0.01, shade(liv.body, 0.55), { mat: 'satin', shadow: false });
      k.box(dx, BODY_BOT + 2.7, zz, 1.14, 0.04, 0.01, shade(liv.body, 0.55), { mat: 'satin', shadow: false });
      k.box(dx, -1.55, zz + sz * 0.004, 0.6, 0.6, 0.012, liv.band, { mat: 'glossy', shadow: false });
    }
    // A car number by the door, a small plate.
    k.box(x0 + 3 + r() * 0.4, -1.08, z + sz * 0.004, 0.5, 0.18, 0.01, shade(liv.band, 1.6), { mat: 'matte', shadow: false });
  }
}

/** A car under a stretch of roof. The top is flush at y = 0. */
function car(k: Kit, s: Span, liv: Livery, seed: number, roofDetail = true) {
  const r = rng(seed);
  const len = s.x1 - s.x0, hw = (s.z1 - s.z0) / 2, zc = (s.z0 + s.z1) / 2, xc = (s.x0 + s.x1) / 2;
  k.at(0, 0, zc, 0, () => {
    k.part(loft([{ x: s.x0, hw, top: 0, bot: BODY_BOT, r: 0.62 }, { x: s.x1, hw, top: 0, bot: BODY_BOT, r: 0.62 }]), liv.body, 0, 0, 0, { mat: 'satin' });
  });
  sides(k, s.x0, s.x1, zc, hw, liv, len > 7, seed);
  // The roof panel, flat over the walkable top between the shoulders.
  if (liv.roof !== undefined) k.box(xc, -0.006, zc, len - 0.15, 0.012, hw * 2 - 1.0, liv.roof, { mat: 'satin', shadow: false });
  // Under the body: the equipment skirt between the bogies, the bogies.
  k.box(xc, BODY_BOT - 0.45, zc, Math.max(0.5, len - 7.4), 0.5, hw * 1.6, liv.skirt, { mat: 'satin' });
  if (len > 5) for (const bx of [s.x0 + 2.4, s.x1 - 2.4]) bogie(k, bx, zc, hw * 2);
  if (!roofDetail) return;
  const top = liv.roof ?? liv.body;
  // The roof: panel seams across, a darker strip down each shoulder, little vents. All flat.
  for (let x = s.x0 + 2.2; x < s.x1 - 1; x += 3.6 + r() * 1.2) k.box(x, -0.004, zc, 0.05, 0.012, hw * 2 - 1.3, shade(top, 0.8), { mat: 'satin', shadow: false });
  for (const sz of [-1, 1]) k.box(xc, -0.004, zc + sz * (hw - 0.9), len - 0.6, 0.012, 0.06, shade(top, 0.72), { mat: 'satin', shadow: false });
  for (let i = 0; i < 2; i++) {
    const vx = s.x0 + 2 + r() * (len - 4), vz = zc + (r() - 0.5) * hw * 0.9;
    k.box(vx, -0.003, vz, 1.1, 0.012, 0.5, shade(top, 0.62), { mat: 'metal', shadow: false });
    for (let j = -2; j <= 2; j++) k.box(vx + j * 0.2, 0.006, vz, 0.05, 0.006, 0.42, shade(top, 0.42), { mat: 'metal', shadow: false });
  }
}

/** A nose car: a short stretch of full car from x0, then the nose out `nose` meters toward `dir`. */
function noseCar(k: Kit, x0: number, dir: number, zc: number, hw: number, liv: Livery, front: boolean, cab = 5, nose = 14) {
  const xa = x0 + dir * cab;
  k.at(0, 0, zc, 0, () => {
    const secs: Section[] = [{ x: x0, hw, top: 0, bot: BODY_BOT, r: 0.62 }, ...noseSections(xa, dir, nose, hw, BODY_BOT)];
    if (dir < 0) secs.reverse();
    k.part(loft(secs), liv.body, 0, 0, 0, { mat: 'satin' });
    // The cockpit glass: a thin dark shell on the nose's slope, from just past the cab to the beak.
    const glass: Section[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = 0.06 + (i / 10) * 0.36;
      const yt = noseTop(t, BODY_BOT) + 0.03;
      const u = i / 10;
      glass.push({ x: xa + dir * t * nose, hw: hw * (0.6 - 0.32 * u * u) * (i === 0 ? 0.8 : 1), top: yt, bot: yt - 0.5, r: 0.55 });
    }
    if (dir < 0) glass.reverse();
    k.part(loft(glass), 0x10141c, 0, 0, 0, { mat: 'glossy' });
    // A red streak along the beak from the cab (the train's "face").
    const lip: Section[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = 0.05 + (i / 14) * 0.85;
      const s = noseSections(xa, dir, nose, hw, BODY_BOT)[Math.round(t * 26)];
      lip.push({ x: s.x, hw: s.hw + 0.015, top: Math.min(s.top - 0.15, BODY_BOT + 0.62), bot: BODY_BOT + 0.38, r: 0.12 });
    }
    if (dir < 0) lip.reverse();
    k.part(loft(lip), liv.stripe, 0, 0, 0, { mat: 'satin' });
    // Head (or tail) lamps either side of the beak.
    const ns = noseSections(xa, dir, nose, hw, BODY_BOT);
    for (const sz of [-1, 1]) for (const [i, w] of [[15, 0.9], [17, 0.7]] as const) {
      const a = ns[i], b = ns[i + 1];
      k.box((a.x + b.x) / 2, BODY_BOT + 0.66, sz * ((a.hw + b.hw) / 2 - 0.08), w, 0.14, 0.26, front ? 0xfff6e0 : 0xff2a20, { mat: 'glow', ry: sz * dir * Math.atan2(a.hw - b.hw, Math.abs(b.x - a.x)), shadow: false });
    }
  });
  sides(k, Math.min(x0, xa), Math.max(x0, xa), zc, hw, liv, true, Math.round(x0 * 7));
  k.box(x0 + dir * (cab + nose * 0.3) / 2, BODY_BOT - 0.45, zc, cab + nose * 0.3, 0.5, hw * 1.6, liv.skirt, { mat: 'satin' });
  bogie(k, x0 + dir * 2.4, zc, hw * 2);
  bogie(k, x0 + dir * (cab + 3.4), zc, hw * 2);
}

/** The rubber gangway between two cars, under the steel plate that's walked over. */
function gangway(k: Kit, x: number, zc: number, hw: number, gap: number, plate: boolean) {
  k.at(0, 0, zc, 0, () => {
    k.part(loft([{ x: x - gap / 2 - 0.05, hw: hw * 0.84, top: -0.07, bot: BODY_BOT + 0.25, r: 0.5 }, { x: x + gap / 2 + 0.05, hw: hw * 0.84, top: -0.07, bot: BODY_BOT + 0.25, r: 0.5 }]), 0x1c1d20, 0, 0, 0, { mat: 'rough' });
    for (let i = -1; i <= 1; i++) k.part(loft([{ x: x + i * gap * 0.3 - 0.05, hw: hw * 0.86, top: -0.05, bot: BODY_BOT + 0.25, r: 0.5 }, { x: x + i * gap * 0.3 + 0.05, hw: hw * 0.86, top: -0.05, bot: BODY_BOT + 0.25, r: 0.5 }]), 0x101012, 0, 0, 0, { mat: 'rough', shadow: false });
  });
  if (!plate) return;
  // The tread plate across the top, a touch lower than the roofs, with a grip pattern.
  k.box(x, -0.07, zc, gap + 0.4, 0.07, 1.55, 0x5a5e64, { mat: 'metal' });
  for (let i = -3; i <= 3; i++) k.box(x + i * 0.2, 0, zc, 0.05, 0.008, 1.45, 0x7c8086, { mat: 'metal', shadow: false });
  for (const s of [-1, 1]) k.box(x, -0.05, zc + s * 0.8, gap + 0.4, 0.06, 0.06, 0xe8c020, { mat: 'satin', shadow: false });
}

/** A steel bridge plate clamped across between the trains, with hazard edges. */
function bridgePlate(k: Kit, x: number) {
  k.box(x, -0.08, 0, 1.75, 0.08, 4.0, 0x4e5258, { mat: 'metal' });
  for (let i = -6; i <= 6; i++) k.box(x, 0, i * 0.3, 1.6, 0.008, 0.05, 0x70747a, { mat: 'metal', shadow: false });
  // Yellow and black chevrons along both edges.
  for (const s of [-1, 1]) for (let i = 0; i < 13; i++) k.box(x + s * 0.83, -0.06, -1.95 + i * 0.3 + 0.15, 0.1, 0.1, 0.3, i % 2 ? 0x18181a : 0xf0c020, { mat: 'satin', shadow: false });
  // Clamps hooked over each roof edge, and the struts underneath.
  for (const z of [-1.95, 1.95]) for (const s of [-1, 1]) k.box(x + s * 0.6, -0.22, z, 0.22, 0.24, 0.3, 0x2c2e32, { mat: 'metal' });
  for (const s of [-1, 1]) k.box(x + s * 0.5, -0.32, 0, 0.12, 0.2, 3.4, 0x2c2e32, { mat: 'metal' });
}

// ---------------------------------------------------------------- rooftop gear (the cover)

/** A rounded equipment pod (the big cover). Its shape fully contains its box. */
function pod(k: Kit, b: Box, color: number, accent: number) {
  const hw = b.d / 2 + 0.16, top = b.h + 0.08, x0 = b.x - b.w / 2 - 0.12, x1 = b.x + b.w / 2 + 0.12;
  const sec = (x: number, f: number): Section => ({ x, hw: hw * f, top: top * (0.55 + 0.45 * f), bot: 0, r: 0.32 });
  k.at(0, 0, b.z, 0, () => {
    k.part(loft([sec(x0 - 0.5, 0.55), sec(x0 - 0.2, 0.9), sec(x0, 1), sec(x1, 1), sec(x1 + 0.2, 0.9), sec(x1 + 0.5, 0.55)]), color, 0, 0, 0, { mat: 'satin' });
  });
  // Louvred vents down both sides, a red band, warning plates, a base rail.
  for (const sz of [-1, 1]) {
    const z = b.z + sz * (hw + 0.01);
    for (let i = 0; i < 2; i++) {
      const vx = b.x + (i ? 1 : -1) * b.w * 0.24;
      k.box(vx, 0.55, z, b.w * 0.34, 1.0, 0.02, shade(color, 0.45), { mat: 'metal', shadow: false });
      for (let y = 0.62; y < 1.5; y += 0.14) k.box(vx, y, z + sz * 0.01, b.w * 0.33, 0.04, 0.02, shade(color, 0.85), { mat: 'metal', shadow: false });
    }
    k.box(b.x, top - 0.62, z, b.w + 0.2, 0.16, 0.02, accent, { mat: 'satin', shadow: false });
    k.box(b.x, 1.75, z, 0.5, 0.36, 0.02, 0xf0c020, { mat: 'matte', shadow: false });
    k.box(b.x, 1.75, z + sz * 0.006, 0.08, 0.26, 0.01, 0x18181a, { mat: 'matte', shadow: false, rz: 0.4 });
  }
  k.box(b.x, 0, b.z, b.w + 0.9, 0.12, b.d + 0.4, 0x2c2e32, { mat: 'metal' });
  // A row of flush hatches along the top.
  for (const dx of [-1.6, 0, 1.6]) k.box(b.x + dx, top - 0.005, b.z, 1.2, 0.012, hw * 1.1, shade(color, 0.82), { mat: 'satin', shadow: false });
}

/** A pantograph's insulator cabinet: a steel box with ribbed white insulators on top. */
function cabinet(k: Kit, b: Box, color: number) {
  k.box(b.x, 0, b.z, b.w + 0.06, b.h, b.d + 0.06, color, { mat: 'satin' });
  k.box(b.x, b.h - 0.04, b.z, b.w + 0.14, 0.08, b.d + 0.14, shade(color, 0.6), { mat: 'metal' });
  for (const sx of [-1, 1]) {
    const x = b.x + sx * b.w * 0.24;
    for (let i = 0; i < 4; i++) k.cyl(x, b.h + 0.04 + i * 0.09, b.z, 0.14 - i * 0.008, 0.05, 0xe8e6e0, { seg: 12, mat: 'glossy' });
    k.cyl(x, b.h + 0.04, b.z, 0.06, 0.4, 0xd8d6d0, { seg: 10, mat: 'glossy' });
  }
  k.rod(b.x, b.h + 0.45, b.z, 0.035, b.w * 0.6, 0x9aa0a8, { mat: 'metal' });
  for (const sz of [-1, 1]) {
    k.box(b.x, b.h * 0.55, b.z + sz * (b.d / 2 + 0.035), 0.42, 0.42, 0.01, 0xf0c020, { mat: 'matte', shadow: false });
    k.box(b.x, b.h * 0.55, b.z + sz * (b.d / 2 + 0.04), 0.07, 0.3, 0.01, 0x18181a, { mat: 'matte', shadow: false, rz: 0.4 });
  }
}

/** A rooftop air-conditioning unit: louvred sides, two fans on top. */
function acUnit(k: Kit, b: Box, color: number) {
  k.box(b.x, 0, b.z, b.w + 0.06, b.h, b.d + 0.06, color, { mat: 'satin' });
  k.box(b.x, b.h - 0.04, b.z, b.w + 0.12, 0.06, b.d + 0.12, shade(color, 0.7), { mat: 'metal' });
  for (const sz of [-1, 1]) for (let y = 0.25; y < b.h - 0.2; y += 0.16) k.box(b.x, y, b.z + sz * (b.d / 2 + 0.035), b.w * 0.86, 0.05, 0.02, shade(color, 0.62), { mat: 'metal', shadow: false });
  for (const sx of [-1, 1]) {
    const x = b.x + sx * b.w * 0.25;
    k.cyl(x, b.h, b.z, Math.min(b.d, b.w / 2) * 0.38, 0.03, 0x1e2024, { seg: 20, mat: 'metal' });
    for (let i = 0; i < 3; i++) k.box(x, b.h + 0.03, b.z, Math.min(b.d, b.w / 2) * 0.7, 0.01, 0.06, 0x8a9098, { mat: 'metal', ry: i * Math.PI / 3, shadow: false });
  }
}

// ---------------------------------------------------------------- the passing train (a mover)

/** The oncoming bullet train: noses both ends, built along +x (the framework turns it to face its way). */
function passingTrain(k: Kit, m: MoverDef) {
  const L = m.len, hw = m.wid / 2;
  const nose = 15, cab = 4;
  noseCar(k, L / 2 - nose - cab, 1, 0, hw, NIGHT, true, cab, nose);
  noseCar(k, -L / 2 + nose + cab, -1, 0, hw, NIGHT, false, cab, nose);
  const a = -L / 2 + nose + cab, b = L / 2 - nose - cab, n = 4, gap = 1;
  const len = (b - a - (n + 1) * gap) / n;
  for (let i = 0; i < n; i++) {
    const x0 = a + gap + i * (len + gap);
    car(k, { x0, x1: x0 + len, z0: -hw, z1: hw }, NIGHT, 500 + i, false);
  }
  for (let i = 0; i <= n; i++) gangway(k, a + gap / 2 + i * (len + gap), 0, hw, gap, false);
  // Its pantograph up against the wire.
  const px = a + gap + len * 0.5;
  k.box(px, 0, 0, 1.4, 0.3, 1.2, 0x2a2c30, { mat: 'metal' });
  k.box(px - 0.3, 0.3, 0, 0.06, 1.3, 0.06, 0x8a9098, { mat: 'metal', rz: -0.6 });
  k.box(px + 0.2, 0.9, 0, 0.06, 1.1, 0.06, 0x8a9098, { mat: 'metal', rz: 0.6 });
  k.box(px, 1.62, 0, 0.12, 0.06, 1.6, 0x2a2c30, { mat: 'metal' });
}

// ---------------------------------------------------------------- the world rushing by

/** Motion-blurred rice paddies far below at sunset: green and gold paddies, the flooded ones catching the orange sky. */
function fieldsTex() {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rng(3);
    g.fillStyle = css(0x5e8a34); g.fillRect(0, 0, w, h);
    let y = 0;
    while (y < h) {
      const bh = 30 + r() * 70;
      const kind = r();
      g.fillStyle = kind < 0.16 ? css(shade(0xd89a80, 0.9 + r() * 0.15)) : kind < 0.75 ? css(shade(0x5e8a34, 0.85 + r() * 0.3)) : css(shade(0x9a9a40, 0.85 + r() * 0.3));
      g.fillRect(0, y, w, bh);
      for (let i = 0; i < 40; i++) { g.fillStyle = css(0x3a3a22, 0.1 + r() * 0.15); g.fillRect(0, y + r() * bh, w, 1 + r() * 2); }
      g.fillStyle = css(0x5a4232, 0.7); g.fillRect(0, y + bh - 3, w, 3); // the bank between paddies
      y += bh;
    }
    for (let i = 0; i < 260; i++) { g.fillStyle = css(r() < 0.5 ? 0x3c4a2a : 0xf0c090, 0.18 + r() * 0.28); g.fillRect(r() * w, r() * h, 40 + r() * 160, 1 + r() * 2); }
  });
}

/** Concrete slab track, blurred along its length. */
function slabTex() {
  return canvasTex(256, 64, (g, w, h) => {
    const r = rng(9);
    g.fillStyle = css(0x9a9a96); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 140; i++) { g.fillStyle = css(r() < 0.5 ? 0x7a7a76 : 0xb4b4ae, 0.25 + r() * 0.3); g.fillRect(r() * w, r() * h, 30 + r() * 90, 1 + r() * 1.5); }
    g.fillStyle = css(0x5a5a58, 0.5); g.fillRect(0, h * 0.18, w, 3); g.fillRect(0, h * 0.78, w, 3);
  });
}

/** The sound barrier's panels, seen side on (scrolls by in its texture). */
function barrierTex() {
  return canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = css(0xc4c6c4); g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) { g.fillStyle = css(0x8a8c8a); g.fillRect(x, 0, 3, h); }
    g.fillStyle = css(0xa8aaa8); g.fillRect(0, 0, w, 6);
    g.fillStyle = css(0x9a9c9a); g.fillRect(0, h * 0.55, w, 2);
  });
}

/** A Japanese black pine: a crooked trunk, flat dark pads of needles. */
function pine(k: Kit, x: number, y: number, z: number, h: number, r: () => number) {
  k.cyl(x, y, z, 0.22, h * 0.8, 0x4a3a2e, { seg: 6, mat: 'rough', rz: (r() - 0.5) * 0.25 });
  for (let i = 0; i < 3; i++) {
    const py = y + h * (0.5 + i * 0.2), dx = (r() - 0.5) * 2.4, dz = (r() - 0.5) * 2.4;
    k.sphere(x + dx, py, z + dz, 1.6 - i * 0.3, shade(0x2e4228, 0.85 + r() * 0.25), { seg: 8, sy: 0.4, mat: 'matte' });
  }
}

/** A maple in autumn red, or a round green tree. */
function maple(k: Kit, x: number, y: number, z: number, r: () => number, leafMat: THREE.Material) {
  k.cyl(x, y, z, 0.18, 1.6, 0x4a3a2e, { seg: 6, mat: 'rough' });
  const c = r() < 0.55 ? [0xc8442a, 0xd86a2a, 0xb83a2e][Math.floor(r() * 3)] : 0x5a6a34;
  k.sphere(x, y + 2.6, z, 1.7 + r() * 0.8, shade(c, 0.85 + r() * 0.2), { seg: 8, sy: 0.8, mat: leafMat });
}

/** A farmhouse with a dark tiled hip roof (flared eaves) and a white plaster wall. */
function minka(k: Kit, x: number, y: number, z: number, w: number, d: number, h: number) {
  k.box(x, y, z, w, h, d, 0xe8e0d0, { mat: 'rough' });
  for (let i = 0; i <= 4; i++) k.box(x - w / 2 + (i * w) / 4, y, z + d / 2 + 0.02, 0.18, h, 0.05, 0x4a3a2e, { mat: 'rough', shadow: false });
  k.box(x, y + h, z, w + 1.4, 0.18, d + 1.4, 0x2a2e36, { mat: 'satin' }); // the eaves
  k.part(new THREE.CylinderGeometry(0.01, 1, 1.8, 4, 1).scale(w * 0.62, 1, d * 0.62), 0x2e323c, x, y + h + 1.0, z, { ry: Math.PI / 4, mat: 'satin' });
  k.box(x, y + h + 1.7, z, w * 0.5, 0.2, 0.3, 0x24282e, { mat: 'satin' }); // ridge
}

/** A five-storey pagoda, each roof a little smaller. */
function pagoda(k: Kit, x: number, y: number, z: number) {
  let yy = y;
  for (let i = 0; i < 5; i++) {
    const s = 5 - i * 0.6;
    k.box(x, yy, z, s * 0.6, 2.2, s * 0.6, 0x9a3020, { mat: 'rough' });
    k.box(x, yy + 2.2, z, s + 0.6, 0.3, s + 0.6, 0x2a2e36, { mat: 'satin' });
    yy += 2.5;
  }
  k.cyl(x, yy, z, 0.12, 4, 0xb89040, { seg: 6, mat: 'metal' });
}

/** One stretch of passing country, built at local x in [-L/2, L/2]: the viaduct's piers, masts, farms. */
function countryTile(k: Kit, L: number, seed: number, leafMat: THREE.Material, deck: { z0: number; z1: number; pass: number; tracks: number[] }, low: boolean) {
  const r = rng(seed);
  const ground = G - DROP;
  // Viaduct piers, every 30 m, from the fields up to the deck.
  for (let x = -L / 2 + 6; x < L / 2; x += 30) {
    for (const zc of deck.tracks) k.box(x, ground, zc, 2, DROP - 0.6, 2.4, 0xb0b0aa, { mat: 'rough' });
    k.box(x, G - 1.4, (deck.z0 + deck.z1) / 2, 3.4, 0.8, deck.z1 - deck.z0 - 1, 0xa4a49e, { mat: 'rough' });
  }
  // Catenary masts along the far edge, each with its arm out over the passing track and the wire.
  for (let x = -L / 2 + 10; x < L / 2; x += 36) {
    const z = deck.z0 + 0.6;
    k.box(x, G - 0.4, z, 0.45, 6.6, 0.45, 0x8a9098, { mat: 'metal' });
    k.box(x, G + 5.5, (z + deck.pass) / 2 + 0.6, 0.18, 0.18, deck.pass - z + 1.6, 0x8a9098, { mat: 'metal', ry: 0 });
    k.box(x, G + 4.6, (z + deck.pass) / 2, 0.12, 0.12, Math.abs(deck.pass - z) + 0.4, 0x7a8088, { mat: 'metal', rx: 0.25 });
    k.cyl(x, G + 5.1, deck.pass, 0.05, 0.5, 0x5a5e64, { seg: 6, mat: 'metal' });
    for (let i = 0; i < 3; i++) k.cyl(x, G + 5.6 + i * 0.1, z + 0.4, 0.11, 0.06, 0xe8e6e0, { seg: 10, mat: 'glossy' });
  }
  // Far side, below: farmhouses with dark tiled roofs, pines, maples in autumn red, bamboo, now and then a pagoda.
  const nf = low ? 3 : 5;
  for (let i = 0; i < nf; i++) minka(k, -L / 2 + r() * L, ground, deck.z0 - 18 - r() * 30, 7 + r() * 4, 5 + r() * 2, 2.8 + r());
  if (seed % 2 === 0) pagoda(k, (r() - 0.5) * L * 0.6, ground, deck.z0 - 40);
  for (let i = 0; i < (low ? 5 : 10); i++) pine(k, -L / 2 + r() * L, ground, deck.z0 - 6 - r() * 36, 5 + r() * 3, r);
  for (let i = 0; i < (low ? 5 : 12); i++) maple(k, -L / 2 + r() * L, ground, deck.z0 - 8 - r() * 36, r, leafMat);
  for (let i = 0; i < (low ? 2 : 5); i++) {
    const bx = -L / 2 + r() * L, bz = deck.z0 - 10 - r() * 30;
    for (let j = 0; j < 9; j++) k.cyl(bx + (r() - 0.5) * 3, ground, bz + (r() - 0.5) * 3, 0.1, 6 + r() * 3, shade(0x6a8a3a, 0.85 + r() * 0.3), { seg: 5, mat: leafMat });
  }
  // Near side, below: a river catching the sunset and a few trees on its bank (all well under the roofs).
  k.flat(0, ground + 0.04, deck.z1 + 16, L, 8, 0xe0946a, { mat: 'glossy' });
  for (let i = 0; i < (low ? 4 : 9); i++) {
    const x = -L / 2 + r() * L, z = deck.z1 + 6 + r() * 6;
    k.sphere(x, ground + 1.4, z, 1.4 + r() * 1.2, shade(0x6a7a3a, 0.8 + r() * 0.4), { seg: 8, sy: 0.75, mat: leafMat });
    k.cyl(x, ground, z, 0.16, 1.2, 0x5a4634, { seg: 6, mat: 'rough' });
  }
}

export const train: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const sc = D / 14.4; // the six-player map is scaled up
  const passM = arena.movers?.find((m) => m.kind === 'passtrain');
  const passZ = passM?.keys?.[0].z ?? TRAIN_PASS.z * sc;
  const deck = { z0: passZ - (passM?.wid ?? TRAIN_PASS.wid) / 2 - 2.4, z1: hz + 2.6, pass: passZ, tracks: [-hz / 2 - 0.8 * sc, hz / 2 + 0.8 * sc, passZ] };

  // The fields far below, rushing by.
  const fields = fieldsTex();
  fields.wrapS = fields.wrapT = THREE.RepeatWrapping;
  fields.repeat.set(4, 2);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(480, 240), new THREE.MeshStandardMaterial({ map: fields, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = G - DROP - 0.02; ground.receiveShadow = true;
  group.add(ground);

  // The viaduct deck: slab track under each train and the passing track, the sound barriers.
  const slab = slabTex();
  slab.wrapS = slab.wrapT = THREE.RepeatWrapping;
  slab.repeat.set(480 / 12, 1);
  const slabMat = new THREE.MeshStandardMaterial({ map: slab, roughness: 0.95 });
  kit.box(0, G - 1.0, (deck.z0 + deck.z1) / 2, 480, 0.85, deck.z1 - deck.z0, 0xa8a8a2, { mat: 'rough', shadow: false });
  for (const zc of deck.tracks) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(480, 3.4), slabMat);
    m.rotation.x = -Math.PI / 2; m.position.set(0, G - 0.12, zc); m.receiveShadow = true;
    group.add(m);
    for (const dz of [-0.75, 0.75]) kit.box(0, G - 0.12, zc + dz, 480, 0.14, 0.1, 0xb8bcc0, { mat: 'metal', shadow: false });
  }
  const barrier = barrierTex();
  barrier.wrapS = THREE.RepeatWrapping;
  barrier.repeat.set(480 / 8, 1);
  const barrierMat = new THREE.MeshStandardMaterial({ map: barrier, roughness: 0.9 });
  for (const [z, hgt] of [[deck.z1 - 0.15, 1.9], [deck.z0 + 0.15, 1.2]] as const) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(480, hgt, 0.3), barrierMat);
    m.position.set(0, G - 0.6 + hgt / 2, z); m.receiveShadow = true;
    group.add(m);
  }
  // The passing track's overhead wire (the masts that hold it scroll by with the country).
  kit.box(0, G + 4.9, deck.pass, 480, 0.03, 0.03, 0x2a2c30, { mat: 'metal', shadow: false });
  kit.box(0, G + 5.4, deck.pass, 480, 0.025, 0.025, 0x2a2c30, { mat: 'metal', shadow: false });

  // The trains: one car per stretch of roof the sim walks on, more beyond the ends.
  const walk = arena.holes ? deriveSpans(arena) : [];
  const gap = 1.2 * sc;
  for (const side of [-1, 1]) {
    const s = ctx.sub();
    const liv = side < 0 ? PEARL : SILVER;
    const z0 = side < 0 ? -hz : 1.6 * sc, z1 = side < 0 ? -1.6 * sc : hz, zc = (z0 + z1) / 2, hw = (z1 - z0) / 2;
    const spans = walk.filter((w) => Math.sign(w.z0 + w.z1) === side).sort((a, b) => a.x0 - b.x0);
    spans.forEach((sp, i) => car(s.kit, { x0: sp.x0, x1: sp.x1, z0, z1 }, liv, 40 + i + side * 10));
    for (let i = 0; i + 1 < spans.length; i++) gangway(s.kit, (spans[i].x1 + spans[i + 1].x0) / 2, zc, hw, spans[i + 1].x0 - spans[i].x1, true);
    // Cars beyond the play area behind, then the tail; the nose out ahead at +x.
    let x = -hx - gap;
    for (let i = 0; i < 2; i++) {
      const len = 22;
      car(s.kit, { x0: x - len, x1: x, z0, z1 }, liv, 90 + i + side * 5);
      gangway(s.kit, x + gap / 2, zc, hw, gap, false);
      x -= len + gap;
    }
    gangway(s.kit, x + gap / 2, zc, hw, gap, false);
    noseCar(s.kit, x, -1, zc, hw, liv, false);
    gangway(s.kit, hx + gap / 2, zc, hw, gap, false);
    noseCar(s.kit, hx + gap, 1, zc, hw, liv, true);
    s.kit.flush();
  }
  // The bridge plates across between the trains.
  for (const x of TRAIN_PLANKS) bridgePlate(kit, x * sc);

  // Rooftop gear: the cover.
  for (const b of ctx.boxes('container')) { const s = ctx.sub(); pod(s.kit, b, b.z < 0 ? 0x8a9099 : 0x3c4048, 0xd21f2b); s.kit.flush(); ctx.occluder(s.obj, b, b.h); }
  for (const b of ctx.boxes('crate')) cabinet(kit, b, b.z < 0 ? 0x6a7078 : 0x4a4e56);
  for (const b of ctx.boxes('crate2')) acUnit(kit, b, b.z < 0 ? 0x9aa0a8 : 0x5a5e66);

  // Passing country, in tiles that wrap round.
  const leafMat = windMat('matte', 0.06, 2.6);
  const TILE = 108, NT = 3;
  const tiles: THREE.Group[] = [];
  for (let i = 0; i < NT; i++) {
    const s = ctx.sub();
    countryTile(s.kit, TILE, 11 + i, leafMat, deck, low);
    // The scenery flies by: its shadows would sweep and flicker across the roofs.
    for (const m of s.kit.flush()) m.castShadow = false;
    tiles.push(s.obj);
  }

  // Mountains in the sunset haze, drifting slowly (parallax), one great snow-capped cone.
  const hills = ctx.sub();
  {
    const r = rng(5);
    for (let i = 0; i < 12; i++) {
      const x = -150 + i * 26 + r() * 10, z = -110 - r() * 30, h = 22 + r() * 18;
      hills.kit.cone(x, G - DROP - 2, z, h * 1.4, h, shade(0x7a5a6e, 0.85 + r() * 0.2), { seg: 7, mat: 'matte', shadow: false });
    }
    hills.kit.cone(30, G - DROP - 2, -160, 80, 66, 0x6a4e66, { seg: 28, mat: 'matte', shadow: false });
    hills.kit.cone(30, G - DROP + 43.6, -160, 26.6, 22, 0xf4d8cc, { seg: 28, mat: 'matte', shadow: false });
  }
  // The sun, low over the hills.
  const sunDisc = glowSprite(-60, 18, -240, 60, 0xffb060, 0.95);
  sunDisc.renderOrder = -1;
  group.add(sunDisc);
  hills.kit.flush();

  // Wind streaks whipping past the roofs.
  const streaks: { m: THREE.Mesh; x: number; y: number; z: number; v: number; mat: THREE.MeshBasicMaterial }[] = [];
  {
    const r = rng(77);
    for (let i = 0; i < (low ? 14 : 40); i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
      const len = 4 + r() * 9;
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.02, 0.02), mat);
      group.add(m);
      streaks.push({ m, x: -hx + r() * W * 1.6, y: 0.3 + r() * 3, z: deck.z0 + r() * (deck.z1 - deck.z0), v: 110 + r() * 60, mat });
    }
  }
  // Tail lamps on the trains' last cars, and the headlamps' glow out ahead.
  const tailX = -hx - gap - 2 * (22 + gap) - 4;
  const lamps = [-1, 1].map((side) => glowSprite(tailX - 14, BODY_BOT + 0.8, side * (hz / 2 + 0.8 * sc), 1.2, 0xff3020));
  lamps.forEach((l) => group.add(l));

  let scroll = 0, rumbleNow = 0;
  return {
    look: { bg: 0xe89a6a, fog: [0xe0a07a, 80, 230], hemi: [0xffe0c8, 0x5a4048, 1.3], sun: [0xffb878, 2.6], sunPos: [-24, 16, -14], exposure: 1.05 },
    mover: (m) => {
      if (m.kind !== 'passtrain') return new THREE.Group();
      const s = new Kit(new THREE.Group());
      passingTrain(s, m);
      const g = new THREE.Group();
      for (const mesh of s.flush(g)) mesh.castShadow = false;
      return g;
    },
    rumble: () => rumbleNow,
    update: (f) => {
      tickWind(f.time);
      scroll += f.dt * SPEED;
      fields.offset.x = (scroll / (480 / 4)) % 1;
      slab.offset.x = (scroll / 12) % 1;
      barrier.offset.x = (scroll / 8) % 1;
      const span = TILE * NT;
      tiles.forEach((t, i) => { t.position.x = ((((i * TILE - scroll) % span) + span) % span) - span / 2; });
      hills.obj.position.x = -((scroll * 0.015) % 26);
      for (const s of streaks) {
        s.x -= s.v * f.dt;
        if (s.x < -hx - 16) s.x = hx + 14 + Math.random() * 20;
        s.m.position.set(s.x, s.y, s.z);
        s.mat.opacity = 0.3 * Math.min(1, Math.max(0, (hx + 14 - s.x) / 10));
      }
      // The oncoming train shakes the roofs a little as it screams past.
      rumbleNow = 0;
      const pm = f.movers?.find((m) => m.kind === 'passtrain') ?? passM;
      if (pm) {
        const at = moverAt(pm, f.tick);
        const d = Math.max(0, Math.abs(at.x) - pm.len / 2);
        rumbleNow = d < 30 ? 0.3 * (1 - d / 30) : 0;
      }
      const blink = Math.floor(f.time * 1.5) % 2 === 0 ? 0.95 : 0.25;
      for (const l of lamps) (l.material as THREE.SpriteMaterial).opacity = blink;
    },
  };
};

/** The roof stretches: the walkable parts that are not couplings or planks (wide, long ones). */
function deriveSpans(arena: { width: number; depth: number; holes?: Box[] }): Span[] {
  // Rebuild the walk from the hole grid: sample the play floor in x every 0.05 m along each train's
  // middle line and cut where it drops. The couplings are narrow, so sample off center.
  const hx = arena.width / 2, hz = arena.depth / 2, sc = arena.depth / 14.4;
  const out: Span[] = [];
  for (const side of [-1, 1]) {
    const z = side * (hz / 2 + 0.8 * sc) + side * 1.4 * sc; // off the coupling strip
    let start: number | null = null;
    for (let x = -hx; x <= hx + 0.05; x += 0.05) {
      const inHole = x > hx || (arena.holes ?? []).some((h) => Math.abs(x - h.x) < h.w / 2 && Math.abs(z - h.z) < h.d / 2);
      if (!inHole && start === null) start = x;
      if (inHole && start !== null) { out.push({ x0: start, x1: x, z0: 0, z1: 0 }); start = null; }
    }
    for (const s of out.filter((s) => s.z0 === 0 && s.z1 === 0)) { s.z0 = side < 0 ? -hz : 1.6 * sc; s.z1 = side < 0 ? -1.6 * sc : hz; }
  }
  return out.map((s) => ({ ...s, x0: Math.round(s.x0 * 10) / 10, x1: Math.round(Math.min(s.x1, hx) * 10) / 10 }));
}
