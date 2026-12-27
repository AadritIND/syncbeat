// Keep the original positions so two occurrences of one song stay distinct.
// Media3 owns all transitions until the queue changes, even if JS is suspended.
function planQueue(solo, revision) {
  const { queue, index, repeat, shuffle } = solo;
  const order = queue.map((_, i) => i).slice(index + 1);
  if (repeat === 'all' || shuffle) {
    for (let i = 0; i < index; i++) order.push(i);
  }
  if (shuffle) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }
  const upcoming = order.map(i => {
    const { id, title, author, durationSec, thumbnail } = queue[i];
    return { id, title, author, durationSec, thumbnail };
  });
  return {
    queue, order: [index, ...order], cursor: 0, repeat, shuffle,
    payload: { upcoming, repeat, queueRevision: String(revision) },
  };
}

function snapshot(solo) {
  return solo && { ...solo, queue: [...solo.queue] };
}

const MAX_RECOVERIES = 6;
const STREAM_RELAY = 'https://syncbeat-web.aadritchandravanci23.workers.dev';

function relayUrl(id, stamp = 0) {
  const suffix = stamp ? `?r=${stamp}` : '';
  return `${STREAM_RELAY}/api/stream/${encodeURIComponent(id)}${suffix}`;
}
const STALL_MS = 12000;
const BUFFERING_STALL_MS = 12000;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Native-backed player for Android.
 *
 * The public surface is deliberately identical to the desktop <audio> wrapper
 * so app.js and every view keep working untouched. Media3 owns decoding,
 * audio focus, lock-screen controls and the foreground notification; this
 * class owns resolution, the room/queue hand-off and the event vocabulary.
 */
export class Player {
  constructor() {
    this.track = null;
    this.source = 'solo';
    this.generation = 0;
    // A reopened WebView can attach to a service that still has an old queue.
    this.revision = Date.now();
    this.pending = null;
    this.loading = false;
    this.handlers = new Map();

    this.volume = 0.8;
    this.muted = false;
    this.rate = 1;

    this.nativeLoaded = false;
    this.readyEmitted = false;
    this.endedEmitted = false;
    this.lastError = '';
    this.lastPlaying = false;
    this.lastBuffering = false;
    this.lastPosition = 0;
    this.lastPositionAt = 0;
    this.nativeDuration = 0;

    // Stream recovery: when Media3 loses the stream, resolve a fresh URL and
    // continue from the same position instead of stopping the song.
    this.wantsPlay = false;
    this.recovering = false;
    this.givenUp = false;
    this.recoveries = 0;
    this.lastRecoveryAt = 0;
    this.pollPosition = 0;
    this.progressAt = Date.now();
    this.skipOffline = false;
    this.hasPlayed = false;
    this.lastResumeAt = 0;

    this.pollTimer = setInterval(() => this.poll(), 260);
    window.addEventListener('syncbeat:back', () => {});
    window.addEventListener('online', () => {
      if (this.wantsPlay && this.track) this.recover('online');
    });
  }

  on(event, handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event).add(handler);
    return () => this.handlers.get(event)?.delete(handler);
  }

  emit(event, payload) {
    const handlers = this.handlers.get(event);
    if (!handlers) return;
    for (const handler of handlers) {
      try {
        handler(payload);
      } catch (error) {
        console.error(`player handler failed for "${event}"`, error);
      }
    }
  }

  media() {
    return window.syncbeat?.media || null;
  }

  get playing() {
    return Boolean(this.lastPlaying);
  }

  get buffered() {
    return Boolean(this.loading || this.lastBuffering);
  }

  getPosition() {
    if (this.lastPlaying && this.lastPositionAt) {
      return this.lastPosition + (performance.now() - this.lastPositionAt) / 1000;
    }
    return this.lastPosition;
  }

  getDuration() {
    if (this.nativeDuration > 0) return this.nativeDuration;
    return Number(this.track?.durationSec) || 0;
  }

  setVolume(volume, { muted = false } = {}) {
    const clean = Math.min(1, Math.max(0, Number(volume) || 0));
    this.volume = clean;
    this.muted = Boolean(muted);
    this.media()?.setVolume({ volume: clean, muted: this.muted }).catch(() => {});
    this.emit('volume', { volume: clean, muted: this.muted });
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this.media()?.setVolume({ volume: this.volume, muted: this.muted }).catch(() => {});
    this.emit('volume', { volume: this.volume, muted: this.muted });
  }

  setPitchSafe(rate) {
    const next = Math.min(1.12, Math.max(0.88, Number(rate) || 1));
    if (Math.abs(next - this.rate) < 0.001) return;
    this.rate = next;
    this.media()?.setRate({ rate: next }).catch(() => {});
  }

  seek(seconds) {
    const target = Math.max(0, Number(seconds) || 0);
    this.lastPosition = target;
    this.lastPositionAt = performance.now();
    this.pollPosition = target;
    this.progressAt = Date.now();
    this.media()?.seek({ position: target }).catch(() => {});
  }

  async offlineInfo(id) {
    try {
      return (await window.syncbeat?.offline?.get?.(id)) || null;
    } catch {
      return null;
    }
  }

  async loadNative(payload, token) {
    const plan = this.solo && planQueue(this.solo, ++this.revision);
    await this.media().load({ ...payload, ...plan?.payload });
    if (token !== this.generation) return;
    this.plan = plan;
    if (plan) this.flushQueue();
  }

  setSoloQueue(solo) {
    if (this.source !== 'solo' || !this.solo || solo.queue[solo.index]?.id !== this.track?.id) return;
    this.solo = snapshot(solo);
    this.flushQueue();
  }

  async flushQueue() {
    if (this.editing || !this.plan || !this.solo || !this.media()?.queue) return;
    const token = this.generation;
    this.editing = true;
    try {
      // Coalesce edits made while the bridge is busy. Never reload the playing item.
      while (this.plan && this.solo && this.plan.queue !== this.solo.queue) {
        const previous = this.plan;
        const next = planQueue(this.solo, ++this.revision);
        const result = await this.media().queue({
          ...next.payload,
          previousRevision: previous.payload.queueRevision,
          expectedIndex: previous.cursor,
        });
        if (token !== this.generation || this.plan !== previous || !result?.accepted) break;
        this.plan = next;
      }
    } catch (error) {
      console.warn('Could not update the Android queue', error);
    } finally {
      if (token === this.generation) this.editing = false;
    }
  }

  adoptQueue(state) {
    const plan = this.plan;
    if (!plan) return true;
    const cursor = state.queueIndex;
    if (state.queueRevision !== plan.payload.queueRevision || !Number.isInteger(cursor) ||
        cursor < 0 || cursor >= plan.order.length) return false;
    if (cursor === plan.cursor) return true;

    const current = plan.order[cursor];
    const played = cursor > plan.cursor ? plan.order.slice(plan.cursor + 1, cursor + 1) : [current];
    const consumed = new Set(plan.repeat === 'off' ? plan.order.slice(0, cursor) : []);
    const queue = plan.queue.filter((_, i) => !consumed.has(i));
    const index = current - [...consumed].filter(i => i < current).length;
    plan.cursor = cursor;
    this.solo = { queue, index, repeat: plan.repeat, shuffle: plan.shuffle };
    this.track = plan.queue[current];
    this.hasPlayed = false;
    this.wantsPlay = Boolean(state.playWhenReady);
    this.readyEmitted = false;
    this.endedEmitted = false;
    this.loading = Boolean(state.buffering);
    this.lastError = '';
    this.recoveries = 0;
    this.skipOffline = false;
    this.startupAt = null;
    this.progressAt = Date.now();
    this.lastPosition = this.pollPosition = Math.max(0, Number(state.position) || 0);
    this.lastPositionAt = performance.now();
    this.nativeDuration = Math.max(0, Number(state.duration) || 0);
    this.emit('queueAdvance', { queue: [...queue], index, played: played.map(i => plan.queue[i]) });
    this.emit('track', { track: this.track, source: 'solo', token: this.generation });
    this.emit('loading', this.loading);
    return true;
  }

  async load(track, { startAt = 0, autoplay = true, source = 'solo', solo = null } = {}) {
    if (!track?.id) return;
    this.startupAt = autoplay ? performance.now() : null;
    const token = ++this.generation;
    this.plan = null;
    this.editing = false;
    this.solo = source === 'solo' ? snapshot(solo) : null;
    this.track = track;
    this.source = source;
    this.loading = true;
    this.pending = { token, startAt, autoplay };
    this.wantsPlay = Boolean(autoplay);
    this.recovering = false;
    this.givenUp = false;
    this.recoveries = 0;
    this.skipOffline = false;
    this.readyEmitted = false;
    this.endedEmitted = false;
    this.lastError = '';
    this.lastPlaying = false;
    this.lastBuffering = false;
    this.hasPlayed = false;
    this.lastResumeAt = 0;
    this.nativeLoaded = false;
    this.nativeDuration = 0;
    this.lastPosition = Math.max(0, Number(startAt) || 0);
    this.lastPositionAt = performance.now();
    this.pollPosition = this.lastPosition;
    this.progressAt = Date.now();
    this.emit('loading', true);
    this.emit('track', { track, source, token });

    let info;
    try {
      info = await this.offlineInfo(track.id);
      // Stream through the syncBeat relay. Direct Googlevideo requests from
      // the Android HTTP stack are refused with 403 on their HTTP/1.1 edge.
      if (!info?.url) info = { url: relayUrl(track.id), mimeType: 'audio/mp4' };
    } catch (error) {
      if (token !== this.generation) return;
      this.loading = false;
      this.emit('loading', false);
      this.emit('error', {
        track: this.track,
        message: String(error?.message || 'Could not play this track.'),
      });
      return;
    }

    if (token !== this.generation) return;

    try {
      await this.loadNative({
        startupElapsedMs: this.startupAt == null ? 0 : performance.now() - this.startupAt,
        measureStartup: this.startupAt != null,
        url: info.url,
        mimeType: info.mimeType || '',
        startAt: Math.max(0, Number(startAt) || 0),
        autoplay: this.wantsPlay,
        volume: this.volume,
        muted: this.muted,
        rate: this.rate,
        metadata: {
          id: track.id,
          title: track.title || 'Unknown track',
          author: track.author || 'YouTube',
          thumbnail: track.thumbnail || '',
          durationSec: Number(track.durationSec) || 0,
        },
      }, token);
      if (token !== this.generation) return;
      this.nativeLoaded = true;
      this.lastPositionAt = performance.now();
    } catch (error) {
      if (token !== this.generation) return;
      this.loading = false;
      this.nativeLoaded = false;
      this.emit('loading', false);
      this.emit('error', {
        track: this.track,
        message: String(error?.message || 'Could not play this track.'),
      });
    }
  }

  /** Resolve a fresh stream URL and continue the current song. */
  async recover(reason) {
    if (this.recovering || !this.track?.id) return;
    const token = this.generation;
    // Allow one fresh load after native startup attempts fail. Never spin
    // indefinitely on a dead source. Keep room sync and mid-song recovery.
    if (!this.hasPlayed && this.source === 'solo' && this.recoveries >= 1) {
      this.wantsPlay = false;
      this.loading = false;
      this.lastBuffering = false;
      this.nativeLoaded = false;
      this.givenUp = true;
      this.media()?.stop().catch(() => {});
      this.emit('loading', false);
      this.emit('buffering', false);
      this.emit('playbackError', { message: 'Could not start audio. Tap play to retry.' });
      return;
    }
    if (this.recoveries >= MAX_RECOVERIES) {
      // A long outage (sleep, Wi-Fi drop, expired URL) must not leave the
      // song stopped for good. Keep trying slowly and silently until the
      // stream comes back or the user picks another song.
      this.recovering = true;
      this.loading = true;
      this.wantsPlay = true;
      this.givenUp = false;
      this.emit('loading', true);
      this.emit('buffering', true);
      await delay(15000);
      if (token !== this.generation) return;
      this.recovering = false;
      this.recoveries = 0;
      this.recover('slow');
      return;
    }

    this.recovering = true;
    this.recoveries += 1;
    this.lastRecoveryAt = Date.now();
    this.loading = true;
    this.emit('loading', true);
    this.emit('buffering', true);

    const track = this.track;
    const position = Math.max(0, this.getPosition());
    const wait = !this.hasPlayed && this.recoveries === 1 ? 0 : Math.min(4000, 400 * 2 ** (this.recoveries - 1));
    if (wait) await delay(wait);
    if (token !== this.generation) return;

    try {
      let info = this.skipOffline ? null : await this.offlineInfo(track.id);
      if (!info?.url) info = { url: relayUrl(track.id, Date.now()), mimeType: 'audio/mp4' };
      if (token !== this.generation) return;
      if (typeof console !== 'undefined' && this.recoveries > 1) {
        console.warn(`[player] stream recovery ${this.recoveries} (${reason})`);
      }
      await this.loadNative({
        startupElapsedMs: this.startupAt == null || this.hasPlayed ? 0 : performance.now() - this.startupAt,
        measureStartup: this.startupAt != null && !this.hasPlayed,
        url: info.url,
        mimeType: info.mimeType || '',
        startAt: position,
        autoplay: this.wantsPlay,
        volume: this.volume,
        muted: this.muted,
        rate: this.rate,
        metadata: {
          id: track.id,
          title: track.title || 'Unknown track',
          author: track.author || 'YouTube',
          thumbnail: track.thumbnail || '',
          durationSec: Number(track.durationSec) || 0,
        },
      }, token);
      if (token !== this.generation) return;
      this.nativeLoaded = true;
      this.lastError = '';
      this.lastPosition = position;
      this.lastPositionAt = performance.now();
      this.pollPosition = position;
      this.progressAt = Date.now();
      this.recovering = false;
    } catch {
      if (token !== this.generation) return;
      // A damaged download must not block playback. The next attempt streams
      // the song instead of playing the saved file.
      this.skipOffline = true;
      this.recovering = false;
      this.recover('retry');
    }
  }

  async poll() {
    if (!this.nativeLoaded || this.recovering) return;
    const bridge = this.media();
    if (!bridge) return;

    const token = this.generation;
    let state;
    try {
      state = await bridge.getState();
    } catch {
      return;
    }
    if (!state || !this.nativeLoaded || token !== this.generation || this.recovering) return;

    if (this.editing || !this.adoptQueue(state)) return;

    if (Number.isFinite(state.lastStartupMs) && state.lastStartupMs !== this.lastStartupMs) {
      this.lastStartupMs = state.lastStartupMs;
      this.emit('startup', this.lastStartupMs);
    }

    const position = Math.max(0, Number(state.position) || 0);
    const moved = Math.abs(position - this.pollPosition) > 0.05;
    if (moved) {
      this.pollPosition = position;
      this.progressAt = Date.now();
      if (this.recoveries > 0 && Date.now() - this.lastRecoveryAt > 25000) {
        this.recoveries = 0;
      }
    }
    this.lastPosition = position;
    this.lastPositionAt = performance.now();
    this.nativeDuration = Math.max(0, Number(state.duration) || 0);

    if (state.error && state.error !== this.lastError) {
      this.skipOffline = true;
      this.lastError = state.error;
      this.loading = false;
      this.emit('loading', false);
      if (this.wantsPlay) {
        this.recover('error');
        return;
      }
      this.emit('error', { track: this.track, message: 'Could not play this track.' });
      return;
    }

    if (state.ready && this.loading) {
      this.loading = false;
      this.emit('loading', false);
    }
    if (state.ready && !this.readyEmitted) {
      this.readyEmitted = true;
      this.emit('ready', { track: this.track, token: this.generation });
    }

    if (Boolean(state.playing) !== this.lastPlaying) {
      this.lastPlaying = Boolean(state.playing);
      if (this.lastPlaying) this.hasPlayed = true;
      this.emit('state', { playing: this.lastPlaying });
    }

    // The lock-screen notification can pause the native player without the
    // web layer knowing. `playWhenReady` is the user's intent, so follow it.
    if (this.hasPlayed && !this.loading && !this.recovering && !state.ended) {
      if (this.wantsPlay && state.playWhenReady === false) {
        this.wantsPlay = false;
      } else if (
        this.wantsPlay &&
        state.playWhenReady === true &&
        state.ready &&
        !state.playing &&
        !state.buffering &&
        !state.error
      ) {
        // A system pause (audio focus, device change) keeps the user's intent
        // to play. Resume it without waiting for a tap.
        if (Date.now() - this.lastResumeAt > 5000) {
          this.lastResumeAt = Date.now();
          this.media()?.play().catch(() => {});
        }
      }
    }

    if (Boolean(state.buffering) !== this.lastBuffering) {
      this.progressAt = Date.now();
      this.lastBuffering = Boolean(state.buffering);
      this.emit('buffering', this.lastBuffering);
    }

    if (state.ended && !this.endedEmitted) {
      this.endedEmitted = true;
      this.lastPlaying = false;
      this.wantsPlay = false;
      this.emit('ended', { track: this.track });
      return;
    }

    // A live stream can silently stall. Reload it from the current position.
    if (this.wantsPlay && !this.recovering && !this.givenUp && (state.playing || state.buffering)) {
      const stalledFor = Date.now() - this.progressAt;
      if (stalledFor > (state.buffering ? BUFFERING_STALL_MS : STALL_MS)) this.recover('stall');
    }
  }

  async play() {
    // A new tap on play clears the failed attempts and retries the stream from
    // the saved position.
    if (this.givenUp) {
      this.startupAt = performance.now();
      this.wantsPlay = true;
      this.givenUp = false;
      this.recoveries = 0;
      this.skipOffline = true;
      this.recover('user');
      return;
    }
    this.wantsPlay = true;
    if (!this.nativeLoaded) {
      if (this.pending) this.pending.autoplay = true;
      return;
    }
    try {
      await this.media().play();
    } catch {
      // The session can be busy for a moment after a track change. Try once
      // more before saying anything to the user.
      try {
        await delay(350);
        await this.media().play();
      } catch {
        this.emit('playbackError', { message: 'Playback paused. Tap play to continue.' });
      }
    }
  }

  pause() {
    this.startupAt = null;
    this.wantsPlay = false;
    const wasPlaying = this.lastPlaying;
    if (wasPlaying) {
      this.lastPosition = this.getPosition();
      this.lastPositionAt = performance.now();
    }
    this.lastPlaying = false;
    this.media()?.pause().catch(() => {});
    // The poll loop only emits `state` when the native flag changes, so a
    // pause must announce itself or the play/pause icon stays on pause.
    if (wasPlaying) this.emit('state', { playing: false });
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  stop() {
    this.generation += 1;
    this.plan = this.solo = null;
    this.editing = false;
    this.pending = null;
    this.loading = false;
    this.nativeLoaded = false;
    this.track = null;
    this.wantsPlay = false;
    this.recovering = false;
    this.givenUp = false;
    this.recoveries = 0;
    this.skipOffline = false;
    this.readyEmitted = false;
    this.endedEmitted = false;
    this.lastPlaying = false;
    this.lastBuffering = false;
    this.lastPosition = 0;
    this.nativeDuration = 0;
    this.hasPlayed = false;
    this.lastResumeAt = 0;
    this.emit('loading', false);
    this.media()?.stop().catch(() => {});
    this.emit('track', { track: null, source: this.source });
  }

  /** Native audio has no Web Audio graph; the room stage synthesises bars. */
  spectrum() {
    return null;
  }
}
