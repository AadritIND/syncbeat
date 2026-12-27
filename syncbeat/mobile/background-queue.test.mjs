import test from 'node:test';
import assert from 'node:assert/strict';
import { Player } from './web/player.js';

function setup(t) {
  const loads = [], edits = [], advances = [];
  let state;
  global.window = { addEventListener() {}, syncbeat: { media: {
    load: async payload => loads.push(payload),
    queue: async payload => { edits.push(payload); return { accepted: true }; },
    getState: async () => state,
  } } };
  const player = new Player();
  clearInterval(player.pollTimer);
  t.after(() => { delete global.window; });
  player.on('queueAdvance', event => advances.push(event));
  const solo = { queue: ['a','b','a','c'].map(id => ({ id })), index: 0, repeat: 'off', shuffle: false };
  return { player, solo, loads, edits, advances, async resume(queueRevision, queueIndex) {
    state = { queueRevision, queueIndex, position: 7, ready: true, playing: true, playWhenReady: true };
    await player.poll();
  } };
}

test('native playlist survives two transitions without JS, including duplicate IDs', async t => {
  const { player, solo, loads, advances, resume } = setup(t);
  await player.load(solo.queue[0], { solo });
  assert.deepEqual(loads[0].upcoming.map(x => x.id), ['b','a','c']);
  await resume(loads[0].queueRevision, 2);
  await resume(loads[0].queueRevision, 2);
  assert.equal(advances.length, 1);
  assert.deepEqual(advances[0].queue.map(x => x.id), ['a','c']);
  assert.equal(player.track, solo.queue[2]);
  assert.equal(loads.length, 1);
});

test('queue changes replace the upcoming tracks and reject stale playback snapshots', async t => {
  const { player, solo, loads, edits, advances, resume } = setup(t);
  await player.load(solo.queue[0], { solo });
  solo.queue.splice(1, 2);
  player.setSoloQueue(solo);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(edits[0].upcoming.map(x => x.id), ['c']);
  await resume(loads[0].queueRevision, 1);
  assert.equal(advances.length, 0);
  await resume(edits[0].queueRevision, 1);
  assert.equal(player.track.id, 'c');
  assert.equal(loads.length, 1);
});

test('room playback does not take over a solo playlist', async t => {
  const { player, solo, loads } = setup(t);
  await player.load(solo.queue[0], { source: 'room', solo });
  assert.equal(loads[0].upcoming, undefined);
});
