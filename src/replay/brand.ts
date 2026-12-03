import { LOGO_PATHS, LOGO_VIEWBOX } from '../render/logo';

/** The snipefight wordmark (with its red reticle) as an image for canvases (the highlight reel, share cards). Width/height ratio: LOGO_RATIO. */
const [, , VW, VH] = LOGO_VIEWBOX.split(' ').map(Number);
export const LOGO_RATIO = VW / VH;

const cache = new Map<string, Promise<HTMLImageElement | null>>();

export function logoImage(color = '#ffffff'): Promise<HTMLImageElement | null> {
  let p = cache.get(color);
  if (p) return p;
  const all = LOGO_PATHS();
  const paths = all.slice(0, -1).map((d) => `<path d="${d}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO_VIEWBOX}" width="${VW}" height="${VH}"><g fill="${color}">${paths}</g>`
    + `<path fill="#e8202a" d="${all[all.length - 1]}"/></svg>`;
  p = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
  cache.set(color, p);
  return p;
}

/** CSS color for a 0xRRGGBB number. */
export const cssHex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** Where people can play: the site's front page (the dev build links to itself). */
export const siteUrl = () => (typeof location !== 'undefined' && /^https?:/.test(location.origin) ? `${location.origin}${location.pathname.replace(/[^/]*$/, '')}` : 'https://snipefight.com/');
/** What the reel and cards print: always the real domain. */
export const SITE_LABEL = 'snipefight.com';
