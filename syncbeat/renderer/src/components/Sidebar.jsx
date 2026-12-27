import { Cabin } from './WinterVillage.jsx';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  Heart,
  Home,
  Library,
  ListMusic,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Users,
  UsersRound,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { plural } from '../lib/util.js';
import { Tooltip } from './ui.jsx';

const GROUPS = [
  {
    label: 'Main',
    items: [
      { id: 'home', label: 'Home', icon: Home },
      { id: 'search', label: 'Search', icon: Search, kbd: true },
      { id: 'library', label: 'Your Library', icon: Library },
      { id: 'playlists', label: 'Playlists', icon: ListMusic },
    ],
  },
  {
    label: 'Personal',
    items: [
      { id: 'listening', label: 'Listening Stats', icon: BarChart3 },
      { id: 'liked', label: 'Liked Songs', icon: Heart },
    ],
  },
  {
    label: 'Social',
    items: [
      { id: 'friends', label: 'Friends', icon: UsersRound, badge: true },
      { id: 'room', label: 'Listening Rooms', icon: Users, live: true },
    ],
  },
];

export default function Sidebar({ mobileOpen = false, onNavigate }) {
  const app = useApp();
  const collapsed = mobileOpen ? false : app.sidebarCollapsed;
  const room = app.room;
  const memberCount = room ? room.members.filter((member) => member.connected).length : 0;
  const badgeFor = (itemId) =>
    itemId === 'friends'
      ? (app.friends?.pendingCount || 0) + (app.friends?.unreadTotal || 0)
      : 0;

  return (
    <aside
      className={`sidebar ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'is-mobile-open' : ''}`.trim()}
      aria-label="App navigation"
    >
      <div className="sidebar-scroll">
        <div className="sidebar-top">
          {app.view === 'room' && !room && <Tooltip label={collapsed ? 'Start a room' : null} side="right">
            <button
              type="button"
              className="sidebar-primary"
              onClick={() => {
                onNavigate?.();
                app.openModal('create-room');
              }}
              aria-label="Start a room"
            >
              <Plus size={16} strokeWidth={2.2} />
              {!collapsed ? <span>Start a room</span> : null}
            </button>
          </Tooltip>}

          <nav className="nav" id="nav">
            {GROUPS.map((group) => (
              <div className="nav-group" key={group.label}>
                <span className="nav-group-label">{group.label}</span>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = app.view === item.id;
                  const badgeCount = item.badge ? badgeFor(item.id) : 0;
                  return (
                    <Tooltip key={item.id} label={collapsed ? item.label : null} side="right">
                      <button
                        type="button"
                        className={`nav-item ${active ? 'is-active' : ''}`}
                        data-nav={item.id}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => {
                          app.navigate(item.id);
                          onNavigate?.();
                        }}
                      >
                        {active ? (
                          <motion.span
                            className="nav-active-bg"
                            layoutId="nav-active"
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          />
                        ) : null}
                        <span className="nav-icon">
                          <Icon size={17} strokeWidth={1.85} />
                        </span>
                        {!collapsed ? (
                          <AnimatePresence initial={false}>
                            <motion.span
                              className="nav-text"
                              initial={{ opacity: 0, x: -4 }}
                              animate={{ opacity: 1, x: 0 }}
                              exit={{ opacity: 0 }}
                            >
                              {item.label}
                            </motion.span>
                          </AnimatePresence>
                        ) : null}
                        {!collapsed && item.kbd ? <kbd className="nav-kbd">Ctrl K</kbd> : null}
                        {badgeCount > 0 ? (
                          <span className="nav-badge" aria-label={`${badgeCount} updates`}>
                            {badgeCount > 99 ? '99+' : badgeCount}
                          </span>
                        ) : null}
                        {item.live && room ? <span className="nav-live-dot" aria-label="In a room" /> : null}
                      </button>
                    </Tooltip>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {app.storeData.winterTheme && !collapsed && <Cabin />}
        <div className="sidebar-bottom">
          {room && app.view === 'room' && !collapsed ? (
            <button
              type="button"
              className="side-room-card"
              onClick={() => {
                app.navigate('room');
                onNavigate?.();
              }}
            >
              <span className="side-room-top">
                <span className="live-dot" /> Room's live
              </span>
              <span className="side-room-code">{room.code}</span>
              <span className="side-room-sub">
                {plural(memberCount, 'listener')} · {app.roomSnap?.connected ? 'in sync' : 'reconnecting'}
              </span>
            </button>
          ) : null}
          {room && app.view === 'room' && collapsed ? (
            <Tooltip label={`Room ${room.code} · live`} side="right">
              <button
                type="button"
                className="side-room-mini"
                onClick={() => {
                  app.navigate('room');
                  onNavigate?.();
                }}
                aria-label={`Open room ${room.code}`}
              >
                <Users size={16} strokeWidth={1.8} />
                <span className="nav-live-dot" />
              </button>
            </Tooltip>
          ) : null}

          <div className="cloud-row">
            <span className="cloud-dot" />
            {!collapsed ? (
              <span className="cloud-copy">
                <b>syncBeat Cloud</b>
                <small>Rooms ready</small>
              </span>
            ) : null}
          </div>

          <Tooltip label={collapsed ? 'Expand sidebar' : null} side="right">
            <button
              type="button"
              className="sidebar-collapse"
              onClick={() => app.setSidebarCollapsed((value) => !value)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <PanelLeftOpen size={16} strokeWidth={1.8} /> : <PanelLeftClose size={16} strokeWidth={1.8} />}
              {!collapsed ? <span>Collapse</span> : null}
            </button>
          </Tooltip>
        </div>
      </div>
    </aside>
  );
}
