import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CAGED_SCALE, creature, pose } from '../src/render/maps/lab';

// yusef 2026-12-05: "the experiment's hand is poking out of the glass tube lol before it breaks".
// While it's in its tank, no part of the creature may reach the glass (radius 1.8 * 0.73 m, render/maps/lab.ts).
describe('the Experiment in its tank', () => {
  it('stays inside the glass, whatever its idle sway or the crack shake', () => {
    const c = creature(), v = new THREE.Vector3(), glass = 1.8 * 0.73;
    let far = 0;
    for (let t = 0; t < 20; t += 0.23) {
      for (const shake of [-0.12, 0, 0.12]) {
        pose(c, t, 0, 0, 0, 0, true, 0);
        c.root.position.set(0, 0.25 + Math.sin(t * 0.8) * 0.12, 0);
        c.root.rotation.set(Math.sin(t * 0.5) * 0.1, t, shake);
        c.root.scale.setScalar(CAGED_SCALE);
        c.root.updateMatrixWorld(true);
        c.root.traverse((o) => {
          const m = o as THREE.Mesh; if (!m.isMesh) return;
          const p = m.geometry.attributes.position;
          for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); far = Math.max(far, Math.hypot(v.x, v.z)); }
        });
      }
    }
    expect(far).toBeLessThan(glass - 0.1);
  });
});
