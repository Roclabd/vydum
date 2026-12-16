import { test, type TestContext } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { requestIdea } from '../src/shared/fidelity.ts';
import { boardMove, rendererFor, startBoard } from '../src/shared/v6/board.ts';
import { openStore } from '../src/server/db.ts';
import { exactOutput, playableReplacement, previewOutput } from '../src/server/generated-draft.ts';

function session(t:TestContext) {
  const store=openStore(':memory:');
  t.after(()=>store.close());
  function draft(text:string) {
    const d=playableReplacement(requestIdea(text),store);
    assert.ok(d);
    assert.equal(rendererFor(d.game),'tap');
    assert.doesNotMatch(JSON.stringify(d.game.presentation),/кафе/iu);
    assert.match(d.changed[0],/^Вместо/);
    for (const word of d.kept) {
      assert.ok(text.toLowerCase().split(/[^а-яё]+/u).includes(word),word);
      assert.ok(Object.values(d.game.presentation.names!).includes(word),word);
    }
    const play=(path:number[])=>path.reduce(boardMove,startBoard(d.game)).state;
    const steps=d.proof.trajectory.map(m=>m.cell);
    assert.equal(play(steps).won,true);
    assert.equal(play(steps.slice(0,-1)).won,false);
    return {...d,play,steps};
  }
  return {store,draft};
}

test('черновик: автоматический порог, две одинаковые кнопки не заменяют разные, ручное открытие отдельно',t=>{
  const {draft}=session(t);
  const automatic=draft('Калитка распахнётся, когда соберу три самоцвета');
  assert.equal(automatic.id,'draft-gate');
  assert.deepEqual(automatic.kept,['самоцвета','калитка']);
  assert.equal(automatic.steps.length,3);
  assert.equal(automatic.play([0,2,2,7]).won,false);
  assert.equal(automatic.play([0,2,4]).won,true);
  const manual=draft('Собери 2 жетона, потом можно открыть сундук');
  assert.equal(manual.play([0,2]).won,false);
  assert.equal(manual.play([0,2,7]).won,true);
});

test('черновик: воздействие зоны действительно меняет соседний объект',t=>{
  const {draft}=session(t);
  const hot=draft('Шоколадка тает на солнце');
  assert.equal(hot.id,'draft-zone');
  assert.deepEqual(hot.kept,['шоколадка','солнце']);
  assert.equal(hot.play([4,3]).won,false);
  assert.ok(hot.play([3,4]).objects.some(o=>o.kind==='stream'));
  const cold=draft('Капля замерзает на морозе');
  assert.ok(cold.play([3,4]).objects.some(o=>o.kind==='stone'));
});

test('черновик: порядок важен на пути, но не при сборе',t=>{
  const {draft}=session(t);
  const path=draft('Робот идёт через лабиринт к маяку');
  assert.equal(path.id,'draft-path');
  assert.ok(path.kept.includes('маяку'));
  assert.equal(path.play([8,7,6,5]).won,false);
  const collection=draft('Бобёр собирает четыре бумажных кораблика');
  assert.equal(collection.id,'draft-collect');
  assert.deepEqual(collection.kept,['бобёр','кораблика']);
  assert.equal(collection.steps.length,4);
  assert.equal(collection.play([...collection.steps].reverse()).won,true);
  assert.equal(collection.play([0,0,0,0]).won,false);
});

test('черновик: хранение, публикация и копия с теми же правилами, без личного пояснения',t=>{
  const {store,draft}=session(t);
  const d=draft('Открой сейф, если нашёл пять рубинов');
  const owner=store.createSession('Мягкий Снег 9',60_000).session;
  const bob=store.createSession('Тихий Клён 6',60_000).session;
  const receipt=previewOutput(d.game,0,d.kept,d.changed);
  const saved=store.saveV6(owner.id,d.game,null,randomUUID(),receipt);
  assert.deepEqual(store.v6Draft(owner.id,saved.id)?.generated,receipt);
  const pub=store.publishV6(owner,saved.id,randomUUID(),true)!;
  const item=store.publishedV6(pub.id)!;
  assert.ok(item.allowCopy);
  const copy=store.saveV6(bob.id,{...item.game,revision:{...item.game.revision,parent:null,edit:'copy'}},null,randomUUID());
  assert.equal(copy.generated,undefined);
  assert.equal(d.steps.reduce(boardMove,startBoard(copy.game)).state.won,true);
  for (const source of ['cache','model'] as const) {
    const result=exactOutput(copy.game,source,source==='cache' ? 0 : 1,d.kept,['Без таймера']);
    assert.deepEqual(result.kept,d.kept);
    assert.deepEqual(result.changed,['Без таймера']);
  }
});

test('черновик: нет исходной фразы, ложных совпадений и служебных слов в подписи',t=>{
  const {draft,store}=session(t);
  const unknown=draft('Хочу необычное приключение');
  assert.deepEqual(unknown.kept,[]);
  const privateIdea=draft('Меня зовут Маша, я собираю конфеты');
  assert.doesNotMatch(JSON.stringify(privateIdea),/Маша|зовут/iu);
  assert.equal(playableReplacement(requestIdea(''),store),undefined);
  assert.equal(playableReplacement(requestIdea('Собери звёзды и напиши мой номер телефона'),store),undefined);
});

test('черновик: условие с искрами не заменяется безымянной зоной света',()=>{
  const store=openStore(':memory:');
  try {
    const d=playableReplacement(requestIdea('Фонарь загорается, когда соберу две искры'),store);
    assert.ok(d);
    assert.ok(['фонарь','искры'].every(label=>d.kept.includes(label)));
    const cells=d.game.world.objects.filter(o=>o.kind!=='hero' && o.kind!=='bridge').map(o=>o.y*3+o.x);
    assert.equal(cells.length,2);
    const one=boardMove(startBoard(d.game),cells[0]);
    assert.equal(one.state.won,false);
    assert.equal(boardMove(one,cells[1]).state.won,true);
  } finally {store.close();}
});
