/**
 * Who plays whom, and when, in a cross-platform stress run (see crossplay.yml).
 *
 * Every platform plays every other one in a 1v1 (a round robin: several rooms at once, each
 * platform in at most one), hosts in turn, and then they all meet in free-for-alls of up to six.
 * Every runner computes the same schedule from the same inputs, and rounds start on the wall
 * clock (start + round * slot), so machines that never talk to each other still line up.
 *
 *   node tools/crossplay/schedule.cjs chrome,firefox,safari,iphone,pixel,android,ios [cycles]
 */

/** Rounds of the round robin (circle method), then the free-for-alls. */
function schedule(ids, cycles = 1, opts = {}) {
  const rounds = [];
  const list = ids.length % 2 ? [...ids, null] : [...ids];
  const n = list.length;
  for (let c = 0; c < cycles; c++) {
    for (let r = 0; r < n - 1; r++) {
      const rooms = [];
      for (let i = 0; i < n / 2; i++) {
        const a = list[i], b = list[n - 1 - i];
        if (!a || !b) continue;
        // Alternate the host so each platform both hosts and joins; flip it every cycle.
        const flip = (r + i + c) % 2 === 1;
        const host = flip ? b : a, guest = flip ? a : b;
        rooms.push({ players: [host, guest], host, rejoin: opts.rejoinAll || (r + c) % 3 === 2 ? guest : null });
      }
      rounds.push({ kind: '1v1', rooms });
      // rotate everything but the first
      list.splice(1, 0, list.pop());
    }
    // Free-for-alls: six at a time, the ones sitting out take turns.
    for (let k = 0; k < (opts.ffaRounds ?? 2); k++) {
      const sitOut = ids.length > 6 ? ids.filter((_, j) => (j + k + c) % ids.length < ids.length - 6) : [];
      const players = ids.filter((x) => !sitOut.includes(x));
      const host = players[(k + c) % players.length];
      rounds.push({ kind: 'ffa', rooms: [{ players: [host, ...players.filter((x) => x !== host)], host, rejoin: k % 2 ? players[(k + c + 2) % players.length] : null }] });
    }
  }
  rounds.forEach((r, i) => r.rooms.forEach((room, j) => { room.id = `r${i}m${j}`; }));
  return rounds;
}

module.exports = { schedule };

if (require.main === module) {
  const ids = (process.argv[2] || 'chrome,firefox,safari,iphone,pixel,android,ios').split(',');
  const rounds = schedule(ids, Number(process.argv[3] || 1));
  rounds.forEach((r, i) => console.log(`round ${i} (${r.kind}): ${r.rooms.map((m) => `${m.players.join(' v ')}${m.rejoin ? ` [${m.rejoin} reloads]` : ''}`).join(' | ')}`));
}
