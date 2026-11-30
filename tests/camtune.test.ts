import { describe, expect, it } from 'vitest';
import { pickBody } from '../src/input/aimPick';
import { DEFAULT_CAM, LIVE_PITCH, pitchRad } from '../src/render/camTune';
import { screenSpread } from '../src/render/framing';

/** A ray from an ortho camera at this pitch/yaw through world point (x, y, z). */
function camRay(x: number, y: number, z: number, pitchDeg: number, yawDeg = 45) {
  const p = (pitchDeg * Math.PI) / 180, w = (yawDeg * Math.PI) / 180;
  const d = { x: -Math.sin(w) * Math.cos(p), y: -Math.sin(p), z: -Math.cos(w) * Math.cos(p) };
  return { o: { x: x - d.x * 40, y: y - d.y * 40, z: z - d.z * 40 }, d };
}

describe('camera test sliders', () => {
  it('the default is the live camera: 35 degrees, mouse by plain projection', () => {
    expect(DEFAULT_CAM.yaw).toBe(0);
    expect(pitchRad(DEFAULT_CAM)).toBeCloseTo((LIVE_PITCH * Math.PI) / 180, 12);
    expect(DEFAULT_CAM.mouseAim).toBe('plane');
    expect(LIVE_PITCH).toBe(35);
    expect(DEFAULT_CAM.hitboxes).toBe(false);
  });

  it('framing defaults match the old 45 degree math', () => {
    const pts = [{ x: 1, z: -3 }, { x: -4, z: 2 }, { x: 6, z: 5 }];
    const { sw, sh } = screenSpread(pts);
    let ow = 0, oh = 0;
    for (const a of pts) for (const b of pts) {
      ow = Math.max(ow, Math.abs((a.x - b.x - (a.z - b.z)) * Math.SQRT1_2));
      oh = Math.max(oh, Math.abs((a.x - b.x + (a.z - b.z)) * Math.SQRT1_2) * 0.78);
    }
    expect(sw).toBeCloseTo(ow, 9);
    expect(sh).toBeCloseTo(oh, 9);
  });

  it('body under the cursor aims inside the hit circle, legs or head, any tilt', () => {
    const body = { x: 5, z: -2, r: 0.4, top: 1.8 };
    for (const pitch of [40, 55, 70]) for (const y of [0.1, 0.9, 1.7]) {
      const { o, d } = camRay(5, y, -2, pitch);
      const hit = pickBody(o, d, [body])!;
      expect(hit).not.toBeNull();
      expect(Math.hypot(hit.x - 5, hit.z + 2)).toBeLessThanOrEqual(0.4 + 1e-9);
    }
  });
});
