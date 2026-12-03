// The sniper rifle behind the front page's wordmark (yusef 2026-12-03: "a sniper rifle behind the text when it lands,
// diagonal"). A flat silhouette in the logo's viewBox units (LOGO_VIEWBOX), drawn level pointing right, then tilted
// across the word. It lands with the word at the end of the logo intro (.sf-logo-wrap.landed in style.css).
import { LOGO_VIEWBOX } from './logo';

/** The rifle level, muzzle to the right: x 0..984 (butt to muzzle brake), y about -55..52 (scope top to grip). */
const PARTS = [
  // Stock, with a thumbhole cut-out and cheek rest
  'M0 -20L26 -24L246 -14L258 6L196 8L176 10L120 14L44 30L12 46L0 46Z',
  'M196 6L236 6L222 54L198 54Z', // pistol grip
  'M248 -17H424V8H248Z', // receiver
  'M318 8H352L348 42H322Z', // magazine
  'M424 -15L628 -10V6L424 9Z', // fore-end
  'M626 -7H952V2H626Z', // barrel
  'M950 -11H984V6H950Z', // muzzle brake
  // Scope: eyepiece, tube, objective bell, turret, rings
  'M252 -50L284 -46V-34L252 -30Z',
  'M282 -47H482V-33H282Z',
  'M480 -47L544 -55V-25L480 -33Z',
  'M372 -58H390V-47H372Z',
  'M306 -33H322V-17H306Z',
  'M440 -33H456V-17H440Z',
  // Bolt handle and folded bipod
  'M384 8L396 6L406 24L398 30Z',
  'M600 6L614 6L700 32L692 40Z',
].join('');

const [, , VW, VH] = LOGO_VIEWBOX.split(' ').map(Number);
/** Centre it on the word, about the word's width, rising to the right. */
const TILT = -12, SCALE = 0.95;

export function rifleSvg(): string {
  return `<svg class="sf-rifle" viewBox="${LOGO_VIEWBOX}" aria-hidden="true" overflow="visible">`
    + `<g transform="translate(${VW / 2} ${VH / 2}) rotate(${TILT}) scale(${SCALE}) translate(-492 0)">`
    + `<g class="rifle-slide"><path d="${PARTS}"/></g></g></svg>`;
}
