/**
 * syncBeat download relay.
 *
 * A tiny Cloudflare Worker in front of the GitHub Release assets. It streams
 * assets with HTTP range support (resumable downloads), and `latest.yml`
 * always comes from the latest release. The feed sends the installer download
 * to GitHub directly because proxying a 100 MB file through the Worker was
 * slower than GitHub itself.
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
  async fetch(request, _env) {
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

    if (isFeed) {
      // The body is rewritten below, so upstream length and ETag no longer apply.
      headers.delete('content-length');
      headers.delete('content-range');
      headers.delete('etag');
    }

    if (request.method === 'HEAD') {
      return new Response(null, { status: response.status, headers });
    }

    // Send updaters straight to GitHub for the installer itself. Proxying a
    // 100 MB binary through the Worker was slow and unstable; GitHub serves
    // the release asset quickly and supports Range requests. Rewrite both
    // file fields so differential downloads resolve the matching blockmap.
    if (isFeed) {
      const text = await response.text();
      const version = (/^version:\s*['"]?([^'"\s]+)['"]?/m.exec(text) || [])[1] || '';
      const body = version
        ? text.replace(
            /^(\s*(?:-\s*)?(?:url|path):\s*)(?!https?:\/\/)(\S+)/gm,
            (_match, prefix, file) => `${prefix}${RELEASES}/download/v${version}/${file}`
          )
        : text;
      return new Response(body, { status: response.status, headers });
    }

    // Stream installer fallbacks and portable builds through unchanged.
    return new Response(response.body, { status: response.status, headers });
  },
};
