'use strict';

/**
 * syncBeat Cloud.
 *
 * Every room lives in a Cloudflare Durable Object so people can join from any
 * network, anywhere in the world, using only the room code. The URL can be
 * overridden with SYNCBEAT_ROOM_SERVER for self-hosted deployments.
 */

const DEFAULT_ROOM_SERVER =
  process.env.SYNCBEAT_ROOM_SERVER || 'https://syncbeat-rooms.aadritchandravanci23.workers.dev';

/** True for loopback / private-network values left over from old versions. */
function isPrivateServerUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return false;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`);
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) {
      return true;
    }
    if (/^10\./.test(host) || /^192\.168\./.test(host)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
    if (/^169\.254\./.test(host)) return true;
  } catch {
    return false;
  }
  return false;
}

function resolveRoomServer(value) {
  const clean = String(value || '').trim();
  if (!clean) return DEFAULT_ROOM_SERVER;
  return clean.replace(/\/+$/, '');
}

module.exports = { DEFAULT_ROOM_SERVER, isPrivateServerUrl, resolveRoomServer };
