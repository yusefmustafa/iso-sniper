/**
 * Writes the phone apps' bundled pages (app-shell/, Capacitor's webDir). The apps show the live site
 * (capacitor.config.ts server.url), so all they carry is the page shown when the site can't load.
 *   node tools/app-shell.cjs            (CAP_SERVER_URL, default https://snipefight.com/)
 */
const fs = require('fs');
const path = require('path');
const url = process.env.CAP_SERVER_URL || 'https://snipefight.com/';
const out = path.join(__dirname, '..', 'app-shell');
const html = fs.readFileSync(path.join(__dirname, 'app-shell.html'), 'utf8').replace('__SERVER_URL__', url);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, 'offline.html'), html);
console.log(`app-shell/ written (game at ${url})`);
