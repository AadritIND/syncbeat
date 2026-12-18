import { Music, Pencil, Play, Shuffle, Trash2 } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { art, plural } from '../lib/util.js';
import DropdownMenu from './DropdownMenu.jsx';
import SpotlightCard from './SpotlightCard.jsx';

export function PlaylistArt({ playlist, className = '' }) {
  const covers = (playlist.tracks || [])
    .map((track) => art(track))
    .filter(Boolean)
    .slice(0, 4);

  return (
    <div className={`playlist-art ${covers.length ? `has-covers covers-${covers.length}` : ''} ${className}`.trim()}>
      {covers.length ? (
        covers.map((source, index) => <img key={`${source}-${index}`} src={source} alt="" draggable="false" />)
      ) : (
        <>
          <span className="playlist-art-mark">
            <i />
            <i />
            <i />
          </span>
          <Music size={24} strokeWidth={1.5} />
        </>
      )}
    </div>
  );
}

export default function PlaylistCard({ playlist, className = '' }) {
  const app = useApp();
  const count = playlist.tracks?.length || 0;

  const open = () => app.navigate('playlists', { playlistId: playlist.id });

  const play = () => {
    if (!count) {
      app.toast('This playlist is empty. Add a few songs first.');
      return;
    }
    app.playTrack(playlist.tracks[0], playlist.tracks);
  };

  const shuffle = () => {
    if (!count) {
      app.toast('This playlist is empty. Add a few songs first.');
      return;
    }
    app.playShuffled(playlist.tracks);
  };

  const rename = () => app.openModal('rename-playlist', { playlistId: playlist.id });

  const remove = () => {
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
    <SpotlightCard className={`playlist-card ${className}`.trim()}>
      <div className="playlist-card-art">
        <button type="button" className="playlist-card-open" onClick={open} aria-label={`Open ${playlist.name}`}>
          <PlaylistArt playlist={playlist} />
        </button>
        {count ? (
          <button
            type="button"
            className="playlist-card-play"
            onClick={(event) => {
              event.stopPropagation();
              play();
            }}
            aria-label={`Play ${playlist.name}`}
          >
            <Play size={18} fill="currentColor" />
          </button>
        ) : null}
        <div className="playlist-card-menu">
          <DropdownMenu
            label={`Options for ${playlist.name}`}
            items={[
              { key: 'play', label: 'Play all', icon: Play, onClick: play },
              { key: 'shuffle', label: 'Shuffle', icon: Shuffle, onClick: shuffle },
              { key: 'rename', label: 'Rename', icon: Pencil, onClick: rename },
              { key: 'delete', label: 'Delete playlist', icon: Trash2, danger: true, onClick: remove },
            ]}
          />
        </div>
      </div>
      <div className="playlist-card-body">
        <button type="button" className="playlist-card-title" onClick={open} title={playlist.name}>
          {playlist.name}
        </button>
        <span className="playlist-card-meta">{plural(count, 'track')}</span>
      </div>
    </SpotlightCard>
  );
}
