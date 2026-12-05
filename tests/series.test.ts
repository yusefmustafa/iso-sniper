import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createGame, secToTicks, SERIES_NEXT_TIME, step } from '../src/sim/sim';
import { ROTATION_MAPS, seriesMaps } from '../src/sim/arena';
import { cleanRules, DEFAULT_RULES, emptyCommand, MAP_IDS, MAX_PLAYERS, SERIES_MAX_GAMES, SERIES_WINS, SKIP_GAME, type Command, type GameState } from '../src/sim/types';
import { cloneState, hashState } from '../src/net/snapshot';
import { decodeCommand, encodeCommand } from '../src/net/codec';

const idle = (g: GameState) => g.players.map(() => emptyCommand());
const press = (g: GameState, over: Partial<Command>, who = 0) => g.players.map((_, i) => (i === who ? { ...emptyCommand(), ...over } : emptyCommand()));

/** Play the current game out: player `winner` leads when the clock runs out. */
function finishGame(g: GameState, winner: number, kills = 3) {
  while (g.phase === 'countdown') step(g, idle(g));
  g.score = g.players.map((_, i) => (i === winner ? kills : 0));
  g.stats.kills[winner] = kills;
  g.stats.shots[winner] = kills + 1; g.stats.hits[winner] = kills;
  g.blitz!.clock = 1;
  step(g, idle(g));
  expect(g.phase).toBe('matchEnd');
  while (g.slowmoTicks > 0) step(g, idle(g));
}

describe('Blitz series', () => {
  it('defaults: 1:15 games, starting on the Firing Range', () => {
    expect(DEFAULT_RULES).toMatchObject({ mode: 'blitz', minutes: 1.25, map: 'range' });
    expect(cleanRules({ minutes: 2.5 }).minutes).toBe(2.5);
    expect(cleanRules({ minutes: 2.3 }).minutes).toBe(2.25);
    expect(cleanRules({ minutes: 1.25 }).minutes).toBe(1.25);
    const g = createGame({ seed: 7, rules: DEFAULT_RULES });
    expect(g.blitz!.clock).toBe(secToTicks(75));
    expect(g.arena.map).toBe('range');
  });

  it('maps: the Firing Range, then different online maps from the seed, enough for the longest Blitz', () => {
    expect(SERIES_WINS).toBe(3);
    expect(SERIES_MAX_GAMES).toBe(2 * MAX_PLAYERS + 1);
    // With fewer maps than the longest series (yusef cut the list to 9 on 2026-12-04), it goes round
    // the shuffled list again: every map once before any repeats.
    const fresh = Math.min(SERIES_MAX_GAMES, ROTATION_MAPS.length + 1);
    for (const seed of [1, 2, 3, 99, 12345]) {
      const maps = seriesMaps('range', seed, SERIES_MAX_GAMES);
      expect(maps).toHaveLength(SERIES_MAX_GAMES);
      expect(maps[0]).toBe('range');
      expect(new Set(maps.slice(0, fresh)).size).toBe(fresh);
      for (let i = fresh; i < maps.length; i++) expect(maps[i]).toBe(maps[i - ROTATION_MAPS.length]);
      for (const m of maps.slice(1)) expect(ROTATION_MAPS).toContain(m);
      expect(seriesMaps('range', seed, SERIES_MAX_GAMES)).toEqual(maps); // every peer draws the same
    }
    expect(ROTATION_MAPS).not.toContain('yard');
    expect(ROTATION_MAPS).not.toContain('range');
    expect(seriesMaps('range', 1, 5)).not.toEqual(seriesMaps('range', 2, 5));
  });

  it('a game win counts; Next map starts the next game there; no rematch until the end', () => {
    const g = createGame({ seed: 5, rules: DEFAULT_RULES });
    const maps = [...g.series!.maps];
    finishGame(g, 1);
    expect(g.series!.wins).toEqual([0, 1]);
    expect(g.series!.done).toBe(false);
    expect(g.series!.totals.kills).toEqual([0, 3]);
    // Waiting does nothing; Next (or Enter's start) moves on.
    for (let i = 0; i < 60; i++) step(g, idle(g));
    expect(g.phase).toBe('matchEnd');
    step(g, press(g, { start: true }, 1));
    expect(g.series!.game).toBe(1);
    expect(g.arena.map).toBe(maps[1]);
    expect(g.phase).toBe('countdown');
    expect(g.score).toEqual([0, 0]);
    expect(g.stats.kills).toEqual([0, 0]);
    expect(g.series!.wins).toEqual([0, 1]);
  });

  it('nobody presses anything: the next map starts by itself after the countdown', () => {
    const g = createGame({ seed: 5, rules: DEFAULT_RULES });
    const maps = [...g.series!.maps];
    finishGame(g, 0);
    for (let i = 0; i < secToTicks(SERIES_NEXT_TIME) - 2; i++) step(g, idle(g)); // finishGame already ran its first tick
    expect(g.phase).toBe('matchEnd');
    step(g, idle(g));
    expect(g.phase).toBe('countdown');
    expect(g.arena.map).toBe(maps[1]);
    // After the last game (someone's third win) it waits for Play again.
    finishGame(g, 0); step(g, press(g, { next: 1 }));
    finishGame(g, 0);
    expect(g.series!.done).toBe(true);
    for (let i = 0; i < secToTicks(SERIES_NEXT_TIME) * 2; i++) step(g, idle(g));
    expect(g.phase).toBe('matchEnd');
  });

  it('choosing another map plays it next; a later copy of it trades places', () => {
    const g = createGame({ seed: 5, rules: DEFAULT_RULES });
    const maps = [...g.series!.maps];
    finishGame(g, 0);
    const later = maps[3];
    step(g, press(g, { next: 2 + MAP_IDS.indexOf(later) }));
    expect(g.arena.map).toBe(later);
    expect(g.series!.maps).toEqual([maps[0], later, maps[2], maps[1], ...maps.slice(4)]);
    // The Arena (practice) can be picked too, it just isn't drawn at random.
    finishGame(g, 0);
    step(g, press(g, { next: 2 + MAP_IDS.indexOf('range') }));
    expect(g.arena.map).toBe('range');
  });

  it('first to 3 game wins takes the Blitz; totals add up; Play again starts a new one', () => {
    const g = createGame({ seed: 11, players: 3, rules: DEFAULT_RULES });
    const winners = [0, 2, 2, 1, 2];
    winners.forEach((w, k) => {
      finishGame(g, w, k + 1);
      if (k < 4) { expect(g.series!.done).toBe(false); step(g, press(g, { next: 1 })); }
    });
    const sr = g.series!;
    expect(sr.done).toBe(true);
    expect(sr.wins).toEqual([1, 1, 3]);
    expect(sr.winners).toEqual(winners);
    expect(sr.totals.kills).toEqual([1, 4, 2 + 3 + 5]);
    expect(sr.scores).toHaveLength(5);
    // A four-player Blitz can run to its ninth game.
    const long = createGame({ seed: 3, players: 4, rules: DEFAULT_RULES });
    [0, 1, 2, 3, 0, 1, 2, 3].forEach((w) => { finishGame(long, w); expect(long.series!.done).toBe(false); step(long, press(long, { next: 1 })); });
    expect(long.arena.map).toBe(long.series!.maps[8]);
    finishGame(long, 3);
    expect(long.series!.done).toBe(true);
    // Next does nothing now; Play again does.
    step(g, press(g, { next: 1 }));
    expect(g.phase).toBe('matchEnd');
    step(g, press(g, { start: true }));
    expect(g.phase).toBe('countdown');
    expect(g.series!.game).toBe(0);
    expect(g.series!.wins).toEqual([0, 0, 0]);
    expect(g.arena.map).toBe('range');
  });

  it('the host picks the maps; the Blitz loops through them in order (yusef 2026-12-05)', () => {
    const picks = ['venice', 'lab', 'range'];
    const rules = cleanRules({ ...DEFAULT_RULES, map: 'west', maps: [...picks, 'lab', 'nope', 7] });
    expect(rules.maps).toEqual(picks); // only real maps, each once
    expect(rules.map).toBe('venice'); // the first pick is the first map
    expect(cleanRules({ mode: 'hp', maps: picks }).maps).toBeUndefined(); // Blitz only
    const g = createGame({ seed: 5, players: 2, rules });
    expect(g.series!.maps).toEqual(['venice', 'lab', 'range', 'venice', 'lab']); // a duel to 3: up to 5 games
    expect(g.arena.map).toBe('venice');
    finishGame(g, 0); step(g, press(g, { next: 1 }));
    expect(g.arena.map).toBe('lab');
    // Play again keeps the picks.
    finishGame(g, 0); step(g, press(g, { next: 1 })); finishGame(g, 0);
    expect(g.series!.done).toBe(true);
    step(g, press(g, { start: true }));
    expect(g.series!.maps).toEqual(['venice', 'lab', 'range', 'venice', 'lab']);
    // One pick: that map every game.
    const one = createGame({ seed: 5, players: 4, rules: cleanRules({ maps: ['garden'] }) });
    expect(new Set(one.series!.maps)).toEqual(new Set(['garden']));
    // No picks: the Firing Range, then different random maps.
    const def = createGame({ seed: 5, players: 2, rules: DEFAULT_RULES }).series!.maps;
    expect(def[0]).toBe('range');
    expect(new Set(def).size).toBe(def.length);
  });

  it('the host sets first to 1-5 wins and power-ups on or off (yusef 2026-12-05)', () => {
    expect(cleanRules({ wins: 1 }).wins).toBe(1);
    expect(cleanRules({ wins: 3 }).wins).toBeUndefined(); // the default stays off the wire
    expect(cleanRules({ wins: 9 }).wins).toBeUndefined();
    expect(cleanRules({ mode: 'hp', wins: 2 }).wins).toBeUndefined();
    expect(cleanRules({ powerups: false }).powerups).toBe(false);
    expect(cleanRules({ powerups: true }).powerups).toBeUndefined();
    // First to 1: one game takes it.
    const one = createGame({ seed: 4, players: 2, rules: cleanRules({ wins: 1 }) });
    finishGame(one, 1);
    expect(one.series!.done).toBe(true);
    // First to 5 with 2 players: up to 9 games, so 9 maps.
    const five = createGame({ seed: 4, players: 2, rules: cleanRules({ wins: 5 }) });
    expect(five.series!.maps).toHaveLength(9);
    [0, 0, 0, 0].forEach((w) => { finishGame(five, w); expect(five.series!.done).toBe(false); step(five, press(five, { next: 1 })); });
    finishGame(five, 0);
    expect(five.series!.done).toBe(true);
    // Power-ups off: none spawn over a whole game.
    const off = createGame({ seed: 4, players: 2, rules: cleanRules({ powerups: false }) });
    for (let t = 0; t < 75 * config.tickRate; t++) step(off, idle(off));
    expect(off.pickups).toHaveLength(0);
    const on = createGame({ seed: 4, players: 2, rules: DEFAULT_RULES });
    for (let t = 0; t < 75 * config.tickRate && !on.pickups.length; t++) step(on, idle(on));
    expect(on.pickups.length).toBeGreaterThan(0);
  });

  it('rolls back cleanly: clones and hashes carry the series', () => {
    const g = createGame({ seed: 5, rules: DEFAULT_RULES });
    finishGame(g, 0);
    const snap = cloneState(g);
    const h = hashState(g);
    step(g, press(g, { next: 1 }));
    expect(hashState(g)).not.toBe(h);
    expect(snap.series!.game).toBe(0);
    expect(snap.arena.map).toBe('range');
    expect(hashState(snap)).toBe(h);
  });

  it('the Next map pick survives the wire', () => {
    for (const next of [0, 1, 2, 2 + MAP_IDS.length - 1]) {
      const c = decodeCommand(encodeCommand({ ...emptyCommand(), start: true, wait: true, next }));
      expect(c.next).toBe(next);
      expect(c.start && c.wait).toBe(true);
    }
  });

  it('dev builds: Auto-win game ends the game now with the presser winning; release builds ignore it', () => {
    const g = createGame({ seed: 5, rules: DEFAULT_RULES });
    while (g.phase === 'countdown') step(g, idle(g));
    g.score = [0, 2];
    step(g, press(g, { next: SKIP_GAME }));
    expect(g.phase).toBe('playing'); // config.devSkip is off
    step(g, press(g, { next: SKIP_GAME }), { ...config, devSkip: 1 });
    expect(g.phase).toBe('matchEnd');
    expect(g.series!.wins).toEqual([1, 0]); // the presser wins, whatever the score
  });

  it('HP mode and Pool Brawl have no series', () => {
    expect(createGame({ rules: { mode: 'hp', hp: 3, minutes: 1 } }).series).toBeUndefined();
    expect(createGame({ rules: { mode: 'pool', hp: 3, minutes: 1 } }).series).toBeUndefined();
    void config;
  });
});
