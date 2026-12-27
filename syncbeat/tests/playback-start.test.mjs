import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { openDesktopStream } from '../electron/desktopStream.js';
import streamStart from '../electron/streamStart.cjs';
import worker from '../../webapp-worker/src/index.js';
import { Player } from '../mobile/web/player.js';

const videoId = 'test12345';
const info = { url: 'https://direct.invalid/track', contentLength: 9 };
const relay = 'https://relay.invalid';
const youtube = { resolveAudio: async () => info };
const audio = () => new Response('123456789', { status: 206 });
const read = result => new Response(result.body).text();

test('cold desktop click joins local resolution even while the relay hangs', async t => {
  let cancelled = false;
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    if (url === info.url) return audio();
    signal.addEventListener('abort', () => { cancelled = true; });
    return new Promise(() => {});
  });
  const delayed = { resolveAudio: async () => { await wait(30); return info; } };
  const result = await openDesktopStream({ youtube: delayed, videoId, relay });
  assert.equal(result.source, 'direct');
  assert.equal(await read(result), '123456789');
  assert.ok(cancelled);
});

test('desktop falls back when headers arrive but the first byte stalls', async t => {
  let cancelled = false;
  t.mock.method(globalThis, 'fetch', async url => url === info.url
    ? new Response(new ReadableStream({ cancel() { cancelled = true; } }))
    : audio());
  const result = await openDesktopStream({ youtube, info, videoId, relay });
  assert.equal(result.source, 'relay');
  assert.equal(await read(result), '123456789');
  assert.ok(cancelled);
});

test('warm desktop range needs no network and invalid seeks return 416', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('unexpected'); });
  const warm = { url: info.url, bytes: Buffer.from('123456789') };
  const options = { youtube, info, videoId, relay, warm };
  const result = await openDesktopStream({ ...options, range: 'bytes=1-3' });
  assert.equal(result.source, 'warm');
  assert.deepEqual([result.start, result.end], [1, 3]);
  await assert.rejects(openDesktopStream({ ...options, range: 'bytes=10-' }), { status: 416 });
  assert.equal(fetch.mock.callCount(), 0);
});

test('empty bodies fail over immediately and playback survives the startup deadline', async () => {
  const result = await streamStart.raceStreams([
    async () => ({ response: new Response('') }),
    async () => ({ response: audio() }),
  ], { staggerMs: 1000, timeoutMs: 100 });
  await wait(120);
  assert.equal(await read(result), '123456789');
});

test('deadlines and track switches abort outstanding loads', async () => {
  for (const abort of [false, true]) {
    const controller = new AbortController();
    let cancelled = false;
    const task = streamStart.raceStreams([signal => {
      signal.addEventListener('abort', () => { cancelled = true; });
      return new Promise(() => {});
    }], { timeoutMs: 20, staggerMs: 5, signal: controller.signal });
    if (abort) controller.abort();
    await assert.rejects(task, abort ? /cancelled/ : /timed out/);
    assert.ok(cancelled);
  }
});

test('relay bypasses a stalled region, forwards ranges and reuses the winning region', async () => {
  const calls = [];
  const env = { STREAM_RELAY: {
    idFromName: name => name,
    get: name => ({
      fetch: async (_, options) => {
        calls.push([name, options.method, options.headers.Range]);
        if (name === 'relay-me') return new Promise(() => {});
        return new Response('789', { status: 206, headers: { 'Content-Range': 'bytes 6-8/9' } });
      },
    }),
  } };
  const get = () => worker.fetch(new Request(relay + '/api/stream/' + videoId,
    { headers: { Range: 'bytes=6-' } }), env);
  for (let i = 0; i < 2; i++) {
    const response = await get();
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('Content-Range'), 'bytes 6-8/9');
    assert.equal(await response.text(), '789');
  }
  assert.deepEqual(calls, [
    ['relay-me', 'GET', 'bytes=6-'], ['relay-wnam', 'GET', 'bytes=6-'], ['relay-wnam', 'GET', 'bytes=6-'],
  ]);
});

test('Android prefers downloads, detects buffering without playing and clears the spinner on recovery', async t => {
  let state = { buffering: true, playing: false, position: 0 };
  let payload;
  const media = { load: async p => { payload = p; }, getState: async () => state };
  globalThis.window = { addEventListener() {}, syncbeat: {
    media, offline: { get: async () => ({ url: 'file:///test.mp4' }) },
  } };
  const player = new Player();
  clearInterval(player.pollTimer);
  t.after(() => { delete globalThis.window; });
  await player.load({ id: videoId });
  assert.equal(payload.url, 'file:///test.mp4');
  const recover = t.mock.method(player, 'recover', () => {});
  await player.poll();
  player.progressAt -= 30000;
  await player.poll();
  assert.equal(recover.mock.calls[0].arguments[0], 'stall');
  state = { ready: true, playing: true, position: 1 };
  player.readyEmitted = true;
  await player.poll();
  assert.equal(player.loading, false);
});

test('Android limits failed solo launches, allows manual retry and records native startup once', async t => {
  let state = { error: 'network' };
  const loads = [];
  let stops = 0;
  globalThis.window = {
    addEventListener() {},
    syncbeat: {
      media: {
        load: async data => { loads.push(data); },
        getState: async () => state,
        stop: async () => { stops++; },
      },
      offline: { get: async () => ({ url: 'file:///damaged.mp4' }) },
    },
  };
  const player = new Player();
  clearInterval(player.pollTimer);
  t.after(() => { delete globalThis.window; });
  const timings = [];
  player.on('startup', ms => timings.push(ms));
  await player.load({ id: videoId });
  assert.equal(loads[0].measureStartup, true);
  await player.poll();
  await wait(5);
  assert.equal(loads.length, 2);
  assert.match(loads[1].url, /^https:/);
  assert.ok(loads[1].startupElapsedMs >= loads[0].startupElapsedMs);
  await player.poll();
  assert.equal(stops, 1);
  assert.equal(player.buffered, false);
  assert.equal(player.givenUp, true);
  await player.play();
  await wait(5);
  assert.equal(loads.length, 3);
  assert.equal(player.givenUp, false);
  state = { playing: true, ready: true, lastStartupMs: 321 };
  await player.poll();
  await player.poll();
  assert.deepEqual(timings, [321]);
  await player.load({ id: videoId }, { autoplay: false });
  assert.equal(loads[3].measureStartup, false);
});
