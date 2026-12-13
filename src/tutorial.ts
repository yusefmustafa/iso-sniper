import { HOT_NAMES } from './sim/hot';
import type { Command, GameState, PlayerState, PowerupKind, SimEvent } from './sim/types';
import { POWERUP_FIELD } from './sim/types';
import { rayToWorld } from './sim/arena';
import { bounceDir } from './sim/sim';
import { config } from './config';
import type { ControlScheme } from './render/hud';
import { perScheme } from './input/controlLabels';
import type { DummyMode } from './render/sandbox';
import { POWERUP_NAMES } from './render/powerIcons';

/**
 * The first-time tutorial (yusef 2026-12-03, reworked the same day after a PM + UX pass). Desktop and
 * phone versions that differ only in how shooting is taught. Three sections on the Firing Range map:
 *   1. Controls: move, sprint, roll; hip fire (on a phone: the always-on lock and switching targets
 *      by dragging SHOOT); Aim on a strafing dummy.
 *   2. Get hot: weak bots. 3, 6, then 9 kills in a row, a card for each reward, then a kill with the
 *      lightning blast itself.
 *   3. Power-ups: grab one, read what it does (the game waits), then use it.
 * The rules it keeps:
 *   - A step is a task (the game runs; done the moment you do it) or a card (the game is frozen until
 *     you continue). Every explanation is a card: nothing happens while you read.
 *   - A card closes only on its own confirm: tapping it, a click or Enter, A on a controller. Never on
 *     ROLL / Space / a queued shot, so playing can't close one unread.
 *   - A finished task shows its tick for a moment before the next thing appears.
 *   - Wording stays short: what to do, not how the lesson is built ("Get 3 kills in a row").
 */

const SEEN_KEY = 'snipefight:tutorial';

/** Done or skipped once in this browser. */
export function tutorialSeen(): boolean {
  try { return !!localStorage.getItem(SEEN_KEY); } catch { return true; } // no storage: never force it
}
export function markTutorialSeen(how: 'done' | 'skipped') {
  try { localStorage.setItem(SEEN_KEY, how); } catch { /* not saved */ }
}

/** What the tutorial can do to the Firing Range (main.ts provides it). */
export interface TutorialWorld {
  readonly state: GameState;
  /** The player the always-on lock (touch, sticks) is on, or null. */
  lockTarget(): number | null;
  /** Everyone but you leaves. */
  clearTargets(): void;
  addDummy(at: { x: number; z: number }, mode: DummyMode): number | null;
  setDummyMode(slot: number, mode: DummyMode): void;
  /** Weak bots that shoot at everyone. */
  addBots(spots: { x: number; z: number }[]): void;
  /** Kills in a row for the three hot streak rewards. */
  readonly tiers: readonly [number, number, number];
  /** Replace the power-ups on the floor (none: []). */
  setPickups(list: { kind: PowerupKind; x: number; z: number }[]): void;
}

type Text = string | Record<ControlScheme, string>;
const say = (t: Text | undefined, s: ControlScheme) => (t === undefined ? '' : typeof t === 'string' ? t : t[s]);

interface Tick { me: PlayerState; cmd: Command; events: SimEvent[]; dt: number; w: TutorialWorld; mem: Record<string, number> }

interface Step {
  section: number;
  /** A card: the game freezes until you continue. Otherwise a task the game checks each tick. */
  card?: boolean;
  title: string;
  text: Text;
  /** Seconds of `doing` that count as done (tasks with a hold bar). */
  hold?: number;
  enter?(w: TutorialWorld, mem: Record<string, number>): void;
  /** Task: true once done. With `hold`, true while doing it. */
  check?(t: Tick): boolean;
  /** Replaces `text` while it returns something (a nudge after a near miss). */
  hint?(mem: Record<string, number>): Text | undefined;
  /** A count shown on the task card ("4 / 9"). */
  count?(t: { me: PlayerState; mem: Record<string, number> }): string;
  /** Runs every tick of the task, done or not (keeps the lesson's world in order; may raise a card). */
  watch?(t: Tick, tut: Tutorial): void;
}

const SECTIONS = ['Controls', 'Get hot', 'Power-ups'];
const DAMAGE_KINDS: PowerupKind[] = ['railshot', 'grenade', 'rocket', 'ricochet', 'tripwire'];

/** A spot near `from` (offset by dx, dz), kept inside the Firing Range's open floor. */
const near = (from: { x: number; z: number }, dx: number, dz: number) => ({
  x: Math.max(-16, Math.min(16, from.x + dx)), z: Math.max(-9, Math.min(9, from.z + dz)),
});
/** Dummies stand toward the middle from wherever you are. */
const ahead = (me: PlayerState, d: number, side = 0) => {
  const dir = me.x > 4 ? -1 : 1;
  return near(me, dir * d, side);
};
/** Several spots in a row `d` ahead, `sides` apart from each other (the whole row kept on the floor, so none overlap at an edge). */
const row = (me: PlayerState, d: number, sides: number[]) => {
  const reach = Math.max(...sides.map(Math.abs));
  const mid = { x: me.x, z: Math.max(-9 + reach, Math.min(9 - reach, me.z)) };
  const dir = me.x > 4 ? -1 : 1;
  return sides.map((s) => near(mid, dir * d, s));
};

/** Nothing that stops a shot between a and b. */
const clear = (w: TutorialWorld, a: { x: number; z: number }, b: { x: number; z: number }) => {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
  return d < 0.01 || rayToWorld(w.state.arena, a.x, a.z, dx / d, dz / d, d) >= d - 0.3;
};
/**
 * The Ricochet dummy (yusef 2026-12-12: "make the bankshot easier"): beside the side wall nearest you, at a
 * spot a bank off that wall can reach by the game's real bounce rule (no help bending the shot onto it:
 * yusef 2026-12-13 "let the user actually learn"), with nothing in the way of the bank.
 */
function bankSpot(w: TutorialWorld, me: PlayerState) {
  const a = w.state.arena, side = me.z > 0 ? 1 : -1, wallZ = side * (a.depth / 2), dz = side * (a.depth / 2 - 1.8);
  const dir = me.x > 4 ? -1 : 1;
  const endX = a.width / 2 - 4; // away from the end walls too, so it's plainly the side wall you bank off
  for (const d of [7, 8, 6, 9, 5, 10, 11, 4]) for (const s of [dir, -dir]) {
    const x = me.x + s * d;
    if (Math.abs(x) > endX) continue;
    const spot = { x, z: dz };
    if (canBank(w, me, spot, wallZ, side)) return spot;
  }
  return { x: Math.max(-endX, Math.min(endX, ahead(me, 8).x)), z: dz };
}

/** Some spot on the side wall at wallZ where a shot from `me` bounces (Config.ricochetRule) straight into `spot`. */
function canBank(w: TutorialWorld, me: { x: number; z: number }, spot: { x: number; z: number }, wallZ: number, side: number) {
  const lo = Math.min(me.x, spot.x) - 6, hi = Math.max(me.x, spot.x) + 6;
  const nz = -side, bz = wallZ - side * 0.05;
  for (let bx = lo; bx <= hi; bx += 0.1) {
    const b = { x: bx, z: bz };
    const ix = bx - me.x, iz = bz - me.z, il = Math.hypot(ix, iz);
    const [ox, oz] = bounceDir(w.state, 0, bx, bz, ix / il, iz / il, 0, nz, 50, config);
    // How close the bounced line passes the dummy (ahead of the wall only).
    const px = spot.x - bx, pz = spot.z - bz, along = px * ox + pz * oz;
    if (along <= 0 || Math.abs(px * oz - pz * ox) > 0.3) continue;
    if (clear(w, me, b) && clear(w, b, spot)) return true;
  }
  return false;
}

const myShot = (t: Tick, aimed?: boolean) => t.events.some((e) => e.type === 'shot' && e.player === t.me.id && e.hit !== null && e.hit !== t.me.id && (aimed === undefined || e.aimed === aimed));
const killsOf = (w: TutorialWorld) => w.state.stats.kills[0] ?? 0;
/** Press on a keyboard or controller, tap on a touch screen. */
const press = (s: ControlScheme) => (s === 'touch' ? 'Tap' : 'Press');

function buildSteps(mobile: boolean, tiers: readonly [number, number, number]): Step[] {
  const steps: Step[] = [];

  // ---- 1. Controls: moving
  steps.push(
    { section: 0, title: 'Move', text: perScheme((c, s) => (s === 'touch' ? 'Drag your left thumb.' : `Use ${c('move')}.`)), hold: 1,
      enter: (w) => { w.clearTargets(); w.setPickups([]); },
      check: (t) => Math.hypot(t.cmd.moveX, t.cmd.moveZ) > 0.3 && t.me.stunTicks <= 0 },
    { section: 0, title: 'Sprint', text: perScheme((c, s) => (s === 'touch' ? 'Push your thumb to the edge.' : (s === 'pad' ? `Push the left stick all the way, or click ${c('sprint')}.` : `Hold ${c('sprint')} while you move.`))), hold: 0.8,
      check: (t) => t.me.stance === 'sprint' },
    { section: 0, title: 'Roll', text: perScheme((c, s) => `${press(s)} ${c('roll')}. Rolls dodge shots.`),
      check: (t) => t.events.some((e) => e.type === 'roll' && e.player === t.me.id) },
  );

  // ---- 1. Controls: shooting (where the two versions differ)
  const twoDummies = (w: TutorialWorld) => {
    const me = w.state.players[0];
    w.clearTargets();
    for (const at of row(me, 9, [-3.5, 3.5])) w.addDummy(at, 'still');
  };
  const SHOOT: Text = perScheme((c, s) => `${press(s)} ${c('shoot')}. Hip shots spread, so get close.`);
  if (mobile) {
    steps.push(
      { section: 0, card: true, title: 'Shooting', text: perScheme((c) => `${c('shoot')} locks onto an enemy for you. The ring shows your target.`), enter: twoDummies },
      { section: 0, title: 'Switch targets', text: perScheme((c, s) => (s === 'touch' ? 'Drag SHOOT toward the other dummy.' : `Point ${c('look')} at the other dummy.`)),
        check: (t) => {
          const lock = t.w.lockTarget();
          if (lock === null) return false;
          if (!t.mem.first) { t.mem.first = lock + 1; return false; }
          return lock + 1 !== t.mem.first;
        } },
      { section: 0, title: 'Shoot a dummy', text: SHOOT, check: (t) => myShot(t) },
    );
  } else {
    steps.push({ section: 0, title: 'Shoot a dummy', text: SHOOT, enter: twoDummies, check: (t) => myShot(t) });
  }
  steps.push({
    section: 0, title: 'Aim',
    text: perScheme((c, s) => (s === 'touch' ? 'Hold AIM, drag the laser onto the moving dummy, let go.' : `Hold ${c('aim')} for a laser, then ${c('shoot')}. Hit the moving dummy.`)),
    enter: (w) => { const me = w.state.players[0]; w.clearTargets(); w.addDummy(ahead(me, 10), 'strafe'); },
    check: (t) => myShot(t, true),
  });

  // ---- 2. Get hot
  /** Dying costs the streak in a match. Here it only drops back to the reward you had (`floor`), and says so once. */
  const keepStreak = (floor: number) => (t: Tick, tut: Tutorial) => {
    if (t.me.hp <= 0) {
      if (!tut.told.died) { tut.told.died = true; tut.interrupt('You died', 'In a match, dying resets your streak.'); }
    } else if (t.me.streak < floor) t.me.streak = floor;
  };
  const streakTask = (goal: number, floor: number): Step => ({
    section: 1, title: `Get ${goal} kills in a row`, text: '',
    count: ({ me }) => `${Math.min(me.streak, goal)} / ${goal}`,
    watch: keepStreak(floor),
    check: (t) => t.me.hp > 0 && t.me.streak >= goal,
  });
  steps.push(
    { section: 1, card: true, title: 'Get hot', text: `Consecutive kills grant you enhanced abilities. ${tiers[0]}: ${HOT_NAMES[1]} ${tiers[1]}: ${HOT_NAMES[2]} ${tiers[2]}: ${HOT_NAMES[3]}`,
      enter: (w) => {
        w.clearTargets();
        const me = w.state.players[0];
        me.streak = 0;
        const [a, b] = row(me, 12, [-6, 6]);
        w.addBots([a, row(me, 16, [-6, 0, 6])[1], b]);
      } },
    streakTask(tiers[0], 0),
    { section: 1, card: true, title: HOT_NAMES[1], text: `${tiers[0]} in a row. You run faster and reload quicker.` },
    streakTask(tiers[1], tiers[0]),
    { section: 1, card: true, title: HOT_NAMES[2], text: perScheme((c, s) => `${tiers[1]} in a row. Your roll is now a Phase dash. ${press(s)} ${c('roll')} to dash.`) },
    streakTask(tiers[2], tiers[1]),
    { section: 1, card: true, title: HOT_NAMES[3], text: `${tiers[2]} in a row. Lightning now strikes near your closest enemy every few seconds.` },
    // The top reward, seen for real: since yusef 2026-12-05 it strikes on its own round you (no dash), so watch it land.
    { section: 1, title: 'Watch the lightning', text: 'Marks show where it will hit. It never hits you.',
      watch: keepStreak(tiers[2]),
      check: (t) => t.events.some((e) => e.type === 'stormStrike' && e.owner === t.me.id) },
  );

  // ---- 3. Power-ups
  const usesLeft = (me: PlayerState, kind: PowerupKind) => me[POWERUP_FIELD[kind]] as number;
  /** Only the power-up being taught is in your hands, and no streak rewards muddy it. */
  const only = (kind: PowerupKind | null) => (t: Tick) => {
    t.me.streak = 0;
    for (const k of DAMAGE_KINDS) if (k !== kind && usesLeft(t.me, k) > 0) (t.me[POWERUP_FIELD[k]] as number) = 0;
  };
  /** The pickup is on the floor until you hold it (it comes back if it was lost). */
  const offer = (kind: PowerupKind) => (t: Tick) => {
    if (usesLeft(t.me, kind) === 0 && t.me.hp > 0 && !t.w.state.pickups.some((k) => k.kind === kind)) t.w.setPickups([{ kind, ...ahead(t.me, 3, -1.5) }]);
  };
  steps.push(
    { section: 2, card: true, title: 'Power-ups', text: 'Walk over a power-up to grab it.',
      enter: (w) => {
        w.clearTargets();
        w.setPickups([]);
        const me = w.state.players[0];
        me.streak = 0; // the power-ups are the lesson now, not the lightning
        w.state.strikes = [];
      } },
    { section: 2, title: 'Grab the Shield', text: '',
      watch: (t) => { only(null)(t); if (t.me.shield === 0) offer('shield')(t); },
      check: (t) => t.me.shield > 0 },
    { section: 2, card: true, title: 'Shield', text: 'It blocks one hit. A dummy is about to shoot you.' },
    { section: 2, title: 'Take the hit', text: 'The Shield blocks it.',
      enter: (w) => { const me = w.state.players[0]; w.clearTargets(); w.addDummy(ahead(me, 8), 'still'); },
      watch: (t) => {
        only(null)(t);
        // The dummy raises its rifle a moment after you continue, not the instant the card closes.
        t.mem.t = (t.mem.t ?? 0) + t.dt;
        if (t.mem.t > 1 && !t.mem.armed) { t.mem.armed = 1; t.w.setDummyMode(1, 'shoot'); }
        // Still no hit after a while (cover in the way, or you wandered off): the dummy comes to you from another side.
        if (t.mem.t > 6 && !t.mem.popped) {
          t.mem.t = 2; t.mem.tries = (t.mem.tries ?? 0) + 1;
          const [dx, dz] = [[6, 0], [0, 5], [-6, 0], [0, -5]][t.mem.tries % 4];
          t.w.clearTargets();
          t.w.addDummy(near(t.me, dx, dz), 'shoot');
        }
        // The Shield went some other way: here is another.
        if (t.me.shield === 0 && !t.mem.popped) offer('shield')(t);
      },
      check: (t) => { if (t.events.some((e) => e.type === 'shieldBreak' && e.player === t.me.id)) t.mem.popped = 1; return !!t.mem.popped; } },
  );
  const WHAT: Record<string, string> = {
    railshot: 'One lethal beam that goes through walls.',
    grenade: 'Shoot grenades that explode on impact.',
    rocket: 'Fire a rocket that destroys everything in a large radius.',
    ricochet: 'Your shots bounce off walls.',
    tripwire: 'An aimed shot leaves a wire that kills whoever touches it.',
  };
  const HOW: Record<string, Record<ControlScheme, string>> = {
    railshot: perScheme((c, s) => `Hold ${c('aim')} to charge, then ${s === 'touch' ? 'let go' : c('shoot')}.`),
    grenade: perScheme((c, s) => `${press(s)} ${c('shoot')} to lob one ${s === 'kbm' ? 'where you point' : 'at your target'}.`),
    // yusef 2026-12-13: "Hold right click to aim and then shoot."
    rocket: perScheme((c, s) => `Hold ${c('aim')} to aim and then ${s === 'touch' ? 'let go to shoot' : c('shoot')}.`),
    ricochet: perScheme((c) => `Hold ${c('aim')} to see the path.`),
    // yusef 2026-12-13: Tripwire only from Aim, like the Rail Gun and Launcher.
    tripwire: perScheme((c, s) => `Hold ${c('aim')} across its path, then ${s === 'touch' ? 'let go' : c('shoot')}.`),
  };
  const named = (k: PowerupKind) => POWERUP_NAMES[k].charAt(0) + POWERUP_NAMES[k].slice(1).toLowerCase().replace(/ (\w)/g, (_, c: string) => ` ${c.toUpperCase()}`);
  DAMAGE_KINDS.forEach((kind) => {
    const how = HOW[kind];
    steps.push(
      { section: 2, title: `Grab the ${named(kind)}`, text: '',
        enter: (w) => {
          const me = w.state.players[0];
          // A fresh dummy for each: standing still, except
          //  - Ricochet: beside the side wall, so there is a wall right there to bank a shot off;
          //  - Tripwire: walking a fixed line across the range (it starts once you hold the wire).
          w.clearTargets();
          w.addDummy(kind === 'ricochet' ? bankSpot(w, me) : ahead(me, 9), 'still');
          w.setPickups([]);
        },
        watch: (t) => { only(kind)(t); offer(kind)(t); },
        check: (t) => usesLeft(t.me, kind) > 0 },
      { section: 2, card: true, title: named(kind), text: { kbm: `${WHAT[kind]} ${how.kbm}`, pad: `${WHAT[kind]} ${how.pad}`, touch: `${WHAT[kind]} ${how.touch}` } },
      { section: 2, title: kind === 'ricochet' ? 'Kill the dummy with a bounce' : 'Kill the dummy', text: how,
        hint: (mem) => (kind === 'ricochet' && mem.direct ? 'Direct hits don\'t count. Bounce it off a wall.' : kind === 'tripwire' && mem.hip ? { kbm: `Only an aimed shot sets it. ${how.kbm}`, pad: `Only an aimed shot sets it. ${how.pad}`, touch: `Only an aimed shot sets it. ${how.touch}` } : undefined),
        enter: (w, mem) => {
          // Ricochet: set the dummy up again from where you are now (you walked to the power-up), so the bank is open.
          if (kind === 'ricochet') { w.clearTargets(); w.addDummy(bankSpot(w, w.state.players[0]), 'still'); }
          mem.kills = killsOf(w); mem.had = usesLeft(w.state.players[0], kind); w.setDummyMode(1, kind === 'tripwire' ? 'patrol' : 'still');
        },
        watch: (t) => {
          only(kind)(t);
          // Ricochet: three bounces without the kill (you moved, or cover got in the way): the dummy moves to an open spot.
          if (kind === 'ricochet') {
            if (t.events.some((e) => e.type === 'shot' && e.player === t.me.id && !!e.bounce)) t.mem.tries = (t.mem.tries ?? 0) + 1;
            if ((t.mem.tries ?? 0) >= 3) { t.mem.tries = 0; t.w.clearTargets(); t.w.addDummy(bankSpot(t.w, t.me), 'still'); t.mem.kills = killsOf(t.w); }
          }
          const left = usesLeft(t.me, kind);
          if (left < t.mem.had) t.mem.used = 1; // (stays set: a grenade or a wire can land its kill after the last one is spent)
          t.mem.had = left;
          offer(kind)(t); // used up without the kill: another one on the floor
        },
        check: (t) => {
          const kills = killsOf(t.w), got = kills > t.mem.kills;
          t.mem.kills = kills;
          if (kind === 'ricochet') {
            // Only a shot that came off a wall counts (yusef 2026-12-03): a straight hit teaches nothing.
            if (t.events.some((e) => e.type === 'shot' && e.player === t.me.id && !!e.bounce && e.hit !== null && e.hit !== t.me.id)) return true;
            if (got) t.mem.direct = 1;
            return false;
          }
          // Tripwire: a hip kill doesn't string the wire (aimed shots only since 2026-12-13), so say how.
          if (kind === 'tripwire' && got && !t.mem.used) t.mem.hip = 1;
          return got && !!t.mem.used;
        } },
    );
  });
  steps.push({ section: 2, card: true, title: 'You\'re ready', text: '' }); // just the title + Play (yusef 2026-12-13 dropped "Go snipe your friends.")
  return steps;
}

/** Seconds a card waits before it can be closed (so whatever you were pressing as it appeared doesn't skip it). */
const CARD_GUARD = 0.8;
/** Seconds a finished task shows its tick before the next step. */
const DONE_BEAT = 0.9;

export class Tutorial {
  private readonly steps: Step[];
  private step = -1;
  private mem: Record<string, number> = {};
  private held = 0;
  /** A card shown over the current task (you died). */
  private extra: { title: string; text: string } | null = null;
  private cardT = 0;
  /** Counts down while a finished task shows its tick; 0 = not finished. */
  private doneT = 0;
  private prevPress = true;
  private scheme: ControlScheme = 'kbm';
  private readonly el: HTMLDivElement;
  private key = '';
  private finished = false;
  /** Things said once per run. */
  readonly told: { died?: boolean } = {};

  /** `onEnd` runs once: `done` true after the last step, false when skipped. */
  constructor(private readonly w: TutorialWorld, readonly mobile: boolean, private readonly onEnd: (done: boolean, step: string) => void) {
    this.steps = buildSteps(mobile, w.tiers);
    this.el = document.createElement('div');
    this.el.className = 'tutorial';
    this.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-tut="skip"]')) this.skip();
      // Anywhere on the card continues. With a mouse, so does anywhere else (a captured mouse clicks "the game").
      else if ((t.closest('.tut-card.big') || this.scheme === 'kbm') && this.frozen && this.cardT >= CARD_GUARD) this.next();
    });
    document.body.append(this.el);
  }

  /** Called once the Firing Range is set up. */
  start() { this.go(0); }

  /** Test builds: jump straight to the first step of a section (0..2), running the steps' setup on the way. */
  jumpTo(section: number) {
    for (let i = this.step + 1; i < this.steps.length; i++) {
      this.go(i);
      if (this.steps[i].section >= section) return;
    }
  }
  /** Test builds: on to the next step, as if this one were done. */
  skipStep() { this.extra = null; this.go(this.step + 1); }

  get stepId() { const s = this.steps[this.step]; return s ? `${SECTIONS[s.section]}: ${s.title}` : 'end'; }

  /** A card is up: the game is frozen until it's closed. */
  get frozen() { return !this.finished && (!!this.extra || !!this.steps[this.step]?.card); }

  /** A card over the current task; the task carries on once it's closed. */
  interrupt(title: string, text: string) {
    this.extra = { title, text };
    this.cardT = 0;
    this.prevPress = true;
  }

  private go(i: number) {
    this.step = i;
    this.held = 0;
    this.doneT = 0;
    this.mem = {};
    this.cardT = 0;
    this.prevPress = true;
    if (i >= this.steps.length) { this.end(true); return; }
    this.steps[i].enter?.(this.w, this.mem);
  }

  private next() {
    if (this.extra) { this.extra = null; this.cardT = 0; return; }
    this.go(this.step + 1);
  }

  /**
   * While frozen: the inputs this tick. Only a confirm closes the card: a click or Enter with a
   * mouse, A or Start on a controller, and on a touch screen nothing but tapping the card itself.
   * Never ROLL / Space, and the press must begin after the card has been up a moment.
   */
  /** The game is paused over the tutorial (menu, Settings): a press held now must be let go before it closes a card. */
  holdPress() { this.prevPress = true; }

  frozenTick(cmd: Command, dt: number) {
    if (this.finished) return;
    this.cardT += dt;
    const press = this.scheme === 'kbm' ? cmd.fire || cmd.start : this.scheme === 'pad' ? cmd.roll || cmd.start : false;
    const any = cmd.fire || cmd.roll || cmd.start; // (everything let go first, so a held button never counts)
    if (press && !this.prevPress && this.cardT >= CARD_GUARD) this.next();
    this.prevPress = any;
  }

  /** One sim tick of you (slot 0) playing a task. */
  tick(me: PlayerState, cmd: Command, events: SimEvent[], dt: number) {
    if (this.finished || this.frozen) return;
    if (this.doneT > 0) { // the tick is showing: then on to the next step
      this.doneT -= dt;
      if (this.doneT <= 0) this.go(this.step + 1);
      return;
    }
    const s = this.steps[this.step];
    const t: Tick = { me, cmd, events, dt, w: this.w, mem: this.mem };
    s.watch?.(t, this);
    if (!s.check) return;
    const ok = s.check(t);
    if (s.hold) {
      if (ok) this.held += dt;
      if (this.held >= s.hold) this.doneT = DONE_BEAT;
    } else if (ok) this.doneT = DONE_BEAT;
  }

  /** Each frame: draw the task or the card for this scheme. Hidden while a menu covers the game. */
  render(scheme: ControlScheme, hidden: boolean) {
    if (this.finished) return;
    this.scheme = scheme;
    this.el.classList.toggle('hide', hidden);
    const s = this.steps[this.step];
    if (!s) return;
    const done = this.doneT > 0;
    this.el.style.setProperty('--fill', s.hold ? Math.min(1, this.held / s.hold).toFixed(3) : '0');
    const me = this.w.state.players[0];
    const count = !this.extra && !s.card && s.count && me ? s.count({ me, mem: this.mem }) : '';
    const text = say(s.hint?.(this.mem) ?? s.text, scheme);
    const key = `${this.step}|${scheme}|${this.extra?.title ?? ''}|${count}|${done}|${text}`;
    if (key === this.key) return;
    const sameStep = key.split('|')[0] === this.key.split('|')[0] && !this.extra && !this.el.classList.contains('carded');
    this.key = key;
    const sections = SECTIONS.map((n, i) => `<i data-state="${i < s.section ? 'done' : i === s.section ? 'now' : 'next'}">${i + 1}. ${n}</i>`).join('');
    const skip = `<button class="tut-skip" data-tut="skip">Skip tutorial</button>`;
    const top = `<div class="tut-top"><span class="tut-sections">${sections}</span>${skip}</div>`;
    const card = this.extra ?? (s.card ? { title: s.title, text: say(s.text, scheme) } : null);
    if (card) {
      const last = !this.extra && this.step === this.steps.length - 1;
      const label = last ? 'Play' : 'Continue';
      // The button says what to do; beside it only the key that does the same, where there is one.
      const keycap = scheme === 'kbm' ? 'Enter' : scheme === 'pad' ? 'A' : '';
      this.el.innerHTML = `<div class="tut-scrim"></div><div class="tut-card big pop">${top}<b class="tut-title">${esc(card.title)}</b>${card.text ? `<p>${esc(card.text)}</p>` : ''}
        <div class="tut-go"><button class="primary" data-tut="next">${label}</button>${keycap ? `<kbd>${keycap}</kbd>` : ''}</div></div>`;
      this.el.classList.add('carded');
      return;
    }
    this.el.classList.remove('carded');
    this.el.innerHTML = `<div class="tut-card${sameStep ? '' : ' pop'}${done ? ' ok' : ''}">${top}<div class="tut-main"><b class="tut-title">${done ? '<span class="tut-tick">✓</span>' : ''}${esc(s.title)}</b>${count ? `<em>${esc(count)}</em>` : ''}</div>
      ${text ? `<p>${esc(text)}</p>` : ''}${s.hold ? '<div class="tut-bar"></div>' : ''}</div>`;
  }

  skip() { if (!this.finished) this.end(false); }

  private end(done: boolean) {
    this.finished = true;
    this.w.setPickups([]);
    this.el.remove();
    this.onEnd(done, this.stepId);
  }

  /** Remove without calling back (you left the Firing Range another way). */
  destroy() { this.finished = true; this.el.remove(); }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
