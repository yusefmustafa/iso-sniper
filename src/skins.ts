/**
 * Skins (the Locker): what your character wears. Cosmetic only: never in the sim, so a skin can't
 * change a hitbox or a match. Your pick is kept in this browser and sent to the room with your color
 * (net/lobby.ts), so everyone sees it. The bodies are built in render/skins.ts ('raptor' is the default armor).
 */
import { DEV_TOOLS } from './devTools';

// Ape and Junkie (hobo) were removed 2026-12-05 (yusef); a saved pick of either falls back to the default (cleanSkin).
/** Every skin that has a body, in Locker order. Bodies all ship in every build, so anyone's pick renders. */
export const ALL_SKINS: { id: string; name: string; blurb: string }[] = [
  // Condor/Swift/Argus (bulwark/vesper/argus) were pulled from the Locker 2026-12-05 (no identity); bodies stay in F2.
  // The launch lineup first (LAUNCH_SKINS), then the held-back ones. Ids are internal and never shown.
  { id: 'raptor', name: 'Recon', blurb: 'Armored marksman. Beak visor, a winged shoulder.' },
  { id: 'bramble', name: 'Highlander', blurb: 'Cybernetic ghillie. One eye in the bushes.' },
  { id: 'hollow', name: 'Ghost', blurb: 'Wasteland gunfighter. Torn poncho, hard mask.' },
  { id: 'trench', name: 'Trench', blurb: 'Wasteland trooper. Tin hat, gas mask, long coat.' },
  { id: 'santa', name: 'Santa', blurb: "He's coming to town. With a sniper." },
  { id: 'fishbowl', name: 'Fishbot', blurb: 'A steel robot with a goldfish at the controls.' },
  { id: 'static', name: 'Cyber', blurb: 'Hooded street sniper. Holo eye, cyber arm, short cape.' },
  { id: 'cowboy', name: 'Cowboy', blurb: 'Duster, spurs and a hat with a brim you could land a plane on.' },
  { id: 'wizard', name: 'Wizard', blurb: 'No wand. Just a sniper.' },
  { id: 'farmer', name: 'Farmer', blurb: 'Overalls, straw hat, zero patience for pests.' },
  { id: 'dino', name: 'Dino', blurb: 'Sixty-six million years late to the fight.' },
  { id: 'alien', name: 'Alien', blurb: 'Came in peace. Brought a sniper anyway.' },
  { id: 'ratking', name: 'Rat King', blurb: 'Long live the king. Of the sewers.' },
];
export const DEFAULT_SKIN = 'raptor';

/**
 * The launch lineup (yusef 2026-12-12): Recon, Highlander, Ghost, Trench, Santa and Fishbot, all free.
 * The rest (Cyber and the novelty characters) are held back for a later pack: they show in the Locker only
 * on the dev build (snipefight.com/dev/), nothing deleted. To release one, add its id here.
 */
export const LAUNCH_SKINS: readonly string[] = ['raptor', 'bramble', 'hollow', 'trench', 'santa', 'fishbowl'];

/** The skins this build lets you pick in the Locker. */
export const SKINS = DEV_TOOLS ? ALL_SKINS : ALL_SKINS.filter((s) => LAUNCH_SKINS.includes(s.id));

/** Guns: shown in the Locker, locked until rifle customization lands. */
export const GUNS: { id: string; name: string; locked: boolean }[] = [
  { id: 'rail', name: 'Rail Rifle', locked: false },
  { id: 'locked1', name: 'Locked', locked: true },
  { id: 'locked2', name: 'Locked', locked: true },
  { id: 'locked3', name: 'Locked', locked: true },
];

/** Any skin with a body. Used for other players: a dev tester's held-back pick still shows right on prod. */
export const isSkin = (v: unknown): v is string => typeof v === 'string' && ALL_SKINS.some((s) => s.id === v);
/** A skin this build lets you pick yourself. */
export const isPickable = (v: unknown): v is string => typeof v === 'string' && SKINS.some((s) => s.id === v);
/** A skin id from the network, or the default. */
export const cleanSkin = (v: unknown): string => (isSkin(v) ? v : DEFAULT_SKIN);
export const skinName = (id: string) => ALL_SKINS.find((s) => s.id === id)?.name ?? 'Recon';

const KEY = 'snipefight:skin';
export function loadSkin(): string {
  // A saved pick this build holds back (e.g. Cyber on prod) falls back to Recon.
  try { const v = localStorage.getItem(KEY); return isPickable(v) ? v : DEFAULT_SKIN; } catch { return DEFAULT_SKIN; }
}
export function saveSkin(id: string) {
  try { localStorage.setItem(KEY, id); } catch { /* not saved, still worn this session */ }
}
