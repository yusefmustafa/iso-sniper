/**
 * Every gameplay number lives here so it can be tuned live (press ` in game).
 * Times are in seconds, distances in meters, angles in degrees.
 * The simulation reads these values each tick, so both players must share the
 * same config (true for couch play; online will sync it from the server).
 */
export const config = {
  tickRate: 60,

  // Health and damage
  maxHp: 3,
  chargedDamage: 2,
  roundsToWin: 3,
  respawnTime: 1.5, // Blitz: down this long after a kill
  respawnInvulnTime: 2, // Blitz: can't be hit for this long after respawning (or until you shoot)
  respawnShieldMin: 1, // Blitz: a shot this soon after respawning doesn't end the shield at once: it ends at this mark (design review 2026-12-05). 0 = a shot always ends it, as before. F2 'Shot keeps respawn shield'
  respawnMiddle: 1, // Blitz 1v1: respawn points in the middle third of the map (between the two start sides) win over outer ones, safety first (design review 2026-12-05). 0 = as before. F2 '1v1 respawns'
  startShieldTime: 0, // Blitz: seconds of respawn-style protection for everyone when a game's 3-2-1 ends (until it runs out or they shoot). 0 = none (yusef 2026-12-05 removed it, PR #456). F2 'Shield at GO'
  countdownMove: 0, // 0 = frozen until SNIPE! (yusef 2026-12-13: no moving, Aim, turning, cursor or lock-on in the 3-2-1). 1 = Blitz players can walk, sprint and roll during a game's 3-2-1; Aim and shooting wait for GO, so the 0.2 s Aim settle starts at GO (design review 2026-12-05; Aim was allowed 15:17 to then). F2 'Move during 3-2-1'

  // Movement
  walkSpeed: 4.725, // movement speeds were +5% on 2026-11-28 (from 4.5 / 7.5 / 1.5, roll 5 m)
  sprintSpeed: 9.5, // +12% on 2026-12-01 (from 8.465; +7.5% on 2026-11-30 from 7.875)
  adsSpeed: 2.6, // 55% of walkSpeed (2026-12-05 nerf, yusef: Aim too cheap; F2 'Aim move speed'). Was 3.3075 = 70% from 2026-12-02, before that 2.3625 = half, 1.575 = a third
  aimInTime: 0.2, // an aimed shot can't go off until the laser has been up this long (a click sooner waits for it). 0 = instant, as before 2026-12-05 (F2 'Aim settle time')
  sprintHipfire: 0, // 1 = a hip shot fired while sprinting keeps the sprint going (no sprintShotPause). F2 'Hipfire keeps sprint'; off = as before 2026-12-05
  accelTime: 0.08, // time to reach full speed from rest
  stopTime: 0.06, // time to stop from full speed
  sprintRampTime: 0.15,
  gunRaiseTime: 0.2, // after sprinting, before you can aim (hipfire is never held back)
  sprintShotPause: 0.35, // a hipfire shot interrupts a sprint for this long
  playerRadius: 0.4,
  kneelRadius: 0.3,
  shotHitPad: 0.05, // bullets hit bodies this much wider than they stand (0.45 m standing, 0.35 kneeling; 2026-12-03, yusef: hitboxes a bit slim). Movement and collisions keep playerRadius.

  // Roll
  rollDistance: 4.5, // 2026-12-05 (yusef, design review): was 5.25, so roll spam is no longer faster than sprinting
  rollInvulnTime: 0.12, // 2026-12-05 (yusef): the first this-many seconds of a roll (or hot Phase dash) dodge player attacks: bullets and Rail Gun beams pass through, grenades/acid, lightning strikes and Rail trails miss (tripwires still trip a roller, 2026-12-13). Map hazards still hit. 0 = no i-frames, as before
  rollTime: 0.38, // 2026-12-01: was 0.45, same distance so the roll is ~18% faster
  rollCooldown: 0.7, // 2026-12-01: was 1.0
  rollEarlyBuffer: 0.3, // a roll pressed up to this long before the cooldown ends goes off the moment it does
  rollEndSpeedFactor: 0.4, // speed at the very end of the roll, relative to peak (about walking speed)
  rollTowardCursor: 0, // 0 = roll where you move, 1 = always roll toward the aim/cursor
  // Roll back-off (2026-12-05 test, off by default; F2 'Roll back-off'). Like Smash Ultimate's dodge
  // staling: each roll that starts soon after the last one goes up a level (to rollStaleMax), and a
  // staled roll is shorter (same speed) with a longer cooldown. One level wears off for every
  // rollStaleWindow seconds the roll sits ready and unused, so one roll a fight is never touched.
  rollStale: 0, // 1 = on
  rollStaleMax: 3,
  rollStaleWindow: 0.6, // seconds a ready roll goes unused per level that wears off
  rollStaleDistance: 0.1, // a staled roll covers (1 - this x level) of rollDistance
  rollStaleCooldown: 0.5, // a staled roll's cooldown is x (1 + this) per level (exponential back-off)
  kneelWindow: 0.25, // unused since the default Rail Shot was removed (2026-11-30)

  // Shooting
  hipSpreadDeg: 10, // sim default (tests); the game sets 18 from F2 Hip spread since 2026-12-13 (main.ts applyPowerupSettings). Full spread width of a hip shot (the cone or crosshair shows it). Was 8 until 2026-11-29, 12 until 2026-12-02 (yusef: 7.5% less accurate), 12.9 until 2026-12-05 (yusef: tighten to 10, reload unchanged). With hipBloom, the width while walking
  hipHitTrim: 0, // hip shots hit bodies this many meters narrower than Aim shots (0 = same 0.45 m). F2 'Hip hitbox' (2026-12-12, yusef: hipfire too strong)
  hipMinWidth: 0, // sim default (tests); the game sets 2 m from F2 since 2026-12-13. Hip spread never covers less than this many meters at the nearest enemy in front (0 = off: the angle alone). F2 'Hip close-up floor' (2026-12-13)
  hipRange: 0, // hip shots fizzle out past this many meters (0 = full shotRange). F2 'Hip range' (2026-12-12)
  hipBloom: 0, // 1 = movement bloom (tried on by default 2026-12-02, yusef found it annoying, now off): hipSpreadStillDeg standing still, hipSpreadDeg walking, wider sprinting/rolling
  hipSpreadStillDeg: 12, // hipBloom: spread when standing still (yusef 2026-12-02: never tighter than the old fixed 12)
  hipSpreadSprintDeg: 20, // hipBloom: spread at full sprint speed, while sprinting and while rolling
  hipBloomRecover: 20, // hipBloom: degrees per second the spread shrinks back after you slow down (it grows instantly)
  boltTime: 0.9, // reload between shots (2026-12-01: was 1.2)
  kneelChargeTime: 0.5, // Rail Gun: Aim kneels and charges this long before it can fire (1.5x faster than the old 0.75 s, yusef 2026-12-14)
  railWindupTime: 0.25, // Rail Gun: the shot goes off this long after the press (a wind-up; 0 = instant). Added 2026-12-01
  railWindupLockAim: 1, // 1 = the aim freezes during the Rail Gun wind-up (the beam goes where the laser froze)
  aimShotRadius: 0.02, // an aimed (Aim) shot hits anyone within this many meters of its line: bodies are 0.4 m, so 5% wider (2026-12-02)
  chargedBeamRadius: 0.25, // the empowered shot is a thick beam: it hits anyone within this many meters of its line
  chargedPierce: 1, // 1 = the empowered shot goes through every player on its line (walls still stop it)
  chargedBoltTime: 0.6, // reload after an empowered shot (a normal shot reloads in boltTime)
  shotRange: 60,
  inputBuffer: 0.12,

  // Hit feel
  hitstopFrames: 4,
  chargedHitstopFrames: 8,
  killHitstopFrames: 8, // a kill freezes the world this many ticks (a plain hit: hitstopFrames). Was 4, like a hit, until 2026-12-05
  knockback: 1.5, // meters of push on hit
  hitStunTime: 0.25, // after being hit: no move, shoot or roll
  invulnTime: 2.25, // (was 3 until 2026-11-28) after being hit: can't take damage (blinks white)
  selfKnockback: 0.8, // meters the shooter is kicked back by an empowered shot
  knockbackTime: 0.15,

  // Power-ups (sim/powerups.ts). Online, the host's numbers are used.
  powerups: 1, // 1 = power-ups spawn in online matches (practice always has its power-up pads)
  // Power-ups made ~30% rarer (yusef 2026-12-02, "nerf power drop rate in general"): were 6 s / 10 s.
  pickupFirstDelay: 9, // first spawn this long into a match or round
  pickupInterval: 14, // then one more every this many seconds
  // Power-up pads (yusef 2026-12-05): matches spawn on each map's two fixed pads after a countdown ring.
  powerPads: 1, // 1 = pads; 0 = the old random spots (F2 'Power-up pads')
  padMax: 1, // at most this many power-ups out on the pads at once (2026-12-05: 1, so nobody takes both; F2 'Power-ups on the pads')
  padTimers: 1, // 1: each pad runs its own timer, restarting the moment its power-up is taken (yusef 2026-12-13); 0: one shared timer, one out at a time, pads take turns
  padRestock: 20, // padTimers 1: seconds a pad takes to refill after its power-up is taken (scaled by padCrowd). yusef 2026-12-13 "do 20 second" (was 30; bot games, 1:15 Blitz: 2p 6.0, 4p 6.9, 6p 7.9 taken, 30 s gave 4.1/4.9/5.8)
  padCrowd: 1, // 1: pads restock faster in bigger lobbies (3-4 players x0.8, 5-6 x0.65), 0: same for all (2026-12-06)
  padWarnTime: 3, // the countdown ring on the pad runs this long before the power-up appears
  pickupMax: 2, // at most this many on the floor at once
  pickupLifetime: 25, // an untaken power-up pops after this long
  zombieDropChance: 0.5, // Haunted Manor: chance a zombie kill drops a power-up (yusef 2026-12-03 buff; was 0.25)
  zombieDropDry: 2, // ...and never more than this many kills in a row drop nothing (was 4)
  pickupRadius: 0.55, // bubble radius; touching it with your body takes it (the old round reach, pickupScreen 0)
  pickupScreen: 1, // 1: the power-up is a sphere the size of its badge the body must touch (sim/powerups.ts touchesPickup), 2: screen-overlap oval, 0: old round reach (2026-12-07)
  pickupReach: 0.75, // the power-up sphere's radius (the badge's)
  pickupDepth: 1.6, // pickupScreen 2 only: reach along the camera's line
  pickupPadRespawn: 2, // practice: a taken pad refills after this long
  phaseCharges: 3, // Phase: your next this-many rolls are blinks (was 5 until 2026-11-29)
  phaseDistance: 7, // total distance of a blink (a roll covers rollDistance): most of it instant, the rest a skid
  phaseSlide: 1.2, // the last part of the blink is a slide to a stop over this many meters (F2 'Phase slide length': Slight 0.5, Short 1.1, Medium 1.2, Long 2.2)
  phaseTime: 0.21, // the slide's length in time (Slight 0.12, Short 0.16, Long 0.34; it still counts as a roll for the kneel)
  phaseCooldown: 0.35, // between blinks (a roll's cooldown is rollCooldown)
  railshotShots: 1, // Rail Gun: this many charged shots (Aim kneels and charges) as huge lethal beams through cover
  railshotBeamRadius: 0.6, // Rail Gun: hits (and its trail burns) anyone within this many meters of the line. 2026-12-04 yusef: the whole visible blast kills (was 0.25 since 2026-11-30, 0.4 before); the blast glow is drawn exactly this wide
  railTrailTime: 0.25, // (was 0.5, cut 2026-11-30) Rail Gun: seconds its line stays lethal after the blast (0 = no trail)
  // Grenade Launcher (replaced the Shotgun 2026-12-01). Lobs grenades in a high arc, over cover,
  // to where you point; each one blows up where it lands. The landing marker shows the whole time
  // it is in the air, so it rewards catching someone standing still (kneeling, camping, mid-reload)
  // and forces them to move, rather than being a sure kill.
  grenadeShots: 3, // grenades per pickup, then you drop the launcher
  grenadeRadius: 1.8, // blast radius (the ring on the floor): anyone whose body touches it is hit
  grenadeMinRange: 2.5, // the closest it can land (meters from the muzzle)
  grenadeRange: 100, // the farthest it can land: the whole map (yusef, 2026-12-05; was 13). The arena's edge stops it first; the wire carries up to 102.3 m
  grenadeFlightTime: 0.5, // seconds in the air at point blank...
  grenadeFlightPerMeter: 0.02, // ...plus this per meter (13 m: 0.76 s, 40 m: 1.3 s). The marker shows the whole time
  grenadeBoltTime: 0, // reload between grenades: none, fire them as fast as you click (yusef, 2026-12-02; was 0.9 s)
  grenadeKnockback: 2.2, // meters of push away from the blast
  // Rocket Launcher (yusef 2026-12-05: "a fast rocket towards an area, large AOE damage on impact,
  // killing everything around it"; you kneel and put it over your shoulder like an RPG). Shooting
  // kneels you and shoulders the tube (rocketShoulderTime, the tell), then the rocket flies straight
  // along the aim and goes off on the first thing it meets or at the spot you aimed at.
  rocketShots: 1, // rockets per pickup (yusef 2026-12-05: one shot), then the tube is thrown away
  rocketSpeed: 32, // m/s in flight (12 m in 0.38 s): fast, but you can see it coming and roll
  rocketRadius: 3, // blast radius: anyone whose body touches it dies, whatever their HP (grenade: 1.8)
  rocketRange: 40, // farthest it flies before going off on its own (aimed spot, if nearer, wins)
  rocketShoulderTime: 0.2, // the kneel and shoulder before a rocket can leave (any press waits for it); same as a normal Aim settle (aimInTime 0.2 s, yusef 2026-12-18 "same wind up time as regular ADS"; was 0.6, 0.3 before that)
  rocketBoltTime: 0.7, // reload between the two rockets
  rocketKnockback: 3.2, // meters a survivor (Shield, respawn protection) is thrown
  rocketBreaks: 0, // off (yusef 2026-12-06: "don't destroy assets anymore"). 1 = a blast destroys every piece of cover it reaches for the rest of the game (not walls or set pieces, sim/cover.ts)
  rocketCoverBack: 8, // Practice only: seconds until blown-up cover comes back
  rocketShoveRange: 3.5, // past the kill ring, this many more meters of blast throw enemies back (yusef 2026-12-05: "knock back enemies")
  rocketShove: 4.5, // meters someone right at the kill ring's edge is thrown, fading to a third of it at the far edge
  rocketShoveStun: 0.25, // seconds a thrown player is staggered (no aim, move or shot; Aim is cancelled)
  rocketShoveCredit: 2, // seconds after a throw in which a map death (a train, the laser, traffic...) is the thrower's kill
  ricochetShots: 3, // Ricochet: this many rifle shots bounce off walls and cover (angle in = angle out)...
  ricochetBounces: 2, // ...each up to this many times (1 until 2026-12-02, yusef)
  // How a Ricochet shot leaves a wall (2026-12-06 test, F2 'Ricochet bounce'; yusef asked if it should be 90 degrees).
  // 0 mirror (angle in = angle out on the floor), 1 mirror as seen on screen (the 35 deg camera squashes the floor,
  // so a floor mirror looks lopsided on screen), 2 right angle (always a 90 deg turn), 3 straight off the wall (along
  // its normal), 4 mirror snapped to the nearest 45 deg (8 directions), 5 mirror that bends onto an enemy within ricochetBendDeg.
  ricochetRule: 1, // screen mirror on dev since 2026-12-06 (was 0, mirror)
  ricochetBendDeg: 15, // rule 5: how far (degrees) a bounce bends to find an enemy
  tripwireShots: 1, // Tripwire: this many rifle shots string a wire
  shieldHits: 1, // Shield: the bubble absorbs this many hits, then breaks
  shieldRadius: 1, // Shield: the bubble is the target while it's up. Shots, beams, wires, blasts and lightning that reach it break it, body hit or not (yusef 2026-12-05). Drawn 1.05 m round the hips, about 0.95-1.05 m wide where shots fly
  shieldKnockback: 0.9, // meters a shot that breaks the shield still pushes you
  tripwireSpeed: 45, // m/s the wire grows from where the shot landed back to the wall behind the shooter
  tripwireLifetime: 12, // seconds a wire stays up (0 = until someone trips it or the round ends)
  tripwireSnap: 1, // 1 = a wire snaps after it catches someone, 0 = it stays up
  tripwireMax: 4, // at most this many wires on the map; a new one takes down the oldest
  devSkip: 0, // 1 (dev builds, set by main.ts) = the menu's Skip game ends a Blitz game now; the host's value counts online

  // Pool Brawl (sim/pool.ts). Online, the host's numbers are used.
  poolBallRadius: 0.45,
  poolBoltTime: 0.7, // reload between shots in Pool Brawl (quicker than the duel's boltTime)
  poolShotSpeed: 15, // m/s an aimed shot gives the ball it strikes (along the line from the contact point to the ball's center)
  poolHipShotSpeed: 11, // m/s from a hip-fire shot
  poolRailSpeed: 26, // m/s from a Rail Shot (roll into Aim, kneel, charge)
  poolMaxSpeed: 28, // balls never go faster than this
  poolRollDecel: 2.2, // m/s lost per second to rolling resistance
  poolDrag: 0.35, // plus this fraction of the speed per second (fast balls slow down quicker)
  poolBallBounce: 0.95, // ball on ball restitution
  poolRailBounce: 0.8, // ball off a rail or cover
  poolHitSpeed: 4.5, // a ball coming at a player faster than this (m/s) knocks them back and stuns them
  poolBallKnock: 0.22, // knockback meters per m/s of the ball's speed into the player
  poolBallKnockMax: 4.5,
  poolRespawnTime: 2.5, // a player shot or pocketed is out this long (a shot one comes back where they fell, protected for respawnInvulnTime)
  poolKillCredit: 3, // seconds after you knock someone around that their fall into a pocket counts as your kill
  poolRespot: 2, // seconds before an 8 ball sunk too early comes back to the middle
  // 8-Ball mode (sim/eightball.ts): the bullet is the cue
  eightBallRadius: 0.3,
  eightMaxSpeed: 26, // m/s the cue ball leaves at full power (an aimed shot at the top of the meter)
  eightHipPower: 0.5, // hip fire hits at this share of full power (and with the usual spread)
  eightMinPower: 0.12, // the aimed power meter swings between this and 1
  eightPowerCycle: 1.1, // seconds for the meter to go from empty to full (then it swings back)
  eightRailPower: 1.45, // a Rail Shot (roll into a kneel) breaks this much harder than full power
  eightFriction: 0.8, // m/s^2 a rolling ball always slows down by
  eightDrag: 0.25, // plus this share of its speed per second (so fast balls slow quicker and slow ones roll on)
  eightCushion: 0.72, // speed kept bouncing off a cushion
  eightBallBounce: 0.94, // ball-on-ball restitution
  eightShotClock: 30, // seconds to take your shot, then it's a foul
  eightCornerPocket: 0.72, // capture radius of a corner pocket, m
  eightSidePocket: 0.6, // and of a side pocket

  // Hot streak (sim/hot.ts; yusef 2026-12-02). Kills in a row without dying make you "hot". Three
  // tiers (yusef's redesign, 2026-12-02 evening): 3 kills: lightning crackles over you and you run
  // 20% faster. 6 kills: your rolls become Phase dashes (a roll's distance and cooldown; Phase is no
  // longer a pickup). 9 kills: lightning. A storm follows you, and lightning strikes at random spots around you
  // at irregular times, killing whoever it catches (the kill is yours; never you or your team). Dying ends it all,
  // and each Blitz game starts cold. Online, the host's numbers are used.
  hotStreak: 1, // 1 = on
  hotKills1: 3, // kills in a row for tier 1 (lightning, faster)
  hotKills2: 6, // tier 2 (Phase dash) (yusef 2026-12-03: 3 -> 6 -> 9)
  hotKills3: 9, // tier 3 (lightning strikes around you now and then)
  hotSpeed: 0.2, // walk and sprint speed +20% once hot (every tier)
  hotDash: 1, // 1 = from tier 2 your rolls are Phase dashes (rollDistance, rollCooldown)
  hotStorm: 1, // 1 = tier 3 calls the storm
  // yusef 2026-12-05: lightning strikes now and then at random spots in a big ring round the Storm
  // Surger (not on dashes, not aimed at anyone).
  stormFirst: 1, // seconds from reaching tier 3 to the first strike
  stormInterval: 2.2, // then the next strike after at least this many seconds...
  stormJitter: 1.8, // ...plus up to this much more (leaning short): one every ~2.2-4 s, about 2.8 s
  stormDouble: 0.25, // chance a strike comes as two at once
  stormWarn: 0.7, // a strike shows its mark on the floor about this long (x0.75-1.35) before it hits (time to dodge)
  // yusef 2026-12-05 (later): aim it. A strike goes to the spot inside the radius nearest the closest
  // enemy (on them when they're in range, at the edge toward them when not), scattered a little.
  stormSpread: 9, // the radius round the tier-3 player it can land in
  stormScatter: 1.2, // it lands up to this far off that spot (still inside the radius)
  stormMin: 2.5, // with no enemy standing: a random spot this far or more from them (up to stormSpread)
  stormRadius: 1.5, // anyone (but the caller and their team) within this of the strike dies
  stormKnock: 1.2, // meters of push away from the strike
  hotRoll: 0.08, // the roll (same distance) and its cooldown are 8% quicker per tier
  hotReload: 0.1, // reload is 10% quicker per tier (0.9 s -> 0.82, 0.75, 0.69)

  // Round flow
  countdownTime: 3,
  roundEndTime: 2.2,
  finalShotSlowmo: 0.3, // time scale right after a round-winning shot
  finalShotSlowmoTime: 0.9,

  // Gunplay juice (yusef 2026-12-17: "the gun play is a bit... tame", Jhin's 4th shot as the reference)
  magSize: 4, // rifle rounds in a magazine (0 = no magazine, the old endless bolt). yusef 2026-12-18: "5 shots requires reload", then "Reduce bullets to 4"
  magReloadStart: 0.6, // seconds to open the action before the first round goes in (yusef 2026-12-18: reload "hardly punishing" when you shoot each round as it loads)
  reloadSpeed: 1.953125, // reload speed multiplier on magReloadStart + magReloadTime (yusef 2026-12-18/19: "1.25x faster", three times)
  reloadSprint: 0.75, // sprinting while reloading is capped at this share of sprintSpeed, never below walkSpeed (yusef asked for half; half = 4.75 m/s, the same as a 4.725 m/s walk)
  magReloadTime: 2.5, // seconds to reload the magazine (no sprinting while it runs); hot streaks shorten it like the bolt
  longshotDist: 18, // a kill from at least this far is a LONGSHOT (0 = off): a longer freeze and the kill cam
  longshotHitstopFrames: 16, // the world freezes this many ticks on a longshot kill
};

export type Config = typeof config;
