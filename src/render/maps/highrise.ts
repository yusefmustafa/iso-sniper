import * as THREE from 'three';
import type { Box } from '../../sim/types';
import { moverAt, moverPhase } from '../../sim/arena';
import { HELI } from '../../sim/maps';
import type { MoverDef } from '../../sim/types';
import { canvasTex, css, floorMesh, glowSprite, Kit, rng, softGlow, speckle, tickWind, windMat } from './kit';
import type { ThemeFn } from './theme';

/** The helipad's radius (7.6 m since 2026-12-12; was 6.2): the crash kills all of it (HELI.pad). */
const HELI_PAD = HELI.pad;

/**
 * Highrise: the roof of a skyscraper on a clear, windy day. A helipad in the middle, a
 * stairwell, a water tower, humming air-con units. Around it, the city drops away: towers,
 * clouds sliding by below, a helicopter circling. Twenty seconds into each round it loses its tail
 * rotor, spirals in smoking and crash-lands on the helipad; the burning wreck is cover in the
 * middle for the rest of the round (yusef 2026-12-02, replacing the tower crane).
 */

// An original light twin-engine utility helicopter: navy over white, a gold cheat line.
const NAVY = 0x1c2a44, WHITE = 0xe9ebee, GOLD = 0xd8a830, GLASS = 0x2a4256, DARK = 0x22262c, STEEL = 0x8a9098, BLADE = 0x2a2c30;

/**
 * A smooth body lofted through cross-sections along x: each a rounded rectangle (a superellipse,
 * `p` the squareness) `hw` half wide and `hh` half high around height `y`. Capped at both ends.
 */
function loft(sec: { x: number; hw: number; hh: number; y: number }[], n = 22, p = 2.8): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const e = 2 / p;
  for (const s of sec) {
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t);
      pos.push(s.x, s.y + Math.sign(sn) * Math.abs(sn) ** e * s.hh, Math.sign(c) * Math.abs(c) ** e * s.hw);
    }
  }
  for (let j = 0; j < sec.length - 1; j++) for (let i = 0; i < n; i++) {
    const a = j * n + i, b = j * n + ((i + 1) % n), c = a + n, d = b + n;
    idx.push(a, c, b, b, c, d);
  }
  // Caps: a fan round each end's middle.
  for (const [j, flip] of [[0, false], [sec.length - 1, true]] as const) {
    const s = sec[j], m = pos.length / 3;
    pos.push(s.x, s.y, 0);
    for (let i = 0; i < n; i++) { const a = j * n + i, b = j * n + ((i + 1) % n); if (flip) idx.push(m, a, b); else idx.push(m, b, a); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// The fuselage's sections, nose (+x) to tail; CABIN_END is where the cabin pod meets the boom.
const NOSE = [
  { x: 3.05, hw: 0.06, hh: 0.06, y: 0.12 }, { x: 2.95, hw: 0.36, hh: 0.36, y: 0.1 }, { x: 2.7, hw: 0.62, hh: 0.62, y: 0.12 },
  { x: 2.3, hw: 0.82, hh: 0.84, y: 0.18 }, { x: 1.6, hw: 0.94, hh: 0.98, y: 0.26 }, { x: 0.6, hw: 0.98, hh: 1.04, y: 0.3 },
  { x: -0.6, hw: 0.97, hh: 1.03, y: 0.32 }, { x: -1.3, hw: 0.86, hh: 0.92, y: 0.38 }, { x: -1.9, hw: 0.56, hh: 0.62, y: 0.56 },
];
const CABIN_END = -2.3;
const BOOM = [{ x: CABIN_END, hw: 0.3, hh: 0.33, y: 0.74 }, { x: -3.6, hw: 0.24, hh: 0.26, y: 0.82 }, { x: -5.3, hw: 0.17, hh: 0.2, y: 0.88 }, { x: -5.75, hw: 0.12, hh: 0.16, y: 0.9 }];

/** The cabin pod: fuselage to the boom root, glazing, doors, windows, panel lines, engines on top. `burnt` sooty for the wreck. */
function heliCabin(k: Kit, burnt = false) {
  const body = burnt ? 0x2e3e62 : NAVY, white = burnt ? 0xb8b6b0 : WHITE;
  k.part(loft([...NOSE, { x: CABIN_END, hw: 0.32, hh: 0.36, y: 0.72 }], 24, 3.0), body, 0, 0, 0, { mat: 'glossy' });
  // The white belly: a slightly fuller loft cut off by the navy above (it shows below the cheat line).
  k.part(loft(NOSE.slice(1, 8).map((s) => ({ x: s.x, hw: s.hw + 0.012, hh: s.hh * 0.55, y: s.y - s.hh * 0.47 })), 24, 3.0), white, 0, 0, 0, { mat: 'satin' });
  // Gold cheat line along each side.
  for (const sz of [-1, 1]) k.box(0.3, 0.02, sz * 0.985, 4.4, 0.07, 0.03, GOLD, { mat: 'metal', shadow: false });
  // The canopy: a big wraparound windscreen and roof windows, framed.
  if (!burnt) {
    const glass = new THREE.SphereGeometry(1, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.55);
    glass.scale(1.05, 0.82, 0.9);
    k.part(glass, GLASS, 1.95, 0.42, 0, { mat: 'glossy', rz: -1.05, shadow: false });
    for (const a of [-0.55, 0, 0.55]) k.atR(2.05, 0.62, 0, a, 0, -0.95, () => k.box(0, 0, 0, 0.04, 1.05, 0.04, DARK, { mat: 'satin', shadow: false })); // frame bars
  } else {
    // Shattered: the frame left, jagged shards of glass.
    for (const a of [-0.55, 0, 0.55]) k.atR(2.05, 0.62, 0, a, 0, -0.95, () => k.box(0, 0, 0, 0.05, 0.9, 0.05, DARK, { mat: 'satin' }));
    for (let i = 0; i < 6; i++) k.atR(2.2 + (i % 3) * 0.2, 0.3 + (i % 2) * 0.4, -0.5 + i * 0.2, i * 0.7, i, 0.4, () => k.part(new THREE.ConeGeometry(0.16, 0.42, 3), GLASS, 0, 0, 0, { mat: 'glossy' }));
  }
  for (const sz of [-1, 1]) {
    const z = sz * 0.975;
    // Cockpit door (with its window) and the sliding cabin door behind, outlined in panel lines.
    k.box(1.15, -0.1, z, 0.95, 1.0, 0.035, burnt ? 0x2a2e34 : GLASS, { mat: 'glossy', shadow: false });
    k.box(-0.35, 0.05, z, 1.25, 0.62, 0.035, burnt ? 0x2a2e34 : GLASS, { mat: 'glossy', shadow: false });
    for (const [x, w] of [[1.66, 0.03], [0.62, 0.03], [0.32, 0.03], [-1.02, 0.03]] as const) k.box(x, -0.62, z, w, 1.45, 0.04, DARK, { shadow: false });
    k.box(-0.35, 0.72, z, 1.36, 0.03, 0.04, DARK, { shadow: false }); // the sliding door's rail
    k.box(0.9, -0.05, sz * 0.99, 0.12, 0.04, 0.03, STEEL, { mat: 'metal', shadow: false }); // handle
    k.box(0.4, -0.92, sz * 0.8, 0.5, 0.05, 0.22, STEEL, { mat: 'metal' }); // step
    // Registration-style lettering (made up): little white blocks.
    for (let i = 0; i < 5; i++) k.box(-1.5 + i * 0.13, 0.52, sz * 0.9, 0.09, 0.14, 0.02, burnt ? 0x3a3a3a : WHITE, { shadow: false, ry: 0 });
  }
  // The roof: twin engine cowling, intakes, exhausts, the mast fairing.
  k.part(loft([{ x: 1.0, hw: 0.2, hh: 0.12, y: 1.3 }, { x: 0.6, hw: 0.58, hh: 0.3, y: 1.42 }, { x: -1.0, hw: 0.6, hh: 0.32, y: 1.42 }, { x: -1.7, hw: 0.36, hh: 0.2, y: 1.3 }], 18, 3.2), body, 0, 0, 0, { mat: 'glossy' });
  for (const sz of [-1, 1]) {
    k.box(0.45, 1.3, sz * 0.58, 0.32, 0.2, 0.06, 0x111316, { shadow: false }); // intake grille
    k.rod(-1.65, 1.4, sz * 0.32, 0.11, 0.5, burnt ? 0x1a1a1a : 0x4a4e54, { mat: 'metal', rz: 0.25 }); // exhaust
    k.box(-0.3, 1.55, sz * 0.61, 1.2, 0.025, 0.02, DARK, { shadow: false }); // cowling seam
  }
  k.cyl(0, 1.7, 0, 0.16, 0.38, STEEL, { mat: 'metal', seg: 12 }); // the mast
  k.cyl(0, 1.72, 0, 0.32, 0.08, 0x5a5e64, { mat: 'metal', seg: 16 }); // swashplate
  // Pitot tube and antennas.
  k.rod(2.95, 0.55, 0.32, 0.02, 0.5, STEEL, { mat: 'metal' });
  k.box(-1.0, -0.98, 0, 0.04, 0.3, 0.2, DARK, { shadow: false });
  k.box(-1.2, 1.74, 0, 0.3, 0.02, 0.02, DARK, { shadow: false, rz: 0.4 });
}

/** The tail boom and its tail: stabilizer with end plates, the fin, the tail-rotor shroud. Boom root at x = 0. */
function heliTail(k: Kit, burnt = false) {
  const body = burnt ? 0x2e3e62 : NAVY;
  k.part(loft(BOOM.map((s) => ({ ...s, x: s.x - CABIN_END })), 16, 2.4), body, 0, 0, 0, { mat: 'glossy' });
  const L = -5.75 - CABIN_END; // boom end, from its root
  k.box(-1.9, 0.86, 0, 0.5, 0.05, 1.9, body, { mat: 'glossy' }); // horizontal stabilizer
  for (const sz of [-1, 1]) k.box(-1.95, 0.6, sz * 0.95, 0.45, 0.55, 0.04, body, { mat: 'glossy' }); // end plates
  for (const sz of [-1, 1]) k.box(-1.66, 0.9, sz * 0.94, 0.1, 0.06, 0.03, WHITE, { mat: 'glow', emissive: sz < 0 ? 0xff3020 : 0x30ff60, shadow: false }); // nav lights
  // The fin, swept back, with the shrouded tail rotor at its foot.
  const fin = new THREE.Shape();
  fin.moveTo(0, 0); fin.lineTo(0.9, 0); fin.lineTo(0.35, 1.5); fin.lineTo(-0.15, 1.5); fin.lineTo(0, 0);
  const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.08, bevelEnabled: false });
  fg.translate(0, 0, -0.04);
  k.part(fg, body, L - 0.25, 1.0, 0, { mat: 'glossy', ry: Math.PI });
  k.part(new THREE.TorusGeometry(0.42, 0.09, 8, 22), body, L + 0.05, 0.98, 0, { mat: 'glossy' }); // the shroud
  k.box(L + 0.05, 1.45, 0, 0.14, 0.06, 0.12, WHITE, { mat: 'glow', emissive: 0xffffff, shadow: false }); // tail strobe
  for (const sz of [-1, 1]) k.box(L - 0.4, 0.95, sz * 0.13, 0.7, 0.12, 0.02, GOLD, { mat: 'metal', shadow: false }); // tail stripe
  k.box(L - 0.1, 0.5, 0, 0.5, 0.05, 0.05, STEEL, { mat: 'metal', rz: 0.5 }); // tail skid
}

/** Landing skids: two long tubes upturned at the front, on curved cross tubes. */
function heliSkids(k: Kit, bent = 0) {
  for (const sz of [-1, 1]) {
    const tw = sz > 0 ? bent : 0;
    k.atR(0, 0, 0, tw, 0, 0, () => {
      k.rod(-0.1, -1.0, sz * 1.0, 0.055, 3.0, STEEL, { mat: 'metal' });
      k.rod(1.55, -0.88, sz * 1.0, 0.055, 0.45, STEEL, { mat: 'metal', rz: 0.55 });
      k.rod(-1.65, -0.97, sz * 1.0, 0.055, 0.12, STEEL, { mat: 'metal', rz: -0.4 });
    });
  }
  for (const x of [0.75, -0.85]) {
    const arc = new THREE.TorusGeometry(1.0, 0.05, 6, 16, Math.PI);
    arc.scale(1, 0.62, 1);
    k.part(arc, STEEL, x, -1.0, 0, { mat: 'metal', ry: Math.PI / 2 });
  }
}

/** One main rotor blade along +x from the hub: tapered, a slight droop, a white tip. */
function heliBlade(k: Kit, len: number, droop = 0.03) {
  k.atR(0, 0, 0, 0, 0, -droop, () => {
    k.box(0.45 + (len - 0.7) / 2, -0.025, 0, len - 0.7, 0.05, 0.3, BLADE, { mat: 'satin', shadow: false });
    k.box(len - 0.12, -0.026, 0, 0.24, 0.052, 0.3, WHITE, { mat: 'satin', shadow: false });
    k.box(0.3, -0.04, 0, 0.32, 0.08, 0.18, STEEL, { mat: 'metal', shadow: false }); // the grip
  });
}

/** The helicopter in the air, nose along +x: about 8.8 m long, a 10 m rotor. */
function helicopter(): { obj: THREE.Group; rotor: THREE.Group; tail: THREE.Group; blur: THREE.Mesh } {
  const obj = new THREE.Group();
  const k = new Kit(obj);
  heliCabin(k);
  k.at(CABIN_END, 0, 0, 0, () => heliTail(k));
  heliSkids(k);
  k.flush();
  obj.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = false; });
  const rotor = new THREE.Group();
  const rk = new Kit(rotor);
  rk.cyl(0, -0.08, 0, 0.22, 0.16, STEEL, { mat: 'metal', seg: 14 });
  rk.cone(0, 0.08, 0, 0.16, 0.14, 0x5a5e64, { mat: 'metal', seg: 12 });
  for (let i = 0; i < 4; i++) rk.at(0, 0, 0, (i * Math.PI) / 2, () => heliBlade(rk, 5.0));
  rk.flush();
  rotor.position.set(0, 2.2, 0);
  obj.add(rotor);
  // The blur of the spinning disc, so it reads as turning fast.
  const blur = new THREE.Mesh(new THREE.CircleGeometry(5.0, 40), new THREE.MeshBasicMaterial({ color: 0x1a1c20, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
  blur.rotation.x = -Math.PI / 2; blur.position.set(0, 2.17, 0);
  obj.add(blur);
  const tail = new THREE.Group();
  const tk = new Kit(tail);
  for (let i = 0; i < 6; i++) tk.atR(0, 0, 0, 0, 0, (i * Math.PI) / 3, () => tk.box(0, 0.17, 0, 0.07, 0.34, 0.02, BLADE, { shadow: false }));
  tk.flush();
  tail.position.set(-5.7, 0.98, 0);
  obj.add(tail);
  obj.add(glowSprite(-0.5, 1.82, 0, 0.7, 0xff2020, 0.9)); // the beacon
  obj.add(glowSprite(2.9, -0.35, 0, 0.9, 0xfff4d8, 0.8)); // landing light
  return { obj, rotor, tail, blur };
}

/**
 * The wreck: the cabin pod rolled onto its side across the pad, the canopy smashed in, soot
 * everywhere; the tail boom torn off and lying beside it; rotor blades snapped and bent down to
 * the ground; a skid wrenched up; a cowling panel thrown clear. All inside the HELI.size square
 * that blocks you (and shots), so what looks solid is solid.
 */
function heliWreck(k: Kit) {
  const S = HELI.size / 2;
  k.at(0, 0, 0, Math.PI / 4, () => {
    // The pod came down hard on its belly: skids splayed flat, leaning over, nose dug in.
    k.atR(0.1, 0.7, 0, 0.22, 0, -0.1, () => { k.at(0, 0, 0, 0, () => {
      heliCabin(k, true); heliSkids(k, -0.9);
      // Scorch on the skin round the engines and the smashed nose.
      for (const [x, y, z, r] of [[-0.6, 1.25, 0.45, 0.5], [2.35, 0.55, 0.35, 0.4], [0.1, 1.35, -0.4, 0.45]] as const) k.sphere(x, y, z, r, 0x0e0e10, { seg: 8, sy: 0.35, mat: 'rough' });
      // The rotor head still on its mast, the blades snapped short and bent down to the pad.
      k.at(0, 2.2, 0, 0, () => {
        k.cyl(0, -0.08, 0, 0.22, 0.16, STEEL, { mat: 'metal', seg: 14 });
        for (let i = 0; i < 4; i++) k.at(0, 0, 0, (i * Math.PI) / 2 + 0.5, () => heliBlade(k, [2.3, 1.7, 2.1, 1.3][i], [0.75, 0.95, 0.6, 0.85][i]));
      });
    }, 0.86); });
    // The boom, torn off at the root and lying behind it, its fin up.
    k.atR(-2.15, 0.22, 0.55, 0.2, 0.35, 0.04, () => k.at(0, -0.8, 0, 0, () => heliTail(k, true), 0.5));
  });
  // Bits thrown clear on the pad: a cowling panel, a door, a snapped blade end.
  k.box(-S + 0.5, 0, S - 0.6, 0.9, 0.06, 0.55, NAVY, { mat: 'glossy', ry: 0.6 });
  k.box(S - 0.6, 0, -S + 0.7, 0.7, 0.05, 0.9, 0x141a26, { mat: 'glossy', ry: -0.4 });
  k.box(S - 0.5, 0, S - 0.9, 1.1, 0.05, 0.26, BLADE, { mat: 'satin', ry: 1.1 });
}

/**
 * Rubble the crash throws onto the pad (sim/maps.ts HELI_RUBBLE, movers kind 'heliBit'), drawn inside
 * its len x wid footprint and 1.6 m tall like its box, so what looks solid is solid. Built from torn,
 * askew bits (no clean boxes), each of the four a different chunk of the helicopter:
 * 0: a slab of cabin skin torn off with its window, standing on a crumpled belly; 2: the tail, its boom
 * snapped short and the fin up; 1: the engine on its side, cowling peeled back; 3: the gearbox with the
 * rotor mast and two snapped blade roots.
 */
function heliRubble(k: Kit, variant: number, len: number, wid: number) {
  const SKIN = 0x2e3e62, SOOT = 0x0e0e10, RAW = 0x6a6e76;
  const rr = rng(41 + variant * 7);
  const j = (a: number) => (rr() - 0.5) * 2 * a; // a little jitter
  const soot = (pts: readonly (readonly [number, number, number, number])[]) => { for (const [x, y, z, r] of pts) k.sphere(x, y, z, r, SOOT, { seg: 7, sy: 0.35, mat: 'rough' }); };
  const L = len / 2 - 0.1, D = wid / 2 - 0.08;
  if (variant === 0) {
    // The belly: buckled into three bits at odd angles.
    for (const [x, w] of [[-L + 0.4, 0.8], [0, 0.75], [L - 0.38, 0.72]] as const) k.atR(x, 0, j(0.06), j(0.12), j(0.18), j(0.1), () => k.box(0, 0, 0, w, 0.22 + rr() * 0.18, wid - 0.25, NAVY, { mat: 'rough' }));
    // The torn side panel leaning back, its top edge ragged (strips of uneven height).
    k.atR(j(0.05), 0.15, -0.08, 0.16, 0.05, 0.05, () => {
      const n = 7;
      for (let i = 0; i < n; i++) {
        const w = (2 * L - 0.1) / n, x = -L + 0.05 + w * (i + 0.5), hh = 0.95 + rr() * 0.42;
        k.atR(x, 0, 0, j(0.06), 0, j(0.08), () => k.box(0, 0, 0, w + 0.03, hh, 0.1, i % 3 === 1 ? 0x24324f : SKIN, { mat: 'glossy' }));
      }
      k.atR(0.1, 0.62, 0.06, 0, 0, 0.05, () => k.box(0, 0, 0, 2 * L - 0.5, 0.07, 0.02, GOLD, { mat: 'metal', shadow: false })); // the cheat line
      k.box(-0.5, 0.66, 0.06, 0.55, 0.34, 0.02, GLASS, { mat: 'glossy', shadow: false }); // a window, blown out dark
      for (const x of [-0.7, 0.05, 0.75]) k.atR(x, 0.9, -0.05, 0, 0, 0.5 + j(0.3), () => k.box(0, 0, 0, 0.05, 0.55, 0.05, RAW, { mat: 'metal' })); // ribs sprung loose
    });
    k.atR(0.5, 0.25, 0.18, 0.2, 0.4, 0.75, () => k.box(0, 0, 0, 0.95, 0.04, 0.2, BLADE, { mat: 'satin' })); // a blade end leaning on it
    soot([[0.55, 1.0, 0.0, 0.42], [-0.75, 0.55, 0.05, 0.38], [0.0, 0.2, 0.1, 0.5]]);
  } else if (variant === 2) {
    // The tail boom, snapped short and lying along the ground, the fin standing up off its end.
    k.atR(0.15, 0.3, 0, 0, 0, 0.06, () => k.rod(0, 0, 0, 0.27, 2 * L - 0.55, NAVY, { mat: 'glossy', seg: 10 }));
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; k.atR(-L + 0.42, 0.3 + Math.sin(a) * 0.22, Math.cos(a) * 0.22, a, 0, 0.3 + j(0.4), () => k.box(0, 0, 0, 0.2 + rr() * 0.15, 0.03, 0.1, RAW, { mat: 'metal' })); } // the torn root, petals of skin
    const fin = new THREE.Shape();
    fin.moveTo(0, 0); fin.lineTo(0.75, 0); fin.lineTo(0.32, 1.25); fin.lineTo(0.05, 1.3); fin.lineTo(-0.08, 0.7); fin.lineTo(0, 0);
    const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.07, bevelEnabled: false });
    fg.translate(0, 0, -0.035);
    k.atR(L - 0.85, 0.28, 0, 0.12, 0, 0, () => k.part(fg, NAVY, 0, 0, 0, { mat: 'glossy' }));
    k.atR(L - 0.55, 0.55, 0.16, 0.12, 0, 0, () => k.part(new THREE.TorusGeometry(0.3, 0.07, 6, 16, 4.2), 0x24324f, 0, 0, 0, { mat: 'glossy' })); // the shroud, cracked open
    k.atR(-0.3, 0.6, 0, 0.5, 0.2, -0.15, () => k.box(0, 0, 0, 0.5, 0.04, 0.6, NAVY, { mat: 'glossy' })); // the stabilizer, bent up
    soot([[0.3, 0.45, 0.1, 0.45], [L - 0.5, 0.9, 0.04, 0.3]]);
  } else if (variant === 1) {
    // The engine on its side, the cowling peeled back off it.
    k.atR(0, 0, 0, 0.08, 0.12, 0.06, () => {
      k.box(0, 0, 0, 2 * L - 0.15, 0.75, 2 * D - 0.35, DARK, { mat: 'metal' });
      k.at(0, 0, 0, Math.PI / 2, () => k.rod(0, 1.05, 0.05, 0.3, 2 * D - 0.15, STEEL, { mat: 'metal', seg: 12 })); // the turbine
      k.at(0, 0, 0, Math.PI / 2, () => k.rod(-D + 0.12, 1.05, 0.05, 0.34, 0.08, DARK, { mat: 'metal', seg: 12 })); // its intake ring
    });
    k.atR(0.3, 0.75, -0.35, -0.7, 0.2, 0.3, () => k.box(0, 0, 0, 0.5, 0.04, 0.7, NAVY, { mat: 'glossy' })); // cowling, peeled up
    k.atR(-0.35, 0.95, 0.4, 0.4, 0, -0.6, () => k.box(0, 0, 0, 0.45, 0.04, 0.5, 0x24324f, { mat: 'glossy' }));
    k.cyl(0.3, 1.15, -0.45, 0.12, 0.35, 0x3a3a3e, { mat: 'metal', seg: 9, r2: 0.15, rz: 0.35 }); // the exhaust, bent
    for (let i = 0; i < 5; i++) k.atR(j(L - 0.2), 0, j(D - 0.2), 0, rr() * 3, 0, () => k.box(0, 0, 0, 0.18 + rr() * 0.2, 0.05, 0.12, RAW, { mat: 'metal' })); // bits round it
    soot([[0.15, 0.85, 0.25, 0.38], [-0.3, 0.35, -0.45, 0.32]]);
  } else {
    // The gearbox, the rotor mast still in it, two blade roots snapped off at angles.
    k.atR(0, 0, 0, -0.1, -0.2, 0.08, () => {
      k.box(0, 0, 0, 2 * L - 0.25, 0.85, 2 * D - 0.3, DARK, { mat: 'metal' });
      k.cyl(0, 0.85, 0, 0.32, 0.18, STEEL, { mat: 'metal', seg: 12, r2: 0.25 });
      k.atR(0.05, 0.95, 0.05, 0.25, 0, -0.2, () => {
        k.cyl(0, 0, 0, 0.11, 0.6, STEEL, { mat: 'metal', seg: 9 }); // the mast
        k.atR(0, 0.55, 0, 0.3, 0.6, 0.5, () => k.box(0.3, 0, 0, 0.75, 0.04, 0.2, BLADE, { mat: 'satin' })); // blade roots
        k.atR(0, 0.5, 0, -0.4, 2.4, 0.35, () => k.box(0.25, 0, 0, 0.6, 0.04, 0.2, BLADE, { mat: 'satin' }));
      });
    });
    for (let i = 0; i < 5; i++) k.atR(j(L - 0.2), 0, j(D - 0.2), 0, rr() * 3, 0, () => k.box(0, 0, 0, 0.18 + rr() * 0.2, 0.05, 0.12, i % 2 ? RAW : NAVY, { mat: 'metal' }));
    soot([[0.2, 0.7, -0.3, 0.36], [-0.25, 0.45, 0.4, 0.32]]);
  }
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
    const cx = px(0), cy = pz(0), R = (HELI_PAD / W) * w;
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
    kit.cyl(Math.cos(a) * (HELI_PAD + 0.1), 0, Math.sin(a) * (HELI_PAD + 0.1), 0.08, 0.08, 0x3a3e44, { seg: 8 });
    const sp = glowSprite(Math.cos(a) * (HELI_PAD + 0.1), 0.15, Math.sin(a) * (HELI_PAD + 0.1), 0.5, 0x7affa0, 0.6);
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
  const scorch = new THREE.Mesh(new THREE.CircleGeometry(5.1, 28), new THREE.MeshBasicMaterial({ map: softGlow(), color: 0x000000, transparent: true, opacity: 0, depthWrite: false }));
  scorch.rotation.x = -Math.PI / 2; scorch.position.y = 0.02;
  group.add(scorch);
  const fires = [[0.3, 0.9, 0.2, 2.6], [-1.0, 0.5, 0.5, 2.0], [0.7, 1.7, -0.5, 1.8]].map(([x, y, z, sz]) => { const f = glowSprite(x, y, z, sz, 0xff7a20, 0); group.add(f); return { f, x, y, z, sz }; });
  // Flames licking up off it: solid tongues of fire, so they read on the bright roof.
  // Flames licking up off it: billboards of a flame shape (white-hot root, orange tongue), so they
  // read as fire on the bright roof, each flickering and stretching on its own.
  const flameTex = canvasTex(64, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const tongue = (c0: string, c1: string, sx: number, top: number) => {
      const gr = g.createLinearGradient(0, h, 0, top);
      gr.addColorStop(0, c0); gr.addColorStop(0.55, c1); gr.addColorStop(1, 'rgba(255,60,0,0)');
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(w / 2, top);
      g.bezierCurveTo(w / 2 + sx * 0.2, h * 0.45, w / 2 + sx, h * 0.7, w / 2 + sx * 0.6, h * 0.92);
      g.quadraticCurveTo(w / 2, h * 1.02, w / 2 - sx * 0.6, h * 0.92);
      g.bezierCurveTo(w / 2 - sx, h * 0.7, w / 2 - sx * 0.2, h * 0.45, w / 2, top);
      g.fill();
    };
    tongue('rgba(255,120,20,0.95)', 'rgba(255,70,10,0.8)', 30, 4);
    tongue('rgba(255,250,200,1)', 'rgba(255,190,60,0.9)', 15, h * 0.4);
  });
  const flames = [[0.3, 1.5, 0.2, 1.7], [-0.9, 0.9, 0.6, 1.3], [0.8, 1.9, -0.5, 1.2], [-0.3, 1.7, -0.7, 1.0], [1.0, 0.7, 0.9, 1.0], [-1.3, 0.5, -0.2, 0.9]].map(([x, y, z, sz], i) => {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, transparent: true, depthWrite: false, toneMapped: false }));
    m.center.set(0.5, 0.05);
    m.visible = false; m.renderOrder = 22; group.add(m);
    return { m, x, y: y - 0.4, z, sz, ph: i * 1.7 };
  });
  // The warning, the game's usual danger marker (like a grenade's landing marker, a lightning strike's
  // or the Experiment's pounce; yusef 2026-12-13: "Make the red indicator for the heli also the normal
  // danger indicator"): a thin red ring on the pad's rim (exactly what it kills), a faint red disc
  // inside, and a red disc filling it from the middle as the helicopter comes down, the ring beating
  // faster near the end.
  const warnMat = (o: number) => new THREE.MeshBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: o, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const warnRing = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 96), warnMat(0));
  const warnBack = new THREE.Mesh(new THREE.CircleGeometry(1, 96), warnMat(0));
  const warnFill = new THREE.Mesh(new THREE.CircleGeometry(1, 96), warnMat(0));
  for (const [mk, y] of [[warnBack, 0.026], [warnFill, 0.028], [warnRing, 0.03]] as const) { mk.rotation.x = -Math.PI / 2; mk.position.y = y; mk.renderOrder = 3; mk.visible = false; group.add(mk); }
  warnRing.scale.setScalar(HELI_PAD); warnBack.scale.setScalar(HELI_PAD);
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
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.25 + r() * 0.3, 0.06, 0.15 + r() * 0.2), new THREE.MeshStandardMaterial({ color: r() < 0.5 ? NAVY : 0x1a1a1a, roughness: 0.6 }));
    m.visible = false; group.add(m);
    return { m, a: r() * Math.PI * 2, v: (4 + r() * 6) * 1.5, vy: 3 + r() * 5, spin: (r() - 0.5) * 20 };
  });
  const flash = glowSprite(0, 1.2, 0, 13.5, 0xffb060, 0);
  group.add(flash);
  let rumbleNow = 0, landedFor = -1;
  const bits: { m: MoverDef; i: number; obj: THREE.Object3D; fire: THREE.Sprite; pop: THREE.Sprite; mark: THREE.Mesh; spin: number; roll: number; yaw: number; state: number }[] = [];
  const FLY = HELI.fall; // ticks it spends coming down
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
    // The wreck is drawn here (it isn't there until the crash); the rubble pieces come back from here
    // and fly from the crash to where they land (update below).
    mover: (m, i) => {
      if (m.kind !== 'heliBit') return new THREE.Group();
      const land = m.keys![2];
      const s = ctx.sub();
      heliRubble(s.kit, m.variant ?? 0, m.len, m.wid);
      s.kit.flush();
      ctx.occluder(s.obj, { x: land.x, z: land.z, w: m.len, d: m.wid }, m.h);
      s.obj.visible = false;
      const holder = new THREE.Group(); // the theme moves this one; the piece itself is placed below
      const fire = glowSprite(0, 0, 0, 1.3, 0xff7a20, 0);
      const pop = glowSprite(0, 0, 0, 3.2, 0xff8a2a, 0); // the secondary blast that throws it
      const mark = new THREE.Mesh(new THREE.CircleGeometry(Math.max(m.len, m.wid) * 0.85, 20), new THREE.MeshBasicMaterial({ map: softGlow(), color: 0x000000, transparent: true, opacity: 0, depthWrite: false }));
      mark.rotation.x = -Math.PI / 2; mark.position.set(land.x, 0.022, land.z);
      group.add(fire, pop, mark);
      const v = m.variant ?? 0;
      bits.push({ m, i, obj: s.obj, fire, pop, mark, spin: (v % 2 ? -1 : 1) * (5 + r() * 3), roll: (r() - 0.5) * 6, yaw: [0.07, -0.09, -0.05, 0.1][v % 4], state: 0 });
      return holder;
    },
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
        heli.blur.rotation.z = heli.rotor.rotation.y;
        heli.tail.rotation.z = u > 0 ? 0 : f.time * 40; // the tail rotor's gone: that's why it spins
      }
      // The pad warns you before it lands.
      const warn = m && !down && p >= crash - HELI.warn ? (p - (crash - HELI.warn)) / HELI.warn : 0;
      warnRing.visible = warnBack.visible = warnFill.visible = warn > 0;
      if (warn > 0) {
        const beat = 0.5 + 0.5 * Math.sin(f.time * (8 + 22 * warn));
        (warnRing.material as THREE.MeshBasicMaterial).opacity = 0.65 + 0.35 * beat;
        warnRing.scale.setScalar(HELI_PAD * (1 + 0.015 * beat));
        (warnBack.material as THREE.MeshBasicMaterial).opacity = 0.1;
        warnFill.scale.setScalar(Math.max(0.01, HELI_PAD * warn));
        (warnFill.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.2 * warn;
      }
      // Down: the wreck where its box is (it skids to a stop), burning.
      wreck.visible = down;
      (scorch.material as THREE.MeshBasicMaterial).opacity = down ? 0.32 : 0;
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
          fl.m.scale.set(fl.sz * 0.55 * (1.1 - fl2 * 0.2), fl.sz * fl2, 1);
          fl.m.material.rotation = Math.sin(f.time * 6 + fl.ph) * 0.1;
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
        (sp.s.material as THREE.SpriteMaterial).opacity = 0.42 * (1 - k) * Math.min(1, sp.life * 4);
      }
      // The rubble: it breaks off the helicopter the moment it hits and falls out of it, tumbling, to where
      // it lands (its box), inside the fireball; it slams down, hops, kicks up dust, settles a little askew
      // on a fresh scorch mark, and burns there for the rest of the round.
      for (const b of bits) {
        const now = f.movers?.[b.i];
        if (now?.kind === b.m.kind) b.m = now; // re-timed each round
        const land = b.m.keys![2], wreckAt = m ? moverAt(m, f.tick) : land;
        const q = m ? moverPhase(b.m, f.tick) : 0, t0 = HELI.crash;
        const flying = !!m && q >= t0 && q < land.t, lying = !!m && q >= land.t;
        if (!flying && !lying) b.state = 0;
        b.obj.visible = flying || lying;
        const since = (q - t0) / 60; // seconds since it was thrown
        (b.pop.material as THREE.SpriteMaterial).opacity = flying || lying ? Math.max(0, 0.7 - since * 3) : 0;
        b.pop.scale.setScalar(2 + since * 6);
        (b.mark.material as THREE.MeshBasicMaterial).opacity = lying ? Math.min(0.5, (q - land.t) / 20) : 0;
        (b.fire.material as THREE.SpriteMaterial).opacity = lying ? 0.45 + 0.3 * Math.sin(f.time * 11 + b.spin * 3) * Math.sin(f.time * 6 + b.spin) : 0;
        if (!flying && !lying) continue;
        // Out of the side of the helicopter facing where it's going, where it hit.
        const hit = m?.keys?.[2] ?? wreckAt;
        const dx = land.x - hit.x, dz = land.z - hit.z, dl = Math.hypot(dx, dz) || 1;
        const sx = hit.x + (dx / dl) * 1.3, sz = hit.z + (dz / dl) * 1.3;
        if (b.state === 0) {
          b.state = 1;
          b.pop.position.set(sx, 1.4, sz);
          for (let k2 = 0; k2 < 5; k2++) puff(sx + (r() - 0.5), 1.2 + r(), sz + (r() - 0.5), 1.3, 1.2 + r());
        }
        let x: number, y: number, z: number, rx: number, ry: number, rz: number;
        if (flying) {
          const u = (q - t0) / (land.t - t0);
          x = sx + (land.x - sx) * u; z = sz + (land.z - sz) * u;
          y = 1.4 * (1 - u) + 1.8 * 4 * u * (1 - u);
          const left = 1 - u; // tumbling, slowing toward how it lies
          rx = b.roll * left * 1.4; ry = b.yaw + b.spin * left; rz = b.spin * 0.5 * left;
          if (r() < f.dt * 30) puff(x, y + 0.6, z, 0.7, 0.3);
        } else {
          const k = (q - land.t) / 60; // seconds since it hit
          if (b.state === 1) {
            b.state = 2;
            rumbleNow = Math.max(rumbleNow, 0.45);
            for (let k2 = 0; k2 < 7; k2++) puff(land.x + (r() - 0.5) * b.m.len, 0.3, land.z + (r() - 0.5) * b.m.wid, 1.1, 0.5 + r() * 0.6);
          }
          const hop = k < 0.3 ? 0.32 * Math.sin((k / 0.3) * Math.PI) : 0; // one hop, then it settles
          const wob = k < 0.5 ? (1 - k / 0.5) * 0.12 * Math.sin(k * 40) : 0;
          x = land.x; z = land.z; y = hop;
          rx = wob; ry = b.yaw; rz = wob * 0.6;
          if (r() < f.dt * 2.5) puff(x + (r() - 0.5) * 0.6, 1.6, z + (r() - 0.5) * 0.6, 0.9, 1.4);
        }
        b.obj.position.set(x, y, z);
        b.obj.rotation.set(rx, ry, rz);
        b.fire.position.set(x + 0.1, y + 1.0, z);
      }
      // The ground shakes as it comes in low, and hard when it hits.
      rumbleNow = Math.max(down ? 0 : u > 0.75 ? (u - 0.75) * 1.6 : 0, rumbleNow - f.dt * 1.8);
    },
  };
};

