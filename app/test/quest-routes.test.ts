import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { createApp } from '../src/server/http.ts';
import { openStore } from '../src/server/db.ts';
import { compile, solve } from '../src/shared/ai-world/engine.ts';
import { fallbackQuestBlueprint, type QuestLocked } from '../src/server/quest/blueprint.ts';
import type { AiWorldProvider } from '../src/server/ai-world/routes.ts';

const catalogScene={mechanic:'order' as const,title:'Экспедиция',item:'Батарея',target:'Ракета',zone:'Стартовая площадка',count:2,
  itemEmoji:'🔋',targetEmoji:'🚀',zoneEmoji:'🟦'};
const themes=[{id:'space',label:'Звёздная станция',heroes:[{id:'bot',label:'Робот',emoji:'🤖'},{id:'owl',label:'Сова',emoji:'🦉'}],
  goals:[{id:'flight',label:'Подготовить экспедицию',heroIds:['bot'],requiredScene:catalogScene},
    {id:'repair',label:'Починить маяк',requiredScene:{...catalogScene,mechanic:'transform' as const,title:'Ремонт',target:'Маяк',targetEmoji:'💡'}},
    {id:'unavailable',label:'Выиграть за один ход'}]}];

async function app(t: {after:(f:()=>unknown)=>void}, opts: {enabled?:boolean;provider?:AiWorldProvider} = {}){
  const reserving=createServer();
  await new Promise<void>(resolve=>reserving.listen(0,'127.0.0.1',resolve));
  const address=reserving.address(); assert(address&&typeof address==='object');
  const port=address.port; await new Promise<void>(resolve=>reserving.close(()=>resolve()));
  const origin='http://127.0.0.1:'+port, store=openStore(':memory:');
  const host=createApp({store,origin,dist:'dist',quests:opts.enabled===false?undefined:{themes,provider:opts.provider}});
  await new Promise<void>((resolve,reject)=>{host.once('error',reject);host.listen(port,'127.0.0.1',resolve);});
  t.after(async()=>{ await new Promise<void>(resolve=>host.close(()=>resolve()));store.close();});
  async function req(path:string,cookie='',body?:object,key=randomUUID(),method=body?'POST':'GET'){
    const response=await fetch(origin+'/api'+path,{
      method,headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','Idempotency-Key':key},
      body:body?JSON.stringify(body):undefined,
    });
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]??''};
  }
  async function login(nickname:string) {
    const r=await req('/session','',{nickname});
    assert.equal(r.status,201,JSON.stringify(r.body));return r.cookie;
  }
  return {req,login};
}

test('quest feature off does not open quest or AI routes or advertise quest capability',async t=>{
  const {req,login}=await app(t,{enabled:false});
  assert.equal((await req('/session')).body.quests,undefined);
  const a=await login('Лунный Кот 7');
  assert.equal((await req('/quests/templates',a)).status,404);
  assert.equal((await req('/ai-worlds',a,{text:'Кот ищет звёзды'})).status,404);
});

test('three selected choices create a private playable quest with real one-by-one wins',async t=>{
  const {req,login}=await app(t);
  const a=await login('Лунный Кот 7'),b=await login('Ясный Лисёнок 8');
  assert.equal((await req('/session',a)).body.quests,true);
  const result=(await req('/quests/templates')).body.themes;
  assert.deepEqual(result[0].goals.map((g:{id:string})=>g.id),['flight','repair']);
  assert.doesNotMatch(JSON.stringify(result),/requiredScene/);
  assert.equal((await req('/quests',a,{themeId:'space',heroId:'bot',goalId:'unavailable'})).status,422);
  const input={themeId:'space',heroId:'bot',goalId:'flight'}, key=randomUUID();
  const invalid=await req('/quests',a,{...input,heroId:'owl'});
  assert.equal(invalid.status,422);
  const created=await req('/quests',a,input,key);
  assert.equal(created.status,201,JSON.stringify(created.body));
  const q=created.body;
  assert.equal(q.source,'template');assert.equal(q.hero.name,'Робот');
  assert.equal(q.themeId,'space');assert.equal(q.location,'Звёздная станция');assert.equal(q.goal,'Подготовить экспедицию');
  assert.equal(q.scenes.length,3);assert.equal(new Set(q.scenes.map((s:{mechanic:string})=>s.mechanic)).size,3);
  assert.equal(q.currentIndex,0);assert.equal(q.completed,false);
  assert.deepEqual(q.understanding,[q.scenes[0].goal]);
  assert.ok(q.scenes.every((s:object)=>!('world' in s)&&!('draftId' in s)));
  assert.equal((await req('/quests/'+q.id,b)).status,404);
  assert.equal((await req('/ai-worlds/'+q.activeDraftId,b)).status,404);
  assert.equal((await req('/quests',a,input,key)).body.id,q.id);
  assert.equal((await req('/quests',a,{...input,goalId:'repair'},key)).status,409);
  assert.equal((await req('/quests/'+q.id+'/advance',a,{sceneId:q.scenes[1].id})).status,409);
  assert.equal((await req('/quests/'+q.id+'/advance',a,{sceneId:q.scenes[0].id})).status,409);
  const publishFragment=await req('/ai-worlds/'+q.activeDraftId+'/publish',a,{});
  assert.equal(publishFragment.status,409);
  assert.equal(publishFragment.body.error,'quest_publish_full');
  assert.equal((await req('/ai-worlds/'+q.activeDraftId+'/edit',a,{text:'Измени игру',turn:0})).body.error,'quest_edit_full');
  assert.deepEqual((await req('/ai-worlds',a)).body.drafts,[]);
  let snapshot=q;
  const ids=new Set<string>();
  for(let i=0;i<3;i++) {
    assert.equal(snapshot.currentIndex,i);
    assert.ok(!ids.has(snapshot.activeDraftId)); ids.add(snapshot.activeDraftId);
    const draftId=snapshot.activeDraftId;
    const opened=await req('/ai-worlds/'+draftId,a);
    assert.equal(opened.status,200);
    const g=compile(opened.body.world);
    if(i===2){
      assert.equal(snapshot.scenes[i].mechanic,'order');
      const game=opened.body.world;
      assert.equal(game.kinds.item.name,'Батарея');
      assert.equal(game.kinds.target.name,'Ракета');
      assert.equal(game.things.join('').split(game.kinds.item.char).length-1,2);
    }
    assert.ok(!('err' in g));
    const path=solve(g);
    assert.ok(path);
    let s=opened.body;
    for(const direction of path) {
      const turn=await req('/ai-worlds/'+draftId+'/move',a,{direction,turn:s.turn});
      assert.equal(turn.status,200,JSON.stringify(turn.body));
      s=turn.body;
    }
    assert.equal(s.state.end,'win');
    const sceneId=snapshot.scenes[i].id;
    const advanced=await req('/quests/'+q.id+'/advance',a,{sceneId});
    assert.equal(advanced.status,200);
    snapshot=advanced.body;
    assert.deepEqual(snapshot.understanding,i===2?undefined:[snapshot.scenes[i+1].goal]);
    assert.deepEqual((await req('/quests/'+q.id,a)).body,snapshot);
    assert.deepEqual((await req('/quests/'+q.id+'/advance',a,{sceneId})).body,snapshot);
  }
  assert.equal(snapshot.completed,true);
  assert.equal((await req('/ai-worlds/'+q.activeDraftId+'/publish',a,{})).status,409); // Previous scene still belongs to this quest.

  const revised=await req('/quests/'+q.id+'/edit',a,{...input,goalId:'repair'});
  assert.equal(revised.status,201,JSON.stringify(revised.body));
  assert.notEqual(revised.body.id,q.id);
  assert.equal(revised.body.parentId,q.id);
  assert.equal((await req('/quests',a)).body.quests[0].parentId,q.id);
  assert.deepEqual((await req('/quests',b)).body.quests,[]);
  assert.notEqual(revised.body.goal,q.goal);
  assert.notDeepEqual(revised.body.scenes.map((s:{mechanic:string})=>s.mechanic),q.scenes.map((s:{mechanic:string})=>s.mechanic));
  assert.equal((await req('/quests/'+q.id,a)).body.completed,true);
  assert.equal((await req('/quests/'+q.id+'/edit',b,{...input,goalId:'repair'})).status,404);

  const share=await req('/quests/'+q.id+'/publish',a,{});
  assert.equal(share.status,201,JSON.stringify(share.body));
  assert.equal(share.body.author,'Лунный Кот 7');
  assert.equal((await req('/quest-publications',b)).body.games[0].id,share.body.id);
  assert.equal((await req('/feed?v=6',b)).body.questGames[0].id,share.body.id);
  assert.doesNotMatch(JSON.stringify(share.body), /"world"|"activeDraftId"|"seed"|"owner"|"understanding"/);
  const friend=await req('/quest-publications/'+share.body.id+'/play',b,{});
  assert.equal(friend.status,201,JSON.stringify(friend.body));
  assert.notEqual(friend.body.id,q.id);
  assert.equal(friend.body.currentIndex,0);
  assert.equal(friend.body.parentId,undefined);
  assert.equal(friend.body.themeId,'space');
  assert.deepEqual(friend.body.copyCredit,{originalAuthor:'Лунный Кот 7',copyAuthor:'Ясный Лисёнок 8'});
  let friendQuest=friend.body;
  for(let i=0;i<3;i++){
    const draftId=friendQuest.activeDraftId,opened=await req('/ai-worlds/'+draftId,b);
    assert.equal(opened.status,200);
    const g=compile(opened.body.world);
    assert.ok(!('err' in g));
    const path=solve(g);assert.ok(path);
    let s=opened.body;
    for(const direction of path){
      const moved=await req('/ai-worlds/'+draftId+'/move',b,{direction,turn:s.turn});
      assert.equal(moved.status,200);s=moved.body;
    }
    assert.equal(s.state.end,'win');
    const next=await req('/quests/'+friendQuest.id+'/advance',b,{sceneId:friendQuest.scenes[i].id});
    assert.equal(next.status,200);friendQuest=next.body;
  }
  assert.equal(friendQuest.completed,true);
  assert.equal((await req('/quest-publications/'+share.body.id,b,undefined,randomUUID(),'DELETE')).status,404);
  assert.equal((await req('/quest-publications/'+share.body.id,a,undefined,randomUUID(),'DELETE')).status,200);
  assert.equal((await req('/quest-publications/'+share.body.id+'/play',b,{})).status,404);
  assert.equal((await req('/quests/'+friendQuest.id,b)).body.completed,true);
});

test('valid model parameters cost one operation, retry uses receipt, invalid answers use a template',async t=>{
  let calls=0;
  let invalid=false;
  const provider:AiWorldProvider={requestAiWorld:async request=>{
    assert.equal(request.admitAttempt?.(),true);
    assert.equal(request.admitAttempt?.(),false);
    calls++;
    const input=JSON.parse(request.text) as {idea:string;locked?:QuestLocked};
    return invalid?{rules:['invented']} : fallbackQuestBlueprint(input.idea,input.locked);
  }};
  const {req,login}=await app(t,{provider});
  const owner=await login('Лунный Кот 7'),key=randomUUID();
  const pick={themeId:'space',heroId:'bot',goalId:'flight'};
  const rejected=await req('/quests',owner,{...pick,heroId:'owl'});
  assert.equal(rejected.status,422); assert.equal(calls,0);
  const approved=await req('/quests',owner,pick,key);
  assert.equal(approved.status,201,JSON.stringify(approved.body));
  assert.equal(approved.body.source,'ai');
  assert.equal(approved.body.scenes.at(-1)?.mechanic,'order');
  assert.match(approved.body.scenes.at(-1)?.goal ?? '', /Батаре|батаре/u);
  assert.match(approved.body.scenes.at(-1)?.goal ?? '', /Ракет|ракет/u);
  assert.equal((await req('/quests',owner,pick,key)).body.id,approved.body.id);
  assert.equal(calls,1);
  invalid=true;
  const safe=await req('/quests',owner,{text:'Я — сова. Хочу игру, где дверь сама откроется после находки.'});
  assert.equal(safe.status,201,JSON.stringify(safe.body));
  assert.equal(safe.body.source,'template');
  assert.equal(safe.body.customRule,'not-included');
  const promised=await req('/quests',owner,{text:'Ёжик везёт два свёртка к палатке.'});
  assert.equal(promised.status,201);
  assert.equal(promised.body.customRule,'not-included');
  assert.equal(calls,3);
  assert.equal((await req('/quests',owner,{text:'Хочу играть https://example.invalid'})).status,422);
  assert.equal(calls,3);
});


test('two authenticated players on the same address can finish a classroom-sized run without consuming the read bucket',async t=>{
  const {req,login}=await app(t);
  const a=await login('Лунный Кот 7'),b=await login('Ясный Лисёнок 8');
  const input={themeId:'space',heroId:'bot',goalId:'flight'};
  const q=(await req('/quests',a,input)).body, r=(await req('/quests',b,input)).body;
  for(const [owner,game] of [[a,q],[b,r]] as const) {
    let turn=0;
    for(let i=0;i<123;i++){
      const reset=await req('/ai-worlds/'+game.activeDraftId+'/reset',owner,{turn});
      assert.equal(reset.status,200,JSON.stringify(reset.body));
      turn=reset.body.turn;
    }
  }
  assert.equal((await req('/quests/'+q.id,a)).status,200);
  assert.equal((await req('/quests/'+r.id,b)).status,200);
});
