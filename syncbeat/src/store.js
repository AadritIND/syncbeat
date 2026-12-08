const KEY = 'syncbeat:v2';

const DEFAULTS = {
  name: '',
  accent: 'ember',
  volume: 0.8,
  muted: false,
  favorites: [],
  history: [],
  searches: [],
  playlists: [],
  serverUrl: '',
  shuffle: false,
  repeat: 'off',
  onboarded: false,
  skippedUpdate: '',
};

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    delete raw.recentRooms;
    return {
      ...DEFAULTS,
      ...raw,
      favorites: Array.isArray(raw.favorites) ? raw.favorites : [],
      history: Array.isArray(raw.history) ? raw.history : [],
      searches: Array.isArray(raw.searches) ? raw.searches : [],
      playlists: Array.isArray(raw.playlists) ? raw.playlists : [],
    };
  } catch {
    return { ...DEFAULTS };
  }
}

class Store {
  constructor() {
    this.data = load();
    if (![0.3, 0.5, 0.8, 1].includes(Number(this.data.volume))) {
      this.data.volume = Number(this.data.volume) || 0.8;
    }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage full or unavailable */
    }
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
}

export const store = new Store();
