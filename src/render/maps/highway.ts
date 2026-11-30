import * as THREE from 'three';
import type { Box, MoverDef } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, speckle } from './kit';
import { carBody, crate, wheelZ } from './props';
import type { ThemeFn } from './theme';

/**
 * Highway: a pile-up on an interstate at dusk. The middle lanes are stopped (wrecks, a box
 * truck, spilled cargo) while traffic still runs both outer lanes: cross them and a car shoves
 * you onto the shoulder. Police lights flash at both ends, sodium lamps hum overhead.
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

function boxTruck(k: Kit, b: Box) {
  // Cab toward +x (it jackknifed facing east), cargo box behind.
  const L = b.w, Wd = b.d;
  k.at(b.x, 0, b.z, 0, () => {
    k.box(-L * 0.12, 0.55, 0, L * 0.74, b.h - 0.55, Wd, 0xe8e6e0, { mat: 'satin' }); // cargo box
    k.box(-L * 0.12, b.h - 0.05, 0, L * 0.74 + 0.04, 0.06, Wd + 0.04, 0xb8b6b0, { mat: 'satin' });
    k.box(-L * 0.12, 1.1, -Wd / 2 - 0.01, L * 0.6, 0.9, 0.02, 0x2f6fb8, { mat: 'satin' }); // a stripe and logo panel
    k.box(-L * 0.12, 1.1, Wd / 2 + 0.01, L * 0.6, 0.9, 0.02, 0x2f6fb8, { mat: 'satin' });
    k.box(L * 0.36, 0.45, 0, L * 0.26, 1.55, Wd * 0.94, 0xd8d4cc, { mat: 'glossy' }); // cab
    k.box(L * 0.47, 1.25, 0, 0.06, 0.6, Wd * 0.8, 0x1c2633, { mat: 'glossy' }); // windshield
    k.box(L * 0.36, 2.0, 0, L * 0.24, 0.08, Wd * 0.9, 0xc8c4bc, { mat: 'satin' });
    k.box(L * 0.5, 0.35, 0, 0.12, 0.3, Wd * 0.96, 0x2a2b2e, { mat: 'metal' });
    for (const sz of [-1, 1]) {
      k.box(L * 0.5, 0.7, sz * Wd * 0.36, 0.05, 0.16, 0.36, 0xfff4d8, { mat: 'glow' });
      for (const x of [L * 0.36, -L * 0.3, -L * 0.42]) wheelZ(k, x, 0.48, sz * (Wd / 2 - 0.14), 0.48, 0.3);
    }
  });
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

/** Orange-and-white traffic barrels, in a tight group filling the box. */
function barrels(k: Kit, b: Box) {
  const n = 2;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = b.x + (i - 0.5) * b.w * 0.5, z = b.z + (j - 0.5) * b.d * 0.5;
    if (i === 1 && j === 1) { k.cyl(x, 0, z, 0.3, 0.2, 0x2a2a2a, { seg: 12 }); k.part(new THREE.CylinderGeometry(0.28, 0.3, 0.9, 12), 0xe86a1a, x + 0.3, 0.32, z, { rz: Math.PI / 2, mat: 'satin' }); continue; }
    k.cyl(x, 0, z, 0.34, 0.1, 0x2a2a2a, { seg: 12 });
    for (let s = 0; s < 4; s++) k.cyl(x, 0.1 + s * 0.22, z, 0.3 - s * 0.02, 0.22, s % 2 ? 0xf0f0f0 : 0xe86a1a, { seg: 12, mat: 'satin', r2: 0.29 - s * 0.02 });
  }
}

function cone(k: Kit, x: number, z: number) {
  k.box(x, 0, z, 0.36, 0.04, 0.36, 0x2a2a2a);
  k.cone(x, 0.04, z, 0.13, 0.55, 0xf06a1a, { seg: 10, mat: 'satin' });
  k.cyl(x, 0.24, z, 0.085, 0.1, 0xf4f4f4, { seg: 10, r2: 0.07 });
}

export const highway: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const r = rng(31);

  // The road: one 8 m tile of asphalt and markings, repeated far past both ends.
  const ROAD_W = D + 1.4; // to the guard rails
  const tile = canvasTex(256, 832, (g, w, h) => {
    speckle(g, w, h, 0x3a3c40, [{ color: 0x2c2e32, n: 2200, size: [0.6, 1.8], alpha: 0.7 }, { color: 0x55575c, n: 1400, size: [0.5, 1.4], alpha: 0.6 }], 13);
    const pz = (z: number) => ((z + ROAD_W / 2) / ROAD_W) * h;
    const dash = (z: number) => { g.fillStyle = css(0xe8e8e0, 0.9); g.fillRect(0, pz(z) - 3, w * 0.38, 6); };
    const solid = (z: number, c: number) => { g.fillStyle = css(c, 0.92); g.fillRect(0, pz(z) - 3.5, w, 7); };
    for (const s of [-1, 1]) { dash(s * 2.6); dash(s * 7.1); solid(s * 11.6, 0xe8e8e0); solid(s * 0.55, 0xe8b830); }
    // Tire marks and oil.
    const rr = rng(5);
    for (let i = 0; i < 10; i++) { g.fillStyle = 'rgba(15,15,18,0.25)'; g.beginPath(); g.ellipse(rr() * w, rr() * h, 10 + rr() * 30, 5 + rr() * 10, rr() * 3, 0, Math.PI * 2); g.fill(); }
  }, [26, 1]);
  const road = floorMesh(208, ROAD_W, tile, 0xffffff, 0.85);
  group.add(road);
  // Skid marks and glass by the wrecks (in the arena only).
  const skid = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    g.lineCap = 'round'; g.strokeStyle = 'rgba(10,10,12,0.55)'; g.lineWidth = 3;
    for (const s of [-1, 1]) for (const o of [-0.7, 0.7]) {
      g.beginPath(); g.moveTo(px(s * 16), pz(s * (4.8 + o))); g.bezierCurveTo(px(s * 11), pz(s * (4.8 + o)), px(s * 8), pz(s * (3.4 + o)), px(s * 4), pz(s * (4.4 + o))); g.stroke();
    }
    const rr = rng(6);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(200,225,240,${0.3 + rr() * 0.4})`; const s = rr() < 0.5 ? 1 : -1; g.fillRect(px(s * (5.4 + (rr() - 0.5) * 6)), pz(s * (4.4 + (rr() - 0.5) * 4)), 2, 2); }
  });
  const skidMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshBasicMaterial({ map: skid, transparent: true, depthWrite: false }));
  skidMesh.rotation.x = -Math.PI / 2; skidMesh.position.y = 0.01;
  group.add(skidMesh);
  // Grass verges past the guard rails.
  group.add(floorMesh(220, 220, canvasTex(128, 128, (g, w, h) => speckle(g, w, h, 0x4a5a34, [{ color: 0x3a4a2a, n: 500, size: [1, 4], alpha: 0.6 }, { color: 0x6a6a40, n: 300, size: [1, 3], alpha: 0.5 }], 3), [40, 40]), 0xffffff, 1, -0.04));

  // Guard rails along both shoulders (the arena's long edges), the whole length of the road.
  for (const s of [-1, 1]) {
    const z = s * (hz + 0.35);
    kit.box(0, 0.45, z, 200, 0.32, 0.08, 0xa8acb0, { mat: 'metal' });
    for (let x = -100; x <= 100; x += 2) kit.box(x, 0, z + s * 0.08, 0.12, 0.62, 0.12, 0x7a7e84, { mat: 'metal' });
  }
  ctx.boxes('barrier').forEach((b) => jersey(kit, b));
  ctx.boxes('wreck', 'wreck2').forEach((b, i) => kit.at(b.x, 0, b.z, (i % 2 ? 0.04 : -0.05) + (b.x > 0 ? Math.PI : 0), () => car(kit, b.w, b.d, 3 + i * 2, true)));
  // The box truck is tall enough to hide you: it goes see-through.
  ctx.boxes('boxtruck').forEach((b) => {
    const s = ctx.sub();
    s.kit.at(b.x, 0, b.z, b.x < 0 ? Math.PI : 0, () => boxTruck(s.kit, { ...b, x: 0, z: 0 }));
    s.kit.flush();
    ctx.occluder(s.obj, b, b.h);
  });
  ctx.boxes('drum').forEach((b) => barrels(kit, b));
  ctx.boxes('cratestack').forEach((b, i) => {
    crate(kit, b.x, b.z - b.d * 0.24, b.w, b.d * 0.48, 0.9, 0xa87a4a);
    crate(kit, b.x, b.z + b.d * 0.24, b.w, b.d * 0.48, 0.75, 0x9a6a3a);
    crate(kit, b.x + (i ? 0.7 : -0.7), b.z, 0.7, 0.7, 0.55, 0xb08050);
  });
  // Cones closing the stopped lanes at both ends of the scene, and a few loose ones.
  for (const s of [-1, 1]) {
    for (let z = -7; z <= 7; z += 1.4) if (Math.abs(z) > 0.9) cone(kit, s * (hx + 0.4), z);
    for (let i = 0; i < 4; i++) cone(kit, s * (4 + r() * 12), s * (r() < 0.5 ? 6.6 : 2.2) + (r() - 0.5));
  }

  // Police cars past both ends, lights flashing.
  const flashers: { red: THREE.Sprite; blue: THREE.Sprite; ph: number }[] = [];
  for (const s of [-1, 1]) for (const [dx, z] of [[3.2, -4.4], [5, 3.6]] as const) {
    const x = s * (hx + dx), zz = s * z;
    kit.at(x, 0, zz, s > 0 ? Math.PI * 0.85 : -Math.PI * 0.15, () => {
      carBody(kit, 4.6, 1.95, 0xf4f4f4);
      kit.box(-0.1, 1.38, 0, 1.1, 0.06, 1.7, 0x111111, { mat: 'glossy' });
      kit.box(0.4, 0.32, -0.99, 1.8, 0.3, 0.02, 0x1a2a6a);
      kit.box(0.4, 0.32, 0.99, 1.8, 0.3, 0.02, 0x1a2a6a);
      kit.box(-0.1, 1.44, -0.35, 0.3, 0.12, 0.5, 0xd02028, { mat: 'glow' });
      kit.box(-0.1, 1.44, 0.35, 0.3, 0.12, 0.5, 0x2050ff, { mat: 'glow' });
    });
    const red = glowSprite(x, 1.6, zz - 0.3, 3, 0xff2030, 0);
    const blue = glowSprite(x, 1.6, zz + 0.3, 3, 0x3060ff, 0);
    group.add(red, blue);
    flashers.push({ red, blue, ph: r() * 2 });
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
    const x = -60 + i * 4.8 + r() * 3, z = -hz - 26 - r() * 18;
    const t = winTex.clone(); t.needsUpdate = true; t.repeat.set(w / 4, h / 8);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ map: t, fog: true }));
    m.position.set(x, h / 2 - 1, z);
    group.add(m);
  }
  for (let i = 0; i < 18; i++) {
    const w = 4 + r() * 6, h = 8 + r() * 22, d = 4 + r() * 6;
    const x = -hx - 26 - r() * 16, z = -40 + i * 4.6 + r() * 3;
    const t = winTex.clone(); t.needsUpdate = true; t.repeat.set(d / 4, h / 8);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ map: t, fog: true }));
    m.position.set(x, h / 2 - 1, z);
    group.add(m);
  }

  // Hazard lights blinking on the wrecks.
  const hazards: THREE.Sprite[] = [];
  for (const b of ctx.boxes('wreck', 'wreck2', 'boxtruck')) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const s = glowSprite(b.x + sx * (b.w / 2 - 0.05), 0.75, b.z + sz * (b.d / 2 - 0.25), 0.9, 0xffa020, 0);
    group.add(s); hazards.push(s);
  }
  // Smoke curling off the first wreck's crumpled hood.
  const smokeTex = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(200,200,200,0.8)'); gr.addColorStop(1, 'rgba(200,200,200,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
  const smokes: { s: THREE.Sprite; t: number; ox: number; oz: number }[] = [];
  const wreck = ctx.boxes('wreck')[0];
  if (wreck && !low) for (let i = 0; i < 10; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: 0x8a8c90, transparent: true, depthWrite: false, opacity: 0 }));
    group.add(s); smokes.push({ s, t: i / 10, ox: wreck.x + 1.6 * (wreck.x > 0 ? -1 : 1), oz: wreck.z });
  }

  // The live traffic's models: headlights and a light pool out front.
  const mover = (m: MoverDef) => {
    const g = new THREE.Group();
    const k = new Kit(g);
    if (m.kind === 'truck') semi(k, m.len, m.wid, m.variant ?? 0);
    else car(k, m.len, m.wid, (m.variant ?? 0) * 3 + (m.path[0].x > 0 ? 1 : 0), false);
    k.flush();
    const pool = lightPool(m.len / 2 + 3.2, 0, 3.2, 0xfff0d0, 0.32);
    pool.scale.set(1.5, 0.75, 1);
    g.add(pool);
    return g;
  };

  return {
    look: { bg: 0x2a2440, fog: [0x3a2c48, 55, 125], hemi: [0xffc8a0, 0x343048, 1.3], sun: [0xffb070, 2.3], sunPos: [-30, 16, -6], exposure: 1.18 },
    mover,
    update: (f) => {
      const t = f.time;
      for (const p of flashers) {
        const a = Math.sin((t + p.ph) * 9) > 0;
        (p.red.material as THREE.SpriteMaterial).opacity = a ? 0.95 : 0.05;
        (p.blue.material as THREE.SpriteMaterial).opacity = a ? 0.05 : 0.95;
      }
      const on = Math.floor(t * 1.6) % 2 === 0;
      for (const h of hazards) (h.material as THREE.SpriteMaterial).opacity = on ? 0.85 : 0;
      for (const s of smokes) {
        s.t = (s.t + f.dt * 0.25) % 1;
        s.s.position.set(s.ox + s.t * 0.8, 1.2 + s.t * 3.2, s.oz + Math.sin(s.t * 6) * 0.3);
        s.s.scale.setScalar(0.5 + s.t * 2.2);
        (s.s.material as THREE.SpriteMaterial).opacity = Math.sin(s.t * Math.PI) * 0.45;
      }
    },
  };
};

