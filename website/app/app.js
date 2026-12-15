import { ctx } from './context.js';
import { store } from './store.js';
import { attachListeningTracker } from './listening.js';
import { Player } from './player.js';
import {
  $,
  $$,
  clamp,
  esc,
  icon,
  initials,
  isPrivateServerUrl,
  isTypingTarget,
  avatarGradient,
} from './util.js';
import { avatar, getList, getTrack, modalHead } from './components.js';
import * as homeView from './views/home.js';
import * as searchView from './views/search.js';
import * as libraryView from './views/library.js';
import * as roomView from './views/room.js';
import { openSettings } from './views/settings.js';

const api = window.syncbeat;
const player = new Player();

const state = {
  view: 'home',
  viewOptions: {},
  room: null,
  roomStatus: null,
  pendingJoin: null,
  appInfo: { version: '2.0.0' },
  solo: {
    queue: [],
    index: -1,
    shuffle: Boolean(store.data.shuffle),
    repeat: store.data.repeat || 'off',
  },
  pinRequired: null,
  drawerOpen: false,
  seekPreview: null,
};

const renderers = {
  home: homeView.renderHome,
  search: searchView.renderSearch,
  library: libraryView.renderLibrary,
  listening: libraryView.renderListening,
  room: roomView.renderRoom,
};

const modalStack = [];
let pinModalOpen = false;
let playerBarSignature = null;
let prewarmTimer = null;
const prewarmed = new Set();
let lastNotice = { message: '', at: 0 };
let lastPlayerErrorTrack = null;
let roomRetryTimer = null;
let roomRetryCount = 0;
let radioBusy = false;
let radioSeq = 0;

const offlineTracks = new Map();
const offlineBusy = new Set();

/* ================================================================
   Boot
   ================================================================ */

function boot() {
  state.solo.shuffle = Boolean(store.data.shuffle);
  state.solo.repeat = store.data.repeat === 'one' ? 'all' : store.data.repeat || 'off';

  const accent = ['ember', 'cobalt', 'moss'].includes(store.data.accent) ? store.data.accent : 'ember';
  if (accent !== store.data.accent) store.set({ accent });
  document.documentElement.dataset.accent = accent;
  player.setVolume(store.data.volume, { muted: store.data.muted });
  if (state.solo.repeat === 'one') state.solo.repeat = 'all';

  ctx.api = api;
  ctx.store = store;
  ctx.player = player;
  ctx.state = state;
  ctx.navigate = navigate;
  ctx.refreshView = refreshView;
  ctx.toast = toast;
  ctx.openModal = openModal;
  ctx.closeModal = closeModal;
  ctx.openCreateRoom = openCreateRoom;
  ctx.openJoinRoom = openJoinRoom;
  ctx.joinRoom = joinRoom;
  ctx.leaveRoom = leaveRoom;
  ctx.invite = openInvite;
  ctx.openQueue = openQueueDrawer;
  ctx.openSettings = openSettings;
  ctx.isOffline = (id) => offlineTracks.has(id);
  ctx.offlineTracks = () => [...offlineTracks.values()];
  ctx.downloadTrack = downloadTrack;
  ctx.toggleFavorite = toggleFavorite;
  ctx.isFavorite = (id) => store.isFavorite(id);
  ctx.syncFavoriteButtons = syncFavoriteButtons;
  ctx.playTrack = playTrack;
  ctx.addToQueue = addToQueue;
  ctx.openPlaylistPicker = openPlaylistPicker;
  ctx.roomAction = roomAction;
  ctx.room = () => state.room?.room || null;
  ctx.isHost = isHost;
  ctx.canControl = canControl;
  ctx.expectedRoomPosition = () => expectedPosition(state.room?.room);
  ctx.roomLatency = () => state.room?.latency || 0;
  ctx.seekTo = seekTo;
  ctx.playPause = togglePlayback;
  ctx.nextTrack = nextTrack;
  ctx.updateShell = updateShell;
  ctx.avatarGradient = avatarGradient;
  ctx.appInfo = state.appInfo;

  bindShell();
  bindPlayerBar();
  bindViewEvents();
  bindKeyboard();
  bindRoomEvents();
  bindPlayerEvents();
  attachListeningTracker(player, store, api);
  bindMedia();
  bindWindow();
  bindDrawer();
  initUpdates();

  navigate('home');
  updateShell();
  loadOfflineTracks().then(() => {
    syncOfflineButtons();
    if (state.view === 'library') refreshView();
  });
  requestAnimationFrame(progressLoop);

  api.appInfo().then((info) => {
    state.appInfo = info || state.appInfo;
    ctx.appInfo = state.appInfo;
    ctx.apiOrigin = info?.origin || '';
    document.documentElement.dataset.platform = info?.platform || 'win32';
    updateShell();
  });

  // Old builds saved the LAN relay address (or an invite link pointing at it).
  // That address cannot be reached from another network, so drop it and let
  // the main process use syncBeat Cloud.
  let configuredServer = store.data.serverUrl || '';
  if (isPrivateServerUrl(configuredServer)) {
    configuredServer = '';
    store.set({ serverUrl: '' });
  }
  api.room.setServer(configuredServer).catch(() => {});
}

/* ================================================================
   Navigation + shell
   ================================================================ */

function navigate(view, options = {}) {
  if (!renderers[view]) return;
  if (state.view === 'room' && view !== 'room') roomView.destroyRoom?.();
  if (state.view === 'search' && view !== 'search') searchView.destroySearch?.();
  state.view = view;
  state.viewOptions = options || {};
  const container = $('#view');
  container.innerHTML = '';
  container.scrollTop = 0;
  updateNav();
  renderers[view](container, state.viewOptions);
  renderPlayerBar(true);
  syncPlayerControls();
}

function refreshView() {
  if (state.view === 'room') return;
  const container = $('#view');
  const scroll = container.scrollTop;
  renderers[state.view](container, { ...state.viewOptions, refresh: true });
  container.scrollTop = scroll;
}

function updateNav() {
  $$('.nav-item', $('#nav')).forEach((item) => {
    item.classList.toggle('active', item.dataset.nav === state.view);
  });
}

function updateShell() {
  const name = store.data.name || 'Listener';
  $('#profile-name').textContent = name;
  const avatarEl = $('#profile-avatar');
  avatarEl.textContent = initials(name);
  avatarEl.style.background = avatarGradient(name);

  const room = state.room?.room;
  const connected = Boolean(state.room?.connected);
  const memberCount = room ? room.members.filter((member) => member.connected).length : 0;

  const tbRoom = $('#tb-room');
  tbRoom.hidden = !room;
  if (room) {
    tbRoom.innerHTML = `<span class="dot"></span> LIVE · ${esc(room.code)}`;
  }

  const status = $('#tb-status');
  if (room) {
    status.className = `tb-status ${connected ? 'online' : 'offline'}`;
    status.innerHTML = `<span class="dot"></span> ${connected ? `${memberCount} listening` : 'Reconnecting'}`;
  } else {
    status.className = 'tb-status';
    status.innerHTML = `<span class="dot"></span> v${esc(state.appInfo.version || '2.0.0')}`;
  }

  $('#nav-live').hidden = !room;

  const railCard = $('#rail-room-card');
  railCard.hidden = !room;
  if (room) {
    railCard.innerHTML = `
      <div class="rrc-top"><span class="live-dot"></span> In the room${room.hasPin ? ' / locked' : ''}</div>
      <div class="rrc-code">${esc(room.code)}</div>
      <div class="rrc-sub">${memberCount} ${memberCount === 1 ? 'listener' : 'listeners'} / ${connected ? 'in sync' : 'reconnecting'}</div>
    `;
    railCard.onclick = () => navigate('room');
  }

  document.title = room ? `syncBeat · ${room.code}` : 'syncBeat';
  updateNav();
}

function bindShell() {
  $$('.nav-item', $('#nav')).forEach((item) => {
    item.addEventListener('click', () => navigate(item.dataset.nav));
  });

  $('#new-room').addEventListener('click', openCreateRoom);
  $('#profile').addEventListener('click', () => openSettings());
  $('#tb-search').addEventListener('click', () => navigate('search'));
  $('#tb-room').addEventListener('click', () => navigate('room'));
  $$('[data-window]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.window;
      if (action === 'minimize') api.window.minimize();
      if (action === 'maximize') api.window.maximize();
      if (action === 'close') api.window.close();
    });
  });

  $('#tb-drag').addEventListener('dblclick', () => api.window.maximize());

  $('#modal-root').addEventListener('click', (event) => {
    if (event.target.closest('[data-close]')) closeModal();
  });

  $('#drawer-scrim').addEventListener('click', () => setDrawer(false));
}

function bindWindow() {
  api.window.onState(({ maximized }) => {
    const button = $('#btn-maximize');
    if (!button) return;
    button.innerHTML = `<svg class="ic"><use href="#i-${maximized ? 'restore' : 'maximize'}" /></svg>`;
    button.title = maximized ? 'Restore' : 'Maximize';
  });
}

function bindMedia() {
  api.media.onKey((key) => {
    if (key === 'playpause') togglePlayback();
    if (key === 'next') nextTrack();
    if (key === 'previous') previousTrack();
  });
}

/* ================================================================
   Player bar
   ================================================================ */

function activeRoom() {
  return state.room?.room || null;
}

function displayedTrack() {
  const room = activeRoom();
  return room ? room.currentTrack : player.track;
}

function renderPlayerBar(force = false) {
  const bar = $('#playerbar');
  const room = activeRoom();
  const mode = room ? 'room' : 'solo';
  const track = room ? room.currentTrack : player.track;
  const signature = `${mode}|${room?.code || ''}|${track?.id || 'none'}`;
  if (!force && signature === playerBarSignature) {
    syncPlayerControls();
    return;
  }
  playerBarSignature = signature;
  bar.classList.toggle('active', Boolean(track));
  bar.classList.toggle('loading', Boolean(track) && player.loading);

  if (!track) {
    bar.innerHTML = `
      <div class="pb-left">
        <div class="pb-art"><div class="art-fallback"><svg class="ic"><use href="#i-music"/></svg></div></div>
        <div class="pb-meta">
          <div class="pb-title idle">Nothing playing</div>
          <div class="pb-artist">Pick a track or start a room.</div>
        </div>
      </div>
      <div class="pb-center">
        <div class="pb-controls">
          <button class="pb-play" disabled>${icon('play')}</button>
        </div>
        <div class="pb-seek">
          <span>0:00</span>
          <input type="range" min="0" max="1000" value="0" disabled />
          <span class="right">0:00</span>
        </div>
      </div>
      <div class="pb-right">
        <span class="pb-context">This device</span>
        <button class="icon-btn" data-pb="queue" title="Queue">${icon('queue')}</button>
        <div class="pb-volume">
          ${icon(volumeIcon())}
          <input type="range" class="volume" min="0" max="100" value="${Math.round(store.data.volume * 100)}" data-pb="volume" style="--fill:${Math.round(store.data.volume * 100)}%" />
        </div>
      </div>
    `;
    return;
  }

  const favorite = store.isFavorite(track.id);
  const duration = fmtSafe(room ? room.currentTrack?.durationSec : 0);
  bar.innerHTML = `
    <div class="pb-left">
      <div class="pb-art">
        ${track.thumbnail ? `<img src="${esc(track.thumbnail)}" alt="" />` : `<div class="art-fallback">${icon('music')}</div>`}
      </div>
      <div class="pb-meta">
        <div class="pb-title" title="${esc(track.title)}">${esc(track.title)}</div>
        <div class="pb-artist">${esc(track.author || 'YouTube')}</div>
      </div>
      <button class="icon-btn ${favorite ? 'active' : ''}" data-pb="fav" title="${favorite ? 'Remove from favorites' : 'Save to favorites'}">
        ${icon(favorite ? 'heart-fill' : 'heart')}
      </button>
    </div>
    <div class="pb-center">
      <div class="pb-controls">
        ${mode === 'solo' ? `<button class="icon-btn ${state.solo.shuffle ? 'accent' : ''}" data-pb="shuffle" title="Shuffle">${icon('shuffle')}</button>` : ''}
        <button class="icon-btn" data-pb="prev" title="Previous">${icon('previous')}</button>
        <button class="pb-play" data-pb="play" title="Play / pause">${icon(room?.isPlaying ? 'pause' : 'play')}</button>
        <button class="icon-btn" data-pb="next" title="Next">${icon('next')}</button>
        ${mode === 'solo' ? `<button class="icon-btn ${state.solo.repeat !== 'off' ? 'accent' : ''}" data-pb="repeat" title="Repeat">${icon(state.solo.repeat === 'one' ? 'repeat-one' : 'repeat')}</button>` : ''}
      </div>
      <div class="pb-seek">
        <span data-pb-pos>0:00</span>
        <input type="range" min="0" max="1000" value="0" data-pb="seek" style="--fill:0%" />
        <span class="right" data-pb-dur>${duration}</span>
      </div>
    </div>
    <div class="pb-right">
      <span class="pb-context ${mode === 'room' ? 'live' : ''}">${mode === 'room' ? `Room / ${esc(room.code)}` : 'This device'}</span>
      <button class="icon-btn" data-pb="download" data-downloadable="${Number(track.durationSec) > 0}" title="Download for offline">${icon('download')}</button>
      <button class="icon-btn" data-pb="queue" title="Queue">${icon('queue')}</button>
      <div class="pb-volume">
        ${icon(volumeIcon())}
        <input type="range" class="volume" min="0" max="100" value="${Math.round(store.data.volume * 100)}" data-pb="volume" style="--fill:${Math.round(store.data.volume * 100)}%" />
      </div>
    </div>
  `;
  syncPlayerControls();
  updateProgress();
}

function fmtSafe(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(value / 60);
  const secs = Math.floor(value % 60);
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

function volumeIcon() {
  const volume = store.data.muted ? 0 : store.data.volume;
  if (volume <= 0) return 'volume-mute';
  if (volume < 0.5) return 'volume-low';
  return 'volume';
}

function syncPlayerControls() {
  const bar = $('#playerbar');
  if (!bar) return;
  const room = activeRoom();
  const track = displayedTrack();
  const isPlaying = room ? Boolean(room.isPlaying) : player.playing;
  const playButton = bar.querySelector('[data-pb="play"]');
  if (playButton && track) playButton.innerHTML = icon(isPlaying ? 'pause' : 'play');

  const prev = bar.querySelector('[data-pb="prev"]');
  if (prev) prev.disabled = Boolean(room) || !state.solo.queue.length;
  const next = bar.querySelector('[data-pb="next"]');
  if (next) next.disabled = !track;

  const fav = bar.querySelector('[data-pb="fav"]');
  if (fav && track) {
    const favorite = store.isFavorite(track.id);
    fav.classList.toggle('active', favorite);
    fav.innerHTML = icon(favorite ? 'heart-fill' : 'heart');
    fav.title = favorite ? 'Remove from favorites' : 'Save to favorites';
  }

  paintDownloadButton(bar.querySelector('[data-pb="download"]'), track?.id);

  const shuffle = bar.querySelector('[data-pb="shuffle"]');
  if (shuffle) shuffle.classList.toggle('accent', state.solo.shuffle);
  const repeat = bar.querySelector('[data-pb="repeat"]');
  if (repeat) {
    repeat.classList.toggle('accent', state.solo.repeat !== 'off');
    repeat.innerHTML = icon(state.solo.repeat === 'one' ? 'repeat-one' : 'repeat');
  }
}

function updateProgress() {
  const room = activeRoom();
  const track = displayedTrack();
  const bar = $('#playerbar');
  if (!bar) return;

  let position = 0;
  let duration = 0;
  if (track) {
    if (room) {
      position = room.currentTrack ? expectedPosition(room) : 0;
      duration = Number(room.currentTrack?.durationSec) || player.getDuration();
    } else {
      position = player.getPosition();
      duration = player.getDuration() || Number(track.durationSec) || 0;
    }
  }

  if (state.seekPreview && state.seekPreview.until > Date.now() && state.seekPreview.duration > 0) {
    position = state.seekPreview.position;
    duration = state.seekPreview.duration;
  } else if (state.seekPreview && state.seekPreview.until <= Date.now()) {
    state.seekPreview = null;
  }

  const ratio = duration > 0 ? clamp(position / duration, 0, 1) : 0;
  const seek = bar.querySelector('[data-pb="seek"]');
  if (seek && document.activeElement !== seek) {
    seek.value = String(Math.round(ratio * 1000));
    seek.style.setProperty('--fill', `${(ratio * 100).toFixed(2)}%`);
  }
  const posLabel = bar.querySelector('[data-pb-pos]');
  if (posLabel) posLabel.textContent = fmtSafe(position);
  const durLabel = bar.querySelector('[data-pb-dur]');
  if (durLabel && duration > 0) durLabel.textContent = fmtSafe(duration);

  const heroVinyl = $('.hero .vinyl');
  if (heroVinyl) heroVinyl.classList.toggle('spinning', !room && player.playing);
}

function bindPlayerBar() {
  const bar = $('#playerbar');

  bar.addEventListener('click', (event) => {
    const element = event.target.closest('[data-pb]');
    if (!element) return;
    const action = element.dataset.pb;
    const room = activeRoom();

    if (action === 'play') return togglePlayback();
    if (action === 'next') return nextTrack();
    if (action === 'prev') return previousTrack();
    if (action === 'fav') {
      const track = displayedTrack();
      if (track) toggleFavorite(track);
      return;
    }
    if (action === 'queue') return openQueueDrawer();
    if (action === 'download') {
      const track = displayedTrack();
      if (track) downloadTrack(track);
      return;
    }
    if (action === 'shuffle') {
      state.solo.shuffle = !state.solo.shuffle;
      store.set({ shuffle: state.solo.shuffle });
      syncPlayerControls();
      toast(state.solo.shuffle ? 'Shuffle on' : 'Shuffle off');
      return;
    }
    if (action === 'repeat') {
      state.solo.repeat = state.solo.repeat === 'off' ? 'all' : state.solo.repeat === 'all' ? 'one' : 'off';
      store.set({ repeat: state.solo.repeat });
      syncPlayerControls();
      toast(`Repeat: ${state.solo.repeat === 'off' ? 'off' : state.solo.repeat === 'all' ? 'queue' : 'track'}`);
      return;
    }
    if (!room && action === 'seek') return;
  });

  bar.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;

    if (target.dataset.pb === 'volume') {
      const volume = Number(target.value) / 100;
      player.setVolume(volume, { muted: store.data.muted });
      store.set({ volume, muted: false });
      target.style.setProperty('--fill', `${target.value}%`);
      const btn = bar.querySelector('[data-pb="queue"]');
      if (btn) {
        const volumeEl = bar.querySelector('.pb-volume .ic use');
        if (volumeEl) volumeEl.setAttribute('href', `#i-${volumeIcon()}`);
      }
      return;
    }

    if (target.dataset.pb === 'seek') {
      const room = activeRoom();
      const duration = room
        ? Number(room.currentTrack?.durationSec) || player.getDuration()
        : player.getDuration() || Number(displayedTrack()?.durationSec) || 0;
      if (!duration) return;
      const position = (Number(target.value) / 1000) * duration;
      target.style.setProperty('--fill', `${(Number(target.value) / 10).toFixed(2)}%`);
      state.seekPreview = { position, duration, until: Date.now() + 900 };
      const posLabel = bar.querySelector('[data-pb-pos]');
      if (posLabel) posLabel.textContent = fmtSafe(position);
    }
  });

  bar.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (target.dataset.pb !== 'seek') return;
    const room = activeRoom();
    const duration = room
      ? Number(room.currentTrack?.durationSec) || player.getDuration()
      : player.getDuration() || Number(displayedTrack()?.durationSec) || 0;
    if (!duration) return;
    const position = (Number(target.value) / 1000) * duration;
    seekTo(position);
    state.seekPreview = null;
  });
}

/* ================================================================
   Playback: solo queue
   ================================================================ */

function playTrack(track, listOrId) {
  if (!track) return;
  if (activeRoom()) {
    roomPlayTrack(track);
    return;
  }
  let list = null;
  if (Array.isArray(listOrId)) list = listOrId;
  else if (typeof listOrId === 'string' && listOrId) list = getList(listOrId);
  // Search rows used to queue every other result, so autoplay drifted into
  // covers and slowed versions of the same song. Search playback plays the one
  // track now and the radio fills the queue with the same genre and language.
  const radio = listOrId === 'search-results' || !list;
  playSolo(track, radio ? null : list);
  if (radio) fillRadioQueue(track);
}

function playSolo(track, list) {
  const queue = Array.isArray(list) && list.length ? [...list] : [track];
  let index = queue.findIndex((item) => item.id === track.id);
  if (index < 0) {
    queue.unshift(track);
    index = 0;
  }
  state.solo.queue = queue;
  state.solo.index = index;
  loadSoloCurrent();
}

/* ================================================================
   Autoplay radio
   ================================================================ */

/**
 * Append tracks that belong beside `seed` (same artist, genre and language) to
 * the solo queue. YouTube's mix for the video is the source; duplicates and
 * other versions of the seed song are already filtered out in the main process.
 */
async function fillRadioQueue(seed) {
  if (!seed?.id || radioBusy) return 0;
  const related = api.autoplay?.related;
  if (!related) return 0;

  const queueRef = state.solo.queue;
  radioBusy = true;
  radioSeq += 1;
  const seq = radioSeq;

  try {
    const result = await related(seed.id, seed.title || '');
    if (seq !== radioSeq || state.solo.queue !== queueRef) return 0;
    const tracks = Array.isArray(result?.results) ? result.results : [];
    const known = new Set(state.solo.queue.map((item) => item.id));
    known.add(player.track?.id);
    const fresh = tracks.filter((item) => item?.id && !known.has(item.id)).slice(0, 20);
    if (!fresh.length) return 0;
    // Append in place. `extendRadioQueue` holds this same array to check that
    // the user did not start another song while the radio was loading.
    state.solo.queue.push(...fresh);
    renderDrawer();
    return fresh.length;
  } catch {
    return 0;
  } finally {
    if (seq === radioSeq) radioBusy = false;
  }
}

/** Queue ended with autoplay on: continue with the seed track's radio. */
async function extendRadioQueue(seed) {
  if (!seed?.id || radioBusy) {
    player.pause();
    return;
  }
  const queueRef = state.solo.queue;
  const startedAt = state.solo.index;
  const wasEmpty = !queueRef.length;
  const added = await fillRadioQueue(seed);
  if (!added) {
    if (wasEmpty) player.pause();
    return;
  }
  if (state.solo.queue !== queueRef) return;
  if (!wasEmpty && state.solo.index !== startedAt) return;
  // The new tracks start at `startedAt`; the old code skipped the first one.
  const next = wasEmpty ? 0 : startedAt;
  if (next >= state.solo.queue.length) return;
  state.solo.index = next;
  loadSoloCurrent();
  renderDrawer();
}

/**
 * A solo song reached its end. Take it out of the queue so the list only holds
 * songs that are still to come, then play the song that follows it.
 */
function soloSongEnded() {
  const queue = state.solo.queue;
  if (!queue.length) return;
  if (state.solo.repeat === 'one') {
    player.seek(0);
    player.play();
    return;
  }
  const index = clamp(state.solo.index, 0, queue.length - 1);
  const finished = queue[index] || player.track;
  queue.splice(index, 1);
  renderDrawer();

  if (!queue.length) {
    state.solo.index = 0;
    playerBarSignature = null;
    renderPlayerBar(true);
    extendRadioQueue(finished);
    return;
  }

  let next = index;
  if (next >= queue.length) {
    if (state.solo.repeat !== 'all') {
      state.solo.index = queue.length;
      extendRadioQueue(finished);
      return;
    }
    next = 0;
  }
  if (state.solo.shuffle && queue.length > 1) {
    next = Math.floor(Math.random() * queue.length);
  }
  state.solo.index = next;
  loadSoloCurrent();
  renderDrawer();
}

function loadSoloCurrent() {
  const track = state.solo.queue[state.solo.index];
  if (!track) return;
  player.load(track, { source: 'solo', autoplay: true, startAt: 0 });
  store.addHistory(track);
  playerBarSignature = null;
  renderPlayerBar(true);
  refreshIfHomeOrLibrary();
}

function soloNext(auto = false) {
  const queue = state.solo.queue;
  if (!queue.length) return;
  if (auto && state.solo.repeat === 'one') {
    player.seek(0);
    player.play();
    return;
  }
  let next = state.solo.index + 1;
  if (next >= queue.length) {
    if (state.solo.repeat === 'all' || !auto) next = 0;
    else {
      extendRadioQueue(queue[queue.length - 1] || player.track);
      return;
    }
  }
  if (state.solo.shuffle && queue.length > 1) {
    let candidate = next;
    for (let attempt = 0; attempt < 8 && candidate === state.solo.index; attempt += 1) {
      candidate = Math.floor(Math.random() * queue.length);
    }
    next = candidate;
  }
  state.solo.index = next;
  loadSoloCurrent();
}

let soloBrokenSkips = 0;

/** Move to the next song after the current one refused to play. */
function skipBrokenTrack() {
  const queue = state.solo.queue;
  if (queue.length < 2) return;
  state.solo.index = (state.solo.index + 1) % queue.length;
  loadSoloCurrent();
}

function soloPrevious() {
  if (player.getPosition() > 3) {
    player.seek(0);
    return;
  }
  if (!state.solo.queue.length) return;
  let previous = state.solo.index - 1;
  if (previous < 0) previous = state.solo.queue.length - 1;
  state.solo.index = previous;
  loadSoloCurrent();
}

function nextTrack() {
  const room = activeRoom();
  if (room) {
    if (!canControl()) return toast('The host locked playback controls.', 'error');
    roomAction({ type: 'next_track' });
    return;
  }
  soloNext(false);
}

function previousTrack() {
  if (activeRoom()) return;
  soloPrevious();
}

function togglePlayback() {
  const room = activeRoom();
  if (room) {
    if (!room.currentTrack) return;
    if (!canControl()) return toast('The host locked playback controls.', 'error');
    const position = expectedPosition(room);
    roomAction({ type: room.isPlaying ? 'pause' : 'play', position });
    if (room.isPlaying) player.pause();
    else player.play();
    return;
  }
  if (!player.track) return;
  player.toggle();
}

function seekTo(seconds) {
  const room = activeRoom();
  if (room) {
    if (!room.currentTrack) return;
    if (!canControl()) return toast('The host locked playback controls.', 'error');
    const target = clamp(seconds, 0, Number(room.currentTrack.durationSec) || Infinity);
    player.seek(target);
    roomAction({ type: 'seek', position: target });
    return;
  }
  player.seek(seconds);
}

function bindPlayerEvents() {
  player.on('state', () => {
    syncPlayerControls();
    updateProgress();
  });
  player.on('loading', (loading) => {
    const bar = $('#playerbar');
    if (bar) bar.classList.toggle('loading', Boolean(loading));
  });
  player.on('track', () => {
    playerBarSignature = null;
    renderPlayerBar(true);
  });
  player.on('ready', ({ track }) => {
    soloBrokenSkips = 0;
    const room = activeRoom();
    if (room?.currentTrack?.id === track?.id) {
      roomAction({ type: 'track_ready', trackId: track.id });
      if (room.isPlaying) player.play();
    }
    updateProgress();
    updatePlayingMarkers();
  });
  player.on('ended', () => {
    const room = activeRoom();
    if (room) {
      if (room.currentTrack) roomAction({ type: 'track_ended', trackId: room.currentTrack.id });
    } else {
      soloSongEnded();
    }
  });
  player.on('error', ({ track, message }) => {
    const room = activeRoom();
    if (room && track?.id === room.currentTrack?.id) {
      if (lastPlayerErrorTrack !== track.id && roomRetryCount < 2) {
        lastPlayerErrorTrack = track.id;
        roomRetryCount += 1;
        clearTimeout(roomRetryTimer);
        roomRetryTimer = setTimeout(() => {
          const current = activeRoom();
          if (current?.currentTrack?.id === track.id) loadRoomTrack(track, current);
        }, 1500);
      } else {
        toast('This track will not play. Skipping is a good idea.', 'error');
      }
    } else if (track?.id && track.id === player.track?.id) {
      // Move past a song that will not play, but stop after a few tries so a
      // dead connection cannot run through the whole queue.
      if (navigator.onLine !== false && state.solo.queue.length > 1 && soloBrokenSkips < 3) {
        soloBrokenSkips += 1;
        toast('Skipped a track that will not play.', 'error');
        skipBrokenTrack();
      } else {
        toast(message || 'This track will not play. Press play to try again.', 'error');
      }
    } else {
      toast(message || 'This track will not play. Press play to try again.', 'error');
    }
  });
  player.on('playbackError', ({ message }) => toast(message, 'error'));
  player.on('time', () => {
    if (!activeRoom()) updateProgress();
  });
}

/* ================================================================
   Playback: room sync
   ================================================================ */

function roomAction(payload) {
  if (!payload) return;
  api.room.action(payload).catch(() => {});
}

function isHost() {
  const room = activeRoom();
  if (!room) return false;
  return room.hostClientId === state.room?.selfId;
}

function canControl() {
  const room = activeRoom();
  if (!room) return true;
  return !room.hostOnlyControls || isHost();
}

function expectedPosition(room = activeRoom()) {
  if (!room?.currentTrack) return 0;
  if (!room.isPlaying) return Number(room.position) || 0;
  const offset = Number(state.room?.clockOffset) || 0;
  const elapsed = (Date.now() + offset - Number(room.updatedAt || 0)) / 1000;
  const position = (Number(room.position) || 0) + Math.max(0, elapsed);
  const duration = Number(room.currentTrack.durationSec) || 0;
  return duration > 0 ? Math.min(position, duration) : position;
}

function syncRoomPlayback(previous) {
  const room = activeRoom();
  if (!room) {
    clearTimeout(roomRetryTimer);
    roomRetryCount = 0;
    lastPlayerErrorTrack = null;
    if (player.source === 'room') {
      player.pause();
      player.stop();
      player.setPitchSafe(1);
    }
    return;
  }

  const track = room.currentTrack;
  if (!track) {
    if (player.track) {
      player.pause();
      player.stop();
      player.setPitchSafe(1);
    }
    return;
  }

  if (player.source !== 'room' || player.track?.id !== track.id) {
    if (lastPlayerErrorTrack !== track.id) {
      roomRetryCount = 0;
      lastPlayerErrorTrack = null;
    }
    loadRoomTrack(track, room);
    return;
  }
  applyRoomTransport(room);
}

function loadRoomTrack(track, room) {
  clearTimeout(roomRetryTimer);
  const startAt = expectedPosition(room);
  player.load(track, { startAt, autoplay: Boolean(room.isPlaying), source: 'room' });
  playerBarSignature = null;
  renderPlayerBar(true);
}

function applyRoomTransport(room) {
  const position = expectedPosition(room);
  if (room.isPlaying) {
    if (!player.playing) player.play();
    if (!player.loading && Math.abs(player.getPosition() - position) > 1.6) player.seek(position);
  } else {
    if (player.playing) player.pause();
    if (!player.loading && Math.abs(player.getPosition() - position) > 0.35) player.seek(position);
  }
}

function roomPlayTrack(track) {
  if (!canControl()) return toast('The host locked playback controls.', 'error');
  roomAction({ type: 'play_track', track });
}

function addToQueue(track) {
  if (!track) return;
  if (activeRoom()) {
    if (!canControl()) return toast('The host locked playback controls.', 'error');
    roomAction({ type: 'add_to_queue', track });
    toast('Added to the room queue');
    return;
  }
  state.solo.queue.push(track);
  if (state.solo.index < 0) state.solo.index = 0;
  toast('Added to your queue');
  if (!$('#playerbar').classList.contains('active')) renderPlayerBar(true);
}

function progressLoop() {
  updateProgress();
  roomView.updateStageProgress?.();
  requestAnimationFrame(progressLoop);
}

function driftLoop() {
  const room = activeRoom();
  if (!room?.currentTrack) {
    player.setPitchSafe(1);
    return;
  }
  if (!room.isPlaying || player.source !== 'room' || player.loading || player.buffered) {
    if (!room.isPlaying) player.setPitchSafe(1);
    return;
  }
  const target = expectedPosition(room);
  const current = player.getPosition();
  const drift = target - current;
  if (Math.abs(drift) > 1.5) {
    player.seek(target);
    player.setPitchSafe(1);
  } else if (Math.abs(drift) > 0.22) {
    player.setPitchSafe(1 + clamp(drift * 0.08, -0.06, 0.06));
  } else {
    player.setPitchSafe(1);
  }
  if (!player.playing && !player.loading) player.play();
}

setInterval(driftLoop, 750);

function bindRoomEvents() {
  api.room.onUpdate((snapshot) => {
    const previous = state.room;
    state.room = snapshot;
    if (snapshot?.room) {
      state.pendingJoin = null;
      state.pinRequired = null;
      closePinModal();
    }
    syncRoomPlayback(previous);
    updateShell();
    renderPlayerBar();
    syncPlayerControls();
    updatePlayingMarkers();
    if (state.view === 'room') roomView.updateRoom();
    renderDrawer();
  });

  api.room.onStatus((status) => {
    state.roomStatus = status;
    updateShell();
    if (state.view === 'room') roomView.updateRoom();
  });

  api.room.onNotice((message) => {
    if (!message) return;
    const now = Date.now();
    if (message === lastNotice.message && now - lastNotice.at < 1800) return;
    lastNotice = { message, at: now };
    toast(message);
  });

  api.room.onError((message) => {
    state.pendingJoin = null;
    state.pinRequired = null;
    closePinModal();
    toast(message || 'Could not reach that room.', 'error');
    updateShell();
    if (state.view === 'room') roomView.updateRoom();
  });

  api.room.onPinRequired((payload) => {
    if (!payload?.required) return;
    openPinModal(payload);
  });
}

/* ================================================================
   Favorites / queues
   ================================================================ */

function toggleFavorite(track) {
  if (!track?.id) return;
  const added = store.toggleFavorite(track);
  syncFavoriteButtons(track.id);
  toast(added ? 'Saved to favorites' : 'Removed from favorites');
  if (state.view === 'library') refreshView();
}

/* ================================================================
   Offline downloads
   ================================================================ */

async function loadOfflineTracks() {
  const bridge = api.offline;
  if (!bridge?.list) return [];
  try {
    const tracks = await bridge.list();
    offlineTracks.clear();
    for (const track of tracks || []) {
      if (track?.id) offlineTracks.set(track.id, track);
    }
  } catch {
    /* keep whatever is already known */
  }
  return [...offlineTracks.values()];
}

function paintDownloadButton(button, trackId) {
  if (!button || !trackId) return;
  const saved = offlineTracks.has(trackId);
  const busy = offlineBusy.has(trackId);
  const allowed = button.dataset.downloadable !== 'false';
  button.classList.toggle('active', saved);
  button.classList.toggle('busy', busy);
  button.disabled = busy || !allowed;
  button.title = busy ? 'Downloading…' : saved ? 'Remove download' : allowed ? 'Download for offline' : "Live streams can't be downloaded";
  button.innerHTML = busy ? '<span class="spinner"></span>' : icon(saved ? 'download-done' : 'download');
}

function syncOfflineButtons() {
  $$('[data-track-action="download"]').forEach((button) => {
    paintDownloadButton(button, button.dataset.trackId);
  });
  paintDownloadButton($('#playerbar [data-pb="download"]'), displayedTrack()?.id);
}

async function downloadTrack(track) {
  if (!track?.id) return;
  const bridge = api.offline;
  if (!bridge?.download) {
    toast('Offline downloads need the desktop app or the Android app.', 'error');
    return;
  }
  if (offlineBusy.has(track.id)) return;
  if (!(Number(track.durationSec) > 0)) {
    toast("Live streams can't be downloaded. Pick a song instead.", 'error');
    return;
  }

  if (offlineTracks.has(track.id)) {
    try {
      await bridge.remove(track.id);
      offlineTracks.delete(track.id);
      syncOfflineButtons();
      if (state.view === 'library') refreshView();
      toast('Download removed');
    } catch (error) {
      toast('Could not remove the download. Try again.', 'error');
    }
    return;
  }

  offlineBusy.add(track.id);
  syncOfflineButtons();
  try {
    const entry = await bridge.download(track);
    offlineTracks.set(track.id, { ...track, ...(entry || {}), id: track.id });
    toast('Saved for offline listening');
  } catch (error) {
    const message = String(error?.message || 'Could not download this track.')
      .replace(/^Error invoking remote method '[^']+':\s*/, '')
      .replace(/^Error:\s*/, '');
    toast(message || 'Could not download this track.', 'error');
  } finally {
    offlineBusy.delete(track.id);
    syncOfflineButtons();
    if (state.view === 'library') refreshView();
  }
}

function syncFavoriteButtons(trackId) {
  const active = store.isFavorite(trackId);
  $$(`[data-track-action="fav"][data-track-id="${CSS.escape(trackId)}"]`).forEach((button) => {
    button.classList.toggle('active', active);
    button.innerHTML = icon(active ? 'heart-fill' : 'heart');
    button.title = active ? 'Remove from favorites' : 'Save to favorites';
  });
  syncPlayerControls();
}

function openPlaylistPicker(track) {
  if (!track) return;
  const playlists = store.data.playlists;
  const { el, close } = openModal(`
    ${modalHead('Add to playlist', esc(track.title))}
    <div class="playlist-pick" id="playlist-pick">
      ${
        playlists.length
          ? playlists
              .map(
                (playlist) => `
        <button class="playlist-pick-row" data-pick="${esc(playlist.id)}">
          <span class="pl-dot">${icon('music')}</span>
          <span style="flex:1;min-width:0">
            <span style="display:block;font-size:12.5px;font-weight:500">${esc(playlist.name)}</span>
            <span style="display:block;font-size:10.5px;color:var(--muted)">${playlist.tracks.length} ${playlist.tracks.length === 1 ? 'track' : 'tracks'}</span>
          </span>
          ${icon('plus')}
        </button>`
              )
              .join('')
          : `<div class="panel-empty">${icon('library')}<b>No playlists yet</b><span>Create one below and it stays on this device.</span></div>`
      }
    </div>
    <form id="new-playlist-form" style="display:flex;gap:8px;margin-top:14px">
      <input class="input" id="new-playlist-name" placeholder="New playlist name" maxlength="40" />
      <button class="btn btn-soft" type="submit">${icon('plus')}</button>
    </form>
  `);

  el.querySelector('#playlist-pick').addEventListener('click', (event) => {
    const button = event.target.closest('[data-pick]');
    if (!button) return;
    const playlist = store.playlist(button.dataset.pick);
    if (!playlist) return;
    const added = store.addToPlaylist(playlist.id, track);
    toast(added ? `Added to “${playlist.name}”` : 'Already in that playlist');
    close();
    if (state.view === 'library') refreshView();
  });

  el.querySelector('#new-playlist-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = el.querySelector('#new-playlist-name');
    const playlist = store.createPlaylist(input.value);
    store.addToPlaylist(playlist.id, track);
    toast(`Added to “${playlist.name}”`);
    close();
    if (state.view === 'library') refreshView();
  });
}

/* ================================================================
   Drawer
   ================================================================ */

function setDrawer(open) {
  state.drawerOpen = open;
  $('#drawer').classList.toggle('open', open);
  $('#drawer-scrim').classList.toggle('show', open);
  if (open) renderDrawer();
}

function openQueueDrawer() {
  setDrawer(!state.drawerOpen);
}

function renderDrawer() {
  if (!state.drawerOpen) return;
  const drawer = $('#drawer');
  const room = activeRoom();
  const queue = room ? room.queue : state.solo.queue;
  const current = room ? room.currentTrack : state.solo.queue[state.solo.index];
  // A solo queue holds the playing song too. It goes under "Now playing" only,
  // so "Up next" lists the songs that are still to come.
  const upcoming = queue
    .map((track, index) => ({ track, index }))
    .filter((entry) => room || entry.index !== state.solo.index);
  const rows = [];

  if (current) {
    rows.push(`<div class="drawer-section-label">Now playing</div>`);
    rows.push(drawerRow(current, { playing: true, index: -1 }));
  }
  rows.push(`<div class="drawer-section-label">Up next${upcoming.length ? ` · ${upcoming.length}` : ''}</div>`);
  if (!upcoming.length) {
    rows.push(`
      <div class="panel-empty">
        ${icon('queue')}
        <b>Queue is empty</b>
        <span>${
          room
            ? 'Add songs from the room panel.'
            : current
              ? 'Nothing else is queued. Hit the plus icon on a song.'
              : 'Search for something and hit the plus icon.'
        }</span>
      </div>`);
  } else {
    upcoming.forEach(({ track, index }) => rows.push(drawerRow(track, { index })));
  }

  drawer.innerHTML = `
    <div class="drawer-head">
      <div class="drawer-titles">
        <div class="drawer-title">Queue</div>
        <div class="drawer-sub">${room ? `Room ${esc(room.code)} · shared queue` : 'Local playback'}</div>
      </div>
      <button class="icon-btn" data-drawer-close title="Close">${icon('close')}</button>
    </div>
    <div class="drawer-body">${rows.join('')}</div>
  `;
}

function drawerRow(track, { index = -1, playing = false } = {}) {
  const room = activeRoom();
  return `
    <div class="queue-row ${playing ? 'playing' : ''}">
      <span class="queue-index">${playing ? icon('volume-low') : index + 1}</span>
      <div class="q-art">${track.thumbnail ? `<img src="${esc(track.thumbnail)}" alt="" style="width:100%;height:100%;object-fit:cover" />` : ''}</div>
      <div class="q-meta">
        <div class="q-title">${esc(track.title)}</div>
        <div class="q-sub">${esc(track.author || 'YouTube')}</div>
      </div>
      <div style="display:flex;align-items:center">
        ${
          playing
            ? ''
            : `<button class="icon-btn" data-drawer-play="${index}" title="${room ? 'Play for everyone' : 'Play'}">${icon('play')}</button>`
        }
        ${
          room
            ? `<button class="icon-btn" data-drawer-remove="${index}" title="Remove from queue">${icon('close')}</button>`
            : `<button class="icon-btn" data-drawer-remove-solo="${index}" title="Remove from queue">${icon('close')}</button>`
        }
      </div>
    </div>
  `;
}

function bindDrawer() {
  $('#drawer').addEventListener('click', (event) => {
    if (event.target.closest('[data-drawer-close]')) {
      setDrawer(false);
      return;
    }
    const play = event.target.closest('[data-drawer-play]');
    if (play) {
      const room = activeRoom();
      const index = Number(play.dataset.drawerPlay);
      if (room) {
        if (!canControl()) return toast('The host locked playback controls.', 'error');
        roomAction({ type: 'play_from_queue', index });
      } else {
        const track = state.solo.queue[index];
        if (track) {
          state.solo.index = index;
          loadSoloCurrent();
        }
      }
      return;
    }
    const removeRoom = event.target.closest('[data-drawer-remove]');
    if (removeRoom) {
      if (!canControl()) return toast('The host locked playback controls.', 'error');
      roomAction({ type: 'remove_from_queue', index: Number(removeRoom.dataset.drawerRemove) });
      return;
    }
    const removeSolo = event.target.closest('[data-drawer-remove-solo]');
    if (removeSolo) {
      const index = Number(removeSolo.dataset.drawerRemoveSolo);
      state.solo.queue.splice(index, 1);
      if (state.solo.index >= state.solo.queue.length) state.solo.index = state.solo.queue.length - 1;
      if (!state.solo.queue.length) {
        player.pause();
        player.stop();
        renderPlayerBar(true);
      } else if (index === state.solo.index) {
        loadSoloCurrent();
      }
      renderDrawer();
      toast('Removed from queue');
    }
  });
}

/* ================================================================
   View events
   ================================================================ */

function bindViewEvents() {
  const view = $('#view');

  view.addEventListener('click', (event) => {
    const trackAction = event.target.closest('[data-track-action]');
    if (trackAction) {
      event.preventDefault();
      const track = getTrack(trackAction.dataset.trackId);
      if (!track) return;
      const action = trackAction.dataset.trackAction;
      const listId = trackAction.dataset.listId || '';
      if (action === 'play') {
        const room = activeRoom();
        const isCurrent = room
          ? room.currentTrack?.id === track.id
          : player.track?.id === track.id && player.source === 'solo';
        if (isCurrent) togglePlayback();
        else playTrack(track, listId);
      } else if (action === 'fav') {
        toggleFavorite(track);
      } else if (action === 'queue') {
        addToQueue(track);
      } else if (action === 'playlist') {
        openPlaylistPicker(track);
      } else if (action === 'download') {
        downloadTrack(track);
      }
      return;
    }

    const mood = event.target.closest('[data-mood-query]');
    if (mood) {
      navigate('search', { query: mood.dataset.moodQuery });
    }
  });

  view.addEventListener('pointerover', (event) => {
    const row = event.target.closest('[data-track-row], .top-result');
    if (!row) return;
    const id = row.dataset.trackRow || row.querySelector('[data-track-id]')?.dataset.trackId;
    if (!id || prewarmed.has(id)) return;
    clearTimeout(prewarmTimer);
    prewarmTimer = setTimeout(() => {
      prewarmed.add(id);
      api.media.prewarm(id);
    }, 220);
  });

  view.addEventListener('dblclick', (event) => {
    const row = event.target.closest('[data-track-row]');
    if (!row) return;
    const track = getTrack(row.dataset.trackRow);
    if (track) playTrack(track, row.dataset.listId || '');
  });

  view.addEventListener('click', (event) => {
    const playIndex = event.target.closest('[data-play-index]');
    if (!playIndex) return;
    const index = Number(playIndex.dataset.playIndex);
    if (!Number.isFinite(index)) return;
    const track = state.solo.queue[index];
    if (track) {
      state.solo.index = index;
      loadSoloCurrent();
    }
  });
}

function updatePlayingMarkers() {
  const current = displayedTrack();
  $$('[data-track-row]').forEach((row) => {
    row.classList.toggle('playing', row.dataset.trackRow === current?.id);
    const indexEl = row.querySelector('.index');
    if (indexEl) {
      if (row.dataset.trackRow === current?.id) {
        if (!indexEl.querySelector('.ic')) indexEl.innerHTML = icon('volume-low');
      } else {
        const rowIndex = Array.from(row.parentElement?.children || []).indexOf(row);
        indexEl.textContent = String(rowIndex + 1);
      }
    }
  });
}

function refreshIfHomeOrLibrary() {
  if (state.view === 'home' || state.view === 'library') refreshView();
}

/* ================================================================
   Modals + toasts
   ================================================================ */

function openModal(markup, { wide = false, onClose = null } = {}) {
  const root = $('#modal-root');
  const scrim = document.createElement('div');
  scrim.className = 'modal-scrim';
  scrim.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${markup}</div>`;
  root.appendChild(scrim);

  const entry = {
    scrim,
    el: scrim.querySelector('.modal'),
    onClose,
    close() {
      if (!scrim.isConnected) return;
      scrim.remove();
      const index = modalStack.indexOf(entry);
      if (index >= 0) modalStack.splice(index, 1);
      onClose?.();
    },
  };
  modalStack.push(entry);

  scrim.addEventListener('click', (event) => {
    if (event.target === scrim) entry.close();
  });

  const focusable = entry.el.querySelector('input, button');
  if (focusable) setTimeout(() => focusable.focus(), 60);
  return entry;
}

function closeModal() {
  const entry = modalStack[modalStack.length - 1];
  if (entry) entry.close();
}

/* ================================================================
   Updates
   ================================================================ */

let updateState = null;
let updateEl = null;
let updateDismissed = '';

function initUpdates() {
  if (!api.updates) return;
  updateDismissed = String(store.data.skippedUpdate || '');
  api.updates.onStatus(handleUpdateStatus);
  api.updates
    .status()
    .then(handleUpdateStatus)
    .catch(() => {});
}

function handleUpdateStatus(next) {
  if (!next || typeof next !== 'object') return;
  updateState = next;
  if (next.status === 'ready') updateDismissed = '';
  renderUpdatePop();
}

function mountUpdatePop() {
  if (updateEl) return updateEl;
  updateEl = document.createElement('div');
  updateEl.id = 'update-pop';
  updateEl.className = 'update-pop';
  updateEl.hidden = true;
  updateEl.innerHTML = `
    <div class="update-pop-scrim" data-update="later"></div>
    <section class="update-pop-card" role="dialog" aria-modal="true" aria-labelledby="update-title">
      <button class="icon-btn update-pop-close" data-update="later" title="Dismiss" aria-label="Dismiss">${icon('close')}</button>
      <span class="update-pop-kicker">${icon('bolt')} New version</span>
      <span class="update-pop-icon">${icon('download')}</span>
      <h2 class="update-pop-title" id="update-title"></h2>
      <div class="update-pop-sub" id="update-sub"></div>
      <p class="update-pop-text" id="update-text"></p>
      <div class="update-pop-progress" id="update-progress" hidden><span id="update-bar"></span></div>
      <div class="update-pop-actions">
        <button class="btn btn-ghost" data-update="later" id="update-later">Later</button>
        <button class="btn btn-primary" data-update="primary" id="update-primary">Download update</button>
      </div>
    </section>
  `;
  document.body.appendChild(updateEl);
  updateEl.addEventListener('click', onUpdateAction);
  return updateEl;
}

function renderUpdatePop() {
  if (!updateState) return;
  const next = updateState;
  const failed = next.status === 'error' && Boolean(next.version);
  const visible =
    next.status === 'available' || next.status === 'downloading' || next.status === 'ready' || failed;

  if (!visible) {
    if (updateEl) updateEl.hidden = true;
    return;
  }

  mountUpdatePop();
  if (next.status !== 'ready' && !failed && updateDismissed && updateDismissed === next.version) {
    updateEl.hidden = true;
    return;
  }
  updateEl.hidden = false;

  const title = updateEl.querySelector('#update-title');
  const sub = updateEl.querySelector('#update-sub');
  const text = updateEl.querySelector('#update-text');
  const progress = updateEl.querySelector('#update-progress');
  const bar = updateEl.querySelector('#update-bar');
  const later = updateEl.querySelector('#update-later');
  const primary = updateEl.querySelector('#update-primary');
  const android = api.platform === 'android';
  const label = `syncBeat ${next.version || ''}`.trim();

  if (next.status === 'downloading') {
    const percent = Math.min(100, Math.max(0, Math.round(Number(next.percent) || 0)));
    title.textContent = label;
    sub.textContent = `${percent}% downloaded`;
    text.textContent = android
      ? 'The new version downloads in the background. Keep listening — it is ready when the bar is full.'
      : 'The update downloads in the background. Keep listening — install it whenever you like.';
    progress.hidden = false;
    bar.style.width = `${percent}%`;
    later.textContent = 'Hide';
    primary.hidden = true;
    return;
  }

  progress.hidden = true;
  primary.hidden = false;

  if (next.status === 'ready') {
    title.textContent = `${label} is ready`;
    sub.textContent = android ? 'Update downloaded' : 'Restart to install';
    text.textContent = android
      ? 'Tap Install update. If Android asks, allow syncBeat to install apps, then the installer opens by itself.'
      : 'The new version is downloaded. Restart now, or it installs the next time you close syncBeat.';
    later.textContent = 'Not now';
    primary.textContent = android ? 'Install update' : 'Restart & update';
    return;
  }

  if (failed) {
    title.textContent = 'Update failed';
    sub.textContent = next.error || 'Could not download the update';
    text.textContent = 'Check your connection, then try again.';
    later.textContent = 'Later';
    primary.textContent = 'Try again';
    return;
  }

  title.textContent = label;
  sub.textContent = next.portable ? 'Portable build' : android ? 'New version · Android' : 'New version · Windows';
  text.textContent =
    next.notes ||
    (android
      ? 'A newer build is ready. Download it here and keep your rooms, playlists and settings.'
      : 'A newer build is on the update server. Download it now — it installs the next time syncBeat restarts.');
  later.textContent = 'Later';
  primary.textContent = next.portable ? 'Open download page' : 'Download update';
}

async function onUpdateAction(event) {
  const action = event.target.closest('[data-update]')?.dataset.update;
  if (!action || !updateState) return;

  if (action === 'later') {
    updateDismissed = updateState.version || '';
    store.set({ skippedUpdate: updateDismissed });
    if (updateEl) updateEl.hidden = true;
    return;
  }

  if (!api.updates) return;
  if (updateState.status === 'ready') {
    api.updates.install();
    return;
  }
  if (updateState.portable) {
    api.updates.openDownload();
    return;
  }

  const result = await api.updates.download();
  if (result?.status === 'error') toast(result.error || 'Could not download the update', 'error');
}

const recentToasts = new Map();

function toast(message, type = 'info') {
  if (!message) return;
  // The same message in a row means one problem, not five. A repeated error
  // must not build a stack of cards in the corner.
  const now = Date.now();
  if (now - (recentToasts.get(message) || 0) < 4000) return;
  recentToasts.set(message, now);
  if (recentToasts.size > 40) {
    for (const [key, at] of recentToasts) if (now - at > 60000) recentToasts.delete(key);
  }
  const container = $('#toasts');
  while (container.children.length >= 3) container.firstElementChild.remove();
  const element = document.createElement('div');
  element.className = `toast ${type === 'error' ? 'error' : ''}`;
  element.innerHTML = `${icon(type === 'error' ? 'close' : 'check')}<span>${esc(message)}</span>`;
  container.appendChild(element);
  setTimeout(() => {
    element.classList.add('leaving');
    setTimeout(() => element.remove(), 260);
  }, 3200);
}

function askName(title = 'What should we call you?') {
  return new Promise((resolve) => {
    let finished = false;
    const finish = (value) => {
      if (finished) return;
      finished = true;
      resolve(value);
    };
    const { el, close } = openModal(
      `
      ${modalHead(title, 'This is the name everyone sees when you join a room.')}
      <form id="name-form">
        <div class="field">
          <label>Display name</label>
          <input class="input" id="name-input" maxlength="24" placeholder="e.g. Aarav" value="${esc(store.data.name)}" autocomplete="off" />
        </div>
        <div class="modal-actions">
          <button class="btn btn-primary" type="submit">${icon('arrow-right')} Continue</button>
        </div>
      </form>
      `,
      { onClose: () => finish(null) }
    );
    const input = el.querySelector('#name-input');
    input.focus();
    input.select();
    el.querySelector('#name-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) {
        input.focus();
        return;
      }
      store.set({ name: value });
      updateShell();
      finish(value);
      close();
    });
  });
}

async function ensureName() {
  if (String(store.data.name || '').trim()) return store.data.name.trim();
  return askName('First, your name');
}

async function openCreateRoom() {
  if (activeRoom()) return navigate('room');
  const name = store.data.name || '';
  const { el, close } = openModal(`
    ${modalHead('Start a *room*', 'Everyone who joins hears the exact same second.')}
    <form id="create-form">
      <div class="field">
        <label>Your name</label>
        <input class="input" id="create-name" maxlength="24" placeholder="Your name" value="${esc(name)}" autocomplete="off" />
      </div>
      <div class="field">
        <label>Room PIN — optional</label>
        <input class="input" id="create-pin" maxlength="12" placeholder="Leave empty for an open room" autocomplete="off" />
        <div class="field-hint">Add a PIN to keep the room private. Share it with your friends.</div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-close>Cancel</button>
        <button class="btn btn-primary" type="submit">${icon('plus')} Create room</button>
      </div>
    </form>
  `);
  el.querySelector('#create-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const nameInput = el.querySelector('#create-name');
    const value = nameInput.value.trim() || 'Listener';
    store.set({ name: value });
    updateShell();
    const pin = el.querySelector('#create-pin').value.trim();
    close();
    startRoom(pin);
  });
}

async function openJoinRoom(prefill = '') {
  const name = store.data.name || '';
  const { el, close } = openModal(`
    ${modalHead('Join a *room*', 'Paste an invite link or type the 6-character code.')}
    <form id="join-form">
      <div class="field">
        <label>Your name</label>
        <input class="input" id="join-name" maxlength="24" placeholder="Your name" value="${esc(name)}" autocomplete="off" />
      </div>
      <div class="field">
        <label>Room code</label>
        <input class="input code" id="join-code" maxlength="80" placeholder="ABC123" value="${esc(prefill)}" autocomplete="off" spellcheck="false" />
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-close>Cancel</button>
        <button class="btn btn-primary" type="submit">${icon('arrow-right')} Join room</button>
      </div>
    </form>
  `);
  const codeInput = el.querySelector('#join-code');
  if (prefill) codeInput.focus();
  el.querySelector('#join-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = el.querySelector('#join-name').value.trim() || 'Listener';
    if (!String(codeInput.value || '').trim()) {
      codeInput.focus();
      return;
    }
    store.set({ name: value });
    updateShell();
    close();
    joinRoom(codeInput.value);
  });
}

function parseJoinTarget(raw) {
  const text = String(raw || '').trim();
  let code = text;
  let server = '';
  try {
    const url = new URL(text);
    if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) {
      const secure = url.protocol === 'https:' || url.protocol === 'wss:';
      server = `${secure ? 'https:' : 'http:'}//${url.host}`;
      code = url.searchParams.get('room') || '';
    }
  } catch {
    const match = text.match(/[?&]room=([^&\s]+)/i);
    if (match) code = decodeURIComponent(match[1]);
  }
  return { code: cleanCodeInput(code), server: server.replace(/\/$/, '') };
}

function cleanCodeInput(raw) {
  let value = String(raw || '').trim();
  if (!value) return '';
  const match = value.match(/[?&]room=([^&\s]+)/i);
  if (match) value = decodeURIComponent(match[1]);
  value = value.replace(/\s+/g, '');
  const direct = value.match(/^[a-zA-Z0-9]{4,8}$/);
  if (direct) return direct[0].toUpperCase();
  return value.slice(0, 8).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function startRoom(pin = '') {
  const name = (await ensureName()) || 'Listener';
  state.room = null;
  state.pendingJoin = { mode: 'create' };
  navigate('room');
  try {
    const result = await api.room.create({
      name,
      pin,
      server: store.data.serverUrl || '',
    });
    if (!result?.ok) {
      state.pendingJoin = null;
      updateShell();
      if (state.view === 'room') roomView.updateRoom();
    }
  } catch (error) {
    state.pendingJoin = null;
    toast(String(error?.message || 'Could not create a room.'), 'error');
    updateShell();
    if (state.view === 'room') roomView.updateRoom();
  }
}

async function joinRoom(input, { pin = '' } = {}) {
  const target = parseJoinTarget(input);
  if (!target.code) return toast('Enter a valid room code or invite link.', 'error');
  if (target.code.length < 4) return toast('Room codes are 6 characters long.', 'error');
  const name = (await ensureName()) || 'Listener';
  state.room = null;
  state.pendingJoin = { mode: 'join', code: target.code };
  navigate('room');
  try {
    const result = await api.room.join({
      code: target.code,
      name,
      pin,
      server: target.server || store.data.serverUrl || '',
    });
    if (!result?.ok) {
      state.pendingJoin = null;
      updateShell();
      if (state.view === 'room') roomView.updateRoom();
    }
  } catch (error) {
    state.pendingJoin = null;
    toast(String(error?.message || 'Could not join that room.'), 'error');
    updateShell();
    if (state.view === 'room') roomView.updateRoom();
  }
}

function leaveRoom() {
  const room = activeRoom();
  if (!room) {
    navigate('home');
    return;
  }
  const { el, close } = openModal(`
    ${modalHead('Leave the room?', `You will stop hearing what room ${esc(room.code)} is playing.`)}
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close>Stay</button>
      <button class="btn btn-danger" id="confirm-leave">${icon('logout')} Leave room</button>
    </div>
  `);
  el.querySelector('#confirm-leave').addEventListener('click', () => {
    close();
    api.room.leave();
    state.room = null;
    state.pendingJoin = null;
    player.pause();
    if (player.source === 'room') player.stop();
    player.setPitchSafe(1);
    playerBarSignature = null;
    navigate('home');
    updateShell();
    renderPlayerBar(true);
    toast('Left the room');
  });
}

function openPinModal(payload) {
  const code = state.pendingJoin?.code || state.room?.code || '';
  if (pinModalOpen) {
    const error = $('#pin-error');
    if (error && payload?.message) error.textContent = payload.message;
    const input = $('#pin-input');
    if (input) {
      input.value = '';
      input.focus();
    }
    return;
  }
  pinModalOpen = true;
  const { el, close } = openModal(
    `
    ${modalHead('This room is pin-locked', `Enter the PIN to join room ${esc(code)}.`)}
    <form id="pin-form">
      <div class="field">
        <label>Room PIN</label>
        <input class="input code" id="pin-input" maxlength="12" placeholder="••••" inputmode="numeric" autocomplete="off" />
      </div>
      <div class="field-hint" id="pin-error" style="color:#d93a2b;min-height:15px">${payload?.message ? esc(payload.message) : ''}</div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" id="pin-cancel">Cancel</button>
        <button class="btn btn-primary" type="submit">${icon('unlock')} Unlock</button>
      </div>
    </form>
  `,
    {
      onClose: () => {
        pinModalOpen = false;
      },
    }
  );
  el.querySelector('#pin-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const pin = el.querySelector('#pin-input').value.trim();
    if (!pin) return;
    api.room.submitPin(pin);
  });
  el.querySelector('#pin-cancel').addEventListener('click', () => {
    close();
    pinModalOpen = false;
    api.room.leave();
    state.pendingJoin = null;
    navigate('home');
  });
}

function closePinModal() {
  if (!pinModalOpen) return;
  const entry = modalStack[modalStack.length - 1];
  pinModalOpen = false;
  entry?.close();
}

async function openInvite() {
  const room = activeRoom();
  if (!room) return;
  const server = String(
    state.room?.server || ctx.appInfo?.defaultServer || ''
  ).replace(/\/+$/, '');
  const link = server ? `${server}/?room=${room.code}` : '';
  const { el } = openModal(
    `
    ${modalHead('Invite your *people*', 'Share the link or code. They can join from anywhere in the world, in seconds.')}
    <div class="invite-card">
      <div class="qr-box" id="invite-qr"><div class="qr-placeholder"></div></div>
      <div style="min-width:0">
        <div class="invite-code">${esc(room.code)}</div>
        <div class="invite-sub">${room.hasPin ? 'PIN protected · share the PIN separately.' : 'Open room · no PIN required.'}<br/>Everyone hears the same beat.</div>
        <div class="copy-row">
          <button class="btn btn-soft btn-sm" data-copy="${esc(room.code)}">${icon('copy')} Copy code</button>
          ${link ? `<button class="btn btn-soft btn-sm" data-copy="${esc(link)}">${icon('link')} Copy link</button>` : ''}
        </div>
      </div>
    </div>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close>Done</button>
    </div>
  `,
    { wide: true }
  );

  el.addEventListener('click', async (event) => {
    const copy = event.target.closest('[data-copy]');
    if (!copy) return;
    try {
      await navigator.clipboard.writeText(copy.dataset.copy);
      toast('Copied to clipboard');
    } catch {
      toast('Could not copy. Select the code manually.', 'error');
    }
  });

  const qr = link ? await api.qr(link) : null;
  const box = el.querySelector('#invite-qr');
  if (box) {
    box.innerHTML = qr
      ? `<img src="${qr}" alt="QR code to join room ${esc(room.code)}" />`
      : `<div style="font-size:11px;color:#222;text-align:center">QR unavailable</div>`;
  }
}

function bindKeyboard() {
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (modalStack.length) {
        closeModal();
        return;
      }
      if (state.drawerOpen) setDrawer(false);
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      navigate('search', { focus: true });
      return;
    }

    if (event.ctrlKey && event.key === 'ArrowRight') {
      event.preventDefault();
      nextTrack();
      return;
    }

    if (event.ctrlKey && event.key === 'ArrowLeft') {
      event.preventDefault();
      previousTrack();
      return;
    }

    if (event.code === 'Space' && !isTypingTarget(event.target) && !modalStack.length) {
      event.preventDefault();
      togglePlayback();
    }
  });
}

/* ================================================================
   Start
   ================================================================ */

// The loopback origin changes on every launch, so restore the saved store
// from the main process before the first render.
store.hydrate().finally(boot);

// Debug handle for automated smoke tests (?debug=1). Never used by the UI.
if (new URLSearchParams(location.search).has('debug')) {
  window.__syncbeat = { state, player, navigate, ctx, store };
}


/* ----------------------------------------------------------------
   Web app glue
   ---------------------------------------------------------------- */

window.__syncbeat = { state, player, navigate, ctx, store };

window.addEventListener('syncbeat:join', (event) => {
  const target = event.detail?.url || event.detail?.code || '';
  if (!target) return;
  const current = activeRoom();
  const code = String(target).toUpperCase();
  if (current && String(current.code || '').toUpperCase() === code) {
    if (state.view !== 'room') navigate('room');
    return;
  }
  joinRoom(target);
});
