'use strict';

/**
 * Update checks for packaged builds.
 *
 * The feed is a static directory holding `latest.yml` plus the NSIS installer
 * and its blockmap (the same files the website serves). electron-builder emits
 * `latest.yml` from the `build.publish` config; see README for the release
 * steps. Portable builds cannot replace themselves, so they are offered the
 * download page instead.
 */

const { app, shell } = require('electron');

const DEFAULT_FEED = 'https://syncbeat-downloads.aadritchandravanci23.workers.dev';
const DOWNLOAD_PAGE = 'https://syncbeatt.vercel.app/#download';
const START_DELAY_MS = 8000;
const CHECK_INTERVAL_MS = 60 * 60 * 1000;

let autoUpdater = null;
let windowRef = () => null;
let timer = null;
let portable = false;
let enabled = false;

const state = {
  status: 'idle', // idle | checking | current | available | downloading | ready | error
  version: '',
  notes: '',
  percent: 0,
  error: '',
  portable: false,
  enabled: false,
};

function snapshot() {
  return { ...state };
}

function publish(patch) {
  Object.assign(state, patch);
  const win = windowRef();
  if (!win || win.isDestroyed()) return;
  win.webContents.send('update:status', snapshot());
}

function notesText(releaseNotes) {
  if (!releaseNotes) return '';
  if (typeof releaseNotes === 'string') {
    return releaseNotes.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400);
  }
  if (Array.isArray(releaseNotes)) {
    return releaseNotes
      .map((entry) => notesText(entry?.note ?? entry))
      .filter(Boolean)
      .join(' ')
      .slice(0, 400);
  }
  return '';
}

function shortError(error) {
  const message = String(error?.message || error || 'Update failed');
  if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|ERR_INTERNET_DISCONNECTED|socket hang up|ECONNREFUSED/i.test(message)) {
    return 'No connection to the update server.';
  }
  if (/404|Cannot find channel|HttpError/i.test(message)) {
    return 'No update feed found at the configured address.';
  }
  if (/sha512|checksum|integrity/i.test(message)) {
    return 'The downloaded file failed its integrity check.';
  }
  return message.split('\n')[0].slice(0, 160);
}

function load() {
  if (autoUpdater) return autoUpdater;
  try {
    const updater = require('electron-updater').autoUpdater;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = true;
    updater.allowPrerelease = false;
    autoUpdater = updater;
  } catch {
    autoUpdater = null;
  }
  return autoUpdater;
}

function bind(updater) {
  updater.on('checking-for-update', () => publish({ status: 'checking', error: '' }));
  updater.on('update-available', (info) => {
    publish({
      status: 'available',
      version: String(info?.version || ''),
      notes: notesText(info?.releaseNotes),
      percent: 0,
      error: '',
    });
  });
  updater.on('update-not-available', () =>
    publish({ status: 'current', version: '', notes: '', percent: 0, error: '' })
  );
  updater.on('download-progress', (progress) =>
    publish({ status: 'downloading', percent: Math.round(Number(progress?.percent) || 0) })
  );
  updater.on('update-downloaded', (info) =>
    publish({
      status: 'ready',
      version: String(info?.version || state.version),
      percent: 100,
      error: '',
    })
  );
  updater.on('error', (error) => publish({ status: 'error', error: shortError(error), percent: 0 }));
}

/**
 * Called once the main window exists. Everything stays inert in dev runs unless
 * SYNCBEAT_UPDATE_URL points at a feed, so development never nags or crashes.
 */
function start({ getWindow } = {}) {
  if (getWindow) windowRef = getWindow;
  if (enabled) return snapshot();

  // The Mac build has no update feed yet. Mac users install a new DMG.
  if (process.platform !== 'win32') {
    publish({ status: 'unsupported', enabled: false });
    return snapshot();
  }

  portable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR || process.env.PORTABLE_EXECUTABLE_FILE);
  const override = String(process.env.SYNCBEAT_UPDATE_URL || '').trim();
  const feed = override || DEFAULT_FEED;
  Object.assign(state, { portable });

  const updater = load();
  if (!updater) return snapshot();
  if (!app.isPackaged && !override) return snapshot();

  try {
    if (!app.isPackaged) updater.forceDevUpdateConfig = true;
    updater.setFeedURL({ provider: 'generic', url: feed });
    bind(updater);
  } catch {
    return snapshot();
  }

  enabled = true;
  publish({ enabled: true });

  // Verification hook: show the release popup without publishing a release.
  const fake = String(process.env.SYNCBEAT_FAKE_UPDATE || '').trim();
  if (fake) {
    setTimeout(
      () => publish({ status: 'available', version: fake, notes: 'Update notification preview.' }),
      START_DELAY_MS
    );
    return snapshot();
  }

  setTimeout(() => check(), START_DELAY_MS);
  timer = setInterval(() => check(), CHECK_INTERVAL_MS);
  if (timer.unref) timer.unref();
  return snapshot();
}

async function check() {
  const updater = autoUpdater;
  if (!updater || !enabled || state.status === 'downloading') return snapshot();
  try {
    publish({ status: 'checking', error: '' });
    await updater.checkForUpdates();
  } catch (error) {
    publish({ status: 'error', error: shortError(error), percent: 0 });
  }
  return snapshot();
}

async function download() {
  if (!enabled || !autoUpdater) return snapshot();
  if (portable) {
    await openDownloadPage();
    return snapshot();
  }
  if (state.status === 'downloading' || state.status === 'ready') return snapshot();
  try {
    publish({ status: 'downloading', percent: 0, error: '' });
    await autoUpdater.downloadUpdate();
  } catch (error) {
    publish({ status: 'error', error: shortError(error), percent: 0 });
  }
  return snapshot();
}

function install() {
  if (!enabled || !autoUpdater) return snapshot();
  if (portable) {
    openDownloadPage();
    return snapshot();
  }
  if (state.status !== 'ready') return snapshot();
  setTimeout(() => autoUpdater.quitAndInstall(false, true), 120);
  return snapshot();
}

async function openDownloadPage() {
  await shell.openExternal(DOWNLOAD_PAGE);
  return snapshot();
}

module.exports = {
  start,
  check,
  download,
  install,
  openDownloadPage,
  status: snapshot,
};
