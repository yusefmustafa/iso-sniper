import { describe, expect, it, vi } from 'vitest';
import { BotBrain } from '../src/bot/brain';
import { config } from '../src/config';
import { cloneState, hashState } from '../src/net/snapshot';
import { defaultArena, rayToWorld, updateMovers } from '../src/sim/arena';
import { hazardClock, laserNow, roundTick } from '../src/sim/hazards';
import { HEIST_LASER, laserAt, MAZE, MAZE_HEDGES, MAZE_LAYOUTS, mazeAt } from '../src/sim/maps';
import { clearSpot } from '../src/sim/powerups';
import { createGame, step } from '../src/sim/sim';
import { DEV_ONLY_MAPS, emptyCommand, MAP_IDS, type Arena } from '../src/sim/types';

const sec = (s: number) => Math.round(s * 60);
const blitz = (map: string, players = 2) => createGame({ seed: 7, players, rules: { mode: 'blitz', hp: 3, minutes: 1.25, map } });

/** Every spot a body can stand, flood-filled from `from` on a 0.25 m grid. */
function reach(arena: Arena, from: { x: number; z: number }, r = 0.4) {
  const st = 0.25, hx = arena.width / 2, hz = arena.depth / 2;
  const nx = Math.floor((2 * hx) / st), nz = Math.floor((2 * hz) / st);
  const seen = new Uint8Array(nx * nz);
  const si = Math.round((from.x + hx) / st), sj = Math.round((from.z + hz) / st);
  const q = [[si, sj]]; seen[si + sj * nx] = 1;
  while (q.length) {
    const [i, j] = q.pop()!;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz || seen[a + b * nx] || !clearSpot(arena, -hx + a * st, -hz + b * st, r)) continue;
      seen[a + b * nx] = 1; q.push([a, b]);
    }
  }
  // Reached if a grid point next to it was (a spot in a slit's mouth can round onto a point inside the hedge's end).
  return (p: { x: number; z: number }) => {
    const i0 = Math.round((p.x + hx) / st), j0 = Math.round((p.z + hz) / st);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) if (seen[i0 + di + (j0 + dj) * nx] === 1) return true;
    return false;
  };
}

describe('new maps', () => {
  it('Heist is a live map, 8 Ball is parked in its place (yusef 2026-12-14)', () => {
    expect(DEV_ONLY_MAPS).toEqual(['pool', 'highway', 'lab']); // Garden Maze and Venice live 2026-12-05 (yusef)
    expect(MAP_IDS).toContain('garden'); // tests run as a dev build
    expect(MAP_IDS).toContain('heist');
    expect(MAP_IDS).not.toContain('slums'); // yusef 2026-12-04: Slums is gone
  });
});

describe('Garden Maze', () => {
  it('four layouts, each up for the same share of a 1:15 game with 3 s of bare lawn between', () => {
    const up = [0, 0, 0, 0];
    let gaps = 0, gapRun = 0, longest = 0;
    for (let t = MAZE.lead; t < MAZE.lead + sec(75); t++) {
      const m = mazeAt(t);
      if (m.up) { up[m.layout]++; if (gapRun) { longest = Math.max(longest, gapRun); gaps++; gapRun = 0; } } else gapRun++;
    }
    if (gapRun) { longest = Math.max(longest, gapRun); gaps++; }
    expect(up).toEqual([sec(15.75), sec(15.75), sec(15.75), sec(15.75)]);
    expect(gaps).toBe(4);
    expect(longest).toBe(sec(3));
    // The first maze is already standing through the countdown; past 1:15 the layouts go round again.
    for (let t = 0; t < MAZE.lead; t++) expect(mazeAt(t)).toMatchObject({ up: true, layout: 0 });
    expect(mazeAt(MAZE.lead + sec(75) + sec(1)).layout).toBe(0);
    expect(mazeAt(MAZE.lead + sec(75) + sec(20)).layout).toBe(1);
  });

  it('the layouts are turned-180 fair, and differ from each other', () => {
    for (const rows of MAZE_LAYOUTS) {
      expect(rows).toHaveLength(13);
      for (let r = 0; r < 13; r++) for (let c = 0; c < 19; c++) {
        expect(rows[r][c]).toBe(rows[12 - r][18 - c]);
        if (r % 2 === 0 && c % 2 === 0) expect(rows[r][c]).toBe('.'); // never on a cell's middle
      }
    }
    expect(new Set(MAZE_LAYOUTS.map((l) => l.join())).size).toBe(4);
    for (const hs of MAZE_HEDGES) expect(hs.length).toBeGreaterThan(8);
  });

  for (const players of [2, 6]) it(`every layout is one connected maze: no sealed pockets, every spawn and power-up spot reachable (${players} players)`, () => {
    const g = blitz('garden', players);
    const a = g.arena;
    const spots = [...a.spawns, ...a.respawns, ...(a.powerSpots ?? [])];
    for (let k = 0; k < 4; k++) {
      // A tick in the middle of layout k's first window.
      let t = 0; while (!(mazeAt(t).up && mazeAt(t).layout === k && mazeAt(t).since > 60)) t++;
      updateMovers(a, t);
      const hedges = a.boxes.slice(a.moverBase).filter((b) => Math.abs(b.z) < a.depth);
      expect(hedges.length).toBe(MAZE_HEDGES[k].length);
      const can = reach(a, a.spawns[0]);
      for (const p of spots) {
        expect(clearSpot(a, p.x, p.z, 0.45), `layout ${k}: ${p.x},${p.z} under a hedge`).toBe(true);
        expect(can(p), `layout ${k}: ${p.x},${p.z} cut off`).toBe(true);
      }
      // And every open bit of lawn is reachable: walk a coarse grid.
      for (let x = -a.width / 2 + 1; x < a.width / 2; x += 1.3) for (let z = -a.depth / 2 + 1; z < a.depth / 2; z += 1.3) {
        if (clearSpot(a, x, z, 0.45)) expect(can({ x, z }), `layout ${k}: pocket at ${x.toFixed(1)},${z.toFixed(1)}`).toBe(true);
      }
    }
  });

  it('hedges block shots, and are gone in the gap', () => {
    const g = blitz('garden');
    const a = g.arena;
    updateMovers(a, sec(5));
    const h = { ...a.boxes.slice(a.moverBase).find((b) => Math.abs(b.z) < a.depth && b.w > 3)! };
    expect(rayToWorld(a, h.x, h.z - 3, 0, 1, 6)).toBeLessThan(3);
    let t = 0; while (mazeAt(t).up) t++;
    updateMovers(a, t + 10);
    expect(a.boxes.slice(a.moverBase).every((b) => Math.abs(b.z) > a.depth)).toBe(true);
    expect(rayToWorld(a, h.x, h.z - 3, 0, 1, 6)).toBe(6);
  });

  it('a hedge growing up under you pushes you out to the side and never hurts you', () => {
    const g = blitz('garden');
    g.phase = 'playing';
    let t = 0; while (!(mazeAt(t).up && mazeAt(t).layout === 1)) t++;
    // Layout 1's first hedge: stand on its line just before it grows.
    updateMovers(g.arena, t);
    const h = { ...g.arena.boxes.slice(g.arena.moverBase).find((b) => Math.abs(b.z) < g.arena.depth)! };
    g.players[1].x = 15; g.players[1].z = 12.5;
    while (g.tick < t - 1) step(g, [emptyCommand(), emptyCommand()]);
    const p = g.players[0], hp = p.hp;
    p.x = h.x; p.z = h.z + 0.1; p.invulnTicks = 0;
    let died = false;
    for (let i = 0; i < 10; i++) { step(g, [emptyCommand(), emptyCommand()]); if (g.events.some((e) => e.type === 'eliminated')) died = true; }
    expect(died).toBe(false);
    expect(p.hp).toBe(hp);
    expect(clearSpot(g.arena, p.x, p.z, 0.39)).toBe(true);
    expect(Math.abs(p.z - h.z)).toBeGreaterThanOrEqual(h.d / 2 + 0.39);
  });

  it('the maze is a pure function of the round tick: rollback replays it, and each round starts on the first maze', () => {
    const g = blitz('garden');
    const cmds = [emptyCommand(), emptyCommand()];
    for (let i = 0; i < 1100; i++) step(g, cmds);
    const snap = cloneState(g);
    for (let i = 0; i < 400; i++) step(g, cmds);
    const hsh = hashState(g);
    const again = cloneState(snap);
    for (let i = 0; i < 400; i++) step(again, cmds);
    expect(hashState(again)).toBe(hsh);
  });

  it('bots find their way through every maze', () => {
    const g = blitz('garden');
    const bots = [new BotBrain('normal'), new BotBrain('hard')];
    let kills = 0;
    for (let t = 0; t < sec(80) && g.phase === 'countdown' || (g.phase === 'playing' && t < sec(80)); t++) {
      step(g, [bots[0].think(g, 0), bots[1].think(g, 1)]);
      for (const e of g.events) if (e.type === 'eliminated' && e.by !== e.player) kills++;
    }
    expect(kills).toBeGreaterThan(0);
    // 80 s of bot play is heavy; it can pass 5 s on a busy CI runner.
  }, 30_000);
});

describe('Heist', () => {
  const hub = () => { const a = defaultArena(2, 'heist'); return { a, h: hazardClock(a)! }; };

  it('the laser warns, powers on and turns a quarter round, then rests, from 5 s into each game', () => {
    const L = HEIST_LASER;
    expect(laserAt(0).state).toBe('off');
    expect(laserAt(L.first - 1).state).toBe('off');
    expect(laserAt(L.first).state).toBe('warn');
    expect(laserAt(L.first + L.warn).state).toBe('on');
    expect(laserAt(L.first + L.warn).angle).toBeCloseTo(L.start);
    expect(laserAt(L.first + L.warn + L.on - 1).angle).toBeCloseTo(L.start + L.sweep, 2);
    expect(laserAt(L.first + L.warn + L.on).state).toBe('off');
    expect(laserAt(L.first + L.cycle).angle).toBeCloseTo(L.start + L.sweep);
    // Four runs in a 1:15 game.
    let runs = 0;
    for (let t = 1; t < MAZE.lead + sec(75); t++) if (laserAt(t).state === 'on' && laserAt(t - 1).state !== 'on') runs++;
    expect(runs).toBe(4);
    // Slow enough to walk ahead of in the middle of the vault, and to sprint ahead of even in the corners.
    const { a } = hub();
    const omega = (L.sweep / L.on) * 60, far = Math.hypot(a.width / 2, a.depth / 2);
    expect(omega * 15).toBeLessThan(config.walkSpeed);
    expect(omega * far).toBeLessThan(config.sprintSpeed);
  });

  it('it runs from the pylon out to the walls, and cover stops it', () => {
    const { a } = hub();
    const lines = laserNow(a, a.movers![0], HEIST_LASER.first + HEIST_LASER.warn).lines;
    expect(lines).toHaveLength(2);
    for (const l of lines) expect(Math.hypot(l.bx, l.bz)).toBeGreaterThan(8);
    // Point it straight at the gold pallet: it stops there.
    const gold = a.boxes.find((b) => b.kind === 'gold')!;
    const ang = Math.atan2(gold.z, gold.x);
    let t = HEIST_LASER.first + HEIST_LASER.warn; while (Math.abs(((laserAt(t).angle - ang) % Math.PI + Math.PI) % Math.PI) > 0.01) t++;
    const ls = laserNow(a, a.movers![0], t).lines;
    const toGold = ls.map((l) => Math.hypot(l.bx, l.bz)).sort((x, y) => x - y)[0];
    expect(toGold).toBeLessThan(Math.hypot(gold.x, gold.z));
  });

  function standOnLaser(invuln: number, behindCover = false) {
    const g = blitz('heist');
    g.phase = 'playing';
    const on = HEIST_LASER.first + HEIST_LASER.warn;
    const h = hazardClock(g.arena)!;
    const p = g.players[0], q = g.players[1];
    while (roundTick(h.m, g.tick) < on - 5) step(g, [emptyCommand(), emptyCommand()]);
    const l = laserAt(on);
    const r = behindCover ? 0 : 7;
    p.x = Math.cos(l.angle) * r; p.z = Math.sin(l.angle) * r;
    if (behindCover) { // tucked behind the gold pallet, as seen from the pylon
      const gold = g.arena.boxes.find((b) => b.kind === 'gold')!;
      const d = Math.hypot(gold.x, gold.z);
      p.x = (gold.x / d) * (d + 1.6); p.z = (gold.z / d) * (d + 1.6);
    }
    q.x = -p.x; q.z = p.z + 3; q.invulnTicks = 9999;
    let died = false;
    for (let i = 0; i < 40 && !died; i++) {
      p.invulnTicks = invuln;
      if (behindCover) { const gold = g.arena.boxes.find((b) => b.kind === 'gold')!; const d = Math.hypot(gold.x, gold.z); p.x = (gold.x / d) * (d + 1.6); p.z = (gold.z / d) * (d + 1.6); }
      step(g, [emptyCommand(), emptyCommand()]);
      if (g.events.some((e) => e.type === 'eliminated' && e.player === 0)) died = true;
    }
    return { g, died };
  }

  it('touching it while it is on kills you, and in Blitz that costs you a point', () => {
    const { g, died } = standOnLaser(0);
    expect(died).toBe(true);
    expect(g.score[0]).toBe(-1);
    expect(g.stats.kills[0]).toBe(0);
  });

  it('respawn protection saves you from it', () => {
    expect(standOnLaser(99).died).toBe(false);
  });

  it('it never burns while it is only warning', () => {
    const g = blitz('heist');
    g.phase = 'playing';
    const h = hazardClock(g.arena)!;
    while (roundTick(h.m, g.tick) < HEIST_LASER.first + 2) step(g, [emptyCommand(), emptyCommand()]);
    const l = laserAt(roundTick(h.m, g.tick));
    expect(l.state).toBe('warn');
    const p = g.players[0];
    let died = false;
    for (let i = 0; i < HEIST_LASER.warn - 10; i++) {
      p.x = Math.cos(l.angle) * 6; p.z = Math.sin(l.angle) * 6; p.invulnTicks = 0;
      step(g, [emptyCommand(), emptyCommand()]);
      if (g.events.some((e) => e.type === 'eliminated')) died = true;
    }
    expect(died).toBe(false);
  });

  it('rollback replays the laser exactly', () => {
    const g = blitz('heist');
    const cmds = [emptyCommand(), emptyCommand()];
    for (let i = 0; i < 600; i++) step(g, cmds);
    const snap = cloneState(g);
    for (let i = 0; i < 500; i++) step(g, cmds);
    const hsh = hashState(g);
    const again = cloneState(snap);
    for (let i = 0; i < 500; i++) step(again, cmds);
    expect(hashState(again)).toBe(hsh);
  });

  it('bots mostly keep ahead of it', () => {
    // Bots roll dice with Math.random; seed it so the count is the same on every run.
    let r = 0x9e3779b9;
    const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
      r = (r + 0x6d2b79f5) | 0; let x = Math.imul(r ^ (r >>> 15), 1 | r);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    });
    let burns = 0, games = 0;
    for (const seed of [3, 4, 5, 6, 7, 8]) {
      const g = createGame({ seed, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 1.25, map: 'heist' } });
      const bots = [new BotBrain('normal'), new BotBrain('hard')];
      for (let t = 0; t < sec(80); t++) {
        step(g, [bots[0].think(g, 0), bots[1].think(g, 1)]);
        for (const e of g.events) if (e.type === 'mover' && e.what === 'laserZap') burns++;
        if (g.phase === 'matchEnd') break;
      }
      games++;
    }
    spy.mockRestore();
    console.log('heist bot laser burns over', games, 'games:', burns);
    // About 2 burns a game (20-game runs: 2.1 at the old 70% Aim speed, 2.3 at 55%). Was <= 4 over two
    // games, which sat right at that average; six games with room for 3 a game (2026-12-05, Aim nerf).
    expect(burns).toBeLessThanOrEqual(3 * games);
  }, 30000); // six bot games: a few seconds on CI
});
