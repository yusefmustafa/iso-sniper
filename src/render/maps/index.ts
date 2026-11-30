import { barn } from './barn';
import { forest } from './forest';
import { highway } from './highway';
import { highrise } from './highrise';
import type { ThemeFn } from './theme';

/** Each themed map's look, by map id (sim/maps.ts). The Yard and the pool tables keep the plain look. */
export const THEMES: Record<string, ThemeFn> = { barn, forest, highway, highrise };
