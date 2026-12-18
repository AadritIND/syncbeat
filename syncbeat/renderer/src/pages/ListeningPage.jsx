import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  Clock,
  Flame,
  Headphones,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { formatMinutes, loadListening, statsFor, vibeFor } from '../lib/listening.js';
import { avatarColor, initials, plural } from '../lib/util.js';
import CountUp from '../components/reactbits/CountUp.jsx';
import Cover from '../components/Cover.jsx';
import { TrackRow } from '../components/Track.jsx';
import { EmptyState, IconButton, SectionHead } from '../components/ui.jsx';

const SCOPES = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: '7 days' },
  { value: 'month', label: 'This month' },
  { value: '30d', label: '30 days' },
];

function hourBuckets(stats) {
  const labels = ['12a', '3a', '6a', '9a', '12p', '3p', '6p', '9p'];
  return labels.map((label, index) => {
    let ms = 0;
    for (let hour = index * 3; hour < index * 3 + 3; hour += 1) ms += stats.hours[hour] || 0;
    return { key: `bucket-${index}`, label, fullLabel: label, ms };
  });
}

function dayBuckets(stats) {
  const rows = [...stats.days].reverse();
  const every = rows.length > 16 ? 5 : rows.length > 9 ? 3 : rows.length > 6 ? 2 : 1;
  return rows.map((row, index) => ({
    key: row.key,
    label: row.label,
    fullLabel: row.label,
    ms: row.ms,
    plays: row.plays,
    showLabel: index % every === 0 || index === rows.length - 1,
  }));
}

function TrendChart({ stats, scope }) {
  const [activeIndex, setActiveIndex] = useState(null);
  const rows = scope === 'today' ? hourBuckets(stats) : dayBuckets(stats);
  const max = Math.max(...rows.map((row) => row.ms), 1);
  const activeRow = activeIndex != null ? rows[activeIndex] : null;

  if (!stats.totalMs) {
    return (
      <EmptyState
        icon={BarChart3}
        title="No listening history for this range yet"
        text="Press play and your listening time, top artists, and daily trends will show up here."
      />
    );
  }

  return (
    <div
      className={`trend-chart ${scope === 'today' ? 'is-hours' : 'is-days'}`}
      role="group"
      aria-label="Listening time over time"
      onPointerLeave={() => setActiveIndex(null)}
    >
      <div className="chart-readout" aria-live="polite">
        {activeRow ? (
          <>
            <b>{activeRow.fullLabel}</b>
            <span>{formatMinutes(activeRow.ms, { compact: true })}</span>
            {activeRow.plays != null ? <small>{plural(activeRow.plays, 'play')}</small> : null}
          </>
        ) : (
          <span className="chart-readout-hint">Hover or focus a bar for details</span>
        )}
      </div>
      <div className="chart-grid-lines" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
      </div>
      <div className="chart-bars">
        {rows.map((row, index) => {
          const percent = Math.max(2, (row.ms / max) * 100);
          const title = `${row.fullLabel}: ${formatMinutes(row.ms, { compact: true })}${
            row.plays != null ? ` · ${plural(row.plays, 'play')}` : ''
          }`;
          return (
            <div
              className={`chart-col ${activeIndex === index ? 'is-active' : ''}`.trim()}
              key={row.key}
              title={title}
              tabIndex={0}
              aria-label={title}
              onPointerEnter={() => setActiveIndex(index)}
              onFocus={() => setActiveIndex(index)}
              onBlur={() => setActiveIndex((value) => (value === index ? null : value))}
            >
              {activeIndex === index ? (
                <span className="chart-tip" aria-hidden="true">
                  {formatMinutes(row.ms, { compact: true })}
                  {row.plays != null ? ` · ${plural(row.plays, 'play')}` : ''}
                </span>
              ) : null}
              <div className="chart-bar-track">
                <motion.div
                  className="chart-bar-fill"
                  initial={{ height: 0 }}
                  animate={{ height: `${percent}%` }}
                  transition={{ duration: 0.55, delay: Math.min(index * 0.015, 0.25), ease: [0.22, 1, 0.36, 1] }}
                />
              </div>
              {scope === 'today' || row.showLabel ? (
                <span className="chart-label">{row.label}</span>
              ) : (
                <span className="chart-label is-empty" aria-hidden="true">
                  ·
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StatCardsSkeleton() {
  return (
    <div className="stat-cards" aria-hidden="true">
      {Array.from({ length: 4 }).map((_, index) => (
        <div className="stat-card" key={index}>
          <span className="skeleton skeleton-line" style={{ width: '42%' }} />
          <span className="skeleton skeleton-big" style={{ width: '58%' }} />
          <span className="skeleton skeleton-line short" style={{ width: '68%' }} />
        </div>
      ))}
    </div>
  );
}

export default function ListeningPage() {
  const app = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [scope, setScope] = useState('month');

  const refresh = async () => {
    setLoading(true);
    try {
      const next = await loadListening(app.api, app.store);
      setData(next);
    } catch {
      setData(app.storeData.listening);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    loadListening(app.api, app.store)
      .then((next) => {
        if (!active) return;
        setData(next);
      })
      .catch(() => active && setData(app.storeData.listening))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stats = useMemo(() => (data ? statsFor(data, scope) : null), [data, scope]);
  const vibes = useMemo(
    () => (stats ? vibeFor(stats, app.storeData.name) : []),
    [stats, app.storeData.name]
  );
  const history = app.storeData.history;

  const minutes = stats ? Math.round(stats.totalMs / 60000) : 0;
  const hoursValue = minutes / 60;

  return (
    <div className="page stats-page">
      <header className="page-head stats-head">
        <div>
          <span className="eyebrow">
            <Sparkles size={14} /> Listening Stats
          </span>
          <h1>
            Listening <em>Stats</em>
          </h1>
          <p>{vibes.join(' ')}</p>
        </div>
        <div className="stats-tools">
          <div className="segmented stats-scope" role="tablist" aria-label="Listening stats range">
            {SCOPES.map((option) => (
              <button
                key={option.value}
                type="button"
                role="tab"
                aria-selected={scope === option.value}
                className={`seg ${scope === option.value ? 'is-active' : ''}`}
                data-receipt-scope={option.value}
                onClick={() => setScope(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <IconButton label="Refresh Listening Stats" onClick={refresh} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'spin' : ''} />
          </IconButton>
        </div>
      </header>

      {loading || !stats ? (
        <StatCardsSkeleton />
      ) : (
        <motion.div
          key={scope}
          className="stats-scope-body"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="stat-cards">
            <article className="stat-card stat-card-time">
              <span className="stat-kicker">Time in the mix</span>
              <strong className="stat-number">
                {minutes >= 60 ? (
                  <CountUp
                    key={`time-${scope}`}
                    to={Number(hoursValue.toFixed(1))}
                    decimals={hoursValue < 100 ? 1 : 0}
                    suffix=" h"
                    duration={1.4}
                  />
                ) : (
                  <CountUp key={`time-${scope}`} to={minutes} suffix=" min" duration={1.4} />
                )}
              </strong>
              <small>{stats.avgMinutes ? `${stats.avgMinutes} min / active day` : 'No listening yet'}</small>
            </article>
            <article className="stat-card">
              <span className="stat-kicker">Songs caught</span>
              <strong className="stat-number">
                <CountUp key={`plays-${scope}`} to={stats.plays} duration={1.2} />
              </strong>
              <small>{stats.uniqueSongs} unique {stats.uniqueSongs === 1 ? 'track' : 'tracks'}</small>
            </article>
            <article className="stat-card">
              <span className="stat-kicker">Artists in rotation</span>
              <strong className="stat-number">
                <CountUp key={`artists-${scope}`} to={stats.uniqueArtists} duration={1.2} />
              </strong>
              <small>{stats.plays ? `${stats.repeatRate.toFixed(1)}x repeat rate` : 'Nothing on repeat yet'}</small>
            </article>
            <article className="stat-card">
              <span className="stat-kicker">Peak aux hours</span>
              <strong className="stat-number stat-number-text">{stats.totalMs ? stats.peakWindow : '—'}</strong>
              <small>{stats.totalMs ? `${formatMinutes(stats.peakMs)} in the hot seat` : 'Nothing on the clock'}</small>
            </article>
          </div>

          <div className="stats-layout">
            <section className="panel trend-panel">
              <div className="panel-head">
                <div>
                  <span className="panel-kicker">{scope === 'today' ? 'Today by hour' : 'Day by day'}</span>
                  <h2>Listening trend</h2>
                </div>
                <span className="panel-note">{formatMinutes(stats.totalMs, { compact: true })} total</span>
              </div>
              <TrendChart stats={stats} scope={scope} />
              <div className="stat-pills">
                <span className="stat-pill">
                  <Flame size={13} /> {plural(stats.streak, 'day')} streak
                </span>
                <span className="stat-pill">
                  <TrendingUp size={13} /> {stats.repeatRate.toFixed(1)}x repeat
                </span>
                {stats.busiestDay ? (
                  <span className="stat-pill">
                    <Clock size={13} /> Busiest: {stats.busiestDay.label}
                  </span>
                ) : null}
                <span className="stat-pill">
                  <Headphones size={13} /> {formatMinutes(stats.morningMs)} before noon
                </span>
              </div>
            </section>

            <div className="stats-side">
              <section className="panel">
                <div className="panel-head">
                  <div>
                    <span className="panel-kicker">Most played</span>
                    <h2>Top artists</h2>
                  </div>
                </div>
                {stats.topArtists.length ? (
                  <div className="top-list">
                    {stats.topArtists.map((artist, index) => {
                      const topMs = stats.topArtists[0]?.ms || 1;
                      return (
                        <div className="top-row" key={artist.name}>
                          <span className="top-rank">{String(index + 1).padStart(2, '0')}</span>
                          <span className="top-avatar" style={{ background: avatarColor(artist.name) }}>
                            {initials(artist.name)}
                          </span>
                          <div className="top-copy">
                            <b title={artist.name}>{artist.name}</b>
                            <small>
                              {plural(artist.plays, 'play')} · {formatMinutes(artist.ms, { compact: true })}
                            </small>
                            <span className="top-bar">
                              <i style={{ width: `${Math.max(8, (artist.ms / topMs) * 100)}%` }} />
                            </span>
                          </div>
                          <IconButton
                            label={`Search ${artist.name}`}
                            size="sm"
                            onClick={() => app.navigate('search', { query: artist.name })}
                          >
                            <Search size={14} />
                          </IconButton>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <EmptyState
                    icon={Headphones}
                    title="No artists yet"
                    text="Play a song and the artists you return to show up here."
                  />
                )}
              </section>

              <section className="panel">
                <div className="panel-head">
                  <div>
                    <span className="panel-kicker">On repeat</span>
                    <h2>Top tracks</h2>
                  </div>
                </div>
                {stats.topSongs.length ? (
                  <div className="top-list top-tracks">
                    {stats.topSongs.map((song, index) => {
                      const playable = {
                        id: song.id,
                        title: song.title,
                        author: song.artist,
                        thumbnail: song.thumbnail,
                      };
                      return (
                        <div className="top-row" key={song.id}>
                          <span className="top-rank">{String(index + 1).padStart(2, '0')}</span>
                          <Cover track={playable} size="sm" />
                          <div className="top-copy">
                            <b title={song.title}>{song.title}</b>
                            <small>
                              {song.artist} · {plural(song.plays, 'play')} ·{' '}
                              {formatMinutes(song.ms, { compact: true })}
                            </small>
                          </div>
                          <IconButton
                            label={`Add ${song.title} to queue`}
                            size="sm"
                            onClick={() => app.addToQueue(playable)}
                          >
                            <Plus size={14} />
                          </IconButton>
                          <IconButton
                            label={`Play ${song.title}`}
                            size="sm"
                            onClick={() => app.playTrack(playable)}
                          >
                            <Play size={14} fill="currentColor" />
                          </IconButton>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <EmptyState
                    icon={BarChart3}
                    title="No top tracks yet"
                    text="Your no-skip songs land here once you start listening."
                  />
                )}
              </section>
            </div>
          </div>
        </motion.div>
      )}

      {history.length ? (
        <section className="section">
          <SectionHead
            eyebrow="Listening history"
            title="Recently played"
            action={
              <button type="button" className="link-btn" onClick={() => app.navigate('library')}>
                Open library
              </button>
            }
          />
          <div className="result-list">
            {history.slice(0, 5).map((track, index) => (
              <TrackRow key={track.id} track={track} index={index} list={history} />
            ))}
          </div>
        </section>
      ) : (
        <section className="section">
          <EmptyState
            icon={Search}
            title="Your listening history starts here"
            text="Search for a track and press play. Listening Stats only shows your real activity."
          >
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => app.navigate('search', { focus: true })}
            >
              <Search size={15} /> Find music
            </button>
          </EmptyState>
        </section>
      )}
    </div>
  );
}
