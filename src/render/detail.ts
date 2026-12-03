/**
 * Mesh detail for the procedural bodies. In a match the bodies are built lighter (fewer segments
 * around and along each curved plate): at game zoom a body is about 100 px tall, so the extra
 * segments only cost triangles. Close-ups (the lobby stage, the dev pose tools) build at full detail.
 * The shadow-only copy of a body is built lighter still (see rigidSkin.ts).
 */
let detail = 1;

/** A segment count at the current detail; counts at or under `min` are left alone (they shape the part). */
export const seg = (n: number, min = 4) => {
  if (shadowDetail()) min = Math.min(min, 3);
  return detail >= 1 || n <= min ? n : Math.max(min, Math.round(n * detail));
};
/** True while building below about 3/4 detail. */
export const lowDetail = () => detail < 0.75;
/** True while building a shadow-only copy: plates are single surfaces (a shadow has no thickness to show). */
export const shadowDetail = () => detail <= SHADOW_DETAIL;
export const SHADOW_DETAIL = 0.25;

/** Run a build at a detail level (1 = full). */
export function withDetail<T>(d: number, build: () => T): T {
  const was = detail;
  detail = d;
  try { return build(); } finally { detail = was; }
}
