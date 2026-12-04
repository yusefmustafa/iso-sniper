import * as THREE from 'three';
import { moverPhase } from '../../sim/arena';
import { laserLines } from '../../sim/hazards';
import { HEIST_LASER, laserAt } from '../../sim/maps';
import type { Box, MoverDef } from '../../sim/types';
import { beamCone, canvasTex, css, floorMesh, glowSprite, Kit, lightPool, rng, softGlow, speckle } from './kit';
import { shade } from './props';
import type { ThemeFn } from './theme';

/**
 * Heist (sim/maps.ts HEIST_LASER): inside a bank vault. Dark steel floor plates, riveted vault
 * walls on the far sides with the great round door standing open, deposit boxes, pallets of gold,
 * cash carts and safes. In the middle, the laser pylon. It's mid-robbery (yusef 2026-12-04: "a bit
 * tame"): the round door is blown off its hinges with the cut still glowing and smoke rolling out,
 * notes all over the floor, deposit boxes forced, duffels half filled, a drill biting into a safe,
 * and the alarm sweeping red the whole time.
 *
 * The laser is a fence of three thick, hot red beams at shin, hip and chest height, from the pylon
 * out both ways to where a wall or cover stops it, a red dot where each lands. Nothing like the
 * Tripwire power-up's single thin line in a player's colour. Before it powers on it flickers faint;
 * while it's on the vault light goes red. No red on the floor (yusef 2026-12-04: it read as confusing).
 */

const STEEL = 0x8a929c, STEEL_D = 0x3a4048, STEEL_DD = 0x23272d, GOLD = 0xe8b830, CASH = 0x6a9a5a, RED = 0xff2a2a;
const HEIGHTS = [0.32, 0.82, 1.32];

function goldPallet(k: Kit, b: Box, seed: number) {
  const r = rng(seed);
  const along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    k.box(0, 0, 0, L, 0.14, T, 0x8a6a40, { mat: 'rough' }); // the pallet
    // Bars stacked in crossing layers, the top layer ragged.
    const bw = 0.26, bl = 0.52, layers = Math.round((b.h - 0.14) / 0.1);
    for (let y = 0; y < layers; y++) {
      const cross = y % 2 === 1;
      const nx = Math.floor((L - 0.1) / (cross ? bw : bl)), nz = Math.floor((T - 0.1) / (cross ? bl : bw));
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        if (y === layers - 1 && r() < 0.3) continue;
        const x = -L / 2 + 0.05 + (i + 0.5) * (cross ? bw : bl), z = -T / 2 + 0.05 + (j + 0.5) * (cross ? bl : bw);
        k.box(x, 0.14 + y * 0.1, z, (cross ? bw : bl) - 0.03, 0.09, (cross ? bl : bw) - 0.03, shade(GOLD, 0.92 + r() * 0.16), { mat: 'metal' });
      }
    }
  });
}

function cashCart(k: Kit, b: Box) {
  const along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.cyl(sx * (L / 2 - 0.15), 0, sz * (T / 2 - 0.12), 0.09, 0.14, 0x1a1a1a, { seg: 10 });
    k.box(0, 0.14, 0, L, 0.06, T, STEEL, { mat: 'metal' });
    k.box(0, 0.2, 0, L - 0.08, 0.06, T - 0.08, STEEL_D, { mat: 'metal' });
    // Cage sides with bundles of notes inside, piled to the top.
    for (const sz of [-1, 1]) for (let x = -L / 2 + 0.05; x <= L / 2; x += 0.2) k.box(x, 0.2, sz * (T / 2 - 0.02), 0.03, b.h - 0.2, 0.03, STEEL, { mat: 'metal' });
    for (const sx of [-1, 1]) for (let z = -T / 2 + 0.05; z <= T / 2; z += 0.2) k.box(sx * (L / 2 - 0.02), 0.2, z, 0.03, b.h - 0.2, 0.03, STEEL, { mat: 'metal' });
    for (let y = 0.26; y < b.h - 0.1; y += 0.12) for (let x = -L / 2 + 0.2; x < L / 2 - 0.1; x += 0.34) for (let z = -T / 2 + 0.18; z < T / 2 - 0.1; z += 0.24) k.box(x, y, z, 0.3, 0.1, 0.18, shade(CASH, 0.9 + ((x * 7 + y * 13 + z * 5) % 1) * 0.2));
    k.box(0, b.h - 0.04, 0, L, 0.04, T, STEEL, { mat: 'metal' });
  });
}

function cashBricks(k: Kit, b: Box) {
  // Shrink-wrapped bricks of notes on a pallet, a red bank band round each.
  const along = b.w >= b.d, L = Math.max(b.w, b.d), T = Math.min(b.w, b.d);
  k.at(b.x, 0, b.z, along ? 0 : Math.PI / 2, () => {
    k.box(0, 0, 0, L, 0.14, T, 0x8a6a40, { mat: 'rough' });
    const nx = Math.floor(L / 0.62), nz = Math.max(1, Math.floor(T / 0.55));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = -L / 2 + (L / nx) * (i + 0.5), z = -T / 2 + (T / nz) * (j + 0.5);
      k.box(x, 0.14, z, L / nx - 0.04, b.h - 0.14, T / nz - 0.04, CASH, { mat: 'glossy' });
      k.box(x, 0.14 + (b.h - 0.14) * 0.45, z, L / nx - 0.02, 0.08, T / nz - 0.02, 0xc83a2a);
    }
  });
}

function safe(k: Kit, b: Box) {
  k.box(b.x, 0, b.z, b.w, b.h, b.d, 0x3a4a42, { mat: 'satin' });
  k.box(b.x, b.h - 0.04, b.z, b.w + 0.04, 0.06, b.d + 0.04, STEEL_D, { mat: 'metal' });
  const f = b.x < 0 ? 1 : -1; // its door faces the middle
  k.box(b.x + f * (b.w / 2 + 0.01), 0.12, b.z, 0.02, b.h - 0.28, b.d - 0.2, shade(0x3a4a42, 1.15), { mat: 'satin' });
  k.cyl(b.x + f * (b.w / 2 + 0.03), b.h * 0.55, b.z, 0.14, 0.04, 0xc8ccd2, { seg: 16, rz: Math.PI / 2, mat: 'metal' });
  k.box(b.x + f * (b.w / 2 + 0.04), b.h * 0.35, b.z + 0.25, 0.05, 0.05, 0.22, 0xc8ccd2, { mat: 'metal' });
}

function depositWall(k: Kit, b: Box, seed: number) {
  // A wall of small numbered doors in brushed steel, a third of them forced open and emptied.
  const r = rng(seed);
  k.box(b.x, 0, b.z, b.w, b.h, b.d, STEEL_D, { mat: 'metal' });
  const face = b.z < 0 ? 1 : -1, fz = b.z + face * (b.d / 2);
  for (let x = -b.w / 2 + 0.25; x < b.w / 2 - 0.1; x += 0.45) for (let y = 0.15; y < b.h - 0.15; y += 0.32) {
    if (r() < 0.35) {
      k.box(b.x + x, y, fz + face * 0.004, 0.38, 0.25, 0.02, 0x08090b, { shadow: false }); // the empty hole
      // The door hangs off its hinge, swung out toward the room.
      k.box(b.x + x - 0.2 + face * 0, y, fz + face * 0.2, 0.02, 0.27, 0.4, 0xb0b8c0, { mat: 'metal', ry: face * (0.2 + r() * 0.5) });
      continue;
    }
    k.box(b.x + x, y, fz + face * 0.005, 0.4, 0.27, 0.02, 0xb0b8c0, { mat: 'metal' });
    k.box(b.x + x + 0.12, y + 0.1, fz + face * 0.02, 0.06, 0.04, 0.02, 0xd8c070, { mat: 'metal' });
  }
  // Emptied boxes dumped at its foot, rings and coins spilled out of them.
  for (let i = 0; i < 4; i++) {
    const x = b.x + (r() - 0.5) * (b.w - 0.6), z = fz + face * (0.35 + r() * 0.5);
    k.box(x, 0, z, 0.4, 0.14, 0.26, 0x9aa2aa, { mat: 'metal', ry: r() * 3 });
    for (let j = 0; j < 5; j++) k.cyl(x + (r() - 0.5) * 0.8, 0, z + face * r() * 0.5, 0.035, 0.012, GOLD, { seg: 8, mat: 'metal', shadow: false });
  }
}

/** A duffel bag on the floor, zip open, stuffed with notes. */
function duffel(k: Kit, x: number, z: number, ry: number, full: boolean) {
  k.at(x, 0, z, ry, () => {
    k.rod(0, 0.2, 0, 0.2, 0.8, 0x2a3240, { seg: 12, mat: 'rough' });
    for (const s of [-1, 1]) k.sphere(s * 0.4, 0.2, 0, 0.2, 0x2a3240, { seg: 10, sy: 0.9 });
    k.box(0, 0.38, 0.1, 0.07, 0.04, 0.34, 0x111214, { shadow: false }); // the strap
    k.box(0, 0.39, -0.05, 0.9, 0.02, 0.06, 0x8a8f96, { shadow: false, mat: 'metal' }); // the zip, open
    if (full) for (let i = -2; i <= 2; i++) k.box(i * 0.15, 0.33, -0.05, 0.13, 0.09, 0.18, shade(CASH, 0.95 + (i & 1) * 0.15), { shadow: false });
  });
}

/** A thermal drill on its tripod, biting into a safe door (its glowing tip is animated). */
function drill(k: Kit, x: number, z: number, dir: number): THREE.Vector3 {
  k.at(x, 0, z, dir < 0 ? Math.PI : 0, () => {
    for (const a of [0, 2.1, 4.2]) k.rod(0.15 + Math.cos(a) * 0.18, 0.36, Math.sin(a) * 0.18, 0.025, 0.78, 0x2a2a2a, { rz: -Math.PI / 2 - Math.cos(a) * 0.4, rx: Math.sin(a) * 0.4, seg: 6 });
    k.box(0.1, 0.72, 0, 0.7, 0.22, 0.24, 0xd8a020, { mat: 'satin' }); // the motor housing, site yellow
    k.box(0.15, 0.94, 0, 0.3, 0.06, 0.18, 0x1a1a1a);
    k.rod(-0.42, 0.83, 0, 0.03, 0.4, 0xc8ccd2, { mat: 'metal', seg: 8 }); // the bit
    k.box(0.5, 0.05, 0.35, 0.3, 0.2, 0.22, 0x2a2e34); // a battery pack, cable to the drill
    k.rod(0.5, 0.35, 0.18, 0.015, 0.5, 0x111111, { rx: 0.6, seg: 5, shadow: false });
  });
  return new THREE.Vector3(x - dir * 0.62, 0.83, z);
}

function teller(k: Kit, b: Box) {
  // A teller's counter: wood front, marble top, a brass grille.
  k.box(b.x, 0, b.z, b.w, b.h - 0.1, b.d, 0x5a3a26, { mat: 'satin' });
  k.box(b.x, b.h - 0.1, b.z, b.w + 0.1, 0.1, b.d + 0.1, 0xe0dcd4, { mat: 'glossy' });
  for (let x = -b.w / 2 + 0.3; x < b.w / 2; x += 0.6) k.box(b.x + x, 0.15, b.z - b.d / 2 - 0.01, 0.45, b.h - 0.45, 0.02, 0x4a2e1c, { mat: 'satin' });
}

/** The pylon in the middle: a round base, and a head that turns with the laser (returned). */
function pylon(k: Kit, hub: number): void {
  const R = hub * 0.5;
  k.cyl(0, 0, 0, R + 0.25, 0.12, 0xd8c040, { seg: 24 }); // hazard collar
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; k.box(Math.cos(a) * (R + 0.2), 0.12, Math.sin(a) * (R + 0.2), 0.16, 0.01, 0.1, 0x1a1a1a, { ry: -a, shadow: false }); }
  k.cyl(0, 0.12, 0, R, 0.3, STEEL_DD, { seg: 24, mat: 'metal' });
  k.cyl(0, 0.42, 0, R * 0.72, 1.3, STEEL_D, { seg: 20, mat: 'metal' });
  k.cyl(0, 1.72, 0, R * 0.85, 0.12, STEEL, { seg: 20, mat: 'metal' });
}

export const heist: ThemeFn = (ctx) => {
  const { arena, kit, group, low } = ctx;
  const W = arena.width, D = arena.depth, hx = W / 2, hz = D / 2;
  const hubM = arena.movers?.find((m) => m.kind === 'laserhub');
  const hub = hubM?.len ?? HEIST_LASER.hub, sc = hub / HEIST_LASER.hub;

  const doorX = 8.5 * sc, DR = 2.3;
  // ---------------------------------------------------------------- floor
  const tex = canvasTex(1024, Math.round(1024 * (D / W)), (g, w, h) => {
    speckle(g, w, h, 0x4a5058, [{ color: 0x3e444c, n: 1400, size: [1, 3], alpha: 0.5 }, { color: 0x4a5058, n: 900, size: [1, 2], alpha: 0.4 }], 21);
    const px = (x: number) => ((x + hx) / W) * w, pz = (z: number) => ((z + hz) / D) * h;
    // Floor plates with bolts.
    g.strokeStyle = css(0x1a1c20, 0.9); g.lineWidth = 2;
    for (let x = -hx; x <= hx; x += 2.5) { g.beginPath(); g.moveTo(px(x), 0); g.lineTo(px(x), h); g.stroke(); }
    for (let z = -hz; z <= hz; z += 2.5) { g.beginPath(); g.moveTo(0, pz(z)); g.lineTo(w, pz(z)); g.stroke(); }
    g.fillStyle = css(0x6a7078, 0.8);
    for (let x = -hx; x <= hx; x += 2.5) for (let z = -hz; z <= hz; z += 2.5) for (const [dx, dz] of [[0.2, 0.2], [-0.2, 0.2], [0.2, -0.2], [-0.2, -0.2]]) { g.beginPath(); g.arc(px(x + dx), pz(z + dz), 1.6, 0, Math.PI * 2); g.fill(); }
    // The pylon's turntable ring and a red keep-clear circle round it.
    g.strokeStyle = css(0xc8a830, 0.7); g.lineWidth = (0.12 / W) * w;
    g.beginPath(); g.arc(px(0), pz(0), (2.3 * sc / W) * w, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = css(0xd02a1a, 0.5); g.setLineDash([10, 8]);
    g.beginPath(); g.arc(px(0), pz(0), (3 * sc / W) * w, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    // Soot fanned out from the blown vault door, and the safe they drilled.
    const soot = (x: number, z: number, r: number, a: number) => {
      const gr = g.createRadialGradient(px(x), pz(z), 0, px(x), pz(z), (r / W) * w);
      gr.addColorStop(0, `rgba(8,8,10,${a})`); gr.addColorStop(0.6, `rgba(10,10,12,${a * 0.45})`); gr.addColorStop(1, 'rgba(10,10,12,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    };
    soot(doorX, -hz, 6.5, 0.85); soot(doorX - 2.5, -hz + 2, 3, 0.4); soot(-16.8 * sc + 0.9, -7.4 * sc, 1.6, 0.6);
    // Banknotes everywhere: kicked about, thickest by the door, the carts and the gold.
    const r = rng(907);
    const spots: [number, number, number, number][] = [[doorX, -hz + 2.5, 4, 70], [0, 0, 18, 140], [-13.6 * sc, 3.8 * sc, 2.5, 30], [13.6 * sc, -3.8 * sc, 2.5, 30], [-8.4 * sc, -4.6 * sc, 3, 25], [8.4 * sc, 4.6 * sc, 3, 25]];
    for (const [cx, cz, rad, n] of spots) for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d * 0.8;
      if (Math.hypot(x, z) < 3.2 * sc) continue; // keep the pylon's ring clean
      g.save(); g.translate(px(x), pz(z)); g.rotate(r() * Math.PI);
      const nw = (0.16 / W) * w, nh = (0.07 / W) * w;
      g.fillStyle = css(r() < 0.5 ? 0x7aa86a : 0x6a9a5a, 0.95); g.fillRect(-nw / 2, -nh / 2, nw, nh);
      g.fillStyle = css(0x3a5a34, 0.6); g.fillRect(-nw * 0.15, -nh * 0.3, nw * 0.3, nh * 0.6);
      g.restore();
    }
  });
  group.add(floorMesh(W, D, tex, 0xffffff, 0.45));
  group.add(floorMesh(300, 300, canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#16181c'; g.fillRect(0, 0, w, h); }, [60, 60]), 0xffffff, 0.8, -0.03));

  // ---------------------------------------------------------------- walls
  const wallH = 5.4, backZ = -hz - 0.3, leftX = -hx - 0.3;
  const panel = canvasTex(256, 256, (g, w, h) => {
    speckle(g, w, h, 0x5a626c, [{ color: 0x4a525c, n: 500, size: [1, 3], alpha: 0.5 }], 3);
    g.strokeStyle = 'rgba(20,24,28,0.8)'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
    g.fillStyle = 'rgba(160,170,180,0.7)';
    for (let i = 12; i < w; i += 24) for (const y of [10, h - 10]) { g.beginPath(); g.arc(i, y, 3, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(y, i, 3, 0, Math.PI * 2); g.fill(); }
  }, [W / 2.5, wallH / 2.5]);
  const panelMat = new THREE.MeshStandardMaterial({ map: panel, roughness: 0.5, metalness: 0.5 });
  const panelL = panel.clone(); panelL.repeat.set(D / 2.5, wallH / 2.5); panelL.needsUpdate = true;
  const back = new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, wallH, 0.5), panelMat);
  back.position.set(0, wallH / 2, backZ - 0.25); back.receiveShadow = true; group.add(back);
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.5, wallH, D + 1.0), new THREE.MeshStandardMaterial({ map: panelL, roughness: 0.5, metalness: 0.5 }));
  left.position.set(leftX - 0.25, wallH / 2, 0); left.receiveShadow = true; group.add(left);
  // Both far walls lined floor to head height with safe deposit boxes, a lot of them forced open.
  const boxTex = (seed: number) => canvasTex(512, 384, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = '#2a2f36'; g.fillRect(0, 0, w, h);
    const cw = w / 10, ch = h / 10.6;
    for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
      const x = i * cw + 3, y = j * ch + 3 + 8, dw = cw - 6, dh = ch - 6;
      if (r() < 0.28) {
        g.fillStyle = '#07080a'; g.fillRect(x, y, dw, dh); // forced and emptied
        g.fillStyle = 'rgba(176,184,192,0.9)'; g.fillRect(x - 2, y, 5, dh); // the door, swung back flat
        if (r() < 0.4) { g.fillStyle = 'rgba(232,184,48,0.9)'; g.fillRect(x + dw * 0.3, y + dh * 0.65, dw * 0.25, dh * 0.2); } // a bar left behind
        continue;
      }
      const v = 150 + Math.floor(r() * 40);
      g.fillStyle = `rgb(${v},${v + 6},${v + 14})`; g.fillRect(x, y, dw, dh);
      g.fillStyle = 'rgba(40,44,50,0.5)'; g.fillRect(x, y + dh - 3, dw, 3);
      g.fillStyle = '#d8c070'; g.fillRect(x + dw * 0.7, y + dh * 0.35, 6, 4); // the lock
    }
    g.fillStyle = '#1a1d22'; g.fillRect(0, 0, w, 8);
  }, [1, 1]);
  const DEP_H = 3.4, DEP_T = 0.45;
  const depMat = (len: number, seed: number) => { const t = boxTex(seed); t.wrapS = THREE.RepeatWrapping; t.repeat.set(len / 4.5, 1); return new THREE.MeshStandardMaterial({ map: t, roughness: 0.45, metalness: 0.55 }); };
  {
    // Back wall: either side of the vault door.
    const gapL = doorX - DR - 0.6, gapR = doorX + DR + 0.6;
    for (const [a, b2, seed] of [[-hx - 0.3, gapL, 5], [gapR, hx + 0.3, 6]] as const) {
      const len = b2 - a;
      if (len < 0.5) continue;
      kit.box((a + b2) / 2, 0, backZ + DEP_T / 2, len, DEP_H, DEP_T, STEEL_DD, { mat: 'metal' });
      const face = new THREE.Mesh(new THREE.PlaneGeometry(len, DEP_H), depMat(len, seed));
      face.position.set((a + b2) / 2, DEP_H / 2, backZ + DEP_T + 0.005); face.receiveShadow = true; group.add(face);
    }
    kit.box(leftX + DEP_T / 2, 0, 0, DEP_T, DEP_H, D + 0.6, STEEL_DD, { mat: 'metal' });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(D + 0.6, DEP_H), depMat(D + 0.6, 7));
    face.rotation.y = Math.PI / 2; face.position.set(leftX + DEP_T + 0.005, DEP_H / 2, 0); face.receiveShadow = true; group.add(face);
  }
  // Near sides: a low steel kerb so the field stays open to the camera.
  kit.box(0, 0, hz + 0.3, W + 1.2, 0.5, 0.5, STEEL_D, { mat: 'metal' });
  kit.box(hx + 0.3, 0, 0, 0.5, 0.5, D + 1.0, STEEL_D, { mat: 'metal' });
  // The vault door on the back wall, blown off its hinges: the frame scorched and still glowing at
  // the cut, smoke rolling out of the dark, the door itself thrown down against the wall beside it.
  kit.cyl(doorX, 0, backZ + 0.02, DR + 0.35, 0.1, STEEL, { seg: 32, rx: Math.PI / 2, mat: 'metal' });
  kit.part(new THREE.CylinderGeometry(DR + 0.35, DR + 0.35, 0.1, 32), STEEL_D, doorX, DR + 0.15, backZ + 0.02, { rx: Math.PI / 2, mat: 'metal' });
  kit.part(new THREE.CylinderGeometry(DR, DR, 0.12, 32), 0x060607, doorX, DR + 0.15, backZ + 0.08, { rx: Math.PI / 2, shadow: false });
  for (let i = 0; i < 3; i++) kit.box(doorX - DR - 0.15, 0.6 + i * 1.5, backZ + 0.2, 0.35, 0.4, 0.3, STEEL_DD, { mat: 'metal' }); // the sheared hinges
  {
    const sootWall = new THREE.Mesh(new THREE.PlaneGeometry(DR * 4.2, DR * 3.2), new THREE.MeshBasicMaterial({ map: softGlow(), color: 0x000000, transparent: true, opacity: 0.75, depthWrite: false }));
    sootWall.position.set(doorX, DR + 0.3, backZ + 0.03); group.add(sootWall);
  }
  const cutMat = new THREE.MeshBasicMaterial({ color: 0xff7a20, transparent: true, opacity: 0.8, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending });
  const cut = new THREE.Mesh(new THREE.TorusGeometry(DR + 0.06, 0.06, 6, 48), cutMat);
  cut.position.set(doorX, DR + 0.15, backZ + 0.14); group.add(cut);
  const furnace = glowSprite(doorX, DR, backZ + 0.4, 3.2, 0xff6a20, 0.35); group.add(furnace);
  const blown = ctx.sub();
  blown.obj.position.set(doorX + DR + 1.5, 0, backZ + 1.1);
  blown.obj.rotation.set(-0.42, -0.5, 0.18);
  {
    const bk = blown.kit;
    bk.part(new THREE.CylinderGeometry(DR - 0.05, DR - 0.05, 0.8, 32), shade(STEEL, 0.8), 0, DR - 0.1, 0, { rx: Math.PI / 2, mat: 'metal' });
    bk.part(new THREE.CylinderGeometry(DR * 0.55, DR * 0.55, 0.1, 24), STEEL, 0, DR - 0.1, 0.45, { rx: Math.PI / 2, mat: 'metal' });
    for (let i = 0; i < 3; i++) bk.box(Math.cos(i * 2.09) * 0.7, DR - 0.1 + Math.sin(i * 2.09) * 0.7, 0.53, 0.1, 0.1, 0.4, 0xc8ccd2, { mat: 'metal' });
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; bk.rod(Math.cos(a) * (DR - 0.05), DR - 0.1 + Math.sin(a) * (DR - 0.05), 0, 0.09, 0.6, 0xd8dce2, { rz: a + (i % 3) * 0.3, mat: 'metal', seg: 8 }); }
    bk.part(new THREE.CylinderGeometry(DR * 0.9, DR * 0.9, 0.02, 24), 0x0a0a0a, 0, DR - 0.1, 0.42, { rx: Math.PI / 2, shadow: false }); // scorched face
    bk.flush(blown.obj);
  }
  // Steel columns along the walls, light bars high up, a red alarm beacon at each end.
  for (let x = -hx; x <= hx; x += 5) kit.box(x, 0, backZ + 0.05, 0.4, wallH, 0.3, STEEL_DD, { mat: 'metal' });
  for (let z = -hz; z <= hz; z += 5) kit.box(leftX + 0.05, 0, z, 0.3, wallH, 0.4, STEEL_DD, { mat: 'metal' });
  kit.box(0, wallH - 0.8, backZ + 0.25, W, 0.08, 0.08, 0xfff4e0, { mat: 'glow' });
  kit.box(leftX + 0.25, wallH - 0.8, 0, 0.08, 0.08, D, 0xfff4e0, { mat: 'glow' });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0x401010, toneMapped: false });
  const beacons: THREE.Mesh[] = [];
  for (const [x, z] of [[-hx + 2, backZ + 0.3], [hx - 2, backZ + 0.3], [leftX + 0.3, hz - 2]] as const) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), beaconMat); b.position.set(x, wallH - 0.4, z); group.add(b); beacons.push(b);
  }
  const beaconAt = beacons.map((b) => b.position.clone());
  // A camera in the corner, a sign on the wall.
  kit.box(-hx + 0.5, wallH - 0.6, backZ + 0.6, 0.3, 0.2, 0.5, 0xd8dce0, { mat: 'satin' });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 0.9), new THREE.MeshBasicMaterial({ map: canvasTex(512, 116, (g, w, h) => {
    g.fillStyle = '#1a1c20'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c8a830'; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#c8a830'; g.font = 'bold 64px monospace'; g.textAlign = 'center'; g.fillText('VAULT 03', w / 2, 82);
  }), toneMapped: false }));
  sign.position.set(-6 * sc, 4.2, backZ + 0.02); group.add(sign);

  // ---------------------------------------------------------------- cover
  ctx.boxes('gold').forEach((b, i) => goldPallet(kit, b, 60 + i));
  ctx.boxes('cart').forEach((b) => cashCart(kit, b));
  ctx.boxes('cash').forEach((b) => cashBricks(kit, b));
  ctx.boxes('safe').forEach((b) => safe(kit, b));
  ctx.boxes('deposit').forEach((b, i) => depositWall(kit, b, 80 + i));
  ctx.boxes('teller').forEach((b) => teller(kit, b));
  for (const b of ctx.boxes('gold')) group.add(lightPool(b.x, b.z, 2.2, 0xffd060, 0.18));
  // Mid-robbery: duffels being filled, bars dropped on the run, a drill still biting into a safe.
  const bags: [number, number, number, boolean][] = [[-18.2, -11.6, 0.3, true], [-17, 11.9, -0.2, false], [17.6, 11.4, 2.5, true], [12.4, -11.9, 0.1, true], [-1.8, 11.9, 1.5, false], [-11, -11.9, 0.15, true], [18.8, -2, 1.6, true], [-18.8, 1.8, 1.5, false]];
  for (const [x, z, ry, full] of bags) duffel(kit, x * sc, z * sc, ry, full);
  {
    const r = rng(311);
    for (const b of ctx.boxes('gold')) for (let i = 0; i < 4; i++) {
      const a = r() * Math.PI * 2, d = Math.max(b.w, b.d) / 2 + 0.3 + r() * 0.6;
      kit.box(b.x + Math.cos(a) * d, 0, b.z + Math.sin(a) * d * 0.7, 0.5, 0.09, 0.24, shade(GOLD, 0.95 + r() * 0.1), { mat: 'metal', ry: r() * 3 });
    }
  }
  const drillSafe = ctx.boxes('safe').find((b) => b.x < 0 && b.z < 0);
  const drillTip = drillSafe ? drill(kit, drillSafe.x + drillSafe.w / 2 + 0.75, drillSafe.z, 1) : null;
  const sparkTip = drillTip ? glowSprite(drillTip.x, drillTip.y, drillTip.z, 0.5, 0xffa040, 0.9) : null;
  if (sparkTip) group.add(sparkTip);
  const sparks = drillTip && !low ? Array.from({ length: 10 }, () => { const sp = glowSprite(0, -10, 0, 0.09, 0xffc060, 1); group.add(sp); return { sp, t: Math.random(), vx: 0, vy: 0, vz: 0 }; }) : [];
  // Smoke: rolling out of the blown door and hanging up under the lights. High up, so it never hides anyone.
  const smoke = low ? [] : Array.from({ length: 12 }, (_, i) => {
    const sp = glowSprite(0, -10, 0, 2, 0x5a5c60, 0); sp.material.blending = THREE.NormalBlending; group.add(sp);
    return { sp, t: i / 12 };
  });
  // Alarm beacons sweep red light round the vault, like the alarm has been tripped.
  const sweepers: THREE.Mesh[] = [];
  const sweepMats: THREE.ShaderMaterial[] = [];
  for (const p of beaconAt) {
    const pivot = new THREE.Group(); pivot.position.copy(p); group.add(pivot);
    const cone = beamCone(5, 1.8, 0xff2020, 0.1); cone.rotation.z = 1.25; // kept up off the floor: no red down there to mistake for the laser pivot.add(cone);
    sweepers.push(pivot as unknown as THREE.Mesh); sweepMats.push(cone.material as THREE.ShaderMaterial);
  }
  // Ceiling light pools.
  for (const [x, z] of [[-10, -6], [10, 6], [-10, 6], [10, -6], [0, 0]] as const) group.add(lightPool(x * sc, z * sc, 5, 0xe8f0ff, 0.1));

  // ---------------------------------------------------------------- the laser
  const pylonObj = ctx.sub();
  pylon(pylonObj.kit, hub);
  pylonObj.kit.flush();
  // The head turns with the beam: two emitters on a bar.
  const head = new THREE.Group();
  head.position.y = 1.84;
  group.add(head);
  {
    const hk = new Kit(head);
    hk.box(0, 0, 0, hub * 1.05, 0.28, 0.4, STEEL_DD, { mat: 'metal' });
    hk.cyl(0, 0.28, 0, 0.18, 0.14, STEEL, { seg: 12, mat: 'metal' });
    hk.flush();
  }
  // Emitter lenses down the pylon's two faces, one per beam height.
  const lensMat = new THREE.MeshBasicMaterial({ color: 0x501010, toneMapped: false });
  const lenses = new THREE.Group();
  group.add(lenses);
  for (const s of [-1, 1]) for (const y of [...HEIGHTS, 1.98]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.16), lensMat);
    l.position.set(s * hub * 0.42 + s * (y > 1.9 ? 0.12 : 0), y, 0); lenses.add(l);
  }

  // Beams: a hot core and a wider soft glow around it, per height, per half.
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffd0c8, transparent: true, opacity: 1, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending });
  const glowMat = new THREE.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.6, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending });
  type Beam = { core: THREE.Mesh; glow: THREE.Mesh; dot: THREE.Sprite; y: number };
  const beams: Beam[] = [];
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  for (let h = 0; h < 2; h++) for (const y of HEIGHTS) {
    const core = new THREE.Mesh(unitBox, coreMat), glow = new THREE.Mesh(unitBox, glowMat);
    core.renderOrder = 8; glow.renderOrder = 7;
    const dot = glowSprite(0, y, 0, 0.7, RED, 0.9);
    group.add(core, glow, dot);
    beams.push({ core, glow, dot, y });
  }

  let redK = 0;
  const clockOf = (f: { movers?: MoverDef[] }) => f.movers?.find((m) => m.kind === 'laserhub') ?? hubM;
  return {
    look: { bg: 0x101216, fog: [0x14161a, 40, 90], hemi: [0xd8e4f0, 0x3a3a42, 1.45], sun: [0xf0f4ff, 2.1], sunPos: [-8, 30, 12], exposure: 1.12, fpsBg: 0x14161a },
    update: (f) => {
      const m = clockOf(f);
      if (!m) return;
      const t = moverPhase(m, f.tick);
      const L = laserAt(t);
      const on = L.state === 'on', warn = L.state === 'warn';
      // Where it is (in the renderer's frame the angle turns the same way the sim's x/z do).
      head.rotation.y = -L.angle; lenses.rotation.y = -L.angle;
      const lines = L.state === 'off' ? [] : laserLines(arena, L.angle, sc);
      const flick = warn ? (Math.sin(f.time * (14 + L.u * 26)) > -0.6 ? 0.4 + 0.4 * L.u : 0.08) : 1;
      beams.forEach((b, i) => {
        const ln = lines[i < 3 ? 0 : 1];
        const vis = !!ln;
        b.core.visible = b.glow.visible = b.dot.visible = vis;
        if (!ln) return;
        const dx = ln.bx - ln.ax, dz = ln.bz - ln.az, len = Math.hypot(dx, dz);
        const ang = Math.atan2(-dz, dx);
        const cx = (ln.ax + ln.bx) / 2, cz = (ln.az + ln.bz) / 2;
        const thick = on ? 0.05 : 0.025, wide = on ? 0.2 + Math.sin(f.time * 31 + i) * 0.02 : 0.1;
        b.core.position.set(cx, b.y, cz); b.core.rotation.set(0, ang, 0); b.core.scale.set(len, thick, thick);
        b.glow.position.set(cx, b.y, cz); b.glow.rotation.set(0, ang, 0); b.glow.scale.set(len, wide, wide);
        b.dot.position.set(ln.bx, b.y, ln.bz);
        (b.dot.material as THREE.SpriteMaterial).opacity = on ? 0.95 : 0.4 * flick;
      });
      coreMat.opacity = on ? 1 : flick * 0.8;
      glowMat.opacity = on ? 0.55 + Math.sin(f.time * 17) * 0.06 : flick * 0.35;
      lensMat.color.setHex(on ? 0xff4040 : warn ? (flick > 0.2 ? 0xff3030 : 0x501010) : 0x501010);
      // Alarm: it's been ringing since they blew the door. Beacons flash and sweep all the time;
      // faster, brighter and the whole vault red while the laser is on.
      const want = on ? 1 : warn ? 0.55 : 0.2;
      redK += (want - redK) * Math.min(1, f.dt * 4);
      const flash = Math.sin(f.time * (on || warn ? 9 : 4.5)) > 0;
      beaconMat.color.setHex(flash ? 0xff2020 : 0x401010);
      for (const b of beacons) b.scale.setScalar(flash ? 1.2 : 1);
      sweepers.forEach((s, i) => { s.rotation.y = f.time * (on ? 3.2 : 1.8) + i * 2.1; });
      for (const m of sweepMats) m.uniforms.uOpacity.value = on ? 0.3 : warn ? 0.22 : 0.15;
      // The cut round the door frame still glows and breathes; the dark behind it flickers like a fire.
      cutMat.opacity = 0.55 + Math.sin(f.time * 2.3) * 0.15 + Math.sin(f.time * 13) * 0.05;
      (furnace.material as THREE.SpriteMaterial).opacity = 0.28 + Math.sin(f.time * 7) * 0.05 + Math.sin(f.time * 17.3) * 0.04;
      if (sparkTip && drillTip) {
        (sparkTip.material as THREE.SpriteMaterial).opacity = 0.6 + Math.random() * 0.4;
        sparkTip.scale.setScalar(0.35 + Math.random() * 0.25);
        for (const s of sparks) {
          s.t += f.dt * 2.2;
          if (s.t >= 1) { s.t = 0; s.sp.position.copy(drillTip); s.vx = 0.5 + Math.random() * 2; s.vy = 0.5 + Math.random() * 1.6; s.vz = (Math.random() - 0.5) * 2.4; }
          s.vy -= 9 * f.dt;
          s.sp.position.x += s.vx * f.dt; s.sp.position.y = Math.max(0.02, s.sp.position.y + s.vy * f.dt); s.sp.position.z += s.vz * f.dt;
          (s.sp.material as THREE.SpriteMaterial).opacity = 1 - s.t;
        }
      }
      for (let i = 0; i < smoke.length; i++) {
        const s = smoke[i];
        s.t = (s.t + f.dt * 0.05) % 1;
        // Out of the door, up and drifting along the back wall, thinning as it goes.
        const side = i % 2 ? 1 : -1;
        s.sp.position.set(doorX + side * s.t * 9 + Math.sin(f.time * 0.3 + i) * 0.5, DR * 0.9 + s.t * 2.4, backZ + 0.8 + s.t * 2);
        s.sp.scale.setScalar(2 + s.t * 4);
        (s.sp.material as THREE.SpriteMaterial).opacity = Math.min(1, s.t * 8) * (1 - s.t) * 0.6;
      }
    },
    lighting: () => ({ k: 1 - redK * 0.3, red: redK * 0.35 }),
  };
};
