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
const AVR_UA =
  'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';

const STREAM_TTL_MS = 90 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;
const PLAYER_TIMEOUT_MS = 6000;
const AUDIO_TIMEOUT_MS = 12000;

const streamCache = new Map();
const pendingStreams = new Map();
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
    if (
      ['user-agent', 'origin', 'referer', 'x-youtube-client-name', 'x-youtube-client-version', 'content-type'].includes(
        key
      )
    ) {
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

const PLAYER_CLIENTS = [
  {
    name: 'VISIONOS',
    id: 101,
    version: '1.02',
    userAgent: VISIONOS_UA,
    client: {
      clientName: 'VISIONOS',
      clientVersion: '1.02',
      deviceMake: 'Apple',
      deviceModel: 'RealityDevice17,1',
      userAgent: VISIONOS_UA,
      osName: 'visionOS',
      osVersion: '26.5.23O471',
      hl: 'en',
      gl: 'US',
    },
  },
  {
    name: 'ANDROID_VR',
    id: 28,
    version: '1.65.10',
    userAgent: AVR_UA,
    client: {
      clientName: 'ANDROID_VR',
      clientVersion: '1.65.10',
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      androidSdkVersion: 32,
      userAgent: AVR_UA,
      osName: 'Android',
      osVersion: '12L',
      hl: 'en',
      gl: 'US',
    },
  },
];

// YouTube's bot check depends on the egress IP, and some Cloudflare IPs are
// flagged on one host while another host answers normally. The first host is
// the regular one; the others are tried in parallel when it refuses.
const PLAYER_HOSTS = [
  'https://www.youtube.com',
  'https://youtubei.googleapis.com',
  'https://music.youtube.com',
  'https://m.youtube.com',
];

async function playerRequest(client, videoId, visitor, host) {
  const context = { client: { ...client.client } };
  if (visitor) context.client.visitorData = visitor;

  return withTimeout(async (signal) => {
    const res = await fetch(`${host}/youtubei/v1/player?key=${INNERTUBE_KEY}&prettyPrint=false`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'Accept-Language': 'en-US,en;q=0.9',
        'User-Agent': client.userAgent,
        'X-Youtube-Client-Name': String(client.id),
        'X-Youtube-Client-Version': client.version,
        Origin: 'https://www.youtube.com',
        Referer: `https://www.youtube.com/watch?v=${videoId}`,
      },
      body: JSON.stringify({
        context,
        videoId,
        playbackContext: { contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' } },
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    });
    if (!res.ok) throw new Error(`player HTTP ${res.status}`);
    return res.json();
  }, PLAYER_TIMEOUT_MS);
}

async function mintVisitor() {
  try {
    const html = await withTimeout(async (signal) => {
      const res = await fetch('https://www.youtube.com/', {
        signal,
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': 'en-US,en;q=0.9',
          'Content-Type': 'text/html',
        },
      });
      return res.ok ? res.text() : '';
    }, PLAYER_TIMEOUT_MS + 2000);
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

function audioCandidates(data) {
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
  if (!audio.length) return [];
  const mp4 = audio.filter((format) => format.mimeType.startsWith('audio/mp4'));
  const pool = mp4.length ? mp4 : audio;
  pool.sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
  return pool.slice(0, 2);
}

function trimStreamCache() {
  if (streamCache.size > 120) {
    const oldest = [...streamCache.entries()].sort((a, b) => a[1].expiresAt - b[1].expiresAt)[0];
    if (oldest) streamCache.delete(oldest[0]);
  }
}

function storeEntry(videoId, client, chosen) {
  const entry = {
    url: chosen.url,
    mimeType: String(chosen.mimeType).split(';')[0].trim(),
    expiresAt: Date.now() + STREAM_TTL_MS,
    contentLength: Number(chosen.contentLength) || 0,
    userAgent: client.userAgent,
    client: client.name,
  };
  streamCache.set(videoId, entry);
  trimStreamCache();
  return entry;
}

function entryFromData(videoId, client, data) {
  if (data?.playabilityStatus?.status !== 'OK') return null;
  const candidates = audioCandidates(data);
  if (!candidates.length) return null;
  const nextVisitor = data?.responseContext?.visitorData;
  if (typeof nextVisitor === 'string' && nextVisitor) rememberVisitor(nextVisitor);
  return storeEntry(videoId, client, candidates[0]);
}

/**
 * Fire every client and host together and take the first playable answer.
 * This both hides slow hosts and works around Cloudflare egress IPs that
 * YouTube's bot check refuses on some hosts.
 */
function raceAll(videoId, clients, visitor) {
  return new Promise((resolve) => {
    const attempts = clients.length * PLAYER_HOSTS.length;
    if (!attempts) {
      resolve(null);
      return;
    }
    let pending = attempts;
    let finished = false;
    const done = (entry) => {
      if (finished) return;
      if (entry) {
        finished = true;
        resolve(entry);
        return;
      }
      pending -= 1;
      if (pending === 0) {
        finished = true;
        resolve(null);
      }
    };

    for (const client of clients) {
      for (const host of PLAYER_HOSTS) {
        playerRequest(client, videoId, visitor, host)
          .then((data) => done(entryFromData(videoId, client, data)))
          .catch(() => done(null));
      }
    }
  });
}

async function resolveAudioFresh(videoId, { skipClient = '' } = {}) {
  const clients = PLAYER_CLIENTS.filter((client) => client.name !== skipClient);
  if (!clients.length) throw new Error('Video unavailable');

  let visitor = freshVisitor();
  if (!visitor) {
    // On a cold isolate, mint a visitor and try without one in parallel.
    const mintTask = mintVisitor();
    const cold = await raceAll(videoId, clients, '');
    if (cold) return cold;
    visitor = (await mintTask.catch(() => '')) || freshVisitor() || '';
    if (!visitor) {
      visitor = await mintVisitor().catch(() => '');
    }
    if (visitor) {
      const entry = await raceAll(videoId, clients, visitor);
      if (entry) return entry;
    }
  } else {
    const entry = await raceAll(videoId, clients, visitor);
    if (entry) return entry;
    // The cached visitor went stale. Mint a new one and try once more.
  }

  const minted = await mintVisitor().catch(() => '');
  if (minted) {
    const entry = await raceAll(videoId, clients, minted);
    if (entry) return entry;
  }

  throw new Error('Stream unavailable right now. Please try again.');
}

async function resolveAudio(videoId) {
  const cached = streamCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) return cached;

  if (pendingStreams.has(videoId)) return pendingStreams.get(videoId);
  const task = resolveAudioFresh(videoId);
  pendingStreams.set(videoId, task);
  task.then(
    () => pendingStreams.delete(videoId),
    () => pendingStreams.delete(videoId)
  );
  return task;
}

async function openUpstream(entry, request) {
  const range = request.headers.get('Range');
  const headers = {
    'User-Agent': entry.userAgent || VISIONOS_UA,
    Referer: 'https://www.youtube.com/',
  };
  if (range) headers.Range = range;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AUDIO_TIMEOUT_MS);
  try {
    const res = await fetch(entry.url, { headers, redirect: 'follow', signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok && res.status !== 206) {
      try {
        await res.body?.cancel();
      } catch {
        /* ignore */
      }
      return null;
    }
    return res;
  } catch {
    clearTimeout(timer);
    return null;
  }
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

  let upstream = await openUpstream(entry, request);
  if (!upstream) {
    // The resolved URL was refused or expired. Resolve again with the other
    // client and retry once before giving up.
    streamCache.delete(videoId);
    try {
      entry = await resolveAudioFresh(videoId, { skipClient: entry.client });
      upstream = await openUpstream(entry, request);
    } catch {
      upstream = null;
    }
    if (!upstream) {
      streamCache.delete(videoId);
      return json({ error: 'Audio server refused the stream' }, 502, cors);
    }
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
      return json({ ok: true, service: 'syncbeat-web', version: '1.1.0' }, 200, cors);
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
