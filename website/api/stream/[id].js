/**
 * syncBeat web stream relay (Vercel function).
 *
 * Resolves a YouTube audio stream on the server and sends it to the browser
 * in byte ranges. Each response is capped to one short chunk so the function
 * always finishes well inside its time limit; the audio element asks for the
 * next range as it plays.
 */

const INNERTUBE_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VISIONOS_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const AVR_UA =
  'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';

const CACHE_TTL_MS = 50 * 60 * 1000;
const CHUNK_BYTES = 1200000;
const PLAYER_TIMEOUT_MS = 7000;
const AUDIO_TIMEOUT_MS = 9000;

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

const streamCache = (globalThis.__sbStreamCache ||= new Map());
const pendingStreams = (globalThis.__sbPendingStreams ||= new Map());
let visitorData = globalThis.__sbVisitorData || '';
let visitorAt = globalThis.__sbVisitorAt || 0;

function allowOrigin(origin) {
  if (!origin) return '';
  if (/^https:\/\/syncbeat[a-z0-9-]*\.vercel\.app$/i.test(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return origin;
  return '';
}

function corsHeaders(req) {
  const origin = allowOrigin(req.headers.origin || '');
  const headers = {
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
  };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function sendJson(res, status, data, extra) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [key, value] of Object.entries(extra || {})) res.setHeader(key, value);
  res.end(JSON.stringify(data));
}

function freshVisitor() {
  if (!visitorData || Date.now() - visitorAt > 15 * 60 * 1000) return '';
  return visitorData;
}

function rememberVisitor(value) {
  if (typeof value === 'string' && value) {
    visitorData = value;
    visitorAt = Date.now();
    globalThis.__sbVisitorData = value;
    globalThis.__sbVisitorAt = visitorAt;
  }
}

async function fetchWithTimeout(url, options, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function mintVisitor() {
  try {
    const res = await fetchWithTimeout(
      'https://www.youtube.com/',
      {
        headers: {
          'User-Agent': BROWSER_UA,
          'Accept-Language': 'en-US,en;q=0.9',
        },
      },
      PLAYER_TIMEOUT_MS
    );
    if (!res.ok) return '';
    const html = await res.text();
    const match = html.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/) || html.match(/"visitorData"\s*:\s*"([^"]+)"/);
    if (match?.[1]) {
      rememberVisitor(match[1]);
      return match[1];
    }
  } catch {
    /* ignore */
  }
  return '';
}

async function playerRequest(client, videoId, visitor, host) {
  const context = { client: { ...client.client } };
  if (visitor) context.client.visitorData = visitor;
  try {
    const res = await fetchWithTimeout(
      `${host}/youtubei/v1/player?key=${INNERTUBE_KEY}&prettyPrint=false`,
      {
        method: 'POST',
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
      },
      PLAYER_TIMEOUT_MS
    );
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

function entryFromData(videoId, client, data) {
  if (data?.playabilityStatus?.status !== 'OK') return null;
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
  if (!audio.length) return null;
  const mp4 = audio.filter((format) => format.mimeType.startsWith('audio/mp4'));
  const pool = mp4.length ? mp4 : audio;
  pool.sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
  const chosen = pool[0];
  const nextVisitor = data?.responseContext?.visitorData;
  if (typeof nextVisitor === 'string' && nextVisitor) rememberVisitor(nextVisitor);
  const entry = {
    url: chosen.url,
    mimeType: String(chosen.mimeType).split(';')[0].trim(),
    expiresAt: Date.now() + CACHE_TTL_MS,
    contentLength: Number(chosen.contentLength) || 0,
    userAgent: client.userAgent,
    client: client.name,
  };
  streamCache.set(videoId, entry);
  if (streamCache.size > 120) {
    const oldest = [...streamCache.entries()].sort((a, b) => a[1].expiresAt - b[1].expiresAt)[0];
    if (oldest) streamCache.delete(oldest[0]);
  }
  return entry;
}

function raceAll(videoId, clients, visitor) {
  return new Promise((resolve) => {
    let pending = clients.length * PLAYER_HOSTS.length;
    if (!pending) {
      resolve(null);
      return;
    }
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
        playerRequest(client, videoId, visitor, host).then((data) =>
          done(data ? entryFromData(videoId, client, data) : null)
        );
      }
    }
  });
}

async function resolveAudioFresh(videoId, { skipClient = '' } = {}) {
  const clients = PLAYER_CLIENTS.filter((client) => client.name !== skipClient);
  if (!clients.length) throw new Error('Video unavailable');

  let visitor = freshVisitor();
  if (!visitor) visitor = await mintVisitor();
  if (visitor) {
    const entry = await raceAll(videoId, clients, visitor);
    if (entry) return entry;
  }
  const minted = await mintVisitor();
  if (minted) {
    const entry = await raceAll(videoId, clients, minted);
    if (entry) return entry;
  }
  throw new Error('Stream unavailable right now. Please try again.');
}

function resolveAudio(videoId) {
  const cached = streamCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached);
  if (pendingStreams.has(videoId)) return pendingStreams.get(videoId);
  const task = resolveAudioFresh(videoId);
  pendingStreams.set(videoId, task);
  task.then(
    () => pendingStreams.delete(videoId),
    () => pendingStreams.delete(videoId)
  );
  return task;
}

async function openUpstream(entry, start, end) {
  try {
    const res = await fetchWithTimeout(
      entry.url,
      {
        headers: {
          'User-Agent': entry.userAgent || VISIONOS_UA,
          Referer: 'https://www.youtube.com/',
          Range: `bytes=${start}-${end}`,
        },
      },
      AUDIO_TIMEOUT_MS
    );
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
    return null;
  }
}

function parseRange(header) {
  const value = String(header || '');
  const match = /bytes=(\d*)-(\d*)/i.exec(value);
  if (!match) return { start: 0, end: null };
  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Number(match[2]) : null;
  return { start: Number.isFinite(start) && start >= 0 ? start : 0, end };
}

module.exports = async function handler(req, res) {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    for (const [key, value] of Object.entries(cors)) res.setHeader(key, value);
    res.end();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method not allowed' }, cors);
    return;
  }

  const videoId = String(req.query?.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    sendJson(res, 400, { error: 'Bad video id' }, cors);
    return;
  }

  let entry;
  try {
    entry = await resolveAudio(videoId);
  } catch (error) {
    sendJson(res, 502, { error: String(error?.message || 'Stream unavailable') }, cors);
    return;
  }

  if (req.method === 'HEAD') {
    res.statusCode = 200;
    for (const [key, value] of Object.entries(cors)) res.setHeader(key, value);
    res.setHeader('Content-Type', entry.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    res.end();
    return;
  }

  const range = parseRange(req.headers.range);
  const total = entry.contentLength;
  if (total > 0 && range.start >= total) {
    res.statusCode = 416;
    for (const [key, value] of Object.entries(cors)) res.setHeader(key, value);
    res.setHeader('Content-Range', `bytes */${total}`);
    res.end();
    return;
  }
  let end = range.end == null ? range.start + CHUNK_BYTES - 1 : Math.min(range.end, range.start + CHUNK_BYTES - 1);
  if (total > 0) end = Math.min(end, total - 1);

  let upstream = await openUpstream(entry, range.start, end);
  if (!upstream) {
    streamCache.delete(videoId);
    try {
      entry = await resolveAudioFresh(videoId, { skipClient: entry.client });
      upstream = await openUpstream(entry, range.start, end);
    } catch {
      upstream = null;
    }
    if (!upstream) {
      streamCache.delete(videoId);
      sendJson(res, 502, { error: 'Audio server refused the stream' }, cors);
      return;
    }
  }

  let buffer;
  try {
    buffer = Buffer.from(await upstream.arrayBuffer());
  } catch {
    sendJson(res, 502, { error: 'Audio stream stopped' }, cors);
    return;
  }
  const wanted = end - range.start + 1;
  if (buffer.length > wanted) buffer = buffer.subarray(0, wanted);
  if (!buffer.length) {
    sendJson(res, 502, { error: 'Empty audio stream' }, cors);
    return;
  }

  const last = range.start + buffer.length - 1;
  res.statusCode = 206;
  for (const [key, value] of Object.entries(cors)) res.setHeader(key, value);
  res.setHeader('Content-Type', upstream.headers.get('content-type') || entry.mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader(
    'Content-Range',
    total > 0 ? `bytes ${range.start}-${last}/${total}` : `bytes ${range.start}-${last}/*`
  );
  res.end(buffer);
};
