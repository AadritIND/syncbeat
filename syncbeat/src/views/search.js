import { ctx } from '../context.js';
import { store } from '../store.js';
import { esc, fmtTime, icon } from '../util.js';
import {
  moodTiles,
  rememberList,
  rememberTracks,
  skeletonRows,
  trackRow,
  trackRows,
} from '../components.js';

let searchSeq = 0;
let searchTimer = null;
let suggestTimer = null;
let lastQuery = '';
let lastData = null;
let rootEl = null;

const TRENDING = [
  'Blinding Lights',
  'Arijit Singh',
  'lo-fi beats',
  'Arctic Monkeys',
  'Punjabi hits',
  'Taylor Swift',
  'Daft Punk',
];

export function renderSearch(root, options = {}) {
  rootEl = root;
  const initial = typeof options.query === 'string' ? options.query : '';
  const hasRestore = Boolean(lastData && lastQuery && !initial);

  root.innerHTML = `
    <div class="page search-page">
      <div class="search-head">
        <div class="search-heading">
          <div>
            <span class="eyebrow">Search</span>
            <h1>Find your <em>next track.</em></h1>
          </div>
          <p class="sub">Type it the way it sounds. Close enough is good enough.</p>
        </div>
        <div class="search-box">
          ${icon('search')}
          <input id="search-input" placeholder="Search songs, artists, records…" value="${esc(initial || (hasRestore ? lastQuery : ''))}" autocomplete="off" spellcheck="false" />
          <span id="search-loading" class="spinner" hidden></span>
          <button class="icon-btn search-clear" id="search-clear" title="Clear" ${initial || hasRestore ? '' : 'hidden'}>${icon('close')}</button>
          <kbd>Ctrl K</kbd>
        </div>
        <div class="search-suggest" id="search-suggest"></div>
      </div>
      <div class="search-meta" id="search-meta"></div>
      <div id="search-body"></div>
    </div>
  `;

  const input = root.querySelector('#search-input');
  const clear = root.querySelector('#search-clear');
  const body = root.querySelector('#search-body');
  const meta = root.querySelector('#search-meta');
  const suggest = root.querySelector('#search-suggest');

  input.focus();
  if (initial) input.setSelectionRange(input.value.length, input.value.length);

  input.addEventListener('input', () => {
    const value = input.value;
    clear.hidden = value.length === 0;
    clearTimeout(searchTimer);
    clearTimeout(suggestTimer);
    if (value.trim().length < 2) {
      searchSeq += 1;
      setLoading(false);
      suggest.innerHTML = '';
      lastData = null;
      lastQuery = '';
      meta.innerHTML = '';
      renderIdle(body);
      return;
    }
    searchTimer = setTimeout(() => runSearch(value), 230);
    suggestTimer = setTimeout(() => loadSuggestions(value), 150);
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      const data = lastData;
      if (data?.results?.length) {
        const first = data.results[0];
        playFromSearch(first);
      } else if (input.value.trim().length >= 2) {
        clearTimeout(searchTimer);
        runSearch(input.value);
      }
    }
  });

  clear.addEventListener('click', () => {
    input.value = '';
    input.focus();
    clear.hidden = true;
    searchSeq += 1;
    setLoading(false);
    suggest.innerHTML = '';
    meta.innerHTML = '';
    lastData = null;
    lastQuery = '';
    renderIdle(body);
  });

  suggest.addEventListener('click', (event) => {
    const button = event.target.closest('[data-suggest]');
    if (!button) return;
    const query = button.dataset.suggest;
    input.value = query;
    clear.hidden = false;
    suggest.innerHTML = '';
    runSearch(query);
    input.focus();
  });

  meta.addEventListener('click', (event) => {
    const retry = event.target.closest('[data-retry-query]');
    if (!retry) return;
    const query = retry.dataset.retryQuery;
    input.value = query;
    runSearch(query);
  });

  body.addEventListener('click', (event) => {
    const go = event.target.closest('[data-go]');
    if (go) {
      ctx.navigate(go.dataset.go);
      return;
    }
    const trend = event.target.closest('[data-trend]');
    if (trend) {
      input.value = trend.dataset.trend;
      clear.hidden = false;
      runSearch(trend.dataset.trend);
      return;
    }
    const retry = event.target.closest('[data-retry-query]');
    if (retry) {
      input.value = retry.dataset.retryQuery;
      clear.hidden = false;
      runSearch(retry.dataset.retryQuery);
      return;
    }
    const clearRecent = event.target.closest('[data-clear-searches]');
    if (clearRecent) {
      store.clearSearches();
      renderIdle(body);
    }
  });

  if (initial) {
    runSearch(initial);
  } else if (hasRestore) {
    renderResults(lastData, lastQuery);
  } else {
    renderIdle(body);
  }
}

function setLoading(loading) {
  if (!rootEl) return;
  const spinner = rootEl.querySelector('#search-loading');
  const input = rootEl.querySelector('#search-input');
  if (spinner) spinner.hidden = !loading;
  if (input) input.style.paddingRight = loading ? '4px' : '0';
}

async function loadSuggestions(query) {
  const token = searchSeq;
  const suggestions = await ctx.api.suggest(query.trim());
  if (token !== searchSeq || !rootEl) return;
  const input = rootEl.querySelector('#search-input');
  if (!input || input.value !== query) return;
  const box = rootEl.querySelector('#search-suggest');
  if (!box) return;
  const existing = new Set([query.trim().toLowerCase()]);
  const items = suggestions
    .filter((item) => !existing.has(item.toLowerCase()))
    .slice(0, 5);
  box.innerHTML = items
    .map(
      (item) =>
        `<button class="chip" data-suggest="${esc(item)}">${icon('search')}${esc(item)}</button>`
    )
    .join('');
}

async function runSearch(query) {
  const clean = String(query || '').trim();
  if (clean.length < 2) return;
  const token = ++searchSeq;
  lastData = null;
  setLoading(true);
  const body = rootEl?.querySelector('#search-body');
  const meta = rootEl?.querySelector('#search-meta');
  if (meta) meta.innerHTML = '';
  if (body) body.innerHTML = `<div class="result-list">${skeletonRows(7)}</div>`;

  let result;
  try {
    result = await ctx.api.search(clean);
  } catch (error) {
    result = { ok: false, error: String(error?.message || 'Search failed') };
  }
  if (token !== searchSeq || !rootEl) return;
  setLoading(false);

  if (!result?.ok) {
    const errorBody = rootEl.querySelector('#search-body');
    if (errorBody) {
      errorBody.innerHTML = `
        <div class="empty">
          <div class="empty-icon">${icon('wifi-off')}</div>
          <div class="empty-title">Search is not reachable</div>
          <div class="empty-sub">${esc(result?.error || 'Check your connection and try again.')}</div>
          <div class="empty-actions"><button class="btn btn-ghost btn-sm" data-retry-query="${esc(clean)}">${icon('refresh')} Try again</button></div>
        </div>`;
    }
    return;
  }

  lastData = result;
  lastQuery = clean;
  store.addSearch(clean);
  renderResults(result, clean);
}

function renderResults(data, query) {
  const body = rootEl?.querySelector('#search-body');
  const meta = rootEl?.querySelector('#search-meta');
  if (!body || !meta) return;

  const results = Array.isArray(data.results) ? data.results : [];
  rememberTracks(results);
  rememberList('search-results', results);

  const corrected = data.corrected && data.corrected.toLowerCase() !== query.toLowerCase() ? data.corrected : null;

  meta.innerHTML = `
    <span class="count">${results.length ? `${String(results.length).padStart(2, '0')} ${results.length === 1 ? 'record' : 'records'}` : 'No records'} for “${esc(query)}”</span>
    ${corrected ? `<span class="correction">Closest spelling <b>${esc(corrected)}</b></span>` : ''}
  `;

  if (!results.length) {
    body.innerHTML = `
      <div class="empty">
        <div class="empty-icon">${icon('search')}</div>
        <div class="empty-title">Nothing matched “${esc(query)}”</div>
        <div class="empty-sub">Try one fewer word, a different spelling, or a mood below.</div>
        <div class="search-suggest" style="justify-content:center">
          ${TRENDING.slice(0, 4)
            .map((trend) => `<button class="chip" data-trend="${esc(trend)}">${icon('search')}${esc(trend)}</button>`)
            .join('')}
        </div>
      </div>`;
    return;
  }

  const [top, ...rest] = results;
  // Warm the top song while the results paint, so Play starts at once.
  ctx.prewarm?.(top.id);
  const topArt = top.thumbnail
    ? `<img src="${esc(top.thumbnail)}" alt="" style="width:100%;height:100%;object-fit:cover" />`
    : '';
  const duration = top.durationSec ? fmtTime(top.durationSec) : '';
  const topOffline = ctx.isOffline?.(top.id) || false;
  const topDownloadable = Number(top.durationSec) > 0;

  body.innerHTML = `
    <div class="top-result">
      <div class="top-art">
        ${topArt}
        <button class="play-hover" data-track-action="play" data-track-id="${esc(top.id)}" data-list-id="search-results" aria-label="Play ${esc(top.title)}">${icon('play')}</button>
      </div>
      <div class="top-copy">
        <div class="top-label">Top result</div>
        <h2>${esc(top.title)}</h2>
        <div class="top-sub">${esc(top.author || 'YouTube')}${duration ? ` · ${duration}` : ''}</div>
      </div>
      <div class="top-actions">
        <button class="btn btn-primary btn-sm" data-track-action="play" data-track-id="${esc(top.id)}" data-list-id="search-results">${icon('play')} Play</button>
        <button class="btn btn-ghost btn-sm" data-track-action="queue" data-track-id="${esc(top.id)}">${icon('plus')} Queue</button>
        <button class="icon-btn ${topOffline ? 'active' : ''}" data-track-action="download" data-track-id="${esc(top.id)}" data-downloadable="${topDownloadable}" ${topDownloadable ? '' : 'disabled'} title="${topDownloadable ? (topOffline ? 'Remove download' : 'Download for offline') : 'Live streams can’t be downloaded'}">
          ${icon(topOffline ? 'download-done' : 'download')}
        </button>
      </div>
    </div>
    <div class="result-list">
      ${
        rest.length
          ? trackRows(rest, { listId: 'search-results', startIndex: 1 })
          : `<div class="empty" style="margin-top:12px"><div class="empty-title">Only one match this time</div><div class="empty-sub">Try a broader phrase to see more.</div></div>`
      }
    </div>
  `;
}

function playFromSearch(track) {
  if (!track) return;
  // No list: autoplay starts this track's radio (same genre/language) instead
  // of walking the other search results, which are mostly versions of it.
  ctx.playTrack(track);
}

function renderIdle(container) {
  if (!container) return;
  const searches = store.data.searches.slice(0, 6);
  container.innerHTML = `
    <section class="section" style="margin-top:26px">
      <div class="section-head">
        <div>
          <span class="tiny-label">${searches.length ? 'Recent searches' : 'A place to start'}</span>
          <h2>${searches.length ? 'Pick up where you left off' : 'Start with a name'}</h2>
        </div>
        ${searches.length ? `<button class="link-btn" data-clear-searches>${icon('close')} Clear</button>` : ''}
      </div>
      <div class="search-suggest" style="margin-top:0">
        ${
          searches.length
            ? searches
                .map(
                  (item) =>
                    `<button class="chip" data-trend="${esc(item)}">${icon('clock')}${esc(item)}</button>`
                )
                .join('')
            : TRENDING.map(
                (item) => `<button class="chip" data-trend="${esc(item)}">${icon('search')}${esc(item)}</button>`
              ).join('')
        }
      </div>
    </section>

    <section class="section">
      <div class="section-head">
        <div>
          <span class="tiny-label">Stations</span>
          <h2>Or pick a frequency</h2>
          <p class="sub">One tap starts a search</p>
        </div>
      </div>
      <div class="mood-grid">${moodTiles()}</div>
    </section>

    <div class="empty" style="margin-top:26px">
      <div class="empty-icon">${icon('search')}</div>
      <div class="empty-title">No exact spelling required</div>
      <div class="empty-sub">Results appear as you type. Try “blincking ligths”, “hotel californa”, or just a half-remembered chorus.</div>
    </div>
  `;
}

export function destroySearch() {
  clearTimeout(searchTimer);
  clearTimeout(suggestTimer);
  searchSeq += 1;
  rootEl = null;
}
