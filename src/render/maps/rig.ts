import * as THREE from 'three';
import type { MoverDef } from '../../sim/types';
import { moverPhase } from '../../sim/arena';
import { RIG } from '../../sim/maps';
import { canvasTex, glowSprite, Kit, rng, softGlow } from './kit';
import type { FrameCtx } from './theme';
import { LOGO_PATHS, LOGO_VIEWBOX } from '../logo';

const [, , LOGO_W, LOGO_H] = LOGO_VIEWBOX.split(' ').map(Number);

/**
 * A piece of the fallen lighting rig (sim/maps.ts RIG, rigMovers). A long one is a box truss with lamps
 * clamped along its top chord and a black SNIPEFIGHT banner laced down both faces, so lying on the
 * mat it reads as the solid wall it is; a short one is a lamp bank, two road cases with lamps on
 * top. Fills its len x wid footprint (turned when it runs along z), its bottom at y 0.
 */
export function trussSection(len: number, wid: number) {
  const obj = new THREE.Group();
  const inner = new THREE.Group();
  if (wid > len) inner.rotation.y = Math.PI / 2;
  obj.add(inner);
  const k = new Kit(inner);
  const L = Math.max(len, wid), Wd = Math.min(len, wid), H = RIG.h, STEEL = 0xc4c8d0;
  const lamp = (x: number, y: number, z: number, tilt: number) => k.atR(x, y, z, tilt, 0, 0, () => {
    k.cyl(0, -0.16, 0, 0.13, 0.36, 0x18181c, { seg: 12, mat: 'satin' }); // the can
    k.cyl(0, 0.2, 0, 0.11, 0.02, 0xfff1c8, { seg: 12, mat: 'glow' }); // its lens
  });
  if (L < 2) {
    // A lamp bank: two black road cases, one knocked askew, cans spilled over the top.
    k.box(0, 0, 0, L, H * 0.55, Wd, 0x16161a, { mat: 'satin' });
    k.atR(0.05, H * 0.55, -0.03, 0, 0.25, 0, () => k.box(0, 0, 0, L * 0.9, H * 0.45, Wd * 0.9, 0x1e1e24, { mat: 'satin' }));
    for (const y of [0.04, H * 0.5]) for (const sx of [-1, 1]) k.box(sx * (L / 2 - 0.03), y, 0, 0.06, 0.06, Wd + 0.02, 0xa8acb4, { mat: 'metal' }); // case corners
    lamp(-0.3, H + 0.12, 0.2, 0.9); lamp(0.25, H + 0.1, -0.15, -0.6); lamp(0.1, H + 0.3, 0.3, 1.8);
    k.flush();
    return obj;
  }
  for (const y of [0.06, H - 0.06]) for (const z of [-1, 1]) k.rod(0, y, z * (Wd / 2 - 0.05), 0.045, L, STEEL, { mat: 'metal', seg: 8 });
  const n = Math.max(3, Math.round(L / 0.8)), step = L / n;
  for (let i = 0; i <= n; i++) {
    const x = -L / 2 + i * step;
    for (const z of [-1, 1]) k.box(x, 0.06, z * (Wd / 2 - 0.05), 0.05, H - 0.12, 0.05, STEEL, { mat: 'metal' }); // uprights
    k.box(x, H - 0.08, 0, 0.05, 0.05, Wd - 0.1, STEEL, { mat: 'metal' });
    if (i < n) for (const z of [-1, 1]) k.atR(x + step / 2, H / 2, z * (Wd / 2 - 0.05), 0, 0, (i % 2 ? 1 : -1) * Math.atan2(H - 0.12, step), () => k.box(0, -Math.hypot(H - 0.12, step) / 2, 0, 0.04, Math.hypot(H - 0.12, step), 0.04, STEEL, { mat: 'metal' }));
  }
  // Lamps on the top chord, cans tipped out to either side.
  const lamps = Math.max(2, Math.round(L / 1.4));
  for (let i = 0; i < lamps; i++) {
    const x = -L / 2 + L * (i + 0.5) / lamps, z = i % 2 ? 1 : -1;
    k.box(x, H, 0, 0.08, 0.12, 0.08, 0x2a2a30, { mat: 'metal' }); // the clamp
    lamp(x, H + 0.22, z * 0.1, z * 0.7);
  }
  k.flush();
  // The banner, both faces.
  const tex = canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#0e0e12'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#c8202c'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
    const sc = (w * 0.7) / LOGO_W;
    g.save(); g.translate(w * 0.15, h / 2 - (LOGO_H * sc) / 2); g.scale(sc, sc);
    LOGO_PATHS().forEach((d, i) => { g.fillStyle = i < 5 ? '#f2f2f2' : '#ff4650'; g.fill(new Path2D(d)); });
    g.restore();
  });
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  for (const z of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(L - 0.2, H - 0.3), mat);
    m.position.set(0, H / 2, z * (Wd / 2 - 0.08));
    if (z < 0) m.rotation.y = Math.PI;
    m.castShadow = true;
    inner.add(m);
  }
  return obj;
}


/**
 * The falling lighting rig, for any map whose movers include rigMovers() pieces (kind 'truss'):
 * hidden up in the dark until it starts to go, it sways and sparks while the floor under each
 * piece flashes red, then the whole thing comes down piece by piece (sparks, smoke, flying
 * wreckage that stays on the floor, scorch marks, the lights stuttering) and lies there, cables
 * spitting sparks, for the rest of the round. A map's ThemeBuild hands `mover` the truss movers
 * and calls `update` each frame; `rumble` shakes the camera, `flicker` (0 to ~1.4) is how hard
 * its own lights should stutter right now.
 */
export function rigRenderer(group: THREE.Group, low: boolean) {
  const r = rng(97);
  // Smoke and dust thrown up where it lands.
  const smoke = Array.from({ length: low ? 40 : 80 }, () => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softGlow(), color: 0x5a5452, transparent: true, opacity: 0, depthWrite: false }));
    s.visible = false;
    group.add(s);
    return { s, life: -1, x: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  });
  let smokeI = 0;
  const puff = () => { const d = smoke[smokeI++ % smoke.length]; d.life = 0; return d; };
  let slam = 0;
  // The lighting rig: hidden up in the dark until it starts to go, then it falls and stays,
  // smoking and spitting sparks, with wreckage strewn round it.
  const rigs: { obj: THREE.Group; m: MoverDef; i: number; warn: THREE.Mesh; scorch: THREE.Mesh; down: boolean; nextSpark: number }[] = [];
  const sparkPool = Array.from({ length: low ? 70 : 140 }, (_, i) => {
    const sp = glowSprite(0, 0, 0, 0.22, i % 3 ? 0xffd27a : 0xfff4d0, 0);
    sp.visible = false;
    group.add(sp);
    return { s: sp, life: -1, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  });
  let sparkI = 0;
  const spark = (x: number, y: number, z: number, speed: number, up: number) => {
    const sp = sparkPool[sparkI++ % sparkPool.length];
    const a = r() * Math.PI * 2;
    sp.life = 0; sp.max = 0.5 + r() * 0.7; sp.x = x; sp.y = y; sp.z = z;
    sp.vx = Math.cos(a) * speed * (0.3 + r()); sp.vz = Math.sin(a) * speed * (0.3 + r()); sp.vy = up * (0.4 + r());
  };
  // Wreckage: chunks of steel, glass and lamp housings thrown out on impact, left lying on the mat.
  const debrisGeo = new THREE.BoxGeometry(1, 1, 1);
  const debrisMats = [0x2a2a30, 0xa8acb4, 0x16161a, 0xc8202c].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: c === 0xa8acb4 ? 0.7 : 0.1 }));
  const debris = Array.from({ length: low ? 40 : 90 }, (_, i) => {
    const m = new THREE.Mesh(debrisGeo, debrisMats[i % debrisMats.length]);
    m.visible = false;
    m.castShadow = !low;
    group.add(m);
    return { m, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, live: false };
  });
  let debrisI = 0;
  const scorchTex = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(10,8,8,0.9)'); gr.addColorStop(0.6, 'rgba(20,14,12,0.5)'); gr.addColorStop(1, 'rgba(20,14,12,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  let flicker = 0; // the map's lights stutter as the rig comes down
  return {
    /** The model for a truss mover (null for anything else). */
    mover(m: MoverDef, i: number): THREE.Object3D | null {
      if (m.kind !== 'truss') return null;
      const obj = trussSection(m.len, m.wid);
      obj.visible = false;
      const warn = new THREE.Mesh(new THREE.PlaneGeometry(m.len + 0.6, m.wid + 0.6), new THREE.MeshBasicMaterial({ color: 0xff2a20, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
      warn.rotation.x = -Math.PI / 2;
      warn.renderOrder = 3;
      const scorch = new THREE.Mesh(new THREE.PlaneGeometry(m.len + 2.4, m.wid + 2.4), new THREE.MeshBasicMaterial({ map: scorchTex, transparent: true, opacity: 0, depthWrite: false }));
      scorch.rotation.x = -Math.PI / 2;
      scorch.renderOrder = 2;
      group.add(warn, scorch);
      rigs.push({ obj, m, i, warn, scorch, down: false, nextSpark: 0 });
      return obj;
    },
    rumble: () => slam,
    flicker: () => flicker,
    update(f: FrameCtx) {
      // The lighting rig: it sways and sparks up above while the mat under it flashes, then the
      // whole thing comes down piece by piece: sparks, smoke, flying wreckage, the lights stuttering.
      let anyRigUp = false;
      for (const g of rigs) {
        const now = f.movers?.[g.i];
        if (now?.kind === g.m.kind) g.m = now;
        const ks = g.m.keys!, land = ks[2], p = moverPhase(g.m, f.tick), hit = land.t;
        const warnK = (p - (hit - RIG.warn)) / RIG.warn; // 0..1 through the warning
        const shown = warnK >= 0;
        g.obj.visible = shown;
        const down = p >= hit;
        const half = Math.max(g.m.len, g.m.wid) / 2, alongX = g.m.len >= g.m.wid;
        const along = () => (r() - 0.5) * 2 * half;
        if (down && !g.down && p - hit < 30) {
          // Impact.
          slam = 1; flicker = Math.max(flicker, 1.4);
          for (let i = 0; i < 22; i++) { const dd = puff(); const u = along(); dd.x = land.x + (alongX ? u : (r() - 0.5) * 1.4); dd.z = land.z + (alongX ? (r() - 0.5) * 1.4 : u); dd.vx = (dd.x - land.x) * 1.5 + (r() - 0.5) * 3; dd.vz = (dd.z - land.z) * 1.5 + (r() - 0.5) * 3; dd.vy = 0.8 + r() * 2.2; }
          for (let i = 0; i < (low ? 20 : 40); i++) { const u = along(); spark(land.x + (alongX ? u : 0), 0.3 + r(), land.z + (alongX ? 0 : u), 7, 7); }
          for (let i = 0; i < (low ? 8 : 16); i++) {
            const d = debris[debrisI++ % debris.length], u = along();
            d.live = true; d.m.visible = true;
            d.x = land.x + (alongX ? u : 0); d.z = land.z + (alongX ? 0 : u); d.y = 0.6 + r();
            const a = r() * Math.PI * 2, sp = 2 + r() * 5;
            d.vx = Math.cos(a) * sp; d.vz = Math.sin(a) * sp; d.vy = 2 + r() * 4; d.spin = (r() - 0.5) * 20;
            const sz = 0.08 + r() * 0.22;
            d.m.scale.set(sz * (1 + r() * 2), sz * 0.5, sz);
          }
        }
        g.down = down;
        (g.warn.material as THREE.MeshBasicMaterial).opacity = shown && !down ? 0.25 + 0.3 * Math.max(0, Math.sin(f.time * (8 + warnK * 18))) : 0;
        g.warn.position.set(land.x, 0.03, land.z);
        (g.scorch.material as THREE.MeshBasicMaterial).opacity = down ? 0.75 : 0;
        g.scorch.position.set(land.x, 0.025, land.z);
        if (!shown) continue;
        g.obj.position.set(land.x, 0, land.z);
        g.obj.rotation.set(0, 0, 0);
        if (down) {
          g.obj.rotation.set(0, (g.m.variant! % 2 ? 1 : -1) * 0.04, (g.m.variant! % 2 ? 1 : -1) * 0.03); // lies where it fell, a little askew
          // Torn cables: a shower of sparks now and then for the rest of the round.
          g.nextSpark -= f.dt;
          if (g.nextSpark <= 0) {
            g.nextSpark = 0.8 + r() * 2.5;
            const u = along(), n = 4 + Math.floor(r() * 6);
            for (let i = 0; i < n; i++) spark(land.x + (alongX ? u : 0), RIG.h, land.z + (alongX ? 0 : u), 1.6, 3);
            if (r() < 0.5) { const dd = puff(); dd.x = land.x + (alongX ? u : 0); dd.z = land.z + (alongX ? 0 : u); dd.vx = 0.3; dd.vz = 0.2; dd.vy = 1.6; }
          }
          continue;
        }
        anyRigUp = true;
        const fall = (p - (hit - RIG.drop)) / RIG.drop;
        const tip = (g.m.variant! % 2 ? 1 : -1);
        if (fall < 0) {
          // Hanging, creaking: a sway that grows, one end slipping, sparks raining off it.
          g.obj.position.y = RIG.hang;
          g.obj.rotation.x = Math.sin(f.time * 3.1 + g.i) * 0.05 * warnK;
          g.obj.rotation.z = tip * 0.12 * warnK * warnK;
          if (r() < 0.05 + warnK * 0.25) { const u = along(); spark(land.x + (alongX ? u : 0), RIG.hang, land.z + (alongX ? 0 : u), 0.8, 0.5); }
        } else {
          g.obj.position.y = RIG.hang * (1 - fall * fall);
          g.obj.rotation.z = tip * 0.12 * (1 - fall);
        }
      }
      if (anyRigUp) flicker = Math.max(flicker, 0.25);
      for (const sp of sparkPool) {
        if (sp.life < 0) continue;
        sp.life += f.dt;
        sp.vy -= 14 * f.dt;
        sp.x += sp.vx * f.dt; sp.y += sp.vy * f.dt; sp.z += sp.vz * f.dt;
        if (sp.y < 0.05) { sp.y = 0.05; sp.vy *= -0.35; sp.vx *= 0.6; sp.vz *= 0.6; }
        if (sp.life > sp.max) { sp.life = -1; sp.s.visible = false; continue; }
        sp.s.visible = true;
        sp.s.position.set(sp.x, sp.y, sp.z);
        (sp.s.material as THREE.SpriteMaterial).opacity = 1 - sp.life / sp.max;
      }
      for (const d of debris) {
        if (!d.live) continue;
        d.vy -= 14 * f.dt;
        d.x += d.vx * f.dt; d.y += d.vy * f.dt; d.z += d.vz * f.dt;
        d.m.rotation.x += d.spin * f.dt; d.m.rotation.y += d.spin * 0.7 * f.dt;
        if (d.y < 0.03) { d.y = 0.03; d.vy *= -0.3; d.vx *= 0.5; d.vz *= 0.5; d.spin *= 0.5; if (Math.abs(d.vy) < 0.4) { d.vy = 0; d.vx = 0; d.vz = 0; d.spin = 0; d.m.rotation.x = 0; } }
        d.m.position.set(d.x, d.y, d.z);
      }
      // A new round: the rig is back up, the wreckage swept away.
      if (rigs.length && !rigs.some((g) => g.obj.visible)) for (const d of debris) if (d.live) { d.live = false; d.m.visible = false; }
      flicker = Math.max(0, flicker - f.dt);
      for (const d of smoke) {
        if (d.life < 0) continue;
        d.life += f.dt;
        const k = d.life / 1.6;
        if (k >= 1) { d.life = -1; d.s.visible = false; continue; }
        d.s.visible = true;
        d.s.position.set(d.x + d.vx * d.life, 0.2 + d.vy * d.life, d.z + d.vz * d.life);
        d.s.scale.setScalar(0.8 + k * 2.6);
        (d.s.material as THREE.SpriteMaterial).opacity = 0.65 * (1 - k);
      }
      slam = Math.max(0, slam - f.dt * 2.5);
    },
  };
}
