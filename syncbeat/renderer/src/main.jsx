import { createRoot } from 'react-dom/client';
import { store } from './lib/store.js';
import App from './App.jsx';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/pages.css';
import './styles/responsive.css';

const root = createRoot(document.getElementById('root'));

function applyStoredTheme() {
  const pref = store.data.theme;
  const systemDark = Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const resolved = pref === 'system' ? (systemDark ? 'dark' : 'light') : pref === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

store
  .hydrate()
  .catch(() => {})
  .finally(() => {
    applyStoredTheme();
    root.render(<App />);
  });
