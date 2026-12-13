/**
 * Room codes. A match's code is the part of its link after the #, and people can also
 * type it in. The alphabet leaves out look-alikes (i, l, o, 0, 1).
 */
export const ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const CODE_LENGTH = 8;

export const newRoomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join('');

/** A typed join code, in any case and with spaces or dashes; null if it can't be one of ours. */
export const parseCode = (typed: string): string | null => {
  // A whole pasted invite link works too: the code is after the '#'.
  const c = typed.slice(typed.lastIndexOf('#') + 1).toLowerCase().replace(/[\s-]/g, '');
  return c.length === CODE_LENGTH && [...c].every((ch) => ROOM_ALPHABET.includes(ch)) ? c : null;
};

/** For people to read: "abcdefgh" shows as "ABCD EFGH". */
export const formatCode = (code: string) => code.toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');
