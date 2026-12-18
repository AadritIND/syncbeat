import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Clock,
  Download,
  Heart,
  LayoutGrid,
  List,
  ListMusic,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { plural } from '../lib/util.js';
import PlaylistCard from '../components/PlaylistCard.jsx';
import SpotlightCard from '../components/SpotlightCard.jsx';
import { TrackCard, TrackRow } from '../components/Track.jsx';
import { EmptyState, SectionHead } from '../components/ui.jsx';

const TAB_META = {
  liked: {
    label: 'Liked Songs',
    icon: Heart,
    emptyTitle: 'Nothing liked yet',
    emptyText: 'Tap the heart on any track and it stays here for the next session.',
  },
  history: {
    label: 'Recently Played',
    icon: Clock,
    emptyTitle: 'Your history is empty',
    emptyText: 'Anything you play lands here so you can find it again later.',
  },
  downloads: {
    label: 'Downloads',
    icon: Download,
    emptyTitle: 'No downloads yet',
    emptyText: 'Use the download button on any track or in the player bar. Saved songs play without a connection.',
  },
};

export default function LibraryPage() {
  const app = useApp();
  const { storeData, navigate } = app;
  const favorites = storeData.favorites;
  const history = storeData.history;
  const playlists = storeData.playlists;
  const offline = useMemo(() => [...app.offlineTracks.values()], [app.offlineTracks]);

  const [tab, setTab] = useState('liked');
  const [sort, setSort] = useState('recent');
  const [filter, setFilter] = useState('');
  const [view, setView] = useState('list');

  const source = tab === 'liked' ? favorites : tab === 'history' ? history : offline;

  const visibleTracks = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    let rows = needle
      ? source.filter((track) =>
          `${track.title || ''} ${track.author || ''}`.toLowerCase().includes(needle)
        )
      : [...source];
    if (sort === 'title') {
      rows.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'artist') {
      rows.sort((a, b) => String(a.author || '').localeCompare(String(b.author || '')));
    } else if (sort === 'duration') {
      rows.sort((a, b) => (Number(b.durationSec) || 0) - (Number(a.durationSec) || 0));
    }
    return rows;
  }, [source, filter, sort]);

  const switchTab = (next) => {
    setTab(next);
    setFilter('');
  };

  const meta = TAB_META[tab];
  const TabIcon = meta.icon;

  const clearHistory = () => {
    app.openModal('confirm', {
      title: 'Clear recent history?',
      message: 'Liked songs and playlists are untouched.',
      confirmLabel: 'Clear history',
      onConfirm: () => {
        app.store.clearHistory();
        app.toast('History cleared');
      },
    });
  };

  return (
    <div className="page library-page">
      <header className="page-head">
        <div>
          <span className="eyebrow">The collection</span>
          <h1>
            Your <em>library.</em>
          </h1>
          <p>
            {plural(favorites.length, 'liked song')} · {plural(history.length, 'track')} played ·{' '}
            {plural(playlists.length, 'playlist')} · {plural(offline.length, 'download')}
          </p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('search', { focus: true })}>
            <Search size={15} /> Search music
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => app.openModal('new-playlist')}>
            <Plus size={15} /> New playlist
          </button>
        </div>
      </header>

      <div className="collection-grid" aria-label="Library collections">
        <SpotlightCard as="button" type="button" className="collection-card collection-liked" onClick={() => navigate('liked')}>
          <span className="collection-icon">
            <Heart size={18} strokeWidth={1.9} />
          </span>
          <span className="collection-copy">
            <b>Liked Songs</b>
            <small>{plural(favorites.length, 'song')}</small>
          </span>
          <ArrowUpRight className="collection-arrow" size={16} />
        </SpotlightCard>
        <SpotlightCard as="button" type="button" className="collection-card" onClick={() => navigate('playlists')}>
          <span className="collection-icon">
            <ListMusic size={18} strokeWidth={1.8} />
          </span>
          <span className="collection-copy">
            <b>Playlists</b>
            <small>{plural(playlists.length, 'playlist')}</small>
          </span>
          <ArrowUpRight className="collection-arrow" size={16} />
        </SpotlightCard>
        <SpotlightCard
          as="button"
          type="button"
          className={`collection-card ${tab === 'history' ? 'is-current' : ''}`}
          onClick={() => switchTab('history')}
        >
          <span className="collection-icon">
            <Clock size={18} strokeWidth={1.8} />
          </span>
          <span className="collection-copy">
            <b>Recently Played</b>
            <small>{plural(history.length, 'track')}</small>
          </span>
          <ArrowUpRight className="collection-arrow" size={16} />
        </SpotlightCard>
        <SpotlightCard
          as="button"
          type="button"
          className={`collection-card ${tab === 'downloads' ? 'is-current' : ''}`}
          onClick={() => switchTab('downloads')}
        >
          <span className="collection-icon">
            <Download size={18} strokeWidth={1.8} />
          </span>
          <span className="collection-copy">
            <b>Downloads</b>
            <small>{plural(offline.length, 'track')}</small>
          </span>
          <ArrowUpRight className="collection-arrow" size={16} />
        </SpotlightCard>
      </div>

      {playlists.length ? (
        <section className="section">
          <SectionHead
            eyebrow="Saved playlists"
            title="Sets you built"
            action={
              <button type="button" className="link-btn" onClick={() => navigate('playlists')}>
                View all <ArrowRight size={15} />
              </button>
            }
          />
          <div className="home-playlist-grid">
            {playlists.slice(0, 4).map((playlist) => (
              <PlaylistCard key={playlist.id} playlist={playlist} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="section library-tracks-section">
        <div className="library-panel">
          <div className="library-toolbar">
            <div className="segmented" role="tablist" aria-label="Library view">
              {Object.entries(TAB_META).map(([key, info]) => {
                const Icon = info.icon;
                const count = key === 'liked' ? favorites.length : key === 'history' ? history.length : offline.length;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={tab === key}
                    className={`seg ${tab === key ? 'is-active' : ''}`}
                    data-tab={key}
                    onClick={() => switchTab(key)}
                  >
                    <Icon size={15} strokeWidth={1.8} /> {info.label}
                    <span className="seg-count">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="library-tools">
              <div className="filter-box">
                <Search size={14} strokeWidth={1.9} />
                <input
                  type="search"
                  placeholder="Filter this list"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  aria-label="Filter this list"
                />
                {filter ? (
                  <button type="button" className="filter-clear" onClick={() => setFilter('')} aria-label="Clear filter">
                    <X size={13} />
                  </button>
                ) : null}
              </div>
              <label className="sort-box">
                <span className="sr-only">Sort by</span>
                <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort tracks">
                  <option value="recent">Newest first</option>
                  <option value="title">Title A–Z</option>
                  <option value="artist">Artist A–Z</option>
                  <option value="duration">Longest first</option>
                </select>
              </label>
              <div className="view-toggle" role="group" aria-label="Library layout">
                <button
                  type="button"
                  className={`view-toggle-btn ${view === 'list' ? 'is-active' : ''}`.trim()}
                  aria-label="List view"
                  aria-pressed={view === 'list'}
                  data-view="list"
                  onClick={() => setView('list')}
                >
                  <List size={15} />
                </button>
                <button
                  type="button"
                  className={`view-toggle-btn ${view === 'grid' ? 'is-active' : ''}`.trim()}
                  aria-label="Grid view"
                  aria-pressed={view === 'grid'}
                  data-view="grid"
                  onClick={() => setView('grid')}
                >
                  <LayoutGrid size={15} />
                </button>
              </div>
            </div>
          </div>

          <div className="library-tracks-head">
            <span className="panel-title">
              {meta.label} · {plural(visibleTracks.length, 'track')}
            </span>
            <div className="library-tracks-actions">
              {tab === 'history' && history.length ? (
                <button type="button" className="link-btn danger-link" onClick={clearHistory}>
                  <Trash2 size={14} /> Clear history
                </button>
              ) : null}
              {visibleTracks.length ? (
                <>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => app.playShuffled(visibleTracks)}
                  >
                    <Shuffle size={14} /> Shuffle
                  </button>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => app.playTrack(visibleTracks[0], visibleTracks)}
                  >
                    <Play size={14} fill="currentColor" /> Play all
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <div id="library-body">
            {!source.length ? (
              <EmptyState icon={TabIcon} title={meta.emptyTitle} text={meta.emptyText}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  data-go="search"
                  onClick={() => navigate('search', { focus: true })}
                >
                  <Search size={15} /> Find music
                </button>
              </EmptyState>
            ) : !visibleTracks.length ? (
              <EmptyState
                icon={Search}
                title="No matches in your library"
                text={`Nothing in ${meta.label} matches “${filter}”.`}
              >
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFilter('')}>
                  Clear filter
                </button>
              </EmptyState>
            ) : view === 'grid' ? (
              <div className="library-grid" data-library-view="grid">
                {visibleTracks.map((track) => (
                  <TrackCard key={track.id} track={track} list={visibleTracks} />
                ))}
              </div>
            ) : (
              <div className="result-list" data-library-view="list">
                {visibleTracks.map((track, index) => (
                  <TrackRow key={track.id} track={track} index={index} list={visibleTracks} />
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
