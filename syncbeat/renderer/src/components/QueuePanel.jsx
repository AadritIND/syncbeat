import { AnimatePresence, motion } from 'motion/react';
import { ListMusic, Pause, Play, Search, X } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { fmtTime } from '../lib/util.js';
import Cover from './Cover.jsx';
import { EmptyState, IconButton } from './ui.jsx';

export default function QueuePanel() {
  const app = useApp();
  const room = app.room;
  const queue = room ? room.queue : app.soloQueue;
  const current = room ? room.currentTrack : app.soloQueue[app.soloIndex];
  const upcoming = room
    ? queue.map((track, index) => ({ track, index }))
    : queue.map((track, index) => ({ track, index })).filter((entry) => entry.index !== app.soloIndex);
  const locked = room && !app.canControl();
  const isPlaying = room ? Boolean(room.isPlaying) : app.playerState.playing;

  return (
    <AnimatePresence>
      {app.queueOpen ? (
        <>
          <motion.div
            className="queue-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => app.setQueueOpen(false)}
          />
          <motion.aside
            className="queue-panel"
            aria-label="Queue"
            initial={{ x: 28, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 28, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
          >
            <div className="queue-head">
              <div>
                <h2>Queue</h2>
                <p>{room ? `Room ${room.code} · shared queue` : 'Local playback'}</p>
              </div>
              <IconButton label="Close queue" onClick={() => app.setQueueOpen(false)}>
                <X size={18} />
              </IconButton>
            </div>

            <div className="queue-body">
              {current ? (
                <>
                  <div className="queue-section-label">Now playing</div>
                  <div className="queue-row is-playing">
                    <span className="queue-index">
                      <span className="eq eq-sm" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                    </span>
                    <Cover track={current} size="sm" />
                    <div className="queue-meta">
                      <div className="queue-title" title={current.title}>
                        {current.title}
                      </div>
                      <div className="queue-sub">{current.author || 'YouTube'}</div>
                    </div>
                    <IconButton
                      label={isPlaying ? 'Pause' : 'Play'}
                      size="sm"
                      disabled={locked}
                      onClick={() => app.togglePlayback()}
                    >
                      {isPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                    </IconButton>
                  </div>
                </>
              ) : null}

              <div className="queue-section-label">
                Up next{upcoming.length ? ` · ${upcoming.length}` : ''}
              </div>
              {upcoming.length ? (
                upcoming.map(({ track, index }) => (
                  <div className="queue-row" key={`${track.id}-${index}`}>
                    <span className="queue-index">{index + 1}</span>
                    <Cover track={track} size="sm" />
                    <div className="queue-meta">
                      <div className="queue-title" title={track.title}>
                        {track.title}
                      </div>
                      <div className="queue-sub">
                        {track.author || 'YouTube'} · {fmtTime(track.durationSec)}
                      </div>
                    </div>
                    <div className="queue-actions">
                      <IconButton
                        label={room ? 'Play for everyone' : 'Play now'}
                        size="sm"
                        disabled={locked}
                        onClick={() => app.playQueueIndex(index)}
                      >
                        <Play size={14} fill="currentColor" />
                      </IconButton>
                      <IconButton
                        label="Remove from queue"
                        size="sm"
                        disabled={locked}
                        onClick={() =>
                          room ? app.removeRoomQueueIndex(index) : app.removeFromSoloQueue(index)
                        }
                      >
                        <X size={15} />
                      </IconButton>
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState
                  icon={ListMusic}
                  title="Queue is empty"
                  text={
                    room
                      ? 'Add songs from the room panel so the room never goes quiet.'
                      : 'Search for a song and use the plus icon to line it up.'
                  }
                >
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      app.setQueueOpen(false);
                      app.navigate('search', { focus: true });
                    }}
                  >
                    <Search size={15} /> Find music
                  </button>
                </EmptyState>
              )}
            </div>
          </motion.aside>
        </>
      ) : null}
    </AnimatePresence>
  );
}
