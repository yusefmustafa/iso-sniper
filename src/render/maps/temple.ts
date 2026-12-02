import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, rng, speckle, tickWind, windMat } from './kit';
import { shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Temple: a Japanese shrine courtyard in cherry blossom season, on a soft spring day (yusef
 * 2026-12-02, in place of the Airplane). A stone approach runs from the vermilion torii at the
 * front to the purification fountain and the shrine hall at the back; raked gravel courtyards on
 * both flanks under the cherry trees; koi ponds with arched bridges between the flanks and the back.
 * Petals drift down, the koi circle, the lanterns glow faintly.
 *
 * Every piece of cover is drawn solid out to the edge of its box (a round trunk or pillar fully
 * contains its square), so nothing blocks you where you can't see it.
 */

const VERMILION = 0xc8402a, DARKWOOD = 0x4a3428, WOOD = 0x8a6440, STONE = 0x9a968c, ROOF = 0x3a3e44, PLASTER = 0xece4d4;

/** A gabled tile roof over a footprint w x d, eaves at y, ridge along x. */
function roof(k: Kit, x: number, y: number, z: number, w: number, d: number, rise: number, color = ROOF) {
  const over = 0.35;
  const half = d / 2 + over, slope = Math.atan2(rise, half), len = Math.hypot(rise, half);
  for (const s of [-1, 1]) {
    k.box(x, y + rise / 2 - 0.06, z + s * half / 2, w + over * 2, 0.12, len, color, { mat: 'satin', rx: s * slope });
  }
  k.box(x, y + rise - 0.02, z, w + over * 2 + 0.1, 0.16, 0.24, shade(color, 0.8), { mat: 'satin' }); // ridge
  for (const sx of [-1, 1]) k.box(x + sx * (w / 2 + over + 0.08), y + rise - 0.1, z, 0.16, 0.3, 0.3, shade(color, 0.8), { mat: 'satin' }); // ridge ends
}

/** A square stone lantern (toro): plinth the size of its box, pillar, lit firebox, cap. */
function lantern(k: Kit, b: Box) {
  const w = b.w;
  k.box(b.x, 0, b.z, w, 0.22, w, shade(STONE, 0.9), { mat: 'rough' });
  k.box(b.x, 0.22, b.z, w * 0.62, 0.7, w * 0.62, STONE, { mat: 'rough' });
  k.box(b.x, 0.92, b.z, w * 0.86, 0.12, w * 0.86, shade(STONE, 0.95), { mat: 'rough' });
  k.box(b.x, 1.04, b.z, w * 0.66, 0.36, w * 0.66, shade(STONE, 1.05), { mat: 'rough' });
  for (const [dx, dz] of [[1, 0], [0, 1]]) k.box(b.x, 1.1, b.z, dx ? w * 0.67 : 0.22, 0.22, dz ? w * 0.67 : 0.22, 0xffd890, { mat: 'glow' });
  k.cone(b.x, 1.4, b.z, w * 0.72, 0.32, shade(STONE, 0.85), { seg: 4, ry: Math.PI / 4, mat: 'rough' });
  k.sphere(b.x, 1.76, b.z, 0.09, shade(STONE, 0.9), { seg: 8, mat: 'rough' });
}

const BARK = 0x3b2c27;

/**
 * Cherry tree, after an Akebono cherry (yusef's reference photo, 2026-12-02): one slender dark
 * trunk, then thin dark branches fanning up and out into a wide umbrella much wider than it is
 * tall, carrying airy clouds of pale, nearly white blossom with gaps the ground shows through.
 * The blossom is alpha-cut cards of many tiny flowers strung along the outer twigs, never solid
 * balls; the branches stay visible inside it.
 */

/** Four variants of a cluster of small pale flowers, in a 2x2 atlas (alpha cut). */
let blossomAtlas: THREE.Texture | null = null;
function blossomTex(): THREE.Texture {
  if (blossomAtlas) return blossomAtlas;
  const r = rng(77);
  blossomAtlas = canvasTex(512, 512, (g, w) => {
    g.clearRect(0, 0, w, w);
    const flower = (cx: number, cy: number, R: number, rot: number, tone: string) => {
      g.fillStyle = tone;
      for (let i = 0; i < 5; i++) {
        const a = rot + (i / 5) * Math.PI * 2;
        g.beginPath(); g.ellipse(cx + Math.cos(a) * R * 0.5, cy + Math.sin(a) * R * 0.5, R * 0.5, R * 0.38, a, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = 'rgba(226,128,160,0.85)'; g.beginPath(); g.arc(cx, cy, R * 0.22, 0, Math.PI * 2); g.fill();
    };
    const tones = ['#fff8fa', '#fdeef3', '#fbe2ec', '#f7d2e1', '#f2c0d4'];
    for (let v = 0; v < 4; v++) {
      const ox = (v % 2) * 256, oy = Math.floor(v / 2) * 256;
      // A loose cloud of puffs, each a tight bunch of blossoms; lower bunches a touch pinker.
      const puffs = 5 + Math.floor(r() * 3);
      for (let p = 0; p < puffs; p++) {
        const pa = r() * Math.PI * 2, pd = r() * 62;
        const px = ox + 128 + Math.cos(pa) * pd, py = oy + 128 + Math.sin(pa) * pd * 0.8;
        const n = 34 + Math.floor(r() * 14);
        for (let i = 0; i < n; i++) {
          const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 40;
          const y = py + Math.sin(a) * d;
          const tone = tones[Math.min(tones.length - 1, Math.floor(r() * 3 + (y - oy) / 110))];
          flower(px + Math.cos(a) * d, y, 8 + r() * 6, r() * 6, tone);
        }
      }
    }
  });
  blossomAtlas.colorSpace = THREE.SRGBColorSpace;
  return blossomAtlas;
}

/** A blossom card centred at (x, y, z): mostly level (the camera looks down on it), lit as canopy skin. */
function card(k: Kit, x: number, y: number, z: number, sz: number, mat: THREE.Material, color: THREE.Color, r: () => number, nx: number, ny: number, nz: number, shadow: boolean) {
  const g = new THREE.PlaneGeometry(sz, sz * (0.75 + r() * 0.3));
  const v = Math.floor(r() * 4), uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + (v % 2)) / 2, (uv.getY(i) + Math.floor(v / 2)) / 2);
  g.rotateX(-Math.PI / 2 + (r() - 0.5) * 1.6);
  g.rotateY(r() * Math.PI * 2);
  const n = new THREE.Vector3(nx, Math.max(0.25, ny), nz).normalize(), na = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < na.count; i++) na.setXYZ(i, n.x, n.y, n.z);
  k.part(g, color, x, y, z, { mat, shadow });
}

/** A tapering branch from a to b, bowed upward by `lift`, in a few short segments. */
function branch(k: Kit, a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, lift: number, segs = 3) {
  const up = new THREE.Vector3(0, 1, 0), m = a.clone().lerp(b, 0.5); m.y += lift;
  const at = (t: number) => { const u = 1 - t; return new THREE.Vector3(u * u * a.x + 2 * u * t * m.x + t * t * b.x, u * u * a.y + 2 * u * t * m.y + t * t * b.y, u * u * a.z + 2 * u * t * m.z + t * t * b.z); };
  for (let i = 0; i < segs; i++) {
    const p = at(i / segs), q = at((i + 1) / segs), d = q.clone().sub(p), len = d.length();
    const geo = new THREE.CylinderGeometry(r0 + (r1 - r0) * ((i + 1) / segs), r0 + (r1 - r0) * (i / segs), len * 1.05, 6);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d.normalize()));
    k.part(geo, BARK, (p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2, { mat: 'rough' });
  }
}

/**
 * A whole cherry tree. The trunk (radius R, solid round around its box) goes in `base`, the
 * always-solid cover; the branches and blossom go in `k`, which fades when a player is behind it.
 * `size` scales it, `fine` is the full blossom count (in-arena trees on normal quality).
 */
function sakura(base: Kit, k: Kit, x: number, z: number, R: number, seed: number, cards: THREE.Material, size = 1, fine = true) {
  const r = rng(seed);
  const H = 2.1 * size;
  base.cyl(x, -0.02, z, R * 1.3, 0.22, shade(BARK, 0.9), { seg: 8, r2: R, mat: 'rough' });
  base.cyl(x, 0, z, R, H, BARK, { seg: 8, r2: R * 0.8, mat: 'rough' });
  const top = new THREE.Vector3(x + (r() - 0.5) * 0.2, H, z + (r() - 0.5) * 0.2);
  // Scaffold limbs fanning out like a vase, each forking into ever thinner twigs that reach
  // into the blossom cloud.
  const limbs = 5 + Math.floor(r() * 2);
  for (let i = 0; i < limbs; i++) {
    const a = (i / limbs) * Math.PI * 2 + (r() - 0.5) * 0.6;
    const out = (1.2 + r() * 0.4) * size, rise = (1.0 + r() * 0.5) * size;
    const p1 = new THREE.Vector3(top.x + Math.cos(a) * out, top.y + rise, top.z + Math.sin(a) * out);
    branch(k, top.clone().setY(top.y - 0.15), p1, Math.min(R * 0.42, 0.16 * size), 0.09 * size, 0.1 * size);
    const forks = 2 + (r() < 0.5 ? 1 : 0);
    for (let f = 0; f < forks; f++) {
      const b = a + (f - (forks - 1) / 2) * 0.6 + (r() - 0.5) * 0.3;
      const l = (1.0 + r() * 0.5) * size;
      const p2 = new THREE.Vector3(p1.x + Math.cos(b) * l, p1.y + (0.3 + r() * 0.5) * size, p1.z + Math.sin(b) * l);
      branch(k, p1, p2, 0.08 * size, 0.035 * size, 0.12 * size, 2);
      for (let g = 0; g < 2; g++) {
        const c = b + (g ? 0.5 : -0.5) + (r() - 0.5) * 0.4, l2 = (0.45 + r() * 0.4) * size;
        const p3 = new THREE.Vector3(p2.x + Math.cos(c) * l2, p2.y + (r() - 0.4) * 0.6 * size, p2.z + Math.sin(c) * l2);
        branch(k, p2, p3, 0.035 * size, 0.012, 0.05 * size, 1);
      }
    }
  }
  // The blossom cloud: an umbrella (wide, shallow, a flatter underside) filled mostly near its
  // skin, so it reads as one airy mass with the branches and gaps showing through. Cards are lit
  // by the cloud's own surface normal: bright on top, softer pink on the sides and underneath.
  const cy = H + 1.7 * size, RX = 3.3 * size, RY = 1.35 * size;
  const pale = new THREE.Color(0xffffff), under = new THREE.Color(0xf0c0d0);
  const n = fine ? 430 : 120;
  for (let i = 0; i < n; i++) {
    const u = r() * Math.PI * 2, v = Math.acos(1 - r() * 1.75); // top cap down past the equator
    const sh = 0.6 + Math.pow(r(), 0.5) * 0.45; // biased to the skin
    const lobe = 1 + 0.12 * Math.sin(u * 3 + seed) + 0.08 * Math.sin(u * 7 + seed * 2); // scalloped rim
    let nx = Math.sin(v) * Math.cos(u), ny = Math.cos(v), nz = Math.sin(v) * Math.sin(u);
    const px = x + nx * RX * sh * lobe, pz = z + nz * RX * sh * lobe;
    let py = cy + ny * RY * sh * (ny < 0 ? 0.55 : 1);
    py += (r() - 0.5) * 0.25 * size;
    const lift = Math.min(1, Math.max(0, (ny + 0.4) / 1.4));
    const len = Math.hypot(nx / RX, ny / RY, nz / RX); nx /= RX * len; ny /= RY * len; nz /= RX * len;
    card(k, px, py, pz, (0.8 + r() * 0.6) * size, cards, under.clone().lerp(pale, 0.25 + lift * 0.75 * sh), r, nx, ny, nz, true);
  }
}

export const temple: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2, s = W / 46;
  const LANE = 2.6 * s;
  const cardMat = windMat('matte', 0.004, 0.9, blossomTex());
  cardMat.emissive.setHex(0x4a3036); // blossom glows a little in the soft light, never grey
  // Blossom casts dappled shade but doesn't shade itself (self-shadowed petals go muddy grey).
  const noSelfShade = (ms: THREE.Mesh[]) => { for (const m of ms) if (m.material === cardMat) m.receiveShadow = false; };
  const ponds = (arena.holes ?? []).filter((h) => h.kind === 'pond');

  // The ground: raked white gravel with combed lines, the stone approach down the middle, moss.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0xccc6b6, [
      { color: 0xc4c0b2, n: 5000, size: [1, 2], alpha: 0.6 },
      { color: 0xeeeae0, n: 3000, size: [1, 2], alpha: 0.6 },
    ], 5);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    // Rake lines along the courtyards.
    g.strokeStyle = 'rgba(150,145,130,0.35)'; g.lineWidth = 1.4;
    for (let z = -hz + 0.5; z < hz; z += 0.45) { if (Math.abs(z) < LANE + 0.6) continue; g.beginPath(); g.moveTo(px(-hx), pz(z)); g.lineTo(px(hx), pz(z)); g.stroke(); }
    // Rings raked around each tree and lantern.
    for (const b of arena.boxes) for (let rr = 0.9; rr < 2.2; rr += 0.4) { g.beginPath(); g.ellipse(px(b.x), pz(b.z), (rr / W) * w + (b.w / W) * w * 0.5, (rr / D) * h + (b.d / D) * h * 0.5, 0, 0, Math.PI * 2); g.stroke(); }
    // The stone approach: big flagstones, a dark border.
    g.fillStyle = css(0x8a8478); g.fillRect(px(-hx), pz(-LANE), w, pz(LANE) - pz(-LANE));
    const r = rng(9);
    for (let x = -hx; x < hx; x += 1.3 * s) for (let z = -LANE; z < LANE - 0.01; z += 1.3 * s) {
      g.fillStyle = css(shade(0xb4ae9e, 0.9 + r() * 0.2)); g.fillRect(px(x) + 1.5, pz(z) + 1.5, (1.3 * s / W) * w - 3, (1.3 * s / D) * h - 3);
    }
    // Stepping stones from the lane out to each flank's middle.
    for (const sz of [-1, 1]) for (let i = 0; i < 6; i++) { g.fillStyle = css(shade(0x9a958a, 0.9 + r() * 0.2)); g.beginPath(); g.ellipse(px(1.2 * s + (i % 2) * 0.5), pz(sz * (LANE + 0.8 + i * 1.1) * 1), (0.45 / W) * w, (0.35 / D) * h, r(), 0, Math.PI * 2); g.fill(); }
    // Moss along the pond banks and under the trees.
    for (const p of ponds) { g.fillStyle = 'rgba(96,128,64,0.55)'; g.fillRect(px(p.x - p.w / 2 - 0.5), pz(p.z - p.d / 2 - 0.5), ((p.w + 1) / W) * w, ((p.d + 1) / D) * h); }
    for (const b of arena.boxes.filter((b) => b.kind === 'sakura')) { const gr = g.createRadialGradient(px(b.x), pz(b.z), 0, px(b.x), pz(b.z), (3 / W) * w); gr.addColorStop(0, 'rgba(240,180,200,0.55)'); gr.addColorStop(1, 'rgba(240,180,200,0)'); g.fillStyle = gr; g.fillRect(px(b.x - 3), pz(b.z - 3), (6 / W) * w, (6 / D) * h); }
  });
  group.add(floorMesh(W, D, tex));
  const outside = floorMesh(240, 240, canvasTex(256, 256, (g, w, h) => speckle(g, w, h, 0x6a8048, [{ color: 0x5a7040, n: 900, size: [2, 5], alpha: 0.6 }, { color: 0xe8b8c8, n: 300, size: [1, 3], alpha: 0.5 }], 6), [30, 30]), 0xffffff, 1, -0.03);
  group.add(outside);

  // Koi ponds: dark water, a stone rim, lily pads, and the arched bridges over the gaps.
  const water = new THREE.MeshStandardMaterial({ color: 0x2e5a5a, roughness: 0.1, metalness: 0.15, transparent: true, opacity: 0.92 });
  for (const p of ponds) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.d), water);
    m.rotation.x = -Math.PI / 2; m.position.set(p.x, 0.015, p.z); m.receiveShadow = true;
    group.add(m);
    // Rim stones along the long sides (the ends meet the arena edge or a bridge).
    for (const sx of [-1, 1]) for (let z = p.z - p.d / 2; z < p.z + p.d / 2; z += 0.55) kit.box(p.x + sx * (p.w / 2 + 0.05), 0, z + 0.27, 0.32, 0.1, 0.5, shade(STONE, 0.8 + ((z * 7) % 1) * 0.3), { mat: 'rough' });
    const r = rng(Math.round(p.z * 13));
    for (let i = 0; i < 6; i++) kit.part(new THREE.CircleGeometry(0.22 + r() * 0.15, 10, 0.3, Math.PI * 1.8), 0x5a8a3a, p.x + (r() - 0.5) * (p.w - 0.8), 0.03, p.z + (r() - 0.5) * (p.d - 0.8), { rx: -Math.PI / 2, mat: 'matte', shadow: false });
  }
  // Bridges: wherever two pond pieces on the same side leave a gap between them.
  for (const a of ponds) for (const b of ponds) {
    if (b === a || Math.abs(a.x - b.x) > 0.01 || b.z <= a.z) continue;
    const z0 = a.z + a.d / 2, z1 = b.z - b.d / 2;
    if (z1 - z0 <= 0 || z1 - z0 > 3) continue;
    const zc = (z0 + z1) / 2, bw = z1 - z0, len = a.w + 0.8;
    // A low arch of planks, vermilion rails along both edges.
    for (let i = 0; i <= 10; i++) {
      const t = i / 10, x = a.x - len / 2 + t * len, y = Math.sin(t * Math.PI) * 0.22;
      kit.box(x, y - 0.06, zc, len / 10 + 0.02, 0.1, bw - 0.1, shade(WOOD, 0.95 + (i % 2) * 0.08), { mat: 'rough' });
    }
    for (const sz of [-1, 1]) {
      for (let i = 0; i <= 4; i++) { const t = i / 4, x = a.x - len / 2 + t * len; kit.box(x, Math.sin(t * Math.PI) * 0.22, zc + sz * (bw / 2 - 0.02), 0.1, 0.55, 0.1, VERMILION, { mat: 'satin' }); }
      for (let i = 0; i < 8; i++) { const t0 = i / 8, t1 = (i + 1) / 8, x = a.x - len / 2 + ((t0 + t1) / 2) * len, y = Math.sin(((t0 + t1) / 2) * Math.PI) * 0.22 + 0.5; kit.box(x, y, zc + sz * (bw / 2 - 0.02), len / 8 + 0.02, 0.07, 0.08, VERMILION, { mat: 'satin', rz: Math.cos(((t0 + t1) / 2) * Math.PI) * 0.12 }); }
    }
  }
  // Koi: little orange and white fish circling each pond.
  const koi: { m: THREE.Group; p: Box; ph: number; sp: number }[] = [];
  {
    const r = rng(41);
    for (const p of ponds) for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const k = new Kit(g);
      const c = [0xf07a2a, 0xf4f0e8, 0xe84a2a][i % 3];
      k.sphere(0, 0, 0, 0.16, c, { seg: 8, sy: 0.45, mat: 'satin' });
      k.box(-0.2, -0.03, 0, 0.3, 0.06, 0.12, c, { mat: 'satin' });
      k.cone(-0.38, -0.03, 0, 0.1, 0.16, c, { rz: Math.PI / 2, seg: 4 });
      k.flush();
      g.scale.set(1.6, 1, 1);
      group.add(g);
      koi.push({ m: g, p, ph: r() * 6, sp: 0.25 + r() * 0.2 });
    }
  }

  // Cover.
  const seen = new Set<string>();
  const uniq = (bs: Box[]) => bs.filter((b) => { const key = `${b.kind}:${b.x}:${b.z}`; if (seen.has(key)) return false; seen.add(key); return true; });
  for (const b of uniq(ctx.boxes('lantern'))) lantern(kit, b);
  uniq(ctx.boxes('sakura')).forEach((b, i) => {
    const c = ctx.sub();
    // The trunk is cover (in the always-solid kit); limbs and bloom fade with the crown.
    const R = Math.max(b.w, b.d) * 0.72;
    sakura(kit, c.kit, b.x, b.z, R, 200 + i, cardMat, 1, !low);
    noSelfShade(c.kit.flush());
    ctx.occluder(c.obj, { x: b.x, z: b.z, w: 6, d: 6 }, 5);
  });
  for (const b of uniq(ctx.boxes('chozuya'))) {
    // The purification fountain: a stone basin under a little roof, walled in lattice (solid).
    const c = ctx.sub();
    const k = c.kit;
    k.box(b.x, 0, b.z, b.w, 0.3, b.d, shade(STONE, 0.85), { mat: 'rough' });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(b.x + sx * (b.w / 2 - 0.1), 0.3, b.z + sz * (b.d / 2 - 0.1), 0.2, b.h - 0.3, 0.2, VERMILION, { mat: 'satin' });
    for (const sz of [-1, 1]) k.box(b.x, 0.3, b.z + sz * (b.d / 2 - 0.1), b.w - 0.2, 1.3, 0.1, shade(WOOD, 0.9), { mat: 'rough' });
    for (const sx of [-1, 1]) k.box(b.x + sx * (b.w / 2 - 0.1), 0.3, b.z, 0.1, 1.3, b.d - 0.2, shade(WOOD, 0.9), { mat: 'rough' });
    for (let i = -3; i <= 3; i++) for (const sz of [-1, 1]) k.box(b.x + i * (b.w / 8), 1.6, b.z + sz * (b.d / 2 - 0.1), 0.05, 0.6, 0.06, DARKWOOD, { mat: 'rough' });
    k.box(b.x, 1.6, b.z, b.w * 0.6, 0.5, b.d * 0.5, STONE, { mat: 'rough' }); // the basin, seen over the lattice
    k.box(b.x, 2.1, b.z, b.w * 0.5, 0.02, b.d * 0.4, 0x5a8a9a, { mat: 'glossy' });
    k.box(b.x, b.h - 0.1, b.z, b.w + 0.1, 0.12, b.d + 0.1, VERMILION, { mat: 'satin' });
    roof(k, b.x, b.h, b.z, b.w, b.d, 0.9);
    k.flush();
    ctx.occluder(c.obj, b, b.h + 1);
  }
  for (const b of uniq(ctx.boxes('bell'))) {
    // The bell tower: a stone plinth filling its box, posts, a hanging bronze bell, a roof.
    const c = ctx.sub();
    const k = c.kit;
    k.box(b.x, 0, b.z, b.w, 1.5, b.d, shade(STONE, 0.9), { mat: 'rough' });
    for (let y = 0.3; y < 1.5; y += 0.38) k.box(b.x, y, b.z, b.w + 0.01, 0.03, b.d + 0.01, shade(STONE, 0.7), { mat: 'rough', shadow: false });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(b.x + sx * (b.w / 2 - 0.2), 1.5, b.z + sz * (b.d / 2 - 0.2), 0.22, 2.0, 0.22, VERMILION, { mat: 'satin' });
    k.box(b.x, 3.3, b.z, b.w, 0.16, 0.2, DARKWOOD, { mat: 'rough' });
    k.cyl(b.x, 2.0, b.z, 0.5, 1.2, 0x5a6a4a, { seg: 16, r2: 0.36, mat: 'metal' });
    k.sphere(b.x, 3.2, b.z, 0.36, 0x5a6a4a, { seg: 12, sy: 0.6, mat: 'metal' });
    roof(k, b.x, 3.5, b.z, b.w, b.d, 1.2);
    k.flush();
    ctx.occluder(c.obj, b, 4.8);
  }
  for (const b of uniq(ctx.boxes('hokora'))) {
    // A small wayside shrine: stone base, a wooden house with a vermilion front, a tile roof.
    kit.box(b.x, 0, b.z, b.w, 0.5, b.d, shade(STONE, 0.9), { mat: 'rough' });
    kit.box(b.x, 0.5, b.z, b.w * 0.9, b.h - 1.0, b.d * 0.9, WOOD, { mat: 'rough' });
    kit.box(b.x + b.w * 0.45 + 0.005, 0.7, b.z, 0.02, b.h - 1.4, b.d * 0.5, VERMILION, { mat: 'satin' });
    kit.box(b.x + b.w * 0.45 + 0.01, b.h - 0.9, b.z, 0.03, 0.06, b.d * 0.7, 0xe8d890, { mat: 'satin' }); // shimenawa rope
    roof(kit, b.x, b.h - 0.5, b.z, b.w * 0.9, b.d * 0.9, 0.5);
  }
  for (const b of uniq(ctx.boxes('ema'))) {
    // A rack of wooden prayer plaques: a solid backboard under a little roof, plaques on both faces.
    const along = b.w >= b.d, len = Math.max(b.w, b.d), th = Math.min(b.w, b.d);
    kit.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
      for (const sx of [-1, 1]) kit.box(sx * (len / 2 - 0.08), 0, 0, 0.14, b.h, th, DARKWOOD, { mat: 'rough' });
      kit.box(0, 0.25, 0, len - 0.1, b.h - 0.55, 0.12, WOOD, { mat: 'rough' });
      const r = rng(Math.round(b.x * 10 + b.z));
      for (const sz of [-1, 1]) for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) kit.box(-len / 2 + 0.3 + i * ((len - 0.6) / 5), 0.4 + row * 0.36, sz * 0.08, 0.26, 0.2, 0.03, shade(0xd8b880, 0.9 + r() * 0.2), { mat: 'rough', rz: (r() - 0.5) * 0.2 });
      roof(kit, 0, b.h - 0.3, 0, len - 0.1, th, 0.25);
    });
  }
  for (const b of uniq(ctx.boxes('saisen'))) {
    // The offering box: a slatted wooden chest with a bell rope hanging over it.
    kit.box(b.x, 0, b.z, b.w, b.h - 0.1, b.d, DARKWOOD, { mat: 'rough' });
    for (let i = 0; i < 8; i++) kit.box(b.x - b.w / 2 + 0.15 + i * ((b.w - 0.3) / 7), b.h - 0.12, b.z, 0.08, 0.04, b.d - 0.1, WOOD, { mat: 'rough' });
    kit.box(b.x, b.h * 0.45, b.z, b.w + 0.01, 0.12, b.d + 0.01, 0xc8a040, { mat: 'metal' });
  }
  for (const b of uniq(ctx.boxes('komainu'))) {
    // A guardian lion-dog on a pedestal (the pedestal fills the box).
    kit.box(b.x, 0, b.z, b.w, 0.9, b.d, shade(STONE, 0.85), { mat: 'rough' });
    kit.box(b.x, 0.9, b.z, b.w * 0.8, 0.1, b.d * 0.8, shade(STONE, 0.75), { mat: 'rough' });
    kit.sphere(b.x - 0.1, 1.2, b.z, 0.3, STONE, { seg: 10, sy: 0.9, mat: 'rough' });
    kit.sphere(b.x + 0.18, 1.48, b.z, 0.24, shade(STONE, 1.05), { seg: 10, mat: 'rough' });
    kit.sphere(b.x + 0.12, 1.5, b.z, 0.28, shade(STONE, 0.9), { seg: 8, sy: 0.8, mat: 'rough' }); // mane
  }
  {
    // The torii: two pillars (round, around their boxes) and the double lintel spanning the lane.
    const legs = uniq(ctx.boxes('torii'));
    const c = ctx.sub();
    const k = c.kit;
    for (const b of legs) {
      const R = Math.max(b.w, b.d) * 0.72;
      k.cyl(b.x, 0, b.z, R, b.h, VERMILION, { seg: 14, r2: R * 0.92, mat: 'satin' });
      k.cyl(b.x, 0, b.z, R * 1.15, 0.4, 0x1e1a18, { seg: 14, mat: 'satin' });
    }
    if (legs.length === 2) {
      const [a, b] = legs, x = (a.x + b.x) / 2, span = Math.abs(a.z - b.z), H = a.h;
      k.box(x, H - 1.0, 0, 0.32, 0.34, span + 1.0, VERMILION, { mat: 'satin' }); // nuki
      k.box(x, H, 0, 0.5, 0.36, span + 2.4, VERMILION, { mat: 'satin' }); // kasagi
      k.box(x, H + 0.36, 0, 0.6, 0.18, span + 2.9, 0x1e1a18, { mat: 'satin' });
      k.box(x, H - 0.66, 0, 0.12, 0.66, 0.6, 0x1e1a18, { mat: 'satin' }); // the name plaque
      for (const b2 of legs) ctx.occluder(c.obj, b2, H + 0.6);
    }
    k.flush();
  }

  // Beyond the courtyard: the shrine hall at the back, a pagoda in the far corner, a roofed wall
  // along the far sides, cherry trees all round (low and few on the near sides, so the camera sees in).
  {
    const k = kit;
    const hallX = -hx - 7;
    k.box(hallX, 0, 0, 12, 1.0, 20, shade(STONE, 0.85), { mat: 'rough' });
    for (let z = -9; z <= 9.01; z += 2.25) for (const x of [hallX - 5, hallX + 5]) k.cyl(x, 1, z, 0.25, 4, VERMILION, { seg: 10, mat: 'satin' });
    k.box(hallX, 1, 0, 9.6, 3.6, 18, PLASTER, { mat: 'matte' });
    for (let z = -8; z <= 8; z += 2) k.box(hallX + 4.81, 1.4, z, 0.02, 2.6, 1.6, DARKWOOD, { mat: 'rough' }); // doors
    roof(k, hallX, 5, 0, 12.4, 22, 4.2);
    for (let i = 0; i < 4; i++) k.box(hallX + 6.5 + i * 0.45, 0, 0, 0.45, 1.0 - i * 0.25, 5, shade(STONE, 0.95), { mat: 'rough' }); // steps up to it
    // The pagoda: five roofs stacked, in the far corner.
    const px = -hx - 6, pz = -hz - 8;
    k.box(px, 0, pz, 6, 0.8, 6, shade(STONE, 0.85), { mat: 'rough' });
    for (let i = 0; i < 5; i++) {
      const w = 4.2 - i * 0.5, y = 0.8 + i * 3.1;
      k.box(px, y, pz, w * 0.7, 2.4, w * 0.7, i % 2 ? PLASTER : VERMILION, { mat: 'satin' });
      k.box(px, y + 2.4, pz, w + 1.6, 0.3, w + 1.6, ROOF, { mat: 'satin' });
      k.cone(px, y + 2.7, pz, (w + 1.4) * 0.72, 0.6, ROOF, { seg: 4, ry: Math.PI / 4, mat: 'satin' });
    }
    k.cyl(px, 16.3, pz, 0.12, 3.2, 0xc8a040, { seg: 6, mat: 'metal' });
    // The roofed wall along the far sides.
    for (const [x0, z0, x1, z1] of [[-hx - 1.2, -hz - 1.2, hx + 6, -hz - 1.2], [-hx - 1.2, -hz - 1.2, -hx - 1.2, -11]] as const) {
      const len = Math.hypot(x1 - x0, z1 - z0), ry = -Math.atan2(z1 - z0, x1 - x0);
      k.at((x0 + x1) / 2, 0, (z0 + z1) / 2, ry, () => {
        k.box(0, 0, 0, len, 1.9, 0.5, PLASTER, { mat: 'matte' });
        k.box(0, 0, 0, len, 0.4, 0.55, shade(STONE, 0.8), { mat: 'rough' });
        k.box(0, 1.9, 0, len + 0.2, 0.2, 1.0, ROOF, { mat: 'satin' });
      });
    }
    // Trees outside.
    const r = rng(61);
    const crowns = ctx.sub();
    for (let i = 0; i < (low ? 22 : 40); i++) {
      const side = i % 2, t = r() * 2 - 1, dd = 3 + r() * 12;
      let x = 0, z = 0;
      if (side === 0) { x = -hx - dd - 2; z = t * (hz + 10); }
      else if (side === 1) { z = -hz - dd - 2; x = t * (hx + 10); }
      else continue; // nothing tall on the near sides: the camera looks in over them
      if (Math.abs(x - hallX) < 7 && Math.abs(z) < 12) continue;
      if (Math.hypot(x - px, z - pz) < 5) continue;
      const sz = 0.8 + r() * 0.5;
      sakura(k, crowns.kit, x, z, 0.28 * sz, 400 + i, cardMat, sz, false);
    }
    noSelfShade(crowns.kit.flush());
  }

  // Petals drifting down across the courtyard.
  const N = low ? 160 : 360;
  const pos = new Float32Array(N * 3), vel: number[] = [];
  {
    const r = rng(77);
    for (let i = 0; i < N; i++) { pos[i * 3] = (r() * 2 - 1) * (hx + 4); pos[i * 3 + 1] = r() * 7; pos[i * 3 + 2] = (r() * 2 - 1) * (hz + 4); vel.push(0.25 + r() * 0.35, r() * 6); }
  }
  const petalGeo = new THREE.BufferGeometry();
  petalGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const petalTex = canvasTex(32, 32, (g) => { g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(16, 16, 12, 7, 0.6, 0, Math.PI * 2); g.fill(); });
  const petals = new THREE.Points(petalGeo, new THREE.PointsMaterial({ map: petalTex, color: 0xf8c4d4, size: 0.16, transparent: true, depthWrite: false, alphaTest: 0.2 }));
  group.add(petals);
  // A faint glow in each lantern's window.
  for (const b of uniq(ctx.boxes('lantern').map((b) => ({ ...b, kind: 'lanternglow' })))) group.add(glowSprite(b.x, 1.22, b.z, 0.9, 0xffc870, 0.35));

  return {
    // A soft spring day: high hazy sun, a gentle sky fill, nothing glaring.
    look: { bg: 0xd8dee2, fog: [0xdfe3e4, 70, 170], hemi: [0xfff2f2, 0x6a7a5a, 1.05], sun: [0xfff0dc, 1.85], sunPos: [-12, 28, 10], exposure: 0.88 },
    update: (f) => {
      tickWind(f.time);
      for (const q of koi) {
        const a = f.time * q.sp + q.ph, rx = q.p.w / 2 - 0.5, rz = q.p.d / 2 - 0.5;
        const x = q.p.x + Math.cos(a) * rx * 0.8, z = q.p.z + Math.sin(a * 0.7) * rz * 0.85;
        const dx = -Math.sin(a) * rx * 0.8, dz = Math.cos(a * 0.7) * rz * 0.85 * 0.7;
        q.m.position.set(x, 0.0, z);
        q.m.rotation.y = -Math.atan2(dz, dx);
      }
      const p = petalGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < N; i++) {
        let y = p.getY(i) - vel[i * 2] * f.dt;
        let x = p.getX(i) + Math.sin(f.time * 0.9 + vel[i * 2 + 1]) * 0.4 * f.dt + 0.3 * f.dt;
        if (y < 0) { y = 6 + (i % 7) * 0.2; x = ((x + hx + 4 + 7.3) % (2 * hx + 8)) - hx - 4; }
        p.setXYZ(i, x, y, p.getZ(i) + Math.cos(f.time * 0.7 + i) * 0.2 * f.dt);
      }
      p.needsUpdate = true;
    },
  };
};
