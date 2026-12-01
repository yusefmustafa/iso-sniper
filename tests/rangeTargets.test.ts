import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { targetX, TARGET_DOWN_TIME } from '../src/sim/rangeTargets';
import { createSandbox } from '../src/sim/sandbox';
import { secToTicks, shotOrigin, step } from '../src/sim/sim';
import { emptyCommand, type GameState } from '../src/sim/types';
import { MAPS } from '../src/sim/arena';
import { blocksShots } from '../src/sim/arena';

/** Stand player 0 right in front of target `i` and fire an aimed shot straight at where it will be. */
function shootTarget(g: GameState, i: number) {
  const t = g.sandbox!.targets![i];
  const me = g.players[0];
  g.players.splice(1); // no dummy in the way
  me.x = targetX(t, g.tick); me.z = t.z + 3;
  const events = [];
  for (let k = 0; k < 4; k++) { step(g, [{ ...emptyCommand(), aimActive: true, ads: true, aim: -Math.PI / 2 }]); events.push(...g.events); }
  // Aim from the muzzle at the target's spot on the firing tick.
  const x = targetX(t, g.tick);
  const o = shotOrigin(me.x, me.z, -Math.PI / 2);
  const aim = Math.atan2(t.z - o.z, x - o.x);
  step(g, [{ ...emptyCommand(), aimActive: true, ads: true, fire: true, aim }]);
  events.push(...g.events);
  return events;
}

describe('practice range targets', () => {
  it('the Practice Range has moving targets, other practice maps do not', () => {
    const g = createSandbox(1);
    expect(g.sandbox!.targets!.length).toBeGreaterThan(3);
    const t = g.sandbox!.targets![0];
    expect(targetX(t, 0)).not.toBeCloseTo(targetX(t, t.period / 2), 1);
    expect(createSandbox(1, config, true, 'barn').sandbox!.targets).toBeUndefined();
  });

  it('targets stand in the open, inside the map', () => {
    const g = createSandbox(1);
    const map = MAPS.yard;
    for (const t of g.sandbox!.targets!) {
      for (const x of [t.ax, t.bx]) {
        expect(Math.abs(x)).toBeLessThan(map.width / 2 - 0.5);
        expect(Math.abs(t.z)).toBeLessThan(map.depth / 2 - 0.5);
        for (const b of map.boxes) expect(Math.abs(x - b.x) < b.w / 2 + 0.5 && Math.abs(t.z - b.z) < b.d / 2 + 0.5).toBe(false);
      }
    }
    // Every box is plainly low or plainly tall.
    for (const b of map.boxes) expect(b.h <= 1.2 || b.h >= 1.5).toBe(true);
    expect(map.boxes.some((b) => !blocksShots(b))).toBe(true);
  });

  it('a shot knocks a target down, counts as a hit, and it springs back up', () => {
    const g = createSandbox(1);
    const events = shootTarget(g, 2);
    const shot = events.find((e) => e.type === 'shot');
    expect(events.some((e) => e.type === 'targetHit' && e.target === 2)).toBe(true);
    expect(shot && shot.type === 'shot' && shot.toZ).toBeGreaterThan(g.sandbox!.targets![2].z - 0.6); // the shot stopped on it
    expect(g.stats.hits[0]).toBe(1);
    const t = g.sandbox!.targets![2];
    expect(t.down).toBeGreaterThan(0);
    for (let k = 0; k < secToTicks(TARGET_DOWN_TIME, config) + 1; k++) step(g, [emptyCommand()]);
    expect(t.down).toBe(0);
  });
});
