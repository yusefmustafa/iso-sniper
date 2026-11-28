import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { config } from '../src/config';
import { BODY_TOP, pickBody } from '../src/input/aimPick';
import { aimThrough, createGame, secToTicks, step } from '../src/sim/sim';
import { emptyCommand, type Command } from '../src/sim/types';

// The game's camera: orthographic, from (20, 24, 20) above the target point.
function camera(cx: number, cz: number) {
  const cam = new THREE.OrthographicCamera(-10, 10, 7, -7, 0.1, 200);
  cam.position.set(cx + 20, 24, cz + 20);
  cam.lookAt(cx, 0, cz);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

const AIM_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.38);

/** Put the cursor on the screen spot where world point (x, y, z) is drawn; return the aim angle the game would use. */
function aimFromCursor(cam: THREE.OrthographicCamera, shooter: { x: number; z: number }, target: { x: number; z: number }, y: number, useBodies: boolean) {
  const ndc = new THREE.Vector3(target.x, y, target.z).project(cam);
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), cam);
  const body = useBodies ? pickBody(rc.ray.origin, rc.ray.direction, [{ x: target.x, z: target.z, r: config.playerRadius, top: BODY_TOP.stand }]) : null;
  const p = body ?? (() => { const v = new THREE.Vector3(); rc.ray.intersectPlane(AIM_PLANE, v); return { x: v.x, z: v.z }; })();
  return aimThrough(shooter.x, shooter.z, p.x, p.z);
}

/** Fire one aimed shot in the real sim from player 0 at player 1, standing `dist` away in direction `deg`. */
function shotHits(aim: number, deg: number, dist: number) {
  const g = createGame({ seed: 1 });
  g.arena.boxes = [];
  for (let i = 0; i < secToTicks(config.countdownTime) + 1; i++) step(g, g.players.map(() => emptyCommand()));
  const [a, b] = g.players;
  a.x = 0; a.z = 0;
  b.x = Math.cos(deg * Math.PI / 180) * dist; b.z = Math.sin(deg * Math.PI / 180) * dist;
  const c = (o: Partial<Command>): Command => ({ ...emptyCommand(), aimActive: true, aim, ads: true, ...o });
  for (let i = 0; i < 5; i++) { step(g, [c({}), emptyCommand()]); b.x = Math.cos(deg * Math.PI / 180) * dist; b.z = Math.sin(deg * Math.PI / 180) * dist; a.x = 0; a.z = 0; }
  step(g, [c({ fire: true }), emptyCommand()]);
  const shot = g.events.find((e) => e.type === 'shot');
  return !!shot && shot.type === 'shot' && shot.hit === 1;
}

const DIRECTIONS = [0, 45, 90, 135, 180, 225, 270, 315];
const HEIGHTS = [0.15, 0.5, 0.9, 1.38, 1.7]; // feet, knees, belt, shoulders, head

describe('mouse aim in the isometric view', () => {
  it('the old rifle-plane projection missed when the cursor was on the body, not the shoulders', () => {
    const cam = camera(0, 0);
    let misses = 0;
    for (const deg of DIRECTIONS) for (const y of HEIGHTS) {
      const t = { x: Math.cos(deg * Math.PI / 180) * 8, z: Math.sin(deg * Math.PI / 180) * 8 };
      if (!shotHits(aimFromCursor(cam, { x: 0, z: 0 }, t, y, false), deg, 8)) misses++;
    }
    expect(misses).toBeGreaterThan(10); // the bug this file guards against
  });

  it('a cursor anywhere on a standing player, from feet to head, hits them from every direction', () => {
    for (const dist of [3, 8, 11]) {
      for (const deg of DIRECTIONS) for (const y of HEIGHTS) {
        const t = { x: Math.cos(deg * Math.PI / 180) * dist, z: Math.sin(deg * Math.PI / 180) * dist };
        const cam = camera(t.x / 2, t.z / 2);
        expect(shotHits(aimFromCursor(cam, { x: 0, z: 0 }, t, y, true), deg, dist), `dist ${dist}, ${deg} deg, cursor at height ${y}`).toBe(true);
      }
    }
  });

  it('a cursor beside a player still aims at the rifle plane', () => {
    const cam = camera(0, 0);
    const ndc = new THREE.Vector3(5, 1.38, 0).project(cam);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), cam);
    expect(pickBody(rc.ray.origin, rc.ray.direction, [{ x: 0, z: 0, r: 0.4, top: 1.8 }])).toBeNull();
  });

  it('with two bodies under the cursor, the one in front (nearer the camera) is picked', () => {
    const cam = camera(0, 0);
    // The camera sits toward +x +z, so (1, 1) stands in front of (0, 0).
    const ndc = new THREE.Vector3(0, 0.6, 0).project(cam); // low on the back body, where the front one covers it
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), cam);
    const p = pickBody(rc.ray.origin, rc.ray.direction, [{ x: 0, z: 0, r: 0.4, top: 1.8 }, { x: 0.7, z: 0.7, r: 0.4, top: 1.8 }]);
    expect(p).not.toBeNull();
    expect(Math.hypot(p!.x - 0.7, p!.z - 0.7)).toBeLessThan(0.4);
  });
});
