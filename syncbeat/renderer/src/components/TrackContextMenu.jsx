import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Download,
  Heart,
  ListMusic,
  ListPlus,
  Maximize2,
  Pause,
  Play,
  Plus,
  UserRound,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { durationOf } from '../lib/util.js';

export default function TrackContextMenu({ track, x, y, onClose }) {
  const app = useApp();
  const menuRef = useRef(null);
  const [position, setPosition] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const node = menuRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const margin = 8;
    const left = Math.min(Math.max(margin, x), Math.max(margin, window.innerWidth - rect.width - margin));
    const top = Math.min(Math.max(margin, y), Math.max(margin, window.innerHeight - rect.height - margin));
    setPosition({ left, top });
  }, [x, y]);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) onClose?.();
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose?.();
      }
    };
    const onDismiss = () => onClose?.();
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onDismiss);
    window.addEventListener('resize', onDismiss);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onDismiss);
      window.removeEventListener('resize', onDismiss);
    };
  }, [onClose]);

  if (!track) return null;

  const room = app.room;
  const currentId = room ? room.currentTrack?.id : app.playerState.source === 'solo' ? app.playerState.track?.id : null;
  const isCurrent = Boolean(currentId && currentId === track.id);
  const isPlaying = isCurrent && (room ? room.isPlaying : app.playerState.playing);
  const favorite = app.storeData.favorites.some((item) => item.id === track.id);
  const offline = app.offlineTracks.has(track.id);
  const busy = app.offlineBusy.has(track.id);
  const downloadable = durationOf(track) > 0;
  const locked = Boolean(room && !app.canControl());

  const run = (action) => {
    onClose?.();
    action();
  };

  const items = [
    {
      key: 'play',
      label: isPlaying ? 'Pause' : 'Play now',
      icon: isPlaying ? Pause : Play,
      action: () => app.playOrToggle(track),
    },
    {
      key: 'queue',
      label: 'Add to queue',
      icon: Plus,
      disabled: locked,
      action: () => app.addToQueue(track),
    },
    {
      key: 'like',
      label: favorite ? 'Remove from liked songs' : 'Like this song',
      icon: Heart,
      action: () => app.toggleFavorite(track),
    },
    {
      key: 'playlist',
      label: 'Add to playlist',
      icon: ListPlus,
      action: () => app.openPlaylistPicker(track),
    },
    {
      key: 'download',
      label: busy
        ? 'Downloading…'
        : offline
          ? 'Remove download'
          : downloadable
            ? 'Download for offline'
            : "Live streams can't be downloaded",
      icon: offline ? CheckCircle2 : Download,
      disabled: busy || !downloadable,
      action: () => app.downloadTrack(track),
    },
  ];

  if (track.author) {
    items.push({
      key: 'artist',
      label: 'View artist',
      icon: UserRound,
      action: () => app.navigate('search', { query: track.author }),
    });
  }

  items.push({
    key: 'expand',
    label: 'Open now playing',
    icon: Maximize2,
    action: () => {
      if (!isCurrent) app.playTrack(track);
      app.openNowPlaying();
    },
  });

  return createPortal(
    <motion.div
      ref={menuRef}
      className="context-menu"
      role="menu"
      aria-label={`Actions for ${track.title || 'track'}`}
      style={{ left: position.left, top: position.top }}
      initial={{ opacity: 0, scale: 0.96, y: -4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="context-menu-head">
        <span className="context-menu-kicker">
          <ListMusic size={12} /> Track actions
        </span>
        <strong title={track.title}>{track.title || 'Unknown track'}</strong>
        <small>{track.author || 'YouTube'}</small>
      </div>
      <div className="context-menu-list">
        {items.map(({ key, label, icon: Icon, action, disabled }) => (
          <button
            key={key}
            type="button"
            role="menuitem"
            className={`context-menu-item ${key === 'like' && favorite ? 'is-active' : ''}`.trim()}
            disabled={disabled}
            onClick={() => run(action)}
          >
            <Icon size={15} strokeWidth={1.8} fill={key === 'like' && favorite ? 'currentColor' : 'none'} />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </motion.div>,
    document.body
  );
}
