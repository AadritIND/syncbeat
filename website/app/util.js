export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

export function icon(name, className = '') {
  return `<svg class="ic ${className}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

export function art(track) {
  const raw = String(track?.thumbnail || '');
  if (/^https:\/\//.test(raw)) return raw;
  return track?.id ? `https://i.ytimg.com/vi/${encodeURIComponent(track.id)}/hqdefault.jpg` : '';
}

export function artwork(track, className = '') {
  const source = art(track);
  if (!source) {
    return `<div class="art ${className} art-fallback">${icon('music')}</div>`;
  }
  return `<img class="art ${className}" src="${esc(source)}" alt="" draggable="false" />`;
}

export function fmtTime(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const secs = value % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

export function durationOf(track) {
  return Math.max(0, Number(track?.durationSec) || 0);
}

export function initials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}

const AVATAR_GRADIENTS = ['#ff7a5c', '#0ea394', '#3f9dff', '#ffb43f', '#c9553c', '#4f8f83'];

export function avatarGradient(seed) {
  const text = String(seed || '');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function debounce(fn, wait = 200) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export function plural(count, word, pluralWord = `${word}s`) {
  return `${count} ${count === 1 ? word : pluralWord}`;
}

export function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return 'Still up?';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * True for loopback / LAN room-server URLs stored by older builds. Those can
 * only be reached from the same network, so syncBeat Cloud replaces them.
 */
export function isPrivateServerUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return false;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`);
    const host = url.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local')
    ) {
      return true;
    }
    if (/^10\./.test(host) || /^192\.168\./.test(host)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
    if (/^169\.254\./.test(host)) return true;
  } catch {
    return false;
  }
  return false;
}

export function moodPalettes() {
  return [
    {
      query: 'late night r&b mix',
      title: 'After hours',
      subtitle: 'Slow burns, low light',
      className: 'mood-amber',
      glyph: 'moon',
    },
    {
      query: 'lo-fi beats to study to',
      title: 'Deep focus',
      subtitle: 'Lo-fi, no vocals',
      className: 'mood-sage',
      glyph: 'disc',
    },
    {
      query: 'workout motivation music',
      title: 'Full send',
      subtitle: 'Fast, loud, relentless',
      className: 'mood-clay',
      glyph: 'bolt',
    },
    {
      query: 'indie chill playlist',
      title: 'Indie dusk',
      subtitle: 'Guitars with air in them',
      className: 'mood-sky',
      glyph: 'radio',
    },
    {
      query: 'punjabi hits 2025',
      title: 'Desi heat',
      subtitle: 'Punjabi and Bollywood',
      className: 'mood-olive',
      glyph: 'music',
    },
    {
      query: '2000s pop hits',
      title: 'Y2K replay',
      subtitle: 'The singles, untouched',
      className: 'mood-ink',
      glyph: 'headphones',
    },
  ];
}
