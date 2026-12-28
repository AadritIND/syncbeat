'use strict';

const {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  Menu,
  shell,
  globalShortcut,
  nativeImage,
  screen,
  Tray,
} = require('electron');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { Readable } = require('stream');
const QRCode = require('qrcode');

const youtube = require('./youtube');
const { createOffline } = require('./offline');
const updater = require('./updater');
const systemMedia = require('./systemMedia');
const { RoomClient } = require('./roomClient');
const { DEFAULT_ROOM_SERVER, DEFAULT_FRIENDS_SERVER } = require('./config');

const IS_DEV = !app.isPackaged;
const IS_MAC = process.platform === 'darwin';
const SRC_DIR = path.join(__dirname, '..', 'src');
const UI_DIST_DIR = path.join(__dirname, '..', 'ui-dist');
const UI_DIR = fs.existsSync(path.join(UI_DIST_DIR, 'index.html')) ? UI_DIST_DIR : SRC_DIR;
const ASSETS_DIR = path.join(__dirname, '..', 'assets');
const ICON_PATH = path.join(ASSETS_DIR, 'icon.png');
// Cloudflare relay: resolves and streams in regions YouTube accepts. It keeps
// a warm cache, so a hovered or repeat song starts almost at once.
const STREAM_RELAY = 'https://syncbeat-web.aadritchandravanci23.workers.dev';
// Googlevideo throttles large or open byte ranges. Audio is fetched in 4 MB
// pieces, and hover prewarm keeps the first bytes in memory.
const { openDesktopStream, fetchChunk, CHUNK_BYTES } = require('./desktopStream');
const PREWARM_BYTES = 96 * 1024;
const WARM_TTL_MS = 10 * 60 * 1000;
const warmChunks = new Map();

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.platform === 'win32') app.setAppUserModelId('com.syncbeat.app');
app.setName('syncBeat');
if (process.env.SYNCBEAT_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.SYNCBEAT_USER_DATA));
}

let mainWindow = null;
let roomClient = null;
let appOrigin = '';
let storeCache = null;
let offlineStore = null;
let tray = null;
let isQuitting = false;
let trayState = { title: '', artist: '', playing: false };

/* ------------------------------------------------------------------ */
/* Persistent store                                                    */
/* ------------------------------------------------------------------ */

function storePath() {
  return path.join(app.getPath('userData'), 'syncbeat.json');
}

function readStore() {
  if (storeCache) return storeCache;
  try {
    storeCache = JSON.parse(fs.readFileSync(storePath(), 'utf8'));
  } catch {
    storeCache = {};
  }
  return storeCache;
}

function writeStore(patch) {
  const next = { ...readStore(), ...(patch || {}) };
  storeCache = next;
  try {
    fs.mkdirSync(path.dirname(storePath()), { recursive: true });
    fs.writeFileSync(storePath(), JSON.stringify(next, null, 2), 'utf8');
  } catch {
    /* non-fatal */
  }
  return next;
}

function deviceClientId() {
  const data = readStore();
  if (typeof data.clientId === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(data.clientId)) {
    return data.clientId;
  }
  const id = `s_${crypto.randomBytes(18).toString('base64url')}`;
  writeStore({ clientId: id });
  return id;
}

/* ------------------------------------------------------------------ */
/* Local app server: UI + audio proxy                                  */
/* ------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res, pathname, baseDir = UI_DIR) {
  let relative = decodeURIComponent(pathname);
  if (relative === '/' || !relative) relative = '/index.html';
  const resolved = path.normalize(path.join(baseDir, relative));
  if (!resolved.startsWith(baseDir)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.stat(resolved, (error, stat) => {
    if (error || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(resolved).pipe(res);
  });
}

function applyCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, Content-Type');
}

/** Keep the first bytes of a prewarmed song in memory for an instant start. */
async function warmChunkFor(videoId, info) {
  const existing = warmChunks.get(videoId);
  if (existing?.url === info.url && Date.now() - existing.at < WARM_TTL_MS) return;
  const total = Number(info?.contentLength) || 0;
  const size = Math.max(0, Math.min(PREWARM_BYTES, total || PREWARM_BYTES));
  if (!size) return;
  const res = await fetchChunk(info, 0, size - 1, AbortSignal.timeout(8000));
  if (!res?.body) return;
  try {
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!buffer.length || buffer.length > size) return;
    warmChunks.set(videoId, { bytes: buffer, url: info.url, at: Date.now() });
    if (warmChunks.size > 48) {
      const oldest = [...warmChunks.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (oldest) warmChunks.delete(oldest[0]);
    }
  } catch {
    /* warm data is optional */
  }
}

async function pumpChunks(res, videoId, info, start, end, { cached = null, firstUpstream = null } = {}) {
  let pos = start;
  let currentInfo = info;
  let currentCached = cached;
  let currentFirst = firstUpstream;
  let refreshTried = false;
  let closed = false;
  const controller = new AbortController();
  let activeReader;
  const onClose = () => {
    closed = true;
    controller.abort();
    activeReader?.cancel().catch(() => {});
  };
  res.on('close', onClose);

  const write = async (buffer) => {
    if (closed || res.destroyed || res.writableEnded) return false;
    if (!res.write(buffer)) {
      await new Promise((resolve) => {
        const done = () => {
          res.off('drain', done);
          res.off('close', done);
          resolve();
        };
        res.on('drain', done);
        res.on('close', done);
      });
    }
    return !closed;
  };

  try {
    while (pos <= end && !res.destroyed) {
      if (currentCached && pos < currentCached.bytes.length) {
        const slice = currentCached.bytes.subarray(pos, Math.min(end + 1, currentCached.bytes.length, pos + 128 * 1024));
        if (!(await write(slice))) break;
        pos += slice.length;
        if (pos >= currentCached.bytes.length) currentCached = null;
        continue;
      }
      let upstream = currentFirst;
      currentFirst = null;
      if (!upstream) {
        const chunkEnd = Number.isFinite(end) ? Math.min(end, pos + CHUNK_BYTES - 1) : pos + CHUNK_BYTES - 1;
        upstream = await fetchChunk(currentInfo, pos, chunkEnd, controller.signal);
        if (!closed && !upstream && !refreshTried) {
          refreshTried = true;
          try {
            youtube.forgetStream(videoId);
            currentInfo = await youtube.resolveAudio(videoId, { force: true });
            upstream = await fetchChunk(currentInfo, pos, chunkEnd, controller.signal);
          } catch {
            upstream = null;
          }
        }
      }
      if (!upstream?.body) break;
      const reader = upstream.body.getReader();
      activeReader = reader;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (closed) {
            await reader.cancel().catch(() => {});
            return;
          }
          let bytes = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
          const remaining = Number.isFinite(end) ? end - pos + 1 : Infinity;
          if (bytes.length > remaining) bytes = bytes.subarray(0, remaining);
          if (!(await write(bytes))) {
            await reader.cancel().catch(() => {});
            return;
          }
          pos += bytes.length;
          if (pos > end) break;
        }
      } finally {
        activeReader = null;
        await reader.cancel().catch(() => {});
      }
    }
  } catch (error) {
    console.error(`[stream] ${videoId} pump failed:`, error?.message || error);
  } finally {
    res.off('close', onClose);
  }
  if (!res.writableEnded) res.end();
}

async function proxyStream(req, res, videoId) {
  applyCors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Invalid video id' }));
  }

  const startedAt = Date.now();
  let info = null;
  try {
    info = youtube.peekStream?.(videoId) || null;
  } catch {
    info = null;
  }

  if (req.method === 'HEAD') {
    res.writeHead(200, {
      'Content-Type': info?.mimeType || 'audio/mp4',
      'Accept-Ranges': 'bytes',
      ...(Number(info?.contentLength) > 0 ? { 'Content-Length': String(info.contentLength) } : {}),
    });
    return res.end();
  }

  const controller = new AbortController();
  res.once('close', () => controller.abort());
  try {
    const warm = warmChunks.get(videoId);
    const result = await openDesktopStream({
      youtube, videoId, info, relay: STREAM_RELAY, range: req.headers.range,
      warm: warm && Date.now() - warm.at < WARM_TTL_MS ? warm : null,
      signal: controller.signal,
    });
    if (res.destroyed) {
      result.body?.cancel().catch(() => {});
      return;
    }
    if (IS_DEV) console.log(`[stream] ${videoId} ${result.source} first bytes in ${Date.now() - startedAt} ms`);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    if (result.source === 'relay') {
      res.setHeader('Content-Type', 'audio/mp4');
      res.statusCode = result.response.status;
      for (const name of ['content-type', 'content-length', 'content-range']) {
        const value = result.response.headers.get(name);
        if (value) res.setHeader(name, value);
      }
      const stream = Readable.fromWeb(result.body);
      stream.once('error', () => res.destroy());
      res.once('close', () => stream.destroy());
      stream.pipe(res);
      return;
    }
    const { start, end, total, ranged, cached, response } = result;
    res.statusCode = ranged ? 206 : 200;
    res.setHeader('Content-Type', response?.headers.get('content-type') || result.info.mimeType || 'audio/mp4');
    if (Number.isFinite(end)) {
      if (ranged) res.setHeader('Content-Range', `bytes ${start}-${end}/${total || '*'}`);
      res.setHeader('Content-Length', String(end - start + 1));
    }
    await pumpChunks(res, videoId, result.info, start, end, {
      cached, firstUpstream: result.body ? { body: result.body } : null,
    });
  } catch (error) {
    if (res.destroyed) return;
    if (res.headersSent) return res.destroy();
    if (error.status === 416) {
      res.writeHead(416, { 'Content-Range': error.range });
      return res.end();
    }
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Stream unavailable' }));
  }
}

function startAppServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let url;
      try {
        url = new URL(req.url, 'http://127.0.0.1');
      } catch {
        res.writeHead(400);
        return res.end();
      }

      if (url.pathname === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, app: 'syncBeat', version: app.getVersion() }));
      }

      const streamMatch = url.pathname.match(/^\/api\/stream\/([a-zA-Z0-9_-]{6,20})$/);
      if (streamMatch) {
        // `?stream=1` skips the local download when the player asks for a
        // fresh stream after a file failed to decode.
        const bypassOffline = url.searchParams.get('stream') === '1';
        if (offlineStore?.serve(req, res, streamMatch[1], { bypass: bypassOffline })) return;
        proxyStream(req, res, streamMatch[1]);
        return;
      }

      if (url.pathname.startsWith('/api/')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Not found' }));
      }

      if (url.pathname.startsWith('/assets/')) {
        serveStatic(req, res, url.pathname.slice('/assets'.length), ASSETS_DIR);
        return;
      }

      serveStatic(req, res, url.pathname);
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      appOrigin = `http://127.0.0.1:${port}`;
      resolve(appOrigin);
    });
  });
}

/* ------------------------------------------------------------------ */
/* Room client                                                         */
/* ------------------------------------------------------------------ */

function sendToWindow(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function attachRoomClient() {
  roomClient = new RoomClient({
    clientId: deviceClientId(),
    onState: (snapshot) => sendToWindow('room:update', snapshot),
    onNotice: (message) => sendToWindow('room:notice', message),
    onStatus: (status) => sendToWindow('room:status', status),
    onError: (message) => sendToWindow('room:error', message),
    onPinRequired: (payload) => sendToWindow('room:pin', payload),
  });
}

function activeRoomServer() {
  return roomClient ? roomClient.endpoint().http : DEFAULT_ROOM_SERVER;
}

/* ------------------------------------------------------------------ */
/* Window                                                              */
/* ------------------------------------------------------------------ */

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Verification helper: drives the real app, then saves a screenshot. */
async function runCapture(view) {
  const target = process.env.SYNCBEAT_CAPTURE;
  try {
    await wait(1800);
    if (view === 'search') {
      await mainWindow.webContents.executeJavaScript(`
        document.querySelector('[data-nav="search"]').click();
        const input = document.querySelector('#search-input');
        input.value = 'blincking ligths';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        true;
      `);
      await wait(3200);
    } else if (view === 'room') {
      await mainWindow.webContents.executeJavaScript(`
        if (window.__syncbeat) window.__syncbeat.player.setVolume(0);
        document.querySelector('[data-nav="room"]').click();
        true;
      `);
      roomClient.create('Buffy', '');
      const deadline = Date.now() + 25000;
      while (!roomClient.room?.code && Date.now() < deadline) await wait(250);
      const code = roomClient.room?.code;
      console.log('Capture room:', code);
      if (code) {
        roomClient.action({
          type: 'play_track',
          track: {
            id: '4NRXx6U8ABQ',
            title: 'The Weeknd - Blinding Lights (Official Video)',
            author: 'The Weeknd',
            durationSec: 202,
            thumbnailUrl: 'https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg',
          },
        });
        await wait(1200);
        roomClient.action({
          type: 'add_to_queue',
          track: {
            id: 'fHI8X4OXluQ',
            title: 'The Weeknd - Blinding Lights (Official Audio)',
            author: 'The Weeknd',
            durationSec: 202,
            thumbnailUrl: 'https://i.ytimg.com/vi/fHI8X4OXluQ/hqdefault.jpg',
          },
        });
        roomClient.action({
          type: 'add_to_queue',
          track: {
            id: '5NV6Rdv1a3I',
            title: 'Daft Punk - Get Lucky (Official Audio)',
            author: 'Daft Punk',
            durationSec: 369,
            thumbnailUrl: 'https://i.ytimg.com/vi/5NV6Rdv1a3I/hqdefault.jpg',
          },
        });
        await wait(4500);
        const audio = await mainWindow.webContents.executeJavaScript(`
          (() => {
            const player = window.__syncbeat?.player;
            if (!player) return null;
            const audio = player.audio;
            return {
              paused: audio.paused,
              time: Number(audio.currentTime.toFixed(2)),
              duration: Number((audio.duration || 0).toFixed(2)),
              readyState: audio.readyState,
              error: audio.error ? audio.error.code : null,
              spectrum: player.spectrum() ? 'live' : 'none',
              playing: player.playing,
            };
          })()
        `);
        console.log('CAPTURE_AUDIO', JSON.stringify(audio));
        const roomState = await mainWindow.webContents.executeJavaScript(
          `JSON.stringify(window.__syncbeat?.state.room?.room || null)`
        );
        console.log('CAPTURE_ROOM_STATE', roomState?.slice(0, 400));
        await wait(1200);
      }
    } else if (view === 'solo') {
      await mainWindow.webContents.executeJavaScript(`
        if (window.__syncbeat) window.__syncbeat.player.setVolume(0);
        document.querySelector('[data-nav="search"]').click();
        const input = document.querySelector('#search-input');
        input.value = 'shape of you';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        true;
      `);
      await wait(3200);
      const diag = await mainWindow.webContents.executeJavaScript(`
        fetch('/api/stream/JGwWNGJdvx8', { headers: { Range: 'bytes=0-4095' } })
          .then(async (response) => {
            const bytes = await response.arrayBuffer();
            return {
              status: response.status,
              type: response.headers.get('content-type'),
              length: response.headers.get('content-length'),
              range: response.headers.get('content-range'),
              bytes: bytes.byteLength,
              head: Array.from(new Uint8Array(bytes.slice(0, 8))),
            };
          })
          .catch((error) => ({ error: String(error) }))
      `);
      console.log('CAPTURE_STREAM', JSON.stringify(diag));
      await mainWindow.webContents.executeJavaScript(`
        document.querySelector('.top-result [data-track-action="play"]').click();
        true;
      `);
      await wait(12000);
      const audio = await mainWindow.webContents.executeJavaScript(`
        (() => {
          const player = window.__syncbeat?.player;
          if (!player) return null;
          return {
            paused: player.audio.paused,
            time: Number(player.audio.currentTime.toFixed(2)),
            readyState: player.audio.readyState,
            error: player.audio.error ? player.audio.error.code : null,
            source: player.source,
            track: player.track?.title,
            queued: window.__syncbeat.state.solo.queue.length,
            spectrumPeak: player.spectrum() ? Math.max(...player.spectrum()) : 0,
          };
        })()
      `);
      console.log('CAPTURE_SOLO', JSON.stringify(audio));
      await wait(400);
    } else if (view === 'create') {
      await mainWindow.webContents.executeJavaScript(`
        if (window.__syncbeat) window.__syncbeat.store.set({ name: 'Capture Host' });
        document.querySelector('[data-nav="room"]').click();
        true;
      `);
      await wait(700);
      await mainWindow.webContents.executeJavaScript(`
        document.querySelector('#lobby-create').click();
        true;
      `);
      await wait(500);
      await mainWindow.webContents.executeJavaScript(`
        const name = document.querySelector('#create-name');
        if (name) name.value = 'Capture Host';
        const submit = document.querySelector('#create-form button[type="submit"]');
        if (submit) submit.click();
        true;
      `);
      const deadline = Date.now() + 25000;
      while (!roomClient.room?.code && Date.now() < deadline) await wait(250);
      console.log(
        'CAPTURE_CREATE',
        JSON.stringify({
          code: roomClient.room?.code || null,
          selfId: roomClient.selfId || null,
          members: roomClient.room?.members?.length || 0,
          server: roomClient.endpoint().http,
        })
      );
      await wait(1200);
    } else if (view === 'join') {
      const code = String(process.env.SYNCBEAT_CAPTURE_ROOM || '').trim().toUpperCase();
      await mainWindow.webContents.executeJavaScript(`
        document.querySelector('[data-nav="room"]').click();
        true;
      `);
      await wait(600);
      await mainWindow.webContents.executeJavaScript(`
        if (window.__syncbeat) window.__syncbeat.store.set({ name: 'Capture Guest' });
        true;
      `);
      await mainWindow.webContents.executeJavaScript(
        `window.__syncbeat.ctx.joinRoom(${JSON.stringify(code)}); true;`
      );
      const deadline = Date.now() + 25000;
      while (!roomClient.room?.code && Date.now() < deadline) await wait(250);
      console.log(
        'CAPTURE_JOIN',
        JSON.stringify({
          code: roomClient.room?.code || null,
          selfId: roomClient.selfId || null,
          members: roomClient.room?.members?.length || 0,
          hostId: roomClient.room?.hostClientId || null,
          error: roomClient.room ? null : 'no room',
        })
      );
      await wait(1200);
    } else if (view === 'lobby') {
      await mainWindow.webContents.executeJavaScript(`
        document.querySelector('[data-nav="room"]').click();
        true;
      `);
      await wait(800);
    } else if (view === 'settings') {
      await mainWindow.webContents.executeJavaScript(`
        document.querySelector('#profile').click();
        true;
      `);
      await wait(900);
      console.log(
        'CAPTURE_SETTINGS_STATE',
        await mainWindow.webContents.executeJavaScript(`
          JSON.stringify({ modal: Boolean(document.querySelector('.modal')), title: document.querySelector('.modal h3')?.textContent || '' })
        `)
      );
      const size = mainWindow.getSize();
      mainWindow.setSize(size[0] + 2, size[1] + 1);
      await wait(150);
      mainWindow.setSize(size[0], size[1]);
      await wait(400);
    } else if (view === 'library') {
      console.log(
        'CAPTURE_LIBRARY_BEFORE',
        await mainWindow.webContents.executeJavaScript(`window.__syncbeat?.state?.view || 'unknown'`)
      );
      await mainWindow.webContents.executeJavaScript(`
        document.querySelector('[data-nav="library"]').click();
        true;
      `);
      await wait(1400);
      console.log(
        'CAPTURE_LIBRARY_AFTER',
        await mainWindow.webContents.executeJavaScript(`
          JSON.stringify({ view: window.__syncbeat?.state?.view || 'unknown', title: document.title, body: document.querySelector('#view')?.innerText.slice(0, 80) || '', nav: [...document.querySelectorAll('.nav-item')].map((item) => ({ name: item.dataset.nav, cls: item.className })) })
        `)
      );
    }

    // Optional scroll offset for full-page visual checks.
    if (process.env.SYNCBEAT_CAPTURE_SCROLL) {
      const offset = Number(process.env.SYNCBEAT_CAPTURE_SCROLL) || 0;
      await mainWindow.webContents.executeJavaScript(
        `document.querySelector('#view')?.scrollTo({ top: ${offset}, behavior: 'instant' }); true;`
      );
      await wait(500);
    }

    // Optional one-off interaction for visual checks (open drawer, invite, etc.).
    if (process.env.SYNCBEAT_CAPTURE_JS) {
      await mainWindow.webContents.executeJavaScript(`${process.env.SYNCBEAT_CAPTURE_JS}`);
      await wait(1600);
    }

    // Hidden windows can return a stale frame from capturePage, so briefly
    // show the window (without stealing focus) before taking the screenshot.
    if (!mainWindow.isVisible()) {
      mainWindow.showInactive();
      await wait(900);
    }
    mainWindow.webContents.invalidate();
    await wait(450);
    const image = await mainWindow.webContents.capturePage();
    fs.writeFileSync(target, image.toPNG());
    console.log('Saved capture:', target);
  } catch (error) {
    console.error('Capture failed:', error);
  }
  app.quit();
}

/** Redesigned UI shot harness: runs a local script against window.__syncbeat, then saves a PNG. */
async function runShot() {
  const target = process.env.SYNCBEAT_SHOT;
  const waitMs = Number(process.env.SYNCBEAT_SHOT_WAIT || 900);
  try {
    await wait(Number(process.env.SYNCBEAT_SHOT_BOOT || 2000));
    // Show without focus so rAF, in-view observers, and media behave like a real session.
    if (!mainWindow.isVisible()) {
      mainWindow.showInactive();
      await wait(300);
    }
    let script = process.env.SYNCBEAT_SHOT_JS || '';
    if (process.env.SYNCBEAT_SHOT_JS_FILE) {
      script = fs.readFileSync(process.env.SYNCBEAT_SHOT_JS_FILE, 'utf8');
    }
    if (script.trim()) {
      const prelude = process.env.SYNCBEAT_SHOT_CODE
        ? `const SHOT_CODE = ${JSON.stringify(process.env.SYNCBEAT_SHOT_CODE)};\n`
        : '';
      const result = await mainWindow.webContents.executeJavaScript(`(async () => {\n${prelude}${script}\n})()`);
      if (result !== undefined) console.log('SHOT_RESULT', JSON.stringify(result));
    }
    await wait(waitMs);
    if (!mainWindow.isVisible()) {
      mainWindow.showInactive();
      await wait(350);
    }
    mainWindow.webContents.invalidate();
    await wait(250);
    const image = await mainWindow.webContents.capturePage();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, image.toPNG());
    console.log('Saved capture:', target);
  } catch (error) {
    console.error('Shot failed:', error);
  }
  app.quit();
}

function createWindow() {
  const saved = readStore().window || {};
  const captureSize = /^(\d+)x(\d+)$/.exec(String(process.env.SYNCBEAT_CAPTURE_SIZE || ''));
  const bounds = {
    width: captureSize ? Number(captureSize[1]) : Math.max(1120, Number(saved.width) || 1440),
    height: captureSize ? Number(captureSize[2]) : Math.max(720, Number(saved.height) || 900),
  };
  const display = screen.getPrimaryDisplay().workAreaSize;
  bounds.width = Math.min(bounds.width, display.width);
  bounds.height = Math.min(bounds.height, display.height);

  mainWindow = new BrowserWindow({
    ...bounds,
    x: Number.isFinite(saved.x) ? saved.x : undefined,
    y: Number.isFinite(saved.y) ? saved.y : undefined,
    minWidth: captureSize ? 320 : 1000,
    minHeight: captureSize ? 480 : 640,
    show: false,
    paintWhenInitiallyHidden: true,
    frame: IS_MAC,
    ...(IS_MAC
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 22 } }
      : {}),
    backgroundColor: '#101110',
    title: 'syncBeat',
    icon: fs.existsSync(ICON_PATH) ? nativeImage.createFromPath(ICON_PATH) : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
      webSecurity: true,
    },
  });

  const debugMode = Boolean(process.env.SYNCBEAT_CAPTURE || process.env.SYNCBEAT_SHOT || process.env.SYNCBEAT_DEBUG);
  mainWindow.loadURL(`${appOrigin}/index.html${debugMode ? '?debug=1' : ''}`);

  mainWindow.once('ready-to-show', () => {
    // Capture runs stay hidden so verification never interrupts the desktop.
    if (!process.env.SYNCBEAT_CAPTURE && !process.env.SYNCBEAT_SHOT) {
      mainWindow.show();
      if (saved.maximized) mainWindow.maximize();
    }

    if (process.env.SYNCBEAT_CAPTURE) {
      // Capture runs are invisible harnesses; never let them play audio either.
      mainWindow.webContents.setAudioMuted(true);
      runCapture(process.env.SYNCBEAT_CAPTURE_VIEW || 'home');
    }

    if (process.env.SYNCBEAT_SHOT) {
      mainWindow.webContents.setAudioMuted(true);
      runShot();
    }
  });

  const emitWindowState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    sendToWindow('window:state', {
      maximized: mainWindow.isMaximized(),
      fullscreen: mainWindow.isFullScreen(),
    });
  };
  mainWindow.on('maximize', emitWindowState);
  mainWindow.on('unmaximize', emitWindowState);
  mainWindow.on('enter-full-screen', emitWindowState);
  mainWindow.on('leave-full-screen', emitWindowState);
  // A window restored as maximized emits its state before the renderer has
  // registered its listener, so send it once the page is ready too.
  mainWindow.webContents.on('did-finish-load', emitWindowState);

  mainWindow.on('show', refreshTrayMenu);
  mainWindow.on('hide', refreshTrayMenu);

  mainWindow.on('close', (event) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const { width, height, x, y } = mainWindow.getNormalBounds();
    writeStore({ window: { width, height, x, y, maximized: mainWindow.isMaximized() } });
    // Closing the window keeps syncBeat running in the tray and playing music.
    // Quit from the tray menu, or with Cmd+Q on macOS.
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(appOrigin)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.webContents.on('console-message', (_event, level, message, line, source) => {
    if (!IS_DEV) return;
    console.log(`[renderer:${level}] ${message}${source ? ` (${source}:${line})` : ''}`);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('Renderer gone:', details);
  });

  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    console.error('Failed to load:', code, description, url);
  });

  if (IS_DEV) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') {
        mainWindow.webContents.toggleDevTools();
        event.preventDefault();
      }
    });
  }
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

function registerIpc() {
  ipcMain.handle('clipboard:write', (_event, text) => {
    clipboard.writeText(String(text ?? ''));
    return true;
  });
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    electron: process.versions.electron,
    origin: appOrigin,
    defaultServer: DEFAULT_ROOM_SERVER,
    friendsServer: DEFAULT_FRIENDS_SERVER,
  }));

  ipcMain.handle('search:query', async (_event, query) => {
    try {
      return { ok: true, ...(await youtube.search(query)) };
    } catch (error) {
      return { ok: false, error: String(error?.message || 'Search failed') };
    }
  });

  ipcMain.handle('search:suggest', async (_event, query) => {
    try {
      return await youtube.suggestions(query);
    } catch {
      return [];
    }
  });

  ipcMain.handle('update:status', () => updater.status());
  ipcMain.handle('update:check', () => updater.check());
  ipcMain.handle('update:download', () => updater.download());
  ipcMain.handle('update:install', () => updater.install());
  ipcMain.handle('update:open', () => updater.openDownloadPage());

  ipcMain.handle('autoplay:related', async (_event, videoId, seedTitle) => {
    try {
      return { ok: true, ...(await youtube.related(String(videoId || ''), String(seedTitle || ''))) };
    } catch (error) {
      return {
        ok: false,
        error: String(error?.message || 'Could not load related tracks'),
        seedScript: 'other',
        results: [],
      };
    }
  });

  ipcMain.on('media:prewarm', (_event, videoId) => {
    if (!/^[a-zA-Z0-9_-]{6,20}$/.test(String(videoId || ''))) return;
    const id = String(videoId);
    // Resolve the direct stream and keep its first bytes in memory, and warm
    // the relay (with its first chunk) as the fallback. Both run before a click.
    youtube
      .resolveAudio(id)
      .then((info) => warmChunkFor(id, info))
      .catch(() => {});
    fetch(`${STREAM_RELAY}/api/stream/${encodeURIComponent(id)}`, {
      method: 'HEAD',
      signal: AbortSignal.timeout(12000),
    }).catch(() => {});
  });

  ipcMain.handle('offline:list', () => offlineStore.list());

  ipcMain.handle('offline:download', async (_event, track) => {
    return offlineStore.download(track, (progress) => sendToWindow('offline:progress', progress));
  });

  ipcMain.handle('offline:remove', (_event, id) => offlineStore.remove(id));

  ipcMain.handle('offline:folder', () => shell.openPath(offlineStore.directory()));

  ipcMain.handle('qr:dataUrl', async (_event, text) => {
    try {
      return await QRCode.toDataURL(String(text), {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 320,
        color: { dark: '#0b0912', light: '#ffffff' },
      });
    } catch {
      return null;
    }
  });

  ipcMain.handle('store:get', () => readStore());
  ipcMain.handle('store:set', (_event, patch) => writeStore(patch));

  ipcMain.handle('room:create', async (_event, payload) => {
    if (!roomClient) return { ok: false, error: 'Room client is not ready.' };
    if (!roomClient.endpoint().ws) {
      sendToWindow('room:error', 'No room server is available. Check your internet connection.');
      sendToWindow('room:status', { status: 'idle' });
      return { ok: false, error: 'No room server is available.' };
    }
    try {
      await roomClient.create(payload || {}, payload?.pin);
      return { ok: true, server: activeRoomServer() };
    } catch (error) {
      const message = String(error?.message || 'Could not create the room.');
      sendToWindow('room:error', message);
      sendToWindow('room:status', { status: 'offline' });
      return { ok: false, error: message };
    }
  });

  ipcMain.handle('room:join', async (_event, payload) => {
    if (!roomClient) return { ok: false, error: 'Room client is not ready.' };
    if (!roomClient.endpoint().ws) {
      sendToWindow('room:error', 'No room server is available. Check your internet connection.');
      sendToWindow('room:status', { status: 'idle' });
      return { ok: false, error: 'No room server is available.' };
    }
    roomClient.join(payload?.code, payload || {}, payload?.pin);
    return { ok: true, server: activeRoomServer() };
  });

  ipcMain.handle('room:update-profile', (_event, payload) => ({
    ok: roomClient ? roomClient.updateProfile(payload || {}) : false,
  }));

  ipcMain.handle('room:pin', (_event, pin) => {
    roomClient?.submitPin(pin);
    return { ok: true };
  });

  ipcMain.handle('room:leave', () => {
    roomClient?.leave();
    return { ok: true };
  });

  ipcMain.handle('room:action', (_event, payload) => ({
    ok: roomClient ? roomClient.action(payload) : false,
  }));

  ipcMain.handle('shell:open', (_event, url) => {
    if (/^https?:\/\//i.test(String(url || ''))) shell.openExternal(url);
  });

  ipcMain.on('window:control', (event, action) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else if (action === 'close') win.close();
    else if (action === 'fullscreen') {
      win.setFullScreen(!win.isFullScreen());
    }
  });

  ipcMain.on('tray:state', (_event, payload) => {
    const title = String(payload?.title || '').slice(0, 120);
    const artist = String(payload?.artist || '').slice(0, 80);
    const playing = Boolean(payload?.playing);
    const artworkUrl = String(payload?.artworkUrl || '');
    systemMedia.update({
      title,
      artist,
      artworkUrl: /^https:\/\//.test(artworkUrl) ? artworkUrl.slice(0, 500) : '',
      duration: Math.max(0, Number(payload?.duration) || 0),
      elapsed: Math.max(0, Number(payload?.elapsed) || 0),
      state: playing ? 'playing' : 'paused',
    });
    if (title === trayState.title && artist === trayState.artist && playing === trayState.playing) return;
    trayState = { title, artist, playing };
    refreshTrayMenu();
  });
}

/* ------------------------------------------------------------------ */
/* Tray and background running                                         */
/* ------------------------------------------------------------------ */

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (app.isReady()) createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function toggleMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    showMainWindow();
    return;
  }
  if (mainWindow.isVisible() && !mainWindow.isMinimized()) mainWindow.hide();
  else showMainWindow();
}

function trayTooltip() {
  const { title, artist, playing } = trayState;
  if (!title) return 'syncBeat';
  return `syncBeat · ${playing ? 'Playing' : 'Paused'} · ${artist ? `${title} — ${artist}` : title}`.slice(0, 120);
}

function refreshTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  const { title, artist, playing } = trayState;
  const hasTrack = Boolean(title);
  const label = title ? (artist ? `${title} — ${artist}` : title) : 'Nothing playing';
  const visible = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible());
  const template = [
    { label: label.length > 64 ? `${label.slice(0, 63)}…` : label, enabled: false },
    { type: 'separator' },
    { label: playing ? 'Pause' : 'Play', enabled: hasTrack, click: () => sendToWindow('media:key', 'playpause') },
    { label: 'Next track', enabled: hasTrack, click: () => sendToWindow('media:key', 'next') },
    { label: 'Previous track', enabled: hasTrack, click: () => sendToWindow('media:key', 'previous') },
    { type: 'separator' },
    { label: visible ? 'Hide syncBeat' : 'Open syncBeat', click: () => toggleMainWindow() },
    { type: 'separator' },
    {
      label: 'Quit syncBeat',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(template));
  tray.setToolTip(trayTooltip());
}

function createTray() {
  if (tray) return;
  try {
    const iconFile = path.join(ASSETS_DIR, 'icon.ico');
    const icon = process.platform === 'win32'
      ? (fs.existsSync(iconFile) ? iconFile : ICON_PATH)
      : nativeImage.createFromPath(ICON_PATH).resize({ width: 18, height: 18 });
    tray = new Tray(icon);
    tray.setToolTip('syncBeat');
    refreshTrayMenu();
    if (process.platform !== 'darwin') {
      tray.on('click', () => toggleMainWindow());
      tray.on('double-click', () => showMainWindow());
    }
  } catch (error) {
    console.error('Tray unavailable:', error);
    tray = null;
  }
}

/* ------------------------------------------------------------------ */
/* Media keys                                                          */
/* ------------------------------------------------------------------ */

function startSystemMedia() {
  if (!systemMedia.start()) return;
  systemMedia.on('play', () => sendToWindow('media:key', 'play'));
  systemMedia.on('pause', () => sendToWindow('media:key', 'pause'));
  systemMedia.on('toggle', () => sendToWindow('media:key', 'playpause'));
  systemMedia.on('next', () => sendToWindow('media:key', 'next'));
  systemMedia.on('previous', () => sendToWindow('media:key', 'previous'));
}

function registerMediaKeys() {
  // Windows: the Chromium Media Session (navigator.mediaSession) owns the media
  // keys and the system media overlay. Registering the same keys here would
  // toggle playback twice on Windows 11.
  if (process.platform === 'win32') return;
  // macOS: the Now Playing helper receives the media keys. Keep the shortcuts
  // only as a fallback when the helper is not running.
  if (process.platform === 'darwin' && systemMedia.isAvailable()) return;
  const bind = (accelerator, channel) => {
    try {
      globalShortcut.register(accelerator, () => sendToWindow('media:key', channel));
    } catch {
      /* key unavailable */
    }
  };
  bind('MediaPlayPause', 'playpause');
  bind('MediaNextTrack', 'next');
  bind('MediaPreviousTrack', 'previous');
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */
/* Stream URL cache (keeps repeat songs starting at once)              */
/* ------------------------------------------------------------------ */

function streamCachePath() {
  return path.join(app.getPath('userData'), 'stream-cache.json');
}

let streamCacheTimer = null;

function saveStreamCache() {
  clearTimeout(streamCacheTimer);
  streamCacheTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(streamCachePath()), { recursive: true });
      fs.writeFileSync(streamCachePath(), JSON.stringify(youtube.exportStreamCache()), 'utf8');
    } catch {
      /* non-fatal */
    }
  }, 500);
}

function loadStreamCache() {
  try {
    youtube.importStreamCache(JSON.parse(fs.readFileSync(streamCachePath(), 'utf8')));
  } catch {
    /* no cache yet */
  }
  youtube.setStreamCacheListener(saveStreamCache);
}

/* ------------------------------------------------------------------ */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    try {
      loadStreamCache();
      youtube.warmUp();
      offlineStore = createOffline({
        dir: path.join(app.getPath('userData'), 'offline'),
        youtube,
      });
      await startAppServer();
      attachRoomClient();
      registerIpc();
      createWindow();
      createTray();
      startSystemMedia();
      registerMediaKeys();
      updater.start({ getWindow: () => mainWindow });
    } catch (error) {
      console.error('syncBeat failed to start:', error);
      app.quit();
    }

    app.on('activate', () => {
      if (!mainWindow || mainWindow.isDestroyed()) createWindow();
      else showMainWindow();
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    systemMedia.stop();
    if (tray && !tray.isDestroyed()) tray.destroy();
    tray = null;
    roomClient?.leave();
    clearTimeout(streamCacheTimer);
    try {
      fs.writeFileSync(streamCachePath(), JSON.stringify(youtube.exportStreamCache()), 'utf8');
    } catch {
      /* non-fatal */
    }
  });
}

process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error);
});
