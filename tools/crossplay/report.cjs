/**
 * Merges every platform's round records from a cross-platform stress run into one report:
 * a verdict per match, a platform-vs-platform matrix, and per-platform numbers.
 *
 *   node tools/crossplay/report.cjs <results dir> [--json out.json]
 *
 * <results dir> holds one folder per platform (any depth) with round-*.json files.
 * Exit code 1 if any match desynced (state hashes differ between platforms).
 */
const fs = require('fs');
const path = require('path');

const dir = process.argv[2] || 'crossplay-results';
const jsonOut = (() => { const i = process.argv.indexOf('--json'); return i > 0 ? process.argv[i + 1] : null; })();

const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/^round-.*\.json$/.test(e.name)) files.push(p); } })(dir);
const recs = files.map((f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }).filter(Boolean);
if (!recs.length) { console.log('No round results found.'); process.exit(0); }

const labelOf = new Map(recs.map((r) => [r.id, r.label]));
const runnerOf = new Map(recs.filter((r) => r.runner).map((r) => [r.id, r.runner]));
const rooms = new Map();
for (const r of recs) { const k = r.code; if (!rooms.has(k)) rooms.set(k, []); rooms.get(k).push(r); }

const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const secs = (ms) => (ms == null ? '–' : `${(ms / 1000).toFixed(1)} s`);

function judge(list) {
  const any = list[0];
  const expected = any.players;
  const by = new Map(list.map((r) => [r.id, r]));
  const problems = [];
  const missingRec = expected.filter((p) => !by.has(p));
  for (const p of missingRec) problems.push({ kind: 'no-record', who: p, text: `${labelOf.get(p) ?? p}: no result (its machine never got there)` });
  for (const r of list) if (r.error?.startsWith('missed')) problems.push({ kind: 'not-ready', who: r.id, text: `${r.label}: machine not ready in time` });
  const present = list.filter((r) => !r.error?.startsWith('missed'));
  const notJoined = present.filter((r) => !r.startedAt);
  const rtcText = (r) => (r.rtc?.length ? `; WebRTC: ${r.rtc.map((p) => `[${p.states || 'no state change'}; ours ${Object.entries(p.local).map(([k, v]) => `${v} ${k}`).join(' ') || 'none'}, theirs ${Object.entries(p.remote).map(([k, v]) => `${v} ${k}`).join(' ') || 'none'}]`).join(' ')}` : '');
  for (const r of notJoined) problems.push({ kind: 'no-connect', who: r.id, text: `${r.label} never got into the match (last: ${r.lastLobby ?? r.lastMode ?? '?'}${r.messages.length ? `, "${r.messages.at(-1)}"` : ''})${rtcText(r)}` });
  // State check: every pair of records agrees on every frame they both hashed.
  let common = 0, bad = 0, firstBad = null, badPair = null;
  for (let i = 0; i < present.length; i++) for (let j = i + 1; j < present.length; j++) {
    const a = present[i].hashes, b = present[j].hashes;
    for (const f of Object.keys(a)) if (f in b) { common++; if (a[f] !== b[f]) { bad++; if (firstBad === null || Number(f) < firstBad) { firstBad = Number(f); badPair = [present[i].label, present[j].label]; } } }
  }
  if (bad) problems.push({ kind: 'desync', text: `DESYNC: ${bad}/${common} shared frame hashes differ, first at frame ${firstBad} (${badPair.join(' vs ')})` });
  for (const r of present) {
    const ds = r.samples.filter((s) => s.desync != null).map((s) => s.desync);
    const rs = Math.max(0, ...r.sessions.map((s) => s.stats?.resyncs ?? 0));
    if (ds.length || rs) problems.push({ kind: 'game-desync', who: r.id, text: `${r.label}: the game itself flagged a desync${ds.length ? ` at frame ${ds[0]}` : ''}${rs ? `, ${rs} state repairs` : ''}` });
    const drops = Math.max(0, ...r.sessions.map((s) => s.stats?.drops ?? 0));
    if (drops && !r.rejoinPlanned && !list.some((x) => x.rejoinPlanned)) problems.push({ kind: 'drop', who: r.id, text: `${r.label} saw ${drops} player drop(s) a bot took over` });
    const dropped = r.messages.find((m) => /dropped|left|lost/i.test(m));
    if (dropped && r.startedAt && !r.rejoinPlanned) problems.push({ kind: 'left', who: r.id, text: `${r.label}: "${dropped}"` });
    const lateReload = r.reloadAt && r.reloadAt > r.t0 + r.slot * 1000 - 70_000;
    if (r.rejoinPlanned && r.reloadAt && !r.rejoinedAt && lateReload) problems.push({ kind: 'note', who: r.id, text: `${r.label} reloaded too close to the end of the slot to judge the rejoin` });
    else if (r.rejoinPlanned && r.reloadAt && !r.rejoinedAt) problems.push({ kind: 'rejoin-fail', who: r.id, text: `${r.label} reloaded mid-match and did NOT get back in` });
    if (r.errors?.length) problems.push({ kind: 'errors', who: r.id, text: `${r.label}: ${r.errors.length} page error(s), first: ${r.errors[0].slice(0, 160)}` });
  }
  const stats = present.map((r) => {
    const on = r.samples.filter((s) => s.mode === 'online' && s.frame != null);
    const sp = on.length > 1 ? (on.at(-1).frame - on[0].frame) / Math.max(1, on.at(-1).t - on[0].t) / 60 : null;
    const fin = r.sessions.at(-1)?.stats;
    return {
      id: r.id, label: r.label, joinS: r.joinedAt && r.openedAt ? (r.joinedAt - r.openedAt) / 1000 : null,
      speed: sp, rtt: avg(on.flatMap((s) => s.rtt ?? [])), stallPct: fin ? (100 * fin.stalls) / Math.max(1, fin.frame + fin.stalls) : null,
      rbps: fin && on.length > 1 ? fin.rollbacks / Math.max(1, on.at(-1).t - on[0].t) : null, fps: avg(on.map((s) => s.fps).filter((x) => x)),
      rejoinS: r.rejoinedAt ? (r.rejoinedAt - r.reloadAt) / 1000 : null,
    };
  });
  const kinds = new Set(problems.map((p) => p.kind));
  const verdict = kinds.has('desync') || kinds.has('game-desync') ? 'DESYNC'
    : kinds.has('no-record') || kinds.has('not-ready') ? 'SKIPPED'
      : kinds.has('no-connect') ? 'NO CONNECT'
        : kinds.has('rejoin-fail') ? 'REJOIN FAIL'
          : kinds.has('drop') || kinds.has('left') ? 'DROP'
            : 'OK';
  return { code: any.code, room: any.room, round: any.round, kind: any.kind, players: expected, host: any.host, rejoin: list.find((r) => r.rejoinPlanned)?.id ?? null, verdict, problems, stats, hashesCompared: common };
}

const results = [...rooms.values()].map(judge).sort((a, b) => a.round - b.round || a.room.localeCompare(b.room));
const ids = [...labelOf.keys()];
const L = (id) => labelOf.get(id) ?? id;
const out = [];
out.push('# Cross-platform stress test', '');
const count = (v) => results.filter((r) => r.verdict === v).length;
out.push(`**${results.length} matches:** ${['OK', 'DESYNC', 'NO CONNECT', 'DROP', 'REJOIN FAIL', 'SKIPPED'].map((v) => `${count(v)} ${v}`).join(', ')}. State hashes compared: ${results.reduce((a, r) => a + r.hashesCompared, 0)}.`, '');

// Matrix: 1v1 verdicts (host listed first in each match).
out.push('## Platform vs platform (1v1)', '', `| | ${ids.map(L).join(' | ')} |`, `|---|${ids.map(() => '---').join('|')}|`);
for (const a of ids) {
  out.push(`| **${L(a)}** | ${ids.map((b) => {
    if (a === b) return '–';
    const m = results.filter((r) => r.kind === '1v1' && r.players.includes(a) && r.players.includes(b));
    return m.length ? m.map((r) => (r.verdict === 'OK' ? '✓' : r.verdict)).join(', ') : '';
  }).join(' | ')} |`);
}
out.push('');
if (runnerOf.size) out.push(`Machines: ${[...new Set(runnerOf.values())].map((m) => `${m} = ${ids.filter((i) => runnerOf.get(i) === m).map(L).join(', ')}`).join('; ')}. Each machine plays its own round robin through a relay on that machine (players on different machines don't meet).`, '');

out.push('## Every match', '', '| Round | Players (host first) | Verdict | Join | Sim speed | Ping | Ticks waited | Fps | Rejoin | Problems |', '|---|---|---|---|---|---|---|---|---|---|');
for (const r of results) {
  const st = (f) => r.stats.map((s) => f(s)).join(' / ');
  out.push(`| ${r.round} | ${r.players.map(L).join(' v ')} | ${r.verdict} | ${st((s) => (s.joinS == null ? '–' : `${s.joinS.toFixed(0)}s`))} | ${st((s) => (s.speed == null ? '–' : `${Math.round(s.speed * 100)}%`))} | ${st((s) => (s.rtt == null ? '–' : `${Math.round(s.rtt)}`))} | ${st((s) => (s.stallPct == null ? '–' : `${s.stallPct.toFixed(1)}%`))} | ${st((s) => (s.fps == null ? '–' : `${Math.round(s.fps)}`))} | ${r.rejoin ? `${L(r.rejoin)}: ${r.stats.find((s) => s.id === r.rejoin)?.rejoinS != null ? `${r.stats.find((s) => s.id === r.rejoin).rejoinS.toFixed(0)} s` : 'no'}` : ''} | ${r.problems.map((p) => p.text).join('; ').replace(/\|/g, '/')} |`);
}
out.push('', '(Join, sim speed, ping, ticks waited and fps are listed per player in the order the players column gives. Sim speed 100% = 60 game frames a second.)');

// Per platform.
out.push('', '## Per platform', '', '| Platform | Matches | OK | Never got in | Desync | Avg join | Avg sim speed | Avg ticks waited | Avg fps |', '|---|---|---|---|---|---|---|---|---|');
for (const id of ids) {
  const mine = results.filter((r) => r.players.includes(id));
  const st = mine.flatMap((r) => r.stats.filter((s) => s.id === id));
  const f = (a, d = 0, unit = '') => (a == null ? '–' : `${a.toFixed(d)}${unit}`);
  out.push(`| ${L(id)} | ${mine.length} | ${mine.filter((r) => r.verdict === 'OK').length} | ${mine.filter((r) => r.problems.some((p) => p.kind === 'no-connect' && p.who === id)).length} | ${mine.filter((r) => r.verdict === 'DESYNC').length} | ${f(avg(st.map((s) => s.joinS).filter((x) => x != null)), 1, ' s')} | ${f(avg(st.map((s) => s.speed).filter((x) => x != null)) * 100 || null, 0, '%')} | ${f(avg(st.map((s) => s.stallPct).filter((x) => x != null)), 1, '%')} | ${f(avg(st.map((s) => s.fps).filter((x) => x != null)))} |`);
}
console.log(out.join('\n'));
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(results, null, 1));
process.exit(results.some((r) => r.verdict === 'DESYNC') ? 1 : 0);
