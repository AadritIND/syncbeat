import { ctx } from '../context.js';
import { store } from '../store.js';
import { esc, icon, plural } from '../util.js';
import { emptyState, modalHead, rememberList, trackRow, trackRows } from '../components.js';

let activeTab = 'favorites';

export function renderLibrary(root) {
  const favorites = store.data.favorites;
  const history = store.data.history;
  const playlists = store.data.playlists;
  rememberList('library-favorites', favorites);
  rememberList('library-history', history);

  root.innerHTML = `
    <div class="page">
      <div class="lib-head">
        <div>
          <span class="eyebrow">The collection</span>
          <h1>Your <em>library.</em></h1>
          <p>${plural(favorites.length, 'favorite')} / ${plural(history.length, 'track')} played / ${plural(
            playlists.length,
            'playlist'
          )}</p>
        </div>
      </div>

      <div class="segmented">
        <button class="seg ${activeTab === 'favorites' ? 'active' : ''}" data-tab="favorites">${icon('heart')} Favorites</button>
        <button class="seg ${activeTab === 'history' ? 'active' : ''}" data-tab="history">${icon('clock')} Recent</button>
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
