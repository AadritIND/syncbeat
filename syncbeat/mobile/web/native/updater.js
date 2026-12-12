/**
 * In-app updates for the Android build.
 *
 * The desktop app uses electron-updater with a YAML feed. Android has no such
 * updater, so this module reads the latest GitHub Release, downloads the APK
 * through the native bridge, and asks the native shell to open the installer.
 * The APK must be signed with the same key as the installed app, which Android
 * checks itself.
 */

import { httpFetch } from './http.js';

const REPO = 'AadritIND/syncbeat';
const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
const APK_NAME = /^syncbeat-android-(\d+\.\d+\.\d+)\.apk$/i;

const FIRST_CHECK_MS = 6000;
const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const RESUME_GAP_MS = 15 * 60 * 1000;

function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(value || '').trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isNewerVersion(candidate, current) {
  const next = parseVersion(candidate);
  const now = parseVersion(current);
  if (!next || !now) return false;
  for (let index = 0; index < 3; index += 1) {
    if (next[index] > now[index]) return true;
    if (next[index] < now[index]) return false;
  }
  return false;
}

function cleanNotes(body) {
  return String(body || '')
    .replace(/\r/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 420);
}

function friendly(error) {
  const message = String(error?.message || error || 'Update failed');
  if (/unable to resolve host|failed to connect|connect timed out|timeout|network|ENOTFOUND|ECONNREFUSED/i.test(message)) {
    return 'No connection to GitHub.';
  }
  if (/HTTP 403|HTTP 429|rate limit/i.test(message)) {
    return 'GitHub is busy. Try again later.';
  }
  return message.split('\n')[0].slice(0, 180);
}

export function createAndroidUpdater({ appVersion, callNative, onChange }) {
  const state = {
    enabled: true,
    status: 'idle', // idle | checking | current | available | downloading | ready | error
    version: '',
    notes: '',
    percent: 0,
    error: '',
    currentVersion: appVersion,
    portable: false,
  };

  let asset = null;
  let checking = false;
  let lastCheck = 0;
  let timer = null;

  function emit(patch) {
    Object.assign(state, patch);
    try {
      onChange({ ...state });
    } catch {
      /* the renderer may not be ready yet */
    }
  }

  async function check() {
    if (checking || state.status === 'downloading' || state.status === 'ready') return { ...state };
    checking = true;
    emit({ status: 'checking', error: '' });
    try {
      const response = await httpFetch(API_URL, {
        headers: { accept: 'application/vnd.github+json' },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const release = await response.json();
      const match = (release?.assets || []).find((item) => APK_NAME.test(String(item?.name || '')));
      if (!match) throw new Error('No Android build in the latest release.');
      const version = APK_NAME.exec(match.name)[1];
      lastCheck = Date.now();
      if (!isNewerVersion(version, appVersion)) {
        asset = null;
        emit({ status: 'current', version: '', notes: '', percent: 0, error: '' });
        return { ...state };
      }
      asset = {
        version,
        url: String(match.browser_download_url || ''),
        size: Number(match.size) || 0,
        notes: cleanNotes(release.body),
      };
      emit({ status: 'available', version, notes: asset.notes, percent: 0, error: '' });
    } catch (error) {
      lastCheck = Date.now();
      emit({ status: 'error', error: friendly(error), percent: 0 });
    } finally {
      checking = false;
    }
    return { ...state };
  }

  async function download() {
    if (state.status === 'downloading' || state.status === 'ready') return { ...state };
    if (!asset) {
      await check();
      if (state.status !== 'available') return { ...state };
    }
    emit({ status: 'downloading', version: asset.version, percent: 0, error: '' });
    try {
      await callNative('updateDownload', { url: asset.url, version: asset.version });
      emit({ status: 'ready', version: asset.version, percent: 100, error: '' });
    } catch (error) {
      emit({ status: 'error', error: friendly(error), percent: 0 });
    }
    return { ...state };
  }

  async function install() {
    if (!asset) return { ...state };
    try {
      await callNative('updateInstall', { version: asset.version });
    } catch (error) {
      emit({ status: 'error', version: asset.version, error: friendly(error) });
    }
    return { ...state };
  }

  async function openDownload() {
    try {
      await callNative('openExternal', { url: RELEASES_URL });
    } catch {
      window.open(RELEASES_URL, '_blank');
    }
    return { ...state };
  }

  function onProgress(event) {
    if (state.status !== 'downloading') return;
    const percent = Math.min(100, Math.max(0, Math.round(Number(event?.percent) || 0)));
    if (percent === state.percent) return;
    emit({ percent });
  }

  function start() {
    emit({ enabled: true });
    setTimeout(() => check(), FIRST_CHECK_MS);
    timer = setInterval(() => check(), CHECK_INTERVAL_MS);
    timer?.unref?.();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastCheck < RESUME_GAP_MS) return;
      check();
    });
  }

  return {
    start,
    check,
    download,
    install,
    openDownload,
    onProgress,
    status: () => ({ ...state }),
  };
}
