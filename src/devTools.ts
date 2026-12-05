/**
 * Internal dev tools (sandbox options, camera test, F2 feel toggles, the \` tuning panel,
 * test power-ups like the FPS Railgun). On in `npm run dev` and in the dev build that the
 * deploy publishes at snipefight.com/dev/ (VITE_DEV_TOOLS=1). Off in the production build,
 * where Vite replaces this with `false` and the dev-only code is dropped from the bundle.
 */
export const DEV_TOOLS: boolean = import.meta.env.DEV || import.meta.env.VITE_DEV_TOOLS === '1';

/**
 * Parked content: maps, modes, power-ups and features that are built but not on prod (Heist, Highway,
 * HP / Pool Brawl / 8-Ball, the FPS Railgun pad, career Stats, character unlocks). Off in every build,
 * the dev site included, so dev plays like prod (yusef 2026-12-05: "dev gates out the current features
 * that prod is missing"). The testing tools above (F2 rows, tuning panel, sandbox, camera test, Auto-win)
 * stay on DEV_TOOLS. To bring parked content back: build with VITE_PARKED=1, or ungate one item for good.
 */
export const PARKED: boolean = import.meta.env.VITE_PARKED === '1';

/**
 * Career stats (the Stats page, the career line on the results card and share card). Dev only for
 * now: without sign-in they would only be per-browser, so production waits for real accounts.
 */
export const CAREER_STATS: boolean = PARKED;

/** Parked game modes (see PARKED): HP (yusef 2026-12-05, Blitz only on prod) and the two pool modes, 8-Ball and Pool Brawl. */
export const DEV_ONLY_MODES: readonly string[] = ['hp', 'pool', 'eight'];

/** Whether this build lets you pick or start a game mode. */
export const modeAllowed = (mode: string): boolean => PARKED || !DEV_ONLY_MODES.includes(mode);

/**
 * Character unlocks (src/unlocks.ts): skins open up as your total kills grow. Dev only for now, like career
 * stats: progress is per-browser until profiles exist. Production keeps every skin open.
 */
export const UNLOCKS: boolean = PARKED;
