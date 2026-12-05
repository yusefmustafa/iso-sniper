import * as THREE from 'three';
import { pristine } from '../sim/cover';
import type { Box, GameState } from '../sim/types';

/**
 * Cover blown up by a rocket (sim/cover.ts), render side: whatever the map drew for a broken box
 * disappears, and comes back when the sim puts the cover back (a new game or round).
 *
 * The themed maps bake their props into big merged meshes (render/maps/kit.ts), so a prop is
 * not one object we can hide. For each broken box, every mesh in the map is checked:
 *   - a mesh that sits wholly over the box's footprint (its own prop) is hidden;
 *   - a merged mesh has the triangles whose middle is over the footprint (and off the floor)
 *     cut out of its index (the original is kept to put back).
 * A geometry shared by meshes in other places is never cut (that would cut it everywhere); such
 * a mesh is only hidden when it sits over the footprint itself.
 */

const PAD = 0.3; // meters around the footprint that still count as the prop (trim, a lip, a shadow box)
const FLOOR = 0.04; // triangles lower than this are the floor or a decal: left alone

interface Cut { mesh: THREE.Mesh; index: THREE.BufferAttribute | null; pos: Float32Array | null }

export class CoverBreaker {
  private shown = new Set<number>(); // broken boxes already taken out of the picture
  private hidden: [THREE.Object3D, boolean][] = []; // and whether it was showing
  private cuts = new Map<THREE.BufferGeometry, Cut>();
  private root: THREE.Object3D | null = null;

  /** Bring the picture in line with state.broken. `root` is the map's group (a new one after a rebuild). */
  sync(state: GameState, root: THREE.Object3D | null, pieces: { obj: THREE.Object3D; x: number; z: number }[] = []): Box[] {
    if (root !== this.root) { this.forget(); this.root = root; }
    const broken = state.broken ?? [];
    if (!broken.length) { if (this.shown.size) this.restore(); return []; }
    // A rollback took a break back: start over from the whole map, then cut what is broken now.
    if ([...this.shown].some((i) => !broken.includes(i))) { this.restore(); this.root = root; }
    if (!root) return [];
    const base = pristine(state.arena);
    const fresh = broken.filter((i) => !this.shown.has(i));
    if (!fresh.length) return [];
    const boxes = fresh.map((i) => base.boxes[i]).filter(Boolean);
    for (const i of fresh) this.shown.add(i);
    // The map's fading cover pieces are one object per box: hide those whole (their depth copies go with them).
    for (const p of pieces) {
      if (!p.obj.visible || !boxes.some((b) => Math.abs(p.x - b.x) <= b.w / 2 + 0.05 && Math.abs(p.z - b.z) <= b.d / 2 + 0.05)) continue;
      p.obj.visible = false;
      this.hidden.push([p.obj, true]);
    }
    this.cut(root, boxes);
    return boxes;
  }

  private cut(root: THREE.Object3D, boxes: Box[]) {
    root.updateMatrixWorld(true);
    const users = new Map<THREE.BufferGeometry, number>();
    const meshes: THREE.Mesh[] = [];
    const walk = (o: THREE.Object3D) => {
      if (!o.visible) return; // hidden already (a blown-up piece): leave it and what's in it
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) {
        meshes.push(m);
        if (!m.userData.sharedGeometry) users.set(m.geometry, (users.get(m.geometry) ?? 0) + 1);
      }
      for (const c of o.children) walk(c);
    };
    walk(root);
    const inside = (b: Box, x: number, z: number) => Math.abs(x - b.x) <= b.w / 2 + PAD && Math.abs(z - b.z) <= b.d / 2 + PAD;
    const bb = new THREE.Box3();
    for (const m of meshes) {
      if ((m as unknown as THREE.InstancedMesh).isInstancedMesh || m.userData.sharedGeometry) continue; // (a depth copy goes with its mesh)
      const g = m.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      bb.copy(g.boundingBox!).applyMatrix4(m.matrixWorld);
      // Its own prop: the whole mesh is over one broken footprint.
      if (boxes.some((b) => bb.min.x >= b.x - b.w / 2 - PAD && bb.max.x <= b.x + b.w / 2 + PAD && bb.min.z >= b.z - b.d / 2 - PAD && bb.max.z <= b.z + b.d / 2 + PAD) && bb.max.y > FLOOR) {
        m.visible = false;
        this.hidden.push([m, true]);
        for (const q of m.parent?.children ?? []) if (q !== m && (q as THREE.Mesh).geometry === g && q.userData.sharedGeometry) { this.hidden.push([q, q.visible]); q.visible = false; }
        continue;
      }
      // A merged mesh reaching over a broken footprint: cut those triangles out (only if nobody else draws this geometry elsewhere).
      if (!boxes.some((b) => bb.max.x >= b.x - b.w / 2 - PAD && bb.min.x <= b.x + b.w / 2 + PAD && bb.max.z >= b.z - b.d / 2 - PAD && bb.min.z <= b.z + b.d / 2 + PAD)) continue;
      if ((users.get(g) ?? 0) > 1) continue; // drawn elsewhere too: cutting it would cut it everywhere
      const pos = g.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!pos) continue;
      const idx = g.getIndex();
      const tri = idx ? idx.count / 3 : pos.count / 3;
      const keep: number[] = [];
      let dropped = 0;
      const v = new THREE.Vector3();
      const at = (k: number) => (idx ? idx.getX(k) : k);
      const drop: boolean[] = [];
      for (let t = 0; t < tri; t++) {
        let cx = 0, cy = 0, cz = 0;
        for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, at(t * 3 + k)).applyMatrix4(m.matrixWorld); cx += v.x; cy += v.y; cz += v.z; }
        cx /= 3; cy /= 3; cz /= 3;
        const gone = cy > FLOOR && boxes.some((b) => inside(b, cx, cz));
        drop.push(gone);
        if (gone) dropped++;
        else if (idx) keep.push(at(t * 3), at(t * 3 + 1), at(t * 3 + 2));
      }
      if (!dropped) continue;
      if (!this.cuts.has(g)) this.cuts.set(g, { mesh: m, index: idx ? idx.clone() : null, pos: idx ? null : (pos.array as Float32Array).slice() });
      if (idx) g.setIndex(keep);
      else {
        // No index: squash the dropped triangles to a point.
        const a = pos.array as Float32Array;
        drop.forEach((d, t) => { if (!d) return; for (let k = 1; k < 3; k++) for (let c = 0; c < 3; c++) a[(t * 3 + k) * 3 + c] = a[t * 9 + c]; });
        pos.needsUpdate = true;
      }
    }
  }

  /** Everything back as the map was built. */
  restore() {
    for (const [o, was] of this.hidden) o.visible = was;
    for (const [g, c] of this.cuts) {
      if (c.index) g.setIndex(c.index);
      else if (c.pos) { const p = g.getAttribute('position') as THREE.BufferAttribute; (p.array as Float32Array).set(c.pos); p.needsUpdate = true; }
    }
    this.forget();
  }

  /** The map was rebuilt (its objects are new and whole): drop what we knew. */
  private forget() {
    this.hidden = [];
    this.cuts.clear();
    this.shown.clear();
  }
}
