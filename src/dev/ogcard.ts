// Dev only (not shipped): the link-preview card (public/og*.jpg). The real Ronin model, driven by
// the real sim mid-sprint, over a dark arena with the title and a "1/6 players joined" pill.
// Open /ogcard.html?n=1 (players joined; leave it out for the plain card). tools/og-card.cjs screenshots it.
import * as THREE from 'three';
import { Character, makeGlintTexture } from '../render/character';
import { characterEnv } from '../render/cyber';
import { createGame, openArena, step } from '../sim/sim';
import { config } from '../config';
import { emptyCommand, MAX_PLAYERS } from '../sim/types';
import { logoSvg } from '../render/logo';

const W = 1200, H = 630;
const q = new URLSearchParams(location.search);
const joined = Number(q.get('n') ?? 0);
const pose = q.get('pose') ?? '';

const card = document.getElementById('card')!;
card.innerHTML = `
  <div class="bg"></div>
  <canvas id="gl" width="${W * 2}" height="${H * 2}"></canvas>
  <div class="vignette"></div>
  <div class="copy">
    ${joined > 0 ? '<div class="kicker">You\'ve been challenged</div>' : ''}
    <div class="logo">${logoSvg()}</div>
    <div class="tag">Fast-paced arena sniping game.</div>
    ${joined > 0 ? `<div class="lobby"><span class="pips">${Array.from({ length: MAX_PLAYERS }, (_, i) => `<i class="${i < joined ? 'on' : ''}"></i>`).join('')}</span>
      <span class="count"><b>${joined}/${MAX_PLAYERS}</b> players joined</span><span class="live"></span></div>` : `<div class="lobby plain"><span class="count">Free online sniper duels in your browser</span></div>`}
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
scene.add(new THREE.HemisphereLight(0x9fb6ff, 0x1a1410, 0.9));
const key = new THREE.DirectionalLight(0xfff0dc, 2.6); // warm key from the front left
key.position.set(4, 7, 6); key.castShadow = true;
Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
key.shadow.mapSize.set(2048, 2048);
scene.add(key);
const rimO = new THREE.DirectionalLight(0xff2a33, 3.2); // hot red rim from behind
rimO.position.set(-5, 3, -6); scene.add(rimO);
const rimB = new THREE.DirectionalLight(0xdfe6ff, 2.2); // cool white rim on the other side
rimB.position.set(6, 2.5, -5); scene.add(rimB);

// The floor only catches the shadow; the CSS behind draws the arena.
const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.55 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

const char = new Character(0xe8202a, makeGlintTexture());
char.setEnvironment(characterEnv(renderer));
char.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
scene.add(char.root, char.fx);
(char as unknown as { look: string }).look = ''; // force the body parts to the current look on the first update

const state = createGame({ dummyP2: true });
state.phase = 'playing'; state.phaseTicks = 1e9; state.arena = openArena(state.arena);
state.players[1].x = 999;
const p = state.players[0];
p.x = 0; p.z = 0;

// Sprint toward the camera's left, a few seconds in so the gait is up to speed. `frames` picks the stride.
const dir = Number(q.get('dir') ?? 2.3); // run heading in radians (world), 0 = +X
const frames = Number(q.get('f') ?? 156);
const cmd = { ...emptyCommand(), moveX: Math.cos(dir), moveZ: Math.sin(dir), aim: dir, aimActive: true, sprint: pose !== 'aim', ads: pose === 'aim' };
let time = 0;
for (let i = 0; i < frames; i++) {
  if (Math.hypot(p.x, p.z) > 6) { p.x = 0; p.z = 0; } // stay on the open floor
  step(state, [cmd, emptyCommand()], config);
  state.events.length = 0;
  time += 1 / 60;
  char.root.position.set(p.x, 0, p.z);
  char.update(p, 1 / 60, false, time);
}

// A low hero three-quarter view: the runner comes at us out of the right of the frame.
const cam = new THREE.PerspectiveCamera(Number(q.get('fov') ?? 24), W / H, 0.1, 100);
const t = new THREE.Vector3(p.x, 0, p.z);
const ca = Number(q.get('ca') ?? 0.35); // camera heading around the runner
const cd = Number(q.get('cd') ?? 6.9);
cam.position.set(t.x + Math.cos(dir + ca) * cd, Number(q.get('ch') ?? 1.1), t.z + Math.sin(dir + ca) * cd);
cam.lookAt(t.x, Number(q.get('ly') ?? 0.95), t.z);
// Slide the subject to the right third of the frame.
cam.setViewOffset(W, H, -Number(q.get('ox') ?? 230), 0, W, H);
key.target.position.copy(t); scene.add(key.target);
key.position.set(t.x + 4, 7, t.z + 6);

renderer.render(scene, cam);
(window as unknown as Record<string, unknown>).ogReady = true;
