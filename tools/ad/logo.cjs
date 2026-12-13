const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 800, height: 400 } });
  await page.goto('http://localhost:5179/duelsprite.html').catch(() => {});
  const r = await page.evaluate(async () => {
    const L = await import('/src/render/logo.ts');
    const all = L.LOGO_PATHS(); const [, , VW, VH] = L.LOGO_VIEWBOX.split(' ').map(Number);
    const mk = (inner, scale) => new Promise((res) => { const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${L.LOGO_VIEWBOX}" width="${VW*scale}" height="${VH*scale}">${inner}</svg>`;
      const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = VW*scale; c.height = VH*scale; c.getContext('2d').drawImage(img, 0, 0); res(c.toDataURL('image/png')); }; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
    const letters = await mk(`<g fill="#ffffff">${all.slice(0, -1).map((d) => `<path d="${d}"/>`).join('')}</g>`, 2);
    const ret = await mk(`<path fill="#e8202a" d="${all.at(-1)}"/>`, 2);
    return { letters, ret, VW, VH, RET: L.LOGO_RETICLE };
  });
  const fs = require('fs');
  fs.writeFileSync('./logo_letters.png', Buffer.from(r.letters.split(',')[1], 'base64'));
  fs.writeFileSync('./logo_reticle.png', Buffer.from(r.ret.split(',')[1], 'base64'));
  console.log(r.VW, r.VH, r.RET);
  await b.close();
})();
