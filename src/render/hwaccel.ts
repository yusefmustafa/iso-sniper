// Block desktop players whose browser renders WebGL in software (hardware acceleration off):
// the game runs at a crawl, and online that lags everyone. Turning acceleration back on fixes it.

/** GPU names that mean "no real GPU": Chrome/Edge's SwiftShader, Mesa's llvmpipe/softpipe, Windows' Basic Render. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software rasterizer|basic render|microsoft basic|gdi generic/i;

export const isSoftwareRenderer = (name: string) => SOFTWARE.test(name);

export type Browser = 'edge' | 'chrome' | 'firefox' | 'opera' | 'desktop' | 'other';

export function browserOf(ua: string): Browser {
  if (/Electron\//.test(ua)) return 'desktop'; // the Windows/Mac/Linux (Steam) app: no browser settings to change
  if (/Edg\//.test(ua)) return 'edge';
  if (/OPR\//.test(ua)) return 'opera';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Chrome\//.test(ua)) return 'chrome';
  return 'other';
}

/** Short steps to turn hardware acceleration back on, per browser. */
export function stepsFor(b: Browser): { address?: string; steps: string } {
  switch (b) {
    case 'chrome': return { address: 'chrome://settings/system', steps: 'turn on “Use graphics acceleration when available”, then Relaunch.' };
    case 'edge': return { address: 'edge://settings/system', steps: 'turn on “Use graphics acceleration when available”, then Restart.' };
    case 'opera': return { address: 'opera://settings/system', steps: 'turn on “Use hardware acceleration when available”, then restart Opera.' };
    case 'firefox': return { address: 'about:preferences', steps: 'under Performance, untick “Use recommended performance settings”, tick “Use hardware acceleration when available”, then restart Firefox.' };
    case 'desktop': return { steps: 'Update your graphics card drivers, then restart Snipefight. On a laptop, set Snipefight to use the high-performance GPU.' };
    default: return { steps: 'Turn on hardware (graphics) acceleration in your browser settings and restart the browser.' };
  }
}

type Probe = 'ok' | 'software' | 'none';

/** Looks at WebGL on a throwaway canvas: is there a real GPU behind it? */
function probe(): Probe {
  const c = document.createElement('canvas');
  const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
  if (!gl) return 'none';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    if (isSoftwareRenderer(name)) return 'software';
    // Some browsers hide the GPU name; asking for a context that refuses slow software rendering still tells.
    const strict = document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: true });
    if (!strict) return 'software';
    strict.getExtension('WEBGL_lose_context')?.loseContext();
    return 'ok';
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/**
 * Without a GPU the game crawls, and in an online match a slow machine holds everyone up, so
 * play is blocked until hardware acceleration is on (yusef 2026-12-03; it was a dismissible note).
 * Skipped on phones and tablets (their GPU names vary and acceleration can't be turned off) and in
 * automated browsers (bots and tests run in software on purpose). `?hwwarn` forces it on to preview it.
 * The dev build gets a "Continue anyway" button so testing on such a machine still works.
 */
export function blockIfSoftwareRendering(opts: { skip: boolean; dev: boolean }) {
  const force = new URLSearchParams(location.search).has('hwwarn');
  let result: Probe;
  try { result = probe(); } catch { return; }
  if (result === 'ok' && !force) return;
  // Phones, bots and tests skip the software-rendering block, but not "no WebGL at all": without the card that
  // is just a black page.
  if (!force && result !== 'none' && (opts.skip || navigator.webdriver)) return;

  const { address, steps } = stepsFor(browserOf(navigator.userAgent));
  const el = document.createElement('div');
  el.className = 'hwaccel';
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'hwaccel-title');
  el.innerHTML = `
    <div class="hwaccel-card">
      <h2 id="hwaccel-title">${result === 'none' ? 'Your browser can’t run 3D graphics right now' : 'Turn on hardware acceleration to play'}</h2>
      <p>Without it the game lags, for you and for everyone in your match.</p>
      <p class="hwaccel-how">${address ? `Open <code class="hwaccel-addr"></code> <button class="hwaccel-copy" type="button">Copy</button> in a new tab, ` : ''}<span class="hwaccel-steps"></span></p>
      <button class="hwaccel-retry primary" type="button">Check again</button>
      ${opts.dev ? '<button class="hwaccel-skip linkish" type="button">Continue anyway (dev)</button>' : ''}
    </div>`;
  if (address) el.querySelector('.hwaccel-addr')!.textContent = address;
  el.querySelector('.hwaccel-steps')!.textContent = steps;
  el.querySelector('.hwaccel-copy')?.addEventListener('click', (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    navigator.clipboard?.writeText(address!).then(() => { b.textContent = 'Copied'; }, () => { /* select it by hand */ });
  });
  el.querySelector('.hwaccel-retry')!.addEventListener('click', () => location.reload());
  // Everything under it is inert: no clicks, keys or controller focus reach the menu.
  const under = () => [...document.body.children].filter((c) => c !== el) as HTMLElement[];
  el.querySelector('.hwaccel-skip')?.addEventListener('click', () => { el.remove(); under().forEach((c) => { c.inert = false; }); });
  el.addEventListener('keydown', (e) => e.stopPropagation());
  document.body.appendChild(el);
  under().forEach((c) => { c.inert = true; });
  // Things added later (the menu, the settings button) start inert too.
  new MutationObserver(() => { if (el.isConnected) under().forEach((c) => { c.inert = true; }); }).observe(document.body, { childList: true });
  el.querySelector<HTMLElement>('.hwaccel-retry')!.focus();
}
