// A listener's library stays on the device. The server only supplies public charts.
const styles = [
  ['Punjabi', /punjab|ਪੰਜਾਬ|diljit|karan aujla|sidhu moose|shubh\b|ap dhillon|talwinder|arjan dhillon|gurnam|amrinder|guru randhawa|jass manak|parmish|nimrat khaira/iu],
  ['Hindi', /bollywood|hindi|arijit|pritam|shreya ghoshal|vishal mishra|atif aslam|anirudh ravichander.*hindi|jubin|t-series|saregama|badshah|tamasha|[अ-ह]/iu],
  ['South Indian', /tamil|telugu|malayalam|kannada|anirudh|[க-ஹ]/iu],
  ['Hip-Hop', /hip[- ]?hop|\brap\b|drill|drake|kanye|travis scott|kendrick|eminem|21 savage|seedhe maut|divine|raftaar|central cee|lil \w+/iu],
  ['K-Pop', /k[- ]?pop|blackpink|\bbts\b|stray kids|newjeans|[가-힣]/iu],
  ['R&B', /r&b|soul|weeknd|sza\b|frank ocean|bryson tiller|brent faiyaz/iu],
  ['Electronic', /electronic|edm\b|techno|house music|phonk|avicii|martin garrix|marshmello|alan walker|skrillex/iu],
  ['Rock', /rock|metal|nirvana|linkin park|coldplay|queen\b|metallica|foo fighters|arctic monkeys/iu],
  ['Indie', /indie|alternative|joji|cigarettes after sex|the local train|anuv jain|prateek kuhad/iu],
  ['Latin', /latin|reggaeton|bad bunny|karol g|shakira|rauw alejandro/iu],
  ['Country', /country|morgan wallen|zach bryan|luke combs/iu],
  ['Pop', /\bpop\b|taylor swift|ariana grande|justin bieber|dua lipa|billie eilish|sabrina carpenter|ed sheeran|olivia rodrigo/iu],
];
export const genres = styles.map(([label]) => label);
const clean = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const artist = t => clean(t.author || t.artist).replace(/(vevo| official| topic)$/,'').trim();
export function styleOf(track) {
  if (track.style && track.style !== 'Other') return track.style;
  const text = [track.artist, track.author, track.title, track.genre].join(' ');
  return styles.find(([, pattern]) => pattern.test(text))?.[0] || track.genre || '';
}

export function buildTaste(data, listening) {
  const seeds = new Map();
  function add(track, weight) {
    if (!track?.id || !track.title) return;
    const old = seeds.get(track.id);
    seeds.set(track.id, { track: old?.track || { ...track, author: track.author || track.artist }, weight: (old?.weight || 0) + weight });
  }
  data.history.slice(0, 24).forEach((t, i) => add(t, 10 / (i + 1) ** .55));
  data.favorites.slice(0, 40).forEach(t => add(t, 5));
  data.playlists.slice(0, 8).forEach(p => p.tracks?.slice(0, 12).forEach(t => add(t, 1)));
  const days = listening?.days || {};
  Object.keys(days).sort().reverse().slice(0, 21).forEach((day, i) => {
    for (const t of Object.values(days[day].songs || {})) {
      if (t.ms > 15000) add(t, Math.min(12, t.ms / 60000 + (t.plays || 0) * 2) / Math.sqrt(i + 1));
    }
  });
  return [...seeds.values()].sort((a,b) => b.weight - a.weight).slice(0, 24);
}

export function rankChart(chart, taste, selected = '') {
  const weights = new Map(), artists = new Map();
  for (const { track, weight } of taste) {
    const key = artist(track);
    if (key) artists.set(key, (artists.get(key) || 0) + weight);
    const genre = styleOf(track) || styleOf(chart.find(t => key.length > 2 && artist(t) === key) || {});
    if (genre) weights.set(genre, (weights.get(genre) || 0) + weight);
  }
  const top = [...weights.keys()].sort((a,b) => weights.get(b) - weights.get(a));
  const genres = selected ? [selected] : top.slice(0, 3);
  const matches = chart.filter(t => genres.includes(styleOf(t)) || (!selected && artists.has(artist(t))));
  const pool = matches.length ? matches : (selected ? [] : chart);
  const score = t => (artists.get(artist(t)) || 0) * 2 + (weights.get(styleOf(t)) || 0)
    + (t.country === 'IN' ? 2 : 0) - t.rank * .12 - (t.order || 0) * .08;
  return { label: matches.length ? genres.slice(0,2).join(' · ') : '',
    items: pool.slice().sort((a,b) => score(b) - score(a)).slice(0, 16) };
}

export function makeMix(taste, groups, discovered, offset = 0) {
  const seen = new Set(), names = new Set(), result = [];
  const add = t => {
    const name = clean(t?.title?.split(/[[(|]/)[0]);
    if (!t?.id || !name || seen.has(t.id) || names.has(name)) return;
    seen.add(t.id);
    names.add(name);
    result.push(t);
  };
  const recent = new Set(taste.map(s => s.track.id));
  const rotated = groups.map(group => {
    const fresh = group.filter(t => t?.id && !recent.has(t.id));
    const start = offset % (fresh.length || 1);
    return [...fresh.slice(start), ...fresh.slice(0, start)];
  });
  for (let i = 0; i < 16; i++) {
    for (const group of rotated) add(group[i]);
    add(discovered[i]);
    if (i % 2 === 0) add(taste[i / 2]?.track);
  }
  taste.forEach(entry => add(entry.track));
  return result.slice(0, 18);
}

let cached, pending;
export async function chartData() {
  if (cached && Date.now() - cached.updated < 4 * 3600000) return cached;
  if (pending) return pending;
  pending = fetch('https://syncbeatt.vercel.app/api/discovery', { signal: AbortSignal.timeout(17000) })
    .then(r => { if (!r.ok) throw Error(); return r.json(); })
    .then(value => {
      if (!Array.isArray(value.songs) || !value.songs.length) throw Error();
      cached = value;
      return cached;
    }).finally(() => { pending = null; });
  return pending;
}

const searches = new Map();
export function resolveSong(api, song) {
  const q = song.artist + ' ' + song.title;
  if (searches.has(q)) return searches.get(q);
  const search = api.search(q).then(r => {
    const words = clean(song.title.split(/[(\[]/)[0]).split(' ').filter(Boolean);
    const artists = clean(song.artist).split(' ').filter(w => w.length > 2);
    const match = (r.results || []).find(t => {
      const text = clean(t.title + ' ' + t.author);
      return t.id && words.length && words.every(w => text.includes(w)) &&
        (!artists.length || artists.some(w => text.includes(w))) && !/\b(cover|karaoke|reaction|tutorial)\b/i.test(t.title);
    });
    if (!match) searches.delete(q);
    return match;
  }).catch(() => { searches.delete(q); return null; });
  if (searches.size > 70) searches.delete(searches.keys().next().value);
  searches.set(q, search);
  return search;
}

