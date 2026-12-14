// Renders the link-preview cards from ogcard.html (a big Recon over a Sakura gameplay frame; see src/dev/ogcard.ts):
//   public/og.jpg      the plain card (the home page and every room link, which is plain /#CODE)
//   public/og-N.jpg    "N/6 players joined" for N = 1..5 (old /N/#room links only, see public/N/index.html)
// Run `npx vite --port 5179` first, then: node tools/og-card.cjs [arena|lineup|duel]
// After a re-render, bump the ?v= on the og:image URLs (index.html, public/N/) so iMessage/Discord fetch the new one.
const { chromium } = require('playwright');
(async () => {
  const look = process.argv[2] ?? 'arena';
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await b.newPage({ viewport: { width: 1200, height: 630 } });
  for (const n of [0, 1, 2, 3, 4, 5]) {
    await page.goto(`http://localhost:5179/ogcard.html?v=${look}&n=${n}`);
    await page.waitForFunction(() => window.ogReady, null, { timeout: 90000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `public/og${n ? `-${n}` : ''}.jpg`, type: 'jpeg', quality: 88 });
  }
  await b.close();
})();
