import type { Command, GameState, PlayerState, PowerupKind, SimEvent } from './sim/types';
import { POWERUP_FIELD } from './sim/types';
import type { ControlScheme } from './render/hud';
import type { DummyMode } from './render/sandbox';
import { POWERUP_NAMES, powerupTagline } from './render/powerIcons';

/**
 * The first-time tutorial (yusef 2026-12-03). Two versions, desktop and phone, that differ only in
 * how the controls are explained. Three sections on the Firing Range map:
 *   1. Controls: move, sprint, roll and why cover matters; hip fire (on a phone: the always-on lock
 *      and switching targets by dragging SHOOT); Aim on a strafing dummy.
 *   2. Get hot: three weak bots that shoot at everyone. Kills in a row; the game pauses at 3, 6 and 9
 *      to explain each reward.
 *   3. Power-ups: the Shield (a dummy shoots you to pop it), then each damage power-up used to kill
 *      the dummy.
 * A step is either a task (the game runs; it's done the moment you do it) or a card (the game
 * freezes until you continue). Skippable at any time.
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
  /** The control to press, on a chip. */
  key?: Text;
  /** Seconds of `doing` that count as done (tasks with a hold bar). */
  hold?: number;
  enter?(w: TutorialWorld, mem: Record<string, number>): void;
  /** Task: true once done. With `hold`, true while doing it. */
  check?(t: Tick): boolean;
  /** A count shown on the task card ("4 / 9"). */
  count?(t: { me: PlayerState; mem: Record<string, number> }): string;
  /** Watches the tick for moments worth a card of their own (the hot streak tiers). */
  watch?(t: Tick, tut: Tutorial): void;
}

const SECTIONS = ['Controls', 'Get hot', 'Power-ups'];
const DAMAGE_KINDS: PowerupKind[] = ['railshot', 'grenade', 'ricochet', 'tripwire'];

/** A spot near `from` (offset by dx, dz), kept inside the Firing Range's open floor. */
const near = (from: { x: number; z: number }, dx: number, dz: number) => ({
  x: Math.max(-16, Math.min(16, from.x + dx)), z: Math.max(-9, Math.min(9, from.z + dz)),
});
/** Dummies stand toward the middle from wherever you are. */
const ahead = (me: PlayerState, d: number, side = 0) => {
  const dir = me.x > 4 ? -1 : 1;
  return near(me, dir * d, side);
};

const myShot = (t: Tick, aimed?: boolean) => t.events.some((e) => e.type === 'shot' && e.player === t.me.id && e.hit !== null && e.hit !== t.me.id && (aimed === undefined || e.aimed === aimed));
const killsOf = (w: TutorialWorld) => w.state.stats.kills[0] ?? 0;

function buildSteps(mobile: boolean): Step[] {
  const steps: Step[] = [];

  // ---- 1. Controls: moving (the same on both, the controls named for the device)
  steps.push(
    { section: 0, title: 'Move', text: mobile ? 'Drag your left thumb to move.' : { kbm: 'Use WASD to move.', pad: 'Use the left stick to move.', touch: 'Drag your left thumb to move.' },
      key: mobile ? 'Left thumb' : { kbm: 'WASD', pad: 'Left stick', touch: 'Left thumb' }, hold: 0.6,
      enter: (w) => { w.clearTargets(); w.setPickups([]); },
      check: (t) => Math.hypot(t.cmd.moveX, t.cmd.moveZ) > 0.3 && t.me.stunTicks <= 0 },
    { section: 0, title: 'Sprint', text: mobile ? 'Push your thumb all the way to the edge to sprint.' : { kbm: 'Hold Shift while moving to sprint.', pad: 'Hold LB while moving to sprint.', touch: 'Push your thumb all the way to the edge to sprint.' },
      key: mobile ? 'Thumb to the edge' : { kbm: 'Hold Shift', pad: 'Hold LB', touch: 'Thumb to the edge' }, hold: 0.5,
      check: (t) => t.me.stance === 'sprint' },
    { section: 0, title: 'Roll', text: mobile ? 'Tap ROLL to roll the way you are moving.' : { kbm: 'Press Space to roll.', pad: 'Press A to roll.', touch: 'Tap ROLL to roll the way you are moving.' },
      key: mobile ? 'ROLL' : { kbm: 'Space', pad: 'A', touch: 'ROLL' },
      check: (t) => t.events.some((e) => e.type === 'roll' && e.player === t.me.id) },
    { section: 0, card: true, title: 'Keep moving', text: 'Standing still gets you shot. Keep moving, and roll behind cover whenever someone is lining you up. That is how you stay alive.' },
  );

  // ---- 1. Controls: shooting (where the two versions differ)
  const twoDummies = (w: TutorialWorld) => {
    const me = w.state.players[0];
    w.clearTargets();
    w.addDummy(ahead(me, 9, -3.5), 'still');
    w.addDummy(ahead(me, 9, 3.5), 'still');
  };
  if (mobile) {
    steps.push(
      { section: 0, card: true, title: 'Always locked on', text: 'SHOOT always aims at an enemy for you. The ring shows who you are locked onto. To switch targets, drag SHOOT toward another enemy.', enter: twoDummies },
      { section: 0, title: 'Switch targets', text: 'Drag SHOOT toward the other dummy. Slide back to the middle before you let go if you don\'t want to fire.', key: 'Drag SHOOT',
        check: (t) => {
          const lock = t.w.lockTarget();
          if (lock === null) return false;
          if (!t.mem.first) { t.mem.first = lock + 1; return false; }
          if (lock + 1 !== t.mem.first) { t.mem.switched = lock + 1; return true; }
          return false;
        } },
      { section: 0, title: 'Switch back', text: 'Now drag SHOOT back toward the first dummy.', key: 'Drag SHOOT',
        enter: (w, mem) => { mem.from = (w.lockTarget() ?? -1) + 1; },
        check: (t) => { const lock = t.w.lockTarget(); return lock !== null && lock + 1 !== t.mem.from; } },
      { section: 0, title: 'Hip fire', text: 'Tap SHOOT to fire from the hip. Hip shots spread, so they miss more the farther away the target is. Get close and take a dummy down.', key: 'Tap SHOOT',
        check: (t) => myShot(t) },
    );
  } else {
    steps.push(
      { section: 0, title: 'Hip fire', text: { kbm: 'Left click fires from the hip. Hip shots spread, so they miss more the farther away the target is. Get close and take a dummy down.', pad: 'Point the right stick at a dummy to lock on and pull RT to fire from the hip. Hip shots spread, so they miss more the farther away the target is. Get close and take one down.', touch: 'Tap SHOOT to fire from the hip. Hip shots spread, so they miss more the farther away the target is. Get close and take a dummy down.' },
        key: { kbm: 'Left click', pad: 'RT', touch: 'Tap SHOOT' }, enter: twoDummies,
        check: (t) => myShot(t) },
    );
  }
  steps.push({
    section: 0, title: 'Aim', key: mobile ? 'Hold AIM, drag, lift' : { kbm: 'Hold right click', pad: 'Hold LT', touch: 'Hold AIM, drag, lift' },
    text: mobile ? 'For a precise shot, hold AIM. Drag to move your laser, then lift to fire straight along it. Hit the moving dummy.'
      : { kbm: 'For a precise shot, hold right click. Your shot follows the red laser exactly. Left click to fire and hit the moving dummy.', pad: 'For a precise shot, hold LT and steer the laser with the right stick. RT fires straight along it. Hit the moving dummy.', touch: 'For a precise shot, hold AIM. Drag to move your laser, then lift to fire straight along it. Hit the moving dummy.' },
    enter: (w) => { const me = w.state.players[0]; w.clearTargets(); w.addDummy(ahead(me, 10), 'strafe'); },
    check: (t) => myShot(t, true),
  });

  // ---- 2. Get hot
  const TIER_CARDS: [string, string][] = [
    ['3 in a row', 'You\'re hot: you run faster and reload quicker. Keep the streak going.'],
    ['6 in a row', 'Your roll is now a Phase dash: a quick blink that covers more ground. Try it.'],
    ['9 in a row', 'Every Phase dash now calls a lightning blast down on the nearest enemy. Try it next.'],
  ];
  steps.push(
    { section: 1, card: true, title: 'Get hot', text: 'Kill enemies in a row without dying and you heat up, with a reward at 3, 6 and 9 kills. These three bots shoot at everyone, but they miss a lot. Take them all out.',
      enter: (w) => {
        w.clearTargets();
        const me = w.state.players[0];
        me.streak = 0;
        w.addBots([ahead(me, 12, -6), ahead(me, 16, 0), ahead(me, 12, 6)]);
      } },
    { section: 1, title: 'Get hot', text: 'Take out the bots without dying.', key: 'Kills in a row',
      count: ({ me }) => `${Math.min(me.streak, 9)} / 9`,
      watch: (t, tut) => {
        for (const e of t.events) {
          if (e.type === 'hot' && e.player === t.me.id && e.tier >= 1 && e.tier <= 3) {
            const [title, text] = TIER_CARDS[e.tier - 1];
            tut.interrupt(title, text, e.tier === 3);
          }
        }
        // You went down: the streak starts over (once per death).
        if (t.me.hp <= 0 && !t.mem.down) { t.mem.down = 1; tut.interrupt('Streak lost', 'You died, so the streak starts over. Keep moving and use cover.'); }
        if (t.me.hp > 0) t.mem.down = 0;
      } },
    // Try the 9-streak reward for real (yusef 2026-12-03): a lightning kill before moving on.
    { section: 1, title: 'Lightning blast', text: mobile ? 'Tap ROLL to Phase dash. The lightning hits the enemy nearest you. Get a kill with it.'
      : { kbm: 'Press Space to Phase dash. The lightning hits the enemy nearest you. Get a kill with it.', pad: 'Press A to Phase dash. The lightning hits the enemy nearest you. Get a kill with it.', touch: 'Tap ROLL to Phase dash. The lightning hits the enemy nearest you. Get a kill with it.' },
      key: mobile ? 'ROLL' : { kbm: 'Space', pad: 'A', touch: 'ROLL' },
      check: (t) => {
        // Died before the blast landed: you come back still at 9, so you can try again.
        if (t.me.hp > 0 && t.me.streak < 9) t.me.streak = 9;
        return t.events.some((e) => e.type === 'stormStrike' && e.owner === t.me.id && e.hits.length > 0);
      } },
  );

  // ---- 3. Power-ups
  const usesLeft = (me: PlayerState, kind: PowerupKind) => me[POWERUP_FIELD[kind]] as number;
  steps.push(
    { section: 2, card: true, title: 'Power-ups', text: 'Power-ups show up around the map. Run into one to grab it. Each one changes your next few shots or saves you from a hit. Try them out.',
      enter: (w) => {
        w.clearTargets();
        const me = w.state.players[0];
        me.streak = 0; // the power-ups are the lesson now, not the lightning
        w.state.strikes = [];
      } },
    { section: 2, title: 'Shield', text: `${powerupTagline('shield')}. Grab it.`, key: 'Run into it',
      enter: (w) => w.setPickups([{ kind: 'shield', ...ahead(w.state.players[0], 3) }]),
      check: (t) => t.me.shield > 0 },
    { section: 2, card: true, title: 'Shield', text: `${powerupTagline('shield')}. When you continue, a dummy will shoot at you. Let it hit you and watch the Shield pop.` },
    { section: 2, title: 'Pop the Shield', text: 'Let the dummy shoot you. The Shield takes the hit for you.',
      enter: (w) => { const me = w.state.players[0]; w.clearTargets(); w.addDummy(ahead(me, 8), 'shoot'); },
      check: (t) => t.events.some((e) => e.type === 'shieldBreak' && e.player === t.me.id) },
  );
  const HOW: Record<string, Text> = {
    railshot: { kbm: 'Hold right click to kneel and charge, then left click. It fires straight through walls.', pad: 'Hold LT to kneel and charge, then pull RT. It fires straight through walls.', touch: 'Hold AIM to kneel and charge, then lift. It fires straight through walls.' },
    grenade: { kbm: 'Point at the dummy and left click to lob a grenade at that spot.', pad: 'Lock onto the dummy and pull RT to lob a grenade at it.', touch: 'Tap SHOOT to lob a grenade at the dummy.' },
    ricochet: { kbm: 'Shoot the dummy. Your shots bounce off walls, so you can bank them around cover.', pad: 'Shoot the dummy. Your shots bounce off walls, so you can bank them around cover.', touch: 'Shoot the dummy. Your shots bounce off walls, so you can bank them around cover.' },
    tripwire: { kbm: 'Shoot across the dummy\'s path. The wire it leaves kills whoever walks into it.', pad: 'Shoot across the dummy\'s path. The wire it leaves kills whoever walks into it.', touch: 'Shoot across the dummy\'s path. The wire it leaves kills whoever walks into it.' },
  };
  const named = (k: PowerupKind) => POWERUP_NAMES[k].charAt(0) + POWERUP_NAMES[k].slice(1).toLowerCase().replace(/ (\w)/g, (_, c: string) => ` ${c.toUpperCase()}`);
  DAMAGE_KINDS.forEach((kind, i) => {
    const mobileHow = typeof HOW[kind] === 'string' ? HOW[kind] : (HOW[kind] as Record<ControlScheme, string>).touch;
    steps.push(
      { section: 2, title: named(kind), text: `${powerupTagline(kind)}. Grab it.`, key: 'Run into it',
        enter: (w) => {
          const me = w.state.players[0];
          if (i === 0) { w.clearTargets(); w.addDummy(ahead(me, 9), 'still'); } // the shooting dummy goes; a still one takes its place
          w.setDummyMode(1, kind === 'tripwire' ? 'strafe' : 'still');
          w.setPickups([{ kind, ...ahead(me, 2.5, -2) }]);
        },
        check: (t) => usesLeft(t.me, kind) > 0 },
      // Picked up: the game holds while you read how it works (yusef 2026-12-03: too quick otherwise).
      { section: 2, card: true, title: named(kind), text: mobile ? `${powerupTagline(kind)}. ${mobileHow}`
        : { kbm: `${powerupTagline(kind)}. ${say(HOW[kind], 'kbm')}`, pad: `${powerupTagline(kind)}. ${say(HOW[kind], 'pad')}`, touch: `${powerupTagline(kind)}. ${mobileHow}` } },
      { section: 2, title: `Use the ${named(kind)}`, text: mobile ? mobileHow : HOW[kind], key: 'Kill the dummy',
        enter: (w, mem) => { mem.kills = killsOf(w); mem.had = usesLeft(w.state.players[0], kind); },
        check: (t) => {
          const left = usesLeft(t.me, kind);
          if (left < t.mem.had) t.mem.used = 1;
          t.mem.had = left;
          if (killsOf(t.w) > t.mem.kills && t.mem.used) return true;
          t.mem.kills = killsOf(t.w);
          // Used it all up (or died) without the kill: another one on the floor.
          if (left === 0 && !t.w.state.pickups.length) { t.mem.used = 0; t.w.setPickups([{ kind, ...ahead(t.me, 2.5, -2) }]); }
          return false;
        } },
    );
  });
  steps.push({ section: 2, card: true, title: 'You\'re ready', text: 'That\'s everything. Go snipe your friends.' });
  return steps;
}

/** Seconds a card waits before a press can close it (so the shot that ended a task doesn't skip it). */
const CARD_GUARD = 0.6;

export class Tutorial {
  private readonly steps: Step[];
  private step = -1;
  private mem: Record<string, number> = {};
  private held = 0;
  /** A card shown over the current task (a hot streak tier, a lost streak). `ends`: continuing it finishes the task. */
  private extra: { title: string; text: string; ends: boolean } | null = null;
  private cardT = 0;
  private prevPress = true;
  private readonly el: HTMLDivElement;
  private key = '';
  private finished = false;

  /** `onEnd` runs once: `done` true after the last step, false when skipped. */
  constructor(private readonly w: TutorialWorld, readonly mobile: boolean, private readonly onEnd: (done: boolean, step: string) => void) {
    this.steps = buildSteps(mobile);
    this.el = document.createElement('div');
    this.el.className = 'tutorial';
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-tut]') as HTMLElement | null;
      if (b?.dataset.tut === 'skip') this.skip();
      else if (b?.dataset.tut === 'next' && this.cardT >= CARD_GUARD) this.next();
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

  get stepId() { const s = this.steps[this.step]; return s ? `${SECTIONS[s.section]}: ${s.title}` : 'end'; }

  /** A card is up: the game is frozen until it's closed. */
  get frozen() { return !this.finished && (!!this.extra || !!this.steps[this.step]?.card); }

  interrupt(title: string, text: string, ends = false) {
    this.extra = { title, text, ends };
    this.cardT = 0;
    this.prevPress = true;
  }

  private go(i: number) {
    this.step = i;
    this.held = 0;
    this.mem = {};
    this.cardT = 0;
    this.prevPress = true;
    if (i >= this.steps.length) { this.end(true); return; }
    this.steps[i].enter?.(this.w, this.mem);
  }

  private next() {
    if (this.extra) {
      const ends = this.extra.ends;
      this.extra = null;
      this.cardT = 0;
      if (!ends) return;
    }
    this.go(this.step + 1);
  }

  /** While frozen: the inputs this tick (any fire, roll or Enter / Start closes the card). */
  frozenTick(cmd: Command, dt: number) {
    if (this.finished) return;
    this.cardT += dt;
    const press = cmd.fire || cmd.roll || cmd.start;
    if (press && !this.prevPress && this.cardT >= CARD_GUARD) this.next();
    this.prevPress = press;
  }

  /** One sim tick of you (slot 0) playing a task. */
  tick(me: PlayerState, cmd: Command, events: SimEvent[], dt: number) {
    if (this.finished || this.frozen) return;
    const s = this.steps[this.step];
    const t: Tick = { me, cmd, events, dt, w: this.w, mem: this.mem };
    s.watch?.(t, this);
    if (!s.check) return;
    const ok = s.check(t);
    if (s.hold) {
      if (ok) this.held += dt;
      if (this.held >= s.hold) this.go(this.step + 1);
    } else if (ok) this.go(this.step + 1);
  }

  /** Each frame: draw the task or the card for this scheme. Hidden while a menu covers the game. */
  render(scheme: ControlScheme, hidden: boolean) {
    if (this.finished) return;
    this.el.classList.toggle('hide', hidden);
    const s = this.steps[this.step];
    if (!s) return;
    this.el.style.setProperty('--fill', s.hold ? Math.min(1, this.held / s.hold).toFixed(3) : '0');
    const me = this.w.state.players[0];
    const count = !this.extra && !s.card && s.count && me ? s.count({ me, mem: this.mem }) : '';
    const key = `${this.step}|${scheme}|${this.extra?.title ?? ''}|${count}`;
    if (key === this.key) return;
    this.key = key;
    const sections = SECTIONS.map((n, i) => `<i data-state="${i < s.section ? 'done' : i === s.section ? 'now' : 'next'}">${i + 1}. ${n}</i>`).join('');
    const skip = `<button class="tut-skip" data-tut="skip">Skip tutorial</button>`;
    const top = `<div class="tut-top"><span class="tut-sections">${sections}</span>${skip}</div>`;
    const card = this.extra ?? (s.card ? { title: s.title, text: say(s.text, scheme) } : null);
    if (card) {
      const hint = scheme === 'kbm' ? 'or click / press Enter' : scheme === 'pad' ? 'or press A' : '';
      const last = !this.extra && this.step === this.steps.length - 1;
      this.el.innerHTML = `<div class="tut-scrim"></div><div class="tut-card big pop">${top}<b class="tut-title">${esc(card.title)}</b><p>${esc(card.text)}</p>
        <div class="tut-go"><button class="primary" data-tut="next">${last ? 'Play' : 'Continue'}</button>${hint ? `<span>${hint}</span>` : ''}</div></div>`;
      this.el.classList.add('carded');
      return;
    }
    this.el.classList.remove('carded');
    const chip = say(s.key, scheme);
    this.el.innerHTML = `<div class="tut-card pop">${top}<div class="tut-main"><b class="tut-title">${esc(s.title)}</b>${chip ? `<kbd>${esc(chip)}</kbd>` : ''}${count ? `<em>${esc(count)}</em>` : ''}</div>
      <p>${esc(say(s.text, scheme))}</p>${s.hold ? '<div class="tut-bar"></div>' : ''}</div>`;
  }

  skip() { if (!this.finished) this.end(false); }

  private end(done: boolean) {
    this.finished = true;
    this.el.remove();
    this.onEnd(done, this.stepId);
  }

  /** Remove without calling back (you left the Firing Range another way). */
  destroy() { this.finished = true; this.el.remove(); }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
