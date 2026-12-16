import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compileGeneratedPlan, compileGeneratedPlanDetailed, type GeneratedPlanRejectStage,
} from '../src/shared/v6/generated-plan.ts';

const idea='Когда посажены два семени, сад расцветает';
const garden={
  hero:{name:'Я',icon:'cat'},
  objects:[{name:'семени',icon:'bud',kind:'collectible',count:2},{name:'сад',icon:'tree',kind:'goal'}],
  rules:[{when:'семени',then:'посажены'},{when:'сад',if:{семени:2},then:'расцвёл'}],
  auto:true,
};
const note={
  role:'fox',
  objects:[{kind:'note',x:1,y:1},{kind:'suspect',x:2,y:2}],
  rules:[
    {when:'note',if:[],then:[{add:'sound',value:1},{become:'studied'}]},
    {when:'suspect',if:[{var:'sound',gte:1}],then:[{become:'culprit'}]},
  ],
  goal:{kind:'culprit',atLeast:1},
};

function rejected(stage:GeneratedPlanRejectStage, raw:unknown, text?:string) {
  // Результат отказа не содержит сообщения валидатора, слов ребёнка или ответа модели.
  assert.deepEqual(compileGeneratedPlanDetailed(raw,text),{stage});
  assert.equal(compileGeneratedPlan(raw,text),undefined);
}

test('Этап диагностики: схема и связи проверяются раньше сверки с идеей',()=>{
  const broken={...garden,rules:[garden.rules[0],{...garden.rules[1],if:{ресурс:2}}]};
  rejected('schema',{...broken,extra:'не включать в журнал'},'иная идея');
  rejected('mechanics',broken,'иная идея');
  rejected('mechanics',{...note,objects:[note.objects[0],{...note.objects[1],x:1,y:1}]});
});

test('Этап диагностики: отличаем чужое имя и подпись от неверного количества или действия',()=>{
  rejected('names',{...garden,hero:{name:'Попугай',icon:'cat'}},idea);
  rejected('names',{...garden,rules:[garden.rules[0],{...garden.rules[1],then:'на орбите'}]},idea);
  rejected('intent',garden,idea.replace('два','три'));
  rejected('intent',garden,'Сад не расцветает, когда посажены два семени');
});

test('Этап диагностики: победа с пропуском циклического условия не проходит симуляцию',()=>{
  rejected('simulation',{
    ...note,
    objects:[...note.objects,{kind:'berry',x:4,y:0}],
    rules:[...note.rules,{when:'berry',if:[{var:'count',gte:1}],then:[{add:'count',value:1},{become:'studied'}]}],
  });
});

test('Диагностика не меняет ни один формат принятого плана и не попадает в кэш',()=>{
  for (const [raw,text] of [[garden,idea],[note,undefined]] as const) {
    const original=structuredClone(raw);
    const result=compileGeneratedPlanDetailed(raw,text);
    assert.ok(result.stage==='accepted');
    assert.deepEqual(result.compiled,compileGeneratedPlan(raw,text));
    assert.deepEqual(compileGeneratedPlanDetailed(JSON.parse(JSON.stringify(result.compiled.plan)),text),result);
    assert.equal('stage' in result.compiled,false);
    assert.deepEqual(raw,original);
  }
});
