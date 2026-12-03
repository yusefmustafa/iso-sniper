import * as THREE from 'three';

/**
 * Hot streak lightning (yusef 2026-12-02: "make lightning more fidelity"). Each bolt is a jagged
 * fractal line (midpoint displacement) with a few forks, drawn as a camera-facing ribbon: a thin
 * white-hot core inside a soft glow in the player's colour. Bolts strike, re-strike once or twice
 * (the shape jitters, like real lightning flickering), and fade. Points are kept relative to the
 * player so the bolts ride along as they move. Look only.
 */
const MAX_SEGS = 5000; // ribbon segments (each drawn twice: glow + core)
const DEPTH = 5; // 2^5 = 32 segments on a main bolt (sky bolts go deeper)
const BRANCH_DEPTH = 3;

/** How dramatic a field's bolts are: halo width and strength, the return-stroke flare, thickness noise. */
export interface BoltStyle { halo: number; haloA: number; stroke: number; thick: number }
/** The storm's sky bolts: heavy. */
export const HEAVY: BoltStyle = { halo: 2.4, haloA: 0.3, stroke: 1.5, thick: 0.7 };
/** Lightning crawling over a hot player (yusef: the heavy look was too hectic there): a slim halo, a light flare. */
export const CALM: BoltStyle = { halo: 1.35, haloA: 0.12, stroke: 0.2, thick: 0.2 };

export interface StrikeOpts { depth?: number; forks?: number; subForks?: boolean; rough?: number }

interface Bolt {
  main: number[][]; // [x, y, z] relative to the player
  forks: number[][][];
  thick: number[]; // per-point width noise along the main channel (real bolts pinch and swell)
  opts: StrikeOpts;
  life: number;
  max: number;
  width: number;
  restrikes: number;
  a: number[]; b: number[]; // endpoints (kept for a re-strike)
}

const VERT = /* glsl */ `
  attribute float aSide; attribute float aA; attribute float aK;
  varying float vSide; varying float vA; varying float vK;
  void main() {
    vSide = aSide; vA = aA; vK = aK;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FRAG = /* glsl */ `
  uniform vec3 uColor; uniform float uHalo;
  varying float vSide; varying float vA; varying float vK;
  void main() {
    float x = abs(vSide);
    if (vK > 0.5) {
      // The halo: a wide soft glow in the bolt's colour.
      float g = pow(1.0 - x, 2.2);
      gl_FragColor = vec4(uColor * g * uHalo * vA, 1.0);
      return;
    }
    // The channel: a white-hot core with a hard bright edge falling into colour.
    float core = 1.0 - smoothstep(0.18, 0.42, x);
    float edge = 1.0 - smoothstep(0.42, 1.0, x);
    vec3 col = mix(uColor, vec3(1.0), 0.35 + 0.65 * core);
    float a = (core * 1.9 + edge * 0.6) * vA;
    gl_FragColor = vec4(col * a, 1.0);
  }`;

export class LightningField {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private pos = new Float32Array(MAX_SEGS * 6 * 3);
  private side = new Float32Array(MAX_SEGS * 6);
  private alpha = new Float32Array(MAX_SEGS * 6);
  private kind = new Float32Array(MAX_SEGS * 6);
  private bolts: Bolt[] = [];
  private seed = 7;

  constructor(scene: THREE.Scene, private style: BoltStyle = HEAVY) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSide', new THREE.BufferAttribute(this.side, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aA', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aK', new THREE.BufferAttribute(this.kind, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: { uColor: { value: new THREE.Color() }, uHalo: { value: style.haloA } },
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

  private fork(from: number[], dirTo: number[], reach: number, depth: number) {
    const dir = [dirTo[0] - from[0], dirTo[1] - from[1], dirTo[2] - from[2]];
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const side = this.perp([dir[0] / len, dir[1] / len, dir[2] / len]);
    const k = reach / len;
    const end = [from[0] + dir[0] * 0.7 * k + side[0] * reach * 0.6, Math.max(0.02, from[1] + dir[1] * 0.7 * k + side[1] * reach * 0.6), from[2] + dir[2] * 0.7 * k + side[2] * reach * 0.6];
    return this.jag(from, end, depth, 0.28);
  }

  private shape(bolt: Bolt) {
    const o = bolt.opts;
    const depth = o.depth ?? DEPTH;
    bolt.main = this.jag(bolt.a, bolt.b, depth, o.rough ?? 0.22);
    bolt.thick = bolt.main.map(() => 1 - this.style.thick / 2 + this.style.thick * this.rnd());
    for (let i = 1; i < bolt.thick.length - 1; i++) bolt.thick[i] = (bolt.thick[i - 1] + bolt.thick[i] + bolt.thick[i + 1]) / 3;
    bolt.forks = [];
    const total = Math.hypot(bolt.b[0] - bolt.a[0], bolt.b[1] - bolt.a[1], bolt.b[2] - bolt.a[2]);
    const n = o.forks ?? 1 + Math.floor(this.rnd() * 3);
    const step = Math.max(2, bolt.main.length >> 4);
    for (let i = 0; i < n; i++) {
      const at = 4 + Math.floor(this.rnd() * (bolt.main.length - 10));
      const reach = (0.18 + 0.35 * this.rnd()) * total;
      const fk = this.fork(bolt.main[at], bolt.main[Math.min(bolt.main.length - 1, at + step)], reach, Math.max(BRANCH_DEPTH, depth - 2));
      bolt.forks.push(fk);
      // Big bolts: the forks fork again.
      if (o.subForks && fk.length > 8 && this.rnd() < 0.4) {
        const j = 2 + Math.floor(this.rnd() * (fk.length - 6));
        bolt.forks.push(this.fork(fk[j], fk[Math.min(fk.length - 1, j + 2)], reach * (0.3 + 0.3 * this.rnd()), BRANCH_DEPTH));
      }
    }
  }

  /** Strike a bolt from a to b (relative to the player). */
  strike(a: number[], b: number[], width: number, life: number, opts: StrikeOpts = {}) {
    const bolt: Bolt = { main: [], forks: [], thick: [], opts, life, max: life, width, restrikes: this.rnd() < 0.6 ? 1 + Math.floor(this.rnd() * 2) : 0, a, b };
    this.shape(bolt);
    this.bolts.push(bolt);
  }

  update(px: number, pz: number, view: THREE.Vector3, color: THREE.Color, amt: number, dt: number) {
    this.mat.uniforms.uColor.value.copy(color);
    let v = 0;
    let kind = 0;
    const out = (x: number, y: number, z: number, s: number, a: number) => {
      const o = v * 3;
      this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
      this.side[v] = s; this.alpha[v] = a; this.kind[v] = kind;
      v++;
    };
    const strip = (pts: number[][], w0: number, a: number, thick?: number[]) => {
      // Twice: a wide soft halo, then the channel over it.
      kind = 1; ribbon(pts, w0 * this.style.halo, a, thick);
      kind = 0; ribbon(pts, w0, a, thick);
    };
    const ribbon = (pts: number[][], w0: number, a: number, thick?: number[]) => {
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
        const w = w0 * (1 - 0.55 * (i / (n - 1))) * (thick ? thick[i] : 1); // tapers toward the tip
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
      // The return stroke: the first instant of each (re)strike burns brighter and fatter.
      const hot = f > 0.8 ? 1 + this.style.stroke * (f - 0.8) / 0.2 : 1;
      const a = Math.sqrt(Math.max(0, f)) * flick * amt * hot;
      strip(b.main, b.width * (1 + 0.17 * (hot - 1)), a, b.thick);
      for (const fk of b.forks) strip(fk, b.width * 0.45, a * 0.75);
    }
    const g = this.mesh.geometry;
    g.setDrawRange(0, v);
    for (const n of ['position', 'aSide', 'aA', 'aK']) {
      const at = g.attributes[n] as THREE.BufferAttribute;
      at.clearUpdateRanges();
      at.addUpdateRange(0, v * at.itemSize);
      at.needsUpdate = true;
    }
    this.mesh.visible = v > 0;
  }
}
