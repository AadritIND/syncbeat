import { cp, mkdir, readFile, rm, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Build the syncBeat web app into website/app/.
 *
 * The web app is the same renderer as the desktop app, with a browser bridge
 * (`web/native/shim.js`) instead of Electron. Personal data stays in
 * localStorage on the visitor's device; only YouTube traffic goes through the
 * syncBeat web relay.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.dirname(here); // syncbeat/
const srcDir = path.join(appDir, 'src');
const assetsDir = path.join(appDir, 'assets');
const webDir = path.join(here, 'web');
const siteAppDir = path.join(path.dirname(appDir), 'website', 'app');
const mobileRoomClient = path.join(appDir, 'mobile', 'web', 'native', 'roomClient.js');

await rm(siteAppDir, { recursive: true, force: true });
await mkdir(siteAppDir, { recursive: true });

// Start from the real desktop renderer so a desktop fix is a web fix.
await cp(srcDir, siteAppDir, { recursive: true });
await cp(webDir, siteAppDir, { recursive: true });
await cp(assetsDir, path.join(siteAppDir, 'assets'), { recursive: true });
await cp(mobileRoomClient, path.join(siteAppDir, 'native', 'roomClient.js'));

/* ------------------------------------------------------------------ */
/* youtube.js: Node fetch -> relay fetch                               */
/* ------------------------------------------------------------------ */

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

html = html.replace(
  '<meta charset="utf-8" />',
  `<meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#f6efe4" />
    <meta name="color-scheme" content="light" />
    <meta name="description" content="syncBeat in your browser. Search, play and share a synced listening room. Your library stays on this device." />
    <link rel="icon" href="assets/icon.png" />`
);

html = html.replace(
  /content="default-src[^"]*"/,
  'content="default-src \'self\'; img-src \'self\' https: data:; media-src \'self\' https: blob:; style-src \'self\' \'unsafe-inline\'; font-src \'self\'; script-src \'self\'; connect-src \'self\' https: wss:;"'
);

html = html.replace(
  '<title>syncBeat</title>',
  '<title>syncBeat · Web app</title>'
);

html = html.replace(
  '    <link rel="stylesheet" href="theme.css" />',
  `    <link rel="stylesheet" href="theme.css" />
    <link rel="stylesheet" href="web.css" />`
);

html = html.replace(
  '<script type="module" src="app.js"></script>',
  `<script type="module" src="native/shim.js"></script>
    <script type="module" src="app.js"></script>`
);

html = html.replaceAll('/assets/', 'assets/');
await writeFile(path.join(siteAppDir, 'index.html'), html, 'utf8');

/* ------------------------------------------------------------------ */
/* app.js: web glue                                                    */
/* ------------------------------------------------------------------ */

let app = await readFile(path.join(siteAppDir, 'app.js'), 'utf8');
app = app.replaceAll('/assets/', 'assets/');

app += `

/* ----------------------------------------------------------------
   Web app glue
   ---------------------------------------------------------------- */

window.__syncbeat = { state, player, navigate, ctx, store };

window.addEventListener('syncbeat:join', (event) => {
  const target = event.detail?.url || event.detail?.code || '';
  if (!target) return;
  const current = activeRoom();
  const code = String(target).toUpperCase();
  if (current && String(current.code || '').toUpperCase() === code) {
    if (state.view !== 'room') navigate('room');
    return;
  }
  joinRoom(target);
});
`;

await writeFile(path.join(siteAppDir, 'app.js'), app, 'utf8');

/* ------------------------------------------------------------------ */
/* player.js: absolute stream URLs                                     */
/* ------------------------------------------------------------------ */

let player = await readFile(path.join(siteAppDir, 'player.js'), 'utf8');
player = player.replace(
  "const MAX_RECOVERIES = 8;",
  "import { API_BASE } from './config.js';\n\nconst MAX_RECOVERIES = 8;"
);
player = player.replace('this.audio.src = `/api/stream/', 'this.audio.src = `${API_BASE}/api/stream/');
player = player.replace('this.audio.src = `/api/stream/', 'this.audio.src = `${API_BASE}/api/stream/');

// The player also rebuilds the URL when a stream dies mid-song.
player = player.replace(
  '`/api/stream/${encodeURIComponent(trackId)}?retry=${Date.now()}${bypass}`',
  '`${API_BASE}/api/stream/${encodeURIComponent(trackId)}?retry=${Date.now()}${bypass}`'
);

await writeFile(path.join(siteAppDir, 'player.js'), player, 'utf8');

/* ------------------------------------------------------------------ */
/* styles: relative font paths                                         */
/* ------------------------------------------------------------------ */

for (const file of await readdir(siteAppDir)) {
  if (!file.endsWith('.css')) continue;
  const target = path.join(siteAppDir, file);
  const css = await readFile(target, 'utf8');
  if (!css.includes('/assets/')) continue;
  await writeFile(target, css.replaceAll('/assets/', 'assets/'), 'utf8');
}

console.log(`syncBeat web app ready: ${siteAppDir}`);
