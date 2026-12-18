import { Heart, Play, Search, Shuffle } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { fmtTime, plural } from '../lib/util.js';
import Cover from '../components/Cover.jsx';
import SpotlightCard from '../components/SpotlightCard.jsx';
import TiltCard from '../components/TiltCard.jsx';
import { TrackRow } from '../components/Track.jsx';
import { EmptyState } from '../components/ui.jsx';

export default function LikedSongsPage() {
  const app = useApp();
  const favorites = app.storeData.favorites;
  const totalSeconds = favorites.reduce((total, track) => total + (Number(track.durationSec) || 0), 0);
  const covers = favorites.slice(0, 4);

  return (
    <div className="page liked-page">
      <SpotlightCard as="header" className="liked-hero">
        <TiltCard className="liked-cover-tilt" maxTilt={7} hoverScale={1.01}>
        <div className={`liked-cover ${covers.length ? 'has-covers' : ''}`}>
          {covers.length ? (
            <div className="liked-cover-collage">
              {covers.map((track) => (
                <Cover key={track.id} track={track} size="fill" />
              ))}
            </div>
          ) : null}
          <span className="liked-cover-heart">
            <Heart size={covers.length ? 30 : 46} strokeWidth={1.6} fill="currentColor" />
          </span>
        </div>
        </TiltCard>
        <div className="liked-copy">
          <span className="eyebrow">Collection</span>
          <h1>Liked Songs</h1>
          <p>
            {plural(favorites.length, 'song')}
            {totalSeconds ? ` · ${fmtTime(totalSeconds)}` : ''} · saved on this device
          </p>
          <div className="liked-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!favorites.length}
              onClick={() => app.playTrack(favorites[0], favorites)}
            >
              <Play size={16} fill="currentColor" /> Play all
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!favorites.length}
              onClick={() => app.playShuffled(favorites)}
            >
              <Shuffle size={16} /> Shuffle
            </button>
          </div>
        </div>
      </SpotlightCard>

      {favorites.length ? (
        <section className="section liked-list-section">
          <div className="library-tracks-head">
            <span className="panel-title">{plural(favorites.length, 'liked song')}</span>
          </div>
          <div className="result-list">
            {favorites.map((track, index) => (
              <TrackRow key={track.id} track={track} index={index} list={favorites} />
            ))}
          </div>
        </section>
      ) : (
        <EmptyState
          icon={Heart}
          title="Nothing liked yet"
          text="Tap the heart on any track and it lands here, ready for the next session."
        >
          <button type="button" className="btn btn-primary btn-sm" onClick={() => app.navigate('search', { focus: true })}>
            <Search size={15} /> Find music
          </button>
        </EmptyState>
      )}
    </div>
  );
}
