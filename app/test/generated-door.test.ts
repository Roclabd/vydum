import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore, safeV6 } from '../src/server/db.ts';
import { compileGeneratedPlan, generatedPlanFitsIdea, generatedAutoDoorRequested, localGeneratedAutoDoor, type GeneratedPlan } from '../src/shared/v6/generated-plan.ts';
import { boardMove, rendererFor, startBoard } from '../src/shared/v6/board.ts';
import { parseV6 } from '../src/shared/v6/contract.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { tick } from '../src/shared/v6/sim.ts';

const keys: GeneratedPlan = {
  role:'fox', aliases:{star:'key',bridge:'door'},
  objects:[{kind:'star',x:0,y:0},{kind:'star',x:2,y:0},{kind:'bridge',x:1,y:2}],
  // Модель перечислила дверь раньше ключей. Это не должно задержать открытие.
  rules:[
    {when:'bridge',if:[{var:'water',gte:2}],then:[{become:'alibi'}]},
    {when:'star',if:[],then:[{add:'water',value:1},{become:'studied'}]},
  ],
  goal:{kind:'alibi',atLeast:1},
};
const auto = 'Если соберу два ключа, дверь сразу откроется';
const manual = 'Если соберу два ключа, дверь можно открыть';

test('Дверь: последнего ключа достаточно в такте нажатия, без отпускания и без нажатия двери',()=>{
  const hit = compileGeneratedPlan(keys,auto);
  assert.ok(hit && hit.plan.autoDoor);
  assert.equal(hit.proof.certificate.trajectory.length,2);
  assert.equal(hit.proof.witnesses.length,1);
  assert.equal(rendererFor(hit.game),'tap');
  assert.ok(safeV6(hit.game));
  assert.ok(hit.game.presentation.hints?.some(h=>h.includes('откроется сама')));
  assert.equal(hit.game.presentation.names?.star,'ключ');
  const copy = parseV6(JSON.parse(JSON.stringify(hit.game)));
  assert.ok(copy);
  for (const g of [hit.game,copy]) {
    const play = (path:number[])=>path.reduce(boardMove,startBoard(g)).state;
    for (const path of [[7],[0],[0,0,7],[2,2,7]]) {
      const state = play(path);
      assert.equal(state.won,false);
      assert.equal(state.objects.find(o=>o.id==='tile-2')?.kind,'bridge');
    }
    for (const [first,last] of [[0,2],[2,0]]) {
      const press=tick(g,play([first]),{cell:last,down:true});
      assert.ok(press.state.won);
      assert.ok(press.became.some(x=>x.obj==='tile-2' && x.kind==='alibi'));
      assert.ok(play([first,last]).won);
    }
    const {blocked,allowed,cell}: {blocked:number[];allowed:number[];cell:number} = hit.proof.witnesses[0];
    assert.equal(cell,7);
    assert.ok(!allowed.includes(cell));
    assert.equal(play(blocked).won,false);
    assert.ok(play(allowed).won && replayWins(g,certifyV6(g)!));
  }
});

test('«Можно открыть» требует третьего касания, даже если модель предлагает автомат',()=>{
  const hit = compileGeneratedPlan(keys,manual);
  assert.ok(hit && !hit.plan.autoDoor);
  const twoKeys = [0,2].reduce(boardMove,startBoard(hit.game));
  assert.equal(twoKeys.state.won,false);
  assert.ok(boardMove(twoKeys,7).state.won);
  for (const text of [manual,'Собери 2 ключа, потом открой дверь',
    'Когда соберу два ключа, смогу сразу открыть дверь']) {
    assert.ok(generatedPlanFitsIdea(hit.plan,text),text);
    assert.equal(compileGeneratedPlan({...keys,autoDoor:true},text),undefined);
    assert.equal(generatedPlanFitsIdea({...keys,autoDoor:true},text),false);
  }
  assert.equal(compileGeneratedPlan({...keys,aliases:{star:'key'},autoDoor:true}),undefined);
  assert.equal(generatedPlanFitsIdea(keys,auto),false);
});

test('Порядок слов, отрицание и числа проверяются отдельно от победы',()=>{
  for (const text of [auto,'Дверь сама откроется, как только соберу два ключа',
    'Когда возьму 2 ключа, автоматически откроется дверь',
    'Пока не соберу два ключа, дверь не откроется']) {
    const hit = compileGeneratedPlan(keys,text);
    assert.ok(hit && hit.plan.autoDoor && generatedPlanFitsIdea(hit.plan,text),text);
  }
  const hit=compileGeneratedPlan(keys,auto)!;
  for (const text of [auto.replace('два','три'),auto.replace('сразу','не'),manual,
    'Если дверь откроется, соберу два ключа']) assert.equal(generatedPlanFitsIdea(hit.plan,text),false,text);
});

test('В кэше остаётся действие, а не только число ключей. Старая запись пересобирается по идее',t=>{
  const db=openStore(':memory:');
  t.after(()=>db.close());
  const cache=db.generatedTemplates, key=cache.keyFor(auto);
  assert.ok(cache.put(key,keys));
  const compiled=compileGeneratedPlan(cache.get(key),auto);
  assert.ok(compiled?.plan.autoDoor && db.proveV6(compiled.game)?.certificate);
  assert.ok(cache.put(key,compiled.plan));
  assert.deepEqual(compileGeneratedPlan(cache.get(key)),compiled);
  assert.deepEqual(compileGeneratedPlan(cache.get(key),auto),compiled);
  assert.equal(compileGeneratedPlan(cache.get(key),manual),undefined);
});

test('Одного из двух условий недостаточно, в любом порядке собирания',()=>{
  const both = structuredClone(keys);
  both.objects.push({kind:'note',x:1,y:1});
  both.rules.push({when:'note',if:[],then:[{add:'light',value:1},{become:'studied'}]});
  both.rules[0].if.push({var:'light',gte:1});
  const text='Когда соберу два ключа и одну ноту, дверь откроется сама';
  const hit=compileGeneratedPlan(both,text);
  assert.ok(hit && generatedPlanFitsIdea(hit.plan,text));
  const play=(path:number[])=>path.reduce(boardMove,startBoard(hit.game)).state;
  assert.equal(hit.proof.witnesses.length,2);
  for (const {allowed,blocked} of hit.proof.witnesses) {
    assert.ok(play(allowed).won);
    assert.equal(play(blocked).won,false);
  }
  assert.equal(play([4,0,7]).won,false);
  assert.equal(play([0,2,7]).won,false);
  assert.ok(play([0,2,4]).won);
  assert.ok(play([4,2,0]).won);
});

test('Без модели: 1–3 ключа, без отброшенных ограничений и без перехвата ручного режима',()=>{
  for (const [text,n] of [
    ['Дверь сразу откроется, когда найду один ключ',1],
    [auto,2],
    ['Собери 2 ключа, и дверь откроется сама',2],
    ['Дверь сразу же откроется после того, как соберу оба ключа',2],
    ['Я робот, если собрал два ключа, дверь тут же откроется',2],
    ['Как только соберу три ключа, дверь сама откроется',3],
  ] as const) {
    assert.ok(generatedAutoDoorRequested(text));
    const hit = localGeneratedAutoDoor(text);
    assert.ok(hit?.plan.autoDoor,text);
    if (text.startsWith('Я робот')) assert.equal(hit.plan.role,'robot');
    assert.equal(hit.proof.certificate.trajectory.length,n);
    assert.ok(replayWins(hit.game,hit.proof.certificate));
  }
  for(const text of [manual,'Когда соберу два ключа, смогу сразу открыть дверь',
    'Собери два ключа и сразу открой дверь','Дверь откроется, когда соберу два ключа']) {
    assert.equal(generatedAutoDoorRequested(text),false,text);
    assert.equal(localGeneratedAutoDoor(text),undefined,text);
  }
  for(const text of [auto+' и зажжётся свет',auto.replace('два','четыре'),auto.replace('два ключа','ключи'),
    auto.replace('соберу','не соберу'),auto.replace('два ключа','два ключа и ноту')])
    assert.equal(localGeneratedAutoDoor(text),undefined,text);
});
