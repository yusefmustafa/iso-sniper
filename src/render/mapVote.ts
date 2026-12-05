/**
 * The Blitz map vote's reveal (yusef 2026-12-05): a highlight hops between the voted maps, slowing,
 * then lands on the pick. The HUD draws it and the audio ticks along with it from the same timing.
 */

/** Seconds from the reveal's start to each hop of the highlight; the last one is where it lands. */
export function rouletteHops(): number[] {
  const out: number[] = [];
  let t = 0;
  let dt = 0.05;
  while (t < 1.45) { out.push(t); t += dt; dt *= 1.14; }
  out.push(t); // the landing
  return out;
}

export const HOPS = rouletteHops();
/** When the pick lands, in seconds into the reveal. A single candidate skips the spin. */
export const landTime = (candidates: number) => (candidates > 1 ? HOPS[HOPS.length - 1] : 0.25);

/**
 * Which candidate (an index into `candidates`) is lit `t` seconds into the reveal: it walks the list,
 * timed so the last hop is the pick.
 */
export function litAt(t: number, candidates: number[], pick: number): number {
  const k = candidates.indexOf(pick);
  if (candidates.length < 2 || k < 0) return Math.max(0, k);
  let hop = 0;
  while (hop + 1 < HOPS.length && HOPS[hop + 1] <= t) hop++;
  const back = HOPS.length - 1 - hop; // hops still to go
  const n = candidates.length;
  return (((k - back) % n) + n) % n;
}
