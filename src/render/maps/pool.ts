import * as THREE from 'three';
import { moverAt, moverPhase } from '../../sim/arena';
import type { MoverDef } from '../../sim/types';
import { POOL_HALL } from '../../sim/maps';
import { ballTexture } from '../eightball';
import { canvasTex, css, glowSprite, lightPool, rng, speckle } from './kit';
import type { ThemeFn } from './theme';

/**
 * 8 Ball (was Pool Hall): you're tiny, on the felt of a pool table under a hanging lamp, in a dark
 * pool hall. The balls are boulders. Before each shot the routes light up on the felt, red chevrons
 * running the way the white and the ball it hits will go, off every cushion to a ring where each
 * stops. There's no wind-up: the cue only shows for the hit itself, a quick jab into a white.
 */

const FELT = 0x1c8a52;
const RAIL_WOOD = 0x4a2a18;
const CUSHION = 0x14703f;
const LANE = 0xff4a2a;

type Pt = { x: number; z: number };

/** One strike of one ball, read back from its keys: when it's hit, its route, when it stops. */
interface Strike {
  at: number; // phase of the strike
  stop: number; // phase it comes to rest
  route: Pt[]; // the route, corners only
  dir: Pt; // the way it's sent off the cue
  times: number[]; // dense, for how far along it is at a phase
  dist: number[];
  total: number;
}

const same = (a: Pt, b: Pt) => a.x === b.x && a.z === b.z;

function strikesOf(m: MoverDef): Strike[] {
  const ks = m.keys ?? [];
  const out: Strike[] = [];
  for (let i = 0; i + 1 < ks.length; i++) {
    const prev = ks[i - 1] ?? ks[ks.length - 1];
    if (same(ks[i], ks[i + 1]) || !same(prev, ks[i])) continue;
    const times = [ks[i].t], dist = [0], dense: Pt[] = [ks[i]];
    let j = i + 1;
    while (j < ks.length && !same(ks[j - 1], ks[j])) {
      const a = ks[j - 1], b = ks[j];
      dense.push(b);
      times.push(b.t);
      dist.push(dist[dist.length - 1] + Math.hypot(b.x - a.x, b.z - a.z));
      j++;
    }
    // Corners only: drop the points that sit on a straight run.
    const route: Pt[] = [dense[0]];
    for (let k = 1; k < dense.length - 1; k++) {
      const a = route[route.length - 1], b = dense[k], c = dense[k + 1];
      const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
      if (Math.abs(cross) > 1e-3) route.push(b);
    }
    route.push(dense[dense.length - 1]);
    const d0 = { x: dense[1].x - dense[0].x, z: dense[1].z - dense[0].z }, l0 = Math.hypot(d0.x, d0.z) || 1;
    out.push({ at: ks[i].t, stop: times[times.length - 1], route, dir: { x: d0.x / l0, z: d0.z / l0 }, times, dist, total: dist[dist.length - 1] });
    i = j - 2;
  }
  return out;
}

/** How far along its route a strike's ball is at this phase (meters). */
function along(s: Strike, phase: number): number {
  if (phase <= s.at) return 0;
  if (phase >= s.stop) return s.total;
  let i = 1;
  while (i < s.times.length - 1 && s.times[i] < phase) i++;
  const k = (phase - s.times[i - 1]) / (s.times[i] - s.times[i - 1] || 1);
  return s.dist[i - 1] + (s.dist[i] - s.dist[i - 1]) * Math.min(1, Math.max(0, k));
}

/** The lit route: a ribbon along the route with chevrons running the way the ball will roll. */
const laneMat = () => new THREE.ShaderMaterial({
  uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uPassed: { value: -10 }, uColor: { value: new THREE.Color(LANE) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform float uOn; uniform float uTime; uniform float uPassed; uniform vec3 uColor; varying vec2 vUv;
    void main(){
      float v = vUv.y, u = vUv.x;
      float side = min(v, 1.0 - v);
      float border = 1.0 - smoothstep(0.05, 0.11, side);
      float ch = fract((u - uTime * 7.0) / 2.0 + abs(v - 0.5) * 0.9);
      float chev = smoothstep(0.0, 0.04, ch) * (1.0 - smoothstep(0.26, 0.31, ch));
      float a = (0.3 + 0.7 * chev + 0.85 * border) * uOn;
      a *= smoothstep(uPassed - 0.4, uPassed + 1.2, u);
      vec3 c = mix(uColor * 1.25, vec3(1.0, 0.92, 0.85), border * 0.7 + chev * 0.2);
      gl_FragColor = vec4(c, a);
    }`,
  transparent: true, depthWrite: false, toneMapped: false,
});

function laneGeometry(route: Pt[], width: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let u = 0;
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i], b = route[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-4) continue;
    const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len, nx = -dz * width / 2, nz = dx * width / 2;
    // Run each piece half a width past its corner, so the bends close up.
    const ext0 = i === 0 ? 0 : width / 2, ext1 = i + 2 === route.length ? 0 : width / 2;
    const ax = a.x - dx * ext0, az = a.z - dz * ext0, bx = b.x + dx * ext1, bz = b.z + dz * ext1;
    const n = pos.length / 3;
    pos.push(ax + nx, 0, az + nz, ax - nx, 0, az - nz, bx + nx, 0, bz + nz, bx - nx, 0, bz - nz);
    uv.push(u - ext0, 0, u - ext0, 1, u + len + ext1, 0, u + len + ext1, 1);
    idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    u += len;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** A giant cue: tip at the origin pointing +x, the butt off along -x. */
function cue(len: number) {
  const obj = new THREE.Group();
  const mats: THREE.MeshStandardMaterial[] = [];
  const piece = (x0: number, x1: number, r0: number, r1: number, color: number, rough = 0.45) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.05, transparent: true });
    mats.push(m);
    const g = new THREE.CylinderGeometry(r0, r1, x1 - x0, 20, 1);
    g.rotateZ(Math.PI / 2); // along x, r0 at +x
    const mesh = new THREE.Mesh(g, m);
    mesh.position.x = -(x0 + x1) / 2;
    mesh.castShadow = true;
    obj.add(mesh);
  };
  const r = (x: number) => 0.14 + (x / len) * 0.2; // tapers from the tip to the butt
  piece(0, 0.12, 0.13, 0.14, 0x2f7bd0, 0.9); // chalked tip
  piece(0.12, 0.55, 0.14, r(0.55), 0xf2efe6, 0.3); // ferrule
  piece(0.55, len * 0.55, r(0.55), r(len * 0.55), 0xe0b877, 0.4); // maple shaft
  piece(len * 0.55, len * 0.57, r(len * 0.55), r(len * 0.57), 0xd8d8d8, 0.2); // joint
  piece(len * 0.57, len * 0.8, r(len * 0.57), r(len * 0.8), 0x3a1a10, 0.35); // butt, with points
  piece(len * 0.8, len * 0.97, r(len * 0.8), r(len * 0.97), 0x161616, 0.7); // wrap
  piece(len * 0.97, len, r(len * 0.97), r(len), 0x0c0c0c, 0.6); // bumper
  return { obj, mats };
}

export const pool: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const s = W / POOL_HALL.width; // 1, or bigger for five or six players
  const r = rng(88);

  // ------------------------------------------------ the felt
  const felt = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, FELT, [{ color: 0x167244, n: 9000, size: [0.4, 1.1], alpha: 0.45 }, { color: 0x24a060, n: 6000, size: [0.4, 1], alpha: 0.35 }], 7);
    // The lamp's pool of light in the middle, darker toward the rails.
    const gr = g.createRadialGradient(w / 2, h / 2, h * 0.15, w / 2, h / 2, w * 0.62);
    gr.addColorStop(0, 'rgba(255,240,190,0.12)'); gr.addColorStop(0.6, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.42)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // Head string and spots, chalk smudges, a burn of cloth wear.
    g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(w / 4, 0); g.lineTo(w / 4, h); g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.4)';
    for (const x of [w / 4, w / 2, (3 * w) / 4]) { g.beginPath(); g.arc(x, h / 2, 5, 0, Math.PI * 2); g.fill(); }
    const rr = rng(4);
    for (let i = 0; i < 14; i++) { g.fillStyle = css(0x6aa0e0, 0.06 + rr() * 0.06); g.beginPath(); g.ellipse(rr() * w, rr() * h, 6 + rr() * 16, 4 + rr() * 9, rr() * 3, 0, Math.PI * 2); g.fill(); }
  });
  const feltMesh = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: felt, roughness: 1, metalness: 0 }));
  feltMesh.rotation.x = -Math.PI / 2;
  feltMesh.receiveShadow = true;
  group.add(feltMesh);
  group.add(lightPool(0, 0, Math.max(W, D) * 0.55, 0xffe2a8, 0.16, 0.012));

  // ------------------------------------------------ pockets
  const pockets: { x: number; z: number; r: number }[] = [];
  for (const b of arena.holes ?? []) {
    if (b.kind !== 'pocket') continue;
    const corner = Math.abs(Math.abs(b.x) + b.w / 2 - hx) < 0.05 && Math.abs(Math.abs(b.z) + b.d / 2 - hz) < 0.05;
    const sx = Math.sign(b.x), sz = Math.sign(b.z);
    pockets.push(corner ? { x: sx * hx - sx * 0.35 * s, z: sz * hz - sz * 0.35 * s, r: 1.55 * s } : { x: b.x, z: sz * hz + 0.15 * s, r: b.w / 2 });
  }
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x040404 });
  for (const p of pockets) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(p.r, 40), holeMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(p.x, 0.02, p.z);
    m.renderOrder = 2;
    group.add(m);
    // The leather drop pocket's lip.
    kit.part(new THREE.TorusGeometry(p.r + 0.12, 0.2, 8, 36), 0x2a1a12, p.x, 0.12, p.z, { rx: Math.PI / 2, mat: 'satin' });
  }

  // ------------------------------------------------ cushions and rails (outside the playing area)
  const CUSH = 1.0 * s, RAIL = 3.2 * s, CUSH_H = 1.05 * s, RAIL_H = 1.25 * s;
  const gapAt = (x: number, z: number) => pockets.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + 0.3);
  // Cushions: rubber noses broken at each pocket, stepped in short pieces so the gaps fall right.
  const stepLen = 0.5 * s;
  for (const sz of [-1, 1]) for (let x = -hx; x < hx - 1e-6; x += stepLen) {
    const cx = x + stepLen / 2, cz = sz * (hz + CUSH / 2);
    if (gapAt(cx, sz * hz)) continue;
    kit.box(cx, 0, cz, stepLen + 0.01, CUSH_H, CUSH, CUSHION, { mat: 'matte' });
  }
  for (const sx of [-1, 1]) for (let z = -hz; z < hz - 1e-6; z += stepLen) {
    const cz = z + stepLen / 2, cx = sx * (hx + CUSH / 2);
    if (gapAt(sx * hx, cz)) continue;
    kit.box(cx, 0, cz, CUSH, CUSH_H, stepLen + 0.01, CUSHION, { mat: 'matte' });
  }
  // The wooden rails all round, with mother-of-pearl diamonds.
  const OW = W + 2 * (CUSH + RAIL), OD = D + 2 * (CUSH + RAIL);
  for (const sz of [-1, 1]) kit.box(0, 0, sz * (hz + CUSH + RAIL / 2), OW, RAIL_H, RAIL, RAIL_WOOD, { mat: 'glossy' });
  for (const sx of [-1, 1]) kit.box(sx * (hx + CUSH + RAIL / 2), 0, 0, RAIL, RAIL_H, D + 2 * CUSH, RAIL_WOOD, { mat: 'glossy' });
  for (const sz of [-1, 1]) for (const f of [-3, -2, -1, 1, 2, 3]) kit.box((f * W) / 8, RAIL_H, sz * (hz + CUSH + RAIL * 0.45), 0.5 * s, 0.03, 0.26 * s, 0xf0ece0, { mat: 'glossy' });
  for (const sx of [-1, 1]) for (const f of [-1, 0, 1]) kit.box(sx * (hx + CUSH + RAIL * 0.45), RAIL_H, (f * D) / 4, 0.26 * s, 0.03, 0.5 * s, 0xf0ece0, { mat: 'glossy' });
  // Corner castings over the rail at each corner pocket.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.box(sx * (OW / 2 - RAIL * 0.7), RAIL_H, sz * (OD / 2 - RAIL * 0.7), RAIL * 1.4, 0.06, RAIL * 1.4, 0x8a6a2a, { mat: 'metal' });
  // The table's apron and the long drop to the bar's floor far below.
  const DROP = 26 * s;
  kit.box(0, -6 * s, 0, OW + 0.4, 6 * s - 0.06, OD + 0.4, 0x2a160c, { mat: 'satin' }); // its top stays under the felt
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.box(sx * (OW / 2 - 3 * s), -DROP, sz * (OD / 2 - 3 * s), 3.4 * s, DROP - 6 * s, 3.4 * s, 0x24120a, { mat: 'satin' });
  const floor = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#2a1c14'; g.fillRect(0, 0, w, h);
    const rr = rng(9);
    for (let y = 0; y < h; y += 32) { g.fillStyle = css(0x3a281c, 0.4 + rr() * 0.4); g.fillRect(0, y, w, 30); g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, y + 30, w, 2); }
  }, [30, 30]);
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: floor, roughness: 0.9 }));
  fl.rotation.x = -Math.PI / 2; fl.position.y = -DROP;
  group.add(fl);
  group.add(lightPool(0, 0, 60, 0xffd890, 0.08, -DROP + 0.05));

  // Clutter on the far rails: a line of quarters waiting for the next game, a spare chalk, a coaster.
  const railZ = -(hz + CUSH + RAIL / 2), railX = -(hx + CUSH + RAIL / 2);
  for (let i = 0; i < 5; i++) kit.cyl(-6 * s + i * 1.4 * s, RAIL_H, railZ, 0.55 * s, 0.16 * s, 0xc8ccd0, { mat: 'metal', seg: 24 });
  kit.box(8 * s, RAIL_H, railZ, 1.3 * s, 1.3 * s, 1.3 * s, 0x2f6fc8, { mat: 'rough' });
  kit.cyl(railX, RAIL_H, -4 * s, 1.2 * s, 0.1 * s, 0xd8c8a8, { mat: 'matte', seg: 28 });

  // ------------------------------------------------ cover: giant chalk cubes and stacks of quarters
  for (const b of ctx.boxes('chalk')) {
    kit.box(b.x, 0, b.z, b.w, b.h * 0.94, b.d, 0x2f6fc8, { mat: 'rough' });
    kit.box(b.x, b.h * 0.18, b.z, b.w + 0.02, b.h * 0.42, b.d + 0.02, 0xe8ecf0, { mat: 'matte' }); // paper wrap
    kit.box(b.x, b.h * 0.94, b.z, b.w * 0.92, b.h * 0.06, b.d * 0.92, 0x4a86d8, { mat: 'rough' });
    kit.cyl(b.x, b.h * 0.97, b.z, b.w * 0.3, 0.05, 0x1c4a90, { mat: 'rough', seg: 20 }); // the dimple a tip wore in
    group.add(lightPool(b.x, b.z, b.w * 1.3, 0x5a9af0, 0.18, 0.015)); // chalk dust
  }
  // A stack of quarters someone left for the next game: solid silver, slightly off true, so it
  // reads as what it is (yusef 2026-12-02: the clear whisky glasses were distracting).
  for (const b of ctx.boxes('coins')) {
    const s2 = ctx.sub();
    const rad = b.w / 2, n = 9, th = b.h / n;
    for (let i = 0; i < n; i++) {
      const ox = (r() - 0.5) * 0.12, oz = (r() - 0.5) * 0.12, y = i * th;
      s2.kit.cyl(b.x + ox, y, b.z + oz, rad - 0.04, th * 0.92, i % 2 ? 0xdde2e7 : 0xe8ecf0, { mat: 'metal', seg: 36 });
      s2.kit.cyl(b.x + ox, y + th * 0.92, b.z + oz, rad - 0.1, th * 0.08, 0xb4bac0, { mat: 'metal', seg: 36 }); // the reeded rim's shadow
    }
    s2.kit.cyl(b.x, b.h, b.z, rad * 0.45, 0.02, 0xaab0b6, { mat: 'metal', seg: 28 }); // the face on top
    s2.kit.flush();
    ctx.occluder(s2.obj, b, b.h);
  }

  // ------------------------------------------------ the pool hall round the table (2026-12-13)
  // Other tables at the same height in the dark, each under its own lamp, so the table sits in a
  // room instead of a black void. Far outside the play area: nothing here is cover.
  {
    const s3 = ctx.sub();
    const TW = W + 2 * (CUSH + RAIL), TD = D + 2 * (CUSH + RAIL);
    const GAP_X = TW + 12 * s, GAP_Z = TD + 12 * s;
    const rr = rng(23);
    const COLORS = [0xd8b02a, 0x2a4cb0, 0xc0302a, 0x5a2a8a, 0xd86a1a, 0x1a7a42, 0x7a1a1a];
    for (const [ix, iz] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
      const cx = ix * GAP_X, cz = iz * GAP_Z;
      s3.kit.box(cx, -0.4, cz, TW, 0.4 + RAIL_H, TD, 0x2a160c, { mat: 'satin', shadow: false }); // darker than ours: background, not floor
      s3.kit.flat(cx, RAIL_H + 0.01, cz, W + 2 * CUSH * 0.3, D + 2 * CUSH * 0.3, 0x0d3a22, { mat: 'matte' });
      s3.kit.box(cx, -DROP, cz, TW * 0.82, DROP - 0.4, TD * 0.82, 0x24120a, { mat: 'satin', shadow: false });
      // A few balls left where the last game stopped.
      for (let i = 0; i < 5; i++) {
        s3.kit.sphere(cx + (rr() - 0.5) * W * 0.8, RAIL_H + 0.8 * s, cz + (rr() - 0.5) * D * 0.8, 0.8 * s, COLORS[Math.floor(rr() * COLORS.length)], { mat: 'glossy', seg: 16, shadow: false });
      }
      group.add(lightPool(cx, cz, Math.max(W, D) * 0.45, 0xffd890, 0.1, RAIL_H + 0.03));
    }
    s3.kit.flush();
  }

  // ------------------------------------------------ the balls, their lit routes and their cues
  interface BallView {
    m: MoverDef; obj: THREE.Group; wrap: THREE.Group; ball: THREE.Mesh; rad: number; q: THREE.Quaternion; last: Pt | null;
    strikes: Strike[]; lanes: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; ring: THREE.Mesh }[];
    cue: ReturnType<typeof cue>; flash: THREE.Sprite; flashT: number; lastPhase: number; i: number; lastTick: number;
    squashT: number; squashDir: Pt;
  }
  const views: BallView[] = [];
  const ringMat = (o = 0) => new THREE.MeshBasicMaterial({ color: LANE, transparent: true, opacity: o, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const mover = (m: MoverDef, i: number) => {
    const rad = m.len / 2;
    const obj = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(rad, 36, 24), new THREE.MeshStandardMaterial({ map: ballTexture(m.variant ?? 8), roughness: 0.16, metalness: 0.05 }));
    ball.castShadow = true;
    const wrap = new THREE.Group(); // turned back to the table's axes: the squash goes on this
    wrap.position.y = rad;
    wrap.add(ball);
    obj.add(wrap);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6));
    const strikes = strikesOf(m);
    const lanes = strikes.map((st, i) => {
      const mat = laneMat();
      const mesh = new THREE.Mesh(laneGeometry(st.route, 2 * rad), mat);
      mesh.position.y = 0.03 + views.length * 0.002 + i * 0.0004;
      mesh.renderOrder = 4;
      mesh.visible = false;
      group.add(mesh);
      // Where it will stop: a ring the size of the ball.
      const end = st.route[st.route.length - 1];
      const ring = new THREE.Mesh(new THREE.RingGeometry(rad * 1.02, rad * 1.22, 40), ringMat());
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(end.x, 0.04, end.z);
      ring.renderOrder = 5;
      ring.visible = false;
      group.add(ring);
      return { mesh, mat, ring };
    });
    const c = cue(11 * s);
    c.obj.visible = false;
    group.add(c.obj);
    const flash = glowSprite(0, rad, 0, 4 * s, 0xfff2d8, 0);
    group.add(flash);
    views.push({ m, obj, wrap, ball, rad, q, last: null, strikes, lanes, cue: c, flash, flashT: 0, lastPhase: -1, i, lastTick: -1, squashT: 0, squashDir: { x: 1, z: 0 } });
    return obj;
  };

  const inv = new THREE.Quaternion(), axis = new THREE.Vector3();
  let rumbleNow = 0;
  // Dust kicked up off the cushions.
  const puffs = Array.from({ length: low ? 8 : 16 }, () => {
    const sp = glowSprite(0, 0, 0, 1, 0xd8f0e0, 0);
    group.add(sp);
    return { sp, t: -1 };
  });
  let puffI = 0;
  // Rings knocked out across the felt where a white meets a ball.
  const SQUASH = 0.12;
  const shocks = Array.from({ length: 4 }, () => {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48), new THREE.MeshBasicMaterial({ color: 0xf4efe2, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = 6;
    mesh.visible = false;
    group.add(mesh);
    return { mesh, t: -1 };
  });
  let shockI = 0;
  const shock = (x: number, z: number) => {
    const k = shocks[shockI++ % shocks.length];
    k.t = 0; k.mesh.position.set(x, 0.05, z); k.mesh.visible = true;
  };
  // Squash a ball along a direction on the felt (its wrap is square to the table, x and z).
  const squashAlong = (v: { wrap: THREE.Group; squashDir: Pt }, along: number, across: number) => {
    const ax = Math.abs(v.squashDir.x), az = Math.abs(v.squashDir.z), t = ax + az || 1;
    v.wrap.scale.set(along * (ax / t) + across * (az / t), across, along * (az / t) + across * (ax / t));
  };
  const puff = (x: number, z: number, y: number) => {
    const p = puffs[puffI++ % puffs.length];
    p.t = 0; p.sp.position.set(x, y, z);
  };

  return {
    mover,
    rumble: () => rumbleNow,
    look: { bg: 0x0c0907, fog: [0x140e0a, 55, 120], hemi: [0xffe8c4, 0x2a1a10, 1.15], sun: [0xfff0d2, 2.7], sunPos: [-6, 34, 6], exposure: 1.1, fpsBg: 0x140e0a },
    update: (f) => {
      rumbleNow = Math.max(0, rumbleNow - f.dt * 3);
      for (const v of views) {
        // The balls are timed afresh every round (a once-a-round mover's offset), so always read the
        // sim's live copy. Reading the copy from when the map was built put the lit routes, the cue
        // and the spin out of step with where the balls really are (by however far into the match
        // the round began).
        const now = f.movers?.[v.i];
        if (now && now.kind === v.m.kind) v.m = now;
        const m = v.m;
        const phase = moverPhase(m, f.tick);
        // Roll: turn about the axis across the way it moved, by the distance covered. Only while it
        // really rolls, and only from one frame to the next: a jump in time (a new round, a catch up)
        // just moves it, it doesn't spin it.
        const at = moverAt(m, f.tick);
        const step = f.tick - v.lastTick;
        if (v.last && step > 0 && step < 6) {
          const dx = at.x - v.last.x, dz = at.z - v.last.z, d = Math.hypot(dx, dz);
          if (d > 1e-4 && d < step * 0.5) v.q.premultiply(new THREE.Quaternion().setFromAxisAngle(axis.set(dz / d, 0, -dx / d), d / v.rad));
        }
        v.last = { x: at.x, z: at.z };
        v.lastTick = f.tick;
        inv.copy(v.obj.quaternion).invert(); // the framework turns the group to its heading; the ball keeps its own spin
        v.wrap.quaternion.copy(inv);
        v.ball.quaternion.copy(v.q);

        // Its lit routes and the cue.
        let cueOn = false;
        v.strikes.forEach((st, i) => {
          const lane = v.lanes[i];
          const warn = m.warns?.find((w) => w.t === st.at)?.warn ?? POOL_HALL.warn; // the break's routes light up sooner
          let dt = st.at - phase; // ticks until the strike (negative: rolling, or done)
          if (dt > m.period / 2) dt -= m.period;
          if (dt < -m.period / 2) dt += m.period;
          const rollT = st.stop - st.at;
          let on = 0, passed = -10;
          if (dt > 0 && dt <= warn) on = Math.min(1, (warn - dt) / 18) * (0.72 + 0.28 * Math.sin(f.time * 14));
          else if (dt <= 0 && -dt <= rollT + 24) { on = -dt <= rollT ? 1 : 1 - (-dt - rollT) / 24; passed = along(st, phase < st.at ? phase + m.period : phase); }
          lane.mat.uniforms.uOn.value = on;
          lane.mat.uniforms.uTime.value = f.time;
          lane.mat.uniforms.uPassed.value = passed;
          lane.mesh.visible = lane.ring.visible = on > 0.001;
          (lane.ring.material as THREE.MeshBasicMaterial).opacity = Math.min(1, on * 1.2);
          // The cue (only on a white: a white hits the other balls): no wind-up. It only shows the
          // hit, a quick jab into the ball, a follow through, then it fades. The lit route is the warning.
          const JAB = 5, FOLLOW = 30;
          if (m.kind === 'cueball' && ((dt > 0 && dt <= JAB) || (dt <= 0 && -dt < FOLLOW))) {
            cueOn = true;
            let gap: number, fade = 1;
            if (dt <= 0) { const k = -dt / FOLLOW; gap = -1.6 * Math.min(1, k * 3) + k * 6; fade = 1 - k; }
            else { const k = 1 - dt / JAB; gap = 4.2 * (1 - k * k); fade = Math.min(1, k * 2.5 + 0.2); } // the shot
            const start = st.route[0];
            const reach = v.rad + gap * s;
            const tipX = start.x - st.dir.x * reach, tipZ = start.z - st.dir.z * reach;
            v.cue.obj.position.set(tipX, v.rad * 1.05, tipZ);
            v.cue.obj.rotation.set(0, Math.atan2(-st.dir.z, st.dir.x), -0.15, 'YZX');
            for (const mm of v.cue.mats) mm.opacity = Math.max(0, Math.min(1, fade));
          }
          // The clack: a flash where the cue meets the ball, and a jolt.
          if (v.lastPhase >= 0 && v.lastPhase < st.at && phase >= st.at && phase - v.lastPhase < 30) {
            v.flashT = 0.22;
            const cx = st.route[0].x - st.dir.x * v.rad, cz = st.route[0].z - st.dir.z * v.rad;
            v.flash.position.set(cx, v.rad, cz);
            // A white meeting a ball (2026-12-14, yusef: "nothing is like hitting the balls"): the
            // contact shows on the felt, a ring knocked out from where they touch, a puff of cloth
            // dust, and the struck ball gives a quick squash along the hit.
            if (m.kind !== 'cueball') {
              shock(cx, cz);
              puff(cx, cz, v.rad * 0.5);
              v.squashT = SQUASH;
              v.squashDir = st.dir;
              rumbleNow = Math.max(rumbleNow, 0.35);
            }
            rumbleNow = Math.max(rumbleNow, 0.25);
          }
        });
        v.cue.obj.visible = cueOn;
        // Cushion thuds: a puff of cloth dust where it banks.
        for (const h of m.hits ?? []) {
          if (h.cue || v.lastPhase < 0 || !(v.lastPhase < h.t && phase >= h.t && phase - v.lastPhase < 30)) continue;
          const sx = Math.abs(at.x) > hx - v.rad - 0.2 ? Math.sign(at.x) : 0, sz = Math.abs(at.z) > hz - v.rad - 0.2 ? Math.sign(at.z) : 0;
          puff(at.x + sx * v.rad, at.z + sz * v.rad, v.rad * 0.6);
          rumbleNow = Math.max(rumbleNow, 0.12);
        }
        v.lastPhase = phase;
        // The squash: flattened along the hit, then back, over a tenth of a second or so.
        v.squashT = Math.max(0, v.squashT - f.dt);
        if (v.squashT > 0) {
          const k = Math.sin((1 - v.squashT / SQUASH) * Math.PI) * 0.16;
          squashAlong(v, 1 - k, 1 + k * 0.5);
        } else squashAlong(v, 1, 1);
        v.flashT = Math.max(0, v.flashT - f.dt);
        (v.flash.material as THREE.SpriteMaterial).opacity = v.flashT / 0.22;
      }
      for (const k of shocks) {
        if (k.t < 0) continue;
        k.t += f.dt;
        const u = k.t / 0.4;
        if (u >= 1) { k.t = -1; k.mesh.visible = false; continue; }
        k.mesh.scale.setScalar((0.9 + u * 3.2) * s);
        (k.mesh.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - u) * (1 - u);
      }
      for (const p of puffs) {
        if (p.t < 0) continue;
        p.t += f.dt;
        const k = p.t / 0.6;
        if (k >= 1) { p.t = -1; (p.sp.material as THREE.SpriteMaterial).opacity = 0; continue; }
        p.sp.scale.setScalar((1.2 + k * 3.5) * s);
        (p.sp.material as THREE.SpriteMaterial).opacity = 0.55 * (1 - k);
      }
    },
  };
};
