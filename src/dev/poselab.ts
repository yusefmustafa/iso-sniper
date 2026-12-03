// Dev only (not shipped): a close-up stage for one character driven by the real sim, for pose screenshots.
import * as THREE from 'three';
import { Character, makeGlintTexture, CARRY_POSES } from '../render/character';
import { characterEnv } from '../render/cyber';
import { createGame, openArena, step } from '../sim/sim';
import { config } from '../config';
import { emptyCommand, type Command } from '../sim/types';
import { settings } from '../settings';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping; // as in the game
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2e38);
scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(6, 12, 4); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 });
scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x3b404c, roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const grid = new THREE.GridHelper(80, 80, 0x555b6a, 0x4a4f5c); (grid.position.y = 0.002); scene.add(grid);

const char = new Character(0xe8202a, makeGlintTexture(), new URLSearchParams(location.search).has('lite')); // ?lite: the match build
char.setEnvironment(characterEnv(renderer));
scene.add(char.root, char.fx);
for (const gh of char.ghosts) scene.add(gh.root);

const state = createGame({ dummyP2: true });
state.phase = 'playing'; state.phaseTicks = 1e9; state.arena = openArena(state.arena);
state.players[1].x = 999;
const p = state.players[0];
p.x = 0; p.z = 0; p.aim = 0;

const aspect = innerWidth / innerHeight;
const cams = {
  iso: new THREE.OrthographicCamera(-3 * aspect, 3 * aspect, 3, -3, 0.1, 200),
  side: new THREE.PerspectiveCamera(30, aspect, 0.1, 100),
  front: new THREE.PerspectiveCamera(30, aspect, 0.1, 100),
  hero: new THREE.PerspectiveCamera(28, aspect, 0.1, 100),
  back: new THREE.PerspectiveCamera(28, aspect, 0.1, 100),
  custom: new THREE.PerspectiveCamera(24, aspect, 0.1, 100), // lab.aimCam: any spot, any target
};
let cam: keyof typeof cams = 'iso';
let zoom = 3;
function placeCam() {
  const c = cams[cam];
  const t = new THREE.Vector3(p.x, 0.9, p.z);
  if (cam === 'iso') {
    const o = cams.iso; o.left = -zoom * aspect; o.right = zoom * aspect; o.top = zoom; o.bottom = -zoom; o.updateProjectionMatrix();
    c.position.copy(t).add(new THREE.Vector3(20, 24, 20)); c.lookAt(t);
  } else if (cam === 'side') { const d = zoom / 1.6; c.position.set(t.x + 0.6, 1.3 + (1 - d) * 0.3, t.z + 6.5 * d); c.lookAt(t.x + 0.3, 0.9 + (1 - d) * 0.6, t.z); }
  else if (cam === 'hero') { const d = zoom; c.position.set(t.x + 3.2 * d, 1.9 + 0.4 * d, t.z + 2.2 * d); c.lookAt(t.x, 1.0 + (1.3 - d) * 0.5, t.z); }
  else if (cam === 'back') { const d = zoom; c.position.set(t.x - 3.0 * d, 2.4 + 0.5 * d, t.z - 2.0 * d); c.lookAt(t.x, 1.0 + (1.3 - d) * 0.5, t.z); }
  else if (cam === 'custom') { /* placed by lab.aimCam */ }
  else { c.position.set(t.x + 5.5, 1.6, t.z + 2.5); c.lookAt(t.x, 1.1, t.z); }
}

let time = 0;
function frame(cmd: Command) {
  step(state, [cmd, emptyCommand()], config);
  for (const e of state.events) if (e.type === 'phase' && e.player === 0) char.phaseTrail(e.fromX, e.fromZ, e.toX, e.toZ);
  state.events.length = 0;
  time += 1 / 60;
  char.root.position.set(p.x, 0, p.z);
  char.update(p, 1 / 60, false, time);
  placeCam();
  renderer.render(scene, cams[cam]);
}

const w = window as unknown as Record<string, unknown>;
w.lab = {
  settings, p, char, cfg: config, carry: CARRY_POSES,
  setCam(c: keyof typeof cams, z = 3) { cam = c; zoom = z; },
  reset(x = 0, z = 0, aim = 0) { p.x = x; p.z = z; p.vx = p.vz = 0; p.aim = aim; p.stance = 'normal'; p.ads = false; },
  run(n: number, c: Partial<Command>) {
    for (let i = 0; i < n; i++) frame({ ...emptyCommand(), aim: p.aim, aimActive: true, ...c });
  },
  /** Thumbnail mode: no background, floor or grid (screenshot with omitBackground). */
  thumb(on = true) { scene.background = on ? null : new THREE.Color(0x2a2e38); floor.visible = grid.visible = !on; },
  aimCam(pos: [number, number, number], target: [number, number, number], fov = 24) {
    cam = 'custom';
    const c = cams.custom; c.fov = fov; c.updateProjectionMatrix();
    c.position.set(...pos); c.lookAt(...target);
  },
  phase(charges = 1) { p.phaseCharges = charges; },
};
w.labInfo = () => renderer.info.render;
w.labReady = true;
