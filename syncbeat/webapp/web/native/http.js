/**
 * `fetch`-shaped adapter over the syncBeat web relay.
 *
 * The browser cannot call YouTube's InnerTube endpoints (CORS), so the relay
 * worker repeats each request on our behalf. Only the small Response surface
 * used by the ported youtube.js is implemented.
 */
import { API_BASE, STREAM_BASE } from '../config.js';

function shape(text, status) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    async text() {
      return text;
    },
    async json() {
      return JSON.parse(text || '{}');
    },
  };
}

export async function httpFetch(url, options = {}) {
  const target = new URL(String(url), location.href);

  if (target.hostname === 'suggestqueries-clients6.youtube.com') {
    const query = target.searchParams.get('q') || '';
    const res = await fetch(`${API_BASE}/api/suggest?q=${encodeURIComponent(query)}`, {
      mode: 'cors',
      cache: 'no-store',
    });
    return shape(await res.text(), res.status);
  }

  let body = null;
  if (options.body != null) body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);

  const res = await fetch(`${API_BASE}/api/relay`, {
    method: 'POST',
    mode: 'cors',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: String(url),
      method: String(options.method || 'POST').toUpperCase(),
      headers: options.headers || {},
      body,
    }),
  });

  return shape(await res.text(), res.status);
}

/** Warm the worker's stream cache without downloading audio. */
export function prewarmStream(videoId) {
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(String(videoId || ''))) return;
  fetch(`${STREAM_BASE}/api/stream/${encodeURIComponent(videoId)}`, {
    method: 'HEAD',
    mode: 'cors',
    cache: 'no-store',
  }).catch(() => {});
}
