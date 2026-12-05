import { describe, expect, it } from 'vitest';
import { config as base, type Config } from '../src/config';
import { aimThrough, createGame, step } from '../src/sim/sim';
import { emptyCommand, type Command, type GameState } from '../src/sim/types';

// Aim nerf (yusef 2026-12-05): Aim walks slower, an aimed shot waits for the laser to settle,
// and (F2) a hip shot can keep a sprint going.
const T = base.tickRate;

function setup(cfg: Config) {
  const g = createGame({ seed: 3, players: 2, rules: { mode: 'hp', hp: 3, minutes: 9, map: 'range' } }, cfg);
  g.arena = { ...g.arena, width: 400, depth: 400, boxes: [], movers: undefined, holes: undefined };
  g.phase = 'playing'; g.phaseTicks = 1e9; g.pickups = []; g.pickupClock = -1e9;
  const [a, b] = g.players;
  a.x = 0; a.z = 0; b.x = 10; b.z = 40; // far off the line the shooter runs along
  return g;
}
const at = (g: GameState): Command => ({ ...emptyCommand(), aimActive: true, aim: aimThrough(g.players[0].x, g.players[0].z, 40, 0) });
/** Run ticks, returning the tick (counted from 0) the first shot went off, and whether it was aimed. */
function shotTick(g: GameState, cfg: Config, n: number, cmd: (i: number) => Partial<Command>) {
  for (let i = 0; i < n; i++) {
    step(g, [{ ...at(g), ...cmd(i) }, emptyCommand()], cfg);
    const s = g.events.find((e) => e.type === 'shot') as { aimed: boolean } | undefined;
    if (s) return { tick: i, aimed: s.aimed };
  }
  return null;
}

describe('Aim settle and speed', () => {
  it('defaults: Aim walks at 2.6 m/s (55% of walking) and settles for 0.2 s', () => {
    expect(base.adsSpeed).toBeCloseTo(2.6);
    expect(base.adsSpeed / base.walkSpeed).toBeCloseTo(0.55, 2);
  });

  it('a click with Aim waits until the laser has settled, then goes out aimed', () => {
    const cfg = { ...base, aimInTime: 0.2 };
    const g = setup(cfg);
    const r = shotTick(g, cfg, T, () => ({ ads: true, fire: true }));
    expect(r?.aimed).toBe(true);
    expect(r!.tick).toBeGreaterThanOrEqual(Math.round(0.2 * T) - 1);
    expect(r!.tick).toBeLessThanOrEqual(Math.round(0.2 * T) + 1);
  });

  it('with the settle off, Aim and click together fire at once (the old quick-scope)', () => {
    const cfg = { ...base, aimInTime: 0 };
    const r = shotTick(setup(cfg), cfg, T, () => ({ ads: true, fire: true }));
    expect(r).toEqual({ tick: 0, aimed: true });
  });

  it('the settle is paid once per Aim: holding Aim through the reload, the next shot is not held back', () => {
    const cfg = { ...base, aimInTime: 0.2 };
    const g = setup(cfg);
    const first = shotTick(g, cfg, T, (i) => ({ ads: true, fire: i < 30 }))!;
    expect(first.aimed).toBe(true);
    // Keep Aim up; click again the moment the bolt is back.
    const bolt = Math.round(cfg.boltTime * T);
    const second = shotTick(g, cfg, 2 * T, (i) => ({ ads: true, fire: i >= bolt - 1 && i % 2 === 0 }))!;
    expect(second.aimed).toBe(true);
    expect(second.tick).toBeLessThanOrEqual(bolt + 2);
  });

  it('hip fire is never held back by the settle', () => {
    const cfg = { ...base, aimInTime: 0.3 };
    expect(shotTick(setup(cfg), cfg, T, () => ({ fire: true }))).toEqual({ tick: 0, aimed: false });
  });
});

describe('Hipfire keeps sprint (F2)', () => {
  function sprintShot(on: number) {
    const cfg = { ...base, sprintHipfire: on };
    const g = setup(cfg);
    const run = { moveX: 1, sprint: true };
    for (let i = 0; i < 40; i++) step(g, [{ ...at(g), ...run }, emptyCommand()], cfg);
    const r = shotTick(g, cfg, 5, () => ({ ...run, fire: true }));
    for (let i = 0; i < 6; i++) step(g, [{ ...at(g), ...run }, emptyCommand()], cfg);
    return { r, stance: g.players[0].stance, speed: Math.hypot(g.players[0].vx, g.players[0].vz) };
  }
  it('off (default): the shot breaks the sprint for a moment', () => {
    const s = sprintShot(0);
    expect(s.r).toEqual({ tick: 0, aimed: false });
    expect(s.stance).toBe('normal');
    expect(s.speed).toBeLessThan(base.walkSpeed + 0.01);
  });
  it('on: the shot goes out and the sprint carries on at full speed', () => {
    const s = sprintShot(1);
    expect(s.r).toEqual({ tick: 0, aimed: false });
    expect(s.stance).toBe('sprint');
    expect(s.speed).toBeCloseTo(base.sprintSpeed, 1);
  });
});
