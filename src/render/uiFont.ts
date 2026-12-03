/**
 * The game's typeface, for canvases too (power-up tags and cards, the highlight reel, share cards): Jersey 10, a chunky
 * pixel face (SIL Open Font License), the same as the logo, bundled so it looks the same on every device.
 * CSS uses it through the @font-face in style.css; canvases need it loaded before they draw, so
 * `uiFontReady` resolves once it is (or right away if it can't load, and the canvas falls back).
 */
export const UI_FONT = "'Jersey 10', 'Bahnschrift', 'Arial Narrow', sans-serif";

export const uiFontReady: Promise<void> =
  typeof document !== 'undefined' && document.fonts
    ? document.fonts.load(`700 32px 'Jersey 10'`).then(() => undefined, () => undefined)
    : Promise.resolve();
