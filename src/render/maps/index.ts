import { airport } from './airport';
import { barn } from './barn';
import { concert } from './concert';
import { diner } from './diner';
import { forest } from './forest';
import { highrise } from './highrise';
import { highway } from './highway';
import { pool } from './pool';
import { range } from './range';
import { ring } from './ring';
import { temple } from './temple';
import { slums } from './slums';
import { west } from './west';
import { lab } from './lab';
import { mansion } from './mansion';
import { train } from './train';
import { garden } from './garden';
import { heist } from './heist';
import { venice } from './venice';
import type { ThemeFn } from './theme';

/** Each themed map's look, by map id (sim/maps.ts). The Practice Range ('yard') wears the Firing Range's; the pool tables keep the plain look. */
export const THEMES: Record<string, ThemeFn> = { yard: range, range, barn, forest, highway, highrise, concert, ring, airport, diner, slums, train, temple, west, lab, pool, mansion, garden, heist, venice };
