#!/usr/bin/env node
/**
 * Copies a finished web build into the desktop app (desktop/web) and records which flavor it is.
 *   node tools/desktop-web.cjs prod   <- dist      (npm run build), served as https://snipefight.com/
 *   node tools/desktop-web.cjs dev    <- dist/dev  (npm run build:dev), served as https://snipefight.com/dev/
 * Used by `npm run build:desktop` / `build:desktop:dev`. See docs/desktop.md.
 */
const fs = require('node:fs');
const path = require('node:path');
const flavor = process.argv[2] === 'dev' ? 'dev' : 'prod';
const root = path.join(__dirname, '..');
const src = path.join(root, flavor === 'dev' ? 'dist/dev' : 'dist');
const out = path.join(root, 'desktop', 'web');
if (!fs.existsSync(path.join(src, 'index.html'))) { console.error(`No web build in ${src}: run the build first.`); process.exit(1); }
fs.rmSync(out, { recursive: true, force: true });
// The prod dist also holds the dev build (dist/dev) when both were built: leave it out.
fs.cpSync(src, out, { recursive: true, filter: (f) => !(flavor === 'prod' && path.relative(src, f) === 'dev') });
fs.writeFileSync(path.join(out, 'flavor.json'), JSON.stringify({ flavor, base: flavor === 'dev' ? '/dev/' : '/' }));
let bytes = 0;
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else bytes += fs.statSync(p).size; } };
walk(out);
console.log(`desktop/web <- ${path.relative(root, src)} (${flavor}, ${(bytes / 1e6).toFixed(1)} MB)`);
