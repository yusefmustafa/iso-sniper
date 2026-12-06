import { describe, expect, it } from 'vitest';
import { MAPS } from '../src/sim/arena';
import { moverCause } from '../src/sim/sim';
import { ENV_DEATH, envDeathLine } from '../src/killFeed';

describe('kill feed: deaths by the map', () => {
  it('every lethal mover on every map has its own line', () => {
    for (const map of Object.values(MAPS)) {
      for (const m of map.movers ?? []) {
        if (!m.bump || m.harmless) continue;
        expect(ENV_DEATH[moverCause(m)], `${map.id} ${m.kind}`).toBeTruthy();
      }
    }
  });
  it('only vehicles run you over, and nothing says Zeus', () => {
    for (const [cause, line] of Object.entries(ENV_DEATH)) {
      if (!['car', 'farmer'].includes(cause)) expect(line, cause).not.toMatch(/run over/);
      expect(line).not.toMatch(/zeus/i);
    }
  });
  it('the hazards that are not movers have lines too', () => {
    for (const c of ['laser', 'mutant', 'pounce', 'acid', 'zombie', 'surge', 'tornado']) expect(ENV_DEATH[c], c).toBeTruthy();
    expect(envDeathLine(undefined)).toBe('died');
  });
});
