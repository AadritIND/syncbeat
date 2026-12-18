import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { GripVertical, ListMusic, Pause, Play, Search, X } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import {
  QUEUE_DRAG_TYPE,
  fmtTime,
  hasTrackDrag,
  readTrackDrag,
} from '../lib/util.js';
import Cover from './Cover.jsx';
import { EmptyState, IconButton } from './ui.jsx';

function hasQueueDrag(event) {
  try {
    return Array.from(event?.dataTransfer?.types || []).includes(QUEUE_DRAG_TYPE);
  } catch {
    return false;
  }
}

export default function QueuePanel() {
  const app = useApp();
  const [dropIndex, setDropIndex] = useState(null);
  const [panelOver, setPanelOver] = useState(false);
  const room = app.room;
  const queue = room ? room.queue : app.soloQueue;
  const current = room ? room.currentTrack : app.soloQueue[app.soloIndex];
  const upcoming = room
    ? queue.map((track, index) => ({ track, index }))
    : queue.map((track, index) => ({ track, index })).filter((entry) => entry.index !== app.soloIndex);
  const locked = room && !app.canControl();
  const isPlaying = room ? Boolean(room.isPlaying) : app.playerState.playing;

  const handleReorderDrop = (event, targetIndex) => {
    event.preventDefault();
    event.stopPropagation();
    setDropIndex(null);
    setPanelOver(false);
    const track = readTrackDrag(event);
    if (track) {
      app.addToQueue(track);
      return;
    }
    if (!hasQueueDrag(event)) return;
    const raw = event.dataTransfer.getData(QUEUE_DRAG_TYPE);
    const from = Number(raw);
    if (!Number.isInteger(from) || from === targetIndex) return;
    if (room) app.reorderRoomQueue(from, targetIndex);
    else app.reorderSoloQueue(from, targetIndex);
  };

  const handlePanelDrop = (event) => {
    event.preventDefault();
    setPanelOver(false);
    setDropIndex(null);
    const track = readTrackDrag(event);
    if (track) app.addToQueue(track);
  };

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
            className={`queue-panel ${panelOver ? 'is-drop-target' : ''}`.trim()}
            aria-label="Queue"
            initial={{ x: 28, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 28, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 34 }}
            onDragOver={(event) => {
              if (!hasTrackDrag(event)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
              setPanelOver(true);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setPanelOver(false);
            }}
            onDrop={handlePanelDrop}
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
              {panelOver ? (
                <div className="queue-drop-hint" aria-hidden="true">
                  Drop to add to the queue
                </div>
              ) : null}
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

              <div className="queue-section-label queue-section-label-row">
                <span>Up next{upcoming.length ? ` · ${upcoming.length}` : ''}</span>
                {upcoming.length > 1 && !locked ? <small>Drag to reorder</small> : null}
              </div>
              {upcoming.length ? (
                upcoming.map(({ track, index }) => (
                  <div
                    className={`queue-row ${dropIndex === index ? 'is-drop-before' : ''}`.trim()}
                    key={`${track.id}-${index}`}
                    draggable={!locked}
                    onDragStart={(event) => {
                      if (locked) return;
                      try {
                        event.dataTransfer.setData(QUEUE_DRAG_TYPE, String(index));
                        event.dataTransfer.effectAllowed = 'move';
                      } catch {
                        /* drag data unavailable */
                      }
                    }}
                    onDragOver={(event) => {
                      if (!hasQueueDrag(event) && !hasTrackDrag(event)) return;
                      event.preventDefault();
                      event.stopPropagation();
                      event.dataTransfer.dropEffect = hasTrackDrag(event) ? 'copy' : 'move';
                      setDropIndex(index);
                    }}
                    onDragLeave={() => setDropIndex((value) => (value === index ? null : value))}
                    onDrop={(event) => handleReorderDrop(event, index)}
                  >
                    <span className="queue-index queue-grip" aria-hidden="true">
                      {!locked ? <GripVertical size={13} /> : null}
                      {index + 1}
                    </span>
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
