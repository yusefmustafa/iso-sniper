/**
 * Practice-only camera test knobs (2026-11-30): yusef felt some shots miss that look like they
 * should hit. The sim is flat: a shot is a line at rifle height (1.38 m) and a player is a circle
 * (0.4 m). Seen from a tilted camera, a laser can cross someone's legs or head on screen while it
 * passes more than a meter in front of or behind them, and a cursor on someone's legs projects
 * to a spot in front of them. A steeper camera shrinks both. These sliders let you try angles in
 * the sandbox; online always uses the live camera (DEFAULT_CAM).
 * Since 2026-11-30 the live camera is 35 degrees. The mouse aims by pure projection (rifle height), no lock-on.
 */

/** The original camera: 40.3 degrees down (offset 20, 24, 20). 8-Ball still uses it, and framing's 0.78 foreshortening is measured at it. */
export const OLD_PITCH = (Math.atan2(24, Math.hypot(20, 20)) * 180) / Math.PI;
/** The live camera since 2026-11-30: 35 degrees down (yusef's pick from the Practice sliders), turned 45 degrees. */
export const LIVE_PITCH = 35;
/** Distance from the look-at point to the camera (ortho, so it only matters for clipping and fog). */
export const CAM_DIST = Math.hypot(20, 24, 20);

export type MouseAim = 'plane' | 'body';

export interface CamTune {
  pitch: number; // degrees down from the horizon
  yaw: number; // degrees the camera is turned from the live 45 (0 = live)
  hitboxes: boolean; // draw each player's real hit circle at rifle height
  mouseAim: MouseAim; // plane: the cursor projects to rifle height (live, no assist); body: snaps to the body under the cursor (test only)
}

export const DEFAULT_CAM: CamTune = { pitch: LIVE_PITCH, yaw: 0, hitboxes: false, mouseAim: 'plane' };

/** What the renderer and mouse use this frame. main sets it: the sandbox's values in practice, DEFAULT_CAM otherwise. */
export const camTune: CamTune = { ...DEFAULT_CAM };
export function setCamTune(t: CamTune) { Object.assign(camTune, t); }

/** Pitch in radians. */
export function pitchRad(t: CamTune = camTune): number {
  return (t.pitch * Math.PI) / 180;
}
