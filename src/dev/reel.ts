// Dev page (reel.html) for tools/record-menu-reel.cjs: the menu background clips. Bots play Blitz on one map;
// `scout` runs it unseen and keeps every tick's commands, so the best stretch can then be replayed exactly
// (the sim is deterministic given the commands) and drawn one frame at a time.
import { BotBrain } from '../bot/brain';
import { PALETTE } from '../colors';
import { config, type Config } from '../config';
import { createGame, step } from '../sim/sim';
import type { Command, GameState } from '../sim/types';
import { GameRenderer, setPlayerColors } from '../render/scene';

const cfg: Config = { ...config, pickupFirstDelay: 3, pickupInterval: 6, pickupMax: 2, powerups: 1 };
const renderer = new GameRenderer(document.querySelector<HTMLCanvasElement>('#game')!);
renderer.attract = !location.search.includes('cam=game'); // the slow broadcast camera (?cam=game: the in-match camera, for screenshots)
renderer.viewer = null;
if (location.search.includes('cam=wide')) renderer.shotZoom = 30;

let state: GameState | null = null;
let prev: { x: number; z: number }[] = [];
let cmds: Command[][] = [];
/** Each scouted game's commands, by seed: the bots use Math.random, so a game can only be replayed from these. */
const scouted = new Map<number, Command[][]>();
let at = 0;
const rules = (map: string) => ({ mode: 'blitz' as const, hp: 3, minutes: 10, map });
const COLORS = { 2: [0, 7], 4: [0, 7, 1, 4] } as Record<number, number[]>;

(window as unknown as { __reel: object }).__reel = {
  /** Play `secs` unseen; returns the interesting moments by tick. */
  scout(map: string, seed: number, players: number, secs: number) {
    const g = createGame({ seed, players, rules: rules(map) }, cfg);
    const brains = Array.from({ length: players }, () => new BotBrain('hard'));
    cmds = [];
    scouted.set(seed, cmds);
    const moments: { tick: number; type: string; kill?: boolean }[] = [];
    const n = Math.round(secs * cfg.tickRate);
    // Looking stuck or idle on camera: a living player who barely moved over the last second
    // (while trying to move: stuck; or at all, outside a kneel: idle). The recorder skips stretches with either.
    const W = cfg.tickRate;
    const trail: { x: number; z: number; alive: boolean; m: number }[][] = [];
    for (let t = 0; t < n; t++) {
      const c = g.players.map((_, i) => ({ ...brains[i].think(g, i, cfg) }));
      cmds.push(c);
      step(g, c, cfg);
      trail.push(g.players.map((p, i) => ({ x: p.x, z: p.z, alive: p.hp > 0 && p.stance !== 'kneel', m: Math.hypot(c[i].moveX, c[i].moveZ) })));
      if (g.phase === 'playing' && t >= W && t % 10 === 0) {
        for (let i = 0; i < players; i++) {
          const a = trail[t - W][i], b = trail[t][i];
          if (!a.alive || !b.alive || Math.hypot(a.x - b.x, a.z - b.z) > 0.6) continue;
          let want = 0; for (let k = t - W + 1; k <= t; k++) want += trail[k][i].m;
          moments.push({ tick: g.tick, type: want / W > 0.4 ? 'stuck' : 'idle' });
        }
      }
      for (const e of g.events) {
        if (e.type === 'eliminated') moments.push({ tick: g.tick, type: e.type, kill: e.by !== e.player });
        else if (e.type === 'mover' && e.what === 'trainPass') moments.push({ tick: g.tick + cfg.tickRate, type: 'trainPass' }); // it goes by about a second after its horn
        else if (['shot', 'pickup', 'roll', 'blast', 'phase', 'shieldBreak', 'tripped', 'railWindup'].includes(e.type)) moments.push({ tick: g.tick, type: e.type });
      }
    }
    return { moments, tickRate: cfg.tickRate };
  },
  /** Replay the scouted game up to `fromTick` without drawing, ready to draw from there. */
  start(map: string, seed: number, players: number, fromTick: number) {
    setPlayerColors(COLORS[players].map((c) => PALETTE[c].hex));
    state = createGame({ seed, players, rules: rules(map) }, cfg);
    cmds = scouted.get(seed)!;
    at = 0;
    while (at < fromTick) { prev = state.players.map((p) => ({ x: p.x, z: p.z })); step(state, cmds[at++], cfg); }
    renderer.render(state, prev, 1, 0, false);
  },
  /** Advance `ticks` and draw one frame. */
  frame(ticks: number) {
    const s = state!;
    for (let i = 0; i < ticks; i++) {
      prev = s.players.map((p) => ({ x: p.x, z: p.z }));
      step(s, cmds[at++], cfg);
      renderer.onEvents(s.events, s);
    }
    renderer.render(s, prev, 1, ticks / cfg.tickRate, s.hitstop > 0);
  },
};
