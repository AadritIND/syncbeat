import { Snowman } from './WinterVillage.jsx';
import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Download,
  Heart,
  ListMusic,
  Lock,
  Maximize2,
  Monitor,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Wifi,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { useNow } from '../lib/hooks.js';
import AudioVisualizer from './AudioVisualizer.jsx';
import BrandMark from './BrandMark.jsx';
import Cover from './Cover.jsx';
import SeekBar from './SeekBar.jsx';
import TrackContextMenu from './TrackContextMenu.jsx';
import VolumeControl from './VolumeControl.jsx';
import { IconButton, Spinner, Tooltip } from './ui.jsx';

function PlayerProgress({ track, duration, locked }) {
  const app = useApp();
  const now = useNow(250);
  void now;
  const room = app.room;
  const position = room
    ? track
      ? app.expectedPosition(app.roomSnap)
      : 0
    : track
      ? app.player.getPosition()
      : 0;
  return (
    <SeekBar
      className="pb-seek"
      position={position}
      duration={duration}
      disabled={!track || locked}
      onSeek={(value) => app.seekTo(value)}
    />
  );
}

export default function MusicPlayer() {
  const app = useApp();
  const [menu, setMenu] = useState(null);
  const room = app.room;
  const mode = room ? 'room' : 'solo';
  const track = room ? room.currentTrack : app.playerState.track;
  const isPlaying = room ? Boolean(room.isPlaying) : app.playerState.playing;
  const locked = mode === 'room' && !app.canControl();
  const duration = track
    ? app.player.track?.id === track.id
      ? app.player.getDuration() || Number(track.durationSec) || 0
      : Number(track.durationSec) || 0
    : 0;
  const favorite = track ? app.storeData.favorites.some((item) => item.id === track.id) : false;
  const offline = track ? app.offlineTracks.has(track.id) : false;
  const busy = track ? app.offlineBusy.has(track.id) : false;
  const downloadable = track ? Number(track.durationSec) > 0 : false;

  return (
    <>
      <footer className={`playerbar ${track ? 'has-track' : ''} ${app.playerState.loading ? 'is-loading' : ''}`} id="playerbar">
        {app.storeData.winterTheme && <Snowman />}
        <div
          className="pb-left"
          onContextMenu={(event) => {
            if (!track) return;
            event.preventDefault();
            setMenu({ x: event.clientX, y: event.clientY });
          }}
        >
          {track ? (
            <button
              type="button"
              className="pb-art-btn"
              onClick={() => app.openNowPlaying()}
              aria-label="Open now playing"
              title="Open now playing"
            >
              <Cover track={track} size="lg" className="pb-art" />
            </button>
          ) : (
            <span className="pb-art pb-art-brand" aria-hidden="true">
              <BrandMark />
            </span>
          )}
          <div className="pb-meta">
            {track ? (
              <button
                type="button"
                className="pb-title pb-title-btn"
                title={`${track.title} · Open now playing`}
                onClick={() => app.openNowPlaying()}
              >
                {track.title}
              </button>
            ) : (
              <div className="pb-title is-idle">Nothing playing</div>
            )}
            <div className="pb-artist">{track ? track.author || 'YouTube' : 'Pick a track or start a room.'}</div>
          </div>
          {track ? (
            <Tooltip label={favorite ? 'Remove from liked songs' : 'Like this song'}>
              <IconButton
                label={favorite ? 'Remove from liked songs' : 'Like this song'}
                active={favorite}
                className="pb-fav btn-heart"
                onClick={() => app.toggleFavorite(track)}
              >
                <Heart size={18} strokeWidth={1.8} fill={favorite ? 'currentColor' : 'none'} />
              </IconButton>
            </Tooltip>
          ) : null}
        </div>

        <div className="pb-center">
          <div className="pb-controls">
            {mode === 'solo' ? (
              <Tooltip label={app.shuffle ? 'Shuffle on' : 'Shuffle'}>
                <IconButton
                  label={app.shuffle ? 'Shuffle on' : 'Shuffle'}
                  className="pb-shuffle"
                  active={app.shuffle}
                  onClick={() => app.setShuffle(!app.shuffle)}
                >
                  <Shuffle size={16} strokeWidth={1.9} />
                </IconButton>
              </Tooltip>
            ) : null}
            <Tooltip label={mode === 'room' ? 'Previous is disabled in rooms' : 'Previous'}>
              <IconButton
                label="Previous"
                className="pb-prev"
                disabled={mode === 'room' || !app.soloQueue.length}
                onClick={() => app.previousTrack()}
              >
                <SkipBack size={18} strokeWidth={1.9} fill="currentColor" />
              </IconButton>
            </Tooltip>
            <Tooltip label={locked ? 'Host controls playback' : isPlaying ? 'Pause' : 'Play'}>
              <button
                type="button"
                className="pb-play"
                data-pb="play"
                onClick={() => app.togglePlayback()}
                disabled={!track || locked}
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {app.playerState.loading && track ? (
                  <Spinner size={18} />
                ) : (
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={isPlaying ? 'pause' : 'play'}
                      className="pb-play-icon"
                      initial={{ scale: 0.6, opacity: 0, rotate: isPlaying ? -20 : 20 }}
                      animate={{ scale: 1, opacity: 1, rotate: 0 }}
                      exit={{ scale: 0.6, opacity: 0 }}
                      transition={{ duration: 0.14 }}
                    >
                      {isPlaying ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}
                    </motion.span>
                  </AnimatePresence>
                )}
              </button>
            </Tooltip>
            <Tooltip label={locked ? 'Host controls playback' : 'Next'}>
              <IconButton
                label="Next"
                className="pb-next"
                disabled={!track || locked}
                onClick={() => app.nextTrack()}
              >
                <SkipForward size={18} strokeWidth={1.9} fill="currentColor" />
              </IconButton>
            </Tooltip>
            {mode === 'solo' ? (
              <Tooltip label={`Repeat: ${app.repeat}`}>
                <IconButton
                  label={`Repeat: ${app.repeat}`}
                  className="pb-repeat"
                  active={app.repeat !== 'off'}
                  onClick={() => app.setRepeat(app.repeat === 'off' ? 'all' : app.repeat === 'all' ? 'one' : 'off')}
                >
                  {app.repeat === 'one' ? (
                    <Repeat1 size={16} strokeWidth={1.9} />
                  ) : (
                    <Repeat size={16} strokeWidth={1.9} />
                  )}
                </IconButton>
              </Tooltip>
            ) : null}
          </div>
          <PlayerProgress track={track} duration={duration} locked={locked} />
        </div>

        <div className="pb-right">
          {mode === 'room' ? (
            <span className={`pb-context is-live ${locked ? 'is-locked' : ''}`}>
              {locked ? <Lock size={12} strokeWidth={2} /> : <Wifi size={12} strokeWidth={2} />}
              <span>{locked ? `Host controls · ${room.code}` : `Room ${room.code} · synced`}</span>
            </span>
          ) : (
            <span className="pb-context">
              <Monitor size={12} strokeWidth={2} />
              <span>This device</span>
            </span>
          )}

          <AudioVisualizer className="pb-viz" bars={14} height={22} active={isPlaying && Boolean(track)} />

          {track ? (
            <Tooltip
              label={
                busy
                  ? 'Downloading…'
                  : offline
                    ? 'Remove download'
                    : downloadable
                      ? 'Download for offline'
                      : "Live streams can't be downloaded"
              }
            >
              <IconButton
                label="Download for offline"
                active={offline}
                disabled={busy || !downloadable}
                onClick={() => app.downloadTrack(track)}
              >
                {busy ? (
                  <Spinner size={14} />
                ) : offline ? (
                  <CheckCircle2 size={18} strokeWidth={1.8} />
                ) : (
                  <Download size={18} strokeWidth={1.8} />
                )}
              </IconButton>
            </Tooltip>
          ) : null}

          <Tooltip label={app.queueOpen ? 'Hide queue' : 'Show queue'}>
            <IconButton
              label={app.queueOpen ? 'Hide queue' : 'Show queue'}
              active={app.queueOpen}
              onClick={() => app.toggleQueue()}
            >
              <ListMusic size={18} strokeWidth={1.8} />
            </IconButton>
          </Tooltip>

          <Tooltip label="Open now playing">
            <IconButton
              label="Open now playing"
              className="pb-expand"
              disabled={!track}
              onClick={() => app.openNowPlaying()}
            >
              <Maximize2 size={17} strokeWidth={1.9} />
            </IconButton>
          </Tooltip>

          <VolumeControl className="pb-volume" />
        </div>
      </footer>
      {menu && track ? (
        <TrackContextMenu track={track} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />
      ) : null}
    </>
  );
}
