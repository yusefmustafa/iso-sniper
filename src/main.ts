import './style.css';
import './recAudio'; // iPhone app screen recordings only (?recaudio in the app); must run before any AudioContext
import { allies, sideOf, TEAM_COLOR, TEAM_NAMES, teamsOn } from './sim/teams';
import { config, type Config } from './config';
import { BotBrain, type BotLevel } from './bot/brain';
import { CAREER_STATS, DEV_TOOLS, modeAllowed, PARKED } from './devTools';
import { KeyboardMouse } from './input/keyboardMouse';
import { InputManager } from './input/manager';
import { isTouchDevice, TouchControls } from './input/touch';
import { touchAssist } from './input/assist';
import { FpsAim } from './input/fpsAim';
import { Gamepad, padAim, padScreen, padSprint } from './input/gamepad';
import { aimSens } from './input/sensitivity';
import { showPadReadout } from './input/padReadout';
import { MenuNav, type Layer } from './input/menuNav';
import { FpsTouch, ScopeHud } from './render/scope';
import { BRUSH_SEE, concealed, PRACTICE_MAPS, MAPS, rayToWorld, resolveCircle } from './sim/arena';
import { lockHook, type LockTarget } from './input/lockOn';
import { targetX } from './sim/rangeTargets';
import { broadcastMesh, type Mesh } from './net/mesh';
import { FULL_MESSAGE, PLAYING_MESSAGE, MatchLobby, pickBotName, type LobbyState, type MatchSetup } from './net/lobby';
import { cleanName, nameError, sameName } from './net/names';
import { RollbackSession, type Takeover } from './net/rollback';
import { unpackState } from './net/stateWire';
import { PROTOCOL_VERSION, type NetMessage } from './net/channel';
import { newRoomId, parseCode } from './net/roomCode';
import { decodeCommand } from './net/codec';
import { hashState } from './net/snapshot';
import { connectMesh } from './net/webrtc';
import { getTurnServers } from './net/turn';
import { PhotoShare } from './net/photos';
import { loadPhoto, photosAllowed, savePhoto } from './profile';
import { placement, Sfx, type AudioView } from './render/audio';
import { setIntroAudio } from './render/introAudio';
import { Vector3 } from 'three';
import { Music, type MusicScene } from './render/music';
import { VolumeWidget } from './render/volumeWidget';
import { readOnlyAudioPrefs } from './audioPrefs';
import { AimCursor } from './render/cursor';
import { STICK_FAR, STICK_NEAR, stickDistance } from './render/stickAim';
import { settings, SettingsUi } from './settings';
import { analytics, track } from './analytics';
import { escapeHtml } from './net/names';
import { Hud, logoIntroBusy, openMapGrid, rulesSummary, type BotSetupPick, type LobbyView } from './render/hud';
import { AttractReel } from './render/attract';
import { LoadingScreen } from './render/loading';
import { AIM_HEIGHT, PLAYER_COLORS, setPlayerColors, setPlayerSkins } from './render/scene';
import { freeColor, isColor, PALETTE } from './colors';
import { cleanSkin, DEFAULT_SKIN, isPickable, loadSkin, saveSkin } from './skins';
import { isUnlocked, usableSkin } from './unlocks';
import { GameRenderer, WARM_AGAIN, type WarmStep } from './render/scene';
import { blockIfSoftwareRendering } from './render/hwaccel';
import { MatchRecorder, type MatchRecording } from './replay/recorder';
import { CareerScreen, PostMatchPanel } from './render/postMatch';
import { recordMatch, summarizeMatch } from './career';
import { DUMMY_HP_DEFAULT, aimThrough, createGame, fpsScoped, hipSpreadDeg, killPlayer, secToTicks, shotOrigin, step, traceShot } from './sim/sim';
import { addPlayer, createSandbox, removePlayer, resetSandbox } from './sim/sandbox';
import { DEFAULT_CAM, setCamTune, type CamTune } from './render/camTune';
import { DUMMY_MODES, SandboxPanel, SPEEDS, type DummyMode, type SandboxView } from './render/sandbox';
import { markTutorialSeen, Tutorial, tutorialSeen, type TutorialWorld } from './tutorial';
import { envDeathLine } from './killFeed';
import { desktopQuit, isNativeApp, nativeShare, onAppResume, SITE_URL, startDesktopShell, startNativeShell } from './native';
import { startAndroidBack } from './nativeBack';
import { cleanRules, DEFAULT_RULES, emptyCommand, MAP_IDS, MAX_PLAYERS, SKIP_GAME, type Command, type GameState, type PlayerState, type MatchRules, type SimEvent, type EightFoul, type EightWin } from './sim/types';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
// Before the renderer, so the note still shows if WebGL can't start at all.
// (`?autojoin` = an automated test run of an app build, dev builds only: CI machines have no GPU.)
blockIfSoftwareRendering({ skip: isTouchDevice() || new URLSearchParams(location.search).has('bot') || (DEV_TOOLS && new URLSearchParams(location.search).has('autojoin')), dev: DEV_TOOLS });
const renderer = new GameRenderer(canvas);
const kbm = new KeyboardMouse(canvas, renderer.screenToWorld);
kbm.screenToFloor = renderer.screenToFloor;
// Phones and tablets get on-screen sticks and buttons (landscape). `?touch` shows them anywhere.
const TOUCH = isTouchDevice();
const touch = TOUCH ? new TouchControls(document.body) : null;
const input = new InputManager(kbm, touch ? [touch] : []);
if (touch) input.active = touch; // a phone shows touch controls help from the start
// Phone browsers' own gestures fight the game: long press selects text, double tap and pinch zoom.
// Blocked across the whole app (menus too), for any touch screen.
const inField = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
document.addEventListener('selectstart', (e) => { if (!inField(e.target)) e.preventDefault(); });
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
for (const ev of ['gesturestart', 'gesturechange'] as const) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }); // iOS pinch
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false }); // pinch elsewhere

if (TOUCH) {
  document.body.classList.add('touchscreen');
  // During a match nothing on the page is for touching except our controls and menus.
  document.addEventListener('touchend', (e) => {
    if (document.body.classList.contains('playing') && e.target === canvas && e.cancelable) e.preventDefault();
  }, { passive: false });
  const turn = document.createElement('div');
  turn.className = 'rotate';
  // The rotation lock icon (a padlock inside a circling arrow) as phones show it in their quick settings.
  const lockIcon = '<svg class="rot-lock" viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 9.5A8 8 0 1 0 20 13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M21.8 7.2 19.9 10.4 16.8 8.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><rect x="8.6" y="11" width="6.8" height="5.2" rx="1" fill="currentColor"/><path d="M10 11V9.6a2 2 0 0 1 4 0V11" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  turn.innerHTML = `<i></i><b>Turn your phone sideways</b><span>Snipefight plays in landscape. If the screen doesn't turn, switch off rotation lock ${lockIcon}.</span><button type="button" class="rot-leave">Leave</button>`;
  // A way out without turning the phone (rotation lock on and no idea where to switch it off).
  turn.querySelector('.rot-leave')!.addEventListener('click', () => leaveMatch());
  document.body.append(turn);
}
/** A phone still in portrait holds the match's first countdown for everyone until it turns (the sim keeps it in sync). */
const portrait = TOUCH ? matchMedia('(orientation: portrait)') : null;
const holdForTurn = (s: GameState) => !!portrait?.matches && s.phase === 'countdown' && s.round === 1;
const hud = new Hud(document.querySelector<HTMLElement>('#hud')!);
const sfx = new Sfx();
const cursor = new AimCursor(document.querySelector('#hud')!);
const settingsUi = new SettingsUi(document.body);
// Live tuning (the ` panel) is a dev tool, for practice only: online, both sims must run on identical numbers.
// The production build never loads it.
let tuning: { hide(): void } | null = null;
config.devSkip = DEV_TOOLS ? 1 : 0; // the menu's Skip game (dev builds only; online the host's copy decides)
if (DEV_TOOLS) void import('./dev/tuning').then((t) => { tuning = t.createTuningPanel(() => mode === 'online'); });
let savedConfig: Config | null = null; // our own values, restored after an online match imports the host's


// ?net=local connects two tabs of the same browser instead of going online (dev and tests).
const params = new URLSearchParams(location.search);
const LOCAL_NET = params.get('net') === 'local';
// `?delay=N` pins the input delay at N frames; by default it starts at 2 and rises with the ping (up to 4).
const FIXED_DELAY = params.has('delay') ? Number(params.get('delay')) : null;
if (params.has('pads')) showPadReadout(() => input.active.id); // what each controller reports (any build)
const RELAYS = params.get('relay')?.split(','); // override the public Nostr relays (testing)
const FORCE_RELAY = params.has('forcerelay'); // connect only through the TURN relay (testing it)
void getTurnServers(); // fetch relay credentials now so joining a room doesn't wait on them

// `?bot` (or `?bot=easy|normal|hard`) turns this tab into a bot opponent: it joins the room in the
// link, readies up and plays with scripted AI through the real netcode. It draws no 3D scene.
const BOT = params.has('bot');
// Bots playing behind the menu screens (not in a bot tab, and `?attract=off` turns it off for tools).
const attract = BOT || params.get('attract') === 'off' ? null : new AttractReel();
// Test and demo knobs for a bot tab: `&watch` draws the game as a player would see it (for recording),
// `&host=N` makes it create the room in the link and start once N players are in (`&fill` tops up with
// bots it plays itself), `&name=` names it. `?netstats` shows per-peer network numbers in any tab.
const WATCH = BOT && params.has('watch');
// `&watch=clean` (app recordings): no network numbers on screen. `&stay` (a hosting bot): stay on the final results, no rematch.
const WATCH_CLEAN = WATCH && params.get('watch') === 'clean';
const BOT_STAY = BOT && params.has('stay');
// `?selfplay` (or `=easy|normal|hard`), only inside the native apps (nobody types a URL there): an ordinary player
// whose own seat is driven by the bot AI. Everything else stays as a player sees and hears it (music, results,
// highlight reel). For the app's screen recordings (tools/mobile-ci/ios-record.sh).
const SELFPLAY = !BOT && isNativeApp() && params.has('selfplay');
if (SELFPLAY && params.has('tour')) void import('./appTour').then((t) => t.runTour(params.get('tour') ?? ''));
// Music (not in a bot tab, which plays nothing). Audio waits for the first click, tap or key: browsers require one.
const music = BOT ? null : new Music();
music?.preloadMenu(); // it plays as soon as audio is allowed, under the logo intro
const volumeUi = BOT ? null : new VolumeWidget(document.body); // bottom-left music volume on the menus
// The loading screen between the menu and a match (a bot tab draws nothing, unless it's being watched).
const loadingUi = BOT && !WATCH ? null : new LoadingScreen(document.body);
if (BOT) readOnlyAudioPrefs();
for (const ev of ['keydown', 'mousedown', 'touchstart', 'pointerdown'] as const) window.addEventListener(ev, () => { sfx.unlock(); music?.unlock(sfx.context); });
// The logo intro's sound (render/logoIntro.ts). If the browser already lets this site play sound (Chrome for a site
// you use often, a per-site setting), the intro plays with it and the menu music follows; otherwise it waits for a click.
let autoplay: Promise<boolean> | null = null;
if (!BOT) setIntroAudio({
  ready: () => (autoplay ??= sfx.tryAutoplay().then((ok) => { if (ok) music?.unlock(sfx.context); return ok; })),
  starting: () => music?.preloadMenu(),
  cue: (name, delay) => sfx.intro(name, delay),
  stop: () => sfx.stopIntro(),
});
/**
 * The match music: which track and which Blitz game. Set once on FIGHT (and only for a new game), so a rollback,
 * a desync repair or a replayed event can never restart the track. `id` makes each new match a new cue.
 */
let musicCue: { track: number; game: number; id: number } | null = null;
let musicCues = 0;
const BOT_HOST = BOT && params.has('host') ? Math.max(2, Math.min(MAX_PLAYERS, Number(params.get('host')) || MAX_PLAYERS)) : 0;
const NETSTATS = params.has('netstats') || (WATCH && !WATCH_CLEAN);
const BOT_LEVELS: BotLevel[] = ['easy', 'normal', 'hard'];
const levelOf = (v: string | null): BotLevel => (BOT_LEVELS.includes(v as BotLevel) ? (v as BotLevel) : settings.botLevel);

type Mode = 'lobby' | 'practice' | 'online';
let mode: Mode = 'lobby';
const NAME_KEY = 'snipefight:name';
// Players who already had a name saved before the tutorial existed have played: don't send them through it.
// Once per browser only: run on every load, it also marked it done for anyone who typed a name (joining a link, or
// a reload mid-tutorial), so a new player who was invited never got the tutorial.
if (!BOT) {
  try {
    const MIGRATED = 'snipefight:tutorial-migrated';
    if (!localStorage.getItem(MIGRATED)) {
      if (!tutorialSeen() && localStorage.getItem('snipefight:name')) markTutorialSeen('done');
      localStorage.setItem(MIGRATED, '1');
    }
  } catch { /* no storage */ }
}
let myName = BOT ? (params.get('name') && !nameError(params.get('name')!) ? cleanName(params.get('name')!) : pickBotName([])) : (() => { try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; } })();
// The bot shares the player's browser storage when it runs in a popup: never overwrite their name.
const COLOR_KEY = 'snipefight:color';
// 9-15 were dark colors on dev for a day (Navy, Forest, Maroon, Plum, Brown, Olive, Black): map them to the nearest color.
const RETIRED_COLORS: Record<number, number> = { 9: 1, 10: 2, 11: 0, 12: 5, 13: 8, 14: 4, 15: 7 };
let myColor = (() => { try { const c = Number(localStorage.getItem(COLOR_KEY) ?? 0); return isColor(c) ? c : RETIRED_COLORS[c] ?? 0; } catch { return 0; } })();
/** Your skin (the Locker, src/skins.ts): kept in this browser, sent to the room. */
let mySkin = BOT ? DEFAULT_SKIN : usableSkin(loadSkin()); // a skin still locked (dev unlocks) falls back to the default
const saveColor = (c: number) => { myColor = c; if (BOT) return; try { localStorage.setItem(COLOR_KEY, String(c)); } catch { /* not saved */ } };
const saveName = (n: string) => {
  myName = cleanName(n);
  if (BOT) return;
  try {
    const stored = localStorage.getItem(NAME_KEY) ?? '';
    if (stored !== myName) track('name_set', { first: !stored, has_photo: !!myPhoto });
    localStorage.setItem(NAME_KEY, myName);
  } catch { /* not saved */ }
};
// The rules this browser last picked as host. A hosting bot tab can be told `&mode=hp` (and `&teams=2`).
const RULES_KEY = 'snipefight:rules3'; // 3: Blitz games 1:15 (2: five games on the Firing Range first (2026-11-30): old saved picks start over
// Prod never hosts a dev-only mode, even if the dev build (same storage) saved one.
const hostRules = (r: unknown): MatchRules => { const c = cleanRules(r); return modeAllowed(c.mode) ? c : { ...c, mode: DEFAULT_RULES.mode }; };
// Every new room starts free for all (yusef 2026-12-02): saved picks never bring Teams back on.
let myRules: MatchRules = BOT
  ? hostRules({ ...DEFAULT_RULES, mode: params.get('mode'), minutes: Number(params.get('minutes')) || DEFAULT_RULES.minutes, map: params.get('map') ?? undefined, teams: Number(params.get('teams')) || undefined, wins: Number(params.get('wins')) || undefined })
  : (() => { try { return hostRules({ ...(JSON.parse(localStorage.getItem(RULES_KEY) ?? 'null') ?? DEFAULT_RULES), teams: 0 }); } catch { return { ...DEFAULT_RULES }; } })();
const saveRules = (r: MatchRules) => { myRules = hostRules(r); if (BOT) return; try { localStorage.setItem(RULES_KEY, JSON.stringify(myRules)); } catch { /* not saved */ } };
// The bot tab shares the player's storage too: it plays without a photo.
let myPhoto = BOT || !photosAllowed() ? null : loadPhoto();
let photos: PhotoShare | null = null; // other players' photos while online
let slotPhotos: (string | null)[] = []; // per player slot in the current match
let lobby: LobbyView = { kind: 'menu', name: myName, color: myColor, skin: mySkin, photo: myPhoto, on: onLobby };
let room: MatchLobby | null = null;
let roomId: string | null = null;
let roomMessage: string | undefined; // shown in the room, e.g. "Ann left"
let creator = false;
let names: string[] = ['Red', 'Blue'];
/** Bots this browser plays: practice opponents, bots the host added online, and players the host replaced. */
let brains = new Map<number, BotBrain>();
let setup: MatchSetup | null = null;
const gone = new Set<string>(); // peers that left the current match
let seatBot: boolean[] = []; // per seat: a bot plays it (as last shown in the feed)
let seatHolder: string[] = []; // per seat: who held it, as last seen
/** Everyone else left: when, and who left last. The match waits a while for someone to rejoin. */
let alone: { since: number; who: string } | null = null;
/**
 * The match host we lost and took over from (we became host because they went silent or their link
 * dropped), while nobody else stayed with us. If they come back, the link only blinked: they kept
 * the real match going and gave our seat to a bot, so we ask for it back (rejoinMatch) instead of
 * playing on in a split match of our own.
 */
let tookOverFrom: string | null = null;
const REJOIN_WAIT_MS = 60_000; // reconnecting over WebRTC can take 10-20 s
/** A player silent this long has lost their connection: a bot takes their seat and they can rejoin. */
const SILENCE_MS = 10_000;
/** The same, for a player who said their app is in the background (a phone suspends the page). */
const AWAY_SILENCE_MS = 20_000;
/** The same while the results are up (every browser is busy making its highlight reel). */
const RESULTS_SILENCE_MS = 30_000;
/** Our own page stopped this long: the others may have given up on us. If we then hear nobody, we rejoin. */
const SELF_FREEZE_MS = 8_000;
/** When we were put back into the match on our own (a dropped connection), so that it can't loop. */
let autoRejoins: number[] = [];
let menuOpen = false; // the Esc menu during a match
let playAgain = false; // the results card's Play again button: sent as Start on the next tick
let nextPick = 0; // Blitz, between games: the Next map button (1) or a map picked from the list (2 + its MAP_IDS index)
let resultsShown = false; // the results card frees the mouse so its buttons can be clicked
let state: GameState = createGame(); // rendered behind the lobby
// Dev builds only: lets browser tests read the live game (aim, positions) instead of guessing from pixels.
/** Dev only: scripted inputs for practice targets (by slot), for recording clips. */
const devTargetCmds: Record<number, Partial<Command> | undefined> = {};
const devFireAims: number[] = [];
/** Dev builds: every practice shot of yours (tick, aimed, aim) for the stress tools (tools/touch-sprint-aim-stress.cjs). */
const devShots: { tick: number; aimed: boolean; aim: number; t: number; lockErr: number | null }[] = [];
if (import.meta.env.DEV) (window as unknown as { __snipe: object }).__snipe = { get state() { return state; }, cursor, aimThrough, lock: lockHook.lock, targetCmds: devTargetCmds, fireAims: devFireAims, shots: devShots, renderer, hud, practiceMap: (id: string) => { sb.map = id; startPractice(); }, tutorialJump: (n: number) => tutorial?.jumpTo(n), tutorialNext: () => tutorial?.skipStep(), touch, kbm, get tutorial() { return tutorial; }, get tw() { return tutorialWorld; }, get input() { return input; }, settings, config, setSens: (v: number) => { settings.aimSensitivity = aimSens.value = v; },
  /** tools/render-perf.cjs: add practice bots (spread round the arena) for render measurements. */
  spawnBots: (n: number) => { for (let i = 0; i < n; i++) { const sp = state.arena.spawns[(i + 1) % state.arena.spawns.length]; aimPoint = { x: sp.x, z: sp.z }; spawnTarget(true); } },
  /** tools/map-thumbs.cjs: the map with nobody on it, the camera on its middle. */
  mapIds: () => [...MAP_IDS],
  mapThumbSetup: (id: string) => {
    sb.map = id; startPractice();
    while (state.players.length > 1) removeTarget(state.players.length - 1);
    state.pickups = [];
    const me = state.players[0];
    me.x = 0; me.z = 0; me.hp = 0;
    if (state.sandbox) state.sandbox.respawnTicks[0] = 1e9;
  },
  /** tools/pad-shots.cjs: an offline Blitz game on `map` against a player who stands still, past the 3-2-1. */
  blitzStill: (map: string) => {
    leaveOnline();
    state = createGame({ seed: 7, players: 2, rules: { mode: 'blitz', hp: 3, minutes: 3, map } });
    sbSlots = [{ bot: false, mode: 'still', color: myColor }, { bot: true, mode: 'still', color: freeColor([myColor]) }];
    brains = new Map();
    sandboxChanged();
    prev = state.players.map((p) => ({ x: p.x, z: p.z }));
    slotPhotos = [myPhoto];
    mode = 'practice';
    setPlaying(true);
    hud.hideJoin();
    while (state.phase !== 'playing') step(state, state.players.map(() => emptyCommand()));
  },
  /** tools/pad-shots.cjs: a pad look (padLooks.ts), and both pads in use at once so a picture shows both states. */
  padJam: (look: string, both = true, glow?: string) => {
    (settings as unknown as Record<string, string>).padStyle = look;
    if (glow) (settings as unknown as Record<string, string>).padGlow = glow;
    config.padMax = both ? 2 : 1;
  },
  /** tools/pad-shots.cjs: where a world point is on screen (CSS px). */
  toScreen: (x: number, z: number) => {
    const v = new Vector3(x, 0, z).project(renderer.camera);
    return { x: (v.x + 1) / 2 * window.innerWidth, y: (1 - v.y) / 2 * window.innerHeight };
  },
  /** tools/boss-clip.cjs: an offline Blitz game on `map` where every slot, yours too, is a bot (watch it play). */
  blitzBots: (map: string, n = 4, minutes = 1, seed = 7) => {
    leaveOnline();
    state = createGame({ seed, players: n, rules: { mode: 'blitz', hp: 3, minutes, map } });
    const cols = [myColor];
    while (cols.length < n) cols.push(freeColor(cols));
    sbSlots = cols.map((color) => ({ bot: true, mode: 'still' as DummyMode, color }));
    brains = new Map(state.players.map((_, i) => [i, new BotBrain('hard')]));
    devSelfBot = true;
    sandboxChanged();
    prev = state.players.map((p) => ({ x: p.x, z: p.z }));
    slotPhotos = [myPhoto];
    mode = 'practice';
    setPlaying(true);
    hud.hideJoin();
  } };
/** Dev (tools/boss-clip.cjs): your slot is played by a bot too. */
let devSelfBot = false;
let prev = state.players.map((p) => ({ x: p.x, z: p.z }));
let labels = ['P1', 'P2'];
let session: RollbackSession | null = null;
/** Follows the match on confirmed inputs for the highlight reel (replay/recorder.ts). */
let recorder: MatchRecorder | null = null;
/** The match the results card's highlights panel is showing. */
let postMatchFor: MatchRecording | null = null;
const postMatch = new PostMatchPanel();
const careerScreen = CAREER_STATS ? new CareerScreen(document.body) : null; // career stats are dev only for now
let matchSeed = 0;
let mesh: Mesh | null = null;
// Anonymous stats (analytics.ts): when things started, so events can say how long they took.
let connectStart = 0;
let joinVia: 'link' | 'code' = 'link';
let joinedReported = false;
let matchLive = false; // a match_started went out and no match_finished yet
let matchT0 = 0;
let gameT0 = 0;
let desyncReported = false;
let practice: { kind: string; map: string; t0: number } | null = null;
let acc = 0;
let last = performance.now();
// Rollback corrections are blended out over a few frames instead of snapping.
const offsets = Array.from({ length: MAX_PLAYERS }, () => ({ x: 0, z: 0 }));

// ---------------------------------------------------------------- lobby

// A code in the link in any case or with dashes (as people read it out: ABCD-EFGH) is the same room.
const roomFromHash = () => { const h = location.hash.slice(1); return parseCode(h) ?? (/^[a-z0-9]{4,32}$/.test(h) ? h : null); };
const HOST_WAIT_MS = 20000;
/** The room this tab created (kept for a reload), or null; storage can be blocked (privacy settings), so never throw. */
const createdRoom = () => { try { return sessionStorage.getItem('snipefight:created'); } catch { return null; } };
/** The link to send: snipefight.com/#room (or /dev/#room). It gets the plain home page preview card.
 *  Older links went out as /N/#room for a player-count card; public/N/ still forwards those to the game. */
const shareLinkFor = (room: string) => (isNativeApp() ? `${SITE_URL}#${room}` // the app lives at localhost: send the website's link
  : `${location.origin}${location.pathname.replace(/[^/]*$/, '')}${location.search}#${room}`);

function createRoom() {
  const r = newRoomId();
  history.replaceState(null, '', `#${r}`);
  try { sessionStorage.setItem('snipefight:created', r); } catch { /* storage blocked: a reload just won't rejoin as host */ }
  goOnline(r, true);
  track('room_created', { mode: myRules.mode, map: myRules.map ?? 'random', teams: myRules.teams ?? 0, minutes: myRules.minutes });
}

const menu = (message?: string): LobbyView => ({ kind: 'menu', name: myName, color: myColor, skin: mySkin, photo: myPhoto, message, on: onLobby });

function onLobby(id: string, value?: string) {
  if (id === 'name') {
    if (value !== undefined) myName = value; // typed, not yet validated or saved
  } else if (id === 'savename') {
    // The front screen's name dialog: checked there, saved here.
    if (value === undefined || nameError(value)) return;
    saveName(value);
    if (lobby.kind === 'menu') lobby = { ...lobby, name: myName, message: undefined };
  } else if (id === 'create' || id === 'join') {
    if (value === undefined || nameError(value)) return;
    saveName(value);
    if (id === 'create') {
      // First time: the short tutorial, then on to making the match.
      if (!BOT && !tutorialSeen()) startTutorial(createRoom);
      else createRoom();
    } else {
      const r = roomFromHash();
      // A popup copies the opener's sessionStorage, so the bot would think it created the room.
      joinVia = 'link';
      if (r) goOnline(r, !BOT && createdRoom() === r);
    }
  } else if (id === 'bots') {
    // Play vs bots (launch review 2026-12-12): one tap into a Blitz series against a bot, for players with
    // nobody to invite. It is an ordinary room you host with a bot seated, started for you (quickLobby),
    // so the whole series, map votes, results and highlight reel work as in any match.
    // No name yet is fine here (you play as "Player"); a name that isn't allowed is not.
    const typed = cleanName(value ?? '');
    if (typed && nameError(typed)) { if (lobby.kind === 'menu') lobby = { ...lobby, name: myName, message: 'Pick a different name first.' }; return; }
    if (typed) saveName(typed); else myName = 'Player';
    // A quick setup first (yusef 2026-12-13): how many bots (1-5) and one difficulty for all of them, then Start.
    // It opens on the last pick (first time: 1 bot at the Settings difficulty), so a fast start is still one more tap.
    hud.openBotSetup(loadBotPick(), (pick) => {
      saveBotPick(pick);
      const go = () => { createRoom(); quickBots = pick.count; quickLevel = pick.level; lobby = { kind: 'connecting', status: 'Starting the match…', on: onLobby }; track('play_vs_bots', { level: pick.level, bots: pick.count }); };
      if (!BOT && !SELFPLAY && !tutorialSeen()) startTutorial(go);
      else go();
    });
  } else if (id === 'joincode' && value !== undefined) {
    const r = parseCode(value);
    const err = nameError(myName);
    if (lobby.kind === 'menu') lobby = { ...lobby, name: myName, message: err ? 'Type your name first, then join.' : r ? undefined : 'Invalid code' };
    if (!r || err) return;
    saveName(myName);
    history.replaceState(null, '', `#${r}`);
    joinVia = 'code';
    goOnline(r, false);
  } else if (id === 'quit') {
    desktopQuit(); // the Steam / desktop app only (the button isn't there on the website)
  } else if (id === 'settings') {
    settingsUi.show();
  } else if (id === 'stats' && CAREER_STATS) {
    careerScreen?.show(() => ({ name: myName || 'Player', color: PALETTE[myColor]?.hex ?? PALETTE[0].hex, photo: myPhoto }));
  } else if (id === 'practice') {
    if (value !== undefined && !nameError(value)) saveName(value);
    if (!BOT && !tutorialSeen()) startTutorial(); // the first time: the tutorial, then the Firing Range goes on
    else startPractice();
  } else if (id === 'tutorial') {
    if (value !== undefined && !nameError(value)) saveName(value);
    // From an invite: back to the invite afterwards, so the match link isn't lost.
    startTutorial(lobby.kind === 'invite' ? () => { toMenu(); showInvite(); } : undefined);
  } else if (id === 'eightpractice' && modeAllowed('eight')) {
    if (value !== undefined && !nameError(value)) saveName(value);
    startEightPractice();
  } else if (id === 'poolpractice' && modeAllowed('pool')) {
    if (value !== undefined && !nameError(value)) saveName(value);
    startPoolPractice();
  } else if (id === 'color' && value !== undefined && isColor(Number(value))) {
    saveColor(Number(value));
    if (room) room.setColor(myColor);
    else if (lobby.kind === 'menu' || lobby.kind === 'invite') lobby = { ...lobby, name: myName, color: myColor };
  } else if (id === 'skin' && isPickable(value) && isUnlocked(value)) {
    mySkin = value;
    saveSkin(mySkin);
    track('skin_picked', { skin: mySkin });
    if (room) room.setSkin(mySkin);
    else if (lobby.kind === 'menu' || lobby.kind === 'invite') lobby = { ...lobby, name: myName, skin: mySkin };
  } else if (id === 'photo' || id === 'removephoto') {
    myPhoto = id === 'photo' ? value ?? null : null;
    savePhoto(myPhoto);
    photos?.set(myPhoto);
    if (lobby.kind === 'menu' || lobby.kind === 'invite') lobby = { ...lobby, name: myName, photo: myPhoto, message: undefined };
  } else if (id === 'photoerror') {
    if (lobby.kind === 'menu' || lobby.kind === 'invite') lobby = { ...lobby, name: myName, message: value };
    else if (room) { roomMessage = value; lobby = roomView(room.state); }
  } else if (id === 'addbot' && room) {
    // The host's browser plays the bot; it needs no window or connection of its own.
    room.addBot(quickBots ? quickLevel : settings.botLevel); // Play vs bots seats its own pick
  } else if (id === 'removebot' && room && value !== undefined) {
    room.removeBot(Number(value));
  } else if (id === 'team' && room && value !== undefined) {
    // "slot:team": the host moves anyone, a guest only themselves.
    const [slot, team] = value.split(':').map(Number);
    room.setTeam(slot, team);
  } else if (id === 'copy' && lobby.kind === 'room' && roomId) {
    const joined = room ? room.state.slots.filter(Boolean).length : 1;
    const url = shareLinkFor(roomId);
    const text = `${myName || 'Someone'} challenged you to a Snipefight (${Math.min(joined, MAX_PLAYERS)}/${MAX_PLAYERS} players joined). Join:`;
    track('invite_copied', { method: TOUCH && 'share' in navigator ? 'share' : 'copy', players: joined });
    // On a phone, the share sheet (Messages, WhatsApp...); otherwise the clipboard.
    if (isNativeApp()) { void nativeShare({ title: 'Snipefight', text, url }); return; }
    if (TOUCH && navigator.share) { void navigator.share({ title: 'Snipefight', text, url }).catch(() => {}); return; }
    void navigator.clipboard?.writeText(`${text} ${url}`).catch(() => {});
    lobby = { ...lobby, copied: true };
  } else if (id === 'rules' && room?.isHost && value !== undefined) {
    try { saveRules(JSON.parse(value)); } catch { return; }
    room.setRules(myRules);
  } else if (id === 'start' && room) {
    room.start();
  } else if (id === 'rename' && room && value !== undefined && !nameError(value)) {
    saveName(value);
    room.rename(value);
  } else if (id === 'cancel') {
    // A guest who gives up before ever reaching the host is a failed connection too.
    if (room && !creator && !room.state.hostFound) track('connect_failed', { reason: 'gave_up', role: 'guest', ms: Math.round(performance.now() - connectStart) });
    leaveOnline();
    analytics.setRoom(null);
    roomId = null;
    history.replaceState(null, '', location.pathname + location.search);
    lobby = menu();
  }
}

function roomView(s: LobbyState): LobbyView {
  // Play vs bots: the room is only a means to the match (bots seated, started for you), so it is never shown;
  // the screen says "Starting the match…" until the map vote. (yusef 2026-12-13: the room flashed for a moment.)
  // If the start somehow stalls, the room shows after a few seconds so nobody is stuck.
  if (quickBots && performance.now() - connectStart < QUICK_ROOM_HIDE_MS) return { kind: 'connecting', status: 'Starting the match…', on: onLobby };
  const copied = lobby.kind === 'room' ? lobby.copied : false;
  return {
    kind: 'room', link: roomId ? shareLinkFor(roomId) : null, code: roomId, local: s.local, slots: s.slots, hostFound: s.hostFound,
    isHost: !!room?.isHost, canStart: !!room?.canStart, nameTaken: s.nameTaken, name: myName, copied, message: roomMessage, on: onLobby,
    photos: s.slots.map((x) => (x && !x.bot ? photos?.get(x.peer) ?? null : null)), rules: s.rules,
  };
}

function goOnline(r: string, isCreator: boolean, message?: string) {
  leaveOnline();
  music?.prefetch(); // a match is likely: its music starts loading now, not on the first click
  roomId = r;
  creator = isCreator;
  roomMessage = message;
  mode = 'lobby';
  setPlaying(false);
  lobby = { kind: 'connecting', status: 'Connecting to the match…', on: onLobby };
  analytics.setRoom(r);
  connectStart = performance.now();
  joinedReported = false;
  const role = isCreator ? 'host' : 'guest';
  const failed = (reason: string) => { track('connect_failed', { reason, role, ms: Math.round(performance.now() - connectStart) }); analytics.soon(); };

  // A link whose host is gone (or a mistyped code) would say "Looking for the match host…" forever: after a while, say so.
  const lookingFor = () => (performance.now() - connectStart > HOST_WAIT_MS
    ? 'Still looking for the host. They may have left, or the link is old. Check the code with them, or go Back.'
    : 'Looking for the match host…');
  if (!isCreator) setTimeout(() => {
    if (roomId === r && mode === 'lobby' && room && !room.state.hostFound && lobby.kind === 'connecting') lobby = { kind: 'connecting', status: lookingFor(), on: onLobby };
  }, HOST_WAIT_MS + 50);
  const m = LOCAL_NET ? broadcastMesh(r) : connectMesh(r, (status) => {
    if (status === 'full') { failed('full'); endOnline(FULL_MESSAGE); }
    // The host keeps its room open: someone who couldn't reach it may not be the last to try.
    else if (status === 'failed') {
      failed('no_route');
      if (!isCreator) endOnline('Could not connect directly to the other players (a strict network or firewall can block this). Try another network.');
    }
  }, RELAYS, FORCE_RELAY);
  mesh = m;
  photos = new PhotoShare(m, myPhoto, () => {
    if (mode === 'lobby' && room && lobby.kind === 'room') lobby = roomView(room.state);
    if (mode === 'online' && setup) slotPhotos = photosFor(setup);
  });
  m.onPeerLeave((id) => peerLeft(id));
  // 'bye' arrives at once when someone leaves or closes the tab; the transport can take a while to notice a dead tab.
  m.onMessage((from, msg) => {
    if (mesh !== m) return;
    // The host we took over from is talking again (a link that dropped and came back): get back into its match.
    if (from === tookOverFrom && msg.t !== 'bye' && mode === 'online' && session?.isHost && session.humanPeers().size < 2) {
      tookOverFrom = null;
      rejoinMatch('Your connection dropped for a moment.', true);
      return;
    }
    if (msg.t === 'bye') peerLeft(from);
    else if (msg.t === 'hello') lateHello(from, msg);
    else if (msg.t === 'rejoin') acceptRejoin(from, msg);
  });
  room = new MatchLobby(m, { creator: isCreator, name: myName, config: { ...config }, color: myColor, skin: mySkin, rules: myRules, lateJoin: true }, {
    onState: (st) => {
      if (!isCreator && !joinedReported && st.hostFound && st.local !== null) {
        joinedReported = true;
        track('room_joined', { via: joinVia, players: st.slots.filter(Boolean).length, ms: Math.round(performance.now() - connectStart) });
      }
      if (mode === 'lobby' && room) lobby = st.hostFound ? roomView(st) : { kind: 'connecting', status: lookingFor(), on: onLobby };
    },
    onStart: (s) => startOnline(s),
    onError: (why) => {
      const reason = why === FULL_MESSAGE ? 'full' : why === PLAYING_MESSAGE ? 'playing' : /version/.test(why) ? 'version' : /left/.test(why) ? 'host_left' : 'other';
      if (!matchLive) failed(reason);
      endOnline(why);
    },
  });
}

/** Someone left the room or the match. */
function peerLeft(id: string) {
  if (gone.has(id) || !mesh) return;
  gone.add(id);
  if (mode !== 'online' || !session || !setup) { if (mode === 'lobby') gone.delete(id); return; } // the room handles it
  const slot = setup.slots.findIndex((_, i) => !setup!.slots[i].bot && session!.holder(i) === id);
  const who = slot >= 0 ? names[slot] : 'A player';
  // Everyone left picks the same new host if it was the host; the host puts a bot in their seat.
  const wasHost = id === session.host;
  session.peerGone(id);
  if (session.humanPeers().size >= 2) return;
  if (wasHost && session.isHost) tookOverFrom = id;
  // Nobody else is left. Play on against the bots for a bit: they can come back with the same link.
  alone = { since: performance.now(), who };
}

/** We're alone and nobody came back in time: back to the room (the link still works), or the menu. */
function giveUpWaiting(who: string) {
  if (creator && roomId) goOnline(roomId, true, `${who} left.`);
  else endOnline(`${who} left, so the match was closed.`);
}

/**
 * Someone opened the link while the match runs. The match host offers them a seat a bot is
 * playing for a player who left: theirs if the name matches (a reload), otherwise the first one.
 */
function lateHello(from: string, msg: Extract<NetMessage, { t: 'hello' }>) {
  if (mode !== 'online' || !session || !setup || !mesh || !session.isHost || from === mesh.selfId) return;
  if (msg.v !== PROTOCOL_VERSION) return; // their lobby tells them about the version
  if (setup.slots.some((_, i) => session!.holder(i) === from)) return; // already in (or coming back in)
  const free = setup.slots.map((_, i) => i).filter((i) => !setup!.slots[i].bot && session!.isBot(i));
  const name = typeof msg.name === 'string' ? cleanName(msg.name) : '';
  const slot = free.find((i) => sameName(names[i], name)) ?? free[0];
  if (slot === undefined) { mesh.sendReliable(from, { t: 'full', playing: true }); return; }
  const offer = session.admit(from, slot);
  if (!offer) return;
  gone.delete(from); // back in: if they leave again, that's news again
  mesh.sendReliable(from, {
    t: 'rejoin', v: PROTOCOL_VERSION, seed: setup.seed, config: setup.config, rules: setup.rules, slots: setup.slots, host: session.self, local: slot,
    base: offer.base, state: offer.state, takeovers: offer.takeovers,
  });
}

/** The match host let us back in: start the match from its state. */
function acceptRejoin(from: string, msg: Extract<NetMessage, { t: 'rejoin' }>) {
  if (mode !== 'lobby' || !mesh || msg.v !== PROTOCOL_VERSION || msg.host !== from) return;
  const st = unpackState(msg.state);
  if (!st || st.tick !== msg.base || !Array.isArray(msg.slots) || st.players.length !== msg.slots.length) return;
  if (!(msg.local >= 0 && msg.local < msg.slots.length)) return;
  const slots = msg.slots.slice(0, MAX_PLAYERS).map((x, i) => ({
    name: x.name && !nameError(x.name) ? cleanName(x.name) : `Player ${i + 1}`, owner: String(x.owner), bot: x.bot, color: isColor(x.color) ? x.color : i, skin: cleanSkin(x.skin),
  }));
  room?.close(); room = null; // the room is over for us: we're in the match
  startOnline({ seed: msg.seed, config: msg.config, rules: cleanRules(msg.rules), slots, self: mesh.selfId, host: from, local: msg.local }, { state: st, takeovers: msg.takeovers });
  if (!BOT) hud.feed(`You're back in the match.`, 4);
}

/** Bots still to seat before a Play vs bots room starts itself; 0 for every other room. */
let quickBots = 0;
/** How long a Play vs bots room stays hidden behind "Starting the match…" at most. */
const QUICK_ROOM_HIDE_MS = 6000;
/** How hard the Play vs bots bots are (every one the same). */
let quickLevel: BotLevel = settings.botLevel;
const BOT_PICK_KEY = 'snipefight:vsBots';
/** The last Play vs bots pick; the first time, 1 bot at the Settings difficulty. */
function loadBotPick(): BotSetupPick {
  try {
    const p = JSON.parse(localStorage.getItem(BOT_PICK_KEY) ?? '{}') as Partial<BotSetupPick>;
    const count = Number(p.count);
    return { count: count >= 1 && count < MAX_PLAYERS ? Math.floor(count) : 1, level: BOT_LEVELS.includes(p.level as BotLevel) ? p.level as BotLevel : settings.botLevel };
  } catch { return { count: 1, level: settings.botLevel }; }
}
function saveBotPick(p: BotSetupPick) { try { localStorage.setItem(BOT_PICK_KEY, JSON.stringify(p)); } catch { /* no storage */ } }
/** Play vs bots: seat the bots, then start, as soon as the room is ours. */
function quickLobby() {
  if (mode !== 'lobby' || !room?.isHost || !room.state.hostFound) return; // (its room is never on screen: see roomView)
  const want = Math.min(MAX_PLAYERS, 1 + quickBots);
  if (room.filled < want) { onLobby('addbot'); return; }
  if (room.canStart) { quickBots = 0; onLobby('start'); }
}

function leaveOnline() {
  quickBots = 0;
  alone = null;
  room?.close(); room = null;
  photos?.close(); photos = null;
  if (mesh) for (const p of mesh.peers()) mesh.sendReliable(p, { t: 'bye' });
  session?.stop();
  mesh?.close(); mesh = null;
  session = null;
  setup = null;
  recorder = null;
  postMatchFor = null;
  postMatch.reset();
  gone.clear();
  if (savedConfig) { Object.assign(config, savedConfig); savedConfig = null; }
}

/** Capture the mouse and hide the OS cursor while a match runs. */
function setPlaying(on: boolean) {
  menuOpen = false;
  kbm.lockEnabled = on;
  document.body.classList.toggle('playing', on);
  if (!on) document.exitPointerLock?.();
  if (on) goFullscreen();
}

/**
 * On a phone, a match runs fullscreen and locked to landscape where the browser allows it
 * (Android Chrome; iPhone Safari has neither, so a "rotate your phone" card covers portrait).
 * Needs a tap: called from the tap that starts practice, and from any tap during a match
 * (on pointerup: browsers count a touch's pointerup, not its pointerdown, as a user gesture).
 */
function goFullscreen() {
  // (Not in the phone apps: they are full screen already, and the iOS web view's element full screen crashes the app.)
  if (!TOUCH || BOT || isNativeApp() || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
  document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
    .catch(() => { /* not allowed without a tap, or not supported */ });
}
window.addEventListener('pointerup', (e) => {
  if (e.pointerType !== 'touch' || mode === 'lobby') return;
  goFullscreen();
});

// Sticks and touch lock onto the player you point at (input/lockOn.ts). Mouse aim never does.
/** F2 "Touch lock trail": seconds the always-on touch lock takes to catch up with a moving target. */
const LOCK_TRAIL: Record<string, number> = { off: 0, light: 0.05, normal: 0.08, strong: 0.13 };
lockHook.fn = (pos, stickAim, laser, from = false) => {
  if (settings.lockOn !== 'on' || mode === 'lobby' || countdownFrozen(state)) { lockHook.lock.clear(); return null; } // no lock-on in the 3-2-1
  if (laser) return null; // the laser is aimed by hand; the lock waits
  const me = mode === 'online' && session ? session.local : 0;
  // 8-Ball: the only thing worth locking onto is the cue ball.
  if (state.eight) {
    const cue = state.eight.balls[0];
    return lockHook.lock.update(me, pos, stickAim, [...state.players.map(() => ({ x: 0, z: 0, alive: false })), { x: cue.x, z: cue.z, alive: !cue.down }]);
  }
  // No lock-on onto someone hidden in the brush (unless they're close).
  const hidden = (o: PlayerState) => Math.hypot(o.x - pos.x, o.z - pos.z) > BRUSH_SEE && concealed(state.arena, o);
  const players: LockTarget[] = state.players.map((o) => ({ x: o.x, z: o.z, alive: o.hp > 0 && !hidden(o) && !allies(state, me, o.id) })); // no lock on a teammate
  // Touch hip fire is always locked onto someone (F2 "Touch hip lock"). In the Practice Range the
  // pop-up targets are lockable too, for touch and controllers alike, and so is the Lab's mutant.
  // Controllers too since 2026-12-12 (F2 "Pad hip lock"), with the flick rule and a short hold to switch.
  const pad = from === 'pad';
  const always = (from === true && settings.touchLock === 'always') || (pad && settings.padLock === 'always');
  lockHook.lock.trail = LOCK_TRAIL[settings.touchLockTrail] ?? 0;
  lockHook.lock.padRule = settings.padLockRule;
  for (const t of state.sandbox?.targets ?? []) players.push({ x: targetX(t, state.tick), z: t.z, alive: t.down === 0, minor: true });
  // The Lab's mutant, once it's out: a full target (it can be shot down, and it's the biggest threat around).
  if (state.beast) players.push({ x: state.beast.x, z: state.beast.z, alive: state.beast.phase === 2 });
  // The Mansion's zombies (fixed slots): full targets too, like the mutant (yusef 2026-12-02).
  for (const z of state.horde?.z ?? []) players.push({ x: z.x, z: z.z, alive: !!z.on });
  return lockHook.lock.update(me, pos, stickAim, players, always, pad);
};

/** Touch AIM: screen px the laser's aim point moves per px of thumb, by F2 "Touch Aim speed". */
const TOUCH_AIM_GAIN: Record<string, number> = { slow: 0.8, medium: 1.3, fast: 1.8, faster: 2.4, fastest: 3.2 };

/**
 * A stick direction on screen (x right, y up) to a world aim. The camera is tilted, so aim at the ground point
 * that is that way on screen from the player, as the mouse would. Touch sticks and (since 2026-12-06) controller
 * sticks: the controller used a flat turn and aimed up to ~27 degrees off what it pointed at on screen.
 */
function aimFromScreen(pos: { x: number; z: number }, sx: number, sy: number): number | null {
  const c = renderer.worldToScreen(pos.x, 0, pos.z);
  const R = 400;
  const p = renderer.screenToWorld(c.x + sx * R, c.y - sy * R);
  if (!p) return null;
  const dx = p.x - pos.x, dz = p.z - pos.z;
  return dx * dx + dz * dz > 0.01 ? aimThrough(pos.x, pos.z, p.x, p.z) : null;
}
// Controller sticks (2026-12-06): the same idea, but both ends on the rifle-height plane the picking ray lands on
// (aimFromScreen puts the player at floor height, which bends short pushes), and a plain bearing so the lock and
// the free aim agree on what "that way" is.
padScreen.fn = (pos, sx, sy) => {
  if (fpsAim.active) return null;
  const c = renderer.worldToScreen(pos.x, AIM_HEIGHT, pos.z);
  const p = renderer.screenToWorld(c.x + sx * 400, c.y - sy * 400);
  if (!p) return null;
  const dx = p.x - pos.x, dz = p.z - pos.z;
  return dx * dx + dz * dz > 0.01 ? Math.atan2(dz, dx) : null;
};

if (touch) {
  touch.onMenu = () => { menuOpen = true; };
  touch.moveFollow = () => settings.touchMoveStick !== 'planted';
  touch.aimFromScreen = aimFromScreen;
  // AIM starts the laser on the hipfire crosshair. F2 "Touch Aim starts: In hip spread" starts it at a
  // random spot where a hip shot could land instead.
  touch.aimStartOffset = (pos) => {
    touch.aimGain = TOUCH_AIM_GAIN[settings.touchAimSpeed] ?? TOUCH_AIM_GAIN.faster;
    touch.aimAccel = settings.touchAimAccel === 'strong' ? 3 : settings.touchAimAccel === 'light' ? 2 : 1;
    if (settings.touchAimFrom !== 'spread' || state.eight || mode === 'lobby') return 0;
    const half = (hipSpreadDeg(pos as PlayerState, config) * Math.PI) / 360;
    return (Math.random() < 0.5 ? -1 : 1) * half * (0.45 + 0.55 * Math.random());
  };
  // AIM moves the laser's aim point like a cursor: the point sits at the range of the player the aim
  // points at (else 7 m out) and moves on screen with the thumb.
  touch.nudgeAim = (pos, aim, dx, dy) => {
    if (dx === 0 && dy === 0) return aim;
    const me = mode === 'online' && session ? session.local : 0;
    let dist = 7, best = (35 * Math.PI) / 180;
    for (const o of state.players) {
      if (o.id === me || o.hp <= 0) continue;
      const d = Math.hypot(o.x - pos.x, o.z - pos.z);
      const off = Math.abs(Math.atan2(Math.sin(Math.atan2(o.z - pos.z, o.x - pos.x) - aim), Math.cos(Math.atan2(o.z - pos.z, o.x - pos.x) - aim)));
      if (d > 1 && off < best) { best = off; dist = d; }
    }
    // Project the aim point to the screen and back, and turn the aim by how far the moved point turns.
    const c = renderer.worldToScreen(pos.x + Math.cos(aim) * dist, 0, pos.z + Math.sin(aim) * dist);
    const p0 = renderer.screenToWorld(c.x, c.y), p1 = renderer.screenToWorld(c.x + dx, c.y + dy);
    if (!p0 || !p1) return null;
    const me0 = renderer.worldToScreen(pos.x, 0, pos.z), o = renderer.screenToWorld(me0.x, me0.y);
    if (!o) return null;
    const a0 = Math.atan2(p0.z - o.z, p0.x - o.x), a1 = Math.atan2(p1.z - o.z, p1.x - o.x);
    return aim + Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
  };
  touch.assist = (pos, aim) => {
    if (settings.laserAssist !== 'on' || state.eight) return aim;
    const me = mode === 'online' && session ? session.local : 0;
    return touchAssist(state, me, pos, aim, config);
  };
}

// ---------------------------------------------------------------- FPS Railgun (practice test)

/**
 * FPS Railgun (2026-11-30, practice only): once its kneel has charged you swap to first person
 * through a sniper scope and must land the shot from there. This turns the view (fpsAim) and,
 * on a phone, swaps the normal controls for two look sticks, SHOOT and X.
 */
const fpsAim = new FpsAim();
const scopeHud = new ScopeHud(document.body);
const fpsTouch = touch ? new FpsTouch(document.body) : null;
const scheme = () => (input.active === kbm ? 'kbm' : input.active === touch ? 'touch' : 'pad') as 'kbm' | 'pad' | 'touch';

function fpsCommand(cmd: Command, me: PlayerState) {
  if (!fpsScoped(me, config)) { if (fpsAim.active) leaveScope(me); return; }
  if (!fpsAim.active) { fpsAim.begin(me.aim); fpsTouch?.reset(); }
  const sc = scheme();
  const pad = input.active instanceof Gamepad ? input.active : null;
  const sticks = sc === 'pad' && pad ? [pad.rightX()] : sc === 'touch' && fpsTouch ? [fpsTouch.stick()] : [];
  // Sticks get the same aim help as the touch laser (it leans toward a target you nearly cover).
  const assist = sc === 'kbm' || state.eight ? null : (yaw: number) => touchAssist(state, me.id, me, yaw, config);
  fpsAim.update(1 / config.tickRate, sc, sticks, assist);
  cmd.aim = fpsAim.yaw; cmd.aimActive = true;
  cmd.moveX = cmd.moveZ = 0; cmd.roll = false; cmd.sprint = false;
  if (sc === 'touch' && fpsTouch) { cmd.ads = !fpsTouch.cancelled; cmd.fire = fpsTouch.takeShot(); }
}

/**
 * The 3-2-1 freezes everyone (yusef 2026-12-13: "don't allow movement while countdown is going. don't allow ADS or
 * cursor moving / lock on"). The sim holds moves, Aim, shots and turning (sim.ts countdown); on screen the mouse
 * cursor, the stick/touch crosshair and lock-on stay put too. F2 'Move during 3-2-1' lets Blitz players roam as before.
 */
function countdownFrozen(s: GameState) {
  return mode !== 'lobby' && s.phase === 'countdown' && !(config.countdownMove && s.blitz && !s.pool && !s.eight && !s.waiting);
}

/**
 * While frozen the mouse cursor sits 6 m out the way the player faces, so the crosshair doesn't move and SNIPE! starts
 * from there. Sticks and touch need nothing: their crosshair follows the player's (frozen) aim, at a fixed distance.
 */
function pinCursor(me: PlayerState) {
  if (!kbm.cursor) return;
  const at = renderer.isoToScreen(me.x + Math.cos(me.aim) * 6, AIM_HEIGHT, me.z + Math.sin(me.aim) * 6);
  kbm.setCursor(at.x, at.y);
}

/** Out of the scope (shot, cancelled or the power-up gone): keep facing where the scope left you. */
function leaveScope(me: PlayerState) {
  fpsAim.end();
  const a = me.aim;
  if (input.active === kbm) {
    const s = renderer.isoToScreen(me.x + Math.cos(a) * 6, AIM_HEIGHT, me.z + Math.sin(a) * 6);
    kbm.setCursor(s.x, s.y);
  } else if (input.active === touch) touch.setAim(a);
  else if (input.active instanceof Gamepad) input.active.setAim(a);
}

/** The scope overlay: what's under the crosshair (the beam goes through cover). */
function updateScope() {
  const on = mode === 'practice' && renderer.firstPerson;
  if (fpsTouch) fpsTouch.visible = on && input.active === touch && fpsScoped(state.players[0], config);
  if (!on) { scopeHud.update({ on: false, target: null, wall: 0, scheme: scheme() }); return; }
  const me = state.players[0];
  const o = shotOrigin(me.x, me.z, me.aim), dx = Math.cos(me.aim), dz = Math.sin(me.aim);
  const t = traceShot(state, me.id, o.x, o.z, dx, dz, config.railshotBeamRadius, config, true, { throughCover: true });
  scopeHud.update({
    on, target: t.hits.length ? t.hitDists[0] : null,
    wall: rayToWorld(state.arena, o.x, o.z, dx, dz, config.shotRange), scheme: scheme(), fired: !fpsScoped(me, config),
  });
}

/** Where the music should be this frame: the menu loop on the front screens and the final results, else the match's track. */
function musicScene(over: boolean): MusicScene {
  if (mode === 'lobby' || (over && (!state.series || state.series.done))) {
    musicCue = null;
    return { kind: 'menu' }; // from the moment the menu loads, under the logo intro too (yusef 2026-12-03)
  }
  // The practice sandbox has no countdown: its music starts with it.
  if (!musicCue && state.sandbox && state.phase === 'playing') musicCue = { track: state.seed >>> 0, game: 0, id: ++musicCues };
  if (!musicCue) return { kind: 'countdown' };
  return { kind: 'match', track: musicCue.track, cue: `${musicCue.id}`, duck: state.phase !== 'playing' };
}

// ---------------------------------------------------------------- loading screen

/**
 * A match being readied behind the loading screen (yusef 2026-12-02: the step into a match stuttered):
 * the renderer's work left (map, players, shaders), one piece per frame so the bar moves and the page
 * stays responsive. Practice waits for it; online the sim keeps time (it's the countdown) and the screen
 * only covers the stall.
 */
let loading: { steps: (() => void | Promise<unknown>)[]; total: number; busy: boolean; since: number; painted: boolean; drawn: number; done?: () => void } | null = null;
const LOAD_MIN_MS = 350; // long enough to read as a screen, not a flicker

function beginLoading(title: string, sub: string, done?: () => void) {
  if (!loadingUi) { done?.(); return; }
  const steps = renderer.prepareSteps(state);
  loading = { steps, total: steps.length, busy: false, since: performance.now(), painted: false, drawn: 0, done };
  loadingUi.show(state.arena.table ? undefined : state.arena.map, title, sub);
}

function cancelLoading() {
  if (!loading) return;
  loading = null;
  loadingUi?.cancel();
}

/** Run the next piece of loading. True while the match can't be drawn yet. */
function loadStep(now: number): boolean {
  const l = loading;
  if (!l) return false;
  if (!l.painted) { l.painted = true; return true; } // let the loading screen show before the work starts
  if (l.steps.length || l.busy) {
    if (!l.busy) {
      const r = l.steps.shift()!();
      if (r instanceof Promise) { l.busy = true; void r.finally(() => { l.busy = false; }); }
    }
    loadingUi?.progress(((l.total - l.steps.length - (l.busy ? 0.5 : 0)) / l.total) * 0.95);
    return true;
  }
  // All built: draw a few frames underneath (textures upload on their first draw), then fade out.
  if (++l.drawn >= 3 && now - l.since >= LOAD_MIN_MS) {
    loading = null;
    loadingUi?.hide();
    l.done?.();
  }
  return false;
}

/** What the loading screen says: the map and what you're playing. */
function loadingText(): [string, string] {
  const map = state.arena.table ? '8-Ball' : MAPS[state.arena.map ?? '']?.name ?? 'Arena';
  if (mode === 'practice') {
    if (tutorial) return [map, 'Tutorial'];
    return [map, state.sandbox ? (state.arena.map === 'yard' ? 'Dummies, bots and targets' : 'Firing Range') : `${state.rules.mode === 'pool' ? 'Pool Brawl' : '8-Ball'} · Practice vs bot`];
  }
  const n = state.players.length;
  const sub = `${rulesSummary(state.rules).title} · ${n === 2 ? '1v1' : `${n} players`}`;
  if (state.phase === 'vote') return ['Map vote', sub]; // a room's Blitz opens on the first map vote, no map yet
  return [map, state.series ? `${sub} · Game 1` : sub];
}

/**
 * While the menu sits idle (after the logo intro), build the Firing Range and the players and compile every shader a
 * match needs, one piece at a time with a breather between pieces so the menu stays smooth. The first loading screen
 * into a match then has almost nothing left to do. Picking a match part way through is fine: its loading screen
 * does whatever is left. `?warm=off` skips it (measuring).
 */
let menuWarm: WarmStep[] | null = BOT || params.get('warm') === 'off' ? [] : null;
let menuWarmBusy = false;
const MENU_WARM_AFTER_MS = 600; // after the intro (or the menu's first paint), so neither stutters
// Only while the mouse, keys and controller are still: someone heading for Create match mustn't click into a
// step (a click waits for whatever the page is doing, and the menu looked stuck while the clips played on).
const MENU_WARM_QUIET_MS = 700;
let lastMenuInput = 0;
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'focusin']) {
  addEventListener(ev, () => { lastMenuInput = performance.now(); }, { capture: true, passive: true });
}
let menuIdleSince = 0;
function menuWarmStep(now: number) {
  if (menuWarm?.length === 0 || menuWarmBusy) return;
  if (logoIntroBusy() || document.hidden || loadingUi?.visible) { menuIdleSince = 0; return; }
  if (!menuIdleSince) { menuIdleSince = now; return; }
  if (now - menuIdleSince < MENU_WARM_AFTER_MS || performance.now() - lastMenuInput < MENU_WARM_QUIET_MS) return;
  menuWarm ??= renderer.warmSteps(state, 'yard', 2); // 'yard' is the Firing Range
  const step = menuWarm.shift();
  if (!step) return;
  menuWarmBusy = true;
  const t = performance.now();
  const next = (again?: unknown) => {
    if (again === WARM_AGAIN) menuWarm?.unshift(step); // a few shaders at a time: the rest on the next quiet frame
    if (WARM_LOG) warmLog.push([Math.round(t), Math.round(performance.now() - t)]);
    setTimeout(() => { menuWarmBusy = false; }, again === WARM_AGAIN ? 16 : 60);
  };
  try { void Promise.resolve(step()).then(next, () => next()); } catch (e) { next(); throw e; }
}
/** `?warmlog`: [start, ms] of each menu warm-up step in window.__warmlog (measuring the menu's stalls). */
const WARM_LOG = params.has('warmlog');
const warmLog: number[][] = [];
if (WARM_LOG) (window as unknown as { __warmlog: number[][] }).__warmlog = warmLog;

/** Blitz: once the map vote has its pick, build that map out of sight while the reveal plays. */
function prefetchNextMap() {
  const sr = state.series;
  if (!sr || state.phase !== 'vote' || sr.pick < 0) return;
  const next = MAP_IDS[sr.pick];
  if (next) renderer.prefetchMap(next, state.players.length);
}

function toMenu(message?: string) {
  if (tutorial) { tutorial.destroy(); tutorial = null; afterTutorial = null; markTutorialSeen('skipped'); }
  practiceEnded();
  cancelLoading();
  mode = 'lobby';
  setPlaying(false);
  lobby = menu(message);
  // A join link opened in this tab while you were in the Firing Range or tutorial: offer it now, don't drop it.
  if (!message && roomFromHash() && !BOT) showInvite();
}

function endOnline(message?: string) {
  cancelLoading();
  leaveOnline();
  matchLive = false;
  analytics.setRoom(null);
  mode = 'lobby';
  setPlaying(false);
  roomId = null;
  history.replaceState(null, '', location.pathname + location.search);
  lobby = menu(message);
}

// ---------------------------------------------------------------- matches

/** Each seat's photo: a person's own, none for a bot. */
const photosFor = (s: MatchSetup) => s.slots.map((x) => (x.bot ? null : photos?.get(x.owner) ?? null));

/** `resume`: rejoining a running match from the host's state (see acceptRejoin). */
function startOnline(s: MatchSetup, resume?: { state: GameState; takeovers: Takeover[] }) {
  if (!mesh) return;
  setup = s;
  savedConfig = { ...config };
  Object.assign(config, s.config);
  // In a match a bot seat reads "Name (bot)" everywhere: over its head, the score bar, the feed and the results.
  names = s.slots.map((x) => (x.bot ? `${x.name} (bot)` : x.name));
  // A team match dresses each team in its color (Red, Blue, Green) so you can tell friend from foe.
  setPlayerSkins(s.slots.map((x) => cleanSkin(x.skin)));
  setPlayerColors(s.slots.map((x, i) => PALETTE[teamsOn(s.rules) ? TEAM_COLOR[s.rules.team![i]] ?? x.color : x.color]?.hex ?? PALETTE[0].hex));
  matchSeed = s.seed;
  state = resume?.state ?? createGame({ seed: s.seed, players: s.slots.length, rules: s.rules });
  // With three or more people, one bad connection shouldn't hold everyone up: the host swaps them for a bot.
  const humans = new Set(s.slots.filter((x) => !x.bot).map((x) => x.owner)).size;
  const delay = FIXED_DELAY === null ? { inputDelay: 2, maxInputDelay: 4, maxSelfDelay: 7 } : { inputDelay: FIXED_DELAY, maxInputDelay: FIXED_DELAY, maxSelfDelay: FIXED_DELAY };
  tookOverFrom = null;
  session = new RollbackSession(state, { self: s.self, host: s.host, owners: s.slots.map((x) => x.owner), local: s.local, bots: s.slots.map((x) => !!x.bot) }, mesh, config,
    { ...delay, dropLaggers: humans >= 3, dropAfterSilence: 5, dropAfterAway: 10, ...(resume ? { resume: { takeovers: resume.takeovers } } : {}) });
  // The highlight recorder reads each frame's inputs once every player's are in (and drops them, unless ?debug).
  session.history = new Map();
  // A rejoin records from the state it came back into.
  recorder = BOT ? null : new MatchRecorder(s.seed, s.slots.length, s.rules, config, resume?.state);
  brains = new Map(s.slots.map((x, i) => [i, x] as const).filter(([, x]) => x.bot && x.owner === s.self).map(([i, x]) => [i, new BotBrain(x.bot!)]));
  if (BOT || SELFPLAY) brains.set(s.local, new BotBrain(levelOf(params.get(BOT ? 'bot' : 'selfplay'))));
  const sess = session;
  seatBot = s.slots.map((_, i) => sess.isBot(i));
  seatHolder = s.slots.map((_, i) => sess.holder(i));
  alone = null;
  desyncReported = false;
  matchLive = false;
  labels = names.map((n, i) => (seatBot[i] && !s.slots[i].bot ? `${n} (bot)` : n));
  slotPhotos = photosFor(s);
  prev = state.players.map((p) => ({ x: p.x, z: p.z }));
  offsets.forEach((o) => { o.x = 0; o.z = 0; });
  mode = 'online';
  setPlaying(true);
  tuning?.hide();
  hud.hideJoin();
  handleEvents(state.events);
  beginLoading(...loadingText());
}

// ---------------------------------------------------------------- practice sandbox

/**
 * Practice is a sandbox: you plus up to three targets (dummies or bots) you add and remove
 * from the panel on the left, with no rounds. The panel's options are remembered in this browser.
 */
interface SandboxOptions { map: string; dummyHp: number; youTakeDamage: boolean; targetsTakeDamage: boolean; botsFight: 'you' | 'all'; botLevel: BotLevel; speed: number; collapsed: boolean; cam: CamTune; camV?: number }
const SANDBOX_KEY = 'snipefight:sandbox';
/** What the production sandbox keeps from the saved options (the rest are dev tools and stay at their defaults). */
const PROD_SANDBOX_KEYS = ['botLevel', 'collapsed', 'map', 'dummyHp'] as const;
const sb: SandboxOptions = (() => {
  const d: SandboxOptions = { map: 'yard', dummyHp: DUMMY_HP_DEFAULT, youTakeDamage: true, targetsTakeDamage: true, botsFight: 'you', botLevel: settings.botLevel, speed: 1, collapsed: TOUCH, cam: { ...DEFAULT_CAM } };
  try {
    const saved = JSON.parse(localStorage.getItem(SANDBOX_KEY) ?? '{}');
    if (!DEV_TOOLS) { for (const k of PROD_SANDBOX_KEYS) if (k in saved) (d as unknown as Record<string, unknown>)[k] = saved[k]; return d; }
    const o = { ...d, ...saved }; // Camera test values saved before the current live camera (camV 3: 35 degrees, plain mouse aim) start over.
    o.cam = o.camV === 3 ? { ...DEFAULT_CAM, ...o.cam } : { ...DEFAULT_CAM }; o.camV = 3; return o;
  } catch { return d; }
})();
const saveSandbox = () => {
  try {
    // Production writes only its own options, so a visit to it never resets the dev build's sandbox
    // (both builds share this browser storage on snipefight.com).
    const out = DEV_TOOLS ? sb : { ...JSON.parse(localStorage.getItem(SANDBOX_KEY) ?? '{}'), ...Object.fromEntries(PROD_SANDBOX_KEYS.map((k) => [k, sb[k]])) };
    localStorage.setItem(SANDBOX_KEY, JSON.stringify(out));
  } catch { /* not saved */ }
};
/** Per slot: what each player in the sandbox is. Slot 0 is you. */
let sbSlots: { bot: boolean; mode: DummyMode; color: number }[] = [];
let aimPoint = { x: 0, z: 0 }; // where a new target spawns: the cursor, or ahead of you on a controller
let sandboxFreeing = false; // Tab let go of the mouse on purpose: don't open the Esc menu
const sandboxPanel = new SandboxPanel(document.body, sandboxAction, (t) => { sb.cam = { ...sb.cam, ...t }; saveSandbox(); });

/** Anonymous stats for a solo Practice visit: when it starts, and how long it lasted when it ends. */
function practiceStarted(kind: string, map: string) {
  practiceEnded();
  practice = { kind, map, t0: performance.now() };
  track('practice_started', { kind, map });
}
function practiceEnded() {
  if (!practice) return;
  const st = state.stats;
  track('practice_ended', { kind: practice.kind, map: practice.map, secs: Math.round((performance.now() - practice.t0) / 1000), shots: st?.shots[0] ?? 0, hits: st?.hits[0] ?? 0, kills: st?.kills[0] ?? 0 });
  practice = null;
}

function startPractice(tutorialMap = false) {
  leaveOnline();
  devSelfBot = false;
  analytics.setRoom(null);
  if (!tutorialMap && tutorial) { tutorial.destroy(); tutorial = null; afterTutorial = null; } // picked another map mid-tutorial
  if (!MAPS[sb.map] || sb.map === 'table' || sb.map === 'range') sb.map = 'yard'; // the Firing Range map is 'yard'
  const map = tutorialMap ? 'yard' : sb.map; // the tutorial is always on the Firing Range map
  state = createSandbox((Math.random() * 2 ** 31) | 0, undefined, PARKED, map); // test power-ups (FPS Railgun): parked (devTools.ts)
  const home = state.arena.spawns[0];
  aimPoint = { x: home.x + 10, z: home.z + 5 }; // until the cursor moves in the game: open ground in front of you
  if (![1, 2, 3].includes(sb.dummyHp)) sb.dummyHp = DUMMY_HP_DEFAULT;
  applySandboxRules();
  for (const p of state.players) if (p.dummy) p.hp = sb.dummyHp; // the first dummy was made before the panel's pick was known
  sbSlots = [{ bot: false, mode: 'still', color: myColor }, { bot: false, mode: 'still', color: freeColor([myColor]) }];
  brains = new Map();
  sandboxChanged();
  prev = state.players.map((p) => ({ x: p.x, z: p.z }));
  slotPhotos = [myPhoto];
  mode = 'practice';
  setPlaying(true);
  hud.hideJoin();
  handleEvents(state.events);
  practiceStarted(tutorialMap ? 'tutorial' : 'sandbox', map);
  beginLoading(...loadingText(), tutorialMap ? undefined : rangeHint);
}

// No grey sub line (yusef 2026-12-13): the panel's own header already says "Tab to click".
const rangeHint = () => hud.flash('FIRING RANGE', '', 1.6);

// ---------------------------------------------------------------- tutorial

/** The tutorial running now (on the Firing Range), and what to do once it's done or skipped. */
let tutorial: Tutorial | null = null;
let afterTutorial: (() => void) | null = null;
let tutorialCarded = false; // a tutorial card was up last frame

const RICOCHET_RULES: Record<string, number> = { mirror: 0, screen: 1, right: 2, straight: 3, snap45: 4, bend: 5 };
const ricochetBendDefault = config.ricochetBendDeg;
/** What the tutorial can do on the Firing Range (src/tutorial.ts). */
const tutorialWorld: TutorialWorld = {
  get state() { return state; },
  get tiers() { return [config.hotKills1, config.hotKills2, config.hotKills3] as const; },
  lockTarget: () => lockHook.lock.target,
  clearTargets: () => { while (state.players.length > 1) removeTarget(state.players.length - 1); },
  addDummy: (at, m) => {
    aimPoint = at;
    const before = state.players.length;
    spawnTarget(false);
    if (state.players.length === before) return null;
    sbSlots[before].mode = m;
    return before;
  },
  assistRicochet: (on) => {
    // Bend a roughly right bounce onto the dummy (Config rule 5, 55 deg); off: back to the Settings pick.
    config.ricochetRule = on ? 5 : RICOCHET_RULES[settings.ricochetRule] ?? 0;
    config.ricochetBendDeg = on ? 55 : ricochetBendDefault;
  },
  setDummyMode: (slot, m) => { const t = sbSlots[slot]; if (t && !t.bot) t.mode = m; },
  addBots: (spots) => {
    for (const at of spots) {
      aimPoint = at;
      const slot = state.players.length;
      spawnTarget(true);
      if (state.players.length > slot) brains.set(slot, new BotBrain('noob'));
    }
  },
  setPickups: (list) => {
    state.pickups = list.map((k, i) => {
      const spot = { x: k.x, z: k.z };
      resolveCircle(state.arena, spot, 0.8);
      return { id: state.nextPickupId + i, kind: k.kind, x: spot.x, z: spot.z, life: 0, pad: false, cooldown: 0 };
    });
    state.nextPickupId += list.length;
  },
};

/** The first-time tutorial (src/tutorial.ts) on the Firing Range. `then` runs after it (default: stay and keep practicing). */
function startTutorial(then?: () => void) {
  tutorial?.destroy();
  afterTutorial = then ?? null;
  track('tutorial_started', { first: !tutorialSeen(), mobile: TOUCH });
  tutorial = new Tutorial(tutorialWorld, TOUCH, (done, step) => {
    tutorial = null;
    markTutorialSeen(done ? 'done' : 'skipped');
    track('tutorial_ended', { done, step });
    const next = afterTutorial;
    afterTutorial = null;
    menuOpen = false;
    if (next) { practiceEnded(); next(); }
    else {
      // The Firing Range carries on as a normal one: a fresh range (pop-up targets, test pads, the dummy), not the
      // tutorial's leftovers (its one-shot bots, no targets, the streak it was teaching).
      startPractice(true);
      rangeHint(); // its panel comes back
    }
  });
  startPractice(true);
  // The tutorial's own rules: everyone takes damage, dummies and bots go down in one shot, no pop-up targets.
  if (state.sandbox) {
    Object.assign(state.sandbox, { youTakeDamage: true, targetsTakeDamage: true, dummyHp: 1, botHp: 1, targets: [] });
    for (const p of state.players) if (p.id > 0) p.hp = 1;
  }
  tutorial.start();
}

/** Pool Brawl practice: you against a bot on the pool table, a full 3 minute match (offline). */
function startPoolPractice() {
  leaveOnline();
  practiceStarted('pool', 'table');
  state = createGame({ seed: (Math.random() * 2 ** 31) | 0, players: 2, rules: { mode: 'pool', hp: 3, minutes: 3 } });
  sbSlots = [{ bot: false, mode: 'still', color: myColor }, { bot: true, mode: 'still', color: freeColor([myColor]) }];
  brains = new Map([[1, new BotBrain(sb.botLevel)]]);
  sandboxChanged();
  prev = state.players.map((p) => ({ x: p.x, z: p.z }));
  slotPhotos = [myPhoto];
  mode = 'practice';
  setPlaying(true);
  hud.hideJoin();
  handleEvents(state.events);
  beginLoading(...loadingText());
}

/** 8-Ball practice: you against a bot at the pool table, one rack (offline). */
function startEightPractice() {
  leaveOnline();
  practiceStarted('eight', 'table');
  state = createGame({ seed: (Math.random() * 2 ** 31) | 0, players: 2, rules: { mode: 'eight', hp: 3, minutes: 1 } });
  sbSlots = [{ bot: false, mode: 'still', color: myColor }, { bot: true, mode: 'still', color: freeColor([myColor]) }];
  brains = new Map([[1, new BotBrain(sb.botLevel)]]);
  sandboxChanged();
  prev = state.players.map((p) => ({ x: p.x, z: p.z }));
  slotPhotos = [myPhoto];
  mode = 'practice';
  setPlaying(true);
  hud.hideJoin();
  handleEvents(state.events);
  beginLoading(...loadingText());
}

function applySandboxRules() {
  if (!state.sandbox) return;
  state.sandbox.youTakeDamage = sb.youTakeDamage;
  state.sandbox.targetsTakeDamage = sb.targetsTakeDamage;
  state.sandbox.dummyHp = sb.dummyHp;
}

/** Labels, colors and bot brains follow the slots after a target is added or removed. */
function sandboxChanged() {
  const count = (bot: boolean) => sbSlots.filter((t, i) => i > 0 && t.bot === bot).length;
  const seen = { dummy: 0, bot: 0 };
  labels = sbSlots.map((t, i) => {
    if (i === 0) return 'YOU';
    const kind = t.bot ? 'bot' : 'dummy';
    seen[kind]++;
    return `${kind.toUpperCase()}${count(t.bot) > 1 ? ` ${seen[kind]}` : ''}`;
  });
  names = [...labels];
  setPlayerColors(sbSlots.map((t) => PALETTE[t.color].hex));
  setPlayerSkins(sbSlots.map((_, i) => (i === 0 ? mySkin : DEFAULT_SKIN))); // you wear yours; dummies and bots the default
}

function spawnTarget(bot: boolean) {
  if (mode !== 'practice') return;
  const slot = addPlayer(state, aimPoint, !bot);
  if (slot === null) return;
  sbSlots.push({ bot, mode: 'still', color: freeColor(sbSlots.map((t) => t.color)) });
  if (bot) brains.set(slot, new BotBrain(sb.botLevel));
  prev = state.players.map((p) => ({ x: p.x, z: p.z }));
  sandboxChanged();
}

function removeTarget(slot: number) {
  if (!removePlayer(state, slot)) return;
  sbSlots.splice(slot, 1);
  // Brains move down with their players.
  const next = new Map<number, BotBrain>();
  for (const [i, b] of brains) if (i !== slot) next.set(i > slot ? i - 1 : i, b);
  brains = next;
  prev = state.players.map((p) => ({ x: p.x, z: p.z }));
  sandboxChanged();
}

/** Sandbox actions the production build has: targets, bot skill and the panel itself. */
const PROD_SANDBOX_ACTIONS = new Set(['dummy', 'bot', 'remove', 'removeLast', 'clear', 'mode', 'level', 'collapse', 'map', 'dummyHp']);

function sandboxAction(a: string) {
  if (mode !== 'practice' || !state.sandbox) return;
  const [what, arg] = a.split(':');
  if (what === 'dummy') spawnTarget(false);
  else if (what === 'bot') spawnTarget(true);
  else if (what === 'remove') removeTarget(Number(arg));
  else if (what === 'removeLast') removeTarget(state.players.length - 1);
  else if (what === 'clear') while (state.players.length > 1) removeTarget(state.players.length - 1);
  else if (what === 'mode') { const t = sbSlots[Number(arg)]; if (t && !t.bot) t.mode = DUMMY_MODES[(DUMMY_MODES.indexOf(t.mode) + 1) % DUMMY_MODES.length]; }
  else if (what === 'map') {
    const list = PRACTICE_MAPS.map((m) => m.id);
    // The map button opens a grid of every map to jump straight to one (yusef 2026-12-06; was ‹ › cycling).
    if (arg === 'open') {
      openMapGrid(list, state.arena.map ?? sb.map, (id) => sandboxAction(`map:${id}`),
        () => document.querySelector<HTMLElement>('.sandbox .map-row')?.focus({ preventScroll: true }));
      return;
    }
    // Practice on another map: start over there (the targets go; it's a new field).
    const i = Math.max(0, list.indexOf(sb.map));
    sb.map = list.includes(arg) ? arg : list[(i + (arg === 'prev' ? -1 : 1) + list.length) % list.length];
    saveSandbox();
    startPractice();
    return;
  }
  else if (!DEV_TOOLS && !PROD_SANDBOX_ACTIONS.has(what)) return; // the rest of the panel is a dev tool
  else if (what === 'youDmg') sb.youTakeDamage = !sb.youTakeDamage;
  else if (what === 'targetDmg') sb.targetsTakeDamage = !sb.targetsTakeDamage;
  else if (what === 'fight' && (arg === 'you' || arg === 'all')) sb.botsFight = arg;
  else if (what === 'dummyHp' && [1, 2, 3].includes(Number(arg))) {
    sb.dummyHp = Number(arg);
    // Standing dummies take the new health right away (topped up or cut down).
    for (const p of state.players) if (p.dummy && p.hp > 0) p.hp = sb.dummyHp;
  }
  else if (what === 'level' && BOT_LEVELS.includes(arg as BotLevel)) {
    sb.botLevel = arg as BotLevel;
    for (const i of brains.keys()) brains.set(i, new BotBrain(sb.botLevel));
  } else if (what === 'speed') sb.speed = SPEEDS[(SPEEDS.indexOf(sb.speed) + 1) % SPEEDS.length] ?? 1;
  else if (what === 'killMe') killPlayer(state, 0, config);
  else if (what === 'reset') { resetSandbox(state); prev = state.players.map((p) => ({ x: p.x, z: p.z })); }
  else if (what === 'collapse') sb.collapsed = !sb.collapsed;
  applySandboxRules();
  saveSandbox();
}

/** Inputs for the sandbox's dummies and bots this tick. */
const patrolDir = new Map<number, number>(), patrolLast = new Map<number, number>();
function sandboxCommand(i: number): Command {
  const p = state.players[i];
  const you = state.players[0];
  const scripted = import.meta.env.DEV ? devTargetCmds[i] : undefined;
  if (scripted) return { ...emptyCommand(), ...scripted };
  if (SELFPLAY && i === 0 && !brains.has(0)) brains.set(0, new BotBrain(levelOf(params.get('selfplay'))));
  const brain = brains.get(i);
  if (brain) {
    // "Only you": the bot doesn't see the other targets, so it never picks them.
    const view = sb.botsFight === 'all' || tutorial || devSelfBot || i === 0 ? state : { ...state, players: state.players.map((q) => (q.id === 0 || q.id === i ? q : { ...q, hp: 0 })) };
    return brain.think(view, i, config);
  }
  const c = emptyCommand();
  const m = sbSlots[i]?.mode ?? 'still';
  const dx = you.x - p.x, dz = you.z - p.z;
  if (m === 'strafe' || m === 'both') {
    // Side to side across your line of fire, turning every 1.2 s.
    const d = Math.hypot(dx, dz) || 1;
    const dir = Math.floor((state.tick + i * 29) / secToTicks(1.2)) % 2 ? 1 : -1;
    c.moveX = (-dz / d) * dir; c.moveZ = (dx / d) * dir;
  }
  if (m === 'patrol') {
    // Back and forth across the range (along z), 4 m either side of where it was put, turning at the ends
    // or when something stops it. It never reacts to you or to a wire: it walks its line.
    const home = state.arena.spawns[i] ?? p;
    const lim = state.arena.depth / 2 - 1.2;
    const lo = Math.max(-lim, home.z - 4), hi = Math.min(lim, home.z + 4);
    let dir = patrolDir.get(i) ?? 1;
    const last = patrolLast.get(i);
    const stuck = last !== undefined && p.hp > 0 && p.stunTicks <= 0 && Math.abs(p.z - last) < 0.005;
    if (p.z >= hi) dir = -1; else if (p.z <= lo) dir = 1; else if (stuck) dir = -dir;
    patrolDir.set(i, dir); patrolLast.set(i, p.z);
    c.moveZ = dir;
    c.aimActive = true; c.aim = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
  }
  if ((m === 'shoot' || m === 'both') && you.hp > 0) {
    // Focuses on you (the laser shows it coming) and fires after 0.7 s.
    c.aimActive = true;
    c.aim = Math.atan2(dz, dx);
    c.ads = true;
    c.fire = p.ads && p.adsTicks > secToTicks(0.7) && p.boltTicks === 0 && state.tick % 2 === 0;
  }
  return c;
}

function sandboxView(): SandboxView | null {
  if (mode !== 'practice' || !state.sandbox || BOT || menuOpen || settingsUi.open || renderer.firstPerson || tutorial) return null;
  const st = state.stats;
  return {
    targets: sbSlots.slice(1).map((t, k) => ({ label: labels[k + 1], color: PALETTE[t.color].hex, bot: t.bot, mode: t.mode, down: state.players[k + 1]?.hp <= 0 })),
    full: state.players.length >= MAX_PLAYERS,
    youTakeDamage: sb.youTakeDamage, targetsTakeDamage: sb.targetsTakeDamage, botsFight: sb.botsFight, dummyHp: sb.dummyHp, botLevel: sb.botLevel, speed: sb.speed,
    stats: { shots: st.shots[0], hits: st.hits[0], charged: st.charged[0], longest: st.longest[0] },
    map: MAPS[state.arena.map ?? 'yard']?.name ?? 'Arena', mapId: state.arena.map ?? 'yard',
    free: !kbm.locked, collapsed: sb.collapsed, cam: DEV_TOOLS ? sb.cam : undefined, dev: DEV_TOOLS,
  };
}

const SANDBOX_KEYS: Record<string, string> = { Digit1: 'dummy', Digit2: 'bot', Digit3: 'removeLast', KeyH: 'collapse', ...(DEV_TOOLS ? { Digit4: 'youDmg', Digit5: 'targetDmg', Digit6: 'speed', Digit9: 'killMe', Digit0: 'reset' } : {}) };
window.addEventListener('keydown', (e) => {
  if (mode !== 'practice' || !state.sandbox || menuOpen || settingsUi.open || e.repeat) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
  if (tutorial) return; // no panel keys mid-tutorial
  if (e.code === 'Tab') {
    // Tab lets go of the mouse to click the panel, and takes it back.
    e.preventDefault();
    if (kbm.locked) { sandboxFreeing = true; document.exitPointerLock?.(); } else kbm.capture();
    return;
  }
  const a = SANDBOX_KEYS[e.code];
  if (a) { e.preventDefault(); sandboxAction(a); }
});

const tag = (i: number) => `<b style="--c:#${PLAYER_COLORS[i].toString(16).padStart(6, '0')}">${escapeHtml(labels[i] ?? names[i] ?? '')}</b>`;

const earSpot = new Vector3();
/** Where the sounds are heard from: pan by screen position, falloff by distance from you. */
function audioView(): AudioView {
  const me = WATCH ? -1 : mode === 'online' && session ? session.local : 0;
  const you = me >= 0 ? state.players[me] : undefined;
  return {
    me,
    pos: (i) => { const p = state.players[i]; return p ? { x: p.x, z: p.z } : null; },
    place: (x, z) => {
      earSpot.set(x, AIM_HEIGHT, z).project(renderer.camera);
      return placement(earSpot.x, earSpot.y, you ? Math.hypot(x - you.x, z - you.z) : null);
    },
    mine: (i) => i === me || (me >= 0 && allies(state, i, me)),
    seriesDone: !!state.series?.done,
  };
}

function handleEvents(events: SimEvent[]) {
  if (BOT && !WATCH) return; // the bot tab draws and plays nothing
  renderer.onEvents(events, state);
  sfx.play(events, audioView());
  const ffa = state.players.length > 2 && !state.sandbox;
  const pool = !!state.pool;
  const blitz = !!state.blitz && !pool;
  const mine = BOT ? -2 : mode === 'online' && session ? session.local : 0;
  for (const e of events) {
    // Hit and kill confirms at the target, for the shooter only (yusef 2026-12-13: Titanfall 2 / CoD hitmarkers).
    if (e.type === 'hit' && e.by === mine && e.player !== mine) { const o = state.players[e.player]; if (o) hud.hitMarker(o.x, o.z, e.player, o.hp <= 0); } // (the Firing Range sends no 'eliminated')
    if (e.type === 'eliminated' && e.by === mine && e.player !== mine) { const o = state.players[e.player]; if (o) hud.hitMarker(o.x, o.z, e.player, true); }
    if (e.type === 'roundStart' && state.eight) hud.flash('8-BALL', `${names[state.eight.turn]?.toUpperCase()} BREAKS · YOUR BULLET IS THE CUE`, 2.2);
    else if (e.type === 'roundStart' && pool) hud.flash('POOL BRAWL', 'SINK YOUR BALLS · ONE SHOT KILLS', 2);
    else if (e.type === 'roundStart' && state.series) hud.flash(`GAME ${state.series.game + 1}`, '', 1.8); // no grey sub line: it flashed by too fast to read (yusef 2026-12-12)
    else if (e.type === 'roundStart') hud.flash(blitz ? 'BLITZ' : `ROUND ${e.round}`, '', blitz ? 1.6 : 0.9);
    if (e.type === 'potted' && e.owner >= 0) hud.feed(`${tag(e.owner)} +1 · ball ${e.ball} sunk${e.by >= 0 && e.by !== e.owner ? ` by ${tag(e.by)}` : ''}`);
    if (e.type === 'potted' && e.owner < 0) hud.feed(e.foul ? `${e.by >= 0 ? tag(e.by) : 'Someone'} sank the 8 too early · −1, it comes back` : `${tag(e.by)} sank the 8!`, 4);
    if (e.type === 'pocketed') hud.feed(e.by !== e.player ? `${tag(e.by)} +1 · knocked ${tag(e.player)} into a pocket` : `${tag(e.player)} fell into a pocket`);
    if (e.type === 'eightLive') hud.flash(`${names[e.player]?.toUpperCase()} IS ON THE 8`, 'ALL THEIR BALLS ARE DOWN · SINK THE 8 TO WIN', 2.2);
    if (e.type === 'eightTurn') {
      const me = mode === 'online' && session ? session.local : 0;
      const who = e.player === me ? 'YOUR SHOT' : `${names[e.player]?.toUpperCase()}'S SHOT`;
      if (e.foul) hud.flash(`FOUL · ${FOUL_TEXT[e.foul]}`, `${who} · 2 SHOTS`, 2);
      else if (e.again) hud.flash(e.visits > 1 ? 'SHOOT AGAIN' : who, e.visits > 1 ? '' : 'SHOOT AGAIN', 1.1);
      else hud.flash(who, '', 1.1);
    }
    if (e.type === 'eightGroups') {
      const team = state.players.filter((p) => p.id % 2 === e.team).map((p) => names[p.id]).join(' & ');
      hud.feed(`<b>${escapeHtml(team)}</b> ${e.group === 1 ? 'take SOLIDS' : 'take STRIPES'}`, 4);
    }
    if (e.type === 'eightWin') hud.feed(EIGHT_WIN_TEXT[e.how], 5);
    if (e.type === 'countdown' && e.secondsLeft === 0 && mode === 'online' && state.beast?.phase !== 3) matchStats('start'); // not the restart after the Experiment
    if (e.type === 'matchWon' && mode === 'online') matchStats('won', e.player);
    if (e.type === 'countdown' && e.secondsLeft === 0) {
      // FIGHT: the match music starts now. HP rounds carry on with the same track; each Blitz game starts the next one.
      const game = state.series?.game ?? 0;
      if (!musicCue || musicCue.game !== game) musicCue = { track: (state.seed >>> 0) + game, game, id: ++musicCues };
    }
    // 3-2-1 SNIPE! (yusef 2026-12-05; was FIGHT). After the Experiment dies: "The fight continues in" 3-2-1 SNIPE!
    const resuming = state.beast?.phase === 3 && e.type === 'countdown' && e.secondsLeft > 0;
    if (e.type === 'countdown') hud.flash(e.secondsLeft === 0 ? (state.eight ? 'BREAK' : 'SNIPE!') : String(e.secondsLeft), resuming ? 'The fight continues in' : '', e.secondsLeft === 0 ? 0.6 : 0.9, undefined, resuming);
    // Practice names the colors ("ORANGE WINS"); online uses the players' names.
    // A team match names the team ("RED TEAM WINS").
    const teams = teamsOn(state.rules);
    const who = ('player' in e ? e.player : 0) as number;
    const winner = teams && (e.type === 'roundWon' || e.type === 'matchWon') ? `${TEAM_NAMES[sideOf(state, who)]?.toUpperCase()} TEAM` : names[who]?.toUpperCase();
    if (e.type === 'eliminated' && (ffa || blitz)) hud.feed(e.by === e.player ? `${tag(e.player)} ${envDeathLine(e.cause)}${blitz ? ' (−1)' : ''}` : `${tag(e.by)} eliminated ${tag(e.player)}`);
    if (e.type === 'overtime') hud.flash('OVERTIME', pool ? 'TIED ON POINTS · NEXT POINT WINS' : '', 2.2);
    if (e.type === 'roundWon') hud.flash(`${winner} WINS`, '', 2);
    if (e.type === 'matchWon' && state.eight) hud.flash(`${winner} WINS THE RACK`, '', 2.8);
    else if (e.type === 'matchWon' && state.series) hud.flash(`${winner} WINS GAME ${state.series.game + 1}`, '', 2.4); // the standings follow
    else if (e.type === 'matchWon') hud.flash(`${winner} WINS THE MATCH`, pool && !state.blitz?.overtime && !e.timeUp ? 'SANK THE 8' : '', 2.8); // the results card follows
  }
}

/**
 * Anonymous stats for an online match: match_started on the first FIGHT, game_finished after each
 * Blitz game, match_finished on the final results. Only this player's own numbers are sent.
 */
function matchStats(what: 'start' | 'won', winner = 0) {
  if (!session || !setup) return;
  const now = performance.now();
  const sr = state.series;
  const me = session.local;
  if (what === 'start') {
    gameT0 = now;
    if (matchLive) return; // the next Blitz game or HP round of the same match
    matchLive = true;
    matchT0 = now;
    const humans = new Set(setup.slots.filter((x) => !x.bot).map((x) => x.owner)).size;
    track('match_started', { mode: state.rules.mode, map: state.arena.map ?? '', humans, bots: setup.slots.length - humans, teams: state.rules.teams ?? 0, players: setup.slots.length });
    return;
  }
  const mine = sideOf(state, me);
  const pick = (st: { kills: number[]; deaths: number[]; shots: number[]; hits: number[] }) => ({ kills: st.kills[me] ?? 0, deaths: st.deaths[me] ?? 0, shots: st.shots[me] ?? 0, hits: st.hits[me] ?? 0 });
  if (sr) track('game_finished', { game: sr.game + 1, map: state.arena.map ?? '', outcome: sideOf(state, winner) === mine ? 'win' : 'loss', secs: Math.round((now - gameT0) / 1000), ...pick(state.stats) });
  if (sr && !sr.done) return;
  // A Blitz match ends on 3 game wins (or the last map): the most game wins takes it.
  const champ = sr ? sr.wins.reduce((a, w, i) => (w > sr.wins[a] ? i : a), winner) : winner;
  const humans = new Set(setup.slots.filter((x) => !x.bot).map((x) => x.owner)).size;
  track('match_finished', { mode: state.rules.mode, outcome: sideOf(state, champ) === mine ? 'win' : 'loss', games: sr ? sr.winners.length : state.round, secs: Math.round((now - matchT0) / 1000), humans, ...pick(sr ? sr.totals : state.stats) });
  matchLive = false;
  analytics.soon();
}

const FOUL_TEXT: Record<EightFoul, string> = {
  scratch: 'SCRATCH', miss: 'MISSED EVERY BALL', noHit: 'HIT NOTHING', wrongFirst: 'WRONG BALL FIRST', objectFirst: 'SHOT THE WRONG BALL', time: 'OUT OF TIME',
};
const EIGHT_WIN_TEXT: Record<EightWin, string> = {
  eight: 'The 8 goes down. Rack over!', golden: 'GOLDEN BREAK: the 8 on the break!', eightEarly: 'The 8 went down early: that loses the rack', eightFoul: 'The 8 went down on a foul: that loses the rack',
};

/** Input for a bot seat this browser plays (a host-run bot, or a dropped player on the host). */
function botCommand(slot: number, s: GameState): Command {
  let b = brains.get(slot);
  if (!b) { b = new BotBrain(setup?.slots[slot]?.bot ?? settings.botLevel); brains.set(slot, b); }
  return b.think(s, slot, config);
}

/** Give the highlight recorder every frame that can't change any more (all inputs confirmed). */
function feedRecorder(sess: RollbackSession) {
  const h = sess.history;
  if (!h) return;
  if (!recorder) { if (!params.has('debug')) h.clear(); return; }
  const to = sess.settledFrame;
  while (recorder.nextFrame < to) {
    const f = recorder.nextFrame;
    const cmds = h.get(f);
    if (!cmds) break;
    recorder.feed(cmds);
    if (!params.has('debug')) h.delete(f);
  }
}

/** The final results are up: add the match to your career and start the highlight reel. */
function startPostMatch(rec: MatchRecording) {
  if (!session || !setup) return;
  const me = session.local;
  const bots = setup.slots.map((x) => !!x.bot);
  const summary = summarizeMatch(state, me, names, bots, rec.kills);
  const career = CAREER_STATS ? recordMatch(summary) : null; // career stats are dev only for now
  postMatch.start({ rec, me, names: [...names], light: TOUCH, summary, career, who: { name: names[me] ?? myName, color: PLAYER_COLORS[me], photo: myPhoto } });
}

/** Watch for players the host replaced with a bot, and for being replaced ourselves. */
function checkDrops() {
  if (!session) return;
  if (!desyncReported && session.stats.desyncFrame !== null) {
    desyncReported = true;
    track('desync', { frame: session.stats.desyncFrame, rtt: Math.round(session.stats.rttMs), players: setup?.slots.length ?? 0 });
  }
  if (session.stats.droppedSelf) {
    track('lag_drop', { who: 'self', rtt: Math.round(session.stats.rttMs), players: setup?.slots.length ?? 0, frame: session.frame });
    analytics.soon();
    rejoinMatch('Your connection dropped, so a bot took over your player.'); return; }
  // Seats changing hands: a player who left or lagged out (a bot takes over), or one who came back.
  for (let i = 0; i < seatBot.length; i++) {
    const bot = session.isBot(i), was = seatHolder[i];
    seatHolder[i] = session.holder(i);
    if (bot === seatBot[i]) continue;
    seatBot[i] = bot;
    if (setup?.slots[i]?.bot) continue; // a bot seat moving to a new host isn't news
    if (bot) {
      // The feed is for kills and players coming and going: a player who left on purpose says so.
      const left = gone.has(was);
      // The host reports each lag drop once (the dropped player reports their own side too).
      if (!left && session.isHost) track('lag_drop', { who: 'other', rtt: Math.round(session.stats.rttMs), players: setup?.slots.length ?? 0, frame: session.frame });
      if (!BOT) hud.feed(`${tag(i)} ${left ? 'left the match' : 'lost connection'}. A bot took over.`, 5);
      labels[i] = `${names[i]} (bot)`;
    } else {
      if (!BOT && i !== session.local) hud.feed(`${tag(i)} is back in the match.`, 4);
      labels[i] = names[i];
    }
  }
  if (alone && session.humanPeers().size >= 2) alone = null; // someone came back
  if (checkSilence()) return;
  if (alone && performance.now() - alone.since > REJOIN_WAIT_MS) { const who = alone.who; alone = null; giveUpWaiting(who); }
}

/**
 * Players we haven't heard from in a while. A match doesn't end over it any more: the host puts a bot in
 * a silent player's seat (they can rejoin with the link, and do so by themselves when their page wakes),
 * and a silent host is replaced by the next player. Returns true when this tab left the match.
 */
function checkSilence(): boolean {
  if (!session || !setup || BOT) return false;
  const sess = session;
  const now = performance.now();
  const f = sess.lastFreeze;
  if (f && f.ms >= SELF_FREEZE_MS && sess.humanPeers().size >= 2) {
    // Our page stopped long enough for the others to give up on us. Packets that queued up while we were
    // stopped arrive first; after that, anyone still playing with us is heard all the time. If nobody is,
    // they've moved on without us: rejoin.
    if (now - f.at < 3000) return false;
    sess.lastFreeze = null;
    if (sess.peerStats().every((p) => p.lastHeardMs > 1500)) { rejoinMatch('Your game was paused for a while, so the others played on.'); return true; }
  }
  const limit = (id: string) => (state.phase === 'matchEnd' ? RESULTS_SILENCE_MS : sess.isAway(id) ? AWAY_SILENCE_MS : SILENCE_MS);
  for (const p of sess.peerStats()) {
    if (p.lastHeardMs <= limit(p.id)) continue;
    if (sess.isHost) {
      const slot = setup.slots.findIndex((x, i) => !x.bot && sess.holder(i) === p.id);
      sess.dropSilent(p.id);
      if (sess.humanPeers().size < 2 && !alone) alone = { since: now, who: slot >= 0 ? names[slot] : 'A player' };
    } else if (p.id === sess.host) peerLeft(p.id); // everyone left picks the same new host
  }
  return false;
}

/**
 * We lost our place in the match (a bot took over, or the others moved on while our page was stopped).
 * The link to the others usually still works: ask the match host for our seat back over it, like opening
 * the link again. If nobody answers, open the link again for real (a fresh connection can take a while).
 * Not over and over: after a few, back to the menu.
 */
function rejoinMatch(why: string, botsToo = false) {
  const r = roomId, m = mesh;
  const now = performance.now();
  autoRejoins = autoRejoins.filter((t) => now - t < 120_000);
  if (!r || !m || (BOT && !botsToo) || autoRejoins.length >= 3) { endOnline(why); return; }
  autoRejoins.push(now);
  cancelLoading();
  matchLive = false;
  // Out of the match, but keep the connection (and the room link).
  alone = null;
  session?.stop(); session = null;
  setup = null; recorder = null; postMatchFor = null; postMatch.reset();
  gone.clear();
  if (savedConfig) { Object.assign(config, savedConfig); savedConfig = null; }
  mode = 'lobby';
  setPlaying(false);
  const status = `${why} Getting you back in…`;
  lobby = { kind: 'connecting', status, on: onLobby };
  const waiting = () => mesh === m && mode === 'lobby' && lobby.kind === 'connecting' && lobby.status === status;
  const t0 = performance.now();
  const ask = () => {
    if (!waiting()) return;
    if (performance.now() - t0 > 8000) { goOnline(r, false); lobby = { kind: 'connecting', status, on: onLobby }; return; }
    for (const p of m.peers()) m.sendReliable(p, { t: 'hello', v: PROTOCOL_VERSION, host: false, name: myName, color: myColor, skin: mySkin });
    setTimeout(ask, 1000);
  };
  ask();
}

// Esc frees the mouse (browser pointer lock) and opens the menu; Resume captures it again.
const leftMatch = (how: string) => {
  if (mode !== 'online' || !matchLive) return;
  track('match_left', { how, phase: state.phase, mode: state.rules.mode, game: state.series ? state.series.game + 1 : state.round, secs: Math.round((performance.now() - matchT0) / 1000) });
  matchLive = false;
};
const leaveMatch = () => { leftMatch('menu'); return mode === 'online' ? endOnline() : toMenu(); };
let wasLocked = false;
// Alt-tab (or any focus loss) also drops pointer lock. That isn't the player pressing Esc,
// so it doesn't open the menu: they just click back in to keep playing.
let blurAt = -1e9;
window.addEventListener('blur', () => { blurAt = performance.now(); });
document.addEventListener('pointerlockchange', () => {
  const lostFocus = !document.hasFocus() || document.hidden || performance.now() - blurAt < 500;
  if (kbm.locked) menuOpen = false;
  else if (wasLocked && mode !== 'lobby' && !lostFocus && !sandboxFreeing) menuOpen = true;
  sandboxFreeing = false;
  wasLocked = kbm.locked;
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && mode !== 'lobby' && !kbm.locked && !settingsUi.open) menuOpen = !menuOpen;
});
// ---------------------------------------------------------------- controller in the menus
/** The menu on top, for controller navigation (input/menuNav.ts); null while playing. */
function menuLayer(): Layer | null {
  const click = (sel: string, root: ParentNode = document) => () => root.querySelector<HTMLElement>(sel)?.click();
  if (loading || document.querySelector('.loading-screen.on')) return null;
  if (settingsUi.open) {
    return { root: document.querySelector<HTMLElement>('.settings-panel')!, back: click('.settings-x'), tabs: (by) => settingsUi.cycleTab(by) };
  }
  const named = document.querySelector<HTMLElement>('.name-dialog:not([hidden])');
  if (named) return { root: named, back: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) };
  const maps = document.querySelector<HTMLElement>('.map-picker:not([hidden])');
  if (maps) return { root: maps, back: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) };
  const colors = document.querySelector<HTMLElement>('.color-panel');
  if (colors && !colors.hidden) return { root: colors, back: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) };
  const wrap = document.querySelector<HTMLElement>('.lobby-wrap');
  if (wrap?.classList.contains('show-controls')) return { root: wrap.querySelector<HTMLElement>('.controls')!, back: click('.sheet-close', wrap) };
  const career = document.querySelector<HTMLElement>('.career-screen');
  if (career && !career.hidden) return { root: career, back: () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' })) };
  // B is only offered (and its hint only shown) where it does something (yusef 2026-12-06, ROG Ally: "B to go back
  // shows, but it doesn't work most of the time": the front screen and rooms showed it with nothing to go back to).
  const results = document.querySelector<HTMLElement>('.results');
  if (results && results.style.display !== 'none' && results.firstElementChild) {
    const open = results.querySelector<HTMLElement>('.choose-map[aria-expanded="true"]');
    return { root: results, back: open ? () => open.click() : undefined };
  }
  const pause = document.querySelector<HTMLElement>('.hud > .pause');
  if (pause && pause.style.display !== 'none' && pause.firstElementChild) return { root: pause, back: click('[data-id="resume"]', pause) };
  if (mode === 'lobby' && wrap && wrap.style.display !== 'none' && !wrap.classList.contains('intro-hold')) {
    // Back out of the join code box, an invite or a connection attempt; a room needs its Leave button pressed on purpose.
    const code = wrap.querySelector<HTMLElement>('.code-entry');
    const showcode = code && !code.hidden ? wrap.querySelector<HTMLElement>('[data-id="showcode"]') : null;
    const cancel = lobby.kind === 'invite' || lobby.kind === 'connecting' ? wrap.querySelector<HTMLElement>('[data-id="cancel"]') : null;
    const target = showcode ?? cancel;
    return { root: wrap, back: target ? () => target.click() : undefined };
  }
  return null;
}
/** Start on a controller: opens and closes the in-match menu (and closes Settings over it). */
function padStart() {
  if (mode === 'lobby' || BOT) return;
  if (state.phase === 'matchEnd' || state.phase === 'vote') return; // the results card: Start is the rematch (through the sim); the map vote
  if (settingsUi.open) { document.querySelector<HTMLElement>('.settings-x')?.click(); return; }
  menuOpen = !menuOpen;
  if (menuOpen && kbm.locked) { sandboxFreeing = true; document.exitPointerLock?.(); }
}
const menuNav = BOT ? null : new MenuNav({ layer: menuLayer, onStart: padStart });
// Android back button / gesture (src/nativeBack.ts): like B on a controller; in a match it opens / closes the pause
// menu; on the front screen it returns false and the app goes to the background. In a room it leaves the room, like
// its Leave button (yusef 2026-12-13; a controller's B still doesn't, so nobody leaves by accident).
if (!BOT) void startAndroidBack(() => {
  const layer = menuLayer();
  if (layer?.back) { layer.back(); return true; }
  if (mode !== 'lobby') { padStart(); return true; }
  if (lobby.kind === 'room') { onLobby('cancel'); return true; }
  return lobby.kind !== 'menu';
});
/** While a menu is up in a match, a controller drives the menu, not the player. */
function padInMenu(cmd: Command) {
  if (mode === 'lobby' || !(menuOpen || settingsUi.open) || input.active === kbm || input.active === touch) return;
  const e = emptyCommand();
  cmd.moveX = e.moveX; cmd.moveZ = e.moveZ; cmd.fire = e.fire; cmd.ads = e.ads; cmd.roll = e.roll; cmd.sprint = e.sprint;
}

function onResults(id: string) {
  if (id === 'leave') { leaveMatch(); return; }
  // A map vote: the mouse stays free for the vote card (capturing it here hid the cursor and aimed the player, yusef 2026-12-05).
  if (id.startsWith('map:')) { const i = MAP_IDS.indexOf(id.slice(4)); if (i >= 0) nextPick = 2 + i; return; }
  if (id === 'next') nextPick = 1;
  else { playAgain = true; track('play_again', { where: mode, mode: state.rules.mode }); }
  // This click is a user gesture, so the mouse can be captured again for the next match.
  kbm.lockEnabled = true;
  if (input.active === kbm) kbm.capture();
}

function onPause(id: string) {
  if (id === 'resume') { menuOpen = false; if (input.active === kbm) kbm.capture(); }
  else if (id === 'settings') settingsUi.show();
  else if (id === 'skip' && DEV_TOOLS) { nextPick = SKIP_GAME; menuOpen = false; if (input.active === kbm) kbm.capture(); }
  else if (id === 'skiptutorial') { tutorial?.skip(); menuOpen = false; if (input.active === kbm) kbm.capture(); }
  else if (id === 'leave') leaveMatch();
}

/**
 * How far out this player is pointing, for the Grenade Launcher (Command.aimDist): the mouse's
 * spot on the floor; on a stick or touch, the player the aim is locked onto, or as far as the
 * stick is pushed (the same distance the crosshair shows).
 */
function aimDistance(me: PlayerState, cmd: Command, s: GameState): number {
  const o = shotOrigin(me.x, me.z, cmd.aim);
  if (input.active === kbm) {
    const c = kbm.cursor;
    const w = c ? renderer.screenToFloor(c.x, c.y) : null;
    return w ? Math.hypot(w.x - o.x, w.z - o.z) : 8;
  }
  const t = lockHook.lock.target;
  const locked = t !== null && t !== me.id && !cmd.ads ? s.players[t] ?? lockHook.lock.pos : null; // (past the players: a Practice target)
  if (locked && (!('hp' in locked) || locked.hp > 0)) return Math.hypot(locked.x - o.x, locked.z - o.z);
  const push = input.active.aimPush ?? 0.55;
  // Grenade Launcher: a full push reaches the far corner of the map (it lobs anywhere on it).
  if (me.grenadeShots > 0) return STICK_NEAR + (Math.max(STICK_FAR, Math.hypot(s.arena.width, s.arena.depth)) - STICK_NEAR) * Math.min(1, Math.max(0, push));
  return stickDistance(push);
}

function tick() {
  // Controller Aim feel (F2, input/gamepad.ts padAim).
  padAim.style = settings.padAimStyle; padAim.speed = +settings.padAimSpeed || 150; padAim.curve = +settings.padAimCurve || 2; padAim.smooth = +settings.padAimSmooth;
  padSprint.edge = settings.padEdgeSprint === 'off' ? 0 : +settings.padEdgeSprint || 0.9;
  if (mode === 'online' && session) {
    const me = session.state.players[session.local];
    kbm.aimAtFloor = me.grenadeShots > 0;
    // While the tab is hidden the player can't see or steer: stand still (keys and pads can stick when focus leaves).
    const cmd = BOT || SELFPLAY ? botCommand(session.local, session.state) : document.hidden ? { ...emptyCommand(), aim: me.aim } : input.command(me);
    if (!BOT) padInMenu(cmd);
    if (!BOT) cmd.aimDist = aimDistance(me, cmd, session.state);
    if (!BOT) cmd.wait = holdForTurn(session.state);
    if (playAgain) { cmd.start = true; playAgain = false; }
    if (nextPick) { cmd.next = nextPick; nextPick = 0; }
    // A hosting bot calls the rematch a few seconds after the results, so a stress test keeps going (between Blitz games the next map starts by itself).
    if (BOT_HOST && !BOT_STAY && session.state.phase === 'matchEnd' && session.state.slowmoTicks === 0 && !(session.state.series && !session.state.series.done)) cmd.start = ++botResultsTicks > 5 * config.tickRate;
    else botResultsTicks = 0;
    input.endTick();
    const before = session.state.players.map((p) => ({ x: p.x, z: p.z }));
    const frameBefore = session.frame;
    const rollbacksBefore = session.stats.rollbacks;
    const sess = session;
    session.holdDrops = state.phase === 'matchEnd'; // the results: everyone's busy making a highlight reel
    const events = session.tick(cmd, (slot) => botCommand(slot, sess.state));
    state = session.state;
    feedRecorder(session);
    // A rollback can move a player between two rendered frames. Keep them
    // visually where they were and let the offset blend out.
    if (session.stats.rollbacks !== rollbacksBefore) {
      const from = session.frame > frameBefore ? session.prevPositions : state.players;
      from.forEach((p, i) => { offsets[i].x += before[i].x - p.x; offsets[i].z += before[i].z - p.z; });
    }
    prev = session.prevPositions;
    handleEvents(events);
    checkDrops();
    return;
  }
  if (mode === 'practice') {
    prev = state.players.map((p) => ({ x: p.x, z: p.z }));
    const me = state.players[0];
    kbm.aimAtFloor = me.grenadeShots > 0;
    const cmd = input.command(me);
    padInMenu(cmd);
    cmd.aimDist = aimDistance(me, cmd, state);
    fpsCommand(cmd, me);
    cmd.wait = holdForTurn(state);
    if (playAgain) { cmd.start = true; playAgain = false; }
    if (nextPick) { cmd.next = nextPick; nextPick = 0; }
    input.endTick();
    // Offline play pauses while the menu or Settings is open, or a phone is held in portrait behind the "turn your
    // phone" card (online can't: the others keep playing). A tutorial card under the menu can't be closed unseen
    // by the press that works the menu (Enter, a controller's Start).
    if (menuOpen || settingsUi.open || portrait?.matches) { tutorial?.holdPress(); return; }
    // A tutorial card is up: the game holds still until it's closed.
    if (tutorial?.frozen) { tutorial.frozenTick(cmd, 1 / config.tickRate); return; }
    // New targets spawn at the cursor (while the game has the mouse), or 8 m ahead on a controller.
    const cur = input.active === kbm && kbm.locked && kbm.cursor ? renderer.screenToWorld(kbm.cursor.x, kbm.cursor.y) : null;
    if (cur) aimPoint = { x: cur.x, z: cur.z };
    else if (input.active !== kbm) aimPoint = { x: me.x + Math.cos(me.aim) * 8, z: me.z + Math.sin(me.aim) * 8 };
    const ax = aimPoint.x - me.x, az = aimPoint.z - me.z, ad = Math.hypot(ax, az);
    if (ad < 2.5) aimPoint = ad > 0.01 ? { x: me.x + (ax / ad) * 2.5, z: me.z + (az / ad) * 2.5 } : { x: me.x + Math.cos(me.aim) * 2.5, z: me.z + Math.sin(me.aim) * 2.5 };
    if (import.meta.env.DEV && cmd.fire) devFireAims.push(cmd.aim); // stress tools read the aim each press went out with
    step(state, state.players.map((_, i) => (i === 0 && !devSelfBot && !(SELFPLAY && !tutorial) ? cmd : sandboxCommand(i))));
    if (import.meta.env.DEV) for (const e of state.events) if (e.type === 'shot' && e.player === 0) {
      const lt = lockHook.lock.target, q = lt !== null ? state.players[lt] : undefined, m = state.players[0];
      const lockErr = q ? Math.atan2(Math.sin(m.aim - aimThrough(m.x, m.z, q.x, q.z)), Math.cos(m.aim - aimThrough(m.x, m.z, q.x, q.z))) : null;
      devShots.push({ tick: state.tick, aimed: e.aimed, aim: m.aim, t: performance.now(), lockErr });
    }
    handleEvents(state.events);
    tutorial?.tick(state.players[0], cmd, state.events, 1 / config.tickRate);
    return;
  }
  // On the menus too: the Controls panel shows the scheme of whatever you last used (a stick, a key, a tap).
  input.pickActive();
  input.endTick();
}

function displayState(dt: number): { s: GameState; p: { x: number; z: number }[] } {
  const k = 1 - Math.exp(-dt / 0.06);
  for (const o of offsets) {
    o.x -= o.x * k; o.z -= o.z * k;
    if (Math.abs(o.x) > 3 || Math.abs(o.z) > 3) { o.x = 0; o.z = 0; } // big corrections (round reset) just snap
  }
  if (mode !== 'online') return { s: state, p: prev };
  return {
    s: { ...state, players: state.players.map((pl, i) => ({ ...pl, x: pl.x + offsets[i].x, z: pl.z + offsets[i].z })) },
    p: prev.map((q, i) => ({ x: q.x + offsets[i].x, z: q.z + offsets[i].z })),
  };
}

function updateNetHud() {
  if (mode !== 'online' || !session) { hud.setNet(''); return; }
  const s = session.stats;
  if (NETSTATS) {
    // Test overlay: this peer, then one line per other player.
    const owner = (id: string) => setup?.slots.findIndex((x) => x.owner === id && !x.bot) ?? -1;
    const lines = [`${names[session.local]} · frame ${session.frame} · delay ${s.inputDelay} · ${s.rollbacksPerSec} rollbacks/s (last ${s.rollbackFrames} f) · waited ${s.stalls} ticks${s.drops ? ` · ${s.drops} dropped` : ''}${s.desyncFrame !== null ? ` · DESYNC ${s.desyncFrame}` : ''}`];
    for (const p of session.peerStats()) lines.push(`↔ ${names[owner(p.id)] ?? p.id}: ${Math.round(p.rttMs)} ms`);
    hud.setNet(lines.join('\n'), s.desyncFrame !== null || s.stalled);
    return;
  }
  if (alone) hud.setNet(`${alone.who} left · waiting ${Math.max(0, Math.ceil((REJOIN_WAIT_MS - (performance.now() - alone.since)) / 1000))} s for them to rejoin`, true);
  else if (s.desyncFrame !== null) hud.setNet('Out of sync · repairing…', true);
  else if (s.lastHeardMs > 1500) hud.setNet('Connection lost… waiting', true);
  else if (s.stalled) hud.setNet(`${Math.round(s.rttMs)} ms · waiting for ${s.waitingFor !== null ? names[s.waitingFor] : 'the others'}`, true);
  else hud.setNet(settings.showPing === 'off' ? '' : `Ping ${Math.round(s.rttMs)} ms`, s.rttMs > 150);
}

/** Run the fixed-tick sim up to `now`. Safe to call from more than one clock. */
function advance(now: number): number {
  // Online, a slow frame (a weak GPU, a busy machine) must not slow the sim: the others would
  // have to wait for us. Catch up on up to a quarter second of ticks per frame. Offline, a
  // hitch just drops time.
  const online = mode === 'online';
  // `now` comes from two clocks: rAF's frame time and, while the tab is hidden, the worker ticker's
  // performance.now(). Coming back from the background (a phone's lock screen) the first rAF time can be
  // older than the last ticker time. A negative dt ran the camera and the storm backwards (blank sky
  // frames, then a render exception every frame), so time never runs backwards here.
  if (now < last) return 0;
  const dt = Math.min(online ? 0.25 : 0.1, (now - last) / 1000);
  last = now;
  const TICK = 1 / config.tickRate;
  const maxSteps = online ? 15 : 5;
  acc += mode === 'practice' && !tutorial ? dt * sb.speed : dt; // the sandbox can run in slow motion
  let steps = 0;
  while (acc >= TICK && steps < maxSteps) { tick(); acc -= TICK; steps++; }
  if (steps === maxSteps) acc = 0;
  return dt;
}

let botResultsTicks = 0;

/**
 * Every frame. One exception must never stop the game for good (a rejoin once threw in here and froze the page on
 * the loading card): the next frame is always asked for, and the error still reaches the console and the stats.
 */
function frame(now: number) {
  document.getElementById('boot')?.remove(); // the loading spinner from index.html: the game draws now
  try { frameBody(now); } catch (e) { setTimeout(() => { throw e; }); }
  requestAnimationFrame(frame);
}

function frameBody(now: number) {
  if (BOT && !WATCH) { botFrame(now); return; }
  if (mode === 'lobby') cancelLoading();
  kbm.frozen = false; // the 3-2-1 sets it again below (countdownFrozen)
  const blocked = mode !== 'lobby' && loadStep(now);
  // Practice waits for its loading screen; online the match keeps time (it's in its countdown).
  const dt = blocked && mode !== 'online' ? ((last = now), 0) : advance(now);
  if (WATCH) botLobby(now);
  if (quickBots) quickLobby();
  const TICK = 1 / config.tickRate;

  // Camera test sliders: the sandbox only. Online and everywhere else use the live camera.
  setCamTune(DEV_TOOLS && mode === 'practice' && state.sandbox ? sb.cam : DEFAULT_CAM);
  if (mode === 'lobby') {
    hud.showLobby(lobby);
    cursor.clear();
    renderer.viewer = renderer.fpsPlayer = null;
    if (attract) { attract.frame(); menuWarmStep(now); } // the clips cover the game canvas: nothing to draw under them
    else renderer.render(state, prev, 1, dt, false);
  } else if (blocked) {
    attract?.leave(); // the clips stop as soon as the loading screen covers them
    cursor.clear();
  } else {
    attract?.leave();
    prefetchNextMap();
    const { s, p } = displayState(dt);
    renderer.fpsPlayer = mode === 'practice' && !BOT ? 0 : null; // FPS Railgun: practice only
    renderer.viewer = BOT ? null : mode === 'online' && session ? session.local : 0; // brush hides others from this player
    renderer.render(s, p, Math.min(1, acc / TICK), dt, state.hitstop > 0);
    if (s.horde && !BOT) sfx.moans(s.horde.z, s.phase === 'playing' ? dt : 0, audioView()); // the Manor's zombies groan as they shamble
    const toScreen = (x: number, y: number, z: number) => renderer.worldToScreen(x, y, z);
    const me = mode === 'online' && session ? session.local : 0;
    hud.update(s, toScreen, labels, BOT ? null : me, renderer.hiddenInBrush);
    const frozen = !BOT && countdownFrozen(s);
    kbm.frozen = frozen;
    if (frozen && s.players[me]) pinCursor(s.players[me]);
    const sources = s.players.map((_, i) => (i === me ? { mouse: input.active === kbm ? kbm.cursor : null, push: frozen ? undefined : input.active.aimPush } : null));
    if (renderer.firstPerson) cursor.clear(); // the scope is the crosshair
    else cursor.draw(s, renderer.positions, sources, toScreen, renderer.screenToWorld, dt);
  }
  // The results card, and Blitz's map vote before each game.
  const over = mode !== 'lobby' && ((state.phase === 'matchEnd' && state.slowmoTicks === 0) || state.phase === 'vote');
  music?.update(musicScene(over));
  if (over !== resultsShown) {
    resultsShown = over;
    document.body.classList.toggle('results-up', over);
    // The results card needs the mouse for its buttons; the next match takes it back.
    kbm.lockEnabled = !over && mode !== 'lobby';
  }
  // While a card is up (results, the map vote) the mouse stays free, even if something captured it since.
  if (over) {
    kbm.lockEnabled = false;
    if (kbm.locked) { sandboxFreeing = true; document.exitPointerLock?.(); }
  }
  // The final results (not the standings between Blitz games): career, share card and highlight reel.
  const final = over && mode === 'online' && (!state.series || state.series.done);
  if (final && recorder?.finished && postMatchFor !== recorder.finished) { postMatchFor = recorder.finished; startPostMatch(postMatchFor); }
  else if (!final && postMatchFor) { postMatchFor = null; postMatch.reset(); }
  hud.resultsExtra = final ? postMatch : null;
  hud.setResults(over ? {
    names, photos: slotPhotos, state, on: onResults, me: mode === 'online' && session ? session.local : 0,
    rematch: input.active === touch ? '' : mode === 'online' ? 'Or anyone presses Enter or Start.' : 'Or press Enter or Start.',
  } : null);
  const paused = mode !== 'lobby' && menuOpen && !kbm.locked && !settingsUi.open;
  hud.setPause(paused ? { note: mode === 'online' ? 'The match keeps running while this menu is open.' : '', skip: DEV_TOOLS && !!state.series && state.phase === 'playing', tutorial: !!tutorial, on: onPause } : null);
  settingsUi.setAvailable(false); // Settings is in the front screen's footer and the in-match menu
  if (volumeUi) volumeUi.visible = (mode === 'lobby' || over || paused) && !settingsUi.open;
  sandboxPanel.set(sandboxView());
  // Only while touch is what you're playing with: a controller or keyboard hides them (a tap brings them back).
  if (touch) touch.visible = input.active === touch && mode !== 'lobby' && !over && !paused && !settingsUi.open && !renderer.firstPerson;
  updateScope();
  if (mode !== 'lobby' && !blocked && !loading) renderer.adaptQuality(dt); // loading frames say nothing about the GPU
  // The roll direction setting is a game rule; online matches run on the host's copy of the config.
  if (mode !== 'online') config.rollTowardCursor = settings.rollDirection === 'cursor' ? 1 : 0;
  applyEmpoweredShot();
  applyPowerupSettings();
  const scheme = input.active === kbm ? 'kbm' : input.active === touch ? 'touch' : 'pad';
  hud.setControlScheme(scheme);
  tutorial?.render(scheme, blocked || paused || settingsUi.open || mode !== 'practice');
  // A tutorial card covers the controls: let go of them, so nothing held under it fires or sticks when it closes.
  const carded = !!tutorial?.frozen;
  if (carded !== tutorialCarded) { touch?.releaseAll(); document.body.classList.toggle('tut-carded', carded); }
  tutorialCarded = carded;
  document.body.classList.toggle('in-tutorial', !!tutorial);
  updateNetHud();
  menuNav?.update(now);
}

// The empowered shot's F2 style is a game rule too. Online matches always use the shipped
// numbers so every peer simulates the same shot; practice uses the F2 pick (and the ` panel).
const EMPOWERED_DEFAULTS = { beam: config.chargedBeamRadius, bolt: config.chargedBoltTime, pierce: config.chargedPierce };
let empoweredApplied: string | null = null;
function applyEmpoweredShot() {
  const want = mode === 'online' ? 'online' : settings.empoweredStyle;
  if (want === empoweredApplied) return; // set once per change, so the ` panel can still fine-tune
  empoweredApplied = want;
  const style = want === 'online' ? 'pierce' : want;
  config.chargedBeamRadius = style === 'thin' ? 0 : EMPOWERED_DEFAULTS.beam;
  config.chargedBoltTime = style === 'thickFast' || style === 'pierce' ? EMPOWERED_DEFAULTS.bolt : config.boltTime;
  config.chargedPierce = style === 'pierce' ? EMPOWERED_DEFAULTS.pierce : 0;
}

// Power-up F2 picks are game rules: practice uses them, and the host's copy of the config
// (sent at match start) carries them to everyone. Set once per change so the ` panel can fine-tune.
/** F2 "Spread grows with speed": still / walking / sprinting-rolling spread (degrees) and recovery (deg/s). */
const HIP_SPREAD = 18; // 2026-12-13 (yusef): 18° + close-up floor 2 m. // constant hip spread with bloom off (12.9 from 2026-12-02; yusef 2026-12-05: tighten to 10°, reload unchanged)
const BLOOM_PRESETS: Record<string, [number, number, number, number] | null> = {
  off: null, light: [12, 14, 17, 30], normal: [12, 15, 20, 20], strong: [12, 17, 24, 15],
};
let powerupsApplied = '';
function applyPowerupSettings() {
  if (mode === 'online') return;
  const key = `${settings.spreadBloom}|${settings.aimMoveSpeed}|${settings.aimSettle}|${settings.sprintHipfire}|${settings.hipSpread}|${settings.hipHitbox}|${settings.hipRange}|${settings.hipFloor}|${settings.killHitstop}|${settings.rollCooldown}|${settings.rollInvuln}|${settings.rollLength}|${settings.powerups}|${settings.pickupRate}|${settings.powerPads}|${settings.padMax}|${settings.padTimer}|${settings.phaseDistance}|${settings.phaseSlideLen}|${settings.tripwireLife}|${settings.tripwireSnap}|${settings.ricochetRule}|${settings.railTrail}|${settings.railWindup}|${settings.hotStreak}|${settings.hotStreakAt}|${settings.hotStorm}|${settings.goShield}|${settings.countdownPlay}|${settings.respawnShield}|${settings.respawnShieldMin}|${settings.respawnMiddle}`;
  if (key === powerupsApplied) return;
  powerupsApplied = key;
  config.rollCooldown = Number(settings.rollCooldown) || 0.7;
  config.rollInvulnTime = Number(settings.rollInvuln) || 0; // roll i-frames (2026-12-05)
  config.rollDistance = Number(settings.rollLength) || 4.5;
  const bloom = settings.spreadBloom in BLOOM_PRESETS ? BLOOM_PRESETS[settings.spreadBloom] : null;
  config.hipBloom = bloom ? 1 : 0;
  if (bloom) [config.hipSpreadStillDeg, config.hipSpreadDeg, config.hipSpreadSprintDeg, config.hipBloomRecover] = bloom;
  else config.hipSpreadDeg = Number(settings.hipSpread) || HIP_SPREAD;
  config.hipHitTrim = { same: 0, '0.40': 0.05, '0.35': 0.1 }[settings.hipHitbox] ?? 0; // hipfire nerf candidates (2026-12-12)
  config.hipRange = Number(settings.hipRange) || 0;
  config.hipMinWidth = settings.hipFloor === 'off' ? 0 : Number(settings.hipFloor) || 2; // close-up spread floor (2026-12-13)
  config.adsSpeed = { '70': 3.3075, '55': 2.6, '50': 2.3625, '40': 1.89 }[settings.aimMoveSpeed] ?? 2.6; // Aim nerf 2026-12-05
  config.aimInTime = Number(settings.aimSettle) || 0;
  config.killHitstopFrames = Number(settings.killHitstop) || 8; // kill freeze frames (2026-12-05)
  config.sprintHipfire = settings.sprintHipfire === 'on' ? 1 : 0;
  config.powerups = settings.powerups === 'on' ? 1 : 0;
  // Power-ups ~30% rarer since 2026-12-02 (yusef); 'old' keeps the earlier rate to compare.
  config.pickupInterval = { few: 20, normal: 14, lots: 9, old: 10 }[settings.pickupRate];
  config.pickupFirstDelay = settings.pickupRate === 'old' ? 6 : 9;
  config.pickupMax = { few: 1, normal: 2, lots: 3, old: 2 }[settings.pickupRate];
  config.powerPads = settings.powerPads === 'off' ? 0 : 1;
  config.padMax = settings.padMax === '2' ? 2 : 1;
  config.padTimers = settings.padTimer === 'shared' ? 0 : 1; // each pad its own timer (2026-12-13)
  // Manor zombie drops buffed 2026-12-03 (yusef): 50% a kill, never 3 dry kills in a row.
  config.zombieDropChance = { few: 0.35, normal: 0.5, lots: 0.65, old: 0.35 }[settings.pickupRate];
  config.zombieDropDry = { few: 3, normal: 2, lots: 1, old: 3 }[settings.pickupRate];
  config.phaseDistance = { short: 6, normal: 7, long: 8.5 }[settings.phaseDistance];
  config.phaseSlide = { slight: 0.5, short: 1.1, medium: 1.2, long: 2.2 }[settings.phaseSlideLen];
  config.phaseTime = { slight: 0.12, short: 0.16, medium: 0.21, long: 0.34 }[settings.phaseSlideLen];
  config.tripwireLifetime = { '6': 6, '12': 12, round: 0 }[settings.tripwireLife];
  config.railTrailTime = settings.railTrail === 'off' ? 0 : Number(settings.railTrail);
  config.tripwireSnap = settings.tripwireSnap === 'snap' ? 1 : 0;
  config.ricochetRule = RICOCHET_RULES[settings.ricochetRule] ?? 0;
  config.railWindupTime = settings.railWindup === 'off' ? 0 : 0.25;
  config.railWindupLockAim = settings.railWindup === 'lock' ? 1 : 0;
  const hot = { off: 0, mild: 0.5, normal: 1, strong: 1.5 }[settings.hotStreak];
  config.hotStreak = hot > 0 ? 1 : 0;
  config.hotSpeed = 0.2 * hot; config.hotRoll = 0.08 * hot; config.hotReload = 0.1 * hot;
  [config.hotKills1, config.hotKills2, config.hotKills3] = settings.hotStreakAt.split('-').map(Number);
  config.hotStorm = settings.hotStorm === 'on' ? 1 : 0;
  config.startShieldTime = Number(settings.goShield) || 0;
  config.countdownMove = settings.countdownPlay === 'off' ? 0 : 1;
  config.respawnInvulnTime = Number(settings.respawnShield) || 2;
  config.respawnShieldMin = Number(settings.respawnShieldMin) || 0;
  config.respawnMiddle = settings.respawnMiddle === 'off' ? 0 : 1;
}

// ---------------------------------------------------------------- bot tab

let botStatusEl: HTMLElement | null = null;
let botMenuSince = 0;
const botTried: string[] = []; // ?bot tab: names it already tried that were taken
let botRoomSince = 0;
// A hosting bot starts with whoever is there after `&wait=` seconds (default: wait for everyone).
const BOT_WAIT = params.has('wait') ? Number(params.get('wait')) * 1000 : Infinity;

/** The bot clicks through the lobby by itself and shows a one-line status instead of the game. */
function botFrame(now: number) {
  advance(now);
  botLobby(now);
  if (!botStatusEl) {
    botStatusEl = document.createElement('div');
    botStatusEl.className = 'bot-status';
    document.body.append(botStatusEl);
    document.body.classList.add('bot');
  }
  const text = mode === 'online'
    ? `${names[session?.local ?? 1]} in a ${state.players.length}-player ${rulesSummary(state.rules).title} match. Score ${state.score.join(' - ')}${state.blitz ? '' : `, round ${state.round}`}. Keep this window open.`
    : lobby.kind === 'menu' ? (lobby.message ?? 'Bot idle. Open a match link with ?bot to play.')
      : lobby.kind === 'connecting' ? lobby.status : 'Bot in the lobby, waiting for the host to start…';
  if (botStatusEl.textContent !== text) botStatusEl.textContent = text;
}

function botLobby(now: number) {
  if (mode === 'lobby') {
    if (lobby.kind === 'invite') onLobby('join', myName);
    else if (lobby.kind === 'room') {
      if (lobby.nameTaken) { botTried.push(myName); myName = pickBotName(lobby.slots.flatMap((x) => (x?.name ? [x.name] : [])).concat(botTried)); onLobby('rename', myName); }
      else if (lobby.isHost && BOT_HOST && params.has('fill') && room && room.filled < BOT_HOST) onLobby('addbot');
      else if (lobby.isHost && lobby.canStart && ((room?.filled ?? 0) >= Math.max(2, BOT_HOST) || now - botRoomSince > BOT_WAIT)) onLobby('start');
    } else if (lobby.kind === 'menu') {
      // The match is over (the host left). A bot window this game opened closes itself.
      if (!botMenuSince) botMenuSince = now;
      if (now - botMenuSince > 2000 && window.opener) window.close();
    }
    if (lobby.kind !== 'menu') botMenuSince = 0;
    if (lobby.kind !== 'room') botRoomSince = now;
  }
}

/**
 * Hidden or minimized tabs pause requestAnimationFrame, and the main thread's own timers get
 * throttled to once a second or less. An online match must keep ticking anyway: everyone else's
 * game waits on our inputs, and after 10 s of silence they'd see "Lost connection". A worker's
 * timer isn't throttled like that, so while the tab is hidden it drives the sim instead
 * (alt-tab, a notification, switching apps on a phone that keeps the page alive).
 * The bot tab has always relied on this; now every online player does.
 */
function startHiddenTicker() {
  const src = 'let t = null; onmessage = (e) => { clearInterval(t); t = e.data ? setInterval(() => postMessage(0), 8) : null; };';
  let ticker: Worker;
  try { ticker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))); } catch { return; } // a strict CSP: rAF only
  const wanted = () => document.hidden && (BOT || mode === 'online');
  let on = false;
  const sync = () => { const w = wanted(); if (w !== on) { on = w; ticker.postMessage(w); } };
  ticker.onmessage = () => {
    sync();
    if (!document.hidden) return;
    const now = performance.now();
    if (BOT && !WATCH) botFrame(now);
    else if (mode === 'online' || WATCH) { advance(now); if (WATCH) botLobby(now); }
  };
  document.addEventListener('visibilitychange', sync);
  // The match can start (or end) while the tab is hidden: look again now and then.
  setInterval(sync, 1000);
  sync();
}
startHiddenTicker();

// Anonymous stats: set up before any match link is opened (it no-ops until the events Worker exists).
analytics.init({ bot: BOT, touch: TOUCH, input: scheme });

// Opening a match link asks for a name first, then joins.
const showInvite = () => { lobby = { kind: 'invite', name: myName, color: myColor, skin: mySkin, photo: myPhoto, on: onLobby }; };
if (roomFromHash() && BOT_HOST) goOnline(roomFromHash()!, true);
else if (roomFromHash()) {
  // The creator reloading their own tab goes straight back to waiting.
  if (!BOT && createdRoom() === roomFromHash() && !nameError(myName)) goOnline(roomFromHash()!, true);
  else showInvite();
}
window.addEventListener('hashchange', () => {
  if (roomFromHash() && mode === 'lobby' && !mesh) showInvite();
});
// `?autojoin=Name` (dev builds; the mobile app CI runs): join the room in the link as Name, with no taps.
const AUTOJOIN = DEV_TOOLS && !BOT ? params.get('autojoin') : null;
if (AUTOJOIN && !nameError(AUTOJOIN) && roomFromHash()) onLobby('join', AUTOJOIN);
// Inside the iOS / Android app: deep links, native share sheet, splash (nothing on the website).
void startNativeShell();
onAppResume(() => { sfx.unlock(); music?.unlock(sfx.context); });
// Inside the Windows / Mac / Linux (Steam) app: rooms opened from Steam or a second launch, Steam presence.
startDesktopShell(() => roomId);

// A phone app going to the background stops the page: say so, and the others wait longer before a bot takes over.
document.addEventListener('visibilitychange', () => {
  if (mesh && mode === 'online') for (const p of mesh.peers()) mesh.sendReliable(p, { t: 'away', on: document.hidden });
});

// Browser Back, Ctrl+W or a stray reload mid-match asks first (the browser's own "Leave site?" box):
// leaving drops you from everyone's match at once. Not in a bot tab, and not once the Blitz is over.
window.addEventListener('beforeunload', (e) => {
  if (BOT || mode !== 'online' || !mesh || document.querySelector('.results button[data-id="again"]')) return;
  e.preventDefault();
  e.returnValue = ''; // older browsers need it set
});

// Tell the others right away when this tab closes.
window.addEventListener('pagehide', () => {
  if (mesh) for (const p of mesh.peers()) mesh.sendReliable(p, { t: 'bye' });
  leftMatch('closed');
  practiceEnded();
  analytics.flushNow();
});
canvas.addEventListener('webglcontextlost', () => track('js_error', { kind: 'webgl_lost', message: 'WebGL context lost' }));

requestAnimationFrame(frame);

// Handle for automated smoke tests and debugging in the console.
(window as unknown as { __iso: unknown }).__iso = {
  bot: BOT, touch, music, sfx, get recorder() { return recorder; }, get input() { return input; }, get state() { return state; }, get names() { return names; }, get mesh() { return mesh; }, get mode() { return mode; }, get session() { return session; }, get lobby() { return lobby; }, get room() { return room; }, config, renderer, settings,
  /** Replay a session's recorded inputs offline and hash the state at `frame` (desync debugging). */
  replayState(frame: number) {
    if (!session?.history) return null;
    const g = createGame({ seed: matchSeed, players: setup?.slots.length, rules: setup?.rules });
    for (let f = 0; f < frame; f++) step(g, session.history.get(f)!.map(decodeCommand), config);
    return { ...g, arena: null, cmd: session.history.get(frame) };
  },
  replayHash(frame: number) {
    if (!session?.history) return null;
    const g = createGame({ seed: matchSeed, players: setup?.slots.length, rules: setup?.rules });
    for (let f = 0; f < frame; f++) step(g, session.history.get(f)!.map(decodeCommand), config);
    return hashState(g);
  },
};
