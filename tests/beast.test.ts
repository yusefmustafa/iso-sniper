import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { BEAST, beastHealth, staggerBeast } from '../src/sim/beast';
import { createGame, step, traceShot } from '../src/sim/sim';
import { createSandbox } from '../src/sim/sandbox';
import { cloneState, hashState } from '../src/net/snapshot';
import { emptyCommand, type GameState } from '../src/sim/types';

const blitzLab = (minutes = 1) => {
  const g = createGame({ seed: 7, players: 2, rules: { mode: 'blitz', hp: 3, minutes, map: 'lab' } });
  g.phase = 'playing';
  return g;
};
const idle = (g: GameState) => g.players.map(() => emptyCommand());
const run = (g: GameState, ticks: number, each?: () => void) => {
  for (let i = 0; i < ticks; i++) { each?.(); step(g, idle(g)); }
};

describe('the Lab creature', () => {
  it('stays in its tank until half the Blitz clock has run, then cracks the glass and gets out', () => {
    const g = blitzLab(1);
    const half = (60 * config.tickRate) / 2;
    run(g, half - 5);
    expect(g.beast?.phase).toBe(0);
    let cracked = false, loose = false;
    for (let i = 0; i < 10 + BEAST.crackTime * config.tickRate; i++) {
      step(g, idle(g));
      cracked ||= g.events.some((e) => e.type === 'beast' && e.what === 'crack');
      loose ||= g.events.some((e) => e.type === 'beast' && e.what === 'loose');
    }
    expect(cracked).toBe(true);
    expect(loose).toBe(true);
    expect(g.beast?.phase).toBe(2);
  });

  it('hunts down a player who stands still and kills them as the map (-1 in Blitz)', () => {
    const g = blitzLab(1);
    g.beast = undefined;
    step(g, idle(g));
    g.beast!.t = 1e6; // break now
    const p = g.players[0], q = g.players[1];
    let died = false;
    for (let i = 0; i < 20 * config.tickRate && !died; i++) {
      q.x = 17; q.z = 11.5; q.invulnTicks = 30; // out of the hunt
      step(g, idle(g));
      died = g.events.some((e) => e.type === 'eliminated' && e.player === 0 && e.by === 0);
    }
    expect(died).toBe(true);
    expect(g.score[0]).toBe(-1);
    expect(g.score[1]).toBe(0);
    void p;
  });

  it('spits acid (a grenade nobody owns) that kills where it lands', () => {
    const g = blitzLab(1);
    step(g, idle(g));
    const b = g.beast!;
    b.phase = 2; b.act = 0; b.x = -6; b.z = 0; b.chargeCd = 1e6; b.spitCd = 0;
    const p = g.players[0], q = g.players[1];
    let spat = false, died = false;
    for (let i = 0; i < 4 * config.tickRate && !died; i++) {
      p.x = 4; p.z = 0; // 10 m away, in the open
      q.x = 17; q.z = 11.5; q.invulnTicks = 30;
      b.x = -6; b.z = 0; // held in place
      step(g, idle(g));
      spat ||= g.grenades.some((k) => k.owner === -1);
      died ||= g.events.some((e) => e.type === 'eliminated' && e.player === 0 && e.by === 0);
    }
    expect(spat).toBe(true);
    expect(died).toBe(true);
  });

  it('stops bullets once it is out, and a hit staggers it', () => {
    const g = blitzLab(1);
    step(g, idle(g));
    const b = g.beast!;
    b.phase = 2; b.act = 0; b.x = 6; b.z = 3;
    const shot = traceShot(g, 0, 0, 3, 1, 0, 0);
    expect(shot.dist).toBeCloseTo(6 - BEAST.body, 3);
    b.phase = 0;
    expect(traceShot(g, 0, 0, 3, 1, 0, 0).dist).toBeGreaterThan(10);
  });

  it('breaks out in practice too, and every peer computes the same creature (hash, clone)', () => {
    const s = createSandbox(3, config, true, 'lab');
    run(s, 15 * config.tickRate);
    expect(s.beast?.phase).toBe(2);
    const g = blitzLab(1), h = blitzLab(1);
    run(g, 40 * config.tickRate);
    const c = cloneState(g);
    run(h, 40 * config.tickRate);
    expect(hashState(g)).toBe(hashState(h));
    run(g, 90); run(c, 90);
    expect(hashState(g)).toBe(hashState(c));
    expect(g.beast?.phase).toBe(2);
  });
});

describe('the Lab with bots', () => {
  it('four bots play a whole Blitz game on it: they kill the Experiment together and the game still ends', async () => {
    const { BotBrain } = await import('../src/bot/brain');
    const g = createGame({ seed: 11, players: 4, rules: { mode: 'blitz', hp: 3, minutes: 1, map: 'lab' } });
    const bots = ['normal', 'hard', 'normal', 'easy'].map((l) => new BotBrain(l as 'easy'));
    let mauled = 0, spat = 0, died = false, pvp = 0;
    for (let i = 0; i < 240 * config.tickRate && g.phase !== 'matchEnd'; i++) {
      step(g, bots.map((b, k) => b.think(g, k)));
      for (const e of g.events) {
        if (e.type === 'beast') { if (e.what === 'maul') mauled++; if (e.what === 'spit') spat++; if (e.what === 'die') died = true; }
        if (e.type === 'eliminated' && e.by !== e.player && g.beast && g.beast.phase === 2) pvp++;
      }
    }
    expect(died).toBe(true);
    expect(pvp).toBe(0);
    expect(g.phase).toBe('matchEnd');
    expect(spat + mauled).toBeGreaterThan(0);
  });
});

describe('the Experiment is a boss (yusef 2026-12-05)', () => {
  const fight = () => {
    const g = blitzLab(1);
    step(g, idle(g));
    g.beast!.t = 1e6;
    step(g, idle(g)); // the glass cracks: the fight is on
    return g;
  };
  it('from the crack until it dies, players cannot hurt each other and the Blitz clock stops', () => {
    const g = fight();
    expect(g.beast!.phase).toBe(1);
    const p = g.players[0], q = g.players[1];
    p.x = -10; p.z = 5; q.x = -4; q.z = 5; q.invulnTicks = 0;
    expect(traceShot(g, 0, p.x, p.z, 1, 0, 0).hit).toBeNull(); // straight through them
    g.grenades.push({ id: 900, owner: 0, ox: p.x, oz: p.z, tx: q.x, tz: q.z, ticks: 1, total: 10 });
    const clock = g.blitz!.clock;
    step(g, idle(g));
    expect(q.hp).toBeGreaterThan(0); // the grenade didn't hurt them
    expect(g.blitz!.clock).toBe(clock); // the clock waits
    run(g, 4 * config.tickRate);
    expect(g.beast!.phase).toBe(2);
    expect(g.blitz!.clock).toBe(clock);
    // It dies: back to normal.
    g.beast!.hp = 0;
    step(g, idle(g));
    expect(g.beast!.phase).toBe(3);
    // The death freeze (nothing moves, the clock still waits), then "The fight continues in" 3-2-1.
    const frozenAt = { x: g.players[0].x, tick: g.tick };
    const cmd = g.players.map(() => ({ ...emptyCommand(), moveX: 1 }));
    let counted = false;
    while (g.phase === 'playing') { step(g, cmd); expect(g.players[0].x).toBe(frozenAt.x); }
    expect(g.tick - frozenAt.tick).toBe(Math.round(BEAST.deathFreeze * config.tickRate));
    expect(g.phase).toBe('countdown');
    counted = g.events.some((e) => e.type === 'countdown' && e.secondsLeft === 3);
    expect(counted).toBe(true);
    expect(g.blitz!.clock).toBe(clock);
    while (g.phase === 'countdown') step(g, idle(g));
    step(g, idle(g));
    expect(g.blitz!.clock).toBeLessThan(clock); // running again
    const r = g.players[1];
    r.x = -4; r.z = 5; r.invulnTicks = 0; g.players[0].x = -10; g.players[0].z = 5;
    expect(traceShot(g, 0, -10, 5, 1, 0, 0).hit).toBe(1);
  });
  it('its acid still kills during the fight (the map is not a player)', () => {
    const g = fight();
    const p = g.players[0];
    p.x = 4; p.z = 0; p.invulnTicks = 0;
    g.grenades.push({ id: 901, owner: -1, ox: 0, oz: 0, tx: 4, tz: 0, ticks: 1, total: 10 });
    step(g, idle(g));
    expect(p.hp).toBe(0);
  });
  it('spits a glob at every player in reach at once', () => {
    const g = createGame({ seed: 3, players: 4, rules: { mode: 'blitz', hp: 3, minutes: 1, map: 'lab' } });
    g.phase = 'playing';
    step(g, idle(g));
    const b = g.beast!;
    b.phase = 2; b.act = 0; b.hp = b.hpMax = 50; b.x = 0; b.z = 3; b.spitCd = 0; b.chargeCd = 1e6;
    const spots = [[8, 3], [-8, 3], [0, 10], [6, 9]];
    let most = 0;
    for (let i = 0; i < 2 * config.tickRate; i++) {
      g.players.forEach((p, k) => { p.x = spots[k][0]; p.z = spots[k][1]; p.invulnTicks = 30; p.hp = 1; });
      b.x = 0; b.z = 3;
      const before = g.grenades.length;
      step(g, idle(g));
      most = Math.max(most, g.grenades.length - before);
    }
    expect(most).toBe(0); // nobody huntable (all protected): no spit
    for (let i = 0; i < 2 * config.tickRate && most < 4; i++) {
      g.players.forEach((p, k) => { p.x = spots[k][0]; p.z = spots[k][1]; p.invulnTicks = 0; p.hp = 1; });
      b.x = 0; b.z = 3;
      const before = g.grenades.filter((k) => k.owner === -1).length;
      step(g, idle(g));
      g.players.forEach((p) => { p.hp = 1; });
      most = Math.max(most, g.grenades.filter((k) => k.owner === -1).length - before);
    }
    expect(most).toBe(4);
  });
  it('hurls itself at you after a tell: the landing ring kills, stepping out of it or a roll saves you', () => {
    const setup = () => {
      const g = blitzLab(1);
      step(g, idle(g));
      const b = g.beast!;
      b.phase = 2; b.act = 0; b.hp = b.hpMax = 50; b.x = -8; b.z = 3; b.spitCd = 1e6; b.chargeCd = 0;
      const p = g.players[0], q = g.players[1];
      p.x = 0; p.z = 3; p.invulnTicks = 0;
      q.x = 17; q.z = 11.5; q.invulnTicks = 1e6;
      return { g, b, p };
    };
    // Stands still: crushed.
    {
      const { g, b, p } = setup();
      let rear = false, land = false;
      for (let i = 0; i < 3 * config.tickRate && p.hp > 0; i++) {
        p.x = 0; p.z = 3;
        step(g, idle(g));
        rear ||= g.events.some((e) => e.type === 'beast' && e.what === 'rear');
        land ||= g.events.some((e) => e.type === 'beast' && e.what === 'land');
      }
      expect(rear).toBe(true);
      expect(land).toBe(true);
      expect(p.hp).toBe(0);
      expect(g.events.some((e) => e.type === 'eliminated' && e.cause === 'pounce')).toBe(true);
      void b;
    }
    // Walks out sideways once it's in the air: safe.
    {
      const { g, b, p } = setup();
      let landed = false;
      for (let i = 0; i < 3 * config.tickRate && !landed; i++) {
        if (b.act === 3) p.z += config.walkSpeed / config.tickRate; else p.z = 3;
        p.x = 0;
        step(g, idle(g));
        landed = g.events.some((e) => e.type === 'beast' && e.what === 'land');
      }
      expect(landed).toBe(true);
      expect(p.hp).toBeGreaterThan(0);
    }
    // Rolls through the landing: safe (the roll's i-frames).
    {
      const { g, b, p } = setup();
      let landed = false;
      for (let i = 0; i < 3 * config.tickRate && !landed; i++) {
        p.x = 0; p.z = 3;
        if (b.act === 3 && b.actTicks <= 2) p.rollGuardTicks = 5;
        step(g, idle(g));
        landed = g.events.some((e) => e.type === 'beast' && e.what === 'land');
      }
      expect(landed).toBe(true);
      expect(p.hp).toBeGreaterThan(0);
    }
  });
  it('bullets do not stagger it any more; a Rail Gun beam does', () => {
    const g = fight();
    run(g, 4 * config.tickRate);
    const b = g.beast!;
    b.act = 0;
    staggerBeast(g, config, false, 0, 0);
    expect(b.act).toBe(0);
    staggerBeast(g, config, true, 0, 0);
    expect(b.act).toBe(6);
  });
});

describe('the Lab creature, tuned (yusef 2026-12-02)', () => {
  it('its acid kills in one hit even at full HP', () => {
    const g = createGame({ seed: 5, players: 2, rules: { mode: 'hp', hp: 3, minutes: 1 } as never });
    g.arena = createGame({ seed: 5, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 1, map: 'lab' } }).arena;
    g.phase = 'playing';
    const p = g.players[0];
    p.x = 4; p.z = 0; p.invulnTicks = 0;
    expect(p.hp).toBeGreaterThan(1);
    g.grenades.push({ id: 999, owner: -1, ox: 0, oz: 0, tx: 4, tz: 0, ticks: 1, total: 10 });
    step(g, idle(g));
    expect(p.hp).toBe(0);
  });
  it('runs at 5 m/s at most, well under a sprint', () => {
    expect(BEAST.speed).toBeLessThan(config.sprintSpeed);
    expect(BEAST.speed).toBeLessThanOrEqual(5);
  });
});

describe('the Lab creature, bigger and pukier (yusef 2026-12-02 evening)', () => {
  it('is 30% bigger than before, and even enraged slower than a sprint', () => {
    expect(BEAST.body).toBeCloseTo(0.85 * 1.3, 1);
    expect(BEAST.speed * BEAST.rageSpeed).toBeLessThan(config.sprintSpeed * 0.7);
  });
  it('spends more time spitting acid than running', () => {
    const g = createSandbox(3, config, true, 'lab');
    g.sandbox!.youTakeDamage = false; g.sandbox!.targetsTakeDamage = false;
    step(g, idle(g));
    g.beast!.t = 1e6;
    run(g, 4 * config.tickRate); // out of the tank
    let spitting = 0, running = 0;
    for (let i = 0; i < 20 * config.tickRate; i++) {
      g.players.forEach((p, k) => { p.x = k ? 17 : 4; p.z = k ? 11.5 + k : 0; p.invulnTicks = 0; });
      g.beast!.x = -6; g.beast!.z = 0; // held in place, 10 m off, in the open
      step(g, idle(g));
      const a = g.beast!.act;
      if (a === 5 || a === 4) spitting++; else if (a === 0) running++;
    }
    expect(spitting).toBeGreaterThan(running);
  });
});

describe('the Lab creature can be killed (yusef 2026-12-02 night)', () => {
  const loose = () => {
    const g = blitzLab(1.25);
    step(g, idle(g));
    g.beast!.t = 1e6;
    run(g, 4 * config.tickRate);
    const b = g.beast!;
    expect(b.phase).toBe(2);
    return { g, b };
  };
  it('gets health from the players when it gets out: BEAST.hpPerPlayer each', () => {
    const { g, b } = loose();
    expect(b.hpMax).toBe(2 * BEAST.hpPerPlayer);
    expect(b.hp).toBe(b.hpMax);
    expect(beastHealth({ ...g, players: [...g.players, g.players[0], g.players[0]] }, config)).toBe(4 * BEAST.hpPerPlayer); // 4 players
    expect(beastHealth({ ...g, sandbox: {} as GameState['sandbox'] }, config)).toBe(BEAST.hpPractice); // Practice
  });
  it('when it dies nobody dies, and everyone gets a power-up as the 3-2-1 starts', () => {
    const { g, b } = loose();
    const p = g.players[0], q = g.players[1];
    b.x = 6; b.z = 3; b.act = 0; b.chargeCd = 1e6; b.spitCd = 1e6;
    p.x = 9; p.z = 3; // right next to it
    q.x = 15; q.z = 8; q.hp = 0; g.blitz!.respawnTicks[1] = 600; // down when it dies: gets theirs once back
    for (let i = b.hp; i > 0; i--) staggerBeast(g, config, false, 9, 3);
    expect(b.hp).toBe(0);
    step(g, idle(g));
    expect(g.events.some((e) => e.type === 'beast' && e.what === 'die')).toBe(true);
    expect(g.beast!.phase).toBe(3);
    expect(g.events.some((e) => e.type === 'eliminated')).toBe(false);
    expect(g.events.some((e) => e.type === 'pickup')).toBe(false); // not yet: after the death animation
    expect(g.beast!.owed).toBe(0b11);
    // The death freeze (no power-ups), then as the 3-2-1 starts everyone (the one who was down is back) gets theirs.
    const got: number[] = [];
    while (g.phase === 'playing') {
      step(g, idle(g));
      for (const e of g.events) if (e.type === 'pickup') got.push(e.player);
      if (g.phase === 'playing') expect(got).toEqual([]);
    }
    expect(g.phase).toBe('countdown');
    expect(got.sort()).toEqual([0, 1]);
    expect(g.beast!.owed).toBe(0);
    // Gone: shots fly through where it was.
    expect(traceShot(g, 0, 0, 3, 1, 0, 0).dist).toBeGreaterThan(10);
  });
  it('a Rail Gun beam takes 3, a grenade 2, its own acid nothing', () => {
    const { g, b } = loose();
    const hp = b.hp;
    staggerBeast(g, config, true, 0, 0); expect(b.hp).toBe(hp - 3);
    b.act = 0; staggerBeast(g, config, false, 0, 0, 2); expect(b.hp).toBe(hp - 5);
    b.act = 0; staggerBeast(g, config, false, 0, 0, 0); expect(b.hp).toBe(hp - 5); expect(b.act).toBe(0);
  });
});

describe('the Lab creature has to swipe you (yusef 2026-12-02 night)', () => {
  const loose = () => {
    const g = blitzLab(1.25);
    step(g, idle(g));
    g.beast!.t = 1e6;
    run(g, 4 * config.tickRate);
    return g;
  };
  it('running into it shoves you off instead of killing you', () => {
    const g = loose(), b = g.beast!, p = g.players[0], q = g.players[1];
    b.x = 6; b.z = 3; b.act = 6; b.actTicks = 30; // staggered: not attacking
    p.x = 6.3; p.z = 3; p.invulnTicks = 0;
    q.x = 17; q.z = 11.5; q.invulnTicks = 30;
    step(g, idle(g));
    expect(p.hp).toBeGreaterThan(0);
    expect(Math.hypot(p.x - b.x, p.z - b.z)).toBeGreaterThanOrEqual(BEAST.body + config.playerRadius - 0.05);
  });
  it('up close it raises its claw first, then the swipe lands and kills', () => {
    const g = loose(), b = g.beast!, p = g.players[0], q = g.players[1];
    b.act = 0; b.chargeCd = 1e6; b.spitCd = 1e6;
    let clawAt = -1, deadAt = -1;
    for (let i = 0; i < 3 * config.tickRate && deadAt < 0; i++) {
      b.x = 6; b.z = 3;
      p.x = 7.8; p.z = 3; p.invulnTicks = 0; // within reach, in front once it turns
      q.x = 17; q.z = 11.5; q.invulnTicks = 30;
      step(g, idle(g));
      if (clawAt < 0 && g.events.some((e) => e.type === 'beast' && e.what === 'claw')) clawAt = i;
      if (g.events.some((e) => e.type === 'eliminated' && e.player === 0)) deadAt = i;
    }
    expect(clawAt).toBeGreaterThanOrEqual(0);
    expect(deadAt - clawAt).toBeGreaterThanOrEqual(Math.round(BEAST.swipeWindup * config.tickRate) - 1);
  });
  it('a swipe misses someone behind it', () => {
    const g = loose(), b = g.beast!, p = g.players[0], q = g.players[1];
    b.x = 6; b.z = 3; b.facing = 0; b.act = 8; b.actTicks = 1; // the claw comes down now, facing +x
    p.x = 4; p.z = 3; p.invulnTicks = 0; // right behind
    q.x = 17; q.z = 11.5; q.invulnTicks = 30;
    b.target = 1; b.retarget = 1e6;
    step(g, idle(g));
    expect(p.hp).toBeGreaterThan(0);
  });
});
