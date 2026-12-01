/** Player colors to pick from. Seats get 0..3 by default; a player can take any color nobody else has. */
export const PALETTE: { hex: number; name: string }[] = [
  { hex: 0xe8202a, name: 'Red' },
  { hex: 0x3dd6ff, name: 'Blue' },
  { hex: 0x7ee05a, name: 'Green' },
  { hex: 0xff6fd8, name: 'Pink' },
  { hex: 0xffd84a, name: 'Yellow' },
  { hex: 0xa98bff, name: 'Purple' },
  { hex: 0x2ee6b8, name: 'Teal' },
  { hex: 0xeef1f6, name: 'White' },
  { hex: 0xff8a3d, name: 'Orange' },
];

export const isColor = (c: unknown): c is number => Number.isInteger(c) && (c as number) >= 0 && (c as number) < PALETTE.length;

/** `wanted` if nobody has it, else the first free color. */
export function freeColor(taken: number[], wanted?: number | null): number {
  if (isColor(wanted) && !taken.includes(wanted)) return wanted;
  return PALETTE.findIndex((_, i) => !taken.includes(i));
}
