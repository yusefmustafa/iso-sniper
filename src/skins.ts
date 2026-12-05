/**
 * Skins (the Locker): what your character wears. Cosmetic only: never in the sim, so a skin can't
 * change a hitbox or a match. Your pick is kept in this browser and sent to the room with your color
 * (net/lobby.ts), so everyone sees it. The bodies are built in render/skins.ts ('raptor' is the default armor).
 */
// Ape and Junkie (hobo) were removed 2026-12-05 (yusef); a saved pick of either falls back to the default (cleanSkin).
export const SKINS: { id: string; name: string; blurb: string }[] = [
  // Condor/Swift/Argus (bulwark/vesper/argus) were pulled from the Locker 2026-12-05 (no identity); bodies stay in F2.
  // The free lineup (yusef 2026-12-05). Ids are internal and never shown.
  { id: 'raptor', name: 'Recon', blurb: 'Armored marksman. Beak visor, a winged shoulder.' },
  { id: 'static', name: 'Cyber', blurb: 'Hooded street sniper. Holo eye, cyber arm, short cape.' },
  { id: 'bramble', name: 'Highlander', blurb: 'Cybernetic ghillie. One eye in the bushes.' },
  { id: 'hollow', name: 'Ghost', blurb: 'Wasteland gunfighter. Torn poncho, hard mask.' },
  { id: 'trench', name: 'Trench', blurb: 'Wasteland trooper. Tin hat, gas mask, long coat.' },
  { id: 'cowboy', name: 'Cowboy', blurb: 'Duster, spurs and a hat with a brim you could land a plane on.' },
  { id: 'santa', name: 'Santa', blurb: "He's coming to town. With a sniper." },
  { id: 'wizard', name: 'Wizard', blurb: 'No wand. Just a sniper.' },
  { id: 'fishbowl', name: 'Fishbot', blurb: 'A steel robot with a goldfish at the controls.' },
  { id: 'farmer', name: 'Farmer', blurb: 'Overalls, straw hat, zero patience for pests.' },
  { id: 'dino', name: 'Dino', blurb: 'Sixty-six million years late to the fight.' },
  { id: 'alien', name: 'Alien', blurb: 'Came in peace. Brought a sniper anyway.' },
  { id: 'ratking', name: 'Rat King', blurb: 'Long live the king. Of the sewers.' },
];
export const DEFAULT_SKIN = 'raptor';

/** Guns: shown in the Locker, locked until rifle customization lands. */
export const GUNS: { id: string; name: string; locked: boolean }[] = [
  { id: 'rail', name: 'Rail Rifle', locked: false },
  { id: 'locked1', name: 'Locked', locked: true },
  { id: 'locked2', name: 'Locked', locked: true },
  { id: 'locked3', name: 'Locked', locked: true },
];

export const isSkin = (v: unknown): v is string => typeof v === 'string' && SKINS.some((s) => s.id === v);
/** A skin id from the network or storage, or the default. */
export const cleanSkin = (v: unknown): string => (isSkin(v) ? v : DEFAULT_SKIN);
export const skinName = (id: string) => SKINS.find((s) => s.id === id)?.name ?? 'Recon';

const KEY = 'snipefight:skin';
export function loadSkin(): string {
  try { return cleanSkin(localStorage.getItem(KEY)); } catch { return DEFAULT_SKIN; }
}
export function saveSkin(id: string) {
  try { localStorage.setItem(KEY, id); } catch { /* not saved, still worn this session */ }
}
