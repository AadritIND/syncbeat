/**
 * syncBeat friends backend.
 *
 * Standalone Node server for profiles, friend requests, presence, direct
 * messages, groups, now-playing updates and listening stats.
 *
 * Local dev: Node + SQLite (no setup).
 * Production: any Node host (Render free web service) + Postgres (Neon free).
 * Set DATABASE_URL and the server switches to Postgres automatically.
 */

import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { openDatabase } from './db.js';

const VERSION = '1.0.0';
const MAX_AVATAR_CHARS = 40000;
const AVATAR_DATA_URL = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_MESSAGE_CHARS = 2000;
const MAX_BODY_BYTES = 256 * 1024;
const NOW_PLAYING_TTL_MS = 30 * 60 * 1000;
const PRESENCE_TTL_MS = 45 * 1000;
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{2,24}$/;

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function corsHeaders() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization',
    'access-control-max-age': '86400',
  };
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...corsHeaders(),
  });
  res.end(payload);
}

function cleanText(value, limit) {
  return String(value ?? '')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .trim()
    .slice(0, limit);
}

function cleanUsername(value) {
  return String(value || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 24);
}

function cleanAvatar(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || raw.length > MAX_AVATAR_CHARS || !AVATAR_DATA_URL.test(raw)) return '';
  return raw;
}

function cleanTrack(input) {
  if (!input || typeof input !== 'object') return null;
  const id = String(input.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(id)) return null;
  const title = cleanText(input.title, 240) || 'Untitled track';
  const author = cleanText(input.author, 160) || 'YouTube';
  const durationSec = Math.max(0, Math.min(24 * 60 * 60, Number(input.durationSec ?? input.duration) || 0));
  const candidate = String(input.thumbnail || input.thumbnailUrl || '').trim();
  const thumbnail = /^https:\/\//i.test(candidate) && candidate.length <= 500 ? candidate : '';
  return { id, title, author, durationSec, thumbnail };
}

function cleanStats(input) {
  if (!input || typeof input !== 'object') return '{}';
  const num = (value) => Math.max(0, Math.round(Number(value) || 0));
  const list = (value, limit) => (Array.isArray(value) ? value.slice(0, limit) : []);
  const topArtists = list(input.topArtists, 5)
    .map((item) => ({
      name: cleanText(item?.name, 80),
      ms: num(item?.ms),
      plays: num(item?.plays),
    }))
    .filter((item) => item.name);
  const topSongs = list(input.topSongs, 5)
    .map((item) => {
      const track = cleanTrack(item);
      return track ? { ...track, artist: cleanText(item.artist || item.author, 120), ms: num(item.ms), plays: num(item.plays) } : null;
    })
    .filter(Boolean);
  return JSON.stringify({
    scope: cleanText(input.scope, 12) || 'week',
    totalMs: num(input.totalMs),
    plays: num(input.plays),
    uniqueSongs: num(input.uniqueSongs),
    uniqueArtists: num(input.uniqueArtists),
    streak: num(input.streak),
    topArtists,
    topSongs,
    updatedAt: Date.now(),
  });
}

function parseJson(raw, fallback = null) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function newToken() {
  return crypto.randomBytes(32).toString('hex');
}

function dmScopeId(a, b) {
  return [String(a), String(b)].sort().join(':');
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

/* ------------------------------------------------------------------ */
/* Server                                                              */
/* ------------------------------------------------------------------ */

const db = await openDatabase();
const sockets = new Map(); // userId -> Set<ws>

function isOnline(userId) {
  return Boolean(sockets.get(userId)?.size);
}

function onlineIds() {
  return [...sockets.keys()].filter((id) => sockets.get(id)?.size);
}

function sendToSocket(ws, payload) {
  if (ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    /* ignore */
  }
}

function sendToUser(userId, payload, except = null) {
  const set = sockets.get(userId);
  if (!set) return;
  for (const ws of set) {
    if (ws === except) continue;
    sendToSocket(ws, payload);
  }
}

function sendToUsers(userIds, payload, except = null) {
  for (const id of new Set(userIds)) sendToUser(id, payload, except);
}

async function friendIdsOf(userId) {
  const rows = await db.all('SELECT friend_id FROM friendships WHERE user_id = ?', [userId]);
  return rows.map((row) => row.friend_id);
}

async function notifyFriends(userId, payload) {
  const ids = await friendIdsOf(userId);
  sendToUsers(ids, payload);
}

async function presenceTargets(userId) {
  const ids = new Set(await friendIdsOf(userId));
  const groups = await db.all('SELECT group_id FROM group_members WHERE user_id = ?', [userId]);
  for (const group of groups) {
    for (const memberId of await groupMemberIds(group.group_id)) ids.add(memberId);
  }
  ids.delete(userId);
  return [...ids];
}

async function groupMemberIds(groupId) {
  const rows = await db.all('SELECT user_id FROM group_members WHERE group_id = ?', [groupId]);
  return rows.map((row) => row.user_id);
}

async function areFriends(a, b) {
  const row = await db.get(
    'SELECT 1 AS ok FROM friendships WHERE user_id = ? AND friend_id = ?',
    [a, b]
  );
  return Boolean(row);
}

function publicUser(row, extra = {}) {
  const now = Date.now();
  const stats = parseJson(row.stats_json, null);
  const nowPlayingRaw = parseJson(row.now_playing, null);
  const nowPlaying =
    nowPlayingRaw && nowPlayingRaw.track && now - Number(row.now_playing_at || 0) <= NOW_PLAYING_TTL_MS
      ? { ...nowPlayingRaw, updatedAt: Number(row.now_playing_at) || 0 }
      : null;
  const lastSeen = Number(row.last_seen) || 0;
  return {
    id: row.id,
    username: row.username,
    name: row.display_name,
    avatar: row.avatar || '',
    online: isOnline(row.id),
    lastSeen,
    nowPlaying,
    stats: stats && typeof stats === 'object' ? { ...stats, updatedAt: Number(row.stats_updated_at) || stats.updatedAt || 0 } : null,
    ...extra,
  };
}

function serializeMessage(row) {
  return {
    id: row.id,
    scope: row.scope,
    scopeId: row.scope_id,
    senderId: row.sender_id,
    kind: row.kind,
    text: row.body || '',
    track: parseJson(row.track, null),
    createdAt: Number(row.created_at) || 0,
  };
}

async function getUserById(id) {
  return db.get('SELECT * FROM users WHERE id = ?', [id]);
}

async function getUserByToken(token) {
  if (!token) return null;
  return db.get('SELECT * FROM users WHERE token_hash = ?', [hashToken(token)]);
}

function bearer(req) {
  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

async function auth(req, res) {
  const user = await getUserByToken(bearer(req));
  if (!user) {
    sendJson(res, 401, { ok: false, error: 'Sign in to your syncBeat friends account again.' });
    return null;
  }
  return user;
}

/* ------------------------------------------------------------------ */
/* Social payload                                                      */
/* ------------------------------------------------------------------ */

async function socialPayload(user) {
  const friendRows = await db.all(
    `SELECT u.* FROM friendships f
     JOIN users u ON u.id = f.friend_id
     WHERE f.user_id = ?
     ORDER BY lower(u.display_name), lower(u.username)`,
    [user.id]
  );

  const incomingRows = await db.all(
    `SELECT fr.id AS request_id, fr.created_at AS requested_at, u.*
     FROM friend_requests fr JOIN users u ON u.id = fr.from_id
     WHERE fr.to_id = ?
     ORDER BY fr.created_at DESC`,
    [user.id]
  );

  const outgoingRows = await db.all(
    `SELECT fr.id AS request_id, fr.created_at AS requested_at, u.*
     FROM friend_requests fr JOIN users u ON u.id = fr.to_id
     WHERE fr.from_id = ?
     ORDER BY fr.created_at DESC`,
    [user.id]
  );

  const groupRows = await db.all(
    `SELECT g.* FROM groups g
     JOIN group_members gm ON gm.group_id = g.id
     WHERE gm.user_id = ?
     ORDER BY g.updated_at DESC`,
    [user.id]
  );

  const groups = [];
  for (const group of groupRows) {
    const memberRows = await db.all(
      `SELECT u.* FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY gm.joined_at`,
      [group.id]
    );
    const lastRow = await db.get(
      `SELECT * FROM messages WHERE scope = 'group' AND scope_id = ?
       ORDER BY created_at DESC LIMIT 1`,
      [group.id]
    );
    groups.push({
      id: group.id,
      name: group.name,
      ownerId: group.owner_id,
      createdAt: Number(group.created_at) || 0,
      updatedAt: Number(group.updated_at) || 0,
      members: memberRows.map((row) => publicUser(row)),
      lastMessage: lastRow ? serializeMessage(lastRow) : null,
    });
  }

  const me = publicUser(user);

  return {
    me,
    friends: friendRows.map((row) => publicUser(row)),
    incoming: incomingRows.map((row) => {
      const user = publicUser(row);
      delete user.stats;
      delete user.nowPlaying;
      return { ...user, requestId: row.request_id, requestedAt: Number(row.requested_at) || 0 };
    }),
    outgoing: outgoingRows.map((row) => {
      const user = publicUser(row);
      delete user.stats;
      delete user.nowPlaying;
      return { ...user, requestId: row.request_id, requestedAt: Number(row.requested_at) || 0 };
    }),
    groups,
  };
}

/* ------------------------------------------------------------------ */
/* Messages + realtime events                                          */
/* ------------------------------------------------------------------ */

async function validateMessageTarget(senderId, scope, targetId) {
  if (scope === 'dm') {
    const otherId = String(targetId || '');
    if (!otherId || otherId === senderId) return { ok: false, error: 'Pick a friend to message.' };
    if (!(await areFriends(senderId, otherId))) return { ok: false, error: 'You can only message friends.' };
    return { ok: true, scopeId: dmScopeId(senderId, otherId), recipientIds: [senderId, otherId] };
  }
  if (scope === 'group') {
    const groupId = String(targetId || '');
    const group = await db.get('SELECT * FROM groups WHERE id = ?', [groupId]);
    if (!group) return { ok: false, error: 'That group no longer exists.' };
    const members = await groupMemberIds(groupId);
    if (!members.includes(senderId)) return { ok: false, error: 'You are not in that group.' };
    return { ok: true, scopeId: groupId, recipientIds: members };
  }
  return { ok: false, error: 'Unknown conversation type.' };
}

async function createAndBroadcastMessage(senderId, scope, targetId, { text = '', track = null, kind = 'text' } = {}) {
  const target = await validateMessageTarget(senderId, scope, targetId);
  if (!target.ok) return { ok: false, error: target.error };

  const clean = cleanText(text, MAX_MESSAGE_CHARS);
  const cleanSong = track ? cleanTrack(track) : null;
  const finalKind = kind === 'system' ? 'system' : cleanSong ? 'track' : clean ? 'text' : 'none';
  if (finalKind === 'none') return { ok: false, error: 'Write a message or pick a song.' };

  const id = crypto.randomUUID();
  const createdAt = Date.now();
  await db.run(
    'INSERT INTO messages (id, scope, scope_id, sender_id, kind, body, track, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [id, scope, target.scopeId, senderId, finalKind, clean, cleanSong ? JSON.stringify(cleanSong) : '', createdAt]
  );
  if (scope === 'group') {
    await db.run('UPDATE groups SET updated_at = ? WHERE id = ?', [createdAt, target.scopeId]);
  }

  const message = {
    id,
    scope,
    scopeId: target.scopeId,
    senderId,
    kind: finalKind,
    text: clean,
    track: cleanSong,
    createdAt,
  };
  sendToUsers(target.recipientIds, { type: 'message', message });
  return { ok: true, message };
}

async function setNowPlaying(userId, raw) {
  const track = raw && raw.track ? cleanTrack(raw.track) : null;
  const playing = Boolean(track && raw?.playing);
  const now = Date.now();
  await db.run('UPDATE users SET now_playing = ?, now_playing_at = ? WHERE id = ?', [
    track ? JSON.stringify({ track, playing }) : '',
    now,
    userId,
  ]);
  const payload = { type: 'now_playing', userId, nowPlaying: track ? { track, playing, updatedAt: now } : null };
  await notifyFriends(userId, payload);
  return payload.nowPlaying;
}

async function saveStats(userId, raw) {
  const now = Date.now();
  await db.run('UPDATE users SET stats_json = ?, stats_updated_at = ? WHERE id = ?', [
    cleanStats(raw),
    now,
    userId,
  ]);
  await notifyFriends(userId, { type: 'profile_changed', userId });
}

/* ------------------------------------------------------------------ */
/* HTTP routes                                                         */
/* ------------------------------------------------------------------ */

async function handleHttp(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, corsHeaders());
    return res.end();
  }

  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      app: 'syncBeat friends server',
      version: VERSION,
      storage: db.kind,
      online: onlineIds().length,
    });
  }

  if (pathname === '/' && req.method === 'GET') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', ...corsHeaders() });
    return res.end('syncBeat friends server is online.');
  }

  if (req.method === 'POST') {
    let body;
    try {
      body = await readJson(req);
    } catch (error) {
      return sendJson(res, 400, { ok: false, error: String(error?.message || 'Invalid request body.') });
    }

    /* ---- accounts ---- */

    if (pathname === '/api/register') {
      const username = cleanUsername(body.username);
      if (!USERNAME_PATTERN.test(username)) {
        return sendJson(res, 400, {
          ok: false,
          code: 'INVALID_USERNAME',
          error: 'Use 2 to 24 letters, numbers, dots, dashes or underscores for your username.',
        });
      }
      const lower = username.toLowerCase();
      const existing = await db.get('SELECT id FROM users WHERE username_lower = ?', [lower]);
      if (existing) {
        return sendJson(res, 409, {
          ok: false,
          code: 'USERNAME_TAKEN',
          error: `@${username} is already taken. Try another username.`,
        });
      }
      const name = cleanText(body.name, 24) || username;
      const avatar = cleanAvatar(body.avatar);
      const id = crypto.randomUUID();
      const token = newToken();
      const now = Date.now();
      await db.run(
        `INSERT INTO users (id, username, username_lower, display_name, avatar, token_hash, last_seen, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, username, lower, name, avatar, hashToken(token), now, now]
      );
      const user = await getUserById(id);
      return sendJson(res, 201, { ok: true, token, user: publicUser(user) });
    }

    /* ---- everything below needs a token ---- */

    const user = await auth(req, res);
    if (!user) return undefined;

    if (pathname === '/api/profile') {
      const name = cleanText(body.name, 24) || user.display_name;
      const avatar = body.avatar !== undefined ? cleanAvatar(body.avatar) : user.avatar;
      let username = user.username;
      let lower = user.username_lower;
      if (body.username !== undefined) {
        const nextUsername = cleanUsername(body.username);
        if (!USERNAME_PATTERN.test(nextUsername)) {
          return sendJson(res, 400, {
            ok: false,
            code: 'INVALID_USERNAME',
            error: 'Use 2 to 24 letters, numbers, dots, dashes or underscores for your username.',
          });
        }
        const nextLower = nextUsername.toLowerCase();
        if (nextLower !== lower) {
          const taken = await db.get(
            'SELECT id FROM users WHERE username_lower = ? AND id <> ?',
            [nextLower, user.id]
          );
          if (taken) {
            return sendJson(res, 409, {
              ok: false,
              code: 'USERNAME_TAKEN',
              error: `@${nextUsername} is already taken. Try another username.`,
            });
          }
        }
        username = nextUsername;
        lower = nextLower;
      }
      await db.run(
        'UPDATE users SET username = ?, username_lower = ?, display_name = ?, avatar = ? WHERE id = ?',
        [username, lower, name, avatar, user.id]
      );
      const fresh = await getUserById(user.id);
      const payload = publicUser(fresh);
      await notifyFriends(user.id, { type: 'profile_changed', userId: user.id });
      for (const groupId of [...new Set((await db.all('SELECT group_id FROM group_members WHERE user_id = ?', [user.id])).map((r) => r.group_id))]) {
        const members = await groupMemberIds(groupId);
        sendToUsers(members.filter((id) => id !== user.id), { type: 'profile_changed', userId: user.id });
      }
      return sendJson(res, 200, { ok: true, user: payload });
    }

    if (pathname === '/api/friends/add') {
      const targetName = cleanUsername(body.username).toLowerCase();
      if (!targetName) return sendJson(res, 400, { ok: false, error: 'Enter a username.' });
      const target = await db.get('SELECT * FROM users WHERE username_lower = ?', [targetName]);
      if (!target) {
        return sendJson(res, 404, { ok: false, code: 'NOT_FOUND', error: `No listener found with @${cleanUsername(body.username)}.` });
      }
      if (target.id === user.id) {
        return sendJson(res, 400, { ok: false, error: 'That is your own username.' });
      }
      if (await areFriends(user.id, target.id)) {
        return sendJson(res, 409, { ok: false, code: 'ALREADY_FRIENDS', error: `@${target.username} is already your friend.` });
      }

      const reverse = await db.get(
        'SELECT * FROM friend_requests WHERE from_id = ? AND to_id = ?',
        [target.id, user.id]
      );
      const now = Date.now();
      if (reverse) {
        // They already asked us. Accept their request right away.
        await db.run('DELETE FROM friend_requests WHERE from_id IN (?, ?) AND to_id IN (?, ?)', [
          target.id,
          user.id,
          user.id,
          target.id,
        ]);
        await db.run('INSERT INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)', [user.id, target.id, now]);
        await db.run('INSERT INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)', [target.id, user.id, now]);
        sendToUser(target.id, { type: 'social_changed' });
        sendToUser(user.id, { type: 'social_changed' });
        return sendJson(res, 200, { ok: true, status: 'accepted', user: publicUser(target) });
      }

      const existing = await db.get(
        'SELECT * FROM friend_requests WHERE from_id = ? AND to_id = ?',
        [user.id, target.id]
      );
      if (existing) {
        return sendJson(res, 409, { ok: false, code: 'REQUEST_PENDING', error: `A request to @${target.username} is already pending.` });
      }

      await db.run('INSERT INTO friend_requests (id, from_id, to_id, created_at) VALUES (?, ?, ?, ?)', [
        crypto.randomUUID(),
        user.id,
        target.id,
        now,
      ]);
      sendToUser(target.id, {
        type: 'friend_request',
        from: { id: user.id, username: user.username, name: user.display_name, avatar: user.avatar || '' },
      });
      sendToUser(target.id, { type: 'social_changed' });
      sendToUser(user.id, { type: 'social_changed' });
      return sendJson(res, 200, { ok: true, status: 'pending', user: publicUser(target) });
    }

    if (pathname === '/api/friends/respond') {
      const requestId = String(body.requestId || '');
      const request = await db.get('SELECT * FROM friend_requests WHERE id = ?', [requestId]);
      if (!request || request.to_id !== user.id) {
        return sendJson(res, 404, { ok: false, error: 'That friend request is no longer available.' });
      }
      await db.run('DELETE FROM friend_requests WHERE id = ?', [requestId]);
      if (body.accept) {
        const now = Date.now();
        await db.run('INSERT INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)', [user.id, request.from_id, now]);
        await db.run('INSERT INTO friendships (user_id, friend_id, created_at) VALUES (?, ?, ?)', [request.from_id, user.id, now]);
        sendToUser(request.from_id, { type: 'social_changed' });
        sendToUser(request.from_id, { type: 'friend_accepted', userId: user.id });
      } else {
        sendToUser(request.from_id, { type: 'social_changed' });
      }
      sendToUser(user.id, { type: 'social_changed' });
      return sendJson(res, 200, { ok: true, accepted: Boolean(body.accept) });
    }

    if (pathname === '/api/friends/remove') {
      const friendId = String(body.userId || '');
      if (!friendId) return sendJson(res, 400, { ok: false, error: 'Missing friend id.' });
      await db.run('DELETE FROM friendships WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)', [
        user.id,
        friendId,
        friendId,
        user.id,
      ]);
      await db.run('DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)', [
        user.id,
        friendId,
        friendId,
        user.id,
      ]);
      sendToUser(friendId, { type: 'social_changed' });
      sendToUser(user.id, { type: 'social_changed' });
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/messages') {
      const scope = String(body.scope || '');
      const targetId = String(body.targetId || '');
      const result = await createAndBroadcastMessage(user.id, scope, targetId, {
        text: body.text,
        track: body.track,
      });
      if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error });
      return sendJson(res, 201, { ok: true, message: result.message });
    }

    if (pathname === '/api/groups') {
      const name = cleanText(body.name, 40);
      if (!name) return sendJson(res, 400, { ok: false, error: 'Give the group a name.' });
      const rawIds = Array.isArray(body.memberIds) ? body.memberIds.map(String).filter(Boolean) : [];
      const friendIds = new Set(await friendIdsOf(user.id));
      const memberIds = [...new Set([user.id, ...rawIds.filter((id) => friendIds.has(id))])].slice(0, 30);
      const groupId = crypto.randomUUID();
      const now = Date.now();
      await db.run('INSERT INTO groups (id, name, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [
        groupId,
        name,
        user.id,
        now,
        now,
      ]);
      for (const memberId of memberIds) {
        await db.run('INSERT INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)', [
          groupId,
          memberId,
          now,
        ]);
      }
      await createAndBroadcastMessage(user.id, 'group', groupId, {
        text: `${user.display_name} created the group`,
        kind: 'system',
      });
      sendToUsers(memberIds, { type: 'social_changed' });
      return sendJson(res, 201, { ok: true, groupId });
    }

    if (pathname === '/api/groups/update') {
      const groupId = String(body.groupId || '');
      const group = await db.get('SELECT * FROM groups WHERE id = ?', [groupId]);
      if (!group) return sendJson(res, 404, { ok: false, error: 'That group no longer exists.' });
      const members = await groupMemberIds(groupId);
      if (group.owner_id !== user.id) {
        return sendJson(res, 403, { ok: false, error: 'Only the group owner can change it.' });
      }
      const now = Date.now();
      let nextName = group.name;
      if (body.name !== undefined) {
        const name = cleanText(body.name, 40);
        if (!name) return sendJson(res, 400, { ok: false, error: 'Give the group a name.' });
        nextName = name;
        await db.run('UPDATE groups SET name = ?, updated_at = ? WHERE id = ?', [nextName, now, groupId]);
      }
      const addIds = Array.isArray(body.addIds) ? body.addIds.map(String).filter(Boolean) : [];
      const friendIds = new Set(await friendIdsOf(user.id));
      let addedNames = [];
      for (const addId of addIds) {
        if (!friendIds.has(addId) || members.includes(addId)) continue;
        await db.run('INSERT INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)', [groupId, addId, now]);
        const added = await getUserById(addId);
        if (added) addedNames.push(added.display_name);
      }
      if (addedNames.length) {
        await db.run('UPDATE groups SET updated_at = ? WHERE id = ?', [now, groupId]);
        await createAndBroadcastMessage(user.id, 'group', groupId, {
          text: `${user.display_name} added ${addedNames.join(', ')}`,
          kind: 'system',
        });
      }
      await notifyGroup(groupId, { type: 'social_changed' });
      return sendJson(res, 200, { ok: true, name: nextName });
    }

    if (pathname === '/api/groups/leave') {
      const groupId = String(body.groupId || '');
      const group = await db.get('SELECT * FROM groups WHERE id = ?', [groupId]);
      if (!group) return sendJson(res, 200, { ok: true });
      const members = await groupMemberIds(groupId);
      if (!members.includes(user.id)) return sendJson(res, 200, { ok: true });
      await db.run('DELETE FROM group_members WHERE group_id = ? AND user_id = ?', [groupId, user.id]);
      const remaining = members.filter((id) => id !== user.id);
      if (!remaining.length) {
        await db.run('DELETE FROM messages WHERE scope = ? AND scope_id = ?', ['group', groupId]);
        await db.run('DELETE FROM groups WHERE id = ?', [groupId]);
        sendToUser(user.id, { type: 'social_changed' });
        return sendJson(res, 200, { ok: true });
      }
      if (group.owner_id === user.id) {
        await db.run('UPDATE groups SET owner_id = ?, updated_at = ? WHERE id = ?', [remaining[0], Date.now(), groupId]);
      }
      await createAndBroadcastMessage(user.id, 'group', groupId, {
        text: `${user.display_name} left the group`,
        kind: 'system',
      });
      sendToUser(user.id, { type: 'social_changed' });
      await notifyGroup(groupId, { type: 'social_changed' });
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/stats') {
      await saveStats(user.id, body.stats);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/now-playing') {
      const nowPlaying = await setNowPlaying(user.id, { track: body.track, playing: body.playing });
      return sendJson(res, 200, { ok: true, nowPlaying });
    }

    return sendJson(res, 404, { ok: false, error: 'Not found.' });
  }

  if (req.method === 'GET') {
    if (pathname === '/api/me') {
      const user = await auth(req, res);
      if (!user) return undefined;
      return sendJson(res, 200, { ok: true, user: publicUser(user) });
    }

    if (pathname === '/api/social') {
      const user = await auth(req, res);
      if (!user) return undefined;
      return sendJson(res, 200, { ok: true, ...(await socialPayload(user)) });
    }

    if (pathname === '/api/messages') {
      const user = await auth(req, res);
      if (!user) return undefined;
      const scope = String(url.searchParams.get('scope') || '');
      const targetId = String(url.searchParams.get('targetId') || '');
      const limit = Math.min(150, Math.max(1, Number(url.searchParams.get('limit')) || 80));
      let scopeId;
      if (scope === 'dm') {
        if (!targetId) return sendJson(res, 400, { ok: false, error: 'Missing friend id.' });
        if (!(await areFriends(user.id, targetId))) {
          return sendJson(res, 403, { ok: false, error: 'You can only read messages with friends.' });
        }
        scopeId = dmScopeId(user.id, targetId);
      } else if (scope === 'group') {
        const members = await groupMemberIds(targetId);
        if (!members.includes(user.id)) return sendJson(res, 403, { ok: false, error: 'You are not in that group.' });
        scopeId = targetId;
      } else {
        return sendJson(res, 400, { ok: false, error: 'Unknown conversation type.' });
      }
      const rows = await db.all(
        'SELECT * FROM messages WHERE scope = ? AND scope_id = ? ORDER BY created_at DESC LIMIT ?',
        [scope, scopeId, limit]
      );
      return sendJson(res, 200, { ok: true, messages: rows.reverse().map(serializeMessage) });
    }
  }

  return sendJson(res, 404, { ok: false, error: 'Not found.' });
}

async function notifyGroup(groupId, payload, except = null) {
  const members = await groupMemberIds(groupId);
  sendToUsers(members, payload, except);
}

/* ------------------------------------------------------------------ */
/* WebSocket + HTTP server                                             */
/* ------------------------------------------------------------------ */

const server = http.createServer((req, res) => {
  handleHttp(req, res).catch((error) => {
    console.error('syncBeat friends request failed:', error);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'Server error.' });
  });
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_BODY_BYTES });

server.on('upgrade', async (req, socket, head) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    socket.destroy();
    return;
  }
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const user = await getUserByToken(url.searchParams.get('token') || '');
  if (!user) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.userId = user.id;
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', async (ws) => {
  const userId = ws.userId;
  if (!sockets.has(userId)) sockets.set(userId, new Set());
  const set = sockets.get(userId);
  const firstSocket = set.size === 0;
  set.add(ws);

  const friendIds = await friendIdsOf(userId);
  const onlineFriends = friendIds.filter((id) => isOnline(id));
  sendToSocket(ws, {
    type: 'ready',
    userId,
    serverTime: Date.now(),
    onlineIds: onlineFriends,
  });

  if (firstSocket) {
    const now = Date.now();
    await db.run('UPDATE users SET last_seen = ? WHERE id = ?', [now, userId]);
    sendToUsers(await presenceTargets(userId), { type: 'presence', userId, online: true, lastSeen: now }, ws);
  }

  ws.on('message', async (raw) => {
    ws.isAlive = true;
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'ping') {
      sendToSocket(ws, { type: 'pong', clientTime: msg.clientTime, serverTime: Date.now() });
      return;
    }

    if (msg.type === 'message_send') {
      const result = await createAndBroadcastMessage(userId, String(msg.scope || ''), String(msg.targetId || ''), {
        text: msg.text,
        track: msg.track,
      });
      if (!result.ok) {
        sendToSocket(ws, { type: 'error', error: result.error, requestId: msg.requestId || null });
      }
      return;
    }

    if (msg.type === 'now_playing') {
      await setNowPlaying(userId, { track: msg.track, playing: msg.playing });
      return;
    }

    if (msg.type === 'stats') {
      await saveStats(userId, msg.stats);
      return;
    }

    if (msg.type === 'typing') {
      const scope = String(msg.scope || '');
      const targetId = String(msg.targetId || '');
      const typing = Boolean(msg.typing);
      if (scope === 'dm') {
        const other = targetId === userId ? '' : targetId;
        if (other && (await areFriends(userId, other))) {
          sendToUser(other, {
            type: 'typing',
            userId,
            scope,
            scopeId: dmScopeId(userId, other),
            typing,
            name: cleanText(msg.name, 24),
          });
        }
      } else if (scope === 'group') {
        const members = await groupMemberIds(targetId);
        if (members.includes(userId)) {
          sendToUsers(
            members,
            { type: 'typing', userId, scope, scopeId: targetId, typing, name: cleanText(msg.name, 24) },
            ws
          );
        }
      }
    }
  });

  ws.on('close', async () => {
    const current = sockets.get(userId);
    if (!current) return;
    current.delete(ws);
    if (current.size) return;
    sockets.delete(userId);
    const lastSeen = Date.now();
    await db.run('UPDATE users SET last_seen = ? WHERE id = ?', [lastSeen, userId]);
    sendToUsers(await presenceTargets(userId), { type: 'presence', userId, online: false, lastSeen });
  });

  ws.on('error', () => {
    /* close handler owns cleanup */
  });
});

// Drop dead sockets quickly. The app also pings every 20 seconds, which keeps
// a Render free web service awake while someone is online.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      try {
        ws.terminate();
      } catch {
        /* ignore */
      }
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {
      /* ignore */
    }
  }
}, PRESENCE_TTL_MS);
heartbeat.unref?.();

const PORT = Number(process.env.FRIENDS_PORT || process.env.PORT) || 8788;
const HOST = process.env.HOST || '0.0.0.0';
server.listen(PORT, HOST, () => {
  console.log(`syncBeat friends server ${VERSION} listening on http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT} (${db.kind})`);
});

function shutdown() {
  clearInterval(heartbeat);
  for (const ws of wss.clients) {
    try {
      ws.terminate();
    } catch {
      /* ignore */
    }
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
