import * as THREE from 'three';
import { Character, makeGlintTexture } from './character';
import { characterEnv } from './cyber';
import { createGame } from '../sim/sim';
import { MAX_PLAYERS, type PlayerState } from '../sim/types';
import { settings } from '../settings';

/**
 * Front screen poses (F2 "Menu pose", yusef 2026-12-13: "stand, kneel shot, sniper behind back above shoulder"):
 * where the rifle sits for the hand-placed ones (character space) and where the free hands go.
 */
type Showcase = NonNullable<Character['showcase']>;
const MENU_POSES: Record<'shoulder' | 'back', Showcase> = {
  shoulder: { pos: [0.08, 1.38, 0.22], rot: [0.35, 0, 2.6], leftHand: [0.08, 0.98, -0.3] }, // resting on the right shoulder, muzzle up behind
  back: { pos: [-0.15, 1.15, -0.1], rot: [0.8, 1.57, 0], leftHand: [0.05, 0.95, -0.28], rightHand: [0.2, 1.3, 0.08] }, // slung across the back, a hand on the strap
};
const CYCLE = ['stand', 'kneel', 'shoulder', 'back'] as const;
const CYCLE_SECONDS = 6;

/**
 * The lobby's lineup: each player's character standing in an idle pose, in
 * their color, side by side. One small WebGL canvas of its own, made on first
 * use and moved into whichever screen is showing (the HUD re-renders its HTML).
 * Render only; nothing here touches the sim.
 *
 * Columns are equal width, so HTML labels laid out with flex line up under
 * the models: column i of n is centered at (i + 0.5) / n of the width.
 */
const VIEW_HEIGHT = 2.45; // world units shown top to bottom, whatever the canvas size
const LINEUP_HEIGHT = 2.75; // a bit smaller when several share the stage, so rifles stay in their column
const LOOK_Y = 0.98;
const FACE = Math.PI / 2; // aim +Z: straight at the camera
const TURN = 0.55; // ...turned a little to the side so the rifle and visor read (the rifle points left: your name sits to the right)
const SPIN_PER_PX = 0.012; // drag to spin: radians per pixel (about a full turn across 520px)
const MAX_SPIN_VEL = 14; // radians per second of coast after a flick
const LINEUP_TURN = 0.28; // less in a lineup, so the rifle points out of the screen, not into the next player

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();

export class LobbyStage {
  readonly canvas = document.createElement('canvas');
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
  private chars: Character[] = [];
  private pads: THREE.Mesh[] = [];
  private players: PlayerState[] = createGame({ players: MAX_PLAYERS }).players;
  private colors: number[] = [];
  private skins: string[] = [];
  private preview: { i: number; hex?: number; skin?: string } | null = null;
  private time = Math.random() * 10;
  private last = 0;
  private w = 0;
  private h = 0;
  private failed = false;
  // Drag to spin (front screen only, where you're alone on the stage): the angle you leave it at, plus a little coast.
  private spin = 0;
  private spinVel = 0; // radians per second, after letting go
  private drag: { id: number; x: number; t: number } | null = null;

  constructor() {
    this.canvas.className = 'stage-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.scene.add(new THREE.HemisphereLight(0xbcd4ff, 0x2a2420, 1.25));
    const key = new THREE.DirectionalLight(0xfff1dd, 2.4);
    key.position.set(-3, 6, 7);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 1.4);
    rim.position.set(4, 3, -6);
    this.scene.add(rim);
    // A low three-quarter view from the front, a little above eye level.
    this.camera.position.set(0, 2.1, 9);
    this.camera.lookAt(0, LOOK_Y, 0);
    this.wireSpin();
  }

  /** Mouse or finger drag across the canvas turns your character. Vertical swipes still scroll the page. */
  private wireSpin() {
    const c = this.canvas;
    const solo = () => this.colors.length === 1;
    c.addEventListener('pointerdown', (e) => {
      if (!solo() || (e.pointerType === 'mouse' && e.button !== 0)) return;
      this.drag = { id: e.pointerId, x: e.clientX, t: performance.now() };
      this.spinVel = 0;
      c.setPointerCapture(e.pointerId);
      c.classList.add('dragging');
      e.preventDefault();
    });
    c.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      const now = performance.now(), dx = e.clientX - d.x;
      const turn = -dx * SPIN_PER_PX; // the front of the character follows the pointer
      this.spin += turn;
      const dt = Math.max(1, now - d.t) / 1000;
      this.spinVel = this.spinVel * 0.5 + (turn / dt) * 0.5;
      d.x = e.clientX; d.t = now;
    });
    const end = (e: PointerEvent) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      // A held finger that stopped moving shouldn't fling.
      if (performance.now() - d.t > 80) this.spinVel = 0;
      this.spinVel = Math.max(-MAX_SPIN_VEL, Math.min(MAX_SPIN_VEL, this.spinVel));
      this.drag = null;
      c.classList.remove('dragging');
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', (e) => { end(e); this.spinVel = 0; });
  }

  /** Colors (PALETTE hex) and skins (src/skins.ts) of the players to show, left to right. */
  setPlayers(colors: number[], skins: string[] = []) {
    this.colors = colors.slice(0, MAX_PLAYERS);
    this.skins = skins.slice(0, MAX_PLAYERS);
    if (!this.ensure()) return;
    const glint = (this.glint ??= makeGlintTexture());
    while (this.chars.length < this.colors.length) {
      const c = new Character(this.colors[this.chars.length], glint);
      c.glint.visible = false;
      c.setEnvironment(characterEnv(this.renderer!));
      this.scene.add(c.root);
      this.chars.push(c);
      // A soft dark disc to stand on.
      const pad = new THREE.Mesh(new THREE.CircleGeometry(0.55, 40), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
      pad.rotation.x = -Math.PI / 2;
      pad.position.y = 0.005;
      this.scene.add(pad);
      this.pads.push(pad);
    }
    this.chars.forEach((c, i) => { c.root.visible = this.pads[i].visible = i < this.colors.length; });
    this.applyColors();
    this.layout();
  }

  /** Show a color or a skin on player `i` while hovering it in the Locker; null puts the real ones back. */
  setPreview(p: { i: number; hex?: number; skin?: string } | null) {
    this.preview = p;
    this.applyColors();
  }

  /** Put the canvas in `host` (a box sized by CSS). */
  mount(host: HTMLElement) {
    if (this.canvas.parentElement !== host) host.prepend(this.canvas);
  }

  /** Called every lobby frame. Draws only while the canvas is on screen. */
  tick(now: number) {
    if (!this.renderer || !this.canvas.isConnected || !this.colors.length) { this.last = now; return; }
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.time += dt;
    const host = this.canvas.parentElement!;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    if (w !== this.w || h !== this.h) {
      this.w = w; this.h = h;
      const a = parseFloat(getComputedStyle(host).getPropertyValue('--anchor'));
      this.anchor = a > 0.1 && a < 0.9 ? a : 0.5;
      this.renderer.setSize(w, h, false);
      this.layout();
    }
    const solo = this.colors.length === 1;
    this.canvas.classList.toggle('spin', solo);
    if (!solo) { this.spin = this.spinVel = 0; this.drag = null; }
    if (!this.drag && this.spinVel) {
      this.spin += this.spinVel * dt;
      this.spinVel *= Math.exp(-3.5 * dt);
      if (Math.abs(this.spinVel) < 0.05) this.spinVel = 0;
    }
    for (let i = 0; i < this.colors.length; i++) {
      const p = this.players[i];
      // Idle: weight shifts and a slow look around, each player on their own beat.
      const t = this.time + i * 1.7;
      p.aim = FACE + (solo ? this.spin + TURN : -LINEUP_TURN) + 0.16 * Math.sin(t * 0.55) + 0.06 * Math.sin(t * 1.3);
      // Alone on the stage (front screen, invite): the F2 Menu pose.
      const pose = solo ? (settings.menuPose === 'cycle' ? CYCLE[Math.floor(this.time / CYCLE_SECONDS) % CYCLE.length] : settings.menuPose) : 'stand';
      p.stance = pose === 'kneel' ? 'kneel' : 'normal';
      p.railshotShots = pose === 'kneel' ? 1 : 0;
      this.chars[i].showcase = pose === 'shoulder' || pose === 'back' ? MENU_POSES[pose] : null;
      this.chars[i].update(p, dt, false, this.time);
      this.chars[i].root.position.y = 0.012 * Math.sin(t * 2.1);
    }
    if (solo) this.fitToReach(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private glint: THREE.Texture | null = null;
  /** Half the view's width the lone character needs (world units): its widest point, plus a little air. */
  private fitW = 0;
  /** Where a lone character stands across its canvas, 0 (left edge) to 1: the page's --anchor on the stage (default the middle). */
  private anchor = 0.5;

  /** Measure how far the lone character reaches sideways on screen and ease the camera out (fast) or back in (slowly). */
  private fitToReach(dt: number) {
    const root = this.chars[0]?.root;
    if (!root) return;
    root.updateMatrixWorld(true);
    this.camera.updateMatrixWorld();
    let left = 0, right = 0;
    root.traverseVisible((o) => {
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
      if (!(o as THREE.Mesh).isMesh || !g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox!;
      _m.multiplyMatrices(this.camera.matrixWorldInverse, o.matrixWorld);
      for (let k = 0; k < 8; k++) {
        _v.set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z).applyMatrix4(_m);
        left = Math.max(left, -_v.x);
        right = Math.max(right, _v.x);
      }
    });
    // Half the view's width that fits both sides, given where the character stands across the canvas.
    const a = this.anchor;
    const want = Math.max((left + 0.15) / (2 * a), (right + 0.15) / (2 * (1 - a)));
    const rate = want > this.fitW ? 12 : 1.5;
    const next = this.fitW + (want - this.fitW) * (1 - Math.exp(-rate * dt));
    if (Math.abs(next - this.fitW) < 1e-4) return;
    this.fitW = next;
    this.layout();
  }

  private ensure() {
    if (this.renderer) return true;
    if (this.failed) return false;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      this.failed = true; // no second WebGL context: the lobby still works, just without models
      return false;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    return true;
  }

  private applyColors() {
    this.chars.forEach((c, i) => {
      const mine = this.preview?.i === i ? this.preview : null;
      const hex = mine?.hex ?? this.colors[i];
      if (hex !== undefined) c.recolor(hex);
      c.wear(mine?.skin ?? this.skins[i] ?? 'raptor');
    });
  }

  /** Fit the camera to the canvas and spread the players over equal columns. */
  private layout() {
    const aspect = this.w && this.h ? this.w / this.h : 1;
    // On your own, the view widens as far as the character reaches (fitW, from tick): spun so the rifle points across
    // a narrow canvas, the camera pulls back instead of cutting the muzzle off (yusef 2026-12-13: "gun gets cut off").
    // The feet keep their place at the bottom, so the name plate under them still lines up; the extra room goes above.
    const base = (this.colors.length > 1 ? LINEUP_HEIGHT : VIEW_HEIGHT) / 2;
    const halfH = this.colors.length > 1 ? base : Math.max(base, this.fitW / aspect), halfW = halfH * aspect;
    const a = this.colors.length > 1 ? 0.5 : this.anchor;
    Object.assign(this.camera, { left: -2 * halfW * a, right: 2 * halfW * (1 - a), top: 2 * halfH - base, bottom: -base });
    this.camera.updateProjectionMatrix();
    const n = Math.max(1, this.colors.length);
    for (let i = 0; i < n && i < this.chars.length; i++) {
      const x = ((i + 0.5) / n - 0.5) * halfW * 2;
      const p = this.players[i];
      p.x = x; p.z = 0;
      this.chars[i].root.position.x = x;
      this.pads[i].position.x = x;
    }
  }
}
