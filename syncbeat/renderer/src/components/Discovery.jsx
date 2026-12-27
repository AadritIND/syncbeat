import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, BookmarkPlus, ChevronDown, Disc3, Play, RefreshCw, Search, TrendingUp } from 'lucide-react';
import { useApp } from '../lib/AppContext.jsx';
import { loadListening, dayKey } from '../lib/listening.js';
import { buildTaste, chartData, genres, makeMix, rankChart, resolveSong } from '../lib/discovery.mjs';
import Carousel from './Carousel.jsx';
import Cover from './Cover.jsx';
import { TrackRow } from './Track.jsx';
import WinterScene from './WinterScene.jsx';
import '../styles/discovery.css';

const EMPTY = [];
export default function Discovery() {
  const { store, storeData: data, api, playTrack, navigate, toast } = useApp();
  const [stats, setStats] = useState(null);
  const [chart, setChart] = useState(null);
  const [retry, setRetry] = useState(0);
  const [genre, setGenre] = useState('');
  const [groups, setGroups] = useState([]);
  const [found, setFound] = useState([]);
  const [expanded, setExpanded] = useState(false);
  const [opening, setOpening] = useState(null);
  const [busy, setBusy] = useState(true);
  const [date, setDate] = useState(dayKey());
  useEffect(() => {
    const update = () => { if (!document.hidden) setDate(dayKey()); };
    const timer = setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, []);
  useEffect(() => {
    let alive = true;
    loadListening(api, store).then(value => { if (alive) setStats(value); });
    chartData().then(value => { if (alive) setChart(value); }).catch(() => { if (alive) setChart(false); });
    return () => { alive = false; };
  }, [api, store, retry, date]);

  const taste = useMemo(() => buildTaste(data, stats || data.listening), [stats, data.history, data.favorites, data.playlists]);
  const ranked = useMemo(() => rankChart(chart?.songs || EMPTY, taste, genre), [chart, taste, genre]);
  const seedKey = taste.slice(0, 2).map(s => s.track.id).join(',');
  const offset = Number(date.slice(-2)) + retry * 3;

  useEffect(() => {
    let alive = true;
    setBusy(true);
    setGroups([]);
    const seeds = taste.slice(0, 2);
    const requests = seeds.map(({ track }) => api.autoplay.related(track.id, track.title));
    if (!seeds.length) requests.push(api.search('India trending songs official music video'));
    Promise.allSettled(requests).then(results => {
      if (!alive) return;
      setGroups(results.map(r => (r.value?.results || []).filter(t => !t.durationSec || t.durationSec < 720)));
      setBusy(false);
    });
    return () => { alive = false; };
  }, [seedKey, retry, date, api]);

  useEffect(() => {
    let alive = true;
    setFound([]);
    if (!ranked.items.length) return;
    // Limit auto-lookups. Remaining chart entries are resolved only on tap.
    const pool = ranked.items.slice(0, 8);
    const picks = pool.slice(offset % pool.length).concat(pool.slice(0, offset % pool.length));
    const timer = setTimeout(async () => {
      for (const song of picks.slice(0, 3)) {
        if (!alive) return;
        const hit = await resolveSong(api, song);
        if (hit && alive) setFound(list => [...list, hit]);
      }
    }, 500);
    return () => { alive = false; clearTimeout(timer); };
  }, [api, ranked, offset]);
  const mix = useMemo(() => makeMix(taste, groups, found, offset), [taste, groups, found, offset]);
  const lead = taste[0]?.track;
  const title = lead?.author || lead?.title;
  const save = () => {
    const list = store.createPlaylist('Recommended · ' + date);
    store.set({ playlists: store.data.playlists.map(p => p.id === list.id ? { ...p, tracks: [...mix] } : p) });
    toast('Saved to your playlists');
  };
  const open = async song => {
    if (opening) return;
    setOpening(song);
    const hit = await resolveSong(api, song);
    setOpening(null);
    if (hit) playTrack(hit, [hit, ...mix.filter(t => t.id !== hit.id)]);
    else navigate('search', { query: song.artist + ' ' + song.title });
  };

  useEffect(() => {
    if (!api.dailyPicks || !data.dailyPicks) return;
    const picks = mix.map(t => ({ title: t.title, artist: t.author }));
    api.dailyPicks.update({ picks: picks.slice(0, 15), genre: ranked.label }).catch(() => {});
  }, [api, data.dailyPicks, mix, ranked.label, found]);

  return <div className="discovery">
    <section className="mix-cover" aria-label="Recommended Playlist">
      {data.winterTheme && <WinterScene />}
      <div className="mix-copy">
        <span className="mix-overline"><Disc3 size={15}/> {lead ? 'Made for you' : 'Daily discovery'} · {new Date().toLocaleDateString('en', { day:'numeric', month:'short' })}</span>
        <h1>Recommended<br/><em>Playlist</em></h1>
        <p>{title ? 'Inspired by ' + title + ' and your recent listens.' : 'A starter mix that adapts as you play and like songs.'}</p>
        <div className="mix-actions">
          {mix.length ? <>
            <button className="btn" type="button" onClick={() => playTrack(mix[0], mix)}><Play size={15} fill="currentColor"/> Play mix</button>
            <button aria-label="Save recommended playlist" title="Save playlist" onClick={save}><BookmarkPlus size={19}/></button>
          </> : <button className="btn" onClick={() => navigate('search', {focus:true})}><Search size={16}/> Find music</button>}
          <button aria-label="Refresh recommendations" title="Refresh recommendations" onClick={() => { setRetry(n => n + 1); setExpanded(false); }}><RefreshCw size={17}/></button>
        </div>
      </div>
      <div className="mix-art" aria-hidden="true">
        <div className="mix-record" />
        <div className="mix-sleeve">
          {mix.length ? <Cover track={mix[0]} size="xl"/> : <Disc3 size={62}/>}
          <span>SB / {date.slice(-2)}</span>
        </div>
      </div>
    </section>
    {mix.length > 0 && <section className="mix-queue" aria-label="Playlist tracks">
      {mix.slice(0, expanded ? mix.length : 3).map((track,index) => <TrackRow key={track.id} track={track} index={index} list={mix}/>)}
      {mix.length > 3 && <button className="link-btn" onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Show less' : 'Show all ' + mix.length + ' songs'} <ChevronDown size={15}/></button>}
    </section>}
    {!mix.length && <p className="mix-message" role="status">{busy ? 'Finding tracks for your mix…' : 'Play or like a song to start a mix. You can also refresh when you’re back online.'}</p>}
    <section className="chart-section">
      <div className="chart-head">
        <div><span className="eyebrow"><TrendingUp size={14}/> Apple Music · Most played</span>
          <h2>{ranked.label ? 'Viral in Your Genres' : 'On the charts'}</h2>
          <p>{ranked.label || 'India, US & UK'} · {chart ? 'Updated ' + new Date(chart.updated).toLocaleDateString() : 'Daily picks'}</p>
        </div>
        <select aria-label="Chart genre" value={genre} onChange={e => setGenre(e.target.value)}>
          <option value="">For you</option>
          {genres.map(g => <option key={g}>{g}</option>)}
        </select>
      </div>
      {ranked.items.length ? <Carousel ariaLabel="Popular in your genres">
        {ranked.items.map(song => <button key={song.country + song.rank} className="chart-hit" disabled={Boolean(opening)}
          onClick={() => open(song)} title={song.title + ' · ' + song.artist}>
          <div>{song.art && <img src={song.art} loading="lazy" alt=""/>}
            <span>{song.country} #{song.rank}</span><ArrowUpRight size={18}/></div>
          <b>{opening === song ? 'Finding song…' : song.title}</b><small>{song.artist}</small>
        </button>)}
      </Carousel> : <p role="status" className="mix-message">{chart === null ? 'Loading the charts…' : chart ? 'No current chart matches. Try another genre.' : 'Charts are unavailable right now.'}
        {chart === false && <button className="link-btn" onClick={() => { setChart(null); setRetry(n => n + 1); }}>Retry</button>}</p>}
    </section>
  </div>;
}
