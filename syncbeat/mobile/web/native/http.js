/**
 * `fetch`-shaped adapter over the native OkHttp bridge.
 *
 * The WebView cannot call YouTube's InnerTube endpoints directly (CORS), so
 * all YouTube traffic is executed by the Android shell. Only the small
 * Response surface used by the ported youtube.js is implemented.
 */

export async function httpFetch(url, options = {}) {
  const cap = window.Capacitor;
  if (typeof cap?.nativePromise !== 'function') {
    throw new Error('Native HTTP bridge is unavailable');
  }

  const method = String(options.method || 'GET').toUpperCase();
  const headers = {};
  for (const [key, value] of Object.entries(options.headers || {})) {
    if (value != null) headers[String(key)] = String(value);
  }

  let body;
  if (typeof options.body === 'string') body = options.body;
  else if (options.body != null) body = String(options.body);

  const result = await cap.nativePromise('SyncBeat', 'request', {
    url: String(url),
    method,
    headers,
    body,
    timeoutMs: 25000,
  });

  if (!result) throw new Error('Network request failed');

  const responseHeaders = {};
  for (const [key, value] of Object.entries(result.headers || {})) {
    responseHeaders[String(key).toLowerCase()] = String(value);
  }

  return {
    ok: result.status >= 200 && result.status < 300,
    status: Number(result.status) || 0,
    headers: {
      get(name) {
        return responseHeaders[String(name).toLowerCase()] ?? null;
      },
    },
    async text() {
      return String(result.body || '');
    },
    async json() {
      return JSON.parse(String(result.body || '{}'));
    },
  };
}
