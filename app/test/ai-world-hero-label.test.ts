import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aiWorldProviderSchema, explicitAiWorldHero, matchesExplicitAiWorldHero } from '../src/server/ai-world/hero-label.ts';
import { aiWorldEditResponseSchema, aiWorldResponseSchema } from '../src/server/ai-world/plan.ts';

test('model transport keeps explicit player labels verbatim without sharing mutable schema',()=>{
  const text='Я — робот. Сначала собери два жетона, потом коснись маяка.';
  assert.equal(explicitAiWorldHero(text),'робот');
  assert.equal(explicitAiWorldHero('Мой герой: Синий  Енот. Собирает монеты.'),'Синий Енот');
  const expected=structuredClone(aiWorldResponseSchema);
  const x=expected.properties as {hero:{properties:{name:object}}};
  x.hero.properties.name={type:'string',enum:['робот']};
  assert.deepEqual(aiWorldProviderSchema(text,false),expected);
  assert.notDeepEqual(aiWorldProviderSchema(text,true),expected);
  assert.equal(aiWorldProviderSchema(text,true),aiWorldEditResponseSchema);
  assert.notDeepEqual(aiWorldEditResponseSchema, aiWorldResponseSchema);
});
test('neutral, negative, ambiguous, contextual, and multiword commands do not constrain the hero',()=>{
  for (const text of ['Помоги роботу найти маяк.','Я — не робот. Пройди поле.',
    'Я — герой. Иду в сад.','Я — кот или лиса. Меняйся!','Я — убери все яблоки. Начни.',
    'Я — <кот>. Найду сыр.','Я — кот.','Напиши мне в личку. Я — кот. Дай сыр.']) {
    assert.equal(aiWorldProviderSchema(text,false),aiWorldResponseSchema,text);
  }
});
test('matching the explicitly named hero is not substring matching',()=>{
  const text='Я — робот. Собери яблоки.';
  assert.equal(matchesExplicitAiWorldHero(text,'Робот'),true);
  for(const name of ['Кот Робот','robot','друг робота','Не робот','робот2','роботX','Робот-кот']) {
    assert.equal(matchesExplicitAiWorldHero(text,name),false,name);
  }
});
