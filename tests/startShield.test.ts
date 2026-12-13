import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { createGame, step } from '../src/sim/sim';
import { emptyCommand, type Command } from '../src/sim/types';

const blitz = () => ({ mode: 'blitz' as const, hp: 1, minutes: 1, map: 'range' });
const run = (g: ReturnType<typeof createGame>, cmds: Command[], ticks: number, cfg = config) => { for (let i = 0; i < ticks; i++) step(g, cmds, cfg); };

describe('Blitz game start', () => {
  it('everyone is protected for startShieldTime once the 3-2-1 ends', () => {
    const cfg = { ...config, startShieldTime: 2 };
    const g = createGame({ seed: 3, players: 4, rules: blitz() }, cfg);
    run(g, [], cfg.countdownTime * cfg.tickRate + 1, cfg);
    expect(g.phase).toBe('playing');
    for (const p of g.players) expect(p.invulnTicks).toBeGreaterThan(cfg.tickRate * 1.9);
  });

  it('no protection at GO with startShieldTime 0 (as before)', () => {
    const cfg = { ...config, startShieldTime: 0 };
    const g = createGame({ seed: 3, players: 2, rules: blitz() }, cfg);
    run(g, [], cfg.countdownTime * cfg.tickRate + 1, cfg);
    for (const p of g.players) expect(p.invulnTicks).toBe(0);
  });

  it('shooting ends the start protection', () => {
    const cfg = { ...config, startShieldTime: 2, respawnShieldMin: 0 };
    const g = createGame({ seed: 3, players: 2, rules: blitz() }, cfg);
    run(g, [], cfg.countdownTime * cfg.tickRate + 1, cfg);
    const fire = { ...emptyCommand(), aimActive: true, aim: g.players[0].aim, fire: true };
    run(g, [fire], 3, cfg);
    expect(g.players[0].invulnTicks).toBe(0);
    expect(g.players[1].invulnTicks).toBeGreaterThan(0);
  });

  it('frozen in the 3-2-1 (no move, turn, Aim or shot) with countdownMove 0; with 1 you walk but Aim and shots wait for GO', () => {
    for (const move of [0, 1]) {
      const cfg = { ...config, countdownMove: move };
      const g = createGame({ seed: 3, players: 2, rules: blitz() }, cfg);
      const x0 = g.players[0].x, aim0 = g.players[0].aim;
      const walk = { ...emptyCommand(), moveX: 1, aimActive: true, aim: aim0 + 1.5, ads: true, fire: true };
      run(g, [walk], cfg.tickRate * 2, cfg);
      expect(g.phase).toBe('countdown');
      if (move) expect(g.players[0].x).toBeGreaterThan(x0 + 3); else expect(g.players[0].x).toBe(x0);
      if (!move) expect(g.players[0].aim).toBe(aim0); // no turning either (yusef 2026-12-13)
      expect(g.events.some((e) => e.type === 'shot')).toBe(false);
      expect(g.stats.shots[0]).toBe(0);
      expect(g.players[0].ads).toBe(false);
    }
  });

  it('the 3-2-1 is frozen by default', () => expect(config.countdownMove).toBe(0));

  it('countdownMove waits while a phone holds the countdown', () => {
    const cfg = { ...config, countdownMove: 1 };
    const g = createGame({ seed: 3, players: 2, rules: blitz() }, cfg);
    const x0 = g.players[0].x;
    run(g, [{ ...emptyCommand(), moveX: 1 }, { ...emptyCommand(), wait: true }], cfg.tickRate, cfg);
    expect(g.players[0].x).toBe(x0);
  });

  it('a shot in the first second after a respawn keeps the shield until that second is over', () => {
    for (const min of [0, 1]) {
      const cfg = { ...config, respawnShieldMin: min, countdownMove: 0 };
      const g = createGame({ seed: 3, players: 2, rules: blitz() }, cfg);
      run(g, [], cfg.countdownTime * cfg.tickRate + 1, cfg);
      const p = g.players[0];
      p.hp = 0; g.blitz!.respawnTicks[0] = 1; // back next tick
      run(g, [], 1, cfg);
      expect(g.players[0].invulnTicks).toBe(cfg.respawnInvulnTime * cfg.tickRate);
      run(g, [{ ...emptyCommand(), aimActive: true, aim: g.players[0].aim }], 12, cfg); // 0.2 s in, button up
      const aim = g.players[0].aim;
      run(g, [{ ...emptyCommand(), aimActive: true, aim, fire: true }], 2, cfg);
      expect(g.stats.shots[0]).toBe(1);
      const left = g.players[0].invulnTicks;
      if (min) expect(left).toBeGreaterThan(cfg.tickRate * 0.7); else expect(left).toBe(0);
      if (min) expect(left).toBeLessThanOrEqual(cfg.tickRate * 0.8);
    }
  });
});
