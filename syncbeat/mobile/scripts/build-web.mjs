import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mobileDir = path.dirname(here);
const appDir = path.dirname(mobileDir);
const wwwDir = path.join(mobileDir, 'www');
const webDir = path.join(mobileDir, 'web');
const nativeDir = path.join(webDir, 'native');
const assetsDir = path.join(appDir, 'assets');

await rm(wwwDir, { recursive: true, force: true });
await mkdir(wwwDir, { recursive: true });

// Build the React renderer for Android. Vite swaps the HTML audio player for
// the native Media3 player (see renderer/vite.config.mjs).
const viteBin = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js');
const build = spawnSync(
  process.execPath,
  [viteBin, 'build', '--config', path.join(appDir, 'renderer', 'vite.config.mjs')],
  { cwd: appDir, env: { ...process.env, SYNCBEAT_TARGET: 'mobile' }, stdio: 'inherit' }
);
if (build.status !== 0) process.exit(build.status || 1);

// Native bridge files (Capacitor shim, OkHttp adapter, room client, updater).
await mkdir(path.join(wwwDir, 'native'), { recursive: true });
for (const file of ['shim.js', 'http.js', 'roomClient.js', 'updater.js']) {
  await cp(path.join(nativeDir, file), path.join(wwwDir, 'native', file));
}
await cp(assetsDir, path.join(wwwDir, 'assets'), { recursive: true });

let youtube = await readFile(path.join(appDir, 'electron', 'youtube.js'), 'utf8');
youtube = youtube.replace(/^'use strict';\s*/, '');
youtube = youtube.replaceAll('await fetch(', 'await httpFetch(');
youtube = youtube.replace(/module\.exports = \{[\s\S]*$/m, 'export { search, suggestions, related, resolveAudio, forgetStream, warmUp };\n');
await writeFile(
  path.join(wwwDir, 'native', 'youtube.js'),
  `import { httpFetch } from './http.js';\n\n${youtube}`,
  'utf8'
);

/* ------------------------------------------------------------------ */
/* index.html: phone viewport, CSP, native shim before the app bundle  */
/* ------------------------------------------------------------------ */

let html = await readFile(path.join(wwwDir, 'index.html'), 'utf8');

html = html.replace(
  '<meta name="viewport" content="width=device-width, initial-scale=1" />',
  `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1, user-scalable=no" />
    <meta name="theme-color" content="#101110" />`
);

html = html.replace(
  "connect-src 'self' https:;",
  "connect-src 'self' https: wss: ws: http://127.0.0.1:* ws://127.0.0.1:*;"
);

if (!html.includes('native/shim.js')) {
  const shimTag = '    <script type="module" src="native/shim.js"></script>\n';
  const index = html.indexOf('<script type="module"');
  html = index >= 0 ? `${html.slice(0, index)}${shimTag}${html.slice(index)}` : html.replace('</head>', `${shimTag}</head>`);
}

await writeFile(path.join(wwwDir, 'index.html'), html, 'utf8');

console.log(`syncBeat mobile web bundle ready: ${wwwDir}`);
