import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { compile, play, solve } from '../src/shared/ai-world/engine.ts';
import type { AiWorldProvider, AiWorldCritic } from '../src/server/ai-world/routes.ts';
import { createVeniceAiWorldProvider } from '../src/server/ai-world/venice.ts';
import { firstAvailableAiWorldProvider } from '../src/server/ai-world/fallback.ts';
import { expandCollectMacro, locateCollectMacro } from '../src/server/ai-world/collect-macro.ts';
import { AiWorldProviderError } from '../src/server/ai-world/provider.ts';

const idea = 'Заяц собирает три яблока и печёт пирог';
const ideaPlan = {
  title:'Заяц печёт пирог', goal:'Три яблока в пирог', hero:{name:'заяц',emoji:'🐇'},
  things:[{id:'apple',name:'яблоко',emoji:'🍎',count:3,body:'item'},{id:'basket',name:'корзина',emoji:'🧺',count:1,body:'solid'}],
  zones:[], forms:[{id:'pie',name:'пирог',emoji:'🥧',body:'item'}],
  rules:[
    {event:'touch',thing:'apple',zone:'',if:[],then:[{act:'add',name:'apples',to:'',n:1},{act:'remove_it',name:'',to:'',n:0}],say:'Яблоко в корзине'},
    {event:'after_move',thing:'',zone:'',if:[{check:'counter',name:'apples',op:'>=',n:3}],then:[{act:'turn_all',name:'basket',to:'pie',n:0}],say:'Пирог готов'},
    {event:'touch',thing:'pie',zone:'',if:[],then:[{act:'win',name:'',to:'',n:0}],say:'Готово'},
  ], main:1,
};

const starIdea = 'Собери две звезды и дойди до флага.';
const bellEdit = 'Теперь побеждаю при касании колокола, а не флага.';
const pick = (act: string, name = '', n = 0) => ({act,name,n,to:''});
const allStars = () => ({check:'none_left',name:'star',op:'==',n:0});
function finishEditPlan(mode: 'base' | 'old-flag' | 'missing-stars' | 'direct' | 'rings' | 'timer' | 'latch' | 'counter') {
  const flag = mode === 'base' || mode === 'old-flag';
  const needsStars = !['old-flag','missing-stars'].includes(mode);
  const rules = [{event:'touch',thing:'star',zone:'',if:[] as ReturnType<typeof allStars>[],then:[pick('remove_it')],say:''}];
  if (mode === 'rings' || mode === 'latch') {
    rules.push({event:'touch',thing:'bell',zone:'',if:mode==='rings'?[allStars()]:[],then:[pick('set','ring',1)],say:''});
    rules.push({event:'after_move',thing:'',zone:'',if:[{check:'counter',name:'ring',op:'>=',n:1},...(mode==='latch'?[allStars()]:[])],then:[pick('win')],say:''});
  } else if (mode === 'timer') {
    rules.push({event:'after_move',thing:'',zone:'',if:[allStars(),{check:'counter',name:'step',op:'>=',n:3}],then:[pick('win')],say:''});
  } else if (mode === 'counter') {
    rules[0].then.unshift(pick('add','stars',1));
    rules.push({event:'touch',thing:'bell',zone:'',if:[{check:'counter',name:'stars',op:'==',n:2}],then:[pick('win')],say:''});
  } else rules.push({event:'touch',thing:flag?'flag':'bell',zone:'',if:needsStars?[allStars()]:[],then:[pick('win')],say:''});
  return {
    title:'Горный путь',goal:mode==='base'?starIdea:bellEdit,hero:{name:'Кот',emoji:'🐈'},
    things:[{id:'star',name:'Звезда',count:2,emoji:'⭐',body:'item'},
      {id:'flag',name:'Флаг',count:1,emoji:'🚩',body:'item'},{id:'bell',name:'Колокол',count:1,emoji:'🔔',body:'item'}],
    forms:[],zones:[],rules,main: needsStars?0:1,
  };
}

async function fixture(t: {after: (f:()=>unknown)=>void}, options: {
  enabled?:boolean; provider?: AiWorldProvider; critic?: AiWorldCritic; storedFixture?: boolean;
} = {}) {
  const socket=createServer();
  await new Promise<void>(resolve => socket.listen(0,'127.0.0.1',resolve));
  const address=socket.address(); assert(address && typeof address==='object');
  const host='http://127.0.0.1:' + address.port;
  await new Promise<void>(resolve => socket.close(() => resolve()));
  const temp=options.storedFixture ? mkdtempDisposableSync(join(tmpdir(),'vydum-feed-')) : undefined;
  const database=temp ? join(temp.path,'fixture.sqlite') : ':memory:';
  const store=openStore(database);
  const app=createApp({store,origin:host,dist:'dist',aiWorldEnabled:options.enabled,aiWorldProvider:options.provider,aiWorldCritic:options.critic});
  t.after(async () => {
    await new Promise<void>(resolve => app.close(() => resolve()));
    store.close();
    temp?.remove();
  });
  await new Promise<void>((resolve,reject) => { app.once('error',reject); app.listen(address.port,'127.0.0.1',resolve); });
  async function req(path:string, cookie='', body?:object, method=body ? 'POST' : 'GET', key=randomUUID()) {
    const response = await fetch(host + '/api' + path, { method,
      headers:{'Content-Type':'application/json',Origin:host,Cookie:cookie,'Idempotency-Key':key},
      body:body ? JSON.stringify(body) : undefined});
    return { status:response.status, data:await response.json(), cookie:response.headers.get('set-cookie')?.split(';')[0] ?? '' };
  }
  async function login(nickname:string) {
    const log=await req('/session','',{nickname});
    assert.equal(log.status,201,JSON.stringify(log.data));
    assert.ok(log.cookie);
    return log.cookie;
  }
  return {req,login,database};
}

test('experimental world is invisible and never requests a provider unless explicitly enabled',async t=>{
  let calls=0;
  const provider={requestAiWorld:async()=>{calls++;return ideaPlan;}};
  const {req,login}=await fixture(t,{provider});
  const a=await login('Лунный Кот 7');
  assert.equal((await req('/session',a)).data.aiWorld,undefined);
  assert.equal((await req('/ai-worlds',a,{text:idea})).status,404);
  assert.equal(calls,0);
});

test('an explicit edit relocates the finish without discarding the prior pickup requirement', async t => {
  let mode: Parameters<typeof finishEditPlan>[0] = 'base', repair = 0;
  const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async({admitAttempt,correction})=>{
    assert.ok(admitAttempt?.());
    if (correction) repair++;
    return finishEditPlan(mode);
  }}});
  const owner=await login('Ясный Лисёнок 8');
  const base=await req('/ai-worlds',owner,{text:starIdea});
  assert.equal(base.status,201,JSON.stringify(base.data));
  const url='/ai-worlds/'+base.data.id;
  const original=compile(base.data.world);
  assert.ok(!('err' in original));
  const before=solve(original);
  assert.ok(before);
  assert.equal(original.start.obj.find(([,at])=>at===play(original,before).hero)?.[0],'flag');
  for (const [invalid,text] of [['old-flag',bellEdit],
    ['missing-stars',bellEdit.replace('побеждаю','выигрываю')],
    ['timer',bellEdit.replace('побеждаю','я побеждаю')],
    ['latch',bellEdit.replace('побеждаю','я выигрываю')]] as const) {
    mode=invalid;
    const failed=await req(url+'/edit',owner,{text,turn:0});
    assert.equal(failed.status,422,JSON.stringify(failed.data));
    assert.equal(failed.data.error,'ai_world_unverified');
    assert.equal((await req('/ai-worlds',owner)).data.drafts.length,1);
    assert.deepEqual((await req(url,owner)).data.state,base.data.state);
  }
  assert.equal(repair,4);
  for (const [valid,text] of [['direct',bellEdit],['rings',bellEdit.replace('побеждаю','выигрываю')],
    ['counter',bellEdit.replace('побеждаю','я побеждаю')]] as const) {
    mode=valid;
    const revised=await req(url+'/edit',owner,{text,turn:0});
    assert.equal(revised.status,201,JSON.stringify(revised.data));
    assert.equal(revised.data.parentId,base.data.id);
    for (const layer of ['ground','things','kinds']) assert.deepEqual(revised.data.world[layer],base.data.world[layer]);
    const updated=compile(revised.data.world);
    assert.ok(!('err' in updated));
    const path=solve(updated);
    assert.ok(path);
    assert.equal(play(updated,before).end,'');
    const end=play(updated,path);
    assert.equal(end.end,'win');
    assert.equal(end.obj.filter(([kind])=>kind==='star').length,0);
    assert.equal(updated.start.obj.find(([,at])=>at===end.hero)?.[0],'bell');
  }
  mode='old-flag';
  const unrelated=await req(url+'/edit',owner,{text:'Пусть звёзды больше не нужны для победы.',turn:0});
  assert.equal(unrelated.status,201,JSON.stringify(unrelated.data));
});

test('a clearly mandatory two-kind pickup survives a separate finish sentence or a counted find', async t=>{
  const cases=[
    'Собери две бусины и три жетона. Только потом коснись флажка чтобы победить.',
    'Найди две бусины и три жетона, затем дойди до финишного флажка. Без любого из них победы нет.',
  ];
  let omitSecond=true;
  const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async({admitAttempt})=>{
    assert.ok(admitAttempt?.());
    const all=(name:string)=>({check:'none_left',name,op:'==',n:0});
    return {
      title:'Лесные находки',goal:'Собери бусины и жетоны',hero:{name:'лисёнок',emoji:'🦊'},zones:[],forms:[],
      things:[{id:'bead',name:'бусина',emoji:'📿',count:2,body:'item'},
        {id:'token',name:'жетон',emoji:'🪙',count:3,body:'item'},{id:'flag',name:'флажок',emoji:'🚩',count:1,body:'item'}],
      rules:[
        {event:'touch',thing:'bead',zone:'',if:[],then:[pick('remove_it')],say:''},
        {event:'touch',thing:'token',zone:'',if:[],then:[pick('remove_it')],say:''},
        {event:'touch',thing:'flag',zone:'',if:omitSecond?[all('bead')]:[all('bead'),all('token')],then:[pick('win')],say:''},
      ],main:2,
    };
  }}});
  const owner=await login('Ясный Лисёнок 8');
  for(const [index,text] of cases.entries()){
    omitSecond=true;
    const rejected=await req('/ai-worlds',owner,{text});
    assert.equal(rejected.status,422,JSON.stringify(rejected.data));
    assert.equal(rejected.data.error,'ai_world_unverified');
    assert.equal((await req('/ai-worlds',owner)).data.drafts.length,index);
    omitSecond=false;
    const made=await req('/ai-worlds',owner,{text});
    assert.equal(made.status,201,JSON.stringify(made.data));
    const game=compile(made.data.world);
    assert(!('err' in game));
    const path=solve(game);
    assert(path);
    const end=play(game,path);
    assert.equal(end.end,'win');
    assert.equal(end.obj.filter(([id])=>id==='bead'||id==='token').length,0);
    assert.equal(game.start.obj.find(([,at])=>at===end.hero)?.[0],'flag');
  }
  omitSecond=true;
  for(const text of [
    'Собери две бусины и три жетона. Только потом коснись флажка, чтобы победить. Жетоны необязательны.',
    'Найди две бусины и три жетона, затем дойди до финишного флажка. Без любого из них победы нет?',
    'Найди две бусины и три жетона, затем дойди до финишного флажка.',
  ]){
    const uncertain=await req('/ai-worlds',owner,{text});
    assert.equal(uncertain.status,201,JSON.stringify(uncertain.data));
  }
});

test('a relocated finish cannot discard an old counter tied only to distinct pickups', async t => {
  let mode: 'old'|'unguarded'|'fake-pickup'|'new-none-left' = 'old';
  const counted = () => ({check:'counter',name:'stars',op:'==',n:2});
  const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async({admitAttempt})=>{
    assert.ok(admitAttempt?.());
    if (mode==='old') {
      const p=finishEditPlan('base');
      p.rules[0].then.unshift(pick('add','stars',1));
      p.rules[1].if=[counted()];
      return p;
    }
    if (mode==='fake-pickup') {
      const p=finishEditPlan('counter');
      p.rules[0].then=[pick('add','stars',1)]; // You can farm the same stationary star.
      return p;
    }
    return finishEditPlan(mode==='unguarded'?'missing-stars':'direct');
  }}});
  const owner=await login('Ясный Лисёнок 8');
  const base=await req('/ai-worlds',owner,{text:starIdea});
  assert.equal(base.status,201,JSON.stringify(base.data));
  const path='/ai-worlds/'+base.data.id;
  for (const [bad,text] of [['unguarded',bellEdit],['fake-pickup',bellEdit.replace('побеждаю','выигрываю')]] as const) {
    mode=bad;
    const rejected=await req(path+'/edit',owner,{text,turn:0});
    assert.equal(rejected.status,422,JSON.stringify(rejected.data));
    assert.equal(rejected.data.error,'ai_world_unverified');
    assert.equal((await req('/ai-worlds',owner)).data.drafts.length,1);
    assert.deepEqual((await req(path,owner)).data.state,base.data.state);
  }
  mode='new-none-left';
  const edit=await req(path+'/edit',owner,{text:bellEdit,turn:0});
  assert.equal(edit.status,201,JSON.stringify(edit.data));
  assert.equal(edit.data.parentId,base.data.id);
  for (const field of ['ground','things','kinds']) assert.deepEqual(edit.data.world[field],base.data.world[field]);
  const before=compile(base.data.world), after=compile(edit.data.world);
  assert(!('err' in before)&&!('err' in after));
  const oldWin=solve(before), newWin=solve(after);
  assert(oldWin&&newWin);
  assert.equal(play(before,oldWin).end,'win');
  assert.equal(play(after,oldWin).end,'');
  const end=play(after,newWin);
  assert.equal(end.end,'win');
  assert.equal(end.obj.filter(([id])=>id==='star').length,0);
  assert.equal(after.start.obj.find(([,at])=>at===end.hero)?.[0],'bell');
});

test('a counted readiness edit proves the visible result, not just a later win or caption', async t => {
  const texts = ['Пирог должен быть готов после двух яблок.',
    'Сделай, чтобы пирог был готов сразу после второго яблока.',
    'Пусть пирог будет готов после двух яблок, а не одного.'];
  const manualIdea='Заяц готовит пирог из яблок в корзине.';
  let version: 'early'|'late-win'|'two'|'touch'|'manual' = 'early';
  const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async({text,admitAttempt})=>{
    assert.ok(admitAttempt?.());
    const p = structuredClone(ideaPlan);
    if (text===idea) return p;
    p.goal = 'Пирог после второго яблока';
    const [pickup, prepare, win] = p.rules;
    prepare.if[0].n = version==='early'||version==='late-win' ? 1 : 2;
    if (version==='late-win') win.if.push({ ...prepare.if[0], n:2 });
    if (version==='touch') {
      // The exact same visible second-pickup effect, without a separate auto
      // handler, an >=2 guard, or dependence on the original counter's name.
      pickup.then[0].name='basketfruit';
      p.main=0;
      p.rules=[{ ...pickup, if:[{check:'counter',name:'basketfruit',op:'==',n:1}],
        then:[...pickup.then, ...prepare.then]}, pickup, win];
    }
    if (version==='manual' || text===manualIdea) p.rules[1] = { ...prepare, event:'touch',thing:'basket',
      if:[{ ...prepare.if[0], n:text===manualIdea ? 3 : 2 }],then:[{act:'turn_it',name:'',to:'pie',n:0}] };
    return p;
  }}});
  const owner=await login('Лунный Кот 7');
  const base=await req('/ai-worlds',owner,{text:idea});
  assert.equal(base.status,201,JSON.stringify(base.data));
  const url='/ai-worlds/'+base.data.id;
  const original=compile(base.data.world);
  assert.ok(!('err' in original));
  const tile=original.start.obj.find(([kind])=>kind==='basket')?.[1];
  assert.notEqual(tile,undefined);
  for (const [i,text] of texts.entries()) {
    version= i===0 ? 'early' : i===1 ? 'late-win' : 'manual';
    const bad=await req(url+'/edit',owner,{text,turn:0});
    assert.equal(bad.status,422,JSON.stringify(bad.data));
    assert.equal(bad.data.error,'ai_world_unverified');
    assert.equal((await req('/ai-worlds',owner)).data.drafts.length,1+i);
    assert.deepEqual((await req(url,owner)).data.world,base.data.world);

    version=i===1 ? 'touch' : 'two';
    const updated=await req(url+'/edit',owner,{text,turn:0});
    assert.equal(updated.status,201,JSON.stringify(updated.data));
    assert.equal(updated.data.parentId,base.data.id);
    for (const k of ['ground','things','kinds']) assert.deepEqual(updated.data.world[k],base.data.world[k]);
    const next=compile(updated.data.world);
    assert.ok(!('err' in next));
    const path=solve(next);
    assert.ok(path);
    for (let length=0;length<=path.length;length++){
      const state=play(next,path.slice(0,length));
      const items=state.obj.filter(([kind])=>kind==='apple').length;
      assert.equal(state.obj.some(([id,at])=>id==='pie' && at===tile),items<=1);
    }
    assert.equal(play(next,path).end,'win');
  }
  // Changing the count in an old, explicitly manual recipe still permits
  // the existing touch to cook. Only the automatic recipe is in scope here.
  version='manual';
  const manual=await req('/ai-worlds',owner,{text:manualIdea});
  assert.equal(manual.status,201,JSON.stringify(manual.data));
  const editedManual=await req('/ai-worlds/'+manual.data.id+'/edit',owner,{text:texts[0],turn:0});
  assert.equal(editedManual.status,201,JSON.stringify(editedManual.data));
});

test('AI creation and editing share 10 ideas per minute per user, without disturbing local play, saved retries or cache',async t=>{
  const previous = process.env.VYDUM_V6;
  process.env.VYDUM_V6 = 'on';
  t.after(()=>{ if (previous === undefined) delete process.env.VYDUM_V6; else process.env.VYDUM_V6 = previous; });
  const edit = 'Пусть пирог будет готов после двух яблок';
  let calls = 0;
  const {req,login} = await fixture(t,{enabled:true,provider:{requestAiWorld:async({text})=>{
    ++calls;
    const plan = structuredClone(ideaPlan);
    if (text === edit) {
      plan.goal = 'Пирог после двух яблок';
      plan.rules[1].if[0].n = 2;
    }
    return plan;
  }}});
  const a = await login('Лунный Кот 7'), b = await login('Ясный Лисёнок 8');
  const key = randomUUID();
  const first = await req('/ai-worlds',a,{text:idea},'POST',key);
  assert.equal(first.status,201,JSON.stringify(first.data));
  for (let i=0;i<8;i++) assert.equal((await req('/ai-worlds',a,{text:idea})).status,201);
  assert.equal(calls,1);
  const target = '/ai-worlds/'+first.data.id+'/edit';
  const change = {text:edit,turn:0};
  const edited = await req(target,a,change);
  assert.equal(edited.status,201,JSON.stringify(edited.data));
  assert.equal(calls,2);
  for (const [path,request] of [['/ai-worlds',{text:idea}],[target,change]] as const) {
    const blocked = await req(path,a,request);
    assert.equal(blocked.status,429);
    assert.equal(blocked.data.error,'ai_world_rate_limit');
    assert.match(blocked.data.message,/10 запросов к ИИ.*Твоя идея осталась/iu);
  }
  const retry = await req('/ai-worlds',a,{text:idea},'POST',key);
  assert.equal(retry.status,200);
  assert.equal(retry.data.id,first.data.id);
  assert.equal((await req('/ai-worlds',b,{text:idea})).status,201);
  assert.equal((await req('/v6/compose',a,{text:'Выручи ёжика'})).status,201);
  assert.equal(calls,2);
});

test('enabling library without a key does not advertise creation; unsafe text never reaches provider',async t=>{
  const noKey=await fixture(t,{enabled:true});
  const c=await noKey.login('Лунный Кот 7');
  const session=await noKey.req('/session',c);
  assert.equal(session.data.aiWorldLibrary,true);
  assert.equal(session.data.aiWorld,undefined);
  assert.equal((await noKey.req('/ai-worlds',c,{text:idea})).status,503);
  assert.deepEqual((await noKey.req('/ai-worlds',c)).data,{drafts:[]});
  let calls=0;
  const live=await fixture(t,{enabled:true,provider:{requestAiWorld:async()=>{calls++;return ideaPlan;}}});
  const a=await live.login('Лунный Кот 7');
  assert.equal((await live.req('/ai-worlds',a,{text:'Мой телефон +7 900 123-45-67'})).status,422);
  assert.equal(calls,0);
});

test('validated game, idempotency, cache, revision, two profiles, public snapshot and attributed copy',async t=>{
  let calls=0;
  const provider={requestAiWorld:async()=>{calls++;return structuredClone(ideaPlan);}};
  const {req,login}=await fixture(t,{enabled:true,provider});
  const author=await login('Лунный Кот 7'), reader=await login('Ясный Лисёнок 8');
  assert.equal((await req('/session',author)).data.aiWorld,true);
  const key=randomUUID();
  const created=await req('/ai-worlds',author,{text:idea},'POST',key);
  assert.equal(created.status,201,JSON.stringify(created.data));
  const game=created.data;
  assert.equal(game.kind,'ai-world'); assert.equal(game.turn,0);
  assert.equal((await req('/ai-worlds',author,{text:idea},'POST',key)).data.id,game.id);
  const again=await req('/ai-worlds',author,{text:idea});
  assert.equal(again.status,201); assert.notEqual(again.data.id,game.id);
  assert.equal(calls,1);
  assert.equal((await req('/ai-worlds/'+game.id,reader)).status,404);
  const move=await req('/ai-worlds/'+game.id+'/move',author,{direction:'R',turn:0});
  assert.equal(move.status,200); assert.equal(move.data.turn,1);
  assert.equal((await req('/ai-worlds/'+game.id+'/move',author,{direction:'R',turn:0})).status,409);
  assert.deepEqual((await req('/ai-worlds/'+game.id,author)).data.state,move.data.state);
  const undo=await req('/ai-worlds/'+game.id+'/undo',author,{turn:1});
  assert.equal(undo.status,200); assert.deepEqual(undo.data.state,game.state);
  const pub=await req('/ai-worlds/'+game.id+'/publish',author,{});
  assert.equal(pub.status,201,JSON.stringify(pub.data)); assert.equal(pub.data.author,'Лунный Кот 7');
  const publication='/ai-world-publications/'+pub.data.id;
  assert.equal((await req(publication,reader)).status,200);
  assert.equal((await req('/ai-world-publications',reader)).data.games.length,1);
  const feed=await req('/feed?v=6',reader);
  assert.equal(feed.status,200); assert.equal(feed.data.aiGames[0].id,pub.data.id);
  assert.equal((await req('/feed',reader)).data.aiGames,undefined);
  const copied=await req(publication+'/copy',reader,{});
  assert.equal(copied.status,201,JSON.stringify(copied.data)); assert.deepEqual(copied.data.copyCredit,{originalAuthor:'Лунный Кот 7',copyAuthor:'Ясный Лисёнок 8'});
  assert.equal((await req(publication,reader,undefined,'DELETE')).status,404);
  assert.equal((await req(publication,author,undefined,'DELETE')).status,200);
  assert.equal((await req(publication,reader)).status,404);
  assert.deepEqual((await req('/feed?v=6',reader)).data.aiGames,[]);
  assert.deepEqual((await req('/ai-worlds/'+copied.data.id,reader)).data.copyCredit,copied.data.copyCredit);
});

test('an unreadable legacy AI snapshot is absent from both feeds without hiding other games', async t => {
  let calls=0;
  const {req,login,database}=await fixture(t,{enabled:true,storedFixture:true,provider:{
    requestAiWorld:async()=>{++calls;return structuredClone(ideaPlan);},
  }});
  const author=await login('Лунный Кот 7'), reader=await login('Ясный Лисёнок 8');
  async function publishAi() {
    const draft=await req('/ai-worlds',author,{text:idea});
    assert.equal(draft.status,201);
    const publication=await req('/ai-worlds/'+draft.data.id+'/publish',author,{});
    assert.equal(publication.status,201);
    const id: unknown=publication.data.id;
    assert.ok(typeof id==='string' && id);
    return id;
  }
  const healthy=await publishAi(), legacy=await publishAi();
  assert.notEqual(healthy,legacy);
  assert.equal(calls,1);
  const draft=await req('/generate',author,{kind:'idea',text:'Трёхухий кот на пицце будит Луну'});
  assert.equal(draft.status,201,JSON.stringify(draft.data));
  const ordinary=await req('/drafts/'+draft.data.id+'/publish',author,{});
  assert.equal(ordinary.status,200,JSON.stringify(ordinary.data));

  // Replace only this temporary fixture's snapshot with old, incomplete data.
  const db=new DatabaseSync(database);
  try {
    assert.equal(db.prepare('UPDATE ai_world_publications SET world=? WHERE id=?')
      .run(JSON.stringify({title:'Сохранено в старом формате'}),legacy).changes,1);
  } finally { db.close(); }

  const feed=await req('/feed?v=6');
  assert.equal(feed.status,200,JSON.stringify(feed.data));
  assert.deepEqual(feed.data.games.map((item:{id:string})=>item.id),[ordinary.data.id]);
  assert.deepEqual(feed.data.aiGames.map((item:{id:string})=>item.id),[healthy]);
  const ai=await req('/ai-world-publications',reader);
  assert.equal(ai.status,200);
  assert.deepEqual(ai.data.games.map((item:{id:string})=>item.id),[healthy]);
  assert.equal((await req('/ai-world-publications/'+healthy,reader)).status,200);

  const old='/ai-world-publications/'+legacy;
  for (const failed of [await req(old,reader),await req(old+'/copy',reader,{})]) {
    assert.equal(failed.status,500);
    assert.equal(failed.data.error,'ai_world_invalid_snapshot');
    assert.equal(failed.data.world,undefined);
  }
  assert.deepEqual((await req('/ai-worlds',reader)).data,{drafts:[]});
});

test('unsafe generated fields never get saved or cached',async t=>{
  let calls=0;
  const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async()=>{
    calls++; const bad=structuredClone(ideaPlan); bad.rules[1].say='Мой телефон +7 900 123-45-67'; return bad;
  }}});
  const a=await login('Лунный Кот 7');
  for(let n=0;n<2;n++) {
    const answer=await req('/ai-worlds',a,{text:idea});
    assert.equal(answer.status,422,JSON.stringify(answer.data));
    assert(!JSON.stringify(answer.data).includes('123-45-67'));
  }
  assert.equal(calls,2);
  assert.deepEqual((await req('/ai-worlds',a)).data,{drafts:[]});
});

test('AI edit preserves the board and replaying the same move can change its outcome',async t=>{
  const edit='Пусть пирог будет готов после двух яблок';
  let calls=0;
  const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async({text})=>{
    calls++;
    const p=structuredClone(ideaPlan);
    if(text===edit) {
      p.goal='Пирог после двух яблок';
      p.rules[1].if[0].n=2;
    }
    return p;
  }}});
  const owner=await login('Лунный Кот 7');
  const start=await req('/ai-worlds',owner,{text:idea});
  assert.equal(start.status,201,JSON.stringify(start.data));
  const game=compile(start.data.world);
  assert(!('err' in game));
  const path=solve(game);
  assert(path);
  const old='/ai-worlds/'+start.data.id;
  let previous=start.data, second;
  for(const direction of path) {
    const moved=await req(old+'/move',owner,{direction,turn:previous.turn});
    assert.equal(moved.status,200,JSON.stringify(moved.data));
    if(moved.data.state.vars.apples===2) { second=moved.data; break; }
    previous=moved.data;
  }
  assert(second);
  assert(!second.state.obj.some(([id]:[string,number])=>id==='pie'));
  const key=randomUUID();
  const updated=await req(old+'/edit',owner,{text:edit,turn:second.turn},'POST',key);
  assert.equal(updated.status,201,JSON.stringify(updated.data));
  assert.equal(updated.data.parentId,start.data.id);
  for(const layer of ['ground','things','kinds']) assert.deepEqual(updated.data.world[layer],start.data.world[layer]);
  assert.deepEqual(updated.data.state,previous.state);
  const replay=await req('/ai-worlds/'+updated.data.id+'/move',owner,{direction:updated.data.replayDirection,turn:updated.data.turn});
  assert.equal(replay.status,200);
  assert(replay.data.state.obj.some(([id]:[string,number])=>id==='pie'));
  const retried=await req(old+'/edit',owner,{text:edit,turn:second.turn},'POST',key);
  assert.equal(retried.status,200); assert.equal(retried.data.id,updated.data.id); assert.equal(calls,2);
  assert.deepEqual((await req(old,owner)).data.state,second.state);
});

test('in-flight duplicate request shares one provider call and conflicting payload is refused',async t=>{
  let calls=0;
  let entered!:()=>void, finish!:()=>void;
  const waiting=new Promise<void>(resolve=>{entered=resolve;}), gate=new Promise<void>(resolve=>{finish=resolve;});
  t.after(finish);
  const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async()=>{
    calls++; entered(); await gate; return ideaPlan;
  }}});
  const owner=await login('Лунный Кот 7'), key=randomUUID();
  const first=req('/ai-worlds',owner,{text:idea},'POST',key);
  await waiting;
  try {
    const conflicting=await req('/ai-worlds',owner,{text:'Кот открывает башню'},'POST',key);
    assert.equal(conflicting.status,409);
    const duplicate=req('/ai-worlds',owner,{text:idea},'POST',key);
    finish();
    const [left,right]=await Promise.all([first,duplicate]);
    assert.equal(left.status,201); assert([200,201].includes(right.status));
    assert.equal(left.data.id,right.data.id); assert.equal(calls,1);
  } finally { finish(); }
});

test('AI-enabled local coverage certifies exact catalogue matches, not a familiar theme with an unproved rule',async t=>{
  const before=process.env.VYDUM_V6;
  process.env.VYDUM_V6='on';
  t.after(()=>{if(before===undefined)delete process.env.VYDUM_V6;else process.env.VYDUM_V6=before;});
  let calls=0;
  const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async()=>{calls++;return ideaPlan;}}});
  const owner=await login('Лунный Кот 7');
  const short='Дракон развозит мороженое по островам';
  const cafe=await req('/v6/compose',owner,{text:short});
  assert.equal(cafe.status,201,JSON.stringify(cafe.data));
  assert.equal(cafe.data.localCoverage,'covered');
  const card=await req('/v6/compose',owner,{text:'Выручи ёжика'});
  assert.equal(card.status,201,JSON.stringify(card.data)); assert.equal(card.data.localCoverage,'covered');
  const cafeCard='Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.';
  for (const [path,body] of [['/v6/compose',{text:cafeCard}],['/generate',{kind:'invent',text:cafeCard}]] as const) {
    const matched=await req(path,owner,body);
    assert.equal(matched.status,201,JSON.stringify(matched.data));
    assert.equal(matched.data.localCoverage,'covered');
  }
  const changed=await req('/v6/compose',owner,{text:cafeCard.replace('порцию','три порции')});
  assert.equal(changed.data.localCoverage,'unverified');
  const near=await req('/v6/compose',owner,{text:short+', но дверь откроется только после трёх ракушек'});
  assert([200,201].includes(near.status),JSON.stringify(near.data));
  assert.equal(near.data.localCoverage,'unverified');
  assert.equal(calls,0);
  const old=await fixture(t);
  const normal=await old.login('Лунный Кот 7');
  assert.equal((await old.req('/v6/compose',normal,{text:short})).data.localCoverage,undefined);
});

test('legacy replies identify omitted mechanics on the first request and idempotent retry, only under AI opt-in',async t=>{
  const before=process.env.VYDUM_V6;
  process.env.VYDUM_V6='on';
  t.after(()=>{if(before===undefined)delete process.env.VYDUM_V6;else process.env.VYDUM_V6=before;});
  let calls=0;
  const provider={requestAiWorld:async()=>{calls++;return ideaPlan;}};
  const text='Лисёнок зажигает три фонаря, и мост появляется сам';
  for (const enabled of [true,false]){
    const {req,login}=await fixture(t,{enabled,provider});
    const owner=await login('Лунный Кот 7'), key=randomUUID();
    const first=await req('/generate',owner,{kind:'invent',text},'POST',key);
    assert.equal(first.status,201,JSON.stringify(first.data));
    assert.equal(first.data.localCoverage,enabled?'unverified':undefined);
    const replay=await req('/generate',owner,{kind:'invent',text},'POST',key);
    assert.equal(replay.status,200);
    assert.equal(replay.data.id,first.data.id);
    assert.equal(replay.data.localCoverage,first.data.localCoverage);
  }
  assert.equal(calls,0);
});

test('a provider cannot save or cache a game whose winning trace ignores the requested pickup threshold',async t=>{
  let calls=0;
  const provider={requestAiWorld:async()=>{
    calls++;
    const bad=structuredClone(ideaPlan);
    bad.rules[1].if[0].n=calls===1 ? 2 : 3;
    return bad;
  }};
  const {req,login}=await fixture(t,{enabled:true,provider});
  const owner=await login('Лунный Кот 7');
  assert.equal((await req('/ai-worlds',owner,{text:idea})).status,422);
  assert.deepEqual((await req('/ai-worlds',owner)).data.drafts,[]);
  assert.equal((await req('/ai-worlds',owner,{text:idea})).status,201);
  assert.equal((await req('/ai-worlds',owner,{text:idea})).status,201);
  assert.equal((await req('/ai-worlds',owner)).data.drafts.length,2);
  assert.equal(calls,2);
});

test('a same-theme legacy garden cannot certify an explicit dew and automatic-bloom rule',async t=>{
  const before=process.env.VYDUM_V6;
  process.env.VYDUM_V6='on';
  t.after(()=>{if(before===undefined)delete process.env.VYDUM_V6;else process.env.VYDUM_V6=before;});
  let calls=0;
  const provider={requestAiWorld:async()=>{calls++;return ideaPlan;}};
  const text='Я кот. Соберу три росинки, тогда бутон сам станет цветком. Надо дотронуться до цветка';
  for(const enabled of [true,false]){
    const {req,login}=await fixture(t,{enabled,provider});
    const owner=await login('Лунный Кот 7'),key=randomUUID();
    const first=await req('/generate',owner,{kind:'invent',text},'POST',key);
    assert.equal(first.status,201,JSON.stringify(first.data));
    assert.equal(first.data.localCoverage,enabled?'unverified':undefined);
    const replay=await req('/generate',owner,{kind:'invent',text},'POST',key);
    assert.equal(replay.status,200);
    assert.equal(replay.data.id,first.data.id);
    assert.equal(replay.data.localCoverage,first.data.localCoverage);
  }
  assert.equal(calls,0);
});

test('Venice balance/rate rejection uses the fallback once; both unavailable leave the idea unsaved',async t=>{
  for(const status of [402,429]) {
    let calls=0, backupCalls=0, reserved=0;
    const venice=createVeniceAiWorldProvider({apiKey:'mock-only',maxRequestsPerDay:3,
      reserve:()=>{reserved++;return true;},fetch:async()=>{
        calls++;return new Response(null,{status,headers:{'retry-after':'3'}});
      }});
    const provider=firstAvailableAiWorldProvider(venice,{requestAiWorld:async()=>{backupCalls++;return ideaPlan;}});
    const {req,login}=await fixture(t,{enabled:true,provider});
    const a=await login('Лунный Кот 7');
    assert.equal((await req('/ai-worlds',a,{text:idea})).status,201);
    assert.deepEqual([calls,backupCalls,reserved],[1,1,1]);
  }
  const exhausted=createVeniceAiWorldProvider({apiKey:'mock-only',fetch:async()=>new Response(null,{status:402})});
  const provider=firstAvailableAiWorldProvider(exhausted,{requestAiWorld:async()=>{throw new AiWorldProviderError('rate_limited');}});
  const {req,login}=await fixture(t,{enabled:true,provider});
  const a=await login('Лунный Кот 7');
  const denied=await req('/ai-worlds',a,{text:idea});
  assert.equal(denied.status,429); assert.equal(denied.data.error,'ai_world_busy');
  assert.match(denied.data.message,/идея осталась/iu);
  assert.deepEqual((await req('/ai-worlds',a)).data,{drafts:[]});
});

test('automatically lighting the named object gets a targeted first-pass hint', async t=>{
  const text='Собери две батарейки и маяк сам включится';
  const after = {act:'turn_all',name:'beacon',to:'lit',n:0};
  const plan = {
    title:'Маяк', goal:'Включи маяк', hero:{name:'Мастер',emoji:'🐱'},
    things:[{id:'power',name:'батарейка',count:2,emoji:'🔋',body:'item'},{id:'beacon',name:'маяк',count:1,emoji:'🗼',body:'item'}],
    zones:[], forms:[{id:'lit',name:'Маяк горит',emoji:'💡',body:'item'}], main:1,
    rules:[
      {event:'touch',thing:'power',zone:'',if:[],then:[{act:'remove_it',name:'',to:'',n:0}],say:''},
      {event:'after_move',thing:'',zone:'',if:[{check:'none_left',name:'power',op:'==',n:0}],
        then:[after,{act:'win',name:'',to:'',n:0}],say:''},
    ],
  };
  const prompts: string[]=[];
  const provider=createVeniceAiWorldProvider({apiKey:'mock-only',maxRequestsPerDay:4,fetch:async(_url,options)=>{
    const wire=JSON.parse(String(options?.body));
    prompts.push(wire.messages[0].content);
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(plan)}}]});
  }});
  const {req,login}=await fixture(t,{enabled:true,provider:firstAvailableAiWorldProvider(provider)});
  const owner=await login('Лунный Кот 7');
  const made=await req('/ai-worlds',owner,{text});
  assert.equal(made.status,201,JSON.stringify(made.data));
  assert.equal(made.data.source,'ai');
  assert.equal(prompts.length,1);
  assert.match(prompts[0],/При автоматическом включении после сбора.*turn_all/u);
  assert(!prompts[0].includes(text));
});

test('one correction uses the original idea and a fixed hint, never a raw rejected plan',async t=>{
  const sent: {messages:{role:string;content:string}[]}[]=[];
  const venice=createVeniceAiWorldProvider({apiKey:'mock-only',maxRequestsPerDay:4,fetch:async(_url,options)=>{
    sent.push(JSON.parse(String(options?.body)));
    const world=structuredClone(ideaPlan);
    if(sent.length===1) {
      world.rules[1].then[0].to='undeclared';
      world.rules[1].say='Неуникальная тестовая реплика';
    }
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(world)}}]});
  }});
  const provider=firstAvailableAiWorldProvider(venice);
  const {req,login}=await fixture(t,{enabled:true,provider});
  const owner=await login('Лунный Кот 7');
  const made=await req('/ai-worlds',owner,{text:idea});
  assert.equal(made.status,201,JSON.stringify(made.data));
  assert.equal(sent.length,2);
  assert.deepEqual(sent[0].messages[1],sent[1].messages[1]);
  assert.match(sent[1].messages[0].content,/объявленный вид результата/iu);
  assert(!sent[1].messages[0].content.includes('Неуникальная тестовая реплика'));
  assert(!sent[1].messages[0].content.includes('undeclared'));
  assert.equal((await req('/ai-worlds',owner,{text:idea})).status,201);
  assert.equal(sent.length,2);
});

test('one safe planning sentinel may be clarified only for a locally grounded create',async t=>{
  const text='Я — панда. Когда соберу три листа, сундук откроется сам.';
  const anchors=locateCollectMacro(text);
  assert(anchors);
  const expanded=expandCollectMacro({
    hero:'панда',collectible:'листа',target:'сундук',result:'',effect:'unlock',count:3,
    heroEmoji:'🐼',collectibleEmoji:'🍃',targetEmoji:'🧰',resultEmoji:'🎁',
  },anchors);
  assert(expanded.ok);
  const fixed=expanded.plan;
  const sentinel={title:'Неуникальная тестовая реплика',goal:'Идея пока недоступна',hero:{name:'панда',emoji:'🐼'},
    main:-1,things:[],zones:[],forms:[],rules:[]};
  const sent:{role:string;content:string}[][]=[];
  const venice=createVeniceAiWorldProvider({apiKey:'mock-only',maxRequestsPerDay:6,fetch:async(_url,options)=>{
    const wire=JSON.parse(String(options?.body));
    sent.push(wire.messages);
    const plan=sent.length===2 ? fixed : sentinel;
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(plan)}}]});
  }});
  const {req,login}=await fixture(t,{enabled:true,provider:firstAvailableAiWorldProvider(venice)});
  const owner=await login('Лунный Кот 7');
  assert.equal((await req('/ai-worlds',owner,{text})).status,201);
  assert.equal(sent.length,2);
  assert.deepEqual(sent[0][1],sent[1][1]);
  assert(!sent[1][0].content.includes(sentinel.title));
  assert.equal((await req('/ai-worlds',owner,{text})).status,201);
  assert.equal(sent.length,2);
  assert.equal((await req('/ai-worlds',owner,{text:'Хочу игру, где можно летать над океаном.'})).status,422);
  assert.equal(sent.length,3);
  assert.equal((await req('/ai-worlds',owner)).data.drafts.length,2);
});

test('critic mismatch permits one corrected pass; only approved world is saved and cached', async t=>{
  let generation = 0, review = 0;
  const systems: string[] = [];
  const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async input=>{
    assert.equal(input.admitAttempt?.(),true);
    systems.push(input.system);
    generation++;
    return ideaPlan;
  }},critic:async input=>{
    assert.equal(input.admitAttempt(),true);
    assert.ok(input.recap);
    assert.equal(input.idea,idea);
    assert.doesNotMatch(JSON.stringify(input.recap), /Яблоко в корзине|Пирог готов/);
    if (++review===1) return {verdict:'mismatch',categories:['victory']};
    return {verdict:'match',categories:[]};
  }});
  const owner=await login('Лунный Кот 7');
  const first=await req('/ai-worlds',owner,{text:idea});
  assert.equal(first.status,201,JSON.stringify(first.data));
  assert.equal(generation,2);
  assert.equal(review,2);
  assert.match(systems[1],/critic-win|Победа доступна только/);
  const resumed=await req('/ai-worlds',owner,{text:idea});
  assert.equal(resumed.status,201);
  assert.equal(generation,2);
  assert.equal(review,2);
  assert.ok(Array.isArray(first.data.understanding));
  assert.ok(first.data.understanding.length > 0 && first.data.understanding.length <= 3);
  assert.deepEqual((await req('/ai-worlds/'+first.data.id,owner)).data.understanding,first.data.understanding);
  const publish=await req('/ai-worlds/'+first.data.id+'/publish',owner,{});
  assert.equal(publish.status,201,JSON.stringify(publish.data));
  const publicId=publish.data.id;
  const feed=await req('/ai-world-publications',owner);
  assert.equal(feed.status,200);
  assert.equal(feed.data.games.length,1);
  assert.doesNotMatch(JSON.stringify(feed.data),/"understanding"/);
  const publicWorld=await req('/ai-world-publications/'+publicId,owner);
  assert.equal(publicWorld.status,200);
  assert.doesNotMatch(JSON.stringify(publicWorld.data),/"understanding"/);
});

test('critic uncertainty or two mismatches cannot save a draft or prime cache', async t=>{
  for (const verdict of ['uncertain','mismatch'] as const) {
    let calls=0, reviews=0;
    const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async input=>{
      assert.equal(input.admitAttempt?.(),true);
      calls++;
      return ideaPlan;
    }},critic:async input=>{
      assert.equal(input.admitAttempt(),true);
      reviews++;
      return {verdict,categories:verdict==='uncertain'?[]:['effect']};
    }});
    const owner=await login('Ясный Лисёнок 8');
    const r=await req('/ai-worlds',owner,{text:idea});
    assert.equal(r.status,422);
    assert.equal(calls,verdict==='uncertain'?1:2);
    assert.equal(reviews,calls);
    assert.deepEqual((await req('/ai-worlds',owner)).data.drafts,[]);
  }
});

test('critic route rejects unexpected verdict shapes even across its trusted callback boundary', async t=>{
  for (const opinion of [{}, {verdict:'bogus'}, {verdict:'match',categories:['hero']},
    {verdict:'mismatch',categories:[]}, {verdict:'mismatch',categories:['constructor']},
  ]) {
    const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async()=>ideaPlan},
      critic:async()=>opinion as Awaited<ReturnType<AiWorldCritic>>,
    });
    const owner=await login('Ясный Лисёнок 8');
    assert.equal((await req('/ai-worlds',owner,{text:idea})).status,422);
    assert.deepEqual((await req('/ai-worlds',owner)).data.drafts,[]);
  }
});

test('version 3 labels only verified draft responses and never sends the café demonstration to AI',async t=>{
  let calls=0;
  const {req,login}=await fixture(t,{enabled:true,provider:{requestAiWorld:async()=>{calls++;return ideaPlan;}}});
  const owner=await login('Лунный Кот 7');
  for(const text of ['Дракон развозит мороженое по островам','Дракон  развозит мороженое по островам и замораживает воду!']){
    const blocked=await req('/ai-worlds',owner,{text});
    assert.equal(blocked.status,409);
    assert.equal(blocked.data.error,'ai_world_local_cafe');
    assert.equal(blocked.data.source,undefined);
    assert.equal(calls,0);
  }
  const key=randomUUID();
  const accepted=await req('/ai-worlds',owner,{text:idea},'POST',key);
  assert.equal(accepted.status,201);
  assert.equal(accepted.data.source,'ai');
  const compiled=compile(accepted.data.world);
  assert.ok(!('err' in compiled));
  assert.ok(solve(compiled));
  const resumed=await req('/ai-worlds',owner,{text:idea},'POST',key);
  assert.equal(resumed.status,200);
  assert.equal(resumed.data.id,accepted.data.id);
  assert.equal(resumed.data.source,'ai');
  assert.equal(calls,1);
});
