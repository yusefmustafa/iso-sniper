// Sums the per-map JSON files from spawnDeaths.ts into the numbers the design review used.
const fs = require('fs'); const dir = process.argv[2];
let D = [], G = [];
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) { const j = JSON.parse(fs.readFileSync(`${dir}/${f}`)); D.push(...j.deaths.map((x) => ({ ...x, since: x.since ?? Infinity }))); G.push(...j.games); }
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : '-') + '%';
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1].toFixed(1) : '-'; };
const block = (label, d, g) => {
  const fk = g.map((x) => x.firstKill).filter((x) => x >= 0);
  return `${label.padEnd(12)} games ${String(g.length).padStart(4)}  GO kill<1s ${pct(g.filter((x) => x.firstKill >= 0 && x.firstKill < 1).length, g.length).padStart(6)}  1st kill med ${med(fk).padStart(4)}s` +
    `  deaths<2s of respawn ${pct(d.filter((x) => x.since < 2).length, d.length).padStart(6)}  <4s ${pct(d.filter((x) => x.since < 4).length, d.length).padStart(6)}` +
    `  life med ${med(d.map((x) => x.life)).padStart(4)}s  no sight ${pct(g.reduce((a, x) => a + x.noSight, 0), g.reduce((a, x) => a + x.aliveSamples, 0)).padStart(6)}  kills/game ${(d.length / Math.max(1, g.length)).toFixed(1)}`;
};
for (const n of [...new Set(G.map((x) => x.n))].sort()) {
  console.log(block(`${n}p ALL`, D.filter((x) => x.n === n), G.filter((x) => x.n === n)));
  for (const m of [...new Set(G.map((x) => x.map))]) console.log(block(`  ${m}`, D.filter((x) => x.n === n && x.map === m), G.filter((x) => x.n === n && x.map === m)));
}
const e = D.filter((x) => x.since < 4); const by = {}; for (const x of e) by[x.cause] = (by[x.cause] || 0) + 1;
console.log('causes <4s', JSON.stringify(by), ' shot first', pct(e.filter((x) => x.shotFirst).length, e.length));
