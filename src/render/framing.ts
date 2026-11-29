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
/** Closest the camera gets: view height in meters on a 16:9 screen (the old default, 'close'). */
export const MIN_VIEW = 13;
/** F2 "Camera zoom": closest view height on a 16:9 screen. */
export const CAMERA_ZOOM = { close: 13, normal: 16, far: 19 } as const;
export type CameraZoom = keyof typeof CAMERA_ZOOM;

export type CameraView = 'equal' | 'wide';

/**
 * `sw`/`sh`: how far apart the players are across and up the screen (meters, foreshortened).
 * `maxView`: furthest zoom out on a 16:9 screen. `minView`: closest.
 */
export function viewHeight(sw: number, sh: number, aspect: number, maxView: number, view: CameraView = 'equal', minView = MIN_VIEW): number {
  const a = Math.max(0.1, aspect);
  // Scale the 16:9 limits so width x height keeps the same area on this screen.
  const k = view === 'equal' ? Math.sqrt(REF_ASPECT / a) : 1;
  const fit = Math.max(sh + 7, (sw + 9) / a); // tall enough and wide enough to frame everyone
  return Math.max(minView * k, Math.min(maxView * k, fit));
}

/** Width and height (meters, as the screen sees them) that the points spread over. */
export function screenSpread(pts: { x: number; z: number }[]): { sw: number; sh: number } {
  let sw = 0, sh = 0;
  for (const a of pts) for (const b of pts) {
    const dx = a.x - b.x, dz = a.z - b.z;
    sw = Math.max(sw, Math.abs((dx - dz) * Math.SQRT1_2)); // screen right on the ground is (1, -1)/sqrt2
    sh = Math.max(sh, Math.abs((dx + dz) * Math.SQRT1_2) * 0.78); // screen up, foreshortened at this camera pitch
  }
  return { sw, sh };
}

/** Whether these points fit in the frame without going past the furthest zoom out. */
export function fitsInView(pts: { x: number; z: number }[], aspect: number, maxView: number, view: CameraView = 'equal'): boolean {
  const { sw, sh } = screenSpread(pts);
  const a = Math.max(0.1, aspect);
  const k = view === 'equal' ? Math.sqrt(REF_ASPECT / a) : 1;
  return Math.max(sh + 7, (sw + 9) / a) <= maxView * k;
}
