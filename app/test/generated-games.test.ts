import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatedDailyCap, generatedGames } from '../src/server/generated-games.ts';
import { openStore } from '../src/server/db.ts';

const idea = 'Кот сможет заметить виновника только после изучения двух следов';
const encoded = JSON.stringify({
  role:'cat',
  objects:[{kind:'track',x:0,y:0},{kind:'track',x:2,y:0},{kind:'suspect',x:1,y:2}],
  rules:[
    {when:'track',if:[],then:[{add:'count',value:1},{become:'studied'}]},
    {when:'suspect',if:[{var:'count',gte:2}],then:[{become:'culprit'}]},
  ],
  goal:{kind:'culprit',atLeast:1},
});
const fresh = () => new AbortController().signal;

test('рублёвый резерв и ограничение запросов действуют вместе; без тарифа лимит нулевой',()=>{
  const env = {
    VYDUM_GENERATED_DAILY_CALLS:'50',VYDUM_GENERATED_DAILY_BUDGET_KOPEKS:'1950',
    VYDUM_GENERATED_MAX_CALL_KOPEKS:'400',
  };
  assert.equal(generatedDailyCap(env),4);
  assert.equal(generatedDailyCap({...env,VYDUM_GENERATED_DAILY_CALLS:'2'}),2);
  assert.equal(generatedDailyCap({...env,VYDUM_GENERATED_MAX_CALL_KOPEKS:'0'}),0);
  assert.equal(generatedDailyCap({...env,VYDUM_GENERATED_DAILY_BUDGET_KOPEKS:'2.5'}),0);
  assert.equal(generatedDailyCap({VYDUM_GENERATED_DAILY_CALLS:'50'}),0);
});

test('идентичная идея читается без модели в Economy; другой порог и отказ не кэшируются',async(t)=>{
  const db = openStore(':memory:');
  t.after(()=>db.close());
  let calls = 0;
  const service = generatedGames(db,{async complete() { calls++; return encoded; }},2);
  assert.deepEqual(await service.propose(idea,fresh(),false),{reason:'unavailable',calls:0});
  assert.equal(calls,0);
  const a = await service.propose(idea,fresh());
  assert.ok('source' in a && a.source === 'model');
  const b = await service.propose('  '+idea.toUpperCase().replace(' сможет ','  сможет ')+'  ',fresh(),false);
  assert.ok('source' in b && b.source==='cache');
  assert.deepEqual(a.compiled.game,b.compiled.game);
  const noKey = await generatedGames(db,undefined,0).propose(idea,fresh());
  assert.ok('source' in noKey && noKey.source==='cache');
  assert.deepEqual(await service.propose(idea.replace('двух','трёх'),fresh()),{reason:'unverified',calls:1});
  assert.deepEqual(await service.propose(idea.replace('двух','трёх'),fresh()),{reason:'limit',calls:0});
  assert.equal(calls,2);
});

test('тайм-аут не создаёт шаблон, дубликат не расходует вызов, поздний ответ игнорируется',async(t)=>{
  const db = openStore(':memory:');
  t.after(()=>db.close());
  let resolve!: (value:string)=>void, calls = 0;
  const late = new Promise<string>(done=>{ resolve=done; });
  const service = generatedGames(db,{async complete() { calls++; return late; }},1,50);
  // AbortSignal.timeout is unref'd natively; keep this short test alive.
  const alive = setTimeout(()=>{},250);
  t.after(()=>clearTimeout(alive));
  const pending = service.propose(idea,fresh());
  assert.deepEqual(await service.propose(idea,fresh()),{reason:'busy',calls:0});
  assert.deepEqual(await pending,{reason:'unavailable',calls:1});
  resolve(encoded);
  assert.deepEqual(await service.propose(idea,fresh()),{reason:'limit',calls:0});
  assert.equal(calls,1);
});

test('нормализация маршрута совпадает с ключом кэша, а обычная последовательность — не новое условие',async()=>{
  const {generatedConditionText} = await import('../src/server/generated-games.ts');
  assert.equal(generatedConditionText('  ТОЛЬКО  ПОСЛЕ сбора двух звёзд строю мост'),true);
  assert.equal(generatedConditionText('Сначала смотрю рецепт, потом готовлю по памяти'),false);
});
