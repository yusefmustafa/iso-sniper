// Dev only (not shipped): renders the Ronin kneeling in the Rail Gun aim, on a transparent background,
// for the logo intro's duel sprites (public/logo/duel-*.png). Open /duelsprite.html, call window.shoot(...).
import * as THREE from 'three';
import { Character, makeGlintTexture } from '../render/character';
import { characterEnv } from '../render/cyber';
import { createGame, openArena, step } from '../sim/sim';
import { config } from '../config';
import { emptyCommand } from '../sim/types';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.5));
const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(4, 8, 6); scene.add(key);
const rim = new THREE.DirectionalLight(0xff6a5a, 2.2); rim.position.set(-6, 3, -4); scene.add(rim);

const state = createGame({ dummyP2: true });
state.phase = 'playing'; state.phaseTicks = 1e9; state.arena = openArena(state.arena);
state.players[1].x = 999;
const p = state.players[0];

const w = window as unknown as Record<string, unknown>;
/** Kneel-aim pose for a character of `color`, camera at `camPos` (relative to the character) looking at the chest. */
w.shoot = (color: number, aim: number, camPos: [number, number, number], fov = 24, look: [number, number, number] = [0, 0.75, 0], pose: 'kneel' | 'sprint' | 'aim' = 'kneel', frames = 90) => {
  const char = new Character(color, makeGlintTexture());
  char.setEnvironment(characterEnv(renderer));
  scene.add(char.root);
  p.x = 0; p.z = 0; p.vx = p.vz = 0; p.aim = aim; p.stance = 'normal'; p.ads = false; p.railshotShots = pose === 'kneel' ? 1 : 0;
  let time = 0;
  const cmd = pose === 'sprint'
    ? { ...emptyCommand(), aim, aimActive: true, moveX: Math.cos(aim), moveZ: Math.sin(aim), sprint: true }
    : { ...emptyCommand(), aim, aimActive: true, ads: true };
  for (let i = 0; i < frames; i++) {
    step(state, [cmd, emptyCommand()], config);
    state.events.length = 0;
    time += 1 / 60;
    char.root.position.set(p.x, 0, p.z);
    char.update(p, 1 / 60, false, time);
  }
  const cam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.1, 100);
  cam.position.set(p.x + camPos[0], camPos[1], p.z + camPos[2]);
  cam.lookAt(p.x + look[0], look[1], p.z + look[2]);
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL('image/png');
  scene.remove(char.root);
  return { url, stance: p.stance };
};
type Seg = { ticks: number; aim?: number; moveX?: number; ads?: boolean; fire?: boolean; roll?: boolean; sprint?: boolean };
/**
 * Plays a scripted command sequence through the real sim and Character, capturing every tick with the camera
 * following the player at `camPos`, so every frame lines up (the movement comes back as `x`, in metres).
 * Used for the logo intro's flipbook (public/logo/ronin-*.webp, tools/logo-frames.py).
 */
w.film = (color: number, camPos: [number, number, number], fov: number, look: [number, number, number], segs: Seg[], setup: Record<string, number> = {}, sub = 1) => {
  const char = new Character(color, makeGlintTexture());
  char.setEnvironment(characterEnv(renderer));
  scene.add(char.root);
  p.x = 0; p.z = 0; p.vx = p.vz = 0; p.aim = 0; p.stance = 'normal'; p.ads = false;
  Object.assign(p, setup);
  const cam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.1, 100);
  const out: { url: string; x: number; stance: string; tick: number }[] = [];
  let time = 0, tick = 0;
  for (const g of segs) {
    for (let i = 0; i < g.ticks; i++) {
      const aim = g.aim ?? p.aim;
      const cmd = { ...emptyCommand(), aim, aimActive: true, moveX: g.moveX ?? 0, moveZ: 0, ads: !!g.ads, fire: !!g.fire && i < 2, roll: !!g.roll && i < 2, sprint: !!g.sprint };
      const x0 = p.x, z0 = p.z;
      step(state, [cmd, emptyCommand()], config);
      state.events.length = 0;
      tick++;
      // `sub` renders per tick: the body moves between ticks and the pose eases with the smaller dt, for smooth slow motion.
      const blink = Math.hypot(p.x - x0, p.z - z0) > 1; // a Phase blink is instant: don't smear it
      for (let k = 1; k <= sub; k++) {
        const f = blink ? 1 : k / sub;
        const x = x0 + (p.x - x0) * f, z = z0 + (p.z - z0) * f;
        time += 1 / 60 / sub;
        char.root.position.set(x, 0, z);
        char.update(p, 1 / 60 / sub, false, time);
        cam.position.set(x + camPos[0], camPos[1], z + camPos[2]);
        cam.lookAt(x + look[0], look[1], z + look[2]);
        renderer.render(scene, cam);
        out.push({ url: renderer.domElement.toDataURL('image/png'), x, stance: p.stance, tick: tick - 1 + k / sub });
      }
    }
  }
  scene.remove(char.root);
  return out;
};
w.ready = true;
