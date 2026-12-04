import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, tickWind, windMat } from './kit';
import { carBody, shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Diner: a roomy all-night waffle joint (yusef 2026-12-04: the checker floor was distracting, make it
 * feel like a 24-hour roadside waffle diner; no real chain's name or logo). A plain warm quarry-tile
 * floor, a wood-laminate counter with burgundy stools in front of the open grill, brown and mustard
 * vinyl booths under the windows, wood-panelled walls with a yellow band and a lit yellow letter-tile
 * sign, a jukebox, a pair of arcade cabinets, a glass-block divider. A yellow OPEN 24 HRS sign outside.
 */

const RED = 0xc8283a, CHROME = 0xd8dde2, CREAM = 0xf2ead8, PINK = 0xff4aa0, CYAN = 0x3ae8ff;
const WOOD = 0x5a3420, LAMINATE = 0xd8c8a4, MUSTARD = 0xf2c21a, BURGUNDY = 0x6e2418, TAN = 0x9a6a32;

function counter(k: Kit, b: Box) {
  const body = 1.05, bd = b.d - 0.5;
  k.box(b.x, 0, b.z, b.w, 0.14, bd, 0x2a2a2e, { mat: 'metal' }); // kick plate
  k.box(b.x, 0.14, b.z, b.w, body - 0.2, bd, WOOD, { mat: 'satin' });
  for (const y of [0.32, 0.58, 0.84]) for (const s of [-1, 1]) k.box(b.x, y, b.z + s * (bd / 2 + 0.005), b.w, 0.04, 0.01, CHROME, { mat: 'metal' });
  k.box(b.x, body - 0.06, b.z, b.w + 0.1, 0.07, bd + 0.16, LAMINATE, { mat: 'glossy' });
  k.box(b.x, body - 0.08, b.z, b.w + 0.12, 0.03, bd + 0.18, CHROME, { mat: 'metal' });
  // The pass-through shelf down the middle: a stainless wall up to chest height, order tickets on it.
  k.box(b.x, body, b.z, b.w - 0.3, b.h - body, 0.22, 0xb8bec4, { mat: 'metal' });
  k.box(b.x, b.h - 0.02, b.z, b.w - 0.1, 0.05, 0.44, CHROME, { mat: 'metal' });
  const r = rng(Math.round(b.x * 7 + 3));
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) k.box(b.x - b.w / 2 + 0.5 + i * 0.75, body + 0.18 + r() * 0.06, b.z + s * 0.12, 0.16, 0.2, 0.005, 0xfffbe8);
  // Things on the counter: ketchup and mustard, napkins, a cake stand, a coffee pot on a warmer.
  for (const s of [-1, 1]) {
    const z = b.z + s * (bd / 2 - 0.12);
    for (let x = -b.w / 2 + 0.7; x < b.w / 2 - 0.4; x += 1.6) {
      k.cyl(b.x + x, body, z, 0.035, 0.18, RED, { seg: 8, mat: 'glossy' });
      k.cyl(b.x + x + 0.1, body, z, 0.035, 0.18, 0xf0c020, { seg: 8, mat: 'glossy' });
      k.box(b.x + x + 0.28, body, z, 0.12, 0.13, 0.08, CHROME, { mat: 'metal' });
    }
  }
  k.cyl(b.x + 2.2, body, b.z - 0.25, 0.18, 0.02, CHROME, { seg: 14, mat: 'metal' });
  k.cyl(b.x + 2.2, body + 0.02, b.z - 0.25, 0.16, 0.12, 0xf4e0c0, { seg: 14 });
  k.cyl(b.x - 2.3, body, b.z + 0.25, 0.08, 0.2, 0x3a2a1e, { seg: 10, mat: 'glossy' });
  // Stools along both sides (inside the counter's cover, so they block with it).
  for (const s of [-1, 1]) for (let x = -b.w / 2 + 0.45; x < b.w / 2; x += 0.85) {
    const z = b.z + s * (b.d / 2 - 0.13);
    k.cyl(b.x + x, 0, z, 0.16, 0.03, CHROME, { seg: 12, mat: 'metal' });
    k.cyl(b.x + x, 0.03, z, 0.035, 0.6, CHROME, { seg: 8, mat: 'metal' });
    k.cyl(b.x + x, 0.63, z, 0.16, 0.1, BURGUNDY, { seg: 14, mat: 'glossy' });
    k.cyl(b.x + x, 0.62, z, 0.165, 0.02, CHROME, { seg: 14, mat: 'metal' });
  }
}

function pieCase(k: Kit, b: Box) {
  // A chrome cabinet with a lit window: three shelves of pies and cakes.
  k.box(b.x, 0, b.z, b.w, b.h, b.d, CHROME, { mat: 'metal' });
  const face = b.z < 0 ? -1 : 1;
  for (const f of [face, -face]) {
    k.box(b.x, 0.5, b.z + f * (b.d / 2 + 0.005), b.w - 0.16, b.h - 0.62, 0.01, 0xffd890, { mat: 'glow' });
    for (let s = 0; s < 3; s++) {
      const y = 0.55 + s * 0.27;
      k.box(b.x, y, b.z + f * (b.d / 2 + 0.012), b.w - 0.18, 0.02, 0.012, 0xa8acb0, { mat: 'metal' });
      for (let i = 0; i < 4; i++) {
        const x = b.x - b.w / 2 + 0.3 + i * (b.w - 0.6) / 3;
        k.part(new THREE.CylinderGeometry(0.2, 0.2, 0.13, 14, 1, false, 0, Math.PI), [0xc8783a, 0xf0b8c8, 0x8a2a2a, 0xe8a830][(i + s) % 4], x, y + 0.08, b.z + f * (b.d / 2 + 0.03), { ry: f > 0 ? Math.PI / 2 : -Math.PI / 2 });
      }
    }
  }
  k.box(b.x, b.h, b.z, b.w + 0.06, 0.05, b.d + 0.06, 0xa8acb0, { mat: 'metal' });
}

function booth(k: Kit, b: Box, c: number) {
  // Two high-backed tufted benches facing a chrome-edged table.
  for (const s of [-1, 1]) {
    const x = b.x + s * (b.w / 2 - 0.32);
    k.box(x, 0, b.z, 0.64, 0.46, b.d, shade(c, 0.85), { mat: 'glossy' });
    k.box(x + s * 0.22, 0.46, b.z, 0.2, b.h - 0.5, b.d, c, { mat: 'glossy' });
    for (let z = -b.d / 2 + 0.25; z < b.d / 2; z += 0.4) k.box(x + s * 0.12, 0.6, b.z + z, 0.02, b.h - 0.75, 0.03, shade(c, 0.7)); // tufting
    k.box(x + s * 0.22, b.h - 0.06, b.z, 0.26, 0.07, b.d + 0.02, CHROME, { mat: 'metal' });
  }
  k.cyl(b.x, 0, b.z, 0.06, 0.72, CHROME, { seg: 8, mat: 'metal' });
  k.box(b.x, 0.72, b.z, b.w - 1.5, 0.05, b.d * 0.72, CREAM, { mat: 'glossy' });
  k.box(b.x, 0.715, b.z, b.w - 1.46, 0.035, b.d * 0.72 + 0.04, CHROME, { mat: 'metal' });
  // A milkshake with a straw, a napkin box, a tabletop jukebox selector.
  k.cyl(b.x - 0.2, 0.77, b.z + 0.25, 0.06, 0.22, 0xffc8d8, { seg: 10, r2: 0.08, mat: 'glossy' });
  k.box(b.x - 0.16, 0.99, b.z + 0.25, 0.015, 0.16, 0.015, RED, { rz: 0.3 });
  k.box(b.x + 0.2, 0.77, b.z - 0.3, 0.14, 0.16, 0.1, CHROME, { mat: 'metal' });
  k.box(b.x, 0.77, b.z + (b.z < 0 ? -1 : 1) * (b.d * 0.3), 0.3, 0.2, 0.12, CHROME, { mat: 'metal' });
}

function glassBlocks(k: Kit, b: Box) {
  // A glass-block divider on a chrome base: frosted squares, lit from inside.
  const alongZ = b.d >= b.w, len = Math.max(b.w, b.d), t = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, alongZ ? Math.PI / 2 : 0, () => {
    k.box(0, 0, 0, len, 0.2, t, CHROME, { mat: 'metal' });
    const n = Math.round(len / 0.3), m = Math.round((b.h - 0.25) / 0.3);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const x = -len / 2 + (i + 0.5) * (len / n), y = 0.2 + j * ((b.h - 0.25) / m);
      k.box(x, y + 0.01, 0, len / n - 0.03, (b.h - 0.25) / m - 0.03, t * 0.7, shade(0xbfe8ec, 0.9 + ((i + j) % 3) * 0.06), { mat: 'glossy' });
    }
    k.box(0, b.h - 0.05, 0, len + 0.04, 0.05, t + 0.04, CHROME, { mat: 'metal' });
  });
}

function jukebox(k: Kit, b: Box): THREE.Mesh[] {
  // A rounded-top Wurlitzer: wood sides, glowing color tubes round the arch, a record window.
  const out: THREE.Mesh[] = [];
  const face = b.x < 0 ? 1 : -1;
  k.box(b.x, 0, b.z, b.w * 0.95, b.h * 0.72, b.d, 0x6a3a22, { mat: 'glossy' });
  k.part(new THREE.CylinderGeometry(b.d / 2, b.d / 2, b.w * 0.95, 20, 1, false, 0, Math.PI), 0x6a3a22, b.x, b.h * 0.72, b.z, { rx: Math.PI / 2, ry: 0, rz: Math.PI / 2, mat: 'glossy' });
  k.box(b.x + face * (b.w * 0.48), b.h * 0.15, b.z, 0.02, b.h * 0.3, b.d * 0.7, 0xb8a070, { mat: 'metal' });
  k.box(b.x + face * (b.w * 0.48), b.h * 0.5, b.z, 0.02, b.h * 0.22, b.d * 0.6, 0x1a1a22, { mat: 'glossy' });
  const tubes = [PINK, 0xffb020, CYAN];
  tubes.forEach((c, i) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(b.d / 2 - 0.06 - i * 0.09, 0.03, 6, 20, Math.PI), new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
    m.position.set(b.x + face * (b.w * 0.49), b.h * 0.58, b.z);
    m.rotation.y = Math.PI / 2;
    out.push(m);
  });
  return out;
}

function arcade(k: Kit, b: Box, screens: THREE.Texture[]): THREE.Mesh[] {
  // Two cabinets side by side, facing the middle of the room.
  const out: THREE.Mesh[] = [];
  const face = b.x < 0 ? 1 : -1;
  for (let i = 0; i < 2; i++) {
    const z = b.z - b.d / 4 + i * (b.d / 2), c = i ? 0x2a2a6a : 0x1a1a1e;
    k.box(b.x, 0, z, b.w, b.h, b.d / 2 - 0.04, c, { mat: 'satin' });
    k.box(b.x + face * (b.w / 2 - 0.15), 0.85, z, 0.3, 0.12, b.d / 2 - 0.1, 0x2a2a2e, { mat: 'satin' }); // control deck
    k.sphere(b.x + face * (b.w / 2 - 0.08), 1.0, z - 0.12, 0.04, RED, { seg: 8 });
    for (let j = 0; j < 3; j++) k.cyl(b.x + face * (b.w / 2 - 0.12), 0.97, z + 0.02 + j * 0.08, 0.025, 0.02, [CYAN, 0xffd020, PINK][j], { seg: 8, mat: 'glow' });
    k.box(b.x + face * (b.w / 2 - 0.02), b.h - 0.32, z, 0.04, 0.24, b.d / 2 - 0.08, [PINK, CYAN][i], { mat: 'glow' }); // marquee
    k.box(b.x, 0, z + (i ? 1 : -1) * (b.d / 4 - 0.02), b.w + 0.02, b.h, 0.02, [PINK, CYAN][i], { mat: 'satin' }); // side art
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(b.d / 2 - 0.2, 0.42), new THREE.MeshBasicMaterial({ map: screens[i], toneMapped: false }));
    scr.position.set(b.x + face * (b.w / 2 + 0.005), 1.32, z);
    scr.rotation.y = face > 0 ? Math.PI / 2 : -Math.PI / 2;
    scr.rotation.x = -0.15;
    out.push(scr);
  }
  return out;
}

function plant(k: Kit, b: Box, mat: THREE.Material, seed: number) {
  const r = rng(seed);
  k.cyl(b.x, 0, b.z, b.w * 0.45, 0.6, CHROME, { seg: 14, r2: b.w * 0.5, mat: 'metal' });
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + r(), tilt = 0.25 + r() * 0.45;
    k.atR(b.x, 0.55, b.z, 0, a, 0, () => k.box(0.15, 0.5, 0, 0.12, 1.1, 0.4, shade(0x3a8a4a, 0.8 + r() * 0.4), { mat, rz: -tilt }));
  }
}

export const diner: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const r = rng(91);

  // Floor: plain warm quarry tile, low contrast so it never fights the players (yusef: the checks were distracting).
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    const ppm = w / W, t = 0.6 * ppm;
    g.fillStyle = '#5c3a2c'; g.fillRect(0, 0, w, h);
    const rr = rng(4);
    // Each tile a hair lighter or darker, then faint grout.
    for (let x = 0; x < w; x += t) for (let y = 0; y < h; y += t) { g.fillStyle = `rgba(${rr() < 0.5 ? '0,0,0' : '255,220,190'},${0.008 + rr() * 0.012})`; g.fillRect(x, y, t, t); }
    g.strokeStyle = 'rgba(30,14,8,0.06)'; g.lineWidth = Math.max(1, 0.025 * ppm);
    g.beginPath();
    for (let x = 0; x <= w; x += t) { g.moveTo(x, 0); g.lineTo(x, h); }
    for (let y = 0; y <= h; y += t) { g.moveTo(0, y); g.lineTo(w, y); }
    g.stroke();
    // Worn paths in front of the counter and the booths: a slightly lighter, soft wash.
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.45);
    gr.addColorStop(0, 'rgba(255,220,190,0.06)'); gr.addColorStop(1, 'rgba(255,220,190,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 0.55));

  // Walls: windows along the far side, a wood-panelled wall with a yellow band and the letter-tile sign on the left,
  // knee-high on the near sides so you can see in.
  const WH = 3.4;
  const night = canvasTex(512, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#1a1430'); gr.addColorStop(1, '#2a2040');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const rr = rng(13);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,${180 + rr() * 60 | 0},${120 + rr() * 100 | 0},${0.2 + rr() * 0.3})`; g.fillRect(rr() * w, h * 0.55 + rr() * h * 0.3, 2 + rr() * 6, 2 + rr() * 3); }
  }, [4, 1]);
  kit.box(0, 0, -hz - 0.25, W + 1, 0.95, 0.5, WOOD, { mat: 'satin' });
  kit.box(0, 0.95, -hz - 0.25, W + 1, 0.06, 0.52, CHROME, { mat: 'metal' });
  kit.box(0, WH - 0.4, -hz - 0.25, W + 1, 0.4, 0.5, MUSTARD, { mat: 'satin' });
  for (let x = -hx; x <= hx; x += 3.4) kit.box(x, 1.0, -hz - 0.25, 0.12, WH - 1.4, 0.4, CHROME, { mat: 'metal' });
  const win = new THREE.Mesh(new THREE.PlaneGeometry(W + 1, WH - 1.4), new THREE.MeshBasicMaterial({ map: night }));
  win.position.set(0, 1.0 + (WH - 1.4) / 2, -hz - 0.3);
  group.add(win);
  // Wood panelling (vertical boards) below, a yellow band above.
  const tiles = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#5a3420'; g.fillRect(0, 0, w, h * 0.72);
    const rr = rng(21);
    for (let x = 0; x < w; x += 16) { g.fillStyle = `rgba(0,0,0,${0.08 + rr() * 0.12})`; g.fillRect(x, 0, 2, h * 0.72); g.fillStyle = `rgba(255,200,150,${rr() * 0.05})`; g.fillRect(x + 2, 0, 14, h * 0.72); }
    g.fillStyle = '#f2c21a'; g.fillRect(0, h * 0.72, w, h * 0.28);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, h * 0.72, w, 2);
  }, [D / 4.8, 1]);
  kit.box(-hx - 0.25, 0, 0, 0.5, WH, D + 1, CREAM, { mat: 'satin' });
  const tw = new THREE.Mesh(new THREE.PlaneGeometry(D, WH), new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.4 }));
  tw.position.set(-hx + 0.005, WH / 2, 0); tw.rotation.y = Math.PI / 2;
  group.add(tw);
  kit.box(-hx + 0.03, 1.0, 0, 0.04, 0.06, D, CHROME, { mat: 'metal' });
  // The sign: lit yellow square tiles, one black block letter each (a generic all-night waffle joint).
  const sign = canvasTex(896, 160, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const word = 'WAFFLES', n = word.length, cell = w / n;
    g.font = '900 104px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      g.shadowColor = '#ffd84a'; g.shadowBlur = 16; g.fillStyle = '#ffd21e'; g.fillRect(i * cell + 5, 14, cell - 10, h - 28);
      g.shadowBlur = 0; g.fillStyle = '#141414'; g.fillText(word[i], i * cell + cell / 2, h / 2 + 4);
    }
  });
  const signMat = new THREE.MeshBasicMaterial({ map: sign, transparent: true, toneMapped: false, depthWrite: false });
  const signM = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.0), signMat);
  signM.position.set(-hx + 0.04, 2.35, -1); signM.rotation.y = Math.PI / 2;
  group.add(signM);
  // A warm light strip running round the top of the walls.
  kit.box(0, WH - 0.5, -hz + 0.02, W, 0.05, 0.05, 0xffd060, { mat: 'glow' });
  kit.box(-hx + 0.04, WH - 0.5, 0, 0.05, 0.05, D, 0xffd060, { mat: 'glow' });
  // A wall clock.
  kit.cyl(-hx + 0.05, 2.4, 5.2, 0.4, 0.04, CHROME, { rz: Math.PI / 2, seg: 20, mat: 'metal' });
  kit.cyl(-hx + 0.08, 2.4, 5.2, 0.34, 0.02, CREAM, { rz: Math.PI / 2, seg: 20 });
  for (const [x, z, w, d] of [[0, hz + 0.2, W + 1, 0.4], [hx + 0.2, 0, 0.4, D + 1]] as const) {
    kit.box(x, 0, z, w, 0.55, d, WOOD, { mat: 'satin' });
    kit.box(x, 0.55, z, w + 0.06, 0.06, d + 0.06, CHROME, { mat: 'metal' });
  }

  // The street outside: wet road, a sign pole flashing EAT, a convertible at the curb.
  kit.flat(0, -0.05, -hz - 7, 120, 12, 0x1a1a22, { mat: 'glossy' });
  for (let x = -40; x < 40; x += 6) kit.flat(x, -0.04, -hz - 8, 3, 0.15, 0xd8c060);
  kit.flat(0, -0.04, -hz - 1.5, 120, 2.4, 0x5a5a62, { mat: 'rough' });
  kit.at(-6, 0, -hz - 4, 0, () => carBody(kit, 4.6, 1.9, 0x3ac8c0));
  kit.at(9, 0, -hz - 4.2, Math.PI, () => carBody(kit, 4.3, 1.8, 0xd8486a));
  kit.box(12, 0, -hz - 2.6, 0.2, 6, 0.2, 0x3a3a42, { mat: 'metal' });
  const eat = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.3), new THREE.MeshBasicMaterial({ map: canvasTex(288, 116, (g, w, h) => {
    g.fillStyle = '#ffd21e'; g.fillRect(0, 0, w, h); g.fillStyle = '#141414';
    g.font = '900 50px Impact, "Arial Black", sans-serif'; g.textAlign = 'center';
    g.fillText('OPEN', w / 2, 52); g.fillText('24 HRS', w / 2, 102);
  }), toneMapped: false }));
  eat.position.set(12, 5.6, -hz - 2.5);
  group.add(eat);

  // Cover.
  ctx.boxes('counter').forEach((b) => counter(kit, b));
  ctx.boxes('piecase').forEach((b) => pieCase(kit, b));
  ctx.boxes('booth').forEach((b, i) => booth(kit, b, i % 2 ? TAN : BURGUNDY));
  ctx.boxes('planter').forEach((b) => glassBlocks(kit, b));
  const leaf = windMat('satin', 0.02, 0.8);
  ctx.boxes('plant').forEach((b, i) => plant(kit, b, leaf, 120 + i));
  const glows: THREE.Mesh[] = [];
  for (const b of ctx.boxes('jukebox')) for (const m of jukebox(kit, b)) { group.add(m); glows.push(m); }
  const screens = [0, 1].map((i) => canvasTex(128, 96, (g, w, h) => { g.fillStyle = '#05050a'; g.fillRect(0, 0, w, h); void i; }));
  const screenCtx = screens.map((t) => (t.image as HTMLCanvasElement).getContext('2d')!);
  for (const b of ctx.boxes('arcade')) for (const m of arcade(kit, b, screens)) group.add(m);

  // Light: warm pools under pendant lamps, pink and teal spill from the neon.
  for (const b of [...ctx.boxes('booth'), ...ctx.boxes('counter')]) group.add(lightPool(b.x, b.z, 2.6, 0xffe0b0, 0.22));
  group.add(lightPool(-hx + 1.5, -1, 4, 0xffd060, 0.22));
  for (const b of ctx.boxes('jukebox')) group.add(lightPool(b.x + (b.x < 0 ? 1 : -1), b.z, 2.2, 0xffa0d0, 0.35));
  const pendants: THREE.Sprite[] = [];
  for (const b of [...ctx.boxes('booth'), ...ctx.boxes('counter')]) {
    const s = glowSprite(b.x, WH + 0.2, b.z, 1.6, 0xffe0b0, 0.6); group.add(s); pendants.push(s);
  }
  const steam: { s: THREE.Sprite; t: number; x: number; z: number }[] = [];
  if (!low) for (const b of ctx.boxes('counter')) for (let i = 0; i < 4; i++) {
    const s = glowSprite(b.x - 2.3, 1.3, b.z + 0.25, 0.3, 0xffffff, 0); group.add(s); steam.push({ s, t: i / 4, x: b.x - 2.3, z: b.z + 0.25 });
  }
  void r;

  let blip = 0;
  return {
    look: { bg: 0x17110c, fog: [0x241a12, 40, 90], hemi: [0xfff0d8, 0x4a3828, 1.35], sun: [0xffe0c8, 2.2], sunPos: [-6, 30, 10], exposure: 1.12, fpsBg: 0x221a2a },
    update: (f) => {
      tickWind(f.time);
      // The jukebox tubes cycle.
      void signMat;
      glows.forEach((m, i) => { (m.material as THREE.MeshBasicMaterial).color.setHSL(((f.time * 0.15 + i * 0.12) % 1), 0.9, 0.6); });
      for (const p of pendants) (p.material as THREE.SpriteMaterial).opacity = 0.5 + Math.sin(f.time * 2 + p.position.x) * 0.05;
      for (const s of steam) {
        s.t = (s.t + f.dt * 0.4) % 1;
        s.s.position.set(s.x + Math.sin(s.t * 6) * 0.05, 1.3 + s.t * 0.7, s.z);
        s.s.scale.setScalar(0.15 + s.t * 0.4);
        (s.s.material as THREE.SpriteMaterial).opacity = Math.sin(s.t * Math.PI) * 0.35;
      }
      // Attract-mode screens: a little ship dodging falling blocks.
      blip += f.dt;
      if (blip > 1 / 15) {
        blip = 0;
        screenCtx.forEach((g, i) => {
          g.fillStyle = 'rgba(5,5,10,0.45)'; g.fillRect(0, 0, 128, 96);
          for (let k = 0; k < 6; k++) { g.fillStyle = [PINK, CYAN, 0xffd020].map((c) => css(c))[k % 3]; g.fillRect(((k * 37 + i * 19) % 120), ((f.time * 40 + k * 23) % 96), 6, 6); }
          g.fillStyle = '#ffffff'; g.fillRect(60 + Math.sin(f.time * 2 + i) * 40, 84, 10, 6);
        });
        screens.forEach((t) => { t.needsUpdate = true; });
      }
    },
  };
};
