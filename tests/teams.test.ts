import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { MAP_ORDER, defaultArena } from '../src/sim/arena';
import { aimThrough, createGame, secToTicks, soleLeader, step, traceShot } from '../src/sim/sim';
import { allies, balanceTeams, sideTotal } from '../src/sim/teams';
import { cleanRules, emptyCommand, MAX_PLAYERS, type Command, type GameState, type MatchRules, seriesGames } from '../src/sim/types';

const T = (s: number) => secToTicks(s, config);
const cmd = (over: Partial<Command> = {}): Command => ({ ...emptyCommand(), aimActive: true, ...over });
const none = (n: number) => Array.from({ length: n }, () => emptyCommand());

function play(g: GameState) {
  for (let i = 0; i < T(config.countdownTime) + 1; i++) step(g, none(g.players.length));
  expect(g.phase).toBe('playing');
}

/** Put everyone on an empty floor in a row along x, 4 m apart. */
function lineUp(g: GameState) {
  g.arena = { ...g.arena, boxes: [], movers: undefined, moverBase: undefined, brush: undefined, holes: undefined };
  g.pickups = [];
  g.players.forEach((p, i) => Object.assign(p, { x: -10 + i * 4, z: 0, invulnTicks: 0 }));
}

/** Player `a` fires one aimed shot at player `b` (charged aim is not needed for a normal shot). */
function shoot(g: GameState, a: number, b: number) {
  const me = g.players[a], them = g.players[b];
  const c = none(g.players.length);
  c[a] = cmd({ aim: aimThrough(me.x, me.z, them.x, them.z), fire: true });
  step(g, c);
  for (let i = 0; i < T(1.2); i++) step(g, none(g.players.length)); // the bolt cycles
}

const teamRules = (team: number[], mode: 'blitz' | 'hp' = 'blitz'): MatchRules => ({ mode, hp: 1, minutes: 1, map: 'range', teams: Math.max(...team) + 1, team });

describe('six players', () => {
  it('a room holds six', () => expect(MAX_PLAYERS).toBe(6));

  for (const m of MAP_ORDER) {
    it(`${m.id}: six free-for-all starts, all on open ground and spread out`, () => {
      const g = createGame({ seed: 3, players: 6, rules: { mode: 'hp', hp: 3, minutes: 1, map: m.id } });
      const spawns = g.arena.spawns;
      expect(spawns.length).toBe(6);
      for (const p of g.players) expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
      // Nobody starts inside cover, and nobody starts on top of someone else.
      const solid = g.arena.boxes.slice(0, g.arena.moverBase ?? g.arena.boxes.length);
      for (const s of spawns) for (const b of solid) expect(Math.abs(s.x - b.x) < b.w / 2 && Math.abs(s.z - b.z) < b.d / 2).toBe(false);
      for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) expect(Math.hypot(spawns[i].x - spawns[j].x, spawns[i].z - spawns[j].z)).toBeGreaterThan(4);
    });

    it(`${m.id}: team starts keep each team together, away from the other team`, () => {
      for (const team of [[0, 1, 0, 1, 0, 1], [0, 1, 2, 0, 1, 2], [0, 1, 0, 1]]) {
        const a = defaultArena(team.length, m.id, team);
        const mates: number[] = [], foes: number[] = [];
        for (let i = 0; i < team.length; i++) for (let j = i + 1; j < team.length; j++) {
          const d = Math.hypot(a.spawns[i].x - a.spawns[j].x, a.spawns[i].z - a.spawns[j].z);
          expect(d).toBeGreaterThan(1.4); // not on top of each other
          (team[i] === team[j] ? mates : foes).push(d);
        }
        // Teammates start closer to each other than to any enemy.
        expect(Math.max(...mates)).toBeLessThan(Math.min(...foes));
        expect(Math.max(...mates)).toBeLessThan(7); // a loose group around the team's start
      }
    });
  }

  it('a six-player Blitz plays, kills count, and the series can run long enough for everyone', () => {
    const g = createGame({ seed: 9, players: 6, rules: { mode: 'blitz', hp: 1, minutes: 1, map: 'range' } });
    expect(seriesGames(3, 6)).toBe(13); // (3 - 1) * 6 + 1
    play(g);
    lineUp(g);
    shoot(g, 0, 1);
    expect(g.score[0]).toBe(1);
    expect(g.players[1].hp).toBe(0);
  });
});

describe('teams', () => {
  it('rules keep teams for Blitz and HP only', () => {
    expect(cleanRules({ mode: 'blitz', teams: 2, team: [0, 1, 1, 0] }).team).toEqual([0, 1, 1, 0]);
    expect(cleanRules({ mode: 'hp', teams: 3, team: [0, 1, 2, 7] }).team).toEqual([0, 1, 2, 0]);
    expect(cleanRules({ mode: 'pool', teams: 2, team: [0, 1] }).teams).toBeUndefined();
    expect(cleanRules({ mode: 'blitz', teams: 1 }).teams).toBe(3); // Teams on: pick from Red, Blue, Green
    expect(cleanRules({ mode: 'blitz', teams: 0 }).teams).toBeUndefined();
  });

  it('balances seats into the smallest team, keeping picks', () => {
    expect(balanceTeams([null, null, null, null], 2)).toEqual([0, 1, 0, 1]);
    expect(balanceTeams([1, 1, null, null, null, null], 3)).toEqual([1, 1, 0, 2, 0, 2]);
    expect(balanceTeams([2, null, null, null], 3, 2)).toEqual([2, 0, 1, 0]); // new seats go Red or Blue; a Green pick stays
  });

  it('shots pass through teammates and hit the enemy behind them', () => {
    const g = createGame({ seed: 1, players: 4, rules: teamRules([0, 0, 1, 1]) });
    play(g);
    lineUp(g); // 0 at -10, 1 (ally) at -6, 2 (enemy) at -2
    expect(allies(g, 0, 1)).toBe(true);
    const t = traceShot(g, 0, -9, 0, 1, 0, 0);
    expect(t.hit).toBe(2);
    shoot(g, 0, 1); // straight at the teammate
    expect(g.players[1].hp).toBe(1);
    expect(g.players[2].hp).toBe(0); // the enemy behind takes it
    expect(g.score[0]).toBe(1);
  });

  it('teammates can\'t hurt each other with tripwires, grenades or Rail Gun trails', () => {
    const g = createGame({ seed: 1, players: 4, rules: teamRules([0, 1, 0, 1]) });
    play(g);
    lineUp(g);
    g.wires.push({ id: 99, owner: 0, ax: -6, az: -3, bx: -6, bz: 3, len: 6, grown: 6, caught: 0, life: 0 }); // a wire across x = -6
    g.players[1].x = 20; g.players[2].x = -6; // the teammate stands in it, the enemy is away
    step(g, none(4));
    expect(g.players[2].hp).toBe(1);
    g.grenades.push({ id: 98, owner: 0, ox: -10, oz: 0, tx: -6, tz: 0, ticks: 1, total: 10 });
    step(g, none(4));
    expect(g.players[2].hp).toBe(1);
    g.rails.push({ id: 97, owner: 0, ax: -8, az: 0, bx: -4, bz: 0, life: 10, total: 10, caught: 0 });
    step(g, none(4));
    expect(g.players[2].hp).toBe(1);
  });

  it('Blitz: the team with the most kills between them leads, and a game win counts for every teammate', () => {
    const g = createGame({ seed: 2, players: 4, rules: teamRules([0, 1, 0, 1]) });
    play(g);
    g.score = [1, 2, 2, 0]; // Red 3, Blue 2
    expect(sideTotal(g, 0, g.score)).toBe(3);
    expect(soleLeader(g)).toBe(2); // Red, given as its top scorer
    g.score = [1, 2, 1, 0];
    expect(soleLeader(g)).toBeNull(); // 2 - 2
    g.score = [3, 0, 0, 0];
    g.blitz!.clock = 1;
    step(g, none(4));
    expect(g.phase).toBe('matchEnd');
    expect(g.series!.wins).toEqual([1, 0, 1, 0]);
  });

  it('HP: the round goes on while both teams have someone standing, and the winners all score', () => {
    const g = createGame({ seed: 4, players: 4, rules: teamRules([0, 0, 1, 1], 'hp') });
    play(g);
    lineUp(g); // Red at -10, -6; Blue at -2, 2
    shoot(g, 1, 2);
    expect(g.phase).toBe('playing'); // Blue still has one up
    shoot(g, 1, 3);
    expect(g.phase).toBe('roundEnd');
    expect(g.score).toEqual([1, 1, 0, 0]);
  });
});

describe('team overtime', () => {
  it('the kill that puts a team ahead in overtime wins the game', () => {
    const g = createGame({ seed: 2, players: 4, rules: teamRules([0, 0, 1, 1]) });
    play(g);
    lineUp(g);
    g.blitz!.clock = 1;
    step(g, none(4));
    expect(g.blitz!.overtime).toBe(true);
    shoot(g, 1, 2);
    expect(g.phase).toBe('matchEnd');
    expect(g.series!.wins).toEqual([1, 1, 0, 0]);
  });
});
