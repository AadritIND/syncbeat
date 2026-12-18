import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Download,
  Heart,
  ListMusic,
  ListPlus,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { useNow } from '../lib/hooks.js';
import { art, fmtTime } from '../lib/util.js';
import AudioVisualizer from './AudioVisualizer.jsx';
import Cover from './Cover.jsx';
import SeekBar from './SeekBar.jsx';
import SpotlightCard from './SpotlightCard.jsx';
import TiltCard from './TiltCard.jsx';
import VolumeControl from './VolumeControl.jsx';
import { IconButton, Spinner, Tooltip } from './ui.jsx';

export default function NowPlayingOverlay() {
  const app = useApp();
  const open = Boolean(app.nowPlayingOpen);
  const closeRef = useRef(null);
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
  const now = useNow(250);
  void now;

  const position = room
    ? track
      ? app.expectedPosition(app.roomSnap)
      : 0
    : track
      ? app.player.getPosition()
      : 0;

  const members = room ? (room.members || []).filter((member) => member.connected) : [];
  const host = room ? (room.members || []).find((member) => member.isHost) : null;
  const upcoming = room
    ? (room.queue || []).slice(0, 4)
    : app.soloQueue.slice(app.soloIndex + 1, app.soloIndex + 5);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        app.closeNowPlaying();
      }
    };
    document.addEventListener('keydown', onKey);
    const scroll = document.getElementById('content-scroll');
    const previousOverflow = scroll?.style.overflow;
    if (scroll) scroll.style.overflow = 'hidden';
    const timer = window.setTimeout(() => closeRef.current?.focus?.(), 60);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (scroll) scroll.style.overflow = previousOverflow || '';
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="now-playing-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Now playing"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) app.closeNowPlaying();
          }}
        >
          <motion.div
            className="now-playing-shell"
            initial={{ y: 26, opacity: 0, scale: 0.985 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 18, opacity: 0, scale: 0.985 }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
          >
            <header className="np-head">
              <div className="np-head-copy">
                <span className="eyebrow">
                  <Maximize2 size={12} /> Now playing
                </span>
                <span className="np-head-sub">
                  {room ? `Room ${room.code} · shared session` : 'This device · local playback'}
                </span>
              </div>
              <div className="np-head-actions">
                {room ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      app.closeNowPlaying();
                      app.navigate('room');
                    }}
                  >
                    <Users size={14} /> Open room
                  </button>
                ) : null}
                <IconButton ref={closeRef} label="Close now playing" onClick={() => app.closeNowPlaying()}>
                  <Minimize2 size={18} />
                </IconButton>
              </div>
            </header>

            {track ? (
              <div className="np-body">
                <SpotlightCard className="np-stage">
                  <div
                    className="np-stage-glow"
                    style={{ backgroundImage: `url(${art(track)})` }}
                    aria-hidden="true"
                  />
                  <TiltCard className="np-art-wrap" maxTilt={7} hoverScale={1.015}>
                    <Cover track={track} size="fill" className="np-art" />
                  </TiltCard>
                  <div className="np-viz-wrap">
                    <AudioVisualizer className="np-viz" bars={48} height={64} active={isPlaying} />
                    <span className="np-viz-label">
                      {isPlaying ? 'Audio spectrum' : 'Playback paused'}
                    </span>
                  </div>
                </SpotlightCard>

                <div className="np-info">
                  <div className="np-track-copy">
                    <span className="np-kicker">{room ? 'Room queue' : 'On this device'}</span>
                    <h2 title={track.title}>{track.title}</h2>
                    <p>{track.author || 'YouTube'}</p>
                  </div>

                  <SeekBar
                    className="np-seek"
                    position={position}
                    duration={duration}
                    disabled={!track || locked}
                    onSeek={(value) => app.seekTo(value)}
                  />

                  <div className="np-controls">
                    <div className="np-controls-side">
                      {mode === 'solo' ? (
                        <Tooltip label={app.shuffle ? 'Shuffle on' : 'Shuffle'}>
                          <IconButton
                            label={app.shuffle ? 'Shuffle on' : 'Shuffle'}
                            active={app.shuffle}
                            onClick={() => app.setShuffle(!app.shuffle)}
                          >
                            <Shuffle size={18} strokeWidth={1.9} />
                          </IconButton>
                        </Tooltip>
                      ) : (
                        <span className={`np-room-pill ${locked ? 'is-locked' : ''}`}>
                          {locked ? <Lock size={13} /> : <Wifi size={13} />}
                          {locked ? 'Host controls' : 'Synced'}
                        </span>
                      )}
                    </div>
                    <div className="np-transport">
                      <Tooltip label={mode === 'room' ? 'Previous is disabled in rooms' : 'Previous'}>
                        <IconButton
                          label="Previous"
                          disabled={mode === 'room' || !app.soloQueue.length}
                          onClick={() => app.previousTrack()}
                        >
                          <SkipBack size={20} strokeWidth={1.9} fill="currentColor" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip label={locked ? 'Host controls playback' : isPlaying ? 'Pause' : 'Play'}>
                        <button
                          type="button"
                          className="np-play"
                          onClick={() => app.togglePlayback()}
                          disabled={!track || locked}
                          aria-label={isPlaying ? 'Pause' : 'Play'}
                        >
                          {app.playerState.loading && track ? (
                            <Spinner size={22} />
                          ) : isPlaying ? (
                            <Pause size={24} fill="currentColor" />
                          ) : (
                            <Play size={24} fill="currentColor" />
                          )}
                        </button>
                      </Tooltip>
                      <Tooltip label={locked ? 'Host controls playback' : 'Next'}>
                        <IconButton
                          label="Next"
                          disabled={!track || locked}
                          onClick={() => app.nextTrack()}
                        >
                          <SkipForward size={20} strokeWidth={1.9} fill="currentColor" />
                        </IconButton>
                      </Tooltip>
                    </div>
                    <div className="np-controls-side is-right">
                      {mode === 'solo' ? (
                        <Tooltip label={`Repeat: ${app.repeat}`}>
                          <IconButton
                            label={`Repeat: ${app.repeat}`}
                            active={app.repeat !== 'off'}
                            onClick={() =>
                              app.setRepeat(app.repeat === 'off' ? 'all' : app.repeat === 'all' ? 'one' : 'off')
                            }
                          >
                            {app.repeat === 'one' ? (
                              <Repeat1 size={18} strokeWidth={1.9} />
                            ) : (
                              <Repeat size={18} strokeWidth={1.9} />
                            )}
                          </IconButton>
                        </Tooltip>
                      ) : null}
                      <VolumeControl className="np-volume" />
                    </div>
                  </div>

                  <div className="np-actions">
                    <Tooltip label={favorite ? 'Remove from liked songs' : 'Like this song'}>
                      <IconButton
                        label={favorite ? 'Remove from liked songs' : 'Like this song'}
                        active={favorite}
                        className="btn-heart"
                        onClick={() => app.toggleFavorite(track)}
                      >
                        <Heart size={18} strokeWidth={1.8} fill={favorite ? 'currentColor' : 'none'} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip label="Add to playlist">
                      <IconButton label="Add to playlist" onClick={() => app.openPlaylistPicker(track)}>
                        <ListPlus size={18} strokeWidth={1.8} />
                      </IconButton>
                    </Tooltip>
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
                    <Tooltip label={app.queueOpen ? 'Hide queue' : 'Show queue'}>
                      <IconButton
                        label={app.queueOpen ? 'Hide queue' : 'Show queue'}
                        active={app.queueOpen}
                        onClick={() => app.toggleQueue()}
                      >
                        <ListMusic size={18} strokeWidth={1.8} />
                      </IconButton>
                    </Tooltip>
                  </div>

                  {room ? (
                    <div className="np-room-card">
                      <div className="np-room-card-head">
                        <span className="np-room-code">Room {room.code}</span>
                        <span className="np-room-sync">
                          {locked ? <Lock size={12} /> : <Wifi size={12} />}
                          {locked ? 'Host controls playback' : 'In sync with the room'}
                        </span>
                      </div>
                      <div className="np-room-meta">
                        <span>
                          Host: <b>{host?.name || 'Room host'}</b>
                        </span>
                        <span>
                          Listeners: <b>{members.length}</b>
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {upcoming.length ? (
                    <div className="np-upnext">
                      <div className="np-upnext-head">
                        <span>Up next</span>
                        <button type="button" className="link-btn" onClick={() => app.toggleQueue()}>
                          Open queue
                        </button>
                      </div>
                      <div className="np-upnext-list">
                        {upcoming.map((item, index) => (
                          <div className="np-upnext-row" key={`${item.id}-${index}`}>
                            <Cover track={item} size="sm" />
                            <div className="np-upnext-meta">
                              <b title={item.title}>{item.title}</b>
                              <small>{item.author || 'YouTube'}</small>
                            </div>
                            <span className="np-upnext-time">{fmtTime(item.durationSec)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="np-empty">
                <div className="np-empty-icon">
                  <X size={26} />
                </div>
                <h2>Nothing playing yet</h2>
                <p>Pick a track from Home, Search, or your Library to start listening.</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    app.closeNowPlaying();
                    app.navigate('search', { focus: true });
                  }}
                >
                  Find music
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
