/**
 * Thin, reliable wrapper around one <audio> element.
 * Streams come from the app's loopback proxy, so seeking, CORS and the
 * Web Audio analyser all work without special cases.
 */
const MAX_RECOVERIES = 8;
const STALL_MS = 12000;

function isWebPlatform() {
  return typeof window !== 'undefined' && window.syncbeat?.platform === 'web';
}
const BUFFERED_STALL_MS = 25000;
const LOAD_STALL_MS = 25000;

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

    // Recovery state. A stream can die in the middle of a song (expired
    // upstream URL, dropped connection). The player reloads it from the same
    // position instead of stopping and showing an error.
    this.wantsPlay = false;
    this.recovering = false;
    this.givenUp = false;
    this.recoveries = 0;
    this.lastRecoveryAt = 0;
    this.lastProgressAt = performance.now();
    this.lastProgressPosition = 0;
    this.recoveryTimer = null;
    this.hasPlayed = false;
    this.lastResumeAt = 0;
    this.gestureCleanup = null;
    this.watchdog = setInterval(() => this.watchStream(), 2000);

    this.audio.addEventListener('loadedmetadata', () => this.handleMetadata());
    this.audio.addEventListener('canplay', () => {
      this.lastProgressAt = performance.now();
      this.emit('canplay', { track: this.track });
    });
    this.audio.addEventListener('play', () => this.emit('state', { playing: true }));
    this.audio.addEventListener('pause', () => this.emit('state', { playing: false }));
    this.audio.addEventListener('waiting', () => this.emit('buffering', true));
    this.audio.addEventListener('playing', () => {
      this.lastProgressAt = performance.now();
      this.hasPlayed = true;
      this.emit('buffering', false);
    });
    this.audio.addEventListener('timeupdate', () => this.handleTimeUpdate());
    this.audio.addEventListener('ended', () => {
      this.wantsPlay = false;
      this.emit('ended', { track: this.track });
    });
    this.audio.addEventListener('volumechange', () =>
      this.emit('volume', { volume: this.audio.volume, muted: this.audio.muted })
    );
    this.audio.addEventListener('error', () => this.handleMediaError());

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        this.resumeGraph();
        if (this.wantsPlay && this.audio.src && this.audio.paused && !this.audio.ended) this.play();
      });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        if (this.wantsPlay && this.track && this.audio.paused) this.recover('online');
      });
    }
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

  get volume() {
    return this.audio.volume;
  }

  get muted() {
    return this.audio.muted;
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
    this.lastProgressAt = performance.now();
    this.lastProgressPosition = target;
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

  streamUrl(path) {
    const base =
      typeof window !== 'undefined' && typeof window.SYNCBEAT_STREAM_BASE === 'string'
        ? window.SYNCBEAT_STREAM_BASE.replace(/\/+$/, '')
        : '';
    return `${base}${path}`;
  }

  load(track, { startAt = 0, autoplay = true, source = 'solo' } = {}) {
    if (!track?.id) return;
    const token = ++this.generation;
    this.track = track;
    this.source = source;
    this.loading = true;
    this.pending = { token, startAt, autoplay };
    this.wantsPlay = Boolean(autoplay);
    this.hasPlayed = false;
    this.lastResumeAt = 0;
    this.resetRecovery();
    this.emit('loading', true);
    this.audio.src = this.streamUrl(`/api/stream/${encodeURIComponent(track.id)}`);
    this.audio.load();
    this.emit('track', { track, source, token });
  }

  stop() {
    this.generation += 1;
    this.pending = null;
    this.loading = false;
    this.track = null;
    this.wantsPlay = false;
    this.hasPlayed = false;
    this.resetRecovery();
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

  handleTimeUpdate() {
    const position = this.getPosition();
    if (Math.abs(position - this.lastProgressPosition) > 0.05) {
      this.lastProgressPosition = position;
      this.lastProgressAt = performance.now();
      if (this.recoveries > 0 && performance.now() - this.lastRecoveryAt > 25000) {
        this.recoveries = 0;
      }
    }
    this.emit('time', position);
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
    this.lastProgressAt = performance.now();
    this.emit('loading', false);
    if (pending.startAt > 0.25) this.seek(pending.startAt);
    this.emit('ready', { track: this.track, token: pending.token });
    if (pending.autoplay) {
      this.wantsPlay = true;
      this.play();
    }
  }

  handleMediaError() {
    if (!this.audio.src) return;
    // Aborted loads are normal when a new source replaces the old one.
    if (this.audio.error?.code === 1) return;
    this.loading = false;
    this.emit('loading', false);
    if (this.wantsPlay) {
      this.recover('error');
      return;
    }
    this.emit('buffering', false);
  }

  /** Reload the same track from its current position after a stream failure. */
  recover(reason) {
    if (!this.track?.id || this.recovering) return;
    const trackId = this.track.id;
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
      clearTimeout(this.recoveryTimer);
      this.recoveryTimer = setTimeout(() => {
        this.recovering = false;
        if (this.track?.id !== trackId) return;
        this.recoveries = 0;
        this.recover('slow');
      }, 15000);
      return;
    }
    const position = Math.max(0, this.getPosition());
    const resumeAfter = this.wantsPlay;
    this.recovering = true;
    this.recoveries += 1;
    this.lastRecoveryAt = performance.now();
    this.loading = true;
    this.emit('loading', true);
    this.emit('buffering', true);

    // Retry a failed load at once; a new request often reaches a healthy
    // server right away. The web relay can refuse a few requests in a row from
    // a busy edge, so the web app retries a few more times straight away.
    // Later retries back off so a long outage is calm.
    const instant = isWebPlatform() ? 4 : 1;
    const delay =
      this.recoveries <= instant ? 0 : Math.min(5000, 300 * 2 ** (this.recoveries - instant - 1));
    clearTimeout(this.recoveryTimer);
    this.recoveryTimer = setTimeout(() => {
      this.recovering = false;
      if (this.track?.id !== trackId) return;
      const token = ++this.generation;
      this.pending = { token, startAt: position, autoplay: resumeAfter };
      this.lastProgressAt = performance.now();
      this.lastProgressPosition = position;
      if (typeof console !== 'undefined' && this.recoveries > 1) {
        console.warn(`[player] stream recovery ${this.recoveries} (${reason})`);
      }
      try {
        // After the first failed attempt, ask the server to stream the song
        // instead of replaying a downloaded file that may be damaged.
        const bypass = this.recoveries >= 2 ? '&stream=1' : '';
        this.audio.src = this.streamUrl(`/api/stream/${encodeURIComponent(trackId)}?retry=${Date.now()}${bypass}`);
        this.audio.load();
      } catch {
        /* the next error or watchdog tick will retry */
      }
    }, delay);
  }

  /** Watch for a stream that stopped producing audio without firing an error. */
  watchStream() {
    if (!this.track?.id || this.recovering || this.givenUp) return;
    if (!this.wantsPlay) return;
    const stalledFor = performance.now() - this.lastProgressAt;

    if (this.pending) {
      if (stalledFor > LOAD_STALL_MS) this.recover('load');
      return;
    }
    // The system can pause the element on its own (audio device change,
    // sleep, focus loss). The user did not ask for a pause, so resume.
    if (this.audio.paused && !this.audio.ended && this.hasPlayed) {
      if (performance.now() - this.lastResumeAt > 5000) {
        this.lastResumeAt = performance.now();
        this.play();
      }
      return;
    }
    if (this.audio.paused || this.audio.ended) return;

    const position = this.getPosition();
    let ahead = 0;
    try {
      const ranges = this.audio.buffered;
      for (let index = 0; index < ranges.length; index += 1) {
        if (ranges.start(index) <= position + 0.25) {
          ahead = Math.max(ahead, ranges.end(index) - position);
        }
      }
    } catch {
      ahead = 0;
    }

    if (stalledFor > (ahead > 2 ? BUFFERED_STALL_MS : STALL_MS)) this.recover('stall');
  }

  resetRecovery() {
    clearTimeout(this.recoveryTimer);
    this.recoveryTimer = null;
    this.recovering = false;
    this.givenUp = false;
    this.recoveries = 0;
    this.lastRecoveryAt = 0;
    this.lastProgressAt = performance.now();
    this.lastProgressPosition = this.getPosition();
  }

  resumeGraph() {
    if (this.audioContext?.state === 'suspended') this.audioContext.resume().catch(() => {});
  }

  /** Wait for a real click or key press, then resume without an error toast. */
  armGestureResume() {
    if (this.gestureCleanup) return;
    const events = ['pointerdown', 'keydown', 'touchstart'];
    const resume = () => {
      this.gestureCleanup?.();
      this.gestureCleanup = null;
      if (this.wantsPlay && this.audio.paused) this.play();
    };
    const timer = setTimeout(() => {
      this.gestureCleanup?.();
      this.gestureCleanup = null;
    }, 20000);
    this.gestureCleanup = () => {
      clearTimeout(timer);
      for (const name of events) window.removeEventListener(name, resume, true);
    };
    for (const name of events) window.addEventListener(name, resume, true);
  }

  async play() {
    this.ensureGraph();
    if (!this.audio.src) return;
    this.lastResumeAt = performance.now();
    // A new press on play is a fresh start: clear the old attempts and retry
    // the stream from the saved position.
    if (this.givenUp) {
      this.wantsPlay = true;
      this.resetRecovery();
      this.recover('user');
      return;
    }
    this.wantsPlay = true;
    try {
      await this.audio.play();
      this.lastProgressAt = performance.now();
    } catch (error) {
      const name = String(error?.name || '');
      if (name === 'AbortError') return;
      if (name === 'NotAllowedError') {
        // The system blocked autoplay. Resume silently on the next gesture.
        this.armGestureResume();
        return;
      }
      // A failed stream rejects with NotSupportedError. Recover it instead of
      // telling the user that playback was blocked.
      this.recover('play');
    }
  }

  pause() {
    this.wantsPlay = false;
    this.audio.pause();
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  ensureGraph() {
    if (this.analyser) {
      this.resumeGraph();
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
      this.resumeGraph();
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
