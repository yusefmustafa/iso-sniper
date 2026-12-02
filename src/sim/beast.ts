import type { Config } from '../config';
import { flowTo, navGrid, steerAlong, type NavGrid } from '../bot/nav';
import { rayToCircle, rayToWorld, resolveCircle } from './arena';
import { datan2, dcos, dhypot, dsin } from './dmath';
import type { BeastState, GameState, PlayerState } from './types';

/**
 * The Lab's creature (yusef 2026-12-02). It floats in the containment tank in the middle of the
 * map. Halfway through the game the glass cracks, the alarms go and it breaks out, then hunts
 * whoever is nearest for the rest of the game:
 *
 *   - It runs at medium speed: faster than a walk, slower than a sprint, so you can get away.
 *   - Close and in sight, it rears up and charges in a straight line (the rear-up is the tell).
 *   - Further out, it heaves and spits a glob of acid that lands like a grenade (same marker, same
 *     blast, its own green look): the grenade logic with nobody as the owner.
 *   - Touching it doesn't hurt (yusef 2026-12-02): it shoves you off. It has to hit you: up close it
 *     raises its claw (the tell) and swipes in front of it; a charge that runs into you hits too. A hit
 *     kills, as the map (an environment death: no kill, -1 in Blitz).
 *   - It can be killed (yusef 2026-12-02): shots stop on it, hurt it and stagger it. Its health is set
 *     when it gets out, from the time left and the number of players. When it dies it blows up and
 *     everyone inside BEAST.blast dies on the spot (as the map: -1 in Blitz each).
 *
 * Everything here is deterministic (it runs in the rollback sim): fixed-step math, the bots' nav
 * grid for finding its way around cover, no randomness but the match seed.
 */

export const BEAST = {
  radius: 0.7, // against cover and walls (it squeezes through any walkway)
  body: 1.1, // what touches players and stops shots (30% bigger, yusef 2026-12-02 evening)
  speed: 4.5, // m/s: walk 4.7, sprint 9.5 (was 6, then 5; yusef 2026-12-02: a bit overpowered, then 10% slower)
  crackTime: 2.5, // the glass going, before it gets out
  leapTime: 0.45, // out over the tank's rim
  retarget: 1, // seconds between picks of who to hunt
  chargeRange: 5, chargeWindup: 0.5, chargeTime: 0.5, chargeSpeed: 10, chargeRecover: 0.6, chargeCooldown: 6,
  // It spends more time throwing up than running (yusef 2026-12-02): volleys of globs, a short breather between.
  spitMin: 3, spitMax: 16, spitWindup: 0.6, spitVolley: 3, spitGap: 0.45, spitCooldown: 1.6, spitSlow: 1.4, // acid flies 1.4x as long as a grenade over the same distance
  // Health: a bullet 1, a grenade 2, a Rail Gun beam 3. About one hit per second from every player
  // over a quarter of the time left, so a lobby that turns on it gets it down with time to spare.
  hpPerPlayerSecond: 1 / 4, hpMin: 8, hpMax: 40, blast: 4.5, // the death blast (a medium radius: 2.5x a grenade's)
  // The swipe: starts when you're this close past its body, lands after the wind-up on everyone in
  // front of it (within reach past its body, inside the arc).
  swipeStart: 0.9, swipeReach: 1.5, swipeArc: (70 * Math.PI) / 180, swipeWindup: 0.4, swipeRecover: 0.45,
  stagger: 0.35, railStagger: 1.2, feed: 0.8, // after a kill it stops a moment over the body
  /** When the tank breaks: half the Blitz clock, 25 s into an HP round, 12 s into practice. */
  breakAt: (s: GameState, cfg: Config) => Math.round(
    s.sandbox ? 12 * cfg.tickRate : s.blitz ? (s.rules.minutes * 60 * cfg.tickRate) / 2 : 25 * cfg.tickRate),
};

/** What it's doing. */
export const Act = { None: 0, Leap: 1, ChargeWind: 2, Charge: 3, Recover: 4, SpitWind: 5, Stagger: 6, Feed: 7, SwipeWind: 8 } as const;

export const newBeast = (x: number, z: number): BeastState => ({
  phase: 0, t: 0, x, z, facing: Math.PI / 2, target: -1, retarget: 0, act: Act.None, actTicks: 0,
  dirX: 1, dirZ: 0, aimX: 0, aimZ: 0, chargeCd: 0, spitCd: 0, volley: 0, hp: 0, hpMax: 0, wx: x, wz: z, nav: 0,
});

export const beastLoose = (s: GameState) => !!s.beast && s.beast.phase === 2;

/** The sim's own pieces the creature needs (passed in, so this file doesn't import sim.ts). */
export interface BeastHooks {
  /** Kill `o` as the map. True when that ended the round or match. */
  kill(o: PlayerState): boolean;
  /** Spit acid from (ox, oz) to land on (tx, tz). */
  spit(ox: number, oz: number, tx: number, tz: number): void;
  hitRadius(o: PlayerState): number;
  /** Put `o` back out of any cover it was shoved into. */
  settle(o: PlayerState): void;
}

// Flow fields toward a cell, shared across ticks and rollbacks (they only depend on the map).
const flows = new WeakMap<NavGrid, Map<number, Float32Array>>();
export function flowFor(g: NavGrid, x: number, z: number): Float32Array {
  let m = flows.get(g);
  if (!m) { m = new Map(); flows.set(g, m); }
  const i = Math.max(0, Math.min(g.nx - 1, Math.round((x - g.x0) / g.cell)));
  const j = Math.max(0, Math.min(g.nz - 1, Math.round((z - g.z0) / g.cell)));
  const k = j * g.nx + i;
  let f = m.get(k);
  if (!f) {
    if (m.size > 64) m.delete(m.keys().next().value!);
    f = flowTo(g, null, g.x0 + i * g.cell, g.z0 + j * g.cell);
    m.set(k, f);
  }
  return f;
}

export const huntable = (o: PlayerState) => o.hp > 0 && o.invulnTicks === 0;

/** One tick of the creature. True when it ended the round or match (a kill). */
export function tickBeast(state: GameState, cfg: Config, hooks: BeastHooks): boolean {
  const b = state.beast;
  if (!b) return false;
  const T = (sec: number) => Math.round(sec * cfg.tickRate);
  b.t++;
  if (b.chargeCd > 0) b.chargeCd--;
  if (b.spitCd > 0) b.spitCd--;
  if (b.phase === 3) return false; // blown up: gone for the rest of the round
  if (b.phase === 0) {
    if (b.t >= BEAST.breakAt(state, cfg)) {
      b.phase = 1; b.t = 0;
      state.events.push({ type: 'beast', what: 'crack', x: b.x, z: b.z });
    }
    return false;
  }
  if (b.phase === 1) {
    if (b.t < T(BEAST.crackTime)) return false;
    // Out: over the rim toward whoever is nearest.
    b.phase = 2; b.t = 0;
    const q = nearest(state, b.x, b.z);
    const a = q ? datan2(q.z - b.z, q.x - b.x) : b.facing;
    const tank = state.arena.boxes.find((k) => k.kind === 'tank');
    const out = (tank ? Math.max(tank.w, tank.d) / 2 : 0) + BEAST.radius + 0.2;
    b.aimX = b.x + dcos(a) * out; b.aimZ = b.z + dsin(a) * out;
    b.dirX = b.x; b.dirZ = b.z; // where the leap starts
    b.facing = a;
    b.act = Act.Leap; b.actTicks = T(BEAST.leapTime);
    b.chargeCd = T(1); b.spitCd = T(1.5);
    b.hp = b.hpMax = beastHealth(state, cfg);
    state.events.push({ type: 'beast', what: 'loose', x: b.x, z: b.z });
    return false;
  }

  // Loose.
  if (b.hpMax > 0 && b.hp <= 0) return blowUp(state, b, hooks);
  if (b.act === Act.Leap) {
    const n = T(BEAST.leapTime), u = 1 - (b.actTicks - 1) / n;
    b.x = b.dirX + (b.aimX - b.dirX) * u; b.z = b.dirZ + (b.aimZ - b.dirZ) * u;
    if (--b.actTicks <= 0) { b.act = Act.None; resolveCircle(state.arena, b, BEAST.radius); }
    return false;
  }

  // Who to hunt.
  const cur = b.target >= 0 ? state.players[b.target] : undefined;
  if (--b.retarget <= 0 || !cur || !huntable(cur)) {
    const q = nearest(state, b.x, b.z);
    b.target = q ? q.id : -1;
    b.retarget = T(BEAST.retarget);
  }
  const tgt = b.target >= 0 ? state.players[b.target] : undefined;

  switch (b.act) {
    case Act.Stagger: case Act.Feed: case Act.Recover:
      if (--b.actTicks <= 0) {
        b.act = Act.None;
        // Mid-volley: heave again straight away, wherever they are now.
        if (b.volley > 0 && tgt) { b.act = Act.SpitWind; b.actTicks = T(BEAST.spitGap); b.aimX = tgt.x; b.aimZ = tgt.z; state.events.push({ type: 'beast', what: 'heave', x: b.x, z: b.z }); }
      }
      break;
    case Act.ChargeWind:
      // Rearing up: it turns to follow you until the moment it goes.
      if (tgt) { b.facing = turn(b.facing, datan2(tgt.z - b.z, tgt.x - b.x), 0.12); }
      if (--b.actTicks <= 0) {
        b.dirX = dcos(b.facing); b.dirZ = dsin(b.facing);
        b.act = Act.Charge; b.actTicks = T(BEAST.chargeTime);
        state.events.push({ type: 'beast', what: 'charge', x: b.x, z: b.z });
      }
      break;
    case Act.Charge: {
      const v = BEAST.chargeSpeed / cfg.tickRate;
      const ex = b.x + b.dirX * v, ez = b.z + b.dirZ * v;
      b.x = ex; b.z = ez;
      resolveCircle(state.arena, b, BEAST.radius);
      const blocked = dhypot(b.x - ex, b.z - ez) > v * 0.5; // slammed into cover or a wall
      if (blocked) state.events.push({ type: 'beast', what: 'slam', x: b.x, z: b.z });
      if (--b.actTicks <= 0 || blocked) { b.act = Act.Recover; b.actTicks = T(BEAST.chargeRecover); b.chargeCd = T(BEAST.chargeCooldown); }
      break;
    }
    case Act.SwipeWind:
      // Claw up: it tracks you a little, then brings it down across its front.
      if (tgt) b.facing = turn(b.facing, datan2(tgt.z - b.z, tgt.x - b.x), 0.08);
      if (--b.actTicks <= 0) {
        state.events.push({ type: 'beast', what: 'swipe', x: b.x + dcos(b.facing) * BEAST.body, z: b.z + dsin(b.facing) * BEAST.body });
        b.act = Act.Recover; b.actTicks = T(BEAST.swipeRecover);
        for (const o of state.players) {
          if (!huntable(o)) continue;
          const dx = o.x - b.x, dz = o.z - b.z, d = dhypot(dx, dz);
          if (d >= BEAST.body + BEAST.swipeReach + hooks.hitRadius(o)) continue;
          let off = datan2(dz, dx) - b.facing;
          while (off > Math.PI) off -= 2 * Math.PI;
          while (off < -Math.PI) off += 2 * Math.PI;
          if (d > BEAST.body && Math.abs(off) > BEAST.swipeArc) continue; // beside or behind it (pressed right up against it always counts)
          state.events.push({ type: 'beast', what: 'maul', x: o.x, z: o.z });
          b.act = Act.Feed; b.actTicks = T(BEAST.feed); b.retarget = 0;
          if (hooks.kill(o)) return true;
        }
      }
      break;
    case Act.SpitWind:
      if (tgt) { b.facing = turn(b.facing, datan2(tgt.z - b.z, tgt.x - b.x), 0.15); b.aimX = tgt.x; b.aimZ = tgt.z; }
      if (--b.actTicks <= 0) {
        const ox = b.x + dcos(b.facing) * 1.2, oz = b.z + dsin(b.facing) * 1.2;
        hooks.spit(ox, oz, b.aimX, b.aimZ);
        state.events.push({ type: 'beast', what: 'spit', x: ox, z: oz });
        b.act = Act.Recover; b.actTicks = T(0.3);
        if (--b.volley <= 0) { b.volley = 0; b.spitCd = T(BEAST.spitCooldown); }
      }
      break;
    default: {
      if (!tgt) break;
      const dx = tgt.x - b.x, dz = tgt.z - b.z, d = dhypot(dx, dz);
      const seen = d < 1e-6 || rayToWorld(state.arena, b.x, b.z, dx / d, dz / d, d) >= d - 0.05;
      // Close enough to claw: swipe. Else acid first; it only charges when you're near and it can't spit yet.
      if (d < BEAST.body + BEAST.swipeStart + hooks.hitRadius(tgt)) {
        b.act = Act.SwipeWind; b.actTicks = T(BEAST.swipeWindup); b.volley = 0;
        state.events.push({ type: 'beast', what: 'claw', x: b.x, z: b.z });
        break;
      }
      if (d > BEAST.spitMin && d < BEAST.spitMax && b.spitCd <= 0) {
        b.act = Act.SpitWind; b.actTicks = T(BEAST.spitWindup); b.aimX = tgt.x; b.aimZ = tgt.z; b.volley = BEAST.spitVolley;
        state.events.push({ type: 'beast', what: 'heave', x: b.x, z: b.z });
        break;
      }
      if (seen && d < BEAST.chargeRange && b.chargeCd <= 0) {
        b.act = Act.ChargeWind; b.actTicks = T(BEAST.chargeWindup);
        state.events.push({ type: 'beast', what: 'rear', x: b.x, z: b.z });
        break;
      }
      // Run at them: straight when nothing is in the way, else along the nav grid around the cover.
      let gx = tgt.x, gz = tgt.z;
      if (!seen) {
        if (--b.nav <= 0) {
          const g = navGrid(state.arena);
          const w = steerAlong(g, null, flowFor(g, tgt.x, tgt.z), b.x, b.z, 4);
          if (w) { b.wx = w.x; b.wz = w.z; }
          b.nav = 6;
        }
        gx = b.wx; gz = b.wz;
      } else b.nav = 0;
      const mx = gx - b.x, mz = gz - b.z, ml = dhypot(mx, mz);
      if (ml > 1e-4) {
        b.facing = turn(b.facing, datan2(mz, mx), 0.2);
        const v = Math.min(ml, BEAST.speed / cfg.tickRate);
        b.x += (mx / ml) * v; b.z += (mz / ml) * v;
        resolveCircle(state.arena, b, BEAST.radius);
      }
    }
  }

  // Touching it doesn't hurt: you're shoved out of its body. Only a charge running into you hits.
  for (const o of state.players) {
    if (o.hp <= 0) continue;
    const dx = o.x - b.x, dz = o.z - b.z, d = dhypot(dx, dz), min = BEAST.body + hooks.hitRadius(o);
    if (d >= min) continue;
    if (b.act === Act.Charge && huntable(o)) {
      state.events.push({ type: 'beast', what: 'maul', x: o.x, z: o.z });
      b.retarget = 0;
      if (hooks.kill(o)) return true;
      continue;
    }
    const ux = d > 1e-6 ? dx / d : dcos(b.facing + Math.PI / 2), uz = d > 1e-6 ? dz / d : dsin(b.facing + Math.PI / 2);
    o.x = b.x + ux * min; o.z = b.z + uz * min;
    hooks.settle(o);
  }
  return false;
}

/** The nearest player it can go for (alive, not protected), lowest slot on a tie. */
function nearest(state: GameState, x: number, z: number): PlayerState | undefined {
  let best: PlayerState | undefined, bd = Infinity;
  for (const o of state.players) {
    if (!huntable(o)) continue;
    const d = (o.x - x) * (o.x - x) + (o.z - z) * (o.z - z);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

/** Turn `a` toward `to` by at most `max` radians. */
export function turn(a: number, to: number, max: number): number {
  let d = to - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + Math.max(-max, Math.min(max, d));
}

/** How far along a shot from (ox, oz) the creature stops it, or Infinity. Only once it's out. */
export function rayToBeast(state: GameState, ox: number, oz: number, dx: number, dz: number): number {
  const b = state.beast;
  if (!b || b.phase !== 2) return Infinity;
  return rayToCircle(ox, oz, dx, dz, b.x, b.z, BEAST.body);
}

/** Its health once out: from the seconds left (half the Blitz clock; 30 otherwise) and the players. */
export function beastHealth(state: GameState, cfg: Config): number {
  void cfg;
  if (state.sandbox) return 12; // Practice: about 12 s of steady hits
  const left = state.blitz ? (state.rules.minutes * 60) / 2 : 30;
  return Math.max(BEAST.hpMin, Math.min(BEAST.hpMax, Math.round(left * state.players.length * BEAST.hpPerPlayerSecond)));
}

/** It dies: it bursts, and everyone inside the blast dies at once (shields and spawn cover don't help). */
function blowUp(state: GameState, b: BeastState, hooks: BeastHooks): boolean {
  b.phase = 3; b.t = 0; b.act = Act.None; b.volley = 0;
  state.events.push({ type: 'beast', what: 'boom', x: b.x, z: b.z });
  for (const o of state.players) {
    if (o.hp <= 0) continue;
    if (dhypot(o.x - b.x, o.z - b.z) >= BEAST.blast + hooks.hitRadius(o)) continue;
    o.invulnTicks = 0; o.shield = 0;
    if (hooks.kill(o)) return true;
  }
  return false;
}

/** A shot or blast struck it: it's hurt and flinches (a Rail Gun beam rocks it longer). A charge isn't stopped. */
export function staggerBeast(state: GameState, cfg: Config, rail: boolean, fromX: number, fromZ: number, damage = rail ? 3 : 1) {
  const b = state.beast;
  if (!b || b.phase !== 2 || b.act === Act.Leap || damage <= 0) return;
  b.hp = Math.max(0, b.hp - damage);
  state.events.push({ type: 'beast', what: 'hit', x: b.x, z: b.z, fromX, fromZ });
  if (b.act === Act.Charge && !rail) return;
  const n = Math.round((rail ? BEAST.railStagger : BEAST.stagger) * cfg.tickRate);
  b.actTicks = b.act === Act.Stagger ? Math.max(b.actTicks, n) : n;
  b.act = Act.Stagger;
}
