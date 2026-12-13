/**
 * Player names: 2 to 16 characters of letters (any language), digits, spaces
 * and - _ . ' . Emoji and other symbols are rejected. Names are compared
 * case-insensitively, so "Yusef" and "yusef" can't both be in one lobby.
 */
export const NAME_MIN = 2;
export const NAME_MAX = 16;
const ALLOWED = /^[\p{L}\p{M}\p{N} _.'-]+$/u;

/** Trim and collapse runs of spaces. */
export const cleanName = (raw: string) => raw.replace(/\s+/g, ' ').trim();

/** Why a name is not allowed, or null if it is fine. */
export function nameError(raw: string): string | null {
  const name = cleanName(raw);
  if (name.length < NAME_MIN) return `Use at least ${NAME_MIN} characters.`;
  if ([...name].length > NAME_MAX) return `Use at most ${NAME_MAX} characters.`;
  if (!ALLOWED.test(name)) return 'Letters, numbers, spaces and - _ . \' only (no emoji).';
  if (isRudeName(name)) return 'Pick a different name.';
  return null;
}

/*
 * Word filter for names (store rules: apps that show players' text to others must filter it).
 * Names are folded first: lower case, accents off, common look-alike digits/symbols to letters,
 * everything but letters dropped; a stretched letter still matches ("Fuuu.ck").
 * ROOTS match anywhere in the folded name (slurs and words with no innocent use inside another word).
 * WORDS match only a whole word of the name, so "Scunthorpe", "Cassie" or "Dickens" stay fine.
 */
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', '@': 'a', '$': 's', '!': 'i' };
const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[0-9@$!]/g, (c) => LEET[c] ?? c);
/** Each letter may be stretched ("fuuuck"), so "f+u+c+k+". */
const stretchy = (w: string) => w.split('').map((c) => `${c}+`).join('');
const letters = (s: string) => s.replace(/[^a-z]/g, '');
const ROOTS = [
  'nigger', 'nigga', 'niga', 'nigg', 'faggot', 'fagot', 'fagg', 'retard', 'tranny', 'trany', 'kike', 'chink', 'spic', 'wetback',
  'beaner', 'gook', 'raghead', 'towelhead', 'coon', 'dyke', 'paki', 'killyourself', 'hitler', 'nazi', 'siegheil', 'kkk',
  'fuck', 'fuk', 'fuc', 'fck', 'motherf', 'cunt', 'kunt', 'shit', 'bitch', 'biatch', 'whore', 'slut', 'pussy', 'cock', 'penis', 'vagina',
  'dildo', 'blowjob', 'handjob', 'jizz', 'cumshot', 'cumslut', 'rape', 'rapist', 'pedo', 'molest', 'porn', 'hentai', 'anal', 'boob', 'tits', 'titty', 'twat',
  'wank', 'bastard', 'asshole', 'arsehole', 'nutsack', 'ballsack', 'scrotum', 'clit', 'orgasm', 'horny', 'sex',
];
const WORDS = ['ass', 'cum', 'fag', 'fags', 'dick', 'dik', 'tit', 'nig', 'hoe', 'hoes', 'piss', 'arse', 'stfu', 'gtfo', 'kys', 'milf', 'dilf', 'thot'];
const ALLOWED_INSIDE = [
  'cucumber', 'cumber', 'cumul', 'circum', 'document', 'scumb', 'sexton', 'essex', 'sussex', 'cocktail', 'cockpit', 'cockatoo', 'cockroach',
  'peacock', 'hancock', 'hitchcock', 'shitake', 'shiitake', 'scunthorpe', 'spice', 'spicy', 'spick', 'raccoon', 'tycoon', 'cocoon', 'grape',
  'drape', 'trapeze', 'therapist', 'scrape', 'canal', 'analy', 'banal', 'pakistan', 'nigeria', 'fuchsia', 'kunta', 'spicer',
];

const ROOT_RES = ROOTS.map((r) => new RegExp(stretchy(r)));
const WORD_RES = WORDS.map((w) => new RegExp(`^${stretchy(w)}$`));

/** True when a name reads as a slur, sexual term or swear word. */
export function isRudeName(raw: string): boolean {
  const folded = fold(raw);
  let whole = letters(folded);
  // Innocent words that contain a ROOT ("Scunthorpe", "cocktail", "Nigeria") are cut out first.
  for (const ok of ALLOWED_INSIDE) whole = whole.split(ok).join('_');
  if (ROOT_RES.some((re) => re.test(whole))) return true;
  // Short words only as a whole word, or the whole name spaced out ("a s s").
  // "BigAss": a capital letter starts a new word too.
  const words = fold(raw.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')).split(/[^a-z]+/).filter(Boolean);
  return [...words, whole].some((w) => WORD_RES.some((re) => re.test(w)));
}

export const sameName = (a: string, b: string) => cleanName(a).toLocaleLowerCase() === cleanName(b).toLocaleLowerCase();

/** For anything that goes into innerHTML. Names come from the other player, so never trust them. */
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
