import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { canvasTex, css, floorMesh, Kit, rng, softGlow, speckle } from './kit';
import { crate, fence, shade } from './props';
import type { ThemeFn } from './theme';
import { tornadoFx } from './tornadoFx';
import { coverFate, riftDist, riftLine, untorn } from '../../sim/tornado';

/**
 * Old West (yusef 2026-12-02: "dust balls, the whole shebang"; renamed from Wild West 2026-12-04):
 * a frontier main street at high noon. A broken-down stagecoach in the middle of the street;
 * barrels, crates, hay, a water tank, saguaros. False-front storefronts (saloon, bank, sheriff,
 * general store, hotel) along the far sides, their boardwalks under the porch roofs part of the
 * floor (yusef 2026-12-04: "allow the player to go under"; no posts or rails, so it's clear you
 * shoot and get shot under there), a windmill and a water tower, mesas on the horizon; a low rail fence and
 * open desert on the near sides. Tumbleweeds bounce across the street and dust blows through
 * (render only: they're harmless).
 */

const WOOD = 0x8a5a36, WOOD_D = 0x5a3a22, WOOD_L = 0xb08050, IRON = 0x2a2624, CLOTH = 0xe8dcc0;
const PAINT = [0xa8442e, 0x6a8aa0, 0xd8c8a0, 0x7a9a6a, 0xc89a4a, 0x8a5a7a, 0xb8b0a0];

/** A wooden spoked wheel standing up, axle along z (turn with `ry`). */
function wheel(k: Kit, x: number, y: number, z: number, r: number, ry = 0, tilt = 0) {
  k.atR(x, y, z, tilt, ry, 0, () => {
    k.part(new THREE.TorusGeometry(r, 0.05, 6, 22), WOOD_D, 0, 0, 0, { mat: 'rough' });
    k.part(new THREE.TorusGeometry(r + 0.03, 0.025, 4, 22), IRON, 0, 0, 0, { mat: 'metal' });
    for (let i = 0; i < 12; i++) k.box(0, -0.02, 0, 0.035, r, 0.035, WOOD, { mat: 'rough', rz: (i / 12) * Math.PI * 2 });
    k.part(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 10).rotateX(Math.PI / 2), WOOD_D, 0, 0, 0, { mat: 'rough' });
  });
}

/** A wooden cask with iron hoops, standing (bottom at y). */
function cask(k: Kit, x: number, y: number, z: number, r: number, h: number, seed: number) {
  const c = shade(WOOD, 0.85 + rng(seed)() * 0.3);
  k.part(new THREE.CylinderGeometry(r * 0.9, r * 0.9, h, 14), c, x, y + h / 2, z, { mat: 'rough' }); // with a belly:
  k.part(new THREE.CylinderGeometry(r, r * 0.9, h * 0.5, 14), c, x, y + h * 0.75, z, { mat: 'rough' });
  k.part(new THREE.CylinderGeometry(r * 0.9, r, h * 0.5, 14), c, x, y + h * 0.25, z, { mat: 'rough' });
  for (const t of [0.1, 0.36, 0.64, 0.9]) k.cyl(x, y + h * t - 0.02, z, r * (t > 0.2 && t < 0.8 ? 1.01 : 0.93), 0.05, IRON, { seg: 14, mat: 'metal' });
  k.cyl(x, y + h, z, r * 0.86, 0.02, shade(c, 0.75), { seg: 14 });
}

function stagecoach(k: Kit, b: Box) {
  const L = b.w, W = b.d;
  k.at(b.x, 0, b.z, 0, () => {
    // Undercarriage: a solid skirt and the thoroughbraces, so it reads as a wall to hide behind.
    k.box(0, 0.25, 0, L * 0.72, 0.5, W * 0.62, WOOD_D, { mat: 'rough' });
    // The body: deep red with yellow trim, black window cut-outs, curved top.
    const bodyL = L * 0.62, bodyW = W * 0.82, y0 = 0.62, bh = 1.35;
    k.box(0, y0, 0, bodyL, bh, bodyW, 0x8a2a1e, { mat: 'satin' });
    k.box(0, y0 - 0.06, 0, bodyL + 0.08, 0.1, bodyW + 0.06, 0xd8a83a, { mat: 'satin' });
    k.box(0, y0 + bh, 0, bodyL + 0.1, 0.08, bodyW + 0.1, 0xd8a83a, { mat: 'satin' });
    for (const s of [-1, 1]) {
      k.box(-bodyL * 0.22, y0 + 0.62, s * (bodyW / 2 + 0.005), 0.55, 0.45, 0.02, 0x141010);
      k.box(bodyL * 0.22, y0 + 0.62, s * (bodyW / 2 + 0.005), 0.55, 0.45, 0.02, 0x141010);
      k.box(0, y0 + 0.15, s * (bodyW / 2 + 0.01), 0.7, 0.9, 0.02, 0x6a1e16, { mat: 'satin' }); // door
      k.box(0.22, y0 + 0.55, s * (bodyW / 2 + 0.03), 0.1, 0.04, 0.04, 0xd8a83a, { mat: 'metal' });
    }
    // Roof rack with luggage and a strongbox, the driver's box up front, the boot behind.
    k.box(0, y0 + bh + 0.08, 0, bodyL * 0.9, 0.06, bodyW * 0.9, IRON, { mat: 'metal' });
    k.box(-0.3, y0 + bh + 0.14, 0.05, 0.7, 0.32, 0.5, 0x6a4a2a, { mat: 'rough' });
    k.box(0.4, y0 + bh + 0.14, -0.1, 0.5, 0.26, 0.4, 0x3a3a2a, { mat: 'metal' });
    k.box(0.35, y0 + bh + 0.4, -0.05, 0.4, 0.12, 0.6, CLOTH, { mat: 'rough', ry: 0.3 });
    k.box(L * 0.4, y0 + 0.3, 0, 0.5, 0.7, W * 0.7, WOOD, { mat: 'rough' });
    k.box(L * 0.44, y0 + 1.0, 0, 0.34, 0.08, W * 0.75, WOOD_L, { mat: 'rough' });
    k.box(-L * 0.4, y0, 0, 0.45, 0.9, W * 0.74, 0x3a2a1e, { mat: 'rough' });
    // Wheels: big at the back, smaller in front; one front wheel off and leaning (why it's stuck here).
    for (const s of [-1, 1]) {
      wheel(k, -L * 0.3, 0.68, s * (W / 2 - 0.05), 0.68);
      if (s < 0) wheel(k, L * 0.32, 0.5, s * (W / 2 - 0.05), 0.5);
    }
    wheel(k, L * 0.36, 0.52, W / 2 + 0.25, 0.5, 0.25, -0.35);
    k.box(L * 0.32, 0.1, W / 2 - 0.25, 0.3, 0.3, 0.3, WOOD_D, { mat: 'rough' }); // the axle propped on a block
    // The tongue lying in the dirt where the team was unhitched.
    k.box(L / 2 + 0.6, 0.06, 0, 1.4, 0.08, 0.1, WOOD, { mat: 'rough', ry: 0.15 });
  });
}

function barrels(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const n = b.w >= 1.3 ? 2 : 2, cr = Math.min(b.w, b.d) / (2 * n) + 0.04;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = b.x - b.w / 2 + (b.w / n) * (i + 0.5), z = b.z - b.d / 2 + (b.d / n) * (j + 0.5);
    cask(k, x + (r() - 0.5) * 0.04, 0, z + (r() - 0.5) * 0.04, cr, 0.95, seed + i * 3 + j);
  }
  cask(k, b.x + (r() - 0.5) * 0.2, 0.95, b.z + (r() - 0.5) * 0.2, cr, 0.85, seed + 9);
}

function crates(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const along = b.w >= b.d, len = Math.max(b.w, b.d), th = Math.min(b.w, b.d);
  const n = Math.max(1, Math.round(len / 1.0));
  for (let i = 0; i < n; i++) {
    const t = -len / 2 + (len / n) * (i + 0.5);
    const x = along ? b.x + t : b.x, z = along ? b.z : b.z + t;
    const s = len / n - 0.04;
    const h1 = 0.8;
    crate(k, x, z, along ? s : th, along ? th : s, h1, shade(0xa07a4a, 0.85 + r() * 0.25));
    if (i !== 1 || n < 3) {
      k.at(x, h1, z, (r() - 0.5) * 0.2, () => crate(k, 0, 0, (along ? s : th) * 0.92, (along ? th : s) * 0.92, b.h - h1, shade(0xa07a4a, 0.8 + r() * 0.3)));
    } else k.at(x, h1, z, 0.4, () => cask(k, 0, 0, 0, 0.32, b.h - h1 - 0.05, seed + 7));
    // Stencils: a few dark marks on the front.
    k.box(x, 0.3, z + (along ? th / 2 + 0.005 : 0), along ? 0.3 : 0.02, 0.18, along ? 0.02 : 0.3, 0x3a2a1a);
  }
}

function hay(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const nx = Math.max(1, Math.round(b.w / 0.95)), nz = Math.max(1, Math.round(b.d / 0.6)), lv = 3;
  for (let l = 0; l < lv; l++) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (l === lv - 1 && r() < 0.25) continue;
    const w = b.w / nx, d = b.d / nz, h = b.h / lv;
    const x = b.x - b.w / 2 + w * (i + 0.5), z = b.z - b.d / 2 + d * (j + 0.5);
    k.box(x + (r() - 0.5) * 0.05, l * h, z + (r() - 0.5) * 0.05, w - 0.03, h - 0.02, d - 0.03, shade(0xd8b060, 0.88 + r() * 0.2), { mat: 'rough', ry: (r() - 0.5) * 0.08 });
    for (const s of [-0.28, 0.28]) k.box(x + s * w, l * h, z, 0.03, h - 0.01, d - 0.01, 0x9a7032, { mat: 'rough' });
  }
  // A pitchfork stuck in the top.
  k.box(b.x + b.w * 0.3, b.h - 0.3, b.z, 0.04, 1.3, 0.04, WOOD_L, { mat: 'rough', rz: 0.25 });
}

/** A round wooden stock tank on legs with a hand pump: the street's water. */
function waterTank(k: Kit, b: Box) {
  const R = Math.max(b.w, b.d) * 0.73, h = b.h;
  const n = 20;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    k.box(b.x + Math.cos(a) * (R - 0.04), 0, b.z + Math.sin(a) * (R - 0.04), 0.08, h, (2 * Math.PI * R) / n + 0.02, shade(WOOD, i % 2 ? 0.92 : 1.05), { mat: 'rough', ry: -a });
  }
  for (const t of [0.15, 0.55, 0.92]) k.part(new THREE.TorusGeometry(R + 0.01, 0.025, 4, 28).rotateX(Math.PI / 2), IRON, b.x, h * t, b.z, { mat: 'metal' });
  k.part(new THREE.CircleGeometry(R - 0.06, 24).rotateX(-Math.PI / 2), 0x3a6a7a, b.x, h - 0.12, b.z, { mat: 'glossy', shadow: false });
  // The pump.
  k.box(b.x + R * 0.55, h - 0.1, b.z, 0.14, 0.7, 0.14, 0x3a4a3a, { mat: 'metal' });
  k.box(b.x + R * 0.55, h + 0.5, b.z, 0.5, 0.05, 0.05, 0x3a4a3a, { mat: 'metal', rz: 0.4 });
  k.box(b.x + R * 0.38, h + 0.42, b.z, 0.22, 0.06, 0.06, 0x3a4a3a, { mat: 'metal' });
}

/** A saguaro: a thick ribbed trunk and two or three arms bending up. */
function saguaro(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const R = Math.max(b.w, b.d) * 0.73, H = b.h + 0.6 + r() * 0.8;
  const G = 0x4a7a3a;
  const ribbed = (rad: number, len: number) => {
    const g = new THREE.CylinderGeometry(rad, rad, len, 16, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i)), f = 1 + 0.07 * Math.cos(a * 8);
      p.setX(i, p.getX(i) * f); p.setZ(i, p.getZ(i) * f);
    }
    g.computeVertexNormals();
    return g;
  };
  k.part(ribbed(R, H), G, b.x, H / 2, b.z, { mat: 'satin' });
  k.sphere(b.x, H, b.z, R, G, { seg: 16, sy: 0.8, mat: 'satin' });
  const arms = 2 + (r() < 0.5 ? 1 : 0);
  for (let i = 0; i < arms; i++) {
    const a = r() * Math.PI * 2 + i * 2.1, ar = R * 0.62, y = 1.4 + r() * 0.9, out = R + 0.45 + r() * 0.3, up = 0.8 + r() * 0.9;
    const cx = Math.cos(a), cz = Math.sin(a);
    k.at(b.x + cx * (R + 0.2), y, b.z + cz * (R + 0.2), -a, () => k.part(ribbed(ar, 0.6), G, 0.05, 0, 0, { rz: Math.PI / 2, mat: 'satin' }));
    k.part(ribbed(ar, up), shade(G, 1.05), b.x + cx * out, y + up / 2, b.z + cz * out, { mat: 'satin' });
    k.sphere(b.x + cx * out, y + up, b.z + cz * out, ar, shade(G, 1.05), { seg: 12, sy: 0.8, mat: 'satin' });
    k.sphere(b.x + cx * (R + 0.22), y, b.z + cz * (R + 0.22), ar * 1.02, G, { seg: 12, mat: 'satin' });
  }
  if (r() < 0.6) for (let i = 0; i < 3; i++) k.sphere(b.x + (r() - 0.5) * R, H + R * 0.6, b.z + (r() - 0.5) * R, 0.07, 0xf8f0d8, { seg: 6, mat: 'matte' }); // flowers
}

function lumber(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const along = b.w >= b.d, len = Math.max(b.w, b.d), th = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    // A pallet, a stack of sawn boards, sacks of feed on top.
    k.box(0, 0, 0, len, 0.14, th, WOOD_D, { mat: 'rough' });
    const layers = 7, lh = 0.12;
    for (let l = 0; l < layers; l++) for (let i = 0; i < 4; i++) {
      k.box((r() - 0.5) * 0.12, 0.14 + l * lh, -th / 2 + (th / 4) * (i + 0.5), len - 0.05 - r() * 0.2, lh - 0.01, th / 4 - 0.015, shade(WOOD_L, 0.85 + r() * 0.25), { mat: 'rough' });
    }
    const top = 0.14 + layers * lh;
    for (let i = 0; i < 3; i++) {
      k.box(-len / 2 + 0.45 + i * 0.75, top, (r() - 0.5) * 0.1, 0.65, b.h - top, th * 0.85, shade(0xd8c8a0, 0.85 + r() * 0.15), { mat: 'rough', ry: (r() - 0.5) * 0.3 });
    }
  });
}

/** A text sign on a board (a canvas texture, so not in the kit). */
function sign(text: string, w: number, h: number, bg: number, fg: number, border = 0x2a1a10): THREE.Mesh {
  const tex = canvasTex(512, Math.round((512 * h) / w), (g, cw, ch) => {
    g.fillStyle = css(bg); g.fillRect(0, 0, cw, ch);
    const r = rng(text.length * 7);
    for (let i = 0; i < 60; i++) { g.fillStyle = css(shade(bg, 0.8 + r() * 0.3), 0.3); g.fillRect(0, r() * ch, cw, 1 + r() * 2); } // grain
    g.strokeStyle = css(border); g.lineWidth = ch * 0.07; g.strokeRect(ch * 0.05, ch * 0.05, cw - ch * 0.1, ch - ch * 0.1);
    g.fillStyle = css(fg);
    g.font = `bold ${Math.round(ch * 0.58)}px Georgia, 'Times New Roman', serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const sp = Math.max(1, Math.round(ch * 0.04));
    (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${sp}px`;
    g.fillText(text, cw / 2, ch * 0.54, cw * 0.9);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  return m;
}

export const west: ThemeFn = (ctx) => {
  const { kit, group, low } = ctx;
  const arena = untorn(ctx.arena); // built whole: the tornado's tear is drawn over it (tornadoFx), even joining a game after it
  const fx = tornadoFx(group, arena, low);
  const rl = riftLine(arena);
  /** Within `pad` of the tornado's path (set dressing there is built so it can be ripped up, or left out). */
  const onPath = (x: number, z: number, pad: number) => Math.abs(riftDist(rl, x, z)) < rl.half + pad;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const r = rng(1849);

  // ---------------------------------------------------------------- ground
  // Sun-baked dirt: wagon ruts and hoof prints down the street, cracked hardpan, pebbles.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0xc8945c, [
      { color: 0xb88250, n: 3000, size: [1, 4], alpha: 0.5 },
      { color: 0xdcaa70, n: 2200, size: [1, 3], alpha: 0.5 },
      { color: 0x9a6a40, n: 700, size: [1, 2.5], alpha: 0.6 },
    ], 17);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    const rr = rng(23);
    // Ruts: two pairs of wheel tracks along the street, wobbling.
    g.lineCap = 'round';
    for (const zc of [-2.6, 2.6]) for (const off of [-0.75, 0.75]) {
      g.strokeStyle = css(0x8a5a34, 0.45); g.lineWidth = (0.22 / W) * w;
      g.beginPath();
      for (let x = -hx; x <= hx; x += 0.8) { const z = zc + off + Math.sin(x * 0.21 + zc) * 0.35; if (x === -hx) g.moveTo(px(x), pz(z)); else g.lineTo(px(x), pz(z)); }
      g.stroke();
    }
    // Hoof prints between the ruts.
    for (let i = 0; i < 420; i++) {
      const x = -hx + rr() * W, z = (rr() < 0.5 ? -2.6 : 2.6) + (rr() - 0.5) * 1.1;
      g.fillStyle = css(0x7a4a2a, 0.35); g.beginPath(); g.ellipse(px(x), pz(z), 2.2, 1.7, rr() * 3, 0, Math.PI * 2); g.fill();
    }
    // Hardpan cracks off the street.
    g.strokeStyle = css(0x9a6a40, 0.35); g.lineWidth = 1;
    for (let i = 0; i < 160; i++) {
      let x = rr() * w, y = rr() * h;
      g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 5; s++) { x += (rr() - 0.5) * 26; y += (rr() - 0.5) * 26; g.lineTo(x, y); }
      g.stroke();
    }
    // Dark damp ring around the water tank, pebbles.
    for (const b of arena.boxes) if (b.kind === 'well') { g.fillStyle = css(0x8a5a38, 0.4); g.beginPath(); g.ellipse(px(b.x), pz(b.z), (2.2 / W) * w, (2.2 / D) * h, 0, 0, Math.PI * 2); g.fill(); }
    for (let i = 0; i < 500; i++) { g.fillStyle = css(rr() < 0.5 ? 0xe8d0a8 : 0x7a5a40, 0.7); g.beginPath(); g.arc(rr() * w, rr() * h, 0.8 + rr() * 1.6, 0, Math.PI * 2); g.fill(); }
  });
  group.add(floorMesh(W, D, tex));
  group.add(floorMesh(300, 300, canvasTex(256, 256, (g, w, h) => speckle(g, w, h, 0xcc9a62, [
    { color: 0xb88454, n: 900, size: [1, 4], alpha: 0.5 }, { color: 0xe0b07a, n: 600, size: [1, 3], alpha: 0.5 },
  ], 5), [30, 30]), 0xffffff, 1, -0.03));

  // ---------------------------------------------------------------- cover
  // Cover on the tornado's path is its own object, hidden when the sim takes its box (coverFate).
  const boxesOf = (...kinds: string[]) => arena.boxes.filter((b) => kinds.includes(b.kind ?? ''));
  const build = (b: Box, color: number, draw: (k: Kit) => void, fade = 0) => {
    const fate = coverFate(arena, b);
    if (fate < 0 && !fade) { draw(kit); return; }
    const s = ctx.sub(); draw(s.kit); s.kit.flush();
    if (fade) ctx.occluder(s.obj, b, fade);
    if (fate >= 0) fx.doom(s.obj, color, b.w * b.d, fate);
  };
  for (const b of boxesOf('stagecoach')) build(b, 0x8a2a1e, (k) => stagecoach(k, b), b.h + 0.4);
  boxesOf('barrels', 'barrel').forEach((b, i) => build(b, WOOD, (k) => barrels(k, b, 300 + i * 11)));
  boxesOf('crates', 'crate').forEach((b, i) => build(b, 0xa07a4a, (k) => crates(k, b, 400 + i * 13)));
  boxesOf('hay').forEach((b, i) => build(b, 0xd8b060, (k) => hay(k, b, 500 + i * 7)));
  boxesOf('well').forEach((b) => build(b, WOOD, (k) => waterTank(k, b)));
  boxesOf('lumber').forEach((b, i) => build(b, WOOD_L, (k) => lumber(k, b, 600 + i * 5)));
  boxesOf('cactus').forEach((b, i) => build(b, 0x4a7a3a, (k) => saguaro(k, b, 700 + i * 17), b.h + 1.2));

  // ---------------------------------------------------------------- the town (far sides)
  // The store fronts stand on the back edge and the left edge (the arena's walls there), each with a
  // boardwalk under a porch roof that is part of the floor: walk under, shoot and get shot there.
  // The boards sit nearly flush (players walk at floor height) and nothing stands at the street edge.
  const walkD = 2.2, BW = 0.05;
  kit.box(-6, 0, -hz + walkD / 2, W + 12, BW, walkD, WOOD, { mat: 'rough' });
  kit.box(-hx + walkD / 2, 0, walkD / 2, walkD, BW, D - walkD, WOOD, { mat: 'rough' });
  for (let x = -hx - 12; x < hx; x += 0.3) kit.box(x, BW, -hz + walkD / 2, 0.02, 0.005, walkD, WOOD_D, { shadow: false });
  for (let z = -hz + walkD; z < hz; z += 0.3) kit.box(-hx + walkD / 2, BW, z, walkD, 0.005, 0.02, WOOD_D, { shadow: false });
  const signs: { text: string; bg: number; fg: number }[] = [
    { text: 'SALOON', bg: 0x2a1a10, fg: 0xe8c060 }, { text: 'BANK', bg: 0xe8dcc0, fg: 0x2a2018 }, { text: 'GENERAL STORE', bg: 0x7a2a1e, fg: 0xf0e0c0 },
    { text: 'SHERIFF', bg: 0x1e2a3a, fg: 0xe8c060 }, { text: 'HOTEL', bg: 0xd8c8a0, fg: 0x6a1e16 }, { text: 'BARBER', bg: 0xf0e8d8, fg: 0x2a4a8a },
    { text: 'ASSAY OFFICE', bg: 0x3a3022, fg: 0xe8dcc0 }, { text: 'LIVERY', bg: 0x8a5a36, fg: 0xf0e0c0 }, { text: 'TELEGRAPH', bg: 0xe8dcc0, fg: 0x3a2a1a },
    { text: 'GUNSMITH', bg: 0x2a1a10, fg: 0xd8d0c0 }, { text: 'UNDERTAKER', bg: 0x141414, fg: 0xd8d0c0 },
  ];
  const lamps: THREE.Sprite[] = [];
  const doors: THREE.Object3D[] = [];
  const building = (x0: number, x1: number, face: 'z' | 'x', base: number, idx: number) => {
    // Along x (the back row, front facing +z) or along z (the left row, front facing +x).
    const w = x1 - x0, cx = (x0 + x1) / 2;
    // A building the tornado tears through is built on its own, to be ripped up (its porch, sign and lamp with it).
    const deep0 = 6.1;
    const corners = face === 'z' ? [[x0, base - deep0], [x1, base - deep0], [x0, base + walkD], [x1, base + walkD]] : [[base - deep0, x0], [base - deep0, x1], [base + walkD, x0], [base + walkD, x1]];
    const ds = corners.map(([x, z]) => riftDist(rl, x, z));
    const hitByTornado = Math.min(...ds) < rl.half + 0.5 && Math.max(...ds) > -rl.half - 0.5;
    const own = hitByTornado ? ctx.sub() : null;
    const kit = own ? own.kit : ctx.kit;
    const group = own ? own.obj : ctx.group;
    const s = signs[idx % signs.length];
    const paint = PAINT[(idx * 3) % PAINT.length];
    const two = idx % 3 === 0 || s.text === 'SALOON' || s.text === 'HOTEL';
    const h = two ? 6.2 + r() * 0.6 : 4.2 + r() * 0.8, front = h + 1.2 + r() * 0.6, deep = 6;
    const ry = face === 'z' ? 0 : Math.PI / 2; // local +z is the street side
    const ox = face === 'z' ? cx : base, oz = face === 'z' ? base : cx;
    const porch = ctx.sub();
    kit.at(ox, 0, oz, ry, () => {
      // Body, set back from the boardwalk; the false front stands up past the roof line.
      kit.box(0, 0, -deep / 2, w - 0.1, h, deep, shade(paint, 0.78), { mat: 'rough' });
      kit.box(0, 0, -0.06, w, front, 0.14, paint, { mat: 'rough' });
      for (let t = -w / 2 + 0.15; t < w / 2; t += 0.22) kit.box(t, 0, 0.012, 0.015, front, 0.02, shade(paint, 0.82), { shadow: false }); // siding
      kit.box(0, front - 0.18, 0.02, w + 0.2, 0.22, 0.2, shade(paint, 0.6), { mat: 'rough' }); // cornice
      kit.box(0, front - 0.34, 0.04, w + 0.1, 0.06, 0.14, 0xe8dcc0, { mat: 'rough' });
      // Door and windows.
      kit.box(0, BW, 0.04, 1.1, 2.2, 0.05, 0x1a120c);
      for (const sx of [-1, 1]) {
        const wx = sx * Math.min(w / 2 - 0.9, 1.6);
        kit.box(wx, 1.0, 0.04, 1.0, 1.3, 0.04, 0x2a3a40, { mat: 'glossy' });
        kit.box(wx, 0.95, 0.06, 1.14, 0.08, 0.06, 0xe8dcc0, { mat: 'rough' });
        kit.box(wx, 1.0, 0.07, 0.04, 1.3, 0.03, 0xe8dcc0, { mat: 'rough' });
      }
      if (two) for (const sx of [-1, 0, 1]) kit.box(sx * (w / 3.2), 3.8, 0.04, 0.8, 1.2, 0.04, 0x3a3a3a, { mat: 'glossy' }); // upstairs windows
      // Wanted posters, a bench, a barrel by the door.
      if (r() < 0.6) kit.box(w / 2 - 0.6, 1.4, 0.06, 0.4, 0.55, 0.01, 0xe8dcb0, { shadow: false });
      if (r() < 0.5) { kit.box(-w / 2 + 0.9, BW, 0.25, 1.2, 0.45, 0.3, WOOD_D, { mat: 'rough' }); }
      else cask(kit, -w / 2 + 0.7, BW, 0.25, 0.22, 0.8, idx);
    });
    // The porch roof, held off the wall by angled brackets (no posts): it fades when someone's under it.
    porch.kit.at(ox, 0, oz, ry, () => {
      porch.kit.box(0, 3.1, walkD / 2, w + 0.04, 0.1, walkD + 0.2, WOOD_D, { mat: 'rough', rx: 0.08 });
      for (const px of [-w / 2 + 0.2, w / 2 - 0.2, ...(w > 6 ? [0] : [])]) {
        porch.kit.box(px, 2.3, 0.1, 0.12, 0.12, 1.7, WOOD, { mat: 'rough', rx: -0.6 });
        porch.kit.box(px, 2.9, 0.12, 0.12, 0.08, 1.2, WOOD, { mat: 'rough' });
      }
    });
    porch.kit.flush();
    ctx.occluder(porch.obj, face === 'z' ? { x: cx, z: base + walkD / 2, w, d: walkD } : { x: base + walkD / 2, z: cx, w: walkD, d: w }, 3.3);
    if (own) { fx.doom(porch.obj, WOOD_D, 6); }
    // The sign across the false front.
    const m = sign(s.text, Math.min(w - 0.6, 4.8), 0.75, s.bg, s.fg);
    const sy = front - 0.95;
    if (face === 'z') { m.position.set(cx, sy, base + 0.06); }
    else { m.position.set(base + 0.06, sy, cx); m.rotation.y = Math.PI / 2; }
    group.add(m);
    // A lantern by the door, swinging saloon doors.
    const lx = face === 'z' ? cx + 0.85 : base + 0.25, lz = face === 'z' ? base + 0.25 : cx + 0.85;
    const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: softGlow(), color: 0xffb050, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    lamp.position.set(lx, 2.5, lz); lamp.scale.setScalar(0.6); group.add(lamp); lamps.push(lamp);
    if (s.text === 'SALOON') {
      for (const sx of [-1, 1]) {
        const d = new THREE.Group();
        const k2 = new Kit(d);
        k2.box(sx * -0.27, 0, 0, 0.52, 0.9, 0.04, WOOD_L, { mat: 'rough' });
        for (let t = 0.1; t < 0.9; t += 0.16) k2.box(sx * -0.27, t, 0.025, 0.46, 0.06, 0.02, WOOD_D);
        k2.flush();
        if (face === 'z') { d.position.set(cx + sx * 0.55, 1.0, base + 0.12); }
        else { d.position.set(base + 0.12, 1.0, cx + sx * 0.55); d.rotation.y = Math.PI / 2; }
        d.userData.sx = sx; d.userData.base = d.rotation.y;
        group.add(d); doors.push(d);
      }
    }
    if (own) { own.kit.flush(); fx.doom(own.obj, paint, w * 4); }
  };
  // The back row (x along the far edge) and the left row (z along the left edge).
  {
    let x = -hx - 6, i = 0;
    while (x < hx + walkD - 3) { const w = Math.min(hx + walkD - x, 5.2 + r() * 3); building(x, x + w, 'z', -hz - 0.05, i++); x += w + 0.05; }
    let z = -hz + walkD + 0.05;
    while (z < hz - 3) { const w = Math.min(hz + 0.4 - z, 5 + r() * 2.6); building(z, z + w, 'x', -hx - 0.05, i++); z += w + 0.05; }
  }

  // A water tower and a windmill behind the left row; telegraph poles along the back; mesas far off.
  {
    const tx = -hx - 13, tz = -hz - 9;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) kit.box(tx + sx * 1.4, 0, tz + sz * 1.4, 0.2, 7, 0.2, WOOD_D, { mat: 'rough', rx: sz * 0.04, rz: -sx * 0.04 });
    kit.cyl(tx, 7, tz, 2.1, 2.6, WOOD, { seg: 18, mat: 'rough' });
    kit.cone(tx, 9.6, tz, 2.3, 1.0, WOOD_D, { seg: 18, mat: 'rough' });
    for (const yy of [7.4, 8.4, 9.2]) kit.cyl(tx, yy, tz, 2.13, 0.06, IRON, { seg: 18, mat: 'metal' });
  }
  const mill = new THREE.Group();
  const mx = -hx - 9, mz = 4;
  {
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) kit.box(mx + sx * 0.9, 0, mz + sz * 0.9, 0.12, 9.5, 0.12, 0x6a6a6a, { mat: 'metal', rx: sz * 0.09, rz: -sx * 0.09 });
    const k2 = new Kit(mill);
    for (let i = 0; i < 16; i++) k2.box(0, 0, 0, 0.24, 1.7, 0.03, 0x8a8a88, { mat: 'metal', rz: (i / 16) * Math.PI * 2 });
    k2.part(new THREE.TorusGeometry(1.75, 0.05, 4, 24), 0x6a6a6a, 0, 0, 0, { mat: 'metal' });
    k2.flush();
    mill.position.set(mx, 9.6, mz + 0.3); mill.rotation.y = Math.PI / 2 + 0.5;
    group.add(mill);
    kit.box(mx, 9.4, mz - 0.9, 0.1, 0.4, 2.2, 0x6a6a6a, { mat: 'metal' }); // the tail vane
    kit.box(mx, 9.4, mz - 2.0, 0.04, 0.9, 0.9, 0xb8b0a0, { mat: 'metal' });
  }
  for (let x = -hx - 12; x < hx + 14; x += 9) {
    kit.box(x, 0, -hz - 10, 0.18, 7, 0.18, WOOD_D, { mat: 'rough' });
    kit.box(x, 6.4, -hz - 10, 1.4, 0.1, 0.1, WOOD_D, { mat: 'rough' });
  }
  for (const yy of [6.5]) for (const o of [-0.6, 0.6]) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, W + 26, 4).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2a2018 }));
    m.position.set(1, yy + 0.05, -hz - 10 + o * 0); m.position.x += o; group.add(m);
  }
  // Mesas on the horizon (behind the town, in the haze).
  const mesaMat = new THREE.MeshStandardMaterial({ color: 0xb8704a, roughness: 1, flatShading: true });
  for (let i = 0; i < 9; i++) {
    const far = i < 5;
    const x = far ? -hx - 50 + i * 26 + r() * 10 : -hx - 55 - r() * 15, z = far ? -hz - 55 - r() * 20 : -hz - 10 + (i - 5) * 24;
    const R = 9 + r() * 10, H = 12 + r() * 14;
    const g = new THREE.CylinderGeometry(R * 0.75, R, H, 7 + Math.floor(r() * 4), 2);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const y = p.getY(k); if (y < H / 2 - 0.1) { p.setX(k, p.getX(k) * (0.9 + r() * 0.25)); p.setZ(k, p.getZ(k) * (0.9 + r() * 0.25)); } }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mesaMat);
    m.position.set(x, H / 2 - 1, z); m.rotation.y = r() * 3;
    group.add(m);
  }

  // ---------------------------------------------------------------- the near sides: open desert
  // The fence round the near corner the tornado leaves by goes with it.
  {
    const span = (rl.half + 0.8);
    const zc = -(hx + 0.4) * rl.nx / rl.nz, zs = span / Math.abs(rl.nz);
    const xc = -(hz + 0.4) * rl.nz / rl.nx, xs = span / Math.abs(rl.nx);
    const za = Math.max(-hz, zc - zs), xa = Math.max(-hx, xc - xs);
    fence(kit, hx + 0.4, -hz, hx + 0.4, za, 0.9, WOOD, 2.4);
    fence(kit, -hx, hz + 0.4, xa, hz + 0.4, 0.9, WOOD, 2.4);
    const s = ctx.sub();
    fence(s.kit, hx + 0.4, za, hx + 0.4, hz + 0.4, 0.9, WOOD, 2.4);
    fence(s.kit, xa, hz + 0.4, hx + 0.4, hz + 0.4, 0.9, WOOD, 2.4);
    s.kit.flush();
    fx.doom(s.obj, WOOD, 3);
  }
  for (let i = 0; i < (low ? 30 : 60); i++) {
    const side = i % 2, t = r() * 2 - 1, d = 1.5 + r() * 14;
    const x = side ? hx + d : t * (hx + 8), z = side ? t * (hz + 8) : hz + d;
    const k = r();
    if (onPath(x, z, 1)) continue; // the tornado's way out
    if (k < 0.15) saguaro(kit, { x, z, w: 0.5, d: 0.5, h: 1.6 + r() * 1.6 }, 900 + i);
    else if (k < 0.55) { for (let j = 0; j < 5; j++) kit.cone(x + (r() - 0.5) * 0.5, 0, z + (r() - 0.5) * 0.5, 0.06, 0.4 + r() * 0.4, 0x8a9a5a, { seg: 4, rz: (r() - 0.5) * 0.8, rx: (r() - 0.5) * 0.8 }); } // scrub grass
    else if (k < 0.8) kit.sphere(x, 0.05, z, 0.2 + r() * 0.5, shade(0xa87a54, 0.8 + r() * 0.3), { seg: 6, sy: 0.6, mat: 'rough' }); // rocks
    else kit.sphere(x, 0.2, z, 0.3 + r() * 0.2, 0x7a7a4a, { seg: 6, sy: 0.7, mat: 'rough' }); // sagebrush
  }
  // A cow skull on the near side, a wagon wheel leaning on the fence, an old cart.
  kit.sphere(hx + 2.5, 0.12, 6, 0.2, 0xf0e8d8, { seg: 8, sy: 0.7 });
  for (const s of [-1, 1]) kit.part(new THREE.ConeGeometry(0.05, 0.45, 6), 0xf0e8d8, hx + 2.5 + s * 0.22, 0.22, 6, { rz: -s * 1.2 });
  wheel(kit, hx + 0.7, 0.6, -6, 0.6, Math.PI / 2, 0.25);

  // ---------------------------------------------------------------- tumbleweeds, dust, vultures
  const weedMat = new THREE.MeshStandardMaterial({ color: 0x9a7a4a, roughness: 1 });
  const weedGeo = (() => {
    // A ball of tangled twigs: many thin sticks through a sphere.
    const parts: THREE.BufferGeometry[] = [];
    const rr = rng(77);
    for (let i = 0; i < 46; i++) {
      const g = new THREE.CylinderGeometry(0.012, 0.012, 0.6 + rr() * 0.3, 3);
      g.rotateX(rr() * Math.PI); g.rotateZ(rr() * Math.PI); g.translate((rr() - 0.5) * 0.15, (rr() - 0.5) * 0.15, (rr() - 0.5) * 0.15);
      parts.push(g.index ? g.toNonIndexed() : g);
    }
    const m = new THREE.BufferGeometry();
    let n = 0; for (const p of parts) n += p.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    let o = 0;
    for (const p of parts) { pos.set(p.attributes.position.array as Float32Array, o * 3); nor.set(p.attributes.normal.array as Float32Array, o * 3); o += p.attributes.position.count; p.dispose(); }
    m.setAttribute('position', new THREE.BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    return m;
  })();
  const WIND = { x: -1, z: 0.35 }; // the wind blows across the street, toward -x
  const wl = Math.hypot(WIND.x, WIND.z); WIND.x /= wl; WIND.z /= wl;
  interface Weed { obj: THREE.Mesh; x: number; z: number; y: number; vy: number; s: number; speed: number; spin: number }
  const weeds: Weed[] = [];
  const spawnWeed = (w: Weed, first: boolean) => {
    w.s = 0.85 + r() * 0.55;
    w.x = first ? (r() * 2 - 1) * hx : hx + 3 + r() * 6;
    w.z = (r() * 2 - 1) * (hz + 2) - (first ? 0 : WIND.z * 8);
    w.speed = 2.6 + r() * 2.2; w.y = 0; w.vy = 0; w.spin = 0;
    w.obj.scale.setScalar(w.s);
  };
  for (let i = 0; i < (low ? 5 : 10); i++) {
    const obj = new THREE.Mesh(weedGeo, weedMat);
    obj.castShadow = true;
    group.add(obj);
    const w: Weed = { obj, x: 0, z: 0, y: 0, vy: 0, s: 1, speed: 3, spin: 0 };
    spawnWeed(w, true);
    weeds.push(w);
  }
  const boxTop = (x: number, z: number, pad: number) => {
    let top = 0;
    for (const b of arena.boxes) if (Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad) top = Math.max(top, b.h);
    return top;
  };
  // Dust: soft tan puffs low over the ground drifting with the wind, and gusts that kick some up.
  const dustTex = (() => canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }))();
  interface Puff { s: THREE.Sprite; x: number; z: number; y: number; life: number; max: number; size: number; a: number }
  const puffs: Puff[] = [];
  const newPuff = (p: Puff, first: boolean) => {
    p.x = first ? (r() * 2 - 1) * (hx + 6) : hx + 4 + r() * 6; p.z = (r() * 2 - 1) * (hz + 4);
    p.y = 0.2 + r() * 1.2; p.max = p.life = 5 + r() * 5; p.size = 3 + r() * 5; p.a = 0.2 + r() * 0.2;
    if (first) p.life *= r();
  };
  for (let i = 0; i < (low ? 14 : 30); i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, color: 0xf0d0a0, transparent: true, opacity: 0, depthWrite: false }));
    s.renderOrder = 3;
    group.add(s);
    const p: Puff = { s, x: 0, z: 0, y: 0, life: 0, max: 1, size: 1, a: 0 };
    newPuff(p, true);
    puffs.push(p);
  }
  // A dust devil spinning through the desert on the near side now and then.
  const devil = new THREE.Group();
  const devilSprites: THREE.Sprite[] = [];
  for (let i = 0; i < (low ? 8 : 16); i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, color: 0xd8b888, transparent: true, opacity: 0.25, depthWrite: false }));
    devil.add(s); devilSprites.push(s);
  }
  group.add(devil);
  // Vultures circling high over the street (they cast shadows that sweep across).
  const vultures: THREE.Group[] = [];
  for (let i = 0; i < 3; i++) {
    const v = new THREE.Group();
    const k2 = new Kit(v);
    k2.box(0, 0, 0, 0.6, 0.15, 0.18, 0x1a1412);
    for (const s of [-1, 1]) k2.box(0, 0.02, s * 0.6, 0.35, 0.03, 1.0, 0x1a1412, { rx: s * 0.15 });
    k2.box(0.35, 0.03, 0, 0.14, 0.1, 0.1, 0xb06a5a);
    k2.flush();
    v.userData = { r: 8 + i * 4, h: 14 + i * 3, sp: 0.18 + i * 0.05, ph: i * 2.1 };
    group.add(v); vultures.push(v);
  }

  return {
    look: { bg: 0xe8c89a, fog: [0xe2bc8a, 60, 150], hemi: [0xfff0d8, 0x8a5a34, 1.25], sun: [0xfff0d0, 3.1], sunPos: [-14, 30, 10], exposure: 1.04 },
    lighting: () => fx.lighting(),
    rumble: () => fx.rumble(),
    update: (f) => {
      fx.update(f);
      const dt = Math.min(0.05, f.dt);
      // Tumbleweeds: roll downwind, bounce, hop over whatever's in the way, start again upwind.
      for (const w of weeds) {
        const gust = (1 + 0.5 * Math.sin(f.time * 0.7 + w.s * 9)) * fx.windBoost();
        const v = w.speed * gust;
        w.x += WIND.x * v * dt; w.z += WIND.z * v * dt;
        const floor = fx.inChasm(w.x, w.z) ? -8 : boxTop(w.x, w.z, 0.3 * w.s);
        w.vy -= 14 * dt; w.y += w.vy * dt;
        if (w.y < floor) { w.y = floor; w.vy = floor > 0.01 && w.vy < 1 ? 3.6 : 1.2 + Math.random() * 2.4 * gust; }
        w.spin += (v * dt) / (0.35 * w.s);
        w.obj.position.set(w.x, w.y + 0.33 * w.s, w.z);
        w.obj.rotation.set(0, Math.atan2(-WIND.z, WIND.x), 0);
        w.obj.rotateZ(-w.spin);
        if (w.x < -hx - 6 || Math.abs(w.z) > hz + 8 || w.y < -6) spawnWeed(w, false);
      }
      for (const p of puffs) {
        p.life -= dt;
        if (p.life <= 0) newPuff(p, false);
        p.x += WIND.x * 2.2 * fx.windBoost() * dt; p.z += WIND.z * 2.2 * fx.windBoost() * dt;
        const k = p.life / p.max;
        const size = p.size * (0.7 + (1 - k) * 0.6);
        // Held up off the ground by about half its size: a puff the ground (or the tornado's chasm) cuts through shows a hard edge.
        p.s.position.set(p.x, Math.max(p.y + (1 - k) * 0.8, size * 0.42), p.z);
        p.s.scale.setScalar(size);
        (p.s.material as THREE.SpriteMaterial).opacity = p.a * Math.min(1, (1 - k) * 4) * Math.min(1, k * 3);
      }
      const dtime = f.time * 0.08;
      devil.position.set(hx + 7 + Math.sin(dtime) * 5, 0, Math.cos(dtime * 1.3) * (hz + 2));
      devil.visible = Math.sin(f.time * 0.11) > -0.2;
      devilSprites.forEach((s, i) => {
        const t = i / devilSprites.length, a = f.time * 6 + i * 1.7;
        s.position.set(Math.cos(a) * (0.3 + t * 1.4), t * 6, Math.sin(a) * (0.3 + t * 1.4));
        s.scale.setScalar(0.8 + t * 2.2);
      });
      for (const v of vultures) {
        const u = v.userData as { r: number; h: number; sp: number; ph: number };
        const a = f.time * u.sp + u.ph;
        v.position.set(Math.cos(a) * u.r - 4, u.h + Math.sin(f.time * 0.6 + u.ph) * 0.6, Math.sin(a) * u.r * 0.7 - 3);
        v.rotation.set(0.25, -a - Math.PI / 2, 0);
      }
      mill.rotation.z = f.time * 1.4;
      lamps.forEach((l, i) => { (l.material as THREE.SpriteMaterial).opacity = 0.28 + 0.06 * Math.sin(f.time * 5 + i); });
      // The saloon doors swing a little in the wind.
      for (const d of doors) d.rotation.y = (d.userData.base as number) + (d.userData.sx as number) * (0.12 + 0.12 * Math.sin(f.time * 1.7));
    },
  };
};
