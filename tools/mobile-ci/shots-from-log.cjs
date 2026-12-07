// Rebuilds the screenshots that tools/mobile-ci/dump-shots.sh printed into a job log.
//   node tools/mobile-ci/shots-from-log.cjs <job.log> <out dir>
const fs = require('fs');
const [log, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const parts = {};
for (const line of fs.readFileSync(log, 'utf8').split('\n')) {
  const m = /SHOT (\S+) (\S+)\s*$/.exec(line);
  if (m) (parts[m[1]] ??= []).push(m[2]);
}
for (const [name, p] of Object.entries(parts)) {
  fs.writeFileSync(`${out}/${name}.jpg`, Buffer.from(p.join(''), 'base64'));
  console.log(`${out}/${name}.jpg`);
}
