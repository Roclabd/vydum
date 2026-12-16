import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialTick,stepClock,printSteps} from '../src/shared/stamp-clock.ts';

test('M139 × M134: счётчик запускает штамп после каждого третьего шага с задержкой в один шаг',()=>{
  const clock={period:3,delay:1} as const;
  let state=initialTick();
  for(let i=0;i<3;i++)state=stepClock(clock,state);
  assert.deepEqual(state,{steps:3,sent:true,queue:[4],print:false});
  assert.deepEqual(stepClock(clock,state),{steps:4,sent:false,queue:[],print:true});
  assert.deepEqual(printSteps(clock,10),[4,7,10]);
  assert.deepEqual(printSteps({...clock,period:2},10),[3,5,7,9]);
  assert.deepEqual(printSteps({...clock,delay:0},10),[3,6,9]);
});

test('Отложенная печать и отправка следующего импульса могут совпасть',()=>{
  const clock={period:2,delay:2} as const;
  let state=initialTick();
  for(let i=0;i<4;i++)state=stepClock(clock,state);
  assert.deepEqual(state,{steps:4,sent:true,queue:[6],print:true});
  assert.deepEqual(printSteps(clock,8),[4,6,8]);
});
