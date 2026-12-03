/**
 * Player colors to pick from. Seats get 0..3 by default; a player can take any color nobody else has.
 * `hex` is what the HUD, lasers, rings and sparks use. A pick may also have `body`: a darker shade the character
 * wears, with `hex` a lighter take on it so names and lasers still read on dark maps (none use it right now).
 * Saved picks and the network send the index: keep the order.
 */
export const PALETTE: { hex: number; name: string; body?: number }[] = [
  { hex: 0xe8202a, name: 'Red' },
  // Toned down from neon (yusef 2026-12-03: bright ones were hard to look at); same hues, a little deeper.
  { hex: 0x2fb4e0, name: 'Blue' },
  { hex: 0x5cb848, name: 'Green' },
  { hex: 0xe05cbc, name: 'Pink' },
  { hex: 0xe8c040, name: 'Yellow' },
  { hex: 0x9278e8, name: 'Purple' },
  { hex: 0x26c49c, name: 'Teal' },
  { hex: 0xd8dce4, name: 'White' },
  { hex: 0xe8782f, name: 'Orange' },
];

/** The color a character's body wears for a palette color (its dark shade for dark picks; anything else as is). */
export const bodyHex = (hex: number) => PALETTE.find((c) => c.hex === hex)?.body ?? hex;
/** A palette color's swatch: what the body looks like. */
export const swatchHex = (i: number) => { const c = PALETTE[i] ?? PALETTE[0]; return c.body ?? c.hex; };

export const isColor = (c: unknown): c is number => Number.isInteger(c) && (c as number) >= 0 && (c as number) < PALETTE.length;

/** `wanted` if nobody has it, else the first free color. */
export function freeColor(taken: number[], wanted?: number | null): number {
  if (isColor(wanted) && !taken.includes(wanted)) return wanted;
  return PALETTE.findIndex((_, i) => !taken.includes(i));
}
