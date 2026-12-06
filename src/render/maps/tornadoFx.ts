import * as THREE from 'three';
import { riftAlong, riftDist, riftLine, tornadoAt, warnTicks, type RiftLine } from '../../sim/tornado';
import type { Arena } from '../../sim/types';
import { canvasTex, rng } from './kit';
import type { FrameCtx } from './theme';

/**
 * The Old West tornado's look (the rules are sim/tornado.ts):
 *   - The warning: the sky darkens, a storm cloud gathers over the town, a red path with chevrons
 *     running the way it will go lights up on the ground, and the funnel drops out of the cloud past
 *     the far corner.
 *   - The run: the funnel tears corner to corner, dust skirt, debris whirling round it. Behind it the
 *     ground is a chasm: a real hole, rock walls going down into the dark (the floor isn't drawn over
 *     it: a depth-only mouth is drawn first, so the ground behind fails the depth test there).
 *     Whatever stood on its path (props, a corner of the town, the fence) is ripped up into it.
 *   - After: the chasm stays for the rest of the game; the sky clears.
 * Everything comes from the sim's tick and GameState.tornado, so it is the same on every screen and
 * a new game (no tornado yet) shows the whole street again.
 */

const DIRT_TOP = new THREE.Color(0xa86c42), DIRT_MID = new THREE.Color(0x6a3e22), DIRT_DEEP = new THREE.Color(0x1c0f08);
const DEPTH = 5;
const STEP = 0.3; // meters between rim samples

/** A material whose fragments past `cut` (meters along the tear, from vertex attribute aAlong) are dropped. */
function cutMat<T extends THREE.Material>(m: T, cut: { value: number }, key: string): T {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uCut = cut;
    sh.vertexShader = `attribute float aAlong;\nvarying float vAlong;\n${sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vAlong = aAlong;')}`;
    sh.fragmentShader = `uniform float uCut;\nvarying float vAlong;\n${sh.fragmentShader.replace('void main() {', 'void main() {\n  if (vAlong > uCut) discard;')}`;
  };
  m.customProgramCacheKey = () => `tornado-cut-${key}`;
  return m;
}

/** Smooth 1D value noise in [0, 1]. */
function noise1(seed: number) {
  const r = rng(seed), v = Array.from({ length: 512 }, () => r());
  return (t: number) => {
    const i = Math.floor(t), f = t - i, a = v[((i % 512) + 512) % 512], b = v[(((i + 1) % 512) + 512) % 512];
    const s = f * f * (3 - 2 * f);
    return a + (b - a) * s;
  };
}

interface Strip { pos: number[]; col: number[]; along: number[]; idx: number[] }
const strip = (): Strip => ({ pos: [], col: [], along: [], idx: [] });
function geo(s: Strip): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
  if (s.col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(s.col, 3));
  g.setAttribute('aAlong', new THREE.Float32BufferAttribute(s.along, 1));
  g.setIndex(s.idx);
  g.computeVertexNormals();
  return g;
}

/** Something the tornado rips up: hidden once the funnel gets to it (or, for cover, once the sim drops its box). */
interface Doomed { obj: THREE.Object3D; along: number; fate?: number; color: number; size: number; gone: boolean }

interface Chunk { m: THREE.Mesh; a: number; r: number; y: number; t: number; vx: number; vy: number; vz: number; x: number; z: number; free: boolean; spin: THREE.Vector3 }

export function tornadoFx(group: THREE.Group, base: Arena, low: boolean) {
  const rl: RiftLine = riftLine(base);
  const at = (a: number, c: number, y: number): [number, number, number] => [rl.x0 + rl.ux * a + rl.nx * c, y, rl.z0 + rl.uz * a + rl.nz * c];
  const cut = { value: -1 };
  const nz = noise1(91), nz2 = noise1(57);
  const rimOf = (a: number, side: number) => rl.half - 0.05 - 0.16 * (side > 0 ? nz(a * 1.3) : nz2(a * 1.3 + 40));
  const N = Math.ceil(rl.total / STEP);

  // ---------------------------------------------------------------- the chasm
  const mouth = strip(), walls = strip(), lip = strip();
  const ring = [0, 0.18, 0.42, 0.7, 1]; // wall rows, top to bottom
  for (let i = 0; i <= N; i++) {
    const a = Math.min(rl.total, i * STEP);
    const rp = rimOf(a, 1), rm = rimOf(a, -1);
    // The mouth (depth only), just above the boardwalks.
    mouth.pos.push(...at(a, -rm, 0.075), ...at(a, rp, 0.075)); mouth.along.push(a, a);
    // The walls: each side from its rim down, narrowing, ragged, banded like rock strata.
    for (const side of [-1, 1]) {
      const rim = side > 0 ? rp : rm;
      for (let k = 0; k < ring.length; k++) {
        const u = ring[k];
        const c = side * (rim * (1 - 0.65 * u) + (k > 0 && k < ring.length - 1 ? (nz(a * 2.1 + k * 17 + side * 5) - 0.5) * 0.35 : 0));
        walls.pos.push(...at(a, c, k === 0 ? 0.075 : -DEPTH * u));
        const col = (u < 0.5 ? DIRT_TOP.clone().lerp(DIRT_MID, u * 2) : DIRT_MID.clone().lerp(DIRT_DEEP, (u - 0.5) * 2));
        col.multiplyScalar(0.85 + 0.3 * nz2(a * 0.7 + k * 9 + (side > 0 ? 0 : 33)) * (1 - u));
        walls.col.push(col.r, col.g, col.b); walls.along.push(a);
      }
    }
    // A torn lip round the rim: darker, broken dirt, flat on the ground.
    for (const side of [-1, 1]) {
      const rim = side > 0 ? rp : rm;
      lip.pos.push(...at(a, side * (rim - 0.02), 0.076), ...at(a, side * (rim + 0.25 + 0.25 * nz(a * 3 + side * 11)), 0.074));
      const c1 = new THREE.Color(0x6a3e22), c2 = new THREE.Color(0xa87448);
      lip.col.push(c1.r, c1.g, c1.b, c2.r, c2.g, c2.b); lip.along.push(a, a);
    }
    if (i > 0) {
      const m0 = (i - 1) * 2, m1 = i * 2;
      mouth.idx.push(m0, m1, m0 + 1, m0 + 1, m1, m1 + 1);
      const per = ring.length * 2;
      for (let s = 0; s < 2; s++) for (let k = 0; k + 1 < ring.length; k++) {
        const p0 = (i - 1) * per + s * ring.length + k, p1 = i * per + s * ring.length + k;
        walls.idx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1);
      }
      // The floor of it: between the two sides' last rows.
      const b0 = (i - 1) * per, b1 = i * per, last = ring.length - 1;
      walls.idx.push(b0 + last, b1 + last, b0 + ring.length + last, b0 + ring.length + last, b1 + last, b1 + ring.length + last);
      for (let s = 0; s < 2; s++) { const q0 = (i - 1) * 4 + s * 2, q1 = i * 4 + s * 2; lip.idx.push(q0, q1, q0 + 1, q0 + 1, q1, q1 + 1); }
    }
  }
  const mouthMesh = new THREE.Mesh(geo(mouth), cutMat(new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }), cut, 'mouth'));
  mouthMesh.renderOrder = -2;
  const wallMesh = new THREE.Mesh(geo(walls), cutMat(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), cut, 'walls'));
  wallMesh.renderOrder = -3;
  const lipMesh = new THREE.Mesh(geo(lip), cutMat(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), cut, 'lip'));
  lipMesh.receiveShadow = true;
  for (const m of [mouthMesh, wallMesh, lipMesh]) { m.frustumCulled = false; group.add(m); }

  // ---------------------------------------------------------------- the marked path
  const pathMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uFrom: { value: 0 }, uOpacity: { value: 0 }, uHalf: { value: rl.half } },
    vertexShader: 'attribute float aAlong; attribute float aAcross; varying float vA; varying float vC; void main() { vA = aAlong; vC = aAcross; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform float uFrom; uniform float uOpacity; uniform float uHalf; varying float vA; varying float vC;
      void main() {
        if (vA < uFrom) discard;
        float edge = step(uHalf - 0.16, abs(vC));
        float chev = step(fract((vA - abs(vC) * 0.7 - uTime * 5.0) / 2.2), 0.32);
        float a = max(edge * 0.95, chev * 0.55 + 0.16);
        gl_FragColor = vec4(0.88, 0.1, 0.1, a * uOpacity);
      }`,
  });
  {
    const s = strip(); const across: number[] = [];
    for (let i = 0; i <= N; i++) {
      const a = Math.min(rl.total, i * STEP);
      s.pos.push(...at(a, -rl.half, 0.09), ...at(a, rl.half, 0.09)); s.along.push(a, a); across.push(-rl.half, rl.half);
      if (i > 0) { const m0 = (i - 1) * 2, m1 = i * 2; s.idx.push(m0, m1, m0 + 1, m0 + 1, m1, m1 + 1); }
    }
    const g = geo(s);
    g.setAttribute('aAcross', new THREE.Float32BufferAttribute(across, 1));
    const m = new THREE.Mesh(g, pathMat);
    m.renderOrder = 4; m.frustumCulled = false;
    group.add(m);
  }

  // ---------------------------------------------------------------- the funnel
  const dustTex = canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  });
  const streakTex = canvasTex(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const r = rng(5);
    for (let i = 0; i < 140; i++) {
      const x = r() * w, y = r() * h, len = 30 + r() * 120, sh = 0.25 + r() * 0.5;
      g.strokeStyle = `rgba(${Math.round(70 + r() * 70)},${Math.round(55 + r() * 50)},${Math.round(45 + r() * 40)},${(0.25 + r() * 0.5).toFixed(2)})`;
      g.lineWidth = 2 + r() * 9;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y + len * sh * 0.3); g.stroke();
      g.beginPath(); g.moveTo(x - w, y); g.lineTo(x - w + len, y + len * sh * 0.3); g.stroke();
    }
  }, [2, 1]);
  const funnel = new THREE.Group();
  const H = 19;
  const profile = [[0.55, 0], [0.8, 1], [1.2, 3], [1.8, 5.5], [2.6, 8.5], [3.6, 11.5], [4.8, 14.5], [6.2, 17], [7.4, H]].map(([x, y]) => new THREE.Vector2(x, y));
  const shells: THREE.Mesh[] = [];
  for (const [k, op, col] of [[1, 0.9, 0x5a4a3e], [1.18, 0.55, 0x8a7460]] as const) {
    const tex = streakTex.clone(); tex.needsUpdate = true; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(3, 1.5);
    const m = new THREE.Mesh(new THREE.LatheGeometry(profile.map((p) => new THREE.Vector2(p.x * k, p.y)), 28, 0, Math.PI * 2),
      new THREE.MeshBasicMaterial({ map: tex, color: col, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false }));
    m.renderOrder = 6;
    funnel.add(m); shells.push(m);
  }
  const puffN = low ? 30 : 64;
  const puffs: THREE.Sprite[] = [];
  for (let i = 0; i < puffN; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, color: i % 3 ? 0x9a8068 : 0x6a5646, transparent: true, opacity: 0.5, depthWrite: false }));
    s.renderOrder = 7; funnel.add(s); puffs.push(s);
  }
  const skirtN = low ? 12 : 26;
  const skirt: THREE.Sprite[] = [];
  for (let i = 0; i < skirtN; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, color: 0xc8a078, transparent: true, opacity: 0.45, depthWrite: false }));
    s.renderOrder = 7; funnel.add(s); skirt.push(s);
  }
  const bitN = low ? 14 : 34;
  const bitGeo = new THREE.BoxGeometry(1, 1, 1);
  const bits: THREE.Mesh[] = [];
  for (let i = 0; i < bitN; i++) {
    const m = new THREE.Mesh(bitGeo, new THREE.MeshLambertMaterial({ color: [0x6a4428, 0x8a5a36, 0x3a2a1e, 0x9a8a70][i % 4] }));
    const r = rng(300 + i);
    m.scale.set(0.15 + r() * 0.5, 0.06 + r() * 0.12, 0.1 + r() * 0.3);
    funnel.add(m); bits.push(m);
  }
  group.add(funnel);
  /** How far past the sim's end of the run the funnel keeps going, at full size, so it leaves the screen (meters, x map scale). */
  const EXIT = 45;
  const PARK = -500; // out of sight below the world while it isn't on (kept visible, so its shaders compile with the map)

  // A storm cloud over the town while it's on.
  const cloud = new THREE.Group();
  const cloudN = low ? 14 : 30;
  const cr = rng(17);
  const cloudSprites: { s: THREE.Sprite; a: number; r: number; y: number; size: number }[] = [];
  for (let i = 0; i < cloudN; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTex, color: i % 2 ? 0x3a3634 : 0x4e4844, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    s.renderOrder = 5;
    cloud.add(s);
    cloudSprites.push({ s, a: cr() * Math.PI * 2, r: 2 + cr() * 22, y: 23 + cr() * 4, size: 14 + cr() * 14 });
  }
  group.add(cloud);

  // ---------------------------------------------------------------- what it rips up
  const doomed: Doomed[] = [];
  const chunks: Chunk[] = [];
  const chunkGeo = new THREE.BoxGeometry(1, 1, 1);
  const burst = (d: Doomed, fx: number, fz: number) => {
    const p = new THREE.Vector3();
    d.obj.getWorldPosition(p);
    const box = new THREE.Box3().setFromObject(d.obj);
    if (!box.isEmpty()) box.getCenter(p);
    const n = Math.min(low ? 10 : 22, Math.round(6 + d.size * 3));
    const r = Math.random;
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(chunkGeo, new THREE.MeshLambertMaterial({ color: new THREE.Color(d.color).multiplyScalar(0.7 + r() * 0.5) }));
      m.scale.set(0.2 + r() * 0.7, 0.05 + r() * 0.15, 0.1 + r() * 0.4);
      group.add(m);
      const dx = p.x - fx, dz = p.z - fz;
      chunks.push({ m, a: Math.atan2(dz, dx) + (r() - 0.5), r: Math.max(1.5, Math.hypot(dx, dz)), y: Math.max(0.3, p.y * r()), t: 0, vx: 0, vy: 0, vz: 0, x: 0, z: 0, free: false,
        spin: new THREE.Vector3(r() * 8, r() * 8, r() * 8) });
    }
  };

  /** Register something on the path: it goes when the funnel reaches `along` (or when cover `fate` is gone in the sim). */
  const doom = (obj: THREE.Object3D, color: number, size: number, fate?: number) => {
    const box = new THREE.Box3().setFromObject(obj);
    const c = new THREE.Vector3();
    box.getCenter(c);
    doomed.push({ obj, along: riftAlong(rl, c.x, c.z), fate, color, size, gone: false });
  };

  let dark = 0, rumble = 0, last = -1;
  return {
    doom,
    /** Is (x, z) over the open chasm right now (tumbleweeds fall in)? */
    inChasm: (x: number, z: number) => Math.abs(riftDist(rl, x, z)) < rl.half - 0.1 && riftAlong(rl, x, z) < cut.value,
    lighting: () => ({ k: 1 - 0.5 * dark, red: 0 }),
    rumble: () => rumble,
    windBoost: () => 1 + 2.5 * dark,
    update(f: FrameCtx) {
      const dt = Math.min(0.05, f.dt);
      const t = f.tornado && f.arena && f.arena.map === base.map ? tornadoAt({ tornado: f.tornado, arena: f.arena, tick: f.tick }) : null;
      const phase = t?.phase ?? 'none';
      const since = t && f.tornado ? (f.tick - f.tornado.at) / 60 : 0;
      // After the sim is done with it (8 m past the near corner) it keeps going at full speed and size
      // until it's well off screen (yusef 2026-12-06: no lift-off, it just leaves). Look only.
      const runAlong = t && f.tornado && phase !== 'warn' && phase !== 'none' ? (since - warnTicks() / 60) * rl.speed : -1;
      const leaving = phase === 'gone' && runAlong < rl.total + EXIT * rl.s;
      // Darkness: in over the warning, held while it runs, clearing over 8 s after it lifts.
      const goneFor = phase === 'gone' && t ? since - warnTicks() / 60 - (rl.total + EXIT * rl.s) / rl.speed : 0;
      const want = phase === 'warn' ? Math.min(1, Math.max(0, since) / 2.5) : phase === 'run' || leaving ? 1 : phase === 'gone' ? Math.max(0, 1 - goneFor / 8) : 0;
      dark += (want - dark) * Math.min(1, dt * 4);
      rumble = phase === 'run' || leaving ? 0.32 : phase === 'warn' ? 0.08 * (t?.u ?? 0) : 0;
      // The chasm opens right behind the funnel.
      cut.value = phase === 'run' ? t!.along : phase === 'gone' ? rl.total + 1 : -1;
      // The path: on from the warning until it's passed.
      const pathOn = phase === 'warn' ? Math.min(1, since * 2) : phase === 'run' ? 1 : 0;
      const pu = pathMat.uniforms;
      pu.uTime.value = f.time; pu.uFrom.value = phase === 'run' ? t!.along : -1;
      pu.uOpacity.value = pathOn * (0.75 + 0.25 * Math.sin(f.time * 9));
      // The cloud.
      cloud.position.y = dark > 0.01 ? 0 : PARK;
      for (const c of cloudSprites) {
        c.a += dt * 0.12;
        c.s.position.set(Math.cos(c.a) * c.r - 4, c.y, Math.sin(c.a) * c.r * 0.7 - 4);
        c.s.scale.setScalar(c.size);
        (c.s.material as THREE.SpriteMaterial).opacity = 0.75 * dark;
      }
      // The funnel: drops out of the cloud over the warning, then runs.
      const show = phase === 'warn' || phase === 'run' || leaving;
      funnel.position.y = PARK;
      if (show && t) {
        // Down out of the cloud over the warning, then full size until it's gone off screen.
        const drop = phase === 'warn' ? Math.min(1, Math.max(0, (t.u - 0.15) / 0.85)) : 1;
        const fa = phase === 'warn' ? 0 : Math.max(t.along, runAlong);
        funnel.position.set(rl.x0 + rl.ux * fa, 0, rl.z0 + rl.uz * fa);
        const lean = phase === 'warn' ? 0.05 : 0.12;
        funnel.rotation.set(Math.sin(f.time * 0.9) * lean * rl.uz, 0, -Math.sin(f.time * 0.9) * lean * rl.ux);
        const s = 0.45 + 0.55 * drop;
        for (const [i, m] of shells.entries()) {
          m.scale.set(s, drop, s); m.position.y = H * (1 - drop);
          const tex = (m.material as THREE.MeshBasicMaterial).map!;
          tex.offset.x = f.time * (i ? 0.9 : 1.4); tex.offset.y = -f.time * 0.25;
          (m.material as THREE.MeshBasicMaterial).opacity = (i ? 0.55 : 0.9) * Math.min(1, drop * 1.5);
        }
        puffs.forEach((p, i) => {
          const u = i / puffN, y = u * H, ang = f.time * (5 - u * 3) + i * 2.399;
          const rad = (0.6 + u * u * 6.5) * s;
          p.position.set(Math.cos(ang) * rad, H * (1 - drop) + y * drop, Math.sin(ang) * rad);
          p.scale.setScalar((1.6 + u * 6) * s);
          (p.material as THREE.SpriteMaterial).opacity = (0.35 + 0.25 * (1 - u)) * drop;
        });
        skirt.forEach((p, i) => {
          const ang = f.time * 3.2 + (i / skirtN) * Math.PI * 2, rad = 1.8 + 1.4 * Math.sin(f.time * 2 + i);
          p.position.set(Math.cos(ang) * rad, 0.5 + 0.4 * Math.sin(i + f.time * 4), Math.sin(ang) * rad);
          p.scale.setScalar(3 + 1.5 * Math.sin(i * 1.7 + f.time));
          (p.material as THREE.SpriteMaterial).opacity = (phase === 'warn' ? 0.45 * drop * drop : 0.5);
        });
        bits.forEach((b, i) => {
          const u = (i / bitN + f.time * 0.07) % 1, ang = f.time * (6 - u * 3) + i * 1.7, rad = (1.4 + u * 6) * s;
          b.position.set(Math.cos(ang) * rad, H * (1 - drop) + u * 15 * drop, Math.sin(ang) * rad);
          b.rotation.set(f.time * 3 + i, f.time * 5 + i * 2, 0);
          b.visible = drop > 0.6;
        });
      }
      // What's on the path: gone as the funnel gets there (cover goes with its box in the sim), back for a new game.
      const stage = f.arena?.rift?.stage ?? 0;
      const fx = t?.x ?? 0, fz = t?.z ?? 0, along = phase === 'run' ? t!.along : phase === 'gone' ? Infinity : -Infinity;
      for (const d of doomed) {
        const gone = d.fate !== undefined ? stage > d.fate : along >= d.along - 1.2;
        if (gone && !d.gone && phase === 'run' && f.tick !== last) burst(d, fx, fz);
        d.gone = gone;
        d.obj.visible = !gone;
      }
      last = f.tick;
      // Debris: sucked round the funnel and up, then flung out to fall.
      for (let i = chunks.length - 1; i >= 0; i--) {
        const c = chunks[i];
        c.t += dt;
        if (!c.free) {
          c.a += dt * (4 + 6 / c.r);
          c.r += (2.4 - c.r) * Math.min(1, dt * 2.2);
          c.y += dt * (5 + c.t * 4);
          c.x = fx + Math.cos(c.a) * c.r; c.z = fz + Math.sin(c.a) * c.r;
          if (c.t > 1.1 + Math.random() * 0.4 || phase !== 'run') {
            c.free = true;
            const sp = 9 + Math.random() * 7;
            c.vx = -Math.sin(c.a) * sp + Math.cos(c.a) * 3; c.vz = Math.cos(c.a) * sp + Math.sin(c.a) * 3; c.vy = 2 + Math.random() * 4;
          }
        } else {
          c.vy -= 14 * dt;
          c.x += c.vx * dt; c.z += c.vz * dt; c.y += c.vy * dt;
        }
        c.m.position.set(c.x, c.y, c.z);
        c.m.rotation.x += c.spin.x * dt; c.m.rotation.y += c.spin.y * dt; c.m.rotation.z += c.spin.z * dt;
        if (c.t > 6 || c.y < -DEPTH) {
          group.remove(c.m); (c.m.material as THREE.Material).dispose();
          chunks.splice(i, 1);
        }
      }
    },
  };
}
export type TornadoFx = ReturnType<typeof tornadoFx>;
