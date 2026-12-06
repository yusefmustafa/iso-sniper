import { describe, expect, test } from 'vitest';
import { BotBrain } from '../src/bot/brain';
import { emptyCareer, loadCareer, recordMatch, summarizeMatch } from '../src/career';
import { config } from '../src/config';
import { decodeCommand as decode, encodeCommand } from '../src/net/codec';
import { hashState } from '../src/net/snapshot';
import { killTag, killValue, multiCount, pickHighlights, playScore } from '../src/replay/highlights';
import { MatchRecorder, type KillMoment } from '../src/replay/recorder';
import { createGame, step } from '../src/sim/sim';
import type { MatchRules } from '../src/sim/types';

const kill = (frame: number, by: number, victim: number, extra: Partial<KillMoment> = {}): KillMoment =>
  ({ frame, by, victim, how: 'shot', dist: 8, aimed: true, mobile: false, killerHp: 1, killerMaxHp: 1, victimStreak: 0, game: 0, overtime: false, decider: null, ...extra });

describe('highlights', () => {
  test('kills in a row by one player make a multi-kill and share a clip', () => {
    const kills = [kill(1000, 0, 1), kill(1100, 0, 2), kill(1180, 0, 3), kill(5000, 1, 0)];
    expect(multiCount(kills, 2, 60)).toBe(3);
    expect(killTag(kills, 2, 60)).toMatch(/^3 KILLS IN 3 S/);
    const clips = pickHighlights(kills, 60);
    // The triple is the play of the match: it plays last, following the player who made it.
    const top = clips[clips.length - 1];
    expect(top.kills.length).toBe(3);
    expect(top.focus).toEqual([0, 1, 2, 3]);
  });

  test('the match-winning kill is always in, and clips come in order', () => {
    const kills = Array.from({ length: 30 }, (_, i) => kill(1000 + i * 600, 0, 1, { how: i % 3 ? 'rail' : 'ricochet' }));
    kills.push(kill(30_000, 1, 0, { decider: 'match' }));
    const clips = pickHighlights(kills, 60, { maxSeconds: 12 });
    expect(clips.some((c) => c.kills.some((k) => k.decider === 'match'))).toBe(true);
    const rest = clips.slice(0, -1).map((c) => c.start);
    expect(rest).toEqual([...rest].sort((a, b) => a - b));
  });

  test('a series reel takes the best play from every game, whoever made it', () => {
    const kills = [
      ...Array.from({ length: 8 }, (_, i) => kill(1000 + i * 900, 1, 2, { game: 0, how: 'ricochet' })),
      kill(20_000, 2, 0, { game: 1, how: 'rail', dist: 20 }),
      kill(30_000, 0, 1, { game: 2, decider: 'match' }),
    ];
    const clips = pickHighlights(kills, 60);
    expect(new Set(clips.map((c) => c.kills[0].game))).toEqual(new Set([0, 1, 2]));
  });

  test('a play is judged like a play of the game: skill, speed, surviving it', () => {
    const solo = [kill(1000, 0, 1), kill(1100, 0, 2)];
    const traded = [...solo, kill(1150, 3, 0)];
    expect(playScore(solo, solo, 60)).toBeGreaterThan(playScore(solo, traded, 60));
    expect(killValue(kill(0, 0, 1, { dist: 20, aimed: false, mobile: true }))).toBeGreaterThan(killValue(kill(0, 0, 1)));
    expect(killValue(kill(0, 0, 1, { victimStreak: 4 }))).toBeGreaterThan(killValue(kill(0, 0, 1)));
    expect(killValue(kill(0, 0, 1, { killerHp: 1, killerMaxHp: 3 }))).toBeGreaterThan(killValue(kill(0, 0, 1, { killerHp: 3, killerMaxHp: 3 })));
  });

  test('no kills, no reel', () => { expect(pickHighlights([], 60)).toEqual([]); });
});

describe('recorder', () => {
  test('rebuilds any moment of a bot match exactly, and finds the kills', () => {
    // One game (wins: 1): bots aim with Math.random, so a first-to-3 series with boss fights (the clock stops) could outlast the 10 min cap now and then.
    const rules: MatchRules = { mode: 'blitz', hp: 3, minutes: 1, map: 'yard', wins: 1 };
    const cfg = { ...config };
    const live = createGame({ seed: 7, players: 3, rules }, cfg);
    const rec = new MatchRecorder(7, 3, rules, cfg);
    const brains = live.players.map(() => new BotBrain('hard'));
    const hashes = new Map<number, number>();
    let kills = 0;
    // A Blitz series of bots is usually 5-8 minutes, but bots roll Math.random: give it room (a run
    // that hit 10 minutes failed the Pages deploy on 2026-12-06).
    for (let f = 0; f < 60 * 1800 && !rec.finished; f++) {
      const cmds = live.players.map((_, i) => encodeCommand(brains[i].think(live, i, cfg)));
      if (f % 997 === 0) hashes.set(f, hashState(live));
      rec.feed(cmds);
      // Live runs on the decoded commands, as the session does.
      step(live, cmds.map(decode), cfg);
      kills += live.events.filter((e) => e.type === 'eliminated').length;
    }
    expect(rec.finished).not.toBeNull();
    const m = rec.finished!;
    expect(m.kills.length).toBe(kills);
    for (const [f, h] of hashes) if (f > 0) expect(hashState(m.stateAt(f))).toBe(h);
  }, 90_000);
});


describe('career', () => {
  test('a duel win adds up, with a head-to-head record by name', () => {
    const mem = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
    } as Storage;
    const s = createGame({ seed: 1, players: 2, rules: { mode: 'hp', hp: 3, minutes: 3 } });
    s.score = [3, 1];
    s.stats.kills = [3, 1]; s.stats.deaths = [1, 3]; s.stats.shots = [10, 8]; s.stats.hits = [4, 1];
    const sum = summarizeMatch(s, 0, ['Me', 'Bob'], [false, false], [kill(10, 0, 1), kill(20, 1, 0), kill(30, 0, 1), kill(40, 0, 1)]);
    expect(sum.result).toBe('win');
    expect(sum.bestStreak).toBe(2);
    expect(sum.versus).toEqual([{ name: 'Bob', result: 'win', kills: 3, deaths: 1 }]);
    recordMatch(sum);
    const c = recordMatch({ ...sum, result: 'loss', versus: [{ name: 'bob ', result: 'loss', kills: 0, deaths: 2 }] });
    expect(c.matches).toBe(2);
    expect(c.rivals.bob).toMatchObject({ wins: 1, losses: 1, kills: 3, deaths: 3 });
    expect(loadCareer().kills).toBe(6);
    expect(emptyCareer().matches).toBe(0);
  });
});
