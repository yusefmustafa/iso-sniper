import * as THREE from 'three';
import { moverAt } from '../../sim/arena';
import { HIGHWAY_SPEED } from '../../sim/maps';
import type { Box, MoverDef } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, softGlow, speckle } from './kit';
import { carBody, wheelZ } from './props';
import type { ThemeFn } from './theme';

/**
 * Highway: an interstate pile-up at dusk (yusef 2026-12-04: "more like an interstate accident with
 * some cars speeding by"). The middle lanes are a wreck field: a semi jackknifed across them with its
 * cab folded toward the traffic, a car on its roof and burning, a rear-ender crumpled into the pile,
 * pallets spilled from the trailer, glass, gouges and skid marks everywhere. Traffic still tears down
 * both outer lanes (sim/maps.ts), telegraphed by its headlights washing down the lane and glaring at
 * the edge it comes in from. Across the median the other carriageway streams by, fire, police and an
 * ambulance hold both ends, flares sputter on the asphalt.
 */

const CAR_COLORS = [0xc83a30, 0x2f5fa8, 0xe8e4dc, 0x3a3d44, 0xd8a030, 0x4a8a5a, 0x8a2a4a, 0x9aa0a8];

function jersey(k: Kit, b: Box) {
  // A concrete median barrier: wide foot, sloped face, narrow top.
  const len = b.w;
  k.box(b.x, 0, b.z, len, 0.22, b.d, 0xb4b0a6, { mat: 'rough' });
  k.box(b.x, 0.22, b.z, len, 0.3, b.d * 0.72, 0xbcb8ae, { mat: 'rough' });
  k.box(b.x, 0.52, b.z, len, b.h - 0.52, b.d * 0.42, 0xc4c0b6, { mat: 'rough' });
  for (let x = -len / 2 + 0.6; x < len / 2; x += 1.6) {
    k.box(b.x + x, 0.62, b.z - b.d * 0.22, 0.16, 0.08, 0.02, 0xffc020, { mat: 'glow' });
    k.box(b.x + x, 0.62, b.z + b.d * 0.22, 0.16, 0.08, 0.02, 0xffc020, { mat: 'glow' });
  }
  for (let x = -len / 2 + 1.25; x < len / 2; x += 2.5) k.box(b.x + x, 0, b.z, 0.03, b.h - 0.01, b.d * 0.76, 0x8a867e, { mat: 'rough' });
}

function car(k: Kit, len: number, wid: number, variant: number, wreck: boolean) {
  carBody(k, len, wid, CAR_COLORS[variant % CAR_COLORS.length], { wreck, tall: wreck ? 1.35 : 1 });
}

/** A semi: cab at +x, a long box trailer. */
function semi(k: Kit, len: number, wid: number, variant: number) {
  const cab = [0xc8302a, 0x2f5fa8, 0xe8e4dc][variant % 3];
  k.box(len * 0.36, 0.45, 0, len * 0.26, 1.7, wid * 0.94, cab, { mat: 'glossy' });
  k.box(len * 0.49, 1.25, 0, 0.06, 0.7, wid * 0.8, 0x1c2633, { mat: 'glossy' });
  k.box(len * 0.26, 0.5, wid * 0.45, 0.12, 2.0, 0.12, 0xb0b4b8, { mat: 'metal' }); // stacks
  k.box(len * 0.26, 0.5, -wid * 0.45, 0.12, 2.0, 0.12, 0xb0b4b8, { mat: 'metal' });
  k.box(-len * 0.14, 0.5, 0, len * 0.7, 2.1, wid, 0xdcdad4, { mat: 'satin' }); // trailer
  k.box(-len * 0.14, 1.3, -wid / 2 - 0.01, len * 0.62, 0.5, 0.02, 0xd8a030, { mat: 'satin' });
  k.box(-len * 0.14, 1.3, wid / 2 + 0.01, len * 0.62, 0.5, 0.02, 0xd8a030, { mat: 'satin' });
  for (const sz of [-1, 1]) {
    k.box(len / 2 - 0.02, 0.65, sz * wid * 0.34, 0.05, 0.16, 0.34, 0xfff4d8, { mat: 'glow' });
    k.box(-len / 2 + 0.02, 0.8, sz * wid * 0.38, 0.05, 0.14, 0.2, 0xd02028, { mat: 'glow' });
    for (const x of [len * 0.38, -len * 0.32, -len * 0.42]) wheelZ(k, x, 0.45, sz * (wid / 2 - 0.12), 0.45, 0.3);
  }
}

function cone(k: Kit, x: number, z: number) {
  k.box(x, 0, z, 0.36, 0.04, 0.36, 0x2a2a2a);
  k.cone(x, 0.04, z, 0.13, 0.55, 0xf06a1a, { seg: 10, mat: 'satin' });
  k.cyl(x, 0.24, z, 0.085, 0.1, 0xf4f4f4, { seg: 10, r2: 0.07 });
}


/** A semi cab on its own (the jackknifed one): nose at +x, centered, `len` nose to back. */
function cabOnly(k: Kit, len: number, wid: number, h: number) {
  const red = 0xb8282a;
  k.box(0.1, 0.5, 0, len * 0.8, h - 0.75, wid * 0.94, red, { mat: 'glossy' }); // cab body
  k.box(len * 0.42, 0.45, 0, len * 0.18, 0.75, wid * 0.9, shade2(red), { mat: 'glossy' }); // the hood, shoved up
  k.box(len * 0.5 - 0.02, 0.35, 0, 0.08, 0.7, wid * 0.8, 0x2a2b2e, { mat: 'metal' }); // grille, bent
  k.box(len * 0.48, 0.18, 0, 0.18, 0.22, wid * 0.98, 0x8a8e94, { mat: 'metal', ry: 0.12 }); // the bumper, twisted
  k.box(len * 0.3, h - 1.15, 0, 0.06, 0.7, wid * 0.82, 0x101820, { mat: 'glossy', rz: 0.12 }); // windshield, spidered
  k.box(-len * 0.3, h - 0.25, 0, len * 0.3, 0.25, wid * 0.9, red, { mat: 'glossy' }); // the sleeper roof
  for (const sz of [-1, 1]) {
    k.box(-len * 0.38, 0.5, sz * wid * 0.47, 0.12, h - 0.2, 0.12, 0xb0b4b8, { mat: 'metal' }); // stacks
    wheelZ(k, len * 0.28, 0.48, sz * (wid / 2 - 0.12), 0.48, 0.32);
    wheelZ(k, -len * 0.3, 0.48, sz * (wid / 2 - 0.12), 0.48, 0.32);
    k.box(len * 0.5, 0.75, sz * wid * 0.36, 0.05, 0.16, 0.34, 0xfff4d8, { mat: 'glow' }); // headlights still on
  }
}
const shade2 = (c: number) => new THREE.Color(c).multiplyScalar(0.8).getHex();

/** The jackknifed trailer, its front at -x, rear doors at +x swung open flat against its sides, its -z side split open near the front. */
function trailer(k: Kit, len: number, wid: number, h: number) {
  k.box(0, 0.95, 0, len, h - 0.95, wid, 0xe6e4de, { mat: 'satin' }); // the box
  k.box(0, h - 0.04, 0, len + 0.04, 0.06, wid + 0.04, 0xb8b6b0, { mat: 'satin' });
  for (const sz of [-1, 1]) {
    // A freight line's stripe, the box scraped and dented along the side that hit the barrier.
    k.box(-0.2, 1.25, sz * (wid / 2 + 0.01), len * 0.78, 0.9, 0.02, 0x2f6fb8, { mat: 'satin' });
    k.box(-0.2, 2.2, sz * (wid / 2 + 0.01), len * 0.78, 0.08, 0.02, 0xd8a030, { mat: 'satin' });
    for (let x = -len / 2 + 0.6; x < len / 2; x += 0.9) k.box(x, 0.95, sz * (wid / 2 + 0.005), 0.05, h - 0.95, 0.02, 0xc8c6c0, { mat: 'satin' }); // ribs
    k.box(-len / 2 + 0.6, 0.15, sz * (wid / 2 - 0.1), 0.15, 0.8, 0.15, 0x6a6e74, { mat: 'metal' }); // landing gear
    for (const x of [len / 2 - 1.0, len / 2 - 2.1]) wheelZ(k, x, 0.48, sz * (wid / 2 - 0.16), 0.48, 0.34);
    // Its rear door, swung all the way round and hanging against the side.
    k.box(len / 2 - 0.62, 0.98, sz * (wid / 2 + 0.06), 1.2, h - 1.05, 0.05, 0xdcdad4, { mat: 'satin' });
    k.box(len / 2 + 0.01, 1.2, sz * wid * 0.38, 0.03, 0.16, 0.22, 0xd02028, { mat: 'glow' });
  }
  k.box(0, 0.62, 0, len - 0.4, 0.33, wid * 0.7, 0x2a2b2e, { mat: 'metal' }); // the frame under it
  k.box(len / 2 - 0.05, 0.95, 0, 0.04, h - 1.0, wid - 0.16, 0x262422, { mat: 'rough' }); // the dark open back
  k.box(len / 2 - 0.5, 0.95, 0, 0.9, 0.9, wid * 0.7, 0xa87a4a, { mat: 'rough' }); // what's left of the load, tipped toward the doors
  // The split: torn skin, dark inside, a box hanging out.
  k.box(-len / 2 + 1.7, 1.05, -wid / 2 - 0.015, 1.5, 1.5, 0.03, 0x1e1c1a, { mat: 'rough' });
  k.box(-len / 2 + 1.7, 2.5, -wid / 2 - 0.05, 1.7, 0.12, 0.08, 0xd4d2cc, { mat: 'satin', rx: 0.5 });
  k.box(-len / 2 + 1.5, 1.05, -wid / 2 - 0.12, 0.5, 0.45, 0.4, 0xc8a070, { mat: 'rough', ry: 0.3 });
}

/** A car on its roof: crushed cabin down, wheels in the air, undercarriage up. Fills `h` of height. */
function flippedCar(k: Kit, len: number, wid: number, color: number) {
  // Upside down: everything below is drawn turned over about the car's long axis, lifted so the
  // squashed roof rests on the road.
  k.atR(0, 1.32, 0, Math.PI, 0, 0.05, () => {
    carBody(k, len, wid, color, { wreck: true, tall: 0.8 });
    // The underside, now on top: chassis, exhaust, axles, the oil pan.
    k.box(0, 0.16, 0, len * 0.9, 0.16, wid * 0.8, 0x2a2b2e, { mat: 'metal' });
    k.rod(-len * 0.1, 0.12, wid * 0.22, 0.06, len * 0.7, 0x6a6e74, { mat: 'metal' });
    for (const x of [-len * 0.32, len * 0.32]) k.box(x, 0.22, 0, 0.12, 0.12, wid * 0.9, 0x3a3c40, { mat: 'metal' });
    k.box(len * 0.3, 0.1, 0, 0.7, 0.14, 0.5, 0x1a1a1c, { mat: 'metal' });
  });
}

/** Pallets of boxed freight that fell out of the trailer, one stack still upright, one toppled. */
function cargo(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  k.box(b.x, 0, b.z, b.w, 0.14, b.d, 0x8a6a42, { mat: 'rough' }); // the pallet
  const cs = [0xc8a070, 0xb89060, 0xd0aa78];
  for (let y = 0; y < 3; y++) for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    if (y === 2 && i + j === 2) continue; // a gap on top
    const w = b.w / 2 - 0.04, d = b.d / 2 - 0.04;
    k.box(b.x + (i - 0.5) * (w + 0.04) + (r() - 0.5) * 0.06, 0.14 + y * 0.49, b.z + (j - 0.5) * (d + 0.04) + (r() - 0.5) * 0.06, w, 0.47, d, cs[(i + j + y) % 3], { mat: 'rough', ry: (r() - 0.5) * 0.08 });
  }
  k.box(b.x, 0.9, b.z, b.w + 0.01, 0.06, b.d + 0.01, 0x2a2a2a, { mat: 'satin' }); // the strap that held
}

/** A road flare stuck in the asphalt (its glow is a sprite). */
function flare(k: Kit, x: number, z: number) {
  k.cyl(x, 0, z, 0.04, 0.22, 0xd02028, { seg: 6, mat: 'satin' });
}

/** An emergency vehicle facing +x: a fire engine or an ambulance. Light bars are sprites (see `bars`). */
function fireEngine(k: Kit) {
  const red = 0xb81e22;
  k.box(0.2, 0.55, 0, 8.6, 2.3, 2.5, red, { mat: 'glossy' });
  k.box(3.6, 1.6, 0, 1.5, 0.9, 2.3, 0x1c2633, { mat: 'glossy' }); // cab windows
  k.box(-0.6, 2.85, 0, 6.2, 0.2, 2.2, 0xc8ccd0, { mat: 'metal' }); // ladder
  for (let x = -3.4; x < 2.4; x += 0.5) k.box(x, 3.05, 0, 0.06, 0.06, 2.0, 0xe4e6e8, { mat: 'metal' });
  for (const sz of [-1, 1]) {
    k.box(0, 0.9, sz * 1.26, 8.4, 0.12, 0.02, 0xf0e8d0, { mat: 'glow' }); // reflective stripe
    for (const x of [3.0, -1.8, -3.0]) wheelZ(k, x, 0.5, sz * 1.1, 0.5, 0.34);
  }
}
function ambulance(k: Kit) {
  k.box(-0.5, 0.45, 0, 4.2, 2.4, 2.2, 0xf2f2ee, { mat: 'satin' }); // the box
  k.box(2.1, 0.45, 0, 1.6, 1.6, 2.0, 0xf2f2ee, { mat: 'glossy' }); // cab
  k.box(2.5, 1.2, 0, 0.9, 0.7, 1.9, 0x1c2633, { mat: 'glossy' });
  for (const sz of [-1, 1]) {
    k.box(-0.5, 1.2, sz * 1.11, 4.1, 0.28, 0.02, 0xd02028, { mat: 'satin' });
    for (const x of [1.9, -1.6]) wheelZ(k, x, 0.38, sz * 0.98, 0.38, 0.28);
  }
  k.box(-0.5, 1.55, 0, 0.8, 0.8, 0.02, 0xd02028, { mat: 'satin', ry: 0 }); // the cross, on the roof's back
}
function policeCar(k: Kit) {
  carBody(k, 4.6, 1.95, 0xf4f4f4);
  k.box(-0.1, 1.38, 0, 1.1, 0.06, 1.7, 0x111111, { mat: 'glossy' });
  k.box(0.4, 0.32, -0.99, 1.8, 0.3, 0.02, 0x1a2a6a);
  k.box(0.4, 0.32, 0.99, 1.8, 0.3, 0.02, 0x1a2a6a);
  k.box(-0.1, 1.44, -0.35, 0.3, 0.12, 0.5, 0xd02028, { mat: 'glow' });
  k.box(-0.1, 1.44, 0.35, 0.3, 0.12, 0.5, 0x2050ff, { mat: 'glow' });
}

/** A billboard of fire: a white-hot root and an orange tongue. */
function flameTexture() {
  return canvasTex(64, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const tongue = (c0: string, c1: string, sx: number, top: number) => {
      const gr = g.createLinearGradient(0, h, 0, top);
      gr.addColorStop(0, c0); gr.addColorStop(0.55, c1); gr.addColorStop(1, 'rgba(255,60,0,0)');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(w / 2, top);
      g.bezierCurveTo(w / 2 + sx * 0.2, h * 0.45, w / 2 + sx, h * 0.7, w / 2 + sx * 0.6, h * 0.92);
      g.quadraticCurveTo(w / 2, h * 1.02, w / 2 - sx * 0.6, h * 0.92);
      g.bezierCurveTo(w / 2 - sx, h * 0.7, w / 2 - sx * 0.2, h * 0.45, w / 2, top);
      g.fill();
    };
    tongue('rgba(255,120,20,0.95)', 'rgba(255,70,10,0.8)', 30, 4);
    tongue('rgba(255,250,200,1)', 'rgba(255,190,60,0.9)', 15, h * 0.4);
  });
}

/**
 * A vehicle's headlights thrown down the road ahead of it: two soft beams, brightest at the bumper,
 * fading out `len` meters on. It reaches into the arena before the vehicle does (the telegraph).
 */
let washTex: THREE.Texture | null = null;
function headlightWash(len: number, wid: number, opacity: number): THREE.Mesh {
  washTex ??= canvasTex(256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (const cz of [0.3, 0.7]) {
      const gr = g.createLinearGradient(0, 0, w, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.save();
      g.beginPath(); g.moveTo(0, h * (cz - 0.06)); g.lineTo(w, h * (cz - 0.22)); g.lineTo(w, h * (cz + 0.22)); g.lineTo(0, h * (cz + 0.06)); g.closePath();
      g.filter = 'blur(4px)';
      g.fillStyle = gr; g.fill();
      g.restore();
    }
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(len, wid), new THREE.MeshBasicMaterial({ map: washTex, color: 0xfff0d0, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 1;
  return m;
}

/** A red streak of tail light smeared behind a speeding vehicle. */
let trailTex: THREE.Texture | null = null;
function tailStreak(len: number, wid: number): THREE.Mesh {
  trailTex ??= canvasTex(128, 32, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (const cy of [h * 0.2, h * 0.8]) {
      const gr = g.createLinearGradient(w, 0, 0, 0);
      gr.addColorStop(0, 'rgba(255,40,40,0.9)'); gr.addColorStop(1, 'rgba(255,40,40,0)');
      g.fillStyle = gr; g.fillRect(0, cy - 2.5, w, 5);
    }
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(len, wid), new THREE.MeshBasicMaterial({ map: trailTex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.75;
  return m;
}

export const highway: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const sc = D / 26; // 1 at the four-player size, `big` with five or six
  const r = rng(31);

  // The road: one tile of asphalt and markings, repeated far past both ends.
  const ROAD_W = D + 1.4; // to the guard rails
  const tile = canvasTex(256, 832, (g, w, h) => {
    speckle(g, w, h, 0x3a3c40, [{ color: 0x2c2e32, n: 2200, size: [0.6, 1.8], alpha: 0.7 }, { color: 0x55575c, n: 1400, size: [0.5, 1.4], alpha: 0.6 }], 13);
    const pz = (z: number) => ((z * sc + ROAD_W / 2) / ROAD_W) * h;
    const dash = (z: number) => { g.fillStyle = css(0xe8e8e0, 0.9); g.fillRect(0, pz(z) - 3, w * 0.38, 6); };
    const solid = (z: number, c: number) => { g.fillStyle = css(c, 0.92); g.fillRect(0, pz(z) - 3.5, w, 7); };
    for (const s of [-1, 1]) { dash(s * 2.6); dash(s * 7.1); solid(s * 11.6, 0xe8e8e0); solid(s * 0.55, 0xe8b830); }
    // Tire wear down the middle of each lane, and old oil.
    for (const zc of [-9.6, -4.85, 0, 4.85, 9.6]) for (const o of [-0.75, 0.75]) { g.fillStyle = 'rgba(20,20,24,0.22)'; g.fillRect(0, pz(zc + o) - 4, w, 8); }
    const rr = rng(5);
    for (let i = 0; i < 10; i++) { g.fillStyle = 'rgba(15,15,18,0.25)'; g.beginPath(); g.ellipse(rr() * w, rr() * h, 10 + rr() * 30, 5 + rr() * 10, rr() * 3, 0, Math.PI * 2); g.fill(); }
  }, [26, 1]);
  group.add(floorMesh(208, ROAD_W, tile, 0xffffff, 0.85));

  // The crash written on the road: long skids into the pile, the semi's jackknife arc, gouges where
  // the flipped car slid on its roof, glass and plastic everywhere, a scorch under the fire, oil.
  const skid = canvasTex(1536, Math.round(1536 * (D / W)), (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    const m = w / W; // pixels a meter
    g.lineCap = 'round';
    const rot = (s: number, x: number, z: number): [number, number] => [px(s * x * sc), pz(s * z * sc)];
    for (const s of [-1, 1]) {
      // The rear-ender's skid: two tires' worth, straight then twitching into the pile.
      g.strokeStyle = 'rgba(8,8,10,0.6)'; g.lineWidth = 0.28 * m;
      for (const o of [-0.75, 0.75]) {
        g.beginPath(); g.moveTo(...rot(s, -24, -5.0 + o)); g.bezierCurveTo(...rot(s, -19, -5.1 + o), ...rot(s, -16, -5.6 + o), ...rot(s, -13.6, -5.4 + o)); g.stroke();
      }
      // The semi's jackknife: the trailer's tires sweeping an arc, the cab's dragged sideways.
      g.strokeStyle = 'rgba(8,8,10,0.5)'; g.lineWidth = 0.32 * m;
      for (const o of [-1.0, 1.0]) {
        g.beginPath(); g.moveTo(...rot(s, -6, -1.6 + o)); g.bezierCurveTo(...rot(s, -1, -2.0 + o), ...rot(s, 2, -3.8 + o), ...rot(s, 4.5, -4.9 + o)); g.stroke();
      }
      g.lineWidth = 0.4 * m;
      g.beginPath(); g.moveTo(...rot(s, 4, -2.4)); g.bezierCurveTo(...rot(s, 7, -3.0), ...rot(s, 9.4, -5.0), ...rot(s, 10.4, -5.9)); g.stroke();
      // The flipped car rolled in from the middle: scrape gouges in the asphalt, pale and long.
      g.strokeStyle = 'rgba(120,116,108,0.35)'; g.lineWidth = 0.06 * m;
      for (let i = 0; i < 3; i++) { const o = (i - 1) * 0.5; g.beginPath(); g.moveTo(...rot(s, 2.4, -1.6 + o)); g.bezierCurveTo(...rot(s, 0, -2.2 + o), ...rot(s, -2.5, -3.6 + o), ...rot(s, -3.4, -4.2 + o)); g.stroke(); }
      // The burn under the flipped car, and fluids running off it.
      const [fx, fz] = rot(s, -5.4, -4.4);
      const gr = g.createRadialGradient(fx, fz, 0, fx, fz, 3.2 * m);
      gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.6, 'rgba(10,8,6,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(fx - 3.2 * m, fz - 3.2 * m, 6.4 * m, 6.4 * m);
      const [ox, oz] = rot(s, -10.6, -4.2);
      g.fillStyle = 'rgba(6,6,10,0.6)'; g.beginPath(); g.ellipse(ox, oz, 1.4 * m, 0.7 * m, 0.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(40,140,90,0.25)'; g.beginPath(); g.ellipse(ox + 0.8 * m * s, oz + 0.9 * m * s, 0.9 * m, 0.45 * m, -0.4, 0, Math.PI * 2); g.fill();
    }
    // Glass and plastic: thick by each wreck, thinning out across the lanes.
    const rr = rng(6);
    const spots = [[-5.4, -4.4, 3], [-12.2, -5.4, 2.4], [10.7, -6.4, 2.4], [-1.2, -1.6, 2.6]];
    for (const [x, z, rad] of spots) for (const s of [-1, 1]) for (let i = 0; i < 70; i++) {
      const a = rr() * Math.PI * 2, d = Math.sqrt(rr()) * rad;
      const [gx, gz] = rot(s, x + Math.cos(a) * d, z + Math.sin(a) * d * 0.7);
      const c = rr();
      g.fillStyle = c < 0.7 ? `rgba(200,225,240,${0.35 + rr() * 0.45})` : c < 0.85 ? 'rgba(220,50,40,0.6)' : 'rgba(240,170,40,0.6)';
      g.fillRect(gx, gz, 2 + rr() * 2, 2 + rr() * 2);
    }
  });
  skid.anisotropy = 4;
  const skidMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshBasicMaterial({ map: skid, transparent: true, depthWrite: false }));
  skidMesh.rotation.x = -Math.PI / 2; skidMesh.position.y = 0.01;
  group.add(skidMesh);

  // Grass verges past the guard rails.
  group.add(floorMesh(260, 220, canvasTex(128, 128, (g, w, h) => speckle(g, w, h, 0x4a5a34, [{ color: 0x3a4a2a, n: 500, size: [1, 4], alpha: 0.6 }, { color: 0x6a6a40, n: 300, size: [1, 3], alpha: 0.5 }], 3), [46, 40]), 0xffffff, 1, -0.04));

  // Across the median: the other carriageway, its traffic streaming the other way (drawn only).
  const FAR_Z0 = -(hz + 3.0), FAR_W = 8.6, farZ = FAR_Z0 - FAR_W / 2;
  const farTile = canvasTex(256, 256, (g, w, h) => {
    speckle(g, w, h, 0x383a3e, [{ color: 0x2a2c30, n: 900, size: [0.6, 1.8], alpha: 0.7 }, { color: 0x55575c, n: 600, size: [0.5, 1.4], alpha: 0.6 }], 17);
    const pz = (z: number) => (z / FAR_W) * h;
    g.fillStyle = css(0xe8e8e0, 0.9); g.fillRect(0, pz(4.3) - 3, w * 0.38, 6);
    g.fillStyle = css(0xe8b830, 0.9); g.fillRect(0, pz(8.3) - 3, w, 5);
    g.fillStyle = css(0xe8e8e0, 0.9); g.fillRect(0, pz(0.3) - 3, w, 5);
  }, [26, 1]);
  const far = floorMesh(208, FAR_W, farTile, 0xffffff, 0.85, 0.005);
  far.position.z = farZ;
  group.add(far);
  kit.box(0, 0, -(hz + 2.0), 200, 0.95, 0.5, 0xb4b0a6, { mat: 'rough' }); // the median wall
  kit.box(0, 0.95, -(hz + 2.0), 200, 0.12, 0.3, 0xc4c0b6, { mat: 'rough' });
  const farCars: { g: THREE.Group; v: number; off: number; z: number; len: number }[] = [];
  for (let i = 0; i < (low ? 4 : 7); i++) {
    const g = new THREE.Group();
    const k = new Kit(g);
    const truck = i % 4 === 3, len = truck ? 6.4 : 4.3;
    if (truck) semi(k, len, 2, i); else car(k, len, 1.9, i * 3 + 2, false);
    k.flush();
    const wash = headlightWash(14, 3, 0.22); wash.position.set(len / 2 + 7, 0.02, 0); g.add(wash);
    g.add(tailStreak(6, 1.2)).position.set(-len / 2 - 3, 0.75, 0);
    group.add(g);
    farCars.push({ g, v: 27 + r() * 9, off: r() * 300, z: farZ + (i % 2 ? -2.1 : 2.1), len });
  }

  // Guard rails along both shoulders (the arena's long edges); the far one is buckled where the
  // pile-up hit it.
  for (const s of [-1, 1]) {
    const z = s * (hz + 0.35);
    kit.box(0, 0.45, z, 200, 0.32, 0.08, 0xa8acb0, { mat: 'metal' });
    for (let x = -100; x <= 100; x += 2) kit.box(x, 0, z + s * 0.08, 0.12, 0.62, 0.12, 0x7a7e84, { mat: 'metal' });
  }

  // The pile-up.
  ctx.boxes('barrier').forEach((b) => {
    jersey(kit, b);
    // Gouged and chipped where something slammed it, rebar showing.
    for (const sx of [-1, 1]) kit.box(b.x + sx * 1.3, 0.9, b.z + sx * b.d * 0.22, 0.5, 0.35, 0.06, 0x5a5650, { mat: 'rough' });
    kit.rod(b.x - 1.3, 1.1, b.z - b.d * 0.25, 0.02, 0.6, 0x7a4a2a, { mat: 'metal', rz: 0.6 });
  });
  ctx.boxes('wreck').forEach((b, i) => kit.at(b.x, 0, b.z, (b.x < 0 ? 0 : Math.PI) + (i % 2 ? 0.05 : -0.05), () => {
    car(kit, b.w * 0.97, b.d * 0.95, 1, true);
    // Its front folded into a V, the hood buckled up, the airbag out.
    kit.box(b.w * 0.44, 0.6, 0, b.w * 0.14, 0.5, b.d * 0.9, 0x1a1a1c, { mat: 'rough', ry: 0.25 });
    kit.box(b.w * 0.33, 0.95, 0, b.w * 0.22, 0.08, b.d * 0.84, CAR_COLORS[1], { mat: 'glossy', rz: 0.55 });
    kit.box(b.w * 0.12, 0.95, -b.d * 0.18, 0.3, 0.3, 0.4, 0xf4f4f0, { mat: 'matte' });
  }));
  ctx.boxes('flipped').forEach((b, i) => kit.at(b.x, 0, b.z, (b.x < 0 ? 0 : Math.PI) + 0.06, () => flippedCar(kit, b.w * 0.96, b.d * 0.95, i ? 0xe8e4dc : 0xd8a030)));
  ctx.boxes('cargo').forEach((b, i) => {
    cargo(kit, b, 40 + i);
    // A few boxes burst open on the road around it.
    const rr = rng(60 + i), dir = b.x > 0 ? -1 : 1;
    for (let j = 0; j < 4; j++) kit.box(b.x + dir * (1.2 + rr() * 1.6), 0, b.z + (rr() - 0.5) * 2.4, 0.45, 0.25, 0.4, 0xc8a070, { mat: 'rough', ry: rr() * 3 });
  });
  // The tall pieces go see-through when you're behind them.
  ctx.boxes('trailer').forEach((b) => {
    const s = ctx.sub();
    s.kit.at(b.x, 0, b.z, b.x > 0 ? Math.PI : 0, () => trailer(s.kit, b.w, b.d, b.h));
    s.kit.flush();
    ctx.occluder(s.obj, b, b.h);
  });
  ctx.boxes('cab').forEach((b) => {
    const s = ctx.sub();
    s.kit.at(b.x, 0, b.z, (b.z < 0 ? Math.PI / 2 : -Math.PI / 2) + 0.04, () => cabOnly(s.kit, b.d, b.w, b.h));
    s.kit.flush();
    ctx.occluder(s.obj, b, b.h);
  });

  // Cones closing the stopped lanes at both ends, flares sputtering in a line in front of them.
  const flares: THREE.Sprite[] = [];
  for (const s of [-1, 1]) {
    for (let z = -7; z <= 7; z += 1.4) if (Math.abs(z) > 0.9) cone(kit, s * (hx + 0.4), z * sc);
    for (let z = -6.5; z <= 6.5; z += 2.6) {
      const x = s * (hx - 0.8), zz = z * sc + 0.3 * s;
      flare(kit, x, zz);
      const g = glowSprite(x, 0.3, zz, 1.4, 0xff3020, 0.8);
      group.add(g); flares.push(g);
      group.add(lightPool(x, zz, 1.4, 0xff3020, 0.22));
    }
  }

  // The emergency response holding both ends: police, a fire engine, an ambulance.
  type Bar = { red: THREE.Sprite; blue: THREE.Sprite; ph: number };
  const bars: Bar[] = [];
  const lightbar = (x: number, y: number, z: number, blue: number, size = 3) => {
    const red = glowSprite(x, y, z - 0.3, size, 0xff2030, 0);
    const b2 = glowSprite(x, y, z + 0.3, size, blue, 0);
    group.add(red, b2);
    bars.push({ red, blue: b2, ph: r() * 2 });
  };
  for (const s of [-1, 1]) {
    // A cruiser angled across the stopped lanes just past the cones.
    const px = s * (hx + 4.2), pz = s * -4.4 * sc;
    kit.at(px, 0, pz, s > 0 ? Math.PI * 0.85 : -Math.PI * 0.15, () => policeCar(kit));
    lightbar(px, 1.6, pz, 0x3060ff);
  }
  {
    const x = hx + 9, z = 1.2 * sc;
    kit.at(x, 0, z, Math.PI + 0.1, () => fireEngine(kit));
    lightbar(x - 3.4, 2.95, z, 0xff2030, 3.4);
    group.add(lightPool(x - 5, z, 5, 0xff3030, 0.12));
  }
  {
    const x = -hx - 8, z = 2.2 * sc;
    kit.at(x, 0, z, -0.12, () => ambulance(kit));
    lightbar(x + 2, 2.2, z, 0xff8020, 2.6);
  }

  // Sodium street lamps on both shoulders, pools of light on the road.
  for (const s of [-1, 1]) for (let x = -36; x <= 36; x += 12) {
    const z = s * (hz + 1.3), lx = x + (s > 0 ? 6 : 0);
    const tall = s < 0 ? 8 : 6.5;
    kit.box(lx, 0, z, 0.18, tall, 0.18, 0x6a6e74, { mat: 'metal' });
    kit.box(lx, tall - 0.1, z - s * 1.2, 0.12, 0.12, 2.4, 0x6a6e74, { mat: 'metal' });
    kit.box(lx, tall - 0.25, z - s * 2.3, 0.4, 0.15, 0.7, 0xffd27a, { mat: 'glow' });
    group.add(glowSprite(lx, tall - 0.3, z - s * 2.3, 2.4, 0xffb850, 0.65));
    group.add(lightPool(lx, z - s * 4.5, 5.5, 0xffa040, 0.22));
  }

  // City skyline far up the back, windows lit.
  const winTex = canvasTex(64, 128, (g, w, h) => {
    g.fillStyle = '#1a1c26'; g.fillRect(0, 0, w, h);
    const rr = rng(2);
    for (let y = 4; y < h; y += 8) for (let x = 3; x < w; x += 7) if (rr() < 0.42) { g.fillStyle = rr() < 0.8 ? '#ffd890' : '#a8d0ff'; g.fillRect(x, y, 4, 4); }
  });
  winTex.wrapS = winTex.wrapT = THREE.RepeatWrapping;
  for (let i = 0; i < 26; i++) {
    const w = 4 + r() * 6, h = 10 + r() * 30, d = 4 + r() * 6;
    const x = -60 + i * 4.8 + r() * 3, z = -hz - 30 - r() * 18;
    const t = winTex.clone(); t.needsUpdate = true; t.repeat.set(w / 4, h / 8);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ map: t, fog: true }));
    m.position.set(x, h / 2 - 1, z);
    group.add(m);
  }
  for (let i = 0; i < 18; i++) {
    const w = 4 + r() * 6, h = 8 + r() * 22, d = 4 + r() * 6;
    const x = -hx - 30 - r() * 16, z = -40 + i * 4.6 + r() * 3;
    const t = winTex.clone(); t.needsUpdate = true; t.repeat.set(d / 4, h / 8);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ map: t, fog: true }));
    m.position.set(x, h / 2 - 1, z);
    group.add(m);
  }

  // Hazard lights blinking on the wrecks.
  const hazards: THREE.Sprite[] = [];
  for (const b of ctx.boxes('wreck', 'trailer')) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const s = glowSprite(b.x + sx * (b.w / 2 - 0.05), 0.75, b.z + sz * (b.d / 2 - 0.25), 0.9, 0xffa020, 0);
    group.add(s); hazards.push(s);
  }

  // The flipped cars burn: flames off the engine bay, a fire glow on the road, a dark smoke column.
  // The rear-enders steam from their radiators.
  const flameTex = flameTexture();
  const fires: { m: THREE.Sprite; x: number; y: number; z: number; sz: number; ph: number }[] = [];
  const glows: { s: THREE.Sprite; pool: THREE.Mesh; ph: number }[] = [];
  type Puff = { s: THREE.Sprite; t: number; ox: number; oz: number; rise: number; grow: number; op: number; drift: number };
  const puffs: Puff[] = [];
  const smokeMat = (color: number) => new THREE.SpriteMaterial({ map: softGlow(), color, transparent: true, depthWrite: false, opacity: 0 });
  ctx.boxes('flipped').forEach((b, bi) => {
    const nose = b.x < 0 ? 1 : -1; // the engine end
    const ex = b.x + nose * b.w * 0.3;
    [[0, 1.4, 0, 1.9], [0.4, 1.2, 0.5, 1.4], [-0.3, 1.3, -0.5, 1.5], [0.7, 0.4, 0.8, 1.1], [-0.6, 0.4, -0.8, 1.0], [-1.4, 0.2, 0.9, 0.8]].forEach(([dx, y, dz, sz], i) => {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, transparent: true, depthWrite: false, toneMapped: false }));
      m.center.set(0.5, 0.05); m.renderOrder = 22; group.add(m);
      fires.push({ m, x: ex + dx * nose, y, z: b.z + dz, sz, ph: i * 1.7 + bi });
    });
    const s = glowSprite(ex, 1.4, b.z, 3.4, 0xff7a20, 0.6);
    const pool = lightPool(ex, b.z, 5.5, 0xff7020, 0.35);
    group.add(s, pool); glows.push({ s, pool, ph: bi * 2.3 });
    for (let i = 0; i < (low ? 8 : 16); i++) {
      const sp = new THREE.Sprite(smokeMat(0x6a6660)); group.add(sp);
      puffs.push({ s: sp, t: i / (low ? 8 : 16), ox: ex, oz: b.z, rise: 7, grow: 4.6, op: 0.55, drift: 2.2 });
    }
  });
  ctx.boxes('wreck').forEach((b) => {
    const nose = b.x < 0 ? 1 : -1;
    for (let i = 0; i < (low ? 4 : 8); i++) {
      const sp = new THREE.Sprite(smokeMat(0xb8bcc0)); group.add(sp);
      puffs.push({ s: sp, t: i / (low ? 4 : 8), ox: b.x + nose * b.w * 0.42, oz: b.z, rise: 2.4, grow: 1.8, op: 0.35, drift: 0.6 });
    }
  });

  // The live traffic: the vehicle, its headlights washing down the lane ahead (the warning), a red
  // smear of tail light behind. Glare at the arena's edge as one bears down on it, before it shows.
  const mover = (m: MoverDef) => {
    const g = new THREE.Group();
    const k = new Kit(g);
    if (m.kind === 'truck') semi(k, m.len, m.wid, m.variant ?? 0);
    else car(k, m.len, m.wid, (m.variant ?? 0) * 3 + (m.path[0].x > 0 ? 1 : 0) + 4, false);
    k.flush();
    const pool = lightPool(m.len / 2 + 3.2, 0, 3.2, 0xfff0d0, 0.4);
    pool.scale.set(1.5, 0.75, 1);
    g.add(pool);
    const wash = headlightWash(26, 3.4, 0.38);
    wash.position.set(m.len / 2 + 13, 0.025, 0);
    g.add(wash);
    const trail = tailStreak(9, m.wid * 0.8);
    trail.position.x = -m.len / 2 - 4.5;
    g.add(trail);
    return g;
  };
  const ms = arena.movers ?? [];
  const glare = ms.map(() => {
    const a = glowSprite(0, 0.8, 0, 3, 0xfff4d8, 0), b = glowSprite(0, 0.8, 0, 3, 0xfff4d8, 0);
    group.add(a, b);
    return { a, b };
  });
  const LEAD = HIGHWAY_SPEED * sc * 1.4; // meters (1.4 s) out: the glare starts

  return {
    look: { bg: 0x2a2440, fog: [0x3a2c48, 55, 125], hemi: [0xffc8a0, 0x343048, 1.3], sun: [0xffb070, 2.3], sunPos: [-30, 16, -6], exposure: 1.18 },
    mover,
    update: (f) => {
      const t = f.time;
      for (const p of bars) {
        const a = Math.sin((t + p.ph) * 9) > 0;
        (p.red.material as THREE.SpriteMaterial).opacity = a ? 0.95 : 0.05;
        (p.blue.material as THREE.SpriteMaterial).opacity = a ? 0.05 : 0.95;
      }
      const on = Math.floor(t * 1.6) % 2 === 0;
      for (const h of hazards) (h.material as THREE.SpriteMaterial).opacity = on ? 0.85 : 0;
      flares.forEach((s, i) => { (s.material as THREE.SpriteMaterial).opacity = 0.55 + 0.35 * Math.sin(t * (19 + i)) * Math.sin(t * 7.3 + i); });
      for (const fl of fires) {
        const k = 0.85 + 0.25 * Math.sin(t * 17 + fl.ph) * Math.sin(t * 7 + fl.ph * 2);
        fl.m.position.set(fl.x, fl.y, fl.z);
        fl.m.scale.set(fl.sz * 0.55 * (1.1 - k * 0.2), fl.sz * k, 1);
        fl.m.material.rotation = Math.sin(t * 6 + fl.ph) * 0.1;
      }
      for (const gl of glows) {
        const k = 0.75 + 0.25 * Math.sin(t * 13 + gl.ph) * Math.sin(t * 5.1 + gl.ph);
        (gl.s.material as THREE.SpriteMaterial).opacity = 0.5 * k;
        (gl.pool.material as THREE.MeshBasicMaterial).opacity = 0.32 * k;
      }
      for (const p of puffs) {
        p.t = (p.t + f.dt * (p.rise > 3 ? 0.18 : 0.3)) % 1;
        p.s.position.set(p.ox + p.t * p.drift, 1.4 + p.t * p.rise, p.oz - p.t * p.drift * 0.4 + Math.sin(p.t * 6 + p.ox) * 0.3);
        p.s.scale.setScalar(0.6 + p.t * p.grow);
        (p.s.material as THREE.SpriteMaterial).opacity = Math.sin(p.t * Math.PI) * p.op;
      }
      // The other carriageway.
      const L = 260;
      for (const c of farCars) {
        const x = ((((t * c.v + c.off) % L) + L) % L) - L / 2;
        c.g.position.set(x, 0, c.z);
      }
      // Headlight glare where a vehicle is about to come in.
      const live = f.movers ?? ms;
      live.forEach((m, i) => {
        const at = moverAt(m, f.tick);
        const gl = glare[i];
        if (!gl) return;
        const out = Math.abs(at.x) - hx - m.len / 2; // meters its nose has to go to reach the edge
        const coming = at.x * at.hx < 0 && out > -m.len;
        const k = coming ? Math.max(0, Math.min(1, 1 - out / LEAD)) : 0;
        const ex = Math.sign(at.x) * (hx + 0.6);
        for (const [s, o] of [[gl.a, -0.6], [gl.b, 0.6]] as const) {
          s.position.set(ex, 0.75, at.z + o * (m.wid / 2));
          s.scale.setScalar(1.2 + 3.2 * k);
          (s.material as THREE.SpriteMaterial).opacity = out < 0 ? 0 : 0.9 * k * k;
        }
      });
    },
  };
};
