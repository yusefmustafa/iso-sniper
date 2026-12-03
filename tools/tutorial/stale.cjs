// Touch controls recover from a finger lift the browser never reported, and tutorial cards neither leak nor lose input.
// node tools/tutorial/stale.cjs (needs `npx vite --port 5179`)
const { open } = require('./lib.cjs');
(async () => {
  const { b, page, T, tapEl, st, wait, center, guard } = await open('touch');
  await page.tap('[data-id=tutorial]'); await wait(3000);
  await page.evaluate(() => window.__snipe.tutorial.jumpTo(2)); await guard();
  await page.tap('.tut-card.big [data-tut=next]'); await wait(500); // on "Grab the Shield": the game runs
  const ok = (c, m) => console.log((c ? 'ok   ' : 'FAIL ') + m);
  const held = () => page.evaluate(() => { const t = window.__snipe.touch; return { fire: t.fire.id, move: t.move.id, ads: t.ads.id, fireDown: document.querySelector('.tbtn.fire').classList.contains('down'), moveOn: document.querySelector('.tstick.move').classList.contains('on') }; });
  const shots = async () => (await st()).shots;
  const f = await center('.tbtn.fire'), a = await center('.tbtn.ads');
  const loaded = async () => { for (let i = 0; i < 60; i++) { if (await page.evaluate(() => window.__snipe.state.players[0].boltTicks === 0)) return; await wait(100); } };

  // 1) A lift that never arrives on SHOOT: the stick thinks pointer 999 still holds it.
  await page.evaluate(() => { window.__snipe.touch.fire.id = 999; document.querySelector('.tbtn.fire').classList.add('down'); });
  let n0 = await shots(); await tapEl('.tbtn.fire', 3); await wait(800); let h = await held();
  ok((await shots()) === n0 + 1 && h.fire === null && !h.fireDown, 'SHOOT stuck "held" by a lost lift: the next tap takes over and fires');
  // 2) The move stick stuck with no thumb on it: let go once no finger is on the screen.
  await page.evaluate(() => { const t = window.__snipe.touch; t.move.id = 998; t.move.ox = 200; t.move.oy = 250; t.move.x = 150; t.move.y = 200; document.querySelector('.tstick.move').classList.add('on'); });
  await wait(300); await tapEl('.tbtn.roll', 4); await wait(400); h = await held();
  ok(h.move === null && !h.moveOn, 'move stick stuck with no thumb on it: released once no finger is on the screen');
  // 3) SHOOT's lift goes missing while the other thumb is still down: the next tap still fires.
  await loaded(); await T.down(1, 200, 250); await T.move(1, 240, 250); await wait(200);
  await page.evaluate(() => { const t = window.__snipe.touch; t.fire.id = 997; t.live.add(997); document.querySelector('.tbtn.fire').classList.add('down'); });
  n0 = await shots(); await T.down(3, f.x, f.y); await wait(80); await T.up(1); await wait(50); await T.up(3); await wait(1500); h = await held();
  ok((await shots()) === n0 + 1 && h.fire === null, "SHOOT's lift lost while the other thumb is down: the next tap takes over and fires");
  // 4) A press that lands right after the last lift survives the no-fingers check.
  await T.down(1, 200, 250); await wait(100); await T.up(1); await wait(20); await T.down(3, f.x, f.y); await wait(300); h = await held();
  ok(h.fire !== null, 'a press that lands right after the last lift is not dropped');
  await T.move(3, f.x + 40, f.y); await T.move(3, f.x, f.y); await wait(100); await T.up(3); await wait(300); // (dragged out and back: no shot)
  // 5) A card opening while thumbs are down releases them, and nothing fires when it closes.
  await T.down(1, 200, 250); await T.move(1, 250, 250); await T.down(4, a.x, a.y); await wait(200);
  await page.evaluate(() => window.__snipe.tutorial.interrupt('Test card', 'Hold on.')); await wait(300); h = await held();
  n0 = await shots();
  ok(h.move === null && h.ads === null, 'a card opens with thumbs down: the sticks are released');
  await T.up(4); await T.up(1); await guard();
  ok((await st()).frozen, 'lifting the AIM thumb under a card does not close it');
  await page.tap('.tut-card.big'); await wait(600);
  ok(!(await st()).frozen && (await shots()) === n0, 'a tap on the card closes it, and no shot leaks out');
  await b.close();
})();
