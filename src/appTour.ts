/**
 * A scripted walk through every screen, for the iPhone app's screen recordings (tools/mobile-ci/ios-record.sh).
 * Only with `?selfplay&tour` inside the native app (main.ts): it taps the real buttons in order and shows a
 * white ring where each tap lands, so a viewer can follow it. Matches (where a player has to aim and shoot) are
 * played by the bot AI (?selfplay). `tour=play` only taps Play vs bots, for the gameplay recording.
 * Each step logs `SNIPEFIGHT_APPLOG tour <step> ok|missing` so a broken step shows in the CI log.
 */
type Step = [label: string, target: string | (() => unknown), waitSec: number];

const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

function visible(e: Element): e is HTMLElement {
  if (!(e instanceof HTMLElement)) return false;
  const r = e.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(e);
  return st.visibility !== 'hidden' && st.display !== 'none' && e.closest('[hidden]') === null;
}

/** The last visible match: a dialog opened on top of the menu comes later in the page than the menu. */
function find(target: string): HTMLElement | null {
  if (/^[.#[]|^\w+\[/.test(target)) return [...document.querySelectorAll(target)].filter(visible).pop() ?? null;
  const want = target.toLowerCase();
  const els = [...document.querySelectorAll('button, a, input, [role=button], [role=tab]')].filter(visible);
  const label = (e: HTMLElement) => (e.getAttribute('aria-label') || (e as HTMLInputElement).placeholder || e.innerText || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return els.filter((e) => label(e) === want).pop() ?? els.filter((e) => label(e).startsWith(want)).pop() ?? null;
}

function ring(e: HTMLElement) {
  const r = e.getBoundingClientRect();
  const d = document.createElement('div');
  d.style.cssText = `position:fixed;left:${r.left + r.width / 2 - 22}px;top:${r.top + r.height / 2 - 22}px;width:44px;height:44px;
    border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 2px rgba(0,0,0,.5);background:rgba(255,255,255,.25);
    pointer-events:none;z-index:2147483647;transition:transform .45s ease-out,opacity .45s ease-out;`;
  document.body.appendChild(d);
  requestAnimationFrame(() => { d.style.transform = 'scale(1.5)'; d.style.opacity = '0'; });
  setTimeout(() => d.remove(), 600);
}

async function tap(target: string): Promise<boolean> {
  const e = find(target);
  if (!e) return false;
  e.scrollIntoView({ block: 'nearest' });
  ring(e);
  await sleep(0.35);
  for (const type of ['pointerdown', 'pointerup'] as const) e.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch' }));
  e.click();
  return true;
}

async function typeInto(target: string, text: string): Promise<boolean> {
  const e = find(target) as HTMLInputElement | null;
  if (!e) return false;
  ring(e);
  e.focus();
  for (let i = 1; i <= text.length; i++) {
    e.value = text.slice(0, i);
    e.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(0.18);
  }
  e.dispatchEvent(new Event('change', { bubbles: true }));
  e.blur();
  return true;
}

const pause = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
/** Opens the pause menu (if it isn't open) and taps `button` in it ('' = just open it). */
async function leave(button: string) {
  for (let i = 0; i < 3; i++) {
    if (!find('Resume')) { pause(); await sleep(1.5); continue; }
    if (button) await tap(button);
    return;
  }
}

const WALK: Step[] = [
  ['name', async () => { if (await tap('Pick a name')) await sleep(1.5); if (!(await typeInto('input.name-field, input#name', 'Yusef'))) return false; await sleep(0.8); await tap('[data-ok]'); return true; }, 2],
  ['character picker', '[data-id=colorpanel]', 3],
  ...['Highlander', 'Ghost', 'Trench', 'Santa', 'Fishbot', 'Recon'].map((c): Step => [`character ${c}`, c, 2.5]),
  ['color blue', 'Blue', 2], ['color red', 'Red', 2],
  ['close picker', 'Done', 2],
  ['settings', 'Settings', 3],
  ...['Controls', 'Video', 'Gameplay', 'Accessibility', 'Audio'].map((t): Step => [`settings ${t}`, t, 3.5]),
  // Shown, not opened: both links leave the app (and Contact us opens the mail app on top of it).
  ['privacy link (shown, not opened)', () => { const a = [...document.querySelectorAll('.legal a, .settings-foot a')].find((x) => /privacy/i.test(x.textContent ?? '')); if (a instanceof HTMLElement) ring(a); return !!a; }, 3],
  ['close settings', 'Done', 2],
  ['controls', 'Controls', 4],
  ['controls kbm', 'Mouse & keyboard', 3], ['controls pad', 'Controller', 3], ['controls touch', 'Touch', 3], // (touch last: the tab also picks the scheme shown)
  ['close controls', '.sheet-close', 2],
  ['join with code', 'Join with code', 2],
  ['join code', 'type:input[placeholder="ABCD EFGH"]=QZXW7K2P', 1],
  ['join', 'Join', 7],
  ['back', 'Back', 3],
  ['tutorial', 'Tutorial', 14],
  ['tutorial card', 'Continue', 4],
  ['skip tutorial', () => leave('Skip tutorial'), 5],
  ['firing range', 'Firing Range', 40],
  ['leave range', () => leave('Leave match'), 5],
  ['create match', 'Create match', 6],
  ['customize', 'Customize', 3],
  ['map picker', '[data-id=mappicker]', 4],
  ['pick Sakura', 'Sakura', 3],
  ['close map picker', '.map-picker-x', 2],
  ['close customize', 'Done', 2],
  ['add a bot', '+ Add a bot', 4],
  ['leave room', 'Leave', 5],
  ['play vs bots', 'Play vs bots', 3],
  ['start vs bots', '[data-id=botsgo]', 75],
  ['pause menu', () => leave(''), 4],
  ['leave match', () => leave('Leave match'), 6],
];

export async function runTour(kind: string) {
  const log = (s: string) => console.log(`SNIPEFIGHT_APPLOG tour ${s}`);
  await sleep(16); // logo intro, then the menu
  const steps: Step[] = kind === 'play' ? [['play vs bots', 'Play vs bots', 3], ['start vs bots', '[data-id=botsgo]', 0]] : WALK;
  for (const [label, target, wait] of steps) {
    let ok: boolean;
    if (typeof target === 'function') ok = (await target()) !== false;
    else if (target.startsWith('type:')) { const k = target.lastIndexOf('='); const t = target.slice(5, k), text = target.slice(k + 1); ok = await typeInto(t, text); }
    else ok = await tap(target);
    log(`${label} ${ok ? 'ok' : 'missing'}`);
    // A slow device (the Android CI emulator draws in software) can still be loading the map: wait that out first.
    for (let t = 0; t < 600 && document.querySelector('.loading-screen.on'); t++) await sleep(0.5);
    if (ok || wait > 2) await sleep(wait);
  }
  log('done');
  (window as unknown as { __tourDone?: boolean }).__tourDone = true;
}
