import { analytics, setStatsAllowed, statsAllowed, track } from './analytics';
import { isTouchDevice } from './input/touch';
import { aimSens, SENS_MAX, SENS_MIN } from './input/sensitivity';
import { DEV_TOOLS } from './devTools';
import { audioPrefs, setAudioPrefs } from './audioPrefs';
import { MUSIC_CREDIT } from './render/volumeWidget';
import { PAD_LOOKS, type PadLook } from './render/padLooks';
import { isNativeApp, SITE_URL } from './native';

/** Where players reach us (privacy policy, store listings, reports). Forwarded by Cloudflare Email Routing. */
export const CONTACT_EMAIL = 'support@snipefight.com';

/**
 * Player preferences (display only, never sent to the sim or the other player).
 * Saved in this browser's localStorage when it is available.
 */
export interface Settings {
  /**
   * How hip-fire inaccuracy is shown. 'cone': the spread cone from the rifle. 'crosshair': brackets
   * around the crosshair, sized to the spread at that distance (a stick or touch locks the crosshair
   * onto the enemy in front of you, else it floats ahead). 'crosshairLine': the same plus a dotted line to where the shot stops.
   */
  aimStyle: 'cone' | 'crosshair' | 'crosshairLine';
  /** Game rule: hip spread follows speed (tight standing still, wide sprinting). Online, the host's pick. */
  spreadBloom: 'off' | 'light' | 'normal' | 'strong';
  aimMoveSpeed: '70' | '55' | '50' | '40';
  aimSettle: '0' | '0.1' | '0.2' | '0.3';
  sprintHipfire: 'off' | 'on';
  hipSpread: '18' | '15' | '12.9' | '10' | '8';
  /** Dev: hip shots hit a narrower body than Aim shots (yusef 2026-12-12: hipfire too strong). */
  hipHitbox: 'same' | '0.40' | '0.35';
  /** Dev: hip shots fizzle out past this range. */
  hipRange: 'off' | '16' | '12' | '10';
  /** Dev: hip spread never narrower than this many meters at the nearest enemy (2026-12-13). */
  hipFloor: 'off' | '1.5' | '2' | '2.5';
  killHitstop: '4' | '8' | '12';
  /** Gunplay juice (yusef 2026-12-17, "the gun play is a bit... tame"): the rifle shot's look, sound and kick (render only). */
  shotFeel: 'heavy' | 'old';
  /** The rifle shot's sound (yusef 2026-12-18: "actual bullet sounds... barret sniper from MW2"): recorded (default) or the synth. */
  shotPick: 'pulse' | 'heavy' | 'snap' | 'double' | 'power' | 'wave' | 'plasma' | 'charge' | 'arisaka' | 'tikka' | 'savage' | 'mosin' | 'synth';
  /** Game rule (yusef 2026-12-18): rifle rounds per magazine (Config.magSize), and how long its reload takes. */
  magRounds: '4' | '5' | '6' | '3' | 'off';
  reloadTime: '2' | '2.5' | '3';
  reloadStart: '0' | '0.3' | '0.6' | '0.9';
  reloadRate: '1.953125' | '1.5625' | '1.25' | '1';
  reloadSprint: '0.75' | '0.5' | '0.6' | '1';
  ammoHud: 'bottom' | 'off';
  /** Game rule: a kill from this far is a LONGSHOT (Config.longshotDist). */
  longshot: '14' | '18' | '22' | 'off';
  /** Longshot kills get the kill cam (slow motion, camera punch). Look only. */
  killCam: 'on' | 'off';
  casings: 'on' | 'off';
  ammoBody: 'off' | 'strip' | 'shells' | 'bar';
  killSound: 'punch' | 'old';
  /** What a body does when it dies (render only). */
  deathStyle: 'pop' | 'ragdoll' | 'explode';
  killPop: 'blitz' | 'all' | 'off';
  /** New key 2026-12-13 so the Off default reaches saved settings (old key killMarker). */
  hitMarks: 'off' | 'execute' | 'cod' | 'titan';
  /** New key 2026-12-13 so the Off default reaches saved settings (old key killerFlair). */
  killerLook: 'off' | 'pillar' | 'halo' | 'fountain' | 'ripple';
  killPopStyle: 'off' | 'skull' | 'shatter' | 'medal' | 'glitch' | 'chevrons' | 'lock' | 'snap' | 'reticle' | 'hitmarker' | 'ring' | 'plus';
  /** "KILLED <name>" at the top of the screen for the killer (2026-12-13), render/killBanner.ts. New key (was killBanner) so the Stamp default reaches saved settings. */
  /** New key 2026-12-14 (was killBannerPick, killStampLook, killNameLook, killBannerLook) so the plain +1 default reaches saved settings. */
  killFeedLook: 'off' | 'plus' | 'stampplus' | 'stampname' | 'reticle' | 'slab' | 'stamp' | 'tape' | 'bracket' | 'callout' | 'mark' | 'strike' | 'slash' | 'cross' | 'split' | 'scope' | 'impact' | 'drop';
  /** Where it shows: top of the screen, or beside you following you (2026-12-13 evening). */
  killBannerSpot: 'top' | 'side';
  killPunch: 'on' | 'off';
  killConfirm: 'on' | 'off';
  ragdollForce: 'soft' | 'normal' | 'big';
  /** 'cursor': the hip-fire cone ends at the cursor. 'full': it runs on to the first wall, as the bullet does. */
  coneLength: 'cursor' | 'full';
  /** With the full cone (which always runs to the arena edge): grey out the part behind cover, or color all of it. */
  coneWalls: 'stop' | 'hatch' | 'cut' | 'percent' | 'through';
  /** Where the body faces while sprinting: snaps to the run direction, turns toward it, or keeps facing the cursor. */
  sprintFacing: 'snap' | 'turn' | 'aim';
  /** How the rifle is carried while sprinting. */
  sprintCarry: 'port' | 'portBack' | 'portTight' | 'high' | 'sling' | 'compact' | 'low' | 'onehand';
  /** Look only. How the body runs while sprinting. Current: the first sprint. Tactical: low and compact, shoulders square, quick short steps. Charge: a deep forward lean and long, driving strides. */
  sprintGait: 'current' | 'tactical' | 'charge' | 'graceful' | 'stride' | 'sprint';
  /** Look only. The rifle sways side to side with each stride while sprinting (the arms and chest swing with it). */
  sprintSway: 'off' | 'light' | 'medium' | 'heavy';
  /** Look only. Long: the full sniper barrel. Short: half the barrel, so the rifle doesn't stick out as far. */
  rifleLength: 'long' | 'short';
  /** Look only. Streaks of wind rushing past while sprinting. */
  sprintWind: 'off' | 'subtle' | 'strong';
  /** Look only. Tactical: a faceted mannequin with a plate carrier in a muted take on your color. Robot: the first white robot. */
  bodyStyle: 'tactical' | 'vigil' | 'hawk' | 'raptor' | 'bulwark' | 'vesper' | 'argus' | 'static' | 'bramble' | 'hollow' | 'trench' | 'wraith' | 'marshal' | 'lancer' | 'ronin' | 'shade' | 'specter' | 'warden' | 'titan' | 'vanguard' | 'ranger' | 'cyborg' | 'heavy' | 'mech' | 'exo' | 'cyber' | 'robot';
  rifleStyle: 'cyber' | 'classic' | 'heavy';
  /** Look only. Tactical: a low, bent-knee walk with a steady rifle and the hips doing the work. Old: the first, bouncier walk. */
  walkStyle: 'tactical' | 'old';
  /** Look only. Eye: the rifle rides lower at the hip and comes up to the eye, head down on the scope, while aiming. Old: one shouldered pose. */
  aimPose: 'eye' | 'old';
  idleStance: 'ready' | 'old';
  menuPose: 'stand' | 'kneel' | 'shoulder' | 'back' | 'cycle';
  /** Look only. Recover: a slight settle out of a Phase blink. Slide: a long, low slide to a stop (sparks, skid marks, a held beat). Old: the quick skid. Renamed from phaseLanding so the old saved pick doesn't stick. */
  phaseLand: 'skate' | 'recover' | 'slide' | 'old';
  /**
   * Roll toward the move direction or the cursor. This one is a game rule: it is
   * copied into the sim config (online, the host's choice is used for both players).
   */
  rollDirection: 'move' | 'cursor';
  /** Game rule: seconds after a roll before the next one (online, the host's pick). */
  rollCooldown: '1' | '0.85' | '0.7' | '0.5';
  /** Game rule: seconds of i-frames at the start of a roll (Config.rollInvulnTime). */
  rollInvuln: '0.12' | '0.08' | '0.2' | '0';
  /** Game rule: roll distance in meters (Config.rollDistance). */
  rollLength: '4.5' | '5.25';
  /** How well a bot added to an online room plays (and the sandbox's first default). */
  botLevel: 'easy' | 'normal' | 'hard';
  /** Dev: camera framing. 'equal': every screen shape sees the same arena area. 'wide': fixed height, wider screens see more (the old way). */
  cameraView: 'equal' | 'wide';
  /** Dev: how far out the camera sits when the players are close (render/framing.ts CAMERA_ZOOM). */
  cameraZoom: 'close' | 'normal' | 'far';
  /** Dev: power-ups on the floor stay in the camera's frame while they're up. */
  cameraPowerups: 'on' | 'off';
  /** Touch and controller: the aim locks onto the player you point the stick at, and follows them. */
  lockOn: 'on' | 'off';
  /** Dev: touch hip fire. 'always': always locked onto someone, the stick only nudges it to another. 'point': locks only when you point at someone (the controller way). */
  touchLock: 'always' | 'point';
  /** Dev: how far the always-on touch hip lock trails a moving target (yusef 2026-12-04: touch hip fire was more accurate than a mouse). */
  touchLockTrail: 'off' | 'light' | 'normal' | 'strong';
  /** Dev: mouse hip-fire crosshair smoothing (yusef 2026-12-12: it "spazzes" while the camera and mouse both move). Drawing only, the shot is unchanged. */
  hipCursorSmooth: 'off' | 'light' | 'strong';
  /** Dev: controller hip lock rule (input/lockOn.ts). 'flick': nearest the stick wins (2026-12-06). 'old': the rule before. */
  padLockRule: 'flick' | 'old';
  /** Dev: controller hip fire. 'always': always locked onto someone, the stick moves the lock (2026-12-12). 'point': locks only when you point at someone. */
  padLock: 'always' | 'point';
  /** Dev: controller, the move stick pushed to its edge sprints (L3 too). Value = how far, 'off' = L3 only. */
  padEdgeSprint: 'off' | '0.85' | '0.9' | '0.95';
  /** Dev: controller Aim. 'speed': the stick turns the laser at a speed (2026-12-06). 'point': the laser points where the stick does (the old way). */
  padAimStyle: 'direct' | 'speed' | 'point';
  /** Dev: controller Aim with Direct style, seconds the laser takes to settle where the stick points. */
  padAimSmooth: '0' | '0.04' | '0.08' | '0.15';
  /** Migration marker: 3 = controller Aim back to Speed 150 (2026-12-12). */
  padV?: number;
  /** Dev: controller Aim turn speed at a full push, degrees a second at 100% sensitivity. */
  padAimSpeed: '90' | '120' | '150' | '180' | '240' | '300';
  /** Dev: controller Aim response curve power (1 = straight line, higher = finer near the middle). */
  padAimCurve: '1' | '1.5' | '2' | '3';
  /** Touch controls only: while aiming, the laser is pulled a little toward a player it nearly covers. */
  laserAssist: 'on' | 'off';
  touchAimFrom: 'crosshair' | 'spread';
  touchAimSpeed: 'slow' | 'medium' | 'fast' | 'faster' | 'fastest';
  /** Dev: touch Aim acceleration. A fast thumb swipe moves the laser farther per px than a slow one (like a trackpad). */
  touchAimAccel: 'off' | 'light' | 'strong';
  /** Dev: does the touch move stick's base follow a thumb that goes past its edge (follow) or stay put (planted)? */
  touchMoveStick: 'follow' | 'planted';
  /** Unused since the default Rail Shot was removed (2026-11-30); kept so old saved settings still load. */
  empoweredStyle: 'thin' | 'thick' | 'thickFast' | 'pierce';
  /** Power-ups (game rules: practice uses them, and online the host's picks apply to everyone). */
  powerups: 'on' | 'off';
  pickupRate: 'few' | 'normal' | 'lots' | 'old';
  powerPads: 'on' | 'off';
  padMax: '1' | '2';
  padTimer: 'own' | 'shared';
  phaseDistance: 'short' | 'normal' | 'long';
  /** Game rule: how much of the blink is the slide at the end (the total distance stays the same). Renamed from phaseSkid when Slight became the default. */
  phaseSlideLen: 'slight' | 'short' | 'medium' | 'long';
  tripwireLife: '6' | '12' | 'round';
  /** Game rule: how long a Rail Gun's line stays lethal after the blast. */
  railTrail: 'off' | '0.25' | '0.5' | '0.8';
  railWindup: 'lock' | 'track' | 'off';
  /** Game rule (host's pick online): how much a hot streak speeds you up (run, roll, reload), or off. */
  hotStreak: 'off' | 'mild' | 'normal' | 'strong';
  /** Game rule: kills in a row for the three hot tiers. */
  hotStreakAt: '3-6-9' | '3-5-7' | '3-4-5' | '2-3-4' | '1-2-3';
  /** Game rule: tier 3 calls the lightning storm that kills enemies. */
  hotStorm: 'on' | 'off';
  /** Game rule (Blitz): protection for everyone as a game's 3-2-1 ends, like a respawn's (seconds, or off). */
  goShield: 'off' | '0.75' | '2' | '3'; // new key 2026-12-05 when the default went to off, so an older saved '2' doesn't stick
  /** Game rule (Blitz): walk, sprint, roll and Aim during a game's 3-2-1 (no shooting). New key 2026-12-05 when it became the default, so an older saved 'off' doesn't stick. */
  countdownPlay: 'off' | 'on';
  /** Game rule (Blitz): how long the respawn protection lasts (seconds; it ends early when you shoot). */
  respawnShield: '2' | '2.5' | '3';
  /** Game rule (Blitz): a shot in the first second after a respawn leaves the shield up until that second is over. */
  respawnShieldMin: '1' | '0';
  /** Game rule (Blitz 1v1): respawns favour the middle third of the map. */
  respawnMiddle: 'on' | 'off';
  /** Look only: the aura on a hot player. Gold energy (default), the player's colour, the first fire look, or none. */
  hotLook: 'surge' | 'energy' | 'color' | 'fire' | 'off';
  /** Dev (look only): how the Amped Up! / In the Static! / Storm Surging! tag over a hot player's head levels up. */
  streakTagAnim: 'reel' | 'arrows' | 'rocket' | 'rank' | 'off';
  hotLevelUp: 'aggressive' | 'normal';
  tripwireSnap: 'snap' | 'stay';
  /** Game rule (dev test 2026-12-06): which way a Ricochet shot leaves a wall (Config.ricochetRule). */
  ricochetRule: 'mirror' | 'screen' | 'right' | 'straight' | 'snap45' | 'bend';
  /** Dev (look only): how power-ups on the floor look. Badges = bold sticker icons with a bounce and sparkles; bubbles = the first look. */
  powerupLook: 'badge' | 'bubble';
  badgeShape: 'circle' | 'shapes'; // yusef 2026-12-05: every power-up badge a circle, like the pad
  blastPick: 'rough' | 'flamedome' | 'inferno' | 'swirl' | 'inked' | 'embers' | 'toon' | 'ring' | 'pixel' | 'smooth'; // the Launcher's blast (was blastLook, blastStyle: renamed when the default changes so saved F2 picks don't hide it)
  padGlow: 'off' | 'soft' | 'strong'; // a glow on the floor and up to the pad meter (yusef 2026-12-06)
  padStyle: PadLook; // (was padLook: renamed 2026-12-05 so the grey circle default replaces saved jam picks)
  /** Dev (look only): name tags under the power-ups on the floor. */
  powerupNames: 'on' | 'off';
  /**
   * How far the aim turns for a turn of the aim stick (touch, controller) or a mouse move, 0.5..1.5.
   * Everything starts at 1 (phones and tablets started at 0.85 until 2026-12-01).
   */
  aimSensitivity: number;
  /** Video: the ping readout in online matches (warnings always show). */
  showPing: 'on' | 'off';
  /** Accessibility: how much the camera shakes. */
  screenShake: 'full' | 'reduced' | 'off';
  /** Accessibility: no screen shake and no logo intro. */
  reduceMotion: 'on' | 'off';
  /** 2: the phone default moved from 85% to 100% (a saved 85%, the old default, is moved up once). */
  sensV?: number;
  moveStickV?: number; // 1 = the touch move stick moved to Planted (2026-12-18) once
  countdownV?: number; // 1 = the 3-2-1 freeze (Move during 3-2-1 Off, 2026-12-13) applied once
  hipV?: number; // 2 = the 12.9° -> 10° hip spread move (2026-12-05) applied, 3 = 18° + 2 m floor (2026-12-13)
}

const KEY = 'snipefight:settings:v16'; // bumped when a default changes (v2 full cone, v3 low-ready sprint, v4 cut cone, v5 graceful port-arms sprint, v6 cyber body, v7 back to tactical, v8 Vanguard soldier, v9 back to tactical, v10 Ronin + cyber rifle, v11 shorter Rail Gun trail, v12 long-stride sprint, v13 full sprint, v14 faster roll cooldown, v15 faster touch Aim, v16 Raptor armor body)
const V15_KEY = 'snipefight:settings:v15'; // carried over, minus the body look (every older key drops it too)
const V14_KEY = 'snipefight:settings:v14'; // carried over, minus the touch Aim speed
const V13_KEY = 'snipefight:settings:v13'; // carried over, minus the roll cooldown
const V12_KEY = 'snipefight:settings:v12'; // carried over, minus the sprint body
const V11_KEY = 'snipefight:settings:v11'; // carried over, minus the sprint body (every older key drops it too)
const V10_KEY = 'snipefight:settings:v10'; // carried over, minus the Rail Gun trail
const PREV_KEY = 'snipefight:settings:v9';
const V8_KEY = 'snipefight:settings:v8';
const V7_KEY = 'snipefight:settings:v7'; // carried over, minus the body look (so the default shows)
const V6_KEY = 'snipefight:settings:v6';
const V5_KEY = 'snipefight:settings:v5';
const V4_KEY = 'snipefight:settings:v4'; // carried over, minus the sprint carry and the body look
const OLD_KEY = 'iso-sniper:settings:v4'; // key from before the rename, read so saved settings carry over
const defaults: Settings = { aimStyle: 'crosshair', spreadBloom: 'off', aimMoveSpeed: '55', aimSettle: '0.2', sprintHipfire: 'off', hipSpread: '18', hipHitbox: 'same', hipRange: 'off', hipFloor: '2', killHitstop: '8', shotFeel: 'heavy', shotPick: 'pulse', magRounds: '4', reloadTime: '2.5', reloadStart: '0.6', reloadRate: '1.953125', reloadSprint: '0.75', ammoHud: 'bottom', longshot: '18', killCam: 'on', ammoBody: 'off', casings: 'on', killSound: 'punch', deathStyle: 'pop', killPop: 'blitz', hitMarks: 'off', killerLook: 'off', killPopStyle: 'off', killFeedLook: 'plus', killBannerSpot: 'side', killPunch: 'on', killConfirm: 'on', ragdollForce: 'normal', coneLength: 'full', coneWalls: 'cut', sprintFacing: 'turn', sprintCarry: 'port', sprintGait: 'sprint', sprintSway: 'light', rifleLength: 'short', sprintWind: 'subtle', bodyStyle: 'raptor', rifleStyle: 'cyber', walkStyle: 'tactical', aimPose: 'eye', idleStance: 'old', menuPose: 'stand', phaseLand: 'skate', rollDirection: 'move', botLevel: 'normal', laserAssist: 'off', touchAimFrom: 'crosshair', touchAimSpeed: 'faster', touchAimAccel: 'off', touchMoveStick: 'planted', lockOn: 'on', touchLock: 'always', touchLockTrail: 'normal', hipCursorSmooth: 'light', padLockRule: 'flick', padLock: 'always', padEdgeSprint: '0.9', padAimStyle: 'speed', padAimSmooth: '0.04', padAimSpeed: '150', padAimCurve: '2', cameraView: 'equal', cameraZoom: 'normal', cameraPowerups: 'on', empoweredStyle: 'pierce',
  rollCooldown: '0.7', rollInvuln: '0.12', rollLength: '4.5', powerups: 'on', pickupRate: 'normal', powerPads: 'on', padMax: '1', padTimer: 'own', phaseDistance: 'normal', phaseSlideLen: 'medium', tripwireLife: '12', tripwireSnap: 'snap', ricochetRule: 'screen', railTrail: '0.25', railWindup: 'lock', hotStreak: 'normal', hotStreakAt: '3-6-9', hotStorm: 'on', goShield: 'off', countdownPlay: 'off', respawnShield: '2', respawnShieldMin: '1', respawnMiddle: 'on', hotLook: 'surge', streakTagAnim: 'reel', hotLevelUp: 'aggressive',
  powerupLook: 'badge', badgeShape: 'circle', padStyle: 'clock', padGlow: 'soft', blastPick: 'rough', powerupNames: 'on', aimSensitivity: 1, showPing: 'on', screenShake: 'full', reduceMotion: 'off' };

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...defaults, ...JSON.parse(raw) };
    const old = loadOld();
    if (old) { old.bodyStyle = defaults.bodyStyle; return old; }
  } catch { /* storage unavailable: use defaults */ }
  return { ...defaults };
}
/** Settings saved under an older key (each path drops what changed since). */
function loadOld(): Settings | null {
  try {
    const v15 = localStorage.getItem(V15_KEY);
    if (v15) return { ...defaults, ...JSON.parse(v15) };
    const v14 = localStorage.getItem(V14_KEY);
    if (v14) { const saved = JSON.parse(v14); delete saved.touchAimSpeed; return { ...defaults, ...saved }; }
    const v13 = localStorage.getItem(V13_KEY);
    if (v13) { const saved = JSON.parse(v13); delete saved.touchAimSpeed; delete saved.rollCooldown; return { ...defaults, ...saved }; }
    const v12 = localStorage.getItem(V12_KEY);
    if (v12) { const saved = JSON.parse(v12); delete saved.touchAimSpeed; delete saved.rollCooldown; delete saved.sprintGait; return { ...defaults, ...saved }; }
    const v11 = localStorage.getItem(V11_KEY);
    if (v11) { const saved = JSON.parse(v11); delete saved.touchAimSpeed; delete saved.rollCooldown; delete saved.sprintGait; return { ...defaults, ...saved }; }
    const v10 = localStorage.getItem(V10_KEY);
    if (v10) { const saved = JSON.parse(v10); delete saved.touchAimSpeed; delete saved.rollCooldown; delete saved.railTrail; delete saved.sprintGait; return { ...defaults, ...saved }; }
    const v5 = localStorage.getItem(PREV_KEY) ?? localStorage.getItem(V8_KEY) ?? localStorage.getItem(V7_KEY) ?? localStorage.getItem(V6_KEY) ?? localStorage.getItem(V5_KEY);
    const prev = v5 ?? localStorage.getItem(V4_KEY) ?? localStorage.getItem(OLD_KEY);
    if (prev) {
      const saved = JSON.parse(prev);
      if (!v5) delete saved.sprintCarry;
      delete saved.bodyStyle;
      delete saved.rifleStyle;
      delete saved.sprintGait;
      delete saved.rollCooldown;
      delete saved.touchAimSpeed;
      return { ...defaults, ...saved };
    }
  } catch { /* storage unavailable: use defaults */ }
  return null;
}

export const settings: Settings = load();
const clampSens = (v: unknown) => (typeof v === 'number' && isFinite(v) ? Math.min(SENS_MAX, Math.max(SENS_MIN, v)) : defaults.aimSensitivity);
settings.aimSensitivity = clampSens(settings.aimSensitivity);
// 2026-12-12 (yusef): controller Aim is Direct now; a saved Speed (the Dec 6 default) moves over once.
// 2026-12-12 later: Direct was "way too sensitive" (yusef, on Chrome); back to Speed, 150 deg/s.
if ((settings.padV ?? 0) < 3) { settings.padAimStyle = 'speed'; settings.padAimSpeed = '150'; settings.padV = 3; }
// 2026-12-01 (yusef): phones default to 100% like everything else. A phone still on the old 85%
// default moves up once; a sensitivity someone picked themselves stays.
// 2026-12-05 (yusef): hip spread tightened to 10°. A dev build still on the old 12.9° default moves once.
if ((settings.hipV ?? 0) < 2) {
  if (settings.hipSpread === '12.9') settings.hipSpread = '10';
  settings.hipV = 2;
}
// 2026-12-13 (yusef: "ship 18 and 2m to dev as default"): hip spread 18° + close-up floor 2 m. Moves everyone once.
if ((settings.hipV ?? 0) < 3) { settings.hipSpread = '18'; settings.hipFloor = '2'; settings.hipV = 3; }
// 2026-12-18 (yusef, iPhone: "the left stick is back to moving"): the touch move stick stays where the thumb
// landed. Saved settings all hold the old Follow default, so this moves everyone once (F2 can still pick Follow).
if ((settings.moveStickV ?? 0) < 1) { settings.touchMoveStick = 'planted'; settings.moveStickV = 1; }
// 2026-12-13 (yusef: "don't allow movement while countdown is going"): the 3-2-1 is frozen. Moves everyone once.
if ((settings.countdownV ?? 0) < 1) { settings.countdownPlay = 'off'; settings.countdownV = 1; }
if (settings.sensV !== 2) {
  if (isTouchDevice() && Math.abs(settings.aimSensitivity - 0.85) < 1e-6) settings.aimSensitivity = 1;
  settings.sensV = 2;
}
aimSens.value = settings.aimSensitivity;

function save() {
  try {
    // Production saves only the player settings, so it never overwrites the dev build's picks
    // (both builds share this browser storage on snipefight.com).
    let out: Record<string, unknown> = { ...settings };
    if (!DEV_TOOLS) {
      out = { ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
      const dev = new Set<string>(devKeys());
      for (const [k, v] of Object.entries(settings)) if (!dev.has(k)) out[k] = v;
    }
    localStorage.setItem(KEY, JSON.stringify(out));
  } catch { /* not saved, still applies this session */ }
}

/** Settings that are dev tools (the F2 feel-testing rows). */
function devKeys(): (keyof Settings)[] { return choices.filter((c) => c.dev).map((c) => c.key); }

interface Choice<K extends keyof Settings> { key: K; label: string; hint: string; dev?: boolean; options: { value: Settings[K]; label: string }[] }

const choices: Choice<keyof Settings>[] = [
  {
    key: 'bodyStyle', label: 'Body', dev: true,
    hint: 'Look only. Vigil, Hawk and Raptor: an armored super-soldier in heavy powered armor (thick chest plate, big layered pauldrons, gauntlets, tassets, armored legs and boots over a dark ribbed undersuit) with a big helmet. Vigil: wide gold visor, heavy brow, vented mouth guard. Hawk: the sniper, a dark visor with a targeting optic built into the right side and a glowing ranging slit. Raptor: angular helmet, V-shaped chrome visor, center keel, swept cheek guards. Wraith, Marshal and Lancer: a lean marksman with a field soldier\'s kit and a full helmet whose dark visor covers the whole face (smooth helmet sides, no ear discs). Wraith: player-color suit under a slim plate carrier, belt and thigh holster, rounded helmet with a wraparound visor. Marshal: player-color field jacket with a high collar and pushed-up sleeves, pale chest plate and one big left pauldron, dark cargo pants; helmet with a brow brim, jaw guard and cheek plates. Lancer: the leanest, a glossy one-piece suit with black side panels, long gauntlets and knee-high boots; swept-back helmet with a crest and a tall visor. Ronin and Shade: a slim cyber ninja sniper (glossy black suit, thin steel plates, glowing seams, high collar). Ronin: one mirror-black faceplate over the whole face. Shade: a solid steel face with no visor, just two glowing eye slits. Specter, Warden and Titan: fully armored power suits with a full helmet (no face or hair). Specter: a sleek muscle suit with team-color muscle plates over a ribbed undersuit and a wraparound visor. Warden: a response trooper with layered chest and belly plates, stacked shoulder plates, a respirator helmet with a visor slit, a load belt and thigh rigs. Titan: a heavy frame with big shoulder blocks, chunky gauntlets and knee guards, skirt plates and a visor-band helmet. Vanguard, Ranger and Cyborg: a human cyber soldier (team-color field jacket, plate carrier, cargo pants, boots) with light augments. Vanguard: mask and glowing visor band, cyber forearm. Ranger: respirator and glowing goggles. Cyborg: metal jaw, one cyber eye, cyber arm. Heavy, Mech and Exo: armored sniper looks over the Tactical body (helmets, hard plates, no cloth). Heavy: thick chest and big boxy shoulders, wide visor slit. Mech: stepped shoulder blocks, pistons, one big glowing sniper lens. Exo: the plate carrier with an exoskeleton frame and a wraparound visor. Cyber: the hooded cyber sniper (layered armor in your color over a dark suit, hooded helmet with a glowing visor, a rangefinder that flips down when you aim, cloth tails, a glowing power cell). Tactical: the faceted mannequin with a plate carrier. Robot: the first white robot with color trim.',
    options: [{ value: 'ronin', label: 'Ronin' }, { value: 'vigil', label: 'Vigil' }, { value: 'hawk', label: 'Hawk' }, { value: 'raptor', label: 'Recon (raptor)' }, { value: 'static', label: 'Cyber (static)' }, { value: 'bramble', label: 'Highlander (bramble)' }, { value: 'hollow', label: 'Ghost (hollow)' }, { value: 'trench', label: 'Trench' }, { value: 'bulwark', label: 'Condor (bulwark)' }, { value: 'vesper', label: 'Swift (vesper)' }, { value: 'argus', label: 'Argus' }, { value: 'wraith', label: 'Wraith' }, { value: 'marshal', label: 'Marshal' }, { value: 'lancer', label: 'Lancer' }, { value: 'tactical', label: 'Tactical' }, { value: 'shade', label: 'Shade' }, { value: 'specter', label: 'Specter' }, { value: 'warden', label: 'Warden' }, { value: 'titan', label: 'Titan' }, { value: 'vanguard', label: 'Vanguard' }, { value: 'ranger', label: 'Ranger' }, { value: 'cyborg', label: 'Cyborg' }, { value: 'heavy', label: 'Heavy' }, { value: 'mech', label: 'Mech' }, { value: 'exo', label: 'Exo' }, { value: 'cyber', label: 'Old hooded (cyber)' }, { value: 'robot', label: 'Robot' }],
  },
  {
    key: 'rifleStyle', label: 'Rifle model', dev: true,
    hint: 'Look only. Heavy: a long chunky anti-materiel sniper (boxy receiver, square shroud, big scope, fat brake). Cyber: the rail sniper that matches the cyber body (skeleton stock, armor panels, glowing coils and power cell). Classic: the tan bolt-action.',
    options: [{ value: 'cyber', label: 'Cyber' }, { value: 'classic', label: 'Classic' }, { value: 'heavy', label: 'Heavy' }],
  },
  {
    key: 'walkStyle', label: 'Walk', dev: true,
    hint: 'Look only. Tactical: knees bent and low, longer and calmer steps, the hips and shoulders turn with the stride and the rifle stays steady. Old: the first walk (quick, bouncy steps).',
    options: [{ value: 'tactical', label: 'Tactical' }, { value: 'old', label: 'Old' }],
  },
  {
    key: 'aimPose', label: 'Aim pose', dev: true,
    hint: 'Look only. To the eye: at the hip the rifle rides a little lower; while aiming it comes up and the head drops onto the scope. Old: the same shouldered pose either way.',
    options: [{ value: 'eye', label: 'To the eye' }, { value: 'old', label: 'Old' }],
  },
  {
    key: 'idleStance', label: 'Idle stance', dev: true,
    hint: 'Look only. Old (default): standing up straight. Ready (still being iterated, dev only): standing still, a confident soldier stance: feet staggered (left foot forward), weight sunk onto the back leg with soft knees, hips bladed while the shoulders stay square to the aim, chest a little forward, and a slow breath in the shoulders and rifle.',
    options: [{ value: 'old', label: 'Old' }, { value: 'ready', label: 'Ready (in progress)' }],
  },
  {
    key: 'menuPose', label: 'Menu pose', dev: true,
    hint: 'Look only: how your character stands on the front screen. Stand (default), Kneel (the Rail Gun kneel, scope glinting), Shoulder (rifle resting on the right shoulder), Back (rifle slung across the back, muzzle over the shoulder), Cycle (changes every few seconds).',
    options: [{ value: 'stand', label: 'Stand' }, { value: 'kneel', label: 'Kneel' }, { value: 'shoulder', label: 'Shoulder' }, { value: 'back', label: 'Back' }, { value: 'cycle', label: 'Cycle' }],
  },
  {
    key: 'phaseLand', label: 'Phase landing', dev: true,
    hint: 'Look only. Skate: you land turning side-on and slide to a stop on both feet, knees bent, like stopping a skateboard, then turn back to your aim. Recover: a slight dip out of the blink and a quick settle, with a few flecks off the heel. Big slide: low slide to a stop, back knee and free hand dragging sparks and skid marks (best with a Long slide). Old: the first quick skid.',
    options: [{ value: 'skate', label: 'Skate stop' }, { value: 'recover', label: 'Recover' }, { value: 'slide', label: 'Big slide' }, { value: 'old', label: 'Old' }],
  },
  {
    key: 'aimStyle', label: 'Hip-fire aim', dev: true,
    hint: 'Hip shots go one random way within the spread, so a target inside the cone is not a sure hit. Crosshair: brackets show how wide the spread is where you aim; the smaller they are next to a player, the likelier the hit. On a stick or touch the crosshair slides out to the range of the player you point at, so it passes right over them (greyed, with a mark on the cover, if cover blocks that shot). + line: a dotted line to where the shot stops.',
    options: [{ value: 'cone', label: 'Cone' }, { value: 'crosshair', label: 'Crosshair' }, { value: 'crosshairLine', label: 'Crosshair + line' }],
  },
  {
    key: 'spreadBloom', label: 'Spread grows with speed', dev: true,
    hint: 'Game rule (the host\'s pick applies online). The faster you move, the wider the hip spread, like CoD; the crosshair shows the exact spread. It jumps up the moment you speed up and shrinks back over a moment after you slow down. Standing still is always the old 12°. Light: 12° still, 14° walking, 17° sprinting/rolling, fast recovery. Normal: 12° / 15° / 20°, recovers in about 0.4 s. Strong: 12° / 17° / 24°, slow recovery. Off (default since yusef found it annoying, 2026-12-02): always 12.9°. Aim (the laser) is never affected. Fine-tune in the ` panel (Shooting).',
    options: [{ value: 'off', label: 'Off' }, { value: 'light', label: 'Light' }, { value: 'normal', label: 'Normal' }, { value: 'strong', label: 'Strong' }],
  },
  {
    key: 'aimMoveSpeed', label: 'Aim move speed', dev: true,
    hint: 'Game rule (the host\'s pick applies online). How fast you walk while aiming, as a share of walking speed (4.7 m/s). 55% (default since 2026-12-05, Aim nerf) = 2.6 m/s. 70% = 3.3 m/s, the old speed. Fine-tune adsSpeed in the ` panel.',
    options: [{ value: '70', label: '70% (old)' }, { value: '55', label: '55%' }, { value: '50', label: '50%' }, { value: '40', label: '40%' }],
  },
  {
    key: 'aimSettle', label: 'Aim settle time', dev: true,
    hint: 'Game rule (the host\'s pick applies online). After you raise Aim, the laser needs this long before an aimed shot can go; it comes up thin and faint and firms up when ready. A click sooner waits for it. Paid once each time you raise Aim, not every shot. Off = the old instant quick-scope. Default 0.2 s (2026-12-05).',
    options: [{ value: '0', label: 'Off (old)' }, { value: '0.1', label: '0.1 s' }, { value: '0.2', label: '0.2 s' }, { value: '0.3', label: '0.3 s' }],
  },
  {
    key: 'sprintHipfire', label: 'Hipfire keeps sprint', dev: true,
    hint: 'Game rule (the host\'s pick applies online). On: a hip shot fired while sprinting goes out without breaking the sprint. Off (default, as before): the shot drops you to walking speed for 0.35 s. Note: stick and touch hipfire lock on, so this helps them too.',
    options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }],
  },
  {
    key: 'hipSpread', label: 'Hip spread', dev: true,
    hint: 'Game rule (the host\'s pick applies online). Full width of the hip spread when Spread grows with speed is off. Default 18° since 2026-12-13. Duel test at 12 m (pad/touch lock, one shot / at least one hit in 3 peeks): 10° 41% / 79%, 12.9° 33% / 70%, 15° 29% / 64%, 18° 24% / 56%. Reload is the same for all.',
    options: [{ value: '18', label: '18° (default)' }, { value: '15', label: '15°' }, { value: '12.9', label: '12.9° (old)' }, { value: '10', label: '10°' }, { value: '8', label: '8°' }],
  },
  {
    key: 'hipHitbox', label: 'Hip hitbox', dev: true,
    hint: 'Game rule (the host\'s pick applies online). How wide a body is to a HIP shot (Aim shots keep the full 0.45 m). Same (default) = 0.45 m; 0.40 m = the bare body; 0.35 m = slimmer than the body. Crosshair looks the same. At 12 m: 41% / 37% / 32% a shot.',
    options: [{ value: 'same', label: 'Same as Aim' }, { value: '0.40', label: '0.40 m' }, { value: '0.35', label: '0.35 m' }],
  },
  {
    key: 'hipRange', label: 'Hip range', dev: true,
    hint: 'Game rule (the host\'s pick applies online). Hip shots fizzle out past this distance (Aim shots fly the whole map). The crosshair greys out past it, like behind cover. Typical duel distance is about 12 m. Off (default) = no limit.',
    options: [{ value: 'off', label: 'Off' }, { value: '16', label: '16 m' }, { value: '12', label: '12 m' }, { value: '10', label: '10 m' }],
  },
  {
    key: 'hipFloor', label: 'Hip close-up floor', dev: true,
    hint: 'Game rule (the host\'s pick applies online). The hip spread is an angle, so it covers less and less as an enemy gets closer. With a floor it never covers less than this width at the nearest enemy in front of you: up close the angle opens up (the crosshair shows it). Default 2 m since 2026-12-13; Off = the angle alone. Duel test with 18° (pad/touch lock, one hip shot at 3 m / 5 m): Off 72% / 55%, 1.5 m 60% / 55%, 2 m 49% / 46%, 2.5 m 41% / 38%. 8 m and farther stay the same.',
    options: [{ value: 'off', label: 'Off' }, { value: '1.5', label: '1.5 m' }, { value: '2', label: '2 m' }, { value: '2.5', label: '2.5 m' }],
  },
  {
    key: 'killHitstop', label: 'Kill freeze', dev: true,
    hint: 'Game rule (the host\'s pick applies online). How long the whole game freezes on a kill, in 60 Hz frames. A hit that doesn\'t kill stays at 4. 4 = the old kill (same as a hit), 8 (default since 2026-12-05) = 0.13 s, 12 = 0.2 s.',
    options: [{ value: '4', label: '4 (old)' }, { value: '8', label: '8' }, { value: '12', label: '12' }],
  },
  {
    key: 'shotFeel', label: 'Shot feel', dev: true,
    hint: 'Look and sound only (2026-12-17). Heavy (default): a sharper crack with a slapback echo and a long tail, a thicker tracer that lingers with a glow, a brighter muzzle flash, more kick and shake, and bodies thrown harder. Old: the shot before.',
    options: [{ value: 'heavy', label: 'Heavy' }, { value: 'old', label: 'Old' }],
  },
  {
    key: 'shotPick', label: 'Shot sound', dev: true,
    hint: 'yusef 2026-12-18 later: "more... intervention from MW2... a strong.. pulse sound... Punchy, pulsey". Pulse (default): a crisp recorded crack over a saturated 95->42 Hz pulse and a mid thump, squeezed hard. Heavy: deeper longer pulse + rolling distant echo (Barrett-ish). Snap: tight crack + short hard punch. Double: a double thump under the crack (tools/sfx/punch.py). Before that, yusef 2026-12-18: "sniper shots and reload sound is a bit weird. let\'s go more metroid-y sounding". Sci-fi arm-cannon shots made for the game (tools/sfx/metroid.py, no samples): Power: a bright square zap dropping fast, bit-crushed, small thump. Wave: a wobbly falling beam. Plasma: a crisp FM zap with a deep body. Charge: a heavy boom with a descending sizzle. With these the reload is a rising charge-up whir and each round in is a rising blip. Arisaka / Tikka / Savage / Mosin: the recorded rifles (Free Firearm Sound Library, CC0) with the recorded reload. Synth: the old made-in-code shot.',
    options: [{ value: 'pulse', label: 'Pulse' }, { value: 'heavy', label: 'Heavy' }, { value: 'snap', label: 'Snap' }, { value: 'double', label: 'Double' }, { value: 'power', label: 'Power' }, { value: 'wave', label: 'Wave' }, { value: 'plasma', label: 'Plasma' }, { value: 'charge', label: 'Charge' }, { value: 'arisaka', label: 'Arisaka' }, { value: 'tikka', label: 'Tikka' }, { value: 'savage', label: 'Savage' }, { value: 'mosin', label: 'Mosin' }, { value: 'synth', label: 'Synth' }],
  },
  {
    key: 'magRounds', label: 'Magazine', dev: true,
    hint: 'Game rule (the host\'s pick applies online). yusef 2026-12-18: "5 shots requires reload and you can\'t run during it". Then "Reduce bullets to 4" (default 4). Rifle rounds per magazine; the last round goes straight into the reload, or press R / X (controller) to reload early. Sprinting while it reloads is slowed (Reload sprint speed). All or nothing (yusef 2026-12-18 evening: \"you must do a full reload\"): no shooting during it, the whole magazine goes in when it ends, and a roll halts it (it carries on after the roll). Rail Gun beams, Grenades and the Launcher don\'t use rounds. You respawn with a full magazine. Off = the old endless bolt.',
    options: [{ value: '4', label: '4' }, { value: '5', label: '5' }, { value: '3', label: '3' }, { value: '6', label: '6' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'reloadTime', label: 'Magazine reload time', dev: true,
    hint: 'Game rule (the host\'s pick applies online). How long loading all the rounds takes (after the Reload start). Default 2.5 s, 0.5 s a round (yusef 2026-12-18: "a tad bit slower"; was 2 s). A shot\'s bolt is 0.9 s. Hot streaks shorten it like the bolt.',
    options: [{ value: '2.5', label: '2.5 s' }, { value: '2', label: '2 s' }, { value: '3', label: '3 s' }],
  },
  {
    key: 'reloadRate', label: 'Reload speed', dev: true,
    hint: 'Game rule (the host\'s pick applies online). yusef 2026-12-18 evening asked three times for "1.25x faster": 1.95x (default) = 1.25 x 1.25 x 1.25, so the Reload start + Magazine reload time (0.6 + 2.5 s) take 1.59 s, after the shot\'s 0.9 s bolt.',
    options: [{ value: '1.953125', label: '1.95x' }, { value: '1.5625', label: '1.56x' }, { value: '1.25', label: '1.25x' }, { value: '1', label: '1x' }],
  },
  {
    key: 'reloadSprint', label: 'Reload sprint speed', dev: true,
    hint: 'Game rule (the host\'s pick applies online). yusef 2026-12-18 evening: "sprint while reloading but only at half speed (this is still faster than walking... right?)". Half of the 9.5 m/s sprint is 4.75 m/s, the same as the 4.725 m/s walk, so the default is 75% (7.1 m/s, 1.5x a walk). It never drops below a walk. Rolls still halt the reload.',
    options: [{ value: '0.75', label: '75%' }, { value: '0.6', label: '60%' }, { value: '0.5', label: '50% (= walk)' }, { value: '1', label: 'Full' }],
  },
  {
    key: 'reloadStart', label: 'Reload start', dev: true,
    hint: 'Game rule (the host\'s pick applies online). yusef 2026-12-18: reloading was "hardly punishing because you can still spam shoot" (shoot each round as it goes in). Every reload first opens the action for this long before the first round goes in, so shooting a round at a time out of a reload is slower than letting it fill. Default 0.6 s: 5 rounds from empty = 0.9 s bolt + 0.6 s + 2 s; one-at-a-time spam = a shot every ~1.9 s.',
    options: [{ value: '0.6', label: '0.6 s' }, { value: '0.3', label: '0.3 s' }, { value: '0.9', label: '0.9 s' }, { value: '0', label: 'Off' }],
  },
  {
    key: 'ammoHud', label: 'Ammo HUD', dev: true,
    hint: 'Look only (yusef 2026-12-18: "bullets... should appear in the UI somewhere so you don\'t have to keep following... your player"). Your rounds as big bullets fixed at the bottom middle of the screen, filling and clicking in as they reload, as well as the ring by your player.',
    options: [{ value: 'bottom', label: 'Bottom' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'longshot', label: 'Longshot distance', dev: true,
    hint: 'Game rule (the host\'s pick applies online). A kill from at least this far is a LONGSHOT: the world freezes a little longer (16 frames), the kill cam slows the moment down, and the killer sees "LONGSHOT 24 M" beside their +1. A typical fight is about 12 m. Default 18 m.',
    options: [{ value: '14', label: '14 m' }, { value: '18', label: '18 m' }, { value: '22', label: '22 m' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'casings', label: 'Casings', dev: true,
    hint: 'Look and sound only (yusef 2026-12-18: "Maybe some bullet casing animation?"). After each rifle shot, as the bolt is worked, a brass casing flips out of the right side of the rifle, spins, bounces with two small tinks, and sinks away after a few seconds.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'ammoBody', label: 'Ammo on player', dev: true,
    hint: 'Look only. Off by default since yusef 2026-12-18 evening ("too distracting to follow around the character"; the Ammo HUD carries it). Your rounds on your player (yusef 2026-12-18: "get away from the circle completely... think about how Jhin\'s bullets are shown on the player"). Strip (default): a row of small bullets lying on their side right under your name and health; the round going in fills base to tip and clicks in, a roll greys them, a fired round kicks out. Shells: a stack beside you. Bar: segments under your feet. Off: only the Ammo HUD.',
    options: [{ value: 'off', label: 'Off' }, { value: 'strip', label: 'Strip' }, { value: 'shells', label: 'Shells' }, { value: 'bar', label: 'Bar' }],
  },
  {
    key: 'killCam', label: 'Longshot kill cam', dev: true,
    hint: 'Look only. On (default): a LONGSHOT plays in slow motion for about a second (the body, sparks and tracers) with a camera punch that leans toward the body. Off: just the longer freeze and the callout.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'killSound', label: 'Kill sound', dev: true,
    hint: 'What you hear when your shot kills. Punch (default since 2026-12-05) adds a short, heavy low thump on top of the hit tick and the explosion, no tone or chime. Old = the hit tick and explosion only.',
    options: [{ value: 'punch', label: 'Punch' }, { value: 'old', label: 'Old' }],
  },
  {
    key: 'killConfirm', label: 'Kill/death sound', dev: true,
    hint: 'On (default since 2026-12-10): the killer hears a rising zip and a two-hit bolt rack on top of the punch; the player who died hears a power-down sweep sinking into a rumble. No notes or chimes. Off = as before.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'deathStyle', label: 'Death', dev: true,
    hint: 'What a body does when it dies (2026-12-09). Ragdoll + pop (default): it goes limp and is thrown along the killing shot, then bursts into the explosion and smoke once it lands. Ragdoll: it lies where it fell for 3 s, then sinks away. Explode (old): the explosion straight away, no body.',
    options: [{ value: 'pop', label: 'Ragdoll + pop' }, { value: 'ragdoll', label: 'Ragdoll' }, { value: 'explode', label: 'Explode (old)' }],
  },
  {
    key: 'killPop', label: 'Kill +1', dev: true,
    hint: 'A "+1" slams in over a player\'s head each time they get a kill (2026-12-10). Blitz (default): Blitz matches only. Blitz + Firing Range: practice kills too. Off: none.',
    options: [{ value: 'blitz', label: 'Blitz' }, { value: 'all', label: 'Blitz + Firing Range' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'killFeedLook', label: 'Kill banner', dev: true,
    hint: 'When YOU get a kill, the name of who you killed shows beside you (or at the top: Kill banner spot), in their colour, on the kill frame. Only you see it; a new kill replaces it at once. +1 (DEFAULT, yusef 2026-12-14 12:14 AM: "just do the +1 in the player\'s current color. No name, just +1"): a +1 in YOUR colour stamps in beside you (+2 for a two-kill shot). +1 NAME (yusef 2026-12-13 11:57 PM: "just the name and +1 / actually: +1 <NAME>"): the red +1 then the name, Stamp animation, small. Stamp +1 (yusef 2026-12-13 11:45 PM after the name-only set: "these are all terrible. Instead, do the stamp one, small text and a +1 in red text. Same line"): KILLED NAME +1 stamps in small, the +1 in red (+2 for a two-kill shot). Name-only set (rejected): Slash: a red blade slashes diagonally through the name and knocks it back. Strike: a red bar slams through it left to right. Cross: two blades cross it out in an X. Split: a blade cuts it and the two halves slide apart along the cut. Scope: a red sight snaps onto the middle of the name and the name turns red. Impact: a bullet hole with cracks punches into the name, it shakes. Drop: the name slams down from above onto a red line that bursts out under it. OLDER, with "KILLED": Stamp (on prod 2026-12-13), Reticle, Reticle + name, Slab, Tape, Bracket, Callout. Off: none.',
    options: [{ value: 'plus', label: '+1' }, { value: 'stampname', label: '+1 NAME' }, { value: 'stampplus', label: 'KILLED NAME +1' }, { value: 'slash', label: 'Slash' }, { value: 'strike', label: 'Strike' }, { value: 'cross', label: 'Cross' }, { value: 'split', label: 'Split' }, { value: 'scope', label: 'Scope' }, { value: 'impact', label: 'Impact' }, { value: 'drop', label: 'Drop' }, { value: 'stamp', label: 'Stamp (KILLED)' }, { value: 'mark', label: 'Reticle + name' }, { value: 'reticle', label: 'Reticle (KILLED)' }, { value: 'slab', label: 'Slab' }, { value: 'tape', label: 'Tape' }, { value: 'bracket', label: 'Bracket' }, { value: 'callout', label: 'Callout' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'killBannerSpot', label: 'Kill banner spot', dev: true,
    hint: 'Where the kill banner shows (2026-12-13). Beside you (default; yusef: "perhaps it should be to the right of the player and follow them"): just right of your sniper at chest height, following you, flipping to your left near the right edge of the screen. Top: under the score.',
    options: [{ value: 'side', label: 'Beside you' }, { value: 'top', label: 'Top' }],
  },
  {
    key: 'killerLook', label: 'Killer flair', dev: true,
    hint: 'What the player who got the kill does, for everyone to see (2026-12-13). Off (DEFAULT since yusef 2026-12-13: "you don\'t need the kill feedback we\'ve been adding"). Pillar: a column of light in their colour shoots up round them and thins away. Halo: a ring drops from over their head, clamps round their waist spinning, then flares out. Fountain: sparks in their colour spray up out of them. Ripple: three rings ripple out across the floor from their feet.',
    options: [{ value: 'off', label: 'Off' }, { value: 'pillar', label: 'Pillar' }, { value: 'halo', label: 'Halo' }, { value: 'fountain', label: 'Fountain' }, { value: 'ripple', label: 'Ripple' }],
  },
  {
    key: 'hitMarks', label: 'Kill hitmarker', dev: true,
    hint: 'Hit and kill confirms at the target, for the shooter (2026-12-13, after Titanfall 2 and Call of Duty). A hit that doesn\'t kill: a small white X. Off (DEFAULT since yusef 2026-12-13: "hitmarker should\'ve been removed from gameplay. it looks weird"). Execute: a red X slams down with two slash streaks crossing the target and a jolt, then fades. CoD: a bigger red X punches in, slashes kick out, a white echo flies off. Titanfall: brackets snap in round the target, a red X stamps inside, a ring pulses.',
    options: [{ value: 'off', label: 'Off' }, { value: 'execute', label: 'Execute' }, { value: 'cod', label: 'CoD' }, { value: 'titan', label: 'Titanfall' }],
  },
  {
    key: 'killPopStyle', label: 'Kill pop look', dev: true,
    hint: 'The over-the-head kill pop beside the killer, seen by everyone. Off (default since the hitmarkers, 2026-12-13). 2026-12-13 set: Skull (default): white skull, gold glow, drops in and bites, x2/x3 on a stack. Shatter: shards in your colour burst round a star, pips. Medal: blue hexagon flips in with a shine, count inside. Glitch: +N with cyan/magenta copies tearing off it. Chevrons: a gold chevron rockets into a stack per kill. Older: Lock: no number; the reticle ring draws itself, ticks slam in, it beats twice and spins away, a pip per kill in a row. Snap: no number; a scope ring collapses onto the head with ghost rings, the crosshair snaps square, a hard blink, pips. Reticle: a sniper reticle spins in beside the head and locks on, then +1 stamps next to it. Hitmarker: a big red X hitmarker cracks out with the +1. Ring: a badge whose ring lights one segment per kill in a row, the count in the middle. +1: the first version. All of them stack (+2, +3...) on a kill while still up.',
    options: [{ value: 'off', label: 'Off' }, { value: 'skull', label: 'Skull' }, { value: 'shatter', label: 'Shatter' }, { value: 'medal', label: 'Medal' }, { value: 'glitch', label: 'Glitch' }, { value: 'chevrons', label: 'Chevrons' }, { value: 'lock', label: 'Lock' }, { value: 'snap', label: 'Snap' }, { value: 'reticle', label: 'Reticle' }, { value: 'hitmarker', label: 'Hitmarker' }, { value: 'ring', label: 'Ring' }, { value: 'plus', label: '+1 (old)' }],
  },
  {
    key: 'killPunch', label: 'Kill punch', dev: true,
    hint: 'The moment a shot kills (2026-12-10), before the ragdoll lands: a hot flash and light, a shockwave ring on the floor, sparks in their colour sprayed along the shot, a camera jolt and a small zoom punch. Off = the ragdoll on its own. The Explode death already has its blast.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'ragdollForce', label: 'Ragdoll force', dev: true,
    hint: 'How hard the killing shot throws the body. Rail Gun beams and rocket blasts throw harder than a rifle shot at every level.',
    options: [{ value: 'soft', label: 'Soft' }, { value: 'normal', label: 'Normal' }, { value: 'big', label: 'Big' }],
  },
  {
    key: 'coneLength', label: 'Hip-fire cone', dev: true,
    hint: 'Cone style only. Full range runs the cone on to the wall, as the bullet does.',
    options: [{ value: 'full', label: 'Full range' }, { value: 'cursor', label: 'Stop at cursor' }],
  },
  {
    key: 'botLevel', label: 'Bot difficulty',
    hint: 'For a bot you add to an online match. The Firing Range has its own setting in its panel.',
    options: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }],
  },
  {
    key: 'showPing', label: 'Show ping', hint: '',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'screenShake', label: 'Screen shake', hint: '',
    options: [{ value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'reduceMotion', label: 'Reduce motion', hint: '',
    options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }],
  },
  {
    key: 'lockOn', label: 'Lock-on (touch, controller)',
    hint: 'Hip fire only. On touch you are always locked onto someone, and the SHOOT stick moves the lock to whoever it points at. On a controller, point the aim stick roughly at a player and your aim locks onto them, following them as you both move, even after you let go. Point well away to let go. The laser is always aimed by hand. Mouse never locks.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'touchLock', label: 'Touch hip lock', dev: true,
    hint: 'Phones and tablets, hip fire. Always: you are always locked onto someone (the nearest player to start); push the SHOOT stick toward someone else to move the lock onto them. On point: the controller way, it locks only when you point the stick at someone.',
    options: [{ value: 'always', label: 'Always' }, { value: 'point', label: 'On point' }],
  },
  {
    key: 'hipCursorSmooth', label: 'Mouse crosshair smoothing', dev: true,
    hint: 'Mouse hip fire. The spread brackets used to jump a frame at a time while you and the camera moved, and the crosshair hopped off the cursor when it came near your own body. Light (default): steady bracket size that eases over about 30 ms, the crosshair always stays on the cursor. Strong: the brackets ease over about 80 ms and the crosshair itself trails the cursor slightly in hip fire (at most 8 px) (back on the cursor the moment you Aim). Off: the old drawing. Only the drawing changes: shots go exactly where the mouse points.',
    options: [{ value: 'off', label: 'Off' }, { value: 'light', label: 'Light' }, { value: 'strong', label: 'Strong' }],
  },
  {
    key: 'touchLockTrail', label: 'Touch lock trail', dev: true,
    hint: 'Phones and tablets, hip fire with the always-on lock. The lock chases a moving target instead of sitting dead on them, so shots at someone running across you can land behind them, like a mouse player who doesn\'t lead. Standing targets are unchanged. Behind a walking target by about: Light 0.25 m, Normal 0.4 m (default), Strong 0.6 m; double that at a sprint. Off: dead centre every frame (the old way).',
    options: [{ value: 'off', label: 'Off' }, { value: 'light', label: 'Light' }, { value: 'normal', label: 'Normal' }, { value: 'strong', label: 'Strong' }],
  },
  {
    key: 'padEdgeSprint', label: 'Pad edge sprint', dev: true,
    hint: 'Controller: push the move stick all the way to its edge and you sprint; less than that walks. Clicking L3 still sprints too. Edge 90% (default) is how far the stick must go; Off = L3 only.',
    options: [{ value: '0.85', label: '85%' }, { value: '0.9', label: '90%' }, { value: '0.95', label: '95%' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'padLock', label: 'Pad hip lock', dev: true,
    hint: 'Controller hip fire. Always (default): you are always locked onto someone, like touch; push the right stick clearly toward someone else and hold it a moment to move the lock onto them. Wiggling the stick never lets go. On point: locks only when you point the stick at someone (Dec 6).',
    options: [{ value: 'always', label: 'Always' }, { value: 'point', label: 'On point' }],
  },
  {
    key: 'padLockRule', label: 'Pad lock rule', dev: true,
    hint: 'Controller hip fire. Flick (default): whoever is nearest the way you push the right stick, by angle from you, gets the lock; a small tilt toward someone else moves it once they are clearly nearer the stick than your current target. Old: grab within 30 degrees, switch only when 12 degrees nearer (the rule before 2026-12-06).',
    options: [{ value: 'flick', label: 'Flick' }, { value: 'old', label: 'Old' }],
  },
  {
    key: 'padAimStyle', label: 'Pad Aim style', dev: true,
    hint: 'Controller Aim (LT). Speed (default): the laser swings toward wherever you push the right stick, all the way round, slowly for a small push and up to Pad Aim speed for a full one; let go and it stays. Direct: the laser jumps to where the stick points (too twitchy, yusef Dec 12). Point: the oldest way.',
    options: [{ value: 'speed', label: 'Speed' }, { value: 'direct', label: 'Direct' }, { value: 'point', label: 'Point' }],
  },
  {
    key: 'padAimSmooth', label: 'Pad Aim smoothing', dev: true,
    hint: 'Controller Aim with Direct style: how long the laser takes to settle where the stick points. More smoothing steadies a shaky thumb but feels heavier. Off: instant.',
    options: [{ value: '0', label: 'Off' }, { value: '0.04', label: 'Light' }, { value: '0.08', label: 'Medium' }, { value: '0.15', label: 'Heavy' }],
  },
  {
    key: 'padAimSpeed', label: 'Pad Aim speed', dev: true,
    hint: 'Controller Aim with Speed style: degrees a second the laser turns at a full push, at 100% sensitivity (the Settings slider scales it). A walking target 12 m away needs about 22, sprinting about 45.',
    options: [{ value: '90', label: '90' }, { value: '120', label: '120' }, { value: '150', label: '150' }, { value: '180', label: '180' }, { value: '240', label: '240' }, { value: '300', label: '300' }],
  },
  {
    key: 'padAimCurve', label: 'Pad Aim curve', dev: true,
    hint: 'Controller Aim with Speed style: how the turn speed grows with the push. Straight: half push = half speed. Curve (default): half push = a quarter speed, fine near the middle and fast at the edge. Strong: half push = an eighth.',
    options: [{ value: '1', label: 'Straight' }, { value: '1.5', label: 'Soft' }, { value: '2', label: 'Curve' }, { value: '3', label: 'Strong' }],
  },
  {
    key: 'cameraView', label: 'Camera view', dev: true,
    hint: 'Same area: every screen sees the same amount of arena as a 16:9 monitor, so a wide phone gets a bit more width and a bit less height instead of seeing more. Wider sees more: the old way, fixed height, so a phone in landscape saw about 20% more to the sides than a desktop.',
    options: [{ value: 'equal', label: 'Same area' }, { value: 'wide', label: 'Wider sees more' }],
  },
  {
    key: 'cameraZoom', label: 'Camera zoom', dev: true,
    hint: 'How far out the camera sits when the players are close together (it still pulls out to fit everyone). Close: the old view. Normal: about 23% more arena each way. Far: about 46% more. The same on every screen.',
    options: [{ value: 'close', label: 'Close' }, { value: 'normal', label: 'Normal' }, { value: 'far', label: 'Far' }],
  },
  {
    key: 'cameraPowerups', label: 'Camera shows power-ups', dev: true,
    hint: 'On: while a power-up is on the floor the camera pulls out to keep it in frame, so you can see it across the map. Off: the camera frames only the players.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'touchAimFrom', label: 'Touch Aim starts', dev: true,
    hint: 'Phones and tablets: where the laser starts when you press AIM. On crosshair: where a SHOOT tap would go. In hip spread: a random spot where a hip shot could land.',
    options: [{ value: 'crosshair', label: 'On crosshair' }, { value: 'spread', label: 'In hip spread' }],
  },
  {
    key: 'touchAimSpeed', label: 'Touch Aim speed', dev: true,
    hint: 'Phones and tablets: how far the laser moves as you drag AIM (free aim, like a trackpad). Also scaled by Aim sensitivity. Faster (the default since 2026-12-01, was Medium): a thumb can swing the laser about 45 to 80 degrees in one press at long range, where Medium ran out of thumb room after about 20.',
    options: [{ value: 'slow', label: 'Slow' }, { value: 'medium', label: 'Medium' }, { value: 'fast', label: 'Fast' }, { value: 'faster', label: 'Faster' }, { value: 'fastest', label: 'Fastest' }],
  },
  {
    key: 'touchAimAccel', label: 'Touch Aim acceleration', dev: true,
    hint: 'Phones and tablets: a quick swipe on AIM moves the laser farther than a slow drag over the same distance (like a laptop trackpad), so you can swing onto someone fast and still make tiny corrections. Off: every px of thumb moves the laser the same. Light: a fast swipe moves it up to 2x. Strong: up to 3x.',
    options: [{ value: 'off', label: 'Off' }, { value: 'light', label: 'Light' }, { value: 'strong', label: 'Strong' }],
  },
  {
    key: 'touchMoveStick', label: 'Touch move stick', dev: true,
    hint: 'Phones and tablets: what the move stick does when your thumb goes past its edge. Follow: the ring slides along behind your thumb, so it never runs out of room and a direction change starts from close by. Planted (default since 2026-12-18): the ring stays where your thumb first landed; past the edge still counts as a full push, but turning around means sliding your thumb all the way back across.',
    options: [{ value: 'follow', label: 'Follow' }, { value: 'planted', label: 'Planted' }],
  },
  {
    key: 'laserAssist', label: 'Touch laser help',
    hint: 'Phones and tablets: the laser leans part way toward a player it nearly covers. Off by default (the laser is aimed by hand). Mouse and controller never get this.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'coneWalls', label: 'Cone behind cover', dev: true,
    hint: 'How the part of the cone that cover blocks is drawn.',
    options: [
      { value: 'stop', label: 'A: Grey' }, { value: 'hatch', label: 'B: Red hatch' }, { value: 'cut', label: 'C: Cut + edge' },
      { value: 'percent', label: 'D: % clear' }, { value: 'through', label: 'Ignore cover' },
    ],
  },
  {
    key: 'rollDirection', label: 'Roll direction', dev: true,
    hint: 'Game rule. Online, the match creator\'s choice applies to both players.',
    options: [{ value: 'move', label: 'Where I move' }, { value: 'cursor', label: 'Toward cursor' }],
  },
  {
    key: 'railTrail', label: 'Railgun trail', dev: true,
    hint: 'Game rule (the host\'s pick applies online). After a Railgun the beam\'s line stays lethal this long: anyone but the shooter who runs into it dies. Off: no trail.',
    options: [{ value: 'off', label: 'Off' }, { value: '0.25', label: '0.25 s' }, { value: '0.5', label: '0.5 s' }, { value: '0.8', label: '0.8 s' }],
  },
  {
    key: 'railWindup', label: 'Railgun wind-up', dev: true,
    hint: 'Game rule (the host\'s pick applies online). The Railgun goes off 0.25 s after you click, with a wind-up flash. Aim locked: the laser freezes for that moment, so the target can dodge. Aim tracks: you keep aiming through it. Off: instant, like before.',
    options: [{ value: 'lock', label: '0.25 s, aim locked' }, { value: 'track', label: '0.25 s, aim tracks' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'rollCooldown', label: 'Roll cooldown', dev: true,
    hint: 'Game rule. Time after a roll ends before you can roll again. A press up to 0.3 s early waits and goes off when it is ready.',
    options: [{ value: '1', label: '1 s' }, { value: '0.85', label: '0.85 s' }, { value: '0.7', label: '0.7 s (now)' }, { value: '0.5', label: '0.5 s' }],
  },
  {
    key: 'rollInvuln', label: 'Roll i-frames', dev: true,
    hint: 'Game rule (the host\'s pick applies online). The start of every roll (and hot Phase dash) dodges player attacks: bullets and Rail Gun beams pass through, grenades, lightning strikes, tripwires and Rail trails miss. Map hazards (trains, traffic, drops, the Experiment, zombies) still hit. Default 0.12 s (2026-12-05). Off = no i-frames, as before.',
    options: [{ value: '0.12', label: '0.12 s' }, { value: '0.08', label: '0.08 s' }, { value: '0.2', label: '0.2 s' }, { value: '0', label: 'Off (old)' }],
  },
  {
    key: 'rollLength', label: 'Roll distance', dev: true,
    hint: 'Game rule (the host\'s pick applies online). Same roll time, so a shorter roll is also slower. 4.5 m default since 2026-12-05 (roll spam no longer beats sprinting). 5.25 m = the old roll.',
    options: [{ value: '4.5', label: '4.5 m' }, { value: '5.25', label: '5.25 m (old)' }],
  },
  {
    key: 'powerups', label: 'Power-ups in matches', dev: true,
    hint: 'Game rule (the host\'s pick applies online). The Firing Range always has its power-up section.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'pickupRate', label: 'Power-up spawns', dev: true,
    hint: 'Game rule. Few: every 20 s, 1 at a time. Normal: every 14 s, up to 2. Lots: every 9 s, up to 3. The first one comes 9 s in. Manor zombies drop one 25% of the time (Few 18%, Lots 35%). Old: the rate before 2026-12-02 (every 10 s, first at 6 s, zombies 35%).',
    options: [{ value: 'few', label: 'Few' }, { value: 'normal', label: 'Normal' }, { value: 'lots', label: 'Lots' }, { value: 'old', label: 'Old' }],
  },
  {
    key: 'powerPads', label: 'Power-up pads', dev: true,
    hint: 'Game rule (2026-12-05). On: power-ups only spawn on each map\'s two fixed pads, after a 3 s countdown ring on the pad, and wait there until taken (Venice: the two ends of the ferry; Haunted Manor: zombie drops as before). Off: random spots that pop after 25 s, as before.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off (old)' }],
  },
  {
    key: 'padTimer', label: 'Power-up pad timers', dev: true,
    hint: 'Game rule (yusef 2026-12-13). Each pad: every pad runs its own 20 s meter, starting the moment its power-up is taken, so a pad is always holding one or counting down. Shared (old): one timer for both pads, one power-up out at a time, the meter jumps to the other pad.',
    options: [{ value: 'own', label: 'Each pad' }, { value: 'shared', label: 'Shared (old)' }],
  },
  {
    key: 'padMax', label: 'Power-ups on the pads', dev: true,
    hint: 'Game rule, only with Power-up pad timers Shared. 1: one power-up out at a time, and the pads take turns (so one player can\'t take both). 2: both pads can hold one at once (the first version).',
    options: [{ value: '1', label: 'One at a time' }, { value: '2', label: 'Both pads' }],
  },
  {
    key: 'phaseDistance', label: 'Phase distance', dev: true,
    hint: 'Game rule. How far a Phase blink goes (a roll goes 5.25 m). Short 6 m, Normal 7 m, Long 8.5 m.',
    options: [{ value: 'short', label: 'Short' }, { value: 'normal', label: 'Normal' }, { value: 'long', label: 'Long' }],
  },
  {
    key: 'phaseSlideLen', label: 'Phase slide length', dev: true,
    hint: 'Game rule (the host\'s pick applies online). How much of the blink is the slide at the end; the total distance stays the same. Slight: 0.5 m over 0.12 s. Short: 1.1 m over 0.16 s (the first one). Medium: 1.2 m over 0.21 s. Long: 2.2 m over 0.34 s.',
    options: [{ value: 'slight', label: 'Slight' }, { value: 'short', label: 'Short' }, { value: 'medium', label: 'Medium' }, { value: 'long', label: 'Long' }],
  },
  {
    key: 'tripwireLife', label: 'Tripwire lasts', dev: true,
    hint: 'Game rule. How long a tripwire stays up if nobody walks into it. Whole round: until it catches someone or the round ends (Blitz: the match).',
    options: [{ value: '6', label: '6 s' }, { value: '12', label: '12 s' }, { value: 'round', label: 'Whole round' }],
  },
  {
    key: 'tripwireSnap', label: 'Tripwire after a catch', dev: true,
    hint: 'Game rule. Snaps: the wire breaks once it catches someone. Stays: it stays up and can catch others (each player once).',
    options: [{ value: 'snap', label: 'Snaps' }, { value: 'stay', label: 'Stays' }],
  },
  {
    key: 'ricochetRule', label: 'Ricochet bounce', dev: true,
    hint: 'Game rule (the host\'s pick applies online). Which way a Ricochet shot leaves a wall. Screen mirror (default): angle in = angle out as you see it on screen. Mirror: angle in = angle out on the floor, the first one (the tilted camera makes it look lopsided: a 45° hit looks like 60° in, 30° out). Right angle: always a 90° turn, away from the wall. Straight off: always straight out from the wall, whatever the angle in. Snap 45°: the mirror rounded to the nearest of 8 directions. Bend to enemy: the mirror, bent up to 15° onto an enemy in clear sight.',
    options: [{ value: 'mirror', label: 'Mirror' }, { value: 'screen', label: 'Screen mirror' }, { value: 'right', label: 'Right angle' }, { value: 'straight', label: 'Straight off' }, { value: 'snap45', label: 'Snap 45°' }, { value: 'bend', label: 'Bend to enemy' }],
  },
  {
    key: 'hotStreak', label: 'Hot streak', dev: true,
    hint: 'Game rule (the host\'s pick applies online). Kills in a row without dying make you hot (3, 6 and 9 by default). Tier 1: lightning and +20% run speed. Tier 2: your rolls become Phase dashes (a roll\'s distance and cooldown). Tier 3: every few seconds lightning strikes toward your closest enemy, within 9 m of you. Roll and reload also get a little quicker each tier (8% and 10%). Dying ends it, and every Blitz game starts cold. Mild is half the boosts, Strong 1.5x.',
    options: [{ value: 'off', label: 'Off' }, { value: 'mild', label: 'Mild' }, { value: 'normal', label: 'Normal' }, { value: 'strong', label: 'Strong' }],
  },
  {
    key: 'hotStreakAt', label: 'Hot streak kills', dev: true,
    hint: 'Game rule. Kills in a row for each tier: lightning + speed, Phase dash, lightning blasts. 1 / 2 / 3 is for testing.',
    options: [{ value: '1-2-3', label: '1 / 2 / 3' }, { value: '2-3-4', label: '2 / 3 / 4' }, { value: '3-4-5', label: '3 / 4 / 5' }, { value: '3-5-7', label: '3 / 5 / 7' }, { value: '3-6-9', label: '3 / 6 / 9' }],
  },
  {
    key: 'hotStorm', label: 'Lightning blasts', dev: true,
    hint: 'Game rule. On: at tier 3 lightning strikes one every 2.2 to 4 s (about 2.8 s), a quarter of the time two at once, at the spot within 9 m of you nearest your closest enemy (up to 1.2 m off it; with no enemy up, a random spot). Each strike is marked on the floor about 0.5 to 0.95 s before it hits, and kills anyone inside it (not you or your team); the kill is yours. The sky darkens and the rain comes in either way.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'goShield', label: 'Shield at GO', dev: true,
    hint: 'Game rule (Blitz; the host\'s pick applies online). When a game\'s 3-2-1 ends, everyone gets the respawn protection (blinking white, bullets and hazards can\'t hurt you) for this long, or until they shoot. Off is the default (yusef 2026-12-05). Bot test (2026-12-05 evening, Move during 3-2-1 with Aim held to GO), games with a kill in the first second after GO: off 34% of 1v1 / 64% of 4p; 0.75 s 0% / 0%. A frozen 3-2-1 with no shield: 1% / 11%.',
    options: [{ value: 'off', label: 'Off' }, { value: '0.75', label: '0.75 s' }, { value: '2', label: '2 s' }, { value: '3', label: '3 s' }],
  },
  {
    key: 'countdownPlay', label: 'Move during 3-2-1', dev: true,
    hint: 'Game rule (Blitz; the host\'s pick applies online). Off is the default (yusef 2026-12-13): everyone is frozen until SNIPE!, no moving, Aim, turning, cursor or lock-on. On (the default 2026-12-05 to 12-13): during a game\'s 3-2-1 you can walk, sprint and roll. Aim and shooting wait for GO, so the 0.2 s Aim settle starts at GO (design review 2026-12-05). It stays frozen while a phone player is still turning sideways. Pairs with Shield at GO: without it, players walk into sight of each other and deaths in the first second after GO went from 1 game in 4 to almost 1 a game (bot test).',
    options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }],
  },
  {
    key: 'respawnShield', label: 'Respawn shield', dev: true,
    hint: 'Game rule (Blitz; the host\'s pick applies online). How long you are protected after a respawn. It always ends early the moment you shoot. 2 s is the default.',
    options: [{ value: '2', label: '2 s' }, { value: '2.5', label: '2.5 s' }, { value: '3', label: '3 s' }],
  },
  {
    key: 'respawnShieldMin', label: 'Shot keeps respawn shield', dev: true,
    hint: 'Game rule (Blitz; the host\'s pick applies online). 1 s (default, design review 2026-12-05): a shot in the first second after you respawn doesn\'t drop the shield at once; it drops when that second is over. Off: any shot drops it, as before.',
    options: [{ value: '1', label: '1 s' }, { value: '0', label: 'Off (old)' }],
  },
  {
    key: 'respawnMiddle', label: '1v1 respawns', dev: true,
    hint: 'Game rule (Blitz 1v1; the host\'s pick applies online). Middle (default, design review 2026-12-05): among the safe respawn points (out of the enemy\'s sight, 8 m or more away), ones in the middle third of the map win, so duels find each other sooner. Anywhere: the farthest safe point, as before.',
    options: [{ value: 'on', label: 'Middle' }, { value: 'off', label: 'Anywhere (old)' }],
  },
  {
    key: 'hotLook', label: 'Hot streak look', dev: true,
    hint: 'Look only. Surge (default): lightning. Electric veins crawl over the body, your colour parts pulse, bolts crackle over you, leap off into the air and strike the floor with sparks (3, 5, then 9 at once by tier), and a buff ring turns at your feet. A new tier sets every bolt off at once with a shockwave. Gold energy / Player colour: a super-saiyan aura around the body. Fire: the first look. Off: nothing (the speed boost still applies).',
    options: [{ value: 'surge', label: 'Surge' }, { value: 'energy', label: 'Gold energy' }, { value: 'color', label: 'Player colour' }, { value: 'fire', label: 'Fire' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'streakTagAnim', label: 'Streak tag level-up', dev: true,
    hint: 'Look only. How the tag over a hot player\'s head (Amped Up! / In the Static! / Storm Surging!) shows a level up. Reel (default): the words roll upward like a slot reel to the new tier, an arrow shoots up beside them. Rising arrows: chevrons keep floating up out of the tag, more per tier. Rocket: the tag launches up off the head, stretches, flashes and settles, three chevrons fire upward. Rank chevrons: 1/2/3 stacked chevrons beside the words like a rank badge, the new one slides in. Off: no animation.',
    options: [{ value: 'reel', label: 'Reel' }, { value: 'arrows', label: 'Rising arrows' }, { value: 'rocket', label: 'Rocket' }, { value: 'rank', label: 'Rank chevrons' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'hotLevelUp', label: 'Hot level-up punch', dev: true,
    hint: 'Look only (yusef 2026-12-15 "make hot animations more aggressive"). Aggressive (default): the tag slams down huge and shakes, its glitch tears twice as wide, three bigger arrows rocket up, the crackle round it bursts longer and wider, and in the world a bigger shockwave, a burst of 22 bolts, more sparks and a harder camera punch. Normal: the look before.',
    options: [{ value: 'aggressive', label: 'Aggressive' }, { value: 'normal', label: 'Normal (old)' }],
  },
  {
    key: 'powerupLook', label: 'Power-up look', dev: true,
    hint: 'Look only. Badges: a bold sticker per power-up (its own shape and picture) that bobs, wobbles and sparkles. Bubbles: the first look, a small icon in a glass bubble.',
    options: [{ value: 'badge', label: 'Badges' }, { value: 'bubble', label: 'Old bubbles' }],
  },
  {
    key: 'badgeShape', label: 'Power-up badge shape', dev: true,
    hint: 'Look only, takes effect after a reload. Circles (default, yusef 2026-12-05): every power-up badge is a circle like its pad, told apart by color and picture. Shapes: the old look, each power-up its own outline (Rail Gun hexagon, Grenades square, Ricochet diamond, Tripwire triangle, Shield pentagon).',
    options: [{ value: 'circle', label: 'Circles' }, { value: 'shapes', label: 'Old shapes' }],
  },
  {
    key: 'blastPick', label: 'Launcher blast look', dev: true,
    hint: 'Look only. The fire dome a Launcher rocket leaves (exactly its kill radius). Rough flame dome (default, yusef 2026-12-12): the dome itself burns, flame tongues rising off it so its shape is ragged, painted fire streaks flowing up, see-through, base exactly on the kill radius with the floor circle. Flame dome (yusef 2026-12-11): the ring of fire\'s cartoon flames licking up a see-through dome from a solid floor circle at the kill radius, then ash and a scorch circle. Variants (2026-12-12), all see-through with a solid edge at the kill radius: Inferno, tall flames climbing over the whole dome; Swirl, flames twisting up and round; Inked, fat flames with a dark comic outline; Embers, a low band of flames, a glow fading up the dome and embers rising inside. Ring of fire: a bright circle on the floor at the kill radius with a wall of cartoon flames on it, then ash, embers and a scorch circle for about 2 s. Cartoon: see-through dome with a solid edge; flat hard-edged bands of fire colour rushing out to a bright rim, cooling a band at a time. Pixel: chunky pixels, five flat colours with an ordered dither, flames at 12 frames a second. Smooth: the earlier rolling fire.',
    options: [{ value: 'rough', label: 'Rough flame dome' }, { value: 'flamedome', label: 'Flame dome' }, { value: 'inferno', label: 'Flame dome: Inferno' }, { value: 'swirl', label: 'Flame dome: Swirl' }, { value: 'inked', label: 'Flame dome: Inked' }, { value: 'embers', label: 'Flame dome: Embers' }, { value: 'toon', label: 'Cartoon' }, { value: 'ring', label: 'Ring of fire' }, { value: 'pixel', label: 'Pixel' }, { value: 'smooth', label: 'Smooth' }],
  },
  {
    key: 'padGlow', label: 'Power-up pad glow', dev: true,
    hint: 'Look only. While a pad counts down, a soft white glow on the floor and a faint light column up to the floating meter, with bands drifting up. Off, Soft (default) or Strong.',
    options: [{ value: 'off', label: 'Off' }, { value: 'soft', label: 'Soft' }, { value: 'strong', label: 'Strong' }],
  },
  {
    key: 'padStyle', label: 'Power-up pad look', dev: true,
    hint: 'Look only (design jam, 2026-12-05). How the power-up pads and their countdown look. Floating clock (default, picked by yusef): a plain grey circle on the floor and a grey disc in the air that fills white like a clock over the whole wait for its next power-up, which appears when it is full. Floating hexagon: the same as a hexagon. Grey circle fill: the floor circle fills instead. Ring: the first look. A: a hex plate whose six edges light up in turn. B: a diamond with three pips that go out 3, 2, 1. C: a square plate with four chevrons closing in. D: a plate that fills up like a charge bar. E: a hex plate with 3, 2, 1 painted big on it.',
    options: PAD_LOOKS,
  },
  {
    key: 'powerupNames', label: 'Power-up names on the floor', dev: true,
    hint: 'Look only. A name tag under each power-up waiting to be picked up.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'sprintFacing', label: 'Sprint facing', dev: true,
    hint: 'Where your body points while sprinting (look only).',
    options: [{ value: 'snap', label: 'Snap' }, { value: 'turn', label: 'Turn' }, { value: 'aim', label: 'Cursor' }],
  },
  {
    key: 'sprintCarry', label: 'Sprint rifle carry', dev: true,
    hint: 'How the rifle is held while sprinting (look only).',
    options: [
      { value: 'port', label: 'Across chest' }, { value: 'portBack', label: 'Across chest, slid back' }, { value: 'portTight', label: 'Across chest, upright' }, { value: 'high', label: 'High ready' },
      { value: 'sling', label: 'Muzzle down' }, { value: 'compact', label: 'Compact tuck' }, { value: 'low', label: 'Low ready' }, { value: 'onehand', label: 'One hand' },
    ],
  },
  {
    key: 'sprintGait', label: 'Sprint body', dev: true,
    hint: 'How the body runs while sprinting (look only).',
    options: [{ value: 'current', label: 'Current' }, { value: 'tactical', label: 'Tactical' }, { value: 'charge', label: 'Charge' }, { value: 'graceful', label: 'Graceful' }, { value: 'stride', label: 'Long stride' }, { value: 'sprint', label: 'Full sprint' }],
  },
  {
    key: 'sprintSway', label: 'Sprint rifle sway', dev: true,
    hint: 'The rifle swings side to side with each stride while sprinting (look only).',
    options: [{ value: 'off', label: 'Off' }, { value: 'light', label: 'Light' }, { value: 'medium', label: 'Medium' }, { value: 'heavy', label: 'Heavy' }],
  },
  {
    key: 'rifleLength', label: 'Rifle length', dev: true,
    hint: 'Look only. Short halves the barrel so the rifle sticks out less.',
    options: [{ value: 'long', label: 'Long' }, { value: 'short', label: 'Short' }],
  },
  {
    key: 'sprintWind', label: 'Sprint wind', dev: true,
    hint: 'Look only. Streaks of air rushing past you while you sprint.',
    options: [{ value: 'off', label: 'Off' }, { value: 'subtle', label: 'Subtle' }, { value: 'strong', label: 'Strong' }],
  },
];

// Production: the dev (F2 feel testing) picks always use the shipped defaults, whatever the dev build saved.
if (!DEV_TOOLS) for (const k of devKeys()) (settings as unknown as Record<string, unknown>)[k] = defaults[k];

type Tab = 'audio' | 'controls' | 'video' | 'gameplay' | 'access' | 'dev';
const TABS: { id: Tab; label: string }[] = [
  { id: 'audio', label: 'Audio' }, { id: 'controls', label: 'Controls' }, { id: 'video', label: 'Video' },
  { id: 'gameplay', label: 'Gameplay' }, { id: 'access', label: 'Accessibility' },
];

/** Player settings by tab (the rest of `choices` are dev rows), with one short line each. Rows with `touch` show on touch screens only. */
const PLAYER_ROWS: { tab: Tab; key: keyof Settings; label: string; hint: string; touch?: boolean }[] = [
  { tab: 'controls', key: 'lockOn', label: 'Lock-on', hint: 'Controller and touch: your aim sticks to the player you point at.' },
  { tab: 'controls', key: 'laserAssist', label: 'Aim laser help', hint: 'The laser leans toward a player it nearly covers.', touch: true },
  { tab: 'video', key: 'showPing', label: 'Show ping', hint: 'Your connection speed in the corner during online matches.' },
  { tab: 'gameplay', key: 'botLevel', label: 'Bot difficulty', hint: 'For bots you add to an online match.' },
  { tab: 'access', key: 'screenShake', label: 'Screen shake', hint: 'How much the camera shakes on shots, hits and explosions.' },
  { tab: 'access', key: 'reduceMotion', label: 'Reduce motion', hint: 'No screen shake and no logo intro.' },
];

/** Full screen works on desktops and Android browsers; never offered in the phone apps (already full screen). */
const canFullscreen = () => typeof document !== 'undefined' && !isNativeApp() && !!document.fullscreenEnabled && !!document.documentElement.requestFullscreen;

/**
 * Settings: a dialog over a dark backdrop, with tabs (Audio, Controls, Video, Gameplay, Accessibility, and Dev in the
 * dev build), a close button at the top and Done pinned at the bottom (UX review 2026-12-02).
 */
export class SettingsUi {
  private button: HTMLButtonElement;
  /** The backdrop; the dialog is inside it. */
  private panel: HTMLDivElement;
  private tab: Tab = 'audio';
  private returnFocus: HTMLElement | null = null;

  constructor(parent: HTMLElement) {
    this.button = document.createElement('button');
    this.button.className = 'settings-btn';
    this.button.textContent = 'Settings';
    this.button.addEventListener('click', () => this.toggle(true));
    this.panel = document.createElement('div');
    this.panel.className = 'settings-scrim';
    this.panel.hidden = true;
    // A click on the backdrop (not the dialog) closes it.
    this.panel.addEventListener('click', (e) => { if (e.target === this.panel) this.toggle(false); });
    parent.append(this.button, this.panel);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.open) { e.preventDefault(); this.toggle(false); }
      // F2 opens the panel any time, even mid-match (it frees the mouse), on the Dev tab.
      if (e.code === 'F2' && DEV_TOOLS) {
        e.preventDefault();
        if (this.panel.hidden) { document.exitPointerLock?.(); this.tab = 'dev'; }
        this.toggle(this.panel.hidden);
      }
      // Tab key: focus stays inside the dialog.
      if (e.key === 'Tab' && this.open) {
        const f = [...this.panel.querySelectorAll<HTMLElement>('button, input')].filter((x) => !x.hidden && x.offsetParent !== null);
        if (!f.length) return;
        const i = f.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
      }
    });
    document.addEventListener('fullscreenchange', () => { if (this.open && this.tab === 'video') this.render(); });
    this.render();
  }

  get open() { return !this.panel.hidden; }

  show() { this.toggle(true); }

  /** The corner button shows on the front screen; during a match Settings is in the Esc menu. */
  setAvailable(on: boolean) {
    this.button.style.display = on && this.panel.hidden ? 'block' : 'none';
  }

  private toggle(open: boolean) {
    if (open === this.open) return;
    this.panel.hidden = !open;
    document.body.classList.toggle('settings-open', open);
    if (open) {
      this.returnFocus = document.activeElement as HTMLElement | null;
      this.render();
      this.panel.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
    } else if (this.returnFocus?.isConnected) this.returnFocus.focus({ preventScroll: true });
  }

  private setTab(t: Tab) {
    this.tab = t;
    this.render();
    this.panel.querySelector<HTMLElement>(`[role="tab"][data-tab="${t}"]`)?.focus({ preventScroll: true });
  }

  private render() {
    const touch = isTouchDevice();
    const seg = (key: keyof Settings, options: { value: string; label: string }[], label: string) =>
      `<div class="seg" role="radiogroup" aria-label="${label}">${options.map((o) => `<button data-key="${key}" data-value="${o.value}" role="radio" aria-checked="${settings[key] === o.value}" class="${settings[key] === o.value ? 'on' : ''}">${o.label}</button>`).join('')}</div>`;
    const row = (label: string, hint: string, control: string, cls = '') =>
      `<div class="row${cls}"><div class="label">${label}<small>${hint}</small></div>${control}</div>`;
    const optionsOf = (key: keyof Settings) => {
      const c = choices.find((x) => x.key === key);
      return (c?.options ?? []).map((o) => ({ value: String(o.value), label: o.label }));
    };
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const vol = (key: 'music' | 'sfx', label: string, hint: string) => {
      const muted = audioPrefs[`${key}Muted`];
      return row(label, hint, `<div class="slider${muted ? ' muted' : ''}" data-vol-row="${key}"><input type="range" data-vol="${key}" min="0" max="100" step="5" value="${Math.round(audioPrefs[key] * 100)}" aria-label="${label} volume"><output>${pct(audioPrefs[key])}</output>
          <button data-mute="${key}" class="${muted ? 'on' : ''}" aria-pressed="${muted}">${muted ? 'Muted' : 'Mute'}</button></div>`, ' wide');
    };
    const sens = row('Aim sensitivity', 'How far your aim turns for a move of the mouse, stick or thumb.',
      `<div class="slider sens"><input type="range" data-sens min="${SENS_MIN * 100}" max="${SENS_MAX * 100}" step="5" value="${Math.round(settings.aimSensitivity * 100)}" aria-label="Aim sensitivity"><output data-sens-out>${pct(settings.aimSensitivity)}</output>
          <button data-sens-reset${settings.aimSensitivity === defaults.aimSensitivity ? ' hidden' : ''}>Reset</button></div>`, ' wide');
    const rowsOf = (t: Tab) => PLAYER_ROWS.filter((r) => r.tab === t && (!r.touch || touch)).map((r) => row(r.label, r.hint, seg(r.key, optionsOf(r.key), r.label))).join('');
    let body = '';
    if (this.tab === 'audio') body = vol('music', 'Music', 'Menu and match music.') + vol('sfx', 'Sound effects', 'Shots, hits, power-ups and the countdown.') + `<p class="credit">${MUSIC_CREDIT}.</p>`;
    else if (this.tab === 'controls') body = sens + rowsOf('controls');
    else if (this.tab === 'video') {
      const fs = canFullscreen()
        ? row('Full screen', 'Hide the browser bars.', `<div class="seg" role="radiogroup" aria-label="Full screen"><button data-fullscreen="on" role="radio" aria-checked="${!!document.fullscreenElement}" class="${document.fullscreenElement ? 'on' : ''}">On</button><button data-fullscreen="off" role="radio" aria-checked="${!document.fullscreenElement}" class="${document.fullscreenElement ? '' : 'on'}">Off</button></div>`)
        : '';
      body = fs + rowsOf('video');
    } else if (this.tab === 'dev') {
      const devRow = (c: Choice<keyof Settings>) => row(c.label, c.hint, seg(c.key, c.options.map((o) => ({ value: String(o.value), label: o.label })), c.label), ' dev');
      body = `<p class="dev-note">Feel testing. Changes apply instantly. F2 opens this mid-match; \` opens the tuning panel.</p>${choices.filter((c) => c.dev).map(devRow).join('')}`;
    } else if (this.tab === 'gameplay') {
      const stats = row('Anonymous stats', 'Counts plays and connection problems so we can fix them. No names or IPs.',
        `<div class="seg" role="radiogroup" aria-label="Anonymous stats">${[['on', 'On'], ['off', 'Off']].map(([v, l]) => { const on = (statsAllowed() ? 'on' : 'off') === v; return `<button data-stats="${v}" role="radio" aria-checked="${on}" class="${on ? 'on' : ''}">${l}</button>`; }).join('')}</div>`);
      body = rowsOf('gameplay') + stats;
    } else body = rowsOf(this.tab);
    const tabs = [...TABS, ...(DEV_TOOLS ? [{ id: 'dev' as Tab, label: 'Dev' }] : [])];
    this.panel.innerHTML = `<div class="settings-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div class="settings-head"><h2 id="settings-title">Settings</h2><button class="settings-x" data-pad-back aria-label="Close settings">✕</button></div>
      <div class="settings-tabs" role="tablist" aria-label="Settings sections">${tabs.map((t) => `<button role="tab" data-tab="${t.id}" aria-selected="${t.id === this.tab}" tabindex="${t.id === this.tab ? 0 : -1}">${t.label}</button>`).join('')}</div>
      <div class="settings-body" role="tabpanel">${body}</div>
      <div class="settings-foot"><p class="legal"><a href="${isNativeApp() ? SITE_URL : './'}privacy/" target="_blank" rel="noopener">Privacy policy</a><a href="mailto:${CONTACT_EMAIL}">Contact us</a></p><button class="done primary">Done</button></div></div>`;
    this.wire();
  }

  private wire() {
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const p = this.panel;
    p.querySelectorAll<HTMLButtonElement>('[role="tab"]').forEach((b) => {
      b.addEventListener('click', () => this.setTab(b.dataset.tab as Tab));
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        this.cycleTab(e.key === 'ArrowRight' ? 1 : -1);
      });
    });
    p.querySelectorAll<HTMLButtonElement>('button[data-key]').forEach((b) => b.addEventListener('click', () => {
      (settings as unknown as Record<string, string>)[b.dataset.key!] = b.dataset.value!;
      save();
      track('settings_changed', { key: b.dataset.key, value: b.dataset.value });
      this.rerenderKeepingFocus(`button[data-key="${b.dataset.key}"][data-value="${b.dataset.value}"]`);
    }));
    p.querySelectorAll<HTMLButtonElement>('button[data-fullscreen]').forEach((b) => b.addEventListener('click', () => {
      const on = b.dataset.fullscreen === 'on';
      if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => { /* refused */ });
      if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => { /* already out */ });
    }));
    p.querySelectorAll<HTMLInputElement>('input[data-vol]').forEach((input) => input.addEventListener('input', () => {
      const key = input.dataset.vol as 'music' | 'sfx';
      // Moving the slider turns the sound back on.
      setAudioPrefs({ [key]: Number(input.value) / 100, [`${key}Muted`]: false });
      const r = p.querySelector<HTMLElement>(`[data-vol-row="${key}"]`)!;
      r.classList.remove('muted');
      r.querySelector('output')!.textContent = pct(audioPrefs[key]);
      const b = r.querySelector<HTMLButtonElement>('button[data-mute]')!;
      b.classList.remove('on'); b.textContent = 'Mute'; b.setAttribute('aria-pressed', 'false');
    }));
    p.querySelectorAll<HTMLButtonElement>('button[data-mute]').forEach((b) => b.addEventListener('click', () => {
      const key = b.dataset.mute as 'music' | 'sfx';
      setAudioPrefs({ [`${key}Muted`]: !audioPrefs[`${key}Muted`] });
      track('settings_changed', { key: `${key}Muted`, value: String(audioPrefs[`${key}Muted`]) });
      this.rerenderKeepingFocus(`button[data-mute="${key}"]`);
    }));
    p.querySelectorAll<HTMLButtonElement>('button[data-stats]').forEach((b) => b.addEventListener('click', () => {
      const on = b.dataset.stats === 'on';
      if (!on) analytics.disable(); // stops now; turning it back on counts from the next visit
      setStatsAllowed(on);
      this.rerenderKeepingFocus(`button[data-stats="${b.dataset.stats}"]`);
    }));
    const slider = p.querySelector<HTMLInputElement>('input[data-sens]');
    if (slider) {
      const setSens = (v: number, redraw: boolean) => {
        settings.aimSensitivity = aimSens.value = clampSens(v);
        save();
        if (redraw) this.rerenderKeepingFocus('input[data-sens]');
        else {
          p.querySelector('[data-sens-out]')!.textContent = pct(settings.aimSensitivity);
          p.querySelector<HTMLButtonElement>('[data-sens-reset]')!.hidden = settings.aimSensitivity === defaults.aimSensitivity;
        }
      };
      slider.addEventListener('input', () => setSens(Number(slider.value) / 100, false));
      p.querySelector('[data-sens-reset]')!.addEventListener('click', () => setSens(defaults.aimSensitivity, true));
    }
    p.querySelector('.settings-x')!.addEventListener('click', () => this.toggle(false));
    p.querySelector('.done')!.addEventListener('click', () => this.toggle(false));
  }

  /** Next or previous tab (arrow keys on the tabs, LB / RB on a controller). */
  cycleTab(by: number) {
    const ids = [...TABS.map((t) => t.id), ...(DEV_TOOLS ? ['dev' as Tab] : [])];
    this.setTab(ids[(ids.indexOf(this.tab) + by + ids.length) % ids.length]);
  }

  /** Redraw after a change without losing the keyboard / controller focus or the scroll. */
  private rerenderKeepingFocus(selector: string) {
    const body = this.panel.querySelector('.settings-body');
    const top = body?.scrollTop ?? 0;
    const hadFocus = this.panel.contains(document.activeElement);
    this.render();
    const nb = this.panel.querySelector('.settings-body');
    if (nb) nb.scrollTop = top;
    if (hadFocus) this.panel.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  }
}

/** How strong camera shake is (Settings > Accessibility): 1 full, 0.4 reduced, 0 off. */
export const shakeScale = () => (settings.reduceMotion === 'on' || settings.screenShake === 'off' ? 0 : settings.screenShake === 'reduced' ? 0.4 : 1);
