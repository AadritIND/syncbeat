import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { store } from './store.js';
import { Player } from './player.js';
import { attachListeningTracker } from './listening.js';
import { usePlayerSnapshot, useStoreData } from './hooks.js';
import { art, clamp, cleanAvatar, cleanUsername, parseJoinTarget } from './util.js';
import { useFriends } from './friends.js';

export const api = window.syncbeat;
export const player = new Player();

const PREWARM_DELAY = 80;

export function useSyncBeat() {
  const storeData = useStoreData();
  const storeVersion = store.getVersion();
  const playerState = usePlayerSnapshot(player);

  const [nav, setNav] = useState({ view: 'home', options: {}, key: 0 });
  const [roomSnap, setRoomSnap] = useState(null);
  const [roomStatus, setRoomStatus] = useState(null);
  const [pendingJoin, setPendingJoin] = useState(null);
  const [pinError, setPinError] = useState('');
  const [appInfo, setAppInfo] = useState({ version: '2.0.0', platform: 'win32' });
  const [offlineTracks, setOfflineTracks] = useState(() => new Map());
  const [offlineBusy, setOfflineBusy] = useState(() => new Set());
  const [modals, setModals] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [queueOpen, setQueueOpen] = useState(false);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [soloVersion, setSoloVersion] = useState(0);
  const [updateState, setUpdateState] = useState(null);
  const [updateDismissed, setUpdateDismissed] = useState(storeData.skippedUpdate || '');

  const soloRef = useRef({
    queue: [],
    index: -1,
    shuffle: Boolean(store.data.shuffle),
    repeat: store.data.repeat === 'one' ? 'all' : store.data.repeat || 'off',
  });
  const roomRef = useRef(null);
  const navRef = useRef(nav);
  const modalsRef = useRef(modals);
  const queueOpenRef = useRef(queueOpen);
  const radioRef = useRef({ busy: false, seq: 0 });
  const brokenSkipsRef = useRef(0);
  const lastNoticeRef = useRef({ message: '', at: 0 });
  const recentToastsRef = useRef(new Map());
  const toastIdRef = useRef(0);
  const modalIdRef = useRef(0);
  const prewarmRef = useRef({ seen: new Map(), timer: null });
  const playerErrorRef = useRef({ lastTrack: null, timer: null, retryCount: 0 });
  const nameResolverRef = useRef(null);
  const actionsRef = useRef({});
  const lastOfflineProgressRef = useRef(new Map());

  navRef.current = nav;
  modalsRef.current = modals;
  queueOpenRef.current = queueOpen;

  const bumpSolo = useCallback(() => setSoloVersion((value) => value + 1), []);

  /* ------------------------------------------------------------------ */
  /* Toasts                                                              */
  /* ------------------------------------------------------------------ */

  const toast = useCallback((message, type = 'info') => {
    if (!message) return;
    const now = Date.now();
    if (now - (recentToastsRef.current.get(message) || 0) < 4000) return;
    recentToastsRef.current.set(message, now);
    if (recentToastsRef.current.size > 40) {
      for (const [key, at] of recentToastsRef.current) {
        if (now - at > 60000) recentToastsRef.current.delete(key);
      }
    }
    const id = `toast_${++toastIdRef.current}`;
    setToasts((previous) => [...previous.slice(-2), { id, message, type }]);
    setTimeout(() => {
      setToasts((previous) => previous.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  /* ------------------------------------------------------------------ */
  /* Modals                                                              */
  /* ------------------------------------------------------------------ */

  const openModal = useCallback((type, props = {}) => {
    const id = ++modalIdRef.current;
    setModals((previous) => [...previous, { id, type, props }]);
    return id;
  }, []);

  const closeModal = useCallback((id) => {
    setModals((previous) => (id == null ? previous.slice(0, -1) : previous.filter((item) => item.id !== id)));
  }, []);

  const closeModalsOfType = useCallback((type) => {
    setModals((previous) => previous.filter((item) => item.type !== type));
  }, []);

  const navigate = useCallback((view, options = {}) => {
    setNav((previous) => ({ view, options, key: previous.key + 1 }));
  }, []);

  const friends = useFriends({
    api,
    appInfo,
    store,
    storeData,
    storeVersion,
    player,
    playerState,
    toast,
  });

  /* ------------------------------------------------------------------ */
  /* Room clock + playback sync                                          */
  /* ------------------------------------------------------------------ */

  function activeRoom() {
    return roomRef.current?.room || null;
  }

  function expectedPosition(snapshot = roomRef.current) {
    const room = snapshot?.room;
    if (!room?.currentTrack) return 0;
    if (!room.isPlaying) return Number(room.position) || 0;
    const offset = Number(snapshot?.clockOffset) || 0;
    const elapsed = (Date.now() + offset - Number(room.updatedAt || 0)) / 1000;
    const position = (Number(room.position) || 0) + Math.max(0, elapsed);
    const duration = Number(room.currentTrack.durationSec) || 0;
    return duration > 0 ? Math.min(position, duration) : position;
  }

  function loadRoomTrack(snapshot) {
    clearTimeout(playerErrorRef.current.timer);
    playerErrorRef.current.timer = null;
    const room = snapshot?.room;
    if (!room?.currentTrack) return;
    player.load(room.currentTrack, {
      startAt: expectedPosition(snapshot),
      autoplay: Boolean(room.isPlaying),
      source: 'room',
    });
  }

  function applyRoomTransport(snapshot) {
    const room = snapshot?.room;
    if (!room?.currentTrack) return;
    const position = expectedPosition(snapshot);
    if (room.isPlaying) {
      if (!player.playing) player.play();
      if (!player.loading && Math.abs(player.getPosition() - position) > 1.6) player.seek(position);
    } else {
      if (player.playing) player.pause();
      if (!player.loading && Math.abs(player.getPosition() - position) > 0.35) player.seek(position);
    }
  }

  function syncRoomPlayback(snapshot) {
    const room = snapshot?.room;
    if (!room) {
      clearTimeout(playerErrorRef.current.timer);
      playerErrorRef.current.timer = null;
      playerErrorRef.current.retryCount = 0;
      playerErrorRef.current.lastTrack = null;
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
      if (playerErrorRef.current.lastTrack !== track.id) {
        playerErrorRef.current.retryCount = 0;
        playerErrorRef.current.lastTrack = null;
      }
      loadRoomTrack(snapshot);
      return;
    }
    applyRoomTransport(snapshot);
  }

  function roomAction(payload) {
    if (!payload) return;
    api.room.action(payload).catch(() => {});
  }

  function isHost() {
    const snapshot = roomRef.current;
    const room = snapshot?.room;
    if (!room) return false;
    return room.hostClientId === snapshot?.selfId;
  }

  function canControl() {
    const room = activeRoom();
    if (!room) return true;
    return !room.hostOnlyControls || isHost();
  }

  function driftLoop() {
    const snapshot = roomRef.current;
    const room = snapshot?.room;
    if (!room?.currentTrack) {
      player.setPitchSafe(1);
      return;
    }
    if (!room.isPlaying || player.source !== 'room' || player.loading || player.buffered) {
      if (!room.isPlaying) player.setPitchSafe(1);
      return;
    }
    const target = expectedPosition(snapshot);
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

  /* ------------------------------------------------------------------ */
  /* Solo queue + radio                                                  */
  /* ------------------------------------------------------------------ */

  function updateSoloQueue() {
    player.setSoloQueue?.(soloRef.current);
    bumpSolo();
  }

  function loadSoloCurrent() {
    const solo = soloRef.current;
    const track = solo.queue[solo.index];
    if (!track) return;
    player.load(track, { source: 'solo', autoplay: true, startAt: 0, solo });
    store.addHistory(track);
    bumpSolo();
    // Warm the next song while this one plays, so queue changes start fast.
    const next = solo.queue.length > 1 ? solo.queue[(solo.index + 1) % solo.queue.length] : null;
    if (next?.id && next.id !== track.id) prewarmTrack(next.id);
  }

  function playSolo(track, list) {
    const queue = Array.isArray(list) && list.length ? [...list] : [track];
    let index = queue.findIndex((item) => item.id === track.id);
    if (index < 0) {
      queue.unshift(track);
      index = 0;
    }
    const solo = soloRef.current;
    solo.queue = queue;
    solo.index = index;
    bumpSolo();
    loadSoloCurrent();
  }

  async function fillRadioQueue(seed) {
    if (!seed?.id || radioRef.current.busy) return 0;
    const related = api.autoplay?.related;
    if (!related) return 0;

    const queueRef = soloRef.current.queue;
    radioRef.current.busy = true;
    const seq = ++radioRef.current.seq;
    try {
      const result = await related(seed.id, seed.title || '');
      if (seq !== radioRef.current.seq || soloRef.current.queue !== queueRef) return 0;
      const tracks = Array.isArray(result?.results) ? result.results : [];
      const known = new Set(queueRef.map((item) => item.id));
      known.add(player.track?.id);
      const fresh = tracks.filter((item) => item?.id && !known.has(item.id)).slice(0, 20);
      if (!fresh.length) return 0;
      queueRef.push(...fresh);
      updateSoloQueue();
      return fresh.length;
    } catch {
      return 0;
    } finally {
      if (seq === radioRef.current.seq) radioRef.current.busy = false;
    }
  }

  async function extendRadioQueue(seed) {
    if (!seed?.id || radioRef.current.busy) {
      player.pause();
      return;
    }
    const queueRef = soloRef.current.queue;
    const startedAt = soloRef.current.index;
    const wasEmpty = !queueRef.length;
    const added = await fillRadioQueue(seed);
    if (!added) {
      if (wasEmpty) player.pause();
      return;
    }
    if (soloRef.current.queue !== queueRef) return;
    if (!wasEmpty && soloRef.current.index !== startedAt) return;
    const next = wasEmpty ? 0 : startedAt;
    if (next >= soloRef.current.queue.length) return;
    soloRef.current.index = next;
    bumpSolo();
    loadSoloCurrent();
  }

  function soloSongEnded() {
    const solo = soloRef.current;
    const queue = solo.queue;
    if (!queue.length) return;
    if (solo.repeat === 'one') {
      player.seek(0);
      player.play();
      return;
    }
    const index = clamp(solo.index, 0, queue.length - 1);
    const finished = queue[index] || player.track;
    queue.splice(index, 1);
    bumpSolo();

    if (!queue.length) {
      solo.index = 0;
      extendRadioQueue(finished);
      return;
    }

    let next = index;
    if (next >= queue.length) {
      if (solo.repeat !== 'all') {
        solo.index = queue.length;
        extendRadioQueue(finished);
        return;
      }
      next = 0;
    }
    if (solo.shuffle && queue.length > 1) {
      next = Math.floor(Math.random() * queue.length);
    }
    solo.index = next;
    loadSoloCurrent();
  }

  function soloNext(auto = false) {
    const solo = soloRef.current;
    const queue = solo.queue;
    if (!queue.length) return;
    if (auto && solo.repeat === 'one') {
      player.seek(0);
      player.play();
      return;
    }
    let next = solo.index + 1;
    if (next >= queue.length) {
      if (solo.repeat === 'all' || !auto) next = 0;
      else {
        extendRadioQueue(queue[queue.length - 1] || player.track);
        return;
      }
    }
    if (solo.shuffle && queue.length > 1) {
      let candidate = next;
      for (let attempt = 0; attempt < 8 && candidate === solo.index; attempt += 1) {
        candidate = Math.floor(Math.random() * queue.length);
      }
      next = candidate;
    }
    solo.index = next;
    loadSoloCurrent();
  }

  function soloPrevious() {
    if (player.getPosition() > 3) {
      player.seek(0);
      return;
    }
    const solo = soloRef.current;
    if (!solo.queue.length) return;
    let previous = solo.index - 1;
    if (previous < 0) previous = solo.queue.length - 1;
    solo.index = previous;
    loadSoloCurrent();
  }

  function skipBrokenTrack() {
    const solo = soloRef.current;
    if (solo.queue.length < 2) return;
    solo.index = (solo.index + 1) % solo.queue.length;
    loadSoloCurrent();
  }

  function roomPlayTrack(track) {
    if (!canControl()) return toast('The host locked playback controls.', 'error');
    roomAction({ type: 'play_track', track });
  }

  function playTrack(track, list) {
    if (!track) return;
    if (activeRoom()) {
      roomPlayTrack(track);
      return;
    }
    const hasList = Array.isArray(list) && list.length > 0;
    playSolo(track, hasList ? list : null);
    if (!hasList) fillRadioQueue(track);
  }

  function playOrToggle(track, list) {
    if (!track) return;
    const room = activeRoom();
    const isCurrent = room
      ? room.currentTrack?.id === track.id
      : player.track?.id === track.id && player.source === 'solo';
    if (isCurrent) togglePlayback();
    else playTrack(track, list);
  }

  function playShuffled(tracks) {
    if (!Array.isArray(tracks) || !tracks.length) return;
    if (activeRoom()) {
      roomPlayTrack(tracks[0]);
      return;
    }
    const copy = [...tracks];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swap = Math.floor(Math.random() * (index + 1));
      [copy[index], copy[swap]] = [copy[swap], copy[index]];
    }
    soloRef.current.shuffle = true;
    store.set({ shuffle: true });
    playSolo(copy[0], copy);
  }

  function nextTrack() {
    if (activeRoom()) {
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
      const position = expectedPosition(roomRef.current);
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

  function addToQueue(track) {
    if (!track) return;
    if (activeRoom()) {
      if (!canControl()) return toast('The host locked playback controls.', 'error');
      roomAction({ type: 'add_to_queue', track });
      toast('Added to the room queue');
      return;
    }
    const solo = soloRef.current;
    solo.queue.push(track);
    if (solo.index < 0) solo.index = 0;
    updateSoloQueue();
    toast('Added to your queue');
  }

  function removeFromSoloQueue(index) {
    const solo = soloRef.current;
    if (!Number.isInteger(index) || index < 0 || index >= solo.queue.length) return;
    const wasCurrent = index === solo.index;
    solo.queue.splice(index, 1);
    if (!solo.queue.length) {
      solo.index = -1;
      player.pause();
      player.stop();
      bumpSolo();
      toast('Removed from queue');
      return;
    }
    if (index < solo.index) solo.index -= 1;
    if (solo.index >= solo.queue.length) solo.index = solo.queue.length - 1;
    if (wasCurrent) loadSoloCurrent();
    else updateSoloQueue();
    toast('Removed from queue');
  }

  function playQueueIndex(index) {
    if (activeRoom()) {
      if (!canControl()) return toast('The host locked playback controls.', 'error');
      roomAction({ type: 'play_from_queue', index });
      return;
    }
    const solo = soloRef.current;
    if (!solo.queue[index]) return;
    solo.index = index;
    bumpSolo();
    loadSoloCurrent();
  }

  function removeRoomQueueIndex(index) {
    if (!canControl()) return toast('The host locked playback controls.', 'error');
    roomAction({ type: 'remove_from_queue', index });
  }

  function reorderRoomQueue(oldIndex, newIndex) {
    if (!canControl()) return toast('The host locked playback controls.', 'error');
    roomAction({ type: 'reorder_queue', oldIndex, newIndex });
  }

  function reorderSoloQueue(oldIndex, newIndex) {
    const solo = soloRef.current;
    const length = solo.queue.length;
    if (!Number.isInteger(oldIndex) || !Number.isInteger(newIndex)) return;
    if (oldIndex < 0 || oldIndex >= length || newIndex < 0 || newIndex >= length || oldIndex === newIndex) return;
    const [moved] = solo.queue.splice(oldIndex, 1);
    solo.queue.splice(newIndex, 0, moved);
    if (solo.index === oldIndex) solo.index = newIndex;
    else if (oldIndex < solo.index && newIndex >= solo.index) solo.index -= 1;
    else if (oldIndex > solo.index && newIndex <= solo.index) solo.index += 1;
    updateSoloQueue();
    toast('Queue reordered');
  }

  function setShuffle(next) {
    soloRef.current.shuffle = next;
    store.set({ shuffle: next });
    updateSoloQueue();
    toast(next ? 'Shuffle on' : 'Shuffle off');
  }

  function setRepeat(next) {
    soloRef.current.repeat = next;
    store.set({ repeat: next });
    updateSoloQueue();
    toast(`Repeat: ${next === 'off' ? 'off' : next === 'all' ? 'queue' : 'track'}`);
  }

  function toggleQueue() {
    setQueueOpen((open) => !open);
  }

  function openNowPlaying() {
    setNowPlayingOpen(true);
  }

  function closeNowPlaying() {
    setNowPlayingOpen(false);
  }

  /* ------------------------------------------------------------------ */
  /* Favorites + playlists + offline                                     */
  /* ------------------------------------------------------------------ */

  function toggleFavorite(track) {
    if (!track?.id) return;
    const added = store.toggleFavorite(track);
    toast(added ? 'Saved to likes' : 'Removed from likes');
  }

  function likeTrack(track) {
    if (!track?.id) return;
    if (store.isFavorite(track.id)) {
      toast('Already in liked songs');
      return;
    }
    store.toggleFavorite(track);
    toast('Saved to likes');
  }

  function openPlaylistPicker(track) {
    if (!track) return;
    openModal('playlist-picker', { track });
  }

  function prewarmTrack(trackId, immediate = false) {
    if (!trackId || offlineTracks.has(trackId) || player.track?.id === trackId) return;
    const { seen } = prewarmRef.current;
    if (seen.get(trackId) > Date.now()) return;
    clearTimeout(prewarmRef.current.timer);
    const warm = () => {
      if (player.track?.id === trackId) return;
      seen.delete(trackId);
      seen.set(trackId, Date.now() + 30000);
      if (seen.size > 48) seen.delete(seen.keys().next().value);
      api.media?.prewarm?.(trackId);
    };
    if (immediate) warm();
    else prewarmRef.current.timer = setTimeout(warm, PREWARM_DELAY);
  }

  async function loadOfflineTracks() {
    const bridge = api.offline;
    if (!bridge?.list) return [];
    try {
      const tracks = await bridge.list();
      const next = new Map();
      for (const track of tracks || []) {
        if (track?.id) next.set(track.id, track);
      }
      setOfflineTracks(next);
      return [...next.values()];
    } catch {
      return [];
    }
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
        setOfflineTracks((previous) => {
          const next = new Map(previous);
          next.delete(track.id);
          return next;
        });
        toast('Download removed');
      } catch {
        toast('Could not remove the download. Try again.', 'error');
      }
      return;
    }

    setOfflineBusy((previous) => new Set(previous).add(track.id));
    try {
      const entry = await bridge.download(track);
      setOfflineTracks((previous) => {
        const next = new Map(previous);
        next.set(track.id, { ...track, ...(entry || {}), id: track.id });
        return next;
      });
      toast('Saved for offline listening');
    } catch (error) {
      const message = String(error?.message || 'Could not download this track.')
        .replace(/^Error invoking remote method '[^']+':\s*/, '')
        .replace(/^Error:\s*/, '');
      toast(message || 'Could not download this track.', 'error');
    } finally {
      setOfflineBusy((previous) => {
        const next = new Set(previous);
        next.delete(track.id);
        return next;
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Room creation / joining / invites                                   */
  /* ------------------------------------------------------------------ */

  function requestName(title = 'What should we call you?') {
    return new Promise((resolve) => {
      nameResolverRef.current = resolve;
      openModal('name', { title });
    });
  }

  async function ensureName() {
    if (String(store.data.name || '').trim()) return store.data.name.trim();
    return requestName('First, your name');
  }

  function resolveName(value) {
    const resolver = nameResolverRef.current;
    nameResolverRef.current = null;
    resolver?.(value);
    closeModalsOfType('name');
  }

  async function startRoom(pin = '') {
    const name = (await ensureName()) || 'Listener';
    if (!name) return;
    roomRef.current = null;
    setRoomSnap(null);
    setPendingJoin({ mode: 'create' });
    navigate('room');
    try {
      const result = await api.room.create({
        name,
        username: cleanUsername(store.data.username),
        avatar: cleanAvatar(store.data.avatar),
        pin,
      });
      if (!result?.ok) setPendingJoin(null);
    } catch (error) {
      setPendingJoin(null);
      toast(String(error?.message || 'Could not create a room.'), 'error');
    }
  }

  async function joinRoom(input, { pin = '' } = {}) {
    const target = parseJoinTarget(input);
    if (!target.code) return toast('Enter a valid room code or invite link.', 'error');
    if (target.code.length < 4) return toast('Room codes are 6 characters long.', 'error');
    const name = await ensureName();
    if (!name) return;
    roomRef.current = null;
    setRoomSnap(null);
    setPendingJoin({ mode: 'join', code: target.code });
    navigate('room');
    try {
      const result = await api.room.join({
        code: target.code,
        name,
        username: cleanUsername(store.data.username),
        avatar: cleanAvatar(store.data.avatar),
        pin,
      });
      if (!result?.ok) setPendingJoin(null);
    } catch (error) {
      setPendingJoin(null);
      toast(String(error?.message || 'Could not join that room.'), 'error');
    }
  }

  function joinFromExternal(raw) {
    const target = String(raw || '').trim();
    if (!target) return;
    const parsed = parseJoinTarget(target);
    const current = roomRef.current?.room;
    if (current && parsed.code && String(current.code || '').toUpperCase() === parsed.code) {
      setPendingJoin(null);
      navigate('room');
      return;
    }
    joinRoom(target);
  }

  function leaveRoom() {
    const room = activeRoom();
    if (!room) {
      navigate('home');
      return;
    }
    openModal('confirm-leave', { code: room.code });
  }

  function confirmLeave() {
    closeModalsOfType('confirm-leave');
    api.room.leave();
    roomRef.current = null;
    setRoomSnap(null);
    setPendingJoin(null);
    player.pause();
    if (player.source === 'room') player.stop();
    player.setPitchSafe(1);
    clearTimeout(playerErrorRef.current.timer);
    playerErrorRef.current = { lastTrack: null, timer: null, retryCount: 0 };
    navigate('home');
    toast('Left the room');
  }

  function cancelPendingJoin() {
    api.room.leave();
    setPendingJoin(null);
    setPinError('');
    closeModalsOfType('pin');
  }

  function cancelJoin() {
    cancelPendingJoin();
    navigate('home');
  }

  function submitPin(pin) {
    if (!pin) return;
    api.room.submitPin(pin);
  }

  function openInvite() {
    const snapshot = roomRef.current;
    const room = snapshot?.room;
    if (!room) return;
    openModal('invite', { room });
  }

  function saveSettings({ name, username, avatar }) {
    const cleanName = String(name || '').trim().slice(0, 24) || 'Listener';
    const next = {
      name: cleanName,
      username: cleanUsername(username),
      avatar: cleanAvatar(avatar),
    };
    store.set(next);
    if (roomRef.current?.room) {
      Promise.resolve(api.room.updateProfile?.(next)).catch(() => {});
    }
    Promise.resolve(friends.updateProfile?.(next)).catch(() => {});
    closeModalsOfType('settings');
    toast('Settings saved');
  }

  /* ------------------------------------------------------------------ */
  /* Updates                                                             */
  /* ------------------------------------------------------------------ */

  function handleUpdateStatus(next) {
    if (!next || typeof next !== 'object') return;
    setUpdateState(next);
    if (next.status === 'ready') setUpdateDismissed('');
  }

  function dismissUpdate() {
    const version = updateState?.version || '';
    setUpdateDismissed(version);
    store.set({ skippedUpdate: version });
  }

  function clearUpdateDismissal() {
    setUpdateDismissed('');
    if (store.data.skippedUpdate) store.set({ skippedUpdate: '' });
  }

  async function handleUpdatePrimary() {
    if (!api.updates || !updateState) return;
    if (updateState.status === 'ready') {
      api.updates.install();
      return;
    }
    if (updateState.portable) {
      api.updates.openDownload();
      return;
    }
    try {
      const result = await api.updates.download();
      if (result?.status === 'error') toast(result.error || 'Could not download the update', 'error');
    } catch {
      toast('Could not download the update', 'error');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Mount: bridge events, player events, shortcuts                      */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    attachListeningTracker(player, store, api);
    const offs = [];

    offs.push(player.on('queueAdvance', ({ queue, index, played }) => {
      // Media3 may have played several songs while the WebView was asleep.
      // Reflect its current position without loading or starting the track again.
      if (roomRef.current?.room || player.source !== 'solo') return;
      const solo = soloRef.current;
      solo.queue.splice(0, solo.queue.length, ...queue);
      solo.index = index;
      for (const track of played) store.addHistory(track);
      bumpSolo();
    }));

    offs.push(
      player.on('ready', ({ track }) => {
        brokenSkipsRef.current = 0;
        const snapshot = roomRef.current;
        if (snapshot?.room?.currentTrack?.id === track?.id) {
          actionsRef.current.roomAction({ type: 'track_ready', trackId: track.id });
          if (snapshot.room.isPlaying) player.play();
        }
      })
    );

    offs.push(
      player.on('ended', () => {
        const snapshot = roomRef.current;
        const room = snapshot?.room;
        if (room) {
          if (room.currentTrack) {
            actionsRef.current.roomAction({ type: 'track_ended', trackId: room.currentTrack.id });
          }
        } else {
          actionsRef.current.soloSongEnded();
        }
      })
    );

    offs.push(
      player.on('error', ({ track, message }) => {
        const snapshot = roomRef.current;
        const room = snapshot?.room;
        if (room && track?.id === room.currentTrack?.id) {
          const state = playerErrorRef.current;
          if (state.lastTrack !== track.id && state.retryCount < 2) {
            state.lastTrack = track.id;
            state.retryCount += 1;
            clearTimeout(state.timer);
            state.timer = setTimeout(() => {
              const current = roomRef.current;
              if (current?.room?.currentTrack?.id === track.id) {
                actionsRef.current.loadRoomTrack(current);
              }
            }, 1500);
          } else {
            actionsRef.current.toast('This track will not play. Skipping is a good idea.', 'error');
          }
        } else if (track?.id && track.id === player.track?.id) {
          if (navigator.onLine !== false && soloRef.current.queue.length > 1 && brokenSkipsRef.current < 3) {
            brokenSkipsRef.current += 1;
            actionsRef.current.toast('Skipped a track that will not play.', 'error');
            actionsRef.current.skipBrokenTrack();
          } else {
            actionsRef.current.toast(message || 'This track will not play. Press play to try again.', 'error');
          }
        } else {
          actionsRef.current.toast(message || 'This track will not play. Press play to try again.', 'error');
        }
      })
    );

    offs.push(player.on('playbackError', ({ message }) => actionsRef.current.toast(message, 'error')));

    const onRoomUpdate = (snapshot) => actionsRef.current.applyRoomUpdate(snapshot);
    const onRoomStatus = (status) => setRoomStatus(status);
    const onRoomNotice = (message) => {
      if (!message) return;
      const now = Date.now();
      if (message === lastNoticeRef.current.message && now - lastNoticeRef.current.at < 1800) return;
      lastNoticeRef.current = { message, at: now };
      actionsRef.current.toast(message);
    };
    const onRoomError = (message) => actionsRef.current.applyRoomError(message);
    const onPinRequired = (payload) => actionsRef.current.applyPinRequired(payload);

    api.room.onUpdate(onRoomUpdate);
    api.room.onStatus(onRoomStatus);
    api.room.onNotice(onRoomNotice);
    api.room.onError(onRoomError);
    api.room.onPinRequired(onPinRequired);

    const systemPlay = () => {
      const room = roomRef.current?.room;
      const playing = room ? room.isPlaying : player.playing;
      const ready = room ? Boolean(room.currentTrack) : Boolean(player.track);
      if (ready && !playing) actionsRef.current.togglePlayback();
    };
    const systemPause = () => {
      const room = roomRef.current?.room;
      const playing = room ? room.isPlaying : player.playing;
      if (playing) actionsRef.current.togglePlayback();
    };
    api.media.onKey((key) => {
      if (key === 'playpause') actionsRef.current.togglePlayback();
      if (key === 'play') systemPlay();
      if (key === 'pause') systemPause();
      if (key === 'next') actionsRef.current.nextTrack();
      if (key === 'previous') actionsRef.current.previousTrack();
    });

    // System media controls: the tray, the Windows media overlay and the macOS
    // Now Playing panel. They keep working while the window is hidden.
    const mediaSession = typeof navigator !== 'undefined' ? navigator.mediaSession : null;
    if (mediaSession?.setActionHandler) {
      const bind = (action, handler) => {
        try {
          mediaSession.setActionHandler(action, handler);
        } catch {
          /* action unsupported on this platform */
        }
      };
      bind('play', () => systemPlay());
      bind('pause', () => systemPause());
      bind('nexttrack', () => actionsRef.current.nextTrack());
      bind('previoustrack', () => actionsRef.current.previousTrack());
      bind('seekto', (details) => {
        if (details && Number.isFinite(details.seekTime)) actionsRef.current.seekTo(details.seekTime);
      });
    }

    let lastMetaKey = '';
    let lastPlayback = '';
    const syncSystemMedia = () => {
      const track = player.track;
      const title = track?.title || '';
      const artist = track?.author || track?.artist || '';
      const artworkUrl = art(track);
      const playing = Boolean(player.playing);
      const duration = Number(player.getDuration()) || 0;
      const elapsed = Math.max(0, Number(player.getPosition()) || 0);
      api.media?.setNowPlaying?.({
        title,
        artist,
        artworkUrl,
        playing,
        duration,
        elapsed,
      });
      if (!mediaSession) return;
      try {
        if (!title) {
          if (lastMetaKey) {
            lastMetaKey = '';
            lastPlayback = '';
            mediaSession.metadata = null;
            mediaSession.playbackState = 'none';
          }
          return;
        }
        const metaKey = `${title}\n${artist}\n${artworkUrl}`;
        if (metaKey !== lastMetaKey) {
          lastMetaKey = metaKey;
          const metadata = { title, artist, album: 'syncBeat' };
          if (artworkUrl) metadata.artwork = [{ src: artworkUrl, sizes: '480x360', type: 'image/jpeg' }];
          mediaSession.metadata = new window.MediaMetadata(metadata);
        }
        const playback = playing ? 'playing' : 'paused';
        if (playback !== lastPlayback) {
          lastPlayback = playback;
          mediaSession.playbackState = playback;
        }
        if (mediaSession.setPositionState && duration > 0) {
          mediaSession.setPositionState({
            duration,
            playbackRate: 1,
            position: Math.min(elapsed, duration),
          });
        }
      } catch {
        /* metadata is best-effort */
      }
    };
    let lastMediaSync = 0;
    const syncSystemMediaSoon = () => {
      const now = Date.now();
      if (now - lastMediaSync < 900) return;
      lastMediaSync = now;
      syncSystemMedia();
    };
    offs.push(player.on('state', syncSystemMedia));
    offs.push(player.on('track', syncSystemMedia));
    offs.push(player.on('ready', syncSystemMedia));
    offs.push(player.on('time', syncSystemMediaSoon));
    syncSystemMedia();

    const onJoinEvent = (event) => {
      const target = event.detail?.url || event.detail?.code || '';
      if (target) actionsRef.current.joinFromExternal(target);
    };
    window.addEventListener('syncbeat:join', onJoinEvent);

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (modalsRef.current.length) {
          actionsRef.current.closeModal();
          return;
        }
        if (queueOpenRef.current) setQueueOpen(false);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        actionsRef.current.navigate('search', { focus: true });
        return;
      }
      if (event.ctrlKey && event.key === 'ArrowRight') {
        event.preventDefault();
        actionsRef.current.nextTrack();
        return;
      }
      if (event.ctrlKey && event.key === 'ArrowLeft') {
        event.preventDefault();
        actionsRef.current.previousTrack();
        return;
      }
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (event.code === 'Space' && !typing && !modalsRef.current.length) {
        event.preventDefault();
        actionsRef.current.togglePlayback();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    api.updates?.onStatus((status) => actionsRef.current.handleUpdateStatus(status));
    api.updates
      ?.status?.()
      .then((status) => actionsRef.current.handleUpdateStatus(status))
      .catch(() => {});

    const driftTimer = setInterval(() => actionsRef.current.driftLoop(), 750);

    api
      .appInfo()
      .then((info) => {
        if (!info) return;
        setAppInfo(info);
        document.documentElement.dataset.platform = info.platform || 'win32';
      })
      .catch(() => {});

    // Android shell: open invite links on launch, or restore the last room
    // after the WebView was reclaimed in the background.
    if (api.platform === 'android') {
      Promise.resolve(api.consumeLaunchUrl?.())
        .then((url) => {
          if (url) actionsRef.current.joinFromExternal(url);
          else return api.room.resume?.();
          return null;
        })
        .catch(() => {});
    }

    actionsRef.current.loadOfflineTracks();

    return () => {
      offs.forEach((off) => off());
      window.removeEventListener('syncbeat:join', onJoinEvent);
      document.removeEventListener('keydown', onKeyDown);
      clearInterval(driftTimer);
      clearTimeout(prewarmRef.current.timer);
      clearTimeout(playerErrorRef.current.timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------------------------------------------ */
  /* Event-handler helpers that mutate refs + state                      */
  /* ------------------------------------------------------------------ */

  function applyRoomUpdate(snapshot) {
    if (snapshot?.room) {
      setPendingJoin(null);
      setPinError('');
      setModals((previous) => previous.filter((item) => item.type !== 'pin'));
    }
    roomRef.current = snapshot || null;
    setRoomSnap(snapshot || null);
    syncRoomPlayback(snapshot);
  }

  function applyRoomError(message) {
    setPendingJoin(null);
    setPinError('');
    setModals((previous) => previous.filter((item) => item.type !== 'pin'));
    toast(message || 'Could not reach that room.', 'error');
  }

  function applyPinRequired(payload) {
    if (!payload?.required) return;
    setPinError(payload.message || '');
    setModals((previous) => {
      const existing = previous.find((item) => item.type === 'pin');
      if (existing) {
        return previous.map((item) =>
          item.type === 'pin' ? { ...item, props: { ...item.props, ...payload } } : item
        );
      }
      return [...previous, { id: ++modalIdRef.current, type: 'pin', props: { ...payload } }];
    });
  }

  // Keep the latest functions available to listeners registered on mount.
  actionsRef.current = {
    roomAction,
    loadRoomTrack,
    soloSongEnded,
    skipBrokenTrack,
    toast,
    applyRoomUpdate,
    applyRoomError,
    applyPinRequired,
    togglePlayback,
    nextTrack,
    previousTrack,
    navigate,
    closeModal,
    handleUpdateStatus,
    driftLoop,
    loadOfflineTracks,
    joinFromExternal,
  };

  /* ------------------------------------------------------------------ */
  /* Derived context                                                     */
  /* ------------------------------------------------------------------ */

  const room = roomSnap?.room || null;
  const solo = soloRef.current;

  const value = useMemo(
    () => ({
      api,
      store,
      player,
      friends,
      storeData,
      storeVersion,
      playerState,
      view: nav.view,
      viewOptions: nav.options,
      navKey: nav.key,
      navigate,
      roomSnap,
      room,
      roomStatus,
      pendingJoin,
      pinError,
      appInfo,
      soloQueue: solo.queue,
      soloIndex: solo.index,
      shuffle: solo.shuffle,
      repeat: solo.repeat,
      soloVersion,
      offlineTracks,
      offlineBusy,
      modals,
      toasts,
      queueOpen,
      setQueueOpen,
      toggleQueue,
      nowPlayingOpen,
      setNowPlayingOpen,
      openNowPlaying,
      closeNowPlaying,
      sidebarCollapsed,
      setSidebarCollapsed,
      updateState,
      updateDismissed,
      openModal,
      closeModal,
      closeModalsOfType,
      toast,
      playTrack,
      playOrToggle,
      playShuffled,
      togglePlayback,
      seekTo,
      nextTrack,
      previousTrack,
      addToQueue,
      removeFromSoloQueue,
      playQueueIndex,
      removeRoomQueueIndex,
      reorderRoomQueue,
      reorderSoloQueue,
      setShuffle,
      setRepeat,
      toggleFavorite,
      likeTrack,
      openPlaylistPicker,
      prewarmTrack,
      downloadTrack,
      startRoom,
      joinRoom,
      leaveRoom,
      confirmLeave,
      cancelJoin,
      cancelPendingJoin,
      submitPin,
      openInvite,
      saveSettings,
      resolveName,
      handleUpdatePrimary,
      dismissUpdate,
      clearUpdateDismissal,
      roomAction,
      isHost,
      canControl,
      expectedPosition,
      isOffline: (id) => offlineTracks.has(id),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      friends,
      storeData,
      storeVersion,
      playerState,
      nav,
      roomSnap,
      roomStatus,
      pendingJoin,
      pinError,
      appInfo,
      soloVersion,
      offlineTracks,
      offlineBusy,
      modals,
      toasts,
      queueOpen,
      nowPlayingOpen,
      sidebarCollapsed,
      updateState,
      updateDismissed,
    ]
  );

  return value;
}
