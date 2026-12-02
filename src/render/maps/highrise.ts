import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { moverAt, moverPhase } from '../../sim/arena';
import { HELI } from '../../sim/maps';
import { canvasTex, css, floorMesh, glowSprite, Kit, rng, softGlow, speckle, tickWind, windMat } from './kit';
import type { ThemeFn } from './theme';

/**
 * Highrise: the roof of a skyscraper on a clear, windy day. A helipad in the middle, a
 * stairwell, a water tower, humming air-con units. Around it, the city drops away: towers,
 * clouds sliding by below, a helicopter circling. Twenty seconds into each round it loses its tail
 * rotor, spirals in smoking and crash-lands on the helipad; the burning wreck is cover in the
 * middle for the rest of the round (yusef 2026-12-02, replacing the tower crane).
 */

const HELI_BODY = 0x2a3a5a, HELI_STRIPE = 0xe8e8e4, HELI_GLASS = 0x9ac8e8, HELI_DARK = 0x2a2e34;

/** The helicopter in the air: a light utility chopper, nose along +x. */
function helicopter(): { obj: THREE.Group; rotor: THREE.Group; tail: THREE.Group } {
  const obj = new THREE.Group();
  const k = new Kit(obj);
  k.sphere(0, 0, 0, 1.3, HELI_BODY, { seg: 14, sy: 0.78, mat: 'glossy', shadow: false });
  k.box(0.1, -0.15, 0, 1.6, 0.18, 1.6, HELI_STRIPE, { mat: 'satin', shadow: false }); // a white band round the cabin
  k.sphere(0.75, 0.15, 0, 0.8, HELI_GLASS, { seg: 12, sy: 0.7, mat: 'glossy', shadow: false });
  k.box(-2.5, 0.1, 0, 3.2, 0.36, 0.32, HELI_BODY, { mat: 'glossy', shadow: false }); // tail boom
  k.box(-4.0, 0.45, 0, 0.55, 1.0, 0.08, HELI_BODY, { mat: 'glossy', shadow: false }); // fin
  k.box(-0.1, 0.95, 0, 1.1, 0.35, 0.7, HELI_DARK, { mat: 'metal', shadow: false }); // engine hump
  for (const sz of [-1, 1]) {
    k.box(0, -1.08, sz * 0.75, 2.6, 0.08, 0.08, 0x3a3e44, { mat: 'metal', shadow: false }); // skids
    for (const sx of [-0.6, 0.6]) k.box(sx, -0.85, sz * 0.62, 0.06, 0.45, 0.06, 0x3a3e44, { mat: 'metal', shadow: false });
  }
  k.flush();
  const rotor = new THREE.Group();
  const rk = new Kit(rotor);
  for (let i = 0; i < 4; i++) rk.box(0, 0, 0, 7.4, 0.04, 0.24, 0x1a1a1a, { ry: (i * Math.PI) / 4, shadow: false });
  rk.flush();
  rotor.position.y = 1.2;
  obj.add(rotor);
  const tail = new THREE.Group();
  const tk = new Kit(tail);
  tk.box(0, 0, 0, 1.1, 0.12, 0.03, 0x1a1a1a, { shadow: false });
  tk.box(0, 0, 0, 0.12, 1.1, 0.03, 0x1a1a1a, { shadow: false });
  tk.flush();
  tail.position.set(-4.0, 0.5, 0.12);
  obj.add(tail);
  obj.add(glowSprite(-4.2, 1.0, 0, 0.8, 0xff3030, 0.9));
  return { obj, rotor, tail };
}

/**
 * The wreck: the same chopper rolled onto its side across the pad, crumpled, its tail boom
 * snapped off short, rotor blades bent down to the ground all round. It all stays inside the
 * HELI.size square that blocks you (and shots), so what looks solid is solid.
 */
function heliWreck(k: Kit) {
  const S = HELI.size / 2;
  k.at(0, 0, 0, Math.PI / 4, () => {
    // The cabin on its side, nose down a little, the belly toward the camera.
    k.atR(0, 1.05, 0, 1.35, 0, -0.18, () => {
      k.sphere(0, 0, 0, 1.3, HELI_BODY, { seg: 14, sy: 0.78, mat: 'glossy' });
      k.box(0.1, -0.15, 0, 1.75, 0.2, 1.75, HELI_STRIPE, { mat: 'satin' });
      k.sphere(0.8, 0.12, 0, 0.8, 0x5a7488, { seg: 10, sy: 0.66, mat: 'glossy' }); // the canopy, cracked and sooty
      k.box(-0.1, 1.0, 0, 1.0, 0.3, 0.6, 0x4a5262, { mat: 'metal' });
    });
    k.box(-1.6, 0.35, 0.1, 1.5, 0.34, 0.3, HELI_BODY, { mat: 'glossy', ry: 0.25 }); // the stub of the tail boom
    k.box(-2.25, 0.3, 0.3, 0.12, 0.4, 0.4, 0x1a1a1a, { mat: 'rough' }); // its torn end
    // Skids sticking up out of the far side, one bent.
    k.box(0.1, 1.9, -0.2, 2.2, 0.08, 0.08, 0x3a3e44, { mat: 'metal', rz: 0.15 });
    k.box(0.2, 1.4, -0.75, 2.0, 0.08, 0.08, 0x3a3e44, { mat: 'metal', rz: -0.3 });
  });
  // Rotor blades: bent down from the hub, tips on the pad.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    const L = S * 1.15;
    k.atR(Math.cos(a) * L * 0.42, 0.55, Math.sin(a) * L * 0.42, 0, -a, -0.5 + (i % 2) * 0.15, () => k.box(0, 0, 0, L * 0.9, 0.04, 0.22, 0x1a1a1a, { mat: 'satin' }));
  }
  // Scattered bits at its foot.
  for (const [x, z, w, d] of [[-1.2, 1.1, 0.5, 0.3], [1.3, -0.9, 0.4, 0.4], [0.9, 1.3, 0.6, 0.2]] as const) k.box(x, 0, z, w, 0.12, d, 0x2a2e34, { mat: 'metal', ry: x * 2 });
}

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

  // The helicopter: circling out past the far corner until it comes down (HELI.crash).
  const heli = helicopter();
  group.add(heli.obj);
  // The wreck, in the middle of the pad once it's down; see-through when you're behind it.
  const wk = ctx.sub();
  heliWreck(wk.kit);
  wk.kit.flush();
  const wreck = wk.obj;
  ctx.occluder(wreck, { x: 0, z: 0, w: HELI.size, d: HELI.size }, 2.4);
  wreck.visible = false;
  const scorch = new THREE.Mesh(new THREE.CircleGeometry(3.4, 28), new THREE.MeshBasicMaterial({ map: softGlow(), color: 0x000000, transparent: true, opacity: 0, depthWrite: false }));
  scorch.rotation.x = -Math.PI / 2; scorch.position.y = 0.02;
  group.add(scorch);
  const fires = [[0.3, 0.9, 0.2, 2.6], [-1.0, 0.5, 0.5, 2.0], [0.7, 1.7, -0.5, 1.8]].map(([x, y, z, sz]) => { const f = glowSprite(x, y, z, sz, 0xff7a20, 0); group.add(f); return { f, x, y, z, sz }; });
  // Flames licking up off it: solid tongues of fire, so they read on the bright roof.
  const flameMat = (c: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
  const flames = [[0.3, 1.1, 0.2, 0.5], [-0.9, 0.6, 0.6, 0.38], [0.8, 1.8, -0.5, 0.34], [-0.3, 1.6, -0.6, 0.3], [0.9, 0.5, 0.9, 0.3]].flatMap(([x, y, z, rr], i) =>
    [0xff5a10, 0xffc040].map((c, j) => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(rr * (j ? 0.55 : 1), rr * (j ? 2.2 : 3.4), 7), flameMat(c));
      m.visible = false; m.renderOrder = 22; group.add(m);
      return { m, x, y: y + rr * (j ? 0.9 : 1.5), z, ph: i * 1.7 + j };
    }));
  // The warning: the pad's ring flashes red, and its shadow grows as it falls.
  const warnRing = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.3, 40), new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  warnRing.rotation.x = -Math.PI / 2; warnRing.position.y = 0.03; warnRing.renderOrder = 3;
  group.add(warnRing);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(2.2, 24), new THREE.MeshBasicMaterial({ map: softGlow(), color: 0x000000, transparent: true, opacity: 0, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.025;
  group.add(shadow);
  // Smoke: a trail behind it on the way down, then a column off the wreck.
  const smokeMat = () => new THREE.SpriteMaterial({ map: softGlow(), color: 0x5a5856, transparent: true, opacity: 0, depthWrite: false });
  const smoke = Array.from({ length: low ? 30 : 60 }, () => { const sp = new THREE.Sprite(smokeMat()); sp.visible = false; group.add(sp); return { s: sp, life: -1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, big: 1 }; });
  let smokeI = 0, smokeT = 0;
  const puff = (x: number, y: number, z: number, big: number, vy: number) => {
    const p = smoke[smokeI++ % smoke.length];
    Object.assign(p, { life: 0, x, y, z, vx: (r() - 0.5) * 0.8 + 0.6, vy, vz: (r() - 0.5) * 0.8, big });
  };
  // Debris thrown out on impact.
  const debris = Array.from({ length: 14 }, () => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.25 + r() * 0.3, 0.06, 0.15 + r() * 0.2), new THREE.MeshStandardMaterial({ color: r() < 0.5 ? HELI_BODY : 0x1a1a1a, roughness: 0.6 }));
    m.visible = false; group.add(m);
    return { m, a: r() * Math.PI * 2, v: 4 + r() * 6, vy: 3 + r() * 5, spin: (r() - 0.5) * 20 };
  });
  const flash = glowSprite(0, 1.2, 0, 9, 0xffb060, 0);
  group.add(flash);
  let rumbleNow = 0, landedFor = -1;
  const FLY = 6 * 60; // ticks it spends coming down
  const circle = (p: number) => {
    const a = (p / 60) * 0.12;
    return { x: -hx - 18 + Math.cos(a) * 26, y: 14, z: -hz - 16 + Math.sin(a) * 18, yaw: -a - Math.PI / 2 };
  };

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
    mover: () => new THREE.Group(), // the wreck is drawn here (it isn't there until the crash)
    rumble: () => rumbleNow,
    look: { bg: 0x9cc6e8, fog: [0xa8cce8, 60, 150], hemi: [0xe8f4ff, 0x5a6470, 1.3], sun: [0xfff4e4, 2.8], sunPos: [-12, 30, 10], exposure: 1.02, fpsBg: 0x9cc6e8 },
    update: (f) => {
      tickWind(f.time);
      for (const fan of fans) fan.rotation.y = f.time * 9;
      for (const c of clouds) { c.s.position.x += c.v * f.dt; if (c.s.position.x > 100) c.s.position.x = -100; }
      const on = Math.sin(f.time * 3) > 0.6;
      for (const s of blink) (s.material as THREE.SpriteMaterial).opacity = on ? 0.95 : 0.1;
      padLights.forEach((s, i) => { (s.material as THREE.SpriteMaterial).opacity = 0.35 + 0.5 * Math.max(0, Math.sin(f.time * 3 - i * 0.52)); });
      // The helicopter: where this round has it (it starts over each round).
      const m = f.movers?.find((k) => k.kind === 'heli');
      const p = m ? moverPhase(m, f.tick) : 0;
      const crash = HELI.crash, u = m ? Math.max(0, Math.min(1, (p - (crash - FLY)) / FLY)) : 0;
      const down = !!m && p >= crash;
      heli.obj.visible = !down;
      if (!down) {
        const c0 = circle(Math.min(p, crash - FLY));
        if (u <= 0) {
          heli.obj.position.set(c0.x, c0.y + Math.sin(f.time * 0.5) * 1.5, c0.z);
          heli.obj.rotation.set(0, c0.yaw, 0.12);
        } else {
          // Spiralling in: the spiral tightens and the drop steepens as it comes down, spinning faster and faster.
          const e = u * u * (3 - 2 * u), rad = 5 * (1 - u), w = u * 9;
          heli.obj.position.set(c0.x + (0 - c0.x) * e + Math.cos(w) * rad, 14 * (1 - u * u) + 1.1 * u * u, c0.z + (0 - c0.z) * e + Math.sin(w) * rad);
          heli.obj.rotation.set(Math.sin(u * 20) * 0.15, c0.yaw + u * u * 30, 0.25 + u * 0.2);
          smokeT -= f.dt;
          while (smokeT <= 0) { smokeT += 0.04; puff(heli.obj.position.x - 2, heli.obj.position.y + 0.5, heli.obj.position.z, 1 + u, 0.4); }
        }
        heli.rotor.rotation.y = f.time * (30 - u * 10);
        heli.tail.rotation.z = u > 0 ? 0 : f.time * 40; // the tail rotor's gone: that's why it spins
      }
      // The pad warns you before it lands.
      const warn = m && !down && p >= crash - HELI.warn ? (p - (crash - HELI.warn)) / HELI.warn : 0;
      (warnRing.material as THREE.MeshBasicMaterial).opacity = warn > 0 ? 0.35 + 0.45 * Math.max(0, Math.sin(f.time * (8 + warn * 16))) : 0;
      (shadow.material as THREE.MeshBasicMaterial).opacity = warn * 0.5;
      shadow.scale.setScalar(0.6 + warn * 0.9);
      // Down: the wreck where its box is (it skids to a stop), burning.
      wreck.visible = down;
      (scorch.material as THREE.MeshBasicMaterial).opacity = down ? 0.55 : 0;
      if (down && m) {
        const at = moverAt(m, f.tick);
        wreck.position.set(at.x, 0, at.z);
        if (landedFor < 0 || landedFor > (p - crash) / 60 + 0.5) {
          // Just hit (or a new round): the flash, the debris, the shake.
          landedFor = 0;
          rumbleNow = 1;
          for (const d of debris) { d.m.visible = true; d.m.position.set(0, 0.8, 0); }
        }
        landedFor += f.dt;
        for (const fl of flames) {
          fl.m.visible = true;
          const fl2 = 0.85 + 0.25 * Math.sin(f.time * 17 + fl.ph) * Math.sin(f.time * 7 + fl.ph * 2);
          fl.m.position.set(at.x + fl.x, fl.y, at.z + fl.z);
          fl.m.scale.set(1, fl2, 1);
          fl.m.rotation.set(Math.sin(f.time * 5 + fl.ph) * 0.12, 0, Math.sin(f.time * 6 + fl.ph) * 0.12);
        }
        fires.forEach((fl, i) => {
          fl.f.position.set(at.x + fl.x, fl.y + Math.sin(f.time * 9 + i) * 0.08, at.z + fl.z);
          (fl.f.material as THREE.SpriteMaterial).opacity = 0.55 + 0.35 * Math.sin(f.time * (13 + i * 3)) * Math.sin(f.time * 7 + i);
          fl.f.scale.setScalar(fl.sz * (0.9 + 0.2 * Math.sin(f.time * 11 + i * 2)));
        });
        smokeT -= f.dt;
        while (smokeT <= 0) { smokeT += low ? 0.18 : 0.1; puff(at.x + (r() - 0.5) * 1.2, 2.6, at.z + (r() - 0.5) * 1.2, 1.4, 1.8); }
        const k = landedFor;
        (flash.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - k / 0.35);
        for (const d of debris) {
          if (k > 1.6) { d.m.visible = false; continue; }
          const t = Math.min(k, 0.9);
          const y = Math.max(0.03, 0.8 + d.vy * t - 4.9 * t * t);
          d.m.position.set(Math.cos(d.a) * d.v * t, y, Math.sin(d.a) * d.v * t);
          d.m.rotation.set(d.spin * t, d.spin * 0.7 * t, 0);
        }
      } else {
        landedFor = -1;
        for (const fl of fires) (fl.f.material as THREE.SpriteMaterial).opacity = 0;
        for (const fl of flames) fl.m.visible = false;
        (flash.material as THREE.SpriteMaterial).opacity = 0;
        for (const d of debris) d.m.visible = false;
      }
      for (const sp of smoke) {
        if (sp.life < 0) continue;
        sp.life += f.dt;
        const k = sp.life / 2.4;
        if (k >= 1) { sp.life = -1; sp.s.visible = false; continue; }
        sp.s.visible = true;
        sp.s.position.set(sp.x + sp.vx * sp.life, sp.y + sp.vy * sp.life, sp.z + sp.vz * sp.life);
        sp.s.scale.setScalar(sp.big * (0.8 + k * 2.4));
        (sp.s.material as THREE.SpriteMaterial).opacity = 0.5 * (1 - k) * Math.min(1, sp.life * 4);
      }
      // The ground shakes as it comes in low, and hard when it hits.
      rumbleNow = Math.max(down ? 0 : u > 0.75 ? (u - 0.75) * 1.6 : 0, rumbleNow - f.dt * 1.8);
    },
  };
};

