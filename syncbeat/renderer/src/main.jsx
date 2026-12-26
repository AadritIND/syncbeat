import { createRoot } from 'react-dom/client';
import { store } from './lib/store.js';
import App from './App.jsx';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/pages.css';
import './styles/responsive.css';
import './styles/iteration2.css';
import './styles/friends.css';
import './styles/winter.css';
import './styles/dark.css';

const root = createRoot(document.getElementById('root'));

store
  .hydrate()
  .catch(() => {})
  .finally(() => {
    root.render(<App />);
  });
