// Warn desktop players whose browser renders WebGL in software (hardware acceleration off).
// The game still runs, but at a crawl, and turning acceleration back on fixes it.

/** GPU names that mean "no real GPU": Chrome/Edge's SwiftShader, Mesa's llvmpipe/softpipe, Windows' Basic Render. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software rasterizer|basic render|microsoft basic|gdi generic/i;

export const isSoftwareRenderer = (name: string) => SOFTWARE.test(name);

export type Browser = 'edge' | 'chrome' | 'firefox' | 'opera' | 'other';

export function browserOf(ua: string): Browser {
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

const DISMISS_KEY = 'snipefight.hwaccel.dismissed';
const DISMISS_MS = 7 * 24 * 3600 * 1000;

/**
 * Shows a small dismissible note if WebGL is running without a GPU. Skipped on phones and
 * tablets (their GPU names vary and acceleration can't be turned off) and in automated
 * browsers (bots and tests run in software on purpose). `?hwwarn` forces it on to preview it.
 */
export function warnIfSoftwareRendering(opts: { skip: boolean }) {
  const force = new URLSearchParams(location.search).has('hwwarn');
  if (!force) {
    if (opts.skip || navigator.webdriver) return;
    try { if (Date.now() - Number(localStorage.getItem(DISMISS_KEY) ?? 0) < DISMISS_MS) return; } catch { /* no storage */ }
  }
  let result: Probe;
  try { result = probe(); } catch { return; }
  if (result === 'ok' && !force) return;

  const { address, steps } = stepsFor(browserOf(navigator.userAgent));
  const el = document.createElement('div');
  el.className = 'hwaccel';
  el.setAttribute('role', 'alert');
  el.innerHTML = `
    <div class="hwaccel-text">
      <b>${result === 'none' ? 'Your browser can’t run 3D graphics right now.' : 'Hardware acceleration is off, so the game will be laggy.'}</b>
      <span>${address ? `Open <code class="hwaccel-addr"></code> <button class="hwaccel-copy" type="button">Copy</button> in a new tab, ` : ''}<span class="hwaccel-steps"></span></span>
    </div>
    <button class="hwaccel-close" type="button" aria-label="Dismiss">×</button>`;
  if (address) el.querySelector('.hwaccel-addr')!.textContent = address;
  el.querySelector('.hwaccel-steps')!.textContent = steps;
  el.querySelector('.hwaccel-copy')?.addEventListener('click', (e) => {
    const b = e.currentTarget as HTMLButtonElement;
    navigator.clipboard?.writeText(address!).then(() => { b.textContent = 'Copied'; }, () => { /* select it by hand */ });
  });
  el.querySelector('.hwaccel-close')!.addEventListener('click', () => {
    el.remove();
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* not saved */ }
  });
  document.body.appendChild(el);
}
