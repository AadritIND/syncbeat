/**
 * syncBeat room backend.
 *
 * Cloudflare Worker + Durable Objects. One Durable Object owns exactly one
 * room, so every member of a room is serialized through the same state holder
 * and sees the same playback clock, queue and member list.
 *
 * The wire protocol matches the desktop app (join_room / room_state / play /
 * pause / seek / queue actions), with web sockets kept alive by the runtime's
 * hibernation API so idle rooms do not burn CPU.
 */

const MAX_MEMBERS_PER_ROOM = 50;
const MAX_QUEUE_LENGTH = 100;
const MAX_HISTORY_LENGTH = 20;
const UNJOINED_ROOM_TTL_MS = 60 * 1000;
const MEMBER_GRACE_MS = 45 * 1000;
// A room whose last socket dropped is kept for a while so a phone that was
// frozen in the background can reconnect instead of losing the room.
const EMPTY_ROOM_GRACE_MS = 15 * 60 * 1000;
const PREPARE_TIMEOUT_MS = 8 * 1000;
const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_AVATAR_CHARS = 40000;
const AVATAR_DATA_URL = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_VERSION = '2.2.0';

const HOST_ONLY_ACTIONS = new Set([
  'play_track',
  'play_from_queue',
  'remove_from_queue',
  'reorder_queue',
  'play',
  'pause',
  'seek',
  'next_track',
  'set_loop_mode',
  'set_autoplay',
]);

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function corsHeaders() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'Content-Type',
    'access-control-max-age': '86400',
  };
}

function cleanText(value, limit) {
  return String(value || '')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .trim()
    .slice(0, limit);
}

function cleanCode(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

function cleanUsername(value) {
  return cleanText(value, 24)
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 24);
}

function cleanAvatar(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || raw.length > MAX_AVATAR_CHARS || !AVATAR_DATA_URL.test(raw)) return '';
  return raw;
}

function isValidClientId(value) {
  return /^[a-zA-Z0-9_-]{12,64}$/.test(String(value || ''));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, Number(value) || 0));
}

function sanitizeTrack(input) {
  if (!input || typeof input !== 'object') return null;
  const id = String(input.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(id)) return null;
  const title = cleanText(input.title, 240) || 'Untitled track';
  const author = cleanText(input.author, 160) || 'YouTube';
  const durationSec = clamp(input.durationSec ?? input.duration, 0, 24 * 60 * 60);
  const candidate = String(input.thumbnail || input.thumbnailUrl || '').trim();
  const thumbnail =
    /^https:\/\//i.test(candidate) && candidate.length <= 500 ? candidate : '';
  return { id, title, author, durationSec, thumbnail, thumbnailUrl: thumbnail };
}

function generateRoomCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = '';
  for (const byte of bytes) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return code;
}

async function digestHex(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hashPin(pin) {
  return digestHex(`syncbeat-pin:${pin}`);
}

async function publicIdFor(clientId) {
  return `c_${(await digestHex(clientId)).slice(0, 12)}`;
}

function readAttachment(ws) {
  try {
    return ws.deserializeAttachment() || {};
  } catch {
    return {};
  }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function landingPage(roomCode, origin) {
  const title = roomCode ? `Join syncBeat room ${roomCode}` : 'syncBeat room server';
  const body = roomCode
    ? `
      <p class="eyebrow">syncBeat room</p>
      <h1>${escapeHtml(roomCode)}</h1>
      <p>Open the <strong>syncBeat desktop app</strong>, choose <strong>Room → Join</strong>, and paste the room code above or the invite link below.</p>
      <code>${escapeHtml(`${origin}/?room=${encodeURIComponent(roomCode)}`)}</code>
      <p class="hint">Rooms are synced through syncBeat Cloud. Everyone in the room hears the same second.</p>`
    : `
      <p class="eyebrow">syncBeat</p>
      <h1>Room server is online</h1>
      <p>Open syncBeat, start a room, and share the code or invite link with your friends.</p>
      <p class="hint">This endpoint is the syncBeat Cloud room relay. Audio never passes through it.</p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; background: #0a0b0e; color: #f2efe9; font: 15px/1.6 system-ui, -apple-system, sans-serif; }
  main { width: min(560px, 100%); border: 1px solid rgba(255,255,255,.1); border-radius: 22px; padding: 34px; background: #12141a; box-shadow: 0 24px 70px rgba(0,0,0,.45); }
  .eyebrow { margin: 0 0 4px; color: #e58a72; font-size: 11px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; }
  h1 { margin: 0 0 16px; font-size: clamp(28px, 5vw, 44px); letter-spacing: -.03em; }
  p { margin: 0 0 14px; color: #b8b4ad; }
  strong { color: #f2efe9; }
  code { display: block; overflow-wrap: anywhere; padding: 14px 16px; border-radius: 12px; background: #090a0d; color: #f0b7a8; font: 13px/1.5 ui-monospace, monospace; }
  .hint { margin-top: 16px; font-size: 12px; color: #7f7b74; }
</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

function makeRoom(code, creatorClientId, pinHash) {
  return {
    version: ROOM_VERSION,
    code,
    createdAt: Date.now(),
    creatorClientId,
    hostClientId: creatorClientId,
    pinHash: pinHash || null,
    hostOnlyControls: false,
    loopMode: 'off',
    autoplay: false,
    currentTrack: null,
    queue: [],
    history: [],
    isPlaying: false,
    position: 0,
    updatedAt: Date.now(),
    preparingTrackId: null,
    readyClients: [],
    prepareDeadline: null,
    members: [],
    emptyAt: null,
  };
}

/* ------------------------------------------------------------------ */
/* Room Durable Object                                                 */
/* ------------------------------------------------------------------ */

export class Room {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.room = null;
    this.chain = Promise.resolve();

    this.ctx.blockConcurrencyWhile(async () => {
      this.room = (await this.ctx.storage.get('room')) || null;
      if (this.room) await this.reconcileSockets();
    });
  }

  /* ---------------- socket bookkeeping ---------------- */

  async reconcileSockets() {
    if (!this.room) return;
    const live = new Map();
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = readAttachment(ws);
      if (attachment.clientId) live.set(attachment.clientId, attachment);
    }
    const now = Date.now();
    let changed = false;
    for (const member of this.room.members) {
      if (member.connected && !live.has(member.clientId)) {
        member.connected = false;
        member.disconnectedAt = now;
        changed = true;
      }
    }
    for (const [clientId, attachment] of live) {
      let member = this.findMember(clientId);
      if (!member) {
        member = {
          clientId,
          publicId: attachment.publicId || (await publicIdFor(clientId)),
          name: attachment.name || 'Listener',
          username: cleanUsername(attachment.username),
          avatar: cleanAvatar(attachment.avatar),
          connected: true,
          disconnectedAt: null,
        };
        this.room.members.push(member);
        changed = true;
      } else {
        const nextName = attachment.name || member.name;
        const nextUsername = cleanUsername(attachment.username);
        const nextAvatar = cleanAvatar(attachment.avatar);
        if (
          !member.connected ||
          member.name !== nextName ||
          (member.username || '') !== nextUsername ||
          (member.avatar || '') !== nextAvatar
        ) {
          member.connected = true;
          member.disconnectedAt = null;
          member.name = nextName;
          member.username = nextUsername;
          member.avatar = nextAvatar;
          changed = true;
        }
      }
    }
    if (changed) {
      if (this.connectedCount() > 0) {
        this.room.emptyAt = null;
      } else if (this.room.members.length > 0) {
        this.room.emptyAt = this.room.emptyAt || now;
      }
      await this.persist();
      if (this.connectedCount() === 0) await this.scheduleAlarm();
    }
  }

  findMember(clientId) {
    return this.room?.members.find((member) => member.clientId === clientId) || null;
  }

  connectedCount() {
    return this.room?.members.filter((member) => member.connected).length || 0;
  }

  connectedMembers() {
    return this.room?.members.filter((member) => member.connected) || [];
  }

  hasOtherSocket(clientId, ws) {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === ws) continue;
      if (readAttachment(socket).clientId === clientId) return true;
    }
    return false;
  }

  send(ws, payload) {
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  broadcast(notice = null) {
    if (!this.room) return;
    const payload = {
      type: 'room_state',
      state: this.serialize(),
      ...(notice ? { notice } : {}),
    };
    for (const ws of this.ctx.getWebSockets()) {
      if (!readAttachment(ws).clientId) continue;
      this.send(ws, payload);
    }
  }

  serialize() {
    const room = this.room;
    const host = room.members.find((member) => member.clientId === room.hostClientId);
    return {
      code: room.code,
      hostClientId: host?.publicId || '',
      currentTrack: room.currentTrack,
      queue: room.queue,
      isPlaying: room.isPlaying,
      position: room.position,
      updatedAt: room.updatedAt,
      serverTime: Date.now(),
      members: room.members.map((member) => ({
        clientId: member.publicId,
        name: member.name,
        username: member.username || '',
        avatar: member.avatar || '',
        connected: Boolean(member.connected),
        isHost: member.clientId === room.hostClientId,
      })),
      hostOnlyControls: room.hostOnlyControls,
      hasPin: Boolean(room.pinHash),
      loopMode: room.loopMode,
      autoplay: room.autoplay,
      audioReady: false,
      audioSkip: true,
    };
  }

  livePosition() {
    if (!this.room?.currentTrack) return 0;
    if (!this.room.isPlaying) return Number(this.room.position) || 0;
    const elapsed = Math.max(0, Date.now() - Number(this.room.updatedAt || Date.now())) / 1000;
    const position = (Number(this.room.position) || 0) + elapsed;
    const duration = Number(this.room.currentTrack.durationSec) || 0;
    return duration > 0 ? Math.min(position, duration) : position;
  }

  async persist() {
    if (!this.room) return;
    await this.ctx.storage.put('room', this.room);
  }

  async destroyRoom(reason = 'Room closed') {
    this.room = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.close(4100, reason);
      } catch {
        /* ignore */
      }
    }
  }

  promoteHost() {
    if (!this.room) return;
    const next =
      this.room.members.find((member) => member.connected) || this.room.members[0];
    this.room.hostClientId = next ? next.clientId : '';
  }

  /* ---------------- alarms ---------------- */

  async scheduleAlarm() {
    if (!this.room) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const now = Date.now();
    const times = [];
    if (this.room.preparingTrackId && this.room.prepareDeadline) {
      times.push(this.room.prepareDeadline);
    }
    if (this.room.isPlaying && this.room.currentTrack) {
      const duration = Number(this.room.currentTrack.durationSec) || 0;
      if (duration > 0) {
        const endAt = Number(this.room.updatedAt || now) + (duration - (Number(this.room.position) || 0)) * 1000;
        times.push(endAt + 1200);
      }
    }
    for (const member of this.room.members) {
      if (!member.connected && member.disconnectedAt) {
        times.push(member.disconnectedAt + MEMBER_GRACE_MS);
      }
    }
    if (this.connectedCount() === 0) {
      if (this.room.members.length === 0) {
        const createdAt = Number(this.room.createdAt) || now;
        times.push(createdAt + UNJOINED_ROOM_TTL_MS);
      } else {
        const emptyAt = Number(this.room.emptyAt) || now;
        times.push(emptyAt + EMPTY_ROOM_GRACE_MS);
      }
    }
    const valid = times.filter((time) => Number.isFinite(time));
    if (!valid.length) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    await this.ctx.storage.setAlarm(Math.min(...valid));
  }

  async alarm() {
    await this.enqueue(async () => {
      if (!this.room) return;
      const now = Date.now();
      let changed = false;
      let notice = null;

      if (
        this.room.preparingTrackId &&
        this.room.prepareDeadline &&
        now >= this.room.prepareDeadline
      ) {
        this.commitTrackStart();
        changed = true;
      }

      if (this.room.isPlaying && this.room.currentTrack) {
        const duration = Number(this.room.currentTrack.durationSec) || 0;
        if (duration > 0 && this.livePosition() >= duration - 0.15) {
          notice = this.advanceTrack('Auto-advance');
          changed = true;
        }
      }

      const stale = this.room.members.filter(
        (member) =>
          !member.connected &&
          member.disconnectedAt &&
          now - member.disconnectedAt >= MEMBER_GRACE_MS
      );
      if (stale.length) {
        const staleIds = new Set(stale.map((member) => member.clientId));
        this.room.members = this.room.members.filter(
          (member) => !staleIds.has(member.clientId)
        );
        if (!this.findMember(this.room.hostClientId)) this.promoteHost();
        changed = true;
      }

      if (this.connectedCount() === 0) {
        const emptyAt = Number(this.room.emptyAt) || now;
        this.room.emptyAt = emptyAt;
        if (now - emptyAt >= EMPTY_ROOM_GRACE_MS) {
          await this.destroyRoom('Room empty');
          return;
        }
        await this.persist();
        if (changed) this.broadcast(notice);
        await this.scheduleAlarm();
        return;
      }
      // Somebody is here again; the empty-room clock no longer applies.
      this.room.emptyAt = null;

      await this.persist();
      if (changed) this.broadcast(notice);
      await this.scheduleAlarm();
    });
  }

  enqueue(task) {
    this.chain = this.chain
      .then(task, task)
      .catch((error) => console.error('syncBeat room task failed', error));
    return this.chain;
  }

  /* ---------------- HTTP entrypoints ---------------- */

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/init') {
      if (this.room) {
        return json({ ok: false, code: 'CODE_TAKEN', error: 'Room code already in use.' }, 409);
      }
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ ok: false, error: 'Invalid JSON body.' }, 400);
      }
      const code = cleanCode(body?.code);
      const clientId = String(body?.clientId || '');
      if (!/^[A-Z0-9]{4,8}$/.test(code) || !isValidClientId(clientId)) {
        return json({ ok: false, error: 'Invalid room code or client id.' }, 400);
      }
      const pin = cleanText(body?.pin, 12);
      this.room = makeRoom(code, clientId, pin ? await hashPin(pin) : null);
      await this.persist();
      await this.scheduleAlarm();
      return json({ ok: true, code });
    }

    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') {
      return json({ ok: false, error: 'Expected a WebSocket upgrade.' }, 426);
    }
    if (!this.room) {
      return json({ ok: false, code: 'ROOM_NOT_FOUND', error: 'Room not found.' }, 404);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.serializeAttachment({
      clientId: null,
      name: null,
      username: null,
      avatar: null,
      publicId: null,
      msgWindowStart: Date.now(),
      msgCount: 0,
    });
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  /* ---------------- WebSocket handlers ---------------- */

  webSocketMessage(ws, message) {
    return this.enqueue(async () => {
      if (!this.room) {
        this.send(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Room not found.' });
        try {
          ws.close(4004, 'Room not found');
        } catch {
          /* ignore */
        }
        return;
      }
      const raw =
        typeof message === 'string'
          ? message
          : new TextDecoder().decode(message instanceof ArrayBuffer ? message : new Uint8Array());
      if (raw.length > MAX_MESSAGE_BYTES) return;

      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

      const attachment = readAttachment(ws);
      const now = Date.now();
      if (!attachment.msgWindowStart || now - attachment.msgWindowStart > 5000) {
        attachment.msgWindowStart = now;
        attachment.msgCount = 1;
      } else {
        attachment.msgCount = (Number(attachment.msgCount) || 0) + 1;
        if (attachment.msgCount > 80) {
          this.send(ws, { type: 'error', message: 'Rate limit exceeded.' });
          ws.serializeAttachment(attachment);
          return;
        }
      }
      ws.serializeAttachment(attachment);

      await this.handleMessage(ws, msg, attachment);
    });
  }

  webSocketClose(ws) {
    return this.enqueue(async () => {
      if (!this.room) return;
      const attachment = readAttachment(ws);
      const clientId = attachment.clientId;
      if (!clientId) return;
      if (this.hasOtherSocket(clientId, ws)) return;
      const member = this.findMember(clientId);
      if (!member || !member.connected) return;
      member.connected = false;
      member.disconnectedAt = Date.now();
      if (this.connectedCount() === 0) {
        this.room.emptyAt = this.room.emptyAt || Date.now();
        await this.persist();
        await this.scheduleAlarm();
        return;
      }
      this.room.emptyAt = null;
      await this.persist();
      this.broadcast();
      await this.scheduleAlarm();
    });
  }

  webSocketError() {
    /* close handler owns cleanup */
  }

  /* ---------------- messages ---------------- */

  async handleMessage(ws, msg, attachment) {
    if (msg.type === 'ping') {
      this.send(ws, { type: 'pong', clientTime: msg.clientTime, serverTime: Date.now() });
      return;
    }

    if (msg.type === 'join_room') {
      await this.handleJoin(ws, msg, attachment);
      return;
    }

    if (msg.type === 'leave_room') {
      await this.handleLeave(ws);
      return;
    }

    if (msg.type === 'create_room') {
      this.send(ws, {
        type: 'error',
        message: 'This app version cannot create a room here. Update syncBeat and try again.',
      });
      return;
    }

    if (!this.room) {
      this.send(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Room not found.' });
      return;
    }

    const clientId = attachment.clientId;
    const member = clientId ? this.findMember(clientId) : null;
    if (!member) {
      this.send(ws, { type: 'error', message: 'Not connected to a room.' });
      return;
    }

    const actorName = member.name || 'Someone';
    const isHost = clientId === this.room.hostClientId;
    if (this.room.hostOnlyControls && !isHost && HOST_ONLY_ACTIONS.has(msg.type)) {
      this.send(ws, { type: 'error', message: 'Host-only playback lock is enabled.' });
      return;
    }

    switch (msg.type) {
      case 'update_profile': {
        member.name = cleanText(msg.name, 24) || member.name || 'Listener';
        member.username = cleanUsername(msg.username);
        member.avatar = cleanAvatar(msg.avatar);
        ws.serializeAttachment({
          ...attachment,
          name: member.name,
          username: member.username,
          avatar: member.avatar,
        });
        await this.afterChange();
        return;
      }
      case 'set_host_only': {
        if (!isHost) return;
        this.room.hostOnlyControls = Boolean(msg.enabled);
        await this.afterChange(
          this.room.hostOnlyControls
            ? 'Host locked playback controls'
            : 'Everyone can control playback'
        );
        return;
      }
      case 'set_loop_mode': {
        if (!['off', 'track', 'queue'].includes(msg.mode)) return;
        this.room.loopMode = msg.mode;
        await this.afterChange(`Loop: ${msg.mode}`);
        return;
      }
      case 'set_autoplay': {
        this.room.autoplay = Boolean(msg.enabled);
        await this.afterChange(this.room.autoplay ? 'Autoplay enabled' : 'Autoplay disabled');
        return;
      }
      case 'reorder_queue': {
        const oldIndex = Number(msg.oldIndex);
        let newIndex = Number(msg.newIndex);
        if (
          Number.isInteger(oldIndex) &&
          Number.isInteger(newIndex) &&
          oldIndex >= 0 &&
          oldIndex < this.room.queue.length
        ) {
          if (newIndex > oldIndex) newIndex -= 1;
          newIndex = Math.max(0, Math.min(newIndex, this.room.queue.length - 1));
          const [moved] = this.room.queue.splice(oldIndex, 1);
          this.room.queue.splice(newIndex, 0, moved);
          await this.afterChange();
        }
        return;
      }
      case 'sync_request': {
        this.send(ws, { type: 'room_state', state: this.serialize() });
        return;
      }
      case 'play_track': {
        const track = sanitizeTrack(msg.track);
        if (!track) return;
        const notice = this.startTrack(track, `${actorName} played "${track.title}"`);
        await this.afterChange(notice);
        return;
      }
      case 'add_to_queue': {
        const track = sanitizeTrack(msg.track);
        if (!track) return;
        if (!this.room.currentTrack) {
          const notice = this.startTrack(track, `${actorName} started "${track.title}"`);
          await this.afterChange(notice);
        } else if (this.room.queue.length >= MAX_QUEUE_LENGTH) {
          this.send(ws, { type: 'error', message: `Queue limit (${MAX_QUEUE_LENGTH}) reached.` });
        } else {
          this.room.queue.push(track);
          await this.afterChange(`${actorName} queued "${track.title}"`);
        }
        return;
      }
      case 'track_ready': {
        if (
          this.room.preparingTrackId &&
          msg.trackId === this.room.preparingTrackId &&
          Array.isArray(this.room.readyClients) &&
          !this.room.readyClients.includes(clientId)
        ) {
          this.room.readyClients.push(clientId);
          if (this.checkSyncBarrier()) await this.afterChange();
        }
        return;
      }
      case 'play_from_queue': {
        const index = Number(msg.index);
        if (Number.isInteger(index) && index >= 0 && index < this.room.queue.length) {
          const track = this.room.queue[index];
          this.room.queue.splice(0, index + 1);
          const notice = this.startTrack(track, `${actorName} jumped to "${track.title}"`);
          await this.afterChange(notice);
        }
        return;
      }
      case 'remove_from_queue': {
        const index = Number(msg.index);
        if (Number.isInteger(index) && index >= 0 && index < this.room.queue.length) {
          const [removed] = this.room.queue.splice(index, 1);
          await this.afterChange(`${actorName} removed "${removed.title}"`);
        }
        return;
      }
      case 'play': {
        if (!this.room.currentTrack) return;
        this.clearPrepare();
        this.room.position =
          Number.isFinite(Number(msg.position)) && msg.position !== null
            ? Math.max(0, Number(msg.position))
            : this.livePosition();
        this.room.isPlaying = true;
        this.room.updatedAt = Date.now() + 100;
        await this.afterChange();
        return;
      }
      case 'pause': {
        if (!this.room.currentTrack) return;
        this.room.position =
          Number.isFinite(Number(msg.position)) && msg.position !== null
            ? Math.max(0, Number(msg.position))
            : this.livePosition();
        this.room.isPlaying = false;
        this.room.updatedAt = Date.now();
        await this.afterChange();
        return;
      }
      case 'seek': {
        if (!this.room.currentTrack) return;
        const target = Math.max(0, Number(msg.position) || 0);
        const duration = Number(this.room.currentTrack.durationSec) || 0;
        this.room.position = duration > 0 ? Math.min(target, duration) : target;
        this.room.updatedAt = Date.now();
        await this.afterChange();
        return;
      }
      case 'next_track': {
        const notice = this.advanceTrack(actorName);
        await this.afterChange(notice);
        return;
      }
      case 'track_ended': {
        if (
          this.room.currentTrack &&
          msg.trackId === this.room.currentTrack.id &&
          this.room.isPlaying &&
          Date.now() - this.room.updatedAt > 2000
        ) {
          const notice = this.advanceTrack('Auto-advance');
          await this.afterChange(notice);
        }
        return;
      }
      default:
        return;
    }
  }

  async handleJoin(ws, msg, attachment) {
    if (!this.room) {
      this.send(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Room not found.' });
      return;
    }
    const clientId = String(msg.clientId || '');
    if (!isValidClientId(clientId)) {
      this.send(ws, { type: 'error', message: 'Invalid client session ID.' });
      return;
    }
    const code = cleanCode(msg.code || this.room.code);
    if (code !== this.room.code) {
      this.send(ws, {
        type: 'error',
        message: `Room "${code || 'unknown'}" not found.`,
      });
      return;
    }

    const name = cleanText(msg.name, 24) || 'Listener';
    const hasUsername = Object.prototype.hasOwnProperty.call(msg, 'username');
    const hasAvatar = Object.prototype.hasOwnProperty.call(msg, 'avatar');
    const username = hasUsername ? cleanUsername(msg.username) : null;
    const avatar = hasAvatar ? cleanAvatar(msg.avatar) : null;
    const existing = this.findMember(clientId);
    let member = existing;
    let notice = null;

    if (!member) {
      if (this.room.pinHash) {
        const pin = cleanText(msg.pin, 12);
        if (!pin) {
          this.send(ws, {
            type: 'error',
            code: 'PIN_REQUIRED',
            message: 'This room requires a PIN.',
          });
          return;
        }
        if ((await hashPin(pin)) !== this.room.pinHash) {
          this.send(ws, { type: 'error', code: 'INVALID_PIN', message: 'Incorrect room PIN.' });
          return;
        }
      }
      if (this.room.members.length >= MAX_MEMBERS_PER_ROOM) {
        this.send(ws, { type: 'error', message: 'Room is full.' });
        return;
      }
      member = {
        clientId,
        publicId: await publicIdFor(clientId),
        name,
        username: username || '',
        avatar: avatar || '',
        connected: true,
        disconnectedAt: null,
      };
      this.room.members.push(member);
      notice = `${name} joined the room`;
    } else {
      member.name = name;
      if (hasUsername) member.username = username || '';
      if (hasAvatar) member.avatar = avatar || '';
      member.connected = true;
      member.disconnectedAt = null;
      if (!member.publicId) member.publicId = await publicIdFor(clientId);
    }

    for (const other of this.ctx.getWebSockets()) {
      if (other === ws) continue;
      if (readAttachment(other).clientId === clientId) {
        try {
          other.close(4000, 'Replaced by new connection');
        } catch {
          /* ignore */
        }
      }
    }

    ws.serializeAttachment({
      ...attachment,
      clientId,
      name,
      username: member.username || '',
      avatar: member.avatar || '',
      publicId: member.publicId,
    });

    if (!this.room.hostClientId || !this.findMember(this.room.hostClientId)) {
      this.room.hostClientId = clientId;
    }

    this.room.emptyAt = null;
    await this.persist();
    this.send(ws, {
      type: 'joined',
      selfId: member.publicId,
      state: this.serialize(),
    });
    this.broadcast(notice);
    if (this.checkSyncBarrier()) {
      await this.afterChange();
    } else {
      await this.scheduleAlarm();
    }
  }

  async handleLeave(ws) {
    const attachment = readAttachment(ws);
    if (!this.room || !attachment.clientId) return;
    const member = this.findMember(attachment.clientId);
    ws.serializeAttachment({
      ...attachment,
      clientId: null,
      name: null,
      username: null,
      avatar: null,
      publicId: null,
    });
    if (!member) return;
    const name = member.name || 'Someone';
    this.removeMember(member.clientId);
    await this.afterChange(`${name} left the room`);
  }

  removeMember(clientId) {
    if (!this.room) return;
    const index = this.room.members.findIndex((member) => member.clientId === clientId);
    if (index < 0) return;
    const [member] = this.room.members.splice(index, 1);
    if (this.room.hostClientId === clientId) this.promoteHost();
    return member;
  }

  async afterChange(notice = null) {
    if (!this.room) return;
    if (this.connectedCount() === 0) {
      this.room.emptyAt = this.room.emptyAt || Date.now();
      await this.persist();
      this.broadcast(notice);
      await this.scheduleAlarm();
      return;
    }
    this.room.emptyAt = null;
    await this.persist();
    this.broadcast(notice);
    await this.scheduleAlarm();
  }

  /* ---------------- playback state machine ---------------- */

  clearPrepare() {
    if (!this.room) return;
    this.room.preparingTrackId = null;
    this.room.readyClients = [];
    this.room.prepareDeadline = null;
  }

  startTrack(track, notice) {
    this.clearPrepare();
    const previous = this.room.currentTrack;
    if (previous && previous.id !== track.id) {
      this.room.history = [
        previous,
        ...this.room.history.filter((item) => item.id !== previous.id),
      ].slice(0, MAX_HISTORY_LENGTH);
    }
    this.room.currentTrack = track;
    this.room.position = 0;
    this.room.updatedAt = Date.now();

    if (this.connectedCount() <= 1) {
      this.room.isPlaying = true;
      this.room.updatedAt = Date.now() + 150;
      return notice;
    }

    this.room.isPlaying = false;
    this.room.preparingTrackId = track.id;
    this.room.readyClients = [];
    this.room.prepareDeadline = Date.now() + PREPARE_TIMEOUT_MS;
    return notice;
  }

  commitTrackStart() {
    if (!this.room?.currentTrack) return;
    this.clearPrepare();
    this.room.position = 0;
    this.room.isPlaying = true;
    this.room.updatedAt = Date.now() + 150;
  }

  checkSyncBarrier() {
    if (!this.room?.preparingTrackId) return false;
    const connected = this.connectedMembers();
    if (!connected.length) {
      this.clearPrepare();
      return false;
    }
    const ready = new Set(this.room.readyClients || []);
    if (connected.every((member) => ready.has(member.clientId))) {
      this.commitTrackStart();
      return true;
    }
    return false;
  }

  advanceTrack(actorName = 'System') {
    this.clearPrepare();
    const finished = this.room.currentTrack;

    if (this.room.loopMode === 'track' && finished) {
      this.room.position = 0;
      this.room.isPlaying = true;
      this.room.updatedAt = Date.now() + 150;
      return 'Looping current track';
    }

    if (this.room.loopMode === 'queue' && finished) {
      this.room.queue.push(finished);
    }

    if (this.room.queue.length > 0) {
      const next = this.room.queue.shift();
      return this.startTrack(next, `${actorName} started next track`);
    }

    if (this.room.autoplay && this.room.history.length > 0) {
      const next =
        this.room.history.find((track) => track.id !== finished?.id) || this.room.history[0];
      if (next) return this.startTrack(next, `Autoplay: ${next.title}`);
    }

    this.room.isPlaying = false;
    this.room.position = Number(finished?.durationSec) || 0;
    this.room.updatedAt = Date.now();
    return 'Queue finished';
  }
}

/* ------------------------------------------------------------------ */
/* Worker entrypoint                                                   */
/* ------------------------------------------------------------------ */

async function createRoom(request, env, url) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Invalid JSON body.' }, 400, corsHeaders());
  }
  const clientId = String(body?.clientId || '');
  if (!isValidClientId(clientId)) {
    return json({ ok: false, error: 'Invalid client session ID.' }, 400, corsHeaders());
  }
  const name = cleanText(body?.name, 24) || 'Listener';
  const pin = cleanText(body?.pin, 12);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = generateRoomCode();
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    let response;
    try {
      response = await stub.fetch('https://room/init', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, clientId, name, pin }),
      });
    } catch (error) {
      return json(
        { ok: false, error: 'Room engine unavailable. Try again.' },
        503,
        corsHeaders()
      );
    }
    if (response.ok) {
      return json(
        {
          ok: true,
          code,
          server: url.origin,
          ws: `${url.origin.replace(/^http/, 'ws')}/ws?room=${code}`,
        },
        201,
        corsHeaders()
      );
    }
    if (response.status !== 409) {
      const detail = await response.text().catch(() => '');
      return json(
        { ok: false, error: `Could not create room (${response.status}). ${detail}`.trim() },
        502,
        corsHeaders()
      );
    }
  }

  return json({ ok: false, error: 'Could not allocate a room code. Try again.' }, 503, corsHeaders());
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (url.pathname === '/api/health') {
      return json(
        {
          ok: true,
          app: 'syncBeat room server',
          version: ROOM_VERSION,
          transport: 'cloudflare-durable-objects',
        },
        200,
        corsHeaders()
      );
    }

    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      return createRoom(request, env, url);
    }

    if (url.pathname === '/ws') {
      const code = cleanCode(url.searchParams.get('room'));
      if (!/^[A-Z0-9]{4,8}$/.test(code)) {
        return json({ ok: false, error: 'Missing or invalid room code.' }, 400);
      }
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      return stub.fetch(request);
    }

    if (url.pathname === '/favicon.ico') {
      return new Response(null, { status: 204 });
    }

    if (url.pathname === '/' || url.pathname === '/index.html') {
      const code = cleanCode(url.searchParams.get('room'));
      return new Response(landingPage(code, url.origin), {
        status: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        },
      });
    }

    return json({ ok: false, error: 'Not found.' }, 404, corsHeaders());
  },
};
