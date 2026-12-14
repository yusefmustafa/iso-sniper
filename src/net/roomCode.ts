/**
 * Room codes. A match's code is the part of its link after the #, and people can also
 * type it in. New rooms get 8 digits (shown "1234 5678") so phones can type them on the
 * number pad (yusef 2026-12-13). 8, not 6: the code is the only thing keeping strangers out
 * and there is no server to hand out unique codes, so 100 million codes keep both a guessed
 * code and two live rooms drawing the same one negligible (6 digits = 1 in 1,000 per guess
 * with 1,000 rooms up).
 *
 * Older rooms used 8 letters from ROOM_ALPHABET (no look-alikes i, l, o, 0, 1); those links
 * and typed codes still work. The two kinds never clash: a letter code is the same string
 * whoever reads it.
 */
export const ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const CODE_LENGTH = 8;

/** 8 random digits, evenly spread (rejection sampling, so no digit is likelier than another). */
export const newRoomId = () => {
  let out = '';
  while (out.length < CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(CODE_LENGTH))) {
      if (b < 250 && out.length < CODE_LENGTH) out += String(b % 10);
    }
  }
  return out;
};

/** A typed join code (digits, or an older letter code in any case), with spaces or dashes; null if it can't be one of ours. */
export const parseCode = (typed: string): string | null => {
  // A whole pasted invite link works too: the code is after the '#'.
  const c = typed.slice(typed.lastIndexOf('#') + 1).toLowerCase().replace(/[\s\-.]/g, '');
  if (c.length !== CODE_LENGTH) return null;
  return /^[0-9]+$/.test(c) || [...c].every((ch) => ROOM_ALPHABET.includes(ch)) ? c : null;
};

/** For people to read: "12345678" shows as "1234 5678" (an older "abcdefgh" as "ABCD EFGH"). */
export const formatCode = (code: string) => code.toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');

/**
 * What the Join with code box keeps of what was typed or pasted: one code's worth, grouped "1234 5678"
 * (yusef 2026-12-14: the box mustn't take more than a code can have). A pasted invite link or message
 * becomes its code. Letters stay allowed (older letter codes typed on a keyboard), anything else is dropped.
 */
export const tidyCodeEntry = (raw: string): string => {
  const whole = raw.includes('#') ? parseCode(raw) : null;
  const c = (whole ?? raw.slice(raw.lastIndexOf('#') + 1)).toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, CODE_LENGTH);
  return c.length > 4 ? `${c.slice(0, 4)} ${c.slice(4)}` : c;
};
/** The longest the box ever holds: 8 code characters and the space between the groups. */
export const CODE_ENTRY_MAX = CODE_LENGTH + 1;
