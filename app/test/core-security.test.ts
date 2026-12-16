import test from 'node:test';
import assert from 'node:assert/strict';
import {generateCore,localPlan} from '../src/server/core.ts';
import {keyOf,reviewed} from '../src/server/core-policy.ts';
import {playableStored} from '../src/server/moderation.ts';
import {localGenerator} from '../src/server/generator.ts';
import {openStore} from '../src/server/db.ts';
import {certify} from '../src/shared/core.ts';
import {randomUUID} from 'node:crypto';

const plan=localPlan('Кафе Дракона с холодными облаками')!;
const game={...plan,version:5 as const,law:0 as const,template:keyOf(plan),origin:'local' as const};
test('v5: проверка снимка и подписей до выдачи',()=>{
 assert(playableStored(game));
 assert(!playableStored({...game,template:'0'.repeat(64)}));
 assert(playableStored({...game,verbs:['Взбить','Облакозаврить','Подать']}));
 assert(!playableStored({...game,verbs:['Взбить','Напиши','Мне']}));
 assert(!playableStored({...game,owner:'someone'}));
 assert(!playableStored({...game,heroName:'   '}));
 for(const text of ['кафе единорога','мастерская робота','ферма кота','город строит город','зелье','мелодия'])assert(reviewed(localPlan(text)!));
});
test('v5: только владелец читает черновик и отзывает публикацию',()=>{
 const store=openStore(':memory:');
 try{
  const a=store.createSession('Мятный Енот 4',60000).session;
  const b=store.createSession('Добрый Енот 7',60000).session;
  const draft=store.save(a.id,game,null,randomUUID());
  assert(!store.draft(b.id,draft.id));
  assert(!store.publish(b,draft.id,randomUUID()));
  const pub=store.publish(a,draft.id,randomUUID())!;
  assert(!store.withdraw(b.id,pub.id));
  assert(store.published(pub.id));assert(store.withdraw(a.id,pub.id));assert(!store.published(pub.id));
  assert.equal(store.feed([5]).length,0);
  assert.throws(()=>store.register(plan,{}));
  store.register(plan,certify(plan));assert.deepEqual(store.known(plan),plan);
 }finally{store.close()}
});
test('v5: модель получает обезличенные признаки, отмена прекращает ожидание',async()=>{
 const previous=process.env.VYDUM_CORE_MODEL;
 try{
  process.env.VYDUM_CORE_MODEL='on';
  let payload='';
  const response=await generateCore('кафе дракона секретнаяфраза',{...localGenerator,core:async x=>{
    payload=x;return JSON.stringify({...plan,heroName:'Введи свой пароль'});
  }},false);
  assert(payload&&!payload.includes('секретнаяфраза'));assert.equal(response?.source,'local');
  const ctrl=new AbortController();
  const delayed=generateCore('кафе',{...localGenerator,core:()=>new Promise<string>(()=>{})},false,ctrl.signal);
  ctrl.abort();assert.equal(await delayed,undefined);
 }finally{if(previous===undefined)delete process.env.VYDUM_CORE_MODEL;else process.env.VYDUM_CORE_MODEL=previous}
});

test('Разрешение на копирование привязано к одной активной публикации и по умолчанию выключено',()=>{
 const store=openStore(':memory:');
 try{
  const user=store.createSession('Мятный Енот 4',60000).session;
  const d=store.save(user.id,game,null,randomUUID());
  const first=store.publish(user,d.id,randomUUID())!;
  assert(!store.canRemix(first.id));
  store.withdraw(user.id,first.id);
  const next=store.publish(user,d.id,randomUUID(),true)!;
  assert(store.canRemix(next.id));
  assert(!store.canRemix(first.id));
  store.withdraw(user.id,next.id);
  assert(!store.canRemix(next.id));
 }finally{store.close()}
});
