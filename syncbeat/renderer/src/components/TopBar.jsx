import { Garland, WinterControls } from './WinterVillage.jsx';
import { useEffect, useState } from 'react';
import { Copy, Menu, Minus, Moon, Search, Snowflake, Square, Sun, X } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { cleanUsername } from '../lib/util.js';
import BrandMark from './BrandMark.jsx';
import { UserAvatar } from './ui.jsx';

export default function TopBar({ onMenu }) {
  const app = useApp();
  const [query, setQuery] = useState('');
  const [maximized, setMaximized] = useState(false);
  const { api, storeData, room, navigate } = app;
  const ModeIcon = storeData.darkMode ? Sun : Moon;

  useEffect(() => {
    api.window.onState(({ maximized: next }) => setMaximized(Boolean(next)));
  }, [api]);

  const displayName = String(storeData.name || '').trim() || 'Listener';
  const username = cleanUsername(storeData.username);
  const profileSub = username ? `@${username}` : room ? 'In a listening room' : 'This device';

  const submit = (event) => {
    event?.preventDefault?.();
    const clean = query.trim();
    if (clean) {
      navigate('search', { query: clean });
      setQuery('');
    } else {
      navigate('search', { focus: true });
    }
  };

  return (
    <header className="topbar" onDoubleClick={(event) => {
      if (event.target.closest('button, input, form')) return;
      api.window.maximize();
    }}>
      <button type="button" className="menu-btn" onClick={onMenu} aria-label="Open navigation">
        <Menu size={19} strokeWidth={1.9} />
      </button>

      <button type="button" className="brand" onClick={() => navigate('home')} aria-label="SyncBeat home">
        <BrandMark />
        <span className="brand-word">SyncBeat</span>
      </button>

      <form className="global-search" onSubmit={submit} role="search">
        <button type="submit" className="global-search-submit" aria-label="Search" title="Search">
          <Search size={15} strokeWidth={1.9} aria-hidden="true" />
        </button>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            } else if (event.key === 'Escape') {
              setQuery('');
              event.currentTarget.blur();
            }
          }}
          placeholder="Search songs and artists"
          aria-label="Search songs and artists"
          autoComplete="off"
          spellCheck="false"
        />
        <kbd>Ctrl K</kbd>
      </form>

      <div className="topbar-drag">{storeData.winterTheme && <Garland />}</div>
      {storeData.winterTheme && <WinterControls />}

      <button
        type="button"
        className="mode-switch"
        aria-label="Dark mode"
        aria-pressed={storeData.darkMode}
        title={storeData.darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        onClick={() => app.store.set({ darkMode: !storeData.darkMode })}
      >
        <ModeIcon size={18} strokeWidth={1.8} aria-hidden="true" />
      </button>

      <button
        type="button"
        className="winter-switch"
        aria-label="Winter theme"
        aria-pressed={storeData.winterTheme}
        title={storeData.winterTheme ? 'Switch to the classic theme' : 'Switch to the winter theme'}
        onClick={() => app.store.set({ winterTheme: !storeData.winterTheme })}
      >
        <Snowflake size={18} strokeWidth={1.75} aria-hidden="true" />
      </button>

      {room ? (
        <button type="button" className="top-live" onClick={() => navigate('room')} title={`Room ${room.code}`}>
          <span className="live-dot" />
          <span>Room {room.code}</span>
        </button>
      ) : null}

      <button
        type="button"
        className="profile-btn"
        id="profile"
        onClick={() => app.openModal('settings')}
        title="Profile and settings"
      >
        <UserAvatar name={displayName} username={username} avatar={storeData.avatar} />
        <span className="profile-copy">
          <span className="profile-name">{displayName}</span>
          <span className="profile-sub">{profileSub}</span>
        </span>
      </button>

      <div className="window-controls">
        <button
          type="button"
          className="win-btn"
          data-window="minimize"
          aria-label="Minimize"
          title="Minimize"
          onClick={() => api.window.minimize()}
        >
          <Minus size={15} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className="win-btn"
          data-window="maximize"
          id="btn-maximize"
          aria-label={maximized ? 'Restore' : 'Maximize'}
          title={maximized ? 'Restore' : 'Maximize'}
          onClick={() => api.window.maximize()}
        >
          {maximized ? <Copy size={13} strokeWidth={1.8} /> : <Square size={13} strokeWidth={1.8} />}
        </button>
        <button
          type="button"
          className="win-btn win-close"
          data-window="close"
          aria-label="Close"
          title="Close"
          onClick={() => api.window.close()}
        >
          <X size={16} strokeWidth={1.8} />
        </button>
      </div>
    </header>
  );
}
