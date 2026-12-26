import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Heart,
  Maximize2,
  Pause,
  Play,
  Plus,
  QrCode,
  Search,
  Snowflake,
  UserRound,
  Wifi,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { useReducedMotion } from '../lib/hooks.js';
import { cleanCodeInput, fmtTime, greeting, plural } from '../lib/util.js';
import ActiveRoomCard from '../components/ActiveRoomCard.jsx';
import AudioVisualizer from '../components/AudioVisualizer.jsx';
import BrandMark from '../components/BrandMark.jsx';
import Carousel from '../components/Carousel.jsx';
import Cover from '../components/Cover.jsx';
import MoodGrid from '../components/MoodGrid.jsx';
import PlaylistCard from '../components/PlaylistCard.jsx';
import SpotlightCard from '../components/SpotlightCard.jsx';
import TiltCard from '../components/TiltCard.jsx';
import SplitText from '../components/reactbits/SplitText.jsx';
import AnimatedContent from '../components/reactbits/AnimatedContent.jsx';
import Magnet from '../components/reactbits/Magnet.jsx';
import { TrackCard } from '../components/Track.jsx';
import { EmptyState, SectionHead } from '../components/ui.jsx';
import WinterScene from '../components/WinterScene.jsx';

function HeroStage({
  featured,
  featuredTracks,
  featuredIndex,
  setFeaturedIndex,
  backCovers,
  current,
  room,
  isPlaying,
  onHover,
}) {
  const app = useApp();
  const live = Boolean(
    featured && current && featured.id === current.id && (room ? room.isPlaying : isPlaying)
  );
  const statusLabel = room ? (room.isPlaying ? 'Live room' : 'Room paused') : live ? 'Playing now' : 'Featured';
  const favorite = featured ? app.storeData.favorites.some((item) => item.id === featured.id) : false;
  const total = featuredTracks.length;

  const step = (direction) => {
    if (total < 2) return;
    setFeaturedIndex((index) => (index + direction + total) % total);
  };

  const openNowPlaying = () => {
    if (!featured) return;
    if (!current || current.id !== featured.id) app.playTrack(featured, featuredTracks);
    app.openNowPlaying();
  };

  return (
    <SpotlightCard
      className="hero-stage"
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
    >
      <div className="hero-stage-backdrop" aria-hidden="true">
        {featured ? <Cover track={featured} size="fill" /> : null}
      </div>
      {app.storeData.winterTheme && <WinterScene />}
      <div className="hero-stage-top">
        <span className="hero-now-tag">
          <span className={`live-dot ${live || (room && room.isPlaying) ? '' : 'is-idle'}`} />
          {statusLabel}
        </span>
        <div className="hero-stage-nav">
          {total > 1 ? (
            <>
              <button type="button" className="hero-nav-btn" aria-label="Previous featured track" onClick={() => step(-1)}>
                <ArrowLeft size={15} />
              </button>
              <span className="hero-stage-count">
                {String(featuredIndex + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
              </span>
              <button type="button" className="hero-nav-btn" aria-label="Next featured track" onClick={() => step(1)}>
                <ArrowRight size={15} />
              </button>
            </>
          ) : (
            <span className="hero-now-note">No drift. Just music.</span>
          )}
        </div>
      </div>

      <div className="hero-stage-body">
        <div className="hero-art-stack">
          {backCovers[1] ? (
            <div className="hero-back-cover hero-back-cover-2" aria-hidden="true">
              <Cover track={backCovers[1]} size="card" />
            </div>
          ) : null}
          {backCovers[0] ? (
            <div className="hero-back-cover hero-back-cover-1" aria-hidden="true">
              <Cover track={backCovers[0]} size="card" />
            </div>
          ) : null}
          <TiltCard className="hero-art-tilt" maxTilt={9} hoverScale={1.015}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={featured?.id || 'idle'}
                className="hero-art-main"
                initial={{ opacity: 0, scale: 0.94, rotate: -2 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                exit={{ opacity: 0, scale: 0.96, rotate: 2 }}
                transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              >
                {featured ? (
                  <Cover track={featured} size="fill" />
                ) : (
                  <div className="hero-vinyl">
                    <span className="hero-vinyl-rings" />
                    <BrandMark className="brand-mark-lg" />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
            {featured ? (
              <div className="hero-art-actions" data-no-tilt>
                <button
                  type="button"
                  className="hero-art-play"
                  onClick={() => app.playOrToggle(featured, featuredTracks)}
                  aria-label={`${live ? 'Pause' : 'Play'} ${featured.title}`}
                >
                  {live ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
                </button>
                <div className="hero-art-quick">
                  <button
                    type="button"
                    aria-label="Add to queue"
                    title="Add to queue"
                    onClick={() => app.addToQueue(featured)}
                  >
                    <Plus size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label={favorite ? 'Remove from liked songs' : 'Like this song'}
                    title={favorite ? 'Remove from liked songs' : 'Like this song'}
                    className={favorite ? 'is-active' : ''}
                    onClick={() => app.toggleFavorite(featured)}
                  >
                    <Heart size={16} fill={favorite ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    aria-label="Open now playing"
                    title="Open now playing"
                    onClick={openNowPlaying}
                  >
                    <Maximize2 size={16} />
                  </button>
                </div>
              </div>
            ) : null}
          </TiltCard>
        </div>

        <div className="hero-track-panel">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={featured?.id || 'idle-copy'}
              className="hero-track-copy"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22 }}
            >
              <span className="hero-track-kicker">
                {featured ? (live ? 'Now playing' : 'Pick up where you left off') : 'Your listening space'}
              </span>
              <h2 title={featured?.title || 'Same vibe. Same moment.'}>
                {featured ? featured.title : 'Same vibe. Same moment.'}
              </h2>
              <p>
                {featured
                  ? `${featured.author || 'YouTube'}${featured.durationSec ? ` · ${fmtTime(featured.durationSec)}` : ''}`
                  : 'Create a room, share the code, and every device lands on the same second.'}
              </p>
            </motion.div>
          </AnimatePresence>

          <div className="hero-viz-row">
            <AudioVisualizer className="hero-viz" bars={36} height={42} active={live} />
            <span className="hero-viz-label">{live ? 'Audio' : 'Ready'}</span>
          </div>

          {featured ? (
            <div className="hero-track-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => app.playOrToggle(featured, featuredTracks)}
              >
                {live ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
                {live ? 'Pause' : 'Play now'}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => app.addToQueue(featured)}>
                <Plus size={15} /> Queue
              </button>
              {featured.author ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => app.navigate('search', { query: featured.author })}
                >
                  <UserRound size={15} /> Artist
                </button>
              ) : null}
              <button type="button" className="btn btn-ghost btn-sm" onClick={openNowPlaying}>
                <Maximize2 size={15} /> Expand
              </button>
            </div>
          ) : (
            <div className="hero-steps">
              <span>01 Create</span>
              <span>02 Share</span>
              <span>03 Play</span>
            </div>
          )}

          {total > 1 ? (
            <div className="hero-dots" role="tablist" aria-label="Featured tracks">
              {featuredTracks.map((track, index) => (
                <button
                  key={track.id}
                  type="button"
                  role="tab"
                  aria-selected={index === featuredIndex}
                  aria-label={`Show ${track.title}`}
                  className={`hero-dot ${index === featuredIndex ? 'is-active' : ''}`}
                  onClick={() => setFeaturedIndex(index)}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </SpotlightCard>
  );
}

export default function HomePage() {
  const app = useApp();
  const reduced = useReducedMotion();
  const { storeData, room, navigate } = app;
  const winter = storeData.winterTheme;
  const today = new Date();
  const year = today.getFullYear() + Number(today.getMonth() === 11);
  const history = storeData.history.slice(0, 10);
  const favorites = storeData.favorites.slice(0, 10);
  const playlists = storeData.playlists.slice(0, 6);
  const current = room ? room.currentTrack : app.playerState.track;
  const isPlaying = room ? Boolean(room.isPlaying) : app.playerState.playing;

  const featuredTracks = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const track of [current, ...history, ...favorites]) {
      if (!track?.id || seen.has(track.id)) continue;
      seen.add(track.id);
      out.push(track);
      if (out.length >= 6) break;
    }
    return out;
  }, [current, history, favorites]);

  const [featuredIndex, setFeaturedIndex] = useState(0);
  const [heroHover, setHeroHover] = useState(false);

  useEffect(() => {
    if (!featuredTracks.length) {
      setFeaturedIndex(0);
      return;
    }
    if (current?.id) {
      const index = featuredTracks.findIndex((track) => track.id === current.id);
      if (index >= 0) {
        setFeaturedIndex(index);
        return;
      }
    }
    setFeaturedIndex((index) => Math.min(index, featuredTracks.length - 1));
  }, [current?.id, featuredTracks.length]);

  useEffect(() => {
    if (reduced || heroHover || featuredTracks.length < 2) return undefined;
    const timer = window.setInterval(() => {
      setFeaturedIndex((index) => (index + 1) % featuredTracks.length);
    }, 9000);
    return () => window.clearInterval(timer);
  }, [reduced, heroHover, featuredTracks.length]);

  const featured = featuredTracks[featuredIndex] || null;
  const backCovers = featuredTracks.filter((track) => track.id !== featured?.id).slice(0, 2);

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
      <section className="hero hero-v2">
        <div className="hero-copy">
          <span className="eyebrow">
            {winter && !room ? <Snowflake size={15} aria-hidden="true" /> : <span className="live-dot" />}
            {room ? `Room ${room.code} is live` : winter ? `Winter sessions · ${year}` : 'Synchronized listening'}
          </span>
          <h1 className="hero-title">
            <SplitText tag="span" text={winter ? 'New year.' : 'Same vibe.'} className="hero-title-line" delay={0.03} />
            <SplitText
              tag="span"
              text={winter ? 'Same vibe.' : 'Same moment.'}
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
              <span className="live-dot is-idle" /> No account needed
            </span>
          </div>
        </div>

        <div className="hero-visual">
          <HeroStage
            featured={featured}
            featuredTracks={featuredTracks}
            featuredIndex={featuredIndex}
            setFeaturedIndex={setFeaturedIndex}
            backCovers={backCovers}
            current={current}
            room={room}
            isPlaying={isPlaying}
            onHover={setHeroHover}
          />
        </div>
      </section>

      <AnimatedContent>
        <ActiveRoomCard onJoinFocus={focusJoin} />
      </AnimatedContent>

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
