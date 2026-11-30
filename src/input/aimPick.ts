/**
 * Mouse aim in an isometric view.
 *
 * The sim is flat: a shot is a ray on the ground plane that hits a player if it
 * passes within their radius. The camera looks down at ~40 degrees, so one
 * screen pixel covers a whole slanted line of world points. Projecting the
 * cursor onto a single height (the rifle plane) is only right for things at
 * that height: put the cursor on someone's chest or legs and the projected
 * point lands in front of them, and the shot sails past.
 *
 * So the cursor first checks the players' bodies. A body is a vertical
 * cylinder (the hit radius, floor to head). If the camera ray under the cursor
 * passes through one, the aim point is the spot on that ray closest to the
 * body's axis, which is always inside the hit circle: what you point at is
 * what you hit.
 */

export interface Vec3 { x: number; y: number; z: number }
export interface AimBody { x: number; z: number; r: number; top: number }

/** Body heights for the cursor test, matching the character model. */
export const BODY_TOP = { stand: 1.8, kneel: 1.4, roll: 1.1 };

/**
 * The aim point for a camera ray (origin `o`, direction `d`) that passes
 * through one of `bodies`, or null when it touches none. With several, the one
 * nearest the camera wins (the one drawn on top).
 */
export function pickBody(o: Vec3, d: Vec3, bodies: AimBody[]): { x: number; z: number } | null {
  if (d.y >= -1e-6) return null; // the camera always looks down
  let best: { x: number; z: number } | null = null;
  let bestT = Infinity;
  for (const b of bodies) {
    // Where the ray is inside the infinite cylinder (horizontal distance <= r)...
    const px = o.x - b.x, pz = o.z - b.z;
    const a = d.x * d.x + d.z * d.z;
    if (a < 1e-12) continue;
    const bq = 2 * (px * d.x + pz * d.z);
    const c = px * px + pz * pz - b.r * b.r;
    const disc = bq * bq - 4 * a * c;
    if (disc < 0) continue;
    const s = Math.sqrt(disc);
    const t0 = (-bq - s) / (2 * a), t1 = (-bq + s) / (2 * a);
    // ...and between the head and the floor.
    const tTop = (b.top - o.y) / d.y, tFloor = -o.y / d.y;
    const lo = Math.max(t0, tTop), hi = Math.min(t1, tFloor);
    if (lo > hi || lo >= bestT) continue;
    // Closest approach to the axis, kept within the part of the ray that is in the body.
    const t = Math.min(hi, Math.max(lo, -bq / (2 * a)));
    bestT = lo;
    best = { x: o.x + d.x * t, z: o.z + d.z * t };
  }
  return best;
}
