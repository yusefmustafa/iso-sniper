// Renders the link-preview cards from ogcard.html (the real Ronin model mid-sprint):
//   public/og.jpg      the plain card (the home page)
//   public/og-N.jpg    "N/4 players joined" for N = 1..3 (match links, see public/N/index.html)
// Run `npx vite --port 5179` first, then: node tools/og-card.cjs
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await b.newPage({ viewport: { width: 1200, height: 630 } });
  for (const n of [0, 1, 2, 3]) {
    await page.goto(`http://localhost:5179/ogcard.html?n=${n}`);
    await page.waitForFunction(() => window.ogReady, null, { timeout: 60000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `public/og${n ? `-${n}` : ''}.jpg`, type: 'jpeg', quality: 88 });
  }
  await b.close();
})();
