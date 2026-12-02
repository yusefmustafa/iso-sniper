import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { SKY_TAIL, SKY_WING, type Swept } from '../../sim/maps';
import { canvasTex, glowSprite, Kit, lightPool, rng } from './kit';
import type { ThemeFn } from './theme';

/**
 * Airplane: fighting on top of a jet in flight, at night (yusef 2026-12-02), high over a moonlit
 * sea of cloud. The fuselage is the long lane, the swept wings the flanks, the tail fin the big
 * cover at the back. Clouds rush by below with lightning deep inside them, contrails stream off
 * the engines, the cabin windows glow, nav lights and strobes blink at the tips.
 * The plane stays put in the sim: the sky moves. With five or six players the sim's plane is
 * bigger (MapDef big), so the airframe is drawn scaled to match.
 */

const HULL = 0xeef0f2, LIVERY = 0xc8302a, LIVERY2 = 0x1e2a4a;
const SPEED = 34; // how fast the cloud tops go by

/** A superellipse fuselage section: half width hw, half height hh, top at `top`. */
function loft(sections: { x: number; hw: number; hh: number; top: number }[], n = 6, seg = 40): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  for (const s of sections) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      const z = s.hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
      const y = s.top - s.hh + s.hh * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n);
      pos.push(s.x, y, z);
    }
  }
  for (let j = 0; j + 1 < sections.length; j++) for (let i = 0; i < seg; i++) {
    const a = j * seg + i, b = j * seg + (i + 1) % seg, c = a + seg, d = b + seg;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function fuselageSections() {
  const out: { x: number; hw: number; hh: number; top: number }[] = [];
  const HW = 3.1, HH = 2.6;
  for (let x = -25.5; x <= 22.6; x += 0.5) {
    let hw = HW, hh = HH, top = 0;
    if (x > 15.5) { const t = Math.min(1, (x - 15.5) / 7.1); hw = HW * Math.sqrt(Math.max(0.0004, 1 - t * t)); hh = HH * Math.pow(hw / HW, 0.75); top = -(Math.max(0, x - 20.4) ** 2) * 0.45; }
    if (x < -20) { const t = Math.min(1, (-20 - x) / 5.5); hw = HW * (1 - t * 0.82); hh = HH * (1 - t * 0.86); top = -t * 0.25; }
    out.push({ x, hw, hh, top });
  }
  return out;
}

/** A flat slab from a planform (x, z) outline, top surface at y = 0, `t` thick. */
function slab(pts: [number, number][], t: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.08, bevelSegments: 2 });
  g.rotateX(-Math.PI / 2); // shape y -> -z... extruded along +y
  g.translate(0, -t - 0.05, 0);
  return g;
}

/** The swept outline the sim walks on, with a sliver of rim so you never see your feet over air. */
function sweptOutline(w: Swept, s: number, rootIn = 0.4): [number, number][] {
  const p: [number, number][] = [[w.lead0 + 0.15, w.z0 - rootIn], [w.lead1 + 0.12, w.z1 + 0.12], [w.trail1 - 0.12, w.z1 + 0.12], [w.trail0 - 0.15, w.z0 - rootIn]];
  return p.map(([x, z]) => [x, s * z] as [number, number]);
}

function cargoCase(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const c = r() < 0.5 ? 0x9aa0a8 : 0x3a4048;
  k.box(b.x, 0, b.z, b.w, b.h, b.d, c, { mat: 'metal' });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(b.x + sx * (b.w / 2 - 0.05), 0, b.z + sz * (b.d / 2 - 0.05), 0.12, b.h + 0.01, 0.12, 0x2a2e34, { mat: 'metal' });
  k.box(b.x, b.h * 0.5, b.z, b.w + 0.02, 0.06, b.d + 0.02, 0x2a2e34, { mat: 'metal' });
  // Ratchet straps down to the skin.
  for (const dx of [-0.25, 0.25]) k.box(b.x + dx * b.w, 0, b.z, 0.07, b.h + 0.02, b.d + 0.4, 0xe8a020, { mat: 'satin' });
  k.box(b.x, b.h, b.z, b.w * 0.3, 0.05, 0.12, 0xd8d8d8, { mat: 'metal' });
}

export const skyjack: ThemeFn = (ctx) => {
  const { group, low } = ctx;
  const sc = ctx.arena.width / 44; // the sim's plane grows for five or six players
  const frame = ctx.sub();
  frame.obj.scale.setScalar(sc);
  const kit = frame.kit; // the airframe, drawn at four-player size and scaled

  // The airframe.
  kit.part(loft(fuselageSections()), HULL, 0, 0, 0, { mat: 'satin' });
  for (const s of [-1, 1]) {
    kit.part(slab(sweptOutline(SKY_WING, s), 0.42), 0xe2e4e6, 0, 0, 0, { mat: 'satin' });
    kit.part(slab(sweptOutline(SKY_TAIL, s), 0.3), 0xe2e4e6, 0, 0, 0, { mat: 'satin' });
    // Flap and aileron seams, a walkway "no step" line, the wing-to-body fairing.
    kit.at(-4.3, 0.005, s * 8.4, 0, () => kit.box(0, 0, 0, 0.04, 0.008, 12.2, 0xa8acb0, { mat: 'satin', shadow: false, ry: -s * 0.31 }));
    kit.box(-4.6, 0.002, s * 12.4, 2.2, 0.008, 0.04, 0xa8acb0, { mat: 'satin', shadow: false });
    kit.box(1.8, -0.4, s * 2.75, 9.4, 0.4, 0.5, 0xdcdee0, { mat: 'satin' });
    kit.at(2.0, 0.006, s * 8.3, 0, () => kit.box(0, 0, 0, 0.08, 0.008, 13.4, LIVERY, { mat: 'satin', shadow: false, ry: -s * 0.57 }));
    // Wingtip winglets, below the walking surface so they never trip a shot (visual only).
    kit.at(-4.4, -0.5, s * 14.4, 0, () => kit.box(0, 0, 0, 6.6, 0.35, 0.18, LIVERY2, { mat: 'satin' }));
    // Underwing engines (visual): nacelles hung below, out where the contrails start.
    kit.rod(2.4, -2.2, s * 9.0, 0.95, 4.4, 0xd8dadc, { seg: 20, mat: 'metal' });
    kit.part(new THREE.CylinderGeometry(0.85, 0.85, 0.05, 20), 0x1a1a1e, 4.62, -2.2, s * 9.0, { rz: Math.PI / 2 });
    kit.box(2.6, -1.3, s * 9.0, 2.6, 0.9, 0.24, 0xc8cacc, { mat: 'metal' });
  }
  // Livery: the cheat line and window rows down the sides, the cockpit.
  for (const s of [-1, 1]) {
    kit.box(-2, -1.5, s * 3.06, 36, 0.32, 0.04, LIVERY, { mat: 'satin', shadow: false });
    kit.box(-2, -1.12, s * 3.06, 36, 0.08, 0.04, LIVERY2, { mat: 'satin', shadow: false });
    for (let x = -18; x < 14.5; x += 0.9) if (Math.abs(x - 2) > 4.2) kit.box(x, -0.9, s * 3.0, 0.2, 0.3, 0.1, 0xffd890, { mat: 'glow', shadow: false }); // lit cabin windows
    kit.box(19.4, -0.72, s * 1.56, 1.2, 0.42, 0.08, 0x6ab8ff, { mat: 'glow', shadow: false, ry: s * 0.42 }); // the cockpit's instrument glow
    kit.box(2.4, -2.6, s * 3.06, 1.0, 1.7, 0.05, 0xd0d2d4, { mat: 'satin', shadow: false }); // a door outline
  }
  // Panel lines and hatches on the crown, and the anti-slip walkway down the spine.
  for (let x = -19; x < 16; x += 2.6) kit.box(x, 0.002, 0, 0.03, 0.006, 4.8, 0xc4c8cc, { mat: 'satin', shadow: false });
  kit.box(-1.8, 0.004, 0, 34, 0.006, 1.1, 0xd4d6d8, { mat: 'rough', shadow: false });
  kit.box(-12.4, 0.006, 1.4, 1.2, 0.008, 0.8, 0x6a6e74, { mat: 'metal', shadow: false });
  kit.box(-12.4, 0.006, -1.4, 1.2, 0.008, 0.8, 0x6a6e74, { mat: 'metal', shadow: false });
  frame.kit.flush();

  // Cover (the sim's boxes, already at this map's size).
  const ck = ctx.kit;
  const seen = new Set<string>();
  const uniq = (bs: Box[]) => bs.filter((b) => { const k = `${b.kind}:${b.x}:${b.z}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const beacons: THREE.Sprite[] = [];
  for (const b of uniq(ctx.boxes('tailfin'))) {
    const s = ctx.sub();
    const fin = new THREE.Shape([new THREE.Vector2(-16.4, 0), new THREE.Vector2(-20.6, 0), new THREE.Vector2(-23.8, 6.4), new THREE.Vector2(-21.4, 6.4)]);
    const g = new THREE.ExtrudeGeometry(fin, { depth: b.d, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 2 });
    const d = b.d / sc;
    g.translate(0, 0, -d / 2);
    s.kit.part(g, LIVERY2, 0, 0, 0, { mat: 'satin' });
    // A big swoosh logo across the fin, the rudder hinge line, and the floodlight on the logo.
    s.kit.at(-20.9, 2.8, 0, 0, () => { for (const sz of [-1, 1]) s.kit.box(0, 0, sz * (d / 2 + 0.09), 3.0, 0.5, 0.02, LIVERY, { mat: 'satin', shadow: false, rz: 1.0 }); });
    s.kit.flush();
    s.obj.scale.setScalar(sc);
    ctx.occluder(s.obj, b, 6.4 * sc);
    const bc = glowSprite(-22.6 * sc, 6.6 * sc, 0, 1.0, 0xffffff, 0); group.add(bc); beacons.push(bc);
    for (const sz of [-1, 1]) group.add(glowSprite(-20.6 * sc, 2.6 * sc, sz * 0.6, 3.2, 0x8ab0ff, 0.22));
  }
  for (const b of uniq(ctx.boxes('dome'))) {
    // A satcom fairing: a long rounded hump that fills its whole footprint (a round dome left
    // invisible corners you bumped into).
    const body = b.h * 0.62, k = (b.h - body) / (b.d / 2);
    ck.box(b.x, 0, b.z, b.w, body, b.d, 0xd8dadc, { mat: 'satin' });
    const g = new THREE.CylinderGeometry(b.d / 2, b.d / 2, b.w, 20, 1, false, 0, Math.PI); g.scale(k, 1, 1); // half round, x up after the turn
    ck.part(g, 0xd8dadc, b.x, body, b.z, { rz: Math.PI / 2, mat: 'satin' });
    ck.box(b.x, -0.02, b.z, b.w + 0.12, 0.06, b.d + 0.12, 0xa8acb0, { mat: 'metal' });
    ck.box(b.x, body * 0.5, b.z, b.w + 0.01, 0.05, b.d + 0.01, 0xa8acb0, { mat: 'metal', shadow: false });
  }
  for (const b of uniq(ctx.boxes('engine'))) {
    // An over-wing engine: pylon and nacelle, fan face forward.
    const kit = ck;
    kit.box(b.x - 0.2, 0, b.z, b.w * 0.6, 0.5, 0.3, 0xc8cacc, { mat: 'metal' });
    kit.rod(b.x, b.h * 0.6, b.z, b.d / 2, b.w, 0xe8eaec, { seg: 20, mat: 'metal' });
    kit.part(new THREE.CylinderGeometry(b.d / 2 - 0.06, b.d / 2 - 0.06, 0.04, 20), 0x1a1a1e, b.x + b.w / 2 + 0.01, b.h * 0.6, b.z, { rz: Math.PI / 2 });
    kit.part(new THREE.ConeGeometry(0.22, 0.4, 12), 0x8a8e94, b.x + b.w / 2 + 0.1, b.h * 0.6, b.z, { rz: -Math.PI / 2, mat: 'metal' });
    kit.part(new THREE.CylinderGeometry(b.d * 0.3, b.d * 0.42, 0.7, 16), 0x6a6e74, b.x - b.w / 2 - 0.3, b.h * 0.6, b.z, { rz: Math.PI / 2, mat: 'metal' });
    kit.box(b.x, b.h * 0.6 + b.d / 2 - 0.02, b.z, b.w * 0.5, 0.04, 0.3, LIVERY, { mat: 'satin', shadow: false });
  }
  for (const b of uniq(ctx.boxes('antenna'))) {
    // An avionics cabinet with the antenna mast on top: solid to the edge of its footprint (a
    // thin mast on a plate used to block a whole square you couldn't see).
    const hc = b.h - 0.15;
    ck.box(b.x, 0, b.z, b.w, hc, b.d, 0x8a9098, { mat: 'metal' });
    for (const y of [0.35, 0.75, 1.1]) ck.box(b.x, y, b.z, b.w + 0.01, 0.03, b.d + 0.01, 0x4a5058, { mat: 'metal', shadow: false });
    ck.box(b.x + b.w / 2 + 0.005, hc * 0.55, b.z, 0.01, 0.18, 0.5, 0x5aff8a, { mat: 'glow', shadow: false });
    ck.box(b.x, hc, b.z, 0.08, 0.7, 0.08, 0x3a3e44, { mat: 'metal' });
    const bc = glowSprite(b.x, hc + 0.75, b.z, 0.9, 0xff2a1a, 0); group.add(bc); beacons.push(bc);
  }
  ctx.boxes('crate').forEach((b, i) => cargoCase(ck, b, 60 + i));

  // Nav lights at the wingtips (red on the left, green on the right), white strobes, a tail light.
  const nav = [glowSprite(-1.1 * sc, -0.2, -14.4 * sc, 1.8, 0xff2a1a), glowSprite(-1.1 * sc, -0.2, 14.4 * sc, 1.8, 0x2aff6a)];
  nav.forEach((n) => group.add(n));
  const strobes = [glowSprite(-7.7 * sc, -0.2, -14.4 * sc, 2.4, 0xffffff, 0), glowSprite(-7.7 * sc, -0.2, 14.4 * sc, 2.4, 0xffffff, 0), glowSprite(-25.3 * sc, -0.4, 0, 1.8, 0xffffff, 0)];
  strobes.forEach((s) => group.add(s));
  // Wing and crown floodlights: soft pools so nobody fights in the dark.
  for (const [x, z, r] of [[-6, 0, 7], [8, 0, 6], [-16, 0, 4], [-1.5, -8.6, 5], [-1.5, 8.6, 5]] as const) group.add(lightPool(x * sc, z * sc, r * sc, 0xc8d8ff, 0.1));

  // The cloud sea below, rushing by: a soft layer and puffy cloud heads standing out of it.
  const cloudTex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#0b1222'; g.fillRect(0, 0, w, h);
    const r = rng(17);
    for (let i = 0; i < 320; i++) {
      const x = r() * w, y = r() * h, rad = 14 + r() * 60;
      for (const [ox, oy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
        const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
        gr.addColorStop(0, `rgba(100,120,170,${0.18 + r() * 0.22})`); gr.addColorStop(1, 'rgba(150,170,215,0)');
        g.fillStyle = gr; g.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
      }
    }
  });
  cloudTex.wrapS = cloudTex.wrapT = THREE.RepeatWrapping;
  cloudTex.repeat.set(4, 2);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(420, 220), new THREE.MeshStandardMaterial({ map: cloudTex, roughness: 1 }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = -46;
  group.add(sea);

  const world = new THREE.Group(); // tilts gently: the plane banking through the air
  group.add(world);
  const puffMat = new THREE.MeshStandardMaterial({ color: 0x3e4c6c, roughness: 1, emissive: 0x0c1222, emissiveIntensity: 0.5 });
  const puffs: { m: THREE.Object3D; v: number; span: number }[] = [];
  {
    const r = rng(23);
    const n = low ? 14 : 30;
    for (let i = 0; i < n; i++) {
      const c = new THREE.Group();
      const lumps = 5 + (r() * 5 | 0), size = 2.2 + r() * 3.6;
      for (let j = 0; j < lumps; j++) {
        const m = new THREE.Mesh(new THREE.IcosahedronGeometry(size * (0.5 + r() * 0.6), 2), puffMat);
        m.position.set((r() - 0.5) * size * 2.6, (r() - 0.3) * size * 0.6, (r() - 0.5) * size * 1.4);
        m.scale.y = 0.65;
        c.add(m);
      }
      const y = -16 - r() * 24;
      // Keep the near (+x, +z) side under the camera's view of the plane: low and far down.
      const z = (r() - 0.5) * 120;
      c.position.set(-140 + r() * 280, y, z);
      world.add(c);
      puffs.push({ m: c, v: SPEED * (0.9 + (y + 16) / 80), span: 280 });
    }
  }

  // Contrails: long soft ribbons off the underwing engines and the wingtips.
  const trailTex = canvasTex(128, 32, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0.0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const v = g.getImageData(0, 0, w, h);
    for (let y = 0; y < h; y++) { const k = Math.sin((y / (h - 1)) * Math.PI); for (let x = 0; x < w; x++) v.data[(y * w + x) * 4 + 3] *= k; }
    g.putImageData(v, 0, 0);
  });
  const trails: THREE.Mesh[] = [];
  for (const [x, y, z, wd, len] of [[0.1, -2.2, -9, 1.6, 60], [0.1, -2.2, 9, 1.6, 60], [-7.8, -0.25, -14.4, 0.5, 34], [-7.8, -0.25, 14.4, 0.5, 34]] as const) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, wd), new THREE.MeshBasicMaterial({ map: trailTex.clone(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.9 }));
    (m.material as THREE.MeshBasicMaterial).map!.needsUpdate = true;
    m.rotation.x = -Math.PI / 2;
    m.position.set(x * sc - len / 2, y, z * sc);
    group.add(m); trails.push(m);
  }
  // A heat shimmer of exhaust right behind the engine nozzles.
  const exhaust: THREE.Sprite[] = [];
  for (const z of [-9, 9]) { const s = glowSprite(-0.4 * sc, -2.2, z * sc, 1.6, 0xffb070, 0.45); group.add(s); exhaust.push(s); }
  // The moon's glow on the cloud tops, and lightning flickering deep in the clouds.
  const moon = glowSprite(-60, -44, -70, 120, 0xa8c0ff, 0.35); group.add(moon);
  const bolts = [glowSprite(-50, -40, 40, 40, 0xc8d8ff, 0), glowSprite(70, -42, -30, 46, 0xc8d8ff, 0)];
  bolts.forEach((b) => group.add(b));
  const boltAt = [3.2, 7.9];

  // Wind streaks whipping over the skin.
  const streaks: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; x: number; y: number; z: number; v: number }[] = [];
  { const r = rng(91); for (let i = 0; i < (low ? 10 : 24); i++) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
    const m = new THREE.Mesh(new THREE.BoxGeometry(3 + r() * 5, 0.025, 0.025), mat);
    group.add(m);
    streaks.push({ m, mat, x: -30 + r() * 60, y: 0.4 + r() * 3, z: -15 + r() * 30, v: 40 + r() * 25 });
  } }

  let scroll = 0;
  return {
    // Night: moonlight from high on the left, a cool sky fill. Bright enough to read every player.
    look: { bg: 0x080d1c, fog: [0x0c1428, 70, 220], hemi: [0x8ea6e0, 0x283044, 1.0], sun: [0xc8d8ff, 1.75], sunPos: [-14, 32, 10], exposure: 1.05 },
    update: (f) => {
      const t = f.time;
      scroll += f.dt * SPEED;
      cloudTex.offset.x = (scroll / 105) % 1;
      world.rotation.x = Math.sin(t * 0.23) * 0.018;
      world.position.y = Math.sin(t * 0.41) * 0.5;
      for (const p of puffs) {
        p.m.position.x -= p.v * f.dt;
        if (p.m.position.x < -140) p.m.position.x += p.span;
      }
      for (const s of streaks) {
        s.x -= s.v * f.dt;
        if (s.x < -34) s.x = 30 + Math.random() * 8;
        s.m.position.set(s.x, s.y, s.z);
        s.mat.opacity = 0.18 * Math.min(1, Math.max(0, (30 - s.x) / 8)) * Math.min(1, Math.max(0, (s.x + 34) / 8));
      }
      trails.forEach((m, i) => { m.position.y += Math.sin(t * 3 + i) * 0.002; (m.material as THREE.MeshBasicMaterial).opacity = 0.32 + Math.sin(t * 5.3 + i * 2) * 0.08; });
      bolts.forEach((b, i) => {
        if (t > boltAt[i]) boltAt[i] = t + 4 + ((Math.sin(t * 12.9898 + i * 78.233) * 43758.5453) % 1 + 1) % 1 * 7;
        const u = boltAt[i] - t; // a double flicker just before each new wait
        (b.material as THREE.SpriteMaterial).opacity = u > 3.85 ? 0.8 : u > 3.75 ? 0.1 : u > 3.62 ? 0.6 : 0;
      });
      for (const e of exhaust) e.scale.setScalar(1.4 + Math.sin(t * 31) * 0.15);
      const ph = t % 1.4;
      const flash = ph < 0.06 || (ph > 0.16 && ph < 0.22) ? 1 : 0;
      for (const s of strobes) (s.material as THREE.SpriteMaterial).opacity = flash;
      const beat = (t % 1.1) < 0.35 ? 0.95 : 0;
      for (const b of beacons) (b.material as THREE.SpriteMaterial).opacity = beat;
      for (const n of nav) (n.material as THREE.SpriteMaterial).opacity = 0.85 + Math.sin(t * 2) * 0.1;
    },
  };
};
