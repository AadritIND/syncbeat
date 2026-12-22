/**
 * Base URL of the syncBeat web relay (Cloudflare Worker).
 * It answers YouTube search, suggestions and audio streams for the browser.
 */
export const API_BASE = 'https://syncbeat-web.aadritchandravanci23.workers.dev';

// On the deployed site the audio relay runs beside the app (Vercel function),
// so streams use a same-origin path. Local previews use the Cloudflare relay.
export const STREAM_BASE =
  typeof location !== 'undefined' && /(^|\.)vercel\.app$/i.test(location.hostname) ? '' : API_BASE;
