/**
 * Turn a stress test's recordings (one folder per player with pov.webm and
 * stats.json) into MP4s: each player's view, plus all four side by side,
 * lined up on the moment each one's match started.
 *
 *   node tools/stress-video.cjs results/ videos/
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const [dir = 'results', out = 'videos'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const runs = fs.readdirSync(dir).map((d) => path.join(dir, d)).filter((d) => fs.existsSync(path.join(d, 'pov.webm')) && fs.existsSync(path.join(d, 'stats.json')))
  .map((d) => ({ d, s: JSON.parse(fs.readFileSync(path.join(d, 'stats.json'), 'utf8')) }))
  .filter((r) => r.s.matchStart)
  .sort((a, b) => (a.s.final?.local ?? 9) - (b.s.final?.local ?? 9));
const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' });
const enc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
const slug = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-');
for (const r of runs) {
  r.skip = Math.max(0, (r.s.matchStart - r.s.videoStart) / 1000 - 3); // keep the countdown
  ff(['-ss', r.skip.toFixed(2), '-i', path.join(r.d, 'pov.webm'), ...enc, path.join(out, `pov-${slug(r.s.name)}.mp4`)]);
}
const seconds = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim());
if (runs.length >= 2) {
  // Each player's trimmed MP4. A player who left early freezes on their last frame, so the grid runs as long as the longest.
  const povs = runs.map((r) => path.join(out, `pov-${slug(r.s.name)}.mp4`));
  const length = Math.max(...povs.map(seconds));
  const inputs = povs.flatMap((f) => ['-i', f]);
  const pad = 'tpad=stop_mode=clone:stop=-1';
  const name = (r) => r.s.name.replace(/[^A-Za-z0-9 ]/g, '') + (r.s.endedEarly ? ' (dropped - a bot took over)' : '');
  const labels = runs.map((r, i) => `[${i}:v]scale=960:540,setsar=1,${pad},drawtext=text='${name(r)}':x=12:y=h-34:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.5:boxborderw=6[v${i}]`);
  const n = runs.length;
  // Up to six players: 2 side by side, 3-4 in a 2x2 grid, 5-6 in a 3x2 grid.
  const layout = n === 2 ? 'hstack=inputs=2' : n === 3 ? 'xstack=inputs=3:layout=0_0|w0_0|0_h0' : n === 4 ? 'xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0'
    : `xstack=inputs=${n}:layout=${['0_0', 'w0_0', 'w0+w0_0', '0_h0', 'w0_h0', 'w0+w0_h0'].slice(0, n).join('|')}${n === 5 ? ':fill=black' : ''}`;
  const filter = `${labels.join(';')};${runs.map((_, i) => `[v${i}]`).join('')}${layout},scale=1920:-2[out]`;
  try {
    ff([...inputs, '-filter_complex', filter, '-map', '[out]', '-t', length.toFixed(2), ...enc, path.join(out, 'all-players.mp4')]);
  } catch {
    // ffmpeg without drawtext: the same grid without names.
    const plain = `${runs.map((_, i) => `[${i}:v]scale=960:540,setsar=1,${pad}[v${i}]`).join(';')};${runs.map((_, i) => `[v${i}]`).join('')}${layout},scale=1920:-2[out]`;
    ff([...inputs, '-filter_complex', plain, '-map', '[out]', '-t', length.toFixed(2), ...enc, path.join(out, 'all-players.mp4')]);
  }
}
console.log(fs.readdirSync(out).join('\n'));
