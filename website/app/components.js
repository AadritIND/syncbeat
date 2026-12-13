import { ctx } from './context.js';
import { artwork, durationOf, esc, fmtTime, icon, moodPalettes } from './util.js';

const trackCache = new Map();
const listCache = new Map();

export function rememberTracks(tracks) {
  for (const track of tracks || []) {
    if (track?.id) trackCache.set(track.id, track);
  }
}

export function getTrack(id) {
  return trackCache.get(id) || null;
}

export function rememberList(id, tracks) {
  if (!id) return;
  listCache.set(id, tracks || []);
  rememberTracks(tracks);
}

export function getList(id) {
  return listCache.get(id) || null;
}

export function trackRow(track, { index = 0, listId = '', extra = '', playing = false } = {}) {
  rememberTracks([track]);
  const favorite = ctx.isFavorite(track.id);
  const offline = ctx.isOffline?.(track.id) || false;
  const downloadable = Number(durationOf(track)) > 0;
  const duration = fmtTime(durationOf(track));
  const isPlaying = playing || ctx.player?.track?.id === track.id;
  return `
    <div class="track-row ${isPlaying ? 'playing' : ''}" data-track-row="${esc(track.id)}" data-list-id="${esc(listId)}">
      <span class="index">${isPlaying ? icon('volume-low') : index + 1}</span>
      <div class="track-art">
        ${artwork(track)}
        <button class="play-hover" data-track-action="play" data-track-id="${esc(track.id)}" data-list-id="${esc(listId)}" aria-label="Play ${esc(track.title)}">
          ${icon(isPlaying ? 'pause' : 'play')}
        </button>
      </div>
      <div class="track-meta">
        <div class="track-title" title="${esc(track.title)}">${esc(track.title)}</div>
        <div class="track-sub">${esc(track.author || 'YouTube')}</div>
      </div>
      <div class="track-actions">
        <span class="track-duration">${duration}</span>
        <button class="icon-btn ${favorite ? 'active' : ''}" data-track-action="fav" data-track-id="${esc(track.id)}" title="${favorite ? 'Remove from favorites' : 'Save to favorites'}">
          ${icon(favorite ? 'heart-fill' : 'heart')}
        </button>
        <button class="icon-btn" data-track-action="queue" data-track-id="${esc(track.id)}" title="Add to queue">
          ${icon('plus')}
        </button>
        <button class="icon-btn" data-track-action="playlist" data-track-id="${esc(track.id)}" title="Add to playlist">
          ${icon('playlist-plus')}
        </button>
        <button class="icon-btn ${offline ? 'active' : ''}" data-track-action="download" data-track-id="${esc(track.id)}" data-downloadable="${downloadable}" ${downloadable ? '' : 'disabled'} title="${downloadable ? (offline ? 'Remove download' : 'Download for offline') : 'Live streams can’t be downloaded'}">
          ${icon(offline ? 'download-done' : 'download')}
        </button>
        ${extra}
      </div>
    </div>
  `;
}

export function trackRows(tracks, { listId = '', startIndex = 0 } = {}) {
  rememberList(listId, tracks);
  return tracks.map((track, index) => trackRow(track, { index: startIndex + index, listId })).join('');
}

export function trackCard(track, { listId = '' } = {}) {
  rememberTracks([track]);
  return `
    <button class="track-card" data-track-action="play" data-track-id="${esc(track.id)}" data-list-id="${esc(listId)}" title="Play ${esc(track.title)}">
      <span class="track-card-art">
        ${artwork(track)}
        <span class="play-hover">${icon('play')}</span>
      </span>
      <span class="track-card-meta">
        <span class="track-card-title">${esc(track.title)}</span>
        <span class="track-card-sub">${esc(track.author || 'YouTube')}</span>
      </span>
    </button>
  `;
}

export function moodTiles() {
  return moodPalettes()
    .map(
      (mood) => `
      <button class="mood ${mood.className}" data-mood-query="${esc(mood.query)}">
        <span class="mood-glyph">${icon(mood.glyph)}</span>
        <h3>${esc(mood.title)}</h3>
        <p>${esc(mood.subtitle)}</p>
      </button>`
    )
    .join('');
}

export function emptyState({ iconName = 'music', title, sub = '', actions = '' }) {
  return `
    <div class="empty">
      <div class="empty-icon">${icon(iconName)}</div>
      <div class="empty-title">${esc(title)}</div>
      ${sub ? `<div class="empty-sub">${esc(sub)}</div>` : ''}
      ${actions ? `<div class="empty-actions">${actions}</div>` : ''}
    </div>
  `;
}

export function skeletonRows(count = 6) {
  return Array.from({ length: count })
    .map(
      () => `
      <div class="sk-row">
        <div class="skeleton sk-art"></div>
        <div class="sk-lines">
          <div class="skeleton sk-line" style="width:${46 + Math.round(Math.random() * 26)}%"></div>
          <div class="skeleton sk-line" style="width:${22 + Math.round(Math.random() * 16)}%"></div>
        </div>
      </div>`
    )
    .join('');
}

export function avatar(name, className = '') {
  return `<span class="avatar ${className}" style="background:${ctx.avatarGradient?.(name) || '#D64B2A'}">${esc(
    initialsOf(name)
  )}</span>`;
}

function initialsOf(name) {
  const parts = String(name || '?')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() || '').join('') || '?';
}

export function modalHead(title, sub = '', extra = '') {
  // Titles may mark one phrase with *asterisks* for the serif display accent.
  const titleHtml = esc(title).replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return `
    <div class="modal-head">
      <div class="modal-head-copy">
        <h3>${titleHtml}</h3>
        ${sub ? `<p class="modal-sub">${sub}</p>` : ''}
      </div>
      ${extra}
      <button class="icon-btn" data-close title="Close">${icon('close')}</button>
    </div>
  `;
}
