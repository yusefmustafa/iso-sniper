import { describe, expect, it } from 'vitest';
import { isRudeName, nameError } from '../src/net/names';
import { BOT_NAMES } from '../src/net/lobby';
import { SKINS } from '../src/skins';

describe('name word filter', () => {
  it('blocks slurs, sexual terms and swears, stretched, spaced or with look-alike digits', () => {
    for (const n of ['Fuuuck', 'f u c k', 'N1gga', 'a s s', 'BigAss', 'Big Ass', 'sh1t', 'xXpussyXx', 'Cumshot', 'kkk', 'C0ck', 'Rapist', 'Dick', 'Hitler']) {
      expect(isRudeName(n), n).toBe(true);
    }
    expect(nameError('Fuck')).toBe('Pick a different name.');
  });

  it('keeps ordinary names and words that only contain a blocked word', () => {
    for (const n of ['Connor', 'Bob', 'Nigel', 'Scunthorpe', 'Cassie', 'Dickens', 'Cocktail', 'Raccoon', 'Peacock', 'Grape', 'Analyst', 'Spicy',
      'Assassin', 'Hancock', 'Fast As Hell', 'Cumming', 'Essex', 'Titan', 'Nigeria', 'Kirk', 'Shiitake', 'Therapist', 'Glass', 'Bass', 'Grasshopper', 'Classic', 'Hotshot', 'Cocoa']) {
      expect(isRudeName(n), n).toBe(false);
    }
  });

  it('never blocks a bot name or a skin name', () => {
    for (const n of BOT_NAMES) expect(nameError(n), n).toBe(null);
    for (const s of SKINS as readonly { name?: string; label?: string }[]) { const n = s.name ?? s.label; if (n) expect(isRudeName(n), n).toBe(false); }
  });
});
