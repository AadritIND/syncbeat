import { ArrowRight } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { greeting, plural } from '../lib/util.js';
import Discovery from '../components/Discovery.jsx';
import Carousel from '../components/Carousel.jsx';
import MoodGrid from '../components/MoodGrid.jsx';
import PlaylistCard from '../components/PlaylistCard.jsx';
import AnimatedContent from '../components/reactbits/AnimatedContent.jsx';
import { TrackCard } from '../components/Track.jsx';
import { SectionHead } from '../components/ui.jsx';

export default function HomePage() {
  const { storeData, navigate } = useApp();
  const history = storeData.history.slice(0, 10);
  const favorites = storeData.favorites.slice(0, 10);
  const playlists = storeData.playlists.slice(0, 6);
  return (
    <div className="page home-page">
      <Discovery />

      {history.length ? (
        <AnimatedContent className="section">
          <SectionHead
            eyebrow={`Recently played · ${greeting()}`}
            title="Back in rotation"
            sub="Drag the rail or use the arrows to browse. Right-click any cover for more actions."
            action={
              <button type="button" className="link-btn" onClick={() => navigate('library')}>
                Open library <ArrowRight size={15} />
              </button>
            }
          />
          <Carousel ariaLabel="Back in rotation">
            {history.map((track) => (
              <TrackCard key={track.id} track={track} list={history} />
            ))}
          </Carousel>
        </AnimatedContent>
      ) : null}

      <AnimatedContent className="section">
        <SectionHead
          eyebrow="Made for your mood"
          title="Your current vibe"
          sub="Six shortcuts. Each one starts a real search."
        />
        <MoodGrid />
      </AnimatedContent>

      {favorites.length ? (
        <AnimatedContent className="section">
          <SectionHead
            eyebrow="On repeat"
            title="Your favourites"
            sub={`${plural(favorites.length, 'song')} saved on this device.`}
            action={
              <button type="button" className="link-btn" onClick={() => navigate('liked')}>
                Open liked songs <ArrowRight size={15} />
              </button>
            }
          />
          <Carousel ariaLabel="Your favourites">
            {favorites.map((track) => (
              <TrackCard key={track.id} track={track} list={favorites} variant="row" />
            ))}
          </Carousel>
        </AnimatedContent>
      ) : null}

      {playlists.length ? (
        <AnimatedContent className="section">
          <SectionHead
            eyebrow="Playlists"
            title="Your queue, your rules."
            action={
              <button type="button" className="link-btn" onClick={() => navigate('playlists')}>
                All playlists <ArrowRight size={15} />
              </button>
            }
          />
          <Carousel ariaLabel="Your playlists">
            {playlists.map((playlist) => (
              <PlaylistCard key={playlist.id} playlist={playlist} />
            ))}
          </Carousel>
        </AnimatedContent>
      ) : null}
    </div>
  );
}
