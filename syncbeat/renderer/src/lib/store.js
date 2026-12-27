import { emptyListening, normalizeListening, recordListening as applyListening } from './listening.js';
import { cleanAvatar, cleanUsername } from './util.js';

const KEY = 'syncbeat:v2';

const DEFAULTS = {
  name: '',
  username: '',
  avatar: '',
  accent: 'ember',
  winterTheme: true,
  darkMode: false,
  winterLights: true,
  winterSnow: true,
  dailyPicks: false,
  volume: 0.8,
  muted: false,
  favorites: [],
  history: [],
  searches: [],
  playlists: [],
  shuffle: false,
  repeat: 'off',
  onboarded: false,
  skippedUpdate: '',
  listening: emptyListening(),
  friendsAccount: null,
  savedAt: 0,
};

function normalize(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const data = { ...DEFAULTS };

  // Only copy known keys so IPC-only fields (window bounds, client id) never
  // leak into the renderer store.
  for (const key of Object.keys(DEFAULTS)) {
    if (Object.prototype.hasOwnProperty.call(source, key)) data[key] = source[key];
  }

  data.name = typeof data.name === 'string' ? data.name.slice(0, 24) : '';
  data.username = cleanUsername(data.username);
  data.avatar = cleanAvatar(data.avatar);
  for (const key of ['darkMode', 'winterTheme', 'winterLights', 'winterSnow', 'dailyPicks']) {
    if (typeof data[key] !== 'boolean') data[key] = DEFAULTS[key];
  }
  data.accent = ['ember', 'cobalt', 'moss'].includes(data.accent) ? data.accent : 'ember';
  data.favorites = Array.isArray(data.favorites) ? data.favorites : [];
  data.history = Array.isArray(data.history) ? data.history : [];
  data.searches = Array.isArray(data.searches) ? data.searches : [];
  data.playlists = Array.isArray(data.playlists) ? data.playlists : [];
  data.listening = normalizeListening(data.listening);
  if (
    data.friendsAccount &&
    typeof data.friendsAccount === 'object' &&
    typeof data.friendsAccount.token === 'string' &&
    data.friendsAccount.token &&
    typeof data.friendsAccount.userId === 'string' &&
    data.friendsAccount.userId
  ) {
    data.friendsAccount = {
      userId: data.friendsAccount.userId,
      token: data.friendsAccount.token,
      username: cleanUsername(data.friendsAccount.username || ''),
    };
  } else {
    data.friendsAccount = null;
  }
  data.savedAt = Number(data.savedAt) || 0;

  if (![0.3, 0.5, 0.8, 1].includes(Number(data.volume))) {
    data.volume = Number(data.volume) || 0.8;
  } else {
    data.volume = Number(data.volume);
  }

  return data;
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    return normalize(raw);
  } catch {
    return normalize({});
  }
}

function persistBridge() {
  return typeof window !== 'undefined' ? window.syncbeat?.store : null;
}

class Store {
  constructor() {
    this.data = load();
    this.version = 0;
    this.listeners = new Set();
    this.subscribe = this.subscribe.bind(this);
    this.getVersion = this.getVersion.bind(this);
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getVersion() {
    return this.version;
  }

  notify() {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        /* ignore listener errors */
      }
    }
  }

  /**
   * The app is served from a random loopback port on every launch, so the
   * origin (and its localStorage) changes. The main process owns a stable JSON
   * file; load it before the first render and keep it in sync from then on.
   */
  async hydrate() {
    const bridge = persistBridge();
    if (bridge?.get) {
      try {
        const saved = await bridge.get();
        // `savedAt` marks a snapshot written by this store. Older JSON files
        // only hold window/client settings and must not wipe local data.
        if (saved && Number(saved.savedAt) > 0) {
          this.data = normalize(saved);
        }
      } catch {
        /* keep the localStorage copy */
      }
    }

    this.save();
    return this.data;
  }

  save() {
    this.data.savedAt = Date.now();
    this.version += 1;

    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage full or unavailable */
    }

    const bridge = persistBridge();
    if (bridge?.set) {
      Promise.resolve(bridge.set({ ...this.data })).catch(() => {});
    }
    this.notify();
  }

  set(patch) {
    Object.assign(this.data, patch);
    this.save();
  }

  /* ---- favorites ---- */

  isFavorite(id) {
    return this.data.favorites.some((track) => track.id === id);
  }

  toggleFavorite(track) {
    const exists = this.isFavorite(track.id);
    if (exists) {
      this.data.favorites = this.data.favorites.filter((item) => item.id !== track.id);
    } else {
      this.data.favorites = [track, ...this.data.favorites].slice(0, 200);
    }
    this.save();
    return !exists;
  }

  /* ---- history ---- */

  addHistory(track) {
    if (!track?.id) return;
    const rest = this.data.history.filter((item) => item.id !== track.id);
    this.data.history = [track, ...rest].slice(0, 80);
    this.save();
  }

  clearHistory() {
    this.data.history = [];
    this.save();
  }

  /* ---- listening stats ---- */

  recordListening(entry) {
    applyListening(this.data.listening, entry);
    this.save();
  }

  /* ---- searches ---- */

  addSearch(query) {
    const clean = String(query || '').trim();
    if (clean.length < 2) return;
    const rest = this.data.searches.filter((item) => item.toLowerCase() !== clean.toLowerCase());
    this.data.searches = [clean, ...rest].slice(0, 8);
    this.save();
  }

  clearSearches() {
    this.data.searches = [];
    this.save();
  }

  /* ---- playlists ---- */

  createPlaylist(name) {
    const clean = String(name || '').trim().slice(0, 40) || 'New playlist';
    const playlist = {
      id: `pl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      tracks: [],
      createdAt: Date.now(),
    };
    this.data.playlists = [playlist, ...this.data.playlists];
    this.save();
    return playlist;
  }

  playlist(id) {
    return this.data.playlists.find((item) => item.id === id) || null;
  }

  renamePlaylist(id, name) {
    const playlist = this.playlist(id);
    if (!playlist) return null;
    const clean = String(name || '').trim().slice(0, 40);
    if (!clean) return null;
    playlist.name = clean;
    this.save();
    return playlist;
  }

  deletePlaylist(id) {
    this.data.playlists = this.data.playlists.filter((item) => item.id !== id);
    this.save();
  }

  addToPlaylist(id, track) {
    const playlist = this.playlist(id);
    if (!playlist) return false;
    if (playlist.tracks.some((item) => item.id === track.id)) return false;
    playlist.tracks = [...playlist.tracks, track].slice(0, 300);
    this.save();
    return true;
  }

  removeFromPlaylist(id, trackId) {
    const playlist = this.playlist(id);
    if (!playlist) return;
    playlist.tracks = playlist.tracks.filter((item) => item.id !== trackId);
    this.save();
  }

  reorderPlaylist(id, oldIndex, newIndex) {
    const playlist = this.playlist(id);
    if (!playlist) return false;
    const tracks = Array.isArray(playlist.tracks) ? playlist.tracks : [];
    if (!Number.isInteger(oldIndex) || !Number.isInteger(newIndex)) return false;
    if (oldIndex < 0 || oldIndex >= tracks.length || newIndex < 0 || newIndex >= tracks.length || oldIndex === newIndex) return false;
    const [moved] = tracks.splice(oldIndex, 1);
    tracks.splice(newIndex, 0, moved);
    playlist.tracks = tracks;
    this.save();
    return true;
  }
}

export const store = new Store();
