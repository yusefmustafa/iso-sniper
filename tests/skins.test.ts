import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { buildSkin, SKIN_VARIANTS } from '../src/render/skins';
import { buildSpartan } from '../src/render/spartan';
import { buildTrooper, TROOPER_VARIANTS } from '../src/render/troopers';
import { buildRogue, ROGUE_VARIANTS } from '../src/render/rogues';
import { withDetail } from '../src/render/detail';
import { ALL_SKINS, cleanSkin, LAUNCH_SKINS, loadSkin, SKINS } from '../src/skins';

const G = () => new THREE.Group();
function bones() {
  const root = G();
  const model = G(), upper = G(), head = G();
  root.add(model); model.add(upper); upper.add(head);
  const legs = [0, 1].map(() => { const hip = G(), knee = G(), ankle = G(); model.add(hip); hip.add(knee); knee.add(ankle); return { hip, knee, ankle }; });
  return { model, upper, head, neckY: 1.55, legs, upperArm: 0.35, foreArm: 0.35, hipY: 0.92, thigh: 0.44, shin: 0.42, shoulderY: 1.38 };
}
const tris = (parts: THREE.Object3D[]) => {
  let n = 0;
  for (const p of parts) p.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; });
  return n;
};

describe('skins', () => {
  test('the launch lineup is the six free characters; held-back picks fall back to Recon only where they are hidden', () => {
    expect(LAUNCH_SKINS.map((id) => ALL_SKINS.find((s) => s.id === id)?.name)).toEqual(['Recon', 'Highlander', 'Ghost', 'Trench', 'Santa', 'Fishbot']);
    expect(cleanSkin('static')).toBe('static'); // another player's Cyber still renders
    const saved = new Map([['snipefight:skin', 'static']]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null });
    expect(loadSkin()).toBe(SKINS.some((s) => s.id === 'static') ? 'static' : 'raptor');
    saved.set('snipefight:skin', 'santa');
    expect(loadSkin()).toBe('santa');
    vi.unstubAllGlobals();
  });

  test('every Locker skin has a body, and an unknown skin falls back to the default', () => {
    expect(ALL_SKINS.map((s) => s.id).filter((id) => id !== 'raptor').sort()).toEqual([...SKIN_VARIANTS, ...ROGUE_VARIANTS].sort());
    expect(cleanSkin('wizard')).toBe('wizard');
    expect(cleanSkin('../../x')).toBe('raptor');
    expect(cleanSkin(undefined)).toBe('raptor');
  });

  test('the armored snipers build two arms and recolor', () => {
    for (const v of [...TROOPER_VARIANTS, ...ROGUE_VARIANTS]) {
      const look = withDetail(0.4, () => (ROGUE_VARIANTS.includes(v as never) ? buildRogue(v as never, 0x3dd6ff, bones() as never) : buildTrooper(v as never, 0x3dd6ff, bones() as never)));
      expect(look.arms).toHaveLength(2);
      expect(tris(look.parts), v).toBeGreaterThan(1500);
      look.recolor(0x7ee05a);
      expect(look.glow.color.getHex()).toBe(0x7ee05a);
    }
  });

  test('each skin builds two arms and stays no heavier than the Raptor in a match', () => {
    const raptor = tris(withDetail(0.4, () => buildSpartan('raptor', 0xe8202a, bones() as never)).parts);
    for (const v of SKIN_VARIANTS) {
      const look = withDetail(0.4, () => buildSkin(v, 0x3dd6ff, bones()));
      expect(look.arms).toHaveLength(2);
      const n = tris(look.parts);
      expect(n, v).toBeGreaterThan(1500);
      expect(n, v).toBeLessThan(raptor * 1.05);
      // Recoloring reaches the color pieces and the glow.
      look.recolor(0x7ee05a);
      expect(look.glow.color.getHex()).toBe(0x7ee05a);
    }
  });
});
