const KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
const WEB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IOS_UA = 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)';
const TV_UA = 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version';
const ANDROID_UA = 'com.google.android.youtube/19.44.38 (Linux; U; Android 14; en_US) gzip';
const CLIENTS = [
  ['VISIONOS', 101, '1.02', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15', { clientName: 'VISIONOS', clientVersion: '1.02', deviceMake: 'Apple', deviceModel: 'RealityDevice17,1', osName: 'visionOS', osVersion: '26.5.23O471' }],
  ['ANDROID_VR', 28, '1.65.10', 'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip', { clientName: 'ANDROID_VR', clientVersion: '1.65.10', deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L' }],
  ['IOS', 5, '20.10.4', IOS_UA, { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2' }],
  ['TVHTML5', 7, '7.20250101.00.00', TV_UA, { clientName: 'TVHTML5', clientVersion: '7.20250101.00.00' }],
  ['ANDROID', 3, '19.44.38', ANDROID_UA, { clientName: 'ANDROID', clientVersion: '19.44.38', androidSdkVersion: 34, osName: 'Android', osVersion: '14' }],
  ['MWEB', 2, '2.20250101.00.00', 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', { clientName: 'MWEB', clientVersion: '2.20250101.00.00' }],
  ['WEB_EMBEDDED_PLAYER', 56, '1.20250101.00.00', WIN, { clientName: 'WEB_EMBEDDED_PLAYER', clientVersion: '1.20250101.00.00' }],
  ['WEB', 1, '2.20250101.00.00', WEB_UA, { clientName: 'WEB', clientVersion: '2.20250101.00.00' }],
];
module.exports = async (req, res) => {
  const out = [];
  let vis = '';
  try {
    const hr = await fetch('https://www.youtube.com/', { headers: { 'User-Agent': WEB_UA, 'Accept-Language': 'en-US,en;q=0.9' } });
    const html = await hr.text();
    const m = html.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/);
    vis = m ? m[1] : '';
    out.push(`home ${hr.status} len=${html.length} visitor=${vis.slice(0, 12)}`);
  } catch (e) { out.push('home ERR ' + e.message); }
  for (const withVisitor of [true, false]) {
    for (const [name, id, ver, ua, c] of CLIENTS) {
      try {
        const client = { ...c, hl: 'en', gl: 'US', userAgent: ua };
        if (withVisitor && vis) client.visitorData = vis;
        const r = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${KEY}&prettyPrint=false`, {
          method: 'POST',
          signal: AbortSignal.timeout(7000),
          headers: { 'Content-Type': 'application/json', 'Accept-Language': 'en-US,en;q=0.9', 'User-Agent': ua, 'X-Youtube-Client-Name': String(id), 'X-Youtube-Client-Version': ver, Origin: 'https://www.youtube.com', Referer: 'https://www.youtube.com/watch?v=JGwWNGJdvx8' },
          body: JSON.stringify({ context: { client }, videoId: 'JGwWNGJdvx8', playbackContext: { contentPlaybackContext: { html5Preference: 'HTML5_PREF_WANTS' } }, contentCheckOk: true, racyCheckOk: true }),
        });
        const text = await r.text();
        let d = {};
        try { d = JSON.parse(text); } catch {}
        const fmts = d.streamingData?.adaptiveFormats || [];
        const audio = fmts.filter((f) => String(f.mimeType || '').startsWith('audio/'));
        out.push(`${withVisitor ? 'V' : '-'} ${name} http=${r.status} ${d.playabilityStatus?.status || text.slice(0, 40)} ${String(d.playabilityStatus?.reason || '').slice(0, 28)} audio=${audio.length} url=${audio.filter((f) => typeof f.url === 'string').length}`);
      } catch (e) { out.push(`${withVisitor ? 'V' : '-'} ${name} ERR ${e.message}`); }
    }
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(out.join('\n'));
};
