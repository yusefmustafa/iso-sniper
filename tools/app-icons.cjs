const { chromium } = require('playwright');
const fs = require('fs');
const svg = fs.readFileSync(process.argv[2], 'utf8');
const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/<rect width="1024" height="1024" fill="#e8202a"\/>/, '');
const out = process.argv[3];
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  const shot = async (name, w, h, html, transparent) => {
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(`<html><body style="margin:0;background:${transparent ? 'transparent' : '#0d0d0e'}">${html}</body></html>`);
    await p.screenshot({ path: `${out}/${name}`, omitBackground: !!transparent });
  };
  await shot('icon-only.png', 1024, 1024, svg.replace('<svg ', '<svg width="1024" height="1024" '));
  // Android adaptive icon: the art inside the middle ~60% (launchers crop to circles/squircles).
  await shot('icon-foreground.png', 1024, 1024, `<svg width="1024" height="1024" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg"><g transform="translate(205 205) scale(0.6)">${inner}</g></svg>`, true);
  await shot('icon-background.png', 1024, 1024, `<div style="width:1024px;height:1024px;background:#e8202a"></div>`);
  // Splash: the wordmark small in the middle of black (shown for a moment before the game's own intro).
  const splashInner = inner.replace(/#0d0d0e/g, "#e8202a");
  const splash = `<div style="width:2732px;height:2732px;display:flex;align-items:center;justify-content:center"><svg width="700" height="700" viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">${splashInner}</svg></div>`;
  await shot('splash.png', 2732, 2732, splash);
  await shot('splash-dark.png', 2732, 2732, splash);
  await b.close();
})();
