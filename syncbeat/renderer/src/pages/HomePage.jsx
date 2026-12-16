import { useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Lock,
  Plus,
  QrCode,
  Search,
  Users,
  Wifi,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { cleanCodeInput, fmtTime, greeting, plural } from '../lib/util.js';
import ActiveRoomCard from '../components/ActiveRoomCard.jsx';
import Cover from '../components/Cover.jsx';
import MoodGrid from '../components/MoodGrid.jsx';
import PlaylistCard from '../components/PlaylistCard.jsx';
import SplitText from '../components/reactbits/SplitText.jsx';
import AnimatedContent from '../components/reactbits/AnimatedContent.jsx';
import Magnet from '../components/reactbits/Magnet.jsx';
import { TrackCard } from '../components/Track.jsx';
import { EmptyState, SectionHead } from '../components/ui.jsx';

function HeroVisual({ current, featured, backCovers, room, isPlaying }) {
  const active = Boolean(current);
  const live = room ? room.isPlaying : isPlaying;
  const statusLabel = room ? (room.isPlaying ? 'Live room' : 'Room paused') : active ? 'This device' : 'SyncBeat';

  return (
    <div className="hero-visual" aria-hidden="true">
      <span className="hero-glow" />
      {backCovers[1] ? (
        <div className="hero-back-cover hero-back-cover-2">
          <Cover track={backCovers[1]} size="card" />
        </div>
      ) : null}
      {backCovers[0] ? (
        <div className="hero-back-cover hero-back-cover-1">
          <Cover track={backCovers[0]} size="card" />
        </div>
      ) : null}

      <div className="hero-now-card">
        <div className="hero-now-top">
          <span className="hero-now-tag">
            <span className={`live-dot ${live ? '' : 'is-idle'}`} />
            {statusLabel}
          </span>
          <span className="hero-now-note">No drift. Just music.</span>
        </div>

        <div className="hero-now-art">
          {featured ? (
            <Cover track={featured} size="card" />
          ) : (
            <div className="hero-vinyl">
              <span className="hero-vinyl-rings" />
              <span className="brand-mark brand-mark-lg">
                <i />
                <i />
                <i />
                <i />
              </span>
              <span className="hero-vinyl-hole" />
            </div>
          )}
        </div>

        <div className="hero-now-info">
          <b title={featured?.title}>
            {active ? current.title : featured ? featured.title : 'Same vibe. Same moment.'}
          </b>
          <small>
            {active
              ? current.author || 'YouTube'
              : featured
                ? `${featured.author || 'YouTube'} · ready when you are`
                : 'Your listening space, shared with everyone in the room.'}
          </small>
        </div>

        {active ? (
          <div className="hero-eq-row">
            <span className={`eq eq-wide ${live ? '' : 'is-paused'}`}>
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>{fmtTime(current.durationSec)}</span>
          </div>
        ) : (
          <div className="hero-steps">
            <span>01 Create</span>
            <span>02 Share</span>
            <span>03 Play</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function HomePage() {
  const app = useApp();
  const { storeData, room, navigate } = app;
  const history = storeData.history.slice(0, 8);
  const favorites = storeData.favorites.slice(0, 8);
  const playlists = storeData.playlists.slice(0, 4);
  const current = room ? room.currentTrack : app.playerState.track;
  const featured = current || history[0] || favorites[0] || null;
  const backCovers = [...history, ...favorites]
    .filter((track) => track?.id && track.id !== featured?.id)
    .filter((track, index, list) => list.findIndex((item) => item.id === track.id) === index)
    .slice(0, 2);

  const [code, setCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const joinRef = useRef(null);

  const focusJoin = () => {
    joinRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    joinRef.current?.focus();
  };

  const submitJoin = (event) => {
    event.preventDefault();
    const raw = code.trim();
    if (!raw) {
      setJoinError('Enter a room code or invite link.');
      joinRef.current?.focus();
      return;
    }
    const clean = cleanCodeInput(raw);
    if (!clean || clean.length < 4) {
      setJoinError('That code looks too short. Room codes are 6 characters.');
      joinRef.current?.focus();
      return;
    }
    setJoinError('');
    app.joinRoom(raw);
  };

  return (
    <div className="page home-page">
      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">
            <span className="live-dot" />
            {room ? `Room ${room.code} is live` : 'Synchronized listening'}
          </span>
          <h1 className="hero-title">
            <SplitText tag="span" text="Same vibe." className="hero-title-line" delay={0.03} />
            <SplitText
              tag="span"
              text="Same moment."
              className="hero-title-line is-accent"
              accentFrom={0}
              delay={0.055}
            />
          </h1>
          <p className="hero-lead">
            Your music, in sync with everyone in the room. Create a room, share the code, and every device lands on
            the same second.
          </p>

          {room ? (
            <div className="hero-actions">
              <Magnet>
                <button type="button" className="btn btn-primary btn-lg" onClick={() => navigate('room')}>
                  <ArrowRight size={17} /> Back to the room
                </button>
              </Magnet>
              <button type="button" className="btn btn-secondary btn-lg" onClick={() => app.openInvite()}>
                <QrCode size={17} /> Invite someone
              </button>
            </div>
          ) : (
            <div className="hero-actions">
              <Magnet>
                <button type="button" className="btn btn-primary btn-lg" id="home-create" onClick={() => app.openModal('create-room')}>
                  <Plus size={17} /> Create a room
                </button>
              </Magnet>
              <form className="join-inline" id="home-join-form" onSubmit={submitJoin} noValidate>
                <input
                  ref={joinRef}
                  id="home-code"
                  className="join-inline-input"
                  maxLength={80}
                  placeholder="ABC123 or invite link"
                  value={code}
                  onChange={(event) => {
                    setCode(event.target.value);
                    setJoinError('');
                  }}
                  autoComplete="off"
                  spellCheck="false"
                  aria-label="Room code or invite link"
                  aria-invalid={joinError ? 'true' : undefined}
                  aria-describedby={joinError ? 'home-join-error' : undefined}
                />
                <button className="btn btn-secondary join-inline-btn" type="submit">
                  Join room
                </button>
              </form>
            </div>
          )}
          {joinError ? (
            <p className="form-error hero-error" id="home-join-error">
              {joinError}
            </p>
          ) : null}

          <div className="hero-meta">
            <span>
              <Wifi size={14} /> Works across networks
            </span>
            <span>
              <Lock size={14} /> Optional PIN
            </span>
            <span>
              <Users size={14} /> Up to 50 listeners
            </span>
          </div>
        </div>

        <HeroVisual
          current={current}
          featured={featured}
          backCovers={backCovers}
          room={room}
          isPlaying={app.playerState.playing}
        />
      </section>

      <AnimatedContent>
        <ActiveRoomCard onJoinFocus={focusJoin} />
      </AnimatedContent>

      {history.length ? (
        <AnimatedContent className="section">
          <SectionHead
            eyebrow={`Recently played · ${greeting()}`}
            title="Back in rotation"
            action={
              <button type="button" className="link-btn" onClick={() => navigate('library')}>
                Open library <ArrowRight size={15} />
              </button>
            }
          />
          <div className="track-grid">
            {history.slice(0, 6).map((track) => (
              <TrackCard key={track.id} track={track} list={history} />
            ))}
          </div>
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
          <div className="favorite-grid">
            {favorites.slice(0, 6).map((track) => (
              <TrackCard key={track.id} track={track} list={favorites} variant="row" />
            ))}
          </div>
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
          <div className="home-playlist-grid">
            {playlists.map((playlist) => (
              <PlaylistCard key={playlist.id} playlist={playlist} />
            ))}
          </div>
        </AnimatedContent>
      ) : null}

      {!history.length && !favorites.length ? (
        <AnimatedContent className="section">
          <EmptyState
            icon={Search}
            title="Your listening space is ready"
            text="Search for a song or pick a mood above. What you play shows up here, ready for the next session."
          >
            <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('search', { focus: true })}>
              <Search size={15} /> Search music
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => app.openModal('create-room')}>
              <ArrowUpRight size={15} /> Start a room
            </button>
          </EmptyState>
        </AnimatedContent>
      ) : null}
    </div>
  );
}
