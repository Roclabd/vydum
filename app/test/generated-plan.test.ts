import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileGeneratedPlan, generatedPlanFitsIdea, type GeneratedPlan } from '../src/shared/v6/generated-plan.ts';
import { startBoard, boardMove } from '../src/shared/v6/board.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { parseV6 } from '../src/shared/v6/contract.ts';
import { safeV6 } from '../src/server/db.ts';

const stars: GeneratedPlan = {
  role:'cat',
  objects:[{kind:'star',x:0,y:0},{kind:'star',x:2,y:0},{kind:'bridge',x:1,y:2}],
  rules:[
    {when:'star',if:[],then:[{add:'count',value:1},{become:'studied'}]},
    {when:'bridge',if:[{var:'count',gte:2}],then:[{become:'alibi'}]},
  ],
  goal:{kind:'alibi',atLeast:1},
};
const mystery: GeneratedPlan = {
  role:'cat',
  objects:[{kind:'track',x:0,y:0},{kind:'track',x:2,y:0},{kind:'suspect',x:1,y:2}],
  rules:[
    {when:'track',if:[],then:[{add:'count',value:1},{become:'studied'}]},
    {when:'suspect',if:[{var:'count',gte:2}],then:[{become:'culprit'}]},
  ],
  goal:{kind:'culprit',atLeast:1},
};
const lab: GeneratedPlan = {
  role:'fox',
  objects:[{kind:'berry',x:4,y:0},{kind:'track',x:2,y:4},{kind:'note',x:1,y:1},{kind:'suspect',x:2,y:2}],
  rules:[
    {when:'berry',if:[],then:[{add:'count',value:1},{become:'studied'}]},
    {when:'track',if:[{var:'count',gte:1}],then:[{add:'light',value:1},{become:'studied'}]},
    {when:'note',if:[],then:[{add:'sound',value:1},{become:'studied'}]},
    {when:'suspect',if:[{var:'sound',gte:1},{var:'light',gte:1}],then:[{become:'culprit'}]},
  ],
  goal:{kind:'culprit',atLeast:1},
};

test('Модель v6: на настоящей доске нельзя открыть дверь дважды нажав один ключ',()=>{
  const keys: GeneratedPlan = {...stars,aliases:{star:'key',bridge:'door'}};
  const hit = compileGeneratedPlan(keys);
  assert.ok(hit);
  assert.equal(hit.proof.witnesses.length,1);
  assert.equal(safeV6(hit.game),true);
  assert.ok(hit.game.presentation.hints?.some(h=>h.includes('ключ')&&h.includes('дверь')));
  assert.ok(JSON.stringify(hit.game).length<4096);
  const copy = parseV6(JSON.parse(JSON.stringify(hit.game)));
  assert.ok(copy);
  for (const g of [hit.game,copy]) {
    const play = (path:number[]) => path.reduce(boardMove,startBoard(g)).state;
    assert.equal(play([7]).won,false);
    assert.equal(play([0,0,7]).won,false);
    assert.equal(play([0,7,2,7]).won,true);
    assert.equal(play([2,0,7]).won,true);
    assert.ok(replayWins(g,hit.proof.certificate));
    assert.ok(replayWins(g,certifyV6(g)!));
    const {blocked,allowed}: {blocked:number[];allowed:number[]} =hit.proof.witnesses[0];
    assert.equal(play(blocked).won,false);
    assert.equal(play(allowed).won,true);
  }
  assert.deepEqual(compileGeneratedPlan(JSON.parse(JSON.stringify(hit.plan))),hit);
});

test('Несколько правил: цепочка и два одновременных условия проверяются по отдельности',()=>{
  const game = compileGeneratedPlan(lab);
  assert.ok(game);
  assert.equal(game.game.world.w,5);
  assert.equal(game.game.world.h,5);
  const play = (path:number[])=>path.reduce(boardMove,startBoard(game.game)).state;
  assert.equal(play([4,22,12]).won,false);
  assert.equal(play([22,6,12]).won,false);
  assert.equal(play([22,4,6,12]).won,false);
  assert.equal(play([6,4,22,12]).won,true);
  assert.equal(game.proof.witnesses.length,3);
  for (const w of game.proof.witnesses) {
    assert.equal(w.blocked.at(-1),w.allowed.at(-1));
    assert.equal(play(w.blocked).won,false);
    const before = play(w.blocked).objects.find(o=>o.kind!=='hero'&&o.y*5+o.x===w.cell);
    const after = play(w.allowed).objects.find(o=>o.kind!=='hero'&&o.y*5+o.x===w.cell);
    assert.notEqual(before?.kind,after?.kind);
  }
});

test('Отказ: непроверенные строки, пропуск условия, лишние поля и недостижимая цель',()=>{
  const [a,b]=stars.rules;
  for (const invalid of [
    null, [], {}, 'random', {...stars,role:'other'}, {...stars,comment:'private'},
    {...stars, objects:[stars.objects[0],stars.objects[0],stars.objects[2]]},
    {...stars, objects:[...stars.objects,{x:4,y:7,kind:'bridge'}]},
    {...stars, goal:{kind:'alibi',atLeast:2}},
    {...stars, rules:[a,{...b,if:[]}]},
    {...stars, rules:[a,{...b,if:[{var:'count',gte:1}]}]},
    {...stars, rules:[a,{...b,if:[{var:'count',gte:3}]}]},
    {...stars, rules:[a,{...b,then:[{become:'star'}]}]},
    {...stars, rules:[a,{...b,then:[{become:'alibi'},{become:'studied'}]}]},
    {...stars, rules:[{...a,then:[{add:'count',value:1}]},b]},
    {...stars, rules:[{...a,then:[{add:'count',value:1,extra:true},{become:'studied'}]},b]},
    {...stars, rules:[{...a,then:[{add:'count',value:2},{become:'studied'}]},b]},
  ]) assert.equal(compileGeneratedPlan(invalid),undefined);
});

test('Циклическая зависимость не превращается в «решаемую» пустую декорацию',()=>{
  const bad = structuredClone(lab);
  bad.rules[0].if=[{var:'count',gte:1}];
  bad.rules[1].if=[];
  assert.equal(compileGeneratedPlan(bad),undefined);
});

test('Семантика: числа, роли, точные предметы, условие в начале и в конце',()=>{
  for (const text of ['Я кот, найди виновника, только когда изучишь два следа',
    'Кот сможет заметить виновника только после изучения двух следов',
    'Я кот. Нажми на подозреваемого, когда изучишь два следа',
    'Игра про кота. Только когда изучены два отпечатка лап, покажется виновник',
    'Если изучу 2 следа, тогда найду виновника']) assert.ok(generatedPlanFitsIdea(mystery,text),text);
  for (const text of ['Я кот. Собери две звезды, только тогда открой мост',
    'Открой мост только после двух звёзд', 'Если возьмёшь 2 звезды, открой мост'])
    assert.ok(generatedPlanFitsIdea(stars,text),text);
  const keys:GeneratedPlan = {...stars,aliases:{star:'key',bridge:'door'}};
  assert.ok(generatedPlanFitsIdea(keys,'Дверь откроется только когда соберу два ключа'));
  assert.ok(!generatedPlanFitsIdea(stars,'Дверь откроется только когда соберу два ключа'));
  for (const text of ['Найди виновника после трёх следов','Я лиса, изучи два следа, найди виновника',
    'Если ответил на две загадки, откроется тайная дверь', 'Лети и найди виновника по двум следам',
    'Если я нажму на подозреваемого, тогда изучу 2 следа', 'Найди виновника, следов не надо',
    'Нажми на два следа, открой мост']) assert.equal(generatedPlanFitsIdea(mystery,text),false,text);
  const swapped: GeneratedPlan = {...stars, rules:[{...stars.rules[0],then:[{add:'count',value:1},{become:'lake'}]},stars.rules[1]]};
  assert.ok(compileGeneratedPlan(swapped));
  assert.equal(generatedPlanFitsIdea(swapped,'Собери две звезды, потом открой мост'),false);
});

test('Содержание условия: «как только», парное «пока не» и заготовка моста',()=>{
  const keys: GeneratedPlan = {...stars,aliases:{star:'key',bridge:'door'}};
  for (const text of ['Пока не соберу два ключа, дверь не откроется',
    'Дверь не откроется, пока не соберу 2 ключа',
    'Как только соберу два ключа, открой дверь',
    'Дверь откроется, как только соберу два ключа'])
    assert.ok(generatedPlanFitsIdea(keys,text),text);
  for (const text of ['Дверь не откроется, когда соберу два ключа',
    'Если не соберу 2 ключа, дверь откроется', 'Дверь откроется, пока не соберу два ключа'])
    assert.equal(generatedPlanFitsIdea(keys,text),false,text);
  const bridge = structuredClone(stars);
  bridge.objects[2].kind='span';
  bridge.rules[1].when='span';
  bridge.rules[1].then=[{become:'bridge'}];
  bridge.goal.kind='bridge';
  assert.ok(compileGeneratedPlan(bridge));
  for (const text of ['Кот сможет построить мост из пролёта только когда соберёт две звезды',
    'Если соберу две звезды, построй мост', 'Сначала собираю две звезды, а потом строю мост'])
    assert.ok(generatedPlanFitsIdea(bridge,text),text);
  assert.equal(generatedPlanFitsIdea(bridge,'Построй мост, потом собери две звезды'),false);
});
