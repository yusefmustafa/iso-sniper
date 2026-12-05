/**
 * Character unlocks: the four armored snipers (Kestrel, Condor, Swift, Argus) are free from the start, and each other skin opens up at a total kill count.
 * Newly unlocked skins are "unseen" until you open the Locker: the look button and the new skin's card get a dot.
 *
 * Progress lives behind ProgressStore. Today that is this browser (career kills + a seen list in localStorage);
 * a profile backend can swap in its own store with setProgressStore() and nothing else changes.
 * Off (every skin open, no dots) unless UNLOCKS (devTools.ts) is on.
 */
import { loadCareer } from './career';
import { UNLOCKS } from './devTools';
import { DEFAULT_SKIN, SKINS } from './skins';

/** The armored snipers: free from the start. */
export const FREE_SKINS: readonly string[] = ['raptor', 'bulwark', 'vesper', 'argus'];

/** Total kills each skin needs, in unlock order. */
export const UNLOCK_KILLS: Readonly<Record<string, number>> = {
  raptor: 0, bulwark: 0, vesper: 0, argus: 0, cowboy: 3, farmer: 8, santa: 15, wizard: 25, fishbowl: 40, dino: 60, alien: 85, ratking: 115,
};

export interface ProgressStore {
  kills(): number;
  /** Skins the player has seen unlocked; null if never set (a fresh player). */
  seen(): string[] | null;
  setSeen(ids: string[]): void;
}

const SEEN_KEY = 'snipefight:unlocks:seen';
export const localProgress: ProgressStore = {
  kills: () => loadCareer().kills,
  seen() {
    try { const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? 'null'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : null; } catch { return null; }
  },
  setSeen(ids) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(ids)); } catch { /* blocked: dots come back next visit */ } },
};

let store: ProgressStore = localProgress;
export const setProgressStore = (s: ProgressStore) => { store = s; };

/** Your total kills so far (what unlocks count). */
export const totalKills = () => store.kills();
export const killsFor = (skin: string) => UNLOCK_KILLS[skin] ?? 0;
export const isUnlocked = (skin: string, kills = store.kills()) => !UNLOCKS || kills >= killsFor(skin);
/** Skins that opened up going from `before` to `after` total kills, in unlock order. */
export const unlockedBetween = (before: number, after: number) =>
  UNLOCKS ? SKINS.map((s) => s.id).filter((id) => killsFor(id) > before && killsFor(id) <= after).sort((a, b) => killsFor(a) - killsFor(b)) : [];
/** The next skin to unlock and its kill count, or null when everything is open. */
export function nextUnlock(kills = store.kills()): { skin: string; kills: number } | null {
  if (!UNLOCKS) return null;
  const next = SKINS.map((s) => s.id).filter((id) => killsFor(id) > kills).sort((a, b) => killsFor(a) - killsFor(b))[0];
  return next ? { skin: next, kills: killsFor(next) } : null;
}

const openNow = (kills = store.kills()) => SKINS.map((s) => s.id).filter((id) => isUnlocked(id, kills));

/** Unlocked skins the player hasn't seen yet (never the default). A fresh player counts what they have as seen. */
export function unseenSkins(): string[] {
  if (!UNLOCKS) return [];
  const open = openNow();
  const seen = store.seen();
  if (!seen) { store.setSeen(open); return []; }
  return open.filter((id) => id !== DEFAULT_SKIN && !seen.includes(id));
}

/** The Locker was opened and closed: everything unlocked so far has been seen. */
export const markUnlocksSeen = () => { if (UNLOCKS) store.setSeen(openNow()); };

/** A saved or picked skin, or the default if it's still locked. */
export const usableSkin = (skin: string) => (isUnlocked(skin) ? skin : DEFAULT_SKIN);
