import { useEffect, useReducer, useState, useSyncExternalStore } from 'react';
import { store } from './store.js';

/** Subscribe a component to store saves. */
export function useStoreData() {
  const version = useSyncExternalStore(
    store.subscribe,
    store.getVersion,
    store.getVersion
  );
  // Reference the version so callers re-render on every save.
  void version;
  return store.data;
}

/** Subscribe to the shared audio player's coarse state. */
export function usePlayerSnapshot(player) {
  const [, bump] = useReducer((value) => value + 1, 0);
  useEffect(() => {
    const events = [
      'state',
      'loading',
      'track',
      'ready',
      'ended',
      'error',
      'playbackError',
      'canplay',
      'buffering',
      'volume',
    ];
    const offs = events.map((event) => player.on(event, bump));
    return () => offs.forEach((off) => off());
  }, [player]);

  return {
    track: player.track,
    source: player.source,
    playing: player.playing,
    loading: player.loading,
    volume: Number.isFinite(player.volume) ? player.volume : 0.8,
    muted: Boolean(player.muted),
  };
}

/** Re-render at a steady interval. Used for progress labels and seek bars. */
export function useNow(intervalMs = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function useReducedMotion() {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return undefined;
    const onChange = () => setReduced(media.matches);
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);
  return Boolean(reduced);
}
