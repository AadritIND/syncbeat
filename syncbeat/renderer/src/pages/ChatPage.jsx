import { useEffect } from 'react';
import { ArrowLeft, LogOut, MessageCircle, Settings, Share2, UsersRound } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { plural } from '../lib/util.js';
import { EmptyState, Spinner, UserAvatar } from '../components/ui.jsx';
import { ChatThread, nowPlayingText, presenceText } from './FriendsPage.jsx';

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
        onConfirm: () => {
          friends.leaveGroup(group.id);
          app.navigate('friends');
        },
      });
    };
    return (
      <div className="friend-head chat-head">
        <button
          type="button"
          className="btn btn-ghost btn-sm chats-back-btn"
          onClick={onBack}
          aria-label="Back to friends"
          data-back-to-friends
        >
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
    const openProfile = () => app.navigate('friend', { id: friend.id });
    return (
      <div className="friend-head chat-head">
        <button
          type="button"
          className="btn btn-ghost btn-sm chats-back-btn"
          onClick={onBack}
          aria-label="Back to friends"
          data-back-to-friends
        >
          <ArrowLeft size={16} />
        </button>
        <button
          type="button"
          className="chat-profile-link"
          onClick={openProfile}
          aria-label={`Open ${friend.name}'s profile`}
          title="Open profile and stats"
          data-open-profile-link
        >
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
          <span className="friend-head-copy">
            <span className="panel-kicker">@{friend.username}</span>
            <span className="chat-profile-name">{friend.name}</span>
            <span className={`friend-presence ${friend.online ? 'is-on' : ''}`.trim()}>
              {presenceText(friend)}
              {track ? ` · ${nowPlayingText(friend)}` : ''}
            </span>
          </span>
        </button>
        <div className="friend-head-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={openProfile} data-open-profile>
            View profile
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={shareSong}>
            <Share2 size={14} /> Share song
          </button>
        </div>
      </div>
    );
  }

  return null;
}

export default function ChatPage() {
  const app = useApp();
  const friends = app.friends;
  const options = app.viewOptions || {};
  const targetType = options.type === 'group' || options.type === 'dm' ? options.type : '';
  const targetId = options.id || '';
  const active = friends.active;

  useEffect(() => {
    if (!friends.account || !friends.me || !targetType || !targetId) return;
    if (active?.type !== targetType || active?.id !== targetId) {
      friends.openChat(targetType, targetId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetType, targetId, active?.type, active?.id, friends.account?.token, friends.me?.id]);

  const backToFriends = () => {
    friends.clearActive?.();
    app.navigate('friends');
  };

  if (!friends.account) {
    return (
      <div className="page friends-page chat-page">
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
      <div className="page friends-page chat-page">
        <section className="panel friends-empty">
          <div className="chats-connecting">
            <Spinner size={18} />
            <span>Connecting to your chats…</span>
          </div>
        </section>
      </div>
    );
  }

  const activeFriend = friends.activeFriend;
  const activeGroup = friends.activeGroup;
  const hasChat = Boolean(active && (activeFriend || activeGroup));

  if (!hasChat) {
    const opening = Boolean(targetType && targetId);
    return (
      <div className="page friends-page chat-page">
        <section className="panel friends-empty">
          {opening ? (
            <div className="chats-connecting">
              <Spinner size={18} />
              <span>Opening chat…</span>
            </div>
          ) : (
            <EmptyState
              icon={MessageCircle}
              title="No chat open"
              text="Open a friend or group from Friends to start a conversation."
            >
              <button type="button" className="btn btn-primary btn-sm" onClick={backToFriends}>
                <UsersRound size={15} /> Back to Friends
              </button>
            </EmptyState>
          )}
        </section>
      </div>
    );
  }

  const targetLabel = active.type === 'group' ? activeGroup?.name : activeFriend?.name;

  return (
    <div className="page friends-page chat-page">
      <section className="panel chats-main chat-page-main">
        <ChatHeader
          type={active.type}
          friend={activeFriend}
          group={activeGroup}
          onBack={backToFriends}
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
    </div>
  );
}
