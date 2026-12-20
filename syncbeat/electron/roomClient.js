'use strict';

/**
 * Room sync client.
 *
 * Talks to the hosted syncBeat room backend (Cloudflare Worker + Durable
 * Objects). Rooms are resolved globally by their 6-character code, so two
 * people on completely different networks can join the same room.
 *
 * Creation uses POST /api/rooms to reserve a globally-unique code, then opens
 * the room WebSocket. Older self-hosted room servers that only understand the
 * original create_room handshake still work through an automatic fallback.
 */

const crypto = require('crypto');
const WebSocket = require('ws');
const { DEFAULT_ROOM_SERVER } = require('./config');

function hashClientId(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 12);
}

function normalizeServer(input) {
  const raw = String(input || '').trim();
  if (!raw) return { http: '', ws: '' };
  try {
    const withProtocol = /^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`;
    const url = new URL(withProtocol);
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) {
      return { http: '', ws: '' };
    }
    const secure = url.protocol === 'https:' || url.protocol === 'wss:';
    const httpProtocol = secure ? 'https:' : 'http:';
    const wsProtocol = secure ? 'wss:' : 'ws:';
    const port = url.port ? `:${url.port}` : '';
    return {
      http: `${httpProtocol}//${url.hostname}${port}`,
      ws: `${wsProtocol}//${url.hostname}${port}/ws`,
    };
  } catch {
    return { http: '', ws: '' };
  }
}

function cleanCode(input) {
  let raw = String(input || '').trim();
  if (!raw) return '';
  const match = raw.match(/[?&]room=([^&\s]+)/i);
  if (match) raw = decodeURIComponent(match[1]);
  raw = raw.replace(/\s+/g, '');
  const direct = raw.match(/^[A-Za-z0-9]{4,8}$/);
  if (direct) return raw[0] === raw[0].toLowerCase() ? raw.toUpperCase() : raw.toUpperCase();
  return raw.slice(0, 8).toUpperCase();
}

const MAX_AVATAR_CHARS = 40000;
const AVATAR_DATA_URL = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

function cleanProfileUsername(value) {
  return String(value || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 24);
}

function cleanProfileAvatar(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || raw.length > MAX_AVATAR_CHARS || !AVATAR_DATA_URL.test(raw)) return '';
  return raw;
}

function profileFrom(input) {
  const data = typeof input === 'string' ? { name: input } : input && typeof input === 'object' ? input : {};
  return {
    name: String(data.name || 'Listener').trim().slice(0, 24) || 'Listener',
    username: cleanProfileUsername(data.username),
    avatar: cleanProfileAvatar(data.avatar),
    pin: data.pin ? String(data.pin).slice(0, 12) : '',
  };
}

class RoomClient {
  constructor(options = {}) {
    this.clientId = options.clientId || `s_${crypto.randomBytes(16).toString('hex')}`;
    this.onState = options.onState || (() => {});
    this.onStatus = options.onStatus || (() => {});
    this.onNotice = options.onNotice || (() => {});
    this.onPinRequired = options.onPinRequired || (() => {});
    this.onError = options.onError || (() => {});

    this.ws = null;
    this.code = null;
    this.name = 'Listener';
    this.username = '';
    this.avatar = '';
    this.pin = null;
    this.mode = null;
    this.selfId = null;
    this.room = null;
    this.clockOffset = 0;
    this.latency = 0;
    this.connected = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.pingTimer = null;
    this.joinTimer = null;
    this.burstTimers = [];
    this.closedByUser = false;
    this.bestRtt = Infinity;
    this.lastTrackReadyId = null;
    this.creating = false;
    this.legacyCreate = false;
  }

  endpoint() {
    return normalizeServer(DEFAULT_ROOM_SERVER);
  }

  async create(profileInput, pin) {
    const profile = profileFrom(profileInput);
    this.reset();
    this.closedByUser = false;
    this.creating = true;
    this.mode = 'create';
    this.legacyCreate = false;
    this.name = profile.name;
    this.username = profile.username;
    this.avatar = profile.avatar;
    this.pin = String(pin || profile.pin || '').slice(0, 12) || null;
    this.code = null;

    const endpoint = this.endpoint();
    if (!endpoint.http) {
      this.fail('No room server is configured. Check your connection settings.');
      return;
    }

    let response;
    try {
      response = await fetch(`${endpoint.http}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: this.clientId,
          name: this.name,
          username: this.username,
          avatar: this.avatar,
          pin: this.pin || '',
        }),
        signal: AbortSignal.timeout(15000),
      });
    } catch (error) {
      this.fail('Could not reach the syncBeat room cloud. Check your internet connection and try again.');
      return;
    }

    if (response.ok) {
      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }
      const code = cleanCode(data?.code);
      if (!code) {
        this.fail('The room server did not return a room code. Try again.');
        return;
      }
      this.code = code;
      this.mode = 'join';
      this.creating = false;
      this.open();
      return;
    }

    // A server without POST /api/rooms is the older self-hosted relay. Use
    // its original WebSocket create_room handshake instead.
    if ([404, 405, 501].includes(response.status)) {
      this.legacyCreate = true;
      this.open();
      return;
    }

    let detail = '';
    try {
      const data = await response.json();
      detail = data?.error || data?.message || '';
    } catch {
      /* ignore */
    }
    this.fail(detail || `Could not create a room (HTTP ${response.status}).`);
  }

  join(codeInput, profileInput, pin) {
    const profile = profileFrom(profileInput);
    this.reset();
    this.closedByUser = false;
    this.mode = 'join';
    this.legacyCreate = false;
    this.name = profile.name;
    this.username = profile.username;
    this.avatar = profile.avatar;
    this.pin = String(pin || profile.pin || '').slice(0, 12) || null;
    this.code = cleanCode(codeInput);
    this.creating = false;
    this.open();
  }

  updateProfile(profileInput) {
    const profile = profileFrom(profileInput);
    this.name = profile.name;
    this.username = profile.username;
    this.avatar = profile.avatar;
    return this.send({
      type: 'update_profile',
      name: this.name,
      username: this.username,
      avatar: this.avatar,
    });
  }

  submitPin(pin) {
    this.pin = String(pin || '').slice(0, 12);
    clearTimeout(this.joinTimer);
    this.joinTimer = null;
    if (!this.connected) {
      this.open();
      return;
    }
    this.sendJoin();
    this.armJoinTimeout();
  }

  reset() {
    this.closedByUser = false;
    this.creating = false;
    this.legacyCreate = false;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.close();
      } catch {
        /* ignore */
      }
    }
    this.ws = null;
    this.connected = false;
    this.room = null;
    this.selfId = null;
    this.clockOffset = 0;
    this.latency = 0;
    this.bestRtt = Infinity;
    this.lastTrackReadyId = null;
  }

  clearTimers() {
    clearTimeout(this.reconnectTimer);
    clearInterval(this.pingTimer);
    clearTimeout(this.joinTimer);
    this.reconnectTimer = null;
    this.pingTimer = null;
    this.joinTimer = null;
    for (const timer of this.burstTimers) clearTimeout(timer);
    this.burstTimers = [];
  }

  armJoinTimeout() {
    clearTimeout(this.joinTimer);
    this.joinTimer = setTimeout(() => {
      if (this.room || this.closedByUser) return;
      this.fail(
        this.mode === 'join'
          ? `Could not join room ${this.code || ''}. Check the code and try again.`
          : 'Could not open the room. Check your connection and try again.'
      );
    }, 15000);
  }

  open() {
    if (this.closedByUser) return;
    const endpoint = this.endpoint();
    if (!endpoint.ws) {
      this.fail('No room server is configured. Check your connection settings.');
      return;
    }
    this.onStatus({ status: 'connecting', code: this.code, server: endpoint.http });

    const wsUrl = this.code
      ? `${endpoint.ws}?room=${encodeURIComponent(this.code)}`
      : endpoint.ws;

    let socket;
    try {
      socket = new WebSocket(wsUrl, {
        handshakeTimeout: 12000,
        headers: { 'User-Agent': 'syncBeat/2.1 (desktop)' },
      });
    } catch (error) {
      this.scheduleReconnect();
      return;
    }
    this.ws = socket;
    this.armJoinTimeout();

    socket.on('open', () => {
      if (this.ws !== socket) return;
      this.connected = true;
      this.reconnectAttempts = 0;
      this.onStatus({ status: 'online', code: this.code, server: endpoint.http });
      this.ping();
      if (this.mode === 'create' || (this.creating && !this.code)) {
        this.legacyCreate = true;
        this.send({
          type: 'create_room',
          clientId: this.clientId,
          name: this.name,
          username: this.username,
          avatar: this.avatar,
          ...(this.pin ? { pin: this.pin } : {}),
        });
      } else {
        this.sendJoin();
      }
      this.pingTimer = setInterval(() => this.ping(), 8000);
      this.burstTimers = [250, 900, 2100, 4000].map((ms) =>
        setTimeout(() => this.ping(), ms)
      );
    });

    socket.on('message', (raw, isBinary) => {
      if (isBinary) return;
      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }
      this.handle(message);
    });

    socket.on('unexpected-response', async (_request, response) => {
      if (this.ws !== socket) return;
      let body = '';
      try {
        for await (const chunk of response) body += chunk.toString();
      } catch {
        /* ignore */
      }
      let parsed = null;
      try {
        parsed = JSON.parse(body);
      } catch {
        parsed = null;
      }
      const message =
        parsed?.message ||
        parsed?.error ||
        (response.statusCode === 404
          ? `Room "${this.code || ''}" was not found.`
          : `Room server error (HTTP ${response.statusCode}).`);
      this.fail(message);
    });

    socket.on('close', () => {
      if (this.ws !== socket) return;
      this.connected = false;
      this.onStatus({ status: 'offline', code: this.code, server: endpoint.http });
      if (!this.closedByUser) this.scheduleReconnect();
    });

    socket.on('error', () => {
      /* close handler takes over */
    });
  }

  scheduleReconnect() {
    if (this.closedByUser) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectAttempts += 1;
    const delay = Math.min(900 * 1.7 ** Math.min(this.reconnectAttempts, 8), 10000);
    this.onStatus({ status: 'reconnecting', code: this.code, attempt: this.reconnectAttempts });
    this.reconnectTimer = setTimeout(() => this.open(), delay);
  }

  fail(message) {
    if (this.closedByUser) return;
    this.closedByUser = true;
    this.creating = false;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.close();
      } catch {
        /* ignore */
      }
    }
    this.ws = null;
    this.connected = false;
    this.room = null;
    this.onError(message);
    this.onStatus({ status: 'offline', code: this.code, server: this.endpoint().http });
    this.emitState();
  }

  sendJoin() {
    if (!this.code) return;
    this.send({
      type: 'join_room',
      clientId: this.clientId,
      name: this.name,
      username: this.username,
      avatar: this.avatar,
      code: this.code,
      ...(this.pin ? { pin: this.pin } : {}),
    });
  }

  ping() {
    this.send({ type: 'ping', clientTime: Date.now() });
  }

  send(payload) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  action(payload) {
    if (!payload || typeof payload !== 'object') return false;
    return this.send(payload);
  }

  handle(message) {
    const type = message?.type;

    if (type === 'pong') {
      const sentAt = Number(message.clientTime);
      const serverTime = Number(message.serverTime);
      if (Number.isFinite(sentAt) && Number.isFinite(serverTime)) {
        const rtt = Math.max(0, Date.now() - sentAt);
        if (rtt < this.bestRtt) this.bestRtt = rtt;
        this.latency = rtt;
        const offset = serverTime + rtt / 2 - Date.now();
        if (rtt <= this.bestRtt + 60) {
          this.clockOffset = offset;
        }
        this.emitState();
      }
      return;
    }

    if (type === 'joined' || type === 'room_state') {
      clearTimeout(this.joinTimer);
      this.joinTimer = null;
      if (typeof message.selfId === 'string') this.selfId = message.selfId;
      this.mode = 'join';
      this.creating = false;
      const state = message.state;
      if (state && typeof state === 'object') {
        this.room = state;
        this.code = state.code || this.code;
        if (Number.isFinite(Number(state.serverTime)) && Number(state.serverTime) > 0) {
          this.clockOffset = Number(state.serverTime) - Date.now();
        }
      }
      if (typeof message.notice === 'string' && message.notice) this.onNotice(message.notice);
      this.onPinRequired(null);
      this.emitState();
      return;
    }

    if (type === 'error') {
      clearTimeout(this.joinTimer);
      this.joinTimer = null;
      const code = message.code || '';
      const text = String(message.message || 'Room error');
      if (code === 'PIN_REQUIRED' || code === 'INVALID_PIN') {
        this.onPinRequired({
          required: true,
          message: code === 'INVALID_PIN' ? 'That PIN is not correct.' : null,
        });
        return;
      }
      if (code === 'ROOM_NOT_FOUND' || /not found|invalid room code/i.test(text)) {
        this.fail(text);
        return;
      }
      this.onNotice(text);
    }
  }

  emitState() {
    this.onState(this.snapshot());
  }

  snapshot() {
    return {
      code: this.code,
      room: this.room,
      selfId: this.selfId,
      connected: this.connected,
      clockOffset: this.clockOffset,
      latency: Number.isFinite(this.latency) ? Math.round(this.latency) : 0,
    };
  }

  leave() {
    this.closedByUser = true;
    this.send({ type: 'leave_room' });
    this.clearTimers();
    setTimeout(() => {
      if (this.ws) {
        try {
          this.ws.close();
        } catch {
          /* ignore */
        }
      }
      this.ws = null;
    }, 120);
    this.connected = false;
    this.room = null;
    this.code = null;
    this.selfId = null;
    this.creating = false;
    this.legacyCreate = false;
    this.onStatus({ status: 'idle' });
    this.emitState();
  }
}

module.exports = { RoomClient, normalizeServer, hashClientId, cleanCode };
