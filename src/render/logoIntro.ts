// The menu's logo intro: the Ronin and everything under the word is a pre-rendered 60 fps video (public/logo/intro.mp4,
// made by tools/logo-video.cjs from logoSvg('actors')), so it plays like a video on every device instead of animating
// the Ronin live. The word and the effects over it (crosshair, shot, sparks) are live SVG (logoSvg('overlay')) whose CSS
// animations are paused and seeked to each video frame, so the wordmark is vector-sharp at any size (ultrawide, 4K).
// Video has no portable alpha channel, so each frame is packed: colour (premultiplied) on top, alpha as grey below.
// A small WebGL canvas recombines them, so the Ronin, glows and streaks are truly transparent over the menu and arena.

// Sound: the intro's beats (INTRO_CUES) fire off the video's clock as it plays, so they stay on the picture. Browsers
// mute a page until its first click unless they allow it autoplay; the intro never waits for one (yusef 2026-12-03):
// where it starts muted, a click mid-intro brings the rest of its beats in.

// Skip (yusef 2026-12-05): any click, tap, key or controller button ends the intro at once, with no on-screen hint.
// It cuts straight to the finished menu (yusef 2026-12-05: no glide or fade-in, just the UI); the menu music keeps
// playing, and the intro's sound effects still ringing are faded out.

import { INTRO_FRAME, LOGO_VIEWBOX, logoSvg } from './logo';
import { INTRO_CUES } from './audio';
import { introAudio } from './introAudio';

const SRC = 'logo/intro.mp4';
const START_DELAY_MS = 400; // a short beat after the menu appears, so the eye is free
const GIVE_UP_MS = 3000;    // if it hasn't started playing by then (slow network, Low Power Mode), skip it
const CUE_LEAD = 0.05;  // fire a beat this early (scheduled exactly on the audio clock), so a frame's lag never makes it late
const CUE_LATE = 0.35;
const SKIP_CLICK_MS = 700; // a skipping click's trailing 'click' event in this window is swallowed, so it presses nothing  // a beat this far past (a long stall) is dropped rather than played off the picture

const VERT = 'attribute vec2 p; varying vec2 uv; void main() { uv = vec2((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5); gl_Position = vec4(p, 0.0, 1.0); }';
const FRAG = 'precision mediump float; varying vec2 uv; uniform sampler2D t; void main() {'
  + ' vec3 c = texture2D(t, vec2(uv.x, uv.y * 0.5)).rgb; float a = texture2D(t, vec2(uv.x, 0.5 + uv.y * 0.5)).r;'
  + ' gl_FragColor = vec4(min(c, vec3(a)), a); }';

/**
 * The intro video index.html already started loading (window.__sfIntro), alongside the game's script instead of after
 * it, so a slow connection still has it ready in time. Taken once; null if the page didn't make one.
 */
function takeEarlyVideo(): HTMLVideoElement | null {
  const w = window as Window & { __sfIntro?: HTMLVideoElement };
  const v = w.__sfIntro ?? null;
  delete w.__sfIntro;
  return v instanceof HTMLVideoElement && v.getAttribute('src') === SRC ? v : null;
}

/**
 * Plays the intro over `wrap` (a .sf-logo-wrap holding the plain SVG logo, hidden by its .playing class), then calls
 * `done`. Any failure (no WebGL, no video, autoplay refused) just calls `done` and the plain logo shows.
 */
/**
 * Keep a decorative video from ever looking like a video: no controls, no picture in picture, no AirPlay, no
 * lock-screen or media-session entry (yusef 2026-12-04: on an iPhone the logo intro showed with video player
 * controls over it).
 */
export function noMediaChrome(v: HTMLVideoElement) {
  v.controls = false;
  v.removeAttribute('controls');
  v.disablePictureInPicture = true;
  v.setAttribute('disablepictureinpicture', '');
  (v as HTMLVideoElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = true;
  v.setAttribute('disableremoteplayback', '');
  v.setAttribute('x-webkit-airplay', 'deny');
  v.setAttribute('aria-hidden', 'true');
  v.tabIndex = -1;
}

export function playLogoIntro(wrap: HTMLElement, done: (skipped: boolean) => void) {
  let finished = false;
  // The live layer: starts at the intro's first frame (nothing shown yet), then follows the video's clock.
  const tmp = document.createElement('div');
  tmp.innerHTML = logoSvg('overlay');
  const overlay = tmp.firstElementChild as SVGSVGElement;
  const seek = (sec: number) => {
    // Re-read each time: moving the menu's node re-creates the CSS animations.
    for (const a of overlay.getAnimations({ subtree: true })) { if (a.playState !== 'paused') a.pause(); a.currentTime = sec * 1000; }
  };
  const canvas = document.createElement('canvas');
  canvas.className = 'sf-intro-vid';
  canvas.setAttribute('aria-hidden', 'true');
  // Lay the frame over the logo: INTRO_FRAME is in viewBox units, the wrap is the viewBox's size.
  const [, , vw, vh] = LOGO_VIEWBOX.split(' ').map(Number);
  const [x0, y0, x1, y1] = INTRO_FRAME;
  Object.assign(canvas.style, { left: `${(x0 / vw) * 100}%`, top: `${(y0 / vh) * 100}%`, width: `${((x1 - x0) / vw) * 100}%`, aspectRatio: `${x1 - x0} / ${y1 - y0}` });
  // index.html starts loading the video before the game's script has even downloaded (takeEarlyVideo).
  const early = takeEarlyVideo();
  const video = early ?? document.createElement('video');
  video.className = 'sf-intro-src';
  video.muted = true; video.playsInline = true; video.preload = 'auto';
  video.setAttribute('muted', ''); video.setAttribute('playsinline', '');
  noMediaChrome(video);
  if (!early) video.src = SRC;
  let unlisten = () => {};
  const finish = (skipped = false) => {
    if (finished) return;
    finished = true;
    unlisten();
    canvas.remove(); video.remove(); overlay.remove();
    video.removeAttribute('src'); video.load();
    done(skipped);
  };
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl || video.error) { finish(); return; }
  const shader = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { finish(); return; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const audio = introAudio();
  let nextCue = 0;
  const sound = (t: number) => {
    while (audio && nextCue < INTRO_CUES.length && t >= INTRO_CUES[nextCue][1] - CUE_LEAD) {
      const [name, at] = INTRO_CUES[nextCue++];
      if (t - at <= CUE_LATE) audio.cue(name, Math.max(0, at - t));
    }
  };
  const draw = (mediaTime = video.currentTime) => {
    if (finished || video.readyState < 2) return;
    seek(mediaTime);
    sound(mediaTime);
    if (canvas.width !== video.videoWidth) { canvas.width = video.videoWidth; canvas.height = video.videoHeight / 2; gl.viewport(0, 0, canvas.width, canvas.height); }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  // Draw each decoded video frame as it is presented (requestVideoFrameCallback where there is one, else every rAF).
  type RVFC = HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number };
  const v = video as RVFC;
  const loop = (_now?: number, meta?: { mediaTime: number }) => {
    if (finished) return;
    draw(meta?.mediaTime);
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(loop); else requestAnimationFrame(loop);
  };
  video.addEventListener('ended', () => { draw(); finish(); }, { once: true });
  video.addEventListener('error', () => finish(), { once: true });
  // The menu re-renders around the logo by moving its node, and taking a video out of the page pauses it: carry on.
  video.addEventListener('pause', () => { if (!finished && !video.ended && video.currentTime > 0) setTimeout(() => { if (!finished) video.play().catch(() => finish()); }, 0); });
  unlisten = listenForSkip(() => { if (finished) return; audio?.stop(); finish(true); });
  wrap.prepend(canvas);
  wrap.append(overlay, video);
  seek(0);
  // Start a beat after the menu shows (play() waits for enough data; iOS only loads once play() is called). The
  // give-up clock only runs from the play() call, so a page busy booting (and firing timers late) doesn't skip it.
  const start = () => setTimeout(() => {
    if (finished) return;
    const skip = setTimeout(() => finish(), GIVE_UP_MS);
    audio?.starting();
    video.play().then(() => { clearTimeout(skip); loop(); }, () => finish());
  }, START_DELAY_MS);
  void audio?.ready(); // ask the browser now whether it allows sound without a click
  start();
}

/** Calls `skip` on the first click, tap, key or controller button; returns a function that stops listening. */
function listenForSkip(skip: () => void): () => void {
  let raf = 0;
  const onPointer = (e: PointerEvent) => {
    if (e.button > 0 && e.pointerType === 'mouse' && e.button !== 2) return; // middle/side buttons: ignore
    skip();
    // The menu is still hidden under the pointer now, but it comes in as the logo glides up: make sure this same
    // press can't land as a click on a menu button that just appeared under it.
    const until = performance.now() + SKIP_CLICK_MS;
    const eat = (c: Event) => { if (performance.now() < until) { c.preventDefault(); c.stopPropagation(); } };
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, { capture: true }), SKIP_CLICK_MS);
  };
  const onKey = (e: KeyboardEvent) => {
    // Not the browser's own keys (reload, dev tools, zoom...), nor a modifier on its own.
    if (/^F\d+$/.test(e.key) || ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab'].includes(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    skip();
  };
  // Controller: any button newly pressed (one already held when the intro started doesn't count).
  const held = new Set<string>();
  const pads = () => [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => !!p);
  for (const p of pads()) p.buttons.forEach((b, i) => { if (b.pressed) held.add(`${p.index}:${i}`); });
  const poll = () => {
    for (const p of pads()) p.buttons.forEach((b, i) => {
      const k = `${p.index}:${i}`;
      if (!b.pressed) held.delete(k);
      // Let the menu's controller nav see this press while the menu is still hidden, so it doesn't press a button too.
      else if (!held.has(k)) { held.add(k); setTimeout(skip, 0); }
    });
    raf = requestAnimationFrame(poll);
  };
  window.addEventListener('pointerdown', onPointer, true);
  window.addEventListener('keydown', onKey, true);
  raf = requestAnimationFrame(poll);
  return () => {
    window.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('keydown', onKey, true);
    cancelAnimationFrame(raf);
  };
}
