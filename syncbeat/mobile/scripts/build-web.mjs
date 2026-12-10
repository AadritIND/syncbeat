import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mobileDir = path.dirname(here);
const appDir = path.dirname(mobileDir);
const wwwDir = path.join(mobileDir, 'www');
const webDir = path.join(mobileDir, 'web');
const srcDir = path.join(appDir, 'src');
const assetsDir = path.join(appDir, 'assets');

await rm(wwwDir, { recursive: true, force: true });
await mkdir(wwwDir, { recursive: true });

// Start from the real desktop renderer so a desktop fix is a mobile fix.
await cp(srcDir, wwwDir, { recursive: true });
await cp(webDir, wwwDir, { recursive: true });
await cp(assetsDir, path.join(wwwDir, 'assets'), { recursive: true });

/* ------------------------------------------------------------------ */
/* index.html: phone viewport, mobile stylesheet, native shim          */
/* ------------------------------------------------------------------ */

let html = await readFile(path.join(wwwDir, 'index.html'), 'utf8');

html = html.replace(
  '<meta charset="utf-8" />',
  `<meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1, user-scalable=no" />
    <meta name="theme-color" content="#f6efe4" />
    <meta name="color-scheme" content="light" />`
);

html = html.replace(
  "connect-src 'self' https:;",
  "connect-src 'self' https: wss: ws:;"
);

html = html.replace(
  '    <link rel="stylesheet" href="theme.css" />',
  `    <link rel="stylesheet" href="theme.css" />
    <link rel="stylesheet" href="mobile.css" />`
);

html = html.replace(
  '<script type="module" src="app.js"></script>',
  `<script type="module" src="native/shim.js"></script>
    <script type="module" src="app.js"></script>`
);

html = html.replace(
  '<html lang="en" data-accent="ember">',
  '<html lang="en" data-accent="ember" data-android="true">'
);

await writeFile(path.join(wwwDir, 'index.html'), html, 'utf8');

/* ------------------------------------------------------------------ */
/* youtube.js: Node fetch -> native OkHttp fetch                       */
/* ------------------------------------------------------------------ */

let youtube = await readFile(path.join(appDir, 'electron', 'youtube.js'), 'utf8');
youtube = youtube.replace(/^'use strict';\s*/, '');
youtube = youtube.replaceAll('await fetch(', 'await httpFetch(');
youtube = youtube.replace(/module\.exports = \{[\s\S]*$/m, 'export { search, suggestions, related, resolveAudio, forgetStream };\n');

await writeFile(
  path.join(wwwDir, 'native', 'youtube.js'),
  `import { httpFetch } from './http.js';\n\n${youtube}`,
  'utf8'
);

/* ------------------------------------------------------------------ */
/* app.js: deep links, Android back, always-on debug handle            */
/* ------------------------------------------------------------------ */

let app = await readFile(path.join(wwwDir, 'app.js'), 'utf8');

if (!app.includes('syncbeat:join')) {
  app += `

/* ----------------------------------------------------------------
   Android shell glue
   ---------------------------------------------------------------- */

window.__syncbeat = { state, player, navigate, ctx, store };

function androidRoomCode(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  let code = '';
  try {
    const url = new URL(text);
    code = url.searchParams.get('room') || '';
    if (!code) {
      const segments = url.pathname.split('/').filter(Boolean);
      code = segments.pop() || '';
    }
    if (!code && /^[a-z0-9]{4,8}$/i.test(url.hostname)) code = url.hostname;
  } catch {
    code = text;
  }
  return code.replace(/[^a-z0-9]/gi, '').slice(0, 8).toUpperCase();
}

function androidHandleJoin(raw) {
  const target = String(raw || '').trim();
  if (!target) return;
  const current = activeRoom();
  // Opening your own invite must not tear down the room you are hosting.
  if (current && androidRoomCode(target) === String(current.code || '').toUpperCase()) {
    state.pendingJoin = null;
    if (state.view !== 'room') navigate('room');
    return;
  }
  joinRoom(target);
}

window.addEventListener('syncbeat:join', (event) => {
  androidHandleJoin(event.detail?.url || event.detail?.code || '');
});

window.addEventListener('syncbeat:back', () => {
  if (modalStack.length) {
    closeModal();
    return;
  }
  if (state.drawerOpen) {
    setDrawer(false);
    return;
  }
  if (state.view !== 'home') {
    navigate('home');
    return;
  }
  api.window.minimize();
});

api.consumeLaunchUrl?.()
  .then((url) => {
    if (url) {
      androidHandleJoin(url);
      return;
    }
    // Android may have reloaded the WebView while the app was frozen. Pick
    // the listening room back up instead of dropping the user on the home tab.
    api.room.resume?.().catch(() => {});
  })
  .catch(() => {});
`;
}

await writeFile(path.join(wwwDir, 'app.js'), app, 'utf8');

console.log(`syncBeat mobile web bundle ready: ${wwwDir}`);
