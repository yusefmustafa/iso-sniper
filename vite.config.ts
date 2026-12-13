/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The dev build (VITE_DEV_TOOLS=1, published at snipefight.com/dev/) keeps the internal tools
 * (see src/devTools.ts). Its page is marked so search engines skip it and you can tell it apart.
 */
function devBuildPage(): Plugin {
  // Set by the Pages workflow: which branch + commit this dev build came from, e.g. "dev a1b2c3d · Nov 30 19:50 UTC".
  const label = (process.env.VITE_BUILD_LABEL ?? '').replace(/[<>&"]/g, '');
  const tag = label ? `DEV BUILD · ${label}` : 'DEV BUILD';
  return {
    name: 'dev-build-page',
    transformIndexHtml(html) {
      return html
        .replace('<title>Snipefight</title>', '<title>Snipefight (dev)</title>\n    <meta name="robots" content="noindex, nofollow" />')
        .replaceAll('https://snipefight.com/', 'https://snipefight.com/dev/') // its link previews use its own cards
        .replace('<body>', '<body>\n    <div style="position:fixed;top:0;right:50%;transform:translateX(50%);z-index:9999;pointer-events:none;white-space:nowrap;font:700 9px/1 system-ui,sans-serif;letter-spacing:.08em;color:#14161c;background:#ffd23f;padding:2px 6px;border-radius:0 0 4px 4px;opacity:.85">' + tag + '</div>');
    },
    // The match-link pages (public/N/) are copied as is: point their preview cards and links at /dev/ too.
    writeBundle(opts) {
      for (const n of [1, 2, 3, 4, 5]) {
        const f = join(opts.dir ?? 'dist', String(n), 'index.html');
        if (existsSync(f)) writeFileSync(f, readFileSync(f, 'utf8').replaceAll('https://snipefight.com/', 'https://snipefight.com/dev/'));
      }
    },
  };
}

/**
 * Every build writes version.json ({ protocol, build, built }) and knows its own build id
 * (import.meta.env.VITE_BUILD_ID). The iPhone app ships a copy of the game and on launch reads the
 * live site's version.json: if the site is a newer build it switches to it (src/native.ts).
 */
const PROTOCOL = Number(/PROTOCOL_VERSION = (\d+)/.exec(readFileSync('src/net/channel.ts', 'utf8'))?.[1] ?? 0);
const BUILT = Date.now();
const BUILD_ID = `${(process.env.GITHUB_SHA ?? 'local').slice(0, 7)}-${BUILT}`;
function versionFile(): Plugin {
  return {
    name: 'version-file',
    writeBundle(opts) {
      writeFileSync(join(opts.dir ?? 'dist', 'version.json'), JSON.stringify({ protocol: PROTOCOL, build: BUILD_ID, built: BUILT }) + '\n');
    },
  };
}

export default defineConfig(({ mode }) => {
  const devTools = loadEnv(mode, process.cwd(), 'VITE_').VITE_DEV_TOOLS === '1' || process.env.VITE_DEV_TOOLS === '1';
  return {
    base: './', // relative paths, so the build works on any static host or subfolder (the dev build lives in /dev/)
    build: { target: 'es2022' },
    plugins: devTools ? [devBuildPage(), versionFile()] : [versionFile()],
    define: { 'import.meta.env.VITE_BUILD_ID': JSON.stringify(BUILD_ID), 'import.meta.env.VITE_BUILT': JSON.stringify(String(BUILT)) },
    // Tests run with the parked content on (src/devTools.ts PARKED), so its code stays covered.
    test: { env: { VITE_PARKED: '1' }, setupFiles: ['tests/setup.ts'] },
  };
});
