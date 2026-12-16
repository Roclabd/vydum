import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import {mkdtempDisposableSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {openStore} from '../src/server/db.ts';
import {createApp} from '../src/server/http.ts';
import {aiWorldArtDailyLimit,createAiWorldBackgroundService,openAiWorldBackgroundStore} from '../src/server/ai-world/background.ts';
import {createVeniceQuestArt} from '../src/server/quest-art/venice.ts';
import {compile,solve} from '../src/shared/ai-world/engine.ts';
import {decodeAiWorldArt} from '../src/client/v6/ai-world-art.ts';

const sample=Buffer.from('UklGRiQAAABXRUJQVlA4TBcAAAAvf8AfAAfQy+K1tv9hABLC//9KRP9T/wA=','base64');
const idea='Заяц собирает три яблока и печёт пирог';
const edit='Пусть пирог будет готов после двух яблок';
const forestIdea='Заяц в лесу собирает три яблока и печёт пирог';
const moonIdea='Заяц на луне собирает три яблока и печёт пирог';
const plan=(n:number)=>({
 title:'Заяц печёт пирог',goal:n===3?'Три яблока в пирог':'Два яблока в пирог',hero:{name:'заяц',emoji:'🐇'},
 things:[{id:'apple',name:'яблоко',emoji:'🍎',count:3,body:'item'},{id:'basket',name:'корзина',emoji:'🧺',count:1,body:'solid'}],
 zones:[],forms:[{id:'pie',name:'пирог',emoji:'🥧',body:'item'}],
 rules:[
   {event:'touch',thing:'apple',zone:'',if:[],then:[{act:'add',name:'apples',to:'',n:1},{act:'remove_it',name:'',to:'',n:0}],say:'Яблоко в корзине'},
   {event:'after_move',thing:'',zone:'',if:[{check:'counter',name:'apples',op:'>=',n}],then:[{act:'turn_all',name:'basket',to:'pie',n:0}],say:'Пирог готов'},
   {event:'touch',thing:'pie',zone:'',if:[],then:[{act:'win',name:'',to:'',n:0}],say:'Готово'},
 ],main:1,
});
async function fixture(t:{after:(f:()=>unknown)=>void},configured=true,fault=false,dailyAttempts=1) {
 const net=createServer();
 await new Promise<void>(ok=>net.listen(0,'127.0.0.1',ok));
 const addr=net.address();assert(addr&&typeof addr==='object');
 const origin='http://127.0.0.1:'+addr.port;
 await new Promise<void>(ok=>net.close(()=>ok()));
 const store=openStore(':memory:');
 const calls:{url:string;prompt:string;model:string;format:string;safe_mode:boolean}[]=[];
 let release!:()=>void;
 const hold=new Promise<void>(ok=>release=ok);
 const provider=createVeniceQuestArt({apiKey:'mock-only',fetch:async(url,init)=>{
   const body=JSON.parse(String(init?.body));
   calls.push({url:String(url),prompt:body.prompt,model:body.model,format:body.format,safe_mode:body.safe_mode});
   await hold;
   return fault?new Response(null,{status:503}):Response.json({images:[sample.toString('base64')]});
 }});
 const art=configured?createAiWorldBackgroundService(store.aiWorldBackground,provider,{dailyAttempts,validate:async bytes=>bytes.equals(sample)?bytes:undefined}):undefined;
 const app=createApp({store,origin,dist:'dist',aiWorldEnabled:true,aiWorldArt:art,aiWorldProvider:{
  requestAiWorld:async({text})=>{
    const current=plan(text===edit?2:3);
    if(text===forestIdea)current.title='Заяц в лесу';
    if(text===moonIdea)current.title='Заяц на луне';
    return current;
  }
 }});
 await new Promise<void>(ok=>app.listen(addr.port,'127.0.0.1',ok));
 t.after(async()=>{release();app.closeAllConnections();await new Promise<void>(ok=>app.close(()=>ok()));store.close();});
 async function req(path:string,cookie='',body?:object,method=body?'POST':'GET',key=randomUUID()) {
  const r=await fetch(origin+'/api'+path,{method,headers:{'Content-Type':'application/json',Origin:origin,Cookie:cookie,'Idempotency-Key':key},
   body:body?JSON.stringify(body):undefined});
  return {status:r.status,data:r.headers.get('content-type')?.startsWith('image/')?Buffer.from(await r.arrayBuffer()):await r.json(),
   cookie:r.headers.get('set-cookie')?.split(';')[0]??'',type:r.headers.get('content-type'),control:r.headers.get('cache-control')};
 }
 async function login(nickname:string) {
  const r=await req('/session','',{nickname});
  assert.equal(r.status,201);assert(r.cookie);return r.cookie;
 }
 async function waitFor(test:()=>boolean) {
   for(let i=0;i<60;i++){if(test())return;await new Promise(ok=>setTimeout(ok,15));}
   assert.fail('asynchronous backdrop did not reach expected state');
 }
 async function win(cookie:string,d:any) {
   const g=compile(d.world);assert(!('err' in g));
   const path=solve(g);assert(path);
   for(const direction of path) {
     const next=await req('/ai-worlds/'+d.id+'/move',cookie,{direction,turn:d.turn});
     assert.equal(next.status,200);d=next.data;
   }
   assert.equal(d.state.end,'win');return d;
 }
 return {store,calls,release,req,login,waitFor,win};
}
const owner=(id:string)=>'/ai-world-art/owner/'+id;
const friend=(id:string)=>'/ai-world-art/public/'+id;
test('ordinary world returns before FLUX, reviews exact bytes, locks snapshots and checks owner/public authority',async t=>{
 const u=await fixture(t);
 const a=await u.login('Лунный Кот 7'),b=await u.login('Рыжий Ёжик 8');
 const mk=randomUUID();
 const d=await u.req('/ai-worlds',a,{text:idea},'POST',mk);
 assert.equal(d.status,201);assert.equal(d.data.source,'ai');
 await u.waitFor(()=>u.calls.length===1);
 assert.equal(u.calls[0].url,'https://api.venice.ai/api/v1/image/generate');
 assert.equal(u.calls[0].model,'flux-3-1-image-fast');assert.equal(u.calls[0].format,'webp');
 assert(u.calls[0].safe_mode);assert.match(u.calls[0].prompt,/kitchen floor/i);assert(!u.calls[0].prompt.includes(idea));
 assert.equal((await u.req(owner(d.data.id),a)).data.status,'pending');
 assert.equal((await u.req(owner(d.data.id),b)).status,404);
 assert.equal((await u.req(owner(d.data.id)+'/background.webp',a)).status,404);
 assert.equal((await u.req('/ai-worlds',a,{text:idea},'POST',mk)).status,200);
 await u.win(a,d.data);
 const old=(await u.req('/ai-worlds/'+d.data.id+'/publish',a,{})).data.id;
 assert.equal((await u.req(friend(old),b)).data.status,'fallback');
 u.release();
 await u.waitFor(()=>!!u.store.aiWorldBackground.pendingReview('kitchen'));
 const review=u.store.aiWorldBackground.pendingReview('kitchen')!;
 assert.equal((await u.req(owner(d.data.id),a)).data.status,'review');
 assert.equal(u.store.aiWorldBackground.approve('kitchen','0'.repeat(64)),false);
 assert.equal(u.store.aiWorldBackground.approve('kitchen',review.digest),true);
 assert.equal((await u.req(friend(old),b)).data.status,'fallback','no retroactive swap in old publication');
 const manifest=(await u.req(owner(d.data.id),a)).data;
 assert.equal(manifest.status,'ready');
 const edited=await u.req('/ai-worlds/'+d.data.id+'/edit',a,{text:edit,turn:5});
 // Reset and discover verified turn if the chosen route length changed.
 let e=edited;
 if(e.status===409){
   const current=await u.req('/ai-worlds/'+d.data.id,a);
   e=await u.req('/ai-worlds/'+d.data.id+'/edit',a,{text:edit,turn:current.data.turn});
 }
 assert.equal(e.status,201);
 const img0=await u.req(owner(d.data.id)+'/background.webp',a);
 const img1=await u.req(owner(e.data.id)+'/background.webp',a);
 assert.equal(img1.type,'image/webp');assert.equal(img1.control,'private, no-store');assert.deepEqual(img0.data,img1.data);
 const rev=await u.req('/ai-worlds/'+e.data.id+'/reset',a,{turn:e.data.turn});assert.equal(rev.status,200);
 await u.win(a,{...e.data,...rev.data});
 const pub=(await u.req('/ai-worlds/'+e.data.id+'/publish',a,{})).data.id;
 assert.deepEqual((await u.req(friend(pub)+'/background.webp',b)).data,img1.data);
 const copy=await u.req('/ai-world-publications/'+pub+'/copy',b,{});assert.equal(copy.status,201);
 assert.equal((await u.req(owner(copy.data.id)+'/background.webp',a)).status,404);
 const revoke=await u.req('/ai-world-publications/'+pub,a,undefined,'DELETE');assert.equal(revoke.status,200);
 assert.equal((await u.req(friend(pub)+'/background.webp',b)).status,404);
 assert.deepEqual((await u.req(owner(copy.data.id)+'/background.webp',b)).data,img1.data);
 assert.equal(u.calls.length,1);
});
test('disabled and provider-error backdrops do not block play or retry',async t=>{
 const off=await fixture(t,false);
 const a=await off.login('Лунный Кот 7');
 const x=await off.req('/ai-worlds',a,{text:idea});
 assert.equal(x.status,201);assert.equal((await off.req(owner(x.data.id),a)).status,404);
 assert.equal(off.calls.length,0);
 const fail=await fixture(t,true,true);
 const b=await fail.login('Лунный Кот 7');
 const world=await fail.req('/ai-worlds',b,{text:idea});assert.equal(world.status,201);
 await fail.waitFor(()=>fail.calls.length===1);fail.release();
 for(let i=0;i<30 && (await fail.req(owner(world.data.id),b)).data.status!=='fallback';i++)
   await new Promise(ok=>setTimeout(ok,10));
 assert.equal((await fail.req(owner(world.data.id),b)).data.status,'fallback');
 await fail.win(b,world.data);assert.equal(fail.calls.length,1);
});
test('browser decoder accepts only the current AI world scope and fixed same-origin asset',()=>{
 const worldId=randomUUID(),scope='owner';
 const policy={worldId,scope,kindIds:new Set<string>()} as const;
 const background='/api/ai-world-art/'+scope+'/'+worldId+'/background.webp';
 assert.deepEqual(decodeAiWorldArt({background},policy),{background});
 for(const bad of ['https://else.invalid'+background,background+'?x=1',background.replace('owner','public'),background.replace(worldId,randomUUID())])
   assert.equal(decodeAiWorldArt({background:bad},policy),undefined);
 assert.equal(decodeAiWorldArt({background,hero:background},policy),undefined);
});


test('only an explicit nonnegative integer enables new art dispatches',()=>{
 let warnings=0;
 const parse=(v:string|undefined)=>aiWorldArtDailyLimit(v,()=>{warnings++;});
 assert.equal(parse(undefined),0);
 assert.equal(parse('0'),0);
 assert.equal(parse(' 2 '),2);
 assert.equal(parse('7'),7);
 for(const value of ['','-1','1.5','2e1','Infinity','9007199254740992'])assert.equal(parse(value),0);
 assert.equal(warnings,6);
});

test('legacy day count migrates without refund; separate connections share the atomic allowance',()=>{
 using folder=mkdtempDisposableSync(join(tmpdir(),'vydum-art-quota-'));
 const path=join(folder.path,'legacy.sqlite');
 const db=new DatabaseSync(path);
 let now=new Date('2026-02-15T23:59:58.000Z');
 db.exec(`CREATE TABLE ai_world_art_daily(day TEXT PRIMARY KEY,used INTEGER NOT NULL CHECK(used BETWEEN 1 AND 1)) STRICT;
   INSERT INTO ai_world_art_daily VALUES ('2026-02-14',1),('2026-02-15',1);`);
 const other=new DatabaseSync(path);
 try {
   const a=openAiWorldBackgroundStore(db,()=>now),b=openAiWorldBackgroundStore(other,()=>now);
   assert.equal(a.begin('forest',1),false);
   assert.equal(a.reserve(1),false);
   assert.equal(a.begin('forest',2),true);
   assert.equal(b.begin('forest',2),false,'the second connection cannot claim the same motif');
   assert.equal(a.reserve(2),true);
   assert.equal(b.reserve(2),false);
   a.fallback('forest');
   assert.equal(b.begin('forest',3),false,'a failed paid attempt stays out for the same day');
   assert.equal(a.begin('garden',3),true);
   assert.equal(b.reserve(3),true,'another worker takes the last slot');
   assert.equal(a.reserve(3),false);
   a.defer('garden');
   assert.equal(a.begin('garden',3),false,'full quota cannot claim a pending motif');
   assert.equal(a.begin('garden',4),true,'no dispatch means the motif is not barred for the day');
   assert.equal(a.reserve(4),true);
   assert.equal(b.reserve(2),false,'lowering allowance does not reset spent requests');
   now=new Date('2026-02-16T00:00:02.000Z');
   assert.equal(b.begin('garden',2),false,'UTC midnight does not steal a still-running motif');
   assert.equal(b.reserve(1),true);
   assert.equal(a.reserve(1),false);
   now=new Date('2026-02-16T00:00:40.000Z');
   assert.equal(b.begin('garden',2),true,'the stale previous-day pending job can be reclaimed');
   assert.throws(()=>db.exec("INSERT INTO ai_world_art_daily VALUES ('2026-02-13',0)"));
 } finally {other.close();db.close();}
 const reopened=new DatabaseSync(path);
 try {
   const c=openAiWorldBackgroundStore(reopened,()=>now);
   assert.equal(c.reserve(1),false);
   assert.deepEqual(reopened.prepare('SELECT day,used FROM ai_world_art_daily ORDER BY day').all().map(row=>[row.day,row.used]),
     [['2026-02-14',1],['2026-02-15',4],['2026-02-16',1]]);
 } finally {reopened.close();}
});

test('zero allowance keeps approved assets visible without new dispatch',async t=>{
 const u=await fixture(t,true,false,0);
 const background=u.store.aiWorldBackground;
 assert(background.begin('kitchen',1));
 assert(background.record('kitchen',sample));
 const digest=background.pendingReview('kitchen')?.digest;assert(digest);
 assert(background.approve('kitchen',digest));
 const a=await u.login('Лунный Кот 7');
 const known=await u.req('/ai-worlds',a,{text:idea});
 const newMotif=await u.req('/ai-worlds',a,{text:forestIdea});
 assert.equal(known.status,201);assert.equal(newMotif.status,201);
 assert.deepEqual((await u.req(owner(known.data.id)+'/background.webp',a)).data,sample);
 assert.equal((await u.req(owner(newMotif.data.id),a)).data.status,'fallback');
 assert.equal(u.calls.length,0);
});

test('two configured dispatches cover separate new motifs, no third, retry, or read spend',async t=>{
 const u=await fixture(t,true,true,2);
 u.release();
 const a=await u.login('Лунный Кот 7');
 const mk=randomUUID();
 const first=await u.req('/ai-worlds',a,{text:idea},'POST',mk);
 assert.equal(first.status,201);
 await u.waitFor(()=>u.calls.length===1&&u.store.aiWorldBackground.status(first.data.id)==='fallback');
 assert.equal((await u.req(owner(first.data.id),a)).data.status,'fallback');
 assert.equal((await u.req('/ai-worlds',a,{text:idea},'POST',mk)).status,200);
 assert.equal((await u.req('/ai-worlds/'+first.data.id,a)).status,200);
 const second=await u.req('/ai-worlds',a,{text:forestIdea});
 assert.equal(second.status,201);
 await u.waitFor(()=>u.calls.length===2&&u.store.aiWorldBackground.status(second.data.id)==='fallback');
 assert.equal((await u.req(owner(second.data.id),a)).data.status,'fallback');
 const third=await u.req('/ai-worlds',a,{text:moonIdea});
 assert.equal(third.status,201);
 assert.equal((await u.req(owner(third.data.id),a)).data.status,'fallback');
 assert.equal((await u.req('/ai-worlds/'+third.data.id,a)).status,200);
 await u.win(a,third.data);
 assert.equal(u.calls.length,2);
 assert.match(u.calls[0].prompt,/kitchen floor/i);
 assert.notEqual(u.calls[0].prompt,u.calls[1].prompt);
 assert(!u.calls[1].prompt.includes(forestIdea));
});

