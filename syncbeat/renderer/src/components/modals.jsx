import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Heart,
  Link2,
  ListMusic,
  Lock,
  Monitor,
  Moon,
  Music,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
  Unlock,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { cleanCodeInput, plural } from '../lib/util.js';
import Modal from './Modal.jsx';
import Cover from './Cover.jsx';
import { EmptyState, IconButton, Spinner } from './ui.jsx';

/* ------------------------------------------------------------------ */
/* Create room                                                         */
/* ------------------------------------------------------------------ */

export function CreateRoomModal({ onClose }) {
  const app = useApp();
  const [name, setName] = useState(app.storeData.name || '');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  const submit = (event) => {
    event.preventDefault();
    const clean = name.trim() || 'Listener';
    if (!clean) {
      setError('Enter a display name.');
      return;
    }
    app.store.set({ name: clean });
    onClose();
    app.startRoom(pin.trim());
  };

  return (
    <Modal
      title={
        <>
          Start a <em>room</em>
        </>
      }
      subtitle="Everyone who joins hears the exact same second."
      onClose={onClose}
    >
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="create-name">Your name</label>
          <input
            className="input"
            id="create-name"
            maxLength={24}
            placeholder="Your name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            autoFocus
          />
        </div>
        <div className="field">
          <label htmlFor="create-pin">Room PIN — optional</label>
          <input
            className="input"
            id="create-pin"
            maxLength={12}
            placeholder="Leave empty for an open room"
            value={pin}
            onChange={(event) => setPin(event.target.value)}
            autoComplete="off"
          />
          <p className="field-hint">Add a PIN to keep the room private. Share it with your friends.</p>
        </div>
        {error ? <p className="form-error">{error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" type="submit" id="create-form-submit">
            <Plus size={16} /> Create room
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Join room                                                           */
/* ------------------------------------------------------------------ */

export function JoinRoomModal({ onClose, prefill = '' }) {
  const app = useApp();
  const [name, setName] = useState(app.storeData.name || '');
  const [code, setCode] = useState(prefill);
  const [error, setError] = useState('');

  const submit = (event) => {
    event.preventDefault();
    const cleanName = name.trim() || 'Listener';
    const cleanCode = code.trim();
    if (!cleanCode) {
      setError('Enter a room code or invite link.');
      return;
    }
    const parsed = cleanCodeInput(cleanCode);
    if (!parsed || parsed.length < 4) {
      setError('That code looks too short. Room codes are 6 characters.');
      return;
    }
    app.store.set({ name: cleanName });
    onClose();
    app.joinRoom(cleanCode);
  };

  return (
    <Modal
      title={
        <>
          Join a <em>room</em>
        </>
      }
      subtitle="Paste an invite link or type the 6-character code."
      onClose={onClose}
    >
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="join-name">Your name</label>
          <input
            className="input"
            id="join-name"
            maxLength={24}
            placeholder="Your name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            autoFocus={!app.storeData.name}
          />
        </div>
        <div className="field">
          <label htmlFor="join-code">Room code</label>
          <input
            className="input input-code"
            id="join-code"
            maxLength={80}
            placeholder="ABC123"
            value={code}
            onChange={(event) => {
              setCode(event.target.value);
              setError('');
            }}
            autoComplete="off"
            spellCheck="false"
            autoFocus={Boolean(app.storeData.name)}
          />
          {error ? <p className="form-error">{error}</p> : null}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" type="submit">
            <ArrowRight size={16} /> Join room
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Name                                                                */
/* ------------------------------------------------------------------ */

export function NameModal({ title = 'What should we call you?', onClose }) {
  const app = useApp();
  const [name, setName] = useState(app.storeData.name || '');
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 60);
    return () => clearTimeout(timer);
  }, []);

  const submit = (event) => {
    event.preventDefault();
    const clean = name.trim();
    if (!clean) {
      setError('Enter a name so friends know who joined.');
      inputRef.current?.focus();
      return;
    }
    app.store.set({ name: clean });
    app.resolveName(clean);
  };

  return (
    <Modal title={title} subtitle="This is the name everyone sees when you join a room." onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="name-input">Display name</label>
          <input
            className="input"
            id="name-input"
            ref={inputRef}
            maxLength={24}
            placeholder="e.g. Aarav"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError('');
            }}
            autoComplete="off"
          />
          {error ? <p className="form-error">{error}</p> : null}
        </div>
        <div className="modal-actions">
          <button className="btn btn-primary" type="submit">
            <ArrowRight size={16} /> Continue
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* PIN                                                                 */
/* ------------------------------------------------------------------ */

export function PinModal({ payload = {}, onClose }) {
  const app = useApp();
  const [pin, setPin] = useState('');
  const [localError, setLocalError] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const message = payload.message || '';
  const code = payload.code || app.pendingJoin?.code || app.room?.code || '';

  useEffect(() => {
    if (!message) return;
    setPin('');
    setLocalError(message);
    setBusy(false);
    inputRef.current?.focus();
  }, [message]);

  const submit = (event) => {
    event.preventDefault();
    const clean = pin.trim();
    if (!clean) {
      setLocalError('Enter the room PIN.');
      inputRef.current?.focus();
      return;
    }
    setLocalError('');
    setBusy(true);
    app.submitPin(clean);
  };

  return (
    <Modal
      title="This room is PIN-locked"
      subtitle={`Enter the PIN to join room ${code}.`}
      onClose={onClose}
    >
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="pin-input">Room PIN</label>
          <input
            className="input input-code"
            id="pin-input"
            ref={inputRef}
            maxLength={12}
            placeholder="••••"
            inputMode="numeric"
            value={pin}
            onChange={(event) => {
              setPin(event.target.value);
              setLocalError('');
            }}
            autoComplete="off"
            autoFocus
          />
          {localError ? (
            <p className="form-error" id="pin-error">
              {localError}
            </p>
          ) : null}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" id="pin-cancel" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? <Spinner size={15} /> : <Unlock size={16} />} Unlock
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Invite                                                              */
/* ------------------------------------------------------------------ */

export function InviteModal({ room, server = '', onClose }) {
  const app = useApp();
  // undefined = still loading, null = not available in this build.
  const [qr, setQr] = useState(undefined);
  const link = server ? `${String(server).replace(/\/+$/, '')}/?room=${room.code}` : '';

  useEffect(() => {
    let active = true;
    if (!link) {
      setQr(null);
      return undefined;
    }
    setQr(undefined);
    app.api
      .qr(link)
      .then((value) => active && setQr(value || null))
      .catch(() => active && setQr(null));
    return () => {
      active = false;
    };
  }, [app.api, link]);

  const copy = async (value) => {
    try {
      await navigator.clipboard.writeText(value);
      app.toast('Copied to clipboard');
    } catch {
      app.toast('Could not copy. Select the code manually.', 'error');
    }
  };

  return (
    <Modal
      title={
        <>
          Invite your <em>people</em>
        </>
      }
      subtitle="Share the link or code. They can join from anywhere in the world, in seconds."
      onClose={onClose}
      wide
    >
      <div className="invite-card">
        <div className="qr-box" id="invite-qr">
          {link && qr === undefined ? (
            <Spinner size={22} />
          ) : link && qr ? (
            <img src={qr} alt={`QR code to join room ${room.code}`} />
          ) : (
            <span className="qr-empty">QR unavailable</span>
          )}
        </div>
        <div className="invite-copy">
          <div className="invite-code">{room.code}</div>
          <p className="invite-sub">
            {room.hasPin ? 'PIN protected · share the PIN separately.' : 'Open room · no PIN required.'}
            <br />
            Everyone hears the same beat.
          </p>
          <div className="invite-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => copy(room.code)}>
              <Copy size={15} /> Copy code
            </button>
            {link ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => copy(link)}>
                <Link2 size={15} /> Copy link
              </button>
            ) : null}
          </div>
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

const THEME_OPTIONS = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
];

export function SettingsModal({ onClose }) {
  const app = useApp();
  const [name, setName] = useState(app.storeData.name || '');
  const [serverUrl, setServerUrl] = useState(app.storeData.serverUrl || '');
  const [checking, setChecking] = useState(false);
  const version = app.appInfo?.version || '2.0.0';
  const defaultServer = String(app.appInfo?.defaultServer || '').trim();

  const save = (event) => {
    event.preventDefault();
    app.saveSettings({ name, serverUrl });
  };

  const checkUpdates = async () => {
    if (!app.api.updates) {
      app.toast('Updates are not available in this build.');
      return;
    }
    setChecking(true);
    try {
      const result = await app.api.updates.check();
      if (result?.status === 'unsupported') app.toast('Mac builds install from a fresh download.');
      else if (!result?.enabled) app.toast('Update checks run in the installed build.');
      else if (result.status === 'available') app.toast(`syncBeat ${result.version} is available`);
      else if (result.status === 'current') app.toast("You're on the latest version");
      else if (result.status === 'error') app.toast(result.error || 'Could not check for updates', 'error');
      else app.toast('Checking for updates…');
    } catch {
      app.toast('Could not check for updates', 'error');
    } finally {
      setChecking(false);
    }
  };

  return (
    <Modal title="Preferences" subtitle="The details, kept on this device." onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="field">
          <label htmlFor="set-name">Display name</label>
          <input
            className="input"
            id="set-name"
            maxLength={24}
            value={name}
            placeholder="Listener"
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
          />
          <p className="field-hint">This is what friends see when you join a room.</p>
        </div>

        <div className="field">
          <label>Appearance</label>
          <div className="theme-options" role="radiogroup" aria-label="Appearance">
            {THEME_OPTIONS.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={app.themePref === value}
                className={`theme-option ${app.themePref === value ? 'is-active' : ''}`}
                onClick={() => app.setThemePreference(value)}
              >
                <Icon size={16} strokeWidth={1.8} />
                {label}
              </button>
            ))}
          </div>
          <p className="field-hint">Dark, light, or follow your device theme.</p>
        </div>

        <div className="field">
          <label htmlFor="set-server">
            Room server <span className="label-muted">· advanced</span>
          </label>
          <input
            className="input"
            id="set-server"
            value={serverUrl}
            placeholder={defaultServer || 'https://syncbeat-rooms.aadritchandravanci23.workers.dev'}
            onChange={(event) => setServerUrl(event.target.value)}
            spellCheck="false"
            autoComplete="off"
          />
          <p className="field-hint">
            Leave empty to use syncBeat Cloud. A room code then works on any Wi-Fi, anywhere in the world. Only set
            this if you run your own syncBeat room relay.
          </p>
        </div>

        <div className="field">
          <label>Shortcuts</label>
          <div className="kbd-list">
            <div className="kbd-row">
              <span>Play / pause</span>
              <kbd>Space</kbd>
            </div>
            <div className="kbd-row">
              <span>Jump to search</span>
              <kbd>Ctrl K</kbd>
            </div>
            <div className="kbd-row">
              <span>Next / previous track</span>
              <kbd>Ctrl ← →</kbd>
            </div>
            <div className="kbd-row">
              <span>Close a dialog</span>
              <kbd>Esc</kbd>
            </div>
            <div className="kbd-row">
              <span>Media keys</span>
              <kbd>Play · Next · Prev</kbd>
            </div>
          </div>
        </div>

        <div className="about-block">
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <div className="about-copy">
            <b>SyncBeat</b>
            <span>v{version} · Listen together, perfectly in sync.</span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" id="check-updates" disabled={checking} onClick={checkUpdates}>
            {checking ? <Spinner size={14} /> : <RefreshCw size={14} />}
            {checking ? 'Checking…' : 'Check for updates'}
          </button>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
          <button className="btn btn-primary" type="submit" id="save-settings">
            Save changes
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Playlist picker + new playlist                                      */
/* ------------------------------------------------------------------ */

export function PlaylistPickerModal({ track, onClose }) {
  const app = useApp();
  const playlists = app.storeData.playlists;
  const [name, setName] = useState('');

  const pick = (playlist) => {
    const added = app.store.addToPlaylist(playlist.id, track);
    app.toast(added ? `Added to “${playlist.name}”` : 'Already in that playlist');
    onClose();
  };

  const create = (event) => {
    event.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    const playlist = app.store.createPlaylist(clean);
    app.store.addToPlaylist(playlist.id, track);
    app.toast(`Added to “${playlist.name}”`);
    onClose();
  };

  return (
    <Modal title="Add to playlist" subtitle={track?.title} onClose={onClose}>
      <div className="picker-list">
        {playlists.length ? (
          playlists.map((playlist) => (
            <button key={playlist.id} type="button" className="picker-row" onClick={() => pick(playlist)}>
              <span className="picker-icon">
                <ListMusic size={16} />
              </span>
              <span className="picker-copy">
                <b>{playlist.name}</b>
                <small>{plural(playlist.tracks.length, 'track')}</small>
              </span>
              <Plus size={17} />
            </button>
          ))
        ) : (
          <EmptyState
            icon={ListMusic}
            title="No playlists yet"
            text="Create one below and it stays on this device."
          />
        )}
      </div>
      <form className="picker-form" onSubmit={create}>
        <input
          className="input"
          id="new-playlist-name"
          maxLength={40}
          placeholder="New playlist name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="off"
        />
        <button className="btn btn-secondary" type="submit" aria-label="Create playlist and add track" disabled={!name.trim()}>
          <Plus size={17} />
        </button>
      </form>
    </Modal>
  );
}

export function NewPlaylistModal({ onClose }) {
  const app = useApp();
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const submit = (event) => {
    event.preventDefault();
    const clean = name.trim();
    if (!clean) {
      setError('Give your playlist a name.');
      return;
    }
    app.store.createPlaylist(clean);
    app.toast(`Playlist “${clean}” created`);
    onClose();
  };

  return (
    <Modal title="New playlist" subtitle="Give it a name. You can add tracks right after." onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="playlist-name">Playlist name</label>
          <input
            className="input"
            id="playlist-name"
            maxLength={40}
            placeholder="Late night drive"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError('');
            }}
            autoComplete="off"
            autoFocus
          />
          {error ? <p className="form-error">{error}</p> : null}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" type="submit">
            <Plus size={16} /> Create
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function RenamePlaylistModal({ playlistId, onClose }) {
  const app = useApp();
  const playlist = app.store.playlist(playlistId);
  const [name, setName] = useState(playlist?.name || '');
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 60);
    return () => clearTimeout(timer);
  }, []);

  const submit = (event) => {
    event.preventDefault();
    if (!playlist) {
      onClose();
      return;
    }
    const clean = name.trim();
    if (!clean) {
      setError('Give your playlist a name.');
      inputRef.current?.focus();
      return;
    }
    if (clean !== playlist.name) {
      app.store.renamePlaylist(playlist.id, clean);
      app.toast('Playlist renamed');
    }
    onClose();
  };

  return (
    <Modal title="Rename playlist" subtitle="Pick a new name. Your tracks stay right where they are." onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="rename-playlist-name">Playlist name</label>
          <input
            className="input"
            id="rename-playlist-name"
            ref={inputRef}
            maxLength={40}
            placeholder="Late night drive"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError('');
            }}
            autoComplete="off"
          />
          {error ? <p className="form-error">{error}</p> : null}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" type="submit" id="rename-playlist-submit">
            <Check size={16} /> Rename
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Confirm                                                             */
/* ------------------------------------------------------------------ */

export function ConfirmModal({ title, message, confirmLabel = 'Confirm', danger = true, onConfirm, onClose }) {
  return (
    <Modal title={title} onClose={onClose}>
      {message ? <p className="confirm-copy">{message}</p> : null}
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
          onClick={() => {
            onConfirm?.();
            onClose();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
