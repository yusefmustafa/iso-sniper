import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { buildSpartan } from '../src/render/spartan';
import { withDetail, SHADOW_DETAIL } from '../src/render/detail';
import { rigidSkin } from '../src/render/rigidSkin';

const G = () => new THREE.Group();
function bones() {
  const root = G();
  const model = G(), upper = G(), head = G();
  root.add(model); model.add(upper); upper.add(head);
  const legs = [0, 1].map(() => { const hip = G(), knee = G(), ankle = G(); model.add(hip); hip.add(knee); knee.add(ankle); return { hip, knee, ankle }; });
  return { root, b: { model, upper, head, neckY: 1.55, legs, upperArm: 0.35, foreArm: 0.35, hipY: 0.92, thigh: 0.44, shin: 0.42, shoulderY: 1.38 } };
}
const tris = (parts: THREE.Object3D[]) => {
  let n = 0;
  for (const p of parts) p.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; });
  return n;
};

describe('body detail', () => {
  test('the match build of the Raptor is at least 3.5x lighter, its shadow copy far lighter still', () => {
    const full = tris(buildSpartan('raptor', 0xe8202a, bones().b as never).parts);
    const match = tris(withDetail(0.4, () => buildSpartan('raptor', 0xe8202a, bones().b as never)).parts);
    const shadow = tris(withDetail(SHADOW_DETAIL, () => buildSpartan('raptor', 0xe8202a, bones().b as never)).parts);
    expect(match).toBeLessThan(full / 3.5);
    expect(shadow).toBeLessThan(full / 12);
  });

  test('merging into skinned meshes keeps every vertex where it was, posed', () => {
    const { root, b } = bones();
    const look = buildSpartan('raptor', 0xe8202a, b as never);
    for (const a of look.arms) b.upper.add(a.upper, a.fore, a.elbow, a.hand);
    // A pose: bend the knee, turn the head, lean, swing an arm.
    b.legs[0].knee.rotation.z = -0.9; b.head.rotation.y = 0.5; b.upper.rotation.z = 0.3;
    look.arms[0].upper.position.set(0.1, 1.2, 0.3); look.arms[0].upper.rotation.set(0.4, 0.2, -1.1);
    root.updateMatrixWorld(true);
    const box = (pick: (m: THREE.Mesh) => boolean) => {
      const bb = new THREE.Box3(), v = new THREE.Vector3();
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !pick(m)) return;
        for (let i = 0; i < m.geometry.attributes.position.count; i++) bb.expandByPoint(m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld));
      });
      return bb;
    };
    const before = box(() => true);
    const { parts } = rigidSkin(look.parts, b.model, true);
    root.updateMatrixWorld(true);
    for (const p of parts) (p as THREE.SkinnedMesh).skeleton?.update();
    const after = box((m) => (m as THREE.SkinnedMesh).isSkinnedMesh);
    expect(parts.filter((p) => (p as THREE.SkinnedMesh).isSkinnedMesh).length).toBeLessThan(10);
    expect(after.min.distanceTo(before.min)).toBeLessThan(1e-4);
    expect(after.max.distanceTo(before.max)).toBeLessThan(1e-4);
  });
});
