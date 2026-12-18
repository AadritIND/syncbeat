import { ArrowUpRight, Bolt, Disc3, Headphones, Moon, Music, Radio } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { moodPalettes } from '../lib/util.js';
import Carousel from './Carousel.jsx';
import SpotlightCard from './SpotlightCard.jsx';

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
    <Carousel className={`mood-carousel ${className}`.trim()} ariaLabel="Mood shortcuts">
      {moodPalettes().map((mood, index) => {
        const Icon = ICONS[mood.icon] || Music;
        return (
          <SpotlightCard
            as="button"
            className={`mood mood-${mood.tone} mood-variant-${index % 3}`}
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
          </SpotlightCard>
        );
      })}
    </Carousel>
  );
}
