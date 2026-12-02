import { analytics, setStatsAllowed, statsAllowed, track } from './analytics';
import { isTouchDevice } from './input/touch';
import { aimSens, SENS_MAX, SENS_MIN } from './input/sensitivity';
import { DEV_TOOLS } from './devTools';
import { audioPrefs, setAudioPrefs } from './audioPrefs';
import { MUSIC_CREDIT } from './render/volumeWidget';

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
  bodyStyle: 'tactical' | 'vigil' | 'hawk' | 'raptor' | 'wraith' | 'marshal' | 'lancer' | 'ronin' | 'shade' | 'specter' | 'warden' | 'titan' | 'vanguard' | 'ranger' | 'cyborg' | 'heavy' | 'mech' | 'exo' | 'cyber' | 'robot';
  rifleStyle: 'cyber' | 'classic' | 'heavy';
  /** Look only. Tactical: a low, bent-knee walk with a steady rifle and the hips doing the work. Old: the first, bouncier walk. */
  walkStyle: 'tactical' | 'old';
  /** Look only. Eye: the rifle rides lower at the hip and comes up to the eye, head down on the scope, while aiming. Old: one shouldered pose. */
  aimPose: 'eye' | 'old';
  idleStance: 'ready' | 'old';
  /** Look only. Recover: a slight settle out of a Phase blink. Slide: a long, low slide to a stop (sparks, skid marks, a held beat). Old: the quick skid. Renamed from phaseLanding so the old saved pick doesn't stick. */
  phaseLand: 'skate' | 'recover' | 'slide' | 'old';
  /**
   * Roll toward the move direction or the cursor. This one is a game rule: it is
   * copied into the sim config (online, the host's choice is used for both players).
   */
  rollDirection: 'move' | 'cursor';
  /** Game rule: seconds after a roll before the next one (online, the host's pick). */
  rollCooldown: '1' | '0.7' | '0.5';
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
  /** Touch controls only: while aiming, the laser is pulled a little toward a player it nearly covers. */
  laserAssist: 'on' | 'off';
  touchAimFrom: 'crosshair' | 'spread';
  touchAimSpeed: 'slow' | 'medium' | 'fast' | 'faster' | 'fastest';
  /** Dev: touch Aim acceleration. A fast thumb swipe moves the laser farther per px than a slow one (like a trackpad). */
  touchAimAccel: 'off' | 'light' | 'strong';
  /** Unused since the default Rail Shot was removed (2026-11-30); kept so old saved settings still load. */
  empoweredStyle: 'thin' | 'thick' | 'thickFast' | 'pierce';
  /** Power-ups (game rules: practice uses them, and online the host's picks apply to everyone). */
  powerups: 'on' | 'off';
  pickupRate: 'few' | 'normal' | 'lots' | 'old';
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
  hotTiers: '3-4-5' | '2-3-4' | '1-2-3';
  /** Game rule: tier 3 (Zeus) calls the lightning storm that kills enemies. */
  hotStorm: 'on' | 'off';
  /** Look only: the aura on a hot player. Gold energy (default), the player's colour, the first fire look, or none. */
  hotLook: 'surge' | 'energy' | 'color' | 'fire' | 'off';
  tripwireSnap: 'snap' | 'stay';
  /** Dev (look only): how power-ups on the floor look. Badges = bold sticker icons with a bounce and sparkles; bubbles = the first look. */
  powerupLook: 'badge' | 'bubble';
  /** Dev (look only): name tags under the power-ups on the floor. */
  powerupNames: 'on' | 'off';
  /**
   * How far the aim turns for a turn of the aim stick (touch, controller) or a mouse move, 0.5..1.5.
   * Everything starts at 1 (phones and tablets started at 0.85 until 2026-12-01).
   */
  aimSensitivity: number;
  /** 2: the phone default moved from 85% to 100% (a saved 85%, the old default, is moved up once). */
  sensV?: number;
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
const defaults: Settings = { aimStyle: 'crosshair', spreadBloom: 'off', coneLength: 'full', coneWalls: 'cut', sprintFacing: 'turn', sprintCarry: 'port', sprintGait: 'sprint', sprintSway: 'light', rifleLength: 'short', sprintWind: 'subtle', bodyStyle: 'raptor', rifleStyle: 'cyber', walkStyle: 'tactical', aimPose: 'eye', idleStance: 'old', phaseLand: 'skate', rollDirection: 'move', botLevel: 'normal', laserAssist: 'off', touchAimFrom: 'crosshair', touchAimSpeed: 'faster', touchAimAccel: 'off', lockOn: 'on', touchLock: 'always', cameraView: 'equal', cameraZoom: 'normal', cameraPowerups: 'on', empoweredStyle: 'pierce',
  rollCooldown: '0.7', powerups: 'on', pickupRate: 'normal', phaseDistance: 'normal', phaseSlideLen: 'medium', tripwireLife: '12', tripwireSnap: 'snap', railTrail: '0.25', railWindup: 'lock', hotStreak: 'normal', hotTiers: '3-4-5', hotStorm: 'on', hotLook: 'surge',
  powerupLook: 'badge', powerupNames: 'on', aimSensitivity: 1 };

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
// 2026-12-01 (yusef): phones default to 100% like everything else. A phone still on the old 85%
// default moves up once; a sensitivity someone picked themselves stays.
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
    options: [{ value: 'ronin', label: 'Ronin' }, { value: 'vigil', label: 'Vigil' }, { value: 'hawk', label: 'Hawk' }, { value: 'raptor', label: 'Raptor' }, { value: 'wraith', label: 'Wraith' }, { value: 'marshal', label: 'Marshal' }, { value: 'lancer', label: 'Lancer' }, { value: 'tactical', label: 'Tactical' }, { value: 'shade', label: 'Shade' }, { value: 'specter', label: 'Specter' }, { value: 'warden', label: 'Warden' }, { value: 'titan', label: 'Titan' }, { value: 'vanguard', label: 'Vanguard' }, { value: 'ranger', label: 'Ranger' }, { value: 'cyborg', label: 'Cyborg' }, { value: 'heavy', label: 'Heavy' }, { value: 'mech', label: 'Mech' }, { value: 'exo', label: 'Exo' }, { value: 'cyber', label: 'Cyber (hooded)' }, { value: 'robot', label: 'Robot' }],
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
    key: 'coneLength', label: 'Hip-fire cone', dev: true,
    hint: 'Cone style only. Full range runs the cone on to the wall, as the bullet does.',
    options: [{ value: 'full', label: 'Full range' }, { value: 'cursor', label: 'Stop at cursor' }],
  },
  {
    key: 'botLevel', label: 'Bot difficulty',
    hint: 'For a bot you add to an online match. Practice has its own setting in the sandbox panel.',
    options: [{ value: 'easy', label: 'Easy' }, { value: 'normal', label: 'Normal' }, { value: 'hard', label: 'Hard' }],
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
    key: 'railTrail', label: 'Rail Gun trail', dev: true,
    hint: 'Game rule (the host\'s pick applies online). After a Rail Gun the beam\'s line stays lethal this long: anyone but the shooter who runs into it dies. Off: no trail.',
    options: [{ value: 'off', label: 'Off' }, { value: '0.25', label: '0.25 s' }, { value: '0.5', label: '0.5 s' }, { value: '0.8', label: '0.8 s' }],
  },
  {
    key: 'railWindup', label: 'Rail Gun wind-up', dev: true,
    hint: 'Game rule (the host\'s pick applies online). The Rail Gun goes off 0.25 s after you click, with a wind-up flash. Aim locked: the laser freezes for that moment, so the target can dodge. Aim tracks: you keep aiming through it. Off: instant, like before.',
    options: [{ value: 'lock', label: '0.25 s, aim locked' }, { value: 'track', label: '0.25 s, aim tracks' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'rollCooldown', label: 'Roll cooldown', dev: true,
    hint: 'Game rule. Time after a roll ends before you can roll again. A press up to 0.3 s early waits and goes off when it is ready.',
    options: [{ value: '1', label: '1 s' }, { value: '0.7', label: '0.7 s' }, { value: '0.5', label: '0.5 s' }],
  },
  {
    key: 'powerups', label: 'Power-ups in matches', dev: true,
    hint: 'Game rule (the host\'s pick applies online). Practice always has its power-up section.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'pickupRate', label: 'Power-up spawns', dev: true,
    hint: 'Game rule. Few: every 20 s, 1 at a time. Normal: every 14 s, up to 2. Lots: every 9 s, up to 3. The first one comes 9 s in. Manor zombies drop one 25% of the time (Few 18%, Lots 35%). Old: the rate before 2026-12-02 (every 10 s, first at 6 s, zombies 35%).',
    options: [{ value: 'few', label: 'Few' }, { value: 'normal', label: 'Normal' }, { value: 'lots', label: 'Lots' }, { value: 'old', label: 'Old' }],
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
    key: 'hotStreak', label: 'Hot streak', dev: true,
    hint: 'Game rule (the host\'s pick applies online). Kills in a row without dying make you hot. Tier 1: lightning and +20% run speed. Tier 2: your rolls become Phase dashes (a roll\'s distance and cooldown). Tier 3: Zeus, a storm whose strikes kill your enemies. Roll and reload also get a little quicker each tier (8% and 10%). Dying ends it, and every Blitz game starts cold. Mild is half the boosts, Strong 1.5x.',
    options: [{ value: 'off', label: 'Off' }, { value: 'mild', label: 'Mild' }, { value: 'normal', label: 'Normal' }, { value: 'strong', label: 'Strong' }],
  },
  {
    key: 'hotTiers', label: 'Hot streak kills', dev: true,
    hint: 'Game rule. Kills in a row for each tier: lightning + speed, Phase dash, Zeus. 1 / 2 / 3 is for testing.',
    options: [{ value: '1-2-3', label: '1 / 2 / 3' }, { value: '2-3-4', label: '2 / 3 / 4' }, { value: '3-4-5', label: '3 / 4 / 5' }],
  },
  {
    key: 'hotStorm', label: 'Zeus storm', dev: true,
    hint: 'Game rule. On: at tier 3 lightning strikes the floor near your enemies at irregular times (0.45 to 3 s apart, sometimes two at once). Each strike is marked on the floor about 0.5 to 0.95 s before it hits, and kills anyone inside it (not you or your team); the kill is yours. The sky darkens and the rain comes in either way.',
    options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'hotLook', label: 'Hot streak look', dev: true,
    hint: 'Look only. Surge (default): lightning. Electric veins crawl over the body, your colour parts pulse, bolts crackle over you, leap off into the air and strike the floor with sparks (3, 5, then 9 at once by tier), and a buff ring turns at your feet. A new tier sets every bolt off at once with a shockwave. Gold energy / Player colour: a super-saiyan aura around the body. Fire: the first look. Off: nothing (the speed boost still applies).',
    options: [{ value: 'surge', label: 'Surge' }, { value: 'energy', label: 'Gold energy' }, { value: 'color', label: 'Player colour' }, { value: 'fire', label: 'Fire' }, { value: 'off', label: 'Off' }],
  },
  {
    key: 'powerupLook', label: 'Power-up look', dev: true,
    hint: 'Look only. Badges: a bold sticker per power-up (its own shape and picture) that bobs, wobbles and sparkles. Bubbles: the first look, a small icon in a glass bubble.',
    options: [{ value: 'badge', label: 'Badges' }, { value: 'bubble', label: 'Old bubbles' }],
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

/** A Settings button (shown while the mouse is free) and its panel. */
export class SettingsUi {
  private button: HTMLButtonElement;
  private panel: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.button = document.createElement('button');
    this.button.className = 'settings-btn';
    this.button.textContent = 'Settings';
    this.button.addEventListener('click', () => this.toggle(true));
    this.panel = document.createElement('div');
    this.panel.className = 'settings-panel';
    this.panel.hidden = true;
    parent.append(this.button, this.panel);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape') this.toggle(false);
      // F2 opens the panel any time, even mid-match (it frees the mouse).
      if (e.code === 'F2' && DEV_TOOLS) {
        e.preventDefault();
        if (this.panel.hidden) document.exitPointerLock?.();
        this.toggle(this.panel.hidden);
      }
    });
    this.render();
  }

  get open() { return !this.panel.hidden; }

  show() { this.toggle(true); }

    /** The corner button shows on the front screen; during a match Settings is in the Esc menu. */
  setAvailable(on: boolean) {
    this.button.style.display = on && this.panel.hidden ? 'block' : 'none';
  }

  private toggle(open: boolean) {
    this.panel.hidden = !open;
    if (open) this.render();
  }

  private render() {
    const row = (c: Choice<keyof Settings>) => `
      <div class="row"><div class="label">${c.label}<small>${c.hint}</small></div>
        <div class="seg">${c.options.map((o) => `<button data-key="${c.key}" data-value="${o.value}" class="${settings[c.key] === o.value ? 'on' : ''}">${o.label}</button>`).join('')}</div>
      </div>`;
    const rows = (dev: boolean) => choices.filter((c) => !!c.dev === dev).map(row).join('');
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    const sens = `
      <div class="row"><div class="label">Aim sensitivity<small>How far your aim turns when you turn the aim stick (touch or controller) or move the mouse, for hip fire and Aim. Lower is steadier for small corrections.</small></div>
        <div class="slider"><input type="range" data-sens min="${SENS_MIN * 100}" max="${SENS_MAX * 100}" step="5" value="${Math.round(settings.aimSensitivity * 100)}"><output>${pct(settings.aimSensitivity)}</output>
          <button data-sens-reset${settings.aimSensitivity === defaults.aimSensitivity ? ' hidden' : ''}>Reset</button></div>
      </div>`;
    const vol = (key: 'music' | 'sfx', label: string, hint: string) => {
      const muted = audioPrefs[`${key}Muted`];
      return `
      <div class="row"><div class="label">${label}<small>${hint}</small></div>
        <div class="slider${muted ? ' muted' : ''}" data-vol-row="${key}"><input type="range" data-vol="${key}" min="0" max="100" step="5" value="${Math.round(audioPrefs[key] * 100)}" aria-label="${label} volume"><output>${pct(audioPrefs[key])}</output>
          <button data-mute="${key}" class="${muted ? 'on' : ''}" aria-pressed="${muted}">${muted ? 'Muted' : 'Mute'}</button></div>
      </div>`;
    };
    const audio = vol('music', 'Music', `Lofi on the menu and in matches. Saved on this device. ${MUSIC_CREDIT}.`)
      + vol('sfx', 'Sound effects', 'Shots, hits, power-ups and the countdown. Saved on this device.');
    const stats = `
      <div class="row"><div class="label">Anonymous stats<small>Counts plays, maps and connection problems so we can fix them. No cookies, names or IP addresses. Saved on this device.</small></div>
        <div class="seg">${[['on', 'On'], ['off', 'Off']].map(([v, l]) => `<button data-stats="${v}" class="${(statsAllowed() ? 'on' : 'off') === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      </div>`;
    this.panel.innerHTML = `<h2>Settings</h2>${audio}${sens}${rows(false)}${stats}
      ${DEV_TOOLS ? `<h3>Dev: feel testing<small>Changes apply instantly. F2 opens this mid-match. For the numbers, press \` for the tuning panel.</small></h3>${rows(true)}` : ''}
      <button class="done">Done</button>`;
    this.panel.querySelectorAll<HTMLButtonElement>('button[data-key]').forEach((b) => b.addEventListener('click', () => {
      (settings as unknown as Record<string, string>)[b.dataset.key!] = b.dataset.value!;
      save();
      track('settings_changed', { key: b.dataset.key, value: b.dataset.value });
      this.render();
    }));
    this.panel.querySelectorAll<HTMLInputElement>('input[data-vol]').forEach((input) => input.addEventListener('input', () => {
      const key = input.dataset.vol as 'music' | 'sfx';
      // Moving the slider turns the sound back on.
      setAudioPrefs({ [key]: Number(input.value) / 100, [`${key}Muted`]: false });
      const row = this.panel.querySelector<HTMLElement>(`[data-vol-row="${key}"]`)!;
      row.classList.remove('muted');
      row.querySelector('output')!.textContent = pct(audioPrefs[key]);
      const b = row.querySelector<HTMLButtonElement>('button[data-mute]')!;
      b.classList.remove('on'); b.textContent = 'Mute'; b.setAttribute('aria-pressed', 'false');
    }));
    this.panel.querySelectorAll<HTMLButtonElement>('button[data-mute]').forEach((b) => b.addEventListener('click', () => {
      const key = b.dataset.mute as 'music' | 'sfx';
      setAudioPrefs({ [`${key}Muted`]: !audioPrefs[`${key}Muted`] });
      track('settings_changed', { key: `${key}Muted`, value: String(audioPrefs[`${key}Muted`]) });
      this.render();
    }));
    this.panel.querySelectorAll<HTMLButtonElement>('button[data-stats]').forEach((b) => b.addEventListener('click', () => {
      const on = b.dataset.stats === 'on';
      if (!on) analytics.disable(); // stops now; turning it back on counts from the next visit
      setStatsAllowed(on);
      this.render();
    }));
    const slider = this.panel.querySelector<HTMLInputElement>('input[data-sens]')!;
    const setSens = (v: number, redraw: boolean) => {
      settings.aimSensitivity = aimSens.value = clampSens(v);
      save();
      if (redraw) this.render();
      else {
        this.panel.querySelector('.slider output')!.textContent = pct(settings.aimSensitivity);
        this.panel.querySelector<HTMLButtonElement>('[data-sens-reset]')!.hidden = settings.aimSensitivity === defaults.aimSensitivity;
      }
    };
    slider.addEventListener('input', () => setSens(Number(slider.value) / 100, false));
    this.panel.querySelector('[data-sens-reset]')!.addEventListener('click', () => setSens(defaults.aimSensitivity, true));
    this.panel.querySelector('.done')!.addEventListener('click', () => this.toggle(false));
  }
}
