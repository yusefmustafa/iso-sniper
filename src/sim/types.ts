import { PARKED } from '../devTools';
/**
 * Plain-data simulation types. Everything here is serializable so the same
 * state can later be sent over the network, snapshotted, or rolled back.
 */

/** One player's input for one tick. Every device (keyboard+mouse, gamepad, network) produces this. */
export interface Command {
  moveX: number; // -1..1, world space
  moveZ: number; // -1..1, world space
  aim: number; // radians, world space, 0 = +X
  aimActive: boolean; // false when a gamepad's right stick is idle
  sprint: boolean;
  ads: boolean;
  fire: boolean; // held state; the sim detects presses
  roll: boolean; // held state; the sim detects presses
  reload: boolean; // held: reload the magazine (starts when it isn't full and isn't already reloading)
  start: boolean; // rematch request at the end of a match
  wait: boolean; // a phone still in portrait: hold the match's first countdown until it turns
  /** Blitz, between games: 0 nothing, 1 play the rotation's next map, 2 + i play MAP_IDS[i] instead. During a game, SKIP_GAME (dev builds) ends it. */
  next: number;
  /**
   * Meters from the muzzle to where the player is pointing: the mouse cursor, or how far a stick
   * or touch crosshair is pushed out (or the player it is locked onto). The Grenade Launcher lobs
   * to this range. Sent in 0.1 m steps (0 to 25.5 m).
   */
  aimDist: number;
}

export const emptyCommand = (): Command => ({
  moveX: 0, moveZ: 0, aim: 0, aimActive: false,
  sprint: false, ads: false, fire: false, roll: false, reload: false, start: false, wait: false, next: 0, aimDist: 8,
});

export type Stance = 'normal' | 'sprint' | 'roll' | 'kneel';

export interface PlayerState {
  id: number; // player slot, 0..3
  x: number;
  z: number;
  vx: number;
  vz: number;
  aim: number;
  hp: number;
  stance: Stance;
  ads: boolean;
  adsTicks: number; // ticks spent in ADS since it started or since the last shot
  boltTicks: number; // >0 while the bolt cycles
  boltTotalTicks: number; // length of the current bolt cycle (empowered shots reload faster)
  gunRaiseTicks: number; // >0 while the gun comes up after a sprint
  rollTicks: number; // ticks left in the current roll
  rollTotalTicks: number; // length of the current roll (a hot streak makes it shorter)
  rollDirX: number;
  rollDirZ: number;
  rollCooldownTicks: number;
  sinceRollTicks: number; // ticks since the last roll ended (for the kneel window)
  rollGuardTicks: number; // >0 in a roll's opening i-frames (Config.rollInvulnTime): player attacks pass through / miss
  rollStale: number; // roll back-off level (Config.rollStale): goes up a level per roll, wears off over time
  rollLevel: number; // the back-off level the current roll (and its cooldown) was taken at
  rollRestTicks: number; // ticks the roll has sat ready and unused since a back-off level last wore off
  fireBuffer: number; // ticks left on a buffered shot press
  rollBuffer: number; // ticks left on a buffered roll press
  knockX: number; // knockback velocity
  knockZ: number;
  knockTicks: number;
  stunTicks: number; // >0 right after being hit: no move, shoot or roll input
  invulnTicks: number;
  adsLock: boolean; // set by a hit: focus stays off until the focus button is released and pressed again // >0 after being hit: shots can't damage you (you can still shoot) // fractional during slow motion
  sprintRamp: number; // 0..1
  sprintBlockTicks: number; // >0 right after a shot out of a sprint: sprint can't resume yet
  prevFire: boolean;
  prevRoll: boolean;
  dummy: boolean; // training dummy: ignores commands
  // Power-ups (see sim/powerups.ts). All cleared on death.
  phaseCharges: number; // Phase: this many of your next rolls are instant blinks instead
  rollPhased: boolean; // the current 'roll' stance is a Phase blink (a short recovery), not a ground roll
  railshotShots: number; // Rail Gun: shots left as huge lethal beams through cover
  grenadeShots: number; // Grenade Launcher: grenades left to lob
  aimDist: number; // meters out the player is pointing (Command.aimDist): where a grenade would land
  ricochetShots: number; // rifle shots left that bounce off the first wall they hit
  tripwireShots: number; // rifle shots left that string a tripwire along their line
  shield: number; // Shield: hits a bubble shield will still absorb (it breaks on the first)
  fpsrailShots: number; // FPS Railgun (practice test): a Rail Gun whose charged shot is aimed in first person
  railWindTicks: number; // Rail Gun: >0 while the shot winds up after the press (it goes off when this reaches 0)
  rocketShots: number; // Rocket Launcher: rockets left (fired from a kneel with the tube on the shoulder)
  rocketQueued: number; // Rocket Launcher: 1 while a press waits for the tube to be shouldered (then it fires)
  shovedBy: number; // who last blew this player back with a rocket (-1: nobody); a map death soon after is their kill
  shovedTicks: number; // ticks left that a map death still counts as shovedBy's kill
  ammo: number; // rifle rounds left in the magazine (Config.magSize); full again on death
  reloading: number; // 1 while the bolt timer (boltTicks) is a magazine reload: no sprinting
  bloom: number; // hip spread right now in degrees (hipBloom): jumps up with speed, recovers over time
  streak: number; // kills in a row since this player last died (sim/hot.ts: 'hot' tiers)
  stormTicks: number; // tier 3: ticks until the next lightning strike around them (0 = not started)
}

/** A lightning strike the hot streak's storm has called: it shows its mark on the floor, then hits when `ticks` reaches 0. */
export interface Strike {
  id: number;
  owner: number; // whose storm (they and their team are never stunned)
  x: number; z: number;
  ticks: number; // until it hits
  total: number; // the warning it started with
}

/** The power-ups. Order matters: it is the index the RNG picks and the hash stores. */
export const POWERUP_KINDS = ['phase', 'railshot', 'grenade', 'ricochet', 'tripwire', 'shield', 'fpsrail', 'rocket'] as const;
export type PowerupKind = (typeof POWERUP_KINDS)[number];

/**
 * Power-ups come in categories (never shown to players). You hold at most one of each: taking
 * a new one drops whatever you had in the same category, and different categories stack.
 */
export type PowerupCategory = 'bullet' | 'dash' | 'shield';
export const POWERUP_CATEGORY: Record<PowerupKind, PowerupCategory> = {
  phase: 'dash', railshot: 'bullet', grenade: 'bullet', ricochet: 'bullet', tripwire: 'bullet', shield: 'shield', fpsrail: 'bullet', rocket: 'bullet',
};

/** The player field that counts what is left of each power-up. */
export const POWERUP_FIELD = {
  phase: 'phaseCharges', railshot: 'railshotShots', grenade: 'grenadeShots', ricochet: 'ricochetShots', tripwire: 'tripwireShots', shield: 'shield', fpsrail: 'fpsrailShots', rocket: 'rocketShots',
} as const satisfies Record<PowerupKind, keyof PlayerState>;

/**
 * A grenade in the air from a Grenade Launcher. It flies a high arc from (ox, oz) to (tx, tz),
 * over any cover, and goes off when it lands (`ticks` reaches 0). Everyone it was fired at sees
 * the landing marker the whole time it is up.
 */
export interface Grenade {
  id: number;
  owner: number;
  ox: number; oz: number; // where it left the muzzle
  tx: number; tz: number; // where it lands and blows up
  ticks: number; // ticks until it lands
  total: number; // ticks of flight it started with
}

/**
 * A rocket in flight from a Rocket Launcher (2026-12-05). It flies straight and fast along the aim
 * line from where it left the tube, and blows up on the first thing it meets: cover, a wall, a
 * player (not a teammate, not a roller's i-frames), the Experiment, a zombie, or the spot the
 * player aimed at (`left` meters of flight remaining).
 */
export interface Rocket {
  id: number;
  owner: number;
  ox: number; oz: number; // where it left the tube
  x: number; z: number; // where it is now
  dx: number; dz: number; // unit direction
  left: number; // meters until it reaches the aimed spot and goes off there
}

/** A power-up bubble on the floor. Run into it to take it. */
export interface Pickup {
  id: number; // unique in the match, so the renderer can follow it
  kind: PowerupKind;
  x: number;
  z: number;
  life: number; // ticks until it pops on its own (0 = stays until taken)
  pad: boolean; // practice pad: comes back after `cooldown` instead of going away
  cooldown: number; // practice pad: >0 while taken (hidden)
}

/**
 * A tripwire strung by a Tripwire shot. It is anchored where the shot landed (ax, az) and grows
 * from there back along the shot's line, past the shooter, to the far wall (bx, bz). Only the
 * part that has formed (`grown` meters from the anchor) is live. It kills anyone but its owner.
 */
export interface Tripwire {
  id: number;
  owner: number;
  ax: number; az: number; // anchor: where the shot landed
  bx: number; bz: number; // the far end, on a wall behind the shooter
  len: number; // anchor to far end, meters
  grown: number; // meters formed so far (grows to len)
  life: number; // ticks left (0 = lasts until tripped or the round ends)
  caught: number; // bit per player slot: already caught by this wire (it only stays up when tripwireSnap is off)
}

/**
 * What a Rail Gun leaves behind: for a moment after the blast its line stays lethal. Anyone but
 * the shooter whose body touches it (within railshotBeamRadius, like the beam) dies.
 */
export interface RailTrail {
  id: number;
  owner: number;
  ax: number; az: number; // where the beam started (the muzzle, or the bounce)
  bx: number; bz: number; // where it stopped
  life: number; // ticks left
  total: number; // ticks it started with (the renderer fades it out)
  caught: number; // bit per player slot: already struck by this trail (a Shield only absorbs it once)
}

export interface Box {
  x: number; // center
  z: number;
  w: number; // size along X
  d: number; // size along Z
  h: number; // height (render only for now)
  /** What the map draws here (render only: 'hay', 'car', ...). Missing: a plain block. */
  kind?: string;
}

/**
 * A piece of cover that drives around the map (highway traffic, a baggage train). Its box sits
 * in `arena.boxes` (from `arena.moverBase` on) and is moved there at the start of every tick to
 * where its path puts it at that tick, so it is a pure function of `state.tick`: rollback
 * rewinds it for free, and every peer agrees. Only + - * / and %: no trig, so no engine drift.
 */
export interface MoverDef {
  kind: string; // what the map draws ('car', 'truck', 'tug', 'cart', ...)
  len: number; // size along its heading
  wid: number; // size across it
  h: number;
  path: { x: number; z: number }[]; // axis-aligned legs (a diagonal leg uses a square box)
  closed: boolean; // a loop, or one way (both ends off the map, it jumps back to the start)
  period: number; // ticks for one run of the path
  offset: number; // ticks it is ahead of the others on the same path
  /** Holds still (where it is at this tick) until this tick. */
  from?: number;
  variant?: number; // render only: which color or model
  /** Runs into players: shoves them out of its way, sideways. */
  bump?: number;
  /**
   * Every moving object kills a player it runs into (they lose a point in Blitz; yusef, 2026-11-30:
   * "they should all kill you"). Only small, clearly harmless things are spared: set this for those.
   */
  harmless?: boolean;
  /**
   * While it moves, it runs into players over a box this many times its own (the Highrise
   * helicopter's crash and landing, 1.3x: yusef 2026-12-03). Its cover stays its own size.
   */
  danger?: number;
  /**
   * While it moves (and is inside it), it runs into everyone in this circle instead of its box: the
   * Highrise helicopter's crash takes the whole helipad (yusef 2026-12-13). Not scaled with the map.
   */
  zone?: { x: number; z: number; r: number };
  /**
   * Not cover: a hazard that flies past (the Airport's thrown suitcases, 2026-12-04). Its box in
   * arena.boxes waits far off the map, so shots and players pass where it is; it only runs into
   * players (from where moverAt has it).
   */
  ghost?: boolean;
  /**
   * A floating deck players can stand on and ride (the Venice ferry, yusef 2026-12-04: "you can get
   * on it and it just moves you across"). Not cover (it's a ghost too); wherever it is, the drops
   * under it are floor, and anyone standing on it is carried along with it. Never runs into anyone.
   */
  raft?: boolean;
  /**
   * Instead of a steady speed along `path`, where it is at given ticks of the period (the first
   * at tick 0), in between in a straight line. A pool ball struck by an unseen cue (Pool Hall):
   * resting, then rolling fast and slowing to a stop. `path` is unused then. A keyed mover only
   * runs into players while it rolls (KEYED_ROLL), so a ball at rest is plain cover.
   */
  keys?: { t: number; x: number; z: number }[];
  /**
   * A keyed mover that plays once a round (the Highrise helicopter crash): its period counts from
   * the start of the round (resetRound re-times it), and is long enough to never come round again.
   */
  once?: boolean;
  /** Ticks of the period something about it should be heard (the Highrise helicopter falling, then crashing). */
  sounds?: { t: number; what: MoverSound }[];
  /** The Airport's thrown suitcases (sim/bags.ts): every throw this mover makes in its period, picked by the sim's RNG. */
  lanes?: { from: { x: number; z: number }; to: { x: number; z: number }; dir: { x: number; z: number }; len: number; at: number; ticks: number }[];
  /** Keyed movers: ticks of the period it's struck (a clack) or comes off a cushion, for the sound. */
  hits?: { t: number; speed: number; cue: boolean }[];
  /** Keyed movers (8 Ball): for a roll starting at tick t of the period, how long before it its route lights up (render only). */
  warns?: { t: number; warn: number }[];
}

export interface Arena {
  width: number; // along X
  depth: number; // along Z
  boxes: Box[];
  /** 8-Ball mode: the table. Players walk around it (it blocks them), shots fly over it. */
  table?: EightTable;
  spawns: { x: number; z: number; aim: number }[];
  /** Blitz respawn points. Each map lists its own; the sim picks one far from everyone still alive. */
  respawns: { x: number; z: number }[];
  /** Pool Brawl tables only: holes along the rails. Balls and players whose center crosses one fall in. */
  pockets?: { x: number; z: number; r: number }[];
  /** The map id (MAPS in sim/arena.ts) this arena was built from. */
  map?: string;
  /** Drops: open air (off a train roof, a wing). Players can't walk into them; shots fly over. */
  holes?: Box[];
  /** Where each raft mover's deck is this tick (set by updateMovers): floor over the drops. */
  rafts?: Box[];
  /** Moving cover. Their boxes are arena.boxes[moverBase + i]. */
  movers?: MoverDef[];
  moverBase?: number;
  /** Brush: tall grass and ferns that hide whoever stands in it. Blocks nothing (see concealed). */
  brush?: Box[];
  /** Where power-ups appear on this map (random clear spots when missing). */
  powerSpots?: { x: number; z: number }[];
  /**
   * Floor outside the rectangle (the Highrise crane's jib), each overlapping the rectangle where it
   * joins it. Bodies can stand on it; shots pass the rectangle's edge where a deck crosses it, and
   * out over the drop there is no wall at all.
   */
  decks?: Box[];
  /**
   * The rectangle's edges are open air, not walls (the Bullet Train: the trains run on past both
   * ends and there's only sky off the sides). Bodies still stop there; shots fly on to their range.
   */
  openEdges?: boolean;
  /** A spot that gets each new power-up whenever it is free (see MapDef.powerFirst). */
  powerFirst?: { x: number; z: number };
  /** New power-ups go to the raft's deck first (see MapDef.powerRaft). */
  powerRaft?: boolean;
  /** Power-ups only drop from killed zombies, never spawn (see MapDef.powerDrops). */
  powerDrops?: boolean;
  /** This arena with cover blown up by rockets: the map as built (no cover missing). See sim/cover.ts. */
  intact?: Arena;
  /** The two fixed power-up pads (see MapDef.powerPads and padSpots in sim/powerups.ts). */
  powerPads?: { x: number; z: number }[];
  /**
   * The Old West tornado has torn this arena (sim/tornado.ts): how many slices of the chasm are
   * open, and the cover, respawn points and drops it had before (to rebuild from, and for the renderer).
   */
  rift?: { stage: number; boxes: Box[]; respawns: { x: number; z: number }[]; holes?: Box[] };
}

/** 'vote': Blitz, before each game, everyone votes for its map (yusef 2026-12-05). */
export type Phase = 'countdown' | 'playing' | 'roundEnd' | 'matchEnd' | 'vote';

/** A mover's sound cues: the Highrise helicopter starting its fall, and hitting the pad. */
export type MoverSound = 'bagWarn' | 'bagThrow' | 'bagBurst' | 'heliFall' | 'heliCrash' | 'hedgeWarn' | 'hedgeDown' | 'hedgeUp' | 'laserWarn' | 'laserOn' | 'laserOff' | 'laserZap' | 'carPass' | 'truckPass' | 'trainPass' | 'boatHorn' | 'tornadoWarn' | 'tornadoTouch' | 'tornadoLift';

export type SimEvent =
  | { type: 'shot'; player: number; fromX: number; fromZ: number; toX: number; toZ: number; charged: boolean; aimed: boolean; hit: number | null; hits: number[]; blocked: boolean;
      railshot?: boolean; // a Rail Gun: a huge lethal beam that went through cover
      bounce?: { x: number; z: number }; // a ricochet: the first wall it bounced off
      bounces?: { x: number; z: number }[]; // ...and every bounce in order: from -> bounces... -> to
    }
  | { type: 'tripwire'; wire: number; player: number; ax: number; az: number; bx: number; bz: number } // a wire is strung (it then grows from a to b)
  | { type: 'railBurn'; player: number; owner: number; x: number; z: number } // someone ran into a Rail Gun's lingering trail
  | { type: 'tripped'; wire: number; player: number; owner: number; x: number; z: number } // someone walked into a wire and it snapped
  | { type: 'mover'; what: MoverSound; x: number; z: number } // a mover's sound cue (MoverDef.sounds)
  | { type: 'bumped'; player: number; x: number; z: number; kind: string } // a moving vehicle shoved someone out of its way
  | { type: 'pickup'; player: number; kind: PowerupKind; x: number; z: number }
  | { type: 'phase'; player: number; fromX: number; fromZ: number; toX: number; toZ: number }
  | { type: 'gunDrop'; player: number; x: number; z: number; aim: number; rpg?: boolean } // the last grenade (or rocket: rpg) is spent, or the launcher was swapped for another gun power-up
  | { type: 'rocket'; rocket: number; player: number; fromX: number; fromZ: number; dirX: number; dirZ: number; dist: number } // a rocket leaves the tube (dist: where it would go off if nothing is in the way)
  | { type: 'shoved'; player: number; by: number; dirX: number; dirZ: number; dist: number } // a rocket's blast threw this player back (outside its kill ring)
  | { type: 'coverBroken'; boxes: number[]; x: number; z: number } // a rocket blew these pieces of cover apart (indices into the map's boxes)
  | { type: 'rocketBlast'; rocket: number; player: number; x: number; z: number; dirX: number; dirZ: number; hits: number[] } // it went off (hits: everyone in the blast, the shooter too)
  | { type: 'grenade'; grenade: number; player: number; fromX: number; fromZ: number; toX: number; toZ: number; ticks: number } // a grenade is lobbed
  | { type: 'zombie'; what: 'climb' | 'in' | 'claw' | 'swipe' | 'maul' | 'hit' | 'die'; i: number; x: number; z: number; fromX?: number; fromZ?: number } // the Haunted Manor's zombies (sim/zombies.ts)
  | { type: 'beast'; what: 'crack' | 'loose' | 'rear' | 'pounce' | 'land' | 'heave' | 'spit' | 'hit' | 'maul' | 'die' | 'claw' | 'swipe'; x: number; z: number; fromX?: number; fromZ?: number } // the Experiment (sim/beast.ts); rear/pounce carry the landing spot in fromX/fromZ
  | { type: 'blast'; grenade: number; player: number; x: number; z: number; hits: number[] } // it landed and went off (hits: everyone in the blast)
  | { type: 'shieldBreak'; player: number; by: number; dirX: number; dirZ: number } // a Shield bubble took a hit and broke
  | { type: 'targetHit'; player: number; target: number; x: number; z: number } // Practice Range: a pop-up target knocked down
  | { type: 'hit'; player: number; by: number; damage: number; dirX: number; dirZ: number }
  | { type: 'charged'; player: number }
  | { type: 'railWindup'; player: number } // a Rail Gun press: the shot goes off railWindupTime later
  | { type: 'boltReady'; player: number }
  | { type: 'roll'; player: number }
  | { type: 'hot'; player: number; tier: number; streak: number } // a kill streak reached a new hot tier (1..3)
  | { type: 'stormMark'; strike: number; owner: number; x: number; z: number; ticks: number } // a lightning strike was called here
  | { type: 'stormStrike'; strike: number; owner: number; x: number; z: number; hits: number[] } // it hit (hits: everyone stunned)
  | { type: 'kneel'; player: number }
  | { type: 'roundStart'; round: number }
  | { type: 'countdown'; secondsLeft: number }
  | { type: 'bigKill'; player: number; by: number; dist: number; why: 'long' } // a LONGSHOT kill from dist m (player = who died)
  | { type: 'reload'; player: number } // a magazine reload starts (empty, or the reload button)
  | { type: 'roundIn'; player: number; full: boolean } // one round loaded into the magazine (full: the last one)
  | { type: 'eliminated'; player: number; by: number; left: number; cause?: string } // left = players still standing; cause = what on the map did it (by === player), for the kill feed
  | { type: 'roundWon'; player: number; score: number[] }
  | { type: 'matchWon'; player: number; timeUp?: boolean }
  | { type: 'mapPicked'; map: number; spin: boolean } // Blitz: the map vote's result (a MAP_IDS index), as its reveal starts; spin: more than one map got votes
  | { type: 'respawn'; player: number }
  | { type: 'clock'; secondsLeft: number } // Blitz: the last ten seconds tick down
  | { type: 'overtime' } // Blitz: time ran out on a tie
  | { type: 'potted'; ball: number; owner: number; by: number; x: number; z: number; foul: boolean } // Pool Brawl: a ball dropped into a pocket (foul: the 8 ball went down too early)
  | { type: 'pocketed'; player: number; by: number; x: number; z: number } // Pool Brawl: a player fell into a pocket (by = who knocked them, or their own slot)
  | { type: 'ballHit'; ball: number; player: number; speed: number } // Pool Brawl: a fast ball slammed into a player
  | { type: 'eightLive'; player: number } // Pool Brawl: this player has cleared their balls; the 8 ball wins it for them
  // 8-Ball mode (sim/eightball.ts)
  | { type: 'eightHit'; player: number; ball: number; x: number; z: number; power: number; rail: boolean } // the bullet struck a ball (the cue ball on a legal shot)
  | { type: 'clack'; x: number; z: number; speed: number } // two balls knocked together
  | { type: 'cushion'; x: number; z: number; speed: number } // a ball bounced off a cushion
  | { type: 'pocket'; ball: number; x: number; z: number; pocket: number } // a ball dropped (pocket = index in eightPockets)
  | { type: 'eightTurn'; player: number; again: boolean; visits: number; foul: EightFoul | null; by: number } // whose shot it is now (by = who shot last)
  | { type: 'eightGroups'; team: number; group: 1 | 2 } // the table is no longer open: this team has solids (1) or stripes (2)
  | { type: 'eightWin'; team: number; player: number; how: EightWin };

export type EightFoul = 'scratch' | 'miss' | 'noHit' | 'wrongFirst' | 'objectFirst' | 'time';
export type EightWin = 'eight' | 'golden' | 'eightEarly' | 'eightFoul';

/** The eight table: a playing surface `w` x `d` centered on the origin, with a rail of `rail` m around it. */
export interface EightTable { w: number; d: number; rail: number }

/** One eight ball. n: 0 is the cue ball, 1-7 solids, 8 the eight ball, 9-15 stripes. */
export interface EightBall { n: number; x: number; z: number; vx: number; vz: number; down: boolean }

/** 8-Ball bookkeeping, part of the simulated state (rolled back with it). */
export interface EightState {
  balls: EightBall[]; // indexed by number
  turn: number; // the player slot whose shot it is
  rolling: boolean; // a shot is out: balls are moving, nobody can shoot
  clock: number; // ticks left to take this shot
  visits: number; // shots left before the turn passes (2 after the other side's foul)
  groups: number[]; // by team (slot % 2): 0 open table, 1 solids, 2 stripes
  rot: number[]; // by team: how many turns each team has had (picks the next shooter in a team)
  first: number; // the first ball the cue ball touched this shot (-1 none yet)
  sunk: number[]; // balls pocketed this shot, in order
  foul: number; // index into EIGHT_FOULS + 1 for a foul decided when the shot was fired (0 none)
  breakShot: boolean; // the opening shot hasn't been taken yet
  shooter: number; // who fired the shot that is rolling
  potted: number[]; // by player slot: balls of their side they sank (results card)
  fouls: number[]; // by player slot
}
export const EIGHT_FOULS: EightFoul[] = ['scratch', 'miss', 'noHit', 'wrongFirst', 'objectFirst', 'time'];

/** Per-player match totals for the end screen, by player slot. Part of the sim, so rollback keeps them right. */
export interface MatchStats {
  shots: number[];
  hits: number[]; // shots that dealt damage
  charged: number[]; // Rail Gun (charged kneel) hits
  longest: number[]; // longest hit, meters
  kills: number[]; // players eliminated
  deaths: number[]; // times killed (by anyone, or the map)
  pickups: number[]; // power-ups collected
}

/** Up to six players in a room (yusef, 2026-12-02; was four). */
export const MAX_PLAYERS = 6;

const zeros = (n: number) => Array.from({ length: n }, () => 0);
export const emptyStats = (n = 2): MatchStats => ({ shots: zeros(n), hits: zeros(n), charged: zeros(n), longest: zeros(n), kills: zeros(n), deaths: zeros(n), pickups: zeros(n) });
export const cloneStats = (s: MatchStats): MatchStats => ({
  shots: [...s.shots], hits: [...s.hits], charged: [...s.charged], longest: [...s.longest], kills: [...s.kills], deaths: [...s.deaths], pickups: [...s.pickups],
});

/**
 * The match rules the host picks in the room. Blitz (the default): a timed match,
 * every shot kills, players respawn; most kills when time runs out wins. HP: the
 * original rounds mode, last one standing wins a round, first to 3 rounds. 8-Ball: a
 * turn-based game of 8-ball where your bullet is the cue (sim/eightball.ts).
 */
export type GameMode = 'blitz' | 'hp' | 'pool' | 'eight';
export interface MatchRules {
  mode: GameMode;
  hp: number; // HP mode: health per player (1, 3 or 5)
  minutes: number; // Blitz: length of each game, in 15 second steps (1 to 10 minutes)
  map?: string; // Blitz and HP: a map id from MAP_ORDER, or 'random' (picked from the match seed)
  /** Bot seats (slot numbers), set by the host when the match starts: bots don't vote on Blitz maps. */
  bots?: number[];
  /** Blitz: the first game's map is voted on too (set by the host when a room's match starts; tests and tools start on `map`). */
  vote?: boolean;
  /** Blitz: game wins that take the series, WINS_CHOICES (yusef 2026-12-05: games in series). Missing = SERIES_WINS. */
  wins?: number;
  /** Blitz and HP: false turns power-up spawns and zombie drops off (hot streaks still happen). Missing = on. */
  powerups?: boolean;
  /** Blitz and HP: 0 (or missing) every player for themselves, else Teams is on and players pick from this many (3). See sim/teams.ts. */
  teams?: number;
  /** Each player slot's team (0-based), set by the host when the match starts. */
  team?: number[];
}
export const HP_CHOICES = [1, 3, 5];
export const MINUTES_MIN = 1;
export const MINUTES_MAX = 10;
export const MINUTES_STEP = 0.25; // 15 seconds
/** Blitz (yusef, 2026-11-30): 1:15 games, five maps, starting on the Firing Range. */
export const DEFAULT_RULES: MatchRules = { mode: 'blitz', hp: 3, minutes: 1.25, map: 'range' };

/** A game length as the clock shows it: 1.25 -> "1:15". */
export const minutesText = (m: number) => { const s = Math.round(m * 60); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Anything off the wire (or out of storage) made into valid rules. */
export function cleanRules(r: unknown): MatchRules {
  const o = (r && typeof r === 'object' ? r : {}) as Partial<MatchRules>;
  const mode: GameMode = o.mode === 'hp' || o.mode === 'pool' || o.mode === 'eight' ? o.mode : 'blitz';
  const hp = HP_CHOICES.includes(Number(o.hp)) ? Number(o.hp) : DEFAULT_RULES.hp;
  const m = Math.round(Number(o.minutes) / MINUTES_STEP) * MINUTES_STEP;
  const minutes = Number.isFinite(m) ? Math.max(MINUTES_MIN, Math.min(MINUTES_MAX, m)) : DEFAULT_RULES.minutes;
  const map = typeof o.map === 'string' && (o.map === 'random' || MAP_IDS.includes(o.map)) ? o.map : DEFAULT_RULES.map;
  const out: MatchRules = { mode, hp, minutes, map };
  if (mode === 'blitz' && o.vote === true) out.vote = true;
  if (Array.isArray(o.bots)) {
    const bots = o.bots.filter((b, i, a) => Number.isInteger(b) && b >= 0 && b < MAX_PLAYERS && a.indexOf(b) === i);
    if (bots.length) out.bots = bots;
  }
  // Blitz: first to how many game wins.
  if (mode === 'blitz' && WINS_CHOICES.includes(Number(o.wins)) && Number(o.wins) !== SERIES_WINS) out.wins = Number(o.wins);
  if ((mode === 'blitz' || mode === 'hp') && o.powerups === false) out.powerups = false;
  // Teams: Blitz and HP only.
  const teams = Number(o.teams);
  // Teams is on or off (yusef 2026-12-02): any count (1 from a URL, 2 or 3 saved by the first version) means on.
  if ((mode === 'blitz' || mode === 'hp') && teams >= 1) {
    out.teams = 3;
    if (Array.isArray(o.team)) out.team = o.team.slice(0, MAX_PLAYERS).map((t) => (Number.isInteger(t) && t >= 0 && t < 3 ? t : 0));
  }
  return out;
}

/**
 * The maps a room can pick, in menu order. Kept here (not in sim/arena.ts, which imports this
 * file) so rules can be checked without the map data; tests make sure the two lists agree.
 * The plain Arena ('yard') isn't one: it's the Practice map only (yusef 2026-11-30).
 */
export const PRACTICE_MAP = 'yard';
/** Parked maps: built but in no build's rotation until yusef okays them (PARKED in devTools.ts; the same list on every peer of a build). */
export const DEV_ONLY_MAPS: readonly string[] = ['pool', 'highway', 'lab']; // 8 Ball (id 'pool') parked 2026-12-14 and Heist went live in its place (yusef: "let's swap 8 ball for heist"); Experiment (id 'lab', with its boss) parked 2026-12-12 (yusef: "Experiment map entirely can be moved to dev"; the boss pauses the clock until killed); Garden Maze and Venice went live 2026-12-05; Highway back to dev only (yusef 2026-12-04: the pile-up traffic is too crazy); Haunted Manor went live 2026-12-02
/** Slums, Forest, the Wrestling Ring, Barn, Concert and Diner were removed from play (yusef 2026-12-04): their layouts stay in sim/maps.ts but no room, rotation or menu reel offers them. */
export const MAP_IDS: readonly string[] = ['range', 'highrise', 'airport', 'train', 'temple', 'west', 'heist', 'mansion', 'garden', 'venice', ...(PARKED ? DEV_ONLY_MAPS : [])];

/** Blitz bookkeeping, part of the simulated state (rolled back with it). */
export interface BlitzState {
  clock: number; // ticks left in the match
  overtime: boolean; // time ran out on a tie: the next kill that breaks it ends the match
  respawnTicks: number[]; // by player slot: ticks until a killed player comes back
}

/**
 * A Blitz match is a series of games, one per map (yusef, 2026-11-30): the first on the room's
 * pick (the Firing Range by default), the rest on online maps drawn at random. First to
 * SERIES_WINS game wins takes the Blitz. Every game has a winner (a tie goes to overtime).
 * Between games anyone can start the next map, or pick another one in its place. Whoever wins
 * SERIES_WINS games first wins the Blitz. Part of the simulated state (rolled back with it).
 */
export const SERIES_WINS = 3; // first to 3 game wins (yusef, 2026-12-01; was a fixed 5 games)
/** The most games a Blitz can take: every player one win short, then one more (9 with four players). */
export const SERIES_MAX_GAMES = (SERIES_WINS - 1) * MAX_PLAYERS + 1;
/** The room's Blitz length choices: first to 1 to 5 game wins (yusef 2026-12-05). */
export const WINS_CHOICES = [1, 2, 3, 4, 5];
/** Game wins that take this Blitz. */
export const seriesWins = (r: MatchRules | undefined) => r?.wins ?? SERIES_WINS;
/** The most games a Blitz to `wins` can last with `players` (every game has a winner). */
export const seriesGames = (wins: number, players: number) => (wins - 1) * players + 1;
/** Power-ups spawn (and Haunted Manor zombies drop them) in this match. */
export const powerupsOn = (r: MatchRules | undefined) => r?.powerups !== false;
/** Command.next during a Blitz game in a dev build: end the game now (yusef: step through the series fast). */
export const SKIP_GAME = 31;
export interface SeriesState {
  maps: string[]; // the maps played so far and the one being played, in order (each picked by a vote)
  game: number; // the game being played (0-based; -1 while the first map is voted on)
  votes: number[]; // the map vote, by player slot: a MAP_IDS index, or -1 (no vote yet)
  pick: number; // the vote's result while it is revealed (a MAP_IDS index), else -1
  wins: number[]; // games won, by player slot
  winners: number[]; // each finished game's winner
  scores: number[][]; // each finished game's kills, by player slot
  totals: MatchStats; // every finished game's stats added up
  done: boolean; // someone has SERIES_WINS games: the final results
}

/** The Experiment, the creature on the Experiment map (sim/beast.ts): a boss once it's out. */
export interface BeastState {
  phase: number; // 0 in its tank, 1 the glass is cracking, 2 loose, 3 dead
  t: number; // ticks in this phase (in the tank: ticks played so far)
  x: number; z: number;
  facing: number;
  target: number; // player slot it's hunting, -1 none
  retarget: number; // ticks to its next pick
  act: number; // what it's doing (Act in sim/beast.ts)
  actTicks: number;
  dirX: number; dirZ: number; // a leap or pounce: where it started
  aimX: number; aimZ: number; // a leap or pounce: where it lands
  chargeCd: number; spitCd: number; // chargeCd: ticks to its next pounce
  volley: number; // globs left in this run of spitting
  hp: number; hpMax: number; // its health once out (set when it gets out, from the time left)
  wx: number; wz: number; nav: number; // its waypoint around cover, and ticks to the next one
  owed: number; // once dead: player slots (bits) still owed their power-up (they were down when it died)
}

/** One of the Haunted Manor's zombies (sim/zombies.ts): a fixed slot, `on` while it's up. */
export interface ZombieState {
  on: number; // 1 while up
  phase: number; // 0 climbing in through its window, 1 in the room
  t: number; // ticks in this phase
  x: number; z: number; facing: number;
  win: number; // the window it came in by (MANSION_WINDOWS)
  target: number; retarget: number;
  act: number; actTicks: number; // ZAct
  hp: number;
  wx: number; wz: number; nav: number; // its waypoint round cover, ticks to the next
}
export interface HordeState { next: number; n: number; z: ZombieState[]; dry: number /* kills since the last power-up drop */ }

export interface GameState {
  tick: number;
  seed: number; // RNG state, advanced deterministically
  phase: Phase;
  phaseTicks: number; // ticks left in the current timed phase (fractional during slow motion)
  round: number;
  score: number[]; // round wins, by player slot
  hitstop: number; // ticks the whole sim is frozen for impact
  slowmoTicks: number; // ticks of slow motion left (render reads this)
  players: PlayerState[];
  stats: MatchStats;
  arena: Arena;
  events: SimEvent[]; // cleared at the start of every step
  rules: MatchRules; // fixed for the match; every peer gets the host's copy
  blitz?: BlitzState; // Blitz and Pool Brawl matches (the clock and respawns)
  series?: SeriesState; // Blitz matches only: the five-map rotation
  pool?: PoolState; // Pool Brawl matches only
  eight?: EightState; // 8-Ball matches only
  pickups: Pickup[]; // power-ups on the floor
  pickupClock: number; // ticks until the next random power-up spawn
  /** Power-up pads: the pad whose countdown ring is running (the next spawn goes there), or -1. */
  padNext: number;
  /** Power-up pads: the pad the last power-up went to (the next goes to the other), or -1. */
  padLast: number;
  /** Power-up pads: how many ticks the running wait for padNext lasts in all (the grey circle's fill). */
  padWait: number;
  /** Power-up pads, own timers (Config.padTimers 1): ticks left on each pad's meter (0 = holding a power-up); empty until the first tick. */
  padClocks?: number[];
  /** ...and how long each pad's running wait lasts in all (the meter's fill). */
  padWaits?: number[];
  nextPickupId: number;
  wires: Tripwire[]; // tripwires strung across the map
  rails: RailTrail[]; // Rail Gun trails still burning
  grenades: Grenade[]; // grenades in the air (owner -1: the Lab creature's acid)
  rockets: Rocket[]; // Rocket Launcher rockets in flight
  /** Cover a rocket blew up this game (indices into the map's boxes; the arena is swapped for one without them, see sim/cover.ts). */
  broken?: number[];
  /** Practice only: ticks until blown-up cover comes back. */
  coverBack?: number;
  strikes?: Strike[]; // lightning strikes called and waiting to hit (hot streak tier 3)
  beast?: BeastState; // the Lab's creature (sim/beast.ts), on that map only
  horde?: HordeState; // the Haunted Manor's zombies (sim/zombies.ts), on that map only
  tornado?: { at: number }; // the Old West tornado (sim/tornado.ts): the tick its warning starts; set on the first tick played there, never edited
  waiting: number; // bit per player slot: holding the first countdown (a phone not yet turned sideways)
  /** Practice sandbox only (offline). No rounds: knocked-out players come back where they were placed. */
  sandbox?: SandboxRules;
}

/**
 * Pool Brawl (sim/pool.ts): balls roll around the table in real time. Shooting a ball sends it
 * rolling, a fast ball knocks players around, and players knocked into a pocket are out.
 */
export interface PoolBall {
  id: number; // the number painted on it; 8 is the 8 ball
  owner: number; // player slot whose ball this is, -1 for the 8 ball
  x: number; z: number;
  vx: number; vz: number;
  by: number; // who last sent it moving (credit for a pocketing), -1 for nobody yet
  down: boolean; // in a pocket
}

export interface PoolState {
  balls: PoolBall[];
  sunk: number[]; // by player slot: how many of their own balls are down
  owned: number[]; // by player slot: how many balls they own
  attacker: number[]; // by player slot: who last knocked them around (-1 = nobody), for pocket kills
  attackerTicks: number[]; // ticks left on that credit
  respot: number; // ticks until a fouled 8 ball comes back to the middle (0 = not waiting)
  /** By player slot: shot players come back where they fell. 1 = respawn at (spotX, spotZ), 0 = at a map respawn point (after a pocket). */
  spot: number[];
  spotX: number[];
  spotZ: number[];
}

export interface SandboxRules {
  youTakeDamage: boolean; // player 0
  targetsTakeDamage: boolean; // everyone else
  respawnTicks: number[]; // by player slot: ticks until a knocked-out player returns
  /** Test power-ups (FPS Railgun) get a pad. Dev builds only; missing means yes. */
  testPads?: boolean;
  /** Health a Practice dummy starts and respawns with. Missing means 1 (one shot). Bots and you keep maxHp. */
  dummyHp?: number;
  /** Health sandbox bots start and respawn with (the tutorial's one-shot bots). Missing means maxHp. */
  botHp?: number;
  /** Practice Range only: the pop-up targets you can shoot (sim/rangeTargets.ts). */
  targets?: RangeTarget[];
}

/** A Practice Range pop-up target sliding between ax and bx at depth z (see sim/rangeTargets.ts). */
export interface RangeTarget {
  ax: number;
  bx: number;
  z: number;
  period: number; // ticks for one there-and-back
  offset: number; // ticks: where in its swing it starts
  down: number; // ticks left lying flat after being shot (0 = standing)
}
