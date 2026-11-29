/**
 * How much of the arena the camera shows, as the height of the view in meters (the ortho
 * camera's top-to-bottom span). Pure, so tests can check that every screen gets the same view.
 *
 * 'equal' (default): every screen shape sees the same ground AREA as a 16:9 screen. A wider
 * screen (a phone in landscape is about 2.2:1) gets a little more width and a little less
 * height, instead of 20-25% more width on top of the same height. Nobody sees more of the
 * arena because of their screen.
 * 'wide' (the old way): the height is fixed and a wider screen just sees more to the sides.
 */
export const REF_ASPECT = 16 / 9;
/** Closest the camera gets: view height in meters on a 16:9 screen. */
export const MIN_VIEW = 13;

export type CameraView = 'equal' | 'wide';

/**
 * `sw`/`sh`: how far apart the players are across and up the screen (meters, foreshortened).
 * `maxView`: furthest zoom out on a 16:9 screen.
 */
export function viewHeight(sw: number, sh: number, aspect: number, maxView: number, view: CameraView = 'equal'): number {
  const a = Math.max(0.1, aspect);
  // Scale the 16:9 limits so width x height keeps the same area on this screen.
  const k = view === 'equal' ? Math.sqrt(REF_ASPECT / a) : 1;
  const fit = Math.max(sh + 7, (sw + 9) / a); // tall enough and wide enough to frame everyone
  return Math.max(MIN_VIEW * k, Math.min(maxView * k, fit));
}
