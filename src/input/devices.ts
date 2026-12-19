import type { Command } from '../sim/types';

/**
 * Every physical device implements InputDevice and turns its raw state into a
 * Command once per tick. The sim never sees a device. Online play later adds a
 * NetworkDevice that returns commands received from the other player.
 */
export interface InputDevice {
  readonly id: string; // 'kbm' or 'pad:<index>'
  readonly label: string;
  /** Build this tick's command. `playerPos` lets mouse aim be relative to the character. */
  poll(playerPos: { x: number; z: number }): Command;
  /** True on the tick any button was pressed (used to join the match). */
  anyPressed(): boolean;
  /** True on the tick the confirm/start button was pressed (restart, add dummy). */
  startPressed(): boolean;
  /** Called once per tick after polling, so edge detection works. */
  endTick(): void;
  /** Sticks and touch: how far out the crosshair sits, 0 (near) to 1 (far), from how far the aim stick is pushed. */
  readonly aimPush?: number;
}

/** Maps a screen position to the point on the aim plane, provided by the renderer. */
export type ScreenToWorld = (clientX: number, clientY: number, from?: { x: number; z: number }) => { x: number; z: number } | null;

/**
 * The camera is isometric: screen "up" points along world (-X, -Z) at 45 degrees.
 * Rotate stick/WASD input so pushing up moves the character up the screen.
 */
export let CAMERA_YAW = Math.PI / 4;
/** Pool mode turns the camera square to the table (yaw 0: screen up is world -Z). The renderer sets it. */
export function setCameraYaw(yaw: number) { CAMERA_YAW = yaw; }
export function screenToWorldDir(sx: number, sy: number): { x: number; z: number } {
  // sx: right, sy: up on screen.
  const c = Math.cos(CAMERA_YAW), s = Math.sin(CAMERA_YAW);
  return { x: sx * c - sy * s, z: -sx * s - sy * c };
}

/**
 * The camera is tilted (and orthographic), so a flat yaw turn puts screen diagonals up to ~15 deg off: pushing a
 * stick up-right on screen walked you along a line 15 deg flatter than your thumb (yusef 2026-12-19, iPhone:
 * "I run into walls sometimes"). The game sets this to the real projection: the world angle that moves the player
 * along screen direction (sx right, sy up), or null (FPS scope, no camera yet) to fall back to screenToWorldDir.
 */
export const moveScreen: { fn: ((pos: { x: number; z: number }, sx: number, sy: number) => number | null) | null } = { fn: null };
/** A stick's screen push (sx right, sy up, length = how far) as a world move vector of the same length, going
 *  where the thumb points on screen. */
export function stickMoveDir(pos: { x: number; z: number }, sx: number, sy: number): { x: number; z: number } {
  const m = Math.hypot(sx, sy);
  if (m < 1e-6) return { x: 0, z: 0 };
  const a = moveScreen.fn?.(pos, sx / m, sy / m);
  if (a == null) return screenToWorldDir(sx, sy);
  return { x: Math.cos(a) * m, z: Math.sin(a) * m };
}
