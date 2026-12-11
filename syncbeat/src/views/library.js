import { ctx } from '../context.js';
import { store } from '../store.js';
import { art, avatarGradient, esc, icon, initials, plural } from '../util.js';
import { formatMinutes, loadListening, statsFor, vibeFor } from '../listening.js';
import { emptyState, modalHead, rememberList, trackRow, trackRows } from '../components.js';

let activeTab = 'favorites';
let receiptScope = 'month';

export function renderLibrary(root) {
  const favorites = store.data.favorites;
  const history = store.data.history;
  const playlists = store.data.playlists;
  const offline = ctx.offlineTracks?.() || [];
  rememberList('library-favorites', favorites);
  rememberList('library-history', history);
  rememberList('library-downloads', offline);

  root.innerHTML = `
    <div class="page">
      <div class="lib-head">
        <div>
          <span class="eyebrow">The collection</span>
          <h1>Your <em>library.</em></h1>
          <p>${plural(favorites.length, 'favorite')} / ${plural(history.length, 'track')} played / ${plural(
            playlists.length,
            'playlist'
          )} / ${plural(offline.length, 'download')}</p>
        </div>
      </div>

      <div class="segmented">
        <button class="seg ${activeTab === 'favorites' ? 'active' : ''}" data-tab="favorites">${icon('heart')} Favorites</button>
        <button class="seg ${activeTab === 'history' ? 'active' : ''}" data-tab="history">${icon('clock')} Recent</button>
        <button class="seg ${activeTab === 'downloads' ? 'active' : ''}" data-tab="downloads">${icon('download')} Downloads</button>
        <button class="seg ${activeTab === 'playlists' ? 'active' : ''}" data-tab="playlists">${icon('library')} Playlists</button>
      </div>

      <div id="library-body"></div>
    </div>
  `;

  root.querySelectorAll('[data-tab]').forEach((button) => {
    button.addEventListener('click', () => {
      activeTab = button.dataset.tab;
      renderLibrary(root);
    });
  });

  const body = root.querySelector('#library-body');

  if (activeTab === 'favorites') {
    if (!favorites.length) {
      body.innerHTML = emptyState({
        iconName: 'heart',
        title: 'Nothing kept yet',
        sub: 'Tap the heart on any track and it stays here for the next session.',
        actions: `<button class="btn btn-primary btn-sm" data-go="search">${icon('search')} Find music</button>`,
      });
    } else {
      body.innerHTML = `
        <div class="panel-head" style="padding-left:2px">
          <span class="panel-title">Saved / ${plural(favorites.length, 'track')}</span>
          <button class="link-btn" id="play-favorites">${icon('play')} Play all</button>
        </div>
        <div class="result-list">${trackRows(favorites, { listId: 'library-favorites' })}</div>
      `;
      body.querySelector('#play-favorites')?.addEventListener('click', () => {
        ctx.playTrack(favorites[0], favorites);
      });
    }
  }

  if (activeTab === 'history') {
    if (!history.length) {
      body.innerHTML = emptyState({
        iconName: 'clock',
        title: 'Your history is empty',
        sub: 'Anything you play lands here so you can find it again later.',
        actions: `<button class="btn btn-primary btn-sm" data-go="search">${icon('search')} Explore music</button>`,
      });
    } else {
      body.innerHTML = `
        <div class="panel-head" style="padding-left:2px">
          <span class="panel-title">Recent / ${plural(history.length, 'track')}</span>
          <button class="link-btn" id="clear-history">${icon('trash')} Clear history</button>
        </div>
        <div class="result-list">${trackRows(history, { listId: 'library-history' })}</div>
      `;
      body.querySelector('#clear-history')?.addEventListener('click', () => {
        const { el, close } = ctx.openModal(`
          ${modalHead('Clear recent history?', 'Favorites and playlists are untouched.')}
          <div class="modal-actions">
            <button class="btn btn-ghost" data-close>Cancel</button>
            <button class="btn btn-danger" id="confirm-clear">${icon('trash')} Clear history</button>
          </div>
        `);
        el.querySelector('#confirm-clear').addEventListener('click', () => {
          store.clearHistory();
          close();
          renderLibrary(root);
          ctx.toast('History cleared');
        });
      });
    }
  }

  if (activeTab === 'downloads') {
    if (!offline.length) {
      body.innerHTML = emptyState({
        iconName: 'download',
        title: 'No downloads yet',
        sub: 'Use the download button on any track or in the player bar. Saved songs play without a connection.',
        actions: `<button class="btn btn-primary btn-sm" data-go="search">${icon('search')} Find music</button>`,
      });
    } else {
      body.innerHTML = `
        <div class="panel-head" style="padding-left:2px">
          <span class="panel-title">Offline / ${plural(offline.length, 'track')}</span>
          <button class="link-btn" id="play-downloads">${icon('play')} Play all</button>
        </div>
        <div class="result-list">${trackRows(offline, { listId: 'library-downloads' })}</div>
      `;
      body.querySelector('#play-downloads')?.addEventListener('click', () => {
        ctx.playTrack(offline[0], offline);
      });
    }
  }

  if (activeTab === 'playlists') {
    body.innerHTML = `
      <div class="playlist-grid">
        <button class="playlist-card playlist-create" id="new-playlist">
          ${icon('plus')}
          <span class="pc-name">New playlist</span>
        </button>
        ${playlists
          .map((playlist) => {
            const cover = playlist.tracks.find((track) => track.thumbnail);
            return `
              <button class="playlist-card" data-playlist="${esc(playlist.id)}">
                <span class="playlist-cover">
                  ${cover ? `<img src="${esc(cover.thumbnail)}" alt="" />` : icon('music')}
                </span>
                <span class="pc-name">${esc(playlist.name)}</span>
                <span class="pc-meta">${plural(playlist.tracks.length, 'track')}</span>
              </button>`;
          })
          .join('')}
      </div>
      ${
        playlists.length
          ? ''
          : `<div class="empty">
              <div class="empty-icon">${icon('library')}</div>
              <div class="empty-title">Build your first playlist</div>
              <div class="empty-sub">Playlists live on this device. Add tracks with the list icon next to any song.</div>
            </div>`
      }
    `;

    body.querySelector('#new-playlist')?.addEventListener('click', () => {
      createPlaylist(root);
    });

    body.querySelectorAll('[data-playlist]').forEach((button) => {
      button.addEventListener('click', () => {
        const playlist = store.playlist(button.dataset.playlist);
        if (playlist) openPlaylist(playlist, root);
      });
    });
  }

  body.addEventListener('click', (event) => {
    const go = event.target.closest('[data-go]');
    if (go) ctx.navigate(go.dataset.go);
  });
}

/* ================================================================
   Listening receipts
   ================================================================ */

export function renderListening(root) {
  root.innerHTML = `
    <div class="page listening-page">
      <div id="listening-body"></div>
    </div>
  `;

  const body = root.querySelector('#listening-body');
  body.addEventListener('click', (event) => {
    const go = event.target.closest('[data-go]');
    if (go) ctx.navigate(go.dataset.go);
  });
  renderReceipts(body, root);
}

function renderReceipts(body, root) {
  body.innerHTML = `
    <div class="receipts-loading">
      <div class="skeleton" style="height:92px;border-radius:20px"></div>
      <div class="skeleton" style="height:180px;border-radius:20px;margin-top:12px"></div>
      <div class="skeleton" style="height:220px;border-radius:20px;margin-top:12px"></div>
    </div>
  `;

  loadListening(ctx.api, store).then((data) => {
    if (!body.isConnected) return;
    paintReceipts(body, data, root);
  });
}

function paintReceipts(body, data, root) {
  const stats = statsFor(data, receiptScope);
  const vibes = vibeFor(stats, store.data.name);
  const artist = stats.topArtist;
  const song = stats.topSong;
  const artistArt = artist
    ? `<span class="receipt-avatar" style="background:${avatarGradient(artist.name)}">${esc(initials(artist.name))}</span>`
    : `<span class="receipt-avatar receipt-avatar-empty">${icon('user')}</span>`;
  const songArt = song ? art(song) : '';

  body.innerHTML = `
    <div class="receipts">
      <div class="receipts-head">
        <div class="receipts-intro">
          <span class="eyebrow">${icon('sparkles')} Listening receipts</span>
          <h2>Your aux, <em>in numbers.</em></h2>
          <p>${vibes.map((line) => esc(line)).join(' ')}</p>
        </div>
        <div class="receipts-tools">
          <div class="segmented receipt-scope">
            <button class="seg ${receiptScope === 'today' ? 'active' : ''}" data-receipt-scope="today">${icon('clock')} Today</button>
            <button class="seg ${receiptScope === 'month' ? 'active' : ''}" data-receipt-scope="month">${icon('sparkles')} This month</button>
          </div>
          <button class="icon-btn receipt-refresh" id="receipt-refresh" title="Refresh receipts">${icon('refresh')}</button>
        </div>
      </div>

      <div class="receipt-cards">
        <article class="receipt-card">
          <span class="receipt-kicker">Time in the mix</span>
          <strong class="receipt-number">${formatMinutes(stats.totalMs, { compact: true })}</strong>
          <small>${stats.avgMinutes ? `${stats.avgMinutes} min / active day` : 'No listening yet'}</small>
        </article>
        <article class="receipt-card">
          <span class="receipt-kicker">Songs caught</span>
          <strong class="receipt-number">${stats.plays}</strong>
          <small>${stats.uniqueSongs} unique ${stats.uniqueSongs === 1 ? 'track' : 'tracks'}</small>
        </article>
        <article class="receipt-card">
          <span class="receipt-kicker">Peak aux hours</span>
          <strong class="receipt-number receipt-time">${stats.totalMs ? stats.peakWindow : '—'}</strong>
          <small>${stats.totalMs ? `${formatMinutes(stats.peakMs)} in the hot seat` : 'Nothing on the clock'}</small>
        </article>
        <article class="receipt-card receipt-wide receipt-spotlight">
          <span class="receipt-kicker">Artist on lock</span>
          <div class="receipt-spot">
            ${artistArt}
            <div class="receipt-spot-copy">
              <strong>${artist ? esc(artist.name) : 'No artist yet'}</strong>
              <small>${artist ? `${formatMinutes(artist.ms)} · ${artist.plays} plays` : 'Press play and claim your fave'}</small>
            </div>
          </div>
        </article>
        <article class="receipt-card receipt-wide receipt-spotlight">
          <span class="receipt-kicker">Certified anthem</span>
          <div class="receipt-spot">
            <span class="receipt-song-art">${songArt ? `<img src="${esc(songArt)}" alt="" />` : icon('music')}</span>
            <div class="receipt-spot-copy">
              <strong>${song ? esc(song.title) : 'No anthem yet'}</strong>
              <small>${song ? `${esc(song.artist)} · ${song.plays} plays` : 'Your no-skip song lands here'}</small>
            </div>
          </div>
        </article>
      </div>

      <div class="receipt-panels">
        <section class="receipt-panel">
          <div class="receipt-panel-head">
            <span>${receiptScope === 'month' ? 'Day by day' : 'Hour by hour'}</span>
            <small>${receiptScope === 'month' ? 'The month in small bites' : 'Today, split into vibes'}</small>
          </div>
          ${receiptScope === 'month' ? monthBreakdown(stats) : todayBreakdown(stats)}
        </section>

        <section class="receipt-panel">
          <div class="receipt-panel-head">
            <span>Extra credit</span>
            <small>Receipts within receipts</small>
          </div>
          <div class="receipt-pills">
            <span class="receipt-pill">${stats.streak} day streak</span>
            <span class="receipt-pill">${stats.uniqueArtists} artists</span>
            <span class="receipt-pill">${stats.repeatRate.toFixed(1)}x repeat</span>
            ${stats.busiestDay ? `<span class="receipt-pill">Busiest: ${esc(stats.busiestDay.label)}</span>` : ''}
          </div>
          <div class="receipt-minis">
            <div class="receipt-mini">
              <span>Main character hours</span>
              <b>${formatMinutes(stats.primeMs)}</b>
              <small>7–11 PM</small>
            </div>
            <div class="receipt-mini">
              <span>Touch grass report</span>
              <b>${formatMinutes(stats.morningMs)}</b>
              <small>5–11 AM</small>
            </div>
          </div>
          ${receiptRanks(stats)}
        </section>
      </div>
    </div>
  `;

  body.querySelectorAll('[data-receipt-scope]').forEach((button) => {
    button.addEventListener('click', () => {
      if (receiptScope === button.dataset.receiptScope) return;
      receiptScope = button.dataset.receiptScope;
      paintReceipts(body, data, root);
    });
  });

  body.querySelector('#receipt-refresh')?.addEventListener('click', () => {
    renderReceipts(body, root);
  });
}

function receiptEmpty(title, sub) {
  return `
    <div class="receipt-empty">
      <span class="receipt-empty-icon">${icon('sparkles')}</span>
      <b>${esc(title)}</b>
      <span>${esc(sub)}</span>
      <button class="btn btn-primary btn-sm" data-go="search">${icon('search')} Find a track</button>
    </div>
  `;
}

function monthBreakdown(stats) {
  if (!stats.days.length) {
    return receiptEmpty('No receipts yet', 'Press play. The stats will start cooking.');
  }
  const max = Math.max(stats.maxDayMs, 1);
  return `
    <div class="receipt-days">
      ${stats.days
        .map(
          (row) => `
        <div class="receipt-day">
          <span class="receipt-day-label">${esc(row.label)}</span>
          <span class="receipt-bar"><i style="width:${Math.max(3, (row.ms / max) * 100)}%"></i></span>
          <span class="receipt-day-meta">${formatMinutes(row.ms, { compact: true })}<em>${row.plays} songs</em></span>
        </div>`
        )
        .join('')}
    </div>
  `;
}

function todayBreakdown(stats) {
  const periods = [
    { label: 'Late night', from: 0, to: 4 },
    { label: 'Morning', from: 5, to: 11 },
    { label: 'Afternoon', from: 12, to: 18 },
    { label: 'Evening', from: 19, to: 23 },
  ].map((period) => {
    let ms = 0;
    for (let hour = period.from; hour <= period.to; hour += 1) ms += stats.hours[hour] || 0;
    return { ...period, ms };
  });
  const max = Math.max(...periods.map((period) => period.ms), 1);
  if (!stats.totalMs) {
    return receiptEmpty('No receipts yet', 'Today is a blank page. Press play and make it loud.');
  }
  return `
    <div class="receipt-days">
      ${periods
        .map(
          (period) => `
        <div class="receipt-day">
          <span class="receipt-day-label">${period.label}</span>
          <span class="receipt-bar"><i style="width:${Math.max(3, (period.ms / max) * 100)}%"></i></span>
          <span class="receipt-day-meta">${formatMinutes(period.ms, { compact: true })}</span>
        </div>`
        )
        .join('')}
    </div>
  `;
}

function receiptRanks(stats) {
  if (!stats.topArtists.length && !stats.topSongs.length) return '';
  const rank = (entry, index, kind) => {
    const title = kind === 'artist' ? entry.name : entry.title;
    const sub = kind === 'artist' ? `${entry.plays} plays` : entry.artist;
    return `
      <div class="receipt-rank">
        <span class="receipt-rank-no">${String(index + 1).padStart(2, '0')}</span>
        <div class="receipt-rank-copy"><b>${esc(title)}</b><small>${esc(sub)}</small></div>
        <em>${formatMinutes(entry.ms, { compact: true })}</em>
      </div>`;
  };
  return `
    <div class="receipt-ranks">
      ${
        stats.topArtists.length
          ? `<div class="receipt-rank-label">Top artists</div>${stats.topArtists.map((entry, index) => rank(entry, index, 'artist')).join('')}`
          : ''
      }
      ${
        stats.topSongs.length
          ? `<div class="receipt-rank-label">On repeat</div>${stats.topSongs.map((entry, index) => rank(entry, index, 'song')).join('')}`
          : ''
      }
    </div>
  `;
}

function createPlaylist(root) {
  const { el, close } = ctx.openModal(`
    ${modalHead('New playlist', 'Give it a name. You can add tracks right after.')}
    <form id="playlist-form">
      <div class="field">
        <label>Playlist name</label>
        <input class="input" id="playlist-name" maxlength="40" placeholder="Late night drive" autocomplete="off" />
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-close>Cancel</button>
        <button class="btn btn-primary" type="submit">${icon('plus')} Create</button>
      </div>
    </form>
  `);
  const input = el.querySelector('#playlist-name');
  el.querySelector('#playlist-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) return input.focus();
    store.createPlaylist(name);
    close();
    renderLibrary(root);
    ctx.toast(`Playlist “${name}” created`);
  });
}

function openPlaylist(playlist, root) {
  rememberList(`playlist-${playlist.id}`, playlist.tracks);
  const tracks = playlist.tracks;
  const { el, close } = ctx.openModal(
    `
    ${modalHead(playlist.name, `${plural(tracks.length, 'track')} · saved locally`)}
    <div style="display:flex;gap:8px;margin:4px 0 10px">
      <button class="btn btn-primary btn-sm" id="pl-play" ${tracks.length ? '' : 'disabled'}>${icon('play')} Play all</button>
      <button class="btn btn-danger btn-sm" id="pl-delete">${icon('trash')} Delete playlist</button>
    </div>
    <div class="result-list" id="pl-tracks">
      ${
        tracks.length
          ? tracks
              .map((track, index) =>
                trackRow(track, {
                  index,
                  listId: `playlist-${playlist.id}`,
                  extra: `<button class="icon-btn" data-remove-track="${esc(track.id)}" title="Remove from playlist">${icon('close')}</button>`,
                })
              )
              .join('')
          : `<div class="panel-empty">${icon('music')}<b>This playlist is empty</b><span>Use the list icon on any track to add it here.</span></div>`
      }
    </div>
  `,
    { wide: true }
  );

  el.querySelector('#pl-play')?.addEventListener('click', () => {
    if (!tracks.length) return;
    ctx.playTrack(tracks[0], tracks);
    close();
  });

  el.querySelector('#pl-tracks').addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove-track]');
    if (!remove) return;
    store.removeFromPlaylist(playlist.id, remove.dataset.removeTrack);
    close();
    openPlaylist(store.playlist(playlist.id), root);
    renderLibrary(root);
    ctx.toast('Removed from playlist');
  });

  el.querySelector('#pl-delete').addEventListener('click', () => {
    const confirm = ctx.openModal(`
      ${modalHead('Delete this playlist?', 'The tracks themselves are not affected.')}
      <div class="modal-actions">
        <button class="btn btn-ghost" data-close>Keep it</button>
        <button class="btn btn-danger" id="pl-delete-confirm">${icon('trash')} Delete</button>
      </div>
    `);
    confirm.el.querySelector('#pl-delete-confirm').addEventListener('click', () => {
      store.deletePlaylist(playlist.id);
      confirm.close();
      close();
      renderLibrary(root);
      ctx.toast('Playlist deleted');
    });
  });
}
