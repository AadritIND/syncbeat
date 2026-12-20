'use strict';

/**
 * syncBeat Cloud.
 *
 * Every room lives in a Cloudflare Durable Object so people can join from any
 * network, anywhere in the world, using only the room code.
 */

const DEFAULT_ROOM_SERVER = 'https://syncbeat-rooms.aadritchandravanci23.workers.dev';

// Separate friends backend (syncbeat/friends-backend), hosted on Render with
// Neon Postgres. Local dev runs on http://127.0.0.1:8788.
const DEFAULT_FRIENDS_SERVER =
  String(process.env.SYNCBEAT_FRIENDS_SERVER || '').trim() || 'https://syncbeat-friends.onrender.com';

module.exports = { DEFAULT_ROOM_SERVER, DEFAULT_FRIENDS_SERVER };
