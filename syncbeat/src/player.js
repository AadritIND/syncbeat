/**
 * Thin, reliable wrapper around one <audio> element.
 * Streams come from the app's loopback proxy, so seeking, CORS and the
 * Web Audio analyser all work without special cases.
 */
export class Player {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.crossOrigin = 'anonymous';
    this.audio.volume = 0.8;
    this.audio.preservesPitch = true;
    this.audio.autoplay = false;

    this.track = null;
    this.source = 'solo';
    this.generation = 0;
    this.pending = null;
    this.loading = false;
    this.audioContext = null;
    this.analyser = null;
    this.frequency = null;
    this.handlers = new Map();

    this.audio.addEventListener('loadedmetadata', () => this.handleMetadata());
    this.audio.addEventListener('canplay', () => this.emit('canplay', { track: this.track }));
    this.audio.addEventListener('play', () => this.emit('state', { playing: true }));
    this.audio.addEventListener('pause', () => this.emit('state', { playing: false }));
    this.audio.addEventListener('waiting', () => this.emit('buffering', true));
    this.audio.addEventListener('playing', () => this.emit('buffering', false));
    this.audio.addEventListener('timeupdate', () => this.emit('time', this.getPosition()));
    this.audio.addEventListener('ended', () => this.emit('ended', { track: this.track }));
    this.audio.addEventListener('volumechange', () =>
      this.emit('volume', { volume: this.audio.volume, muted: this.audio.muted })
    );
    this.audio.addEventListener('error', () => {
      if (!this.audio.src) return;
      this.loading = false;
      this.emit('error', { track: this.track, message: 'Could not play this track.' });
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

  get playing() {
    return !this.audio.paused && !this.audio.ended;
  }

  get buffered() {
    return this.audio.readyState < 3;
  }

  getPosition() {
    return Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;
  }

  getDuration() {
    const value = Number(this.audio.duration);
    return Number.isFinite(value) && value > 0 ? value : Number(this.track?.durationSec) || 0;
  }

  setVolume(volume, { muted = false } = {}) {
    const clean = Math.min(1, Math.max(0, Number(volume)));
    this.audio.volume = clean;
    this.audio.muted = Boolean(muted);
  }

  setMuted(muted) {
    this.audio.muted = Boolean(muted);
  }

  setPitchSafe(rate) {
    this.audio.playbackRate = Math.min(1.12, Math.max(0.88, Number(rate) || 1));
    this.audio.preservesPitch = true;
  }

  seek(seconds) {
    const target = Math.max(0, Number(seconds) || 0);
    try {
      if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
        this.audio.currentTime = Math.min(target, this.audio.duration - 0.05);
      } else {
        this.audio.currentTime = target;
      }
    } catch {
      /* ignore seek before metadata */
    }
  }

  load(track, { startAt = 0, autoplay = true, source = 'solo' } = {}) {
    if (!track?.id) return;
    const token = ++this.generation;
    this.track = track;
    this.source = source;
    this.loading = true;
    this.pending = { token, startAt, autoplay };
    this.emit('loading', true);
    this.audio.src = `/api/stream/${encodeURIComponent(track.id)}`;
    this.audio.load();
    this.emit('track', { track, source, token });
  }

  stop() {
    this.generation += 1;
    this.pending = null;
    this.loading = false;
    this.track = null;
    this.emit('loading', false);
    try {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    } catch {
      /* ignore */
    }
    this.emit('track', { track: null, source: this.source });
  }

  handleMetadata() {
    const pending = this.pending;
    if (!pending) {
      this.emit('ready', { track: this.track, token: this.generation });
      return;
    }
    if (pending.token !== this.generation) return;
    this.pending = null;
    this.loading = false;
    this.emit('loading', false);
    if (pending.startAt > 0.25) this.seek(pending.startAt);
    this.emit('ready', { track: this.track, token: pending.token });
    if (pending.autoplay) {
      this.play();
    }
  }

  async play() {
    this.ensureGraph();
    if (!this.audio.src) return;
    try {
      await this.audio.play();
    } catch (error) {
      if (error?.name !== 'AbortError') {
        this.emit('playbackError', { message: 'Playback was blocked. Press play to continue.' });
      }
    }
  }

  pause() {
    this.audio.pause();
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  ensureGraph() {
    if (this.analyser) {
      if (this.audioContext?.state === 'suspended') this.audioContext.resume().catch(() => {});
      return;
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.audioContext = new AudioCtx();
      const source = this.audioContext.createMediaElementSource(this.audio);
      const analyser = this.audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;
      source.connect(analyser);
      analyser.connect(this.audioContext.destination);
      this.analyser = analyser;
      this.frequency = new Uint8Array(analyser.frequencyBinCount);
      if (this.audioContext.state === 'suspended') this.audioContext.resume().catch(() => {});
    } catch {
      this.analyser = null;
    }
  }

  spectrum() {
    if (!this.analyser || !this.frequency) return null;
    this.analyser.getByteFrequencyData(this.frequency);
    return this.frequency;
  }
}
