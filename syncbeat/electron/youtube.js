'use strict';

/**
 * YouTube access for syncBeat.
 *
 * Search uses the WEB InnerTube client, stream resolution uses VISIONOS
 * (direct, unciphered URLs that accept byte ranges). Everything runs inside
 * the app, from the listener's own connection.
 */

const INNERTUBE_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const WEB_VERSION = '2.20261203.03.00';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VISIONOS_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 ' +
  '(KHTML, like Gecko) Version/26.0 Safari/605.1.15';

const STREAM_TTL_MS = 2 * 60 * 60 * 1000;
const SEARCH_TTL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;

const streamCache = new Map();
const searchCache = new Map();
const pendingStreams = new Map();

let visitorData = null;
let visitorAt = 0;

function freshVisitor() {
  if (!visitorData || !visitorAt) return null;
  if (Date.now() - visitorAt > 20 * 60 * 1000) return null;
  return visitorData;
}

function rememberVisitor(value) {
  if (typeof value === 'string' && value.length > 0) {
    visitorData = value;
    visitorAt = Date.now();
  }
}

function withTimeout(promise, ms = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return promise(controller.signal).finally(() => clearTimeout(timer));
}

/* ------------------------------------------------------------------ */
/* Text helpers + fuzzy matching                                       */
/* ------------------------------------------------------------------ */

const NOISE = /\b(official|lyrics?|lyric|audio|video|videoclip|music|hd|hq|4k|8k|remaster(?:ed)?|explicit|visuali[sz]er|performance|live|mv|m\/v)\b/gi;

function stripDiacritics(value) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

function normalize(value) {
  return stripDiacritics(String(value || ''))
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(feat|ft|featuring)\b\.?/g, ' ')
    .replace(/\((?:[^)]*)\)|\[[^\]]*\]/g, ' ')
    .replace(NOISE, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(value) {
  return normalize(value).split(' ').filter(Boolean);
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const al = a.length;
  const bl = b.length;
  if (!al) return bl;
  if (!bl) return al;
  let prev = new Array(bl + 1);
  let curr = new Array(bl + 1);
  for (let j = 0; j <= bl; j += 1) prev[j] = j;
  for (let i = 1; i <= al; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= bl; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[bl];
}

function bigrams(value) {
  const out = [];
  for (let i = 0; i < value.length - 1; i += 1) out.push(value.slice(i, i + 2));
  return out;
}

function dice(a, b) {
  if (a.length < 2 || b.length < 2) return 0;
  const pool = new Map();
  for (const g of bigrams(a)) pool.set(g, (pool.get(g) || 0) + 1);
  let hits = 0;
  for (const g of bigrams(b)) {
    const count = pool.get(g) || 0;
    if (count > 0) {
      hits += 1;
      pool.set(g, count - 1);
    }
  }
  return (2 * hits) / (a.length - 1 + (b.length - 1));
}

/** Similarity in [0,1] between two short strings. */
function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const shortest = Math.min(a.length, b.length);
  if (shortest >= 4 && (a.includes(b) || b.includes(a))) {
    const coverage = shortest / Math.max(a.length, b.length);
    return 0.82 + 0.18 * coverage;
  }
  const levRatio = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  const diceScore = dice(a, b);
  const prefix = a.startsWith(b) || b.startsWith(a) ? 0.06 : 0;
  return Math.min(1, Math.max(levRatio, diceScore * 0.96) + prefix);
}

const MATCH_STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'by',
  'my', 'me', 'you', 'song', 'songs', 'music', 'mix', 'playlist', 'best',
  'new', 'top', 'hits', 'all', 'like', 'official', 'video', 'audio', 'lyrics',
  'live', 'feat', 'ft',
]);

/** Query tokens that actually carry meaning for matching. */
function matchTokens(value) {
  const all = tokens(value);
  const meaningful = all.filter(
    (token) => token.length > 1 && !MATCH_STOPWORDS.has(token)
  );
  return meaningful.length ? meaningful : all;
}

/**
 * How well a result answers the query. Rewards covering every meaningful word
 * and punishes results that only catch the easy half of a typo ("... Lights"
 * but not "Blinding"), which is what keeps strobe-light junk out of the list.
 */
function matchDetails(query, track) {
  const queryTokens = matchTokens(query);
  if (!queryTokens.length) return { score: 0, min: 0 };
  const pool = [...tokens(track.title), ...tokens(track.author)];
  if (!pool.length) return { score: 0, min: 0 };

  const perToken = [];
  for (const qt of queryTokens) {
    let best = 0;
    for (const candidate of pool) {
      const score = similarity(qt, candidate);
      if (score > best) best = score;
      if (best > 0.97) break;
    }
    perToken.push(best);
  }

  const coverage = perToken.reduce((sum, value) => sum + value, 0) / perToken.length;
  const min = Math.min(...perToken);
  const first = perToken[0] || 0;

  const normalizedTitle = normalize(track.title);
  const normalizedQuery = normalize(query);
  let phrase = 0;
  if (normalizedQuery && normalizedTitle === normalizedQuery) phrase = 0.3;
  else if (normalizedQuery && normalizedTitle.includes(normalizedQuery)) phrase = 0.2;
  else if (normalizedQuery && normalizedTitle.startsWith(normalizedQuery.split(' ')[0])) phrase = 0.05;

  const score = Math.min(1, coverage * (0.62 + 0.38 * first) + phrase);
  return { score, min };
}

function matchScore(query, track) {
  return matchDetails(query, track).score;
}

/* ------------------------------------------------------------------ */
/* InnerTube                                                           */
/* ------------------------------------------------------------------ */

async function innerTubeSearch(query, visitor) {
  const client = {
    clientName: 'WEB',
    clientVersion: WEB_VERSION,
    hl: 'en',
    gl: 'US',
  };
  if (visitor) client.visitorData = visitor;

  const data = await withTimeout(async (signal) => {
    const res = await fetch(
      `https://www.youtube.com/youtubei/v1/search?key=${INNERTUBE_KEY}&prettyPrint=false`,
      {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': BROWSER_UA,
          'X-Youtube-Client-Name': '1',
          'X-Youtube-Client-Version': WEB_VERSION,
          'Accept-Language': 'en-US,en;q=0.9',
        },
        body: JSON.stringify({ context: { client }, query }),
      }
    );
    if (!res.ok) throw new Error(`YouTube search failed (HTTP ${res.status})`);
    return res.json();
  });

  rememberVisitor(data?.responseContext?.visitorData);

  const renderers = [];
  walk(data, (node) => {
    if (node.videoRenderer) renderers.push(node.videoRenderer);
    // The mobile/VR clients return compact rows instead of full video cards.
    else if (node.compactVideoRenderer) renderers.push(node.compactVideoRenderer);
  });

  let corrected = null;
  walk(data, (node) => {
    if (node.showingResultsForRenderer?.correctedQuery?.runs) {
      corrected = node.showingResultsForRenderer.correctedQuery.runs
        .map((run) => run.text || '')
        .join('')
        .trim();
    } else if (!corrected && node.didYouMeanRenderer?.correctedQuery?.runs) {
      corrected = node.didYouMeanRenderer.correctedQuery.runs
        .map((run) => run.text || '')
        .join('')
        .trim();
    }
  });

  const seen = new Set();
  const results = [];
  for (const item of renderers) {
    const id = item.videoId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    results.push({
      id,
      title: runsText(item.title) || 'Untitled',
      author:
        runsText(item.longBylineText) ||
        runsText(item.shortBylineText) ||
        runsText(item.ownerText) ||
        'YouTube',
      durationSec: parseDuration(durationText(item)),
      thumbnail: thumbnailUrl(item),
      published: runsText(item.publishedTimeText) || '',
    });
    if (results.length >= 24) break;
  }

  return { results, corrected };
}

function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  visit(node);
  for (const value of Object.values(node)) {
    if (value && typeof value === 'object') walk(value, visit);
  }
}

function runsText(node) {
  if (!node || typeof node !== 'object') return '';
  if (Array.isArray(node.runs)) {
    return node.runs.map((run) => run?.text || '').join('').trim();
  }
  if (typeof node.simpleText === 'string') return node.simpleText.trim();
  return '';
}

function durationText(item) {
  const direct = runsText(item.lengthText);
  if (direct) return direct;
  const overlays = item.thumbnailOverlays;
  if (Array.isArray(overlays)) {
    for (const overlay of overlays) {
      const status = overlay?.thumbnailOverlayTimeStatusViewModel;
      const value = status?.text;
      if (typeof value === 'string' && value) return value;
      if (value && typeof value === 'object') {
        const text = value.simpleText || value.content;
        if (typeof text === 'string' && text) return text;
      }
    }
  }
  return '';
}

function thumbnailUrl(item) {
  const list = item?.thumbnail?.thumbnails;
  if (Array.isArray(list) && list.length) {
    const best = list[list.length - 1];
    if (best?.url) return best.url;
  }
  return `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;
}

function parseDuration(text) {
  if (!text || !text.includes(':')) return 0;
  let seconds = 0;
  for (const part of text.split(':')) {
    const value = Number.parseInt(part, 10);
    if (!Number.isFinite(value)) return 0;
    seconds = seconds * 60 + value;
  }
  return seconds;
}

/* ------------------------------------------------------------------ */
/* Suggestions                                                          */
/* ------------------------------------------------------------------ */

async function suggestions(query) {
  const q = String(query || '').trim().slice(0, 100);
  if (!q) return [];
  try {
    const body = await withTimeout(async (signal) => {
      const res = await fetch(
        `https://suggestqueries-clients6.youtube.com/complete/search?client=youtube&ds=yt&hl=en&gl=us&q=${encodeURIComponent(q)}`,
        { signal, headers: { 'User-Agent': BROWSER_UA } }
      );
      if (!res.ok) return '';
      return res.text();
    }, 8000);
    const start = body.indexOf('(');
    const end = body.lastIndexOf(')');
    if (start < 0 || end <= start) return [];
    const parsed = JSON.parse(body.slice(start + 1, end));
    const entries = Array.isArray(parsed?.[1]) ? parsed[1] : [];
    return entries
      .map((entry) => (Array.isArray(entry) ? entry[0] : entry))
      .filter((value) => typeof value === 'string' && value.trim())
      .slice(0, 8);
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Search with typo tolerance                                          */
/* ------------------------------------------------------------------ */

function rank(query, results) {
  const ranked = results.map((track, index) => {
    const ytScore = 1 - Math.min(0.9, index * 0.055);
    const match = matchDetails(query, track);
    // YouTube already handles most spelling mistakes; only let a strong
    // textual match jump ahead of relevance.
    const combined = ytScore * 0.55 + match.score * 0.45;
    return { ...track, _score: combined, _match: match.score, _min: match.min, _yt: ytScore };
  });
  ranked.sort((a, b) => b._score - a._score);
  return ranked;
}

function mergeResults(...groups) {
  const seen = new Set();
  const out = [];
  for (const group of groups) {
    for (const track of group) {
      if (!track || seen.has(track.id)) continue;
      seen.add(track.id);
      out.push(track);
    }
  }
  return out;
}

/**
 * Search YouTube and surface the best possible matches even for misspellings.
 * Returns { results, corrected, suggestion, effectiveQuery }.
 */
async function search(query) {
  const q = String(query || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120);
  if (!q) return { results: [], corrected: null, suggestion: null, effectiveQuery: '' };

  const key = normalize(q);
  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.at < SEARCH_TTL_MS) return cached.value;

  const visitor = freshVisitor();
  const primary = await innerTubeSearch(q, visitor);
  let corrected = primary.corrected && normalize(primary.corrected) !== key ? primary.corrected : null;

  // If YouTube itself corrected the query, we already have the corrected
  // results in the same response. Score against whichever reads better.
  let scored = rank(q, primary.results);

  // A weak match set gets a second opinion from search suggestions
  // ("shape of u" -> "shape of you").
  const best = scored.reduce((max, item) => Math.max(max, item._match), 0);
  let suggestion = null;
  if (best < 0.62 || scored.length < 4) {
    const hints = await suggestions(q);
    let guess = null;
    let guessScore = 0.52;
    for (const hint of hints) {
      const score = similarity(normalize(q), normalize(hint));
      if (score > guessScore) {
        guessScore = score;
        guess = hint;
      }
    }
    if (guess && normalize(guess) !== key) {
      suggestion = guess;
      try {
        const secondary = await innerTubeSearch(guess, visitor);
        corrected = corrected || secondary.corrected || guess;
        scored = rank(q, mergeResults(primary.results, secondary.results));
      } catch {
        /* keep primary results */
      }
    }
  }

  // Also probe the corrected phrasing when YouTube auto-corrected, so the
  // corrected song ranks first when the raw set is noisy.
  if (corrected && !suggestion) {
    try {
      const secondary = await innerTubeSearch(corrected, visitor);
      scored = rank(q, mergeResults(primary.results, secondary.results));
    } catch {
      /* ignore */
    }
  }

  // When we have a set of genuinely strong matches, trim results that only
  // grazed one word of the query. This is what removes strobe-light videos
  // from a "blinding lights" typo search.
  let finalSet = scored;
  const top = scored[0];
  if (top && top._match >= 0.5 && top._min >= 0.6) {
    const filtered = scored.filter((item) => item._min >= 0.6);
    if (filtered.length >= 2) finalSet = filtered;
  }

  const results = finalSet.slice(0, 24).map(({ _score, _match, _min, _yt, ...track }) => track);
  const value = {
    results,
    corrected: corrected && normalize(corrected) !== normalize(suggestion || '') ? corrected : suggestion,
    suggestion,
    effectiveQuery: q,
    confidence: finalSet.length ? Math.round((finalSet[0]._match || 0) * 100) : 0,
  };

  searchCache.set(key, { at: Date.now(), value });
  if (searchCache.size > 120) {
    const oldest = [...searchCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) searchCache.delete(oldest[0]);
  }
  return value;
}

/* ------------------------------------------------------------------ */
/* Autoplay radio                                                      */
/* ------------------------------------------------------------------ */

const RELATED_TTL_MS = 15 * 60 * 1000;
const relatedCache = new Map();

/**
 * Dominant writing system of a title. Autoplay uses it to stay in the same
 * language as the track that seeded the radio: a Devanagari or Hangul title
 * should not pull Latin-script results from the same mix.
 */
const SCRIPT_RANGES = [
  ['devanagari', 0x0900, 0x097f],
  ['bengali', 0x0980, 0x09ff],
  ['gurmukhi', 0x0a00, 0x0a7f],
  ['gujarati', 0x0a80, 0x0aff],
  ['tamil', 0x0b80, 0x0bff],
  ['telugu', 0x0c00, 0x0c7f],
  ['kannada', 0x0c80, 0x0cff],
  ['malayalam', 0x0d00, 0x0d7f],
  ['thai', 0x0e00, 0x0e7f],
  ['arabic', 0x0600, 0x06ff],
  ['hebrew', 0x0590, 0x05ff],
  ['cyrillic', 0x0400, 0x04ff],
  ['greek', 0x0370, 0x03ff],
  ['hangul', 0xac00, 0xd7af],
  ['kana', 0x3040, 0x30ff],
  ['han', 0x4e00, 0x9fff],
];

function scriptOf(value) {
  const text = String(value || '');
  const counts = new Map();
  let latin = 0;
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code < 0x00c0) {
      if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) latin += 1;
      continue;
    }
    const hit = SCRIPT_RANGES.find(([, low, high]) => code >= low && code <= high);
    if (hit) counts.set(hit[0], (counts.get(hit[0]) || 0) + 1);
  }
  let best = null;
  let bestCount = 0;
  for (const [name, count] of counts) {
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  }
  if (best && bestCount >= 2 && bestCount >= latin) return best;
  return latin >= 2 ? 'latin' : 'other';
}

const VARIANT_WORDS =
  /\b(slowed|reverb|sped up|speed up|nightcore|8d|bass boosted|remix|cover|instrumental|karaoke|lyrics|live|acoustic|extended|looped|loop)\b/;

/**
 * True when a candidate is the same song again (cover, remix, slowed version,
 * live take) rather than a different track of the same genre. Autoplay should
 * never fill the queue with these.
 */
function sameSong(seedTitle, candidateTitle) {
  const seed = normalize(seedTitle);
  const candidate = normalize(candidateTitle);
  if (!seed || !candidate) return false;
  if (seed === candidate) return true;
  if (candidate.includes(seed) || seed.includes(candidate)) return true;
  if (VARIANT_WORDS.test(candidate) && similarity(seed, candidate) > 0.55) return true;
  return similarity(seed, candidate) > 0.8;
}

/** InnerTube `next`: the watch-next payload behind every YouTube radio mix. */
async function innerTubeNext(payload) {
  return withTimeout(async (signal) => {
    const res = await fetch(
      `https://www.youtube.com/youtubei/v1/next?key=${INNERTUBE_KEY}&prettyPrint=false`,
      {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': BROWSER_UA,
          'X-Youtube-Client-Name': '1',
          'X-Youtube-Client-Version': WEB_VERSION,
          'Accept-Language': 'en-US,en;q=0.9',
        },
        body: JSON.stringify(payload),
      }
    );
    if (!res.ok) throw new Error(`YouTube radio failed (HTTP ${res.status})`);
    return res.json();
  });
}

function nextTracks(data) {
  const items = [];
  walk(data, (node) => {
    if (node.playlistPanelVideoRenderer) items.push(node.playlistPanelVideoRenderer);
    else if (node.compactVideoRenderer) items.push(node.compactVideoRenderer);
  });

  const seen = new Set();
  const out = [];
  for (const item of items) {
    const id = item?.videoId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      title: runsText(item.title) || 'Untitled',
      author:
        runsText(item.longBylineText) ||
        runsText(item.shortBylineText) ||
        runsText(item.ownerText) ||
        'YouTube',
      durationSec: parseDuration(durationText(item)),
      thumbnail: thumbnailUrl(item),
      published: '',
    });
  }
  return out;
}

/**
 * Tracks that belong beside `videoId`: YouTube's auto-generated mix for that
 * video (same artist, genre, era and language), minus every second version of
 * the seed song itself. The seed's writing system decides which candidates
 * survive, so a Hindi track keeps a Hindi queue.
 */
async function related(videoId, seedTitle = '', { limit = 20 } = {}) {
  const id = String(videoId || '');
  const seed = String(seedTitle || '');
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(id)) return { seedScript: 'other', results: [] };

  const cacheKey = `${id}|${normalize(seed).slice(0, 64)}`;
  const cached = relatedCache.get(cacheKey);
  if (cached && Date.now() - cached.at < RELATED_TTL_MS) return cached.value;

  const context = {
    client: { clientName: 'WEB', clientVersion: WEB_VERSION, hl: 'en', gl: 'US' },
  };

  let mixed = [];
  try {
    mixed = nextTracks(await innerTubeNext({ context, videoId: id, playlistId: `RD${id}` }));
  } catch {
    mixed = [];
  }

  if (mixed.length < 6) {
    try {
      const watchNext = nextTracks(await innerTubeNext({ context, videoId: id }));
      const seen = new Set(mixed.map((track) => track.id));
      for (const track of watchNext) {
        if (!seen.has(track.id)) mixed.push(track);
      }
    } catch {
      /* keep the mix we already have */
    }
  }

  const seedScript = scriptOf(seed);
  const candidates = [];
  const seen = new Set([id]);
  for (const track of mixed) {
    if (!track?.id || seen.has(track.id)) continue;
    seen.add(track.id);
    if (sameSong(seed, track.title)) continue;
    candidates.push(track);
  }

  // Same language first: only fall back to the unfiltered mix when the seed
  // carries no recognisable script (instrumental, emoji-only titles) or the
  // mix genuinely has nothing in that script.
  const sameScript = candidates.filter((track) => scriptOf(track.title) === seedScript);
  const pool =
    seedScript !== 'other' && sameScript.length >= 5 ? sameScript : candidates;

  // One entry per song: mixes often carry the official video and a lyric or
  // live version of the same track a few rows apart.
  const results = [];
  const accepted = [];
  const max = Math.max(1, Math.min(30, limit));
  for (const track of pool) {
    if (accepted.some((other) => sameSong(other.title, track.title))) continue;
    accepted.push(track);
    results.push(track);
    if (results.length >= max) break;
  }

  const value = { seedScript, results };
  relatedCache.set(cacheKey, { at: Date.now(), value });
  if (relatedCache.size > 40) {
    const oldest = [...relatedCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) relatedCache.delete(oldest[0]);
  }
  return value;
}

/* ------------------------------------------------------------------ */
/* Stream resolution                                                    */
/* ------------------------------------------------------------------ */

const PLAYER_CLIENTS = [
  {
    name: 'VISIONOS',
    id: 101,
    version: '1.02',
    userAgent: VISIONOS_UA,
    client: {
      clientName: 'VISIONOS',
      clientVersion: '1.02',
      deviceMake: 'Apple',
      deviceModel: 'RealityDevice17,1',
      userAgent: VISIONOS_UA,
      osName: 'visionOS',
      osVersion: '26.5.23O471',
      hl: 'en',
      gl: 'US',
    },
  },
  {
    name: 'ANDROID_VR',
    id: 28,
    version: '1.65.10',
    userAgent:
      'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    client: {
      clientName: 'ANDROID_VR',
      clientVersion: '1.65.10',
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      androidSdkVersion: 32,
      userAgent:
        'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
      osName: 'Android',
      osVersion: '12L',
      hl: 'en',
      gl: 'US',
    },
  },
];

const PLAYER_TIMEOUT_MS = 8000;

async function playerRequest(client, videoId, visitor) {
  const contextClient = { ...client.client };
  if (visitor) contextClient.visitorData = visitor;

  return withTimeout(async (signal) => {
    const res = await fetch(
      `https://www.youtube.com/youtubei/v1/player?key=${INNERTUBE_KEY}&prettyPrint=false`,
      {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': client.userAgent,
          'X-Youtube-Client-Name': String(client.id),
          'X-Youtube-Client-Version': client.version,
          Origin: 'https://www.youtube.com',
          Referer: `https://www.youtube.com/watch?v=${videoId}`,
        },
        body: JSON.stringify({
          context: { client: contextClient },
          videoId,
          playbackContext: { contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' } },
          contentCheckOk: true,
          racyCheckOk: true,
        }),
      }
    );
    if (!res.ok) throw new Error(`YouTube player failed (HTTP ${res.status})`);
    return res.json();
  }, PLAYER_TIMEOUT_MS);
}

async function mintVisitor() {
  try {
    const html = await withTimeout(async (signal) => {
      const res = await fetch('https://www.youtube.com/', {
        signal,
        headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' },
      });
      if (!res.ok) return '';
      return res.text();
    }, 8000);
    const match =
      html.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/) || html.match(/"visitorData"\s*:\s*"([^"]+)"/);
    if (match?.[1]) {
      rememberVisitor(match[1]);
      return match[1];
    }
  } catch {
    /* ignore */
  }
  return null;
}

async function resolveAudio(videoId, { force = false } = {}) {
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) throw new Error('Invalid video id');

  const cached = streamCache.get(videoId);
  if (!force && cached && cached.expiresAt > Date.now()) return cached;

  if (!force && pendingStreams.has(videoId)) return pendingStreams.get(videoId);
  const task = resolveAudioFresh(videoId, { force });
  if (!force) {
    pendingStreams.set(videoId, task);
    task.then(
      () => pendingStreams.delete(videoId),
      () => pendingStreams.delete(videoId)
    );
  }
  return task;
}

const BROWSER_CACHE_KEY = 'syncbeat:streams:v1';
let streamCacheListener = null;

function browserCacheAvailable() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function readBrowserCache() {
  if (!browserCacheAvailable()) return;
  try {
    const raw = JSON.parse(window.localStorage.getItem(BROWSER_CACHE_KEY) || '[]');
    if (!Array.isArray(raw)) return;
    const now = Date.now();
    for (const item of raw) {
      if (!Array.isArray(item)) continue;
      const [id, entry] = item;
      if (!/^[a-zA-Z0-9_-]{6,20}$/.test(String(id)) || !entry?.url) continue;
      if (!(Number(entry.expiresAt) > now + 60000)) continue;
      streamCache.set(String(id), {
        url: String(entry.url),
        mimeType: String(entry.mimeType || 'audio/mp4'),
        expiresAt: Number(entry.expiresAt),
        contentLength: Number(entry.contentLength) || 0,
      });
    }
  } catch {
    /* storage unavailable */
  }
}

function persistStreamCache() {
  if (browserCacheAvailable()) {
    try {
      const now = Date.now();
      const list = [...streamCache.entries()].filter(([, entry]) => entry.expiresAt > now + 60000);
      window.localStorage.setItem(BROWSER_CACHE_KEY, JSON.stringify(list.slice(-60)));
    } catch {
      /* storage unavailable */
    }
  }
  try {
    streamCacheListener?.();
  } catch {
    /* ignore listener errors */
  }
}

function importStreamCache(entries) {
  if (!Array.isArray(entries)) return;
  const now = Date.now();
  for (const item of entries) {
    if (!Array.isArray(item)) continue;
    const [id, entry] = item;
    if (!/^[a-zA-Z0-9_-]{6,20}$/.test(String(id)) || !entry?.url) continue;
    if (!(Number(entry.expiresAt) > now + 60000)) continue;
    streamCache.set(String(id), {
      url: String(entry.url),
      mimeType: String(entry.mimeType || 'audio/mp4'),
      expiresAt: Number(entry.expiresAt),
      contentLength: Number(entry.contentLength) || 0,
    });
  }
}

function exportStreamCache() {
  const now = Date.now();
  return [...streamCache.entries()].filter(([, entry]) => entry.expiresAt > now + 60000);
}

function setStreamCacheListener(listener) {
  streamCacheListener = typeof listener === 'function' ? listener : null;
}

readBrowserCache();

let warmTask = null;

/** Fetch a visitor token in the background so the first song resolves fast. */
function warmUp() {
  if (freshVisitor()) return Promise.resolve(visitorData);
  if (!warmTask) {
    warmTask = mintVisitor().finally(() => {
      warmTask = null;
    });
  }
  return warmTask;
}

async function resolveAudioFresh(videoId, { force = false } = {}) {
  const cached = streamCache.get(videoId);
  if (!force && cached && cached.expiresAt > Date.now()) return cached;

  let visitor = freshVisitor();
  if (!visitor && warmTask) {
    try {
      visitor = (await warmTask) || freshVisitor();
    } catch {
      visitor = freshVisitor();
    }
  }
  let lastError = null;

  for (let round = 0; round < 2; round += 1) {
    for (const client of PLAYER_CLIENTS) {
      let data;
      try {
        data = await playerRequest(client, videoId, visitor || '');
      } catch (error) {
        lastError = error;
        continue;
      }

      const status = data?.playabilityStatus?.status;
      if (status === 'OK') {
        const nextVisitor = data?.responseContext?.visitorData;
        if (typeof nextVisitor === 'string' && nextVisitor) rememberVisitor(nextVisitor);

        const formats = [];
        for (const key of ['adaptiveFormats', 'formats']) {
          const list = data?.streamingData?.[key];
          if (Array.isArray(list)) formats.push(...list);
        }
        const audio = formats.filter(
          (format) =>
            typeof format?.mimeType === 'string' &&
            format.mimeType.startsWith('audio/') &&
            typeof format.url === 'string'
        );
        if (audio.length) {
          const mp4 = audio.filter((format) => format.mimeType.startsWith('audio/mp4'));
          const pool = mp4.length ? mp4 : audio;
          pool.sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
          const chosen = pool[0];
          const entry = {
            url: chosen.url,
            mimeType: String(chosen.mimeType).split(';')[0].trim(),
            expiresAt: Date.now() + STREAM_TTL_MS,
            contentLength: Number(chosen.contentLength) || 0,
          };
          streamCache.set(videoId, entry);
          if (streamCache.size > 80) {
            const oldest = [...streamCache.entries()].sort((a, b) => a[1].expiresAt - b[1].expiresAt)[0];
            if (oldest) streamCache.delete(oldest[0]);
          }
          persistStreamCache();
          return entry;
        }
        lastError = new Error('No playable audio stream found');
        continue;
      }

      const reason = String(data?.playabilityStatus?.reason || '');
      lastError = new Error(reason ? `Video unavailable: ${reason}` : 'Video unavailable');
      // A cached visitor can go stale (for example after a network or IP
      // change). Do not retry the other clients with it: get a fresh visitor
      // first so the next round succeeds quickly.
      if (round === 0 && /sign in|not a bot|login required/i.test(reason)) break;
    }

    if (round === 0) {
      const minted = await mintVisitor();
      if (!minted) break;
      visitor = minted;
    }
  }

  throw lastError || new Error('Video unavailable');
}

function forgetStream(videoId) {
  streamCache.delete(videoId);
  persistStreamCache();
}

/** A still-valid resolved stream, without starting a network request. */
function peekStream(videoId) {
  const cached = streamCache.get(videoId);
  return cached && cached.expiresAt > Date.now() ? cached : null;
}

module.exports = {
  search,
  suggestions,
  related,
  resolveAudio,
  forgetStream,
  peekStream,
  warmUp,
  importStreamCache,
  exportStreamCache,
  setStreamCacheListener,
  // exported for diagnostics
  _internal: { normalize, similarity, matchScore, rank, scriptOf, sameSong },
};
