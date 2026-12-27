import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Copy,
  Eye,
  EyeOff,
  Heart,
  Link2,
  ListMusic,
  Lock,
  Music,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  UserPlus,
  UsersRound,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { avatarFromFile, cleanAvatar, cleanCodeInput, cleanUsername, copyText, plural } from '../lib/util.js';
import Modal from './Modal.jsx';
import BrandMark from './BrandMark.jsx';
import Cover from './Cover.jsx';
import RoomCodeInput from './RoomCodeInput.jsx';
import { EmptyState, IconButton, Spinner, UserAvatar } from './ui.jsx';

/* ------------------------------------------------------------------ */
/* Create room                                                         */
/* ------------------------------------------------------------------ */

export function CreateRoomModal({ onClose }) {
  const app = useApp();
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  const [name, setName] = useState(app.storeData.name || '');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const cleanName = name.trim() || 'Listener';

  const goNext = () => {
    if (!name.trim()) {
      setError('Enter a display name.');
      return;
    }
    setError('');
    setDirection(1);
    setStep(1);
  };

  const goBack = () => {
    setError('');
    setDirection(-1);
    setStep(0);
  };

  const submit = (event) => {
    event.preventDefault();
    if (step === 0) {
      goNext();
      return;
    }
    if (!name.trim()) {
      setDirection(-1);
      setStep(0);
      setError('Enter a display name.');
      return;
    }
    app.store.set({ name: cleanName });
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
      className="room-setup-modal"
    >
      <form className="form room-setup-form" onSubmit={submit}>
        <div className="room-setup-steps" aria-label={`Step ${step + 1} of 2`}>
          <span className={`room-setup-step ${step === 0 ? 'is-active' : 'is-done'}`}>
            <i>{step > 0 ? <Check size={11} /> : '1'}</i> You
          </span>
          <span className="room-setup-line" aria-hidden="true" />
          <span className={`room-setup-step ${step === 1 ? 'is-active' : ''}`}>
            <i>2</i> Privacy
          </span>
        </div>

        <AnimatePresence mode="wait" initial={false} custom={direction}>
          <motion.div
            key={step}
            className="room-setup-step-body"
            initial={{ opacity: 0, x: direction * 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: direction * -18 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            {step === 0 ? (
              <>
                <div className="field">
                  <label htmlFor="create-name">Your name</label>
                  <input
                    className="input"
                    id="create-name"
                    maxLength={24}
                    placeholder="Your name"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      setError('');
                    }}
                    autoComplete="off"
                    autoFocus
                  />
                  <p className="field-hint">This is how listeners see you in the room.</p>
                </div>
                <div className="room-setup-preview">
                  <UserAvatar
                    className="room-setup-avatar"
                    name={cleanName}
                    username={app.storeData.username}
                    avatar={app.storeData.avatar}
                    aria-hidden="true"
                  />
                  <div>
                    <b>{cleanName}</b>
                    <small>Host · ready to start a room</small>
                  </div>
                  <span className="room-setup-preview-badge">
                    <span className="live-dot" /> Live
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="create-pin">Room PIN — optional</label>
                  <div className="pin-input-wrap">
                    <input
                      className="input"
                      id="create-pin"
                      type={showPin ? 'text' : 'password'}
                      maxLength={12}
                      placeholder="Leave empty for an open room"
                      value={pin}
                      onChange={(event) => setPin(event.target.value)}
                      autoComplete="off"
                      autoFocus
                    />
                    <button
                      type="button"
                      className="pin-toggle"
                      onClick={() => setShowPin((value) => !value)}
                      aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                      title={showPin ? 'Hide PIN' : 'Show PIN'}
                    >
                      {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <p className="field-hint">Add a PIN to keep the room private. Share it with your friends separately.</p>
                </div>
                <div className="room-setup-summary">
                  <span className={`room-setup-summary-icon ${pin.trim() ? 'is-locked' : ''}`}>
                    {pin.trim() ? <Lock size={17} /> : <ShieldCheck size={17} />}
                  </span>
                  <div>
                    <b>{pin.trim() ? 'PIN protected room' : 'Open room'}</b>
                    <small>
                      {pin.trim()
                        ? 'Listeners need the PIN to join.'
                        : 'Anyone with the code or invite link can join.'}
                    </small>
                  </div>
                </div>
                <p className="room-setup-note">
                  Anyone in the room can add songs and DJ. You can lock playback to the host once the room opens.
                </p>
              </>
            )}
          </motion.div>
        </AnimatePresence>

        {error ? <p className="form-error">{error}</p> : null}
        <div className="modal-actions">
          {step === 0 ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button className="btn btn-primary" type="button" id="create-next" onClick={goNext}>
                Continue <ArrowRight size={16} />
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-ghost" onClick={goBack}>
                <ArrowLeft size={16} /> Back
              </button>
              <button className="btn btn-primary" type="submit" id="create-form-submit">
                <Plus size={16} /> Create room
              </button>
            </>
          )}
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
  const [code, setCode] = useState(() => cleanCodeInput(prefill).slice(0, 6));
  const [error, setError] = useState('');
  const codeRef = useRef(null);

  const submit = (event) => {
    event.preventDefault();
    const cleanName = name.trim() || 'Listener';
    const parsed = cleanCodeInput(code);
    if (!parsed) {
      setError('Enter a room code or invite link.');
      codeRef.current?.focus?.();
      return;
    }
    if (parsed.length < 6) {
      setError('Room codes are 6 characters. Check the code and try again.');
      codeRef.current?.focus?.();
      return;
    }
    app.store.set({ name: cleanName });
    onClose();
    app.joinRoom(parsed);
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
      className="room-join-modal"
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
          <RoomCodeInput
            ref={codeRef}
            id="join-code"
            value={code}
            onChange={(next) => {
              setCode(next);
              setError('');
            }}
            invalid={Boolean(error)}
            autoFocus={Boolean(app.storeData.name)}
          />
          <p className="field-hint">Paste a full invite link into any box. SyncBeat extracts the code.</p>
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
/* Profile picture picker                                              */
/* ------------------------------------------------------------------ */

function ProfilePhotoPicker({ name, username, avatar, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const clean = cleanUsername(username);

  const choose = async (event) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const dataUrl = await avatarFromFile(file);
      onChange(dataUrl);
    } catch (pictureError) {
      setError(String(pictureError?.message || 'Could not use that picture.'));
    } finally {
      input.value = '';
      setBusy(false);
    }
  };

  return (
    <div className="profile-photo-row">
      <UserAvatar
        className="profile-photo-avatar"
        name={name}
        username={username}
        avatar={avatar}
        size="xl"
      />
      <div className="profile-photo-copy">
        <b>{String(name || '').trim() || 'Listener'}</b>
        <span>{clean ? `@${clean}` : 'Add a username below'}</span>
        <div className="profile-photo-actions">
          <label className={`btn btn-secondary btn-sm profile-photo-btn ${busy ? 'is-busy' : ''}`.trim()}>
            {busy ? <Spinner size={14} /> : <Camera size={14} />}
            {avatar ? 'Change picture' : 'Add picture'}
            <input
              type="file"
              accept="image/*"
              onChange={choose}
              disabled={busy}
              aria-label="Choose profile picture"
            />
          </label>
          {avatar ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                onChange('');
                setError('');
              }}
            >
              <Trash2 size={14} /> Remove
            </button>
          ) : null}
        </div>
        {error ? (
          <p className="form-error">{error}</p>
        ) : (
          <p className="field-hint">JPG, PNG, WebP or GIF. Cropped to a circle and kept on this device.</p>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Name                                                                */
/* ------------------------------------------------------------------ */

export function NameModal({ title = 'What should we call you?', onClose }) {
  const app = useApp();
  const [name, setName] = useState(app.storeData.name || '');
  const [username, setUsername] = useState(app.storeData.username || '');
  const [avatar, setAvatar] = useState(app.storeData.avatar || '');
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
    app.store.set({ name: clean, username: cleanUsername(username), avatar: cleanAvatar(avatar) });
    app.resolveName(clean);
  };

  return (
    <Modal
      title={title}
      subtitle="Your name, username and picture show in rooms."
      onClose={onClose}
      wide
    >
      <form className="form profile-form" onSubmit={submit}>
        <ProfilePhotoPicker name={name} username={username} avatar={avatar} onChange={setAvatar} />
        <div className="profile-fields">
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
          <div className="field">
            <label htmlFor="name-username">Username</label>
            <div className="input-prefix">
              <span aria-hidden="true">@</span>
              <input
                className="input"
                id="name-username"
                maxLength={24}
                placeholder="yourname"
                value={username}
                onChange={(event) => setUsername(cleanUsername(event.target.value))}
                autoComplete="off"
                spellCheck="false"
              />
            </div>
            <p className="field-hint">Letters, numbers, dots, dashes and underscores. Optional.</p>
          </div>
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

export function InviteModal({ room, onClose }) {
  const app = useApp();
  // undefined = still loading, null = not available in this build.
  const [qr, setQr] = useState(undefined);
  const server = String(app.appInfo?.defaultServer || '').replace(/\/+$/, '');
  const link = server ? `${server}/?room=${room.code}` : '';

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
    const ok = await copyText(value);
    app.toast(ok ? 'Copied to clipboard' : 'Could not copy. Select the code manually.', ok ? 'info' : 'error');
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

export function SettingsModal({ onClose }) {
  const app = useApp();
  const [lastStartupMs, setLastStartupMs] = useState(app.player.lastStartupMs);
  useEffect(() => app.player.on('startup', setLastStartupMs), [app.player]);
  const [name, setName] = useState(app.storeData.name || '');
  const [username, setUsername] = useState(app.storeData.username || '');
  const [avatar, setAvatar] = useState(app.storeData.avatar || '');
  const [checking, setChecking] = useState(false);
  const [changingPicks, setChangingPicks] = useState(false);
  const toggleDailyPicks = async () => {
    const requested = !app.storeData.dailyPicks;
    setChangingPicks(true);
    try {
      const { enabled } = await app.api.dailyPicks.enable(requested);
      app.store.set({ dailyPicks: Boolean(enabled) });
      if (requested && !enabled) app.toast('Allow notifications for syncBeat in Android settings.', 'error');
      else if (enabled) {
        const picks = [...app.storeData.history, ...app.storeData.favorites].slice(0, 15);
        await app.api.dailyPicks.update({ picks, genre: '' });
      }
    } catch { app.toast('Could not change music notifications.', 'error'); }
    finally { setChangingPicks(false); }
  };
  const version = app.appInfo?.version || '2.0.0';

  const save = (event) => {
    event.preventDefault();
    app.saveSettings({ name, username, avatar });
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
      else if (result.status === 'available') {
        app.clearUpdateDismissal?.();
        app.toast(`syncBeat ${result.version} is available`);
      }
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
    <Modal
      title="Profile & preferences"
      subtitle="Your profile and details stay on this device."
      onClose={onClose}
      wide
    >
      <form className="form profile-form" onSubmit={save}>
        <ProfilePhotoPicker name={name} username={username} avatar={avatar} onChange={setAvatar} />
        <div className="profile-fields">
          <div className="field">
            <label htmlFor="set-name">Name</label>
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
            <label htmlFor="set-username">Username</label>
            <div className="input-prefix">
              <span aria-hidden="true">@</span>
              <input
                className="input"
                id="set-username"
                maxLength={24}
                value={username}
                placeholder="yourname"
                onChange={(event) => setUsername(cleanUsername(event.target.value))}
                autoComplete="off"
                spellCheck="false"
              />
            </div>
            <p className="field-hint">Your handle in rooms. Letters, numbers, dots, dashes and underscores.</p>
          </div>
        </div>

        {app.api.dailyPicks && <div className="field">
          <label>Daily music picks</label>
          <p className="field-hint">Five playful song suggestions a day, around 9 am, noon, 3 pm, 6 pm and 8 pm. Track titles can appear in notifications.</p>
          <button type="button" className="btn btn-secondary" disabled={changingPicks}
            aria-pressed={app.storeData.dailyPicks} onClick={toggleDailyPicks}>
            {app.storeData.dailyPicks ? 'Turn off daily picks' : 'Enable five daily picks'}
          </button>
        </div>}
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

        {app.api.platform === 'android' && (
          <div className="field">
            <b>Playback startup</b>
            <p className="field-hint" aria-live="polite">
              {Number.isFinite(lastStartupMs)
                ? `Last start took ${lastStartupMs.toLocaleString()} ms from loading to audio output.`
                : 'Play a track to measure how long audio takes to start.'}
            </p>
          </div>
        )}

        <div className="about-block">
          <BrandMark className="brand-mark-md" />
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

/* ------------------------------------------------------------------ */
/* Friends: share a song                                               */
/* ------------------------------------------------------------------ */

function ShareSongRow({ track, tag, onShare, busy }) {
  return (
    <div className="share-row">
      <Cover track={track} size="sm" />
      <div className="share-row-copy">
        <b title={track.title}>{track.title || 'Untitled track'}</b>
        <small>
          {track.author || track.artist || 'YouTube'}
          {tag ? ` · ${tag}` : ''}
        </small>
      </div>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={busy}
        onClick={() => onShare(track)}
        aria-label={`Share ${track.title || 'this track'}`}
      >
        {busy ? <Spinner size={13} /> : <Plus size={14} />} Share
      </button>
    </div>
  );
}

export function ShareSongModal({ scope, targetId, label, onClose }) {
  const app = useApp();
  const friends = app.friends;
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const seqRef = useRef(0);
  const timerRef = useRef(null);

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
    timerRef.current = setTimeout(() => runSearch(value), 300);
  };

  const quick = [];
  const seen = new Set();
  const addQuick = (track, tag) => {
    if (!track?.id || seen.has(track.id)) return;
    seen.add(track.id);
    quick.push({ track, tag });
  };
  addQuick(app.player.track, 'Now playing');
  (app.soloQueue || []).slice(0, 6).forEach((track) => addQuick(track, 'In queue'));
  (app.storeData.favorites || []).slice(0, 6).forEach((track) => addQuick(track, 'Liked'));
  (app.storeData.history || []).slice(0, 6).forEach((track) => addQuick(track, 'Recent'));

  const share = async (track) => {
    if (busyId || !track?.id) return;
    setBusyId(track.id);
    const ok = await friends.shareTrack(track, { type: scope, id: targetId });
    setBusyId('');
    if (ok) {
      app.toast(`Shared with ${label || 'chat'}`);
      onClose();
    }
  };

  return (
    <Modal
      title={
        <>
          Share a <em>song</em>
        </>
      }
      subtitle={label ? `Send a track to ${label}. They can play it right from the chat.` : 'Send a track to this chat.'}
      onClose={onClose}
      wide
    >
      <div className="share-search">
        <Search size={15} strokeWidth={1.9} aria-hidden="true" />
        <input
          id="share-song-search"
          value={query}
          placeholder="Search a song or artist…"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              runSearch(query);
            }
          }}
          autoComplete="off"
          spellCheck="false"
          aria-label="Search songs to share"
          autoFocus
        />
        {loading ? <Spinner size={15} /> : null}
      </div>

      {query.trim().length >= 2 ? (
        <>
          <h4 className="share-section-title">Search results</h4>
          <div className="share-list">
            {loading ? (
              <div className="share-hint">Searching…</div>
            ) : error ? (
              <div className="share-hint is-error">{error}</div>
            ) : results ? (
              results.length ? (
                results.slice(0, 10).map((track) => (
                  <ShareSongRow
                    key={track.id}
                    track={track}
                    onShare={share}
                    busy={busyId === track.id}
                  />
                ))
              ) : (
                <div className="share-hint">No matches. Try another spelling.</div>
              )
            ) : null}
          </div>
        </>
      ) : null}

      <h4 className="share-section-title">From this device</h4>
      <div className="share-list">
        {quick.length ? (
          quick.slice(0, 12).map((item) => (
            <ShareSongRow
              key={`${item.tag}-${item.track.id}`}
              track={item.track}
              tag={item.tag}
              onShare={share}
              busy={busyId === item.track.id}
            />
          ))
        ) : (
          <div className="share-hint">Play, like or queue a song, or search above to share one.</div>
        )}
      </div>

      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Friends: create or manage a group                                   */
/* ------------------------------------------------------------------ */

export function GroupModal({ group = null, onClose }) {
  const app = useApp();
  const friends = app.friends;
  const isManage = Boolean(group);
  const [name, setName] = useState(group?.name || '');
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const existingIds = new Set((group?.members || []).map((member) => member.id));
  const candidates = isManage
    ? friends.friends.filter((friend) => !existingIds.has(friend.id))
    : friends.friends;

  const toggle = (id) => {
    setSelected((previous) =>
      previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id]
    );
    setError('');
  };

  const submit = async (event) => {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Give the group a name.');
      return;
    }
    if (!isManage && !selected.length) {
      setError('Pick at least one friend for the group.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (isManage) {
        const patch = {};
        if (cleanName !== group.name) patch.name = cleanName;
        if (selected.length) patch.addIds = selected;
        if (!Object.keys(patch).length) {
          onClose();
          return;
        }
        await friends.updateGroup(group.id, patch);
        app.toast(selected.length ? 'Friends added to group' : 'Group renamed');
      } else {
        const groupId = await friends.createGroup(cleanName, selected);
        app.toast('Group created');
        if (groupId) {
          friends.openChat('group', groupId);
          app.navigate('chat', { type: 'group', id: groupId });
        }
      }
      onClose();
    } catch (groupError) {
      setError(String(groupError?.message || 'Could not save the group.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={
        isManage ? (
          <>
            Manage <em>group</em>
          </>
        ) : (
          <>
            New <em>group</em>
          </>
        )
      }
      subtitle={
        isManage
          ? 'Rename the group or add more friends. Only the owner can change it.'
          : 'Name the group and pick friends. Everyone can talk and share songs in it.'
      }
      onClose={onClose}
      wide
    >
      <form className="form" onSubmit={submit}>
        <div className="field">
          <label htmlFor="group-name">Group name</label>
          <input
            className="input"
            id="group-name"
            maxLength={40}
            placeholder="Late night crew"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError('');
            }}
            autoComplete="off"
            autoFocus
          />
        </div>

        <div className="field">
          <label>{isManage ? 'Add friends' : 'Pick friends'}</label>
          {candidates.length ? (
            <div className="group-friend-list">
              {candidates.map((friend) => {
                const picked = selected.includes(friend.id);
                return (
                  <button
                    type="button"
                    key={friend.id}
                    className={`group-friend-row ${picked ? 'is-selected' : ''}`.trim()}
                    onClick={() => toggle(friend.id)}
                    aria-pressed={picked}
                  >
                    <UserAvatar name={friend.name} username={friend.username} avatar={friend.avatar} size="sm" />
                    <span className="friend-request-copy">
                      <b>{friend.name}</b>
                      <small>@{friend.username}</small>
                    </span>
                    <span className="group-friend-check">{picked ? <Check size={13} /> : null}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="field-hint">
              {isManage
                ? 'All your friends are already in this group.'
                : 'Add some friends first, then come back to create a group.'}
            </p>
          )}
        </div>

        {error ? <p className="form-error">{error}</p> : null}

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" type="submit" id="group-submit" disabled={busy}>
            {busy ? <Spinner size={15} /> : <UsersRound size={15} />}
            {isManage ? 'Save group' : 'Create group'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
