import { useState } from 'react';
import {
  ArrowLeft,
  LogOut,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Share2,
  UsersRound,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { plural } from '../lib/util.js';
import { EmptyState, IconButton, Spinner, UserAvatar } from '../components/ui.jsx';
import { ChatThread, FriendRow, GroupRow, nowPlayingText, presenceText } from './FriendsPage.jsx';

function ChatHeader({ type, friend, group, onBack }) {
  const app = useApp();
  const friends = app.friends;
  const meId = friends.me?.id || friends.account?.userId;

  if (type === 'group' && group) {
    const isOwner = group.ownerId === meId;
    const shareSong = () => {
      app.openModal('share-song', { scope: 'group', targetId: group.id, label: group.name });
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
    return (
      <div className="friend-head chat-head">
        <button type="button" className="btn btn-ghost btn-sm chats-back-btn" onClick={onBack} aria-label="Back to conversations">
          <ArrowLeft size={16} />
        </button>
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
          <button type="button" className="btn btn-secondary btn-sm" onClick={shareSong}>
            <Share2 size={14} /> Share song
          </button>
          {isOwner ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => app.openModal('manage-group', { group })}>
              <Settings size={14} /> Manage
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost btn-sm friend-remove-btn" onClick={leave}>
            <LogOut size={14} /> Leave
          </button>
        </div>
      </div>
    );
  }

  if (type === 'dm' && friend) {
    const track = friend.nowPlaying?.track;
    const shareSong = () => {
      app.openModal('share-song', { scope: 'dm', targetId: friend.id, label: friend.name });
    };
    return (
      <div className="friend-head chat-head">
        <button type="button" className="btn btn-ghost btn-sm chats-back-btn" onClick={onBack} aria-label="Back to conversations">
          <ArrowLeft size={16} />
        </button>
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
            {track ? ` · ${nowPlayingText(friend)}` : ''}
          </span>
        </div>
        <div className="friend-head-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={shareSong}>
            <Share2 size={14} /> Share song
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => app.navigate('friends', { select: { type: 'dm', id: friend.id } })}
          >
            View profile
          </button>
        </div>
      </div>
    );
  }

  return null;
}

export default function ChatsPage() {
  const app = useApp();
  const friends = app.friends;
  const [tab, setTab] = useState('dm');
  const [filter, setFilter] = useState('');

  if (!friends.account) {
    return (
      <div className="page friends-page chats-page">
        <header className="friends-head">
          <div>
            <span className="eyebrow">
              <MessageCircle size={14} /> Social
            </span>
            <h1>
              Your <em>chats</em>
            </h1>
            <p>Create your friends profile first. Then you can message friends, share songs and talk in groups here.</p>
          </div>
        </header>
        <section className="panel friends-empty">
          <EmptyState
            icon={MessageCircle}
            title="Set up Friends first"
            text="Chats use your Friends profile and username. It takes one step and works on every device."
          >
            <button type="button" className="btn btn-primary btn-sm" onClick={() => app.navigate('friends')}>
              <UsersRound size={15} /> Open Friends
            </button>
          </EmptyState>
        </section>
      </div>
    );
  }

  if (!friends.me) {
    return (
      <div className="page friends-page chats-page">
        <section className="panel friends-empty">
          <div className="chats-connecting">
            <Spinner size={18} />
            <span>Connecting to your chats…</span>
          </div>
        </section>
      </div>
    );
  }

  const active = friends.active;
  const activeFriend = friends.activeFriend;
  const activeGroup = friends.activeGroup;
  const hasChat = Boolean(active && (activeFriend || activeGroup));
  const query = filter.trim().toLowerCase();
  const people = [...friends.friends]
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
  const onlineCount = friends.friends.filter((friend) => friend.online).length;
  const statusLabel =
    friends.status === 'online'
      ? 'Connected'
      : friends.status === 'reconnecting'
        ? 'Reconnecting'
        : friends.status === 'connecting'
          ? 'Connecting'
          : 'Offline';
  const targetLabel = active?.type === 'group' ? activeGroup?.name : activeFriend?.name;
  const openChat = (type, id) => {
    friends.openChat(type, id);
  };

  return (
    <div className="page friends-page chats-page">
      <header className="friends-head">
        <div>
          <span className="eyebrow">
            <MessageCircle size={14} /> Social
            <span className="friends-status-pill" data-status={friends.status}>
              <span className={`presence-dot ${friends.status === 'online' ? 'is-on' : ''}`.trim()} />
              {statusLabel}
            </span>
          </span>
          <h1>
            Chats <em>and groups</em>
          </h1>
          <p>
            {friends.friends.length || friends.groups.length
              ? `Message a friend or group, share a song, and pick up where you left off. ${onlineCount} friend${onlineCount === 1 ? '' : 's'} online now.`
              : 'Add friends from the Friends screen to start a direct message or group chat.'}
          </p>
        </div>
        <div className="friends-head-actions">
          <span className="friends-me">
            <UserAvatar name={friends.me.name} username={friends.me.username} avatar={friends.me.avatar} size="sm" />
            <span>
              <b>{friends.me.name}</b>
              <small>@{friends.me.username}</small>
            </span>
          </span>
          <IconButton label="Refresh chats" onClick={() => friends.refresh()} disabled={friends.status === 'connecting'}>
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

      <div className={`chats-layout ${hasChat ? 'has-chat' : ''}`.trim()}>
        <aside className="panel friends-side chats-side">
          <div className="segmented friends-tabs" role="tablist" aria-label="Chat sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'dm'}
              className={`seg ${tab === 'dm' ? 'is-active' : ''}`.trim()}
              data-chats-tab="dm"
              onClick={() => setTab('dm')}
            >
              People
              <span className="seg-count">{friends.friends.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'group'}
              className={`seg ${tab === 'group' ? 'is-active' : ''}`.trim()}
              data-chats-tab="group"
              onClick={() => setTab('group')}
            >
              Groups
              <span className="seg-count">{friends.groups.length}</span>
            </button>
          </div>

          {tab === 'dm' ? (
            <>
              <div className="friends-filter">
                <Search size={14} strokeWidth={1.9} aria-hidden="true" />
                <input
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder="Find a friend"
                  aria-label="Find a friend to message"
                  autoComplete="off"
                />
              </div>
              <div className="friends-list" id="chats-people-list">
                {people.length ? (
                  people.map((friend) => (
                    <FriendRow
                      key={friend.id}
                      friend={friend}
                      activeId={active?.type === 'dm' ? active.id : null}
                      unreadCount={friends.unread[`dm:${friend.id}`] || 0}
                      onOpen={(id) => openChat('dm', id)}
                    />
                  ))
                ) : (
                  <EmptyState
                    icon={MessageCircle}
                    title={friends.friends.length ? 'No friends match that filter' : 'No friends yet'}
                    text={
                      friends.friends.length
                        ? 'Try a different name or username.'
                        : 'Add a friend by username on the Friends screen.'
                    }
                  >
                    {!friends.friends.length ? (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => app.navigate('friends')}>
                        Open Friends
                      </button>
                    ) : null}
                  </EmptyState>
                )}
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-secondary friends-new-group"
                id="chats-new-group"
                onClick={() => app.openModal('create-group')}
              >
                <UsersRound size={15} /> New group
              </button>
              <div className="friends-list" id="chats-groups-list">
                {friends.groups.length ? (
                  friends.groups.map((group) => (
                    <GroupRow
                      key={group.id}
                      group={group}
                      activeId={active?.type === 'group' ? active.id : null}
                      unreadCount={friends.unread[`group:${group.id}`] || 0}
                      onOpen={(id) => openChat('group', id)}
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

        {hasChat ? (
          <section className="panel chats-main">
            <ChatHeader
              type={active.type}
              friend={activeFriend}
              group={activeGroup}
              onBack={() => friends.clearActive()}
            />
            <ChatThread
              type={active.type}
              targetId={active.id}
              targetLabel={targetLabel}
              messages={friends.activeMessages}
              typing={friends.activeTyping}
              showSender={active.type === 'group'}
            />
          </section>
        ) : (
          <section className="panel chats-empty">
            <EmptyState
              icon={MessageCircle}
              title={friends.friends.length || friends.groups.length ? 'Pick a conversation' : 'No chats yet'}
              text={
                friends.friends.length || friends.groups.length
                  ? 'Choose a friend or group on the left to open the chat. You can send a message or share a song here.'
                  : 'Add a friend by username on the Friends screen. Once they accept, your chat opens here.'
              }
            >
              {!friends.friends.length && !friends.groups.length ? (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => app.navigate('friends')}>
                  <UsersRound size={15} /> Open Friends
                </button>
              ) : null}
            </EmptyState>
          </section>
        )}
      </div>
    </div>
  );
}
