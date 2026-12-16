import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { createApp } from '../src/server/http.ts';
import { openStore } from '../src/server/db.ts';
import { boardMove, startBoard } from '../src/shared/v6/board.ts';
import { puzzleOf } from '../src/shared/mechanics/puzzles.ts';

const idea = 'Кот сможет заметить виновника только после изучения двух следов';
const request = {text:idea,generationMode:'ai'};
const plan = JSON.stringify({
  role:'cat',
  objects:[{kind:'track',x:0,y:0},{kind:'track',x:2,y:0},{kind:'suspect',x:1,y:2}],
  rules:[
    {when:'track',if:[],then:[{add:'count',value:1},{become:'studied'}]},
    {when:'suspect',if:[{var:'count',gte:2}],then:[{become:'culprit'}]},
  ],
  goal:{kind:'culprit',atLeast:1}
});

async function fixture(t:TestContext, complete:(n:number)=>Promise<string>, daily=3, timeout=6000, generatedEnabled=false) {
  const prior = process.env.VYDUM_V6;
  process.env.VYDUM_V6='on';
  t.after(()=>{if(prior===undefined) delete process.env.VYDUM_V6; else process.env.VYDUM_V6=prior;});
  const probe=createServer();
  await new Promise<void>(resolve=>probe.listen(Number(process.env.VYDUM_TEST_PORT ?? 0),'127.0.0.1',resolve));
  const address=probe.address();
  assert.ok(address && typeof address==='object');
  const port=address.port;
  await new Promise<void>(resolve=>probe.close(()=>resolve()));
  const origin='http://127.0.0.1:'+port;
  const dir=await mkdtemp(join(tmpdir(),'vydum-background-'));
  let count=0;
  async function boot() {
    const store=openStore(join(dir,'fixture.sqlite'));
    const app=createApp({store,origin,dist:'dist',generatedEnabled,generatedDrafts:true,generatedDailyCalls:daily,generatedTimeoutMs:timeout,
      generatedProvider:{mock:true,complete:()=>complete(++count)}});
    await new Promise<void>((resolve,reject)=>{app.once('error',reject); app.listen(port,'127.0.0.1',resolve);});
    return {
      store,
      async close() {
        await new Promise<void>(resolve=>app.close(()=>resolve()));
        store.close();
      }
    };
  }
  let server = await boot();
  t.after(async()=>{ await server.close();await rm(dir,{recursive:true,force:true}); });
  async function api(path:string,token='',body?:object,key=randomUUID(),signal?:AbortSignal) {
    const res=await fetch(origin+'/api'+path,{ method:body?'POST':'GET',body:body&&JSON.stringify(body),signal,headers:{
      Connection:'close',Origin:origin,Cookie:token,'Content-Type':'application/json','Idempotency-Key':key,
    }});
    return {status:res.status,data:await res.json(),token:(res.headers.get('set-cookie')??'').split(';')[0]};
  }
  const author=await api('/session','',{nickname:'Добрый Енот 3'});
  const friend=await api('/session','',{nickname:'Тихий Ёжик 7'});
  assert.equal(author.status,201);
  assert.equal(friend.status,201);
  async function poll(id:string,token=author.token) {
    for(let i=0;i<160;i++) {
      const r=await api('/v6/upgrade/'+id,token);
      assert.equal(r.status,200);
      if(r.data.status!=='pending')return r.data;
      await sleep(20);
    }
    assert.fail('улучшение осталось pending');
  }
  return {api,poll,author:author.token,friend:friend.token,calls:()=>count,store:()=>server.store,
    async restart(){await server.close();server=await boot();}};
}

test('ИИ: черновик до ответа модели; ремонт, дубликат, восстановление и повтор из кэша',async t=>{
  // The fake model cannot complete on its own. If HTTP ever waits for it,
  // the client watchdog fires before the longer provider deadline can mask it.
  let finishFirstReply!: (text:string)=>void;
  const firstReply=new Promise<string>(resolve=>{finishFirstReply=resolve;});
  t.after(()=>finishFirstReply('не JSON'));
  const {api,poll,author,friend,calls,store,restart}=await fixture(t,
    async n=>n===1 ? firstReply : plan,3,20_000);
  const key=randomUUID();
  const start=performance.now();
  const made=await api('/generate',author,{...request,kind:'invent'},key,AbortSignal.timeout(10_000));
  const elapsed=performance.now()-start;
  assert.equal(made.status,201,JSON.stringify(made.data));
  const {id,game}=made.data;
  assert.equal(made.data.generated.source,'draft');
  assert.deepEqual(made.data.upgrade,{id,status:'pending'});
  assert.equal(made.data.aiAttempts,0);
  assert.ok(store().proveV6(game)?.certificate);
  // Report the old latency budget separately; CI load does not define ordering.
  const draftBudgetMs=1000;
  t.diagnostic(`PERF: черновик ${Math.round(elapsed)} мс; цель <${draftBudgetMs} мс (${elapsed<draftBudgetMs?'в бюджете':'вне бюджета'})`);
  const path='/v6/upgrade/'+id;
  const read='/drafts/'+id+'/v6';
  assert.equal((await api(path,friend)).status,404);
  assert.equal((await api(path,author)).data.status,'pending');
  assert.equal((await api(read,author)).data.upgrade.status,'pending');
  const replay=await api('/v6/compose',author,request,key);
  assert.equal(replay.status,200);
  assert.deepEqual(replay.data.upgrade,made.data.upgrade);
  const simultaneous=await api('/v6/compose',friend,request);
  assert.notEqual(simultaneous.data.id,id);
  assert.equal(simultaneous.data.upgrade.status,'pending');
  assert.equal((await api(path,author,{text:idea})).data.upgrade.status,'pending');
  finishFirstReply('не JSON');
  const result=await poll(id);
  assert.equal(result.status,'improved');
  assert.equal(result.aiAttempts,2);
  assert.equal(result.draft.parentId,id);
  assert.equal(result.draft.generated.source,'model');
  assert.ok(result.draft.generated.kept.length);
  assert.equal(result.aiQuota.left,1);
  assert.equal([0,2,7].reduce(boardMove,startBoard(result.draft.game)).state.won,true);
  const other=await poll(simultaneous.data.id,friend);
  assert.equal(other.draft.generated.source,'cache');
  assert.equal(other.aiAttempts,0);
  assert.equal(other.draft.parentId,simultaneous.data.id);
  assert.notEqual(other.draft.id,result.draft.id);
  await restart();
  assert.deepEqual((await api(path,author)).data,result);
  const restored=await api(read,author);
  assert.deepEqual(restored.data.game,game);
  assert.deepEqual(restored.data.upgrade,{id,status:'improved'});
  const again=await api('/v6/compose',author,request);
  assert.equal(again.data.generated.source,'cache');
  assert.equal(again.data.aiAttempts,0);
  assert.equal(again.data.upgrade,undefined);
  assert.equal(calls(),2);
});

test('ИИ: неудачный ответ сохраняет черновик, не уходит за лимит и не перезапускается',async t=>{
  const {api,poll,author,calls,restart}=await fixture(t,async()=>'не JSON',1);
  const key=randomUUID();
  const draft=await api('/v6/compose',author,request,key);
  const result=await poll(draft.data.id);
  assert.equal(result.status,'unchanged');
  assert.equal(result.aiAttempts,1);
  assert.equal(result.aiQuota.left,0);
  await restart();
  const replay=await api('/v6/compose',author,request,key);
  assert.equal(replay.data.upgrade.status,'unchanged');
  assert.deepEqual(replay.data.game,draft.data.game);
  assert.deepEqual(await poll(replay.data.id),result);
  const next=await api('/v6/compose',author,request);
  assert.equal(next.data.generated.source,'draft');
  assert.equal(next.data.upgrade,undefined);
  assert.equal(calls(),1);
});

test('ИИ: разрыв работы между запросами не теряет черновик и не повторяет списание',async t=>{
  const {api,author,calls,restart}=await fixture(t,()=>new Promise(()=>{}));
  const key=randomUUID();
  const draft=await api('/v6/compose',author,request,key);
  const path='/v6/upgrade/'+draft.data.id;
  const pending=await api(path,author);
  assert.equal(pending.data.status,'pending');
  assert.equal(pending.data.aiAttempts,1);
  assert.equal(calls(),1);
  await restart();
  const result=await api(path,author);
  assert.equal(result.data.status,'unchanged');
  assert.equal(result.data.aiQuota.left,2);
  assert.equal(result.data.aiAttempts,1);
  assert.deepEqual((await api('/v6/compose',author,request,key)).data.game,draft.data.game);
  assert.equal(calls(),1);
});

test('ИИ: свободные названия в результате и при повторном входе',async t=>{
  const text='Маяк зажжётся, когда совёнок соберёт две искры';
  const compact={
    hero:{name:'совёнок',icon:'fox'},
    objects:[{name:'искры',icon:'star',kind:'collectible',count:2},{name:'маяк',icon:'tree',kind:'goal'}],
    rules:[{when:'искры',if:{},then:'собраны'},{when:'маяк',if:{искры:2},then:'зажжётся'}],
    auto:true,changed:[],
  };
  const {api,poll,author,calls}=await fixture(t,async()=>JSON.stringify(compact));
  const packet={text,generationMode:'ai'};
  const draft=await api('/v6/compose',author,packet);
  assert.equal(draft.status,201);
  assert.equal(draft.data.upgrade?.status,'pending',JSON.stringify(draft.data));
  const first=await poll(draft.data.id);
  assert.equal(first.status,'improved',JSON.stringify(first));
  assert.deepEqual(first.draft.generated.kept,['совёнок','искры','маяк']);
  assert.deepEqual(first.draft.generated.changed,[]);
  const repeat=await api('/v6/compose',author,packet);
  assert.equal(repeat.data.generated.source,'cache');
  assert.deepEqual(repeat.data.generated.kept,first.draft.generated.kept);
  assert.equal(calls(),1);
});

test('ИИ: сбой постановки задачи не отменяет уже записанный игровой черновик',async t=>{
  const {api,author,store,calls}=await fixture(t,async()=>plan);
  const db=store();
  const fail=()=>{throw new Error('недоступно');};
  const keyFor=db.generatedTemplates.keyFor;
  db.generatedTemplates.keyFor=fail;
  for (const stage of ['cache','claim']) {
    if(stage==='claim') {
      db.generatedTemplates.keyFor=keyFor;
      db.claimGeneratedUpgrade=fail;
    }
    const made=await api('/v6/compose',author,request);
    assert.equal(made.status,201,stage);
    assert.equal(made.data.generated.source,'draft');
    assert.equal(made.data.upgrade,undefined);
    assert.ok(db.proveV6(made.data.game)?.certificate);
    assert.deepEqual((await api('/drafts/'+made.data.id+'/v6',author)).data.game,made.data.game);
  }
  assert.equal(calls(),0);
});

test('явный ИИ: знакомый сюжет не перехватывает новое условие и не подменяет его молча',async t=>{
  const {api,poll,author,calls}=await fixture(t,async()=>'{"clarify":true}');
  const prompts=[
    ['/v6/compose','Если цапля принесёт каплю росы, я смогу вырастить папоротник'],
    ['/generate','Хочу сыграть мелодию, только сперва найду три струны'],
  ] as const;
  for (const [path,text] of prompts) {
    const body={text,generationMode:'ai',...(path==='/generate'?{kind:'invent'}:{})};
    const first=await api(path,author,body);
    assert.equal(first.status,201,JSON.stringify(first.data));
    assert.equal(first.data.generated.source,'draft');
    assert.equal(first.data.upgrade?.status,'pending');
    assert.ok(first.data.generated.changed.length);
    assert.equal((await poll(first.data.id)).status,'unchanged');
  }
  assert.equal(calls(),2);
});

test('Сложные правила: строгий результат, свой черновик, проверенная правка и мгновенный кэш',async t=>{
  const text='Маяк зажжётся, когда совёнок соберёт две искры';
  const compact={
    hero:{name:'совёнок',icon:'fox'},
    objects:[{name:'искры',icon:'star',kind:'collectible',count:2},{name:'маяк',icon:'tree',kind:'goal'}],
    rules:[{when:'искры',if:{},then:'собраны'},{when:'маяк',if:{искры:2},then:'зажжётся'}],
    auto:true,changed:[],
  };
  const {api,poll,author,friend,calls}=await fixture(t,async()=>{await sleep(1200);return JSON.stringify(compact);});
  const quick=await api('/v6/compose',author,{text,generationMode:'draft'});
  assert.equal(quick.status,201);
  assert.equal(quick.data.aiAttempts,0);
  assert.ok(quick.data.generated.kept.includes('искры'));
  assert.equal(quick.data.pending,undefined);
  assert.equal(calls(),0);
  const started=performance.now();
  const first=await api('/v6/compose',author,{text,generationMode:'rules'});
  assert.equal(first.status,201);
  assert.ok(performance.now()-started<1000);
  assert.deepEqual(first.data.pending,{id:first.data.id});
  assert.equal(first.data.generated.source,'draft');
  assert.equal((await api('/v6/upgrade/'+first.data.id,friend)).status,404);
  const ready=await poll(first.data.id);
  assert.equal(ready.status,'ready',JSON.stringify(ready));
  assert.equal(ready.draft.parentId,first.data.id);
  assert.equal(ready.draft.generated.source,'model');
  assert.deepEqual(ready.draft.generated.kept,['совёнок','искры','маяк']);
  assert.equal(calls(),1);
  const cache=await api('/v6/compose',friend,{text,generationMode:'rules'});
  assert.equal(cache.status,201);
  assert.equal(cache.data.generated.source,'cache');
  assert.equal(cache.data.pending,undefined);
  assert.equal(cache.data.aiAttempts,0);
  assert.equal(calls(),1);
});

test('Сложные правила: тайм-аут не трогает черновик и статус доступен после перезапуска',async t=>{
  const {api,poll,author,calls,restart}=await fixture(t,async()=>{await sleep(500);return plan;},3,60);
  const first=await api('/v6/compose',author,{text:idea,generationMode:'rules'});
  assert.equal(first.status,201);
  assert.deepEqual(first.data.pending,{id:first.data.id});
  assert.equal((await poll(first.data.id)).status,'failed');
  await restart();
  assert.equal((await poll(first.data.id)).status,'failed');
  const same=await api('/drafts/'+first.data.id+'/v6',author);
  assert.deepEqual(same.data.game,first.data.game);
  assert.deepEqual(same.data.pending,{id:first.data.id});
  assert.equal(calls(),1);
});

test('Играть сразу: две пары зон, правка встречной фразой и честное упрощение без модели', async t => {
  const {api,author,calls} = await fixture(t, async () => plan, 3, 6000, true);
  const create = (text:string) => api('/generate', author, {kind:'invent', text, generationMode:'draft'});
  const pairs = [
    ['Кот закрашивает клетки только в тени, а на солнце нельзя', 'turn-zone-shade-paint'],
    ['Кот закрашивает клетки только на солнце, а в тени нельзя', 'turn-zone-sun-paint'],
    ['Фонарь потухнет, как только на него упадёт первая капля дождя', 'turn-zone-rain-lamp'],
    ['Фонарь потухнет, как только на него упадёт вторая капля дождя', 'turn-zone-rain-lamp2'],
  ] as const;
  for (const [i, [text, id]] of pairs.entries()) {
    const made = await create(text);
    assert.equal(made.status, 201, text);
    assert.equal(puzzleOf(made.data.game)?.id, id, text);
    assert.equal(made.data.pending, undefined);
    const [other, target] = pairs[i ^ 1];
    const edit = {baseId:made.data.id, text:other};
    const preview = await api('/v6/compose', author, {...edit, preview:true});
    assert.equal(preview.status, 200, other);
    assert.notEqual(preview.data.before, preview.data.after);
    const saved = await api('/v6/compose', author, edit);
    assert.equal(saved.status, 201, other);
    assert.equal(saved.data.parentId, edit.baseId);
    assert.equal(puzzleOf(saved.data.game)?.id, target, other);
  }
  for (const text of ['Кот закрашивает клетки только в тени, а в тени нельзя',
    'Фонарь потухнет, как только на него упадёт третья капля дождя']) {
    const fallback = await create(text);
    assert.equal(fallback.status, 201, text);
    assert.equal(fallback.data.generated?.source, 'draft', text);
    assert.ok(fallback.data.generated.changed.length);
    assert.equal(fallback.data.pending, undefined);
  }
  assert.equal(calls(), 0);
});

test('пилот по умолчанию играет без модели и не подменяет ворота кафе',async t=>{
  const {api,author,calls}=await fixture(t,async()=>plan,3,6000,true);
  const x=await api('/v6/compose',author,{text:'Ворота открываются, когда все овечки в загоне'});
  assert.equal(x.status,201);
  assert.equal(x.data.pending,undefined);
  assert.equal(x.data.aiAttempts,0);
  assert.ok(['овечки','ворота','загон'].every(name=>x.data.generated.kept.includes(name)));
  assert.match(JSON.stringify(x.data.game.presentation),/В загоне/iu);
  assert.doesNotMatch(x.data.game.presentation.title,/кафе/iu);
  assert.equal(calls(),0);
});
