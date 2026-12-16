import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { realpath,mkdtemp,readdir,rmdir,unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { compile,solve } from '../src/shared/ai-world/engine.ts';
import { questArtSlots,writeQuestArtPack,type QuestArtSlot } from '../src/server/quest-art/files.ts';
const themes=[{id:'garden',label:'Цветочный сад',heroes:[{id:'hedgehog',label:'Ёжик',emoji:'🦔'}],
  goals:[{id:'find',label:'Найти жёлуди',requiredScene:{
    mechanic:'collect' as const,title:'Жёлуди для ёжика',item:'Жёлудь',target:'Закрытый цветочный ящик',
    zone:'Круглый зелёный коврик',count:2,itemEmoji:'🌰',targetEmoji:'🎁',zoneEmoji:'🟩',
  }}]}];
const input={themeId:'garden',heroId:'hedgehog',goalId:'find'};
const file=Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvD8ADAAcQ/Y/+ByKi/wEA','base64');
const seed='1'.repeat(64);

test('HTTP artwork requires owner or pinned publication plus manual approval; no late retro-pin',async t=>{
  const root=await mkdtemp(join(await realpath(tmpdir()),'vydum-quest-art-http-'));
  t.after(async()=>{
    for(const dir of await readdir(root)){
      assert.equal(dir,seed);
      for(const file of await readdir(join(root,dir)))await unlink(join(root,dir,file));
      await rmdir(join(root,dir));
    }
    await rmdir(root);
  });
  const s=createServer();await new Promise<void>(r=>s.listen(0,'127.0.0.1',r));const address=s.address();assert.ok(address&&typeof address==='object');
  const port=address.port;await new Promise<void>(r=>s.close(()=>r()));
  const origin='http://127.0.0.1:'+port, store=openStore(':memory:');
  const art=store.questArt;
  const app=createApp({store,origin,dist:'dist',quests:{themes,art:{root,store:()=>art}}});
  await new Promise<void>((ok,no)=>{app.once('error',no);app.listen(port,'127.0.0.1',ok);});
  t.after(async()=>{ await new Promise<void>(r=>app.close(()=>r()));store.close();});
  async function req(path:string,cookie='',body?:object,method=body?'POST':'GET'){
    const r=await fetch(origin+path,{method,headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','Idempotency-Key':randomUUID()},
      body:body?JSON.stringify(body):undefined});
    return {status:r.status,payload:r.headers.get('content-type')?.includes('image')?Buffer.from(await r.arrayBuffer()):await r.json(),
      cookie:r.headers.get('set-cookie')?.split(';')[0]??''};
  }
  async function login(nickname:string){
    const r=await req('/api/session','',{nickname});
    assert.equal(r.status,201);const actor=store.session(r.cookie.split('=')[1]);assert.ok(actor);
    return {cookie:r.cookie,id:actor.id};
  }
  const author=await login('Лунный Кот 7'),friend=await login('Ясный Лисёнок 8');
  const assets=Object.fromEntries(questArtSlots.map(slot=>[slot,file])) as Record<QuestArtSlot,Buffer>;
  art.ensure(seed);
  assert.ok(art.reserve(seed,'sheet',true)&&art.reserve(seed,'backdrop',true));
  const manifest=await writeQuestArtPack(root,seed,assets);
  assert.ok(art.record(seed,'sheet',manifest.sheetHash,true));
  assert.ok(art.record(seed,'backdrop',manifest.backdropHash,true));
  async function make(actor:{cookie:string;id:string}){
    const r=await req('/api/quests',actor.cookie,input);assert.equal(r.status,201,JSON.stringify(r.payload));
    assert.ok(art.bind(actor.id,r.payload.id,seed));return r.payload;
  }
  async function win(quest:{id:string;activeDraftId:string;scenes:{id:string}[]},cookie:string){
    const questId=quest.id;
    for(let i=0;i<3;i++){
      const draftPath='/api/ai-worlds/'+quest.activeDraftId;
      let d=(await req(draftPath,cookie)).payload;
      const g=compile(d.world);assert.ok(!('err' in g));const path=solve(g);assert.ok(path);
      for(const direction of path)d=(await req(draftPath+'/move',cookie,{direction,turn:d.turn})).payload;
      assert.equal(d.state.end,'win');
      const r=await req('/api/quests/'+questId+'/advance',cookie,{sceneId:quest.scenes[i].id});
      assert.equal(r.status,200);quest=r.payload;
    }
  }
  const early=await make(author);
  const own='/api/quests/'+early.id+'/art', blob='/api/quest-art/owner/'+early.id+'/background.webp';
  assert.equal((await req(own,author.cookie)).payload.status,'fallback');
  assert.equal((await req(own,friend.cookie)).status,404);
  assert.equal((await req(blob,author.cookie)).status,404);
  await win(early,author.cookie);
  const first=(await req('/api/quests/'+early.id+'/publish',author.cookie,{})).payload;
  assert.ok(!art.approve(seed));
  assert.ok(art.approve(seed,true));
  assert.equal((await req(own,author.cookie)).payload.status,'ready');
  assert.deepEqual((await req(blob,author.cookie)).payload,file);
  assert.equal((await req(blob,friend.cookie)).status,404);
  const late='/api/quest-art/public/'+first.id+'/background.webp';
  assert.equal((await req(late)).status,404); // No retroactive pin, even on a publish receipt.
  assert.equal((await req('/api/quests/'+early.id+'/publish',author.cookie,{})).status,201);
  assert.equal((await req(late)).status,404);

  const next=await make(author);
  await win(next,author.cookie);
  const shared=(await req('/api/quests/'+next.id+'/publish',author.cookie,{})).payload;
  const publicBlob='/api/quest-art/public/'+shared.id+'/background.webp';
  assert.deepEqual((await req(publicBlob)).payload,file);
  const copy=(await req('/api/quest-publications/'+shared.id+'/play',friend.cookie,{})).payload;
  const copyBlob='/api/quest-art/owner/'+copy.id+'/background.webp';
  assert.deepEqual((await req(copyBlob,friend.cookie)).payload,file);
  assert.equal((await req('/api/quest-publications/'+shared.id,author.cookie,undefined,'DELETE')).status,200);
  assert.equal((await req(publicBlob)).status,404);
  assert.deepEqual((await req(copyBlob,friend.cookie)).payload,file);
});

