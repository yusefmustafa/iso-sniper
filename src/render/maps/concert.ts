import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { beamCone, canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, speckle } from './kit';
import { shade } from './props';
import type { ThemeFn } from './theme';
import { rigRenderer } from './rig';

/**
 * Concert: the pit of an open-air festival at night. The stage glows up the back with a
 * giant screen and a band; the crowd jumps on all sides; moving heads sweep colored beams
 * and pools of light across the field. Fight around the sound desk, speaker stacks and barriers.
 */

const NEON = [0xff3a8a, 0x3ac8ff, 0xa86aff, 0xffc03a, 0x3affa0];

function speaker(k: Kit, b: Box) {
  const n = 2;
  for (let i = 0; i < n; i++) {
    const h = b.h / n, y = i * h;
    k.box(b.x, y, b.z, b.w, h - 0.03, b.d, 0x1a1a1e, { mat: 'satin' });
    // Cones on all four sides (the camera sees two of them).
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const fx = b.x + nx * (b.w / 2 + 0.005), fz = b.z + nz * (b.d / 2 + 0.005);
      for (const o of [-0.25, 0.25]) {
        const ox = nz ? o * b.w : 0, oz = nx ? o * b.d : 0;
        k.part(new THREE.CircleGeometry(0.24, 18), 0x3a3a40, fx + ox, y + h * 0.55, fz + oz, { ry: nx ? nx * Math.PI / 2 : nz < 0 ? Math.PI : 0, mat: 'satin' });
        k.part(new THREE.CircleGeometry(0.08, 12), 0x5a5a64, fx + ox + nx * 0.01, y + h * 0.55, fz + oz + nz * 0.01, { ry: nx ? nx * Math.PI / 2 : nz < 0 ? Math.PI : 0, mat: 'metal' });
      }
    }
    k.box(b.x, y + h - 0.06, b.z, b.w + 0.02, 0.04, b.d + 0.02, 0x8a8a94, { mat: 'metal' });
  }
  // A neon strip round the top, so the stack reads in the dark.
  for (const s of [-1, 1]) {
    k.box(b.x, b.h - 0.04, b.z + s * (b.d / 2 + 0.01), b.w + 0.04, 0.05, 0.03, 0x3ac8ff, { mat: 'glow' });
    k.box(b.x + s * (b.w / 2 + 0.01), b.h - 0.04, b.z, 0.03, 0.05, b.d + 0.04, 0x3ac8ff, { mat: 'glow' });
  }
}

function barricade(k: Kit, b: Box) {
  const alongX = b.w >= b.d, len = Math.max(b.w, b.d);
  k.at(b.x, 0, b.z, alongX ? 0 : Math.PI / 2, () => {
    const n = Math.max(1, Math.round(len / 2.4));
    for (let i = 0; i < n; i++) {
      const cx = -len / 2 + (i + 0.5) * (len / n), w = len / n - 0.06;
      for (const s of [-1, 1]) k.box(cx + s * (w / 2 - 0.03), 0, 0, 0.06, b.h, 0.06, 0xb8bcc4, { mat: 'metal' });
      k.box(cx, b.h - 0.06, 0, w, 0.06, 0.06, 0xb8bcc4, { mat: 'metal' });
      k.box(cx, 0.15, 0, w, 0.06, 0.06, 0xb8bcc4, { mat: 'metal' });
      for (let x = -w / 2 + 0.12; x < w / 2; x += 0.13) k.box(cx + x, 0.15, 0, 0.025, b.h - 0.2, 0.025, 0x9a9ea6, { mat: 'metal' });
      for (const s of [-1, 1]) k.box(cx + s * (w / 2 - 0.1), 0, 0, 0.1, 0.05, 0.9, 0x6a6e76, { mat: 'metal' }); // feet
      // A solid sponsor scrim on both faces: it stops bullets, so it should look like a wall, not a rail.
      for (const s of [-1, 1]) {
        k.box(cx, 0.2, s * 0.05, w - 0.06, b.h - 0.3, 0.015, 0x1c1c22, { mat: 'satin' });
        k.box(cx, b.h * 0.42, s * 0.06, w * 0.7, 0.32, 0.01, NEON[i % NEON.length], { mat: 'satin' });
      }
    }
  });
}

function truss(k: Kit, b: Box, h: number) {
  const s = b.w / 2 - 0.05;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.box(b.x + sx * s, 0, b.z + sz * s, 0.06, h, 0.06, 0xc8ccd4, { mat: 'metal' });
  for (let y = 0.4; y < h; y += 0.6) {
    k.box(b.x, y, b.z - s, b.w, 0.03, 0.03, 0xa8acb4, { mat: 'metal', rz: 0.6 });
    k.box(b.x, y, b.z + s, b.w, 0.03, 0.03, 0xa8acb4, { mat: 'metal', rz: -0.6 });
    k.box(b.x - s, y, b.z, 0.03, 0.03, b.w, 0xa8acb4, { mat: 'metal', rx: 0.6 });
    k.box(b.x + s, y, b.z, 0.03, 0.03, b.w, 0xa8acb4, { mat: 'metal', rx: -0.6 });
  }
  k.box(b.x, 0, b.z, b.w + 0.5, 0.06, b.w + 0.5, 0x3a3a40, { mat: 'metal' });
}

function foh(k: Kit, b: Box) {
  // The sound desk riser: a black-skirted platform, consoles with glowing screens.
  const y0 = b.h - 0.5;
  k.box(b.x, 0, b.z, b.w, y0, b.d, 0x18181c, { mat: 'rough' });
  k.box(b.x, y0, b.z, b.w - 0.2, 0.08, b.d - 0.2, 0x2a2a30, { mat: 'satin' });
  for (const s of [-1, 1]) {
    k.box(b.x + s * 0.8, y0 + 0.08, b.z, 1.2, 0.3, 0.8, 0x2a2a30, { mat: 'satin' });
    k.box(b.x + s * 0.8, y0 + 0.35, b.z + 0.1, 1.0, 0.02, 0.5, 0x3ac8ff, { mat: 'glow' });
    k.box(b.x + s * 0.8, y0 + 0.38, b.z - 0.25, 0.5, 0.35, 0.03, 0xa86aff, { mat: 'glow' });
  }
}

function tent(k: Kit, b: Box, h: number, color: number) {
  // A pop-up canopy over the box.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(b.x + sx * (b.w / 2 + 0.2), 0, b.z + sz * (b.d / 2 + 0.2), 0.07, h - 0.3, 0.07, 0xb8bcc4, { mat: 'metal' });
  const g = new THREE.ConeGeometry(Math.hypot(b.w + 0.6, b.d + 0.6) / 2, 0.7, 4, 1);
  g.rotateY(Math.PI / 4);
  g.scale((b.w + 0.6) / Math.hypot(b.w + 0.6, b.d + 0.6) * Math.SQRT2, 1, (b.d + 0.6) / Math.hypot(b.w + 0.6, b.d + 0.6) * Math.SQRT2);
  k.part(g, color, b.x, h - 0.3 + 0.35, b.z, { mat: 'satin' });
  for (const [sx, sz] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
    k.box(b.x + sx * (b.w / 2 + 0.25), h - 0.62, b.z + sz * (b.d / 2 + 0.25), sx ? 0.02 : b.w + 0.6, 0.3, sz ? 0.02 : b.d + 0.6, shade(color, 0.8), { mat: 'satin' });
  }
}

function roadCase(k: Kit, b0: Box, seed: number) {
  // Two cases stacked: the lower one full size, a smaller one on top.
  const lo = b0.h * 0.56;
  roadCase1(k, { ...b0, h: lo }, seed);
  k.at(0, lo, 0, 0, () => roadCase1(k, { ...b0, w: b0.w * 0.8, d: b0.d * 0.85, h: b0.h - lo, x: b0.x + b0.w * 0.06 }, seed + 1));
}

function roadCase1(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  k.box(b.x, 0, b.z, b.w, b.h, b.d, 0x1c1c20, { mat: 'satin' });
  for (const yy of [0, b.h - 0.05]) k.box(b.x, yy, b.z, b.w + 0.02, 0.05, b.d + 0.02, 0xa8acb4, { mat: 'metal' });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(b.x + sx * (b.w / 2 - 0.03), 0, b.z + sz * (b.d / 2 - 0.03), 0.07, b.h, 0.07, 0xa8acb4, { mat: 'metal' });
  k.box(b.x + (r() - 0.5) * b.w * 0.4, b.h * 0.5, b.z + b.d / 2 + 0.005, 0.3, 0.12, 0.01, 0xf0f0f0); // a stencil label
  k.box(b.x, b.h, b.z, b.w - 0.1, 0.02, b.d - 0.1, 0x4a4a56, { mat: 'satin' });
  for (const s of [-1, 1]) k.box(b.x + s * (b.w / 2 + 0.01), b.h * 0.25, b.z, 0.02, 0.04, b.d * 0.6, 0xff3a8a, { mat: 'glow' });
}

/** A low-poly person for the crowd: one merged mesh, instanced. */
function personGeo(): THREE.BufferGeometry {
  const g = new THREE.Group();
  const k = new Kit(g);
  k.cyl(0, 0, 0, 0.17, 1.3, 0xffffff, { seg: 6, r2: 0.2 });
  k.sphere(0, 1.45, 0, 0.13, 0xffffff, { seg: 6 });
  k.box(0.2, 1.1, 0, 0.08, 0.55, 0.08, 0xffffff, { rz: -0.4 });
  k.box(-0.2, 1.1, 0, 0.08, 0.55, 0.08, 0xffffff, { rz: 0.4 });
  const [m] = k.flush();
  return m.geometry;
}

export const concert: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const r = rng(61);

  // The field: clean, mown grass in broad stripes (yusef: the floor was too messy), a light sprinkle of confetti.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0x46523a, [{ color: 0x404c36, n: 1400, size: [1, 3], alpha: 0.35 }], 31);
    for (let i = 0; i < 12; i++) { g.fillStyle = css(i % 2 ? 0x4c5a40 : 0x42503a, 0.55); g.fillRect((i / 12) * w, 0, w / 12, h); }
    const rr = rng(7);
    for (let i = 0; i < 140; i++) { g.fillStyle = css(NEON[i % NEON.length], 0.6); g.fillRect(rr() * w, rr() * h, 2, 2); }
    // Rubber mats along the walkways.
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    g.fillStyle = css(0x1a1a1c, 0.85);
    g.fillRect(px(-hx), pz(-0.6), w, pz(0.6) - pz(-0.6));
    g.strokeStyle = css(0x2a2a2e); g.lineWidth = 1;
    for (let x = -hx; x < hx; x += 1.2) { g.beginPath(); g.moveTo(px(x), pz(-0.6)); g.lineTo(px(x), pz(0.6)); g.stroke(); }
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 1));
  group.add(floorMesh(240, 240, canvasTex(64, 64, (g, w, h) => speckle(g, w, h, 0x1e261a, [{ color: 0x161c12, n: 200, size: [1, 3], alpha: 0.6 }], 2), [40, 40]), 0xffffff, 1, -0.03));

  // Front-of-house barricade around the arena edges: the crowd stands behind it.
  const edge = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    barricade(kit, { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x0 === x1 ? 0.1 : len, d: x0 === x1 ? len : 0.1, h: 1.15 });
  };
  edge(-hx, hz + 0.5, hx, hz + 0.5);
  edge(-hx - 0.5, -hz, -hx - 0.5, hz);
  edge(hx + 0.5, -hz, hx + 0.5, hz);
  edge(-hx, -hz - 0.5, hx, -hz - 0.5);

  // The stage up the back.
  const SZ = -hz - 5.6, SW = 30;
  kit.box(0, 0, SZ, SW, 1.7, 9, 0x141418, { mat: 'satin' });
  kit.box(0, 1.7, SZ, SW, 0.05, 9, 0x26262c, { mat: 'glossy' });
  for (const s of [-1, 1]) {
    kit.box(s * (SW / 2 + 0.3), 0, SZ, 0.7, 12, 0.7, 0x8a8e96, { mat: 'metal' });
    kit.box(s * (SW / 2 + 3), 0, SZ + 2, 3, 6, 3, 0x141418, { mat: 'satin' }); // side PA wings
  }
  // The roof truss: a frame only, so the screen shows under it.
  for (const z of [SZ - 4.4, SZ + 4.4]) kit.box(0, 11.6, z, SW + 1.4, 0.6, 0.6, 0x8a8e96, { mat: 'metal' });
  for (const x of [-SW / 2, 0, SW / 2]) kit.box(x, 11.6, SZ, 0.6, 0.6, 9.4, 0x8a8e96, { mat: 'metal' });
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) kit.box(s * (SW / 2 - 1.5), 10.6 - i * 0.62, SZ + 3.4, 1.4, 0.55, 0.9, 0x1c1c20, { mat: 'satin', rx: 0.08 * i }); // line arrays
  // The giant screen: a shader that plays a pulsing pattern.
  const screenMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      void main(){
        vec2 p = (vUv - 0.5) * vec2(3.0, 1.0);
        float rings = sin(length(p) * 18.0 - uTime * 5.0);
        float bars = step(0.5, fract(vUv.x * 24.0)) * step(vUv.y, 0.35 + 0.3 * abs(sin(uTime * 3.0 + floor(vUv.x * 24.0) * 0.7)));
        vec3 a = vec3(1.0, 0.23, 0.54), b = vec3(0.23, 0.78, 1.0);
        vec3 c = mix(a, b, 0.5 + 0.5 * sin(uTime * 0.7 + p.x));
        vec3 col = c * (0.35 + 0.35 * rings) + vec3(1.0) * bars * 0.55;
        vec2 px = fract(vUv * vec2(180.0, 60.0));
        col *= 0.75 + 0.25 * step(0.2, px.x) * step(0.2, px.y);
        gl_FragColor = vec4(col, 1.0);
      }`,
    toneMapped: false,
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(22, 8.5), screenMat);
  screen.position.set(0, 1.7 + 4.8, SZ - 4.2);
  group.add(screen);
  // The band: four silhouettes that bounce with the beat.
  const band: THREE.Group[] = [];
  const pg = personGeo();
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ color: 0x18181c, roughness: 0.8 }));
    const g = new THREE.Group(); g.add(m);
    g.position.set(-6 + i * 4, 1.75, SZ + 0.6 - (i === 1 ? 1.6 : 0));
    g.scale.setScalar(1.25);
    group.add(g); band.push(g);
    if (i === 3) kit.box(g.position.x, 1.75, g.position.z - 1, 1.6, 0.9, 1.2, 0x2a2a30, { mat: 'satin' }); // drum riser
  }

  // Cover.
  for (const b of ctx.boxes('speaker')) { const s = ctx.sub(); speaker(s.kit, b); s.kit.flush(); ctx.occluder(s.obj, b, b.h); }
  ctx.boxes('barricade', 'barricadev').forEach((b) => barricade(kit, b));
  const trussTops: { x: number; z: number; h: number }[] = [];
  for (const b of ctx.boxes('truss')) { const s = ctx.sub(); truss(s.kit, b, b.h); s.kit.flush(); ctx.occluder(s.obj, b, b.h); trussTops.push({ x: b.x, z: b.z, h: b.h }); }
  for (const b of ctx.boxes('foh')) {
    foh(kit, b);
    const s = ctx.sub(); tent(s.kit, b, 3.2, 0xe8e4f0); s.kit.flush(); ctx.occluder(s.obj, b, 3.2);
  }
  ctx.boxes('merch').forEach((b, i) => {
    kit.box(b.x, 0, b.z, b.w, 0.9, b.d, 0x2a2a30, { mat: 'satin' });
    for (let j = 0; j < 4; j++) kit.box(b.x - b.w * 0.36 + j * b.w * 0.24, 0.9, b.z, 0.5, 0.04, 0.55, NEON[(i + j) % NEON.length], { mat: 'satin' });
    kit.box(b.x, 0.9, b.z - b.d * 0.42, b.w * 0.9, 1.1, 0.04, 0x18181c, { mat: 'satin' });
    const s = ctx.sub(); tent(s.kit, b, 2.6, i ? 0x6a4ac8 : 0xc83a6a); s.kit.flush(); ctx.occluder(s.obj, b, 2.6);
  });
  ctx.boxes('case').forEach((b, i) => roadCase(kit, b, 70 + i));

  // The crowd: rows of people behind the barriers, jumping out of step.
  const spots: { x: number; z: number; ph: number }[] = [];
  const add = (x: number, z: number) => spots.push({ x: x + (r() - 0.5) * 0.4, z: z + (r() - 0.5) * 0.4, ph: r() * 6 });
  const step = low ? 1.1 : 0.8;
  for (let x = -hx - 6; x <= hx + 6; x += step) for (let row = 0; row < (low ? 4 : 6); row++) add(x, hz + 1.8 + row * step); // near side
  for (const s of [-1, 1]) for (let z = -hz - 2; z <= hz + 2; z += step) for (let row = 0; row < (low ? 4 : 7); row++) add(s * (hx + 1.8 + row * step), z);
  for (let x = -hx + 1; x <= hx - 1; x += step) for (let row = 0; row < 2; row++) if (Math.abs(x) > SW / 2 - 0.5) add(x, -hz - 1.6 - row * step);
  const crowd = new THREE.InstancedMesh(pg, new THREE.MeshLambertMaterial({ color: 0xffffff }), spots.length);
  const shirts = [0x3a3a48, 0x8a2a2a, 0xc8c8c8, 0x2a5a9a, 0x6a6a6a, 0xa88a4a, 0x2a6a4a, 0xe8e8e8, 0x1a1a22, 0xd86a2a];
  spots.forEach((_, i) => crowd.setColorAt(i, new THREE.Color(shirts[i % shirts.length]).multiplyScalar(0.45 + r() * 0.3)));
  group.add(crowd);
  // Phones and lighters held up in the crowd.
  const sparkles = spots.filter(() => r() < 0.08).map((p) => { const s = glowSprite(p.x, 1.9, p.z, 0.35, 0xfff8e0, 0.9); group.add(s); return { s, p }; });

  // Moving heads on the stage roof and the truss towers: beams that sweep and pools on the floor.
  const heads: { beam: THREE.Mesh; pool: THREE.Mesh; x: number; y: number; z: number; ph: number; c: number }[] = [];
  const lamp = (x: number, y: number, z: number, i: number) => {
    const c = NEON[i % NEON.length];
    const beam = beamCone(y + 2, 1.6, c, 0.22);
    beam.position.set(x, y, z);
    group.add(beam);
    const pool = lightPool(x, z, 2.4, c, 0.55, 0.03);
    group.add(pool);
    kit.box(x, y - 0.1, z, 0.4, 0.35, 0.4, 0x1a1a1e, { mat: 'satin', shadow: false });
    heads.push({ beam, pool, x, y, z, ph: i * 1.3, c });
  };
  for (let i = 0; i < 6; i++) lamp(-SW / 2 + 2.5 + i * 5, 11.3, SZ + 4.4, i);
  trussTops.forEach((t, i) => lamp(t.x, t.h + 0.2, t.z, i + 2));
  // Lasers fanning out from the stage.
  const lasers: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const g = new THREE.CylinderGeometry(0.03, 0.03, 60, 4, 1, true);
    g.translate(0, 30, 0);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: i % 2 ? 0x3affa0 : 0x3ac8ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.set(-4 + i * 1.15, 9, SZ + 3);
    group.add(m); lasers.push(m);
  }
  // A soft white wash over the field so the fight reads between the sweeping colors.
  const washes = ([[-11, -5], [11, 5], [-11, 6], [11, -6], [0, 0]] as const).map(([x, z]) => { const p = lightPool(x, z, 9, 0xfff0e0, 0.1, 0.025); group.add(p); return p; });
  // The lighting rig over the field, which comes down mid-round (sim/maps.ts RIG).
  const rig = rigRenderer(group, low);
  // Soft glow at the foot of the screen and a haze over the stage.
  group.add(lightPool(0, SZ + 2, 14, 0xff3a8a, 0.18, 1.76));

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  return {
    mover: (m, i) => rig.mover(m, i) ?? new THREE.Group(),
    rumble: () => rig.rumble(),
    look: { bg: 0x0a0814, fog: [0x140e26, 50, 115], hemi: [0xb8b0e8, 0x2a2438, 1.35], sun: [0xc8d0ff, 1.6], sunPos: [-10, 26, 14], exposure: 1.3, fpsBg: 0x16102a },
    update: (f) => {
      const t = f.time, beat = t * (128 / 60) * Math.PI * 2;
      screenMat.uniforms.uTime.value = t;
      spots.forEach((p, i) => {
        const jump = Math.max(0, Math.sin(beat * 0.5 + p.ph)) * 0.32;
        v.set(p.x, jump, p.z);
        q.setFromAxisAngle(up, p.ph + Math.sin(t * 0.5 + p.ph) * 0.3);
        crowd.setMatrixAt(i, m4.compose(v, q, sc));
      });
      crowd.instanceMatrix.needsUpdate = true;
      band.forEach((b, i) => { b.position.y = 1.75 + Math.max(0, Math.sin(beat * 0.5 + i)) * 0.15; b.rotation.y = Math.sin(t + i) * 0.6; });
      for (const s of sparkles) (s.s.material as THREE.SpriteMaterial).opacity = 0.5 + 0.5 * Math.sin(t * 3 + s.p.ph);
      for (const h of heads) {
        // Each light traces a slow figure eight over the field.
        const tx = Math.sin(t * 0.37 + h.ph) * hx * 0.85, tz = Math.sin(t * 0.53 + h.ph * 1.7) * hz * 0.8;
        dir.set(tx - h.x, -h.y, tz - h.z).normalize();
        h.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
        h.pool.position.set(tx, 0.03, tz);
        const col = NEON[(Math.floor(t / 4 + h.ph) % NEON.length + NEON.length) % NEON.length];
        (h.beam.material as THREE.ShaderMaterial).uniforms.uColor.value.setHex(col);
        (h.pool.material as THREE.MeshBasicMaterial).color.setHex(col);
      }
      // The rig: and while it comes down, the house lights stutter.
      rig.update(f);
      const fl = rig.flicker(), dim = fl > 0 && Math.sin(t * 47) * Math.sin(t * 13) > 0;
      for (const w of washes) (w.material as THREE.MeshBasicMaterial).opacity = dim ? 0.03 : 0.1;
      for (const h of heads) h.beam.visible = !dim;
      lasers.forEach((l, i) => { l.rotation.z = Math.sin(t * 0.8 + i * 0.4) * 1.1; l.rotation.x = 0.7 + Math.sin(t * 0.6 + i) * 0.25; l.visible = Math.sin(t * 0.9) > -0.2; });
    },
  };
};
