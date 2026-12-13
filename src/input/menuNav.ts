/**
 * Controller navigation for every menu (UX review 2026-12-02): the D-pad or left stick moves a focus ring between the
 * buttons on screen, A presses, B goes back, LB / RB switch Settings tabs, and Start is handed to the game (pause).
 *
 * It reads the pads itself, with its own button memory, so it never steals a press from the in-game controls
 * (input/gamepad.ts). It only acts while a menu layer is on screen; during play it does nothing but watch for Start.
 */

// Standard Gamepad mapping.
const A = 0, B = 1, LB = 4, RB = 5, START = 9, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;
const STICK = 0.55;
const REPEAT_FIRST = 380, REPEAT_NEXT = 130; // ms: hold a direction to keep moving

export type Dir = 'up' | 'down' | 'left' | 'right';

/** The menu on top right now: where focus may go, and what B does there. */
export interface Layer { root: HTMLElement; back?: () => void; tabs?: (by: number) => void }

export interface MenuNavHooks {
  /** The topmost menu on screen, or null during play. */
  layer(): Layer | null;
  /** Start was pressed (any time). */
  onStart(): void;
}

const FOCUSABLE = 'button, input:not([type="hidden"]), [role="button"][tabindex], [tabindex="0"]';

/** Can a controller land on this element now? */
export function navigable(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled || el.hidden || el.closest('[hidden], [aria-hidden="true"]')) return false;
  if (el instanceof HTMLInputElement && el.type === 'file') return false;
  if (!el.getClientRects().length) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.pointerEvents !== 'none' && Number(cs.opacity) > 0.05;
}

/**
 * The best element to move to from `from` in direction `dir`: centres must lie that way; the score is the distance
 * along the direction plus twice the sideways offset (zero when the two overlap sideways), so a move stays in its row
 * or column when it can.
 */
export function pickNext(from: DOMRect, dir: Dir, candidates: { el: HTMLElement; r: DOMRect }[]): HTMLElement | null {
  const cx = from.left + from.width / 2, cy = from.top + from.height / 2;
  let best: HTMLElement | null = null, bestScore = Infinity;
  for (const { el, r } of candidates) {
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const horiz = dir === 'left' || dir === 'right';
    const along = dir === 'right' ? x - cx : dir === 'left' ? cx - x : dir === 'down' ? y - cy : cy - y;
    if (along <= 2) continue;
    // The gap between the facing edges (0 when they overlap that way).
    const gap = Math.max(0, dir === 'right' ? r.left - from.right : dir === 'left' ? from.left - r.right : dir === 'down' ? r.top - from.bottom : from.top - r.bottom);
    const overlap = horiz
      ? Math.min(from.bottom, r.bottom) - Math.max(from.top, r.top) > 2
      : Math.min(from.right, r.right) - Math.max(from.left, r.left) > 2;
    if (horiz && !overlap) continue; // left / right stay in the row
    const offset = horiz ? Math.abs(y - cy) : Math.abs(x - cx);
    // Up / down: the nearest row, and within it the one most in line (a button straight below wins outright).
    const score = gap * 3 + (overlap ? 0 : offset) + along * 0.01 + offset * 0.05;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

export class MenuNav {
  private prev: boolean[] = [];
  private held: Dir | null = null;
  private nextRepeat = 0;
  private on = false;

  constructor(private hooks: MenuNavHooks) {
    // Any mouse, touch or key use hands the menus back (the ring disappears).
    let lastX = -1, lastY = -1;
    window.addEventListener('mousemove', (e) => {
      if (lastX >= 0 && Math.hypot(e.clientX - lastX, e.clientY - lastY) > 6) this.setOn(false);
      lastX = e.clientX; lastY = e.clientY;
    });
    window.addEventListener('pointerdown', (e) => { if (e.isTrusted) this.setOn(false); }, true);
    window.addEventListener('keydown', (e) => { if (e.isTrusted) this.setOn(false); }, true);
    this.hint = document.createElement('div');
    this.hint.className = 'pad-hints';
    this.hint.setAttribute('aria-hidden', 'true');
    document.body.append(this.hint);
  }

  private hint: HTMLElement;
  private hintKey = '';

  /** True while a controller is driving the menus. */
  get active() { return this.on; }

  private setOn(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    document.body.classList.toggle('pad-nav', on);
  }

  /** Call once a frame. */
  update(now: number) {
    const pads = navigator.getGamepads?.() ?? [];
    const now_: boolean[] = [];
    let ax = 0, ay = 0;
    for (const p of pads) {
      if (!p) continue;
      p.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.5) now_[i] = true; });
      const x = p.axes[0] ?? 0, y = p.axes[1] ?? 0;
      if (Math.hypot(x, y) > Math.hypot(ax, ay)) { ax = x; ay = y; }
    }
    const before = this.prev;
    const pressed = (i: number) => !!now_[i] && !before[i];
    this.prev = now_;
    if (pressed(START)) this.hooks.onStart();

    const layer = this.hooks.layer();
    this.showHints(layer);
    if (!layer) { this.held = null; return; }

    let dir: Dir | null = now_[UP] ? 'up' : now_[DOWN] ? 'down' : now_[LEFT] ? 'left' : now_[RIGHT] ? 'right' : null;
    if (!dir && Math.hypot(ax, ay) > STICK) dir = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'right' : 'left') : (ay > 0 ? 'down' : 'up');
    let step = false;
    if (dir !== this.held) { this.held = dir; step = !!dir; this.nextRepeat = now + REPEAT_FIRST; }
    else if (dir && now >= this.nextRepeat) { step = true; this.nextRepeat = now + REPEAT_NEXT; }

    const any = step || pressed(A) || pressed(B) || pressed(LB) || pressed(RB);
    if (!any) {
      // A new menu came up while the controller drives: put the ring on its main button.
      if (this.on && !this.focusIn(layer)) this.focusDefault(layer);
      return;
    }
    const wasOn = this.on;
    this.setOn(true);
    if (pressed(B)) { layer.back?.(); return; }
    if (pressed(LB) || pressed(RB)) { layer.tabs?.(pressed(RB) ? 1 : -1); return; }
    const cur = this.focusIn(layer);
    if (!cur || !wasOn) {
      // The first press only shows where you are (unless it's A on something already focused).
      if (!cur) { this.focusDefault(layer); return; }
      if (!pressed(A)) { this.ring(cur); return; }
    }
    if (pressed(A)) { this.press(cur); return; }
    if (step && dir) this.move(layer, cur, dir);
  }

  private candidates(layer: Layer) {
    return [...layer.root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(navigable);
  }

  /** The focused element if it is in this layer. */
  private focusIn(layer: Layer): HTMLElement | null {
    const a = document.activeElement as HTMLElement | null;
    return a && a !== document.body && layer.root.contains(a) && navigable(a) ? a : null;
  }

  private focusDefault(layer: Layer) {
    const list = this.candidates(layer);
    const pick = list.find((e) => e.matches('.settings-tabs [aria-selected="true"]'))
      ?? list.find((e) => e.matches('.primary'))
      ?? list.find((e) => !!e.closest('.join .acts'))
      ?? list.find((e) => !!e.closest('.join') && !(e instanceof HTMLInputElement))
      ?? list.find((e) => !(e instanceof HTMLInputElement))
      ?? list[0];
    if (pick) this.ring(pick);
  }

  private ring(el: HTMLElement) {
    el.focus({ preventScroll: true });
    el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  private press(el: HTMLElement) {
    if (el instanceof HTMLInputElement) {
      if (el.type === 'range') return; // left / right change it
      el.focus();
      return;
    }
    el.click();
  }

  private move(layer: Layer, cur: HTMLElement, dir: Dir) {
    // A slider: left and right change its value.
    if (cur instanceof HTMLInputElement && cur.type === 'range' && (dir === 'left' || dir === 'right')) {
      if (dir === 'right') cur.stepUp(); else cur.stepDown();
      cur.dispatchEvent(new Event('input', { bubbles: true }));
      cur.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    // A fixed next stop where the layout fools the geometry (the front screen's slanted tiles, where the tall Create
    // match tile's bounding box reaches over its neighbours): data-nav-up / -down / -left / -right="<selector>".
    const fixed = cur.getAttribute(`data-nav-${dir}`);
    const target = fixed ? layer.root.querySelector<HTMLElement>(fixed) : null;
    if (target && navigable(target)) { this.ring(target); return; }
    const others = this.candidates(layer).filter((e) => e !== cur).map((el) => ({ el, r: el.getBoundingClientRect() }));
    const next = pickNext(cur.getBoundingClientRect(), dir, others);
    if (next) this.ring(next);
  }

  /** A strip along the bottom saying what the buttons do, while a controller drives a menu. */
  private showHints(layer: Layer | null) {
    const key = !this.on || !layer ? '' : `on${layer.back ? 'b' : ''}${layer.tabs ? 't' : ''}`; // 'on' alone: A only
    if (key === this.hintKey) return;
    this.hintKey = key;
    this.hint.classList.toggle('on', !!this.on && !!layer);
    if (!this.on || !layer) return;
    const g = (b: string, label: string, cls = '') => `<span><i class="pad-btn ${cls}">${b}</i>${label}</span>`;
    this.hint.innerHTML = g('A', 'Select', 'a') + (layer.back ? g('B', 'Back', 'b') : '') + (layer.tabs ? '<span><i class="pad-btn">LB</i><i class="pad-btn">RB</i>Tabs</span>' : '');
  }
}
