import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { createApp } from '../src/server/http.ts';
import { openStore } from '../src/server/db.ts';
import { boardMove, startBoard } from '../src/shared/v6/board.ts';
import { GENERATED_CARDS } from '../src/shared/v6/generated-card-list.ts';

const detective = 'Кот сможет заметить виновника только после изучения двух следов';
const compiledAnswer = JSON.stringify({
  role:'cat',
  objects:[{kind:'track',x:0,y:0},{kind:'track',x:2,y:0},{kind:'suspect',x:1,y:2}],
  rules:[
    {when:'track',if:[],then:[{add:'count',value:1},{become:'studied'}]},
    {when:'suspect',if:[{var:'count',gte:2}],then:[{become:'culprit'}]},
  ],
  goal:{kind:'culprit',atLeast:1}
});
const plan = '{"clarify":true}';

async function setup(t:TestContext, queue:string[], daily=6) {
  process.env.VYDUM_V6='on';
  t.after(()=>delete process.env.VYDUM_V6);
  const reserva=createServer();
  await new Promise<void>(resolve=>reserva.listen(0,'127.0.0.1',resolve));
  const address=reserva.address();
  assert.ok(address&&typeof address==='object');
  await new Promise<void>(resolve=>reserva.close(()=>resolve()));
  const origin='http://127.0.0.1:'+address.port;
  const dir=await mkdtemp(join(tmpdir(),'vydum-upgrade-'));
  const store=openStore(join(dir,'fixture.sqlite'));
  const calls:string[]=[];
  const app=createApp({store,origin,dist:'dist',generatedDrafts:true,generatedDailyCalls:daily,generatedTimeoutMs:1200,
    generatedProvider:{mock:true,async complete(_idea, format){calls.push(format); return queue.shift() ?? plan;}}});
  await new Promise<void>((resolve,reject)=>{app.once('error',reject); app.listen(address.port,'127.0.0.1',resolve);});
  t.after(async()=>{ await new Promise<void>(resolve=>app.close(()=>resolve()));store.close();await rm(dir,{recursive:true,force:true}); });
  const request = async (path:string, token='', body?:object, key=randomUUID()) => {
    const res=await fetch(origin+'/api'+path,{ method:body?'POST':'GET',body:body&&JSON.stringify(body),headers:{
      Origin:origin,Cookie:token,'Content-Type':'application/json','Idempotency-Key':key,
    }});
    return {status:res.status,data:await res.json(),token:(res.headers.get('set-cookie')??'').split(';')[0]};
  };
  const author=await request('/session','',{nickname:'Добрый Енот 3'});
  const friend=await request('/session','',{nickname:'Тихий Ёжик 7'});
  assert.equal(author.status,201);
  assert.equal(friend.status,201);
  return {request,author:author.token,friend:friend.token,calls,store};
}

test('обычная форма: битый ответ → один ремонт → победа и повтор без запроса',async(t)=>{
  const {request,author,friend,calls}=await setup(t,['не JSON',compiledAnswer],2);
  const made=await request('/generate',author,{kind:'invent',text:detective});
  assert.equal(made.status,201,JSON.stringify(made.data));
  assert.equal(made.data.generated.source,'model');
  assert.equal(made.data.aiAttempts,2);
  assert.equal(made.data.generated.changed.length,0);
  assert.equal(calls.length,2);
  assert.ok(!calls[1].includes('не JSON'));
  for (const [path, won] of [[[7],false],[[0,7],false],[[0,2,7],true]] as const) {
    assert.equal(path.reduce(boardMove,startBoard(made.data.game)).state.won,won);
  }
  const again=await request('/v6/compose',friend,{text:detective});
  assert.equal(again.status,201);
  assert.equal(again.data.generated.source,'cache');
  assert.equal(again.data.aiAttempts,0);
  assert.notEqual(again.data.id,made.data.id);
  assert.equal(calls.length,2);
});

test('пробная игра и улучшение: прежний черновик неизменен; повтор и другой игрок не тратят вызов',async(t)=>{
  const {request,author,friend,calls,store}=await setup(t,[plan,compiledAnswer],3);
  const createKey=randomUUID();
  const draft=await request('/v6/compose',author,{text:detective},createKey);
  assert.equal(draft.status,201,JSON.stringify(draft.data));
  assert.equal(draft.data.generated.source,'draft');
  assert.equal(draft.data.generated.canUpgrade,true);
  assert.match(draft.data.generated.changed[0],/^Вместо/);
  assert.equal(draft.data.aiAttempts,1);
  assert.ok(store.proveV6(draft.data.game)?.certificate);
  const restored=await request('/drafts/'+draft.data.id+'/v6',author);
  const replay=await request('/v6/compose',author,{text:detective},createKey);
  assert.deepEqual(restored.data.generated,draft.data.generated);
  assert.deepEqual(replay.data.generated,draft.data.generated);
  const path='/v6/upgrade/'+draft.data.id;
  assert.equal((await request(path,friend,{text:detective})).status,404);
  assert.equal(calls.length,1);
  const key=randomUUID();
  const result=await request(path,author,{text:detective},key);
  assert.equal(result.status,201,JSON.stringify(result.data));
  assert.equal(result.data.upgrade.status,'improved');
  assert.equal(result.data.parentId,draft.data.id);
  assert.equal(result.data.generated.source,'model');
  const repeated=await request(path,author,{text:detective},key);
  assert.equal(repeated.status,200);
  assert.equal(repeated.data.id,result.data.id);
  assert.equal(repeated.data.aiAttempts,1);
  assert.equal(calls.length,2);
  assert.deepEqual((await request('/drafts/'+draft.data.id+'/v6',author)).data.game,draft.data.game);
});

test('черновик без вызова, честная неудача улучшения, 5 карточек и автоматическая дверь без модели',async(t)=>{
  const {request,author,friend,calls}=await setup(t,[plan],1);
  const draft=await request('/v6/compose',author,{text:detective,generationMode:'draft'});
  assert.equal(draft.status,201);
  assert.equal(draft.data.generated.source,'draft');
  assert.equal(draft.data.aiAttempts,0);
  const path='/v6/upgrade/'+draft.data.id;
  const key=randomUUID();
  const failed=await request(path,author,{text:detective},key);
  assert.equal(failed.status,200);
  assert.equal(failed.data.upgrade.status,'unchanged');
  assert.equal(failed.data.id,draft.data.id);
  assert.equal(failed.data.aiAttempts,1);
  const duplicate=await request(path,author,{text:detective},key);
  assert.equal(duplicate.data.id,draft.data.id);
  assert.equal(duplicate.data.aiAttempts,1);
  for (const card of GENERATED_CARDS) {
    const a=await request('/generate',friend,{kind:'invent',text:card.text});
    assert.equal(a.status,201,card.title);
    assert.equal(a.data.generated.source,'card',card.title);
    assert.equal(a.data.aiAttempts,0);
  }
  const auto=await request('/v6/compose',author,{text:'Собери 2 ключа, и дверь откроется сама'});
  assert.equal(auto.status,201,JSON.stringify(auto.data));
  assert.equal(auto.data.generated.source,'card');
  assert.equal(auto.data.aiAttempts,0);
  const keyCells=auto.data.game.world.objects.filter((x:{kind:string})=>x.kind==='star').map((x:{x:number;y:number})=>x.y*auto.data.game.world.w+x.x);
  assert.equal(keyCells.length,2);
  assert.equal(keyCells.slice(0,1).reduce(boardMove,startBoard(auto.data.game)).state.won,false);
  assert.equal(keyCells.reduce(boardMove,startBoard(auto.data.game)).state.won,true);
  assert.equal(calls.length,1);
});
