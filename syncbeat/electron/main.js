'use strict';

const {
  app,
  BrowserWindow,
  clipboard,
  ipcMain,
  shell,
  globalShortcut,
  nativeImage,
  screen,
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
const CHUNK_BYTES = 4 * 1024 * 1024;
const PREWARM_BYTES = 512 * 1024;
const WARM_TTL_MS = 10 * 60 * 1000;
const warmChunks = new Map();
const STREAM_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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

function parseByteRange(header, total) {
  const raw = String(header || '').trim();
  if (!raw) return { start: 0, end: total > 0 ? total - 1 : Infinity, ranged: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(raw);
  if (!match) return null;
  let start;
  let end;
  if (match[1] === '') {
    const suffix = Number(match[2]);
    if (!Number.isFinite(suffix) || suffix <= 0 || !(total > 0)) return null;
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === '' ? (total > 0 ? total - 1 : Infinity) : Number(match[2]);
  }
  if (!Number.isFinite(start) || start < 0) return null;
  if (total > 0) end = Math.min(end, total - 1);
  if (Number.isFinite(end) && end < start) return null;
  return { start, end, ranged: true };
}

/** One small bounded Googlevideo request. Big ranges get throttled. */
function fetchChunk(info, start, end) {
  return fetch(info.url, {
    headers: { 'User-Agent': STREAM_UA, Accept: '*/*', Range: `bytes=${start}-${end}` },
  })
    .then(async (res) => {
      if (!res.ok && res.status !== 206) {
        try {
          await res.body?.cancel();
        } catch {
          /* ignore */
        }
        return null;
      }
      return res;
    })
    .catch(() => null);
}

/** Keep the first bytes of a prewarmed song in memory for an instant start. */
async function warmChunkFor(videoId, info) {
  const existing = warmChunks.get(videoId);
  if (existing && Date.now() - existing.at < WARM_TTL_MS) return;
  const total = Number(info?.contentLength) || 0;
  const size = Math.max(0, Math.min(PREWARM_BYTES, total || PREWARM_BYTES));
  if (!size) return;
  const res = await fetchChunk(info, 0, size - 1);
  if (!res?.body) return;
  try {
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!buffer.length) return;
    warmChunks.set(videoId, { bytes: buffer, at: Date.now() });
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
  const onClose = () => {
    closed = true;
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
        const slice = currentCached.bytes.subarray(pos, Math.min(currentCached.bytes.length, pos + 128 * 1024));
        if (!(await write(slice))) break;
        pos += slice.length;
        if (pos >= currentCached.bytes.length) currentCached = null;
        continue;
      }
      let upstream = currentFirst;
      currentFirst = null;
      if (!upstream) {
        const chunkEnd = Number.isFinite(end) ? Math.min(end, pos + CHUNK_BYTES - 1) : pos + CHUNK_BYTES - 1;
        upstream = await fetchChunk(currentInfo, pos, chunkEnd);
        if (!upstream && !refreshTried) {
          refreshTried = true;
          try {
            youtube.forgetStream(videoId);
            currentInfo = await youtube.resolveAudio(videoId, { force: true });
            upstream = await fetchChunk(currentInfo, pos, chunkEnd);
          } catch {
            upstream = null;
          }
        }
      }
      if (!upstream?.body) break;
      const reader = upstream.body.getReader();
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

async function streamDirect(req, res, videoId, info, startedAt, { refresh = false } = {}) {
  let total = Number(info.contentLength) || 0;
  const range = parseByteRange(req.headers.range, total);
  if (!range) {
    res.writeHead(416, { 'Content-Range': `bytes */${total}` });
    res.end();
    return true;
  }
  const start = range.start;
  let end = Number.isFinite(range.end) ? range.end : total > 0 ? total - 1 : Infinity;

  const warm = warmChunks.get(videoId);
  const cached = warm && Date.now() - warm.at < WARM_TTL_MS && start < warm.bytes.length ? warm : null;
  let firstUpstream = null;

  if (!cached) {
    const chunkEnd = Number.isFinite(end) ? Math.min(end, start + CHUNK_BYTES - 1) : start + CHUNK_BYTES - 1;
    firstUpstream = await fetchChunk(info, start, chunkEnd);
    if (!firstUpstream && refresh) {
      youtube.forgetStream(videoId);
      try {
        const next = await youtube.resolveAudio(videoId, { force: true });
        if (next) {
          info = next;
          total = Number(info.contentLength) || total;
          if (total > 0) end = Math.min(end, total - 1);
          firstUpstream = await fetchChunk(
            info,
            start,
            Number.isFinite(end) ? Math.min(end, start + CHUNK_BYTES - 1) : start + CHUNK_BYTES - 1
          );
        }
      } catch {
        firstUpstream = null;
      }
    }
    if (!firstUpstream) return false;
    if (!total) {
      const match = /\/(\d+)$/.exec(firstUpstream.headers.get('content-range') || '');
      if (match) {
        total = Number(match[1]);
        end = Math.min(end, total - 1);
      }
    }
  }

  if (IS_DEV) {
    console.log(`[stream] ${videoId} ${cached && !firstUpstream ? 'warm' : 'direct'} in ${Date.now() - startedAt} ms`);
  }
  res.statusCode = range.ranged ? 206 : 200;
  res.setHeader('Content-Type', firstUpstream?.headers.get('content-type') || info.mimeType || 'audio/mp4');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');
  if (Number.isFinite(end)) {
    res.setHeader('Content-Range', total > 0 ? `bytes ${start}-${end}/${total}` : `bytes ${start}-${end}/*`);
    res.setHeader('Content-Length', String(end - start + 1));
  } else if (!range.ranged && total > 0) {
    res.setHeader('Content-Length', String(total));
  }
  if (req.method === 'HEAD') {
    try {
      await firstUpstream?.body?.cancel();
    } catch {
      /* ignore */
    }
    res.end();
    return true;
  }
  await pumpChunks(res, videoId, info, start, end, { cached, firstUpstream });
  return true;
}

async function streamRelay(req, res, videoId, startedAt) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    let upstream;
    try {
      const headers = { Accept: '*/*' };
      if (req.headers.range) headers.Range = req.headers.range;
      upstream = await fetch(`${STREAM_RELAY}/api/stream/${encodeURIComponent(videoId)}`, {
        headers,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (!upstream.ok && upstream.status !== 206) {
      try {
        await upstream.body?.cancel();
      } catch {
        /* ignore */
      }
      return false;
    }
    if (IS_DEV) console.log(`[stream] ${videoId} relay in ${Date.now() - startedAt} ms`);
    if (req.method === 'HEAD') {
      try {
        await upstream.body?.cancel();
      } catch {
        /* ignore */
      }
      res.writeHead(200, {
        'Content-Type': upstream.headers.get('content-type') || 'audio/mp4',
        'Accept-Ranges': 'bytes',
      });
      res.end();
      return true;
    }
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    for (const name of ['content-length', 'content-range']) {
      const value = upstream.headers.get(name);
      if (value) res.setHeader(name, value);
    }
    if (!upstream.body) {
      res.end();
      return true;
    }
    const stream = Readable.fromWeb(upstream.body);
    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      stream.on('error', () => {
        res.destroy();
        finish();
      });
      stream.on('end', finish);
      res.on('close', () => {
        stream.destroy();
        finish();
      });
      stream.pipe(res);
    });
    return true;
  } catch {
    return false;
  }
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

  // 1) A prewarmed or cached YouTube URL, streamed directly in 4 MB pieces.
  if (info) {
    const done = await streamDirect(req, res, videoId, info, startedAt);
    if (done) return;
    info = null;
  }

  // 2) The relay, which fetches from YouTube in 4 MB pieces as well.
  if (await streamRelay(req, res, videoId, startedAt)) return;

  // 3) Resolve a fresh YouTube URL locally, then stream directly.
  try {
    info = await youtube.resolveAudio(videoId);
  } catch (error) {
    youtube.forgetStream(videoId);
    try {
      info = await youtube.resolveAudio(videoId, { force: true });
    } catch (retryError) {
      console.error(`[stream] ${videoId} failed:`, retryError?.message || retryError);
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: String(retryError?.message || 'Stream unavailable') }));
      }
      return;
    }
  }
  const done = await streamDirect(req, res, videoId, info, startedAt, { refresh: true });
  if (done) return;
  if (!res.headersSent) {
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

  mainWindow.on('close', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const { width, height, x, y } = mainWindow.getNormalBounds();
    writeStore({ window: { width, height, x, y, maximized: mainWindow.isMaximized() } });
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
}

/* ------------------------------------------------------------------ */
/* Media keys                                                          */
/* ------------------------------------------------------------------ */

function registerMediaKeys() {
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
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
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
      registerMediaKeys();
      updater.start({ getWindow: () => mainWindow });
    } catch (error) {
      console.error('syncBeat failed to start:', error);
      app.quit();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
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
