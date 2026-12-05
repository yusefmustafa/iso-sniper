/**
 * Internal dev tools (sandbox options, camera test, F2 feel toggles, the \` tuning panel,
 * test power-ups like the FPS Railgun). On in `npm run dev` and in the dev build that the
 * deploy publishes at snipefight.com/dev/ (VITE_DEV_TOOLS=1). Off in the production build,
 * where Vite replaces this with `false` and the dev-only code is dropped from the bundle.
 */
export const DEV_TOOLS: boolean = import.meta.env.DEV || import.meta.env.VITE_DEV_TOOLS === '1';

/**
 * Career stats (the Stats page, the career line on the results card and share card). Dev only for
 * now: without sign-in they would only be per-browser, so production waits for real accounts.
 */
export const CAREER_STATS: boolean = DEV_TOOLS;

/** Game modes only the dev build offers: HP (yusef 2026-12-05, Blitz only on prod) and the two pool modes, 8-Ball and Pool Brawl. */
export const DEV_ONLY_MODES: readonly string[] = ['hp', 'pool', 'eight'];

/** Whether this build lets you pick or start a game mode. */
export const modeAllowed = (mode: string): boolean => DEV_TOOLS || !DEV_ONLY_MODES.includes(mode);

/**
 * Character unlocks (src/unlocks.ts): skins open up as your total kills grow. Dev only for now, like career
 * stats: progress is per-browser until profiles exist. Production keeps every skin open.
 */
export const UNLOCKS: boolean = DEV_TOOLS;
