import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Heart,
  ListPlus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  X,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { durationOf, fmtTime, isCoarsePointer, writeTrackDrag } from '../lib/util.js';
import Cover from './Cover.jsx';
import SpotlightCard from './SpotlightCard.jsx';
import SwipeRow from './SwipeRow.jsx';
import TrackContextMenu from './TrackContextMenu.jsx';
import { IconButton, Spinner } from './ui.jsx';

function PlayingBars() {
  return (
    <span className="eq eq-sm" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function useTrackMenu(track) {
  const [menu, setMenu] = useState(null);
  const openAtPointer = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setMenu({ x: event.clientX, y: event.clientY });
  };
  const openAtButton = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({ x: rect.right - 8, y: rect.bottom + 4 });
  };
  const close = () => setMenu(null);
  const element = menu ? (
    <TrackContextMenu track={track} x={menu.x} y={menu.y} onClose={close} />
  ) : null;
  return { openAtPointer, openAtButton, element };
}

function useTrackDrag(track) {
  const [dragging, setDragging] = useState(false);
  return {
    dragging,
    dragProps: {
      draggable: !isCoarsePointer(),
      onDragStart: (event) => {
        writeTrackDrag(event, track);
        setDragging(true);
      },
      onDragEnd: () => setDragging(false),
    },
  };
}

export function TrackRow({ track, index, list, extra, hideIndex = false }) {
  const app = useApp();
  const menu = useTrackMenu(track);
  const drag = useTrackDrag(track);
  if (!track) return null;
  const room = app.room;
  const currentId = room ? room.currentTrack?.id : app.playerState.source === 'solo' ? app.playerState.track?.id : null;
  const isCurrent = Boolean(currentId && currentId === track.id);
  const isPlaying = isCurrent && (room ? room.isPlaying : app.playerState.playing);
  const favorite = app.storeData.favorites.some((item) => item.id === track.id);
  const offline = app.offlineTracks.has(track.id);
  const busy = app.offlineBusy.has(track.id);
  const downloadable = durationOf(track) > 0;

  return (
    <>
      <SwipeRow
        className="track-swipe"
        onSwipeRight={() => app.likeTrack(track)}
        rightLabel={favorite ? 'Liked' : 'Like'}
        rightIcon={<Heart size={17} strokeWidth={1.8} fill={favorite ? 'currentColor' : 'none'} />}
        data-swipe-track={track.id}
      >
      <SpotlightCard
        className={`track-row ${isCurrent ? 'is-current' : ''} ${drag.dragging ? 'is-dragging' : ''}`.trim()}
        data-track-row={track.id}
        data-track-id={track.id}
        onClick={(event) => {
          if (event.target.closest('button, a, input')) return;
          app.playOrToggle(track, list);
        }}
        onDoubleClick={() => app.playTrack(track, list)}
        onContextMenu={menu.openAtPointer}
        onPointerEnter={() => app.prewarmTrack(track.id)}
        onPointerDown={() => app.prewarmTrack(track.id)}
        {...drag.dragProps}
      >
        {hideIndex ? null : (
          <span className="track-index">{isCurrent ? <PlayingBars /> : index != null ? index + 1 : ''}</span>
        )}
        <div className="track-art">
          <Cover track={track} size="md" />
          <button
            type="button"
            className="play-hover"
            data-track-action="play"
            data-track-id={track.id}
            aria-label={`${isPlaying ? 'Pause' : 'Play'} ${track.title}`}
            onClick={(event) => {
              event.stopPropagation();
              app.playOrToggle(track, list);
            }}
          >
            {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
          </button>
        </div>
        <div className="track-meta">
          <div className="track-title" title={track.title}>
            {track.title}
          </div>
          <div className="track-author">{track.author || 'YouTube'}</div>
        </div>
        <div className="track-actions" onDoubleClick={(event) => event.stopPropagation()}>
          <span className="track-duration">{fmtTime(durationOf(track))}</span>
          <IconButton
            label={favorite ? 'Remove from liked songs' : 'Like this song'}
            active={favorite}
            onClick={() => app.toggleFavorite(track)}
            className="btn-heart"
          >
            <Heart size={17} strokeWidth={1.8} fill={favorite ? 'currentColor' : 'none'} />
          </IconButton>
          <IconButton label="Add to queue" className="track-add-queue" onClick={() => app.addToQueue(track)}>
            <Plus size={17} strokeWidth={1.9} />
          </IconButton>
          <IconButton label="Add to playlist" className="track-add-playlist" onClick={() => app.openPlaylistPicker(track)}>
            <ListPlus size={17} strokeWidth={1.8} />
          </IconButton>
          <IconButton
            className="track-download"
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
          <IconButton label="More actions" className="track-more" onClick={menu.openAtButton}>
            <MoreHorizontal size={17} strokeWidth={1.9} />
          </IconButton>
          {extra}
        </div>
      </SpotlightCard>
      </SwipeRow>
      {menu.element}
    </>
  );
}

export function TrackCard({ track, list, variant = 'card' }) {
  const app = useApp();
  const menu = useTrackMenu(track);
  const drag = useTrackDrag(track);
  if (!track) return null;
  const room = app.room;
  const currentId = room ? room.currentTrack?.id : app.playerState.source === 'solo' ? app.playerState.track?.id : null;
  const isCurrent = Boolean(currentId && currentId === track.id);
  const isPlaying = isCurrent && (room ? room.isPlaying : app.playerState.playing);
  const favorite = app.storeData.favorites.some((item) => item.id === track.id);

  if (variant === 'row') {
    return (
      <>
        <SpotlightCard
          className={`track-card-row ${isCurrent ? 'is-current' : ''} ${drag.dragging ? 'is-dragging' : ''}`.trim()}
          data-track-id={track.id}
          onDoubleClick={() => app.playTrack(track, list)}
          onContextMenu={menu.openAtPointer}
          onPointerEnter={() => app.prewarmTrack(track.id)}
          onPointerDown={() => app.prewarmTrack(track.id)}
          {...drag.dragProps}
        >
          <button
            type="button"
            className="track-card-row-main"
            onClick={() => app.playOrToggle(track, list)}
            aria-label={`${isPlaying ? 'Pause' : 'Play'} ${track.title}`}
          >
            <Cover track={track} size="md" />
            <span className="track-card-row-copy">
              <b title={track.title}>{track.title}</b>
              <small>{track.author || 'YouTube'}</small>
            </span>
          </button>
          <span className="track-card-row-end">
            <IconButton
              label={favorite ? 'Remove from likes' : 'Like this song'}
              active={favorite}
              onClick={() => app.toggleFavorite(track)}
              size="sm"
              className="btn-heart"
            >
              <Heart size={15} strokeWidth={1.8} fill={favorite ? 'currentColor' : 'none'} />
            </IconButton>
            <IconButton
              label="Add to queue"
              onClick={() => app.addToQueue(track)}
              size="sm"
            >
              <Plus size={15} strokeWidth={2} />
            </IconButton>
            <IconButton
              label={isPlaying ? 'Pause' : 'Play'}
              onClick={() => app.playOrToggle(track, list)}
              size="sm"
            >
              {isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
            </IconButton>
            <IconButton label="More actions" onClick={menu.openAtButton} size="sm">
              <MoreHorizontal size={15} strokeWidth={1.9} />
            </IconButton>
          </span>
        </SpotlightCard>
        {menu.element}
      </>
    );
  }

  return (
    <>
      <SpotlightCard
        className={`track-card ${isCurrent ? 'is-current' : ''} ${isPlaying ? 'is-playing' : ''} ${drag.dragging ? 'is-dragging' : ''}`.trim()}
        data-track-id={track.id}
        onClick={(event) => {
          if (event.target.closest('button, a, input')) return;
          app.playOrToggle(track, list);
        }}
        onDoubleClick={() => app.playTrack(track, list)}
        onContextMenu={menu.openAtPointer}
        onPointerEnter={() => app.prewarmTrack(track.id)}
        onPointerDown={() => app.prewarmTrack(track.id)}
        {...drag.dragProps}
      >
        <div className="track-card-art">
          <Cover track={track} size="card" />
          {isPlaying ? (
            <span className="track-card-live">
              <span className="eq eq-sm" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              Playing
            </span>
          ) : null}
          <div className="track-card-hover">
            <button
              type="button"
              className="play-hover"
              data-track-action="play"
              data-track-id={track.id}
              aria-label={`${isPlaying ? 'Pause' : 'Play'} ${track.title}`}
              onClick={(event) => {
                event.stopPropagation();
                app.playOrToggle(track, list);
              }}
            >
              {isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            </button>
            <div className="track-card-quick">
              <IconButton
                label="Add to queue"
                size="sm"
                onClick={(event) => {
                  event.stopPropagation();
                  app.addToQueue(track);
                }}
              >
                <Plus size={15} strokeWidth={2} />
              </IconButton>
              <IconButton
                label={favorite ? 'Remove from liked songs' : 'Like this song'}
                size="sm"
                active={favorite}
                className="btn-heart"
                onClick={(event) => {
                  event.stopPropagation();
                  app.toggleFavorite(track);
                }}
              >
                <Heart size={15} strokeWidth={1.8} fill={favorite ? 'currentColor' : 'none'} />
              </IconButton>
              <IconButton label="More actions" size="sm" onClick={menu.openAtButton}>
                <MoreHorizontal size={15} strokeWidth={1.9} />
              </IconButton>
            </div>
          </div>
        </div>
        <div className="track-card-foot">
          <div className="track-card-meta">
            <div className="track-card-title" title={track.title}>
              {track.title}
            </div>
            <div className="track-card-sub">{track.author || 'YouTube'}</div>
          </div>
          <IconButton
            label="Add to queue"
            size="sm"
            className="track-card-add"
            onClick={(event) => {
              event.stopPropagation();
              app.addToQueue(track);
            }}
          >
            <Plus size={15} strokeWidth={2} />
          </IconButton>
        </div>
      </SpotlightCard>
      {menu.element}
    </>
  );
}

export { X };
