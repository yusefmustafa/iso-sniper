import * as THREE from 'three';
import { moverPhase } from '../../sim/arena';
import { MAZE, mazeAt } from '../../sim/maps';
import type { MoverDef } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, speckle, tickWind, windMat } from './kit';
import { shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Garden Maze (sim/maps.ts MAZE): a formal garden on a bright afternoon. Striped lawn, clipped yew
 * walls round the far sides, box hedging along the near ones, urns and a gazebo past the corners.
 *
 * The maze hedges are drawn here, not by the mover framework: each layout is one merged object
 * that grows out of the lawn, shivers and goes autumn brown for MAZE.warn ticks before it sinks
 * back in, and while the lawn is bare the next layout's footprint shows as dug-over soil with a
 * green glow along it, brighter as it gets close to growing.
 */

const LEAF = 0x2f6a2c, LEAF_D = 0x1f4a1e, LEAF_L = 0x4a8a3a, STONE = 0xd8d0c0, GRAVEL = 0xc8bca4;

/** Where a hedge mover stands while its layout is up (its keys hold that spot), and its layout. */
function hedgeSpot(m: MoverDef) {
  const k = m.keys?.find((q) => Math.abs(q.z) < 60) ?? { x: 0, z: 0 };
  return { x: k.x, z: k.z, w: m.len, d: m.wid, layout: m.variant ?? 0 };
}

/** One hedge: a dark core with leafy clumps over its top and sides (fewer on a phone). */
function hedge(k: Kit, b: { x: number; z: number; w: number; d: number }, h: number, seed: number, low: boolean) {
  const r = rng(seed);
  const along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    k.box(0, 0, 0, L - 0.12, h - 0.1, T - 0.12, LEAF_D, { mat: 'matte' });
    const step = low ? 0.7 : 0.42;
    for (let x = -L / 2 + 0.2; x <= L / 2 - 0.15; x += step) {
      // Top: two rows of clumps, clipped flat-ish.
      for (const s of [-1, 1]) {
        const c = shade([LEAF, LEAF_L, LEAF][Math.floor(r() * 3)], 0.85 + r() * 0.3);
        k.part(new THREE.IcosahedronGeometry(0.26 + r() * 0.06, 0), c, x + (r() - 0.5) * 0.1, h - 0.2 + r() * 0.06, s * T * 0.2, { ry: r() * 3, rx: r() * 3 });
      }
      if (low) continue;
      // Sides: clumps at two heights, so the walls read as leaves, not a block.
      for (const s of [-1, 1]) for (const yy of [0.45, 1.05]) {
        const c = shade([LEAF, LEAF_D, LEAF_L][Math.floor(r() * 3)], 0.8 + r() * 0.3);
        k.part(new THREE.IcosahedronGeometry(0.24 + r() * 0.06, 0), c, x + (r() - 0.5) * 0.15, yy + (r() - 0.5) * 0.2, s * (T / 2 - 0.12), { ry: r() * 3, rx: r() * 3 });
      }
    }
    // Ends.
    for (const s of [-1, 1]) for (const yy of [0.5, 1.1]) k.part(new THREE.IcosahedronGeometry(0.26, 0), shade(LEAF, 0.9 + r() * 0.2), s * (L / 2 - 0.14), yy, 0, { ry: r() * 3 });
  });
}

export const garden: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const s = W / 40; // the six-player map is scaled up
  const r = rng(4021);

  // ---------------------------------------------------------------- lawn
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0x5f9a3e, [{ color: 0x4f8a34, n: 2600, size: [1, 3], alpha: 0.5 }, { color: 0x7ab04e, n: 1800, size: [1, 2], alpha: 0.45 }], 31);
    // Mowing stripes, one per maze column.
    const cols = 10;
    for (let i = 0; i < cols; i++) if (i % 2) { g.fillStyle = 'rgba(255,255,220,0.07)'; g.fillRect((i / cols) * w, 0, w / cols, h); }
    // Daisies and clover.
    const rr = rng(77);
    for (let i = 0; i < 500; i++) { g.fillStyle = rr() < 0.7 ? 'rgba(255,255,255,0.75)' : 'rgba(255,220,80,0.8)'; g.beginPath(); g.arc(rr() * w, rr() * h, 1.2 + rr() * 1.3, 0, Math.PI * 2); g.fill(); }
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 0.95));
  // The gravel walk round the outside, and lawn beyond.
  group.add(floorMesh(W + 3, D + 3, canvasTex(256, 256, (g, w, h) => speckle(g, w, h, GRAVEL, [{ color: 0xa89c86, n: 900, size: [1, 3], alpha: 0.6 }, { color: 0xe8e0cc, n: 600, size: [1, 2], alpha: 0.6 }], 5), [8, 6]), 0xffffff, 1, -0.01));
  group.add(floorMesh(300, 300, canvasTex(128, 128, (g, w, h) => speckle(g, w, h, 0x4a7a32, [{ color: 0x3a6a28, n: 400, size: [1, 3], alpha: 0.5 }], 9), [80, 80]), 0xffffff, 1, -0.03));

  // ---------------------------------------------------------------- the garden's edges
  // Far sides: a tall clipped yew wall (outside the arena, so it never hides the field). Near sides: low box hedging.
  const yew = 0x24502a;
  const backZ = -hz - 1.9, leftX = -hx - 1.9;
  kit.box(0, 0, backZ, W + 6, 2.8, 1.2, yew, { mat: 'matte' });
  kit.box(leftX, 0, 0, 1.2, 2.8, D + 6, yew, { mat: 'matte' });
  for (let x = -hx - 2.5; x <= hx + 2.5; x += 0.55) kit.part(new THREE.IcosahedronGeometry(0.34, 0), shade(yew, 0.9 + r() * 0.3), x, 2.75 + r() * 0.1, backZ + (r() - 0.5) * 0.6, { ry: r() * 3 });
  for (let z = -hz - 2.5; z <= hz + 2.5; z += 0.55) kit.part(new THREE.IcosahedronGeometry(0.34, 0), shade(yew, 0.9 + r() * 0.3), leftX + (r() - 0.5) * 0.6, 2.75 + r() * 0.1, z, { ry: r() * 3 });
  kit.box(0, 0, hz + 1.9, W + 6, 0.55, 0.7, 0x3a7a34, { mat: 'matte' });
  kit.box(hx + 1.9, 0, 0, 0.7, 0.55, D + 6, 0x3a7a34, { mat: 'matte' });
  // Stone urns on plinths along the gravel, topiary balls at the corners.
  const urn = (x: number, z: number) => {
    kit.box(x, 0, z, 0.7, 0.6, 0.7, STONE, { mat: 'satin' });
    kit.cyl(x, 0.6, z, 0.18, 0.25, STONE, { seg: 12, r2: 0.12, mat: 'satin' });
    kit.cyl(x, 0.85, z, 0.28, 0.35, STONE, { seg: 14, r2: 0.36, mat: 'satin' });
    kit.sphere(x, 1.3, z, 0.32, LEAF_L, { seg: 8 });
    for (let i = 0; i < 5; i++) kit.sphere(x + Math.cos(i * 1.3) * 0.2, 1.35, z + Math.sin(i * 1.3) * 0.2, 0.06, [0xff5a8a, 0xffd03a, 0xffffff][i % 3], { seg: 6 });
  };
  for (const x of [-hx + 4, -hx / 3, hx / 3, hx - 4]) urn(x, -hz - 0.8);
  for (const z of [-hz / 2, hz / 2]) urn(-hx - 0.8, z);
  for (const [x, z] of [[-hx - 1.2, -hz - 1.2], [hx + 1.4, -hz - 1.2], [-hx - 1.2, hz + 1.4]] as const) {
    kit.cyl(x, 0, z, 0.12, 0.6, 0x5a4030, { seg: 8 });
    kit.sphere(x, 1.2, z, 0.75, LEAF, { seg: 10 });
    kit.sphere(x, 2.2, z, 0.5, LEAF_L, { seg: 10 });
  }
  // A white gazebo past the far left corner, and a fountain behind the back wall's middle.
  kit.at(-hx - 7, 0, -hz - 6, 0, () => {
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; kit.cyl(Math.cos(a) * 2.4, 0.3, Math.sin(a) * 2.4, 0.1, 2.6, 0xf4f0e8, { seg: 8, mat: 'satin' }); }
    kit.cyl(0, 0, 0, 2.8, 0.3, STONE, { seg: 16, mat: 'satin' });
    kit.cone(0, 2.9, 0, 3.2, 1.6, 0x5a6a7a, { seg: 8, mat: 'satin' });
  });
  kit.at(0, 0, -hz - 6.5, 0, () => {
    kit.cyl(0, 0, 0, 2.6, 0.55, STONE, { seg: 24, mat: 'satin' });
    kit.cyl(0, 0.5, 0, 2.35, 0.04, 0x4a8ab8, { seg: 24, mat: 'glossy' });
    kit.cyl(0, 0.5, 0, 0.3, 1.4, STONE, { seg: 12, mat: 'satin' });
    kit.cyl(0, 1.9, 0, 0.9, 0.2, STONE, { seg: 16, r2: 0.4, mat: 'satin' });
  });
  // Trees out past the far sides.
  const leafSway = windMat('matte', 0.015, 1.1);
  for (let i = 0; i < 9; i++) {
    const x = -hx - 4 + i * ((W + 8) / 8), z = -hz - 10 - r() * 4;
    kit.cyl(x, 0, z, 0.3, 3, 0x5a4030, { seg: 8 });
    kit.sphere(x, 4.4, z, 2.4 + r() * 0.6, shade(0x3a6a2c, 0.85 + r() * 0.3), { seg: 10, mat: leafSway });
  }

  // ---------------------------------------------------------------- the maze
  const H = MAZE.h;
  const hedges = (arena.movers ?? []).filter((m) => m.kind === 'hedge').map(hedgeSpot);
  type Layout = { obj: THREE.Group; mat: THREE.MeshStandardMaterial; prints: THREE.Group; soil: THREE.MeshBasicMaterial; glow: THREE.MeshBasicMaterial; lines: { x: number; z: number; w: number; d: number }[] };
  const layouts: Layout[] = [];
  for (let i = 0; i < 4; i++) {
    const obj = new THREE.Group();
    group.add(obj);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true });
    const k = new Kit(obj);
    const lines = hedges.filter((h) => h.layout === i);
    lines.forEach((b, j) => hedge(k, b, H, 500 + i * 97 + j, low));
    for (const m of k.flush()) m.material = mat;
    // The footprint it grows from: dug soil, and a green glow along it.
    const prints = new THREE.Group();
    group.add(prints);
    const soil = new THREE.MeshBasicMaterial({ color: 0x4a3420, transparent: true, opacity: 0, depthWrite: false });
    const glow = new THREE.MeshBasicMaterial({ color: 0x9aff6a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    for (const b of lines) {
      const sm = new THREE.Mesh(new THREE.PlaneGeometry(b.w, b.d), soil);
      sm.rotation.x = -Math.PI / 2; sm.position.set(b.x, 0.012, b.z); sm.renderOrder = 1;
      const gm = new THREE.Mesh(new THREE.PlaneGeometry(b.w + 0.5, b.d + 0.5), glow);
      gm.rotation.x = -Math.PI / 2; gm.position.set(b.x, 0.016, b.z); gm.renderOrder = 2;
      prints.add(sm, gm);
    }
    layouts.push({ obj, mat, prints, soil, glow, lines });
  }

  // Leaves thrown up as a maze sinks: a pool of little cards, reused.
  const leafCards: { m: THREE.Mesh; vx: number; vy: number; vz: number; spin: number; life: number }[] = [];
  const leafGeo = new THREE.PlaneGeometry(0.14, 0.09);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xb8a848, emissive: 0x3a3a10, side: THREE.DoubleSide, roughness: 1 });
  for (let i = 0; i < (low ? 60 : 160); i++) {
    const m = new THREE.Mesh(leafGeo, leafMat); m.visible = false; group.add(m);
    leafCards.push({ m, vx: 0, vy: 0, vz: 0, spin: 0, life: 0 });
  }
  let nextLeaf = 0;
  const burst = (lines: Layout['lines']) => {
    const rr = rng(Math.floor(performance.now()));
    for (let n = 0; n < leafCards.length; n++) {
      const b = lines[Math.floor(rr() * lines.length)];
      if (!b) return;
      const c = leafCards[nextLeaf++ % leafCards.length];
      c.m.position.set(b.x + (rr() - 0.5) * b.w, 0.6 + rr() * 1.0, b.z + (rr() - 0.5) * b.d);
      c.vx = (rr() - 0.5) * 2.4; c.vz = (rr() - 0.5) * 2.4; c.vy = 1.5 + rr() * 2.5; c.spin = (rr() - 0.5) * 8; c.life = 1.4 + rr() * 0.8;
      c.m.visible = true;
    }
  };

  // Soft sun pools and a little haze of pollen.
  group.add(lightPool(0, 0, 9 * s, 0xfff0c0, 0.12));
  const motes: THREE.Sprite[] = [];
  if (!low) for (let i = 0; i < 24; i++) { const m = glowSprite((r() - 0.5) * W, 1 + r() * 2, (r() - 0.5) * D, 0.12, 0xfff8d0, 0.5); group.add(m); motes.push(m); }

  let lastUp = -2;
  const clockOf = (f: { movers?: MoverDef[] }) => f.movers?.[0] ?? arena.movers?.[0];
  return {
    look: { bg: 0x9ac8e8, fog: [0xb8d8e8, 50, 110], hemi: [0xdaf0ff, 0x4a6a2a, 1.25], sun: [0xfff0d8, 2.5], sunPos: [-14, 30, 10], exposure: 1.05, fpsBg: 0x9ac8e8 },
    update: (f) => {
      tickWind(f.time);
      const m = clockOf(f);
      if (!m) return;
      const t = moverPhase(m, f.tick);
      const st = mazeAt(t);
      const up = st.up ? st.layout : -1;
      if (lastUp >= 0 && up !== lastUp) burst(layouts[lastUp].lines); // the maze just sank
      for (let i = 0; i < 4; i++) {
        const L = layouts[i];
        // Rising: the first 0.4 s after it comes up (it's solid at once, so it grows fast), a touch of overshoot.
        // Sinking: the 0.5 s after it goes, back into the lawn.
        let y = -H - 0.2, shake = 0, brown = 0;
        if (i === up) {
          const k = Math.min(1, st.since / 24);
          y = (-H - 0.2) * (1 - k) * (1 - k) + Math.sin(k * Math.PI) * 0.06;
          if (st.left < MAZE.warn) { const w = 1 - st.left / MAZE.warn; shake = 0.03 + 0.05 * w; brown = w; }
        } else if (!st.up && st.since < 30 && (i === (st.next + 3) % 4)) {
          const k = st.since / 30;
          y = (-H - 0.2) * k * k; brown = 1;
        }
        L.obj.visible = y > -H - 0.15;
        L.obj.position.set(shake ? Math.sin(f.time * 47 + i) * shake : 0, y, shake ? Math.cos(f.time * 53) * shake : 0);
        L.mat.color.setRGB(1 + brown * 0.9, 1 - brown * 0.1, 1 - brown * 0.75);
        // The next maze's footprint: through the gap, and the warning before it.
        let show = 0;
        if (!st.up && i === st.next) show = Math.min(1, st.since / 40);
        else if (st.up && i === st.next && st.left < MAZE.warn) show = 0.35 * (1 - st.left / MAZE.warn);
        const near = !st.up && i === st.next ? 1 - st.left / MAZE.gap : 0;
        L.prints.visible = show > 0.01;
        L.soil.opacity = 0.55 * show;
        L.glow.opacity = show * (0.12 + 0.28 * near) * (0.75 + 0.25 * Math.sin(f.time * (6 + near * 14)));
      }
      lastUp = up;
      for (const c of leafCards) {
        if (!c.m.visible) continue;
        c.life -= f.dt;
        if (c.life <= 0 || c.m.position.y < 0.02) { c.m.visible = false; continue; }
        c.vy -= 4 * f.dt; c.vx *= 0.98; c.vz *= 0.98;
        c.m.position.x += c.vx * f.dt; c.m.position.y = Math.max(0.02, c.m.position.y + c.vy * f.dt); c.m.position.z += c.vz * f.dt;
        c.m.rotation.x += c.spin * f.dt; c.m.rotation.y += c.spin * 0.7 * f.dt;
      }
      motes.forEach((p, i) => { p.position.y = 1.2 + Math.sin(f.time * 0.4 + i) * 0.6; p.position.x += Math.sin(f.time * 0.2 + i * 2) * 0.004; });
    },
  };
};
void css;
