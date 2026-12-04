import * as THREE from 'three';
import type { Box, MoverDef } from '../../sim/types';
import { moverAt, moverPhase } from '../../sim/arena';
import { BULL_Z, FIGHT, RIG, RING_SHOW, RUN_TICKS, ringPose } from '../../sim/maps';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, softGlow, speckle } from './kit';

import { shade } from './props';
import type { ThemeFn } from './theme';
import { LOGO_PATHS, LOGO_VIEWBOX } from '../logo';

const [, , LOGO_W, LOGO_H] = LOGO_VIEWBOX.split(' ').map(Number);

/**
 * Wrestling Ring: a giant ring in a packed arena. The whole map is the mat, the ropes are the
 * edge, and the cover is what gets thrown in during a no-rules match: folding tables, a ladder,
 * steel steps, stacked chairs, the announce desk. Camera flashes pop in the stands, the big
 * screen over the entrance ramp plays, the ring lights blaze.
 */

const ROPES = [0xd02a2a, 0xf2f2f2, 0x2a52c8];
const WARN = 2.2; // seconds of warning (the lane lights up) before The Bull hits the ropes

/**
 * The Bull: the ring's hazard (yusef 2026-11-30), a huge wrestler who charges a lane now and then,
 * and once in a while fights his tag partner (sim/maps.ts RING_SHOW).
 * An original heavyweight: a horned bull mask, a black-and-crimson singlet with a gold belt, taped
 * fists, a running charge with the head down and the horns out front. Faces +x.
 */
/**
 * Variant 1 is his tag partner, The Surge: electric blue and silver, a steel-crested mask in place
 * of the horns, spiked shoulder pads, and a blue charge, so you can tell who's coming.
 */
function bull(variant = 0): { obj: THREE.Group; legs: THREE.Object3D[]; arms: THREE.Object3D[]; body: THREE.Object3D; aura: THREE.Sprite; ram: THREE.Mesh; streaks: THREE.Mesh[] } {
  const surge = variant === 1;
  const SKIN = surge ? 0x8a5a3a : 0xb07850, SUIT = surge ? 0x12162a : 0x1a1418, RED = surge ? 0x2a62e0 : 0xb8202a;
  const GOLD = surge ? 0xc8d2dc : 0xe0b030, HORN = surge ? 0xdfe6ee : 0xeee4cc, BOOT = 0x141416;
  const GLOW = surge ? 0x2a8aff : 0xff4a18, PROW = surge ? 0x3a9aff : 0xff6a2a, STREAK = surge ? 0xb0e0ff : 0xffd0a0;
  const obj = new THREE.Group();
  // The upper body leans into the charge; it pivots at the hips.
  const body = new THREE.Group();
  body.position.set(0, 1.05, 0);
  body.rotation.z = -1.0; // bent double, head down, horns out front: a battering ram
  const bk = new Kit(body);
  bk.box(0, 0, 0, 0.6, 0.45, 0.76, SUIT, { mat: 'satin' }); // hips, the singlet
  bk.box(-0.01, 0.3, 0, 0.66, 0.16, 0.82, GOLD, { mat: 'metal' }); // championship belt
  bk.box(0.33, 0.27, 0, 0.05, 0.24, 0.34, 0xf4d860, { mat: 'metal' }); // its plate
  bk.sphere(0, 0.82, 0, 0.56, SKIN, { seg: 14, sy: 0.82, mat: 'satin' }); // a barrel chest
  bk.box(0.02, 0.42, 0, 0.74, 0.42, 0.86, RED, { mat: 'satin' }); // the singlet's top
  for (const sz of [-1, 1]) bk.box(0.02, 0.8, sz * 0.24, 0.72, 0.5, 0.1, RED, { mat: 'satin' }); // straps
  for (const sz of [-1, 1]) bk.sphere(0, 1.0, sz * 0.56, 0.26, SKIN, { seg: 12, mat: 'satin' }); // delts
  // The mask: a bull's head, low and forward, horns sweeping out and ahead.
  bk.sphere(0.34, 1.12, 0, 0.27, RED, { seg: 12, sy: 0.95, mat: 'satin' });
  if (surge) {
    // A steel crest from brow to nape, a lightning bolt across the face, spiked shoulder pads.
    for (let i = 0; i < 5; i++) bk.atR(0.5 - i * 0.1, 1.36 - Math.abs(i - 1.5) * 0.03, 0, 0, 0, -0.5 + i * 0.25, () => bk.cone(0, 0, 0, 0.06, 0.3 - Math.abs(i - 1.5) * 0.04, HORN, { seg: 6, mat: 'metal' }));
    bk.box(0.6, 1.08, 0, 0.02, 0.26, 0.05, 0xf0f8ff, { mat: 'glow', rx: 0.6 }); // the bolt
    for (const sz of [-1, 1]) {
      bk.box(0.58, 1.16, sz * 0.1, 0.02, 0.05, 0.09, 0x9ad8ff, { mat: 'glow' }); // eyes
      bk.sphere(0, 1.08, sz * 0.56, 0.3, GOLD, { seg: 10, sy: 0.6, mat: 'metal' }); // shoulder pad
      for (const k of [-1, 0, 1]) bk.atR(k * 0.14, 1.22, sz * 0.6, sz * -0.4, 0, k * 0.3, () => bk.cone(0, 0, 0, 0.05, 0.22, HORN, { seg: 6, mat: 'metal' }));
    }
  } else {
    bk.box(0.5, 0.96, 0, 0.2, 0.2, 0.3, 0x3a1a1e, { mat: 'satin' }); // snout
    bk.part(new THREE.TorusGeometry(0.07, 0.018, 6, 12), GOLD, 0.62, 0.98, 0, { ry: Math.PI / 2, mat: 'metal' }); // nose ring
    for (const sz of [-1, 1]) {
      bk.box(0.58, 1.16, sz * 0.1, 0.02, 0.06, 0.08, 0xfff2c0, { mat: 'glow' }); // eyes
      bk.atR(0.36, 1.3, sz * 0.22, sz * -1.2, 0, -0.55, () => bk.cone(0, 0, 0, 0.1, 0.62, HORN, { seg: 10, mat: 'satin' }));
    }
  }
  bk.flush();
  obj.add(body);
  // Arms pump; each swings from the shoulder (they lean with the body).
  const arms: THREE.Object3D[] = [];
  for (const sz of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(0, 1.0, sz * 0.66);
    const ak = new Kit(arm);
    ak.sphere(0, -0.3, 0, 0.17, SKIN, { seg: 10, sy: 1.9, mat: 'satin' }); // a huge upper arm
    ak.sphere(0.1, -0.72, 0, 0.14, SKIN, { seg: 10, sy: 1.7, mat: 'satin' });
    ak.box(0.12, -1.0, 0, 0.26, 0.22, 0.26, 0xf0ece0, { mat: 'rough' }); // taped fist
    ak.flush();
    body.add(arm); arms.push(arm);
  }
  // Legs: black tights, big boots, red knee pads.
  const legs: THREE.Object3D[] = [];
  for (const sz of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(0, 1.0, sz * 0.22);
    const lk = new Kit(leg);
    lk.box(0, -0.55, 0, 0.3, 0.55, 0.3, SUIT, { mat: 'satin' });
    lk.box(0.02, -0.66, 0, 0.32, 0.18, 0.32, RED, { mat: 'satin' }); // knee pad
    lk.box(0, -1.0, 0, 0.26, 0.45, 0.26, SUIT, { mat: 'satin' });
    lk.box(0.05, -1.0, 0, 0.42, 0.22, 0.3, BOOT, { mat: 'glossy' }); // boot
    lk.flush();
    obj.add(leg); legs.push(leg);
  }
  // The charge itself: a hot glow round the horns, a shell of energy out front like a ram's
  // prow, and speed streaks trailing behind. All drawn additively, so they read on any floor.
  const aura = glowSprite(1.15, 1.25, 0, 3.2, GLOW, 0.9);
  obj.add(aura);
  const ram = new THREE.Mesh(
    new THREE.SphereGeometry(1, 20, 12, -Math.PI / 2, Math.PI),
    new THREE.MeshBasicMaterial({ color: PROW, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
  );
  ram.scale.set(0.75, 1.05, 1.15);
  ram.rotation.y = Math.PI / 2; // the open side faces back
  ram.position.set(0.55, 1.15, 0);
  obj.add(ram);
  const streakMat = new THREE.MeshBasicMaterial({ color: STREAK, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const streaks = Array.from({ length: 9 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.035, 0.035), streakMat);
    m.userData.y = 0.35 + ((i * 0.37) % 1) * 1.7;
    m.userData.z = (((i * 0.61) % 1) - 0.5) * 1.6;
    m.userData.len = 1.4 + ((i * 0.29) % 1) * 2.2;
    m.userData.ph = (i * 0.43) % 1;
    obj.add(m);
    return m;
  });
  return { obj, legs, arms, body, aura, ram, streaks };
}

/**
 * The ring card girl (yusef 2026-12-03): while the round starts she stands in the ring holding a
 * SNIPEFIGHT card over her head, turning to show it round, tosses it into the crowd and strolls
 * out through the ropes. Only scenery: the sim never sees her. A classic ring-card look in the
 * game's low-poly style: a sporty red two-piece, white boots, a long dark ponytail. Faces +x.
 */
function cardGirl() {
  const SKIN = 0xd9a07a, DRESS = 0xc8202c, TRIM = 0xf2f2f2, BOOT = 0xf4f4f4, HAIR = 0x24160e;
  const obj = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.set(0, 0.92, 0);
  obj.add(hips);
  const legs: THREE.Object3D[] = [];
  for (const sz of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(0, 0, sz * 0.085);
    const k = new Kit(leg);
    k.cyl(0, -0.46, 0, 0.055, 0.46, SKIN, { r2: 0.075, seg: 8, mat: 'satin' }); // thigh
    k.cyl(0, -0.9, 0, 0.05, 0.44, BOOT, { r2: 0.06, seg: 8, mat: 'glossy' }); // knee-high boot
    k.box(0.05, -0.92, 0, 0.18, 0.06, 0.08, BOOT, { mat: 'glossy' }); // its foot
    k.flush();
    hips.add(leg); legs.push(leg);
  }
  const torso = new THREE.Group();
  hips.add(torso);
  const t = new Kit(torso);
  // A sporty red two-piece (yusef 2026-12-03), like real ring girls wear.
  t.cyl(0, -0.08, 0, 0.14, 0.12, DRESS, { r2: 0.13, seg: 10, mat: 'glossy' }); // bottoms
  t.cyl(0, 0.03, 0, 0.13, 0.025, TRIM, { seg: 10, mat: 'metal' }); // their silver band
  t.cyl(0, 0.05, 0, 0.12, 0.17, SKIN, { r2: 0.115, seg: 10, mat: 'satin' }); // midriff
  t.cyl(0, 0.22, 0, 0.125, 0.16, DRESS, { r2: 0.145, seg: 10, mat: 'glossy' }); // the top
  t.cyl(0, 0.38, 0, 0.145, 0.1, SKIN, { r2: 0.12, seg: 10, mat: 'satin' }); // shoulders
  for (const sz of [-1, 1]) t.box(0, 0.36, sz * 0.08, 0.05, 0.12, 0.03, DRESS, { mat: 'glossy' }); // straps
  t.cyl(0, 0.5, 0, 0.04, 0.1, SKIN, { seg: 8, mat: 'satin' }); // neck
  t.sphere(0, 0.68, 0, 0.11, SKIN, { seg: 12, sy: 1.15, mat: 'satin' }); // head
  t.sphere(-0.025, 0.71, 0, 0.12, HAIR, { seg: 12, sy: 1.1, mat: 'satin' }); // hair
  t.atR(-0.12, 0.66, 0, 0, 0, -0.25, () => t.box(0, -0.34, 0, 0.07, 0.4, 0.13, HAIR, { mat: 'satin' })); // the ponytail
  for (const sz of [-1, 1]) t.box(0.1, 0.69, sz * 0.045, 0.015, 0.02, 0.03, 0x1a1012, { mat: 'satin' }); // eyes
  t.flush();
  const arms: THREE.Object3D[] = [];
  for (const sz of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(0, 0.46, sz * 0.17);
    const k = new Kit(arm);
    k.cyl(0, -0.3, 0, 0.035, 0.3, SKIN, { r2: 0.042, seg: 8, mat: 'satin' });
    k.cyl(0, -0.58, 0, 0.03, 0.28, SKIN, { r2: 0.035, seg: 8, mat: 'satin' });
    k.sphere(0, -0.6, 0, 0.04, SKIN, { seg: 8, mat: 'satin' });
    k.flush();
    torso.add(arm); arms.push(arm);
  }
  // The card: the wordmark, both faces, so it reads whichever way she turns.
  const tex = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8202c'; g.fillRect(0, 0, w, 18); g.fillRect(0, h - 18, w, 18);
    g.fillStyle = '#111111'; g.fillRect(0, 18, w, 6); g.fillRect(0, h - 24, w, 6);
    g.save();
    const sc = (w * 0.86) / LOGO_W;
    g.translate(w * 0.07, h / 2 - (LOGO_H * sc) / 2);
    g.scale(sc, sc);
    const paths = LOGO_PATHS();
    paths.forEach((d, i) => { g.fillStyle = i < 5 ? '#111111' : '#c8202c'; g.fill(new Path2D(d)); });
    g.restore();
  });
  const cardMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
  const card = new THREE.Group();
  for (const face of [1, -1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), cardMat);
    m.rotation.y = face > 0 ? Math.PI / 2 : -Math.PI / 2;
    m.position.x = face * 0.004;
    m.castShadow = true;
    card.add(m);
  }
  return { obj, hips, torso, legs, arms, card };
}

/**
 * A piece of the fallen lighting rig (sim/maps.ts RIG). A long one is a box truss with lamps
 * clamped along its top chord and a black SNIPEFIGHT banner laced down both faces, so lying on the
 * mat it reads as the solid wall it is; a short one is a lamp bank, two road cases with lamps on
 * top. Fills its len x wid footprint (turned when it runs along z), its bottom at y 0.
 */
function trussSection(len: number, wid: number) {
  const obj = new THREE.Group();
  const inner = new THREE.Group();
  if (wid > len) inner.rotation.y = Math.PI / 2;
  obj.add(inner);
  const k = new Kit(inner);
  const L = Math.max(len, wid), Wd = Math.min(len, wid), H = RIG.h, STEEL = 0xc4c8d0;
  const lamp = (x: number, y: number, z: number, tilt: number) => k.atR(x, y, z, tilt, 0, 0, () => {
    k.cyl(0, -0.16, 0, 0.13, 0.36, 0x18181c, { seg: 12, mat: 'satin' }); // the can
    k.cyl(0, 0.2, 0, 0.11, 0.02, 0xfff1c8, { seg: 12, mat: 'glow' }); // its lens
  });
  if (L < 2) {
    // A lamp bank: two black road cases, one knocked askew, cans spilled over the top.
    k.box(0, 0, 0, L, H * 0.55, Wd, 0x16161a, { mat: 'satin' });
    k.atR(0.05, H * 0.55, -0.03, 0, 0.25, 0, () => k.box(0, 0, 0, L * 0.9, H * 0.45, Wd * 0.9, 0x1e1e24, { mat: 'satin' }));
    for (const y of [0.04, H * 0.5]) for (const sx of [-1, 1]) k.box(sx * (L / 2 - 0.03), y, 0, 0.06, 0.06, Wd + 0.02, 0xa8acb4, { mat: 'metal' }); // case corners
    lamp(-0.3, H + 0.12, 0.2, 0.9); lamp(0.25, H + 0.1, -0.15, -0.6); lamp(0.1, H + 0.3, 0.3, 1.8);
    k.flush();
    return obj;
  }
  for (const y of [0.06, H - 0.06]) for (const z of [-1, 1]) k.rod(0, y, z * (Wd / 2 - 0.05), 0.045, L, STEEL, { mat: 'metal', seg: 8 });
  const n = Math.max(3, Math.round(L / 0.8)), step = L / n;
  for (let i = 0; i <= n; i++) {
    const x = -L / 2 + i * step;
    for (const z of [-1, 1]) k.box(x, 0.06, z * (Wd / 2 - 0.05), 0.05, H - 0.12, 0.05, STEEL, { mat: 'metal' }); // uprights
    k.box(x, H - 0.08, 0, 0.05, 0.05, Wd - 0.1, STEEL, { mat: 'metal' });
    if (i < n) for (const z of [-1, 1]) k.atR(x + step / 2, H / 2, z * (Wd / 2 - 0.05), 0, 0, (i % 2 ? 1 : -1) * Math.atan2(H - 0.12, step), () => k.box(0, -Math.hypot(H - 0.12, step) / 2, 0, 0.04, Math.hypot(H - 0.12, step), 0.04, STEEL, { mat: 'metal' }));
  }
  // Lamps on the top chord, cans tipped out to either side.
  const lamps = Math.max(2, Math.round(L / 1.4));
  for (let i = 0; i < lamps; i++) {
    const x = -L / 2 + L * (i + 0.5) / lamps, z = i % 2 ? 1 : -1;
    k.box(x, H, 0, 0.08, 0.12, 0.08, 0x2a2a30, { mat: 'metal' }); // the clamp
    lamp(x, H + 0.22, z * 0.1, z * 0.7);
  }
  k.flush();
  // The banner, both faces.
  const tex = canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#0e0e12'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8202c'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
    const sc = (w * 0.7) / LOGO_W;
    g.save(); g.translate(w * 0.15, h / 2 - (LOGO_H * sc) / 2); g.scale(sc, sc);
    LOGO_PATHS().forEach((d, i) => { g.fillStyle = i < 5 ? '#f2f2f2' : '#ff4650'; g.fill(new Path2D(d)); });
    g.restore();
  });
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  for (const z of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(L - 0.2, H - 0.3), mat);
    m.position.set(0, H / 2, z * (Wd / 2 - 0.08));
    if (z < 0) m.rotation.y = Math.PI;
    m.castShadow = true;
    inner.add(m);
  }
  return obj;
}

const DROP = 1.4; // the ring is this far above the arena floor

const WOOD = 0x8a6440, WOOD_EDGE = 0x5a3e24, LEG = 0x5a5e64;

/**
 * A barricade of folding tables: stacked two high on their long edges, a row each side, tops
 * facing out, legs folded flat. As tall as the box (no shoot-over cover, yusef
 * 2026-12-01), so it reads as a wall.
 */
function tableWall(k: Kit, b: Box) {
  const alongX = b.w >= b.d, len = Math.max(b.w, b.d), wid = Math.min(b.w, b.d);
  const each = b.h / 2;
  k.at(b.x, 0, b.z, alongX ? 0 : Math.PI / 2, () => {
    // Tables on both faces of the box (a front and a back row), so the wall is as thick as it blocks.
    for (const side of [-1, 1]) for (let i = 0; i < 2; i++) {
      const y = i * each, zz = side * (wid / 2 - 0.04);
      k.box(0, y, zz, len - i * 0.08, each - 0.02, 0.06, i ? shade(WOOD, 1.08) : WOOD, { mat: 'rough' });
      k.box(0, y + each - 0.04, zz, len - i * 0.08 + 0.02, 0.03, 0.08, WOOD_EDGE, { mat: 'rough' });
      for (const sx of [-1, 1]) k.box(sx * (len / 2 - 0.2), y + 0.06, zz - side * 0.07, 0.04, each - 0.14, 0.05, LEG, { mat: 'metal' }); // folded legs
    }
    k.box(0, b.h - 0.02, 0, len - 0.1, 0.04, wid - 0.1, 0x3a3a40, { mat: 'metal' }); // a lid of folded chairs between them
  });
}

/** Two tables leant together into a tent in the middle of the ring, a third snapped across the top. */
function tableTent(k: Kit, b: Box) {
  const alongX = b.w >= b.d, len = Math.max(b.w, b.d), wid = Math.min(b.w, b.d);
  const half = wid / 2, slope = Math.hypot(half, b.h), ang = Math.atan2(half, b.h);
  k.at(b.x, 0, b.z, alongX ? 0 : Math.PI / 2, () => {
    for (const s of [-1, 1]) {
      k.atR(0, 0, s * half, s * -ang, 0, 0, () => {
        k.box(0, 0, 0, len, slope, 0.06, s > 0 ? WOOD : shade(WOOD, 0.9), { mat: 'rough' });
        k.box(0, slope - 0.03, 0, len + 0.02, 0.03, 0.08, WOOD_EDGE, { mat: 'rough' });
        for (const sx of [-1, 1]) k.box(sx * (len / 2 - 0.2), 0.1, -s * 0.06, 0.04, slope - 0.3, 0.05, LEG, { mat: 'metal' });
      });
    }
    // The snapped table on top, its halves hanging off the ridge.
    k.box(-len * 0.2, b.h - 0.04, 0, len * 0.45, 0.05, wid * 0.7, shade(WOOD, 1.1), { mat: 'rough', rz: 0.25 });
    k.box(len * 0.22, b.h - 0.04, 0, len * 0.4, 0.05, wid * 0.7, shade(WOOD, 1.05), { mat: 'rough', rz: -0.3 });
    for (let i = 0; i < 6; i++) k.box((i - 2.5) * 0.14, b.h - 0.02, (i % 2 - 0.5) * 0.3, 0.1, 0.03, 0.05, 0xb8955e, { ry: i, mat: 'rough' });
  });
}

function ladder(k: Kit, b: Box) {
  // A steel A-frame, standing in the middle of the ring.
  const h = b.h, spread = b.d / 2 - 0.05, w = b.w - 0.1;
  for (const s of [-1, 1]) {
    k.atR(b.x, 0, b.z + s * spread * 0.5, s * 0.17, 0, 0, () => {
      for (const sx of [-1, 1]) k.box(sx * w / 2, 0, 0, 0.07, h, 0.07, 0xb8bcc4, { mat: 'metal' });
      for (let y = 0.35; y < h - 0.1; y += 0.34) k.box(0, y, 0, w, 0.05, 0.08, 0xd8dce4, { mat: 'metal' });
    });
  }
  k.box(b.x, h - 0.1, b.z, w + 0.1, 0.1, 0.25, 0x8a8e96, { mat: 'metal' });
}

/** Steel ring steps stood on end: a solid block as tall as the box, the stair profile on its sides. */
function steps(k: Kit, b: Box) {
  const alongX = b.w >= b.d, len = Math.max(b.w, b.d), wid = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, alongX ? 0 : Math.PI / 2, () => {
    k.box(0, 0, 0, len, b.h, wid, 0x2e2e34, { mat: 'satin' });
    // Treads, now vertical ribs up the front and back, and the padding on top.
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) k.box((i - 1) * len * 0.32, 0.08, s * (wid / 2 + 0.01), 0.06, b.h - 0.16, 0.02, 0xa8acb4, { mat: 'metal' });
    for (const s of [-1, 1]) {
      // The stair profile on each end.
      for (let i = 0; i < 3; i++) k.box(s * (len / 2 + 0.01), (b.h * (i + 1)) / 3 - 0.05, -wid / 2 + (wid * (i + 0.5)) / 3, 0.02, 0.05, wid / 3, 0xa8acb4, { mat: 'metal' });
    }
    k.box(0, b.h, 0, len + 0.04, 0.06, wid + 0.04, 0x1a1a1e, { mat: 'satin' });
  });
}

function chairs(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const n = Math.round(b.h / 0.11);
  for (let i = 0; i < n; i++) {
    const y = i * 0.11;
    k.at(b.x + (r() - 0.5) * 0.08, y, b.z + (r() - 0.5) * 0.08, (r() - 0.5) * 0.5, () => {
      k.box(0, 0, 0, b.w * 0.86, 0.05, b.d * 0.8, 0x7a7e86, { mat: 'metal' });
      k.box(0, 0.03, -b.d * 0.38, b.w * 0.86, 0.08, 0.04, 0x9a9ea6, { mat: 'metal' });
    });
  }
  // One chair thrown on top, upright.
  k.at(b.x, b.h, b.z, r() * 3, () => {
    k.box(0, 0.42, 0, 0.44, 0.04, 0.42, 0x8a8e96, { mat: 'metal' });
    k.box(0, 0.44, -0.2, 0.44, 0.42, 0.03, 0x8a8e96, { mat: 'metal' });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * 0.2, 0, sz * 0.18, 0.03, 0.44, 0.03, 0x5a5e64, { mat: 'metal' });
  });
}

function announce(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, b.h - 0.02, b.d, 0x111114, { mat: 'satin' });
  k.box(b.x, b.h - 0.04, b.z, b.w + 0.04, 0.04, b.d + 0.04, 0x2a2a30, { mat: 'satin' });
  k.box(b.x, b.h * 0.45, b.z + b.d / 2 + 0.01, b.w * 0.8, 0.3, 0.01, 0xd8b030, { mat: 'satin' }); // gold banner
  for (const s of [-0.9, 0, 0.9]) {
    k.box(b.x + s, b.h, b.z - 0.15, 0.5, 0.32, 0.05, 0x1a1a1e, { mat: 'satin', rx: -0.15 });
    k.box(b.x + s, b.h + 0.02, b.z - 0.13, 0.42, 0.25, 0.01, 0x6ab8ff, { mat: 'glow', rx: -0.15 });
    k.box(b.x + s, b.h, b.z + 0.15, 0.22, 0.04, 0.16, 0x2a2a30); // headset
  }
}

export const ring: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const r = rng(71);

  // The mat: white canvas, the logo in the middle, scuffs, a blue border band.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0xbdbcb8, [{ color: 0xaeada8, n: 2600, size: [1, 4], alpha: 0.35 }, { color: 0xcac9c4, n: 1600, size: [1, 3], alpha: 0.5 }], 41);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    g.strokeStyle = css(0x2a52c8, 0.9); g.lineWidth = (0.5 / W) * w;
    g.strokeRect(px(-hx + 0.6), pz(-hz + 0.6), px(hx - 0.6) - px(-hx + 0.6), pz(hz - 0.6) - pz(-hz + 0.6));
    // Logo: a big red star in a ring with the name.
    const cx = w / 2, cy = h / 2, R = (5 / W) * w;
    g.fillStyle = css(0x1a1a1e, 0.92); g.beginPath(); g.ellipse(cx, cy, R, R, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = css(0xd8b030); g.lineWidth = (0.3 / W) * w; g.beginPath(); g.ellipse(cx, cy, R * 0.92, R * 0.92, 0, 0, Math.PI * 2); g.stroke();
    g.fillStyle = css(0xd02a2a);
    g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i / 10) * Math.PI * 2, rr = i % 2 ? R * 0.28 : R * 0.68; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
    g.fill();
    g.fillStyle = css(0xf4f2ee); g.font = `900 ${Math.round(R * 0.28)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('SNIPEFIGHT', cx, cy + R * 0.78);
    // Scuffs and a few stains.
    const rr = rng(3);
    for (let i = 0; i < 50; i++) { g.fillStyle = `rgba(90,80,70,${0.05 + rr() * 0.1})`; g.beginPath(); g.ellipse(rr() * w, rr() * h, 8 + rr() * 30, 3 + rr() * 10, rr() * 3, 0, Math.PI * 2); g.fill(); }
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 0.8));
  // The apron skirt down to the arena floor, the floor itself, the ringside barrier.
  const skirt = canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = '#111116'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#d8b030'; g.font = '900 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('★ SNIPEFIGHT ★', w / 2, h / 2 + 2);
  }, [4, 1]);
  for (const [x, z, len, ry] of [[0, hz, W, 0], [0, -hz, W, Math.PI], [hx, 0, D, Math.PI / 2], [-hx, 0, D, -Math.PI / 2]] as const) {
    const t = skirt.clone(); t.needsUpdate = true; t.repeat.set(len / 9, 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, DROP), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
    m.position.set(x, -DROP / 2, z); m.rotation.y = ry;
    group.add(m);
  }
  group.add(floorMesh(260, 260, canvasTex(64, 64, (g, w, h) => speckle(g, w, h, 0x1a1a20, [{ color: 0x24242c, n: 200, size: [1, 3], alpha: 0.6 }], 2), [50, 50]), 0xffffff, 0.9, -DROP));
  for (const [x, z, w, d] of [[0, hz + 3.2, W + 6.8, 0.4], [0, -hz - 3.2, W + 6.8, 0.4], [hx + 3.2, 0, 0.4, D + 6.8], [-hx - 3.2, 0, 0.4, D + 6.8]] as const) {
    kit.box(x, -DROP, z, w, 1.1, d, 0x1a3a8a, { mat: 'satin' });
    kit.box(x, -DROP + 1.1, z, w + 0.05, 0.12, d + 0.12, 0x2a52c8, { mat: 'satin' });
  }

  // Corner posts and turnbuckles, and three ropes all round.
  const corners = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]] as const;
  for (const [x, z] of corners) {
    kit.cyl(x, -DROP, z, 0.14, DROP + 1.55, 0xc8ccd4, { seg: 12, mat: 'metal' });
    for (let i = 0; i < 3; i++) kit.box(x, 0.32 + i * 0.4, z, 0.36, 0.28, 0.36, ROPES[i], { mat: 'satin', ry: Math.PI / 4 });
    kit.sphere(x, 1.58, z, 0.16, 0xc8ccd4, { seg: 10, mat: 'metal' });
  }
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = corners[i], [x1, z1] = corners[(i + 1) % 4];
    const len = Math.hypot(x1 - x0, z1 - z0);
    for (let j = 0; j < 3; j++) kit.at((x0 + x1) / 2, 0.45 + j * 0.4, (z0 + z1) / 2, Math.atan2(-(z1 - z0), x1 - x0), () => kit.rod(0, 0, 0, 0.045, len, ROPES[j], { seg: 8, mat: 'satin' }));
  }

  // Cover.
  ctx.boxes('table', 'tablev').forEach((b) => tableWall(kit, b));
  ctx.boxes('tablepile').forEach((b) => tableTent(kit, b));
  for (const b of ctx.boxes('ladder')) { const s = ctx.sub(); ladder(s.kit, b); s.kit.flush(); ctx.occluder(s.obj, b, b.h); }
  ctx.boxes('steps').forEach((b) => steps(kit, b));
  ctx.boxes('chairs').forEach((b, i) => chairs(kit, b, 90 + i));
  ctx.boxes('announce').forEach((b) => announce(kit, b));

  // The stands: tiers of seats rising away from the ring on every side.
  const spots: { x: number; y: number; z: number; ph: number; face: number }[] = [];
  const tiers = low ? 6 : 9;
  for (let t = 0; t < tiers; t++) {
    const off = 6 + t * 1.25, y = -DROP + t * 0.65;
    for (const s of [-1, 1]) {
      for (let x = -hx - off + 1; x < hx + off - 1; x += low ? 1.1 : 0.85) if (s < 0 || t > 1) spots.push({ x: x + (r() - 0.5) * 0.3, y, z: s * (hz + off), ph: r() * 6, face: s < 0 ? 0 : Math.PI });
      for (let z = -hz - off + 1; z < hz + off - 1; z += low ? 1.1 : 0.85) {
        if (s < 0 && z > -6 && z < 6) continue; // the entrance ramp
        if (s > 0 && t <= 1) continue;
        spots.push({ x: s * (hx + off), y, z: z + (r() - 0.5) * 0.3, ph: r() * 6, face: s < 0 ? -Math.PI / 2 : Math.PI / 2 });
      }
    }
    kit.box(0, y - 0.65, -hz - off, W + off * 2, 0.65, 1.25, 0x22222a, { mat: 'satin', shadow: false });
    kit.box(0, y - 0.65, hz + off, W + off * 2, 0.65, 1.25, 0x22222a, { mat: 'satin', shadow: false });
    kit.box(hx + off, y - 0.65, 0, 1.25, 0.65, D + off * 2, 0x22222a, { mat: 'satin', shadow: false });
    for (const z of [-hz - off * 0.5 - 3, hz + off * 0.5 + 3]) kit.box(-hx - off, y - 0.65, z, 1.25, 0.65, D / 2 + off - 6, 0x22222a, { mat: 'satin', shadow: false });
  }
  const pg = (() => {
    const g = new THREE.Group(); const k = new Kit(g);
    k.box(0, 0, 0, 0.42, 0.85, 0.3, 0xffffff); k.sphere(0, 1.0, 0, 0.14, 0xffffff, { seg: 6 });
    const [m] = k.flush(); return m.geometry;
  })();
  const crowd = new THREE.InstancedMesh(pg, new THREE.MeshLambertMaterial({ color: 0xffffff }), spots.length);
  const shirts = [0x2a2a34, 0x8a2a2a, 0x9a9a9a, 0x2a4a8a, 0x5a5a5a, 0x8a7a4a, 0x1a1a22, 0xb85a2a];
  spots.forEach((_, i) => crowd.setColorAt(i, new THREE.Color(shirts[i % shirts.length]).multiplyScalar(0.5 + r() * 0.35)));
  group.add(crowd);

  // Entrance ramp and the big screen up the left.
  kit.box(-hx - 14, -DROP, 0, 20, 0.6, 5, 0x1a1a22, { mat: 'satin' });
  kit.box(-hx - 14, -DROP + 0.6, 0, 20, 0.02, 4.4, 0x2a2a6a, { mat: 'glossy' });
  for (const s of [-1, 1]) for (let x = -hx - 22; x < -hx - 5; x += 3) kit.box(x, -DROP + 0.6, s * 2.4, 0.25, 0.12, 0.25, 0xd8b030, { mat: 'glow' });
  const screenMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      void main(){
        vec2 p = vUv - 0.5; p.x *= 2.2;
        float a = atan(p.y, p.x), d = length(p);
        float star = step(d, 0.18 + 0.08 * cos(a * 5.0 + uTime));
        float rays = 0.5 + 0.5 * sin(a * 12.0 - uTime * 4.0);
        vec3 col = mix(vec3(0.05, 0.08, 0.25), vec3(0.85, 0.12, 0.12), rays * smoothstep(0.7, 0.1, d));
        col = mix(col, vec3(1.0, 0.82, 0.25), star);
        vec2 px = fract(vUv * vec2(160.0, 70.0));
        col *= 0.7 + 0.3 * step(0.2, px.x) * step(0.2, px.y);
        gl_FragColor = vec4(col, 1.0);
      }`,
    toneMapped: false,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(16, 7), screenMat);
  screen.position.set(-hx - 24, 4.6, 0);
  screen.rotation.y = Math.PI / 2;
  group.add(screen);
  kit.box(-hx - 24.3, -DROP, 0, 0.5, 9.8, 17, 0x111116, { mat: 'satin', shadow: false });

  // Ring lights: a bright pool on the mat, beams from the rig high above the stands.
  const ringPool = lightPool(0, 0, 16, 0xfff4e4, 0.12, 0.02);
  group.add(ringPool);
  const flashes = Array.from({ length: low ? 14 : 28 }, () => {
    const p = spots[Math.floor(r() * spots.length)];
    const s = glowSprite(p.x, p.y + 1.1, p.z, 1.4, 0xffffff, 0);
    group.add(s);
    return { s, t: r() * 4, p };
  });
  // Pyro: sparks shoot up either side of the ramp now and then.
  const pyro = Array.from({ length: low ? 20 : 40 }, (_, i) => {
    const s = glowSprite(0, 0, 0, 0.35, i % 2 ? 0xffc040 : 0xff6a20, 0);
    group.add(s);
    return { s, x: -hx - 5.5, z: (i % 2 ? 1 : -1) * 2.6, y0: -DROP + 0.6, vx: (r() - 0.5) * 1.5, vy: 6 + r() * 5, vz: (r() - 0.5) * 1.5, t: -1 };
  });

  // The Bull's two lanes. Before each charge his lane lights up, red chevrons running the way he
  // will, and the pyro at his end goes off: you have about two seconds to get clear.
  const LZ = BULL_Z * (W / 36); // the lanes, on a ring grown for more players too
  const lanes = [1, -1].map((side) => {
    const tex = canvasTex(256, 64, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,40,40,0.35)'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,90,60,0.95)';
      for (let i = 0; i < 4; i++) { const x = i * 64; g.beginPath(); g.moveTo(x + 8, 6); g.lineTo(x + 34, h / 2); g.lineTo(x + 8, h - 6); g.lineTo(x + 22, h - 6); g.lineTo(x + 48, h / 2); g.lineTo(x + 22, 6); g.closePath(); g.fill(); }
      g.fillStyle = 'rgba(255,220,200,0.9)'; g.fillRect(0, 0, w, 3); g.fillRect(0, h - 3, w, 3);
    }, [W / 4, 1]);
    tex.wrapS = THREE.RepeatWrapping;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, 1.9), mat);
    mesh.rotation.x = -Math.PI / 2;
    if (side < 0) mesh.rotation.z = Math.PI; // its chevrons point the way he runs on that lane
    mesh.position.set(0, 0.025, side * LZ);
    mesh.renderOrder = 3;
    group.add(mesh);
    const flare = glowSprite(-side * (hx + 0.4), 1.2, side * LZ, 4, 0xff3020, 0);
    const flare2 = glowSprite(side * (hx + 0.4), 1.2, side * LZ, 4, 0xff3020, 0); // a fight: they come in from both ends
    group.add(flare, flare2);
    return { side, tex, mat, flare, flare2 };
  });
  // The Bull and his tag partner, The Surge.
  const views: (ReturnType<typeof bull> & { m: MoverDef; i: number; was: string })[] = [];
  // The lighting rig: hidden up in the dark until it starts to go, then it falls and stays,
  // smoking and spitting sparks, with wreckage strewn round it.
  const rigs: { obj: THREE.Group; m: MoverDef; i: number; warn: THREE.Mesh; scorch: THREE.Mesh; down: boolean; nextSpark: number }[] = [];
  const sparkPool = Array.from({ length: low ? 70 : 140 }, (_, i) => {
    const sp = glowSprite(0, 0, 0, 0.22, i % 3 ? 0xffd27a : 0xfff4d0, 0);
    sp.visible = false;
    group.add(sp);
    return { s: sp, life: -1, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  });
  let sparkI = 0;
  const spark = (x: number, y: number, z: number, speed: number, up: number) => {
    const sp = sparkPool[sparkI++ % sparkPool.length];
    const a = r() * Math.PI * 2;
    sp.life = 0; sp.max = 0.5 + r() * 0.7; sp.x = x; sp.y = y; sp.z = z;
    sp.vx = Math.cos(a) * speed * (0.3 + r()); sp.vz = Math.sin(a) * speed * (0.3 + r()); sp.vy = up * (0.4 + r());
  };
  // Wreckage: chunks of steel, glass and lamp housings thrown out on impact, left lying on the mat.
  const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
  const debrisMats = [0x2a2a30, 0xa8acb4, 0x16161a, 0xc8202c].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: c === 0xa8acb4 ? 0.7 : 0.1 }));
  const debris = Array.from({ length: low ? 40 : 90 }, (_, i) => {
    const m = new THREE.Mesh(debrisGeo, debrisMats[i % debrisMats.length]);
    m.visible = false;
    m.castShadow = !low;
    group.add(m);
    return { m, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, live: false };
  });
  let debrisI = 0;
  const scorchTex = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(10,8,8,0.9)'); gr.addColorStop(0.6, 'rgba(20,14,12,0.5)'); gr.addColorStop(1, 'rgba(20,14,12,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  let flicker = 0; // the ring lights stutter as the rig comes down
  const mover = (m: MoverDef, i: number) => {
    if (m.kind === 'truss') {
      const obj = trussSection(m.len, m.wid);
      obj.visible = false;
      const warn = new THREE.Mesh(new THREE.PlaneGeometry(m.len + 0.6, m.wid + 0.6), new THREE.MeshBasicMaterial({ color: 0xff2a20, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
      warn.rotation.x = -Math.PI / 2;
      warn.renderOrder = 3;
      const scorch = new THREE.Mesh(new THREE.PlaneGeometry(m.len + 2.4, m.wid + 2.4), new THREE.MeshBasicMaterial({ map: scorchTex, transparent: true, opacity: 0, depthWrite: false }));
      scorch.rotation.x = -Math.PI / 2;
      scorch.renderOrder = 2;
      group.add(warn, scorch);
      rigs.push({ obj, m, i, warn, scorch, down: false, nextSpark: 0 });
      return obj;
    }
    if (m.kind !== 'bull') return new THREE.Group();
    const v = { ...bull(m.variant ?? 0), m, i, was: 'off' };
    views.push(v);
    return v.obj;
  };
  // The card girl, there while the round starts.
  const girl = cardGirl();
  group.add(girl.obj, girl.card);
  girl.obj.visible = girl.card.visible = false;
  // Dead center of the ring (the table tent there is gone, yusef 2026-12-03); she walks out the +z side, across the lane long before anyone charges it.
  const G = { x0: 0, show: 200, toss: 236, release: 222, land: 75, walk: 1.2, scale: 1.25 };
  const cardTo = { x: G.x0 - 5, z: hz + 4.5 };
  girl.obj.scale.setScalar(G.scale);
  girl.card.scale.setScalar(G.scale);

  /** The act on the mat now, or the next one if it comes through the ropes within WARN s: how long until it does, its lane, and whether it's a fight. */
  const nextAct = (phase: number) => {
    for (const a of RING_SHOW) {
      if (a.t + (a.fight ? FIGHT.out : RUN_TICKS) < phase) continue;
      if (a.t - WARN * 60 > phase) break;
      return { secs: Math.max(0, (a.t - phase) / 60), side: a.z > 0 ? 1 : -1, fight: a.fight };
    }
    return null;
  };

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  let nextPyro = 2, lastWarn = 0, slam = 0, rumbleNow = 0, dustT = 0, dustI = 0;
  const dustMat = () => new THREE.SpriteMaterial({ map: softGlow(), color: 0x6a5e52, transparent: true, opacity: 0, depthWrite: false });
  const dust = Array.from({ length: low ? 40 : 80 }, () => {
    const sp = new THREE.Sprite(dustMat());
    sp.visible = false;
    group.add(sp);
    return { s: sp, life: -1, x: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  });
  return {
    mover,
    rumble: () => rumbleNow,
    look: { bg: 0x08080c, fog: [0x0c0c14, 50, 120], hemi: [0xd8d8ff, 0x2a2a34, 1.1], sun: [0xfff6ea, 2.8], sunPos: [-4, 34, 6], exposure: 1.0, fpsBg: 0x10101a },
    update: (f) => {
      const t = f.time;
      screenMat.uniforms.uTime.value = t;
      spots.forEach((p, i) => {
        const hop = Math.max(0, Math.sin(t * 5 + p.ph)) * (Math.sin(t * 0.3 + p.ph) > 0.4 ? 0.22 : 0.03);
        v.set(p.x, p.y + hop, p.z);
        q.setFromAxisAngle(up, p.face);
        crowd.setMatrixAt(i, m4.compose(v, q, sc));
      });
      crowd.instanceMatrix.needsUpdate = true;
      for (const fl of flashes) {
        fl.t -= f.dt;
        if (fl.t <= 0) { fl.t = 0.5 + r() * 5; const p = spots[Math.floor(r() * spots.length)]; fl.s.position.set(p.x, p.y + 1.15, p.z); }
        (fl.s.material as THREE.SpriteMaterial).opacity = fl.t > 0.45 ? 0 : fl.t > 0.38 ? 1 : 0;
      }
      // The wrestlers: hidden off the mat, a pumping sprint on it, and now and then a fight; a lane flashes before one comes.
      let anyOnMat = false, phase = -1;
      for (const b of views) {
        const now = f.movers?.[b.i];
        if (now?.kind === b.m.kind) b.m = now; // re-timed each round
        phase = moverPhase(b.m, f.tick);
        const at = moverAt(b.m, f.tick);
        const ps = ringPose(b.m.variant ?? 0, phase);
        const show = ps.pose === 'thrown' ? Math.abs(at.x) < hx + 9 : ps.pose !== 'off' && Math.abs(at.x) < hx + 1.2;
        b.obj.visible = show;
        const pose = show ? ps.pose : 'off';
        if (pose !== 'off') anyOnMat = true;
        if (pose === 'run' && b.was === 'off') slam = Math.max(slam, 0.85); // he bursts through the ropes
        if (pose === 'clash' && b.was === 'run') slam = 1; // they collide
        if (pose === 'off' && b.was === 'thrown') slam = Math.max(slam, 0.9); // he lands in the crowd
        b.was = pose;
        if (pose === 'off') continue;
        const d = (ps as { d: number }).d, k = (ps as { k?: number }).k ?? 0;
        // Reset to the charge, then shape the pose.
        b.obj.rotation.set(0, d > 0 ? 0 : Math.PI, 0);
        b.obj.position.y = 0;
        b.body.rotation.set(0, 0, -1.0);
        const run = f.time * 24;
        const charging = pose === 'run' || pose === 'thrown';
        b.ram.visible = pose === 'run';
        b.aura.visible = pose !== 'flex';
        if (pose === 'run') {
          // A flat-out charge: legs a blur, arms swept back, the whole body driving forward.
          b.legs.forEach((l, j) => { l.rotation.z = Math.sin(run + j * Math.PI) * 1.15; });
          b.arms.forEach((a, j) => { a.rotation.z = 1.05 + Math.sin(run + j * Math.PI) * 0.35; });
          b.body.position.y = 1.0 + Math.abs(Math.sin(run)) * 0.1;
          b.body.rotation.x = Math.sin(run) * 0.08; // shoulders roll with each stride
        } else if (pose === 'clash') {
          // Locked up head to head: legs braced wide, arms round the other's shoulders, straining.
          const strain = Math.sin(f.time * 55) * 0.03;
          b.legs.forEach((l, j) => { l.rotation.z = (j ? 0.55 : -0.35) + strain; });
          b.arms.forEach((a) => { a.rotation.z = 1.9 + strain * 3; });
          b.body.rotation.z = -0.75 + strain;
          b.body.position.y = 0.92;
        } else if (pose === 'lift') {
          const up = (ps as { up: boolean }).up;
          if (up) {
            // Hoisted: tipped over on his back above the winner's head, kicking.
            b.obj.rotation.z = 1.57 * k;
            b.obj.position.y = 2.3 * k;
            b.obj.position.x += d * 1.1 * k; // he tips round his feet: this keeps him across the winner's hands
            b.legs.forEach((l, j) => { l.rotation.z = Math.sin(f.time * 30 + j * Math.PI) * 0.6; });
            b.arms.forEach((a, j) => { a.rotation.z = 2.4 + Math.sin(f.time * 26 + j) * 0.5; });
            b.body.rotation.z = -0.2;
            b.body.position.y = 1.0;
          } else {
            // The press: standing up straight, arms driving overhead.
            b.body.rotation.z = -0.75 + 0.85 * k;
            b.body.position.y = 0.92 + 0.12 * k;
            b.legs.forEach((l, j) => { l.rotation.z = (j ? 0.5 : -0.3) * (1 - k); });
            b.arms.forEach((a) => { a.rotation.z = 1.9 + 1.2 * k; });
          }
        } else if (pose === 'thrown') {
          // Hurled down the lane: up and out over the ropes, cartwheeling, into the crowd.
          const y = 2.3 * (1 - k) + -DROP * k + 4.5 * k * (1 - k);
          b.obj.position.y = y;
          b.obj.position.x += d * 1.1 * (1 - k);
          b.obj.rotation.z = 1.57 + k * Math.PI * 3;
          b.legs.forEach((l, j) => { l.rotation.z = (j ? 0.7 : -0.5); });
          b.arms.forEach((a, j) => { a.rotation.z = j ? 2.8 : 0.4; });
          b.body.rotation.z = -0.2;
          b.body.position.y = 1.0;
        } else if (pose === 'flex') {
          // Plays to the crowd: up straight, a double biceps, a stomp in time.
          const beat = Math.sin(f.time * 9);
          b.body.rotation.z = 0.08;
          b.body.position.y = 1.02 + Math.max(0, beat) * 0.05;
          b.legs.forEach((l, j) => { l.rotation.z = (j ? 0.12 : -0.12); });
          b.arms.forEach((a) => { a.rotation.z = 2.5 + beat * 0.25; });
          b.obj.rotation.y += Math.sin(f.time * 2.2) * 0.6; // turning to each side of the crowd
        }
        (b.aura.material as THREE.SpriteMaterial).opacity = (pose === 'clash' ? 0.5 : 0.75) + 0.25 * Math.sin(f.time * 40);
        b.aura.scale.setScalar(3 + 0.4 * Math.sin(f.time * 31));
        (b.ram.material as THREE.MeshBasicMaterial).opacity = 0.24 + 0.12 * Math.sin(f.time * 47);
        for (const st of b.streaks) {
          const u = (f.time * 3.2 + st.userData.ph) % 1; // each streak slides back and fades out
          st.scale.x = st.userData.len;
          st.position.set(-0.2 - u * 3 - st.userData.len / 2, st.userData.y, st.userData.z);
          st.visible = charging && u < 0.85;
        }
        // Dust kicked up behind him as he runs, and a burst when they collide.
        if (pose === 'run' || (pose === 'clash' && k < 0.15)) {
          dustT -= f.dt;
          while (dustT <= 0) {
            dustT += pose === 'clash' ? 0.008 : 0.025;
            const dd = dust[dustI++ % dust.length];
            dd.life = 0;
            dd.x = at.x - d * 0.5 + (r() - 0.5) * 0.4; dd.z = at.z + (r() - 0.5) * 1.2;
            dd.vx = -d * (1 + r() * 2) + (r() - 0.5); dd.vz = (r() - 0.5) * (pose === 'clash' ? 5 : 2.4); dd.vy = 0.6 + r() * 1.2;
          }
        }
      }
      // The lighting rig: it sways and sparks up above while the mat under it flashes, then the
      // whole thing comes down piece by piece: sparks, smoke, flying wreckage, the lights stuttering.
      let anyRigUp = false;
      for (const g of rigs) {
        const now = f.movers?.[g.i];
        if (now?.kind === g.m.kind) g.m = now;
        const ks = g.m.keys!, land = ks[2], p = moverPhase(g.m, f.tick), hit = land.t;
        const warnK = (p - (hit - RIG.warn)) / RIG.warn; // 0..1 through the warning
        const shown = warnK >= 0;
        g.obj.visible = shown;
        const down = p >= hit;
        const half = Math.max(g.m.len, g.m.wid) / 2, alongX = g.m.len >= g.m.wid;
        const along = () => (r() - 0.5) * 2 * half;
        if (down && !g.down && p - hit < 30) {
          // Impact.
          slam = 1; flicker = Math.max(flicker, 1.4);
          for (let i = 0; i < 22; i++) { const dd = dust[dustI++ % dust.length]; const u = along(); dd.life = 0; dd.x = land.x + (alongX ? u : (r() - 0.5) * 1.4); dd.z = land.z + (alongX ? (r() - 0.5) * 1.4 : u); dd.vx = (dd.x - land.x) * 1.5 + (r() - 0.5) * 3; dd.vz = (dd.z - land.z) * 1.5 + (r() - 0.5) * 3; dd.vy = 0.8 + r() * 2.2; }
          for (let i = 0; i < (low ? 20 : 40); i++) { const u = along(); spark(land.x + (alongX ? u : 0), 0.3 + r(), land.z + (alongX ? 0 : u), 7, 7); }
          for (let i = 0; i < (low ? 8 : 16); i++) {
            const d = debris[debrisI++ % debris.length], u = along();
            d.live = true; d.m.visible = true;
            d.x = land.x + (alongX ? u : 0); d.z = land.z + (alongX ? 0 : u); d.y = 0.6 + r();
            const a = r() * Math.PI * 2, sp = 2 + r() * 5;
            d.vx = Math.cos(a) * sp; d.vz = Math.sin(a) * sp; d.vy = 2 + r() * 4; d.spin = (r() - 0.5) * 20;
            const sz = 0.08 + r() * 0.22;
            d.m.scale.set(sz * (1 + r() * 2), sz * 0.5, sz);
          }
        }
        g.down = down;
        (g.warn.material as THREE.MeshBasicMaterial).opacity = shown && !down ? 0.25 + 0.3 * Math.max(0, Math.sin(f.time * (8 + warnK * 18))) : 0;
        g.warn.position.set(land.x, 0.03, land.z);
        (g.scorch.material as THREE.MeshBasicMaterial).opacity = down ? 0.75 : 0;
        g.scorch.position.set(land.x, 0.025, land.z);
        if (!shown) continue;
        g.obj.position.set(land.x, 0, land.z);
        g.obj.rotation.set(0, 0, 0);
        if (down) {
          g.obj.rotation.set(0, (g.m.variant! % 2 ? 1 : -1) * 0.04, (g.m.variant! % 2 ? 1 : -1) * 0.03); // lies where it fell, a little askew
          // Torn cables: a shower of sparks now and then for the rest of the round.
          g.nextSpark -= f.dt;
          if (g.nextSpark <= 0) {
            g.nextSpark = 0.8 + r() * 2.5;
            const u = along(), n = 4 + Math.floor(r() * 6);
            for (let i = 0; i < n; i++) spark(land.x + (alongX ? u : 0), RIG.h, land.z + (alongX ? 0 : u), 1.6, 3);
            if (r() < 0.5) { const dd = dust[dustI++ % dust.length]; dd.life = 0; dd.x = land.x + (alongX ? u : 0); dd.z = land.z + (alongX ? 0 : u); dd.vx = 0.3; dd.vz = 0.2; dd.vy = 1.6; }
          }
          continue;
        }
        anyRigUp = true;
        const fall = (p - (hit - RIG.drop)) / RIG.drop;
        const tip = (g.m.variant! % 2 ? 1 : -1);
        if (fall < 0) {
          // Hanging, creaking: a sway that grows, one end slipping, sparks raining off it.
          g.obj.position.y = RIG.hang;
          g.obj.rotation.x = Math.sin(f.time * 3.1 + g.i) * 0.05 * warnK;
          g.obj.rotation.z = tip * 0.12 * warnK * warnK;
          if (r() < 0.05 + warnK * 0.25) { const u = along(); spark(land.x + (alongX ? u : 0), RIG.hang, land.z + (alongX ? 0 : u), 0.8, 0.5); }
        } else {
          g.obj.position.y = RIG.hang * (1 - fall * fall);
          g.obj.rotation.z = tip * 0.12 * (1 - fall);
        }
      }
      if (anyRigUp) flicker = Math.max(flicker, 0.25);
      for (const sp of sparkPool) {
        if (sp.life < 0) continue;
        sp.life += f.dt;
        sp.vy -= 14 * f.dt;
        sp.x += sp.vx * f.dt; sp.y += sp.vy * f.dt; sp.z += sp.vz * f.dt;
        if (sp.y < 0.05) { sp.y = 0.05; sp.vy *= -0.35; sp.vx *= 0.6; sp.vz *= 0.6; }
        if (sp.life > sp.max) { sp.life = -1; sp.s.visible = false; continue; }
        sp.s.visible = true;
        sp.s.position.set(sp.x, sp.y, sp.z);
        (sp.s.material as THREE.SpriteMaterial).opacity = 1 - sp.life / sp.max;
      }
      for (const d of debris) {
        if (!d.live) continue;
        d.vy -= 14 * f.dt;
        d.x += d.vx * f.dt; d.y += d.vy * f.dt; d.z += d.vz * f.dt;
        d.m.rotation.x += d.spin * f.dt; d.m.rotation.y += d.spin * 0.7 * f.dt;
        if (d.y < 0.03) { d.y = 0.03; d.vy *= -0.3; d.vx *= 0.5; d.vz *= 0.5; d.spin *= 0.5; if (Math.abs(d.vy) < 0.4) { d.vy = 0; d.vx = 0; d.vz = 0; d.spin = 0; d.m.rotation.x = 0; } }
        d.m.position.set(d.x, d.y, d.z);
      }
      // A new round: the rig is back up, the wreckage swept away.
      if (rigs.length && !rigs.some((g) => g.obj.visible)) for (const d of debris) if (d.live) { d.live = false; d.m.visible = false; }
      flicker = Math.max(0, flicker - f.dt);
      (ringPool.material as THREE.MeshBasicMaterial).opacity = 0.12 * (flicker > 0 ? (Math.sin(f.time * 47) * Math.sin(f.time * 13) > 0 ? 0.35 : 1.15) : 1);
      // The card girl: shows the card round while the round starts, tosses it into the crowd, strolls out.
      if (phase >= 0) {
        const p = phase, end = G.toss + ((hz + 0.8) / G.walk) * 60;
        const on = p < end;
        girl.obj.visible = on;
        const oz = p < G.toss ? 0 : Math.min(hz + 0.8, ((p - G.toss) / 60) * G.walk);
        girl.obj.position.set(G.x0, 0, oz);
        girl.hips.rotation.set(0, 0, 0);
        girl.hips.position.y = 0.92;
        girl.torso.rotation.set(0, 0, 0);
        const armsUp = (lift: number) => girl.arms.forEach((a, j) => { a.rotation.set((j ? -1 : 1) * (Math.PI - 0.38) * lift + (j ? -1 : 1) * 0.12 * (1 - lift), 0, 0); });
        if (p < G.toss) {
          // Card overhead, turning slowly to show it round, a sway in the hips.
          girl.obj.rotation.y = Math.PI / 4 + Math.sin(p / 60 * 1.5) * 1.1;
          girl.hips.rotation.x = Math.sin(t * 3) * 0.06;
          girl.legs.forEach((l, j) => { l.rotation.set(0, 0, j ? 0.08 : -0.04); });
          if (p < G.show) armsUp(1);
          else {
            // The toss: a dip back, then both arms sweep it up and away.
            const k = (p - G.show) / (G.toss - G.show);
            girl.torso.rotation.z = k < 0.5 ? 0.2 * k * 2 : 0.2 - 0.5 * (k - 0.5) * 2;
            girl.arms.forEach((a, j) => { a.rotation.set((j ? -1 : 1) * (Math.PI - 0.38) * (k < 0.6 ? 1 : 1 - (k - 0.6) * 1.2), 0, k < 0.6 ? 0.4 * k : -0.6 * (k - 0.6) / 0.4); });
          }
        } else {
          // A slow walk out to the ropes, a little wave to the crowd on the way, a duck through at the end.
          girl.obj.rotation.y = -Math.PI / 2;
          const step = t * 5.5;
          girl.legs.forEach((l, j) => { l.rotation.set(0, 0, Math.sin(step + j * Math.PI) * 0.4); });
          girl.hips.rotation.x = Math.sin(step) * 0.1;
          girl.hips.position.y = 0.92 + Math.abs(Math.cos(step)) * 0.02;
          girl.arms.forEach((a, j) => { a.rotation.set((j ? -1 : 1) * 0.12, 0, Math.sin(step + (j ? 0 : Math.PI)) * 0.3); });
          if (Math.sin(t * 0.9) > 0.55) girl.arms[1].rotation.set(-2.6 - Math.sin(t * 9) * 0.25, 0, 0); // a wave
          const duck = Math.max(0, 1 - (hz - oz) / 1.2);
          girl.torso.rotation.z = -0.9 * duck;
          girl.hips.position.y -= 0.25 * duck;
        }
        // The card: in her hands, then flying off end over end into the crowd.
        const fly = (p - G.release) / G.land;
        girl.card.visible = on && fly < 1;
        if (fly < 0) {
          const yaw = girl.obj.rotation.y;
          girl.card.position.set(G.x0, 2.2 * G.scale, oz); // her hands hold its bottom edge
          girl.card.rotation.set(0, yaw, 0);
        } else if (fly < 1) {
          girl.card.position.set(G.x0 + (cardTo.x - G.x0) * fly, 2.6 + fly * 3.4 - fly * fly * (3.4 + 2.6 + DROP) + fly * (1 - fly) * 2, cardTo.z * fly);
          girl.card.rotation.set(fly * 9, Math.PI / 4 + fly * 5, fly * 4);
        }
      }
      if (views.length) {
        for (const d of dust) {
          if (d.life < 0) continue;
          d.life += f.dt;
          const k = d.life / 0.8;
          if (k >= 1) { d.life = -1; d.s.visible = false; continue; }
          d.s.visible = true;
          d.s.position.set(d.x + d.vx * d.life, 0.15 + d.vy * d.life, d.z + d.vz * d.life);
          d.s.scale.setScalar(0.5 + k * 1.6);
          (d.s.material as THREE.SpriteMaterial).opacity = 0.7 * (1 - k);
        }
        // The ground shakes while he's on the mat, and hard as he comes through the ropes.
        slam = Math.max(0, slam - f.dt * 2.5);
        rumbleNow = anyOnMat ? Math.max(0.5, slam) : slam; // the rig coming down shakes it too
        const next = phase >= 0 ? nextAct(phase) : null;
        for (const l of lanes) {
          const on = next && next.side === l.side ? next : null;
          // Warning: a pulse that quickens as he gets close; while he runs, a steady glow.
          const pulse = on ? (on.secs > 0 ? 0.45 + 0.45 * Math.sin(f.time * (10 + (WARN - on.secs) * 8)) : 0.55) : 0;
          l.mat.opacity += (pulse - l.mat.opacity) * Math.min(1, f.dt * 14);
          if (!on?.fight) l.tex.offset.x = -f.time * 1.5; // a fight comes from both ends: the chevrons hold still
          const flare = on && on.secs > 0 ? 0.6 + 0.4 * Math.sin(f.time * 20) : 0;
          (l.flare.material as THREE.SpriteMaterial).opacity = flare;
          (l.flare2.material as THREE.SpriteMaterial).opacity = on?.fight ? flare : 0;
        }
        // Pyro at his end of the ring as the warning starts (both ends for a fight).
        if (next && next.secs > 0 && t - lastWarn > 3) {
          lastWarn = t;
          pyro.forEach((p, i) => {
            const end = next.fight && i % 2 ? 1 : -1;
            p.t = r() * 0.3; p.vy = 6 + r() * 5; p.vx = (r() - 0.5) * 1.5; p.vz = (r() - 0.5) * 1.5; p.x = end * next.side * (hx + 0.6); p.z = next.side * LZ + (r() - 0.5) * 2; p.y0 = 0; p.s.position.set(p.x, 0, p.z);
          });
        }
      }
      nextPyro -= f.dt;
      if (nextPyro <= 0) { nextPyro = 7 + r() * 6; for (const p of pyro) { p.t = r() * 0.4; p.vy = 6 + r() * 5; p.vx = (r() - 0.5) * 1.5; p.vz = (r() - 0.5) * 1.5; p.x = -hx - 5.5; p.z = (pyro.indexOf(p) % 2 ? 1 : -1) * 2.6; p.y0 = -DROP + 0.6; p.s.position.set(p.x, p.y0, p.z); } }
      for (const p of pyro) {
        if (p.t < 0) continue;
        p.t += f.dt;
        const tt = p.t;
        p.s.position.set(p.x + p.vx * tt, p.y0 + p.vy * tt - 4.9 * tt * tt, p.z + p.vz * tt);
        (p.s.material as THREE.SpriteMaterial).opacity = tt < 1.6 ? 1 - tt / 1.6 : 0;
        if (tt > 1.6) p.t = -1;
      }
    },
  };
};


