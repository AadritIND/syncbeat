'use strict';

/**
 * Offline audio store for the desktop app.
 *
 * A downloaded track is one audio file plus an entry in index.json under the
 * app's userData folder. The local app server prefers these files over the
 * YouTube stream, so the same <audio> element plays with no connection.
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { Readable } = require('stream');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const VALID_ID = /^[a-zA-Z0-9_-]{6,20}$/;

function createOffline({ dir, youtube }) {
  const indexPath = path.join(dir, 'index.json');
  const pending = new Map();
  let cache = null;

  function ensureDir() {
    fs.mkdirSync(dir, { recursive: true });
  }

  function readIndex() {
    if (cache) return cache;
    try {
      const raw = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      cache = Array.isArray(raw?.tracks) ? raw.tracks.filter((entry) => entry?.id && entry?.file) : [];
    } catch {
      cache = [];
    }
    return cache;
  }

  function writeIndex(tracks) {
    ensureDir();
    cache = tracks;
    const temp = `${indexPath}.tmp`;
    try {
      fs.writeFileSync(temp, JSON.stringify({ version: 1, tracks }, null, 2), 'utf8');
      fs.renameSync(temp, indexPath);
    } catch {
      try {
        fs.unlinkSync(temp);
      } catch {
        /* ignore */
      }
    }
  }

  function fileFor(entry) {
    return path.join(dir, path.basename(String(entry.file || '')));
  }

  function list() {
    const tracks = readIndex();
    const alive = tracks.filter((entry) => {
      try {
        return fs.statSync(fileFor(entry)).isFile();
      } catch {
        return false;
      }
    });

    if (alive.length !== tracks.length) writeIndex(alive);

    return alive
      .slice()
      .sort((a, b) => Number(b.savedAt || 0) - Number(a.savedAt || 0));
  }

  function get(id) {
    return readIndex().find((entry) => entry.id === id) || null;
  }

  function serve(req, res, videoId, { bypass = false } = {}) {
    if (bypass) return false;
    if (!VALID_ID.test(String(videoId || ''))) return false;
    const entry = get(videoId);
    if (!entry) return false;

    const file = fileFor(entry);
    let stat;
    try {
      stat = fs.statSync(file);
      if (!stat.isFile()) return false;
    } catch {
      return false;
    }

    // A download that stopped halfway decodes as broken audio and would block
    // the song on every retry. Drop it and let the stream play instead.
    const expected = Number(entry.size) || 0;
    if (stat.size < 10240 || (expected > 0 && stat.size !== expected)) {
      try {
        fs.unlinkSync(file);
      } catch {
        /* file already gone */
      }
      writeIndex(readIndex().filter((item) => item.id !== entry.id));
      return false;
    }

    const type = entry.mimeType || 'audio/mp4';
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
    res.setHeader('Content-Type', type);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return true;
    }

    const total = stat.size;
    const range = req.headers.range;
    const match = range ? /^bytes=(\d*)-(\d*)$/.exec(String(range).trim()) : null;

    if (match) {
      const start = match[1] === '' ? 0 : Number(match[1]);
      const end = match[2] === '' ? total - 1 : Math.min(Number(match[2]), total - 1);

      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return true;
      }

      res.writeHead(206, {
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${total}`,
      });

      if (req.method === 'HEAD') {
        res.end();
        return true;
      }

      fs.createReadStream(file, { start, end }).pipe(res);
      return true;
    }

    res.writeHead(200, { 'Content-Length': total });
    if (req.method === 'HEAD') {
      res.end();
      return true;
    }
    fs.createReadStream(file).pipe(res);
    return true;
  }

  async function download(track, onProgress) {
    const id = String(track?.id || '');
    if (!VALID_ID.test(id)) throw new Error('Invalid track');
    if (!(Number(track?.durationSec) > 0)) throw new Error('Live streams cannot be downloaded');

    const existing = get(id);
    if (existing) {
      try {
        if (fs.statSync(fileFor(existing)).isFile()) return existing;
      } catch {
        /* re-download the missing file */
      }
    }

    if (pending.has(id)) return pending.get(id);

    const task = (async () => {
      ensureDir();

      let info = await youtube.resolveAudio(id);
      let response = await fetch(info.url, {
        headers: { 'User-Agent': UA, Referer: 'https://www.youtube.com/' },
      });

      if (response.status === 403 || response.status === 410) {
        youtube.forgetStream(id);
        info = await youtube.resolveAudio(id, { force: true });
        response = await fetch(info.url, {
          headers: { 'User-Agent': UA, Referer: 'https://www.youtube.com/' },
        });
      }

      if (!response.ok || !response.body) {
        throw new Error(`Download failed (HTTP ${response.status})`);
      }

      if (!(Number(response.headers.get('content-length')) > 0)) {
        throw new Error('Live streams cannot be downloaded');
      }

      const ext = /webm/i.test(info.mimeType || '') ? '.webm' : '.m4a';
      const fileName = `${id}${ext}`;
      const target = path.join(dir, fileName);
      const temp = path.join(dir, `${id}.part`);
      const total = Number(response.headers.get('content-length')) || Number(info.contentLength) || 0;

      const handle = await fsp.open(temp, 'w');
      let received = 0;
      let lastReport = 0;

      try {
        const source = Readable.fromWeb(response.body);
        for await (const chunk of source) {
          await handle.write(chunk);
          received += chunk.length;
          const now = Date.now();
          if (now - lastReport > 250) {
            lastReport = now;
            onProgress?.({
              id,
              received,
              total,
              percent: total > 0 ? Math.round((received / total) * 100) : 0,
            });
          }
        }
      } finally {
        await handle.close();
      }

      try {
        await fsp.unlink(target);
      } catch {
        /* no previous file */
      }
      await fsp.rename(temp, target);

      const entry = {
        id,
        title: String(track.title || 'Unknown track'),
        author: String(track.author || 'YouTube'),
        thumbnail: String(track.thumbnail || ''),
        durationSec: Number(track.durationSec) || 0,
        file: fileName,
        mimeType: info.mimeType || 'audio/mp4',
        size: received,
        savedAt: Date.now(),
        offline: true,
      };

      writeIndex([entry, ...readIndex().filter((item) => item.id !== id)]);
      onProgress?.({ id, received, total: received, percent: 100, done: true });
      return entry;
    })();

    pending.set(id, task);
    task.then(
      () => pending.delete(id),
      () => pending.delete(id)
    );

    try {
      return await task;
    } catch (error) {
      try {
        fs.unlinkSync(path.join(dir, `${id}.part`));
      } catch {
        /* nothing to clean */
      }
      throw error;
    }
  }

  async function remove(id) {
    const entry = get(String(id || ''));
    if (entry) {
      try {
        await fsp.unlink(fileFor(entry));
      } catch {
        /* file already gone */
      }
    }
    writeIndex(readIndex().filter((item) => item.id !== id));
    return { ok: true };
  }

  return { list, get, serve, download, remove, directory: () => dir };
}

module.exports = { createOffline };
