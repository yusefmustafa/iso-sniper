import type { Config } from '../config';
import { flowTo, navGrid, steerAlong, type NavGrid } from '../bot/nav';
import { rayToCircle, rayToWorld, resolveCircle } from './arena';
import { datan2, dcos, dhypot, dsin } from './dmath';
import type { BeastState, GameState, PlayerState } from './types';

/**
 * The Experiment: the creature in the Experiment map's tank (yusef 2026-12-02, made a boss 2026-12-05).
 * It floats in the containment tank. Halfway through the game the glass cracks, the alarms go and it
 * breaks out, and the game becomes a boss fight (yusef 2026-12-05):
 *
 *   - "New Objective: Kill the Experiment": while it's out (from the crack on) players can't hurt each
 *     other at all (teams.ts allies(): everyone is on one side) and the Blitz clock stops. Both come
 *     back the moment it dies. It comes out once a game.
 *   - Its health scales with the players: about 45 s of the whole lobby shooting it (beastHealth).
 *   - It hurls itself at players: it crouches (the tell, with its landing ring on the floor that follows
 *     you), then flies at that spot and slams down. Anyone inside the ring when it lands dies (a roll's
 *     i-frames dodge it, like a blast).
 *   - It spits at everyone: a heave, then a glob of acid at every player in reach at once (grenade
 *     logic with nobody as the owner), twice a volley.
 *   - Up close it raises its claw (the tell) and swipes in front of it. Touching it only shoves you.
 *   - Its hits kill as the map (an environment death: no kill, -1 in Blitz, as before).
 *   - It doesn't blow up when it dies any more: it collapses, and every player gets a random power-up
 *     (anyone down at that moment gets theirs when they're back).
 *
 * Everything here is deterministic (it runs in the rollback sim): fixed-step math, the bots' nav
 * grid for finding its way around cover, no randomness but the match seed.
 */

export const BEAST = {
  radius: 0.7, // against cover and walls (it squeezes through any walkway)
  body: 1.1, // what touches players and stops shots (30% bigger, yusef 2026-12-02 evening)
  speed: 5, // m/s (5.75 enraged): was 4.5 until the boss got harder (yusef 2026-12-05); walk 4.7, sprint 9.5 (was 6, then 5; yusef 2026-12-02: a bit overpowered, then 10% slower)
  crackTime: 2.5, // the glass going, before it gets out
  leapTime: 0.45, // out over the tank's rim
  retarget: 1, // seconds between picks of who to hunt
  // The pounce (yusef 2026-12-05: "hurls itself towards players"): a crouch with its landing ring on the
  // floor following you, then a flight to where the ring was, and a slam that kills inside the ring.
  pounceMin: 3.5, pounceRange: 14, pounceWindup: 0.7, pounceTime: 0.6, pounceRadius: 1.8, pounceRecover: 0.55, pounceCooldown: 2.6, pounceLock: 0.3,
  // Spitting at everyone (yusef 2026-12-05): each heave sends one glob at every player in reach.
  spitMin: 3, spitMax: 22, spitWindup: 0.6, spitVolley: 2, spitGap: 0.6, spitCooldown: 3.2, // 2 heaves, 3.2 s apart (yusef 2026-12-05: "the vomit phase shoots a lot"; was 3 and 2.6)
  spitSlow: 1.4, // acid flies 1.4x as long as a grenade over the same distance
  // Health: a bullet 1, a grenade 2, a Rail Gun beam 3. hpPerPlayer for each player in the game: about
  // 45 s of the lobby shooting it (yusef 2026-12-05; tools/boss-ttk measures it with bots). Practice: one player.
  // yusef 2026-12-05 playtest: harder but shorter ("went on too long" with him and a bot): 16 -> 11 per
  // player, and it enrages at half health (rage: faster, attacks come rate x as often).
  hpPerPlayer: 11, hpPractice: 11, rageSpeed: 1.15, rate: 0.7,
  // The swipe: starts when you're this close past its body, lands after the wind-up on everyone in
  // front of it (within reach past its body, inside the arc).
  swipeStart: 0.9, swipeReach: 1.5, swipeArc: (70 * Math.PI) / 180, swipeWindup: 0.4, swipeRecover: 0.45,
  // A boss doesn't flinch at every bullet (four players would keep it stunned): only a Rail Gun beam rocks it.
  railStagger: 1.2, feed: 0.8, // after a kill it stops a moment over the body
  // Its death (yusef 2026-12-05): the game freezes and everyone watches it blow up, the camera on it
  // (deathBurst s in, it bursts; deathCam s in, the camera heads back), then deathFreeze s in, a
  // "The fight continues in" 3-2-1 SNIPE! countdown (the game's own countdown) and play goes on.
  deathBurst: 0.45, deathCam: 1.9, deathFreeze: 2.5,
  /** When the tank breaks: half the Blitz clock, 25 s into an HP round, 12 s into practice. */
  breakAt: (s: GameState, cfg: Config) => Math.round(
    s.sandbox ? 12 * cfg.tickRate : s.blitz ? (s.rules.minutes * 60 * cfg.tickRate) / 2 : 25 * cfg.tickRate),
};

/** What it's doing. */
export const Act = { None: 0, Leap: 1, PounceWind: 2, Pounce: 3, Recover: 4, SpitWind: 5, Stagger: 6, Feed: 7, SwipeWind: 8 } as const;

export const newBeast = (x: number, z: number): BeastState => ({
  phase: 0, t: 0, x, z, facing: Math.PI / 2, target: -1, retarget: 0, act: Act.None, actTicks: 0,
  dirX: 1, dirZ: 0, aimX: 0, aimZ: 0, chargeCd: 0, spitCd: 0, volley: 0, hp: 0, hpMax: 0, wx: x, wz: z, nav: 0, owed: 0,
});

export const beastLoose = (s: GameState) => !!s.beast && s.beast.phase === 2;

/** Its death freeze: everything holds still while it blows up (sim.ts step). */
export const deathFrozen = (s: Pick<GameState, 'beast'>, cfg: Config) => !!s.beast && s.beast.phase === 3 && s.beast.t < Math.round(BEAST.deathFreeze * cfg.tickRate);

/** The boss fight is on: from the glass cracking until it dies. No player hurts another, the Blitz clock stops. */
export const bossFight = (s: Pick<GameState, 'beast'>) => !!s.beast && (s.beast.phase === 1 || s.beast.phase === 2);

/** The sim's own pieces the creature needs (passed in, so this file doesn't import sim.ts). */
export interface BeastHooks {
  /** Kill `o` as the map ('pounce': crushed by its landing, else mauled). True when that ended the round or match. */
  kill(o: PlayerState, cause?: 'pounce'): boolean;
  /** Spit acid from (ox, oz) to land on (tx, tz). */
  spit(ox: number, oz: number, tx: number, tz: number): void;
  hitRadius(o: PlayerState): number;
  /** Put `o` back out of any cover it was shoved into. */
  settle(o: PlayerState): void;
  /** In a roll's i-frames (dodges the pounce's slam, like a blast). */
  dodging(o: PlayerState): boolean;
  /** It died: give `o` a random power-up. */
  reward(o: PlayerState): void;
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
  if (b.phase === 3) {
    // Dead. Anyone who was down when it died gets their power-up once they're back.
    if (b.owed) for (const o of state.players) if (b.owed & (1 << o.id) && o.hp > 0) { b.owed &= ~(1 << o.id); hooks.reward(o); }
    return false;
  }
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
    b.chargeCd = T(2.5); b.spitCd = T(1.5);
    b.hp = b.hpMax = beastHealth(state, cfg);
    state.events.push({ type: 'beast', what: 'loose', x: b.x, z: b.z });
    return false;
  }

  // Loose.
  if (b.hpMax > 0 && b.hp <= 0) { die(state, b, hooks); return false; }
  if (b.act === Act.Leap || b.act === Act.Pounce) {
    // In the air: from (dirX, dirZ) to (aimX, aimZ).
    const n = T(b.act === Act.Leap ? BEAST.leapTime : BEAST.pounceTime), u = 1 - (b.actTicks - 1) / n;
    b.x = b.dirX + (b.aimX - b.dirX) * u; b.z = b.dirZ + (b.aimZ - b.dirZ) * u;
    if (--b.actTicks > 0) return false;
    resolveCircle(state.arena, b, BEAST.radius);
    if (b.act === Act.Leap) { b.act = Act.None; return false; }
    // The slam: everyone inside the ring dies (a roll's i-frames dodge it).
    b.act = Act.Recover; b.actTicks = T(BEAST.pounceRecover); b.chargeCd = T(BEAST.pounceCooldown * rage(b)); b.retarget = 0;
    state.events.push({ type: 'beast', what: 'land', x: b.aimX, z: b.aimZ });
    for (const o of state.players) {
      if (!huntable(o) || hooks.dodging(o)) continue;
      if (dhypot(o.x - b.aimX, o.z - b.aimZ) >= BEAST.pounceRadius + hooks.hitRadius(o)) continue;
      state.events.push({ type: 'beast', what: 'maul', x: o.x, z: o.z });
      if (hooks.kill(o, 'pounce')) return true;
    }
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
        // Mid-volley: heave again.
        if (b.volley > 0 && inReach(state, b).length) { b.act = Act.SpitWind; b.actTicks = T(BEAST.spitGap); state.events.push({ type: 'beast', what: 'heave', x: b.x, z: b.z }); }
      }
      break;
    case Act.PounceWind:
      // Crouched to spring: the landing ring follows you, out to its reach, then holds still for pounceLock before it goes.
      if (tgt && huntable(tgt) && b.actTicks > T(BEAST.pounceLock)) {
        b.facing = turn(b.facing, datan2(tgt.z - b.z, tgt.x - b.x), 0.15);
        const k = 0.25; // the ring trails you: keep moving and it lands behind you
        let ax = b.aimX + (tgt.x - b.aimX) * k, az = b.aimZ + (tgt.z - b.aimZ) * k;
        const dx = ax - b.x, dz = az - b.z, d = dhypot(dx, dz);
        if (d > BEAST.pounceRange) { ax = b.x + (dx / d) * BEAST.pounceRange; az = b.z + (dz / d) * BEAST.pounceRange; }
        b.aimX = ax; b.aimZ = az;
      }
      if (--b.actTicks <= 0) {
        b.dirX = b.x; b.dirZ = b.z; // where the flight starts
        b.facing = datan2(b.aimZ - b.z, b.aimX - b.x);
        b.act = Act.Pounce; b.actTicks = T(BEAST.pounceTime);
        state.events.push({ type: 'beast', what: 'pounce', x: b.x, z: b.z, fromX: b.aimX, fromZ: b.aimZ });
      }
      break;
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
      if (tgt) b.facing = turn(b.facing, datan2(tgt.z - b.z, tgt.x - b.x), 0.15);
      if (--b.actTicks <= 0) {
        // One glob at every player in reach, all at once.
        for (const o of inReach(state, b)) {
          const a = datan2(o.z - b.z, o.x - b.x);
          const ox = b.x + dcos(a) * 1.2, oz = b.z + dsin(a) * 1.2;
          hooks.spit(ox, oz, o.x, o.z);
        }
        state.events.push({ type: 'beast', what: 'spit', x: b.x + dcos(b.facing) * 1.2, z: b.z + dsin(b.facing) * 1.2 });
        b.act = Act.Recover; b.actTicks = T(0.3);
        if (--b.volley <= 0) { b.volley = 0; b.spitCd = T(BEAST.spitCooldown * rage(b)); }
      }
      break;
    default: {
      if (!tgt) break;
      const dx = tgt.x - b.x, dz = tgt.z - b.z, d = dhypot(dx, dz);
      const seen = d < 1e-6 || rayToWorld(state.arena, b.x, b.z, dx / d, dz / d, d) >= d - 0.05;
      // Close enough to claw: swipe. Else spit at everyone, else hurl itself at the one it's hunting.
      if (d < BEAST.body + BEAST.swipeStart + hooks.hitRadius(tgt)) {
        b.act = Act.SwipeWind; b.actTicks = T(BEAST.swipeWindup); b.volley = 0;
        state.events.push({ type: 'beast', what: 'claw', x: b.x, z: b.z });
        break;
      }
      if (b.spitCd <= 0 && inReach(state, b).length) {
        b.act = Act.SpitWind; b.actTicks = T(BEAST.spitWindup); b.volley = BEAST.spitVolley;
        state.events.push({ type: 'beast', what: 'heave', x: b.x, z: b.z });
        break;
      }
      if (d > BEAST.pounceMin && d < BEAST.pounceRange + 3 && b.chargeCd <= 0) {
        b.act = Act.PounceWind; b.actTicks = T(BEAST.pounceWindup);
        b.aimX = tgt.x; b.aimZ = tgt.z;
        if (d > BEAST.pounceRange) { b.aimX = b.x + (dx / d) * BEAST.pounceRange; b.aimZ = b.z + (dz / d) * BEAST.pounceRange; }
        state.events.push({ type: 'beast', what: 'rear', x: b.x, z: b.z, fromX: b.aimX, fromZ: b.aimZ });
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
        const v = Math.min(ml, (BEAST.speed * (rage(b) < 1 ? BEAST.rageSpeed : 1)) / cfg.tickRate);
        b.x += (mx / ml) * v; b.z += (mz / ml) * v;
        resolveCircle(state.arena, b, BEAST.radius);
      }
    }
  }

  // Touching it doesn't hurt: you're shoved out of its body.
  for (const o of state.players) {
    if (o.hp <= 0) continue;
    const dx = o.x - b.x, dz = o.z - b.z, d = dhypot(dx, dz), min = BEAST.body + hooks.hitRadius(o);
    if (d >= min) continue;
    const ux = d > 1e-6 ? dx / d : dcos(b.facing + Math.PI / 2), uz = d > 1e-6 ? dz / d : dsin(b.facing + Math.PI / 2);
    o.x = b.x + ux * min; o.z = b.z + uz * min;
    hooks.settle(o);
  }
  return false;
}

/** Enraged (under half health): its cooldowns times BEAST.rate, else 1. */
export const rage = (b: BeastState) => (b.hpMax > 0 && b.hp * 2 < b.hpMax ? BEAST.rate : 1);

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

/** Everyone it can spit at: alive, not protected, between spitMin and spitMax away (through cover: acid arcs over it). */
function inReach(state: GameState, b: BeastState): PlayerState[] {
  return state.players.filter((o) => {
    if (!huntable(o)) return false;
    const d = dhypot(o.x - b.x, o.z - b.z);
    return d > BEAST.spitMin && d < BEAST.spitMax;
  });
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

/** Its health once out: hpPerPlayer for each player in the game (2p 22, 3p 33, 4p 44, 5p 55, 6p 66). */
export function beastHealth(state: GameState, cfg: Config): number {
  void cfg;
  if (state.sandbox) return BEAST.hpPractice;
  return BEAST.hpPerPlayer * state.players.length;
}

/** It dies: the death freeze starts (it bursts, look only) and every player is owed a random power-up. */
function die(state: GameState, b: BeastState, hooks: BeastHooks) {
  b.phase = 3; b.t = 0; b.act = Act.None; b.volley = 0;
  state.events.push({ type: 'beast', what: 'die', x: b.x, z: b.z });
  // The power-ups come once its death freeze is over, as the 3-2-1 starts (yusef 2026-12-05; sim.ts resumeAfterBoss).
  b.owed = 0;
  for (const o of state.players) if (!o.dummy) b.owed |= 1 << o.id;
  void hooks;
}

/** A shot or blast struck it: it's hurt. Only a Rail Gun beam rocks it (and cancels a pounce or a swipe it's winding up). */
export function staggerBeast(state: GameState, cfg: Config, rail: boolean, fromX: number, fromZ: number, damage = rail ? 3 : 1) {
  const b = state.beast;
  if (!b || b.phase !== 2 || b.act === Act.Leap || damage <= 0) return;
  b.hp = Math.max(0, b.hp - damage);
  state.events.push({ type: 'beast', what: 'hit', x: b.x, z: b.z, fromX, fromZ });
  if (!rail || b.act === Act.Pounce) return;
  const n = Math.round(BEAST.railStagger * cfg.tickRate);
  b.actTicks = b.act === Act.Stagger ? Math.max(b.actTicks, n) : n;
  b.act = Act.Stagger;
  b.volley = 0;
}
