import type { WireCmd } from './codec';
import type { Config } from '../config';
import type { MatchRules } from '../sim/types';

/** The messages peers send each other. Transports live in mesh.ts and webrtc.ts. */

export const PROTOCOL_VERSION = 103; // 103: Grenade Launcher reaches the whole map (grenadeRange 100, Command.aimDist 10 bits up to 102.3 m), 102: Storm Surger strikes aim at the spot within 9 m nearest the closest enemy (1.2 m scatter), 101: Blitz votes on every game's map (phase 'vote', series.votes/pick, rules.vote/bots; the playlist rules.maps is gone), 100: Storm Surger: lightning strikes now and then at random spots 2.5-9 m round the player (PlayerState.stormTicks), not on dashes, 99: dev builds park Heist/Highway and HP/pool modes like prod (map list changed), 98: a Blitz map playlist loops (one pick = every game), 97: Blitz first to 1-5 wins (rules.wins), power-ups on/off (rules.powerups), 96: Blitz rooms pick every map in order (rules.maps), 95: Garden Maze and Venice join every build (MAP_IDS indexes shift), 94: Venice: mooring poles (palina cover) removed, 93: Garden Maze: more slits in the hedges, 1.2 m wide (were 0.8), 92: Venice ferry 3.6 m wide (water down both sides) with fixed docks at its landings (cut out of the Grand Canal), riders stay aboard the whole crossing, 91: Venice ferry is a traghetto gondola: deck 5.6 m, docks at +-6.6, 90: Venice ferry: a raft mover as wide as the Grand Canal you can ride (MoverDef.raft, Arena.rafts, carryRiders) + its cabin (cover), 89: Venice v2: the Grand Canal crosses a rio (four campi, four bridges), taxi docks at +-7, 88: Venice map (dev builds): the Grand Canal (drops), two bridges, a water taxi (harmless keyed mover, kind taxi), 87: Diner removed from the map list (MAP_IDS indexes shift), 86: Airport: no thrown suitcases (no movers); a bigger carousel (12.8 x 4.6 m) round a longer island (8.4 x 1.2 m), 85: 85: Barn and Concert removed from the map list (MAP_IDS indexes shift), 84: Bullet Train narrowed to 38 m (layout pulled in, planks at TRAIN_PLANKS), 83: Garden Maze start corners and respawns inside the maze, 82: Highway back to dev builds only (MAP_IDS indexes shift), 81: Rail Gun kills within 0.6 m of its line (was 0.25), as wide as its blast, 80: Bullet Train: an oncoming bullet train passes the far track (a harmless keyed mover, kind passtrain), 79: Airport baggage claim: no carts; a carousel in the middle (a drop round its island) throws suitcases down lit lanes (movers kind bag), 78: Highway interstate pile-up (jackknifed semi + cab, flipped car, rear-ender, cargo; traffic 26 m/s, a car pair then a truck every 12 s a lane), 77: Wrestling Ring removed from the map list (MAP_IDS indexes shift); the falling lighting rig moved to the Concert, 76: Forest removed from the map list (MAP_IDS indexes shift), 75: Heist laser sweeps a half turn in 12 s (was a quarter turn in 9 s), 19 s cycle, 74: Wrestling Ring rig collapse: 8 pieces (sides, ladders, lamp banks, main spans) land in a cascade, 73: Garden Maze (hedges rise and sink on a round clock) and Heist (a turning laser that kills) maps, dev builds, 72: Slums removed from the map list (MAP_IDS indexes shift), 71: Highrise helicopter crash kills over 1.3x its wreck (MoverDef.danger), 70: Wrestling Ring lighting rig falls 35 s into each round and becomes cover (movers kind truss), 69: Wrestling Ring: no table tent in the middle, 68: Wrestling Ring show: a wrestler act every 15 s (was every 5 s), every third a fight (keyed, once-a-round movers), 67: hot streak at 3/6/9; lightning strikes only on a dash (nearest enemy), no storm timer (PlayerState.stormTicks gone), 66: Manor zombies one shot, 15% faster (2.66 m/s), drop a power-up half the time (at most 2 dry kills), 65: bullets hit bodies 0.05 m wider (Config.shotHitPad), 64: seat takeovers ('seats'), host handoff, desync repair ('state'), rejoin a running match ('rejoin'), 63: inputs travel as compact binary on the fast channel (net/wire.ts), 62: deterministic math for the Forest creek, spawn rings and pad search (no Math.sin/cos/hypot in the sim), 61: Highrise helicopter wreck is bigger cover (4.2 m), 60: Ricochet bounces twice, 59: power-ups ~30% rarer (14 s interval, first at 9 s, Manor zombies drop 25%), 58: Highrise crane removed; a helicopter crash-lands on the helipad each round and its wreck is cover (MoverDef.once), 57: lightning strikes kill (the caller's kill) at irregular times, sometimes two at once, 56: Haunted Manor (renamed): power-ups only drop from killed zombies (Arena.powerDrops, horde.dry), zombies 5% faster, 55: hot streak redesign (3/4/5 kills: +20% speed, Phase dash, lightning storm strikes that stun; Phase no longer a pickup), 54: Wrestling Ring tag partner The Surge (a second charger, half a beat behind The Bull), 53: Barn horses replaced by a farmer on a zigzagging tractor (kind farmer), 52: Haunted Mansion map (dev builds), zombies (state.horde), 51: touching the Lab mutant no longer kills (it shoves you off); it swipes after a tell (Act.SwipeWind), 50: the Lab creature can be killed (health from the time left, hp/hpMax), it blows up and kills everyone close, 49: Lab creature 30% bigger, 10% slower, spits acid in volleys and charges less, 48: Aim walks at 70% of walk speed, aimed shots hit 5% wider, 47: Lab tank off the middle (toward the back wall), slower creature (5 m/s), its acid one-shots, 46: Wild West and Lab maps, the Lab creature (state.beast, acid with no owner), 45: hot streaks (kills in a row: faster run, roll and reload), 44: Highrise crane jib runs far out past the roof (Arena.decks), 43: Highrise crane (walkable jib over a bay, power-ups go to its tip first), 42: no Grenade Launcher reload, Shield spawns half as often, 41: six players, teams (rules.teams/team, no friendly fire), 40: Temple map replaces the Airplane, 39: Airplane floor as smooth convex pieces + wing crates, 38: wider Forest creek, The Bull every 10 s, 37: the Shield is back in every build, 36: Pool Hall map (struck pool balls roll and kill; a ball at rest is only cover), 35: Shield spawns only in dev builds (Config.shieldSpawns), 34: faster sprint (9.5 m/s), roll (0.38 s, 0.7 s cooldown) and reload (0.9 s), 33: Grenade Launcher replaces the Shotgun (Command.aimDist), 32: Forest creek is impassable, log bridges, 31: Shotgun 2 shells and 6 m, hidden start corners, respawns out of sight, players take turns going first each tick, maps grow for 5-6 players, 30: no shoot-over cover, Forest brush, 29: Forest rework (one giant tree), 28: Rail Gun wind-up (0.25 s from press to shot), 27: Blitz is first to 3 game wins, dev Auto-win game, 26: The Bull charges at 17 m/s, 25: the next Blitz map starts by itself, 24: Blitz is a five-map series (Command.next), 23: every mover kills, The Bull, faster Highway, Arena practice-only, 22: shots fly over low cover (h <= 1.2), 21: lethal Highway traffic, map reworks (Barn, Diner, Terminal), 20: maps (rules.map) and moving cover, 19: shotgun range 8 -> 7.2 m, 18: FPS Railgun field (practice only), 17: thinner Rail Gun beam (0.25 m), 16: 16: Rail Gun (Aim kneels) replaces the default Rail Shot, 15: Rail Gun only on the Rail Shot, 14: Rail Gun replaces FMJ, 13: Rail Shot trail, 12: Pool Brawl one-shot kills, 11: 8-Ball, 10: Pool Brawl, 6: power-ups, 7: Ricochet and Tripwire, 8: Shield and power-up categories, 9: no FMJ in match spawns

export type BotLevelName = 'easy' | 'normal' | 'hard';

/** A seat in the room, as the host announces it. A bot seat has no peer: the host plays it. */
export interface WireSlot { name: string; peer: string | null; bot: BotLevelName | null; ready: boolean; linked: boolean; color: number; team?: number; skin?: string } // team: in a team match (rules.teams); skin: cosmetic (src/skins.ts)

/** A seat in a starting match: who sends its inputs, and whether it is a bot. */
export interface StartSlot { name: string; owner: string; bot: BotLevelName | null; color: number; skin?: string }

export type NetMessage =
  // Pre-match room (see lobby.ts). The host owns the seats, names and ready flags.
  | { t: 'hello'; v: number; host: boolean; name: string; color?: number; skin?: string } // color: the one the player would like
  | { t: 'color'; color: number }
  | { t: 'skin'; skin: string } // a guest changed skins (cosmetic, anyone can wear any)
  | { t: 'team'; team: number } // a guest asks to switch teams
  | { t: 'rename'; name: string }
  | { t: 'nameTaken' }
  | { t: 'ready'; ready: boolean }
  | { t: 'mesh'; peers: string[] } // a guest's direct connections, so the host only starts once everyone is linked
  | { t: 'lobby'; slots: (WireSlot | null)[]; rules: MatchRules } // rules: what the host picked, shown to everyone
  | { t: 'start'; v: number; seed: number; config: Config; rules: MatchRules; slots: StartSlot[] }
  | { t: 'go' }
  | { t: 'full'; playing?: boolean } // the room has no free seat, or a match is running
  // Profile photo (see photos.ts): sent peer to peer, outside the sim. null = no photo.
  | { t: 'photo'; photo: string | null }
  | {
      t: 'in';
      /** Inputs per player slot the sender owns: [slot, frame of the first one, inputs for that frame and the ones after]. */
      c: [number, number, WireCmd[]][];
      ack: number[]; // per slot: the highest frame the sender has every input up to
      fr: number; // sender's current frame, for time sync
      ts: number; // sender's clock (ms)
      echo: number; // the last ts received from us
      hold: number; // ms between receiving `echo` and sending this
      h?: [number, number]; // [frame, state hash] for desync detection
      d: number; // how many seat changes (takeovers) the sender has applied (hashes only compare at the same count)
    }
  // The match host's seat list (rollback.ts Takeover): who sends each slot's inputs from which frame.
  | { t: 'seats'; list: [number, number, string, number][] }
  // The host's state at frame f, to repair a peer whose sim drifted (stateWire.ts).
  | { t: 'state'; f: number; s: string }
  // The match host lets a player back into a running match (same link): everything startOnline needs, plus the state.
  | { t: 'rejoin'; v: number; seed: number; config: Config; rules: MatchRules; slots: StartSlot[]; host: string; local: number; base: number; state: string; takeovers: [number, number, string, number][] }
  // The sender's app went to the background (a phone that suspends the page) or came back: give it longer before a drop.
  | { t: 'away'; on: boolean }
  | { t: 'bye' };
