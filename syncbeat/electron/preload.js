'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/**
 * The renderer is served from the same loopback origin as the audio proxy,
 * so media URLs, fetch and the Web Audio analyser all stay same-origin.
 * Only narrow, purpose-built calls are exposed here.
 */

let roomUpdateHandler = null;
let roomStatusHandler = null;
let roomNoticeHandler = null;
let roomErrorHandler = null;
let roomPinHandler = null;
let windowStateHandler = null;
let mediaKeyHandler = null;
let updateStatusHandler = null;
let offlineProgressHandler = null;

ipcRenderer.on('room:update', (_event, payload) => roomUpdateHandler?.(payload));
ipcRenderer.on('room:status', (_event, payload) => roomStatusHandler?.(payload));
ipcRenderer.on('room:notice', (_event, payload) => roomNoticeHandler?.(payload));
ipcRenderer.on('room:error', (_event, payload) => roomErrorHandler?.(payload));
ipcRenderer.on('room:pin', (_event, payload) => roomPinHandler?.(payload));
ipcRenderer.on('window:state', (_event, payload) => windowStateHandler?.(payload));
ipcRenderer.on('media:key', (_event, payload) => mediaKeyHandler?.(payload));
ipcRenderer.on('update:status', (_event, payload) => updateStatusHandler?.(payload));
ipcRenderer.on('offline:progress', (_event, payload) => offlineProgressHandler?.(payload));

contextBridge.exposeInMainWorld('syncbeat', {
  platform: process.platform,
  appInfo: () => ipcRenderer.invoke('app:info'),

  window: {
    minimize: () => ipcRenderer.send('window:control', 'minimize'),
    maximize: () => ipcRenderer.send('window:control', 'maximize'),
    close: () => ipcRenderer.send('window:control', 'close'),
    fullscreen: () => ipcRenderer.send('window:control', 'fullscreen'),
    onState: (handler) => {
      windowStateHandler = handler;
    },
  },

  search: (query) => ipcRenderer.invoke('search:query', query),
  suggest: (query) => ipcRenderer.invoke('search:suggest', query),

  autoplay: {
    related: (videoId, seedTitle) =>
      ipcRenderer.invoke('autoplay:related', videoId, seedTitle),
  },

  updates: {
    status: () => ipcRenderer.invoke('update:status'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    openDownload: () => ipcRenderer.invoke('update:open'),
    onStatus: (handler) => {
      updateStatusHandler = handler;
    },
  },

  room: {
    create: (payload) => ipcRenderer.invoke('room:create', payload),
    join: (payload) => ipcRenderer.invoke('room:join', payload),
    updateProfile: (payload) => ipcRenderer.invoke('room:update-profile', payload),
    submitPin: (pin) => ipcRenderer.invoke('room:pin', pin),
    leave: () => ipcRenderer.invoke('room:leave'),
    action: (payload) => ipcRenderer.invoke('room:action', payload),
    onUpdate: (handler) => {
      roomUpdateHandler = handler;
    },
    onStatus: (handler) => {
      roomStatusHandler = handler;
    },
    onNotice: (handler) => {
      roomNoticeHandler = handler;
    },
    onError: (handler) => {
      roomErrorHandler = handler;
    },
    onPinRequired: (handler) => {
      roomPinHandler = handler;
    },
  },

  media: {
    onKey: (handler) => {
      mediaKeyHandler = handler;
    },
    prewarm: (videoId) => ipcRenderer.send('media:prewarm', videoId),
    setNowPlaying: (payload) => ipcRenderer.send('tray:state', payload),
  },

  store: {
    get: () => ipcRenderer.invoke('store:get'),
    set: (patch) => ipcRenderer.invoke('store:set', patch),
  },

  offline: {
    list: () => ipcRenderer.invoke('offline:list'),
    download: (track) => ipcRenderer.invoke('offline:download', track),
    remove: (id) => ipcRenderer.invoke('offline:remove', id),
    folder: () => ipcRenderer.invoke('offline:folder'),
    onProgress: (handler) => {
      offlineProgressHandler = handler;
    },
  },

  clipboard: {
    write: (text) => ipcRenderer.invoke('clipboard:write', text),
  },

  qr: (text) => ipcRenderer.invoke('qr:dataUrl', text),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),
});
