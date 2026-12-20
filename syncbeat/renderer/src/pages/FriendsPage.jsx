import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  Check,
  Crown,
  Headphones,
  LogOut,
  MessageCircle,
  Music,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Share2,
  Trash2,
  UserMinus,
  UserPlus,
  UsersRound,
  X,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { formatMinutes } from '../lib/listening.js';
import { avatarFromFile, cleanAvatar, cleanUsername, plural } from '../lib/util.js';
import Cover from '../components/Cover.jsx';
import { EmptyState, IconButton, Spinner, UserAvatar } from '../components/ui.jsx';

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

export function relativeTime(timestamp) {
  const value = Number(timestamp) || 0;
  if (!value) return '';
  const diff = Math.max(0, Date.now() - value);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function presenceText(person) {
  if (!person) return 'Offline';
  if (person.online) return 'Online';
  if (person.lastSeen) return `Active ${relativeTime(person.lastSeen)}`;
  return 'Offline';
}

export function nowPlayingText(person) {
  const np = person?.nowPlaying;
  if (!np?.track) return '';
  const verb = np.playing ? 'Listening to' : 'Paused on';
  return `${verb} ${np.track.title}`;
}

function chatTime(timestamp) {
  const date = new Date(Number(timestamp) || Date.now());
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function trackShape(track) {
  if (!track?.id) return null;
  return {
    id: track.id,
    title: track.title || 'Untitled track',
    author: track.author || track.artist || 'YouTube',
    thumbnail: track.thumbnail || '',
    durationSec: Number(track.durationSec) || 0,
  };
}

/* ------------------------------------------------------------------ */
/* Setup card                                                          */
/* ------------------------------------------------------------------ */

function FriendsSetup() {
  const app = useApp();
  const friends = app.friends;
  const [name, setName] = useState(app.storeData.name || '');
  const [username, setUsername] = useState(app.storeData.username || '');
  const [avatar, setAvatar] = useState(app.storeData.avatar || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);

  const choosePhoto = async (event) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    setError('');
    try {
      const dataUrl = await avatarFromFile(file);
      setAvatar(dataUrl);
    } catch (photoError) {
      setError(String(photoError?.message || 'Could not use that picture.'));
    } finally {
      input.value = '';
      setPhotoBusy(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanU = cleanUsername(username);
    if (!cleanName) {
      setError('Enter a display name.');
      return;
    }
    if (cleanU.length < 2) {
      setError('Pick a username with at least 2 letters or numbers.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await friends.register({ name: cleanName, username: cleanU, avatar: cleanAvatar(avatar) });
      app.toast('Friends account ready');
    } catch (registerError) {
      setError(String(registerError?.message || friends.error || 'Could not create your friends account.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page friends-page">
      <header className="friends-head">
        <div>
          <span className="eyebrow">
            <UsersRound size={14} /> Social
          </span>
          <h1>
            Your <em>friends</em>
          </h1>
          <p>
            Add friends by username, see who is online, what they are listening to and their listening stats. Chats
            have their own screen.
          </p>
        </div>
      </header>

      <section className="panel friends-setup">
        <div className="friends-setup-copy">
          <span className="panel-kicker">One-time setup</span>
          <h2>Create your friends profile</h2>
          <p>
            Your username is how friends find you. It is different from your display name and must be unique on the
            friends server. Your profile is saved on this device and synced to your friends.
          </p>
          <ul className="friends-setup-points">
            <li>
              <Check size={14} /> Unique @username
            </li>
            <li>
              <Check size={14} /> Same name, username and picture as your profile
            </li>
            <li>
              <Check size={14} /> You can change these later in Settings
            </li>
          </ul>
        </div>

        <form className="form friends-setup-form" onSubmit={submit}>
          <div className="friends-setup-photo">
            <UserAvatar className="profile-photo-avatar" name={name || username} username={username} avatar={avatar} size="xl" />
            <div className="friends-setup-photo-actions">
              <label className={`btn btn-secondary btn-sm ${photoBusy ? 'is-busy' : ''}`.trim()}>
                {photoBusy ? <Spinner size={14} /> : <Camera size={14} />}
                {avatar ? 'Change picture' : 'Add picture'}
                <input type="file" accept="image/*" onChange={choosePhoto} disabled={photoBusy} aria-label="Choose profile picture" />
              </label>
              {avatar ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAvatar('')}>
                  <Trash2 size={14} /> Remove
                </button>
              ) : null}
            </div>
          </div>

          <div className="field">
            <label htmlFor="friends-name">Display name</label>
            <input
              className="input"
              id="friends-name"
              maxLength={24}
              placeholder="e.g. Aarav"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError('');
              }}
              autoComplete="off"
            />
          </div>
          <div className="field">
            <label htmlFor="friends-username">Username</label>
            <div className="input-prefix">
              <span aria-hidden="true">@</span>
              <input
                className="input"
                id="friends-username"
                maxLength={24}
                placeholder="yourname"
                value={username}
                onChange={(event) => {
                  setUsername(cleanUsername(event.target.value));
                  setError('');
                }}
                autoComplete="off"
                spellCheck="false"
              />
            </div>
            <p className="field-hint">Letters, numbers, dots, dashes and underscores.</p>
          </div>
          {error ? <p className="form-error">{error}</p> : null}
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {busy ? <Spinner size={15} /> : <UserPlus size={16} />}
            {busy ? 'Creating profile…' : 'Create friends profile'}
          </button>
        </form>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Friend row + list                                                   */
/* ------------------------------------------------------------------ */

export function FriendRow({ friend, activeId, unreadCount, onOpen }) {
  const np = friend.nowPlaying?.track;
  const subtitle = np ? nowPlayingText(friend) : presenceText(friend);
  return (
    <button
      type="button"
      className={`friend-row ${activeId === friend.id ? 'is-active' : ''}`.trim()}
      data-friend-id={friend.id}
      onClick={() => onOpen(friend.id)}
    >
      <span className="friend-avatar-wrap">
        <UserAvatar name={friend.name} username={friend.username} avatar={friend.avatar} />
        <span className={`presence-dot ${friend.online ? 'is-on' : ''}`.trim()} title={presenceText(friend)} />
      </span>
      <span className="friend-row-copy">
        <span className="friend-row-top">
          <b title={friend.name}>{friend.name}</b>
          {friend.online ? <span className="friend-online-tag">online</span> : null}
        </span>
        <small>@{friend.username}</small>
        <span className={`friend-row-sub ${np ? 'is-playing' : ''}`.trim()}>
          {np ? <Headphones size={11} /> : null}
          {subtitle}
        </span>
      </span>
      {unreadCount ? <span className="friends-unread">{unreadCount > 99 ? '99+' : unreadCount}</span> : null}
    </button>
  );
}

export function GroupRow({ group, activeId, unreadCount, onOpen }) {
  const last = group.lastMessage;
  const preview = last
    ? last.kind === 'track'
      ? `Shared ${last.track?.title || 'a song'}`
      : last.text || ''
    : `${plural(group.members.length, 'member')}`;
  return (
    <button
      type="button"
      className={`friend-row group-row ${activeId === group.id ? 'is-active' : ''}`.trim()}
      data-group-id={group.id}
      onClick={() => onOpen(group.id)}
    >
      <span className="friend-avatar-wrap">
        <span className="group-avatar">
          <UsersRound size={17} />
        </span>
      </span>
      <span className="friend-row-copy">
        <span className="friend-row-top">
          <b title={group.name}>{group.name}</b>
        </span>
        <small>{plural(group.members.length, 'member')}</small>
        <span className="friend-row-sub">{preview}</span>
      </span>
      {unreadCount ? <span className="friends-unread">{unreadCount > 99 ? '99+' : unreadCount}</span> : null}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Chat thread                                                         */
/* ------------------------------------------------------------------ */

function ChatBubble({ message, mine, sender, showSender }) {
  const app = useApp();
  const system = message.kind === 'system';
  if (system) {
    return <div className="chat-system">{message.text}</div>;
  }
  const track = trackShape(message.track);
  return (
    <div className={`chat-bubble-wrap ${mine ? 'is-mine' : ''}`.trim()}>
      {!mine && showSender ? (
        <UserAvatar
          className="chat-bubble-avatar"
          name={sender?.name || 'Listener'}
          username={sender?.username}
          avatar={sender?.avatar}
          size="sm"
        />
      ) : null}
      <div className={`chat-bubble ${mine ? 'is-mine' : ''} ${track ? 'has-track' : ''}`.trim()}>
        {!mine && showSender ? <span className="chat-sender">{sender?.name || 'Listener'}</span> : null}
        {track ? (
          <div className="chat-track">
            <Cover track={track} size="sm" />
            <div className="chat-track-copy">
              <b title={track.title}>{track.title}</b>
              <small>{track.author}</small>
            </div>
            <div className="chat-track-actions">
              <IconButton
                label={`Play ${track.title}`}
                size="sm"
                onClick={() => app.playTrack(track)}
              >
                <Play size={14} fill="currentColor" />
              </IconButton>
              <IconButton
                label={`Add ${track.title} to queue`}
                size="sm"
                onClick={() => app.addToQueue(track)}
              >
                <Plus size={14} />
              </IconButton>
            </div>
          </div>
        ) : null}
        {message.text ? <p>{message.text}</p> : null}
        <span className="chat-time">{chatTime(message.createdAt)}</span>
      </div>
    </div>
  );
}

export function ChatThread({ type, targetId, targetLabel, messages, typing, showSender }) {
  const app = useApp();
  const friends = app.friends;
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef(null);
  const endRef = useRef(null);
  const typingTimerRef = useRef(null);
  const inputRef = useRef(null);
  const meId = friends.me?.id || friends.account?.userId;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, targetId, type]);

  useEffect(() => {
    setText('');
    setSending(false);
  }, [targetId, type]);

  useEffect(
    () => () => {
      clearTimeout(typingTimerRef.current);
      friends.notifyTyping(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const senderFor = (message) => {
    if (message.senderId === meId) return friends.me;
    for (const friend of friends.friends) {
      if (friend.id === message.senderId) return friend;
    }
    for (const group of friends.groups) {
      const member = group.members.find((item) => item.id === message.senderId);
      if (member) return member;
    }
    return { name: 'Listener' };
  };

  const submit = async (event) => {
    event?.preventDefault?.();
    const clean = text.trim();
    if (!clean || sending) return;
    setSending(true);
    clearTimeout(typingTimerRef.current);
    friends.notifyTyping(false);
    const ok = await friends.sendMessage({ text: clean });
    setSending(false);
    if (ok) {
      setText('');
      inputRef.current?.focus?.();
    }
  };

  const onInput = (value) => {
    setText(value);
    if (!value.trim()) {
      clearTimeout(typingTimerRef.current);
      friends.notifyTyping(false);
      return;
    }
    friends.notifyTyping(true);
    clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => friends.notifyTyping(false), 1600);
  };

  const openShare = () => {
    app.openModal('share-song', {
      scope: type,
      targetId,
      label: targetLabel,
    });
  };

  return (
    <div className="chat-thread">
      <div className="chat-scroll" ref={scrollRef} id="chat-scroll">
        {messages.length ? (
          <AnimatePresence initial={false}>
            {messages.map((message) => (
              <motion.div
                key={message.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16 }}
              >
                <ChatBubble
                  message={message}
                  mine={message.senderId === meId}
                  sender={senderFor(message)}
                  showSender={showSender}
                />
              </motion.div>
            ))}
          </AnimatePresence>
        ) : (
          <div className="chat-empty">
            <MessageCircle size={22} strokeWidth={1.6} />
            <b>No messages yet</b>
            <p>Say hi or share a song to start the conversation.</p>
          </div>
        )}
        {typing.length ? (
          <div className="chat-typing">
            <span className="typing-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {typing.slice(0, 2).join(', ')} {typing.length === 1 ? 'is' : 'are'} typing…
          </div>
        ) : null}
        <div ref={endRef} />
      </div>

      <form className="chat-composer" onSubmit={submit}>
        <IconButton label="Share a song" className="chat-share-btn" onClick={openShare}>
          <Music size={17} />
        </IconButton>
        <input
          ref={inputRef}
          className="chat-input"
          value={text}
          maxLength={2000}
          placeholder={`Message ${targetLabel || 'friend'}…`}
          onChange={(event) => onInput(event.target.value)}
          onBlur={() => {
            clearTimeout(typingTimerRef.current);
            friends.notifyTyping(false);
          }}
          aria-label="Message"
          autoComplete="off"
        />
        <button className="btn btn-primary btn-sm chat-send" type="submit" disabled={!text.trim() || sending}>
          {sending ? <Spinner size={14} /> : <Send size={15} />}
          <span>Send</span>
        </button>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Friend profile panel                                                */
/* ------------------------------------------------------------------ */

function FriendPanel({ friend }) {
  const app = useApp();
  const friends = app.friends;
  const np = friend.nowPlaying;
  const npTrack = trackShape(np?.track);
  const stats = friend.stats;

  const openMessage = () => {
    friends.openChat('dm', friend.id);
    app.navigate('chats');
  };

  const removeFriend = () => {
    app.openModal('confirm', {
      title: `Remove ${friend.name}?`,
      message: `You will stop seeing their presence and stats, and you can only message each other again after adding each other again.`,
      confirmLabel: 'Remove friend',
      danger: true,
      onConfirm: () => friends.removeFriend(friend.id),
    });
  };

  const shareSong = () => {
    app.openModal('share-song', {
      scope: 'dm',
      targetId: friend.id,
      label: friend.name,
    });
  };

  return (
    <section className="panel friend-main">
      <div className="friend-head">
        <span className="friend-avatar-wrap is-large">
          <UserAvatar
            className="friend-head-avatar"
            name={friend.name}
            username={friend.username}
            avatar={friend.avatar}
            size="lg"
          />
          <span className={`presence-dot ${friend.online ? 'is-on' : ''}`.trim()} />
        </span>
        <div className="friend-head-copy">
          <span className="panel-kicker">@{friend.username}</span>
          <h2>{friend.name}</h2>
          <span className={`friend-presence ${friend.online ? 'is-on' : ''}`.trim()}>
            {presenceText(friend)}
            {npTrack ? ` · ${nowPlayingText(friend)}` : ''}
          </span>
        </div>
        <div className="friend-head-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={openMessage} data-open-chat="dm">
            <MessageCircle size={14} /> Message
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={shareSong}>
            <Share2 size={14} /> Share song
          </button>
          <button type="button" className="btn btn-ghost btn-sm friend-remove-btn" onClick={removeFriend}>
            <UserMinus size={14} /> Remove
          </button>
        </div>
      </div>

      <div className="friend-overview">
        <div className="friend-inset friend-now">
          <span className="panel-kicker">Now playing</span>
          {npTrack ? (
            <div className="friend-now-row">
              <Cover track={npTrack} size="sm" />
              <div className="friend-now-copy">
                <b title={npTrack.title}>{npTrack.title}</b>
                <small>
                  {npTrack.author} · {np?.playing ? 'Playing' : 'Paused'}
                </small>
              </div>
              <IconButton label={`Play ${npTrack.title}`} size="sm" onClick={() => app.playTrack(npTrack)}>
                <Play size={14} fill="currentColor" />
              </IconButton>
            </div>
          ) : (
            <p className="friend-muted">Not listening to anything right now.</p>
          )}
        </div>

        <div className="friend-inset friend-stats">
          <span className="panel-kicker">Listening stats · this week</span>
          {stats && stats.totalMs ? (
            <>
              <div className="friend-stat-line">
                <b>{formatMinutes(stats.totalMs)}</b>
                <span>
                  {plural(stats.plays || 0, 'play')} · {plural(stats.uniqueArtists || 0, 'artist')}
                  {stats.streak ? ` · ${plural(stats.streak, 'day')} streak` : ''}
                </span>
              </div>
              {stats.topArtists?.length ? (
                <div className="friend-chips">
                  {stats.topArtists.slice(0, 4).map((artist) => (
                    <span className="friend-chip" key={artist.name}>
                      {artist.name}
                    </span>
                  ))}
                </div>
              ) : null}
              {stats.topSongs?.[0] ? (
                <div className="friend-top-song">
                  <Cover track={trackShape(stats.topSongs[0]) || stats.topSongs[0]} size="sm" />
                  <div className="friend-now-copy">
                    <b title={stats.topSongs[0].title}>{stats.topSongs[0].title}</b>
                    <small>{stats.topSongs[0].artist || stats.topSongs[0].author} · top track</small>
                  </div>
                  <IconButton
                    label={`Play ${stats.topSongs[0].title}`}
                    size="sm"
                    onClick={() => app.playTrack(trackShape(stats.topSongs[0]))}
                  >
                    <Play size={14} fill="currentColor" />
                  </IconButton>
                </div>
              ) : null}
            </>
          ) : (
            <p className="friend-muted">No listening stats shared yet.</p>
          )}
        </div>
      </div>

      <p className="friend-chat-note">
        <MessageCircle size={14} /> Messages and song shares open on the Chats screen.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Group panel                                                         */
/* ------------------------------------------------------------------ */

function GroupPanel({ group }) {
  const app = useApp();
  const friends = app.friends;
  const meId = friends.me?.id || friends.account?.userId;
  const isOwner = group.ownerId === meId;

  const openChat = () => {
    friends.openChat('group', group.id);
    app.navigate('chats');
  };

  const leave = () => {
    app.openModal('confirm', {
      title: `Leave ${group.name}?`,
      message: 'You will stop getting group messages and song shares from this group.',
      confirmLabel: 'Leave group',
      danger: true,
      onConfirm: () => friends.leaveGroup(group.id),
    });
  };

  const shareSong = () => {
    app.openModal('share-song', {
      scope: 'group',
      targetId: group.id,
      label: group.name,
    });
  };

  return (
    <section className="panel friend-main group-main">
      <div className="friend-head">
        <span className="group-avatar group-avatar-lg">
          <UsersRound size={22} />
        </span>
        <div className="friend-head-copy">
          <span className="panel-kicker">Group · {plural(group.members.length, 'member')}</span>
          <h2>{group.name}</h2>
          <span className="friend-presence">
            {group.members
              .slice(0, 4)
              .map((member) => member.name)
              .join(', ')}
            {group.members.length > 4 ? ` +${group.members.length - 4}` : ''}
          </span>
        </div>
        <div className="friend-head-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={openChat} data-open-chat="group">
            <MessageCircle size={14} /> Open chat
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={shareSong}>
            <Share2 size={14} /> Share song
          </button>
          {isOwner ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => app.openModal('manage-group', { group })}
            >
              <Settings size={14} /> Manage
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost btn-sm friend-remove-btn" onClick={leave}>
            <LogOut size={14} /> Leave
          </button>
        </div>
      </div>

      <div className="group-member-strip">
        {group.members.map((member) => (
          <span className="group-member-chip" key={member.id}>
            <span className="friend-avatar-wrap is-tiny">
              <UserAvatar name={member.name} username={member.username} avatar={member.avatar} size="sm" />
              <span className={`presence-dot ${member.online ? 'is-on' : ''}`.trim()} />
            </span>
            <span>{member.name}</span>
            {member.id === group.ownerId ? <Crown size={11} /> : null}
          </span>
        ))}
      </div>

      <p className="friend-chat-note">
        <MessageCircle size={14} /> Group messages and song shares open on the Chats screen.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Main page                                                           */
/* ------------------------------------------------------------------ */

export default function FriendsPage() {
  const app = useApp();
  const friends = app.friends;
  const [tab, setTab] = useState('friends');
  const [addUsername, setAddUsername] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [addMessage, setAddMessage] = useState('');
  const [addError, setAddError] = useState('');
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(() => app.viewOptions?.select || null);

  if (!friends.account || !friends.me) {
    return <FriendsSetup />;
  }

  const selectedFriend = selected?.type === 'dm' ? friends.friends.find((friend) => friend.id === selected.id) || null : null;
  const selectedGroup = selected?.type === 'group' ? friends.groups.find((group) => group.id === selected.id) || null : null;
  const query = filter.trim().toLowerCase();
  const friendsList = [...friends.friends]
    .sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return String(a.name || '').localeCompare(String(b.name || ''));
    })
    .filter(
      (friend) =>
        !query ||
        String(friend.name || '').toLowerCase().includes(query) ||
        String(friend.username || '').toLowerCase().includes(query)
    );

  const submitAdd = async (event) => {
    event?.preventDefault?.();
    const clean = cleanUsername(addUsername);
    if (!clean) {
      setAddError('Enter a username to add.');
      return;
    }
    setAddBusy(true);
    setAddError('');
    setAddMessage('');
    try {
      const status = await friends.addFriend(clean);
      setAddUsername('');
      setAddMessage(
        status === 'accepted'
          ? `You and @${clean} are now friends`
          : `Friend request sent to @${clean}`
      );
      app.toast(status === 'accepted' ? `You and @${clean} are now friends` : `Friend request sent to @${clean}`);
    } catch (error) {
      setAddError(String(error?.message || 'Could not add that friend.'));
    } finally {
      setAddBusy(false);
    }
  };

  const onlineCount = friends.friends.filter((friend) => friend.online).length;
  const statusLabel =
    friends.status === 'online'
      ? 'Connected'
      : friends.status === 'reconnecting'
        ? 'Reconnecting'
        : friends.status === 'connecting'
          ? 'Connecting'
          : 'Offline';

  return (
    <div className="page friends-page">
      <header className="friends-head">
        <div>
          <span className="eyebrow">
            <UsersRound size={14} /> Social
            <span className="friends-status-pill" data-status={friends.status}>
              <span className={`presence-dot ${friends.status === 'online' ? 'is-on' : ''}`.trim()} />
              {statusLabel}
            </span>
          </span>
          <h1>
            Friends <em>&amp; groups</em>
          </h1>
          <p>
            {friends.friends.length
              ? `${plural(friends.friends.length, 'friend')} · ${onlineCount} online · ${plural(friends.groups.length, 'group')}`
              : 'Add friends by username to see their presence, now playing and listening stats.'}
          </p>
        </div>
        <div className="friends-head-actions">
          <button type="button" className="btn btn-primary btn-sm friends-chat-link" onClick={() => app.navigate('chats')} data-nav-chats>
            <MessageCircle size={15} /> Chats
            {friends.unreadTotal > 0 ? (
              <span className="friends-chat-count">{friends.unreadTotal > 99 ? '99+' : friends.unreadTotal}</span>
            ) : null}
          </button>
          <span className="friends-me">
            <UserAvatar name={friends.me.name} username={friends.me.username} avatar={friends.me.avatar} size="sm" />
            <span>
              <b>{friends.me.name}</b>
              <small>@{friends.me.username}</small>
            </span>
          </span>
          <IconButton label="Refresh friends" onClick={() => friends.refresh()} disabled={friends.status === 'connecting'}>
            <RefreshCw size={16} className={friends.status === 'connecting' ? 'spin' : ''} />
          </IconButton>
        </div>
      </header>

      {friends.error ? (
        <div className="friends-banner is-error">
          <span>{friends.error}</span>
          <button type="button" className="link-btn" onClick={() => friends.setActionError('')}>
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="friends-layout">
        <aside className="panel friends-side">
          <div className="segmented friends-tabs" role="tablist" aria-label="Friends sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'friends'}
              className={`seg ${tab === 'friends' ? 'is-active' : ''}`}
              data-friends-tab="friends"
              onClick={() => setTab('friends')}
            >
              Friends
              <span className="seg-count">{friends.friends.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'groups'}
              className={`seg ${tab === 'groups' ? 'is-active' : ''}`}
              data-friends-tab="groups"
              onClick={() => setTab('groups')}
            >
              Groups
              <span className="seg-count">{friends.groups.length}</span>
            </button>
          </div>

          {tab === 'friends' ? (
            <>
              <form className="friends-add" onSubmit={submitAdd}>
                <div className="input-prefix friends-add-input">
                  <span aria-hidden="true">@</span>
                  <input
                    className="input"
                    id="friends-add-username"
                    maxLength={24}
                    placeholder="Add by username"
                    value={addUsername}
                    onChange={(event) => {
                      setAddUsername(cleanUsername(event.target.value));
                      setAddError('');
                      setAddMessage('');
                    }}
                    autoComplete="off"
                    spellCheck="false"
                    aria-label="Friend username"
                  />
                </div>
                <button className="btn btn-primary btn-sm" type="submit" id="friends-add-submit" disabled={addBusy || !addUsername.trim()}>
                  {addBusy ? <Spinner size={14} /> : <UserPlus size={15} />}
                  Add
                </button>
              </form>
              {addError ? <p className="form-error friends-add-note">{addError}</p> : null}
              {addMessage ? <p className="friends-add-ok friends-add-note">{addMessage}</p> : null}

              {friends.incoming.length ? (
                <section className="friends-requests">
                  <h3>
                    Requests <span>{friends.incoming.length}</span>
                  </h3>
                  {friends.incoming.map((request) => (
                    <div className="friend-request-row" key={request.requestId}>
                      <UserAvatar name={request.name} username={request.username} avatar={request.avatar} size="sm" />
                      <div className="friend-request-copy">
                        <b>{request.name}</b>
                        <small>@{request.username}</small>
                      </div>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm friend-request-accept"
                        title="Accept"
                        aria-label={`Accept ${request.name}`}
                        onClick={() => friends.respondRequest(request.requestId, true)}
                      >
                        <Check size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm"
                        title="Decline"
                        aria-label={`Decline ${request.name}`}
                        onClick={() => friends.respondRequest(request.requestId, false)}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  ))}
                </section>
              ) : null}

              {friends.outgoing.length ? (
                <section className="friends-requests friends-outgoing">
                  <h3>Pending</h3>
                  {friends.outgoing.map((request) => (
                    <div className="friend-request-row is-pending" key={request.requestId}>
                      <UserAvatar name={request.name} username={request.username} avatar={request.avatar} size="sm" />
                      <div className="friend-request-copy">
                        <b>{request.name}</b>
                        <small>@{request.username} · waiting</small>
                      </div>
                    </div>
                  ))}
                </section>
              ) : null}

              <div className="friends-filter">
                <Search size={14} strokeWidth={1.9} aria-hidden="true" />
                <input
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder="Filter friends"
                  aria-label="Filter friends"
                  autoComplete="off"
                />
              </div>

              <div className="friends-list" id="friends-list">
                {friendsList.length ? (
                  friendsList.map((friend) => (
                    <FriendRow
                      key={friend.id}
                      friend={friend}
                      activeId={selected?.type === 'dm' ? selected.id : null}
                      unreadCount={friends.unread[`dm:${friend.id}`] || 0}
                      onOpen={(id) => setSelected({ type: 'dm', id })}
                    />
                  ))
                ) : (
                  <EmptyState
                    icon={UserPlus}
                    title={friends.friends.length ? 'No friends match that filter' : 'No friends yet'}
                    text={
                      friends.friends.length
                        ? 'Try a different name or username.'
                        : 'Ask a friend for their username and add them above.'
                    }
                  />
                )}
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-secondary friends-new-group"
                id="friends-new-group"
                onClick={() => app.openModal('create-group')}
              >
                <UsersRound size={15} /> New group
              </button>
              <div className="friends-list">
                {friends.groups.length ? (
                  friends.groups.map((group) => (
                    <GroupRow
                      key={group.id}
                      group={group}
                      activeId={selected?.type === 'group' ? selected.id : null}
                      unreadCount={friends.unread[`group:${group.id}`] || 0}
                      onOpen={(id) => setSelected({ type: 'group', id })}
                    />
                  ))
                ) : (
                  <EmptyState
                    icon={UsersRound}
                    title="No groups yet"
                    text="Create a group with a few friends to talk and share songs together."
                  >
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => app.openModal('create-group')}>
                      <Plus size={15} /> Create group
                    </button>
                  </EmptyState>
                )}
              </div>
            </>
          )}
        </aside>

        {selectedFriend ? (
          <FriendPanel friend={selectedFriend} />
        ) : selectedGroup ? (
          <GroupPanel group={selectedGroup} />
        ) : (
          <section className="panel friends-empty">
            <EmptyState
              icon={UsersRound}
              title={friends.friends.length ? 'Pick a friend to view their profile' : 'Your social space is ready'}
              text={
                friends.friends.length
                  ? 'Select a friend to see their profile, now playing and listening stats. Open the Chats screen to send a message or share a song.'
                  : 'Add a friend by username. Once they accept, you can see when they are online, what they are listening to and their stats. Open Chats to message or share songs.'
              }
            />
          </section>
        )}
      </div>
    </div>
  );
}
