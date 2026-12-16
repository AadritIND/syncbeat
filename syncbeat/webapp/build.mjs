import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Build the syncBeat web app into website/app/.
 *
 * The new React renderer is built with Vite (target "web"), then wrapped with
 * the browser bridge (`web/native/shim.js`) instead of Electron. Personal data
 * stays in localStorage on the visitor's device; only YouTube traffic goes
 * through the syncBeat web relay.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.dirname(here); // syncbeat/
const repoDir = path.dirname(appDir);
const webDir = path.join(here, 'web');
const assetsDir = path.join(appDir, 'assets');
const siteAppDir = path.join(repoDir, 'website', 'app');

await rm(siteAppDir, { recursive: true, force: true });
await mkdir(siteAppDir, { recursive: true });

const viteBin = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js');
const build = spawnSync(
  process.execPath,
  [viteBin, 'build', '--config', path.join(appDir, 'renderer', 'vite.config.mjs')],
  { cwd: appDir, env: { ...process.env, SYNCBEAT_TARGET: 'web' }, stdio: 'inherit' }
);
if (build.status !== 0) process.exit(build.status || 1);

// Browser bridge + relay adapter.
await cp(webDir, siteAppDir, { recursive: true });
await cp(assetsDir, path.join(siteAppDir, 'assets'), { recursive: true });
await cp(
  path.join(appDir, 'mobile', 'web', 'native', 'roomClient.js'),
  path.join(siteAppDir, 'native', 'roomClient.js')
);

let youtube = await readFile(path.join(appDir, 'electron', 'youtube.js'), 'utf8');
youtube = youtube.replace(/^'use strict';\s*/, '');
youtube = youtube.replaceAll('await fetch(', 'await httpFetch(');
youtube = youtube.replace(/module\.exports = \{[\s\S]*$/m, 'export { search, suggestions, related, resolveAudio, forgetStream };\n');
await writeFile(
  path.join(siteAppDir, 'native', 'youtube.js'),
  `import { httpFetch } from './http.js';\n\n${youtube}`,
  'utf8'
);

/* ------------------------------------------------------------------ */
/* index.html                                                          */
/* ------------------------------------------------------------------ */

let html = await readFile(path.join(siteAppDir, 'index.html'), 'utf8');

html = html.replace(/<title>.*?<\/title>/, '<title>syncBeat · Web app</title>');
html = html.replace(
  /content="default-src[^"]*"/,
  `content="default-src 'self'; img-src 'self' https: data:; media-src 'self' https: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self' https: wss:;"`
);
html = html.replace(
  '<meta name="viewport" content="width=device-width, initial-scale=1" />',
  `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#101110" />
    <meta name="description" content="syncBeat in your browser. Search, play and share a synced listening room. Your library stays on this device." />
    <link rel="icon" href="/app/assets/icon.png" />`
);

if (!html.includes('native/shim.js')) {
  const shimTag = '    <script type="module" src="native/shim.js"></script>\n';
  const index = html.indexOf('<script type="module"');
  html = index >= 0 ? `${html.slice(0, index)}${shimTag}${html.slice(index)}` : html.replace('</head>', `${shimTag}</head>`);
}
await writeFile(path.join(siteAppDir, 'index.html'), html, 'utf8');

/* ------------------------------------------------------------------ */
/* Fonts live under /app/assets on the site                            */
/* ------------------------------------------------------------------ */

const bundleDir = path.join(siteAppDir, 'bundle');
for (const file of await readdir(bundleDir)) {
  if (!file.endsWith('.css')) continue;
  const target = path.join(bundleDir, file);
  const css = await readFile(target, 'utf8');
  if (!css.includes('/assets/')) continue;
  await writeFile(target, css.replaceAll('/assets/', '/app/assets/'), 'utf8');
}

console.log(`syncBeat web app ready: ${siteAppDir}`);
