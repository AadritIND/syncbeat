import {
  CheckCircle2,
  Download,
  Heart,
  ListPlus,
  Pause,
  Play,
  Plus,
  X,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { durationOf, fmtTime } from '../lib/util.js';
import Cover from './Cover.jsx';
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

export function TrackRow({ track, index, list, extra, hideIndex = false }) {
  const app = useApp();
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
    <div
      className={`track-row ${isCurrent ? 'is-current' : ''}`}
      data-track-row={track.id}
      onDoubleClick={() => app.playTrack(track, list)}
      onPointerEnter={() => app.prewarmTrack(track.id)}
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
        {extra}
      </div>
    </div>
  );
}

export function TrackCard({ track, list, variant = 'card' }) {
  const app = useApp();
  if (!track) return null;
  const room = app.room;
  const currentId = room ? room.currentTrack?.id : app.playerState.source === 'solo' ? app.playerState.track?.id : null;
  const isCurrent = Boolean(currentId && currentId === track.id);
  const isPlaying = isCurrent && (room ? room.isPlaying : app.playerState.playing);

  if (variant === 'row') {
    return (
      <div
        className={`track-card-row ${isCurrent ? 'is-current' : ''}`}
        onDoubleClick={() => app.playTrack(track, list)}
        onPointerEnter={() => app.prewarmTrack(track.id)}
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
            label={app.storeData.favorites.some((item) => item.id === track.id) ? 'Remove from likes' : 'Like this song'}
            active={app.storeData.favorites.some((item) => item.id === track.id)}
            onClick={() => app.toggleFavorite(track)}
            size="sm"
            className="btn-heart"
          >
            <Heart
              size={15}
              strokeWidth={1.8}
              fill={app.storeData.favorites.some((item) => item.id === track.id) ? 'currentColor' : 'none'}
            />
          </IconButton>
          <IconButton
            label={isPlaying ? 'Pause' : 'Play'}
            onClick={() => app.playOrToggle(track, list)}
            size="sm"
          >
            {isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
          </IconButton>
        </span>
      </div>
    );
  }

  return (
    <div
      className={`track-card ${isCurrent ? 'is-current' : ''}`}
      onDoubleClick={() => app.playTrack(track, list)}
      onPointerEnter={() => app.prewarmTrack(track.id)}
    >
      <div className="track-card-art">
        <Cover track={track} size="card" />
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
    </div>
  );
}

export { X };
