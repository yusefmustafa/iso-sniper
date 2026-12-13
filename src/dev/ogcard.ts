// Dev only (not shipped): the link-preview card (public/og*.jpg), 1200x630, the image iMessage, Discord,
// WhatsApp, X etc. show under a snipefight.com link. Real character models over a dark arena, the Jersey 10
// logo, the tagline and a pill. tools/og-card.cjs screenshots it.
//   /ogcard.html?v=lineup   the free launch lineup (Recon in front) [default]
//   /ogcard.html?v=duel     two snipers facing off across a red Aim laser
//   /ogcard.html?v=arena    a real Sakura gameplay frame behind a big Recon
//   &n=1..5                 "You've been challenged" + "N/6 players joined" (old /N/ match links only)
import * as THREE from 'three';
import { Character, makeGlintTexture } from '../render/character';
import { characterEnv } from '../render/cyber';
import { createGame } from '../sim/sim';
import { MAX_PLAYERS, type PlayerState } from '../sim/types';
import { logoSvg } from '../render/logo';
import arenaBg from './og/arena.jpg';

const W = 1200, H = 630;
const q = new URLSearchParams(location.search);
const joined = Number(q.get('n') ?? 0);
const v = q.get('v') ?? 'lineup';

const RED = 0xe8202a, WHITE = 0xd8dce4;

const card = document.getElementById('card')!;
card.className = `v-${v}`;
card.innerHTML = `
  <div class="bg"${v === 'arena' ? ` style="background-image:url(${arenaBg})"` : ''}></div>
  <canvas id="gl" width="${W * 2}" height="${H * 2}"></canvas>
  <div class="vignette"></div>
  <div class="copy">
    ${joined > 0 ? '<div class="kicker">You\'ve been challenged</div>' : ''}
    <div class="logo">${logoSvg()}</div>
    <div class="tag">Fast-paced arena sniping game.</div>
    ${joined > 0
      ? `<div class="lobby"><span class="pips">${Array.from({ length: MAX_PLAYERS }, (_, i) => `<i class="${i < joined ? 'on' : ''}"></i>`).join('')}</span>
      <span class="count"><b>${joined}/${MAX_PLAYERS}</b> players joined</span></div>`
      : `<div class="facts"><span>Free</span><i></i><span>Up to 6 players</span><i></i><span>Play in your browser</span></div>`}
  </div>`;

const canvas = document.getElementById('gl') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W * 2, H * 2, false);
renderer.setClearColor(0x000000, 0);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xbcd4ff, 0x1a1410, 1.0));
const key = new THREE.DirectionalLight(0xfff1dd, 2.6); // warm key from the front left
key.castShadow = true;
Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 });
key.shadow.mapSize.set(2048, 2048);
scene.add(key, key.target);
const rimR = new THREE.DirectionalLight(0xff2a33, 3.0); // red rim from behind
scene.add(rimR);
const rimW = new THREE.DirectionalLight(0xdfe6ff, 2.0); // cool white rim on the other side
scene.add(rimW);

// The floor only catches the shadows; the CSS behind draws the arena.
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.5 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

const glint = makeGlintTexture();
const env = characterEnv(renderer);
const players: PlayerState[] = createGame({ players: MAX_PLAYERS }).players;
type Pose = 'stand' | 'aim' | 'kneel' | 'sprint' | 'shoulder' | 'back';
const SHOWCASE = {
  shoulder: { pos: [0.08, 1.38, 0.22], rot: [0.35, 0, 2.6], leftHand: [0.08, 0.98, -0.3] },
  back: { pos: [-0.15, 1.15, -0.1], rot: [0.8, 1.57, 0], leftHand: [0.05, 0.95, -0.28], rightHand: [0.2, 1.3, 0.08] },
} as const;

/** One posed character at (x, z), facing `aim` (radians, world; PI/2 = +Z). */
function put(i: number, skin: string, hex: number, x: number, z: number, aim: number, pose: Pose, scale = 1) {
  const c = new Character(hex, glint);
  c.glint.visible = false;
  c.setEnvironment(env);
  c.wear(skin);
  c.recolor(hex);
  c.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  scene.add(c.root, c.fx);
  const p = players[i];
  p.x = x; p.z = z; p.aim = aim;
  p.vx = p.vz = 0;
  p.ads = pose === 'aim' || pose === 'kneel';
  p.stance = pose === 'kneel' ? 'kneel' : pose === 'sprint' ? 'sprint' : 'normal';
  p.railshotShots = pose === 'kneel' ? 1 : 0;
  if (pose === 'sprint') { p.vx = Math.cos(aim) * 7.5; p.vz = Math.sin(aim) * 7.5; }
  c.showcase = pose === 'shoulder' || pose === 'back' ? (SHOWCASE[pose] as unknown as Character['showcase']) : null;
  let t = i * 0.37;
  for (let f = 0; f < Number(q.get('f') ?? 150); f++) { t += 1 / 60; c.update(p, 1 / 60, false, t); }
  c.root.position.set(x, 0, z);
  c.root.scale.setScalar(scale);
  return c;
}

const cam = new THREE.PerspectiveCamera(Number(q.get('fov') ?? 22), W / H, 0.1, 200);
const FACE = Math.PI / 2; // toward +Z, where the camera sits

if (v === 'lineup') {
  // The six free launch snipers in a shallow wedge, Recon at the point. Red lead, the rest in white.
  const L: [string, number, number, number, number, Pose][] = [
    ['hollow', WHITE, -1.75, -2.3, 0.3, 'shoulder'],
    ['santa', WHITE, 0.05, -2.6, 0.05, 'back'],
    ['fishbowl', WHITE, 1.85, -2.3, -0.3, 'stand'],
    ['trench', WHITE, -1.15, -0.9, 0.35, 'stand'],
    ['bramble', WHITE, 1.25, -0.9, -0.3, 'stand'],
    ['raptor', RED, 0.05, 0.4, 0.5, 'aim'],
  ];
  L.forEach(([s, hex, x, z, turn, pose], i) => put(i, s, hex, x, z, FACE + turn, pose));
  cam.position.set(0, Number(q.get('ch') ?? 2.3), Number(q.get('cd') ?? 11.6));
  cam.lookAt(0, 0.85, -1);
  cam.setViewOffset(W, H, -Number(q.get('ox') ?? 300), 0, W, H);
  key.position.set(-3, 7, 7);
  rimR.position.set(-5, 3, -6); rimW.position.set(6, 2.5, -5);
} else if (v === 'duel') {
  // Recon (red, kneeling Aim, up front) vs Trench (white, standing Aim, further back); Recon's laser on Trench's chest.
  const ax = Number(q.get('ax') ?? -1.5), az = Number(q.get('az') ?? 0.2), bx = Number(q.get('bx') ?? 1.7), bz = Number(q.get('bz') ?? -1.4);
  const ang = Math.atan2(bz - az, bx - ax);
  const recon = put(0, 'raptor', RED, ax, az, ang, 'kneel');
  put(1, 'trench', WHITE, bx, bz, ang + Math.PI, 'aim');
  cam.position.set(Number(q.get('cx') ?? 0), Number(q.get('ch') ?? 1.7), Number(q.get('cd') ?? 12.5));
  cam.lookAt(0.6, 0.9, -0.8);
  cam.setViewOffset(W, H, -Number(q.get('ox') ?? 400), 0, W, H);
  key.position.set(1, 7, 7);
  rimR.position.set(-6, 3, -5); rimW.position.set(6, 2.5, -5);
  scene.updateMatrixWorld(true);
  const a = new THREE.Vector3();
  (recon as unknown as { brake: THREE.Object3D }).brake.getWorldPosition(a);
  const b = new THREE.Vector3(bx, 1.25, bz);
  const laser = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 8), new THREE.MeshBasicMaterial({ color: 0xff3b44 }));
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 12), new THREE.MeshBasicMaterial({ color: 0xff2a33, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
  for (const m of [laser, glow]) {
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.scale.y = a.distanceTo(b);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    scene.add(m);
  }
} else {
  // A big Recon sprinting at us over a real gameplay frame.
  put(0, 'raptor', RED, 0, 0, Number(q.get('dir') ?? FACE + 0.75), 'sprint');
  cam.position.set(Math.cos(FACE + 0.35) * 7.4, 1.1, Math.sin(FACE + 0.35) * 7.4);
  cam.lookAt(0, 0.95, 0);
  cam.setViewOffset(W, H, -Number(q.get('ox') ?? 300), 0, W, H);
  key.position.set(4, 7, 6);
  rimR.position.set(-5, 3, -6); rimW.position.set(6, 2.5, -5);
}

renderer.render(scene, cam);
(window as unknown as Record<string, unknown>).ogReady = true;
