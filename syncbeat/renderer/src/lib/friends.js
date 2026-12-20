import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadListening, statsFor } from './listening.js';
import { cleanAvatar, cleanUsername } from './util.js';

/**
 * Friends client.
 *
 * Talks to the standalone friends backend (syncbeat/friends-backend) over
 * REST for actions/history and a WebSocket for presence, chat, typing, now
 * playing and profile updates. The account token lives in the local store.
 */

export const DEFAULT_FRIENDS_SERVER = 'https://syncbeat-friends.onrender.com';

function normalizeServer(input) {
  const raw = String(input || '').trim();
  if (!raw) return { http: '', ws: '', wsBase: '' };
  try {
    const withProtocol = /^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`;
    const url = new URL(withProtocol);
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) {
      return { http: '', ws: '', wsBase: '' };
    }
    const secure = url.protocol === 'https:' || url.protocol === 'wss:';
    const httpProtocol = secure ? 'https:' : 'http:';
    const wsProtocol = secure ? 'wss:' : 'ws:';
    const port = url.port ? `:${url.port}` : '';
    const base = `${url.hostname}${port}`;
    return {
      http: `${httpProtocol}//${base}`,
      ws: `${wsProtocol}//${base}/ws`,
      wsBase: `${wsProtocol}//${base}`,
    };
  } catch {
    return { http: '', ws: '', wsBase: '' };
  }
}

export function conversationKey(type, id) {
  return `${type}:${id}`;
}

function keyForMessage(message, meId) {
  if (!message) return '';
  if (message.scope === 'group') return `group:${message.scopeId}`;
  const parts = String(message.scopeId || '').split(':');
  const other = parts[0] === meId ? parts[1] : parts[0];
  return `dm:${other || ''}`;
}

function compactTrack(track) {
  if (!track?.id) return null;
  return {
    id: String(track.id),
    title: String(track.title || 'Untitled track').slice(0, 240),
    author: String(track.author || track.artist || 'YouTube').slice(0, 160),
    durationSec: Math.max(0, Number(track.durationSec) || 0),
    thumbnail: /^https:\/\//i.test(String(track.thumbnail || '')) ? String(track.thumbnail) : '',
  };
}

function previewOf(message) {
  if (!message) return '';
  if (message.kind === 'system') return message.text || '';
  if (message.track) return `shared ${message.track.title || 'a song'}`;
  return message.text || '';
}

const EMPTY_SOCIAL = { me: null, friends: [], incoming: [], outgoing: [], groups: [] };

export function useFriends({
  api,
  appInfo,
  store,
  storeData,
  storeVersion,
  player,
  playerState,
  toast,
}) {
  const server = normalizeServer(appInfo?.friendsServer || DEFAULT_FRIENDS_SERVER);
  const serverRef = useRef(server);
  serverRef.current = server;

  const account = storeData.friendsAccount || null;
  const accountRef = useRef(account);
  accountRef.current = account;

  const [status, setStatus] = useState('idle');
  const [social, setSocial] = useState(EMPTY_SOCIAL);
  const [messages, setMessages] = useState({});
  const [unread, setUnread] = useState({});
  const [active, setActive] = useState(null);
  const [typingMap, setTypingMap] = useState({});
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const socialRef = useRef(social);
  socialRef.current = social;
  const activeRef = useRef(active);
  activeRef.current = active;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const playerRef = useRef(player);
  playerRef.current = player;
  const wsRef = useRef(null);
  const reconnectRef = useRef({ attempts: 0, timer: null, disposed: false });
  const typingTimersRef = useRef(new Map());
  const refreshTimerRef = useRef(null);
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const meRef = useRef(null);
  meRef.current = social.me;

  const request = useCallback(async (path, { method = 'GET', token, body } = {}) => {
    const base = serverRef.current?.http || '';
    if (!base) return { ok: false, error: 'Friends server is not configured.' };
    let response;
    try {
      response = await fetch(`${base}${path}`, {
        method,
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      return { ok: false, error: 'Could not reach the friends server. Check your internet connection.' };
    }
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!data || typeof data !== 'object') data = {};
    if (!response.ok) {
      return { ok: false, status: response.status, error: data.error || `Request failed (${response.status}).`, ...data };
    }
    return { ok: true, ...data };
  }, []);

  const refreshSocial = useCallback(
    async (tokenArg) => {
      const token = tokenArg || accountRef.current?.token;
      if (!token) return null;
      const result = await request('/api/social', { token });
      if (!result.ok) {
        if (result.status === 401) setActionError('Your friends session expired. Sign in again.');
        return null;
      }
      setSocial({
        me: result.me || null,
        friends: Array.isArray(result.friends) ? result.friends : [],
        incoming: Array.isArray(result.incoming) ? result.incoming : [],
        outgoing: Array.isArray(result.outgoing) ? result.outgoing : [],
        groups: Array.isArray(result.groups) ? result.groups : [],
      });
      setActionError('');
      return result;
    },
    [request]
  );

  const scheduleRefresh = useCallback(() => {
    clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      refreshSocial().catch(() => {});
    }, 250);
  }, [refreshSocial]);

  const pushStats = useCallback(
    async (ws) => {
      const token = accountRef.current?.token;
      if (!token) return;
      let raw;
      try {
        raw = await loadListening(api, store);
      } catch {
        return;
      }
      const stats = statsFor(raw, 'week');
      const payload = {
        scope: 'week',
        totalMs: stats.totalMs,
        plays: stats.plays,
        uniqueSongs: stats.uniqueSongs,
        uniqueArtists: stats.uniqueArtists,
        streak: stats.streak,
        topArtists: stats.topArtists.map((item) => ({
          name: item.name,
          ms: item.ms,
          plays: item.plays,
        })),
        topSongs: stats.topSongs.map((item) => ({
          id: item.id,
          title: item.title,
          author: item.artist || item.author || 'YouTube',
          artist: item.artist || item.author || 'YouTube',
          durationSec: Number(item.durationSec) || 0,
          thumbnail: item.thumbnail || '',
          ms: item.ms,
          plays: item.plays,
        })),
      };
      if (ws && ws.readyState === 1) {
        try {
          ws.send(JSON.stringify({ type: 'stats', stats: payload }));
        } catch {
          /* ignore */
        }
        return;
      }
      request('/api/stats', { method: 'POST', token, body: { stats: payload } }).catch(() => {});
    },
    [api, request, store]
  );

  const pushNowPlaying = useCallback(
    (ws, wsOnly = false) => {
      const token = accountRef.current?.token;
      if (!token) return;
      const current = playerRef.current;
      const track = current?.track ? compactTrack(current.track) : null;
      const playing = Boolean(track && current?.playing);
      if (ws && ws.readyState === 1) {
        try {
          ws.send(JSON.stringify({ type: 'now_playing', track, playing }));
        } catch {
          /* ignore */
        }
        return;
      }
      if (wsOnly) return;
      request('/api/now-playing', { method: 'POST', token, body: { track, playing } }).catch(() => {});
    },
    [request]
  );

  /* ------------------------------------------------------------------ */
  /* WebSocket lifecycle                                                 */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    const token = account?.token;
    if (!token) {
      setStatus('idle');
      setSocial(EMPTY_SOCIAL);
      setMessages({});
      setUnread({});
      setActive(null);
      setTypingMap({});
      return undefined;
    }

    const state = reconnectRef.current;
    state.disposed = false;
    let disposed = false;
    let pingTimer = null;
    setStatus('connecting');
    refreshSocial(token).catch(() => {});

    const markPresence = (userId, online, lastSeen) => {
      setSocial((prev) => ({
        ...prev,
        friends: prev.friends.map((friend) =>
          friend.id === userId ? { ...friend, online, lastSeen: lastSeen || friend.lastSeen } : friend
        ),
        groups: prev.groups.map((group) => ({
          ...group,
          members: group.members.map((member) =>
            member.id === userId ? { ...member, online, lastSeen: lastSeen || member.lastSeen } : member
          ),
        })),
      }));
    };

    const markTyping = (payload) => {
      const meId = meRef.current?.id || account?.userId;
      let key = '';
      if (payload.scope === 'group') key = `group:${payload.scopeId}`;
      else {
        const parts = String(payload.scopeId || '').split(':');
        const other = parts[0] === meId ? parts[1] : parts[0];
        if (other) key = `dm:${other}`;
      }
      if (!key) return;
      const mapKey = `${key}:${payload.userId}`;
      clearTimeout(typingTimersRef.current.get(mapKey));
      if (payload.typing) {
        setTypingMap((prev) => ({
          ...prev,
          [mapKey]: { name: payload.name || 'Someone', at: Date.now() },
        }));
        const timer = setTimeout(() => {
          setTypingMap((prev) => {
            const next = { ...prev };
            delete next[mapKey];
            return next;
          });
          typingTimersRef.current.delete(mapKey);
        }, 4500);
        typingTimersRef.current.set(mapKey, timer);
      } else {
        setTypingMap((prev) => {
          const next = { ...prev };
          delete next[mapKey];
          return next;
        });
      }
    };

    const handleMessage = (event) => {
      if (typeof event.data !== 'string') return;
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ready') {
        setStatus('online');
        state.attempts = 0;
        const onlineIds = new Set(Array.isArray(msg.onlineIds) ? msg.onlineIds : []);
        setSocial((prev) => ({
          ...prev,
          me: prev.me ? { ...prev.me, online: true } : prev.me,
          friends: prev.friends.map((friend) => ({ ...friend, online: onlineIds.has(friend.id) })),
        }));
        const ws = wsRef.current;
        pushNowPlaying(ws, true);
        pushStats(ws).catch(() => {});
        return;
      }

      if (msg.type === 'presence') {
        markPresence(msg.userId, Boolean(msg.online), msg.lastSeen);
        return;
      }

      if (msg.type === 'social_changed' || msg.type === 'profile_changed') {
        scheduleRefresh();
        return;
      }

      if (msg.type === 'friend_request') {
        const label = msg.from?.name || (msg.from?.username ? `@${msg.from.username}` : 'Someone');
        toastRef.current?.(`${label} sent you a friend request`);
        scheduleRefresh();
        return;
      }

      if (msg.type === 'friend_accepted') {
        toastRef.current?.('Friend request accepted');
        scheduleRefresh();
        return;
      }

      if (msg.type === 'now_playing') {
        setSocial((prev) => ({
          ...prev,
          friends: prev.friends.map((friend) =>
            friend.id === msg.userId ? { ...friend, nowPlaying: msg.nowPlaying || null } : friend
          ),
        }));
        return;
      }

      if (msg.type === 'typing') {
        markTyping(msg);
        return;
      }

      if (msg.type === 'message') {
        const message = msg.message;
        if (!message?.id) return;
        const meId = meRef.current?.id || account?.userId;
        const key = keyForMessage(message, meId);
        setMessages((prev) => {
          const list = prev[key] || [];
          if (list.some((item) => item.id === message.id)) return prev;
          return { ...prev, [key]: [...list, message].slice(-150) };
        });
        const current = activeRef.current;
        const activeKey = current ? conversationKey(current.type, current.id) : '';
        const mine = message.senderId === meId;
        if (!mine && message.kind !== 'system' && key !== activeKey) {
          setUnread((prev) => ({ ...prev, [key]: (prev[key] || 0) + 1 }));
          const sender = socialRef.current.friends.find((friend) => friend.id === message.senderId);
          const label = sender?.name || (sender?.username ? `@${sender.username}` : 'Friend');
          toastRef.current?.(`${label}: ${previewOf(message)}`);
        }
        if (message.scope === 'group') scheduleRefresh();
        return;
      }

      if (msg.type === 'error') {
        if (msg.error) toastRef.current?.(msg.error, 'error');
      }
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      clearTimeout(state.timer);
      state.attempts = Math.min(state.attempts + 1, 8);
      const delay = Math.min(1200 * 1.7 ** (state.attempts - 1), 10000);
      setStatus('reconnecting');
      state.timer = setTimeout(connect, delay);
    };

    const connect = () => {
      if (disposed) return;
      if (!serverRef.current?.ws) {
        setStatus('offline');
        return;
      }
      clearInterval(pingTimer);
      pingTimer = null;
      let socket;
      try {
        socket = new WebSocket(`${serverRef.current.wsBase}/ws?token=${encodeURIComponent(token)}`);
      } catch {
        scheduleReconnect();
        return;
      }
      wsRef.current = socket;

      socket.onopen = () => {
        if (wsRef.current !== socket) return;
        state.attempts = 0;
        setStatus('online');
        try {
          socket.send(JSON.stringify({ type: 'ping', clientTime: Date.now() }));
        } catch {
          /* ignore */
        }
        pingTimer = setInterval(() => {
          try {
            if (socket.readyState === 1) socket.send(JSON.stringify({ type: 'ping', clientTime: Date.now() }));
          } catch {
            /* ignore */
          }
        }, 20000);
        refreshSocial(token).catch(() => {});
      };
      socket.onmessage = handleMessage;
      socket.onclose = () => {
        if (wsRef.current !== socket) return;
        wsRef.current = null;
        clearInterval(pingTimer);
        pingTimer = null;
        if (!disposed) {
          setStatus('reconnecting');
          scheduleReconnect();
        }
      };
      socket.onerror = () => {
        /* close handler takes over */
      };
    };

    connect();

    return () => {
      disposed = true;
      state.disposed = true;
      clearTimeout(state.timer);
      clearInterval(pingTimer);
      clearTimeout(refreshTimerRef.current);
      const socket = wsRef.current;
      wsRef.current = null;
      if (socket) {
        try {
          socket.onclose = null;
          socket.onmessage = null;
          socket.onerror = null;
          socket.close();
        } catch {
          /* ignore */
        }
      }
      for (const timer of typingTimersRef.current.values()) clearTimeout(timer);
      typingTimersRef.current.clear();
      setTypingMap({});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.token, server.wsBase]);

  /* ------------------------------------------------------------------ */
  /* Now playing + listening stats sync                                  */
  /* ------------------------------------------------------------------ */

  const nowPlayingDeps = [account?.token, playerState.track?.id, playerState.track?.title, playerState.playing];
  useEffect(() => {
    if (!account?.token) return undefined;
    const timer = setTimeout(() => {
      pushNowPlaying(wsRef.current);
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, nowPlayingDeps);

  useEffect(() => {
    if (!account?.token) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) pushStats(wsRef.current).catch(() => {});
    }, 800);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.token, storeVersion, status === 'online']);

  /* ------------------------------------------------------------------ */
  /* Actions                                                             */
  /* ------------------------------------------------------------------ */

  const register = useCallback(
    async ({ name, username, avatar }) => {
      const cleanU = cleanUsername(username);
      const cleanN = String(name || '').trim().slice(0, 24) || cleanU;
      if (cleanU.length < 2) {
        throw new Error('Pick a username with at least 2 letters or numbers.');
      }
      setBusy(true);
      setActionError('');
      try {
        const result = await request('/api/register', {
          method: 'POST',
          body: { username: cleanU, name: cleanN, avatar: cleanAvatar(avatar) },
        });
        if (!result.ok) {
          const message = result.error || 'Could not create your friends account.';
          setActionError(message);
          throw new Error(message);
        }
        const nextAccount = {
          userId: result.user.id,
          token: result.token,
          username: result.user.username,
        };
        store.set({
          name: result.user.name || cleanN,
          username: result.user.username,
          avatar: result.user.avatar || cleanAvatar(avatar),
          friendsAccount: nextAccount,
        });
        return nextAccount;
      } finally {
        setBusy(false);
      }
    },
    [request, store]
  );

  const updateProfile = useCallback(
    async (patch = {}) => {
      const current = accountRef.current;
      if (!current?.token) return;
      const body = {};
      if (patch.name !== undefined) body.name = String(patch.name || '').trim().slice(0, 24) || 'Listener';
      if (patch.avatar !== undefined) body.avatar = cleanAvatar(patch.avatar);
      if (patch.username !== undefined) body.username = cleanUsername(patch.username);
      const result = await request('/api/profile', { method: 'POST', token: current.token, body });
      if (!result.ok) {
        if (result.error) toastRef.current?.(result.error, 'error');
        return;
      }
      if (result.user?.username && result.user.username !== current.username) {
        store.set({ friendsAccount: { ...current, username: result.user.username } });
      }
      scheduleRefresh();
    },
    [request, scheduleRefresh, store]
  );

  const addFriend = useCallback(
    async (username) => {
      const current = accountRef.current;
      if (!current?.token) throw new Error('Set up your friends account first.');
      const cleanU = cleanUsername(username);
      if (!cleanU) throw new Error('Enter a username.');
      const result = await request('/api/friends/add', {
        method: 'POST',
        token: current.token,
        body: { username: cleanU },
      });
      if (!result.ok) throw new Error(result.error || 'Could not send the friend request.');
      await refreshSocial();
      return result.status || 'pending';
    },
    [request, refreshSocial]
  );

  const respondRequest = useCallback(
    async (requestId, accept) => {
      const current = accountRef.current;
      if (!current?.token) return;
      const result = await request('/api/friends/respond', {
        method: 'POST',
        token: current.token,
        body: { requestId, accept },
      });
      if (!result.ok) {
        toastRef.current?.(result.error || 'Could not update the request.', 'error');
        return;
      }
      if (accept) toastRef.current?.('Friend request accepted');
      await refreshSocial();
    },
    [request, refreshSocial]
  );

  const removeFriend = useCallback(
    async (userId) => {
      const current = accountRef.current;
      if (!current?.token) return;
      const result = await request('/api/friends/remove', {
        method: 'POST',
        token: current.token,
        body: { userId },
      });
      if (!result.ok) {
        toastRef.current?.(result.error || 'Could not remove that friend.', 'error');
        return;
      }
      setActive((prev) => (prev?.type === 'dm' && prev.id === userId ? null : prev));
      await refreshSocial();
      toastRef.current?.('Friend removed');
    },
    [request, refreshSocial]
  );

  const openChat = useCallback(
    (type, id) => {
      if (!type || !id) return;
      const key = conversationKey(type, id);
      setActive({ type, id });
      setUnread((prev) => ({ ...prev, [key]: 0 }));
      const current = accountRef.current;
      if (!current?.token) return;
      const query =
        type === 'dm'
          ? `scope=dm&targetId=${encodeURIComponent(id)}`
          : `scope=group&targetId=${encodeURIComponent(id)}`;
      request(`/api/messages?${query}`, { token: current.token })
        .then((result) => {
          if (!result.ok) {
            if (result.error) toastRef.current?.(result.error, 'error');
            return;
          }
          setMessages((prev) => ({ ...prev, [key]: Array.isArray(result.messages) ? result.messages : [] }));
        })
        .catch(() => {});
    },
    [request]
  );

  const clearActive = useCallback(() => setActive(null), []);

  const sendMessage = useCallback(
    async ({ text = '', track = null }) => {
      const current = accountRef.current;
      const target = activeRef.current;
      if (!current?.token || !target) return false;
      const cleanText = String(text || '').trim().slice(0, 2000);
      if (!cleanText && !track) return false;
      const result = await request('/api/messages', {
        method: 'POST',
        token: current.token,
        body: {
          scope: target.type,
          targetId: target.id,
          text: cleanText,
          track: track ? compactTrack(track) : undefined,
        },
      });
      if (!result.ok) {
        toastRef.current?.(result.error || 'Could not send the message.', 'error');
        return false;
      }
      const message = result.message;
      if (message?.id) {
        const key = conversationKey(target.type, target.id);
        setMessages((prev) => {
          const list = prev[key] || [];
          if (list.some((item) => item.id === message.id)) return prev;
          return { ...prev, [key]: [...list, message].slice(-150) };
        });
      }
      return true;
    },
    [request]
  );

  const shareTrack = useCallback(
    async (track, target = null) => {
      const current = accountRef.current;
      const to = target || activeRef.current;
      if (!current?.token || !to || !track?.id) return false;
      const result = await request('/api/messages', {
        method: 'POST',
        token: current.token,
        body: { scope: to.type, targetId: to.id, track: compactTrack(track) },
      });
      if (!result.ok) {
        toastRef.current?.(result.error || 'Could not share that song.', 'error');
        return false;
      }
      const message = result.message;
      if (message?.id) {
        const key = conversationKey(to.type, to.id);
        setMessages((prev) => {
          const list = prev[key] || [];
          if (list.some((item) => item.id === message.id)) return prev;
          return { ...prev, [key]: [...list, message].slice(-150) };
        });
      }
      return true;
    },
    [request]
  );

  const createGroup = useCallback(
    async (name, memberIds) => {
      const current = accountRef.current;
      if (!current?.token) throw new Error('Set up your friends account first.');
      const cleanName = String(name || '').trim().slice(0, 40);
      if (!cleanName) throw new Error('Give the group a name.');
      const result = await request('/api/groups', {
        method: 'POST',
        token: current.token,
        body: { name: cleanName, memberIds },
      });
      if (!result.ok) throw new Error(result.error || 'Could not create the group.');
      await refreshSocial();
      if (result.groupId) openChat('group', result.groupId);
      return result.groupId;
    },
    [openChat, refreshSocial, request]
  );

  const updateGroup = useCallback(
    async (groupId, patch = {}) => {
      const current = accountRef.current;
      if (!current?.token) return;
      const result = await request('/api/groups/update', {
        method: 'POST',
        token: current.token,
        body: { groupId, ...patch },
      });
      if (!result.ok) {
        toastRef.current?.(result.error || 'Could not update the group.', 'error');
        return;
      }
      await refreshSocial();
    },
    [refreshSocial, request]
  );

  const leaveGroup = useCallback(
    async (groupId) => {
      const current = accountRef.current;
      if (!current?.token) return;
      const result = await request('/api/groups/leave', {
        method: 'POST',
        token: current.token,
        body: { groupId },
      });
      if (!result.ok) {
        toastRef.current?.(result.error || 'Could not leave the group.', 'error');
        return;
      }
      setActive((prev) => (prev?.type === 'group' && prev.id === groupId ? null : prev));
      await refreshSocial();
      toastRef.current?.('Left the group');
    },
    [refreshSocial, request]
  );

  const notifyTyping = useCallback((typing = true) => {
    const current = accountRef.current;
    const target = activeRef.current;
    const ws = wsRef.current;
    if (!current?.token || !target || !ws || ws.readyState !== 1) return;
    try {
      ws.send(
        JSON.stringify({
          type: 'typing',
          scope: target.type,
          targetId: target.id,
          typing: Boolean(typing),
          name: String(storeData.name || '').slice(0, 24),
        })
      );
    } catch {
      /* ignore */
    }
  }, [storeData.name]);

  const refresh = useCallback(() => {
    refreshSocial().catch(() => {});
  }, [refreshSocial]);

  /* ------------------------------------------------------------------ */
  /* Derived values                                                      */
  /* ------------------------------------------------------------------ */

  const activeFriend = useMemo(() => {
    if (active?.type !== 'dm') return null;
    return social.friends.find((friend) => friend.id === active.id) || null;
  }, [active, social.friends]);

  const activeGroup = useMemo(() => {
    if (active?.type !== 'group') return null;
    return social.groups.find((group) => group.id === active.id) || null;
  }, [active, social.groups]);

  const activeKey = active ? conversationKey(active.type, active.id) : '';
  const activeMessages = activeKey ? messages[activeKey] || [] : [];
  const activeTyping = activeKey
    ? Object.entries(typingMap)
        .filter(([mapKey]) => mapKey.startsWith(`${activeKey}:`))
        .map(([, value]) => value.name)
    : [];
  const unreadTotal = Object.values(unread).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const pendingCount = social.incoming.length;

  return useMemo(
    () => ({
      server: server.http,
      status,
      account,
      me: social.me,
      friends: social.friends,
      incoming: social.incoming,
      outgoing: social.outgoing,
      groups: social.groups,
      messages,
      unread,
      unreadTotal,
      pendingCount,
      active,
      activeKey,
      activeFriend,
      activeGroup,
      activeMessages,
      activeTyping,
      typingMap,
      busy,
      error: actionError,
      setActionError,
      register,
      updateProfile,
      addFriend,
      respondRequest,
      removeFriend,
      openChat,
      clearActive,
      sendMessage,
      shareTrack,
      createGroup,
      updateGroup,
      leaveGroup,
      notifyTyping,
      refresh,
    }),
    [
      server.http,
      status,
      account,
      social,
      messages,
      unread,
      unreadTotal,
      pendingCount,
      active,
      activeKey,
      activeFriend,
      activeGroup,
      activeMessages,
      activeTyping,
      typingMap,
      busy,
      actionError,
      register,
      updateProfile,
      addFriend,
      respondRequest,
      removeFriend,
      openChat,
      clearActive,
      sendMessage,
      shareTrack,
      createGroup,
      updateGroup,
      leaveGroup,
      notifyTyping,
      refresh,
    ]
  );
}
