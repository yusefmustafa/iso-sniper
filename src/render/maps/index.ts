import { barn } from './barn';
import type { ThemeFn } from './theme';

/** Each themed map's look, by map id (sim/maps.ts). The Yard and the pool tables keep the plain look. */
export const THEMES: Record<string, ThemeFn> = { barn };
