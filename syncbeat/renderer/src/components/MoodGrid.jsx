import { ArrowUpRight, Bolt, Disc3, Headphones, Moon, Music, Radio } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { moodPalettes } from '../lib/util.js';

const ICONS = {
  moon: Moon,
  disc: Disc3,
  bolt: Bolt,
  radio: Radio,
  music: Music,
  headphones: Headphones,
};

export default function MoodGrid({ className = '' }) {
  const app = useApp();
  return (
    <div className={`mood-grid ${className}`.trim()}>
      {moodPalettes().map((mood) => {
        const Icon = ICONS[mood.icon] || Music;
        return (
          <button
            className={`mood mood-${mood.tone}`}
            key={mood.query}
            type="button"
            data-mood-query={mood.query}
            onClick={() => app.navigate('search', { query: mood.query })}
          >
            <span className="mood-icon">
              <Icon size={17} strokeWidth={1.8} />
            </span>
            <span className="mood-copy">
              <b>{mood.title}</b>
              <small>{mood.subtitle}</small>
            </span>
            <ArrowUpRight className="mood-arrow" size={15} strokeWidth={1.8} />
          </button>
        );
      })}
    </div>
  );
}
