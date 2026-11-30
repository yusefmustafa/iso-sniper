import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, rng, speckle, tickWind, windMat } from './kit';
import type { ThemeFn } from './theme';

/**
 * Highrise: the roof of a skyscraper on a clear, windy day. A helipad in the middle, a
 * stairwell, a water tower, humming air-con units. Around it, the city drops away: towers,
 * clouds sliding by below, a tower crane swinging its load, a helicopter circling.
 */

function stairHouse(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, b.h, b.d, 0xa89c8a, { mat: 'rough' });
  k.box(b.x, b.h, b.z, b.w + 0.3, 0.14, b.d + 0.3, 0x6a6e74, { mat: 'satin' });
  // Bricks: darker courses.
  for (let y = 0.25; y < b.h; y += 0.25) k.box(b.x, y, b.z, b.w + 0.01, 0.02, b.d + 0.01, 0x8e8272, { mat: 'rough' });
  // A steel door on the side facing the middle, a wall lamp over it.
  const sx = b.x < 0 ? 1 : -1;
  k.box(b.x + sx * (b.w / 2 + 0.01), 0, b.z, 0.04, 2.1, 1.0, 0x5a6a7a, { mat: 'metal' });
  k.box(b.x + sx * (b.w / 2 + 0.03), 1.0, b.z + 0.38, 0.04, 0.06, 0.12, 0xd8d8d8, { mat: 'metal' });
  k.box(b.x + sx * (b.w / 2 + 0.06), 2.3, b.z, 0.12, 0.12, 0.3, 0xfff0c0, { mat: 'glow' });
  k.cyl(b.x - sx * b.w * 0.25, b.h + 0.14, b.z - b.d * 0.25, 0.12, 0.8, 0x8a8e94, { mat: 'metal' });
  k.cyl(b.x - sx * b.w * 0.25, b.h + 0.94, b.z - b.d * 0.25, 0.2, 0.12, 0x8a8e94, { mat: 'metal' });
}

function acUnit(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, 0.12, b.d, 0x4a4e54, { mat: 'metal' });
  k.box(b.x, 0.12, b.z, b.w - 0.04, b.h - 0.14, b.d - 0.04, 0xc8ccd0, { mat: 'satin' });
  // Grille slats down the sides.
  const along = b.w >= b.d;
  const n = 7;
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1) - 0.5) * 0.8;
    if (along) for (const s of [-1, 1]) k.box(b.x + t * b.w, 0.3, b.z + s * (b.d / 2 - 0.01), 0.04, b.h - 0.5, 0.02, 0x8a8e94, { mat: 'metal' });
    else for (const s of [-1, 1]) k.box(b.x + s * (b.w / 2 - 0.01), 0.3, b.z + t * b.d, 0.02, b.h - 0.5, 0.04, 0x8a8e94, { mat: 'metal' });
  }
}

function fanBlades(): THREE.Group {
  const g = new THREE.Group();
  const k = new Kit(g);
  k.cyl(0, 0, 0, 0.08, 0.04, 0x2a2a2a, { mat: 'metal' });
  for (let i = 0; i < 4; i++) k.atR(0, 0.02, 0, 0, (i / 4) * Math.PI * 2, 0, () => k.box(0.2, 0, 0, 0.34, 0.015, 0.12, 0x3a3e44, { mat: 'metal', rx: 0.3 }));
  k.flush();
  return g;
}

function duct(k: Kit, b: Box) {
  const alongX = b.w >= b.d, len = Math.max(b.w, b.d), t = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, alongX ? 0 : Math.PI / 2, () => {
    k.box(0, 0.12, 0, len, b.h - 0.12, t, 0xb4b8bc, { mat: 'metal' });
    for (let x = -len / 2 + 0.6; x < len / 2; x += 1.2) k.box(x, 0.1, 0, 0.06, b.h - 0.08, t + 0.04, 0x8a8e94, { mat: 'metal' });
    for (let x = -len / 2 + 0.8; x < len / 2; x += 2.0) k.box(x, 0, 0, 0.1, 0.12, t + 0.1, 0x4a4e54, { mat: 'metal' });
  });
}

function waterTower(k: Kit, b: Box) {
  const r = b.w * 0.5;
  // Steel legs and cross braces up to the tank (the cover box is the base platform).
  k.box(b.x, 0, b.z, b.w, 0.5, b.d, 0x5a5e64, { mat: 'metal' });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(b.x + sx * r * 0.75, 0.5, b.z + sz * r * 0.75, 0.14, 2.4, 0.14, 0x3a3e44, { mat: 'metal' });
  k.box(b.x, 1.7, b.z, b.w * 0.8, 0.08, 0.08, 0x3a3e44, { mat: 'metal', ry: Math.PI / 4 });
  k.box(b.x, 1.7, b.z, b.w * 0.8, 0.08, 0.08, 0x3a3e44, { mat: 'metal', ry: -Math.PI / 4 });
  // The wooden tank with steel hoops and a cone roof.
  k.cyl(b.x, 2.9, b.z, r, 2.4, 0x8a6440, { seg: 22, mat: 'rough' });
  for (const y of [3.2, 3.9, 4.6]) k.cyl(b.x, y, b.z, r + 0.03, 0.06, 0x3a3e44, { seg: 22, mat: 'metal' });
  k.cone(b.x, 5.3, b.z, r + 0.15, 1.1, 0x5a4a3a, { seg: 22, mat: 'rough' });
  k.box(b.x + r * 0.9, 0.5, b.z, 0.05, 4.8, 0.4, 0x6a6e74, { mat: 'metal' }); // ladder rails
}

function dish(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w * 0.7, 0.2, b.d * 0.7, 0x4a4e54, { mat: 'metal' });
  k.cyl(b.x, 0.2, b.z, 0.08, 0.8, 0x8a8e94, { mat: 'metal' });
  const g = new THREE.SphereGeometry(0.75, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.32);
  k.part(g, 0xe8e8e8, b.x, 1.5, b.z, { rx: -1.0, ry: b.x < 0 ? -0.6 : 2.5, mat: 'satin' });
  k.box(b.x, 1.2, b.z, 0.05, 0.6, 0.05, 0x6a6e74, { mat: 'metal', rx: -0.6 });
}

export const highrise: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const r = rng(51);

  // Roof: pale membrane in big panels, gravel strips, the helipad painted in the middle.
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0xb8b6b0, [{ color: 0xa4a29c, n: 3000, size: [0.6, 2], alpha: 0.5 }, { color: 0xcac8c2, n: 2000, size: [0.6, 1.6], alpha: 0.5 }], 21);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    g.strokeStyle = css(0x96948e, 0.7); g.lineWidth = 2;
    for (let x = -hx; x <= hx; x += 4) { g.beginPath(); g.moveTo(px(x), 0); g.lineTo(px(x), h); g.stroke(); }
    for (let z = -hz; z <= hz; z += 4) { g.beginPath(); g.moveTo(0, pz(z)); g.lineTo(w, pz(z)); g.stroke(); }
    // Gravel border along the parapet.
    const rr = rng(3);
    for (let i = 0; i < 5000; i++) {
      const edge = rr() * 4 | 0, t = rr();
      const x = edge < 2 ? t * w : edge === 2 ? rr() * px(-hx + 1) : w - rr() * (w - px(hx - 1));
      const y = edge >= 2 ? t * h : edge === 0 ? rr() * pz(-hz + 1) : h - rr() * (h - pz(hz - 1));
      g.fillStyle = css(rr() < 0.5 ? 0x8a8680 : 0x6a6660, 0.8); g.fillRect(x, y, 2, 2);
    }
    // Helipad.
    const cx = px(0), cy = pz(0), R = (6.2 / W) * w;
    g.fillStyle = css(0x4a5058); g.beginPath(); g.ellipse(cx, cy, R, R, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = css(0xf2d04a); g.lineWidth = (0.35 / W) * w; g.beginPath(); g.ellipse(cx, cy, R * 0.9, R * 0.9, 0, 0, Math.PI * 2); g.stroke();
    g.fillStyle = css(0xf4f4f0);
    const u = (0.5 / W) * w;
    g.fillRect(cx - 5 * u, cy - 4 * u, 2 * u, 8 * u); g.fillRect(cx + 3 * u, cy - 4 * u, 2 * u, 8 * u); g.fillRect(cx - 3 * u, cy - u, 6 * u, 2 * u);
  });
  group.add(floorMesh(W, D, tex));

  // The building: its walls drop away below the roof, glass bands catching the sky.
  const facade = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#4a5a6e'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) { g.fillStyle = '#8aa8c8'; g.fillRect(0, y + 6, w, 20); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(0, y + 6, w, 4); }
    for (let x = 0; x < w; x += 32) { g.fillStyle = '#3a4656'; g.fillRect(x, 0, 3, h); }
  });
  facade.wrapS = facade.wrapT = THREE.RepeatWrapping;
  const depthDown = 90;
  for (const [w, x, z, ry] of [[W + 1.2, 0, hz + 0.6, 0], [W + 1.2, 0, -hz - 0.6, Math.PI], [D + 1.2, hx + 0.6, 0, Math.PI / 2], [D + 1.2, -hx - 0.6, 0, -Math.PI / 2]] as const) {
    const t = facade.clone(); t.needsUpdate = true; t.repeat.set(w / 4, depthDown / 4);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, depthDown), new THREE.MeshStandardMaterial({ map: t, roughness: 0.35, metalness: 0.3 }));
    m.position.set(x, -depthDown / 2, z);
    m.rotation.y = ry;
    group.add(m);
  }
  // Parapet: a low wall, a coping and a glass rail (low on the near sides so it never hides you).
  for (const [x, z, w, d] of [[0, -hz - 0.3, W + 1.2, 0.6], [0, hz + 0.3, W + 1.2, 0.6], [-hx - 0.3, 0, 0.6, D], [hx + 0.3, 0, 0.6, D]] as const) {
    kit.box(x, 0, z, w, 0.55, d, 0x8e8a82, { mat: 'rough' });
    kit.box(x, 0.55, z, w + 0.05, 0.08, d + 0.05, 0xb4b0a8, { mat: 'satin' });
  }
  const glass = new THREE.MeshStandardMaterial({ color: 0xbfe0f0, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false });
  for (const [x, z, w, d] of [[0, -hz - 0.3, W + 1.2, 0.04], [-hx - 0.3, 0, 0.04, D]] as const) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, d), glass);
    m.position.set(x, 0.63 + 0.45, z);
    group.add(m);
    kit.box(x, 1.53, z, w + (w > 1 ? 0 : 0.06), 0.06, d + (d > 1 ? 0 : 0.06), 0xc8ccd0, { mat: 'metal' });
  }

  // Cover.
  for (const b of ctx.boxes('stairhouse')) { const s = ctx.sub(); stairHouse(s.kit, b); s.kit.flush(); ctx.occluder(s.obj, b, b.h + 1); }
  for (const b of ctx.boxes('watertower')) { const s = ctx.sub(); waterTower(s.kit, b); s.kit.flush(); ctx.occluder(s.obj, { x: b.x, z: b.z, w: 3, d: 3 }, 6.4); }
  const fans: THREE.Group[] = [];
  for (const b of ctx.boxes('ac')) {
    acUnit(kit, b);
    const n = b.w * b.d > 3 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const f = fanBlades();
      const off = n === 1 ? 0 : (i - 0.5) * (b.w >= b.d ? b.w : b.d) * 0.5;
      f.position.set(b.x + (b.w >= b.d ? off : 0), b.h + 0.01, b.z + (b.w >= b.d ? 0 : off));
      kit.cyl(f.position.x, b.h - 0.02, f.position.z, 0.42, 0.04, 0x2a2e34, { seg: 18, mat: 'metal' });
      group.add(f); fans.push(f);
    }
  }
  ctx.boxes('duct', 'ductv').forEach((b) => duct(kit, b));
  ctx.boxes('dish').forEach((b) => dish(kit, b));
  // Small stuff on the roof: vent caps, skylights, a run of solar panels up the back.
  for (let i = 0; i < 10; i++) {
    const x = (r() * 2 - 1) * (hx - 2), z = (r() * 2 - 1) * (hz - 2);
    if (arena.boxes.some((b) => Math.abs(b.x - x) < b.w / 2 + 1 && Math.abs(b.z - z) < b.d / 2 + 1) || Math.hypot(x, z) < 4) continue;
    kit.cyl(x, 0, z, 0.1, 0.35, 0x8a8e94, { mat: 'metal' });
    kit.cone(x, 0.35, z, 0.18, 0.12, 0x6a6e74, { mat: 'metal' });
  }
  // Lamps on the helipad rim.
  const padLights: THREE.Sprite[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    kit.cyl(Math.cos(a) * 6.3, 0, Math.sin(a) * 6.3, 0.08, 0.08, 0x3a3e44, { seg: 8 });
    const sp = glowSprite(Math.cos(a) * 6.3, 0.15, Math.sin(a) * 6.3, 0.5, 0x7affa0, 0.6);
    group.add(sp); padLights.push(sp);
  }

  // The city below: towers at all heights, glass glinting, fading into the haze.
  const towerTex = canvasTex(64, 128, (g, w, h) => {
    g.fillStyle = '#6a7a8e'; g.fillRect(0, 0, w, h);
    for (let y = 2; y < h; y += 6) { g.fillStyle = 'rgba(170,200,230,0.9)'; g.fillRect(0, y, w, 3); }
    for (let x = 0; x < w; x += 8) { g.fillStyle = 'rgba(60,70,84,0.9)'; g.fillRect(x, 0, 1, h); }
  });
  towerTex.wrapS = towerTex.wrapT = THREE.RepeatWrapping;
  const blink: THREE.Sprite[] = [];
  for (let i = 0; i < (low ? 40 : 70); i++) {
    const a = r() * Math.PI * 2, d = 32 + r() * 60;
    const x = Math.cos(a) * d * 1.2, z = Math.sin(a) * d;
    const nearCam = x + z > 30;
    const top = nearCam ? -14 - r() * 40 : -30 + r() * (r() < 0.25 ? 52 : 30);
    const w = 6 + r() * 9, dd = 6 + r() * 9, hgt = top + 100;
    const t = towerTex.clone(); t.needsUpdate = true; t.repeat.set(w / 6, hgt / 6);
    const tint = [0xffffff, 0xe0e8f4, 0xf4ece0, 0xd8e4ec][i % 4];
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, dd), new THREE.MeshStandardMaterial({ map: t, color: tint, roughness: 0.4, metalness: 0.3 }));
    m.position.set(x, top - hgt / 2, z);
    group.add(m);
    kit.box(x, top, z, w * 0.4, 1.2, dd * 0.4, 0x8a8e94, { mat: 'metal', shadow: false });
    if (top > -8) { const s = glowSprite(x, top + 4, z, 1.4, 0xff3030, 0.9); kit.box(x, top + 1.2, z, 0.15, 3, 0.15, 0x4a4e54, { shadow: false }); group.add(s); blink.push(s); }
  }
  // Clouds drifting below and level with the roof.
  const cloudTex = canvasTex(128, 64, (g, w, h) => {
    for (let i = 0; i < 9; i++) {
      const x = 20 + (i / 8) * 88, y = 36 + Math.sin(i * 1.7) * 8, rr = 14 + Math.sin(i * 2.3) * 6;
      const gr = g.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    }
  });
  const clouds = Array.from({ length: low ? 8 : 14 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.85, depthWrite: false, fog: true }));
    const big = 18 + r() * 22;
    s.scale.set(big, big * 0.5, 1);
    s.position.set(-90 + r() * 180, -18 - r() * 30 + (i % 3 === 0 ? 14 : 0), -90 + r() * 180);
    group.add(s);
    return { s, v: 1.2 + r() * 1.5 };
  });

  // A tower crane on the next building up the back, its load swinging.
  const crane = new THREE.Group();
  {
    const k = new Kit(crane);
    for (let y = 0; y < 48; y += 2) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.box(sx * 0.8, y - 40, sz * 0.8, 0.12, 2, 0.12, 0xe8b830, { mat: 'satin', shadow: false });
      k.box(0, y - 40, 0.8, 1.6, 0.08, 0.08, 0xe8b830, { mat: 'satin', shadow: false, rx: 0.9 });
    }
    k.flush();
    crane.position.set(-hx - 16, 0, -hz - 14);
    group.add(crane);
  }
  const jib = new THREE.Group();
  {
    const k = new Kit(jib);
    k.box(10, 0, 0, 26, 0.9, 0.9, 0xe8b830, { mat: 'satin', shadow: false });
    k.box(-5, 0, 0, 8, 0.7, 0.8, 0xe8b830, { mat: 'satin', shadow: false });
    k.box(-7.5, -1.6, 0, 2.4, 1.6, 1.6, 0x8a8e94, { mat: 'rough', shadow: false });
    k.box(0, 0.9, 0, 1.6, 2.4, 1.6, 0xe8b830, { mat: 'satin', shadow: false });
    k.box(0.6, 0.2, 0.9, 1.2, 1, 0.05, 0x2a3a4a, { mat: 'glossy', shadow: false });
    k.flush();
    jib.position.set(0, 8, 0);
    crane.add(jib);
  }
  const cable = new THREE.Group();
  {
    const k = new Kit(cable);
    k.box(0, -9, 0, 0.06, 9, 0.06, 0x2a2a2a, { shadow: false });
    k.box(0, -9.8, 0, 3.4, 0.8, 1.2, 0xc04a2a, { mat: 'satin', shadow: false }); // a bundle of steel beams
    k.flush();
    cable.position.set(17, 0, 0);
    jib.add(cable);
  }
  const craneLight = glowSprite(-hx - 16, 11.5, -hz - 14, 1.6, 0xff3030, 1);
  group.add(craneLight);

  // A helicopter circling out past the far corner.
  const heli = new THREE.Group();
  const rotor = new THREE.Group();
  {
    const k = new Kit(heli);
    k.sphere(0, 0, 0, 1.2, 0x2a3a5a, { seg: 12, sy: 0.8, mat: 'glossy', shadow: false });
    k.box(-2.4, 0, 0, 3.2, 0.35, 0.3, 0x2a3a5a, { mat: 'glossy', shadow: false });
    k.box(-3.9, 0.3, 0, 0.5, 0.9, 0.08, 0x2a3a5a, { mat: 'glossy', shadow: false });
    k.sphere(0.7, 0.15, 0, 0.75, 0x9ac8e8, { seg: 10, sy: 0.7, mat: 'glossy', shadow: false });
    for (const s of [-1, 1]) k.box(0, -1.05, s * 0.7, 2.4, 0.08, 0.08, 0x3a3e44, { mat: 'metal', shadow: false });
    k.flush();
    const rk = new Kit(rotor);
    rk.box(0, 0, 0, 7, 0.04, 0.25, 0x1a1a1a, { shadow: false });
    rk.box(0, 0, 0, 0.25, 0.04, 7, 0x1a1a1a, { shadow: false });
    rk.flush();
    rotor.position.y = 1.0;
    heli.add(rotor);
    heli.add(glowSprite(-3.9, 0.9, 0, 0.8, 0xff3030, 0.9));
    group.add(heli);
  }
  // A flag on the stairwell roof.
  const flagMat = windMat('satin', 0.25, 4);
  {
    const st = ctx.boxes('stairhouse')[0];
    if (st) {
      kit.box(st.x, st.h + 0.14, st.z + st.d / 2 - 0.2, 0.05, 2.4, 0.05, 0xd8d8d8, { mat: 'metal' });
      const fk = ctx.sub();
      fk.kit.box(st.x + 0.5, st.h + 1.8, st.z + st.d / 2 - 0.2, 1.0, 0.6, 0.02, 0x2f6fb8, { mat: flagMat, shadow: false });
      fk.kit.flush();
    }
  }

  return {
    look: { bg: 0x9cc6e8, fog: [0xa8cce8, 60, 150], hemi: [0xe8f4ff, 0x5a6470, 1.3], sun: [0xfff4e4, 2.8], sunPos: [-12, 30, 10], exposure: 1.02, fpsBg: 0x9cc6e8 },
    update: (f) => {
      tickWind(f.time);
      for (const fan of fans) fan.rotation.y = f.time * 9;
      for (const c of clouds) { c.s.position.x += c.v * f.dt; if (c.s.position.x > 100) c.s.position.x = -100; }
      jib.rotation.y = Math.sin(f.time * 0.08) * 0.9 + 0.4;
      cable.rotation.z = Math.sin(f.time * 0.9) * 0.08;
      cable.rotation.x = Math.sin(f.time * 0.7 + 1) * 0.06;
      const on = Math.sin(f.time * 3) > 0.6;
      (craneLight.material as THREE.SpriteMaterial).opacity = on ? 1 : 0.1;
      for (const s of blink) (s.material as THREE.SpriteMaterial).opacity = on ? 0.95 : 0.1;
      padLights.forEach((s, i) => { (s.material as THREE.SpriteMaterial).opacity = 0.35 + 0.5 * Math.max(0, Math.sin(f.time * 3 - i * 0.52)); });
      const a = f.time * 0.12;
      heli.position.set(-hx - 18 + Math.cos(a) * 26, 14 + Math.sin(f.time * 0.5) * 1.5, -hz - 16 + Math.sin(a) * 18);
      heli.rotation.y = -a - Math.PI / 2;
      heli.rotation.z = 0.12;
      rotor.rotation.y = f.time * 30;
    },
  };
};

