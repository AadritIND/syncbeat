import { resolveAudio } from './native/youtube.js';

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

    this.pollTimer = setInterval(() => this.poll(), 260);
    window.addEventListener('syncbeat:back', () => {});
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
    this.media()?.seek({ position: target }).catch(() => {});
  }

  async offlineInfo(id) {
    try {
      return (await window.syncbeat?.offline?.get?.(id)) || null;
    } catch {
      return null;
    }
  }

  async load(track, { startAt = 0, autoplay = true, source = 'solo' } = {}) {
    if (!track?.id) return;
    const token = ++this.generation;
    this.track = track;
    this.source = source;
    this.loading = true;
    this.pending = { token, startAt, autoplay };
    this.readyEmitted = false;
    this.endedEmitted = false;
    this.lastError = '';
    this.lastPlaying = false;
    this.lastBuffering = false;
    this.nativeLoaded = false;
    this.nativeDuration = 0;
    this.lastPosition = Math.max(0, Number(startAt) || 0);
    this.lastPositionAt = performance.now();
    this.emit('loading', true);
    this.emit('track', { track, source, token });

    let info;
    try {
      info = await this.offlineInfo(track.id);
      if (!info?.url) info = await resolveAudio(track.id);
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
      await this.media().load({
        url: info.url,
        mimeType: info.mimeType || '',
        startAt: Math.max(0, Number(startAt) || 0),
        autoplay: Boolean(autoplay),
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
      });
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

  async poll() {
    if (!this.nativeLoaded) return;
    const bridge = this.media();
    if (!bridge) return;

    let state;
    try {
      state = await bridge.getState();
    } catch {
      return;
    }
    if (!state || !this.nativeLoaded) return;

    this.lastPosition = Math.max(0, Number(state.position) || 0);
    this.lastPositionAt = performance.now();
    this.nativeDuration = Math.max(0, Number(state.duration) || 0);

    if (state.error && state.error !== this.lastError) {
      this.lastError = state.error;
      this.loading = false;
      this.emit('loading', false);
      this.emit('error', { track: this.track, message: state.error });
      return;
    }

    if (state.ready && !this.readyEmitted) {
      this.readyEmitted = true;
      this.loading = false;
      this.emit('loading', false);
      this.emit('ready', { track: this.track, token: this.generation });
    }

    if (Boolean(state.playing) !== this.lastPlaying) {
      this.lastPlaying = Boolean(state.playing);
      this.emit('state', { playing: this.lastPlaying });
    }

    if (Boolean(state.buffering) !== this.lastBuffering) {
      this.lastBuffering = Boolean(state.buffering);
      this.emit('buffering', this.lastBuffering);
    }

    if (state.ended && !this.endedEmitted) {
      this.endedEmitted = true;
      this.lastPlaying = false;
      this.emit('ended', { track: this.track });
    }
  }

  async play() {
    if (!this.nativeLoaded) {
      if (this.pending) this.pending.autoplay = true;
      return;
    }
    try {
      await this.media().play();
    } catch {
      this.emit('playbackError', { message: 'Playback was blocked. Press play to continue.' });
    }
  }

  pause() {
    this.lastPlaying = false;
    this.lastPosition = this.getPosition();
    this.lastPositionAt = performance.now();
    this.media()?.pause().catch(() => {});
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  stop() {
    this.generation += 1;
    this.pending = null;
    this.loading = false;
    this.nativeLoaded = false;
    this.track = null;
    this.readyEmitted = false;
    this.endedEmitted = false;
    this.lastPlaying = false;
    this.lastBuffering = false;
    this.lastPosition = 0;
    this.nativeDuration = 0;
    this.emit('loading', false);
    this.media()?.stop().catch(() => {});
    this.emit('track', { track: null, source: this.source });
  }

  /** Native audio has no Web Audio graph; the room stage synthesises bars. */
  spectrum() {
    return null;
  }
}
