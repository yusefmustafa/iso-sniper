import * as THREE from 'three';
import { settings } from '../settings';

/**
 * Kill feedback on the KILLER, in the world (yusef 2026-12-13: "feedback is needed above the player that got the
 * kill somehow... Come up with cool animation ideas on the killer"; no icons or text, those were all rejected).
 * F2 'Killer flair'. Render only: started from the hit/eliminated events, follows the killer while it plays.
 *
 * pillar: a column of light in their colour shoots up out of the ground round them, then thins away.
 * halo: a ring drops from above their head and clamps round their waist, spinning, then flares out.
 * fountain: sparks in their colour and white spray up out of them like a geyser, with a ring at their feet.
 * ripple: three rings ripple out across the floor from their feet, one after another.
 */
type Look = 'pillar' | 'halo' | 'fountain' | 'ripple';

interface Fx { player: number; look: Look; age: number; max: number; group: THREE.Group; parts: THREE.Object3D[]; vel?: THREE.Vector3[] }

const ADD = { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false } as const;

/** A vertical fade texture: bright at the bottom, gone at the top. */
function columnTexture() {
  const c = document.createElement('canvas');
  c.width = 4; c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 128, 0, 0);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 4, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class KillerFx {
  private list: Fx[] = [];
  private colTex = columnTexture();
  private colGeo = new THREE.CylinderGeometry(0.55, 0.55, 3.2, 28, 1, true).translate(0, 1.6, 0);
  private ringGeo = new THREE.RingGeometry(0.86, 1, 48);
  private torusGeo = new THREE.TorusGeometry(0.62, 0.05, 8, 48);
  private sparkGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);

  constructor(private scene: THREE.Scene) {}

  spawn(player: number, color: number) {
    const look = settings.killerFlair;
    if (look === 'off') return;
    // A second kill while one plays starts it over.
    this.list = this.list.filter((f) => { if (f.player !== player) return true; this.drop(f); return false; });
    const group = new THREE.Group();
    const parts: THREE.Object3D[] = [];
    let vel: THREE.Vector3[] | undefined;
    let max = 0.8;
    const floorRing = (c: number) => {
      const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, ...ADD }));
      m.rotation.x = -Math.PI / 2; m.position.y = 0.04;
      return m;
    };
    if (look === 'pillar') {
      const col = new THREE.Mesh(this.colGeo, new THREE.MeshBasicMaterial({ color, map: this.colTex, side: THREE.DoubleSide, ...ADD }));
      const core = new THREE.Mesh(this.colGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, map: this.colTex, side: THREE.DoubleSide, ...ADD }));
      core.scale.set(0.35, 1, 0.35);
      parts.push(col, core, floorRing(color));
      max = 0.75;
    } else if (look === 'halo') {
      const ring = new THREE.Mesh(this.torusGeo, new THREE.MeshBasicMaterial({ color, ...ADD }));
      const inner = new THREE.Mesh(this.torusGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, ...ADD }));
      ring.rotation.x = inner.rotation.x = Math.PI / 2;
      inner.scale.setScalar(0.92);
      const pair = new THREE.Group(); pair.add(ring, inner);
      parts.push(pair);
      max = 0.9;
    } else if (look === 'fountain') {
      vel = [];
      for (let i = 0; i < 26; i++) {
        const s = new THREE.Mesh(this.sparkGeo, new THREE.MeshBasicMaterial({ color: i % 3 ? color : 0xffffff, ...ADD }));
        const a = Math.random() * Math.PI * 2, out = 0.6 + Math.random() * 1.6;
        s.position.set(Math.cos(a) * 0.15, 0.6 + Math.random() * 0.5, Math.sin(a) * 0.15);
        parts.push(s);
        vel.push(new THREE.Vector3(Math.cos(a) * out, 6 + Math.random() * 4, Math.sin(a) * out));
      }
      parts.push(floorRing(color));
      max = 0.85;
    } else {
      for (let k = 0; k < 3; k++) parts.push(floorRing(k === 1 ? 0xffffff : color));
      max = 0.8;
    }
    for (const p of parts) group.add(p);
    this.scene.add(group);
    this.list.push({ player, look, age: 0, max, group, parts, vel });
  }

  /** at: where each player's body is now (so it follows the killer). */
  update(dt: number, at: (player: number) => THREE.Vector3 | null) {
    this.list = this.list.filter((f) => {
      f.age += dt;
      const t = f.age / f.max; // 0..1
      if (t >= 1) { this.drop(f); return false; }
      const pos = at(f.player);
      if (pos) f.group.position.set(pos.x, 0, pos.z);
      const fade = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
      const op = (o: THREE.Object3D, v: number) => { ((o as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = v; };
      if (f.look === 'pillar') {
        const [col, core, ring] = f.parts;
        // Shoots up in a tenth of a second, swells, then thins to a needle as it fades.
        const up = Math.min(1, f.age / 0.1);
        const w = t < 0.2 ? 1 + 0.5 * Math.sin((t / 0.2) * Math.PI) : 1 - 0.75 * ((t - 0.2) / 0.8);
        col.scale.set(w, up * (1 + 0.25 * t), w);
        core.scale.set(w * 0.35, up * (1 + 0.25 * t), w * 0.35);
        op(col, 0.75 * fade); op(core, 0.9 * fade);
        ring.scale.setScalar(0.6 + 1.6 * Math.min(1, t * 2.5)); op(ring, 0.9 * (1 - Math.min(1, t * 1.6)));
      } else if (f.look === 'halo') {
        const pair = f.parts[0];
        // Drops from over the head, bounces as it clamps at the waist, spins, then flares wide and fades.
        const fall = Math.min(1, f.age / 0.2);
        const ease = 1 - Math.pow(1 - fall, 3);
        const bounce = f.age > 0.2 && f.age < 0.35 ? Math.sin(((f.age - 0.2) / 0.15) * Math.PI) * 0.12 : 0;
        pair.position.y = 3.1 - (3.1 - 1.05) * ease + bounce;
        const flare = t > 0.7 ? 1 + ((t - 0.7) / 0.3) * 1.2 : 1;
        pair.scale.setScalar((1.7 - 0.7 * ease) * flare);
        pair.rotation.y += dt * 9;
        pair.rotation.z = Math.sin(f.age * 14) * 0.08;
        for (const o of pair.children) op(o, 0.95 * fade);
      } else if (f.look === 'fountain') {
        const n = f.vel!.length;
        for (let i = 0; i < n; i++) {
          const s = f.parts[i], v = f.vel![i];
          v.y -= 16 * dt;
          s.position.addScaledVector(v, dt);
          s.rotation.x += dt * 9; s.rotation.y += dt * 7;
          op(s, fade);
        }
        const ring = f.parts[n];
        ring.scale.setScalar(0.5 + 1.4 * Math.min(1, t * 3)); op(ring, 0.9 * (1 - Math.min(1, t * 1.8)));
      } else {
        f.parts.forEach((ring, k) => {
          const rt = Math.max(0, Math.min(1, (f.age - k * 0.12) / 0.5));
          ring.scale.setScalar(0.4 + 2.2 * (1 - Math.pow(1 - rt, 2)));
          op(ring, rt > 0 ? 0.9 * (1 - rt) : 0);
        });
      }
      return true;
    });
  }

  clear() { for (const f of this.list) this.drop(f); this.list = []; }

  private drop(f: Fx) {
    this.scene.remove(f.group);
    f.group.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; m?.dispose(); });
  }
}
