/**
 * `?pads` in the address bar (prod too): a small box listing what the browser reports for each controller (name,
 * mapping, every axis, held buttons) and which one the game is using. For checking a device we can't test on
 * (ROG Ally, 2026-12-06).
 */
export function showPadReadout(activeId: () => string) {
  const box = document.createElement('pre');
  box.className = 'pad-readout';
  box.style.cssText = 'position:fixed;left:8px;top:8px;z-index:9999;margin:0;padding:8px 10px;background:rgba(0,0,0,.8);color:#fff;'
    + 'font:12px/1.35 ui-monospace,monospace;pointer-events:none;white-space:pre;max-width:96vw;overflow:hidden';
  document.body.append(box);
  const f = (v: number) => (v >= 0 ? ' ' : '') + v.toFixed(2);
  const draw = () => {
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g);
    const lines = [`using: ${activeId()}`];
    if (!pads.length) lines.push('no controller seen yet: press a button');
    for (const g of pads) {
      const held = g.buttons.map((b, i) => (b.pressed || b.value > 0.5 ? `${i}${b.value > 0 && b.value < 1 ? `(${b.value.toFixed(2)})` : ''}` : '')).filter(Boolean);
      lines.push(`#${g.index} ${g.id}`, `   mapping: ${g.mapping || '(none)'}  axes: ${g.axes.length}  buttons: ${g.buttons.length}`,
        `   axes:${g.axes.map((a, i) => ` [${i}]${f(a)}`).join('')}`, `   held: ${held.join(' ') || '-'}`);
    }
    box.textContent = lines.join('\n');
    requestAnimationFrame(draw);
  };
  draw();
}
