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
 * Audio streams are handled by a Durable Object pinned to a region whose
 * Cloudflare addresses YouTube accepts. The default Worker region is often
 * refused with a bot check; the relay retries in another pinned region when
 * that happens.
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

const STREAM_TTL_MS = 50 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;
const PLAYER_TIMEOUT_MS = 6000;
const AUDIO_TIMEOUT_MS = 15000;

// Regions to try for audio streams, in order. Each one keeps its own cache.
const RELAY_REGIONS = ['me', 'wnam', 'sam', 'afr'];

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
/* Audio streams (Durable Object)                                      */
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
        },
      });
      return res.ok ? res.text() : '';
    }, PLAYER_TIMEOUT_MS + 2000);
    const match =
      html.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/) || html.match(/"visitorData"\s*:\s*"([^"]+)"/);
    return match?.[1] || '';
  } catch {
    return '';
  }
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

export class StreamRelay {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.cache = new Map();
    this.pending = new Map();
    this.visitorData = '';
    this.visitorAt = 0;
  }

  freshVisitor() {
    if (!this.visitorData || Date.now() - this.visitorAt > 20 * 60 * 1000) return '';
    return this.visitorData;
  }

  rememberVisitor(value) {
    if (typeof value === 'string' && value) {
      this.visitorData = value;
      this.visitorAt = Date.now();
    }
  }

  trimCache() {
    if (this.cache.size > 120) {
      const oldest = [...this.cache.entries()].sort((a, b) => a[1].expiresAt - b[1].expiresAt)[0];
      if (oldest) this.cache.delete(oldest[0]);
    }
  }

  entryFromData(videoId, client, data) {
    if (data?.playabilityStatus?.status !== 'OK') return null;
    const candidates = audioCandidates(data);
    if (!candidates.length) return null;
    const nextVisitor = data?.responseContext?.visitorData;
    if (typeof nextVisitor === 'string' && nextVisitor) this.rememberVisitor(nextVisitor);
    const chosen = candidates[0];
    const entry = {
      url: chosen.url,
      mimeType: String(chosen.mimeType).split(';')[0].trim(),
      expiresAt: Date.now() + STREAM_TTL_MS,
      contentLength: Number(chosen.contentLength) || 0,
      userAgent: client.userAgent,
      client: client.name,
    };
    this.cache.set(videoId, entry);
    this.trimCache();
    return entry;
  }

  raceAll(videoId, clients, visitor) {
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
            .then((data) => done(this.entryFromData(videoId, client, data)))
            .catch(() => done(null));
        }
      }
    });
  }

  async resolveAudioFresh(videoId, { skipClient = '' } = {}) {
    const clients = PLAYER_CLIENTS.filter((client) => client.name !== skipClient);
    if (!clients.length) throw new Error('Video unavailable');

    let visitor = this.freshVisitor() || (await mintVisitor());
    if (visitor) {
      const entry = await this.raceAll(videoId, clients, visitor);
      if (entry) return entry;
    }
    const minted = await mintVisitor();
    if (minted) {
      const entry = await this.raceAll(videoId, clients, minted);
      if (entry) return entry;
    }
    throw new Error('Stream unavailable right now. Please try again.');
  }

  resolveAudio(videoId) {
    const cached = this.cache.get(videoId);
    if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached);
    if (this.pending.has(videoId)) return this.pending.get(videoId);
    const task = this.resolveAudioFresh(videoId);
    this.pending.set(videoId, task);
    task.then(
      () => this.pending.delete(videoId),
      () => this.pending.delete(videoId)
    );
    return task;
  }

  async fetchRange(entry, rangeHeader) {
    try {
      return await withTimeout(async (signal) => {
        const headers = {
          'User-Agent': entry.userAgent || VISIONOS_UA,
          Referer: 'https://www.youtube.com/',
          Accept: '*/*',
        };
        if (rangeHeader) headers.Range = rangeHeader;
        const res = await fetch(entry.url, { headers, redirect: 'follow', signal });
        if (!res.ok && res.status !== 206) {
          try {
            await res.body?.cancel();
          } catch {
            /* ignore */
          }
          return null;
        }
        return res;
      }, AUDIO_TIMEOUT_MS);
    } catch {
      return null;
    }
  }

  async openUpstream(entry, rangeHeader) {
    let upstream = await this.fetchRange(entry, rangeHeader);
    if (upstream) return upstream;
    // Some edges refuse an open-ended range ("bytes=0-") with 403. Ask for a
    // bounded chunk instead, then fall back to no range at all.
    const match = /^bytes=(\d+)-$/.exec(String(rangeHeader || '').trim());
    if (match) {
      const start = Number(match[1]);
      upstream = await this.fetchRange(entry, `bytes=${start}-${start + 2999999}`);
      if (upstream) return upstream;
    }
    return null;
  }

  async handleStream(request, videoId) {
    if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return json({ error: 'Bad video id' }, 400);
    }

    let entry;
    try {
      entry = await this.resolveAudio(videoId);
    } catch (error) {
      return json({ error: String(error?.message || 'Stream unavailable') }, 502);
    }

    if (request.method === 'HEAD') {
      return new Response(null, {
        status: 200,
        headers: { 'Content-Type': entry.mimeType, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' },
      });
    }

    const rangeHeader = request.headers.get('Range');
    let upstream = await this.openUpstream(entry, rangeHeader);
    if (!upstream) {
      this.cache.delete(videoId);
      try {
        entry = await this.resolveAudioFresh(videoId, { skipClient: entry.client });
        upstream = await this.openUpstream(entry, rangeHeader);
      } catch {
        upstream = null;
      }
      if (!upstream) {
        this.cache.delete(videoId);
        return json({ error: 'Audio server refused the stream' }, 502);
      }
    }

    const out = new Headers();
    out.set('Content-Type', upstream.headers.get('Content-Type') || entry.mimeType);
    out.set('Accept-Ranges', 'bytes');
    out.set('Cache-Control', 'no-store');
    for (const name of ['content-length', 'content-range']) {
      const value = upstream.headers.get(name);
      if (value) out.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers: out });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/stream/')) {
      const videoId = decodeURIComponent(url.pathname.slice('/stream/'.length));
      return this.handleStream(request, videoId);
    }
    return json({ error: 'Not found' }, 404);
  }
}

// Remember the region that last answered, so warm repeats skip the race.
let preferredRegion = null;

async function stream(request, videoId, cors, env) {
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return json({ error: 'Bad video id' }, 400, cors);
  // Browsers always send Origin; the Android app fetches without one.
  const requestOrigin = request.headers.get('Origin') || '';
  if (requestOrigin && !allowOrigin(requestOrigin)) {
    return json({ error: 'Origin not allowed' }, 403, cors);
  }

  const internalUrl = `https://relay.internal/stream/${encodeURIComponent(videoId)}`;
  const range = request.headers.get('Range');
  const passthrough = range ? { Range: range } : {};
  const stubs = RELAY_REGIONS.map((hint) => {
    const id = env.STREAM_RELAY.idFromName(`relay-${hint}`);
    return { hint, stub: env.STREAM_RELAY.get(id, { locationHint: hint }) };
  });

  // Ask every pinned region to resolve the song (HEAD only warms its cache)
  // and keep the first one that YouTube accepts. This hides a refused region
  // and usually answers in well under a second.
  const findHealthy = (pool) =>
    new Promise((resolve, reject) => {
      if (!pool.length) {
        reject(new Error('Stream unavailable right now. Please try again.'));
        return;
      }
      let pending = pool.length;
      let lastError = '';
      for (const item of pool) {
        item.stub
          .fetch(internalUrl, { method: 'HEAD' })
          .then(async (res) => {
            if (res.status === 200) {
              resolve(item);
              return;
            }
            const text = await res.text().catch(() => '');
            try {
              lastError = JSON.parse(text)?.error || lastError;
            } catch {
              /* keep previous */
            }
            pending -= 1;
            if (pending === 0) reject(new Error(lastError || 'Stream unavailable right now. Please try again.'));
          })
          .catch((error) => {
            lastError = String(error?.message || error);
            pending -= 1;
            if (pending === 0) reject(new Error(lastError || 'Stream unavailable right now. Please try again.'));
          });
      }
    });

  if (request.method === 'HEAD') {
    try {
      await findHealthy(stubs);
      const headers = new Headers(cors);
      headers.set('Content-Type', 'audio/mp4');
      headers.set('Accept-Ranges', 'bytes');
      headers.set('Cache-Control', 'no-store');
      return new Response(null, { status: 200, headers });
    } catch (error) {
      return json({ error: String(error?.message || 'Stream unavailable') }, 502, cors);
    }
  }

  // A warm repeat can go straight to the region that worked last time.
  if (preferredRegion) {
    const direct = stubs.find((item) => item.hint === preferredRegion);
    if (direct) {
      try {
        const response = await direct.stub.fetch(internalUrl, { method: 'GET', headers: passthrough });
        if (response.status !== 502) {
          const headers = new Headers(response.headers);
          for (const [key, value] of Object.entries(cors)) headers.set(key, value);
          return new Response(response.body, { status: response.status, headers });
        }
      } catch {
        /* fall through to the race */
      }
      preferredRegion = null;
    }
  }

  let remaining = stubs;
  let lastError = 'Stream unavailable right now. Please try again.';
  while (remaining.length) {
    let picked;
    try {
      picked = await findHealthy(remaining);
    } catch (error) {
      lastError = String(error?.message || lastError);
      break;
    }
    try {
      const response = await picked.stub.fetch(internalUrl, { method: 'GET', headers: passthrough });
      if (response.status !== 502) {
        preferredRegion = picked.hint;
        const headers = new Headers(response.headers);
        for (const [key, value] of Object.entries(cors)) headers.set(key, value);
        return new Response(response.body, { status: response.status, headers });
      }
      const text = await response.text().catch(() => '');
      try {
        lastError = JSON.parse(text)?.error || lastError;
      } catch {
        /* keep previous */
      }
    } catch (error) {
      lastError = String(error?.message || lastError);
    }
    remaining = remaining.filter((item) => item !== picked);
  }
  return json({ error: lastError }, 502, cors);
}

/* ------------------------------------------------------------------ */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === '/health') {
      return json({ ok: true, service: 'syncbeat-web', version: '1.2.0' }, 200, cors);
    }

    if (url.pathname === '/api/relay' && request.method === 'POST') {
      return relay(request, cors);
    }

    if (url.pathname === '/api/suggest') {
      return suggest(request, cors);
    }

    if (url.pathname.startsWith('/api/stream/')) {
      const videoId = decodeURIComponent(url.pathname.slice('/api/stream/'.length));
      return stream(request, videoId, cors, env);
    }

    return json({ error: 'Not found' }, 404, cors);
  },
};
