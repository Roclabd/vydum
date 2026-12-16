import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createQuestArtLoader, decodeQuestSceneArt, questArtPolicy } from '../src/client/v6/quest-art-api.ts';
import { decodeAiWorldArt } from '../src/client/v6/ai-world-art.ts';

const id='d1339007-b96e-422e-a94e-f533a553c9ee';
const other='d1339007-b96e-422e-a94e-f533a553c9ef';
const expected={questId:id,sceneId:'scene1',kindIds:new Set(['item','target','result','zone'])};
const base='/api/quest-art/owner/'+id+'/';
const assets={
  sprites:{hero:base+'sprite-1.webp',item:base+'sprite-2.webp',result:base+'sprite-6.webp'},
  background:base+'background.webp',
};
const ready={status:'ready',sceneId:expected.sceneId,manifest:assets};
const pending={status:'pending',sceneId:expected.sceneId};
const fallback={status:'fallback',sceneId:expected.sceneId};
const response=(body:unknown,status=200)=>Response.json(body,{status});

test('server review contract: decode hero and kinds, current owner UUID and exact suffixes only', () => {
  const decoded=decodeQuestSceneArt(ready,expected);
  assert.equal(decoded?.status,'ready');
  assert.ok(decoded?.status==='ready');
  assert.equal(decoded.manifest.hero,assets.sprites.hero);
  assert.equal(decoded.manifest.background,assets.background);
  assert.deepEqual(Object.keys(decoded.manifest.sprites??{}),['item','result']);
  const policy=questArtPolicy(id,expected.kindIds);
  assert.ok(policy);
  assert.equal(decodeAiWorldArt(decoded.manifest,policy)?.hero,assets.sprites.hero);
  for (const bad of [
    '/api/quest-art/public/'+id+'/sprite-1.webp',
    '/api/quest-art/owner/'+other+'/sprite-1.webp',
    base+'background.webp',base+'sprite-7.webp',base+'sprite-1.webp\n',base+'sprite-1.webp?x=y',
    base+'../sprite-1.webp',base+'%2e/sprite-1.webp',base+'sprite-1.WEBP',
    'https://other.invalid'+base+'sprite-1.webp','data:image/webp;base64,abc',
  ]) assert.equal(decodeQuestSceneArt({...ready,manifest:{...assets,sprites:{hero:bad}}},expected),undefined,bad);
  assert.equal(decodeQuestSceneArt({...ready,manifest:{...assets,background:base+'sprite-1.webp'}},expected),undefined);
  assert.equal(decodeQuestSceneArt({...ready,manifest:{...assets,sprites:{unrelated:base+'sprite-1.webp'}}},expected),undefined);
  assert.equal(decodeQuestSceneArt({...ready,sceneId:'scene2'},expected),undefined);
  assert.equal(questArtPolicy('..',expected.kindIds),undefined);
});

test('only pending permits another fetch; no more than 3 total polls with bounded intervals', async t => {
  const calls:string[]=[], delays:number[]=[];
  const bodies=[pending,pending,ready,pending,pending,pending];
  t.mock.method(globalThis,'fetch',async (path:string,init:RequestInit)=>{
    calls.push(path);
    assert.equal(init.method,'GET');
    assert.equal(init.body,undefined);
    assert.ok(init.signal);
    return response(bodies.shift());
  });
  const load=createQuestArtLoader(async (delay,signal)=>{delays.push(delay);return !signal.aborted;});
  assert.equal((await load(expected))?.hero,assets.sprites.hero);
  assert.equal(await load(expected),undefined);
  assert.deepEqual(delays,[4000,6000,4000,6000]);
  assert.deepEqual(calls,Array(6).fill('/api/quests/'+id+'/art'));
  assert.equal(delays[0]+delays[1]<12000,true);
});

test('fallback, missing, network errors, and malformed or stale replies never retry', async t => {
  const cases=[
    ()=>response(fallback),
    ()=>response({error:'quest_art_missing'},404),
    ()=>response({status:'unknown',sceneId:expected.sceneId}),
    ()=>response({...pending,sceneId:'scene0'}),
    ()=>new Response('not json'),
    ()=>{throw Error('offline');},
  ];
  let count=0;
  t.mock.method(globalThis,'fetch',async ()=>{
    const c=cases[count++];
    assert.ok(c,'unexpected retry');
    return c();
  });
  const load=createQuestArtLoader(async ()=>{throw Error('no wait allowed');});
  for(let i=0;i<cases.length;i++) assert.equal(await load(expected),undefined);
  assert.equal(await load({...expected,questId:'../another'}),undefined);
  assert.equal(await load({...expected,sceneId:''}),undefined);
  assert.equal(count,cases.length);
});

test('route/scene cancellation aborts pending timer and ignores a late successful response', async t => {
  let count=0;
  let release: ((response:Response)=>void) | undefined, fetchSignal: AbortSignal|undefined;
  t.mock.method(globalThis,'fetch',async (_path:string,options:RequestInit) => {
    count++;
    if (count===1) return response(pending);
    fetchSignal=options.signal??undefined;
    return new Promise<Response>(resolve=>{release=resolve;});
  });
  const routeA=new AbortController();
  const load=createQuestArtLoader(async () => {routeA.abort();return true;});
  assert.equal(await load(expected,routeA.signal),undefined);
  assert.equal(count,1);
  const routeB=new AbortController();
  const b=load(expected,routeB.signal);
  routeB.abort();
  assert.ok(fetchSignal?.aborted);
  release?.(response(ready));
  assert.equal(await b,undefined);
  assert.equal(count,2);
});
