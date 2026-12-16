import { Monitor, Moon, Sun } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { Tooltip } from './ui.jsx';

const OPTIONS = [
  { value: 'light', label: 'Light theme', Icon: Sun },
  { value: 'dark', label: 'Dark theme', Icon: Moon },
  { value: 'system', label: 'System theme', Icon: Monitor },
];

export default function ThemeToggle({ side = 'top' }) {
  const app = useApp();
  return (
    <div className="theme-toggle" role="radiogroup" aria-label="Theme">
      {OPTIONS.map(({ value, label, Icon }) => (
        <Tooltip key={value} label={label} side={side}>
          <button
            type="button"
            role="radio"
            aria-checked={app.themePref === value}
            aria-label={label}
            className={`theme-toggle-btn ${app.themePref === value ? 'is-active' : ''}`}
            onClick={() => app.setThemePreference(value)}
          >
            <Icon size={15} strokeWidth={1.9} />
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
