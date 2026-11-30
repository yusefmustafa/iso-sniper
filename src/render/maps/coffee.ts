import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, tickWind, windMat } from './kit';
import { shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Coffee Shop: a cozy café on a rainy evening, close quarters. The counter and the pastry case
 * in the middle, booths along the window, little round tables, a sofa with a sleeping cat,
 * bookshelves. Rain runs down the big windows, people hurry past under umbrellas, cups steam.
 */

const WOOD = 0x7a5034, DARK = 0x4a2e1e;

function counter(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, b.h - 0.06, b.d, WOOD, { mat: 'satin' });
  for (let x = -b.w / 2 + 0.25; x < b.w / 2; x += 0.5) for (const s of [-1, 1]) k.box(b.x + x, 0.1, b.z + s * (b.d / 2 + 0.005), 0.04, b.h - 0.3, 0.01, DARK, { mat: 'satin' });
  k.box(b.x, b.h - 0.06, b.z, b.w + 0.12, 0.06, b.d + 0.12, 0xe8e4dc, { mat: 'glossy' }); // marble top
  // Espresso machine, grinder, register, a stack of cups.
  k.box(b.x - 1.2, b.h, b.z, 1.1, 0.5, 0.55, 0xc8ccd0, { mat: 'metal' });
  k.box(b.x - 1.2, b.h + 0.5, b.z, 1.0, 0.06, 0.5, 0x2a2a2e, { mat: 'metal' });
  for (const s of [-0.3, 0.3]) k.box(b.x - 1.2 + s, b.h + 0.12, b.z + 0.3, 0.1, 0.12, 0.1, 0x2a2a2e, { mat: 'metal' });
  k.box(b.x - 1.2, b.h + 0.36, b.z + 0.28, 0.6, 0.06, 0.02, 0xd02a2a, { mat: 'glow' });
  k.cyl(b.x - 0.2, b.h, b.z - 0.1, 0.12, 0.42, 0x2a2a2e, { mat: 'satin' });
  k.cone(b.x - 0.2, b.h + 0.42, b.z - 0.1, 0.14, 0.2, 0x8a8e94, { mat: 'metal', seg: 12 });
  k.box(b.x + 1.3, b.h, b.z, 0.5, 0.25, 0.4, 0x2a2a2e, { mat: 'satin', rx: -0.2 });
  k.box(b.x + 1.3, b.h + 0.25, b.z + 0.05, 0.4, 0.02, 0.28, 0x6ab8ff, { mat: 'glow', rx: -0.2 });
  for (let i = 0; i < 5; i++) k.cyl(b.x + 0.6, b.h + i * 0.09, b.z + 0.1, 0.07, 0.09, 0xf4f0e8, { seg: 10, r2: 0.08 });
}

function display(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, 0.7, b.d, DARK, { mat: 'satin' });
  k.box(b.x, 0.7, b.z, b.w, 0.04, b.d, 0xd8d4cc, { mat: 'satin' });
  // Pastries on two shelves.
  const r = rng(Math.round(b.x * 10));
  for (const y of [0.74, 0.92]) for (let i = 0; i < 6; i++) k.sphere(b.x - b.w * 0.4 + i * b.w * 0.16, y + 0.04, b.z + (r() - 0.5) * 0.3, 0.07, [0xd8a050, 0xb86a30, 0xf0d8a0, 0x8a4a2a][i % 4], { seg: 7, sy: 0.6, mat: 'satin' });
  k.box(b.x, 0.88, b.z, b.w - 0.06, 0.02, b.d - 0.06, 0xd8e8f0, { mat: 'glossy' });
}

function glassCase(b: Box): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h - 0.72, b.d), new THREE.MeshStandardMaterial({ color: 0xd8f0ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.25, depthWrite: false }));
  m.position.set(b.x, 0.72 + (b.h - 0.72) / 2, b.z);
  return m;
}

function booth(k: Kit, b: Box) {
  // Two high-backed red benches facing a table, the long side against the window.
  const leather = 0x8a2a2a;
  for (const s of [-1, 1]) {
    const x = b.x + s * (b.w / 2 - 0.3);
    k.box(x, 0, b.z, 0.6, 0.45, b.d, shade(leather, 0.9), { mat: 'satin' });
    k.box(x + s * 0.2, 0.45, b.z, 0.2, b.h - 0.45, b.d, leather, { mat: 'satin' });
    k.box(x + s * 0.2, b.h - 0.04, b.z, 0.24, 0.06, b.d + 0.02, DARK, { mat: 'satin' });
  }
  k.box(b.x, 0, b.z, 0.12, 0.7, 0.12, 0x2a2a2e, { mat: 'metal' });
  k.box(b.x, 0.7, b.z, b.w - 1.4, 0.05, b.d * 0.7, 0x9a6a44, { mat: 'glossy' });
  k.cyl(b.x - 0.2, 0.75, b.z + 0.2, 0.05, 0.1, 0xf4f0e8, { seg: 10 });
  k.cyl(b.x + 0.25, 0.75, b.z - 0.15, 0.05, 0.1, 0xf4f0e8, { seg: 10 });
}

function cafeTable(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  k.cyl(b.x, 0, b.z, 0.22, 0.04, 0x2a2a2e, { seg: 14, mat: 'metal' });
  k.cyl(b.x, 0.04, b.z, 0.04, 0.68, 0x2a2a2e, { seg: 8, mat: 'metal' });
  k.cyl(b.x, 0.72, b.z, b.w * 0.5, 0.04, 0x9a6a44, { seg: 20, mat: 'glossy' });
  k.cyl(b.x + 0.15, 0.76, b.z, 0.05, 0.09, 0xf4f0e8, { seg: 10 });
  if (r() < 0.6) k.box(b.x - 0.15, 0.76, b.z + 0.1, 0.22, 0.03, 0.3, 0x3a6a9a, { ry: r() }); // a book
  // Chairs tucked in on two sides (inside the cover box, so they block like the table).
  for (const s of [-1, 1]) {
    const a = r() * 0.6 + (s < 0 ? 0 : Math.PI);
    const cx = b.x + Math.cos(a) * b.w * 0.42, cz = b.z + Math.sin(a) * b.d * 0.42;
    k.at(cx, 0, cz, -a, () => {
      k.box(0, 0.44, 0, 0.36, 0.04, 0.36, 0x5a3a24, { mat: 'satin' });
      k.box(0.17, 0.44, 0, 0.04, 0.4, 0.34, 0x5a3a24, { mat: 'satin' });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * 0.15, 0, sz * 0.15, 0.03, 0.44, 0.03, 0x2a2a2e, { mat: 'metal' });
    });
  }
}

function sofa(k: Kit, b: Box) {
  const c = 0x5a3a2a, alongZ = b.d > b.w;
  k.at(b.x, 0, b.z, alongZ ? 0 : Math.PI / 2, () => {
    const L = Math.max(b.w, b.d), Wd = Math.min(b.w, b.d);
    const back = b.x < 0 ? -1 : 1;
    k.box(0, 0.1, 0, Wd, 0.32, L, c, { mat: 'satin' });
    k.box(back * (Wd / 2 - 0.12), 0.1, 0, 0.24, b.h - 0.1, L, shade(c, 1.1), { mat: 'satin' });
    for (const s of [-1, 1]) k.box(0, 0.1, s * (L / 2 - 0.1), Wd, 0.6, 0.2, shade(c, 1.05), { mat: 'satin' });
    for (const s of [-1, 1]) k.box(-back * 0.05, 0.42, s * L * 0.22, Wd - 0.3, 0.14, L * 0.42, shade(c, 1.2), { mat: 'satin' });
    k.box(back * 0.1, 0.5, L * 0.3, 0.12, 0.32, 0.32, 0xd8a030, { mat: 'satin', ry: 0.4 }); // a cushion
  });
}

function plant(k: Kit, b: Box, mat: THREE.Material, seed: number) {
  const r = rng(seed);
  k.cyl(b.x, 0, b.z, b.w * 0.42, 0.5, 0xd8d4cc, { seg: 14, r2: b.w * 0.5, mat: 'satin' });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r(), tilt = 0.3 + r() * 0.5;
    k.atR(b.x, 0.5, b.z, 0, a, 0, () => k.box(0.15, 0.5, 0, 0.12, 1.0, 0.36, shade(0x3a7a3a, 0.8 + r() * 0.4), { mat, rz: -tilt }));
  }
}

function shelf(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  k.box(b.x, 0, b.z, b.w, b.h, b.d, DARK, { mat: 'satin' });
  const face = b.x < 0 ? 1 : -1;
  for (let s = 0; s < 4; s++) {
    const y = 0.1 + s * (b.h / 4);
    let z = b.z - b.d / 2 + 0.06;
    while (z < b.z + b.d / 2 - 0.1) {
      const t = 0.05 + r() * 0.06, hh = 0.25 + r() * 0.15;
      for (const f of [face, -face]) k.box(b.x + f * (b.w / 2 - 0.12), y, z + t / 2, 0.2, hh, t, [0xa83a30, 0x2a5a8a, 0xd8a030, 0x3a6a4a, 0xe8e4dc, 0x6a3a6a][Math.floor(r() * 6)], { mat: 'satin' });
      z += t + 0.01;
    }
  }
}

/** A cat curled up asleep: two lumps and a tail that flicks now and then. */
function cat(group: THREE.Group, x: number, y: number, z: number) {
  const g = new THREE.Group();
  const k = new Kit(g);
  k.sphere(0, 0.1, 0, 0.2, 0xd8803a, { seg: 9, sy: 0.6 });
  k.sphere(0.17, 0.12, 0.06, 0.1, 0xd8803a, { seg: 8 });
  k.cone(0.2, 0.18, 0.02, 0.035, 0.07, 0xd8803a, { seg: 5 });
  k.cone(0.16, 0.18, 0.12, 0.035, 0.07, 0xd8803a, { seg: 5 });
  k.flush();
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.3, 6), new THREE.MeshStandardMaterial({ color: 0xd8803a, roughness: 0.9 }));
  tail.geometry.translate(0, 0.15, 0);
  const pivot = new THREE.Group(); pivot.position.set(-0.17, 0.06, 0); pivot.add(tail); tail.rotation.z = Math.PI / 2 + 0.4;
  g.add(pivot);
  g.position.set(x, y, z);
  group.add(g);
  return pivot;
}

export const coffee: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const r = rng(91);

  // Floor: warm oak planks in a herringbone, a tiled strip behind the counter, rugs.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    g.fillStyle = css(0x6a4630); g.fillRect(0, 0, w, h);
    const ppm = w / W, pw = 0.2 * ppm;
    const rr = rng(5);
    // Oak planks along x, joints staggered row to row.
    for (let y = 0, row = 0; y < h; y += pw, row++) {
      let x = -rr() * 2.4 * ppm;
      while (x < w) {
        const len = (1.6 + rr() * 1.6) * ppm;
        g.fillStyle = css(shade(0x80583a, 0.86 + rr() * 0.22));
        g.fillRect(x, y, len - 1.5, pw - 1.2);
        g.fillStyle = 'rgba(255,240,220,0.05)'; g.fillRect(x, y, len - 1.5, 1.5);
        x += len;
      }
    }
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    // Checker tiles round the counter.
    const t = 0.5 * ppm;
    for (let x = px(-3.4); x < px(3.4) - 1; x += t) for (let z = pz(-4.4); z < pz(4.4) - 1; z += t) {
      g.fillStyle = (Math.round((x - px(-3.4)) / t) + Math.round((z - pz(-4.4)) / t)) % 2 ? '#e8e4dc' : '#2a2a2e';
      g.fillRect(x, z, t + 0.5, t + 0.5);
    }
    // Rugs under the sofas.
    for (const s of [-1, 1]) {
      const cx = px(s * -10.6), cz = pz(s * -4.4);
      g.fillStyle = css(0x6a2a2a); g.fillRect(cx - 1.6 * ppm, cz - 1.8 * ppm, 3.2 * ppm, 3.6 * ppm);
      g.strokeStyle = css(0xd8a030); g.lineWidth = 3; g.strokeRect(cx - 1.4 * ppm, cz - 1.6 * ppm, 2.8 * ppm, 3.2 * ppm);
    }
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 0.6));

  // Walls: tall on the two far sides (with big rainy windows), knee-high on the near sides so you can see in.
  const rainTex = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#2a3a52'); gr.addColorStop(1, '#4a5a6a');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const rr = rng(9);
    for (let i = 0; i < 260; i++) { g.strokeStyle = `rgba(200,220,240,${0.15 + rr() * 0.3})`; g.lineWidth = 1; const x = rr() * w, y = rr() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 1, y + 6 + rr() * 14); g.stroke(); }
    for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(230,240,255,${0.3 + rr() * 0.4})`; g.beginPath(); g.arc(rr() * w, rr() * h, 1 + rr() * 2, 0, Math.PI * 2); g.fill(); }
  }, [6, 1]);
  const wallC = 0xc8b49a, WH = 3.4;
  kit.box(0, 0, -hz - 0.25, W + 1, 0.9, 0.5, wallC, { mat: 'rough' });
  kit.box(0, WH - 0.5, -hz - 0.25, W + 1, 0.5, 0.5, wallC, { mat: 'rough' });
  kit.box(-hx - 0.25, 0, 0, 0.5, WH, D + 1, wallC, { mat: 'rough' });
  for (let x = -hx; x <= hx; x += 4.25) kit.box(x, 0.9, -hz - 0.25, 0.25, WH - 1.4, 0.4, DARK, { mat: 'satin' });
  const win = new THREE.Mesh(new THREE.PlaneGeometry(W + 1, WH - 1.4), new THREE.MeshBasicMaterial({ map: rainTex }));
  win.position.set(0, 0.9 + (WH - 1.4) / 2, -hz - 0.3);
  group.add(win);
  // The west wall: brick, a chalkboard menu, framed pictures.
  const brick = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#8a4a34'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8b49a';
    for (let y = 0; y < h; y += 16) { g.fillRect(0, y, w, 2); for (let x = (y / 16) % 2 ? 0 : 16; x < w; x += 32) g.fillRect(x, y, 2, 16); }
  }, [8, 1]);
  const bw = new THREE.Mesh(new THREE.PlaneGeometry(D, WH), new THREE.MeshStandardMaterial({ map: brick, roughness: 0.9 }));
  bw.position.set(-hx + 0.005, WH / 2, 0); bw.rotation.y = Math.PI / 2;
  group.add(bw);
  const menu = canvasTex(256, 160, (g, w, h) => {
    g.fillStyle = '#1e2a24'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#8a6a40'; g.lineWidth = 8; g.strokeRect(0, 0, w, h);
    g.fillStyle = '#f0ece0'; g.font = '700 22px Georgia, serif'; g.textAlign = 'center'; g.fillText('SNIPE & BREW', w / 2, 34);
    g.font = '16px Georgia, serif'; g.textAlign = 'left';
    ['Espresso ........ 3', 'Flat white ...... 4', 'Headshot latte .. 5', 'Rail-brew ....... 4', 'Croissant ....... 3'].forEach((t, i) => g.fillText(t, 22, 64 + i * 20));
  });
  const mm = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2), new THREE.MeshStandardMaterial({ map: menu, roughness: 0.9 }));
  mm.position.set(-hx + 0.02, 2.2, -3); mm.rotation.y = Math.PI / 2;
  group.add(mm);
  for (const z of [3.5, 7.5]) { kit.box(-hx + 0.03, 1.7, z, 0.04, 1.0, 0.8, 0x2a2a2e); kit.box(-hx + 0.06, 1.78, z, 0.02, 0.84, 0.64, [0xd8a050, 0x5a8aaa][z > 5 ? 1 : 0]); }
  for (const [x, z, w, d] of [[0, hz + 0.2, W + 1, 0.4], [hx + 0.2, 0, 0.4, D + 1]] as const) {
    kit.box(x, 0, z, w, 0.55, d, wallC, { mat: 'rough' });
    kit.box(x, 0.55, z, w + 0.06, 0.06, d + 0.06, DARK, { mat: 'satin' });
  }
  // The street outside the window: wet road, a lamp, passers-by with umbrellas.
  kit.flat(0, -0.05, -hz - 7, 120, 12, 0x1e2228, { mat: 'glossy' });
  for (let x = -40; x < 40; x += 6) kit.flat(x, -0.04, -hz - 7, 3, 0.15, 0xb8b4a0);
  for (const x of [-12, 8]) { kit.box(x, 0, -hz - 2.2, 0.14, 4.4, 0.14, 0x2a2a2e, { mat: 'metal' }); group.add(glowSprite(x, 4.4, -hz - 2.2, 2.2, 0xffc880, 0.8)); }
  const walkers = Array.from({ length: low ? 3 : 6 }, (_, i) => {
    const g = new THREE.Group();
    const k = new Kit(g);
    k.cyl(0, 0, 0, 0.18, 1.4, 0x1a1c22, { seg: 6, r2: 0.22 });
    k.sphere(0, 1.55, 0, 0.13, 0x1a1c22, { seg: 6 });
    k.box(0, 1.6, 0, 0.03, 0.4, 0.03, 0x1a1c22);
    k.part(new THREE.ConeGeometry(0.7, 0.3, 10, 1, true), [0xd02a2a, 0x2a2a2e, 0x2a5a9a, 0xd8a030][i % 4], 0, 2.1, 0, { mat: 'satin' });
    k.flush();
    group.add(g);
    return { g, x: -30 + i * 11, z: -hz - 3.6 - (i % 2) * 1.6, v: (i % 2 ? -1 : 1) * (1.1 + r() * 0.5) };
  });

  // Cover.
  ctx.boxes('counter').forEach((b) => counter(kit, b));
  ctx.boxes('display').forEach((b) => { display(kit, b); group.add(glassCase(b)); });
  ctx.boxes('booth').forEach((b) => booth(kit, b));
  ctx.boxes('cafetable').forEach((b, i) => cafeTable(kit, b, 100 + i));
  ctx.boxes('sofa').forEach((b) => sofa(kit, b));
  const leaf = windMat('satin', 0.015, 0.9);
  ctx.boxes('plant').forEach((b, i) => plant(kit, b, leaf, 120 + i));
  for (const b of ctx.boxes('shelf')) { const s = ctx.sub(); shelf(s.kit, b, 140 + Math.round(b.x)); s.kit.flush(); ctx.occluder(s.obj, b, b.h); }
  const sofaB = ctx.boxes('sofa')[0];
  const tail = sofaB ? cat(group, sofaB.x + 0.05, 0.56, sofaB.z + 0.5) : null;

  // Pendant lamps: warm pools on the tables, glows overhead.
  const lamps: { s: THREE.Sprite; x: number; z: number; ph: number }[] = [];
  for (const b of [...ctx.boxes('cafetable', 'booth'), { x: -1.2, z: 0, w: 1, d: 1, h: 1 }, { x: 1.2, z: 0, w: 1, d: 1, h: 1 }]) {
    group.add(lightPool(b.x, b.z, 2.6, 0xffb860, 0.28));
    const s = glowSprite(b.x, 3.0, b.z, 0.9, 0xffc878, 0.85);
    group.add(s); lamps.push({ s, x: b.x, z: b.z, ph: r() * 6 });
  }
  // Steam curling off cups and the espresso machine.
  const steamTex = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
  const sources = [...ctx.boxes('counter').map((b) => ({ x: b.x - 1.2, y: b.h + 0.6, z: b.z })), ...ctx.boxes('cafetable').map((b) => ({ x: b.x + 0.15, y: 0.86, z: b.z }))];
  const steam = sources.flatMap((src, j) => Array.from({ length: 3 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTex, transparent: true, depthWrite: false, opacity: 0 }));
    group.add(s);
    return { s, src, t: (i / 3 + j * 0.17) % 1 };
  }));

  return {
    look: { bg: 0x1e1a18, fog: [0x2a2420, 40, 90], hemi: [0xffe0c0, 0x4a3424, 1.25], sun: [0xffd8a8, 2.2], sunPos: [-6, 30, 10], exposure: 1.1, fpsBg: 0x2a2420 },
    update: (f) => {
      tickWind(f.time);
      rainTex.offset.y = (f.time * 0.15) % 1;
      for (const wk of walkers) { wk.x += wk.v * f.dt; if (wk.x > 34) wk.x = -34; if (wk.x < -34) wk.x = 34; wk.g.position.set(wk.x, Math.abs(Math.sin(f.time * 6 + wk.z)) * 0.04, wk.z); }
      for (const l of lamps) l.s.position.set(l.x + Math.sin(f.time * 0.7 + l.ph) * 0.03, 3.0, l.z);
      if (tail) tail.rotation.y = Math.sin(f.time * 0.8) > 0.85 ? Math.sin(f.time * 12) * 0.5 : 0;
      for (const s of steam) {
        s.t = (s.t + f.dt * 0.35) % 1;
        s.s.position.set(s.src.x + Math.sin(s.t * 7 + s.src.x) * 0.06, s.src.y + s.t * 0.7, s.src.z);
        s.s.scale.setScalar(0.12 + s.t * 0.35);
        (s.s.material as THREE.SpriteMaterial).opacity = Math.sin(s.t * Math.PI) * 0.5;
      }
    },
  };
};
