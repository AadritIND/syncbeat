'use strict';

/**
 * syncBeat Cloud.
 *
 * Every room lives in a Cloudflare Durable Object so people can join from any
 * network, anywhere in the world, using only the room code.
 */

const DEFAULT_ROOM_SERVER = 'https://syncbeat-rooms.aadritchandravanci23.workers.dev';

// Separate friends backend (syncbeat/friends-backend). Local dev default;
// replace with the deployed HTTPS URL before release.
const DEFAULT_FRIENDS_SERVER = 'http://127.0.0.1:8788';

module.exports = { DEFAULT_ROOM_SERVER, DEFAULT_FRIENDS_SERVER };
