/**
 * syncBeat download relay.
 *
 * A tiny Cloudflare Worker that fronts the GitHub Release assets so every
 * installer download lands on Cloudflare's edge instead of going straight to
 * GitHub. Versioned files are cached at the edge, support HTTP range requests
 * (resumable downloads), and `latest.yml` always comes from the latest
 * release.
 *
 * Routes:
 *   /health                      JSON probe
 *   /latest.yml                  electron-updater feed
 *   /<asset>                     release asset for the version in its filename
 *   /downloads/<asset>           same, kept for old links
 *   /v<version>/<asset>          explicit release tag
 */

const OWNER = 'AadritIND';
const REPO = 'syncbeat';
const SITE = 'https://syncbeatt.vercel.app/';
const RELEASES = `https://github.com/${OWNER}/${REPO}/releases`;

const ASSET = /^(?:latest\.yml|syncBeat-Setup-\d+\.\d+\.\d+\.exe(?:\.blockmap)?|syncBeat-\d+\.\d+\.\d+-portable\.exe)$/;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    },
  });
}

function versionOf(file) {
  const match = /^syncBeat-(?:Setup-)?(\d+\.\d+\.\d+)/.exec(file);
  return match ? match[1] : '';
}

export default {
  async fetch(request, _env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/' || url.pathname === '') {
      return Response.redirect(SITE, 302);
    }

    if (url.pathname === '/health') {
      return json({ ok: true, service: 'syncbeat-downloads', repo: `${OWNER}/${REPO}` });
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', {
        status: 405,
        headers: { allow: 'GET, HEAD', 'cache-control': 'no-store' },
      });
    }

    let path;
    try {
      path = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    } catch {
      return json({ error: 'Bad request' }, 400);
    }
    if (path.startsWith('downloads/')) path = path.slice('downloads/'.length);

    let tag = '';
    const explicit = /^v(\d+\.\d+\.\d+)\/(.+)$/.exec(path);
    if (explicit) {
      tag = `v${explicit[1]}`;
      path = explicit[2];
    }

    if (!ASSET.test(path)) {
      return json({ error: 'Not found' }, 404);
    }

    if (!tag) {
      const version = versionOf(path);
      tag = version ? `v${version}` : 'latest';
    }

    const upstream = `${RELEASES}/${tag === 'latest' ? 'latest/download' : `download/${tag}`}/${path}`;
    const isFeed = path === 'latest.yml';
    const range = request.headers.get('range');
    const cache = caches.default;
    const cacheKey = new Request(`https://cache.syncbeat.local/${tag}/${path}`, { method: 'GET' });

    // Full downloads are immutable because the filename pins the version.
    if (request.method === 'GET' && !range && !isFeed) {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const headers = new Headers(hit.headers);
        headers.set('x-syncbeat-cache', 'HIT');
        return new Response(hit.body, { status: 200, headers });
      }
    }

    const upstreamHeaders = new Headers();
    if (range) upstreamHeaders.set('range', range);
    const accept = request.headers.get('accept');
    if (accept) upstreamHeaders.set('accept', accept);

    let response;
    try {
      response = await fetch(upstream, {
        method: request.method,
        headers: upstreamHeaders,
        redirect: 'follow',
      });
    } catch {
      return json({ error: 'Download source unavailable' }, 502);
    }

    // Some download sources do not implement HEAD; retry with GET and drop the body.
    if (request.method === 'HEAD' && (response.status === 405 || response.status === 501)) {
      response = await fetch(upstream, { headers: upstreamHeaders, redirect: 'follow' });
      try {
        await response.body?.cancel();
      } catch {
        /* ignore */
      }
    }

    const headers = new Headers();
    headers.set(
      'content-type',
      path.endsWith('.yml')
        ? 'text/yaml; charset=utf-8'
        : 'application/vnd.microsoft.portable-executable'
    );
    headers.set(
      'cache-control',
      isFeed ? 'no-cache, no-store, must-revalidate' : 'public, max-age=31536000, immutable'
    );
    headers.set('access-control-allow-origin', '*');
    headers.set('accept-ranges', 'bytes');
    headers.set('x-content-type-options', 'nosniff');

    for (const key of ['content-length', 'content-range', 'etag', 'last-modified', 'content-disposition']) {
      const value = response.headers.get(key);
      if (value) headers.set(key, value);
    }
    if (!headers.has('content-disposition') && path.endsWith('.exe')) {
      headers.set('content-disposition', `attachment; filename="${path}"`);
    }

    if (request.method === 'HEAD') {
      return new Response(null, { status: response.status, headers });
    }

    if (!isFeed && !range && response.status === 200) {
      const copy = new Response(response.clone().body, {
        status: 200,
        headers: new Headers(headers),
      });
      ctx.waitUntil(cache.put(cacheKey, copy).catch(() => {}));
    }

    return new Response(response.body, { status: response.status, headers });
  },
};
