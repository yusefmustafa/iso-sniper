import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createGame, FIRST_VOTE_TIME, REVEAL_TIME, secToTicks, step, VOTE_TIME } from '../src/sim/sim';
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

/** Between games: on to the vote (Next), everyone votes `maps[i]` (or nothing), then the reveal plays out. */
function voteNext(g: GameState, maps: (string | null)[] = []) {
  while (g.phase === 'matchEnd') step(g, idle(g));
  expect(g.phase).toBe('vote');
  step(g, g.players.map((_, i) => (maps[i] ? { ...emptyCommand(), next: 2 + MAP_IDS.indexOf(maps[i]!) } : emptyCommand())));
  while (g.phase === 'vote') step(g, idle(g));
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

  it('between games: straight from the win to one screen with the stats and the map vote, 25 s (yusef 2026-12-06)', () => {
    expect(SERIES_WINS).toBe(3);
    expect(SERIES_MAX_GAMES).toBe(2 * MAX_PLAYERS + 1);
    expect(VOTE_TIME).toBe(25);
    const g = createGame({ seed: 5, rules: DEFAULT_RULES });
    finishGame(g, 1); // runs out the final-kill slow motion
    expect(g.phase).toBe('vote');
    expect(g.series!.wins).toEqual([0, 1]);
    expect(g.series!.totals.kills).toEqual([0, 3]);
    expect(g.score).toEqual([0, 3]); // the game's stats stay for the screen
    expect(g.stats.kills).toEqual([0, 3]);
    expect(g.series!.votes).toEqual([-1, -1]);
    expect(g.phaseTicks).toBe(secToTicks(VOTE_TIME));
    // Nothing skips it but voting (Enter/Start do nothing).
    step(g, press(g, { start: true, next: 1 }, 1));
    expect(g.series!.pick).toBe(-1);
    // The first map's vote is shorter (nothing to read on it).
    const r = createGame({ seed: 5, rules: cleanRules({ ...DEFAULT_RULES, vote: true }) });
    expect(r.phaseTicks).toBe(secToTicks(FIRST_VOTE_TIME));
  });

  it('the vote: over once everyone has voted; most votes wins; then the reveal, then the game there (yusef 2026-12-05)', () => {
    const g = createGame({ seed: 5, players: 3, rules: DEFAULT_RULES });
    finishGame(g, 0);
    while (g.phase === 'matchEnd') step(g, idle(g));
    // Two of three voted: still open. A vote can change.
    step(g, g.players.map((_, i) => (i < 2 ? { ...emptyCommand(), next: 2 + MAP_IDS.indexOf('lab') } : emptyCommand())));
    step(g, press(g, { next: 2 + MAP_IDS.indexOf('venice') }, 1));
    expect(g.series!.votes).toEqual([MAP_IDS.indexOf('lab'), MAP_IDS.indexOf('venice'), -1]);
    expect(g.series!.pick).toBe(-1);
    // The last vote closes it: Venice 2, Lab 1.
    const ev = (step(g, press(g, { next: 2 + MAP_IDS.indexOf('venice') }, 2)), g.events);
    expect(g.series!.pick).toBe(MAP_IDS.indexOf('venice'));
    expect(ev.find((e) => e.type === 'mapPicked')).toMatchObject({ map: MAP_IDS.indexOf('venice'), spin: true });
    // The reveal runs, then Venice's countdown.
    for (let i = 0; i < secToTicks(REVEAL_TIME) - 1; i++) step(g, idle(g));
    expect(g.phase).toBe('vote');
    step(g, idle(g));
    expect(g.phase).toBe('countdown');
    expect(g.arena.map).toBe('venice');
    expect(g.series!.game).toBe(1);
    expect(g.series!.maps).toEqual(['range', 'venice']);
    expect(g.score).toEqual([0, 0, 0]);
    expect(g.series!.wins).toEqual([1, 0, 0]);
  });

  it('the vote: a tie is drawn among the leaders; no votes, any map; at most 10 s; bots sit it out', () => {
    // A 1-1 tie: one of the two, the same on every peer (from the seed).
    const pick = (seed: number) => {
      const g = createGame({ seed, rules: DEFAULT_RULES });
      finishGame(g, 0);
      voteNext(g, ['lab', 'garden']);
      return g.arena.map;
    };
    const seen = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(pick));
    expect([...seen].every((m) => m === 'lab' || m === 'garden')).toBe(true);
    expect(seen.size).toBe(2);
    expect(pick(3)).toBe(pick(3));
    // Nobody votes: it closes after VOTE_TIME, on some map.
    const g = createGame({ seed: 5, rules: DEFAULT_RULES });
    finishGame(g, 0);
    while (g.phase === 'matchEnd') step(g, idle(g));
    for (let i = 0; i < secToTicks(VOTE_TIME) - 1; i++) step(g, idle(g));
    expect(g.series!.pick).toBe(-1);
    step(g, idle(g));
    expect(g.series!.pick).toBeGreaterThanOrEqual(0);
    // A bot's seat doesn't vote: the human's vote alone closes it.
    const b = createGame({ seed: 5, rules: cleanRules({ ...DEFAULT_RULES, bots: [1] }) });
    finishGame(b, 0);
    while (b.phase === 'matchEnd') step(b, idle(b));
    step(b, press(b, { next: 2 + MAP_IDS.indexOf('west') }, 0));
    expect(b.series!.pick).toBe(MAP_IDS.indexOf('west'));
  });

  it("a room's Blitz opens on the first map vote, no real map behind it", () => {
    const g = createGame({ seed: 5, rules: cleanRules({ ...DEFAULT_RULES, vote: true }) });
    expect(g.phase).toBe('vote');
    expect(g.series!.game).toBe(-1);
    expect(g.series!.maps).toEqual([]);
    expect(g.arena.map).toBe('yard'); // a stand-in nobody sees (not the Firing Range)
    voteNext(g, ['temple', 'temple']);
    expect(g.series!.game).toBe(0);
    expect(g.arena.map).toBe('temple');
    expect(g.phase).toBe('countdown');
    expect(cleanRules({ mode: 'hp', vote: true }).vote).toBeUndefined();
  });

  it('first to 3 game wins takes the Blitz; totals add up; Play again starts a new one', () => {
    const g = createGame({ seed: 11, players: 3, rules: DEFAULT_RULES });
    const winners = [0, 2, 2, 1, 2];
    winners.forEach((w, k) => {
      finishGame(g, w, k + 1);
      if (k < 4) { expect(g.series!.done).toBe(false); voteNext(g); }
    });
    const sr = g.series!;
    expect(sr.done).toBe(true);
    expect(sr.wins).toEqual([1, 1, 3]);
    expect(sr.winners).toEqual(winners);
    expect(sr.totals.kills).toEqual([1, 4, 2 + 3 + 5]);
    expect(sr.scores).toHaveLength(5);
    // A four-player Blitz can run to its ninth game.
    const long = createGame({ seed: 3, players: 4, rules: DEFAULT_RULES });
    [0, 1, 2, 3, 0, 1, 2, 3].forEach((w) => { finishGame(long, w); expect(long.series!.done).toBe(false); voteNext(long); });
    expect(long.arena.map).toBe(long.series!.maps[8]);
    finishGame(long, 3);
    expect(long.series!.done).toBe(true);
    // Next does nothing now; Play again does.
    step(g, press(g, { next: 1 }));
    expect(g.phase).toBe('matchEnd');
    step(g, press(g, { start: true }));
    expect(g.phase).toBe('vote'); // a new Blitz opens on its first map vote
    expect(g.series!.game).toBe(-1);
    expect(g.series!.wins).toEqual([0, 0, 0]);
    voteNext(g, ['lab']);
    expect(g.series!.game).toBe(0);
    expect(g.arena.map).toBe('lab');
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
    // First to 5.
    const five = createGame({ seed: 4, players: 2, rules: cleanRules({ wins: 5 }) });
    [0, 0, 0, 0].forEach((w) => { finishGame(five, w); expect(five.series!.done).toBe(false); voteNext(five); });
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
    while (g.phase === 'matchEnd') step(g, idle(g));
    step(g, press(g, { next: 2 + MAP_IDS.indexOf('lab') }));
    expect(hashState(g)).not.toBe(h);
    expect(snap.series!.game).toBe(0);
    expect(snap.series!.votes).toEqual([-1, -1]);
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
