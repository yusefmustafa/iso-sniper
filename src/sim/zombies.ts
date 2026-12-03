import type { Config } from '../config';
import { navGrid, steerAlong } from '../bot/nav';
import { rayToCircle, rayToWorld, resolveCircle } from './arena';
import { flowFor, huntable, turn } from './beast';
import { datan2, dcos, dhypot, dsin } from './dmath';
import { MANSION_WINDOWS } from './maps';
import { dropPickup } from './powerups';
import { nextRandom } from './rng';
import type { GameState, HordeState, PlayerState, ZombieState } from './types';

/**
 * The Haunted Manor's zombies (yusef 2026-12-02). They keep climbing in through the boarded-up
 * windows round the hall and shamble at whoever is nearest, slower than a walk:
 *
 *   - Climbing in they're harmless (you can shoot them on the sill).
 *   - Bumping into one doesn't hurt: you're shoved off. Up close it raises its arms (the tell) and
 *     swipes: 1 HP, as the map (a death from it is an environment death, -1 in Blitz).
 *   - One bullet puts one down (yusef 2026-12-03); a Rail Gun beam goes through every one on its line; a grenade blast
 *     downs them too. They stop bullets like a body.
 *
 * Fixed slots (ZOMBIE.slots), so a zombie keeps its number for lock-on and the renderer. Everything
 * is deterministic (rollback sim): fixed-step math, the bots' nav grid around cover, no randomness.
 */
export const ZOMBIE = {
  slots: 8,
  radius: 0.4, // against cover
  body: 0.45, // what touches players and stops shots
  speed: 2.66, // m/s (2.31 + 15%, yusef 2026-12-03; was 2.2 + 5%): walk 4.7
  hp: 1, // one shot (yusef 2026-12-03; was 2)
  climbTime: 1.6, // over the sill, from outside the wall to its foot inside
  climbIn: 1.1, // how far inside the wall it ends up
  first: 4, every: 3.2, // seconds: the first one, then one every this long while there's room
  most: (players: number) => Math.min(ZOMBIE.slots, 2 + 2 * players), // up at once
  retarget: 1.2,
  swipeStart: 0.55, swipeReach: 0.95, swipeArc: (65 * Math.PI) / 180, swipeWindup: 0.55, swipeRecover: 0.7, swipeKnock: 1.2,
  stagger: 0.3,
};

/** What a zombie is doing (ZombieState.act). */
export const ZAct = { Walk: 0, SwipeWind: 1, Recover: 2, Stagger: 3 } as const;

const emptyZombie = (): ZombieState => ({ on: 0, phase: 0, t: 0, x: 0, z: 0, facing: 0, win: 0, target: -1, retarget: 0, act: 0, actTicks: 0, hp: 0, wx: 0, wz: 0, nav: 0 });
export const newHorde = (): HordeState => ({ next: 0, n: 0, dry: 0, z: Array.from({ length: ZOMBIE.slots }, emptyZombie) });

export interface HordeHooks {
  /** `o` is swiped (1 HP, as the map). True when that ended the round or match. */
  hurt(o: PlayerState, dx: number, dz: number): boolean;
  hitRadius(o: PlayerState): number;
  settle(o: PlayerState): void;
}

/** One tick of the horde. True when a swipe ended the round or match. */
export function tickHorde(state: GameState, cfg: Config, hooks: HordeHooks): boolean {
  const h = state.horde;
  if (!h) return false;
  const T = (sec: number) => Math.round(sec * cfg.tickRate);
  // In they come: one every few seconds while there's room, through the next window round the hall
  // (skipping one someone is standing right at).
  if (h.next === 0) h.next = T(ZOMBIE.first);
  if (--h.next <= 0) {
    h.next = T(ZOMBIE.every);
    const up = h.z.filter((z) => z.on).length;
    const slot = h.z.findIndex((z) => !z.on);
    if (slot >= 0 && up < ZOMBIE.most(state.players.length)) {
      const W = MANSION_WINDOWS.length;
      for (let k = 0; k < W; k++) {
        const wi = (h.n * 3 + k) % W, w = MANSION_WINDOWS[wi];
        if (state.players.some((o) => o.hp > 0 && dhypot(o.x - w.x, o.z - w.z) < 2.2)) continue;
        h.n++;
        const z = h.z[slot];
        Object.assign(z, emptyZombie(), { on: 1, phase: 0, x: w.x - w.nx * 0.4, z: w.z - w.nz * 0.4, facing: datan2(w.nz, w.nx), win: wi, hp: ZOMBIE.hp });
        state.events.push({ type: 'zombie', what: 'climb', i: slot, x: w.x, z: w.z });
        break;
      }
    }
  }

  for (let i = 0; i < h.z.length; i++) {
    const z = h.z[i];
    if (!z.on) continue;
    z.t++;
    if (z.phase === 0) {
      // Over the sill and down into the room.
      const w = MANSION_WINDOWS[z.win], u = Math.min(1, z.t / T(ZOMBIE.climbTime));
      z.x = w.x + w.nx * (-0.4 + (ZOMBIE.climbIn + 0.4) * u); z.z = w.z + w.nz * (-0.4 + (ZOMBIE.climbIn + 0.4) * u);
      if (u >= 1) { z.phase = 1; z.t = 0; state.events.push({ type: 'zombie', what: 'in', i, x: z.x, z: z.z }); }
      continue;
    }
    // Who to go for: the nearest, every so often.
    const cur = z.target >= 0 ? state.players[z.target] : undefined;
    if (--z.retarget <= 0 || !cur || !huntable(cur)) {
      let best: PlayerState | undefined, bd = Infinity;
      for (const o of state.players) {
        if (!huntable(o)) continue;
        const d = (o.x - z.x) * (o.x - z.x) + (o.z - z.z) * (o.z - z.z);
        if (d < bd) { bd = d; best = o; }
      }
      z.target = best ? best.id : -1;
      z.retarget = T(ZOMBIE.retarget) + (i % 4) * 3; // they don't all look up on the same tick
    }
    const tgt = z.target >= 0 ? state.players[z.target] : undefined;
    switch (z.act) {
      case ZAct.Recover: case ZAct.Stagger:
        if (--z.actTicks <= 0) z.act = ZAct.Walk;
        break;
      case ZAct.SwipeWind:
        if (tgt) z.facing = turn(z.facing, datan2(tgt.z - z.z, tgt.x - z.x), 0.06);
        if (--z.actTicks <= 0) {
          z.act = ZAct.Recover; z.actTicks = T(ZOMBIE.swipeRecover);
          state.events.push({ type: 'zombie', what: 'swipe', i, x: z.x + dcos(z.facing) * ZOMBIE.body, z: z.z + dsin(z.facing) * ZOMBIE.body });
          for (const o of state.players) {
            if (!huntable(o)) continue;
            const dx = o.x - z.x, dz = o.z - z.z, d = dhypot(dx, dz);
            if (d >= ZOMBIE.body + ZOMBIE.swipeReach + hooks.hitRadius(o)) continue;
            let off = datan2(dz, dx) - z.facing;
            while (off > Math.PI) off -= 2 * Math.PI;
            while (off < -Math.PI) off += 2 * Math.PI;
            if (Math.abs(off) > ZOMBIE.swipeArc) continue;
            state.events.push({ type: 'zombie', what: 'maul', i, x: o.x, z: o.z });
            const l = d || 1;
            if (hooks.hurt(o, dx / l, dz / l)) return true;
          }
        }
        break;
      default: {
        if (!tgt) break;
        const dx = tgt.x - z.x, dz = tgt.z - z.z, d = dhypot(dx, dz);
        if (d < ZOMBIE.body + ZOMBIE.swipeStart + hooks.hitRadius(tgt)) {
          z.act = ZAct.SwipeWind; z.actTicks = T(ZOMBIE.swipeWindup);
          state.events.push({ type: 'zombie', what: 'claw', i, x: z.x, z: z.z });
          break;
        }
        // Shamble at them: straight when nothing's in the way, else round the cover on the nav grid.
        const seen = d < 1e-6 || rayToWorld(state.arena, z.x, z.z, dx / d, dz / d, d) >= d - 0.05;
        let gx = tgt.x, gz = tgt.z;
        if (!seen) {
          if (--z.nav <= 0) {
            const g = navGrid(state.arena);
            const w = steerAlong(g, null, flowFor(g, tgt.x, tgt.z), z.x, z.z, 4);
            if (w) { z.wx = w.x; z.wz = w.z; }
            z.nav = 8 + (i % 3);
          }
          gx = z.wx; gz = z.wz;
        } else z.nav = 0;
        const mx = gx - z.x, mz = gz - z.z, ml = dhypot(mx, mz);
        if (ml > 1e-4) {
          z.facing = turn(z.facing, datan2(mz, mx), 0.12);
          const v = Math.min(ml, ZOMBIE.speed / cfg.tickRate);
          z.x += dcos(z.facing) * v; z.z += dsin(z.facing) * v;
          resolveCircle(state.arena, z, ZOMBIE.radius);
        }
      }
    }
  }

  // They don't walk through each other, and players are shoved off them (touching never hurts).
  for (let i = 0; i < h.z.length; i++) {
    const a = h.z[i];
    if (!a.on || a.phase === 0) continue;
    for (let j = i + 1; j < h.z.length; j++) {
      const b = h.z[j];
      if (!b.on || b.phase === 0) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = dhypot(dx, dz), min = ZOMBIE.body * 2;
      if (d >= min || d < 1e-6) continue;
      const push = (min - d) / 2;
      a.x -= (dx / d) * push; a.z -= (dz / d) * push; b.x += (dx / d) * push; b.z += (dz / d) * push;
      resolveCircle(state.arena, a, ZOMBIE.radius); resolveCircle(state.arena, b, ZOMBIE.radius);
    }
    for (const o of state.players) {
      if (o.hp <= 0) continue;
      const dx = o.x - a.x, dz = o.z - a.z, d = dhypot(dx, dz), min = ZOMBIE.body + hooks.hitRadius(o);
      if (d >= min) continue;
      const ux = d > 1e-6 ? dx / d : dcos(a.facing + Math.PI / 2), uz = d > 1e-6 ? dz / d : dsin(a.facing + Math.PI / 2);
      o.x = a.x + ux * min; o.z = a.z + uz * min;
      hooks.settle(o);
    }
  }
  return false;
}

/** The nearest zombie a shot from (ox, oz) runs into: how far along, and which (Infinity, -1 for none). */
export function rayToZombies(state: GameState, ox: number, oz: number, dx: number, dz: number): { t: number; i: number } {
  let t = Infinity, i = -1;
  const zs = state.horde?.z;
  if (!zs) return { t, i };
  for (let k = 0; k < zs.length; k++) {
    if (!zs[k].on) continue;
    const d = rayToCircle(ox, oz, dx, dz, zs[k].x, zs[k].z, ZOMBIE.body);
    if (d < t) { t = d; i = k; }
  }
  return { t, i };
}

/**
 * On the Haunted Manor zombies are the only source of power-ups (yusef 2026-12-02). A kill drops
 * one cfg.zombieDropChance of the time, and never more than cfg.zombieDropDry kills in a row come up
 * empty (both cut 2026-12-02 when power-ups got rarer everywhere: were 35% and 3).
 */
function zombieDrop(state: GameState, cfg: Config, x: number, z: number) {
  const hd = state.horde;
  if (!hd || !state.arena.powerDrops) return;
  if (hd.dry >= cfg.zombieDropDry || nextRandom(state) < cfg.zombieDropChance) { if (dropPickup(state, cfg, x, z)) { hd.dry = 0; return; } }
  hd.dry++;
}

/** Zombie `i` is hit for `damage`: it flinches, and at 0 it goes down for good. */
export function hurtZombie(state: GameState, cfg: Config, i: number, damage: number, fromX: number, fromZ: number) {
  const z = state.horde?.z[i];
  if (!z || !z.on || damage <= 0) return;
  z.hp -= damage;
  if (z.hp <= 0) {
    state.events.push({ type: 'zombie', what: 'die', i, x: z.x, z: z.z, fromX, fromZ });
    z.on = 0;
    zombieDrop(state, cfg, z.x, z.z);
    return;
  }
  state.events.push({ type: 'zombie', what: 'hit', i, x: z.x, z: z.z, fromX, fromZ });
  if (z.phase === 1) { z.act = ZAct.Stagger; z.actTicks = Math.round(ZOMBIE.stagger * cfg.tickRate); }
}

/** Every zombie within `r` of (x, z) takes `damage` (a grenade's blast). */
export function blastZombies(state: GameState, cfg: Config, x: number, z: number, r: number, damage: number) {
  state.horde?.z.forEach((zz, i) => { if (zz.on && dhypot(zz.x - x, zz.z - z) < r + ZOMBIE.body) hurtZombie(state, cfg, i, damage, x, z); });
}
