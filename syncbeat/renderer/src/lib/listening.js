/**
 * Listening receipts.
 *
 * Two collectors feed the same shape:
 * - desktop credits actual <audio> position deltas here;
 * - Android credits playback in the native service, then exposes the same
 *   day/artist/song maps through window.syncbeat.listening.
 *
 * The UI only reads the maps below, so both platforms render identically.
 */

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const KEEP_DAYS = 120;
const MAX_SONGS_PER_DAY = 120;
const MAX_ARTISTS_PER_DAY = 120;
const PLAY_MS = 20_000;

export function dayKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return dayKey(new Date());
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function emptyListening() {
  return { days: {} };
}

function text(value, max, fallback = '') {
  const clean = String(value ?? '').trim();
  return clean ? clean.slice(0, max) : fallback;
}

function count(value) {
  return Math.max(0, Math.round(Number(value) || 0));
}

function artUrl(value) {
  const raw = String(value || '').trim();
  return /^https:\/\//i.test(raw) ? raw.slice(0, 400) : '';
}

function blankDay() {
  return { ms: 0, plays: 0, hours: Array(24).fill(0), artists: {}, songs: {} };
}

function trimMap(map, limit) {
  const entries = Object.entries(map);
  if (entries.length <= limit) return;
  entries
    .sort((a, b) => count(a[1].ms) - count(b[1].ms))
    .slice(0, entries.length - limit)
    .forEach(([key]) => delete map[key]);
}

export function normalizeListening(raw) {
  const days = raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object' ? raw.days : {};
  const keys = Object.keys(days)
    .filter((key) => DAY_PATTERN.test(key))
    .sort()
    .slice(-KEEP_DAYS);
  const out = emptyListening();

  for (const key of keys) {
    const source = days[key] && typeof days[key] === 'object' ? days[key] : {};
    const day = blankDay();
    day.ms = count(source.ms);
    day.plays = count(source.plays);

    if (Array.isArray(source.hours)) {
      for (let hour = 0; hour < 24; hour += 1) day.hours[hour] = count(source.hours[hour]);
    }

    if (source.artists && typeof source.artists === 'object') {
      for (const [name, entry] of Object.entries(source.artists)) {
        const cleanName = text(name, 120);
        if (!cleanName || !entry || typeof entry !== 'object') continue;
        day.artists[cleanName] = {
          ms: count(entry.ms),
          plays: count(entry.plays),
        };
      }
    }

    if (source.songs && typeof source.songs === 'object') {
      for (const [id, entry] of Object.entries(source.songs)) {
        const cleanId = text(id, 40);
        if (!cleanId || !entry || typeof entry !== 'object') continue;
        day.songs[cleanId] = {
          id: cleanId,
          title: text(entry.title, 200, 'Unknown track'),
          artist: text(entry.artist, 120, 'YouTube'),
          thumbnail: artUrl(entry.thumbnail),
          ms: count(entry.ms),
          plays: count(entry.plays),
        };
      }
    }

    trimMap(day.artists, MAX_ARTISTS_PER_DAY);
    trimMap(day.songs, MAX_SONGS_PER_DAY);
    out.days[key] = day;
  }

  return out;
}

/**
 * Add actual listening time to one local day. Mutates the normalized object.
 */
export function recordListening(data, { track, ms, at = Date.now(), countPlay = false } = {}) {
  const listening = data && typeof data === 'object' ? data : emptyListening();
  if (!listening.days || typeof listening.days !== 'object') listening.days = {};

  const elapsed = Math.min(60_000, count(ms));
  if (!elapsed && !countPlay) return listening;

  const key = dayKey(new Date(at));
  const date = new Date(at);
  const hour = Math.min(23, Math.max(0, date.getHours()));
  const day = listening.days[key] || (listening.days[key] = blankDay());

  day.ms += elapsed;
  day.hours[hour] += elapsed;

  if (track?.id) {
    const id = text(track.id, 40);
    const title = text(track.title, 200, 'Unknown track');
    const artist = text(track.author || track.artist, 120, 'YouTube');
    const thumbnail = artUrl(track.thumbnail);

    const song = day.songs[id] || (day.songs[id] = { id, title, artist, thumbnail, ms: 0, plays: 0 });
    song.title = title;
    song.artist = artist;
    if (thumbnail) song.thumbnail = thumbnail;
    song.ms += elapsed;
    if (countPlay) song.plays += 1;

    const artistEntry = day.artists[artist] || (day.artists[artist] = { ms: 0, plays: 0 });
    artistEntry.ms += elapsed;
    if (countPlay) artistEntry.plays += 1;

    if (countPlay) day.plays += 1;
  }

  // Keep the file bounded even after a very long session.
  if (Object.keys(day.songs).length > MAX_SONGS_PER_DAY) trimMap(day.songs, MAX_SONGS_PER_DAY);
  if (Object.keys(day.artists).length > MAX_ARTISTS_PER_DAY) trimMap(day.artists, MAX_ARTISTS_PER_DAY);

  return listening;
}

function topByMs(map, limit = 1) {
  return Object.values(map)
    .filter((entry) => entry && count(entry.ms) > 0)
    .sort((a, b) => count(b.ms) - count(a.ms) || count(b.plays) - count(a.plays))
    .slice(0, limit);
}

function sumHours(hours, from, to) {
  let total = 0;
  for (let hour = from; hour <= to; hour += 1) total += count(hours[hour]);
  return total;
}

function currentStreak(days, now) {
  const active = new Set(Object.keys(days).filter((key) => count(days[key]?.ms) > 0));
  if (!active.size) return 0;
  const cursor = new Date(now);
  if (!active.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (active.has(dayKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function formatMinutes(ms, { compact = false } = {}) {
  const minutes = Math.round(count(ms) / 60_000);
  if (!minutes) return compact ? '0m' : '0 min';
  if (minutes < 60) return compact ? `${minutes}m` : `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (compact) return rest ? `${hours}h ${rest}m` : `${hours}h`;
  return rest ? `${hours}h ${rest}m` : `${hours} hr`;
}

export function formatHour(hour) {
  const clean = ((Number(hour) || 0) % 24 + 24) % 24;
  if (clean === 0) return '12 AM';
  if (clean < 12) return `${clean} AM`;
  if (clean === 12) return '12 PM';
  return `${clean - 12} PM`;
}

export function dayLabel(key) {
  const date = new Date(`${key}T12:00:00`);
  if (Number.isNaN(date.getTime())) return key;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function statsFor(data, scope = 'month', now = new Date()) {
  const listening = normalizeListening(data);
  const today = dayKey(now);
  const month = today.slice(0, 7);
  const cutoff = (days) => dayKey(new Date(now.getTime() - (days - 1) * 86_400_000));
  const keys = Object.keys(listening.days)
    .filter((key) => {
      if (scope === 'today') return key === today;
      if (scope === 'week') return key >= cutoff(7) && key <= today;
      if (scope === '30d') return key >= cutoff(30) && key <= today;
      return key.startsWith(month);
    })
    .sort();

  const artists = {};
  const songs = {};
  const hours = Array(24).fill(0);
  let totalMs = 0;
  let plays = 0;

  for (const key of keys) {
    const day = listening.days[key];
    totalMs += count(day.ms);
    plays += count(day.plays);
    for (let hour = 0; hour < 24; hour += 1) hours[hour] += count(day.hours[hour]);
    for (const [name, entry] of Object.entries(day.artists)) {
      const current = artists[name] || (artists[name] = { name, ms: 0, plays: 0 });
      current.ms += count(entry.ms);
      current.plays += count(entry.plays);
    }
    for (const [id, entry] of Object.entries(day.songs)) {
      const current = songs[id] || (songs[id] = { ...entry, ms: 0, plays: 0 });
      current.ms += count(entry.ms);
      current.plays += count(entry.plays);
    }
  }

  const topArtist = topByMs(artists, 1)[0] || null;
  const topSong = topByMs(songs, 1)[0] || null;
  const peakHour = hours.reduce((best, value, hour) => (value > hours[best] ? hour : best), 0);

  let peakStart = 0;
  let peakValue = -1;
  for (let hour = 0; hour < 24; hour += 1) {
    const value = hours[hour] + hours[(hour + 1) % 24];
    if (value > peakValue) {
      peakValue = value;
      peakStart = hour;
    }
  }

  const dayRows = keys
    .map((key) => ({
      key,
      label: dayLabel(key),
      ms: count(listening.days[key].ms),
      plays: count(listening.days[key].plays),
    }))
    .filter((row) => row.ms > 0)
    .sort((a, b) => b.key.localeCompare(a.key));

  const busiest = dayRows.reduce((best, row) => (!best || row.ms > best.ms ? row : best), null);
  const activeDays = dayRows.length;
  const uniqueSongs = Object.keys(songs).length;
  const uniqueArtists = Object.keys(artists).length;
  const lateMs = sumHours(hours, 22, 23) + sumHours(hours, 0, 3);
  const primeMs = sumHours(hours, 19, 23);
  const morningMs = sumHours(hours, 5, 11);
  const afternoonMs = sumHours(hours, 12, 18);

  return {
    scope,
    keys,
    days: dayRows,
    totalMs,
    minutes: Math.round(totalMs / 60_000),
    plays,
    uniqueSongs,
    uniqueArtists,
    topArtist,
    topSong,
    topArtists: topByMs(artists, 5),
    topSongs: topByMs(songs, 5),
    hours,
    peakHour,
    peakStart,
    peakWindow: `${formatHour(peakStart)}–${formatHour((peakStart + 2) % 24)}`,
    peakMs: peakValue,
    streak: currentStreak(listening.days, now),
    busiestDay: busiest,
    avgMinutes: activeDays ? Math.round(totalMs / activeDays / 60_000) : 0,
    repeatRate: uniqueSongs ? plays / uniqueSongs : 0,
    lateMs,
    primeMs,
    morningMs,
    afternoonMs,
    maxDayMs: dayRows.reduce((max, row) => Math.max(max, row.ms), 0),
  };
}

export function vibeFor(stats, name = '') {
  if (!stats.totalMs) {
    return ['No receipts yet. Press play and let the stats cook.'];
  }

  const lines = [];
  const who = text(name, 24).split(' ')[0] || 'You';
  const hours = Math.round(stats.totalMs / 3_600_000);

  if (hours >= 2) lines.push(who === 'You' ? `You're ${hours}h deep. Certified listening era.` : `${who} is ${hours}h deep. Certified listening era.`);
  if (stats.topArtist) lines.push(`${stats.topArtist.name} has you in a chokehold.`);
  if (stats.topSong && stats.topSong.plays >= 3) {
    lines.push(`“${stats.topSong.title}” is your emotional support song.`);
  }
  if (stats.streak >= 3) lines.push(`${stats.streak} days in a row. You're so back.`);
  if (stats.repeatRate >= 3) lines.push('Repeat game is lowkey unhinged. We respect it.');
  if (stats.lateMs > stats.morningMs && stats.lateMs > stats.afternoonMs) {
    lines.push('Night-owl behavior detected. Touch grass at sunrise.');
  } else if (stats.morningMs > stats.lateMs && stats.morningMs > stats.afternoonMs) {
    lines.push('Up early with the aux. Main character behavior.');
  }
  if (!lines.length) lines.push('The aux is safe with you. No cap.');

  return lines.slice(0, 3);
}

export function loadListening(api, store) {
  if (api?.platform === 'android' && api.listening?.get) {
    return api.listening
      .get()
      .then((raw) => normalizeListening(raw))
      .catch(() => normalizeListening(store?.data?.listening));
  }
  return Promise.resolve(normalizeListening(store?.data?.listening));
}

function playThreshold(track) {
  const duration = Number(track?.durationSec) || 0;
  if (duration > 0 && duration < 40) return duration * 500;
  return PLAY_MS;
}

/**
 * Desktop collector. Android uses the native service instead, so this returns
 * a no-op there and the two never double-count.
 */
export function attachListeningTracker(player, store, api) {
  if (!player || !store || api?.platform === 'android') return () => {};

  let current = null;
  let lastPosition = null;
  let pendingMs = 0;
  let pendingPlay = false;

  function flush() {
    const elapsed = Math.round(pendingMs);
    const played = pendingPlay;
    pendingMs = 0;
    pendingPlay = false;
    if (!current || (!elapsed && !played)) return;
    store.recordListening({
      track: current.track,
      ms: elapsed,
      at: Date.now(),
      countPlay: played,
    });
  }

  const offTrack = player.on('track', ({ track }) => {
    flush();
    current = track
      ? { track, listenedMs: 0, counted: false }
      : null;
    lastPosition = track ? 0 : null;
  });

  const offTime = player.on('time', (position) => {
    const next = Number(position) || 0;
    if (!current || !player.playing) {
      lastPosition = next;
      return;
    }
    if (lastPosition == null) {
      lastPosition = next;
      return;
    }

    const delta = next - lastPosition;
    lastPosition = next;
    if (delta <= 0 || delta > 5) return;

    const elapsed = delta * 1000;
    pendingMs += elapsed;
    current.listenedMs += elapsed;

    if (!current.counted && current.listenedMs >= playThreshold(current.track)) {
      current.counted = true;
      pendingPlay = true;
    }
  });

  const offState = player.on('state', ({ playing }) => {
    if (!playing) flush();
    lastPosition = player.getPosition();
  });

  const offEnded = player.on('ended', flush);
  const onHide = () => {
    if (document.visibilityState === 'hidden') flush();
  };
  const onPageHide = () => flush();
  const timer = setInterval(flush, 5000);

  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('beforeunload', onPageHide);

  return () => {
    flush();
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('beforeunload', onPageHide);
    offTrack();
    offTime();
    offState();
    offEnded();
  };
}
