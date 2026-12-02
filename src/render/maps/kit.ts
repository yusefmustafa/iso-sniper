import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * A small toolkit for building map art out of primitives. Static parts are baked into a few
 * merged meshes (one per material, colors in the vertices), so a whole themed map costs a
 * handful of draw calls even on a phone.
 */

export type MatKind = 'matte' | 'rough' | 'satin' | 'metal' | 'glossy' | 'glow';
const MAT_PARAMS: Record<MatKind, THREE.MeshStandardMaterialParameters> = {
  matte: { roughness: 0.92, metalness: 0 },
  rough: { roughness: 1, metalness: 0 },
  satin: { roughness: 0.6, metalness: 0.05 },
  metal: { roughness: 0.42, metalness: 0.65 },
  glossy: { roughness: 0.22, metalness: 0.1 },
  glow: { roughness: 1, metalness: 0 },
};

export interface PartOpts {
  mat?: MatKind | THREE.Material;
  shadow?: boolean; // casts a shadow (default true)
  rx?: number; ry?: number; rz?: number;
  emissive?: number; // only with mat 'glow': the glow color (defaults to the color)
  /** Per-vertex tint: called with each vertex's baked position; may change the color in place. */
  paint?: (x: number, y: number, z: number, c: THREE.Color) => void;
}

type Entry = { geo: THREE.BufferGeometry; color: THREE.Color; mat: MatKind | THREE.Material; shadow: boolean; emissive?: THREE.Color; paint?: PartOpts['paint'] };

/** Seeded random numbers (render only, so every viewer sees the same set dressing). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalize(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let out = g.index ? g.toNonIndexed() : g;
  if (out === g) out = g.clone();
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') out.deleteAttribute(k);
  if (!out.attributes.normal) out.computeVertexNormals();
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((out.attributes.position.count) * 2), 2));
  return out;
}

export class Kit {
  private entries: Entry[] = [];
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  private static mats = new Map<string, THREE.Material>();

  constructor(readonly group: THREE.Group) {}

  /** Shared vertex-colored materials (never disposed with a map: they are reused). */
  static material(kind: MatKind): THREE.Material {
    let m = Kit.mats.get(kind);
    if (!m) {
      // Glow parts (lamps, screens, signs) are unlit: they show their color at full strength.
      m = kind === 'glow' ? new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }) : new THREE.MeshStandardMaterial({ ...MAT_PARAMS[kind], vertexColors: true });
      m.userData.shared = true;
      Kit.mats.set(kind, m);
    }
    return m;
  }

  /** Run `fn` with everything it adds moved to (x, y, z) and turned `ry` about the vertical. */
  at(x: number, y: number, z: number, ry: number, fn: () => void, s = 1) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(s, s, s));
    this.stack.push(this.top.clone().multiply(m));
    try { fn(); } finally { this.stack.pop(); }
  }
  /** Like `at`, with a full rotation. */
  atR(x: number, y: number, z: number, rx: number, ry: number, rz: number, fn: () => void) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    this.stack.push(this.top.clone().multiply(m));
    try { fn(); } finally { this.stack.pop(); }
  }
  private get top() { return this.stack[this.stack.length - 1]; }

  /** Add a geometry at (x, y, z) in the current frame. The geometry is consumed. */
  part(geo: THREE.BufferGeometry, color: number | THREE.Color, x: number, y: number, z: number, o: PartOpts = {}) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)), new THREE.Vector3(1, 1, 1));
    const g = normalize(geo);
    g.applyMatrix4(this.top.clone().multiply(m));
    geo.dispose();
    const c = new THREE.Color(color);
    this.entries.push({ geo: g, color: c, mat: o.mat ?? 'matte', shadow: o.shadow ?? true, emissive: o.emissive !== undefined ? new THREE.Color(o.emissive) : undefined, paint: o.paint });
  }

  /** A box whose BOTTOM sits at y. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, o: PartOpts = {}) {
    this.part(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z, o);
  }
  /** An upright cylinder whose bottom sits at y. */
  cyl(x: number, y: number, z: number, r: number, h: number, color: number, o: PartOpts & { seg?: number; r2?: number } = {}) {
    this.part(new THREE.CylinderGeometry(o.r2 ?? r, r, h, o.seg ?? 14), color, x, y + h / 2, z, o);
  }
  /** A cylinder lying along X (rz turns it), centered at (x, y, z). */
  rod(x: number, y: number, z: number, r: number, len: number, color: number, o: PartOpts & { seg?: number } = {}) {
    this.part(new THREE.CylinderGeometry(r, r, len, o.seg ?? 10), color, x, y, z, { ...o, rz: (o.rz ?? 0) + Math.PI / 2 });
  }
  sphere(x: number, y: number, z: number, r: number, color: number, o: PartOpts & { seg?: number; sy?: number } = {}) {
    const g = new THREE.SphereGeometry(r, o.seg ?? 14, Math.max(6, Math.round((o.seg ?? 14) * 0.7)));
    if (o.sy) g.scale(1, o.sy, 1);
    this.part(g, color, x, y, z, o);
  }
  cone(x: number, y: number, z: number, r: number, h: number, color: number, o: PartOpts & { seg?: number } = {}) {
    this.part(new THREE.ConeGeometry(r, h, o.seg ?? 12), color, x, y + h / 2, z, o);
  }
  /** A flat rectangle lying on the ground at height y. */
  flat(x: number, y: number, z: number, w: number, d: number, color: number, o: PartOpts = {}) {
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    this.part(g, color, x, y, z, { shadow: false, ...o });
  }

  /** Bake everything added so far into merged meshes in `parent` (default: the kit's group). */
  flush(parent: THREE.Object3D = this.group): THREE.Mesh[] {
    const groups = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; shadow: boolean }>();
    for (const e of this.entries) {
      const n = e.geo.attributes.position.count;
      const cols = new Float32Array(n * 3);
      const c = e.emissive ?? e.color;
      if (e.paint) {
        const pos = e.geo.attributes.position, t = new THREE.Color();
        for (let i = 0; i < n; i++) { t.copy(c); e.paint(pos.getX(i), pos.getY(i), pos.getZ(i), t); cols[i * 3] = t.r; cols[i * 3 + 1] = t.g; cols[i * 3 + 2] = t.b; }
      } else for (let i = 0; i < n; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
      e.geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const mat = typeof e.mat === 'string' ? Kit.material(e.mat) : e.mat;
      const key = `${mat.uuid}:${e.shadow}`;
      let g = groups.get(key);
      if (!g) { g = { mat, geos: [], shadow: e.shadow }; groups.set(key, g); }
      g.geos.push(e.geo);
    }
    const out: THREE.Mesh[] = [];
    for (const g of groups.values()) {
      const merged = mergeGeometries(g.geos, false);
      for (const x of g.geos) x.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, g.mat);
      mesh.castShadow = g.shadow;
      mesh.receiveShadow = true;
      parent.add(mesh);
      out.push(mesh);
    }
    this.entries = [];
    return out;
  }
}

// ---------------------------------------------------------------- textures

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

const css = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
export { css };

/** Speckled noise over a base color: dirt, concrete, asphalt, grass. */
export function speckle(g: CanvasRenderingContext2D, w: number, h: number, base: number, dots: { color: number; n: number; size: [number, number]; alpha: number }[], seed = 1) {
  const r = rng(seed);
  g.fillStyle = css(base); g.fillRect(0, 0, w, h);
  for (const d of dots) {
    g.fillStyle = css(d.color, d.alpha);
    for (let i = 0; i < d.n; i++) {
      const s = d.size[0] + r() * (d.size[1] - d.size[0]);
      const x = r() * w, y = r() * h;
      g.beginPath(); g.ellipse(x, y, s, s * (0.6 + r() * 0.8), r() * Math.PI, 0, Math.PI * 2); g.fill();
      // Wrap the edges so the texture tiles.
      if (x < s) { g.beginPath(); g.ellipse(x + w, y, s, s, 0, 0, Math.PI * 2); g.fill(); }
      if (y < s) { g.beginPath(); g.ellipse(x, y + h, s, s, 0, 0, Math.PI * 2); g.fill(); }
    }
  }
}

/** A textured floor rectangle (receives shadows). */
export function floorMesh(w: number, d: number, tex: THREE.Texture | null, color = 0xffffff, rough = 0.95, y = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color, map: tex, roughness: rough, metalness: 0 }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  m.receiveShadow = true;
  return m;
}

/** A soft round glow texture (additive light pools, lamp halos). */
let glowTex: THREE.Texture | null = null;
export function softGlow(): THREE.Texture {
  glowTex ??= canvasTex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  });
  return glowTex;
}

/** An additive pool of light on the floor (cheap fake lighting). */
export function lightPool(x: number, z: number, r: number, color: number, opacity = 0.35, y = 0.02): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ map: softGlow(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, y, z);
  m.renderOrder = 1;
  return m;
}

/** A glowing billboard dot (a lamp, a nav light, a star). */
export function glowSprite(x: number, y: number, z: number, size: number, color: number, opacity = 1): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: softGlow(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.position.set(x, y, z);
  s.scale.setScalar(size);
  return s;
}

/** A light beam: an open cone, brightest at the lamp and fading down, drawn additively. */
export function beamCone(len: number, r: number, color: number, opacity = 0.18): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(0.08, r, len, 20, 1, true);
  geo.translate(0, -len / 2, 0); // the lamp at the origin, the beam hanging down -y
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uLen: { value: len } },
    vertexShader: `varying float vT; varying vec3 vN; varying vec3 vV;
      void main(){ vT = -position.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; uniform float uLen; varying float vT; varying vec3 vN; varying vec3 vV;
      void main(){ float f = 1.0 - clamp(vT/uLen,0.0,1.0); float edge = pow(abs(dot(vN, vV)), 1.5); gl_FragColor = vec4(uColor, uOpacity * f * f * (0.25 + edge)); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 2;
  return m;
}

// ---------------------------------------------------------------- wind

const windUniform = { value: 0 };
const windMats = new Map<string, THREE.MeshStandardMaterial>();

/**
 * A vertex-colored material that sways in the wind: the higher a vertex (world y, since kit
 * geometry is baked in place), the more it moves. For foliage, corn, laundry, flags.
 */
export function windMat(kind: MatKind = 'matte', strength = 0.05, speed = 1.6, cutout?: THREE.Texture): THREE.MeshStandardMaterial {
  const key = `${kind}:${strength}:${speed}:${cutout?.uuid ?? ''}`;
  let m = windMats.get(key);
  if (m) return m;
  // `cutout`: an alpha-tested texture (blossom or leaf cards).
  m = new THREE.MeshStandardMaterial({ ...MAT_PARAMS[kind], vertexColors: true, ...(cutout ? { map: cutout, alphaTest: 0.5 } : {}) });
  m.side = THREE.DoubleSide;
  m.userData.shared = true;
  m.userData.wind = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = windUniform;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float wy = max(0.0, transformed.y);
        float ph = transformed.x * 0.37 + transformed.z * 0.23;
        transformed.x += sin(uWind * ${speed.toFixed(3)} + ph) * ${strength.toFixed(4)} * wy * wy;
        transformed.z += cos(uWind * ${(speed * 0.8).toFixed(3)} + ph * 1.3) * ${(strength * 0.6).toFixed(4)} * wy * wy;`);
  };
  m.customProgramCacheKey = () => `wind:${key}`;
  windMats.set(key, m);
  return m;
}

/** Advance the wind (called once a frame by the map). */
export function tickWind(time: number) { windUniform.value = time; }
