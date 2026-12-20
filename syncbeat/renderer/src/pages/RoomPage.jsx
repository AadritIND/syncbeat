import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  Crown,
  GripVertical,
  Heart,
  Link2,
  ListMusic,
  Lock,
  LogOut,
  Maximize2,
  Pause,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Shield,
  SkipForward,
  Trash2,
  Unlock,
  Users,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import BrandMark from '../components/BrandMark.jsx';
import { useNow } from '../lib/hooks.js';
import useTouchReorder from '../lib/useTouchReorder.js';
import {
  art,
  avatarColor,
  cleanCodeInput,
  copyText,
  durationOf,
  fmtTime,
  hasTrackDrag,
  initials,
  isCoarsePointer,
  plural,
  readTrackDrag,
} from '../lib/util.js';
import AudioVisualizer from '../components/AudioVisualizer.jsx';
import Cover from '../components/Cover.jsx';
import RoomCodeInput from '../components/RoomCodeInput.jsx';
import SeekBar from '../components/SeekBar.jsx';
import SpotlightCard from '../components/SpotlightCard.jsx';
import SwipeRow from '../components/SwipeRow.jsx';
import TiltCard from '../components/TiltCard.jsx';
import VolumeControl from '../components/VolumeControl.jsx';
import Magnet from '../components/reactbits/Magnet.jsx';
import { Badge, EmptyState, IconButton, SkeletonRows, Spinner, UserAvatar } from '../components/ui.jsx';

/* ------------------------------------------------------------------ */
/* Room lobby                                                          */
/* ------------------------------------------------------------------ */

function RoomLobby() {
  const app = useApp();
  const pending = app.pendingJoin;
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  const status = app.roomStatus?.status;
  const connectingLabel = status === 'reconnecting' ? 'Reconnecting' : 'Connecting';

  const submit = (event) => {
    event.preventDefault();
    const raw = code.trim();
    if (!raw) {
      setError('Enter a room code or invite link.');
      inputRef.current?.focus?.();
      return;
    }
    const clean = cleanCodeInput(raw);
    if (!clean || clean.length < 6) {
      setError('Room codes are 6 characters. Check the code and try again.');
      inputRef.current?.focus?.();
      return;
    }
    setError('');
    app.joinRoom(clean);
  };

  return (
    <div className="page room-lobby-page">
      <header className="lobby-head">
        <div>
          <span className="eyebrow">
            <span className="live-dot" /> Listening Rooms
          </span>
          <h1>
            Your room. <em>In sync.</em>
          </h1>
        </div>
        <p>
          Start a room and share the code. Everyone hears the same track at the same moment — from any network,
          anywhere in the world.
        </p>
      </header>

      <AnimatePresence initial={false}>
        {pending ? (
          <motion.div
            className="notice-line"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
          >
            <Spinner size={16} />
            <span>
              {connectingLabel}
              {pending.code ? (
                <>
                  {' '}
                  to room <b>{pending.code}</b>
                </>
              ) : (
                ' and opening your room'
              )}
              …
            </span>
            <button type="button" className="link-btn" id="cancel-connect" onClick={() => app.cancelPendingJoin()}>
              Cancel
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="lobby-grid">
        <SpotlightCard as="article" className="panel lobby-card lobby-card-host">
          <span className="lobby-index">01 · Host</span>
          <h2>
            Start a <em>room</em>
          </h2>
          <p>
            You hold the needle. Friends anywhere in the world join with a code, an invite link, or a QR scan.
          </p>
          <ul className="lobby-points">
            <li>
              <Check size={14} /> Optional PIN for private rooms
            </li>
            <li>
              <Check size={14} /> Invite by link, code, or QR
            </li>
            <li>
              <Check size={14} /> Up to 50 listeners in sync
            </li>
          </ul>
          <Magnet>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              id="lobby-create"
              disabled={Boolean(pending)}
              onClick={() => app.openModal('create-room')}
            >
              <Plus size={17} /> Open a room
            </button>
          </Magnet>
        </SpotlightCard>

        <SpotlightCard as="article" className="panel lobby-card">
          <span className="lobby-index">02 · Guest</span>
          <h2>
            Join with a <em>code</em>
          </h2>
          <p>Got six characters or an invite link? Drop it in and take a seat.</p>
          <form className="lobby-form" id="lobby-join" onSubmit={submit} noValidate>
            <div className="lobby-code-wrap">
              <RoomCodeInput
                ref={inputRef}
                id="lobby-code"
                value={code}
                onChange={(next) => {
                  setCode(next);
                  setError('');
                }}
                disabled={Boolean(pending)}
                invalid={Boolean(error)}
                label="Room code"
              />
            </div>
            <p className="field-hint lobby-code-hint">Paste a full invite link into any box. SyncBeat extracts the code.</p>
            {error ? (
              <p className="form-error" id="lobby-code-error">
                {error}
              </p>
            ) : null}
            <button type="submit" className="btn btn-secondary btn-lg" disabled={Boolean(pending)}>
              Join the room
            </button>
          </form>
          <p className="lobby-fine">No account needed. Your name and preferences stay on this device.</p>
        </SpotlightCard>
      </div>

      <div className="steps">
        <div className="step">
          <span className="step-num">01</span>
          <div>
            <b>Open the room</b>
            <span>Add a PIN if it should stay private.</span>
          </div>
        </div>
        <div className="step">
          <span className="step-num">02</span>
          <div>
            <b>Pass the code</b>
            <span>One link, one code, or a QR scan.</span>
          </div>
        </div>
        <div className="step">
          <span className="step-num">03</span>
          <div>
            <b>Drop the needle</b>
            <span>Everyone locks to the same second.</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Active room pieces                                                  */
/* ------------------------------------------------------------------ */

function RoomSeek({ room, locked, roomSnap }) {
  const app = useApp();
  useNow(250);
  const track = room.currentTrack;
  const position = track ? app.expectedPosition(roomSnap) : 0;
  const duration = track
    ? app.player.track?.id === track.id
      ? app.player.getDuration() || Number(track.durationSec) || 0
      : Number(track.durationSec) || 0
    : 0;
  return (
    <SeekBar
      className="room-seek"
      position={position}
      duration={duration}
      disabled={!track || locked}
      onSeek={(value) => app.seekTo(value)}
    />
  );
}

function QueuePanel({ room, locked, onAdd }) {
  const app = useApp();
  const queue = room.queue || [];
  const [dragIndex, setDragIndex] = useState(null);
  const [overIndex, setOverIndex] = useState(null);
  const [listOver, setListOver] = useState(false);
  const touchDrag = useTouchReorder({
    rowSelector: '.room-queue-swipe',
    disabled: locked,
    onReorder: (from, to) => app.reorderRoomQueue(from, to),
  });

  const moveByKey = (event, index) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    if (locked) return;
    const target = event.key === 'ArrowUp' ? index - 1 : index + 1;
    if (target < 0 || target >= queue.length) return;
    app.reorderRoomQueue(index, target);
  };

  return (
    <>
      <div className="room-panel-head">
        <span className="panel-title">Up next{queue.length ? ` · ${queue.length}` : ''}</span>
        <button type="button" className="link-btn" onClick={onAdd}>
          <Plus size={14} /> Add songs
        </button>
      </div>

      <div
        className={`room-queue-drop ${listOver ? 'is-drop-target' : ''}`.trim()}
        onDragOver={(event) => {
          if (!hasTrackDrag(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setListOver(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setListOver(false);
        }}
        onDrop={(event) => {
          const dropped = readTrackDrag(event);
          if (!dropped) return;
          event.preventDefault();
          setListOver(false);
          app.addToQueue(dropped);
        }}
      >
      {queue.length ? (
        <div className="room-queue-list" id="room-queue-list" ref={touchDrag.containerRef}>
          {queue.map((track, index) => {
            const favorite = app.storeData.favorites.some((item) => item.id === track.id);
            const touchFrom = touchDrag.dragState?.from === index;
            const touchOver =
              touchDrag.dragState && !touchFrom && touchDrag.dragState.over === index;
            return (
            <SwipeRow
              key={`${track.id}-${index}`}
              className={`room-queue-swipe ${touchFrom ? 'is-touch-dragging' : ''} ${
                touchOver ? 'is-touch-over' : ''
              }`.trim()}
              style={touchFrom ? { transform: `translate3d(0, ${touchDrag.dragState.deltaY}px, 0)` } : undefined}
              data-reorder-index={index}
              data-queue-index={index}
              data-swipe-queue={track.id}
              onSwipeRight={() => app.likeTrack(track)}
              rightLabel={favorite ? 'Liked' : 'Like'}
              rightIcon={<Heart size={16} strokeWidth={1.8} fill={favorite ? 'currentColor' : 'none'} />}
              onSwipeLeft={locked ? undefined : () => app.removeRoomQueueIndex(index)}
              leftLabel="Remove"
              leftIcon={<Trash2 size={16} strokeWidth={1.8} />}
            >
            <div
              className={`room-queue-row ${dragIndex === index ? 'is-dragging' : ''} ${
                overIndex === index && (dragIndex != null || listOver) && dragIndex !== index ? 'is-over' : ''
              }`}
              draggable={!locked && !isCoarsePointer()}
              onDragStart={(event) => {
                if (locked) return;
                setDragIndex(index);
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', String(index));
              }}
              onDragOver={(event) => {
                if (hasTrackDrag(event)) {
                  event.preventDefault();
                  event.stopPropagation();
                  event.dataTransfer.dropEffect = 'copy';
                  if (overIndex !== index) setOverIndex(index);
                  return;
                }
                if (locked || dragIndex == null) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                if (overIndex !== index) setOverIndex(index);
              }}
              onDragLeave={() => {
                if (overIndex === index) setOverIndex(null);
              }}
              onDrop={(event) => {
                const dropped = readTrackDrag(event);
                if (dropped) {
                  event.preventDefault();
                  event.stopPropagation();
                  setDragIndex(null);
                  setOverIndex(null);
                  setListOver(false);
                  app.addToQueue(dropped);
                  return;
                }
                event.preventDefault();
                event.stopPropagation();
                const from = dragIndex;
                setDragIndex(null);
                setOverIndex(null);
                if (from == null || from === index || locked) return;
                app.reorderRoomQueue(from, index);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setOverIndex(null);
              }}
            >
              <span
                className="room-queue-grip"
                role="button"
                tabIndex={locked ? -1 : 0}
                aria-label={`Reorder ${track.title}. Use arrow up or down.`}
                title="Drag to reorder · arrow keys also work"
                data-swipe-ignore
                onPointerDown={(event) => {
                  if (!locked) touchDrag.start(event, index);
                }}
                onKeyDown={(event) => moveByKey(event, index)}
              >
                <GripVertical size={15} strokeWidth={1.8} />
              </span>
              <span className="room-queue-index">{index + 1}</span>
              <Cover track={track} size="sm" />
              <div className="room-queue-meta">
                <b title={track.title}>{track.title}</b>
                <small>
                  {track.author || 'YouTube'} · {fmtTime(durationOf(track))}
                </small>
              </div>
              <div className="room-queue-actions">
                <IconButton
                  label="Play now for everyone"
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
                  onClick={() => app.removeRoomQueueIndex(index)}
                >
                  <X size={15} />
                </IconButton>
              </div>
            </div>
            </SwipeRow>
            );
          })}
        </div>
      ) : (
        <EmptyState
          icon={ListMusic}
          title="The queue is empty"
          text="Add a few tracks so the room never goes quiet."
        >
          <button type="button" className="btn btn-secondary btn-sm" onClick={onAdd}>
            <Plus size={15} /> Add songs
          </button>
        </EmptyState>
      )}
      </div>
      <p className="room-panel-note">Drag rows to reorder. Swipe right to like a song, or swipe left to remove it from the queue.</p>
    </>
  );
}

function PeoplePanel({ room, selfId, onInvite }) {
  const members = useMemo(
    () =>
      [...room.members].sort((a, b) => {
        if (a.isHost !== b.isHost) return a.isHost ? -1 : 1;
        if (a.connected !== b.connected) return a.connected ? -1 : 1;
        return String(a.name || '').localeCompare(String(b.name || ''));
      }),
    [room.members]
  );

  return (
    <>
      <div className="room-panel-head">
        <span className="panel-title">{plural(members.length, 'person', 'people')} in the room</span>
        <button type="button" className="link-btn" onClick={onInvite}>
          <QrCode size={14} /> Invite
        </button>
      </div>
      <div className="room-people-list">
        <AnimatePresence initial={false}>
        {members.map((member) => {
          const you = member.clientId === selfId;
          return (
            <motion.div
              className="room-person"
              key={member.clientId}
              layout
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 8 }}
              transition={{ duration: 0.2 }}
            >
              <UserAvatar name={member.name} username={member.username} avatar={member.avatar} />
              <div className="room-person-copy">
                <span className="room-person-name">
                  <b title={member.name}>{member.name || 'Listener'}</b>
                  {you ? <span className="tag tag-you">You</span> : null}
                  {member.isHost ? (
                    <span className="tag tag-host">
                      <Crown size={11} /> Host
                    </span>
                  ) : null}
                </span>
                <small>
                  <span className={`status-dot ${member.connected ? '' : 'is-off'}`} />
                  {member.username ? `@${member.username} · ` : ''}
                  {member.connected ? 'Listening' : 'Reconnecting'}
                </small>
              </div>
            </motion.div>
          );
        })}
        </AnimatePresence>
      </div>
      <p className="room-panel-note">Everyone's audio is aligned to the room clock, within a few milliseconds.</p>
    </>
  );
}

function AddSongsPanel({ room, locked, inputRef }) {
  const app = useApp();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const seqRef = useRef(0);
  const timerRef = useRef(null);
  const queryRef = useRef(query);
  queryRef.current = query;

  useEffect(
    () => () => {
      clearTimeout(timerRef.current);
      seqRef.current += 1;
    },
    []
  );

  async function runSearch(raw) {
    const clean = String(raw || '').trim();
    if (clean.length < 2) return;
    clearTimeout(timerRef.current);
    const token = ++seqRef.current;
    setLoading(true);
    setError('');
    setResults(null);
    let response;
    try {
      response = await app.api.search(clean);
    } catch (searchError) {
      response = { ok: false, error: String(searchError?.message || 'Search failed') };
    }
    if (token !== seqRef.current) return;
    setLoading(false);
    if (!response?.ok) {
      setError('Check your connection and try again.');
      return;
    }
    setResults(Array.isArray(response.results) ? response.results : []);
  }

  const onChange = (value) => {
    setQuery(value);
    setError('');
    clearTimeout(timerRef.current);
    if (value.trim().length < 2) {
      seqRef.current += 1;
      setLoading(false);
      setResults(null);
      return;
    }
    timerRef.current = setTimeout(() => runSearch(value), 280);
  };

  const submit = (event) => {
    event.preventDefault();
    if (query.trim().length >= 2) runSearch(query);
  };

  const clear = () => {
    clearTimeout(timerRef.current);
    seqRef.current += 1;
    setQuery('');
    setResults(null);
    setError('');
    setLoading(false);
    inputRef.current?.focus();
  };

  const queuedIds = new Set((room.queue || []).map((track) => track.id));

  return (
    <>
      <div className="room-panel-head">
        <span className="panel-title">Add to the shared queue</span>
      </div>
      <form className="room-add-search" onSubmit={submit} role="search">
        <Search size={15} strokeWidth={1.9} aria-hidden="true" />
        <input
          ref={inputRef}
          id="room-add-input"
          placeholder="Search songs to queue…"
          value={query}
          onChange={(event) => onChange(event.target.value)}
          autoComplete="off"
          spellCheck="false"
          aria-label="Search songs to add to the queue"
        />
        {loading ? <Spinner size={15} /> : null}
        {query ? (
          <button type="button" className="filter-clear" onClick={clear} aria-label="Clear search">
            <X size={14} />
          </button>
        ) : null}
      </form>

      {locked ? (
        <p className="room-locked-note">
          <Lock size={13} /> The host locked the queue. You can browse, but only the host can add songs.
        </p>
      ) : null}

      <div className="room-add-results" id="room-add-results">
        {loading ? (
          <SkeletonRows count={4} />
        ) : error ? (
          <EmptyState icon={WifiOff} title="Search failed" text={error}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => runSearch(query)}>
              <RefreshCw size={14} /> Try again
            </button>
          </EmptyState>
        ) : results ? (
          results.length ? (
            <div className="room-add-list">
              {results.slice(0, 8).map((track) => {
                const queued = queuedIds.has(track.id);
                return (
                  <div className="room-add-row" key={track.id}>
                    <Cover track={track} size="sm" />
                    <div className="room-add-meta">
                      <b title={track.title}>{track.title}</b>
                      <small>
                        {track.author || 'YouTube'} · {fmtTime(durationOf(track))}
                      </small>
                    </div>
                    <button
                      type="button"
                      className={`icon-btn room-add-btn ${queued ? 'is-queued' : ''}`}
                      data-room-add={track.id}
                      disabled={queued || locked}
                      title={queued ? 'Already in the queue' : locked ? 'Locked by the host' : 'Add to queue'}
                      aria-label={queued ? `${track.title} is already in the queue` : `Add ${track.title} to the queue`}
                      onClick={() => app.addToQueue(track)}
                    >
                      {queued ? <Check size={16} /> : <Plus size={16} />}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={Search}
              title="No matches"
              text="Try a different spelling — we will still find the closest track."
            />
          )
        ) : (
          <EmptyState
            icon={Search}
            title="Search for a track"
            text="Anything you add lands in the room queue, in sync for everyone."
          />
        )}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Room page                                                           */
/* ------------------------------------------------------------------ */

export default function RoomPage() {
  const app = useApp();
  const room = app.room;
  const [panel, setPanel] = useState('queue');
  const addInputRef = useRef(null);
  const roomCode = room?.code || null;

  useEffect(() => {
    setPanel('queue');
  }, [roomCode]);

  if (!room) return <RoomLobby />;

  const roomSnap = app.roomSnap || {};
  const members = room.members.filter((member) => member.connected);
  const host = room.members.find((member) => member.isHost);
  const hostName = host?.name || 'Host';
  const hostMe = app.isHost();
  const locked = !app.canControl();
  const connected = Boolean(roomSnap.connected);
  const latency = Number(roomSnap.latency) || 0;
  const track = room.currentTrack;
  const isPlaying = Boolean(room.isPlaying);
  const queue = room.queue || [];
  const selfId = roomSnap.selfId || room.selfId || '';
  const syncLabel = connected
    ? latency > 420
      ? 'synced · high latency'
      : `synced · ±${Math.max(1, Math.round(latency / 2))} ms`
    : 'reconnecting…';

  const copyCode = async () => {
    const ok = await copyText(room.code);
    app.toast(ok ? `Room code ${room.code} copied` : 'Could not copy the code.', ok ? 'info' : 'error');
  };

  const copyLink = async () => {
    const server = String(app.appInfo?.defaultServer || '').replace(/\/+$/, '');
    const link = server ? `${server}/?room=${room.code}` : room.code;
    const ok = await copyText(link);
    app.toast(
      ok ? (server ? 'Invite link copied' : `Room code ${room.code} copied`) : 'Could not copy the invite link.',
      ok ? 'info' : 'error'
    );
  };

  const toggleLoop = () => {
    if (locked) {
      app.toast('The host locked playback controls.', 'error');
      return;
    }
    const current = room.loopMode || 'off';
    const next = current === 'off' ? 'queue' : current === 'queue' ? 'track' : 'off';
    app.roomAction({ type: 'set_loop_mode', mode: next });
  };

  const toggleAutoplay = () => {
    if (locked) {
      app.toast('The host locked playback controls.', 'error');
      return;
    }
    app.roomAction({ type: 'set_autoplay', enabled: !room.autoplay });
  };

  const openAdd = () => {
    setPanel('add');
    setTimeout(() => addInputRef.current?.focus(), 60);
  };

  const toggleHostOnly = () => {
    app.roomAction({ type: 'set_host_only', enabled: !room.hostOnlyControls });
  };

  return (
    <div className="page room-page">
      <SpotlightCard as="header" className="room-head">
        <div className="room-head-copy">
          <span className="eyebrow live">
            <span className={`live-dot ${connected ? '' : 'is-warn'}`} />
            {connected ? 'On air · Global relay' : 'Reconnecting to the room'}
          </span>
          <div className="room-title-row">
            <h1>
              <span className="room-hash">Room</span> <span id="room-code">{room.code}</span>
            </h1>
            <IconButton label="Copy room code" id="room-copy" onClick={copyCode}>
              <Copy size={17} />
            </IconButton>
            <span className="room-role-tag">{hostMe ? 'Host' : 'Guest'}</span>
          </div>
          <div className="room-sub" id="room-sub">
            <span>
              Hosted by <b>{hostName}</b>
            </span>
            <span className="dot-sep" />
            <span>{plural(members.length, 'listener')}</span>
            <span className="dot-sep" />
            <span className={`sync-quality ${!connected || latency > 420 ? 'is-warn' : ''}`}>
              {connected ? <Wifi size={13} /> : <WifiOff size={13} />}
              {syncLabel}
            </span>
          </div>
        </div>
        <div className="room-head-actions">
          <button type="button" className="btn btn-ghost btn-sm" id="room-copy-link" onClick={copyLink}>
            <Link2 size={15} /> Copy link
          </button>
          <button type="button" className="btn btn-secondary btn-sm" id="room-invite" onClick={() => app.openInvite()}>
            <QrCode size={15} /> Invite
          </button>
          <button type="button" className="btn btn-ghost btn-sm room-leave-btn" id="room-leave" onClick={() => app.leaveRoom()}>
            <LogOut size={15} /> Leave room
          </button>
        </div>
      </SpotlightCard>

      <div className="room-grid">
        <div className="room-main-col">
          <SpotlightCard as="section" className="panel room-stage" id="room-stage">
            <div
              className="room-stage-glow"
              style={track ? { backgroundImage: `url(${art(track)})` } : undefined}
              aria-hidden="true"
            />
            <div className="room-stage-art-wrap">
              <TiltCard className="room-art-tilt" maxTilt={7} hoverScale={1.01}>
                <div className={`room-vinyl ${track ? '' : 'is-empty'} ${isPlaying && track ? 'is-spinning' : ''}`}>
                  {track ? <Cover track={track} size="fill" /> : <BrandMark />}
                  <span className="room-vinyl-hole" />
                </div>
              </TiltCard>
              <div className="room-stage-badges">
                <Badge tone={room.hostOnlyControls ? 'locked' : 'live'} icon={room.hostOnlyControls ? Lock : Users}>
                  {room.hostOnlyControls ? 'Host controls' : hostMe ? 'Open aux' : 'Anyone can DJ'}
                </Badge>
                {isPlaying && track ? <Badge tone="live">In sync</Badge> : null}
                {room.loopMode && room.loopMode !== 'off' ? (
                  <Badge>{room.loopMode === 'track' ? 'Loop track' : 'Loop queue'}</Badge>
                ) : null}
                {room.autoplay ? <Badge>Autoplay</Badge> : null}
              </div>
            </div>

            <div className="room-stage-main">
              <div className="room-stage-top">
                <div className="room-stage-copy">
                  <span className="eyebrow">
                    {track ? (isPlaying ? 'Now playing · locked to the clock' : 'Paused · still in sync') : 'The room is waiting'}
                  </span>
                  <h2 id="stage-title" title={track?.title}>
                    {track ? track.title : 'Nothing playing yet'}
                  </h2>
                  <p id="stage-artist">
                    {track ? (
                      <>
                        <b>{track.author || 'YouTube'}</b> · {fmtTime(durationOf(track))}
                        {` · Room ${room.code}`}
                      </>
                    ) : (
                      'Add a track and the whole room moves together.'
                    )}
                  </p>
                </div>
                <AudioVisualizer
                  className="room-viz"
                  bars={40}
                  height={54}
                  active={isPlaying && Boolean(track)}
                />
              </div>

              <div className="room-member-strip">
                <span className="member-stack" aria-hidden="true">
                  <AnimatePresence initial={false}>
                    {members.slice(0, 5).map((member) => (
                      <motion.span
                        key={member.clientId}
                        className={`avatar avatar-sm ${member.avatar ? 'has-avatar' : ''}`.trim()}
                        style={member.avatar ? undefined : { background: avatarColor(member.name || 'Listener') }}
                        title={member.username ? `${member.name} (@${member.username})` : member.name}
                        initial={{ scale: 0.5, opacity: 0, x: -6 }}
                        animate={{ scale: 1, opacity: 1, x: 0 }}
                        exit={{ scale: 0.5, opacity: 0, x: 6 }}
                        transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                      >
                        {member.avatar ? <img src={member.avatar} alt="" draggable="false" /> : initials(member.name || 'Listener')}
                      </motion.span>
                    ))}
                  </AnimatePresence>
                </span>
                <span className="member-strip-copy">
                  {plural(members.length, 'listener')} locked in · host <b>{hostName}</b>
                </span>
              </div>

              <div className="room-transport">
                <RoomSeek room={room} locked={locked} roomSnap={roomSnap} />
                <div className="room-controls">
                  <div className="room-controls-side">
                    <IconButton
                      label={
                        room.loopMode === 'off' || !room.loopMode
                          ? 'Loop: off'
                          : room.loopMode === 'track'
                            ? 'Loop: this track'
                            : 'Loop: queue'
                      }
                      active={Boolean(room.loopMode && room.loopMode !== 'off')}
                      disabled={locked}
                      onClick={toggleLoop}
                    >
                      {room.loopMode === 'track' ? <Repeat1 size={17} strokeWidth={1.9} /> : <Repeat size={17} strokeWidth={1.9} />}
                    </IconButton>
                    <IconButton
                      label={`Autoplay: ${room.autoplay ? 'on' : 'off'}`}
                      active={Boolean(room.autoplay)}
                      disabled={locked}
                      onClick={toggleAutoplay}
                    >
                      <Zap size={17} strokeWidth={1.9} />
                    </IconButton>
                  </div>

                  <div className="room-controls-center">
                    <IconButton
                      label="Re-sync playback"
                      id="stage-sync"
                      onClick={() => {
                        app.roomAction({ type: 'sync_request' });
                        app.toast('Re-syncing with the room');
                      }}
                    >
                      <RefreshCw size={17} strokeWidth={1.9} />
                    </IconButton>
                    <button
                      type="button"
                      className="pb-play room-play"
                      id="stage-play"
                      disabled={!track || locked}
                      aria-label={isPlaying ? 'Pause' : 'Play'}
                      title={locked ? 'Host controls playback' : isPlaying ? 'Pause' : 'Play'}
                      onClick={() => app.togglePlayback()}
                    >
                      {isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
                    </button>
                    <IconButton
                      label="Next track"
                      id="stage-next"
                      disabled={(!track && !queue.length) || locked}
                      onClick={() => app.nextTrack()}
                    >
                      <SkipForward size={18} fill="currentColor" strokeWidth={1.9} />
                    </IconButton>
                  </div>

                  <div className="room-controls-side is-right">
                    <IconButton
                      label="Open now playing"
                      disabled={!track}
                      onClick={() => app.openNowPlaying()}
                    >
                      <Maximize2 size={17} strokeWidth={1.9} />
                    </IconButton>
                    <VolumeControl />
                  </div>
                </div>
              </div>
            </div>
          </SpotlightCard>

          <div className={`room-roles-bar ${locked ? 'is-locked' : ''}`}>
            <span className="roles-icon">
              {hostMe ? <Crown size={16} /> : locked ? <Lock size={16} /> : <Shield size={16} />}
            </span>
            <div className="roles-copy">
              <b>
                {hostMe
                  ? 'You are hosting'
                  : locked
                    ? 'The host controls playback'
                    : 'Anyone can DJ'}
              </b>
              <small>
                {hostMe
                  ? room.hostOnlyControls
                    ? 'Only you can play, pause, seek, and edit the queue.'
                    : 'Everyone can play, pause, seek, and add songs. Lock it if the room gets chaotic.'
                  : locked
                    ? 'Only the host can play, pause, seek, and edit the queue right now.'
                    : 'Play, pause, seek, or add songs — everyone hears the same thing.'}
              </small>
            </div>
            {hostMe ? (
              <button
                type="button"
                className={`btn btn-sm ${room.hostOnlyControls ? 'btn-secondary' : 'btn-ghost'}`}
                id="host-lock"
                onClick={toggleHostOnly}
              >
                {room.hostOnlyControls ? <Unlock size={14} /> : <Lock size={14} />}
                {room.hostOnlyControls ? 'Let everyone DJ' : 'Lock to host'}
              </button>
            ) : null}
          </div>
        </div>

        <aside className="panel room-side">
          <div className="segmented room-tabs" role="tablist" aria-label="Room panel">
            <button
              type="button"
              role="tab"
              aria-selected={panel === 'queue'}
              className={`seg ${panel === 'queue' ? 'is-active' : ''}`}
              data-tab="queue"
              onClick={() => setPanel('queue')}
            >
              Queue
              <span className="seg-count">{queue.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={panel === 'people'}
              className={`seg ${panel === 'people' ? 'is-active' : ''}`}
              data-tab="people"
              onClick={() => setPanel('people')}
            >
              People
              <span className="seg-count">{room.members.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={panel === 'add'}
              className={`seg ${panel === 'add' ? 'is-active' : ''}`}
              data-tab="add"
              onClick={openAdd}
            >
              Add songs
            </button>
          </div>

          <div className="room-panel" id="room-panel">
            {panel === 'queue' ? (
              <QueuePanel room={room} locked={locked} onAdd={openAdd} />
            ) : panel === 'people' ? (
              <PeoplePanel room={room} selfId={selfId} onInvite={() => app.openInvite()} />
            ) : (
              <AddSongsPanel room={room} locked={locked} inputRef={addInputRef} />
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
