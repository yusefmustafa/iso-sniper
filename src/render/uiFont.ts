/**
 * The tactical font for power-up names (floor tags, pickup pop-up, held cards, chips): Rajdhani Bold,
 * a condensed, squared-off sans (SIL Open Font License), bundled so it looks the same on every device.
 * CSS uses it through the @font-face in style.css; canvases need it loaded before they draw, so
 * `uiFontReady` resolves once it is (or right away if it can't load, and the canvas falls back).
 */
export const UI_FONT = "'Rajdhani', 'Bahnschrift', 'Arial Narrow', sans-serif";

export const uiFontReady: Promise<void> =
  typeof document !== 'undefined' && document.fonts
    ? document.fonts.load(`700 32px Rajdhani`).then(() => undefined, () => undefined)
    : Promise.resolve();
