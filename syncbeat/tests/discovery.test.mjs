import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTaste, rankChart, makeMix, resolveSong} from '../renderer/src/lib/discovery.mjs';
import handler from '../../website/api/discovery.mjs';

const song = (id, title, author) => ({id,title,author});
const a = song('one','Blue Hour','Artist A');
const b = song('two','Highway','Artist B');
const c = song('three','A New Day','Artist C');
const chart = [
  {title:'Deep blue',artist:'Artist A',genre:'Rock',country:'US',rank:5},
  {title:'North',artist:'Artist B',genre:'Punjabi',country:'IN',rank:13},
  {title:'Dream',artist:'Artist X',genre:'Punjabi',country:'IN',rank:8},
];

test('listening time, likes and recent plays seed the mix', () => {
  const taste = buildTaste({history:[a],favorites:[b],playlists:[]},{days:{today:{songs:{
    two:{...b,plays:8,ms:300000}
  }}}});
  assert.equal(taste[0].track.id,'two');
  assert.equal(rankChart(chart,taste).items[0].artist,'Artist B');
  assert.deepEqual(rankChart(chart,taste,'Rock').items,[chart[0]]);
  assert.equal(rankChart(chart,[],'Latin').items.length,0);
  assert.equal(rankChart(chart,[]).label,'');
});
test('related and chart tracks combine with familiar picks without duplicates', () => {
  const mix = makeMix([{track:a,weight:1}],[[a,b,b],[c]], [b,c]);
  assert.deepEqual(mix.map(t=>t.id),['two','three','one']);
  assert.deepEqual(makeMix([],[],[]),[]);
});
test('match artist and title, do not play unrelated search results', async () => {
  const api = {search:async()=>({results:[song('x','North reaction','Artist B'),song('y','North','Not them'),song('z','North','Artist B')]})};
  assert.equal((await resolveSong(api,chart[1])).id,'z');
  assert.equal(await resolveSong(api,chart[0]),undefined);
});
test('server only accepts model picks from a real chart, never returns its credentials', async t => {
  const oldKey = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'test-only-dummy';
  const original = global.fetch;
  t.after(()=>{ global.fetch = original; if (oldKey) process.env.GROQ_API_KEY=oldKey; else delete process.env.GROQ_API_KEY; });
  global.fetch = async (url,options) => {
    if (url.includes('groq.com')) {
      assert.equal(options.headers.Authorization,'Bearer test-only-dummy');
      return Response.json({choices:[{message:{content:JSON.stringify({mixes:{Pop:[0,0,99],other:['untrusted']}})}}]});
    }
    assert.equal(options.headers,undefined);
    return Response.json({feed:{results:[{name:'Moon',artistName:'A',genres:[{name:'Pop'}]}]}});
  };
  const res = {setHeader(){},status(n){this.code=n;return this;},json(payload){this.data=payload;}};
  await handler({method:'GET',url:'/api/discovery'},res);
  assert.equal(res.code,200);
  assert.equal(res.data.curated,true);
  assert.equal(res.data.songs.length,1);
  assert.equal(res.data.songs[0].style,'Pop');
  assert.equal(JSON.stringify(res.data).includes('test-only-dummy'),false);
  await handler({method:'GET',url:'/api/discovery?prompt=test'},res);
  assert.equal(res.code,400);
});
