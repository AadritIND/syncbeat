export function art(track) {
  const raw = String(track?.thumbnail || '');
  if (/^https:\/\//.test(raw)) return raw;
  return track?.id ? `https://i.ytimg.com/vi/${encodeURIComponent(track.id)}/hqdefault.jpg` : '';
}

export function fmtTime(seconds) {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const secs = value % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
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

const AVATAR_COLORS = ['#A5C45A', '#6E9C8F', '#B58C63', '#7C8FB8', '#B27A72', '#8A9F5E'];

export function avatarColor(seed) {
  const text = String(seed || '');
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export const MAX_AVATAR_CHARS = 40000;
const AVATAR_DATA_URL = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

export function cleanUsername(value) {
  return String(value || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, 24);
}

export function cleanAvatar(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || raw.length > MAX_AVATAR_CHARS || !AVATAR_DATA_URL.test(raw)) return '';
  return raw;
}

export async function avatarFromFile(file) {
  if (!file || !String(file.type || '').startsWith('image/')) {
    throw new Error('Pick an image file.');
  }
  if (Number(file.size) > 12 * 1024 * 1024) {
    throw new Error('That picture is too large. Pick one under 12 MB.');
  }
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read that picture. Try another one.'));
    reader.readAsDataURL(file);
  });
  const image = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that picture. Try another one.'));
    img.src = url;
  });
  const size = 192;
  const sourceSize = Math.min(image.naturalWidth || image.width, image.naturalHeight || image.height);
  if (!sourceSize) throw new Error('Could not read that picture. Try another one.');
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare that picture.');
  ctx.fillStyle = '#f5f4ef';
  ctx.fillRect(0, 0, size, size);
  const sx = ((image.naturalWidth || image.width) - sourceSize) / 2;
  const sy = ((image.naturalHeight || image.height) - sourceSize) / 2;
  ctx.drawImage(image, sx, sy, sourceSize, sourceSize, 0, 0, size, size);
  for (const quality of [0.8, 0.68, 0.55]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= MAX_AVATAR_CHARS) return dataUrl;
  }
  throw new Error('That picture is too detailed. Pick a simpler one.');
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export const TRACK_DRAG_TYPE = 'application/x-syncbeat-track';
export const QUEUE_DRAG_TYPE = 'application/x-syncbeat-queue-index';

export function writeTrackDrag(event, track) {
  if (!event?.dataTransfer || !track?.id) return;
  const payload = {
    id: track.id,
    title: track.title || '',
    author: track.author || '',
    thumbnail: track.thumbnail || '',
    durationSec: Number(track.durationSec) || 0,
  };
  try {
    event.dataTransfer.setData(TRACK_DRAG_TYPE, JSON.stringify(payload));
    event.dataTransfer.setData('text/plain', payload.title || payload.id);
    event.dataTransfer.effectAllowed = 'copy';
  } catch {
    /* drag data unavailable */
  }
}

export function readTrackDrag(event) {
  try {
    const raw = event?.dataTransfer?.getData(TRACK_DRAG_TYPE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.id ? parsed : null;
  } catch {
    return null;
  }
}

export function hasTrackDrag(event) {
  try {
    return Array.from(event?.dataTransfer?.types || []).includes(TRACK_DRAG_TYPE);
  } catch {
    return false;
  }
}

export async function copyText(value) {
  const text = String(value ?? '');
  if (!text) return false;
  try {
    if (window.syncbeat?.clipboard?.write) {
      const ok = await window.syncbeat.clipboard.write(text);
      if (ok) return true;
    }
  } catch {
    /* desktop clipboard bridge unavailable — try the web path */
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* clipboard permission unavailable — try the legacy path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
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

export function parseJoinTarget(raw) {
  const text = String(raw || '').trim();
  let code = text;
  try {
    const url = new URL(text);
    if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) {
      code = url.searchParams.get('room') || '';
    }
  } catch {
    const match = text.match(/[?&]room=([^&\s]+)/i);
    if (match) code = decodeURIComponent(match[1]);
  }
  return { code: cleanCodeInput(code) };
}

export function isCoarsePointer() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

export function cleanCodeInput(raw) {
  let value = String(raw || '').trim();
  if (!value) return '';
  const match = value.match(/[?&]room=([^&\s]+)/i);
  if (match) value = decodeURIComponent(match[1]);
  value = value.replace(/\s+/g, '');
  const direct = value.match(/^[a-zA-Z0-9]{4,8}$/);
  if (direct) return direct[0].toUpperCase();
  return value.slice(0, 8).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function moodPalettes() {
  return [
    {
      query: 'late night r&b mix',
      title: 'After hours',
      subtitle: 'Slow burns, low light',
      tone: 'amber',
      icon: 'moon',
    },
    {
      query: 'lo-fi beats to study to',
      title: 'Deep focus',
      subtitle: 'Lo-fi, no vocals',
      tone: 'sage',
      icon: 'disc',
    },
    {
      query: 'workout motivation music',
      title: 'Full send',
      subtitle: 'Fast, loud, relentless',
      tone: 'clay',
      icon: 'bolt',
    },
    {
      query: 'indie chill playlist',
      title: 'Indie dusk',
      subtitle: 'Guitars with air in them',
      tone: 'sky',
      icon: 'radio',
    },
    {
      query: 'punjabi hits 2025',
      title: 'Desi heat',
      subtitle: 'Punjabi and Bollywood',
      tone: 'olive',
      icon: 'music',
    },
    {
      query: '2000s pop hits',
      title: 'Y2K replay',
      subtitle: 'The singles, untouched',
      tone: 'ink',
      icon: 'headphones',
    },
  ];
}

export const TRENDING = [
  'Blinding Lights',
  'Arijit Singh',
  'lo-fi beats',
  'Arctic Monkeys',
  'Punjabi hits',
  'Taylor Swift',
  'Daft Punk',
];
