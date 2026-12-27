import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Snowfall from './components/Snowfall.jsx';
import { AnimatePresence, motion } from 'motion/react';
import { useSyncBeat } from './lib/useSyncBeat.js';
import { AppContext } from './lib/AppContext.jsx';
import TopBar from './components/TopBar.jsx';
import Sidebar from './components/Sidebar.jsx';
import MusicPlayer from './components/MusicPlayer.jsx';
import MobileTabs from './components/MobileTabs.jsx';
import QueuePanel from './components/QueuePanel.jsx';
import NowPlayingOverlay from './components/NowPlayingOverlay.jsx';
import ModalHost from './components/ModalHost.jsx';
import ToastHost from './components/ToastHost.jsx';
import UpdatePopup from './components/UpdatePopup.jsx';
import HomePage from './pages/HomePage.jsx';
import SearchPage from './pages/SearchPage.jsx';
import LibraryPage from './pages/LibraryPage.jsx';
import PlaylistsPage from './pages/PlaylistsPage.jsx';
import LikedSongsPage from './pages/LikedSongsPage.jsx';
import ListeningPage from './pages/ListeningPage.jsx';
import FriendsPage, { FriendProfilePage } from './pages/FriendsPage.jsx';
import ChatPage from './pages/ChatPage.jsx';
import RoomPage from './pages/RoomPage.jsx';

const PAGES = {
  home: HomePage,
  search: SearchPage,
  library: LibraryPage,
  playlists: PlaylistsPage,
  liked: LikedSongsPage,
  listening: ListeningPage,
  friends: FriendsPage,
  chat: ChatPage,
  friend: FriendProfilePage,
  room: RoomPage,
};

const TITLES = {
  home: 'Home',
  search: 'Search',
  library: 'Your Library',
  playlists: 'Playlists',
  liked: 'Liked Songs',
  listening: 'Listening Stats',
  friends: 'Friends',
  chat: 'Chat',
  friend: 'Friend Profile',
  room: 'Listening Rooms',
};

export default function App() {
  const app = useSyncBeat();
  const scrollRef = useRef(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const Page = PAGES[app.view] || HomePage;
  const roomCode = app.room?.code || '';
  const { darkMode, winterTheme, winterLights, winterSnow } = app.storeData;
  const winter = winterTheme;

  useEffect(() => {
    const openMix = () => {
      app.closeNowPlaying();
      app.setQueueOpen(false);
      app.navigate('home');
      scrollRef.current?.scrollTo({ top: 0 });
    };
    window.addEventListener('syncbeat:daily-pick', openMix);
    return () => window.removeEventListener('syncbeat:daily-pick', openMix);
  }, [app.navigate]);

  useLayoutEffect(() => {
    document.documentElement.dataset.mode = darkMode ? 'dark' : 'light';
  }, [darkMode]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    setMobileNavOpen(false);
  }, [app.view, app.navKey]);

  // A chat counts as read only while its chat screen is open.
  useEffect(() => {
    if (app.view !== 'chat') app.friends?.clearActive?.();
  }, [app.view]);

  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setMobileNavOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileNavOpen]);

  // Android hardware back button and gesture navigation.
  useEffect(() => {
    const onBack = () => {
      if (app.modals.length) {
        app.closeModal();
        return;
      }
      if (mobileNavOpen) {
        setMobileNavOpen(false);
        return;
      }
      if (app.queueOpen) {
        app.setQueueOpen(false);
        return;
      }
      if (app.view === 'friend') {
        app.navigate('chat', { type: 'dm', id: app.viewOptions?.id || '' });
        return;
      }
      if (app.view === 'chat') {
        app.navigate('friends');
        return;
      }
      if (app.view !== 'home') {
        app.navigate('home');
        return;
      }
      app.api.window?.minimize?.();
    };
    window.addEventListener('syncbeat:back', onBack);
    return () => window.removeEventListener('syncbeat:back', onBack);
  }, [app, mobileNavOpen]);

  useEffect(() => {
    const base = TITLES[app.view] || 'Home';
    document.title = app.view === 'room' && roomCode ? `Room ${roomCode} · ${base} — SyncBeat` : `${base} — SyncBeat`;
  }, [app.view, roomCode]);

  // Local test hook. Never used by the UI itself.
  useEffect(() => {
    window.__syncbeat = app;
  }, [app]);

  return (
    <AppContext.Provider value={app}>
      <div
        className={`app-shell ${app.sidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}
        data-theme={winter ? 'winter' : undefined}
        data-snow={winter && winterSnow ? 'on' : 'off'}
        data-lights={winter && winterLights ? 'on' : 'off'}
      >
        <TopBar onMenu={() => setMobileNavOpen(true)} />
        <Sidebar mobileOpen={mobileNavOpen} onNavigate={() => setMobileNavOpen(false)} />
        {mobileNavOpen ? (
          <button
            type="button"
            className="sidebar-backdrop"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          />
        ) : null}
        <div className="content-scroll" id="content-scroll" ref={scrollRef}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`${app.view}-${app.navKey}`}
              className="page-transition"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.19, ease: [0.22, 1, 0.36, 1] }}
            >
              <Page />
            </motion.div>
          </AnimatePresence>
        </div>
        {winter && <Snowfall snow={winterSnow} dark={darkMode} />}
        <MusicPlayer />
        <MobileTabs />
        <NowPlayingOverlay />
        <QueuePanel />
        <ModalHost />
        <ToastHost />
        <UpdatePopup />
      </div>
    </AppContext.Provider>
  );
}
