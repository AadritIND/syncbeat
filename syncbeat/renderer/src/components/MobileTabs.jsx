import { BarChart3, Home, Library, Search, Users } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';

const TABS = [
  { id: 'home', label: 'Home', icon: Home, views: ['home'] },
  { id: 'search', label: 'Search', icon: Search, views: ['search'] },
  { id: 'library', label: 'Library', icon: Library, views: ['library', 'playlists', 'liked'] },
  { id: 'listening', label: 'Stats', icon: BarChart3, views: ['listening'] },
  { id: 'room', label: 'Rooms', icon: Users, views: ['room'] },
];

export default function MobileTabs() {
  const app = useApp();
  const active = TABS.find((tab) => tab.views.includes(app.view))?.id || 'home';
  const inRoom = Boolean(app.room);

  return (
    <nav className="mobile-tabs" aria-label="Main navigation">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            className={`mobile-tab ${isActive ? 'is-active' : ''}`.trim()}
            data-mobile-tab={tab.id}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => app.navigate(tab.id)}
          >
            <span className="mobile-tab-icon">
              <Icon size={20} strokeWidth={isActive ? 2.2 : 1.8} />
              {tab.id === 'room' && inRoom ? <span className="mobile-tab-live" aria-label="Room live" /> : null}
            </span>
            <span className="mobile-tab-label">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
