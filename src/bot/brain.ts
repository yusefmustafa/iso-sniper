import { allies } from '../sim/teams';
import { Act, BEAST, bossFight } from '../sim/beast';
import { config as defaultConfig, type Config } from '../config';
import { BRUSH_SEE, concealed, moverAt, moverMoving, rayToWorld } from '../sim/arena';
import { rayToBalls } from '../sim/pool';
import { hazardClock, laserLines, roundTick } from '../sim/hazards';
import { HEIST_LASER, laserAt } from '../sim/maps';
import { EightBot } from './eightball';
import { riftAlong, riftDist, riftLine, riftSide, tornadoAt, tornadoLive } from '../sim/tornado';
import { emptyMask, flowTo, markBox, markSegment, navGrid, steerAlong, walkable, type NavGrid } from './nav';
import { aimThrough, attackRadius, grenadeFlightTicks, rocketTarget, gunUp, hitRadius, holdsRailGun, isCharged, shotMods, shotOrigin, shotPath } from '../sim/sim';
import { POWERUP_CATEGORY, POWERUP_FIELD, emptyCommand, type Command, type GameState, type Pickup, type PlayerState, type PowerupKind } from '../sim/types';

/**
 * A scripted opponent. It reads the game state each tick and returns a Command,
 * exactly like a keyboard or controller would, so it plays through the real
 * input path (and online, through the real netcode). It never touches the sim.
 *
 * It is not deterministic and doesn't need to be: its commands are inputs,
 * which the netcode sends to the other player like any human's.
 *
 * What it knows about (2026-12-01):
 *   - finds its way around cover on a walking grid (bot/nav.ts)
 *   - goes for power-ups it can reach before anyone else, and uses each one its own way:
 *     Grenade Launcher lobs at where they'll be (over cover too), Rail Gun kneels and fires through cover, Ricochet banks shots
 *     off walls at someone out of sight, Tripwire strings a fence across the way to it, Shield plays
 *     bolder, Phase blinks to dodge and to close in
 *   - stays clear of enemy tripwires and Rail Gun trails, and of anything that moves on the map
 *     (cars, buggies, horses, the bull), which kills
 *   - rolls out of the line of a Rail Gun that is charging or winding up at it
 *   - gets out from under incoming grenades (walks out of the marker, or rolls when it's close),
 *     and doesn't waste shots on anyone protected
 *   - hip-fires up close when someone is on top of it
 */

export type BotLevel = 'easy' | 'normal' | 'hard';

interface Skill {
  reaction: number; // seconds before it starts aiming at a newly visible target
  aimTime: [number, number]; // seconds of focus before a normal shot
  aimError: number; // radians of aim error when focus starts; it settles toward 0
  settle: number; // seconds for the aim error to halve
  dodge: number; // chance per second to roll when the opponent's laser is on it
  turnRate: number; // radians per second the aim can swing
  railDodge: number; // chance per second to roll out of a Rail Gun's line while it winds up at it
  hipRange: number; // meters: inside this it hip-fires at someone who is a threat
  wallbang: number; // chance it uses a Rail Gun on someone it can't see (through cover)
  bank: boolean; // looks for Ricochet bank shots
  hazardSense: number; // seconds ahead it sees a vehicle coming
  railAware: number; // chance it notices a Rail Gun lined up on it (then it steps out of the line)
  grenadeAware: number; // chance it notices a grenade coming down on it (then it gets out of the marker)
  grenadeError: number; // meters: how far off its lobs land (random, each throw)
  grenadeLead: number; // 0..1: how much it leads a moving target with a grenade
}

const SKILLS: Record<BotLevel, Skill> = {
  easy: { reaction: 0.45, aimTime: [0.7, 1.3], aimError: 0.12, settle: 0.45, dodge: 0.6, turnRate: 5, railDodge: 0.8, hipRange: 0, wallbang: 0, bank: false, hazardSense: 0.45, railAware: 0.3, grenadeAware: 0.5, grenadeError: 1.6, grenadeLead: 0.3 },
  normal: { reaction: 0.28, aimTime: [0.45, 0.9], aimError: 0.08, settle: 0.3, dodge: 1.6, turnRate: 9, railDodge: 2, hipRange: 4, wallbang: 0.5, bank: true, hazardSense: 0.65, railAware: 0.6, grenadeAware: 0.85, grenadeError: 0.9, grenadeLead: 0.7 },
  hard: { reaction: 0.16, aimTime: [0.3, 0.6], aimError: 0.05, settle: 0.18, dodge: 3, turnRate: 16, railDodge: 4, hipRange: 6, wallbang: 1, bank: true, hazardSense: 0.8, railAware: 0.85, grenadeAware: 1, grenadeError: 0.45, grenadeLead: 1 },
};

/**
 * The tutorial's bots (yusef 2026-12-03: "nooby", they shoot at everyone but miss a lot): slow to react,
 * long shaky aims that barely settle, no hip fire, rarely dodge, no tricks.
 */
const NOOB: Skill = { reaction: 0.9, aimTime: [1.1, 1.9], aimError: 0.3, settle: 3, dodge: 0.15, turnRate: 3, railDodge: 0.2, hipRange: 0, wallbang: 0, bank: false, hazardSense: 0.3, railAware: 0.1, grenadeAware: 0.2, grenadeError: 2.5, grenadeLead: 0 };

/** What a power-up is worth to the bot (0..~1.2) before distance. */
const PICKUP_VALUE: Record<PowerupKind, number> = { railshot: 1.2, shield: 1.1, grenade: 1, phase: 0.7, ricochet: 0.6, tripwire: 0.6, fpsrail: 0, rocket: 1.2 };

type Plan = 'reposition' | 'aim' | 'bank' | 'fence';

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ENEMY_WIRE_MARGIN = 0.75; // how close (body center to wire) it lets itself get to an enemy wire

/** Closest distance between segments a-b and c-d. */
function segDist(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): number {
  const cross = (ux: number, uz: number, vx: number, vz: number) => ux * vz - uz * vx;
  const r = { x: bx - ax, z: bz - az }, s = { x: dx - cx, z: dz - cz };
  const den = cross(r.x, r.z, s.x, s.z);
  if (Math.abs(den) > 1e-9) {
    const t = cross(cx - ax, cz - az, s.x, s.z) / den, u = cross(cx - ax, cz - az, r.x, r.z) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
  }
  return Math.min(pointSeg(ax, az, cx, cz, dx, dz), pointSeg(bx, bz, cx, cz, dx, dz), pointSeg(cx, cz, ax, az, bx, bz), pointSeg(dx, dz, ax, az, bx, bz));
}

/** Distance from point p to segment a-b. */
function pointSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const lx = bx - ax, lz = bz - az, l2 = lx * lx + lz * lz;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * lx + (pz - az) * lz) / l2)) : 0;
  return Math.hypot(px - ax - lx * t, pz - az - lz * t);
}

/** A lethal line on the floor the bot must not touch: an enemy wire's formed part, or a Rail Gun trail. */
interface Line { ax: number; az: number; bx: number; bz: number }

/** Somewhere it must not be soon: where a vehicle will be (box grown by the body), `t` seconds from now. */
interface Danger { x: number; z: number; w: number; d: number; t: number; hx: number; hz: number }

export class BotBrain {
  readonly skill: Skill;
  private plan: Plan = 'reposition';
  private planT = 0; // seconds in the current plan
  private aimFor = 0; // seconds of focus this shot wants
  private err = 0; // current aim error, radians
  private aim = 0; // where the bot's "hand" is pointing
  private seenFor = 0; // seconds the opponent has been in line of sight
  private hiddenFor = 0; // seconds the opponent has been out of sight
  private strafe = 1; // +1 / -1: which way it circles
  private strafeT = 0;
  private fireTicks = 0; // >0 while the fire button is held
  private fireAds = false; // the held shot is from Aim (not the hip)
  private rollTicks = 0; // >0 while the roll button is held
  private rollDir = { x: 0, z: 0 };
  private wantDist = rand(9, 15);
  private lastPos = { x: 0, z: 0 };
  private stuckT = 0;
  private jitterT = 0;
  private jitterFrom = { x: 0, z: 0 };
  private detour = 0; // seconds left walking sideways around cover
  target = -1; // player slot it is fighting (the playtest harness reads it)
  private retarget = 0; // seconds until it reconsiders the target
  private poolPick: { x: number; z: number } | null = null; // Pool Brawl: the point on a ball to shoot to pot it
  private poolPickT = 0;
  private eightBot: EightBot | null = null;
  // Finding its way
  private grid: NavGrid | null = null;
  private gridArena: unknown = null;
  private mask: Uint8Array | null = null;
  private maskT = 0;
  private flow: Float32Array | null = null;
  private flowGoal = { x: 0, z: 0 };
  private flowT = 0;
  // Power-ups and tricks
  private goal: Pickup | null = null; // the power-up it is going for
  private goalT = 0;
  private fixedAim = 0; // bank / fence: the angle it is lining up
  private bankT = 0;
  private wallbangOk = false; // this Rail Gun plan may go through cover
  private railCommit = false; // decided to fire the Rail Gun at an unseen target
  private beamFrom = -1; // the enemy Rail Gun lined up on us
  private beamSeen = -1; // seconds since we noticed it (-1: we haven't, and won't this time)
  private dodgeT = 0; // seconds until it will dodge-roll again
  private railExposed = false; // holding a Rail Gun with someone watching: kneeling would be a bad idea
  private lobDist = 8; // Grenade Launcher: how far out it is pointing (Command.aimDist)
  private lobErr = 0; // meters this lob will land long (+) or short (-)
  private lobAngErr = 0; // radians this lob is off to the side
  private lobT = 0; // seconds the target has been lined up for a lob
  private seenGrenades = new Map<number, boolean>(); // grenade id -> did we notice it

  constructor(level: BotLevel | 'noob' = 'normal') {
    this.skill = level === 'noob' ? NOOB : SKILLS[level];
  }

  think(state: GameState, me: number, cfg: Config = defaultConfig): Command {
    if (state.eight) {
      // 8-Ball is a different game: lining up pots, not fighting.
      this.eightBot ??= new EightBot(this.skill.aimError * 0.12);
      return this.eightBot.think(state, me, cfg);
    }
    const dt = 1 / cfg.tickRate;
    const c = emptyCommand();
    const p = state.players[me];
    const o = this.pickTarget(state, p, dt);
    c.aimActive = true;
    // Move during 3-2-1 (Config.countdownMove): play the countdown like the game (the sim holds the shots).
    const live = state.phase === 'playing' || (state.phase === 'countdown' && !!cfg.countdownMove && !!state.blitz && !state.pool && !state.eight);
    if (!o && p.hp > 0 && live) return this.roam(state, p, cfg, dt, c); // nobody to fight right now
    if (!o || p.hp <= 0) { c.aim = this.aim; this.reset(); this.roamTo = null; return c; }
    this.roamTo = null;
    const dx = o.x - p.x, dz = o.z - p.z;
    const dist = Math.hypot(dx, dz);
    const toward = Math.atan2(dz, dx);
    let visible = this.lineOfSight(state, p, o);
    // Pool Brawl: now and then go for a pot instead of the player.
    if (state.pool && state.phase === 'playing') {
      this.poolPickT -= dt;
      if (this.poolPickT <= 0) { this.poolPickT = rand(0.5, 1.1); this.poolPick = Math.random() < 0.75 ? potShot(state, p, cfg) : null; }
      if (this.poolPick) visible = true;
    } else this.poolPick = null;
    this.seenFor = visible ? this.seenFor + dt : 0;
    this.hiddenFor = visible ? 0 : this.hiddenFor + dt;

    if (state.phase === 'matchEnd') {
      // The human calls the rematch (Enter or Start), so they get to read the results first.
      c.aim = this.aim;
      return c;
    }
    if (!live) {
      this.reset();
      this.aim = toward;
      c.aim = toward;
      return c;
    }

    this.planT += dt;
    this.strafeT -= dt;
    if (this.strafeT <= 0) { this.strafe = Math.random() < 0.5 ? -1 : 1; this.strafeT = rand(0.6, 1.8); this.wantDist = rand(8, 15); }

    // What we and they are holding.
    const mods = shotMods(p);
    const rail = holdsRailGun(p) && p.fpsrailShots === 0;
    const launcher = mods.grenade;
    const rocket = mods.rocket;
    const loaded = p.boltTicks === 0;
    const protectedFoe = o.invulnTicks > 0; // a shot would do nothing (respawn or hit protection)
    this.updateNav(state, p, cfg, dt);

    // ---------------------------------------------------------------- where to point
    let target: number;
    if (this.plan === 'bank' || this.plan === 'fence') target = this.fixedAim;
    else if (this.poolPick) target = aimThrough(p.x, p.z, this.poolPick.x, this.poolPick.z);
    else {
      // A little ahead of where they're moving. A Rail Gun's wind-up freezes the aim, so lead that too.
      const lead = dist / 60 + (rail && p.stance === 'kneel' ? cfg.railWindupTime : 0);
      if (launcher) {
        // A grenade takes most of a second to come down: aim where they'll be by then (as far as
        // this bot reads movement), plus this throw's own error.
        const t = this.skill.grenadeLead * grenadeFlightTicks(dist, cfg) / cfg.tickRate;
        const lx = o.x + o.vx * t, lz = o.z + o.vz * t;
        const o2 = shotOrigin(p.x, p.z, this.aim);
        this.lobDist = Math.hypot(lx - o2.x, lz - o2.z) + this.lobErr;
        target = aimThrough(p.x, p.z, lx, lz) + this.lobAngErr;
      } else if (rocket) {
        // A rocket is fast but not instant, and the shoulder takes a moment: lead them by both,
        // and set it to go off right where they'll be (so a near miss still catches them).
        const t = this.skill.grenadeLead * (cfg.rocketShoulderTime * (p.stance === 'kneel' ? 0.3 : 1) + dist / cfg.rocketSpeed);
        const lx = o.x + o.vx * t, lz = o.z + o.vz * t;
        const o2 = shotOrigin(p.x, p.z, this.aim);
        this.lobDist = Math.hypot(lx - o2.x, lz - o2.z) + this.lobErr * 0.5;
        target = aimThrough(p.x, p.z, lx, lz) + this.lobAngErr * 0.5;
      } else target = aimThrough(p.x, p.z, o.x + o.vx * lead, o.z + o.vz * lead);
    }
    this.err *= Math.pow(0.5, dt / this.skill.settle);
    const want = target + (this.plan === 'bank' || this.plan === 'fence' ? 0 : this.err);
    const delta = wrap(want - this.aim);
    const maxTurn = this.skill.turnRate * dt;
    this.aim = wrap(this.aim + Math.max(-maxTurn, Math.min(maxTurn, delta)));
    c.aim = this.aim;

    // ---------------------------------------------------------------- where to go
    const ux = dx / (dist || 1), uz = dz / (dist || 1);
    // Range it likes: well inside a Grenade Launcher's reach, a bit closer behind a Shield.
    let keep = this.wantDist;
    if (launcher) keep = Math.min(keep, Math.min(cfg.grenadeRange, 13) * 0.65); // close enough that a lob lands before they can walk out of it
    else if (rocket) keep = Math.max(cfg.rocketRadius + 4, Math.min(keep, 13)); // never inside its own blast
    else if (p.shield > 0) keep = Math.min(keep, rand(6, 9));
    let mx = 0, mz = 0, sprint = false;
    let pathing = false; // following a path around cover (it knows where the edges are)
    this.goalT -= dt;
    if (this.goalT <= 0) { this.goalT = rand(0.25, 0.4); this.goal = this.pickPickup(state, p, o, visible, dist, cfg); }
    if (this.goal && !state.pickups.some((k) => k.id === this.goal!.id && k.cooldown === 0)) this.goal = null;
    const busyAiming = this.plan !== 'reposition';
    if (this.goal && !busyAiming) {
      // Go get it.
      const m = this.goTo(p, this.goal.x, this.goal.z);
      mx = m.x; mz = m.z; pathing = true;
      sprint = Math.hypot(this.goal.x - p.x, this.goal.z - p.z) > 3;
    } else if (visible || this.poolPick) {
      // Keep a comfortable range and circle.
      const range = dist - keep;
      const radial = Math.max(-1, Math.min(1, range / 4));
      mx = ux * radial - uz * this.strafe * 0.8;
      mz = uz * radial + ux * this.strafe * 0.8;
    } else if (rail && loaded) {
      // A Rail Gun goes through cover: no need to walk around it. Ease in a little.
      mx = ux * 0.3; mz = uz * 0.3;
    } else {
      // Out of sight: find the way around the cover to them (across the Old West chasm: to the rim opposite them).
      const at = this.thisSide(state, p, o.x, o.z);
      const m = this.goTo(p, at.x, at.z);
      mx = m.x; mz = m.z; pathing = true;
      sprint = dist > 10;
    }
    if (this.detour > 0) { this.detour -= dt; mx = -uz * this.strafe; mz = ux * this.strafe; }
    // Stay away from the arena edges (not while following a path: one that runs along the edge would
    // have it pushed back and forth on the spot, stuck, as on the Slums and the Train).
    const hx = state.arena.width / 2 - 2.5, hz = state.arena.depth / 2 - 2.5;
    if (!pathing || this.detour > 0) {
      if (p.x > hx) mx -= 1; if (p.x < -hx) mx += 1;
      if (p.z > hz) mz -= 1; if (p.z < -hz) mz += 1;
    }
    // Pool Brawl: keep well clear of the pockets.
    for (const k of state.arena.pockets ?? []) {
      const ex = p.x - k.x, ez = p.z - k.z, ed = Math.hypot(ex, ez);
      if (ed < k.r + 3.5 && ed > 1e-3) { mx += (ex / ed) * 2; mz += (ez / ed) * 2; }
    }

    // The Lab's creature, once it's out: keep away from it (it's faster than a walk, slower than a sprint).
    const bst = state.beast;
    if (bst && bst.phase === 2) {
      const ex = p.x - bst.x, ez = p.z - bst.z, ed = Math.hypot(ex, ez);
      if (ed < 9 && ed > 1e-3) { const w = (9 - ed) * (bst.target === p.id ? 0.9 : 0.4); mx += (ex / ed) * w; mz += (ez / ed) * w; }
      // Its pounce's landing ring: get out from under it (rolling out below, once it's in the air).
      if (bst.act === Act.PounceWind || bst.act === Act.Pounce) {
        const rx = p.x - bst.aimX, rz = p.z - bst.aimZ, rd = Math.hypot(rx, rz), reach = BEAST.pounceRadius + hitRadius(p, cfg) + 0.6;
        if (rd < reach) {
          const ux = rd > 1e-3 ? rx / rd : 1, uz = rd > 1e-3 ? rz / rd : 0;
          const w = 4 * (reach - rd + 0.5);
          mx += ux * w; mz += uz * w;
          this.pounceEsc = { x: ux, z: uz, air: bst.act === Act.Pounce };
        } else this.pounceEsc = null;
      } else this.pounceEsc = null;
    } else this.pounceEsc = null;
    // The Mansion's zombies: slow, so just keep out of arm's reach.
    for (const z of state.horde?.z ?? []) {
      if (!z.on) continue;
      const ex = p.x - z.x, ez = p.z - z.z, ed = Math.hypot(ex, ez);
      if (ed < 4 && ed > 1e-3) { const w = (4 - ed) * (z.target === p.id ? 1.2 : 0.5); mx += (ex / ed) * w; mz += (ez / ed) * w; }
    }

    // ---------------------------------------------------------------- what could kill us that isn't a bullet
    const lines = this.lethalLines(state, p);
    const dangers = this.vehicleDangers(state, p, cfg);
    // A vehicle about to run us down: get out of its way, across its path.
    let urgent: { x: number; z: number; t: number } | null = null;
    for (const d of dangers) {
      const side = (p.x - d.x) * -d.hz + (p.z - d.z) * d.hx >= 0 ? 1 : -1;
      const ex = -d.hz * side, ez = d.hx * side;
      const w = 2.5 * Math.max(0, 1 - d.t / Math.max(0.1, this.skill.hazardSense)) + 0.8;
      mx += ex * w; mz += ez * w;
      if (!urgent || d.t < urgent.t) urgent = { x: ex, z: ez, t: d.t };
    }
    // The Heist laser coming round: keep walking ahead of it.
    const sweepEsc = this.laserEscape(state, p) ?? this.tornadoEscape(state, p);
    if (sweepEsc) { mx += sweepEsc.x * sweepEsc.w; mz += sweepEsc.z * sweepEsc.w; }
    // Lethal lines nearby push us off them.
    for (const l of lines) {
      const lx = l.bx - l.ax, lz = l.bz - l.az, l2 = lx * lx + lz * lz;
      const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((p.x - l.ax) * lx + (p.z - l.az) * lz) / l2)) : 0;
      const ex = p.x - (l.ax + lx * t), ez = p.z - (l.az + lz * t), ed = Math.hypot(ex, ez);
      if (ed < 1.6 && ed > 1e-4) { const w = (1.6 - ed) * 2.5; mx += (ex / ed) * w; mz += (ez / ed) * w; }
    }

    // Unstick: if we barely moved while trying to, go sideways for a bit.
    const moved = Math.hypot(p.x - this.lastPos.x, p.z - this.lastPos.z);
    this.lastPos = { x: p.x, z: p.z };
    if (Math.hypot(mx, mz) > 0.3 && moved < 0.01 && p.stance !== 'kneel' && p.stunTicks === 0) this.stuckT += dt; else this.stuckT = 0;
    if (this.stuckT > 0.25) { this.stuckT = 0; this.strafe = -this.strafe; this.detour = rand(0.4, 0.8); }
    // ...and the slower kind: jittering on the spot (pushed back and forth) for a second while trying to go somewhere.
    if (Math.hypot(mx, mz) > 0.3 && p.stance !== 'kneel' && p.stunTicks === 0 && !p.ads) {
      if ((this.jitterT += dt) >= 1) {
        if (Math.hypot(p.x - this.jitterFrom.x, p.z - this.jitterFrom.z) < 0.5 && this.detour <= 0) { this.strafe = -this.strafe; this.detour = rand(0.5, 0.9); }
        this.jitterT = 0; this.jitterFrom = { x: p.x, z: p.z };
      }
    } else { this.jitterT = 0; this.jitterFrom = { x: p.x, z: p.z }; }
    let ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; ml = 1; }
    // Never step onto a lethal line: slide along it instead.
    const step = Math.max(0.9, (sprint ? cfg.sprintSpeed : cfg.walkSpeed) * 0.22);
    for (const l of lines) {
      if (ml < 0.05) break;
      if (segDist(p.x, p.z, p.x + (mx / ml) * step, p.z + (mz / ml) * step, l.ax, l.az, l.bx, l.bz) > ENEMY_WIRE_MARGIN) continue;
      const lx = l.bx - l.ax, lz = l.bz - l.az, ll = Math.hypot(lx, lz) || 1;
      const along = (mx * lx + mz * lz) / ll;
      // Which side of the line are we on? Lean that way.
      const side = (p.x - l.ax) * -lz + (p.z - l.az) * lx >= 0 ? 1 : -1;
      mx = (lx / ll) * along + (-lz / ll) * side * 0.4;
      mz = (lz / ll) * along + (lx / ll) * side * 0.4;
      ml = Math.hypot(mx, mz);
      sprint = false;
    }
    c.moveX = mx; c.moveZ = mz;
    c.sprint = sprint && p.stance !== 'roll';

    // A hit cancels focus until the button is let go: let go, and start the aim over.
    if (p.adsLock || p.stunTicks > 0) { this.toPlan('reposition'); }

    // ---------------------------------------------------------------- dodging
    const canRoll = p.rollCooldownTicks === 0 && p.stance !== 'roll' && this.rollTicks === 0 && p.railWindTicks === 0;
    const blink = p.phaseCharges > 0;
    // A vehicle is nearly on us: roll out of its way.
    if (urgent && urgent.t < 0.35 && canRoll && this.safeRoll(state, p, urgent.x, urgent.z, lines, cfg)) {
      this.startRoll(urgent.x, urgent.z, 2);
      this.toPlan('reposition');
    }
    // A Rail Gun lined up on us (it goes through cover): roll out of the line.
    let beam = this.railThreat(state, p, cfg);
    if (beam && beam.from !== this.beamFrom) { this.beamFrom = beam.from; this.beamSeen = Math.random() < this.skill.railAware ? 0 : -1; }
    if (!beam) this.beamFrom = -1;
    else if (this.beamSeen >= 0) this.beamSeen += dt;
    if (beam && this.beamSeen < this.skill.reaction) beam = null; // not noticed (yet)
    if (beam) {
      c.moveX = beam.x; c.moveZ = beam.z; c.sprint = false;
      if (beam.urgent && canRoll && this.rollTicks === 0 && Math.random() < this.skill.railDodge * dt
        && this.safeRoll(state, p, beam.x, beam.z, lines, cfg)) {
        this.startRoll(beam.x, beam.z, 2);
        this.toPlan('reposition');
      }
    }
    // A grenade coming down on us: get out from under it. Walk straight out of the blast, or roll
    // out if there isn't time to walk (once it noticed: harder bots notice every one).
    const esc = this.grenadeEscape(state, p, cfg) ?? this.rocketEscape(state, p, cfg);
    if (esc) {
      c.moveX = esc.x; c.moveZ = esc.z; c.sprint = esc.need > 0.6 && p.stance !== 'roll';
      if (esc.roll && canRoll && this.rollTicks === 0 && this.safeRoll(state, p, esc.x, esc.z, lines, cfg)) {
        this.startRoll(esc.x, esc.z, 2);
        this.toPlan('reposition');
      }
    }
    // Under the Experiment's landing ring once it's in the air: walk out, roll out if needed.
    if (this.pounceEsc) {
      c.moveX = this.pounceEsc.x; c.moveZ = this.pounceEsc.z; c.sprint = p.stance !== 'roll';
      if (this.pounceEsc.air && Math.random() < this.skill.dodge * 4 * dt && canRoll && this.rollTicks === 0 && this.safeRoll(state, p, this.pounceEsc.x, this.pounceEsc.z, lines, cfg)) {
        this.startRoll(this.pounceEsc.x, this.pounceEsc.z, 2);
        this.toPlan('reposition');
      }
      if (this.plan !== 'reposition') this.toPlan('reposition');
    }
    // The Heist laser a few seconds off: drop the fight and walk ahead of it (sprinting if it's close).
    if (sweepEsc && sweepEsc.w > 2) {
      c.moveX = sweepEsc.x; c.moveZ = sweepEsc.z; c.sprint = sweepEsc.w > 2.8 && p.stance !== 'roll';
      if (this.plan !== 'reposition') this.toPlan('reposition');
    }
    // Someone is focusing at us. Roll across their laser now and then (more often with Phase).
    const threatened = state.players.some((q) => {
      if (q.id === me || q.hp <= 0 || !q.ads || q.boltTicks > 0 || allies(state, q.id, me)) return false;
      const err = Math.abs(wrap(q.aim - Math.atan2(p.z - q.z, p.x - q.x)));
      return err < 0.12 && (q === o ? visible : this.lineOfSight(state, q, p));
    });
    const shieldUp = p.shield > 0 || p.invulnTicks > 0;
    this.dodgeT -= dt;
    if (threatened && !shieldUp && canRoll && this.dodgeT <= 0 && this.rollTicks === 0 && Math.random() < this.skill.dodge * dt) {
      const rx = -uz * this.strafe, rz = ux * this.strafe;
      this.dodgeT = 1; // a Phase blink is back sooner than a roll, but don't spend every one dodging
      if (this.safeRoll(state, p, rx, rz, lines, cfg)) { this.startRoll(rx, rz, 2); this.toPlan('reposition'); }
      else if (this.safeRoll(state, p, -rx, -rz, lines, cfg)) { this.startRoll(-rx, -rz, 2); this.toPlan('reposition'); }
    }
    void blink;

    // ---------------------------------------------------------------- shooting
    const reacted = this.seenFor >= this.skill.reaction;
    const aimedErr = Math.abs(wrap(want - this.aim));
    const canShoot = visible && loaded && reacted && o.hp > 0 && !p.adsLock && (!!this.poolPick || !protectedFoe);

    // Grenade Launcher: no need to see them (it goes over cover), only to know where they are and
    // have them in reach. Line it up for a moment, then lob from the hip.
    if (launcher && !this.poolPick) {
      const inReach = dist > cfg.grenadeMinRange + 0.8 && dist < cfg.grenadeRange + 0.5;
      const knows = visible ? reacted : this.hiddenFor < 4; // it remembers roughly where they went
      const lined = loaded && knows && inReach && o.hp > 0 && !protectedFoe && !p.adsLock && aimedErr < 0.06 && p.stance !== 'roll' && p.stance !== 'sprint';
      this.lobT = lined ? this.lobT + dt : 0;
      if (lined && this.lobT > this.skill.reaction * 0.8) {
        this.fireTicks = 2; this.fireAds = false; this.lobT = 0;
        // The next throw's own error.
        this.lobErr = (Math.random() * 2 - 1) * this.skill.grenadeError;
        this.lobAngErr = (Math.random() * 2 - 1) * this.skill.grenadeError / Math.max(4, dist);
      }
      if (this.plan !== 'reposition') this.toPlan('reposition');
    }
    // Launcher: line it up, hold Aim (kneel + shoulder), fire. Only when the blast
    // lands on them (straight at them, or cover next to them) and well clear of ourselves.
    else if (rocket && !this.poolPick) {
      const knows = visible ? reacted : this.hiddenFor < 3;
      let lined = loaded && knows && o.hp > 0 && !protectedFoe && !p.adsLock && aimedErr < 0.05 && p.stance !== 'roll' && p.stance !== 'sprint' && dist > cfg.rocketRadius + 1.5;
      if (lined) {
        const t = rocketTarget(state, { x: p.x, z: p.z, aim: this.aim, aimDist: this.lobDist }, cfg);
        const safe = t.hit > cfg.rocketRadius + 1;
        const onThem = Math.hypot(t.x - o.x, t.z - o.z) < cfg.rocketRadius + 0.2 || (visible && t.hit >= dist - 0.6);
        lined = safe && onThem;
      }
      this.lobT = lined ? this.lobT + dt : 0;
      // Like the Rail Gun: hold Aim to kneel and shoulder it, and fire once it's up.
      if (lined) c.ads = true;
      if (lined && this.lobT > this.skill.reaction * 0.8 && isCharged(p, cfg)) {
        this.fireTicks = 2; this.fireAds = true; this.lobT = 0;
        this.lobErr = (Math.random() * 2 - 1) * this.skill.grenadeError;
        this.lobAngErr = (Math.random() * 2 - 1) * this.skill.grenadeError / Math.max(4, dist);
      }
      if (this.plan !== 'reposition') this.toPlan('reposition');
    }
    // Hip fire: someone right on top of us who is a threat.
    // Holding a Rail Gun, Aim means a long kneel: when that isn't safe, fight from the hip a bit farther out.
    else if (canShoot && p.stance !== 'roll' && p.stance !== 'kneel' && this.plan === 'reposition'
      && (rail ? this.skill.hipRange > 0 && dist < this.skill.hipRange * 1.8 && (threatened || this.railExposed)
        : dist < this.skill.hipRange && (threatened || dist < this.skill.hipRange * 0.5))
      && aimedErr < Math.atan2(0.3, dist)) {
      this.fireTicks = 2; this.fireAds = false;
    }

    switch (this.plan) {
      case 'reposition': {
        if (launcher || rocket || p.stance === 'roll' || this.goal && !visible) break;
        // A Rail Gun kneels for a while: not with someone else watching, or the target aiming at us.
        const exposed = this.railExposed = rail && p.shield === 0 && (threatened || state.players.some((q) => q.id !== p.id && q.id !== o.id && q.hp > 0 && !allies(state, q.id, p.id)
          && Math.hypot(q.x - p.x, q.z - p.z) < 18 && this.lineOfSight(state, q, p)));
        if (canShoot && !exposed) { this.toPlan('aim'); this.wallbangOk = false; break; }
        // Rail Gun at someone we can't see: kneel and send it through the cover.
        if (rail && loaded && !visible && o.hp > 0 && !protectedFoe && dist > 3 && !exposed && this.hiddenFor > 0.4) {
          if (!this.railCommit) this.railCommit = Math.random() < this.skill.wallbang;
          if (this.railCommit) { this.toPlan('aim'); this.wallbangOk = true; break; }
        }
        // Ricochet: look for a bank shot off a wall at someone out of sight.
        if (this.skill.bank && mods.ricochet && loaded && !visible && this.hiddenFor > 0.3) {
          this.bankT -= dt;
          if (this.bankT <= 0) {
            this.bankT = 0.2;
            const a = this.findBank(state, p, cfg);
            if (a !== null) { this.fixedAim = a; this.toPlan('bank'); }
          }
          break;
        }
        // Tripwire with nobody to shoot: string a fence across their way to us.
        if (mods.tripwire && loaded && !visible && this.hiddenFor > 1.5 && dist < 25) {
          const a = this.findFence(state, p, ux, uz, cfg);
          if (a !== null) { this.fixedAim = a; this.toPlan('fence'); }
        }
        break;
      }
      case 'aim': {
        c.ads = true;
        c.moveX *= 0.6; c.moveZ *= 0.6;
        const railAim = rail && this.wallbangOk;
        if ((!visible && !railAim) || !loaded || protectedFoe || o.hp <= 0) { this.toPlan('reposition'); break; }
        // Holding a Rail Gun, Aim kneels and charges: wait for the charge before firing.
        const railReady = !rail || isCharged(p, cfg);
        if (railReady && this.planT >= this.aimFor && aimedErr < 0.02 && (railAim ? p.stance === 'kneel' : gunUp(p)) && p.ads) {
          this.fireTicks = 2; this.fireAds = true;
          this.railCommit = false;
          this.toPlan('reposition');
        }
        if (this.planT > (rail ? 3.5 : 3)) { this.railCommit = false; this.toPlan('reposition'); }
        break;
      }
      case 'bank':
      case 'fence': {
        c.ads = true;
        c.moveX = 0; c.moveZ = 0; // hold still so the line stays true
        if (!loaded || visible || (this.plan === 'bank' ? !mods.ricochet : !mods.tripwire)) { this.toPlan('reposition'); break; }
        if (this.plan === 'bank' && this.planT > 0.15) {
          // Keep the bank on target as they move; fire once the laser would really reach them.
          if (this.bankHits(state, p, this.aim, cfg) && aimedErr < 0.01 && p.ads) { this.fireTicks = 2; this.fireAds = true; this.toPlan('reposition'); break; }
          this.bankT -= dt;
          if (this.bankT <= 0) { this.bankT = 0.1; const a = this.findBank(state, p, cfg); if (a === null) { this.toPlan('reposition'); break; } this.fixedAim = a; }
        }
        if (this.plan === 'fence' && aimedErr < 0.02 && p.ads && this.planT > 0.25) { this.fireTicks = 2; this.fireAds = true; this.toPlan('reposition'); break; }
        if (this.planT > 1.6) this.toPlan('reposition');
        break;
      }
    }

    if (this.rollTicks > 0) {
      this.rollTicks--;
      c.roll = true;
      if (p.stance === 'roll') { c.moveX = this.rollDir.x; c.moveZ = this.rollDir.z; }
      else { c.moveX = this.rollDir.x; c.moveZ = this.rollDir.z; }
    }
    if (this.fireTicks > 0) {
      this.fireTicks--;
      c.fire = true;
      // A grenade or a hip shot goes from the hip; everything else from Aim.
      if (this.fireAds) c.ads = true;
    }
    if (esc && p.railWindTicks === 0) c.ads = false; // getting out from under a grenade: no kneeling or slow aiming
    // Walking ahead of the Heist laser: no slow aiming either (Aim walks at 55% since 2026-12-05).
    if (sweepEsc && sweepEsc.w > 2 && p.railWindTicks === 0) c.ads = false;
    if (p.railWindTicks > 0) c.ads = true; // stay in the kneel until the beam goes
    c.aimDist = this.lobDist;
    return c;
  }

  private bossLast: { x: number; z: number } | null = null;
  private pounceEsc: { x: number; z: number; air: boolean } | null = null; // under the Experiment's landing ring: which way out
  /**
   * The Experiment as a target the rest of the brain can fight like a player: its spot, its speed
   * (from where it was last tick), protected (nothing to shoot yet) while still in its tank or in the air.
   */
  private bossTarget(state: GameState, p: PlayerState, dt: number): PlayerState | null {
    const b = state.beast!;
    if (b.phase !== 2) { this.bossLast = null; this.target = -1; return null; }
    const last = this.bossLast ?? { x: b.x, z: b.z };
    this.bossLast = { x: b.x, z: b.z };
    if (this.target !== -2) { this.seenFor = 0; this.hiddenFor = 0; this.railCommit = false; }
    this.target = -2;
    return { ...p, id: -2, x: b.x, z: b.z, vx: (b.x - last.x) / dt, vz: (b.z - last.z) / dt, hp: 1, shield: 0, ads: false, stance: 'normal',
      invulnTicks: b.act === Act.Leap || b.act === Act.Pounce ? 1 : 0 };
  }

  /**
   * Who to fight. In a duel, the other player. In a free-for-all it sticks with its target for a
   * moment, then picks again: the nearest it can see, preferring anyone aiming at it or kneeling
   * with a Rail Gun, and passing over anyone protected (their shot would do nothing).
   */
  private pickTarget(state: GameState, p: PlayerState, dt: number): PlayerState | null {
    // The Experiment's boss fight: nobody can hurt anybody, so everyone goes for it.
    if (bossFight(state)) return this.bossTarget(state, p, dt);
    const others = state.players.filter((q) => q.id !== p.id && q.hp > 0 && !allies(state, q.id, p.id)); // never a teammate
    if (others.length <= 1) { this.target = others[0]?.id ?? -1; return others[0] ?? null; }
    this.retarget -= dt;
    const cur = state.players[this.target];
    const keep = cur && cur.id !== p.id && cur.hp > 0 && this.retarget > 0;
    if (keep) return cur;
    this.retarget = rand(0.4, 0.8);
    const cost = (q: PlayerState) => {
      let s = Math.hypot(q.x - p.x, q.z - p.z);
      const seen = this.lineOfSight(state, p, q);
      if (!seen) s += 12;
      if (q.invulnTicks > 0) s += 25;
      if (q.shield > 0) s += 5;
      if (seen && q.ads && Math.abs(wrap(q.aim - Math.atan2(p.z - q.z, p.x - q.x))) < 0.2) s -= 6; // aiming at us
      if (seen && q.stance === 'kneel') s -= 6; // a sitting Rail Gun
      return s;
    };
    let best = others.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    // Don't flip between two similar targets: keep the current one unless the new one is clearly better.
    if (cur && cur.hp > 0 && cur.id !== p.id && others.includes(cur) && cost(best) > cost(cur) - 3) best = cur;
    if (best.id !== this.target) { this.seenFor = 0; this.hiddenFor = 0; this.railCommit = false; }
    this.target = best.id;
    return best;
  }

  /**
   * The power-up worth going for, if any: one it values, that it can reach before the others
   * (or that is right next to it), and not while it's in a straight fight.
   */
  private pickPickup(state: GameState, p: PlayerState, o: PlayerState, visible: boolean, dist: number, cfg: Config): Pickup | null {
    if (!state.pickups.length || state.pool) return null;
    const bulletHeld = (['railshot', 'grenade', 'rocket', 'ricochet', 'tripwire'] as const).find((k) => p[POWERUP_FIELD[k]] > 0);
    let best: Pickup | null = null, bestScore = 0.12;
    for (const k of state.pickups) {
      // Practice pads are the player's to try things with (they refill every few seconds): leave them.
      if (k.cooldown > 0 || k.pad) continue;
      if (this.across(state, p, k.x, k.z)) continue; // over the Old West chasm: out of reach
      let v = PICKUP_VALUE[k.kind];
      if (k.kind === 'shield' && p.shield > 0) v = 0;
      if (k.kind === 'phase' && p.phaseCharges >= 2) v *= 0.2;
      // Don't throw away a gun power-up for another one (or a refill) unless it's nearly spent.
      if (POWERUP_CATEGORY[k.kind] === 'bullet' && bulletHeld) v *= bulletHeld === k.kind ? 0.3 : 0.25;
      if (v <= 0) continue;
      const myD = Math.hypot(k.x - p.x, k.z - p.z);
      if (myD > 24) continue;
      // In a fight with someone close: only grab what's right here.
      if (visible && dist < 10 && myD > 4 && p.shield === 0 && p.invulnTicks === 0) continue;
      let theirD = Infinity;
      for (const q of state.players) if (q.id !== p.id && q.hp > 0 && !allies(state, q.id, p.id)) theirD = Math.min(theirD, Math.hypot(k.x - q.x, k.z - q.z));
      const race = myD < theirD + 2 ? 1 : myD < 4 ? 0.8 : 0.35;
      const score = (v * race) / (1 + myD / 8);
      if (score > bestScore) { bestScore = score; best = k; }
    }
    // Keep going for the one we picked unless another is clearly better.
    if (this.goal && best && best.id !== this.goal.id && state.pickups.includes(this.goal)) {
      const d = Math.hypot(this.goal.x - p.x, this.goal.z - p.z);
      if (d < 3) return this.goal;
    }
    void o; void cfg;
    return best;
  }

  /** Moving vehicles and enemy wires this tick, baked into a mask for path finding. Refreshed a few times a second. */
  private updateNav(state: GameState, p: PlayerState, cfg: Config, dt: number) {
    if (this.gridArena !== state.arena) {
      this.grid = navGrid(state.arena); this.gridArena = state.arena; this.flow = null; this.mask = null; this.goal = null;
    }
    const g = this.grid!;
    this.maskT -= dt;
    this.flowT -= dt;
    if (this.mask && this.maskT > 0) return;
    this.maskT = 0.2;
    const mask = emptyMask(g);
    const ms = state.arena.movers, base = state.arena.moverBase ?? 0;
    if (ms) {
      for (let i = 0; i < ms.length; i++) {
        if (ms[i].harmless) continue;
        for (const ahead of [0, 20, 40]) {
          const at = moverAt(ms[i], state.tick + ahead);
          markBox(g, mask, at, 0.9);
        }
        void base;
      }
    }
    for (const w of state.wires) {
      if (w.owner === p.id) continue;
      markSegment(g, mask, w.ax, w.az, w.bx, w.bz, ENEMY_WIRE_MARGIN);
    }
    for (const l of this.heistLaser(state)) markSegment(g, mask, l.ax, l.az, l.bx, l.bz, ENEMY_WIRE_MARGIN);
    // The Old West tornado's marked path, from the warning until the funnel has gone by: never path across it.
    const tw = tornadoAt(state);
    if ((tw.phase === 'warn' || tw.phase === 'run') && tw.r) {
      const r = tw.r, from = tw.phase === 'run' ? Math.max(0, tw.along - r.kill) : 0;
      markSegment(g, mask, r.x0 + r.ux * from, r.z0 + r.uz * from, r.x0 + r.ux * r.total, r.z0 + r.uz * r.total, r.kill + 0.4);
    }
        // Things that move changed the way: plan it again soon.
    if (ms || state.wires.length || this.mask?.some((v) => v)) this.flowT = Math.min(this.flowT, 0.05);
    this.mask = mask;
    void cfg;
  }

  /** A move toward (x, z): straight if the way is clear, else around cover along the grid. */
  private goTo(p: PlayerState, x: number, z: number): { x: number; z: number } {
    const g = this.grid!;
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < 0.2) return { x: 0, z: 0 };
    if (walkable(g, this.mask, p.x, p.z, x, z)) return { x: (x - p.x) / d, z: (z - p.z) / d };
    if (!this.flow || this.flowT <= 0 || Math.hypot(x - this.flowGoal.x, z - this.flowGoal.z) > 1.5) {
      this.flow = flowTo(g, this.mask, x, z);
      this.flowGoal = { x, z };
      this.flowT = 0.4;
    }
    let s = steerAlong(g, this.mask, this.flow, p.x, p.z, 4);
    if (!s) {
      // No way around with the hazards in: try with fixed cover only.
      s = steerAlong(g, null, flowTo(g, null, x, z), p.x, p.z, 4);
      if (!s) return { x: (x - p.x) / d, z: (z - p.z) / d };
    }
    const sx = s.x - p.x, sz = s.z - p.z, sl = Math.hypot(sx, sz);
    return sl > 1e-3 ? { x: sx / sl, z: sz / sl } : { x: (x - p.x) / d, z: (z - p.z) / d };
  }

  /**
   * An enemy grenade coming down where we stand (or nearly): which way to go to get out of its
   * blast, how far that is (meters), and whether walking out won't make it in time (roll instead).
   * It only reacts to grenades it noticed (skill.grenadeAware, decided once per grenade) and only
   * once skill.reaction has passed since the launch.
   */
  private grenadeEscape(state: GameState, p: PlayerState, cfg: Config): { x: number; z: number; need: number; roll: boolean } | null {
    if (p.invulnTicks > 0 && p.invulnTicks > 30) return null; // protected for a while yet: ignore it
    let best: { x: number; z: number; need: number; roll: boolean; left: number } | null = null;
    const live = new Set<number>();
    for (const g of state.grenades) {
      live.add(g.id);
      if (g.owner === p.id) continue;
      let seen = this.seenGrenades.get(g.id);
      if (seen === undefined) { seen = Math.random() < this.skill.grenadeAware; this.seenGrenades.set(g.id, seen); }
      if (!seen) continue;
      if ((g.total - g.ticks) / cfg.tickRate < this.skill.reaction) continue;
      const reach = cfg.grenadeRadius + attackRadius(p, hitRadius(p, cfg), cfg) + 0.35; // a little margin (a Shield bubble is a bigger target)
      const ex = p.x - g.tx, ez = p.z - g.tz, ed = Math.hypot(ex, ez);
      const need = reach - ed;
      if (need <= 0) continue;
      const left = g.ticks / cfg.tickRate;
      // Straight out from the middle (dead center: sideways to the way it came).
      const fx = g.tx - g.ox, fz = g.tz - g.oz, fl = Math.hypot(fx, fz) || 1;
      const x = ed > 0.05 ? ex / ed : -fz / fl, z = ed > 0.05 ? ez / ed : fx / fl;
      const walk = need / (cfg.walkSpeed * 0.95);
      if (!best || left < best.left) best = { x, z, need, roll: walk > left - 0.05, left };
    }
    for (const id of [...this.seenGrenades.keys()]) if (!live.has(id)) this.seenGrenades.delete(id);
    return best;
  }

  private seenRockets = new Map<number, boolean>(); // rocket id -> did we notice it
  /**
   * An enemy rocket in flight whose blast would catch us (its line runs within the blast of us, or
   * it goes off near us): which way to go (straight off its line), how far, and whether to roll.
   * Like grenades, it only reacts to rockets it noticed (skill.grenadeAware, once per rocket).
   */
  private rocketEscape(state: GameState, p: PlayerState, cfg: Config): { x: number; z: number; need: number; roll: boolean } | null {
    if (p.invulnTicks > 30) return null;
    let best: { x: number; z: number; need: number; roll: boolean; left: number } | null = null;
    const live = new Set<number>();
    for (const r of state.rockets) {
      live.add(r.id);
      if (r.owner === p.id || allies(state, r.owner, p.id)) continue;
      let seen = this.seenRockets.get(r.id);
      if (seen === undefined) { seen = Math.random() < this.skill.grenadeAware; this.seenRockets.set(r.id, seen); }
      if (!seen) continue;
      const along = Math.max(0, Math.min(r.left, (p.x - r.x) * r.dx + (p.z - r.z) * r.dz));
      const bx = r.x + r.dx * along, bz = r.z + r.dz * along; // nearest point of its path to us
      const ex = p.x - bx, ez = p.z - bz, ed = Math.hypot(ex, ez);
      const need = cfg.rocketRadius + hitRadius(p, cfg) + 0.4 - ed;
      if (need <= 0) continue;
      const left = along / cfg.rocketSpeed;
      const x = ed > 0.05 ? ex / ed : -r.dz, z = ed > 0.05 ? ez / ed : r.dx;
      if (!best || left < best.left) best = { x, z, need, roll: need / (cfg.walkSpeed * 0.95) > left - 0.05, left };
    }
    for (const id of [...this.seenRockets.keys()]) if (!live.has(id)) this.seenRockets.delete(id);
    return best;
  }

  /** Enemy wires (all of each wire: it grows fast) and every Rail Gun trail but our own. */
  private lethalLines(state: GameState, p: PlayerState): Line[] {
    const out: Line[] = [];
    for (const w of state.wires) if (w.owner !== p.id) out.push({ ax: w.ax, az: w.az, bx: w.bx, bz: w.bz });
    for (const r of state.rails) if (r.owner !== p.id) out.push({ ax: r.ax, az: r.az, bx: r.bx, bz: r.bz });
    for (const l of this.heistLaser(state)) out.push(l);
    return out;
  }

  /**
   * The Heist laser as lines to keep off: where it is while it warns or burns, and while it burns,
   * where it'll be a moment from now too (it turns).
   */
  private heistLaser(state: GameState): Line[] {
    const h = hazardClock(state.arena);
    if (h?.kind !== 'laser') return [];
    const t = roundTick(h.m, state.tick), s = h.m.len / HEIST_LASER.hub;
    const out: Line[] = [];
    for (const ahead of [0, 30]) {
      const l = laserAt(t + ahead);
      if (l.state === 'off' || (ahead > 0 && l.state !== 'on')) continue;
      out.push(...laserLines(state.arena, l.angle, s));
    }
    return out;
  }

  /** The Heist laser sweeping round toward us: which way to walk to stay ahead of it (round the middle, the way it turns). */
  private laserEscape(state: GameState, p: PlayerState): { x: number; z: number; w: number } | null {
    const h = hazardClock(state.arena);
    if (h?.kind !== 'laser') return null;
    const l = laserAt(roundTick(h.m, state.tick) + 20);
    if (l.state !== 'on' && !(l.state === 'warn' && l.u > 0.6)) return null;
    const r = Math.hypot(p.x, p.z);
    if (r < 0.5) return null;
    const phi = Math.atan2(p.z, p.x);
    const left = l.state === 'on' ? HEIST_LASER.sweep * (1 - l.u) : HEIST_LASER.sweep;
    let rel = (phi - l.angle) % Math.PI; if (rel < 0) rel += Math.PI;
    if (rel > left) return null; // it stops before it reaches us
    // Seconds until it reaches us, and how fast it moves out here (faster the further from the pylon).
    const omega = (HEIST_LASER.sweep / HEIST_LASER.on) * 60, eta = rel / omega, speed = omega * r;
    if (eta > 4) return null; // still far off
    // Urgent when it's close, and always worth a sprint once it's out-walking us.
    const w = Math.max(3.2 * (1 - eta / 4) + 0.6, speed > 3.6 ? 3 : 0);
    return { x: -p.z / r, z: p.x / r, w };
  }

  /**
   * The Old West tornado: from its warning until it has passed, get off its marked path, out to
   * the near side of it (sprinting). Null when we're clear of it or it has gone by.
   */
  private tornadoEscape(state: GameState, p: PlayerState): { x: number; z: number; w: number } | null {
    const t = tornadoAt(state);
    if ((t.phase !== 'warn' && t.phase !== 'run') || !t.r) return null;
    const r = t.r, d = riftDist(r, p.x, p.z);
    if (Math.abs(d) > r.kill + 0.9) return null;
    if (t.phase === 'run' && riftAlong(r, p.x, p.z) < t.along - r.kill) return null; // it's been and gone here
    const side = d >= 0 ? 1 : -1;
    return { x: r.nx * side, z: r.nz * side, w: 3.2 };
  }

  /** Is (x, z) over the Old West chasm from us (from the tornado's warning on: don't head that way)? */
  private across(state: GameState, p: PlayerState, x: number, z: number): boolean {
    if (!tornadoLive(state)) return false;
    const r = riftLine(state.arena);
    return riftSide(r, x, z) !== riftSide(r, p.x, p.z);
  }

  /** (x, z), or if that's over the Old West chasm, the spot on our rim straight across from it (to shoot over). */
  private thisSide(state: GameState, p: PlayerState, x: number, z: number): { x: number; z: number } {
    if (!this.across(state, p, x, z)) return { x, z };
    const r = riftLine(state.arena);
    const want = riftSide(r, p.x, p.z) * (r.half + 2.5 * r.s), d = riftDist(r, x, z);
    const hx = state.arena.width / 2 - 1, hz = state.arena.depth / 2 - 1;
    return { x: Math.max(-hx, Math.min(hx, x + r.nx * (want - d))), z: Math.max(-hz, Math.min(hz, z + r.nz * (want - d))) };
  }

  /** Where moving vehicles will be over the next moment that our body is (or will be) too. */
  private vehicleDangers(state: GameState, p: PlayerState, cfg: Config): Danger[] {
    const ms = state.arena.movers;
    if (!ms || p.invulnTicks > 0) return [];
    const out: Danger[] = [];
    const r = cfg.playerRadius + 0.45;
    const horizon = Math.round(this.skill.hazardSense * cfg.tickRate);
    for (const m of ms) {
      if (m.harmless) continue;
      // A pool ball's whole route lights up before the strike: a bot reads it a second sooner too.
      const ahead = m.keys ? horizon + cfg.tickRate : horizon;
      for (let k = 0; k <= ahead; k += 4) {
        if (!moverMoving(m, state.tick + k, cfg.tickRate)) continue; // a pool ball at rest is cover, not a danger
        const at = moverAt(m, state.tick + k);
        const px = p.x + p.vx * (k / cfg.tickRate) * 0.5, pz = p.z + p.vz * (k / cfg.tickRate) * 0.5;
        const zn = m.zone; // the Highrise crash: the whole pad
        if (zn) {
          if (Math.hypot(at.x - zn.x, at.z - zn.z) > zn.r) continue;
          if (Math.hypot(px - zn.x, pz - zn.z) < zn.r + r) { out.push({ x: zn.x, z: zn.z, w: 2 * zn.r, d: 2 * zn.r, t: k / cfg.tickRate, hx: at.hx, hz: at.hz }); break; }
          continue;
        }
        const dg = m.danger ?? 1; // what it kills can be bigger than its box
        if (Math.abs(px - at.x) < (at.w / 2) * dg + r && Math.abs(pz - at.z) < (at.d / 2) * dg + r) {
          out.push({ x: at.x, z: at.z, w: at.w * dg, d: at.d * dg, t: k / cfg.tickRate, hx: at.hx, hz: at.hz });
          break;
        }
      }
    }
    return out;
  }

  /**
   * An enemy Rail Gun whose beam line runs through us: charging at us in its kneel, or (urgent)
   * charged or already winding up. Returns the way out of the line (sideways, the side we're on).
   */
  private railThreat(state: GameState, p: PlayerState, cfg: Config): { x: number; z: number; urgent: boolean; from: number } | null {
    let best: { x: number; z: number; urgent: boolean; from: number } | null = null;
    for (const q of state.players) {
      if (q.id === p.id || q.hp <= 0 || !holdsRailGun(q) || q.stance !== 'kneel') continue;
      const o = shotOrigin(q.x, q.z, q.aim);
      const ax = Math.cos(q.aim), az = Math.sin(q.aim);
      const t = (p.x - o.x) * ax + (p.z - o.z) * az;
      if (t < 0) continue;
      const side = (p.x - o.x) * -az + (p.z - o.z) * ax;
      const reach = cfg.playerRadius + cfg.railshotBeamRadius + 0.6;
      if (Math.abs(side) > reach) continue;
      const urgent = q.railWindTicks > 0 || isCharged(q, cfg);
      const s = side >= 0 ? 1 : -1;
      const out = { x: -az * s, z: ax * s, urgent, from: q.id };
      if (!best || (urgent && !best.urgent)) best = out;
    }
    return best;
  }

  /** Is a roll (or Phase blink) this way safe: no enemy wire or trail crossed, no vehicle where it ends? */
  private safeRoll(state: GameState, p: PlayerState, x: number, z: number, lines: Line[], cfg: Config): boolean {
    const l = Math.hypot(x, z) || 1;
    const len = p.phaseCharges > 0 ? cfg.phaseDistance : cfg.rollDistance;
    const ex = p.x + (x / l) * len, ez = p.z + (z / l) * len;
    for (const w of lines) if (segDist(p.x, p.z, ex, ez, w.ax, w.az, w.bx, w.bz) < ENEMY_WIRE_MARGIN) return false;
    const ms = state.arena.movers;
    if (ms) {
      const ticks = Math.round(cfg.rollTime * cfg.tickRate);
      for (const m of ms) {
        if (m.harmless) continue;
        for (const k of [ticks >> 1, ticks, ticks + 10]) {
          if (!moverMoving(m, state.tick + k, cfg.tickRate)) continue;
          const at = moverAt(m, state.tick + k);
          const f = Math.min(1, k / ticks);
          const px = p.x + (ex - p.x) * f, pz = p.z + (ez - p.z) * f;
          if (Math.abs(px - at.x) < at.w / 2 + 0.9 && Math.abs(pz - at.z) < at.d / 2 + 0.9) return false;
        }
      }
    }
    return true;
  }

  /** Would a Ricochet shot along `aim` (from Aim, so dead straight) hit an enemy who can be hurt? */
  private bankHits(state: GameState, p: PlayerState, aim: number, cfg: Config): boolean {
    const o = shotOrigin(p.x, p.z, aim);
    const path = shotPath(state, p.id, o.x, o.z, Math.cos(aim), Math.sin(aim), 0, cfg, false, false, true);
    const h = path.hits[0];
    return !!h && !!path.bounce && state.players[h.id].invulnTicks === 0;
  }

  /** A Ricochet angle that banks off a wall into someone out of sight (the one nearest our aim), or null. */
  private findBank(state: GameState, p: PlayerState, cfg: Config): number | null {
    let best: number | null = null, bestTurn = Infinity;
    const N = 240;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 - Math.PI;
      if (!this.bankHits(state, p, a, cfg)) continue;
      // Refine to the middle of the window that hits, so a small drift still lands.
      let lo = a, hi = a;
      const stepA = (Math.PI * 2) / N / 4;
      while (lo > a - stepA * 4 && this.bankHits(state, p, lo - stepA, cfg)) lo -= stepA;
      while (hi < a + stepA * 4 && this.bankHits(state, p, hi + stepA, cfg)) hi += stepA;
      const mid = (lo + hi) / 2;
      const turn = Math.abs(wrap(mid - this.aim));
      if (turn < bestTurn) { bestTurn = turn; best = mid; }
      i += 2;
    }
    return best;
  }

  /**
   * Tripwire: a wire runs from where the shot lands back through us to the wall behind. Strung
   * across the way the enemy would come, it fences them off. Picks the line most across that
   * way (and long enough to matter), or null.
   */
  private findFence(state: GameState, p: PlayerState, ux: number, uz: number, cfg: Config): number | null {
    let best: number | null = null, bestLen = 8;
    for (const s of [-1, 1]) for (const tilt of [0, 0.3, -0.3]) {
      const base = Math.atan2(ux * s, -uz * s) + tilt; // across the way to them
      const o = shotOrigin(p.x, p.z, base);
      const ax = Math.cos(base), az = Math.sin(base);
      const front = rayToWorld(state.arena, o.x, o.z, ax, az, cfg.shotRange);
      const back = rayToWorld(state.arena, p.x, p.z, -ax, -az, cfg.shotRange);
      const len = front + back;
      if (len > bestLen) { bestLen = len; best = base; }
    }
    return best;
  }

  private startRoll(x: number, z: number, holdTicks: number) {
    const l = Math.hypot(x, z) || 1;
    this.rollDir = { x: x / l, z: z / l };
    this.rollTicks = holdTicks;
  }

  private toPlan(plan: Plan) {
    if (plan === 'aim') {
      this.aimFor = rand(this.skill.aimTime[0], this.skill.aimTime[1]);
      this.err = (Math.random() < 0.5 ? -1 : 1) * this.skill.aimError * rand(0.5, 1.2);
    }
    this.plan = plan;
    this.planT = 0;
  }

  private roamTo: { x: number; z: number } | null = null;
  private roamT = 0;
  private roamSprint = false;

  /**
   * Nobody alive to fight (just got the kill, waiting for the respawn): don't stand there like a statue.
   * Move like a player would between fights: grab a power-up if one is up, else reposition somewhere new,
   * now and then sprinting or throwing in a roll, looking where it's going (yusef 2026-12-01).
   */
  private roam(state: GameState, p: PlayerState, cfg: Config, dt: number, c: Command): Command {
    this.fireTicks = 0; this.plan = 'reposition'; this.planT = 0;
    this.updateNav(state, p, cfg, dt);
    this.roamT -= dt;
    const arrived = this.roamTo && Math.hypot(this.roamTo.x - p.x, this.roamTo.z - p.z) < 1.2;
    if (!this.roamTo || arrived || this.roamT <= 0) {
      const up = state.pickups.filter((k) => !k.pad && k.cooldown === 0 && !this.across(state, p, k.x, k.z));
      const near = up.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      if (near && Math.random() < 0.8) this.roamTo = { x: near.x, z: near.z };
      else {
        // Somewhere new, a few meters off, inside the arena.
        const hx = state.arena.width / 2 - 3, hz = state.arena.depth / 2 - 3;
        const a = Math.random() * Math.PI * 2, r = rand(4, 9);
        this.roamTo = { x: Math.max(-hx, Math.min(hx, p.x + Math.cos(a) * r)), z: Math.max(-hz, Math.min(hz, p.z + Math.sin(a) * r)) };
        if (this.across(state, p, this.roamTo.x, this.roamTo.z)) this.roamTo = this.thisSide(state, p, this.roamTo.x, this.roamTo.z);
      }
      this.roamT = rand(1.2, 2.6);
      this.roamSprint = Math.random() < 0.4;
    }
    let { x: mx, z: mz } = this.goTo(p, this.roamTo.x, this.roamTo.z);
    const esc = this.tornadoEscape(state, p);
    if (esc) { mx = esc.x * esc.w; mz = esc.z * esc.w; this.roamSprint = true; }
    for (const d of this.vehicleDangers(state, p, cfg)) {
      const side = (p.x - d.x) * -d.hz + (p.z - d.z) * d.hx >= 0 ? 1 : -1;
      mx += -d.hz * side * 3; mz += d.hx * side * 3;
    }
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    c.moveX = mx; c.moveZ = mz;
    c.sprint = this.roamSprint && p.stance !== 'roll';
    // Look where it's going, unhurried.
    if (ml > 0.2) {
      const delta = wrap(Math.atan2(mz, mx) - this.aim), maxTurn = this.skill.turnRate * 0.45 * dt;
      this.aim = wrap(this.aim + Math.max(-maxTurn, Math.min(maxTurn, delta)));
    }
    c.aim = this.aim;
    // A roll for the fun of it, about once every few seconds.
    if (this.rollTicks === 0 && ml > 0.5 && p.rollCooldownTicks === 0 && p.stance !== 'roll' && Math.random() < 0.3 * dt
      && this.safeRoll(state, p, mx, mz, this.lethalLines(state, p), cfg)) this.startRoll(mx, mz, 2);
    if (this.rollTicks > 0) { this.rollTicks--; c.roll = true; c.moveX = this.rollDir.x; c.moveZ = this.rollDir.z; }
    return c;
  }

  private reset() {
    this.plan = 'reposition'; this.planT = 0; this.fireTicks = 0; this.rollTicks = 0; this.seenFor = 0; this.hiddenFor = 0; this.detour = 0;
    this.goal = null; this.railCommit = false;
  }

  /** Can a shot from p's muzzle reach o without hitting a box? */
  private lineOfSight(state: GameState, p: PlayerState, o: PlayerState): boolean {
    const dx = o.x - p.x, dz = o.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return true;
    if (d > BRUSH_SEE && concealed(state.arena, o)) return false; // hidden in the brush
    const ux = dx / d, uz = dz / d;
    const { x: ox, z: oz } = shotOrigin(p.x, p.z, aimThrough(p.x, p.z, o.x, o.z));
    // Check the center and both edges of the body so a half-covered target still counts.
    const r = 0.3;
    for (const s of [0, -1, 1]) {
      const tx = o.x - uz * r * s, tz = o.z + ux * r * s;
      const ex = tx - ox, ez = tz - oz;
      const el = Math.hypot(ex, ez);
      if (rayToWorld(state.arena, ox, oz, ex / el, ez / el, el + 1) >= el - 0.05) return true;
    }
    return false;
  }
}

/**
 * Pool Brawl: the best pot this bot has right now, as the point on the ball to put the shot on.
 * Its own balls (the 8 once they're all down), into any pocket, with the cut under 60 degrees and
 * nothing in the way of the shot or the ball's run to the pocket. Null when there's no good one.
 */
function potShot(state: GameState, p: PlayerState, cfg: Config): { x: number; z: number } | null {
  const pool = state.pool!;
  const r = cfg.poolBallRadius;
  const cleared = pool.sunk[p.id] >= pool.owned[p.id];
  const mine = pool.balls.filter((b) => !b.down && (cleared ? b.id === 8 : b.owner === p.id));
  let best: { x: number; z: number } | null = null, bestScore = Infinity;
  for (const b of mine) for (const k of state.arena.pockets ?? []) {
    const tx = k.x - b.x, tz = k.z - b.z, td = Math.hypot(tx, tz);
    if (td < 1e-3) continue;
    const ux = tx / td, uz = tz / td;
    const cx = b.x - ux * r, cz = b.z - uz * r; // strike here to send it at the pocket
    const sx = cx - p.x, sz = cz - p.z, sd = Math.hypot(sx, sz);
    if (sd < 2 || sd > 22) continue;
    const cos = (sx * ux + sz * uz) / sd;
    if (cos < 0.5) continue;
    const a = aimThrough(p.x, p.z, cx, cz);
    const o = shotOrigin(p.x, p.z, a);
    const ox = cx - o.x, oz = cz - o.z, od = Math.hypot(ox, oz);
    const first = rayToBalls(pool, o.x, o.z, ox / od, oz / od, 60, r);
    if (first.index < 0 || pool.balls[first.index] !== b) continue;
    // Nothing else on the ball's way to the pocket.
    const blocked = pool.balls.some((c) => {
      if (c === b || c.down) return false;
      const t = (c.x - b.x) * ux + (c.z - b.z) * uz;
      if (t < 0 || t > td) return false;
      return Math.abs((c.x - b.x) * uz - (c.z - b.z) * ux) < 2 * r;
    });
    if (blocked) continue;
    const score = sd + td * 1.5 - cos * 6;
    if (score < bestScore) { bestScore = score; best = { x: cx, z: cz }; }
  }
  return best;
}
