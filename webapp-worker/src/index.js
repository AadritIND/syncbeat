/**
 * syncBeat web relay.
 *
 * A browser cannot call YouTube's InnerTube API directly (CORS), and a
 * googlevideo audio URL is tied to the IP that asked for it. This worker does
 * both jobs for the web app:
 *
 *   POST /api/relay   pass one youtubei request through (search, next, player)
 *   GET  /api/suggest YouTube search suggestions
 *   GET  /api/stream/<videoId>  resolve the audio URL, then stream the bytes
 *
 * No data is stored. The only state is a short-lived in-memory cache of
 * resolved stream URLs.
 */

const INNERTUBE_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const WEB_VERSION = '2.20261203.03.00';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VISIONOS_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

const STREAM_TTL_MS = 90 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;

const streamCache = new Map();
let visitorData = '';
let visitorAt = 0;

function allowOrigin(origin) {
  if (!origin) return '';
  if (/^https:\/\/syncbeat[a-z0-9-]*\.vercel\.app$/i.test(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return origin;
  return '';
}

function corsHeaders(request) {
  const origin = allowOrigin(request.headers.get('Origin') || '');
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function json(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function withTimeout(run, ms = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

function freshVisitor() {
  if (!visitorData) return '';
  if (Date.now() - visitorAt > 20 * 60 * 1000) return '';
  return visitorData;
}

function rememberVisitor(value) {
  if (typeof value === 'string' && value) {
    visitorData = value;
    visitorAt = Date.now();
  }
}

/* ------------------------------------------------------------------ */
/* YouTube requests                                                    */
/* ------------------------------------------------------------------ */

function isInnerTube(url) {
  return (
    (url.hostname === 'www.youtube.com' || url.hostname === 'youtube.com') &&
    url.pathname.startsWith('/youtubei/v1/')
  );
}

async function relay(request, cors) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Bad request body' }, 400, cors);
  }

  let target;
  try {
    target = new URL(String(payload?.url || ''));
  } catch {
    return json({ error: 'Bad url' }, 400, cors);
  }

  // Only one homepage read (visitor data) and the InnerTube endpoints pass.
  const homepage = target.hostname === 'www.youtube.com' && (target.pathname === '/' || target.pathname === '');
  if (!homepage && !isInnerTube(target)) {
    return json({ error: 'Blocked host' }, 403, cors);
  }

  const method = String(payload?.method || 'POST').toUpperCase();
  const headers = {
    'User-Agent': BROWSER_UA,
    'Accept-Language': 'en-US,en;q=0.9',
  };

  const pass = payload?.headers && typeof payload.headers === 'object' ? payload.headers : {};
  for (const [name, value] of Object.entries(pass)) {
    if (typeof value !== 'string') continue;
    const key = name.toLowerCase();
    if (['user-agent', 'origin', 'referer', 'x-youtube-client-name', 'x-youtube-client-version', 'content-type'].includes(key)) {
      headers[name] = value;
    }
  }
  if (homepage) headers['Content-Type'] = 'text/html';
  else if (!headers['Content-Type']) headers['Content-Type'] = 'application/json';

  let body;
  if (method !== 'GET' && method !== 'HEAD') {
    body = payload?.body == null ? '{}' : typeof payload.body === 'string' ? payload.body : JSON.stringify(payload.body);
  }

  let upstream;
  try {
    upstream = await withTimeout((signal) =>
      fetch(target.toString(), { method, headers, body, signal, redirect: 'follow' })
    );
  } catch {
    return json({ error: 'YouTube did not answer' }, 502, cors);
  }

  const text = await upstream.text();
  return new Response(text, {
    status: upstream.status,
    headers: {
      ...cors,
      'Content-Type': homepage ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function suggest(request, cors) {
  const url = new URL(request.url);
  const query = String(url.searchParams.get('q') || '').slice(0, 100);
  if (!query) return json([], 200, cors);

  try {
    const upstream = await withTimeout((signal) =>
      fetch(
        `https://suggestqueries-clients6.youtube.com/complete/search?client=youtube&ds=yt&hl=en&gl=us&q=${encodeURIComponent(
          query
        )}`,
        { signal, headers: { 'User-Agent': BROWSER_UA } }
      )
    );
    const body = await upstream.text();
    return new Response(body, {
      status: upstream.ok ? 200 : 502,
      headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  } catch {
    return json([], 502, cors);
  }
}

/* ------------------------------------------------------------------ */
/* Audio streams                                                       */
/* ------------------------------------------------------------------ */

async function playerRequest(videoId, visitor) {
  const client = {
    clientName: 'VISIONOS',
    clientVersion: '1.02',
    deviceMake: 'Apple',
    deviceModel: 'RealityDevice17,1',
    userAgent: VISIONOS_UA,
    osName: 'visionOS',
    osVersion: '26.5.23O471',
    hl: 'en',
    gl: 'US',
  };
  if (visitor) client.visitorData = visitor;

  return withTimeout(async (signal) => {
    const res = await fetch(
      `https://www.youtube.com/youtubei/v1/player?key=${INNERTUBE_KEY}&prettyPrint=false`,
      {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': VISIONOS_UA,
          'X-Youtube-Client-Name': '101',
          'X-Youtube-Client-Version': '1.02',
          Origin: 'https://www.youtube.com',
          Referer: `https://www.youtube.com/watch?v=${videoId}`,
        },
        body: JSON.stringify({
          context: { client },
          videoId,
          playbackContext: { contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' } },
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      }
    );
    if (!res.ok) throw new Error(`player HTTP ${res.status}`);
    return res.json();
  });
}

async function mintVisitor() {
  try {
    const html = await withTimeout(async (signal) => {
      const res = await fetch('https://www.youtube.com/', {
        signal,
        headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' },
      });
      return res.ok ? res.text() : '';
    }, 12000);
    const match =
      html.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/) || html.match(/"visitorData"\s*:\s*"([^"]+)"/);
    if (match?.[1]) {
      rememberVisitor(match[1]);
      return match[1];
    }
  } catch {
    /* ignore */
  }
  return '';
}

async function resolveAudio(videoId) {
  const cached = streamCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) return cached;

  let visitor = freshVisitor();
  let data = null;
  try {
    data = await playerRequest(videoId, visitor);
  } catch {
    data = null;
  }

  if (data?.playabilityStatus?.status !== 'OK') {
    const minted = freshVisitor() || (await mintVisitor());
    if (minted && minted !== visitor) {
      visitor = minted;
      try {
        data = await playerRequest(videoId, visitor);
      } catch {
        data = null;
      }
    }
  }

  if (!data) throw new Error('YouTube player did not answer');
  rememberVisitor(data?.responseContext?.visitorData);

  if (data?.playabilityStatus?.status !== 'OK') {
    throw new Error(data?.playabilityStatus?.reason || 'Video unavailable');
  }

  const formats = [];
  for (const key of ['adaptiveFormats', 'formats']) {
    const list = data?.streamingData?.[key];
    if (Array.isArray(list)) formats.push(...list);
  }

  const audio = formats.filter(
    (format) =>
      typeof format?.mimeType === 'string' &&
      format.mimeType.startsWith('audio/') &&
      typeof format.url === 'string'
  );
  if (!audio.length) throw new Error('No playable audio stream');

  const mp4 = audio.filter((format) => format.mimeType.startsWith('audio/mp4'));
  const pool = mp4.length ? mp4 : audio;
  pool.sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
  const chosen = pool[0];

  const entry = {
    url: chosen.url,
    mimeType: String(chosen.mimeType).split(';')[0].trim(),
    expiresAt: Date.now() + STREAM_TTL_MS,
  };
  streamCache.set(videoId, entry);
  if (streamCache.size > 120) {
    const oldest = [...streamCache.entries()].sort((a, b) => a[1].expiresAt - b[1].expiresAt)[0];
    if (oldest) streamCache.delete(oldest[0]);
  }
  return entry;
}

async function stream(request, videoId, cors) {
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return json({ error: 'Bad video id' }, 400, cors);
  if (!allowOrigin(request.headers.get('Origin') || '')) {
    return json({ error: 'Origin not allowed' }, 403, cors);
  }

  let entry;
  try {
    entry = await resolveAudio(videoId);
  } catch (error) {
    return json({ error: String(error?.message || 'Stream unavailable') }, 502, cors);
  }

  // A HEAD request only warms the resolver cache. It never downloads audio.
  if (request.method === 'HEAD') {
    return new Response(null, {
      status: 200,
      headers: { ...cors, 'Content-Type': entry.mimeType, 'Accept-Ranges': 'bytes' },
    });
  }

  const range = request.headers.get('Range');
  const headers = { 'User-Agent': VISIONOS_UA };
  if (range) headers.Range = range;

  let upstream;
  try {
    upstream = await fetch(entry.url, { headers, redirect: 'follow' });
  } catch {
    return json({ error: 'Audio server did not answer' }, 502, cors);
  }

  if (!upstream.ok && upstream.status !== 206) {
    // The URL may have expired. Drop the cache so the next try resolves fresh.
    streamCache.delete(videoId);
    return json({ error: `Audio HTTP ${upstream.status}` }, 502, cors);
  }

  const out = new Headers(cors);
  out.set('Content-Type', upstream.headers.get('Content-Type') || entry.mimeType);
  out.set('Accept-Ranges', 'bytes');
  out.set('Cache-Control', 'no-store');
  for (const name of ['content-length', 'content-range']) {
    const value = upstream.headers.get(name);
    if (value) out.set(name, value);
  }

  return new Response(upstream.body, { status: upstream.status, headers: out });
}

/* ------------------------------------------------------------------ */

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const cors = corsHeaders(request);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === '/health') {
      return json({ ok: true, service: 'syncbeat-web', version: '1.0.0' }, 200, cors);
    }

    if (url.pathname === '/api/relay' && request.method === 'POST') {
      return relay(request, cors);
    }

    if (url.pathname === '/api/suggest') {
      return suggest(request, cors);
    }

    if (url.pathname.startsWith('/api/stream/')) {
      const videoId = decodeURIComponent(url.pathname.slice('/api/stream/'.length));
      return stream(request, videoId, cors);
    }

    return json({ error: 'Not found' }, 404, cors);
  },
};
