import { useEffect, useState } from 'react';
import { ChevronLeft, GripVertical, ListMusic, Pencil, Play, Plus, Search, Shuffle, Trash2, X } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import useTouchReorder from '../lib/useTouchReorder.js';
import { durationOf, fmtTime, isCoarsePointer, plural } from '../lib/util.js';
import PlaylistCard, { PlaylistArt } from '../components/PlaylistCard.jsx';
import SpotlightCard from '../components/SpotlightCard.jsx';
import TiltCard from '../components/TiltCard.jsx';
import { TrackRow } from '../components/Track.jsx';
import { EmptyState, IconButton } from '../components/ui.jsx';

export default function PlaylistsPage() {
  const app = useApp();
  const { storeData, viewOptions, navKey } = app;
  const [selectedId, setSelectedId] = useState(viewOptions?.playlistId || null);
  const [dragIndex, setDragIndex] = useState(null);
  const [overIndex, setOverIndex] = useState(null);

  useEffect(() => {
    setSelectedId(app.viewOptions?.playlistId || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navKey]);

  const playlist = selectedId ? storeData.playlists.find((item) => item.id === selectedId) : null;
  const touchDrag = useTouchReorder({
    rowSelector: '.playlist-track-wrap',
    onReorder: (from, to) => {
      if (!playlist) return;
      if (app.store.reorderPlaylist(playlist.id, from, to)) {
        app.toast('Playlist reordered');
      }
    },
  });

  if (playlist) {
    const tracks = playlist.tracks || [];
    const totalSeconds = tracks.reduce((total, track) => total + durationOf(track), 0);

    const remove = (trackId) => {
      app.store.removeFromPlaylist(playlist.id, trackId);
      app.toast('Removed from playlist');
    };

    const askDelete = () => {
      app.openModal('confirm', {
        title: 'Delete this playlist?',
        message: 'The tracks themselves are not affected.',
        confirmLabel: 'Delete playlist',
        onConfirm: () => {
          app.store.deletePlaylist(playlist.id);
          app.toast('Playlist deleted');
        },
      });
    };

    return (
      <div className="page playlists-page">
        <button type="button" className="back-btn" onClick={() => setSelectedId(null)}>
          <ChevronLeft size={16} /> All playlists
        </button>

        <SpotlightCard as="header" className="playlist-hero">
          <TiltCard className="playlist-hero-art-tilt" maxTilt={7} hoverScale={1.01}>
            <PlaylistArt playlist={playlist} className="playlist-hero-art" />
          </TiltCard>
          <div className="playlist-hero-copy">
            <span className="eyebrow">Playlist</span>
            <h1>{playlist.name}</h1>
            <p className="playlist-hero-meta">
              {plural(tracks.length, 'track')}
              {totalSeconds ? ` · ${fmtTime(totalSeconds)}` : ''} · saved on this device
            </p>
            <div className="playlist-hero-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!tracks.length}
                onClick={() => app.playTrack(tracks[0], tracks)}
              >
                <Play size={16} fill="currentColor" /> Play all
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!tracks.length}
                onClick={() => app.playShuffled(tracks)}
              >
                <Shuffle size={16} /> Shuffle
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                id="pl-rename"
                onClick={() => app.openModal('rename-playlist', { playlistId: playlist.id })}
              >
                <Pencil size={16} /> Rename
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => app.navigate('search', { focus: true })}
              >
                <Plus size={16} /> Add songs
              </button>
              <button type="button" className="btn btn-ghost" id="pl-delete" onClick={askDelete}>
                <Trash2 size={16} /> Delete playlist
              </button>
            </div>
          </div>
        </SpotlightCard>

        <section className="section">
          <div className="library-tracks-head">
            <span className="panel-title">Track list · {plural(tracks.length, 'song')}</span>
            {tracks.length > 1 ? <span className="panel-note">Drag the handle to reorder</span> : null}
          </div>
          {tracks.length ? (
            <div className="result-list" id="pl-tracks" ref={touchDrag.containerRef}>
              {tracks.map((track, index) => {
                const touchFrom = touchDrag.dragState?.from === index;
                const touchOver =
                  touchDrag.dragState && !touchFrom && touchDrag.dragState.over === index;
                return (
                <div
                  key={track.id}
                  data-reorder-index={index}
                  className={`playlist-track-wrap ${dragIndex === index ? 'is-dragging' : ''} ${
                    touchFrom ? 'is-touch-dragging' : ''
                  } ${
                    (overIndex === index && dragIndex != null && dragIndex !== index) || touchOver ? 'is-over' : ''
                  }`}
                  style={touchFrom ? { transform: `translate3d(0, ${touchDrag.dragState.deltaY}px, 0)` } : undefined}
                  onDragOver={(event) => {
                    if (!Array.from(event.dataTransfer?.types || []).includes('application/x-syncbeat-playlist-index')) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    if (overIndex !== index) setOverIndex(index);
                  }}
                  onDragLeave={() => {
                    if (overIndex === index) setOverIndex(null);
                  }}
                  onDrop={(event) => {
                    if (!Array.from(event.dataTransfer?.types || []).includes('application/x-syncbeat-playlist-index')) return;
                    event.preventDefault();
                    const from = Number(event.dataTransfer.getData('application/x-syncbeat-playlist-index'));
                    setDragIndex(null);
                    setOverIndex(null);
                    if (!Number.isInteger(from) || from === index) return;
                    if (app.store.reorderPlaylist(playlist.id, from, index)) {
                      app.toast('Playlist reordered');
                    }
                  }}
                >
                  <TrackRow
                    track={track}
                    index={index}
                    list={tracks}
                    extra={
                      <>
                        <span
                          className="playlist-drag-handle"
                          draggable={!isCoarsePointer()}
                          role="button"
                          tabIndex={0}
                          aria-label={`Reorder ${track.title}. Drag or use arrow up and down.`}
                          title="Drag to reorder · arrow keys also work"
                          data-swipe-ignore
                          onPointerDown={(event) => touchDrag.start(event, index)}
                          onKeyDown={(event) => {
                            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                            event.preventDefault();
                            const target = event.key === 'ArrowUp' ? index - 1 : index + 1;
                            if (target < 0 || target >= tracks.length) return;
                            if (app.store.reorderPlaylist(playlist.id, index, target)) {
                              app.toast('Playlist reordered');
                            }
                          }}
                          onDragStart={(event) => {
                            event.stopPropagation();
                            event.dataTransfer.effectAllowed = 'move';
                            event.dataTransfer.setData('application/x-syncbeat-playlist-index', String(index));
                            setDragIndex(index);
                          }}
                          onDragEnd={() => {
                            setDragIndex(null);
                            setOverIndex(null);
                          }}
                        >
                          <GripVertical size={15} strokeWidth={1.8} />
                        </span>
                        <IconButton
                          label="Remove from playlist"
                          onClick={() => remove(track.id)}
                          data-remove-track={track.id}
                        >
                          <X size={16} />
                        </IconButton>
                      </>
                    }
                  />
                </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={ListMusic}
              title="This playlist is empty"
              text="Use the playlist icon on any song to add it here."
            >
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => app.navigate('search', { focus: true })}
              >
                <Search size={15} /> Find music
              </button>
            </EmptyState>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="page playlists-page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Your rotation, curated</span>
          <h1>
            Play<em>lists.</em>
          </h1>
          <p>Your queue, your rules. Build a set for the moment and press play.</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => app.openModal('new-playlist')}>
            <Plus size={15} /> New playlist
          </button>
        </div>
      </header>

      {storeData.playlists.length ? (
        <div className="playlist-grid">
          <button type="button" className="playlist-card playlist-create" onClick={() => app.openModal('new-playlist')}>
            <span className="playlist-create-art">
              <Plus size={22} strokeWidth={1.8} />
            </span>
            <span className="playlist-card-body">
              <b>New playlist</b>
              <small>Start with a blank set</small>
            </span>
          </button>
          {storeData.playlists.map((item) => (
            <PlaylistCard key={item.id} playlist={item} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={ListMusic}
          title="No playlists yet"
          text="Create a playlist, then add songs with the playlist icon on any track. Everything stays on this device."
        >
          <button type="button" className="btn btn-primary btn-sm" onClick={() => app.openModal('new-playlist')}>
            <Plus size={15} /> Create your first playlist
          </button>
        </EmptyState>
      )}
    </div>
  );
}
