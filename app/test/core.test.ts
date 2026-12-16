import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateCore,localPlan} from '../src/server/core.ts';
import {certify, replay, planSchema} from '../src/shared/core.ts';
import {localGenerator} from '../src/server/generator.ts';
import {openStore} from '../src/server/db.ts';
test('v5: разные графы, два правила, повтор и контроль входов',()=>{
  const shapes=new Set();
  for(const text of ['Ресторан для драконов','Кафе холодных облаков','Робот строит город','Двойной десерт в кафе','Ферма двух котов','зелье с радугой']){
    const plan=planSchema.parse(localPlan(text));
    const proof=certify(plan);assert.ok(proof);
    proof.paths.forEach((path,i)=>{assert(replay(plan.program,i,path));assert(!replay(plan.program,1-i,path))});
    shapes.add(JSON.stringify(plan.program));
  }
  assert(shapes.size>=4);
  const bad=localPlan('кафе')!;bad.program.rules[0].take=[2];assert(!certify(bad));
  assert(!planSchema.safeParse({...bad,code:'unknown'}).success);
  assert.equal(localPlan('неизвестное приключение'),undefined);
});
test('v5: запись шаблона без текста, повторное использование',()=>{
 const store=openStore(':memory:');
 try{
  const a=localPlan('ресторан для дракона')!,b=localPlan('мастерская робота')!;
  const first=store.register(a,certify(a)),next=store.register(b,certify(b));
  assert.equal(first.id,next.id);assert.equal(next.uses,2);assert.equal(JSON.stringify(next.program).includes('Дракон'),false)
 }finally{store.close()}
});
test('v5: новый граф от имитации модели и отказ при некорректном ответе',async()=>{
 process.env.VYDUM_CORE_MODEL='on';
 try{
 const plan={title:'Маяк',heroName:'Мышь',items:['Ветер','Свет','Луч','Сигнал'],verbs:['Направить','Зажечь'],program:{rules:[{take:[0,0],give:2},{take:[2,1],give:3}],goal:3,count:1}};
 const result=await generateCore('Кот собирает свет на маяке',{...localGenerator,core:async()=>JSON.stringify(plan)},true);
 assert.equal(result?.source,'model');
 assert.equal((await generateCore('Кафе',{...localGenerator,core:async()=>'error'},true))?.source,'local')
 }finally{delete process.env.VYDUM_CORE_MODEL}
});
