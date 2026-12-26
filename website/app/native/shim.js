import { search, suggestions, related } from './youtube.js';
import { prewarmStream } from './http.js';
import { DEFAULT_ROOM_SERVER, RoomClient } from './roomClient.js';
import { API_BASE } from '../config.js';

/**
 * Browser bridge for the syncBeat web app.
 *
 * The desktop app talks to Electron through `window.syncbeat`; this file
 * provides the same shape in a browser tab. Search and audio go through the
 * syncBeat web relay, rooms use the public room server, and every personal
 * thing (library, favorites, history, settings) lives in localStorage on this
 * device only.
 */

const APP_VERSION = '2.9.0';
const FRIENDS_SERVER = 'https://syncbeat-friends.onrender.com';

// The bundled player prefixes every /api/stream/ URL with this base.
window.SYNCBEAT_STREAM_BASE = API_BASE;
const STORE_KEY = 'syncbeat:v2';
const SESSION_KEY = 'syncbeat:activeRoom';
const SESSION_TTL_MS = 30 * 60 * 1000;

let roomUpdateHandler = null;
let roomStatusHandler = null;
let roomNoticeHandler = null;
let roomErrorHandler = null;
let roomPinHandler = null;
let resumeAttempt = false;
let resumeNavigation = false;
let lastSessionWrite = 0;

const room = new RoomClient({
  onState: (snapshot) => {
    if (snapshot?.room) saveRoomSession();
    roomUpdateHandler?.(snapshot);
    if (snapshot?.room && resumeNavigation) {
      resumeNavigation = false;
      window.__syncbeat?.navigate?.('room');
    }
  },
  onStatus: (status) => roomStatusHandler?.(status),
  onNotice: (message) => roomNoticeHandler?.(message),
  onError: (message) => {
    if (resumeAttempt) clearRoomSession();
    roomErrorHandler?.(message);
  },
  onPinRequired: (payload) => roomPinHandler?.(payload),
});

function saveRoomSession(force = false) {
  const code = String(room.code || '').toUpperCase();
  if (!/^[A-Z0-9]{4,8}$/.test(code)) return;
  const now = Date.now();
  if (!force && now - lastSessionWrite < 15000) return;
  try {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        code,
        name: room.name || 'Listener',
        username: room.username || '',
        avatar: room.avatar || '',
        pin: room.pin || '',
        savedAt: now,
      })
    );
    lastSessionWrite = now;
  } catch {
    /* storage unavailable */
  }
}

function readRoomSession() {
  try {
    const data = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (!data?.code || !/^[A-Z0-9]{4,8}$/i.test(String(data.code))) return null;
    if (Date.now() - Number(data.savedAt || 0) > SESSION_TTL_MS) return null;
    return data;
  } catch {
    return null;
  }
}

function clearRoomSession() {
  resumeAttempt = false;
  resumeNavigation = false;
  lastSessionWrite = 0;
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage unavailable */
  }
}

function readStore() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

const api = {
  platform: 'web',

  appInfo: async () => ({
    version: APP_VERSION,
    platform: 'web',
    origin: location.origin,
    defaultServer: DEFAULT_ROOM_SERVER,
    friendsServer: FRIENDS_SERVER,
  }),

  window: {
    minimize: () => {},
    maximize: () => {},
    close: () => {},
    fullscreen: () => {
      const root = document.documentElement;
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      else root.requestFullscreen?.().catch(() => {});
    },
    onState: () => {},
  },

  search: async (query) => {
    try {
      return { ok: true, ...(await search(query)) };
    } catch (error) {
      return { ok: false, error: String(error?.message || 'Search failed') };
    }
  },

  suggest: async (query) => {
    try {
      return await suggestions(query);
    } catch {
      return [];
    }
  },

  autoplay: {
    related: async (videoId, seedTitle) => {
      try {
        return { ok: true, ...(await related(String(videoId || ''), String(seedTitle || ''))) };
      } catch (error) {
        return {
          ok: false,
          error: String(error?.message || 'Could not load related tracks'),
          seedScript: 'other',
          results: [],
        };
      }
    },
  },

  updates: {
    status: async () => ({ status: 'disabled', enabled: false }),
    check: async () => ({ status: 'disabled', enabled: false }),
    onStatus: () => {},
  },

  room: {
    create: async (payload = {}) => {
      await room.create(
        { name: payload.name, username: payload.username, avatar: payload.avatar },
        payload.pin
      );
      saveRoomSession(true);
      return { ok: true, server: room.endpoint().http };
    },
    join: async (payload = {}) => {
      room.join(
        payload.code,
        { name: payload.name, username: payload.username, avatar: payload.avatar },
        payload.pin
      );
      return { ok: true, server: room.endpoint().http };
    },
    updateProfile: async (payload = {}) => {
      const ok = room.updateProfile(payload);
      saveRoomSession(true);
      return { ok };
    },
    submitPin: async (pin) => {
      room.submitPin(pin);
      return { ok: true };
    },
    resume: async () => {
      const saved = readRoomSession();
      if (!saved) return { ok: false };
      resumeAttempt = true;
      resumeNavigation = true;
      room.join(
        saved.code,
        { name: saved.name || 'Listener', username: saved.username || '', avatar: saved.avatar || '' },
        saved.pin || ''
      );
      return { ok: true, code: saved.code };
    },
    leave: async () => {
      clearRoomSession();
      room.leave();
      return { ok: true };
    },
    action: async (payload) => ({ ok: room.action(payload) }),
    onUpdate: (handler) => {
      roomUpdateHandler = handler;
    },
    onStatus: (handler) => {
      roomStatusHandler = handler;
    },
    onNotice: (handler) => {
      roomNoticeHandler = handler;
    },
    onError: (handler) => {
      roomErrorHandler = handler;
    },
    onPinRequired: (handler) => {
      roomPinHandler = handler;
    },
  },

  offline: {
    list: async () => [],
    get: async () => null,
    download: async () => {
      throw new Error('Downloads need the desktop app. In the browser, everything plays online.');
    },
    remove: async () => {},
    folder: async () => {},
  },

  // The web app uses the same on-device listening tracker as the desktop app.
  listening: {
    get: async () => readStore().listening || { days: {} },
  },

  media: {
    onKey: () => {},
    prewarm: (videoId) => prewarmStream(videoId),
    load: () => {},
    getState: () => null,
    play: () => {},
    pause: () => {},
    seek: () => {},
    stop: () => {},
    setVolume: () => {},
    setRate: () => {},
  },

  store: {
    get: async () => readStore(),
    set: async (patch) => {
      const next = { ...readStore(), ...(patch || {}) };
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(next));
      } catch {
        /* storage full or unavailable */
      }
      return next;
    },
  },

  // No QR encoder in the web build; the invite dialog shows the code and link.
  qr: async () => null,

  openExternal: (url) => {
    if (!/^https?:\/\//i.test(String(url || ''))) return;
    window.open(String(url), '_blank', 'noopener');
  },

  consumeLaunchUrl: async () => {
    const params = new URLSearchParams(location.search);
    const code = params.get('room') || '';
    if (!code) return '';
    return `${DEFAULT_ROOM_SERVER}/?room=${encodeURIComponent(code)}`;
  },
};

window.syncbeat = api;

function handleIncomingLink() {
  const params = new URLSearchParams(location.search);
  const roomCode = params.get('room') || '';
  if (roomCode) {
    history.replaceState(null, '', location.pathname);
    window.dispatchEvent(new CustomEvent('syncbeat:join', { detail: { url: roomCode } }));
    return true;
  }
  return false;
}

document.documentElement.dataset.platform = 'web';

// Wait for the app to finish booting before a link or a saved room is joined.
window.addEventListener('load', () => {
  setTimeout(() => {
    if (handleIncomingLink()) return;
    api.room.resume?.().catch(() => {});
  }, 400);
});
