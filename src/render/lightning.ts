import * as THREE from 'three';

/**
 * Hot streak lightning (yusef 2026-12-02: "make lightning more fidelity"). Each bolt is a jagged
 * fractal line (midpoint displacement) with a few forks, drawn as a camera-facing ribbon: a thin
 * white-hot core inside a soft glow in the player's colour. Bolts strike, re-strike once or twice
 * (the shape jitters, like real lightning flickering), and fade. Points are kept relative to the
 * player so the bolts ride along as they move. Look only.
 */
const MAX_SEGS = 900;
const DEPTH = 5; // 2^5 = 32 segments on a main bolt
const BRANCH_DEPTH = 3;

interface Bolt {
  main: number[][]; // [x, y, z] relative to the player
  forks: number[][][];
  life: number;
  max: number;
  width: number;
  restrikes: number;
  a: number[]; b: number[]; // endpoints (kept for a re-strike)
}

const VERT = /* glsl */ `
  attribute float aSide; attribute float aA;
  varying float vSide; varying float vA;
  void main() {
    vSide = aSide; vA = aA;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FRAG = /* glsl */ `
  uniform vec3 uColor;
  varying float vSide; varying float vA;
  void main() {
    float x = abs(vSide);
    float core = 1.0 - smoothstep(0.06, 0.16, x);
    float glow = pow(1.0 - x, 2.5);
    vec3 col = mix(uColor, vec3(1.0), 0.25 + 0.75 * core);
    float a = (core * 1.8 + glow * 0.9) * vA;
    gl_FragColor = vec4(col * a, 1.0);
  }`;

export class LightningField {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private pos = new Float32Array(MAX_SEGS * 6 * 3);
  private side = new Float32Array(MAX_SEGS * 6);
  private alpha = new Float32Array(MAX_SEGS * 6);
  private bolts: Bolt[] = [];
  private seed = 7;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSide', new THREE.BufferAttribute(this.side, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: { uColor: { value: new THREE.Color() } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    scene.add(this.mesh);
  }

  rnd() { this.seed = (this.seed * 16807) % 2147483647; return (this.seed - 1) / 2147483646; }

  get count() { return this.bolts.length; }

  clear() { this.bolts.length = 0; }

  /** A random unit vector at right angles to d. */
  private perp(d: number[]) {
    const r = [this.rnd() - 0.5, this.rnd() - 0.5, this.rnd() - 0.5];
    const k = r[0] * d[0] + r[1] * d[1] + r[2] * d[2];
    const p = [r[0] - k * d[0], r[1] - k * d[1], r[2] - k * d[2]];
    const l = Math.hypot(p[0], p[1], p[2]) || 1;
    return [p[0] / l, p[1] / l, p[2] / l];
  }

  /** A jagged line from a to b: each pass splits every segment and pushes its middle sideways. */
  private jag(a: number[], b: number[], depth: number, rough: number): number[][] {
    let pts = [a, b];
    let amt = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * rough;
    for (let d = 0; d < depth; d++) {
      const next: number[][] = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1];
        const dir = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
        const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
        const n = this.perp([dir[0] / l, dir[1] / l, dir[2] / l]);
        const off = (this.rnd() - 0.5) * 2 * amt;
        next.push([(p[0] + q[0]) / 2 + n[0] * off, (p[1] + q[1]) / 2 + n[1] * off, (p[2] + q[2]) / 2 + n[2] * off], q);
      }
      pts = next;
      amt *= 0.55;
    }
    return pts;
  }

  private shape(bolt: Bolt) {
    bolt.main = this.jag(bolt.a, bolt.b, DEPTH, 0.22);
    bolt.forks = [];
    const n = 1 + Math.floor(this.rnd() * 3);
    for (let i = 0; i < n; i++) {
      const at = 4 + Math.floor(this.rnd() * (bolt.main.length - 10));
      const s = bolt.main[at], t = bolt.main[Math.min(bolt.main.length - 1, at + 4)];
      const dir = [t[0] - s[0], t[1] - s[1], t[2] - s[2]];
      const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      const side = this.perp([dir[0] / len, dir[1] / len, dir[2] / len]);
      const reach = (0.25 + 0.35 * this.rnd()) * Math.hypot(bolt.b[0] - bolt.a[0], bolt.b[1] - bolt.a[1], bolt.b[2] - bolt.a[2]);
      const k = reach / len;
      const end = [s[0] + (dir[0] * 0.7 * k) + side[0] * reach * 0.6, Math.max(0.02, s[1] + dir[1] * 0.7 * k + side[1] * reach * 0.6), s[2] + dir[2] * 0.7 * k + side[2] * reach * 0.6];
      bolt.forks.push(this.jag(s, end, BRANCH_DEPTH, 0.25));
    }
  }

  /** Strike a bolt from a to b (relative to the player). */
  strike(a: number[], b: number[], width: number, life: number) {
    const bolt: Bolt = { main: [], forks: [], life, max: life, width, restrikes: this.rnd() < 0.6 ? 1 + Math.floor(this.rnd() * 2) : 0, a, b };
    this.shape(bolt);
    this.bolts.push(bolt);
  }

  update(px: number, pz: number, view: THREE.Vector3, color: THREE.Color, amt: number, dt: number) {
    this.mat.uniforms.uColor.value.copy(color);
    let v = 0;
    const out = (x: number, y: number, z: number, s: number, a: number) => {
      const o = v * 3;
      this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
      this.side[v] = s; this.alpha[v] = a;
      v++;
    };
    const strip = (pts: number[][], w0: number, a: number) => {
      const n = pts.length;
      if ((v / 6) + n > MAX_SEGS) return;
      // Offsets across the line at each point, facing the camera.
      const off: number[][] = [];
      for (let i = 0; i < n; i++) {
        const p = pts[Math.max(0, i - 1)], q = pts[Math.min(n - 1, i + 1)];
        const t = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
        let c = [t[1] * view.z - t[2] * view.y, t[2] * view.x - t[0] * view.z, t[0] * view.y - t[1] * view.x];
        const l = Math.hypot(c[0], c[1], c[2]);
        c = l > 1e-6 ? [c[0] / l, c[1] / l, c[2] / l] : [1, 0, 0];
        const w = w0 * (1 - 0.55 * (i / (n - 1))); // tapers toward the tip
        off.push([c[0] * w, c[1] * w, c[2] * w]);
      }
      for (let i = 0; i < n - 1; i++) {
        const p = pts[i], q = pts[i + 1], op = off[i], oq = off[i + 1];
        const P = [px + p[0], p[1], pz + p[2]], Q = [px + q[0], q[1], pz + q[2]];
        out(P[0] - op[0], P[1] - op[1], P[2] - op[2], -1, a); out(P[0] + op[0], P[1] + op[1], P[2] + op[2], 1, a); out(Q[0] + oq[0], Q[1] + oq[1], Q[2] + oq[2], 1, a);
        out(P[0] - op[0], P[1] - op[1], P[2] - op[2], -1, a); out(Q[0] + oq[0], Q[1] + oq[1], Q[2] + oq[2], 1, a); out(Q[0] - oq[0], Q[1] - oq[1], Q[2] - oq[2], -1, a);
      }
    };
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      const was = b.life / b.max;
      b.life -= dt;
      const f = b.life / b.max;
      if (b.life <= 0) { this.bolts.splice(i, 1); continue; }
      // A re-strike: the bolt flashes back to full in a slightly different shape.
      if (b.restrikes > 0 && was > 0.5 && f <= 0.5) { b.restrikes--; b.life = b.max * 0.8; this.shape(b); }
      const flick = 0.65 + 0.35 * this.rnd();
      const a = Math.sqrt(Math.max(0, f)) * flick * amt;
      strip(b.main, b.width, a);
      for (const fk of b.forks) strip(fk, b.width * 0.55, a * 0.8);
    }
    const g = this.mesh.geometry;
    g.setDrawRange(0, v);
    for (const n of ['position', 'aSide', 'aA']) {
      const at = g.attributes[n] as THREE.BufferAttribute;
      at.clearUpdateRanges();
      at.addUpdateRange(0, v * at.itemSize);
      at.needsUpdate = true;
    }
    this.mesh.visible = v > 0;
  }
}
