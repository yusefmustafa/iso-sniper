import { describe, expect, test } from 'vitest';
import { DEFAULT_SKIN, SKINS } from '../src/skins';
import { UNLOCKS } from '../src/devTools';
import { FREE_SKINS, isUnlocked, killsFor, markUnlocksSeen, nextUnlock, setProgressStore, UNLOCK_KILLS, unlockedBetween, unseenSkins, usableSkin } from '../src/unlocks';

function memStore(kills: number, seen: string[] | null = null) {
  const s = { k: kills, seen, kills: () => s.k, setSeen: (ids: string[]) => { s.seen = ids; } };
  return { ...s, get: () => s, store: { kills: () => s.k, seen: () => s.seen, setSeen: s.setSeen } };
}

describe.runIf(UNLOCKS)('character unlocks', () => {
  test('every skin has a kill count, only the armored snipers are free, and no two locked ones share one', () => {
    for (const s of SKINS) expect(UNLOCK_KILLS[s.id], s.id).toBeTypeOf('number');
    expect(killsFor(DEFAULT_SKIN)).toBe(0);
    for (const id of FREE_SKINS) expect(killsFor(id), id).toBe(0);
    const counts = SKINS.filter((s) => !FREE_SKINS.includes(s.id)).map((s) => killsFor(s.id));
    expect(new Set(counts).size).toBe(counts.length);
    expect(counts.filter((k) => k === 0)).toHaveLength(0);
  });

  test('a fresh player has only the armored snipers and sees no dots', () => {
    const m = memStore(0);
    setProgressStore(m.store);
    expect(SKINS.filter((s) => isUnlocked(s.id)).map((s) => s.id)).toEqual([...FREE_SKINS]);
    expect(usableSkin('ratking')).toBe(DEFAULT_SKIN);
    expect(unseenSkins()).toEqual([]);
    expect(nextUnlock()).toEqual({ skin: 'cowboy', kills: 3 });
  });

  test('crossing a threshold unlocks the skin, shows a dot until the Locker is seen', () => {
    const m = memStore(2);
    setProgressStore(m.store);
    unseenSkins(); // seeds the seen list
    m.get().k = 9;
    expect(unlockedBetween(2, 9)).toEqual(['cowboy', 'farmer']);
    expect(unseenSkins()).toEqual(['cowboy', 'farmer']);
    markUnlocksSeen();
    expect(unseenSkins()).toEqual([]);
    expect(usableSkin('farmer')).toBe('farmer');
  });
});
