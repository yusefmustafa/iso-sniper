import { airport } from './airport';
import { barn } from './barn';
import { coffee } from './coffee';
import { concert } from './concert';
import { forest } from './forest';
import { highrise } from './highrise';
import { highway } from './highway';
import { ring } from './ring';
import { skyjack } from './skyjack';
import { slums } from './slums';
import { train } from './train';
import type { ThemeFn } from './theme';

/** Each themed map's look, by map id (sim/maps.ts). The Yard and the pool tables keep the plain look. */
export const THEMES: Record<string, ThemeFn> = { barn, forest, highway, highrise, concert, ring, airport, coffee, slums, train, skyjack };
