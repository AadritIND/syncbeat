/**
 * Shared application context. app.js fills this in at boot; view modules only
 * ever read from it, which keeps the module graph acyclic.
 */
export const ctx = {
  api: null,
  store: null,
  player: null,
  state: null,

  navigate: () => {},
  refreshView: () => {},
  toast: () => {},
  openModal: () => null,
  closeModal: () => {},

  openCreateRoom: () => {},
  openJoinRoom: () => {},
  joinRoom: () => {},
  leaveRoom: () => {},
  invite: () => {},

  toggleFavorite: () => false,
  isFavorite: () => false,
  syncFavoriteButtons: () => {},
  playTrack: () => {},
  addToQueue: () => {},
  openPlaylistPicker: () => {},
  openQueue: () => {},
  openSettings: () => {},
  isOffline: () => false,
  offlineTracks: () => [],
  downloadTrack: () => {},

  roomAction: () => {},
  room: () => null,
  isHost: () => false,
  canControl: () => true,
  expectedRoomPosition: () => 0,
  roomLatency: () => 0,
  seekLock: 0,

  appInfo: { version: '2.0.0' },
  apiOrigin: '',
};
