'use strict';

const { raceStreams } = require('./streamStart.cjs');
const CHUNK_BYTES = 4 * 1024 * 1024;
const STREAM_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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
function fetchChunk(info, start, end, signal) {
  return fetch(info.url, {
    signal,
    headers: { 'User-Agent': STREAM_UA, Accept: '*/*', Range: `bytes=${start}-${end}` },
  })
    .then(async (res) => {
      if (!res.ok || (start > 0 && (res.status !== 206 ||
          !res.headers.get('content-range')?.startsWith(`bytes ${start}-`)))) {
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

async function openDesktopStream({ youtube, videoId, info, relay, range, warm, signal }) {
  const invalidRange = (total) => Object.assign(new Error('Invalid range'), {
    status: 416, range: `bytes */${total || '*'}`,
  });
  if (info?.contentLength && !parseByteRange(range, info.contentLength)) {
    throw invalidRange(info.contentLength);
  }

  async function direct(signal) {
    let current = info || await youtube.resolveAudio(videoId);
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal.aborted) throw new Error('Cancelled');
      let total = Number(current.contentLength) || 0;
      const parsed = parseByteRange(range, total);
      if (!parsed) throw invalidRange(total);
      const { start, ranged } = parsed;
      let { end } = parsed;
      if (total && warm?.url === current.url && start < warm.bytes.length) {
        return { source: 'warm', info: current, cached: warm, start, end, total, ranged };
      }
      const response = await fetchChunk(current, start, Math.min(end, start + CHUNK_BYTES - 1), signal);
      if (response) {
        if (!total) {
          total = Number(/\/(\d+)$/.exec(response.headers.get('content-range') || '')?.[1]) || 0;
          if (total) end = Math.min(end, total - 1);
        }
        return { source: 'direct', info: current, response, start, end, total, ranged };
      }
      if (attempt || signal.aborted) break;
      youtube.forgetStream(videoId);
      current = await youtube.resolveAudio(videoId, { force: true });
    }
    throw new Error('Direct stream unavailable');
  }

  async function viaRelay(signal) {
    const headers = range ? { Range: range } : {};
    const response = await fetch(`${relay}/api/stream/${encodeURIComponent(videoId)}`, { headers, signal });
    if (response.status === 416) {
      response.body?.cancel().catch(() => {});
      throw invalidRange(info?.contentLength);
    }
    return { source: 'relay', response };
  }

  // On a cold click join any in-flight local resolution immediately, even
  // if the relay hasn't answered. Cached URLs get a short head start.
  return raceStreams([direct, viaRelay], { staggerMs: info ? 180 : 0, timeoutMs: 10000, signal });
}

module.exports = { openDesktopStream, fetchChunk, CHUNK_BYTES };
