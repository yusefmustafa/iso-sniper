/**
 * Where the crosshair sits for a stick or touch aim, which has a direction but no distance.
 *
 * It goes out to the range of the player you are pointing most nearly at, so sweeping the
 * stick slides it along that range and straight over them: no angle magnet, nothing to stop on.
 * With nobody in front of you it floats `fallback` meters ahead. It never stops on cover; it
 * only stops early at the arena's outer wall (`outer`), which the shot can't pass either.
 */
export interface StickPick {
  dist: number; // meters from the shooter along the aim
  target: number; // index into `others` of the player whose range it uses, or -1
  onTarget: boolean; // the spread covers part of that player: a hip shot could hit them
}

const FRONT = (80 * Math.PI) / 180; // players further than this off the aim don't set the range

export function stickCrosshair(
  px: number, pz: number, aim: number,
  others: ({ x: number; z: number } | null)[],
  outer: number, halfSpread: number, bodyRadius: number, fallback = 7, minDist = 1.5,
): StickPick {
  let target = -1, bestOff = Infinity, dist = fallback;
  others.forEach((o, j) => {
    if (!o) return;
    const dx = o.x - px, dz = o.z - pz;
    const d = Math.hypot(dx, dz);
    if (d < minDist) return;
    const off = Math.abs(wrap(Math.atan2(dz, dx) - aim));
    if (off > FRONT || off >= bestOff) return;
    bestOff = off; target = j; dist = d;
  });
  let onTarget = false;
  if (target >= 0) onTarget = bestOff <= halfSpread + Math.atan2(bodyRadius, dist);
  return { dist: Math.max(minDist, Math.min(dist, outer)), target, onTarget };
}

function wrap(a: number) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
