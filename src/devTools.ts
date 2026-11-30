/**
 * Internal dev tools (sandbox options, camera test, F2 feel toggles, the \` tuning panel,
 * test power-ups like the FPS Railgun). On in `npm run dev` and in the dev build that the
 * deploy publishes at snipefight.com/dev/ (VITE_DEV_TOOLS=1). Off in the production build,
 * where Vite replaces this with `false` and the dev-only code is dropped from the bundle.
 */
export const DEV_TOOLS: boolean = import.meta.env.DEV || import.meta.env.VITE_DEV_TOOLS === '1';
