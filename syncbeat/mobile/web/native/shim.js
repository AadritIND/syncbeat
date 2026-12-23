import { search, suggestions, related, resolveAudio, warmUp } from './youtube.js';
import { DEFAULT_ROOM_SERVER, RoomClient } from './roomClient.js';
import { createAndroidUpdater } from './updater.js';

const APP_VERSION = '2.8.5';
const FRIENDS_SERVER = 'https://syncbeat-friends.onrender.com';
const STREAM_RELAY = 'https://syncbeat-web.aadritchandravanci23.workers.dev';

// Get the YouTube visitor token ready while the app boots so the first song
// skips the extra sign-in round trip.
warmUp().catch(() => {});

let roomUpdateHandler = null;
let roomStatusHandler = null;
let roomNoticeHandler = null;
let roomErrorHandler = null;
let roomPinHandler = null;
let mediaKeyHandler = null;
let updateStatusHandler = null;

const SESSION_KEY = 'syncbeat:activeRoom';
const SESSION_TTL_MS = 30 * 60 * 1000;
let resumeAttempt = false;
let resumeNavigation = false;
let lastSessionWrite = 0;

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
    if (resumeAttempt) {
      clearRoomSession();
    }
    roomErrorHandler?.(message);
  },
  onPinRequired: (payload) => roomPinHandler?.(payload),
});

function callNative(method, payload) {
  const cap = window.Capacitor;
  if (typeof cap?.nativePromise !== 'function') {
    return Promise.reject(new Error('Native bridge is unavailable'));
  }
  return cap.nativePromise('SyncBeat', method, payload || {});
}

const updates = createAndroidUpdater({
  appVersion: APP_VERSION,
  callNative,
  onChange: (snapshot) => updateStatusHandler?.(snapshot),
});

function normalizeDeepLink(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  if (/^syncbeat:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      let code = url.searchParams.get('room') || '';
      if (!code) {
        const segments = url.pathname.split('/').filter(Boolean);
        code = segments.pop() || '';
      }
      if (!code && /^[a-z0-9]{4,8}$/i.test(url.hostname) && url.hostname !== 'room') {
        code = url.hostname;
      }
      if (!code) return '';
      return `${DEFAULT_ROOM_SERVER}/?room=${encodeURIComponent(code)}`;
    } catch {
      return '';
    }
  }
  return text;
}

const api = {
  platform: 'android',

  appInfo: async () => ({
    version: APP_VERSION,
    platform: 'android',
    origin: location.origin,
    defaultServer: DEFAULT_ROOM_SERVER,
    friendsServer: FRIENDS_SERVER,
  }),

  window: {
    minimize: () => callNative('minimizeApp', {}).catch(() => {}),
    maximize: () => {},
    close: () => callNative('minimizeApp', {}).catch(() => {}),
    fullscreen: () => {},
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
    status: async () => updates.status(),
    check: () => updates.check(),
    download: () => updates.download(),
    install: () => updates.install(),
    openDownload: () => updates.openDownload(),
    onStatus: (handler) => {
      updateStatusHandler = handler;
      handler(updates.status());
    },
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
    list: async () => {
      try {
        const result = await callNative('offlineList', {});
        const tracks = JSON.parse(result?.tracks || '[]');
        return Array.isArray(tracks) ? tracks : [];
      } catch {
        return [];
      }
    },
    get: async (id) => {
      try {
        return (await callNative('offlineGet', { id: String(id || '') })) || null;
      } catch {
        return null;
      }
    },
    download: async (track) => {
      const info = await resolveAudio(track.id);
      return callNative('offlineDownload', {
        id: track.id,
        url: info.url,
        mimeType: info.mimeType || '',
        track,
      });
    },
    remove: (id) => callNative('offlineRemove', { id: String(id || '') }),
    folder: async () => {},
  },

  listening: {
    get: async () => {
      try {
        return await callNative('listeningGet', {});
      } catch {
        return { days: {} };
      }
    },
  },

  media: {
    onKey: (handler) => {
      mediaKeyHandler = handler;
    },
    prewarm: (videoId) => {
      if (!/^[a-zA-Z0-9_-]{6,20}$/.test(String(videoId || ''))) return;
      // Warm the relay (resolve + first chunk), since playback streams from it.
      fetch(`${STREAM_RELAY}/api/stream/${encodeURIComponent(String(videoId))}`, {
        method: 'HEAD',
        cache: 'no-store',
      }).catch(() => {});
    },
    load: (payload) => callNative('playerLoad', payload),
    getState: () => callNative('playerGetState', {}),
    play: () => callNative('playerPlay', {}),
    pause: () => callNative('playerPause', {}),
    seek: (payload) => callNative('playerSeek', payload),
    stop: () => callNative('playerStop', {}),
    setVolume: (payload) => callNative('playerVolume', payload),
    setRate: (payload) => callNative('playerRate', payload),
  },

  store: {
    get: async () => {
      try {
        return JSON.parse(localStorage.getItem('syncbeat:v2') || '{}') || {};
      } catch {
        return {};
      }
    },
    set: async (patch) => {
      let data = {};
      try {
        data = JSON.parse(localStorage.getItem('syncbeat:v2') || '{}') || {};
      } catch {
        data = {};
      }
      const next = { ...data, ...(patch || {}) };
      try {
        localStorage.setItem('syncbeat:v2', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    },
  },

  qr: async (text) => {
    let payload = String(text || '');
    // A phone scans the QR with its camera, so encode a deep link that opens
    // the Android app directly.
    try {
      const url = new URL(payload);
      const code = url.searchParams.get('room');
      if (code && /^https?:$/.test(url.protocol)) {
        payload = `syncbeat://room/${encodeURIComponent(code)}`;
      }
    } catch {
      /* not a URL, encode as-is */
    }
    try {
      const result = await callNative('qr', { text: payload });
      return result?.dataUrl || null;
    } catch {
      return null;
    }
  },

  openExternal: (url) => {
    if (!/^https?:\/\//i.test(String(url || ''))) return;
    callNative('openExternal', { url: String(url) }).catch(() => {
      window.open(url, '_blank');
    });
  },

  consumeLaunchUrl: async () => {
    try {
      const result = await callNative('consumeLaunchUrl', {});
      return normalizeDeepLink(result?.url || '');
    } catch {
      return '';
    }
  },
};

window.syncbeat = api;
window.__syncbeatBridge = { mediaKey: mediaKeyHandler, updateStatus: updateStatusHandler };

/* ------------------------------------------------------------------ */
/* Native integrations                                                 */
/* ------------------------------------------------------------------ */

async function applyInsets() {
  // The Android shell lays the WebView out between the system bars, so the
  // web content must not add another safe-area inset.
  document.documentElement.style.setProperty('--safe-top', '0px');
  document.documentElement.style.setProperty('--safe-bottom', '0px');
}

function installNativeListeners() {
  const cap = window.Capacitor;
  if (typeof cap?.addListener !== 'function') return;

  cap.addListener('SyncBeat', 'appUrlOpen', (event) => {
    const url = normalizeDeepLink(event?.url);
    if (!url) return;
    window.dispatchEvent(new CustomEvent('syncbeat:join', { detail: { url } }));
  });

  cap.addListener('SyncBeat', 'backButton', () => {
    window.dispatchEvent(new Event('syncbeat:back'));
  });

  cap.addListener('SyncBeat', 'updateProgress', (event) => updates.onProgress(event));
}

function installTouchQueueReorder() {
  let drag = null;

  document.addEventListener(
    'pointerdown',
    (event) => {
      const grip = event.target.closest('.room-queue-grip');
      if (!grip || drag) return;
      const row = grip.closest('.room-queue-row[data-queue-index]');
      const panel = row?.closest('#room-queue-list');
      if (!row || !panel) return;

      event.preventDefault();
      const rows = [...panel.querySelectorAll('.room-queue-row[data-queue-index]')];
      const from = Number(row.dataset.queueIndex);
      let target = from;
      drag = { row };
      row.classList.add('touch-dragging');

      const move = (moveEvent) => {
        moveEvent.preventDefault();
        let closest = null;
        let distance = Infinity;
        for (const candidate of rows) {
          const rect = candidate.getBoundingClientRect();
          const delta = Math.abs(moveEvent.clientY - (rect.top + rect.height / 2));
          if (delta < distance) {
            distance = delta;
            closest = candidate;
          }
        }
        for (const candidate of rows) {
          candidate.classList.toggle('drag-over', candidate === closest && candidate !== row);
        }
        if (closest) target = Number(closest.dataset.queueIndex);
      };

      const end = () => {
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', end, true);
        window.removeEventListener('pointercancel', end, true);
        row.classList.remove('touch-dragging');
        for (const candidate of rows) candidate.classList.remove('drag-over');
        drag = null;
        if (target !== from) {
          window.__syncbeat?.roomAction?.({ type: 'reorder_queue', oldIndex: from, newIndex: target });
        }
      };

      window.addEventListener('pointermove', move, { capture: true, passive: false });
      window.addEventListener('pointerup', end, { capture: true });
      window.addEventListener('pointercancel', end, { capture: true });
    },
    { passive: false }
  );
}

document.documentElement.dataset.platform = 'android';
installNativeListeners();
installTouchQueueReorder();
applyInsets();

document.addEventListener('DOMContentLoaded', applyInsets);
window.addEventListener('resize', applyInsets);

// Media notifications need POST_NOTIFICATIONS on Android 13+. Asking after
// boot keeps the first paint calm and gives the dialog context.
setTimeout(() => {
  callNative('requestNotifications', {}).catch(() => {});
}, 1800);

// Look for a new APK on launch, then every hour, and when the app comes back
// to the foreground. No manual check is needed.
updates.start();
