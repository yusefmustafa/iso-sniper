/**
 * Player colors to pick from. Seats get 0..3 by default; a player can take any color nobody else has.
 * `hex` is what the HUD, lasers, rings and sparks use. Dark picks also have `body`: the dark shade the character
 * wears, while `hex` stays a lighter take on it so names and lasers still read on dark maps.
 * Only ever append: saved picks and the network send the index.
 */
export const PALETTE: { hex: number; name: string; body?: number }[] = [
  { hex: 0xe8202a, name: 'Red' },
  { hex: 0x3dd6ff, name: 'Blue' },
  { hex: 0x7ee05a, name: 'Green' },
  { hex: 0xff6fd8, name: 'Pink' },
  { hex: 0xffd84a, name: 'Yellow' },
  { hex: 0xa98bff, name: 'Purple' },
  { hex: 0x2ee6b8, name: 'Teal' },
  { hex: 0xeef1f6, name: 'White' },
  { hex: 0xff8a3d, name: 'Orange' },
  // Dark picks (yusef 2026-12-03: "add some dark colors").
  { hex: 0x5b7cf0, name: 'Navy', body: 0x1c2c66 },
  { hex: 0x47a865, name: 'Forest', body: 0x1e4d2b },
  { hex: 0xc23a52, name: 'Maroon', body: 0x5c1420 },
  { hex: 0xa45ad6, name: 'Plum', body: 0x3f1d5a },
  { hex: 0xb5824e, name: 'Brown', body: 0x4d2f1a },
  { hex: 0xa3ad4a, name: 'Olive', body: 0x41461c },
  { hex: 0x9ba3b0, name: 'Black', body: 0x1c1e22 },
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
