import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { HIGHRISE_CRANE } from '../../sim/maps';
import { canvasTex, css, glowSprite, Kit, rng, speckle, tickWind, windMat } from './kit';
import type { ThemeFn } from './theme';

/**
 * Highrise: the roof of a skyscraper on a clear, windy day. A helipad in the middle, a
 * stairwell, a water tower, humming air-con units. Around it, the city drops away: towers,
 * clouds sliding by below, a helicopter circling. A tower crane stands in a bay cut into the
 * far edge, its jib out over the drop at roof height: you can walk out along it, and the next
 * power-up always goes to its tip (yusef 2026-12-02).
 */

const CRANE_YELLOW = 0xe8b830, CRANE_DARK = 0x3a3e44;

/**
 * The tower crane. Its jib is a grated steel deck between two low handrails, from the roof edge
 * (z0) out to the tip (z1), exactly the walkable strip; the lattice mast rises out of the bay
 * below it, the A-frame and cab stand off to the side and above, and the hook hangs past the tip.
 */
function towerCrane(k: Kit, J: number, z0: number, z1: number, s: number) {
  const len = z0 - z1, mz = z0 - 1.6 * s; // mast just out from the roof edge
  // Deck: a grating (dark slats on a yellow frame), toe boards along the edges.
  k.box(0, -0.12, (z0 + z1) / 2, J * 2, 0.12, len, CRANE_DARK, { mat: 'metal' });
  for (let z = z1 + 0.15; z < z0; z += 0.3) k.box(0, -0.005, z, J * 2 - 0.1, 0.01, 0.12, 0x5a5e64, { mat: 'metal', shadow: false });
  for (const sx of [-1, 1]) {
    k.box(sx * (J + 0.04), -0.5, (z0 + z1) / 2, 0.12, 0.6, len, CRANE_YELLOW, { mat: 'satin' }); // chord
    k.box(sx * (J + 0.04), 0, (z0 + z1) / 2, 0.1, 0.12, len, CRANE_YELLOW, { mat: 'satin' }); // toe board
    // Handrail: thin posts and a pipe at hip height (a rail, not cover).
    for (let z = z1 + 0.1; z <= z0 + 0.01; z += 1.0 * s) k.box(sx * (J + 0.04), 0, z, 0.06, 1.0, 0.06, CRANE_YELLOW, { mat: 'satin' });
    k.box(sx * (J + 0.04), 0.98, (z0 + z1) / 2, 0.07, 0.07, len, CRANE_YELLOW, { mat: 'satin' });
    k.box(sx * (J + 0.04), 0.5, (z0 + z1) / 2, 0.04, 0.04, len, CRANE_YELLOW, { mat: 'satin' });
  }
  // The lower jib truss under the deck: a bottom chord and zig-zag lacing.
  k.box(0, -1.5, (z0 + z1) / 2, 0.16, 0.16, len, CRANE_YELLOW, { mat: 'satin' });
  for (let z = z1; z < z0 - 0.2; z += 0.9) for (const sx of [-1, 1]) k.atR(sx * J * 0.5, -0.8, z + 0.45, 0, 0, sx * 0.55, () => k.box(0, -0.7, 0, 0.08, 1.4, 0.08, CRANE_YELLOW, { mat: 'satin' }));
  // Tip: an end cap, a buffer, a hazard light.
  k.box(0, -0.6, z1 - 0.05, J * 2 + 0.2, 0.7, 0.1, CRANE_YELLOW, { mat: 'satin' });
  k.box(0, 0, z1 - 0.08, J * 2 + 0.2, 0.18, 0.08, 0x1a1a1a, { mat: 'rough' });
  for (let i = 0; i < 6; i++) k.box(-J + (i + 0.5) * (J * 2 / 6), 0, z1 - 0.13, J * 2 / 12, 0.18, 0.02, 0xf2c020, { mat: 'satin', shadow: false });
  // The mast: a square lattice tower down into the bay.
  const m = 1.0;
  for (let y = -2; y > -60; y -= 2) {
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.box(sx * m, y - 2, mz + sz * m, 0.14, 2, 0.14, CRANE_YELLOW, { mat: 'satin', shadow: y > -8 });
    for (const sx of [-1, 1]) k.atR(sx * m, y - 1, mz, 0.8, 0, 0, () => k.box(0, -1.2, 0, 0.07, 2.4, 0.07, CRANE_YELLOW, { mat: 'satin', shadow: false }));
    k.atR(0, y - 1, mz + m, 0, 0, 0.8, () => k.box(0, -1.2, 0, 0.07, 2.4, 0.07, CRANE_YELLOW, { mat: 'satin', shadow: false }));
  }
  // Slewing ring under the deck.
  k.cyl(0, -2.0, mz, 1.3, 0.5, 0x5a5e64, { seg: 20, mat: 'metal' });
  // The A-frame over the mast, its legs outside the rails, and the pendant ties to the tip and back
  // down to a counterweight hung on the far side of the mast.
  const apex = 6.4 * s;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const bx = sx * (J + 0.3), bz = mz + sz * 0.9;
    const dx = -bx, dz = mz - bz, dy = apex, L = Math.hypot(dx, dy, dz);
    const g = new THREE.CylinderGeometry(0.07, 0.09, L, 6);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz).normalize()));
    k.part(g, CRANE_YELLOW, bx + dx / 2, dy / 2, bz + dz / 2, { mat: 'satin' });
  }
  const tie = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r = 0.025) => {
    const d = new THREE.Vector3(bx - ax, by - ay, bz - az), L = d.length();
    const g = new THREE.CylinderGeometry(r, r, L, 4);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    k.part(g, 0x2a2a2a, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, { mat: 'metal', shadow: false });
  };
  for (const sx of [-1, 1]) tie(0, apex, mz, sx * (J + 0.04), 1.0, z1 + 0.3);
  // Counter-jib: short, high and off the roof (it hangs out over the street beside the bay).
  // The operator's cab rides on the side of the slewing ring, facing out along the jib.
  k.box(J + 1.0, -0.2, mz, 1.3, 1.9, 1.5, 0xf0f0ec, { mat: 'satin' });
  k.box(J + 1.0, 0.7, mz - 0.76, 1.1, 0.8, 0.02, 0x2a4a6a, { mat: 'glossy' });
  k.box(J + 1.66, 0.7, mz, 0.02, 0.8, 1.1, 0x2a4a6a, { mat: 'glossy' });
  k.box(J + 1.0, 1.7, mz, 1.4, 0.08, 1.6, CRANE_YELLOW, { mat: 'satin' });
  // Counterweight slabs hung on the outer face of the mast, under the roof line.
  for (let i = 0; i < 3; i++) k.box(0, -4.6 - i * 0.9, mz - m - 0.5, 1.8, 0.8, 0.8, 0x9a968c, { mat: 'rough' });
  tie(0, apex, mz, 0, -4.2, mz - m - 0.5, 0.03);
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
  // The roof outline: the full rectangle less the crane bay in the middle of the far edge.
  const s = W / 40, C = HIGHRISE_CRANE, B = C.bayHalf * s, J = C.jibHalf * s, bayZ = C.bayZ * s, tipZ = C.tipZ * s;
  {
    const sh = new THREE.Shape();
    // Shape space is (x, -z) so it lies flat after turning -90 degrees about x.
    sh.moveTo(-hx, -hz); sh.lineTo(hx, -hz); sh.lineTo(hx, hz); sh.lineTo(B, hz); sh.lineTo(B, -bayZ); sh.lineTo(-B, -bayZ); sh.lineTo(-B, hz); sh.lineTo(-hx, hz); sh.closePath();
    const g = new THREE.ShapeGeometry(sh);
    const p = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + hx) / W, (p.getY(i) + hz) / D);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 }));
    m.rotation.x = -Math.PI / 2;
    m.receiveShadow = true;
    group.add(m);
  }

  // The building: its walls drop away below the roof, glass bands catching the sky.
  const facade = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#4a5a6e'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) { g.fillStyle = '#8aa8c8'; g.fillRect(0, y + 6, w, 20); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(0, y + 6, w, 4); }
    for (let x = 0; x < w; x += 32) { g.fillStyle = '#3a4656'; g.fillRect(x, 0, 3, h); }
  });
  facade.wrapS = facade.wrapT = THREE.RepeatWrapping;
  const depthDown = 90;
  const farW = hx + 0.6 - B, bayD = bayZ + hz;
  for (const [w, x, z, ry] of [[W + 1.2, 0, hz + 0.6, 0], [farW, -B - farW / 2, -hz - 0.6, Math.PI], [farW, B + farW / 2, -hz - 0.6, Math.PI], [D + 1.2, hx + 0.6, 0, Math.PI / 2], [D + 1.2, -hx - 0.6, 0, -Math.PI / 2],
    // The crane bay's three walls.
    [bayD + 0.6, -B, (bayZ - hz - 0.6) / 2, Math.PI / 2], [bayD + 0.6, B, (bayZ - hz - 0.6) / 2, -Math.PI / 2], [B * 2, 0, bayZ, Math.PI]] as const) {
    const t = facade.clone(); t.needsUpdate = true; t.repeat.set(w / 4, depthDown / 4);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, depthDown), new THREE.MeshStandardMaterial({ map: t, roughness: 0.35, metalness: 0.3 }));
    m.position.set(x, -depthDown / 2, z);
    m.rotation.y = ry;
    group.add(m);
  }
  // Parapet: a low wall, a coping and a glass rail (low on the near sides so it never hides you).
  for (const [x, z, w, d] of [[-B - farW / 2, -hz - 0.3, farW, 0.6], [B + farW / 2, -hz - 0.3, farW, 0.6], [0, hz + 0.3, W + 1.2, 0.6], [-hx - 0.3, 0, 0.6, D], [hx + 0.3, 0, 0.6, D]] as const) {
    kit.box(x, 0, z, w, 0.55, d, 0x8e8a82, { mat: 'rough' });
    kit.box(x, 0.55, z, w + 0.05, 0.08, d + 0.05, 0xb4b0a8, { mat: 'satin' });
  }
  const glass = new THREE.MeshStandardMaterial({ color: 0xbfe0f0, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false });
  for (const [x, z, w, d] of [[-B - farW / 2, -hz - 0.3, farW, 0.04], [B + farW / 2, -hz - 0.3, farW, 0.04], [-hx - 0.3, 0, 0.04, D]] as const) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, d), glass);
    m.position.set(x, 0.63 + 0.45, z);
    group.add(m);
    kit.box(x, 1.53, z, w + (w > 1 ? 0 : 0.06), 0.06, d + (d > 1 ? 0 : 0.06), 0xc8ccd0, { mat: 'metal' });
  }

  // The bay's edge: only a low curb in hazard stripes (open air: shots fly across, feet can't),
  // with the parapet's ends capped where it meets the bay.
  const curb = (x: number, z: number, w: number, d: number) => {
    kit.box(x, 0, z, w, 0.14, d, 0xf2c020, { mat: 'satin' });
    const n = Math.max(1, Math.round(Math.max(w, d) / 0.5));
    for (let i = 0; i < n; i += 2) {
      const t = -0.5 + (i + 0.5) / n;
      kit.box(x + (w > d ? t * w : 0), 0.001, z + (w > d ? 0 : t * d), w > d ? w / n : w + 0.01, 0.141, w > d ? d + 0.01 : d / n, 0x1a1a1a, { mat: 'satin', shadow: false });
    }
  };
  curb(-B - 0.07, (bayZ - hz) / 2, 0.14, bayD);
  curb(B + 0.07, (bayZ - hz) / 2, 0.14, bayD);
  curb(-(B + J) / 2, bayZ + 0.07, B - J, 0.14);
  curb((B + J) / 2, bayZ + 0.07, B - J, 0.14);
  for (const sx of [-1, 1]) kit.box(sx * (B + 0.3), 0, -hz - 0.3, 0.6, 1.6, 0.6, 0x8e8a82, { mat: 'rough' });
  { const c = ctx.sub(); towerCrane(c.kit, J, bayZ, tipZ, s); c.kit.flush(); }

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

  // The crane's hook, hanging from its trolley just short of the tip and swinging in the wind.
  const hook = new THREE.Group();
  {
    const k = new Kit(hook);
    k.box(0, -6, 0, 0.04, 6, 0.04, 0x2a2a2a, { shadow: false });
    k.box(0, -6.6, 0, 0.5, 0.6, 0.3, 0xc04a2a, { mat: 'satin', shadow: false });
    k.cyl(0, -7.0, 0, 0.14, 0.4, 0x3a3e44, { seg: 8, mat: 'metal', shadow: false });
    k.flush();
    hook.position.set(J + 0.9, -1.6, tipZ + 0.8);
    group.add(hook);
  }
  const craneLight = glowSprite(0, 6.4 * s + 0.4, bayZ - 1.6 * s, 1.2, 0xff3030, 1);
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
      hook.rotation.z = Math.sin(f.time * 0.9) * 0.05;
      hook.rotation.x = Math.sin(f.time * 0.7 + 1) * 0.04;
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

