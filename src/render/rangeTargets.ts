import * as THREE from 'three';
import { TARGET_RADIUS, targetX } from '../sim/rangeTargets';
import type { GameState } from '../sim/types';
import { targetMaterial } from './maps/range';
import { SHOULDER_HEIGHT as AIM_HEIGHT } from './character';

/**
 * Practice Range: the pop-up targets you can shoot (sim/rangeTargets.ts). A holo board on a post
 * over a lifter that slides along its lane; shot, it slaps flat fast, then springs back up with a
 * wobble. The bullseye sits at rifle height, on the shot line, so a crosshair on it is a hit, and
 * the board is as wide as the sim's TARGET_RADIUS.
 */
const BOARD_W = TARGET_RADIUS * 2, BOARD_H = BOARD_W * 1.5; // the texture is 2:3
const PIVOT_Y = 0.2;
/** The bullseye is 38% of the board up from its bottom edge (see targetMaterial). */
const BOARD_Y = AIM_HEIGHT - BOARD_H * 0.38 + BOARD_H / 2 - PIVOT_Y; // board center, above the pivot
const POST_H = AIM_HEIGHT - BOARD_H * 0.38 - PIVOT_Y + 0.05;
interface View { root: THREE.Group; pivot: THREE.Group; flash: THREE.MeshBasicMaterial; up: number; shake: number }

const CYAN = 0x38e0ff;

export class RangeTargetsFx {
  private views: View[] = [];
  private group = new THREE.Group();
  private board = new THREE.PlaneGeometry(BOARD_W, BOARD_H);
  private post = new THREE.BoxGeometry(0.06, POST_H, 0.06);
  private base = new THREE.BoxGeometry(1.0, 0.22, 0.3);
  private edge = new THREE.BoxGeometry(0.8, 0.03, 0.02);
  private baseMat = new THREE.MeshStandardMaterial({ color: 0x5a5e5a, metalness: 0.6, roughness: 0.45 });
  private edgeMat = new THREE.MeshBasicMaterial({ color: CYAN, toneMapped: false });

  constructor(private scene: THREE.Scene) {}

  /** A target was shot: knock it flat, with a white flash. */
  hit(index: number) {
    const v = this.views[index];
    if (!v) return;
    v.flash.opacity = 1;
    v.shake = 1;
  }

  update(state: GameState, tick: number, dt: number) {
    const ts = state.sandbox?.targets ?? [];
    if (ts.length !== this.views.length) this.rebuild(ts.length);
    ts.forEach((t, i) => {
      const v = this.views[i];
      v.root.position.set(targetX(t, tick), 0, t.z);
      const want = t.down > 0 ? 0 : 1;
      // Down fast (it was hit), back up a little slower with a wobble at the top.
      v.up += (want - v.up) * Math.min(1, dt * (want ? 7 : 18));
      v.shake = Math.max(0, v.shake - dt * 3);
      v.pivot.rotation.x = -(1 - v.up) * (Math.PI / 2) + (want && v.up > 0.85 ? Math.sin(performance.now() / 50) * 0.25 * (1 - v.up) : 0);
      v.flash.opacity = Math.max(0, v.flash.opacity - dt * 4);
    });
  }

  private rebuild(n: number) {
    for (const v of this.views) { v.flash.dispose(); }
    this.group.clear();
    this.views = [];
    if (!n) { this.group.removeFromParent(); return; }
    if (!this.group.parent) this.scene.add(this.group);
    const mat = targetMaterial();
    for (let i = 0; i < n; i++) {
      const root = new THREE.Group();
      const base = new THREE.Mesh(this.base, this.baseMat);
      base.position.y = 0.11;
      base.castShadow = true;
      const edge = new THREE.Mesh(this.edge, this.edgeMat);
      edge.position.set(0, 0.23, 0.16);
      const pivot = new THREE.Group();
      pivot.position.y = PIVOT_Y;
      const post = new THREE.Mesh(this.post, this.baseMat);
      post.position.set(0, POST_H / 2, 0);
      const board = new THREE.Mesh(this.board, mat);
      board.position.set(0, BOARD_Y, 0.04);
      board.castShadow = true;
      const flash = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
      const glow = new THREE.Mesh(this.board, flash);
      glow.position.set(0, BOARD_Y, 0.05);
      pivot.add(post, board, glow);
      root.add(base, edge, pivot);
      this.group.add(root);
      this.views.push({ root, pivot, flash, up: 1, shake: 0 });
    }
  }
}
