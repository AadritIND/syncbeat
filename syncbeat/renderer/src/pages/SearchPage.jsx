import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Heart,
  ListPlus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { TRENDING, durationOf, fmtTime } from '../lib/util.js';
import Cover from '../components/Cover.jsx';
import MoodGrid from '../components/MoodGrid.jsx';
import SpotlightCard from '../components/SpotlightCard.jsx';
import TiltCard from '../components/TiltCard.jsx';
import TrackContextMenu from '../components/TrackContextMenu.jsx';
import { EmptyState, IconButton, SectionHead, SkeletonRows, Spinner } from '../components/ui.jsx';
import { TrackRow } from '../components/Track.jsx';

let searchCache = { query: '', data: null };

function matchesSearchFilter(track, filter, favorites) {
  if (filter === 'short') return durationOf(track) > 0 && durationOf(track) < 240;
  if (filter === 'long') return durationOf(track) >= 240;
  if (filter === 'liked') return favorites.some((item) => item.id === track.id);
  return true;
}

export default function SearchPage() {
  const app = useApp();
  const options = app.viewOptions || {};
  const initialQuery =
    typeof options.query === 'string' ? options.query : searchCache.data ? searchCache.query : '';
  const restored = Boolean(
    initialQuery && searchCache.query === initialQuery && searchCache.data && !options.query
  );

  const [query, setQuery] = useState(initialQuery);
  const [data, setData] = useState(restored ? searchCache.data : null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [suggestIndex, setSuggestIndex] = useState(-1);
  const [filter, setFilter] = useState('all');

  const inputRef = useRef(null);
  const queryRef = useRef(query);
  const searchSeqRef = useRef(0);
  const suggestSeqRef = useRef(0);
  const searchTimerRef = useRef(null);
  const suggestTimerRef = useRef(null);
  const firstNavKeyRef = useRef(app.navKey);
  const initialRef = useRef({ query: initialQuery, restored });

  queryRef.current = query;

  const focusInput = () => {
    inputRef.current?.focus();
    if (inputRef.current && inputRef.current.value) {
      inputRef.current.setSelectionRange(inputRef.current.value.length, inputRef.current.value.length);
    }
  };

  async function runSearch(rawQuery) {
    const clean = String(rawQuery || '').trim();
    if (clean.length < 2) return;
    clearTimeout(searchTimerRef.current);
    const token = ++searchSeqRef.current;
    setLoading(true);
    setData(null);
    setError('');
    setSuggestions([]);

    let result;
    try {
      result = await app.api.search(clean);
    } catch (searchError) {
      result = { ok: false, error: String(searchError?.message || 'Search failed') };
    }
    if (token !== searchSeqRef.current) return;
    setLoading(false);

    if (!result?.ok) {
      searchCache = { query: clean, data: null };
      setError(result?.error || 'Check your connection and try again.');
      return;
    }

    const nextData = { ...result, results: Array.isArray(result.results) ? result.results : [] };
    setData(nextData);
    searchCache = { query: clean, data: nextData };
    app.store.addSearch(clean);
  }

  async function loadSuggestions(rawQuery) {
    const clean = String(rawQuery || '').trim();
    if (clean.length < 2) {
      setSuggestions([]);
      return;
    }
    const token = ++suggestSeqRef.current;
    try {
      const list = await app.api.suggest(clean);
      if (token !== suggestSeqRef.current || queryRef.current.trim() !== clean) return;
      const known = new Set([clean.toLowerCase()]);
      const items = (Array.isArray(list) ? list : [])
        .filter((item) => item && !known.has(String(item).toLowerCase()))
        .slice(0, 5);
      setSuggestions(items);
    } catch {
      if (token === suggestSeqRef.current) setSuggestions([]);
    }
  }

  useEffect(() => {
    const initial = initialRef.current;
    if (initial.query.trim().length >= 2 && !initial.restored) {
      runSearch(initial.query);
    }
    focusInput();
    return () => {
      clearTimeout(searchTimerRef.current);
      clearTimeout(suggestTimerRef.current);
      searchSeqRef.current += 1;
      suggestSeqRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (app.navKey === firstNavKeyRef.current) return;
    const next = app.viewOptions || {};
    if (typeof next.query === 'string' && next.query.trim().length >= 2) {
      setQuery(next.query);
      setSuggestions([]);
      runSearch(next.query);
    }
    focusInput();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.navKey]);

  // Warm the top result as soon as results appear, so pressing play starts
  // from an already-resolved stream.
  useEffect(() => {
    const top = data?.results?.[0];
    if (top?.id) app.prewarmTrack(top.id, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const clearAll = () => {
    clearTimeout(searchTimerRef.current);
    clearTimeout(suggestTimerRef.current);
    searchSeqRef.current += 1;
    suggestSeqRef.current += 1;
    setQuery('');
    setData(null);
    setError('');
    setLoading(false);
    setSuggestions([]);
    searchCache = { query: '', data: null };
    focusInput();
  };

  const onChange = (value) => {
    setQuery(value);
    setError('');
    setSuggestIndex(-1);
    setFilter('all');
    clearTimeout(searchTimerRef.current);
    clearTimeout(suggestTimerRef.current);
    if (value.trim().length < 2) {
      searchSeqRef.current += 1;
      suggestSeqRef.current += 1;
      setLoading(false);
      setSuggestions([]);
      setData(null);
      setError('');
      searchCache = { query: '', data: null };
      return;
    }
    suggestTimerRef.current = setTimeout(() => loadSuggestions(value), 150);
    searchTimerRef.current = setTimeout(() => runSearch(value), 230);
  };

  const submit = (event) => {
    event.preventDefault();
    const all = Array.isArray(data?.results) ? data.results : [];
    const list = all.filter((track) => matchesSearchFilter(track, filter, app.storeData.favorites));
    if (list.length) {
      app.playTrack(list[0], list);
    } else if (query.trim().length >= 2) {
      runSearch(query);
    }
  };

  const pickTerm = (term) => {
    setQuery(term);
    setSuggestions([]);
    setSuggestIndex(-1);
    setFilter('all');
    runSearch(term);
    focusInput();
  };

  const onSearchKeyDown = (event) => {
    if (!suggestions.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSuggestIndex((index) => (index + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSuggestIndex((index) => (index <= 0 ? suggestions.length - 1 : index - 1));
    } else if (event.key === 'Enter' && suggestIndex >= 0 && suggestions[suggestIndex]) {
      event.preventDefault();
      pickTerm(suggestions[suggestIndex]);
    } else if (event.key === 'Escape') {
      setSuggestions([]);
      setSuggestIndex(-1);
    }
  };

  const results = Array.isArray(data?.results) ? data.results : [];
  const favorites = app.storeData.favorites;
  const likedCount = results.filter((track) => matchesSearchFilter(track, 'liked', favorites)).length;
  const shortCount = results.filter((track) => matchesSearchFilter(track, 'short', favorites)).length;
  const longCount = results.filter((track) => matchesSearchFilter(track, 'long', favorites)).length;
  const filteredResults = results.filter((track) => matchesSearchFilter(track, filter, favorites));
  const corrected =
    data?.corrected && data.corrected.toLowerCase() !== (searchCache.query || '').toLowerCase()
      ? data.corrected
      : null;

  return (
    <div className="page search-page">
      <div className="search-head">
        <div className="search-heading">
          <div>
            <span className="eyebrow">Search</span>
            <h1>
              Find your <em>next track.</em>
            </h1>
          </div>
          <p className="sub">Type it the way it sounds. Close enough is good enough.</p>
        </div>

        <form className="search-box" onSubmit={submit} role="search">
          <Search size={19} strokeWidth={1.9} aria-hidden="true" />
          <input
            ref={inputRef}
            id="search-input"
            type="text"
            placeholder="Search songs, artists, records…"
            value={query}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onSearchKeyDown}
            autoComplete="off"
            spellCheck="false"
            aria-label="Search songs, artists and records"
            aria-autocomplete="list"
            aria-expanded={suggestions.length > 0}
          />
          {loading ? <Spinner size={17} /> : null}
          {query ? (
            <button type="button" className="icon-btn search-clear" id="search-clear" onClick={clearAll} aria-label="Clear search">
              <X size={16} />
            </button>
          ) : null}
          <kbd>Ctrl K</kbd>
        </form>

        <div className="search-suggest" role="listbox" aria-label="Search suggestions">
          {suggestions.map((item, index) => (
            <button
              key={item}
              type="button"
              role="option"
              aria-selected={suggestIndex === index}
              className={`chip ${suggestIndex === index ? 'is-active' : ''}`.trim()}
              data-suggest={item}
              onMouseEnter={() => setSuggestIndex(index)}
              onClick={() => pickTerm(item)}
            >
              <Search size={13} /> {item}
            </button>
          ))}
        </div>
      </div>

      <div className="search-meta" id="search-meta">
        {data || loading ? (
          <span className="count">
            {loading
              ? 'Searching…'
              : results.length
                ? `${String(results.length).padStart(2, '0')} ${results.length === 1 ? 'track' : 'tracks'} for “${searchCache.query || query}”`
                : `No tracks for “${searchCache.query || query}”`}
          </span>
        ) : null}
        {corrected && !loading ? (
          <span className="correction">
            Closest spelling <b>{corrected}</b>
          </span>
        ) : null}
      </div>

      {data && results.length && !loading ? (
        <div className="search-filters" role="group" aria-label="Filter search results">
          {[
            { key: 'all', label: 'All tracks', count: results.length },
            { key: 'short', label: 'Under 4 min', count: shortCount },
            { key: 'long', label: '4 min +', count: longCount },
            { key: 'liked', label: 'Liked', count: likedCount },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              className={`search-filter ${filter === item.key ? 'is-active' : ''}`.trim()}
              data-search-filter={item.key}
              aria-pressed={filter === item.key}
              onClick={() => setFilter(item.key)}
            >
              {item.label}
              <span>{item.count}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div id="search-body">
        {loading ? (
          <div className="result-list">
            <SkeletonRows count={7} />
          </div>
        ) : error ? (
          <EmptyState icon={WifiOff} title="Search is not reachable" text={error}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => runSearch(query)}>
              <RefreshCw size={15} /> Try again
            </button>
          </EmptyState>
        ) : data ? (
          results.length ? (
            filteredResults.length ? (
              <>
                <TopResult track={filteredResults[0]} />
                {filteredResults.length > 1 ? (
                  <div className="result-list">
                    {filteredResults.slice(1).map((track, index) => (
                      <TrackRow key={track.id} track={track} index={index + 1} list={filteredResults} />
                    ))}
                  </div>
                ) : (
                  <p className="search-single-note">Only one match this time. Try a broader phrase to see more.</p>
                )}
              </>
            ) : (
              <EmptyState
                icon={Search}
                title="No tracks match this filter"
                text="Try another filter or clear it to see every result."
              >
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFilter('all')}>
                  Clear filter
                </button>
              </EmptyState>
            )
          ) : (
            <EmptyState
              icon={Search}
              title={`Nothing matched “${searchCache.query || query}”`}
              text="Try one fewer word, a different spelling, or a mood below."
            >
              {TRENDING.slice(0, 4).map((term) => (
                <button key={term} type="button" className="chip" onClick={() => pickTerm(term)}>
                  <Search size={13} /> {term}
                </button>
              ))}
            </EmptyState>
          )
        ) : (
          <SearchIdle onPick={pickTerm} onClear={() => app.store.clearSearches()} searches={app.storeData.searches} />
        )}
      </div>
    </div>
  );
}

function SearchIdle({ searches, onPick, onClear }) {
  const recent = searches.slice(0, 6);
  return (
    <>
      <section className="section search-idle-top">
        <SectionHead
          eyebrow={recent.length ? 'Recent searches' : 'A place to start'}
          title={recent.length ? 'Pick up where you left off' : 'Start with a name'}
          action={
            recent.length ? (
              <button type="button" className="link-btn" onClick={onClear}>
                <X size={14} /> Clear
              </button>
            ) : null
          }
        />
        <div className="chip-row">
          {recent.length
            ? recent.map((item) => (
                <button key={item} type="button" className="chip" onClick={() => onPick(item)}>
                  <Clock size={13} /> {item}
                </button>
              ))
            : TRENDING.map((item) => (
                <button key={item} type="button" className="chip" onClick={() => onPick(item)}>
                  <Search size={13} /> {item}
                </button>
              ))}
        </div>
      </section>

      <section className="section">
        <SectionHead eyebrow="Stations" title="Or pick a frequency" sub="One tap starts a search." />
        <MoodGrid />
      </section>

      <div className="search-hint">
        <div className="search-hint-icon">
          <Search size={20} strokeWidth={1.6} />
        </div>
        <div>
          <b>No exact spelling required</b>
          <p>Results appear as you type. Try “blincking ligths”, “hotel californa”, or just a half-remembered chorus.</p>
        </div>
      </div>
    </>
  );
}

function TopResult({ track }) {
  const app = useApp();
  const [menu, setMenu] = useState(null);
  const favorite = app.storeData.favorites.some((item) => item.id === track.id);
  const offline = app.offlineTracks.has(track.id);
  const busy = app.offlineBusy.has(track.id);
  const downloadable = durationOf(track) > 0;
  const isCurrent = app.room
    ? app.room.currentTrack?.id === track.id
    : app.playerState.source === 'solo' && app.playerState.track?.id === track.id;
  const isPlaying = isCurrent && (app.room ? app.room.isPlaying : app.playerState.playing);
  const duration = fmtTime(durationOf(track));

  return (
    <>
    <SpotlightCard
      className="top-result"
      onPointerEnter={() => app.prewarmTrack(track.id)}
      onPointerDown={() => app.prewarmTrack(track.id)}
      onContextMenu={(event) => {
        event.preventDefault();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <TiltCard className="top-art-tilt" maxTilt={7} hoverScale={1.01}>
        <div className="top-art">
          <Cover track={track} size="top" />
          <button
            type="button"
            className="play-hover"
            data-track-action="play"
            data-track-id={track.id}
            aria-label={`${isPlaying ? 'Pause' : 'Play'} ${track.title}`}
            onClick={() => app.playOrToggle(track)}
          >
            {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
          </button>
        </div>
      </TiltCard>
      <div className="top-copy">
        <span className="top-label">Top result</span>
        <h2>{track.title}</h2>
        <div className="top-sub">
          {track.author || 'YouTube'}
          {duration ? ` · ${duration}` : ''}
        </div>
      </div>
      <div className="top-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          data-track-action="play"
          data-track-id={track.id}
          onClick={() => app.playOrToggle(track)}
        >
          {isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        <div className="top-icon-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            data-track-action="queue"
            data-track-id={track.id}
            onClick={() => app.addToQueue(track)}
          >
            <Plus size={15} /> Queue
          </button>
          <IconButton
            label={favorite ? 'Remove from liked songs' : 'Like this song'}
            active={favorite}
            className="btn-heart"
            onClick={() => app.toggleFavorite(track)}
          >
            <Heart size={17} strokeWidth={1.8} fill={favorite ? 'currentColor' : 'none'} />
          </IconButton>
          <IconButton label="Add to playlist" onClick={() => app.openPlaylistPicker(track)}>
            <ListPlus size={17} strokeWidth={1.8} />
          </IconButton>
          <IconButton
            label={
              busy
                ? 'Downloading…'
                : offline
                  ? 'Remove download'
                  : downloadable
                    ? 'Download for offline'
                    : "Live streams can't be downloaded"
            }
            active={offline}
            disabled={busy || !downloadable}
            onClick={() => app.downloadTrack(track)}
          >
            {busy ? (
              <Spinner size={14} />
            ) : offline ? (
              <CheckCircle2 size={17} strokeWidth={1.8} />
            ) : (
              <Download size={17} strokeWidth={1.8} />
            )}
          </IconButton>
        </div>
      </div>
    </SpotlightCard>
    {menu ? (
      <TrackContextMenu track={track} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />
    ) : null}
    </>
  );
}
