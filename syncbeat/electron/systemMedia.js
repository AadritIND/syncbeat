'use strict';

/**
 * macOS Now Playing helper.
 *
 * Electron's Chromium does not publish to the macOS Now Playing panel, so a
 * small native helper (native/NowPlayingBridge.app) owns that session. It reads
 * one JSON line per update on stdin and prints one JSON event per media button
 * press on stdout. Windows uses Chromium's own Media Session instead, so this
 * module stays idle there.
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

let child = null;
let available = false;
const handlers = new Map();

function helperBinary() {
  const candidates = [];
  if (process.resourcesPath) {
    candidates.push(
      path.join(process.resourcesPath, 'nowplaying', 'NowPlayingBridge.app', 'Contents', 'MacOS', 'nowplaying-bridge')
    );
  }
  candidates.push(
    path.join(__dirname, '..', 'native', 'NowPlayingBridge.app', 'Contents', 'MacOS', 'nowplaying-bridge')
  );
  return candidates.find((file) => fs.existsSync(file)) || '';
}

function start() {
  if (process.platform !== 'darwin') return false;
  if (available && child) return true;
  const binary = helperBinary();
  if (!binary) {
    console.warn('Now Playing helper not found; macOS media controls are off.');
    return false;
  }
  try {
    child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'inherit'] });
    const proc = child;
    proc.on('error', (error) => {
      console.error('Now Playing helper failed:', error?.message || error);
      if (child === proc) {
        child = null;
        available = false;
      }
    });
    proc.on('exit', () => {
      if (child === proc) {
        child = null;
        available = false;
      }
    });
    proc.stdin.on('error', () => {
      /* helper closed; handled by exit */
    });
    let buffer = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      buffer += chunk;
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line) {
          try {
            const event = JSON.parse(line).event;
            for (const handler of handlers.get(event) || []) handler();
          } catch {
            /* ignore malformed lines */
          }
        }
        newline = buffer.indexOf('\n');
      }
    });
    available = true;
  } catch (error) {
    console.error('Now Playing helper failed to start:', error?.message || error);
    child = null;
    available = false;
  }
  return available;
}

function isAvailable() {
  return available && Boolean(child) && !child.killed;
}

function on(event, handler) {
  if (!handlers.has(event)) handlers.set(event, new Set());
  handlers.get(event).add(handler);
}

function update(info) {
  if (!isAvailable() || !info?.title) return;
  try {
    child.stdin.write(`${JSON.stringify(info)}\n`);
  } catch {
    /* helper went away; exit handler resets state */
  }
}

function stop() {
  const proc = child;
  child = null;
  available = false;
  if (proc) {
    try {
      proc.kill();
    } catch {
      /* already gone */
    }
  }
}

module.exports = { start, isAvailable, on, update, stop };
