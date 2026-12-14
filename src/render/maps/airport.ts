import * as THREE from 'three';
import { moverPhase } from '../../sim/arena';
import { bagThrowAt } from '../../sim/bags';
import { BAGS } from '../../sim/maps';
import type { Box, MoverDef } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, speckle, tickWind, windMat } from './kit';
import { jet, shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Airport: inside the terminal at sunset (yusef 2026-12-02: the bright morning was too bright).
 * Baggage claim in the middle (yusef 2026-12-04: the middle had no character): a big carousel
 * whose belt keeps turning with bags riding it, round a steel island. yusef 2026-12-04: no thrown
 * suitcases, and make it grand, like the big international-arrivals carousels: a long sloped-plate
 * belt round a long steel island with rubber flaps, a plain claim sign hung over it (a ceiling
 * bulkhead with feed belts looked too futuristic).
 * yusef 2026-12-13: the thrown suitcases are back, each throw a random way (sim/bags.ts): the
 * beacons on the island spin, the sign says STAND CLEAR, a suitcase jams on the belt behind its
 * lane (yusef's friend 2026-12-14: they used to come out of a far flap and fly sideways) and its
 * lane lights up red; then it's flung across the floor, tumbling, and bursts open against whatever
 * stops it, clothes everywhere.
 * Round it: gate seating, check-in desks, a duty free shop, big columns. A wall of glass on the far
 * side looks out on jets at their gates and jets passing low (visual only).
 */

const STEEL = 0xb8c0c8, DARKSTEEL = 0x4a5058, BLUE = 0x2a6ab8, SEAT = 0x2a3a5a;
const LANE = 0xff4a2a, AMBER = 0xffa21a;
/** Bright hard-shell colours for the thrown suitcases (no red: red is the warning). */
const SHELLS = [0xf2c230, 0x2ab8c8, 0x7a4ad8, 0xe8e8ec, 0x3a8ae8, 0x4ac86a, 0xe86ab0];
/** Clothes for a burst suitcase: shirts, jeans, socks, a towel. */
const CLOTHES = [0xf2f2f4, 0x2a4a8a, 0x3a5a9a, 0xe86a4a, 0x2a2a30, 0xf2c230, 0x5ac88a, 0xe86ab0, 0x8a6a4a, 0x6ac8f2];

/** The lit lane on the floor: a ribbon with chevrons running the way the suitcase will go (like the Pool Hall's routes). */
const laneMat = () => new THREE.ShaderMaterial({
  uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uPassed: { value: -10 }, uColor: { value: new THREE.Color(LANE) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform float uOn; uniform float uTime; uniform float uPassed; uniform vec3 uColor; varying vec2 vUv;
    void main(){
      float v = vUv.y, u = vUv.x;
      float side = min(v, 1.0 - v);
      float border = 1.0 - smoothstep(0.05, 0.11, side);
      float ch = fract((u - uTime * 7.0) / 1.6 + abs(v - 0.5) * 0.9);
      float chev = smoothstep(0.0, 0.04, ch) * (1.0 - smoothstep(0.26, 0.31, ch));
      float a = (0.3 + 0.7 * chev + 0.85 * border) * uOn;
      a *= smoothstep(uPassed - 0.4, uPassed + 1.2, u);
      vec3 c = mix(uColor * 1.25, vec3(1.0, 0.92, 0.85), border * 0.7 + chev * 0.2);
      gl_FragColor = vec4(c, a);
    }`,
  transparent: true, depthWrite: false, toneMapped: false,
});
function setLane(g: THREE.BufferGeometry, a: { x: number; z: number }, b: { x: number; z: number }, width: number) {
  const len = Math.hypot(b.x - a.x, b.z - a.z), dx = (b.x - a.x) / len, dz = (b.z - a.z) / len, nx = -dz * width / 2, nz = dx * width / 2;
  g.setAttribute('position', new THREE.Float32BufferAttribute([a.x + nx, 0, a.z + nz, a.x - nx, 0, a.z - nz, b.x + nx, 0, b.z + nz, b.x - nx, 0, b.z - nz], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, len, 0, len, 1], 2));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  g.computeBoundingSphere();
}

const SUITCASES = [0x2a2a30, 0x8a2a2a, 0x2a4a8a, 0x3a6a4a, 0xd8a030, 0x6a6e74, 0xc85a8a];

function seats(k: Kit, b: Box) {
  // Two rows of linked gate seats back to back, an ad panel standing between them.
  const n = Math.round(b.w / 0.62);
  k.box(b.x, 0, b.z, b.w * 0.92, 0.08, 0.3, DARKSTEEL, { mat: 'metal' });
  k.box(b.x, 0.08, b.z, 0.12, b.h - 0.08, 0.12, DARKSTEEL, { mat: 'metal' });
  k.box(b.x, 0.5, b.z, b.w, b.h - 0.5, 0.14, 0xe8eaec, { mat: 'satin' }); // panel
  for (const s of [-1, 1]) {
    k.box(b.x, 0.62, b.z + s * 0.08, b.w * 0.86, b.h - 0.85, 0.01, [0x2a8ad8, 0xe86a2a][s < 0 ? 0 : 1], { mat: 'glow' }); // backlit ad
    for (let i = 0; i < n; i++) {
      const x = b.x - b.w / 2 + (i + 0.5) * (b.w / n);
      k.box(x, 0.42, b.z + s * (b.d / 2 - 0.3), b.w / n - 0.06, 0.08, 0.48, SEAT, { mat: 'satin' });
      k.box(x, 0.48, b.z + s * 0.16, b.w / n - 0.06, 0.5, 0.06, SEAT, { mat: 'satin', rx: s * 0.12 });
      k.box(x + b.w / n / 2, 0.42, b.z + s * (b.d / 2 - 0.3), 0.04, 0.22, 0.44, STEEL, { mat: 'metal' }); // armrest
    }
    for (const x of [-b.w / 2 + 0.3, b.w / 2 - 0.3]) k.box(b.x + x, 0, b.z + s * (b.d / 2 - 0.3), 0.06, 0.42, 0.06, STEEL, { mat: 'metal' });
  }
}

function checkin(k: Kit, b: Box) {
  // A desk with screens and a bag scale, a backlit airline wall behind it.
  const front = b.z < 0 ? 1 : -1;
  k.box(b.x, 0, b.z + front * 0.2, b.w, 1.1, b.d - 0.4, 0xe8eaec, { mat: 'satin' });
  k.box(b.x, 1.1, b.z + front * 0.2, b.w + 0.06, 0.05, b.d - 0.34, DARKSTEEL, { mat: 'metal' });
  k.box(b.x, 0, b.z - front * (b.d / 2 - 0.1), b.w, b.h, 0.2, BLUE, { mat: 'satin' });
  k.box(b.x, b.h - 0.4, b.z - front * (b.d / 2 - 0.21), b.w * 0.7, 0.28, 0.01, 0xffffff, { mat: 'glow' });
  for (let i = 0; i < 3; i++) {
    const x = b.x - b.w / 2 + 0.8 + i * (b.w - 1.6) / 2;
    k.box(x, 1.15, b.z + front * 0.1, 0.4, 0.28, 0.03, 0x1a1a1e, { mat: 'satin' });
    k.box(x, 1.17, b.z + front * 0.12, 0.36, 0.24, 0.01, 0x5ac8ff, { mat: 'glow' });
    k.box(x + 0.55, 0, b.z + front * (b.d / 2 + 0.25), 0.6, 0.2, 0.6, DARKSTEEL, { mat: 'metal' }); // bag scale
  }
}

function kiosks(k: Kit, b: Box) {
  // A row of self check-in kiosks: white pedestals, tilted touch screens, a printer slot, a lit header.
  const n = 3, w = b.w / n;
  k.box(b.x, 0, b.z, b.w, 0.08, b.d, DARKSTEEL, { mat: 'metal' });
  for (let i = 0; i < n; i++) {
    const x = b.x - b.w / 2 + (i + 0.5) * w;
    k.box(x, 0.08, b.z, w - 0.1, b.h - 0.08, b.d - 0.1, 0xeef0f2, { mat: 'satin' });
    for (const s of [-1, 1]) {
      k.box(x, 0.95, b.z + s * (b.d / 2 - 0.02), w - 0.26, 0.42, 0.04, 0x1a1a1e, { mat: 'glossy', rx: s * 0.25 });
      k.box(x, 0.98, b.z + s * (b.d / 2 + 0.005), w - 0.32, 0.36, 0.01, 0x5ac8ff, { mat: 'glow', rx: s * 0.25 });
      k.box(x, 0.6, b.z + s * (b.d / 2 - 0.03), w - 0.4, 0.04, 0.02, 0x1a1a1e);
    }
    k.box(x, b.h - 0.16, b.z, w - 0.1, 0.16, b.d - 0.08, BLUE, { mat: 'satin' });
    k.box(x, b.h - 0.12, b.z, w - 0.2, 0.08, b.d - 0.06, 0xffffff, { mat: 'glow' });
  }
}

function pillar(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, 6, b.d, 0xd8dade, { mat: 'satin' });
  k.box(b.x, 0, b.z, b.w + 0.06, 0.2, b.d + 0.06, DARKSTEEL, { mat: 'metal' });
  // A wayfinding band round it: dark with a yellow stripe.
  k.box(b.x, 2.4, b.z, b.w + 0.04, 0.5, b.d + 0.04, 0x2a2e36, { mat: 'satin' });
  k.box(b.x, 2.52, b.z, b.w + 0.06, 0.1, b.d + 0.06, 0xf2c230, { mat: 'glow' });
}

function shelves(k: Kit, b: Box, seed: number) {
  // Duty free: perfume and bottles on glass shelves, lit.
  const r = rng(seed);
  k.box(b.x, 0, b.z, b.w, b.h, b.d, 0x2a2a30, { mat: 'glossy' });
  for (const f of [-1, 1]) for (let s = 0; s < 4; s++) {
    const y = 0.25 + s * 0.4;
    k.box(b.x + f * (b.w / 2 + 0.01), y - 0.02, b.z, 0.02, 0.02, b.d - 0.1, 0xffe8c0, { mat: 'glow' });
    for (let z = -b.d / 2 + 0.15; z < b.d / 2 - 0.1; z += 0.18 + r() * 0.08) {
      const c = [0xd8a030, 0xc83a5a, 0x5ac8e8, 0xe8e8f0, 0x6a3aa8, 0x2a2a30][Math.floor(r() * 6)];
      k.box(b.x + f * (b.w / 2 - 0.1), y, b.z + z, 0.1, 0.16 + r() * 0.1, 0.08, c, { mat: 'glossy' });
    }
  }
}

function bags(k: Kit, b: Box, seed: number) {
  // A luggage trolley piled with suitcases.
  const r = rng(seed);
  k.box(b.x, 0.12, b.z, b.w, 0.06, b.d, DARKSTEEL, { mat: 'metal' });
  k.box(b.x - b.w / 2 + 0.04, 0.12, b.z, 0.06, 1.0, b.d, STEEL, { mat: 'metal' });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.cyl(b.x + sx * (b.w / 2 - 0.15), 0, b.z + sz * (b.d / 2 - 0.1), 0.08, 0.12, 0x1a1a1e, { seg: 8 });
  let y = 0.18;
  while (y < b.h - 0.2) {
    const h = 0.28 + r() * 0.18;
    k.box(b.x + (r() - 0.5) * 0.1, y, b.z + (r() - 0.5) * 0.06, b.w * (0.8 + r() * 0.15), h, b.d * (0.8 + r() * 0.15), SUITCASES[Math.floor(r() * SUITCASES.length)], { mat: 'satin', ry: (r() - 0.5) * 0.15 });
    y += h + 0.01;
  }
}

function planter(k: Kit, b: Box, mat: THREE.Material, seed: number) {
  const r = rng(seed);
  k.box(b.x, 0, b.z, b.w, 0.8, b.d, 0xe8eaec, { mat: 'satin' });
  k.box(b.x, 0.8, b.z, b.w + 0.04, 0.04, b.d + 0.04, DARKSTEEL, { mat: 'metal' });
  for (let i = 0; i < 14; i++) {
    const x = b.x + (r() - 0.5) * (b.w - 0.3), z = b.z + (r() - 0.5) * (b.d - 0.2);
    k.box(x, 0.8, z, 0.1, 0.75 + r() * 0.2, 0.32, shade(0x3a8a4a, 0.8 + r() * 0.4), { mat, ry: r() * 3, rz: (r() - 0.5) * 0.6 });
  }
}

// ------------------------------------------------ baggage claim


/** The belt's middle line round the island: a rounded rectangle, `u` meters along it (0 at +x, going round). */
function beltPath(hw: number, hd: number, r: number) {
  const sx = hw - r, sz = hd - r;
  const legs = [2 * sz, (Math.PI / 2) * r, 2 * sx, (Math.PI / 2) * r, 2 * sz, (Math.PI / 2) * r, 2 * sx, (Math.PI / 2) * r];
  const total = legs.reduce((a, b) => a + b, 0);
  const at = (u: number) => {
    u = ((u % total) + total) % total;
    // Straight up the +x end (+z), round the corner, along +z (-x), and so on.
    const corners = [[sx, sz], [-sx, sz], [-sx, -sz], [sx, -sz]];
    for (let i = 0; i < 4; i++) {
      const L = legs[i * 2];
      const [cx, cz] = corners[(i + 3) % 4], [nx, nz] = corners[i];
      const a0 = (i * Math.PI) / 2; // outward normal at the start of the straight: +x, +z, -x, -z
      const ox = Math.cos(a0) * r, oz = Math.sin(a0) * r;
      if (u <= L) { const k = u / L; return { x: cx + (nx - cx) * k + ox, z: cz + (nz - cz) * k + oz, a: a0 + Math.PI / 2 }; }
      u -= L;
      const C = legs[i * 2 + 1];
      if (u <= C) { const t = a0 + (u / C) * (Math.PI / 2); return { x: nx + Math.cos(t) * r, z: nz + Math.sin(t) * r, a: t + Math.PI / 2 }; }
      u -= C;
    }
    return { x: sx + r, z: -sz, a: Math.PI / 2 };
  };
  return { total, at };
}

/** The island in the middle of the carousel: a long brushed-steel housing, rubber flaps on its sides where the bags come up. */
function claimIsland(k: Kit, b: Box) {
  const STAINLESS = 0xe4e8ec;
  k.box(b.x, 0, b.z, b.w, b.h - 0.08, b.d, STAINLESS, { mat: 'satin' });
  k.box(b.x, b.h - 0.08, b.z, b.w + 0.06, 0.08, b.d + 0.06, 0xaab2bc, { mat: 'metal' });
  k.box(b.x, 0, b.z, b.w + 0.04, 0.16, b.d + 0.04, DARKSTEEL, { mat: 'metal' });
  for (let x = -b.w / 2 + 0.3; x < b.w / 2 - 0.1; x += 0.6) for (const s of [-1, 1]) k.box(b.x + x, 0.16, b.z + s * (b.d / 2 + 0.01), 0.04, b.h - 0.3, 0.02, 0x9aa2aa, { mat: 'metal' });
  for (const s of [-1, 1]) k.box(b.x, 0.18, b.z + s * (b.d / 2 + 0.025), b.w - 0.1, 0.06, 0.03, 0x1a1c20, { mat: 'satin' }); // rubber kick strip
  // Rubber flaps on the long sides, where bags come up from below.
  for (const s of [-1, 1]) for (const fx of [-b.w * 0.22, b.w * 0.22]) k.at(b.x + fx * s, 0, b.z + s * (b.d / 2), s > 0 ? 0 : Math.PI, () => {
    k.box(0, 0.45, 0.01, 1.16, 0.86, 0.04, 0x2a2e34, { mat: 'metal' });
    k.box(0, 0.5, 0.03, 1.0, 0.74, 0.02, 0x0c0d10, { mat: 'matte' });
    for (let i = 0; i < 6; i++) k.box(-0.5 + (i + 0.5) * (1 / 6), 0.52, 0.05, 1 / 6 - 0.02, 0.7, 0.015, 0x1a1c20, { mat: 'satin' });
  });
}

/** The carousel round the island: a stainless skirt, a dark belt of overlapping plates (built separately: it turns). */
function carousel(k: Kit, hole: Box) {
  const hw = hole.w / 2, hd = hole.d / 2, x = hole.x, z = hole.z;
  // Outer skirt: a low stainless wall with a rubber bumper; the plates tilt in from it.
  const SK = 0.5;
  for (const s of [-1, 1]) {
    k.box(x, 0, z + s * (hd - 0.08), 2 * hw, SK, 0.16, 0xe4e8ec, { mat: 'satin' });
    k.box(x + s * (hw - 0.08), 0, z, 0.16, SK, 2 * hd - 0.3, 0xe4e8ec, { mat: 'satin' });
    k.box(x, SK, z + s * (hd - 0.06), 2 * hw, 0.06, 0.2, 0x1a1c20, { mat: 'satin' });
    k.box(x + s * (hw - 0.06), SK, z, 0.2, 0.06, 2 * hd - 0.2, 0x1a1c20, { mat: 'satin' });
    k.box(x, 0.12, z + s * (hd + 0.01), 2 * hw, 0.08, 0.02, 0xf2c230, { mat: 'satin' }); // a yellow toe line
  }
  // The pit under the plates.
  k.box(x, 0, z, 2 * hw - 0.3, 0.3, 2 * hd - 0.3, 0x3a3e46, { mat: 'matte' });
}

/** A hard-shell spinner suitcase lying on its back, long side along +x. */
function suitcase(k: Kit, color: number, L = 0.95, W = 0.66, H = 0.42) {
  const dark = shade(color, 0.6);
  k.box(0, 0.05, 0, L, H - 0.05, W, color, { mat: 'glossy' });
  // Shell ribs along its length, the zip seam round the middle, corner guards.
  for (const z of [-W * 0.3, -W * 0.1, W * 0.1, W * 0.3]) k.box(0, H - 0.005, z, L - 0.12, 0.02, 0.05, shade(color, 1.12), { mat: 'glossy' });
  k.box(0, 0.05 + (H - 0.05) * 0.5 - 0.02, 0, L + 0.012, 0.04, W + 0.012, 0x1a1a1e, { mat: 'satin' });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * (L / 2 - 0.04), 0.04, sz * (W / 2 - 0.04), 0.1, H - 0.02, 0.1, dark, { mat: 'satin' });
  // Wheels at one end, the telescopic handle at the other, a carry handle, a tag.
  for (const sz of [-1, 1]) k.cyl(-L / 2 - 0.04, 0.12, sz * (W / 2 - 0.08), 0.05, 0.08, 0x1a1a1e, { seg: 8 });
  k.box(L / 2 + 0.02, 0.12, 0, 0.04, 0.06, W * 0.5, 0x2a2a30, { mat: 'metal' });
  k.box(0, H, W / 2 - 0.02, 0.3, 0.05, 0.05, 0x1a1a1e, { mat: 'satin' });
  k.box(0.2, H + 0.01, W / 2 + 0.02, 0.12, 0.08, 0.01, 0xfff4d8, { mat: 'satin', ry: 0.3 });
}

export const airport: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;

  const S = W / 46; // a bigger lobby's map is this much bigger each way
  const hole = arena.holes!.find((b) => b.kind === 'carousel')!;
  const island = ctx.boxes('claim')[0];

  // Floor: polished terrazzo; a slate claim area round the carousel with a yellow stand-back line.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0xd6d8dc, [{ color: 0xc4c6ca, n: 4000, size: [1, 2], alpha: 0.6 }, { color: 0xe8eaee, n: 2400, size: [1, 2], alpha: 0.6 }, { color: 0x9aa0a8, n: 600, size: [1, 2], alpha: 0.4 }], 3);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    g.strokeStyle = css(0xb8bcc2, 0.8); g.lineWidth = 1.5;
    for (let x = -hx; x <= hx; x += 3) { g.beginPath(); g.moveTo(px(x), 0); g.lineTo(px(x), h); g.stroke(); }
    for (let z = -hz; z <= hz; z += 3) { g.beginPath(); g.moveTo(0, pz(z)); g.lineTo(w, pz(z)); g.stroke(); }
    const rr = (x0: number, z0: number, x1: number, z1: number, r: number) => {
      g.beginPath(); g.roundRect(px(x0), pz(z0), px(x1) - px(x0), pz(z1) - pz(z0), (r / W) * w);
    };
    const chw = hole.w / 2, chd = hole.d / 2;
    g.fillStyle = css(0x7a94bc, 0.4); rr(-chw - 2.4 * S, -chd - 2.2 * S, chw + 2.4 * S, chd + 2.2 * S, 1.6 * S); g.fill();
    g.strokeStyle = css(0x8a93a2, 0.9); g.lineWidth = (0.08 / W) * w; g.stroke();
    // Stand back: a yellow line 0.6 m out from the belt.
    g.strokeStyle = css(0xf2c230, 0.95); g.lineWidth = (0.14 / W) * w;
    rr(-chw - 0.6 * S, -chd - 0.6 * S, chw + 0.6 * S, chd + 0.6 * S, 0.7 * S); g.stroke();
    // A big claim number inlaid at each end, read from the camera.
    g.fillStyle = css(0x2a4a7a, 0.5); g.font = `700 ${Math.round((1.6 * S / D) * h)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const sx of [-1, 1]) g.fillText('3', px(sx * (chw + 1.5 * S)), pz(0));
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 0.25));
  // The concourse carries on past the near rails.
  const hall = floorMesh(240, 120, canvasTex(64, 64, (g, w, h) => speckle(g, w, h, 0xb8bcc2, [{ color: 0xa8acb2, n: 300, size: [1, 2], alpha: 0.6 }], 8), [60, 30]), 0xffffff, 0.4, -0.03);
  hall.position.z = -hz + 60; // inside only: the apron shows past the glass
  group.add(hall);

  // The far wall: floor-to-ceiling glass in steel mullions, looking out at the gates.
  const H = 6;
  for (let x = -hx; x <= hx + 0.01; x += 3) kit.box(x, 0, -hz - 0.15, 0.16, H, 0.2, DARKSTEEL, { mat: 'metal' });
  kit.box(0, 0, -hz - 0.15, W + 0.4, 0.3, 0.3, DARKSTEEL, { mat: 'metal' });
  kit.box(0, H, -hz - 0.15, W + 0.4, 0.3, 0.3, DARKSTEEL, { mat: 'metal' });
  kit.box(0, 2.6, -hz - 0.15, W + 0.4, 0.08, 0.16, DARKSTEEL, { mat: 'metal' });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ color: 0xf8c8a0, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.16, depthWrite: false }));
  glass.position.set(0, H / 2, -hz - 0.16);
  group.add(glass);
  // Outside: the apron, jets nosed in at their gates, jet bridges, a tug.
  kit.flat(0, -0.06, -hz - 30, 200, 60, 0x8a8e92, { mat: 'rough' });
  for (let x = -60; x < 60; x += 4) kit.flat(x, -0.05, -hz - 9, 2.4, 0.2, 0xf2c230);
  for (const [x, liv] of [[-16, 0x2a5ab8], [6, 0xc8302a], [28, 0x2a8a6a]] as const) {
    kit.at(x, 0, -hz - 22, -Math.PI / 2, () => jet(kit, 26, liv), 1);
    kit.box(x + 2.6, 3.6, -hz - 4.5, 2.6, 2.6, 8, 0xc8ccd2, { mat: 'satin' }); // jet bridge
    kit.box(x + 2.6, 0, -hz - 6, 0.5, 3.6, 0.5, DARKSTEEL, { mat: 'metal' });
  }
  // The left wall: departures board and the duty free front.
  kit.box(-hx - 0.25, 0, 0, 0.5, H, D + 1, 0xe8eaec, { mat: 'satin' });
  const boardTex = canvasTex(512, 256, () => undefined);
  const boardCtx = (boardTex.image as HTMLCanvasElement).getContext('2d')!;
  const flights = ['LISBON', 'OSAKA', 'NAIROBI', 'REYKJAVIK', 'LIMA', 'OSLO', 'CAIRO', 'DENVER', 'SEOUL', 'PERTH'];
  const status = ['ON TIME', 'BOARDING', 'DELAYED', 'GATE OPEN', 'FINAL CALL'];
  const drawBoard = (t: number) => {
    const g = boardCtx;
    g.fillStyle = '#0e1218'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#f2c230'; g.font = '700 22px monospace'; g.fillText('DEPARTURES', 16, 28);
    g.font = '18px monospace';
    for (let i = 0; i < 8; i++) {
      const f = flights[(i + Math.floor(t / 6)) % flights.length], st = status[(i * 3 + Math.floor(t / 4)) % status.length];
      g.fillStyle = '#e8eef4'; g.fillText(`${String(9 + i).padStart(2, '0')}:${(i * 7) % 6}0  ${f.padEnd(10)}`, 16, 58 + i * 24);
      g.fillStyle = st === 'DELAYED' || st === 'FINAL CALL' ? '#ff5a4a' : '#5ae88a'; g.fillText(st, 360, 58 + i * 24);
    }
    boardTex.needsUpdate = true;
  };
  drawBoard(0);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false }));
  board.position.set(-hx + 0.03, 3.2, -4); board.rotation.y = Math.PI / 2;
  group.add(board);
  kit.box(-hx + 0.05, 1.6, -4, 0.1, 0.12, 6.3, DARKSTEEL, { mat: 'metal' });
  const dfTex = canvasTex(512, 96, (g, w, h) => { g.fillStyle = '#1a1a22'; g.fillRect(0, 0, w, h); g.fillStyle = '#f2e8d0'; g.font = '700 54px Georgia, serif'; g.textAlign = 'center'; g.fillText('DUTY FREE', w / 2, 68); });
  const df = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.95), new THREE.MeshBasicMaterial({ map: dfTex, toneMapped: false }));
  df.position.set(-hx + 0.03, 3.6, 6.5); df.rotation.y = Math.PI / 2;
  group.add(df);
  // Near sides: a knee-high glass balustrade so you can see in.
  for (const [x, z, w, d] of [[0, hz + 0.15, W + 0.4, 0.1], [hx + 0.15, 0, 0.1, D + 0.4]] as const) {
    kit.box(x, 0, z, w, 0.12, d, DARKSTEEL, { mat: 'metal' });
    kit.box(x, 0.65, z, w + 0.04, 0.06, d + 0.06, STEEL, { mat: 'metal' });
  }
  // The roof structure overhead: big white trusses along the far wall only (they'd hide the floor elsewhere).
  for (let x = -hx; x <= hx; x += 6) kit.box(x, H, -hz + 1.5, 0.4, 0.5, 3, 0xf2f2f4, { mat: 'satin' });

  // Cover.
  ctx.boxes('seats').forEach((b) => seats(kit, b));
  ctx.boxes('checkin').forEach((b) => checkin(kit, b));
  ctx.boxes('kiosk').forEach((b) => kiosks(kit, b));
  for (const b of ctx.boxes('pillar')) { const s = ctx.sub(); pillar(s.kit, b); s.kit.flush(); ctx.occluder(s.obj, b, 6); }
  ctx.boxes('shelves').forEach((b, i) => shelves(kit, b, 50 + i));
  ctx.boxes('bags').forEach((b, i) => bags(kit, b, 70 + i));
  const leaf = windMat('satin', 0.015, 0.7);
  ctx.boxes('planter').forEach((b, i) => planter(kit, b, leaf, 90 + i));
  // ------------------------------------------------ baggage claim: the carousel, the island, the claim board
  carousel(kit, hole);
  let faceCalm: THREE.Texture | undefined, faceAlarm: THREE.Texture | undefined, faceMat: THREE.MeshBasicMaterial | undefined;
  {
    const s = ctx.sub();
    claimIsland(s.kit, island);
    // A plain claim sign hung from the roof on two rods over the middle (the terminal's ceiling is out of shot).
    for (const sx of [-1, 1]) s.kit.box(island.x + sx * 1.4, 4.1, island.z, 0.05, 2, 0.05, DARKSTEEL, { mat: 'metal' });
    s.kit.box(island.x, 3.15, island.z, 3.6, 0.95, 0.2, 0x2a2e34, { mat: 'satin' });
    // Jam beacons at the island's ends: dark amber domes until it jams.
    for (const sx of [-1, 1]) {
      s.kit.box(island.x + sx * (island.w / 2 - 0.3), island.h, island.z, 0.1, 0.3, 0.1, DARKSTEEL, { mat: 'metal' });
      s.kit.cyl(island.x + sx * (island.w / 2 - 0.3), island.h + 0.3, island.z, 0.14, 0.22, 0x8a5a10, { mat: 'glossy', seg: 14 });
    }
    s.kit.flush();
    ctx.occluder(s.obj, island, 4.2);
    const face = canvasTex(512, 136, (g, w, h) => {
      g.fillStyle = '#1a1e26'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#f2c230'; g.fillRect(0, 0, 110, h);
      g.fillStyle = '#1a1e26'; g.font = '700 110px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('3', 55, h / 2 + 6);
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillStyle = '#f2f2f2'; g.font = '700 40px sans-serif'; g.fillText('BAGGAGE CLAIM', 128, 58);
      g.fillStyle = '#c8ccd2'; g.font = '28px sans-serif'; g.fillText('SF 714  OSAKA', 128, 104);
    });
    faceCalm = face;
    faceAlarm = canvasTex(512, 136, (g, w, h) => {
      g.fillStyle = '#3a0a08'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff4a2a'; g.fillRect(0, 0, 110, h);
      g.fillStyle = '#ffffff'; g.font = '700 110px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('3', 55, h / 2 + 6);
      g.textAlign = 'left';
      g.fillStyle = '#ff6a4a'; g.font = '700 64px sans-serif'; g.fillText('STAND CLEAR', 128, h / 2 + 4);
    });
    faceMat = new THREE.MeshBasicMaterial({ map: face, toneMapped: false });
    for (const sz of [-1, 1]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 0.9), faceMat);
      f.position.set(island.x, 3.15 + 0.475, island.z + sz * 0.105);
      f.rotation.y = sz > 0 ? 0 : Math.PI;
      group.add(f);
    }
  }

  // The belt: overlapping plates going round, tilted in toward the island, bags riding it.
  const bhw = (island.w / 2 + hole.w / 2 - 0.16) / 2 + 0.03, bhd = (island.d / 2 + hole.d / 2 - 0.16) / 2 + 0.03;
  const belt = beltPath(bhw, bhd, Math.min(bhd, 0.9 * S));
  /** The point on the belt's middle line right behind a lane's start, and the belt's heading there. */
  const beltSpot = (from: { x: number; z: number }) => {
    const r = Math.min(bhd, 0.9 * S);
    if (Math.abs(from.z - hole.z) > hole.d / 2) return { x: hole.x + Math.max(-(bhw - r), Math.min(bhw - r, from.x - hole.x)), z: hole.z + Math.sign(from.z - hole.z) * bhd, yaw: 0 };
    return { x: hole.x + Math.sign(from.x - hole.x) * bhw, z: hole.z + Math.max(-(bhd - r), Math.min(bhd - r, from.z - hole.z)), yaw: Math.PI / 2 };
  };
  const slatN = Math.floor(belt.total / 0.3);
  const slats = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.03, Math.min(bhd - island.d / 2, bhw - island.w / 2) * 2 + 0.1), new THREE.MeshStandardMaterial({ color: 0x8a929c, roughness: 0.35, metalness: 0.6 }), slatN);
  slats.receiveShadow = true;
  group.add(slats);
  const dummy = new THREE.Object3D();
  const bag = (i: number) => {
    const g = new THREE.Group();
    const k = new Kit(g);
    const rr = rng(40 + i);
    const c = SUITCASES[i % SUITCASES.length];
    if (i % 3 === 2) { // a duffel
      k.part(new THREE.CapsuleGeometry(0.17, 0.45, 4, 10), c, 0, 0.17, 0, { mat: 'satin', rz: Math.PI / 2 });
      k.box(0, 0.32, 0, 0.3, 0.04, 0.05, 0x1a1a1e);
    } else suitcase(k, c, 0.6 + rr() * 0.15, 0.42, 0.24 + rr() * 0.06);
    k.flush();
    group.add(g);
    return { g, rr };
  };
  const RIDERS = low ? 10 : 20;
  const riders = Array.from({ length: RIDERS }, (_, i) => {
    const { g, rr } = bag(i);
    return { g, u: (i / RIDERS) * belt.total + rr() * 0.6, ry: (rr() - 0.5) * 0.5 };
  });
  let beltU = 0;
  const placeBelt = () => {
    for (let i = 0; i < slatN; i++) {
      const p = belt.at(beltU + (i / slatN) * belt.total);
      dummy.position.set(hole.x + p.x, 0.4, hole.z + p.z);
      dummy.rotation.set(0.2, -p.a, 0, 'YXZ');
      dummy.updateMatrix();
      slats.setMatrixAt(i, dummy.matrix);
    }
    slats.instanceMatrix.needsUpdate = true;
    for (const r of riders) {
      const p = belt.at(beltU + r.u);
      r.g.position.set(hole.x + p.x, 0.43, hole.z + p.z);
      r.g.rotation.set(0.2, -p.a + r.ry, 0, 'YXZ');
    }
  };
  placeBelt();

  // ------------------------------------------------ the thrown suitcases (sim/bags.ts)
  const beacons = [-1, 1].map((sx) => {
    const x = island.x + sx * (island.w / 2 - 0.3), y = island.h + 0.42;
    const core = glowSprite(x, y, island.z, 0.6, AMBER, 0);
    const beams = [0, 1].map(() => glowSprite(x, y, island.z, 1.4, AMBER, 0));
    group.add(core, ...beams);
    return { x, y, core, beams };
  });
  const claimGlow = lightPool(hole.x, hole.z, hole.w * 0.75, AMBER, 0);
  group.add(claimGlow);
  const laneW = BAGS.size * BAGS.danger * S;
  // Bursts: the shell splits in two and the clothes go everywhere, settle and fade.
  const CLOTH_N = low ? 14 : 26, BURSTS = 4;
  const cloth = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.03, 0.38), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), CLOTH_N * BURSTS);
  cloth.castShadow = !low;
  cloth.frustumCulled = false;
  group.add(cloth);
  const cr = rng(77);
  const pieces = Array.from({ length: CLOTH_N * BURSTS }, (_, i) => {
    cloth.setColorAt(i, new THREE.Color(CLOTHES[Math.floor(cr() * CLOTHES.length)]));
    return { p: new THREE.Vector3(0, -50, 0), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), sx: 0.6 + cr() * 0.9, sz: 0.6 + cr() * 0.8, life: -1 };
  });
  cloth.instanceColor!.needsUpdate = true;
  const bursts = Array.from({ length: BURSTS }, () => {
    const halves = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.95 * S, 0.2, 0.66 * S), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.1 })); m.castShadow = true; m.visible = false; group.add(m); return { m, v: new THREE.Vector3(), w: new THREE.Vector3(), life: -1 }; });
    const flash = glowSprite(0, 0.6, 0, 3.2 * S, 0xfff0d0, 0);
    const dust = glowSprite(0, 0.4, 0, 2 * S, 0xe8dcc8, 0);
    group.add(flash, dust);
    return { halves, flash, dust, t: -1 };
  });
  let burstI = 0;
  let rumbleNow = 0;
  const burst = (at: { x: number; z: number }, dir: { x: number; z: number }, color: number) => {
    const b = bursts[burstI % BURSTS];
    const base = (burstI % BURSTS) * CLOTH_N;
    burstI++;
    b.t = 0;
    b.flash.position.set(at.x, 0.6, at.z);
    b.dust.position.set(at.x, 0.4, at.z);
    rumbleNow = Math.max(rumbleNow, 0.35);
    // It bounces back off what stopped it: everything flies back the way it came, fanned out.
    const bx = -dir.x, bz = -dir.z, nx = -bz, nz = bx;
    b.halves.forEach((h, i) => {
      (h.m.material as THREE.MeshStandardMaterial).color.setHex(color);
      h.m.position.set(at.x, 0.3 + i * 0.2, at.z);
      h.m.rotation.set(0, Math.atan2(-dir.z, dir.x), 0);
      h.m.scale.setScalar(1);
      const side = i ? 1 : -1;
      h.v.set((bx * 3 + nx * side * 2.2) * S, 4 + i * 1.5, (bz * 3 + nz * side * 2.2) * S);
      h.w.set(side * 6, (cr() - 0.5) * 6, side * 4);
      h.life = 0;
      h.m.visible = true;
    });
    for (let i = 0; i < CLOTH_N; i++) {
      const c = pieces[base + i];
      const sp = (1.5 + cr() * 5) * S, side = (cr() - 0.5) * 2.4;
      c.p.set(at.x + (cr() - 0.5) * 0.4, 0.4 + cr() * 0.3, at.z + (cr() - 0.5) * 0.4);
      c.v.set((bx + nx * side) * sp, 3 + cr() * 5, (bz + nz * side) * sp);
      c.r.set(cr() * 6, cr() * 6, cr() * 6);
      c.w.set((cr() - 0.5) * 16, (cr() - 0.5) * 10, (cr() - 0.5) * 16);
      c.life = 0;
    }
  };
  const tickBursts = (dt: number) => {
    for (const b of bursts) {
      if (b.t < 0) continue;
      b.t += dt;
      (b.flash.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - b.t / 0.18);
      const k = Math.min(1, b.t / 0.9);
      b.dust.scale.setScalar((1.5 + k * 3.5) * S);
      (b.dust.material as THREE.SpriteMaterial).opacity = 0.5 * (1 - k);
      for (const h of b.halves) {
        if (h.life < 0) continue;
        h.life += dt;
        if (h.m.position.y > 0.1 || h.v.y > 0) {
          h.v.y -= 16 * dt;
          h.m.position.addScaledVector(h.v, dt);
          h.m.rotation.x += h.w.x * dt; h.m.rotation.y += h.w.y * dt; h.m.rotation.z += h.w.z * dt;
          if (h.m.position.y < 0.1) { h.m.position.y = 0.1; h.v.multiplyScalar(0.35); h.v.y = Math.abs(h.v.y) > 1.5 ? -h.v.y * 0.4 : 0; h.w.multiplyScalar(0.4); if (h.v.y === 0) { h.m.rotation.x = Math.round(h.m.rotation.x / Math.PI) * Math.PI; h.m.rotation.z = Math.round(h.m.rotation.z / Math.PI) * Math.PI; } }
        } else { h.v.multiplyScalar(Math.max(0, 1 - dt * 6)); h.m.position.addScaledVector(h.v, dt); }
        const fade = h.life > 3 ? Math.max(0, 1 - (h.life - 3) / 0.5) : 1;
        h.m.scale.setScalar(Math.max(0.001, fade));
        if (fade <= 0) { h.life = -1; h.m.visible = false; }
      }
      if (b.t > 4) b.t = -1;
    }
    let any = false;
    for (let i = 0; i < pieces.length; i++) {
      const c = pieces[i];
      if (c.life < 0) continue;
      any = true;
      c.life += dt;
      if (c.p.y > 0.02 || c.v.y > 0) {
        // Cloth flutters: it falls slowly and drifts, turning over.
        c.v.y = Math.max(-2.6, c.v.y - 12 * dt);
        c.v.x *= Math.max(0, 1 - dt * 1.6); c.v.z *= Math.max(0, 1 - dt * 1.6);
        c.p.addScaledVector(c.v, dt);
        c.r.x += c.w.x * dt; c.r.y += c.w.y * dt; c.r.z += c.w.z * dt;
        if (c.p.y <= 0.02) { c.p.y = 0.02; c.r.x = 0; c.r.z = 0; c.v.set(c.v.x * 0.3, 0, c.v.z * 0.3); }
      } else { c.v.multiplyScalar(Math.max(0, 1 - dt * 5)); c.p.addScaledVector(c.v, dt); }
      const fade = c.life > 3.2 ? Math.max(0, 1 - (c.life - 3.2) / 0.6) : 1;
      dummy.position.copy(c.p); dummy.rotation.copy(c.r); dummy.scale.set(c.sx * fade * S, 1, c.sz * fade * S);
      if (fade <= 0) { c.life = -1; dummy.position.y = -50; }
      dummy.updateMatrix();
      cloth.setMatrixAt(i, dummy.matrix);
    }
    dummy.scale.set(1, 1, 1);
    if (any) cloth.instanceMatrix.needsUpdate = true;
  };
  for (let i = 0; i < pieces.length; i++) { dummy.position.set(0, -50, 0); dummy.updateMatrix(); cloth.setMatrixAt(i, dummy.matrix); }
  cloth.instanceMatrix.needsUpdate = true;

  // The two thrown suitcases (one per half): a model each, re-coloured per throw; their lit lanes, rebuilt per throw.
  interface BagView { idx: number; obj: THREE.Group; inner: THREE.Group; shells: THREE.Group[]; lane: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; throwI: number; lastD: number; spin: number }
  const views: BagView[] = [];
  const HOP = 12; // ticks: the hop off the belt, over the rim, to the start of its lane
  const mover = (m: MoverDef, index: number) => {
    const obj = new THREE.Group();
    const inner = new THREE.Group();
    const side = m.variant ?? 0;
    // One model per shell colour (the kit's materials are shared, so no tinting): the throw's is shown.
    const shells = SHELLS.map((c) => { const g = new THREE.Group(); const kk = new Kit(g); suitcase(kk, c); kk.flush(); g.visible = false; inner.add(g); return g; });
    inner.scale.setScalar(S);
    obj.add(inner);
    obj.visible = false;
    const lane = new THREE.Mesh(new THREE.BufferGeometry(), laneMat());
    lane.position.y = 0.035 + side * 0.0006;
    lane.renderOrder = 4;
    lane.visible = false;
    lane.frustumCulled = false;
    group.add(lane);
    const ring = new THREE.Mesh(new THREE.RingGeometry(laneW * 0.5, laneW * 0.66, 32), new THREE.MeshBasicMaterial({ color: LANE, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 5;
    ring.visible = false;
    group.add(ring);
    views.push({ idx: index, obj, inner, shells, lane, ring, throwI: -1, lastD: -1e9, spin: side ? 1 : -1 });
    return obj;
  };
  const bagColor = (i: number, side: number) => SHELLS[(i * 3 + side * 4) % SHELLS.length];
  const tickBags = (f: Parameters<NonNullable<ReturnType<ThemeFn>['update']>>[0]) => {
    rumbleNow = Math.max(0, rumbleNow - f.dt * 3);
    let jam = 0;
    for (const v of views) {
      const mm = f.movers?.[v.idx];
      const obj = v.obj, inner = v.inner;
      obj.visible = false;
      v.lane.visible = v.ring.visible = false;
      if (!mm || mm.kind !== 'bag' || !mm.lanes) { v.throwI = -1; continue; }
      const side = mm.variant ?? 0;
      const ta = bagThrowAt(mm, moverPhase(mm, f.tick));
      if (!ta) continue;
      const t = mm.lanes[ta.i], d = ta.d; // the throw it's on, and ticks since it was thrown
      const color = bagColor(ta.i, side);
      if (v.throwI !== ta.i) {
        v.throwI = ta.i;
        setLane(v.lane.geometry, t.from, t.to, laneW);
        v.ring.position.set(t.to.x, 0.045, t.to.z);
        v.shells.forEach((g, j) => { g.visible = SHELLS[j] === color; });
        v.lastD = d;
      }
      // Where it jams: on the belt right behind the start of its lane (yusef's friend 2026-12-14: bags
      // used to come up out of the nearest flap, up to 5 m away, and fly sideways across the belt).
      const bp = beltSpot(t.from), heading = Math.atan2(-t.dir.z, t.dir.x);
      // Its lane: chevrons pulse while it rattles on the belt, then fill behind it as it goes.
      let on = 0, passed = -10;
      if (d >= -BAGS.warn && d < 0) { on = Math.min(1, (d + BAGS.warn) / 18) * (0.72 + 0.28 * Math.sin(f.time * 14)); jam = Math.max(jam, Math.min(1, (d + BAGS.warn) / 12)); }
      else if (d >= 0 && d <= t.ticks + 20) on = d <= t.ticks ? 1 : 1 - (d - t.ticks) / 20;
      if (d >= t.ticks) passed = t.len + 2; // landed: the lane is all behind it (no flash of the whole lane)
      if (d >= -BAGS.warn && d < -HOP) { // stuck on the belt, rattling, the belt grinding under it
        obj.position.set(bp.x, 0.43, bp.z);
        obj.rotation.y = 0;
        inner.position.set(0, Math.abs(Math.sin(f.time * 38)) * 0.05, 0);
        inner.rotation.set(Math.sin(f.time * 29) * 0.06, bp.yaw + Math.sin(f.time * 23) * 0.1, 0);
        obj.visible = true;
      } else if (d >= -HOP && d < 0) { // flung off the belt, over the rim, to the start of its lane
        const k = (d + HOP) / HOP, e = k * k * (3 - 2 * k);
        obj.position.set(bp.x + (t.from.x - bp.x) * k, 0.43 * (1 - k) + 0.5 * Math.sin(k * Math.PI), bp.z + (t.from.z - bp.z) * k);
        obj.rotation.y = 0;
        inner.position.set(0, 0, 0);
        let turn = heading + v.spin * 0.6 - bp.yaw;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn)); // the short way round
        inner.rotation.set(0, bp.yaw + turn * e, -0.4 * Math.sin(k * Math.PI));
        obj.visible = true;
      } else if (d >= 0 && d < t.ticks) { // sliding and tumbling down the lane (where the sim has it)
        const along = Math.hypot(obj.position.x - t.from.x, obj.position.z - t.from.z);
        passed = along; // the lane's uv runs in arena meters
        const left = Math.max(0, 1 - along / t.len);
        obj.position.y = 0;
        inner.position.set(0, 0.22 * Math.abs(Math.sin(along * 1.3)) * (0.4 + 0.6 * left), 0);
        inner.rotation.set(0.25 * Math.sin(along * 2.6) * left, heading - obj.rotation.y + v.spin * (0.6 + along * 0.7), 0.15 * Math.sin(along * 1.9));
        obj.visible = true;
      }
      v.lane.material.uniforms.uOn.value = on;
      v.lane.material.uniforms.uTime.value = f.time;
      v.lane.material.uniforms.uPassed.value = passed;
      v.lane.visible = v.ring.visible = on > 0.001;
      v.ring.material.opacity = Math.min(1, on * 1.2);
      // It slams into what stopped it and bursts open.
      if (v.lastD < t.ticks && d >= t.ticks && d - v.lastD < 30) burst({ x: t.to.x + t.dir.x * 0.5 * S, z: t.to.z + t.dir.z * 0.5 * S }, t.dir, color);
      v.lastD = d;
    }
    tickBursts(f.dt);
    // It jams: the belt races, the beacons spin, the sign says stand clear, the claim area glows amber.
    beltU += f.dt * 1.6 * jam;
    for (const b of beacons) {
      (b.core.material as THREE.SpriteMaterial).opacity = jam * (0.75 + 0.25 * Math.sin(f.time * 20));
      b.beams.forEach((s, i) => {
        const a = f.time * 9 + i * Math.PI;
        s.position.set(b.x + Math.cos(a) * 0.45, b.y, island.z + Math.sin(a) * 0.45);
        (s.material as THREE.SpriteMaterial).opacity = jam * 0.8 * Math.max(0, Math.cos(a - 0.6));
      });
    }
    (claimGlow.material as THREE.MeshBasicMaterial).opacity = jam * (0.18 + 0.1 * Math.sin(f.time * 18));
    if (faceMat && faceCalm && faceAlarm) {
      const face = jam > 0 && Math.sin(f.time * 9) > -0.3 ? faceAlarm : faceCalm;
      if (faceMat.map !== face) { faceMat.map = face; faceMat.needsUpdate = true; }
    }
  };

  // Low sun through the glass: long warm patches on the floor, and the sun itself on the horizon.
  for (let x = -hx + 1.5; x < hx; x += 6) group.add(lightPool(x + 2, -hz + 4.5, 3.6, 0xffa860, 0.14));
  group.add(glowSprite(-70, 6, -hz - 130, 70, 0xffa050, 0.75));
  group.add(glowSprite(-70, 6, -hz - 130, 22, 0xfff0c0, 0.9));

  // Jets climbing out and coming in, low over the gates (visual only): one every 10 s, alternating.
  // Each crosses in 9 s, just over the jet bridges; the camera barely sees past the glass, but the
  // low sun throws their long shadows in across the terminal floor.
  const FLY_Z = -hz - 12, PER = 20, CROSS = 9;
  const jets = [0x2a5ab8, 0xe8a020].map((liv, i) => {
    const g = new THREE.Group();
    const k = new Kit(g);
    jet(k, 22, liv);
    k.flush();
    g.add(glowSprite(22 * 0.46, 1.9, 0, 3, 0xfff0d0, 0.9)); // landing light
    const strobe = glowSprite(-22 * 0.02, 1.9, 22 * 0.44, 1.4, 0xffffff, 0);
    g.add(strobe);
    group.add(g);
    g.visible = false;
    return { g, strobe, dep: i === 0, off: i * 10 };
  });
  void low;

  let boardT = 0;
  return {
    mover,
    rumble: () => rumbleNow,
    // Sunset: a low warm sun from the far side, through the glass; a dusky fill.
    look: { bg: 0xd8875e, fog: [0xc8805e, 70, 180], hemi: [0xffe2cc, 0x4a4250, 1.15], sun: [0xffb070, 2.3], sunPos: [-18, 12, -26], exposure: 1.0 },
    update: (f) => {
      tickWind(f.time);
      for (const fl of jets) {
        const u = (((f.time - 1 - fl.off) % PER) + PER) % PER / CROSS; // 0..1 while crossing
        fl.g.visible = u < 1;
        if (!fl.g.visible) continue;
        if (fl.dep) { // climbing out to the right
          const x = -60 + 130 * u;
          fl.g.position.set(x, 6 + 6 * u, FLY_Z);
          fl.g.rotation.set(0, 0, 0.16);
        } else { // coming in from the right, nose a touch up
          const x = 70 - 130 * u;
          fl.g.position.set(x, 12 - 5 * u, FLY_Z - 2);
          fl.g.rotation.set(0, Math.PI, 0.06);
        }
        (fl.strobe.material as THREE.SpriteMaterial).opacity = (f.time * 1.3 + fl.off) % 1 < 0.08 ? 1 : 0;
      }
      // Baggage claim: the belt turns.
      beltU += f.dt * 0.45;
      tickBags(f);
      placeBelt();
      boardT += f.dt;
      if (Math.floor(boardT) !== Math.floor(boardT - f.dt) && Math.floor(boardT) % 2 === 0) drawBoard(boardT);
    },
  };
};
