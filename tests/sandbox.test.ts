import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { addPlayer, createSandbox, removePlayer, resetSandbox } from '../src/sim/sandbox';
import { DUMMY_HP_DEFAULT, killPlayer, SANDBOX_RESPAWN_TIME, secToTicks, step } from '../src/sim/sim';
import { emptyCommand, type Command, type GameState } from '../src/sim/types';

const cmd = (over: Partial<Command> = {}): Command => ({ ...emptyCommand(), aimActive: true, ...over });
const aimAt = (g: GameState, from: number, to: number) =>
  Math.atan2(g.players[to].z - g.players[from].z, g.players[to].x - g.players[from].x);

/** Player 0 focuses on `target` and fires once the laser is up. */
function shoot(g: GameState, target: number) {
  const events = [];
  for (let i = 0; i < 4; i++) { step(g, g.players.map((_, k) => (k === 0 ? cmd({ ads: true, aim: aimAt(g, 0, target) }) : emptyCommand()))); events.push(...g.events); }
  step(g, g.players.map((_, k) => (k === 0 ? cmd({ ads: true, fire: true, aim: aimAt(g, 0, target) }) : emptyCommand())));
  events.push(...g.events);
  return events;
}
const idle = (g: GameState, ticks: number) => { for (let i = 0; i < ticks; i++) step(g, g.players.map(() => emptyCommand())); };

describe('practice sandbox', () => {
  it('starts playing at once with you and one dummy', () => {
    const g = createSandbox(1);
    expect(g.phase).toBe('playing');
    expect(g.players.map((p) => p.dummy)).toEqual([false, true]);
  });

  it('adds up to three targets and renumbers slots on removal', () => {
    const g = createSandbox(1);
    expect(addPlayer(g, { x: 5, z: 5 }, false)).toBe(2);
    expect(addPlayer(g, { x: 8, z: -5 }, true)).toBe(3);
    expect(addPlayer(g, { x: 0, z: 0 }, true)).toBe(null); // full
    expect(removePlayer(g, 0)).toBe(false); // you stay
    removePlayer(g, 1);
    expect(g.players.map((p) => p.id)).toEqual([0, 1, 2]);
    expect(g.players[1].dummy).toBe(false);
    expect(g.arena.spawns.length).toBe(3);
    expect(g.stats.shots.length).toBe(3);
    expect(g.sandbox!.respawnTicks.length).toBe(3);
  });

  it('a target placed inside cover is pushed out of it', () => {
    const g = createSandbox(1);
    const id = addPlayer(g, { x: 8, z: 8 }, true)!; // inside the 2 x 4 m ammo stack at (8, 8)
    const p = g.players[id];
    expect(Math.abs(p.x - 8) > 1 || Math.abs(p.z - 8) > 2).toBe(true);
  });

  it('a knocked-out target comes back where it was placed, with no round end', () => {
    const g = createSandbox(2);
    g.arena.boxes = [];
    const home = { ...g.arena.spawns[1] };
    shoot(g, 1); // a dummy dies in one shot by default
    expect(g.players[1].hp).toBe(0);
    expect(g.phase).toBe('playing');
    idle(g, secToTicks(SANDBOX_RESPAWN_TIME) + config.chargedHitstopFrames + 1);
    expect(g.players[1].hp).toBe(DUMMY_HP_DEFAULT);
    expect(g.players[1].x).toBeCloseTo(home.x);
    expect(g.phase).toBe('playing');
  });

  it('dummies are one shot by default; the panel can give them more health; bots and you keep full health', () => {
    expect(DUMMY_HP_DEFAULT).toBe(1);
    const g = createSandbox(4);
    g.arena.boxes = [];
    expect(g.players[0].hp).toBe(config.maxHp);
    expect(g.players[1].hp).toBe(1);
    g.sandbox!.dummyHp = 3;
    const d = addPlayer(g, { x: -4, z: 6 }, true)!;
    const b = addPlayer(g, { x: -4, z: -6 }, false)!;
    expect(g.players[d].hp).toBe(3);
    expect(g.players[b].hp).toBe(config.maxHp);
    shoot(g, d);
    expect(g.players[d].hp).toBe(2); // survives the first shot
    killPlayer(g, d, config);
    idle(g, secToTicks(SANDBOX_RESPAWN_TIME) + config.chargedHitstopFrames + 1);
    expect(g.players[d].hp).toBe(3); // and respawns with it
  });

  it('with target damage off, hits land but take no HP and give no invulnerability', () => {
    const g = createSandbox(3);
    g.arena.boxes = [];
    g.sandbox!.targetsTakeDamage = false;
    const ev = shoot(g, 1);
    expect(ev.some((e) => e.type === 'hit' && e.player === 1)).toBe(true);
    expect(g.players[1].hp).toBe(DUMMY_HP_DEFAULT);
    expect(g.players[1].invulnTicks).toBe(0);
    expect(g.stats.hits[0]).toBe(1);
  });

  it('with your damage off you never lose HP', () => {
    const g = createSandbox(4);
    g.arena.boxes = [];
    g.sandbox!.youTakeDamage = false;
    for (let i = 0; i < 5; i++) step(g, [emptyCommand(), cmd({ ads: true, aim: aimAt(g, 1, 0) })]);
    step(g, [emptyCommand(), cmd({ ads: true, fire: true, aim: aimAt(g, 1, 0) })]);
    expect(g.events.some((e) => e.type === 'hit' && e.player === 0)).toBe(true);
    expect(g.players[0].hp).toBe(config.maxHp);
  });

  it('reset brings everyone back and clears stats', () => {
    const g = createSandbox(5);
    g.arena.boxes = [];
    shoot(g, 1);
    resetSandbox(g);
    expect(g.players[1].hp).toBe(DUMMY_HP_DEFAULT);
    expect(g.stats.shots[0]).toBe(0);
  });

  it('Kill me: you die on the spot (even with damage off), lose your streak, and respawn', () => {
    const g = createSandbox(3, config);
    g.sandbox!.youTakeDamage = false;
    g.players[0].streak = 4; g.players[0].shield = 1;
    killPlayer(g, 0, config);
    expect(g.players[0].hp).toBe(0);
    expect(g.players[0].streak).toBe(0);
    expect(g.sandbox!.youTakeDamage).toBe(false);
    for (let i = 0; i < secToTicks(SANDBOX_RESPAWN_TIME + 0.5, config); i++) step(g, [emptyCommand()]);
    expect(g.players[0].hp).toBeGreaterThan(0);
  });
});
