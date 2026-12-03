import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Fewer draw calls for a body: every mesh of a look hangs off one of its bones (hip, knee, upper arm...),
 * one mesh per bone per material, about 70 for the Raptor. This merges them into one skinned mesh per
 * material, each vertex bound fully to the bone its part hung from, so the body draws in a handful of
 * calls and still moves exactly as before (the bones are the same objects the animation already poses).
 *
 * Geometry stays in each bone's local space, so the skeleton's inverse bind matrices are all identity.
 */

/** Marks the shadow-only copy of a body: copies of the body (Phase afterimages, the hot-streak skin) drop it. */
export const SHADOW_PROXY = 'shadowProxy';

const IDENTITY = new THREE.Matrix4();

/** Every mesh under `parts` that the look built (not sprites). */
function meshesOf(parts: THREE.Object3D[]) {
  const out: THREE.Mesh[] = [];
  for (const p of parts) p.traverse((o) => { if ((o as THREE.Mesh).isMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.Mesh); });
  return out;
}

/** One geometry, in its bone's space, tagged with that bone. */
function boneGeometry(mesh: THREE.Mesh, bone: number, keep: string[]) {
  const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  for (const k of Object.keys(src.attributes)) if (!keep.includes(k)) src.deleteAttribute(k);
  mesh.updateMatrix();
  src.applyMatrix4(mesh.matrix);
  const n = src.attributes.position.count;
  const idx = new Uint16Array(n * 4), w = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { idx[i * 4] = bone; w[i * 4] = 1; }
  src.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  src.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
  return src;
}

function skinned(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], skeleton: THREE.Skeleton) {
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.bind(skeleton, IDENTITY);
  mesh.frustumCulled = false; // bone-space geometry: its bounds say nothing about where the body is
  return mesh;
}

/**
 * Merge a look's meshes into skinned meshes (one per material) under `host`. Returns the new parts list:
 * the skinned meshes plus the parts that were not meshes (the arm groups, now just bones).
 * `shadow`: also cast shadows from these meshes (false when a shadow proxy casts them instead).
 */
export function rigidSkin(parts: THREE.Object3D[], host: THREE.Object3D, shadow: boolean): { parts: THREE.Object3D[]; skeleton: THREE.Skeleton } {
  const meshes = meshesOf(parts);
  const bones: THREE.Object3D[] = [];
  const boneIndex = new Map<THREE.Object3D, number>();
  const byMat = new Map<THREE.Material, THREE.Mesh[]>();
  for (const m of meshes) {
    const bone = m.parent!;
    if (!boneIndex.has(bone)) { boneIndex.set(bone, bones.length); bones.push(bone); }
    const mat = m.material as THREE.Material;
    let list = byMat.get(mat);
    if (!list) byMat.set(mat, (list = []));
    list.push(m);
  }
  const skeleton = new THREE.Skeleton(bones as THREE.Bone[], bones.map(() => new THREE.Matrix4()));
  const out: THREE.Object3D[] = [];
  for (const [mat, list] of byMat) {
    // Only the attributes every part has (a merge needs them all to match).
    const keep = ['position', 'normal', 'uv', 'color'].filter((k) => list.every((m) => m.geometry.attributes[k]));
    const merged = mergeGeometries(list.map((m) => boneGeometry(m, boneIndex.get(m.parent!)!, keep)), false);
    if (!merged) continue;
    const mesh = skinned(merged, mat, skeleton);
    mesh.castShadow = shadow && list.some((m) => m.castShadow);
    mesh.receiveShadow = list.some((m) => m.receiveShadow);
    host.add(mesh);
    out.push(mesh);
  }
  for (const m of meshes) { m.removeFromParent(); m.geometry.dispose(); }
  for (const p of parts) if (!(p as THREE.Mesh).isMesh) out.push(p);
  return { parts: out, skeleton };
}

/** Drawn in no pixels in the main pass (every vertex lands outside the view); the shadow pass uses its own depth material. */
const PROXY_MAT = new THREE.ShaderMaterial({
  vertexShader: 'void main() { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); }',
  fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
  side: THREE.DoubleSide, depthWrite: false, colorWrite: false,
});

/**
 * One shadow-only skinned mesh (one draw call) from `casters`, each bound to `boneOf(mesh)`, under `host`.
 * Only positions are kept: a shadow needs nothing else.
 */
export function mergeCasters(casters: THREE.Mesh[], boneOf: (m: THREE.Mesh) => THREE.Object3D, host: THREE.Object3D): THREE.SkinnedMesh | null {
  const bones: THREE.Object3D[] = [];
  const boneIndex = new Map<THREE.Object3D, number>();
  const geos: THREE.BufferGeometry[] = [];
  for (const m of casters) {
    const bone = boneOf(m);
    if (!boneIndex.has(bone)) { boneIndex.set(bone, bones.length); bones.push(bone); }
    geos.push(boneGeometry(m, boneIndex.get(bone)!, ['position']));
  }
  const merged = geos.length ? mergeGeometries(geos, false) : null;
  if (!merged) return null;
  const skeleton = new THREE.Skeleton(bones as THREE.Bone[], bones.map(() => new THREE.Matrix4()));
  const mesh = skinned(merged, PROXY_MAT, skeleton);
  mesh.castShadow = true;
  mesh.userData[SHADOW_PROXY] = true;
  // Nothing to draw in the main pass (the shadow pass calls onBeforeShadow, not this).
  mesh.onBeforeRender = () => merged.setDrawRange(0, 0);
  mesh.onAfterRender = () => merged.setDrawRange(0, Infinity);
  host.add(mesh);
  return mesh;
}

/**
 * The shadow caster for a body: a lighter build of the same look (its own parts, built on the same bones)
 * merged into one skinned mesh in one draw call. `armMap` maps the light build's arm groups to the real
 * look's (the IK poses only those), so its arms follow too. The light build's own objects are removed.
 */
export function shadowProxy(lite: { parts: THREE.Object3D[] }, armMap: Map<THREE.Object3D, THREE.Object3D>, host: THREE.Object3D): THREE.SkinnedMesh | null {
  const all = meshesOf(lite.parts);
  const proxy = mergeCasters(all.filter((m) => m.castShadow), (m) => armMap.get(m.parent!) ?? m.parent!, host);
  // Throw the light build away: its meshes and its arm groups (its materials were never drawn).
  for (const m of all) { m.removeFromParent(); m.geometry.dispose(); }
  for (const p of lite.parts) p.removeFromParent();
  for (const a of armMap.keys()) a.removeFromParent();
  return proxy;
}

/**
 * A rigid group (a rifle): its meshes merged per material, and its shadow cast by one merged copy.
 * Parts that move inside it (a barrel group that shortens) stay bones, so they still move.
 */
export function lightenGroup(group: THREE.Object3D) {
  mergeCasters(meshesOf([group]).filter((m) => m.castShadow), (m) => m.parent!, group);
  rigidSkin([group], group, false);
}

/**
 * After `clone(true)` of a body with skinned meshes: a clone's skinned meshes still follow the original's
 * bones. Point each at the matching bones in the copy (found by position in the traversal order).
 */
export function rebindClone(src: THREE.Object3D, copy: THREE.Object3D) {
  const a: THREE.Object3D[] = [], b: THREE.Object3D[] = [];
  src.traverse((o) => a.push(o));
  copy.traverse((o) => b.push(o));
  const map = new Map<THREE.Object3D, THREE.Object3D>();
  a.forEach((o, i) => { if (b[i]) map.set(o, b[i]); });
  const skeletons = new Map<THREE.Skeleton, THREE.Skeleton>();
  copy.traverse((o) => {
    const s = o as THREE.SkinnedMesh;
    if (!s.isSkinnedMesh) return;
    let sk = skeletons.get(s.skeleton);
    if (!sk) {
      const bones = s.skeleton.bones.map((x) => (map.get(x) ?? x) as THREE.Bone);
      skeletons.set(s.skeleton, (sk = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()))));
    }
    s.bind(sk, IDENTITY);
  });
}
