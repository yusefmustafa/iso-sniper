import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, speckle, tickWind, windMat } from './kit';
import { crate, drum, shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Slums: a hillside shanty town at golden hour. Painted shacks with tin roofs make tight
 * alleys and corners; laundry sways on lines overhead, string lights and a flickering bulb
 * come on, the hill behind is stacked with houses, a dog trots its rounds.
 */

const PAINT = [0xd8664a, 0x4aa0b8, 0xe8c04a, 0x8ac06a, 0xc87ab0, 0xe8e0d0, 0x6a8ad8, 0xe89a3a];

function tin(k: Kit, x: number, y: number, z: number, w: number, d: number, color: number, tilt: number, alongX: boolean) {
  // A corrugated sheet: a base plate and ridges, tilted to drain.
  k.at(x, y, z, alongX ? 0 : Math.PI / 2, () => {
    const L = alongX ? w : d, Wd = alongX ? d : w;
    k.box(0, 0, 0, L, 0.04, Wd, color, { mat: 'metal', rx: tilt });
    for (let t = -L / 2 + 0.1; t < L / 2; t += 0.2) k.box(t, 0.02, 0, 0.05, 0.04, Wd, shade(color, 1.1), { mat: 'metal', rx: tilt });
  });
}

function shack(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const paint = PAINT[Math.floor(r() * PAINT.length)];
  // Walls: painted block, a weathered band at the bottom, a second color on one face.
  k.box(b.x, 0, b.z, b.w, b.h, b.d, paint, { mat: 'rough' });
  k.box(b.x, 0, b.z, b.w + 0.02, 0.35, b.d + 0.02, shade(paint, 0.65), { mat: 'rough' });
  k.box(b.x - b.w * 0.25, b.h * 0.3, b.z + b.d / 2 + 0.005, b.w * 0.4, b.h * 0.5, 0.01, shade(PAINT[(Math.floor(r() * 8) + 3) % 8], 0.9), { mat: 'rough' }); // patch
  // A door and a lit window on the faces that see the most play.
  const sz = b.z < 0 ? 1 : -1, sx = b.x < 0 ? 1 : -1;
  k.box(b.x + b.w * 0.2, 0, b.z + sz * (b.d / 2 + 0.01), 0.8, 1.9, 0.03, shade(PAINT[Math.floor(r() * 8)], 0.6), { mat: 'satin' });
  k.box(b.x + sx * (b.w / 2 + 0.01), 1.3, b.z, 0.02, 0.6, 0.8, 0xffd890, { mat: 'glow' });
  k.box(b.x + sx * (b.w / 2 + 0.02), 1.25, b.z, 0.04, 0.08, 1.0, 0x3a2a1a);
  for (const o of [-0.25, 0, 0.25]) k.box(b.x + sx * (b.w / 2 + 0.03), 1.3, b.z + o * 0.8, 0.03, 0.62, 0.03, 0x2a2a2a); // bars
  // Roof: a slanted tin sheet overhanging a little, a rock or tyre holding it down.
  const alongX = b.w >= b.d;
  const roofC = [0x9a8a7a, 0x8a6a4a, 0xa87a5a, 0x7a8a8a][Math.floor(r() * 4)];
  tin(k, b.x, b.h + 0.12, b.z, b.w + 0.5, b.d + 0.5, roofC, 0.12 * (r() < 0.5 ? 1 : -1), alongX);
  k.part(new THREE.TorusGeometry(0.22, 0.09, 6, 12), 0x1a1a1a, b.x + (r() - 0.5) * b.w * 0.5, b.h + 0.3, b.z + (r() - 0.5) * b.d * 0.4, { rx: Math.PI / 2 });
  if (r() < 0.6) { // a water tank or a dish on top
    if (r() < 0.5) k.cyl(b.x - b.w * 0.25, b.h + 0.2, b.z - b.d * 0.2, 0.45, 0.8, 0x2a5aa8, { seg: 12, mat: 'satin' });
    else { k.part(new THREE.SphereGeometry(0.4, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.35), 0xe8e8e8, b.x + b.w * 0.3, b.h + 0.5, b.z, { rx: -1.1, mat: 'satin' }); }
  }
}

function crates(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const cs = [0x2a6ab8, 0xd8402a, 0xe8b030, 0x3a8a4a];
  const n = Math.round(b.h / 0.3);
  for (let i = 0; i < n; i++) for (const [ox, oz] of [[-0.25, -0.25], [0.25, 0.25], [0.25, -0.25], [-0.25, 0.25]]) {
    if (i === n - 1 && r() < 0.4) continue;
    const c = cs[Math.floor(r() * cs.length)];
    k.box(b.x + ox * b.w, i * 0.3, b.z + oz * b.d, b.w * 0.48, 0.28, b.d * 0.48, c, { mat: 'satin', ry: (r() - 0.5) * 0.2 });
    k.box(b.x + ox * b.w, i * 0.3 + 0.1, b.z + oz * b.d, b.w * 0.49, 0.08, b.d * 0.49, shade(c, 0.6), { mat: 'satin' });
  }
}

function tinWall(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const alongX = b.w >= b.d, len = Math.max(b.w, b.d);
  k.at(b.x, 0, b.z, alongX ? 0 : Math.PI / 2, () => {
    let x = -len / 2;
    while (x < len / 2 - 0.1) {
      const w = Math.min(len / 2 - x, 0.9 + r() * 0.4);
      const c = [0x8a6a4a, 0x7a8a8a, 0x9a5a3a, 0x6a7a6a][Math.floor(r() * 4)];
      k.box(x + w / 2, 0, (r() - 0.5) * 0.06, w + 0.05, b.h * (0.9 + r() * 0.1), 0.04, c, { mat: 'metal', rz: (r() - 0.5) * 0.04 });
      for (let t = 0.1; t < w; t += 0.15) k.box(x + t, 0, 0, 0.04, b.h * 0.9, 0.07, shade(c, 1.12), { mat: 'metal' });
      x += w - 0.05;
    }
    for (const s of [-1, 1]) k.box(s * (len / 2 - 0.05), 0, 0.08, 0.1, b.h + 0.1, 0.1, 0x5a4a3a, { mat: 'rough' });
  });
}

export const slums: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const r = rng(101);

  // Ground: packed dirt, a cracked concrete path, puddles, trash.
  const puddles: { x: number; z: number; rx: number; rz: number }[] = [];
  for (let i = 0; i < 9; i++) puddles.push({ x: (r() * 2 - 1) * hx * 0.9, z: (r() * 2 - 1) * hz * 0.9, rx: 0.6 + r() * 1.2, rz: 0.4 + r() * 0.7 });
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0x9a7a58, [
      { color: 0x8a6a4a, n: 2600, size: [1, 4], alpha: 0.5 },
      { color: 0xb08a64, n: 1600, size: [1, 3], alpha: 0.5 },
      { color: 0x6a5a48, n: 600, size: [1, 2.5], alpha: 0.6 },
    ], 61);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    // Concrete path through the middle, broken up.
    const rr = rng(4);
    for (let x = -hx; x < hx; x += 1.4) {
      if (rr() < 0.15) continue;
      g.fillStyle = css(shade(0xa8a49a, 0.85 + rr() * 0.2), 0.9);
      g.fillRect(px(x), pz(-1.2 + (rr() - 0.5) * 0.3), px(x + 1.3) - px(x), pz(1.2) - pz(-1.2));
    }
    // Puddles' damp halos.
    for (const p of puddles) { g.fillStyle = 'rgba(60,45,30,0.45)'; g.beginPath(); g.ellipse(px(p.x), pz(p.z), (p.rx * 1.3 / W) * w, (p.rz * 1.3 / D) * h, 0, 0, Math.PI * 2); g.fill(); }
    // Litter.
    for (let i = 0; i < 260; i++) { g.fillStyle = css(PAINT[i % PAINT.length], 0.8); g.fillRect(rr() * w, rr() * h, 2 + rr() * 4, 2 + rr() * 3); }
  });
  group.add(floorMesh(W, D, tex));
  group.add(floorMesh(240, 240, canvasTex(128, 128, (g, w, h) => speckle(g, w, h, 0x8a6a4c, [{ color: 0x7a5a3e, n: 500, size: [1, 4], alpha: 0.6 }], 3), [40, 40]), 0xffffff, 1, -0.03));
  for (const p of puddles) {
    if (arena.boxes.some((b) => Math.abs(b.x - p.x) < b.w / 2 + p.rx && Math.abs(b.z - p.z) < b.d / 2 + p.rz)) continue;
    const m = new THREE.Mesh(new THREE.CircleGeometry(1, 20), new THREE.MeshStandardMaterial({ color: 0x5a6a7a, roughness: 0.05, metalness: 0.4 }));
    m.scale.set(p.rx, p.rz, 1); m.rotation.x = -Math.PI / 2; m.position.set(p.x, 0.012, p.z);
    group.add(m);
  }

  // Cover.
  for (const [i, b] of ctx.boxes('shack', 'shack2', 'shack3').entries()) { const s = ctx.sub(); shack(s.kit, b, 700 + i); s.kit.flush(); ctx.occluder(s.obj, b, b.h + 0.6); }
  ctx.boxes('barrel').forEach((b, i) => drum(kit, b.x, b.z, b.w / 2, b.h, [0x2f6fa8, 0x8a3a2a, 0x3a7a4a][i % 3], true));
  ctx.boxes('crates').forEach((b, i) => crates(kit, b, 800 + i));
  ctx.boxes('tinwall').forEach((b, i) => tinWall(kit, b, 820 + i));

  // The edge of the play area: a low cinder-block wall on the far sides, rubble on the near.
  for (const [x, z, w, d] of [[0, -hz - 0.25, W + 1, 0.5], [-hx - 0.25, 0, 0.5, D]] as const) {
    kit.box(x, 0, z, w, 1.1, d, 0xa8a098, { mat: 'rough' });
    for (let t = -Math.max(w, d) / 2; t < Math.max(w, d) / 2; t += 0.4) kit.box(x + (w > d ? t : 0), 0.38, z + (w > d ? 0 : t), w > d ? 0.02 : d + 0.01, 0.02, w > d ? d + 0.01 : 0.02, 0x8a8278);
  }
  for (let i = 0; i < 40; i++) {
    const t = r() * 2 - 1, side = i % 2;
    const x = side ? hx + 0.3 + r() * 0.6 : t * hx, z = side ? t * hz : hz + 0.3 + r() * 0.6;
    kit.box(x, 0, z, 0.3 + r() * 0.4, 0.15 + r() * 0.25, 0.25 + r() * 0.3, shade(0xa8a098, 0.7 + r() * 0.4), { mat: 'rough', ry: r() * 3 });
  }

  // The hill behind: houses stacked up the slope, windows lighting up.
  const winSprites: THREE.Sprite[] = [];
  for (let i = 0; i < (low ? 90 : 160); i++) {
    const u = r();
    const farX = r() < 0.5;
    const dist = 2 + r() * 34;
    const x = farX ? -hx - dist : -hx - 10 + u * (W + 26), z = farX ? -hz - 10 + u * (D + 16) : -hz - dist;
    if (farX && z > hz) continue;
    const y = dist * 0.42; // the hill climbs away from the play area
    const w = 2.4 + r() * 2.6, d = 2.4 + r() * 2.6, h = 2.4 + r() * 2.2;
    const c = PAINT[Math.floor(r() * PAINT.length)];
    kit.box(x, y - 3, z, w, h + 3, d, shade(c, 0.75 + r() * 0.2), { mat: 'rough', shadow: false });
    kit.box(x, y + h, z, w + 0.3, 0.12, d + 0.3, [0x8a6a4a, 0x9a8a7a, 0x7a8a8a][i % 3], { mat: 'metal', shadow: false, rx: 0.06 });
    if (r() < 0.55) { const s = glowSprite(x + (farX ? w / 2 + 0.1 : 0), y + h * 0.55, z + (farX ? 0 : d / 2 + 0.1), 0.8, 0xffc070, 0.75); group.add(s); winSprites.push(s); }
  }

  // Power poles with sagging wires, laundry lines across the alleys, string lights.
  const poles = [[-11.6, -0.4], [11.6, 0.4], [-6.4, 7.4], [6.4, -7.4], [-17.8, -11], [17.8, 11], [-1.6, -6.6], [1.6, 6.6]] as const;
  for (const [x, z] of poles) {
    if (arena.boxes.some((b) => Math.abs(b.x - x) < b.w / 2 + 0.2 && Math.abs(b.z - z) < b.d / 2 + 0.2)) continue;
    kit.cyl(x, 0, z, 0.09, 5.6, 0x5a4a3a, { seg: 6, mat: 'rough' });
    kit.box(x, 5.2, z, 1.0, 0.08, 0.08, 0x5a4a3a);
  }
  const sag = (x0: number, z0: number, x1: number, z1: number, y: number, dip: number, color: number, thick = 0.02) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector3(x0 + (x1 - x0) * t, y - Math.sin(t * Math.PI) * dip, z0 + (z1 - z0) * t)); }
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, thick, 4), new THREE.MeshBasicMaterial({ color }));
    group.add(m);
    return pts;
  };
  for (let i = 0; i < poles.length; i++) for (let j = i + 1; j < poles.length; j++) {
    const [a, b] = [poles[i], poles[j]];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 13) continue;
    sag(a[0], a[1], b[0], b[1], 5.2, 0.8 + r() * 0.5, 0x1a1a1a);
  }
  // Laundry: lines strung shack to shack, clothes that swing in the breeze.
  const cloth = windMat('matte', 0.05, 2.6);
  const shacks = ctx.boxes('shack', 'shack2', 'shack3');
  const lines: [number, number, number, number][] = [];
  for (let i = 0; i < shacks.length; i++) for (let j = i + 1; j < shacks.length; j++) {
    const a = shacks[i], b = shacks[j];
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d > 7.2 || d < 3) continue;
    lines.push([a.x, a.z, b.x, b.z]);
  }
  const laundry = ctx.sub();
  for (const [x0, z0, x1, z1] of lines.slice(0, low ? 4 : 8)) {
    const pts = sag(x0, z0, x1, z1, 3.0, 0.35, 0xe8e0d0, 0.012);
    for (let i = 2; i < pts.length - 2; i += 2) {
      const p = pts[i];
      const c = PAINT[Math.floor(r() * PAINT.length)];
      const ang = Math.atan2(-(z1 - z0), x1 - x0);
      laundry.kit.at(p.x, p.y - 0.36, p.z, ang, () => laundry.kit.box(0, 0, 0, 0.5 + r() * 0.2, 0.36 + r() * 0.2, 0.02, c, { mat: cloth, shadow: false }));
    }
  }
  laundry.kit.flush();
  const bulbs: THREE.Sprite[] = [];
  for (const [x0, z0, x1, z1] of [[-hx + 1, -hz + 0.6, -2, -hz + 0.6], [2, hz - 0.6, hx - 1, hz - 0.6]] as const) {
    const pts = sag(x0, z0, x1, z1, 3.2, 0.5, 0x1a1a1a, 0.01);
    for (let i = 1; i < pts.length - 1; i++) { const s = glowSprite(pts[i].x, pts[i].y - 0.1, pts[i].z, 0.45, [0xffd070, 0xff7a5a, 0x7ad0ff][i % 3], 0.9); group.add(s); bulbs.push(s); }
  }
  // One bare bulb over a doorway that flickers.
  const flicker = glowSprite(-3.2, 2.6, -2.1, 1.4, 0xfff0c0, 1);
  group.add(flicker);
  const flickerPool = lightPool(-3.2, -1.2, 2.2, 0xffd890, 0.3);
  group.add(flickerPool);
  // Little props: tyres, a plastic chair, a grill with smoke.
  for (const [x, z] of [[-17, 4.6], [17, -4.6], [-5, -12.2], [5, 12.2]] as const) { kit.part(new THREE.TorusGeometry(0.3, 0.12, 6, 14), 0x1a1a1a, x, 0.12, z, { rx: Math.PI / 2 }); kit.part(new THREE.TorusGeometry(0.3, 0.12, 6, 14), 0x1a1a1a, x + 0.1, 0.36, z + 0.05, { rx: Math.PI / 2 }); }
  crate(kit, -19.6, 6.4, 0.7, 0.6, 0.5, 0x8a6440);
  crate(kit, 19.6, -6.4, 0.7, 0.6, 0.5, 0x8a6440);

  // A stray dog doing the rounds (visual only: it trots a loop through the open middle).
  const dog = new THREE.Group();
  {
    const k = new Kit(dog);
    k.box(0, 0.3, 0, 0.6, 0.24, 0.22, 0xb88a5a);
    k.box(0.36, 0.45, 0, 0.2, 0.18, 0.16, 0xb88a5a);
    k.box(0.48, 0.42, 0, 0.1, 0.08, 0.1, 0x8a6a4a);
    for (const sx of [-0.22, 0.22]) for (const sz of [-0.08, 0.08]) k.box(sx, 0, sz, 0.06, 0.3, 0.06, 0xa87a4a);
    k.box(-0.36, 0.45, 0, 0.18, 0.05, 0.05, 0xb88a5a, { rz: 0.6 });
    k.flush();
    group.add(dog);
  }
  const dogPath = [[-16, -2.4], [-6, -2.6], [0.4, -0.2], [6, 2.6], [16, 2.4], [6, 2.6], [0.4, 0.2], [-6, -2.6]];
  let dogT = 0;

  return {
    look: { bg: 0xe8b88a, fog: [0xe0b08a, 55, 120], hemi: [0xffe0c0, 0x6a4a34, 1.2], sun: [0xffc890, 2.7], sunPos: [-22, 18, 4], exposure: 1.05 },
    update: (f) => {
      tickWind(f.time);
      const on = Math.sin(f.time * 23) + Math.sin(f.time * 7.3) > -0.4 || Math.sin(f.time * 0.9) < 0.6;
      (flicker.material as THREE.SpriteMaterial).opacity = on ? 1 : 0.15;
      (flickerPool.material as THREE.MeshBasicMaterial).opacity = on ? 0.3 : 0.05;
      bulbs.forEach((b, i) => { (b.material as THREE.SpriteMaterial).opacity = 0.65 + 0.3 * Math.sin(f.time * 2 + i); });
      // The dog walks its loop, pausing to sniff now and then.
      const sniff = Math.sin(f.time * 0.4) > 0.85;
      if (!sniff) dogT += f.dt * 1.4;
      let left = dogT % 1e9, i = 0;
      const segLen = (k: number) => { const a = dogPath[k % dogPath.length], b = dogPath[(k + 1) % dogPath.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
      let total = 0; for (let k = 0; k < dogPath.length; k++) total += segLen(k);
      left %= total;
      while (left > segLen(i)) { left -= segLen(i); i++; }
      const a = dogPath[i % dogPath.length], b = dogPath[(i + 1) % dogPath.length], l = segLen(i);
      dog.position.set(a[0] + (b[0] - a[0]) * (left / l), sniff ? 0 : Math.abs(Math.sin(f.time * 12)) * 0.03, a[1] + (b[1] - a[1]) * (left / l));
      dog.rotation.y = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
      // Hide the dog from anyone standing right on its path (it would read as a target).
      dog.visible = !f.players.some((p) => p.alive && Math.hypot(p.x - dog.position.x, p.z - dog.position.z) < 0.9);
        },
  };
};
