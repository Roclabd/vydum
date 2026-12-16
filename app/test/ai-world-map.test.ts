import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameAiMap, type AiWorld } from '../src/client/v6/ai-world-api.ts';

const world: AiWorld = {
  title: 'Волшебный сад', goal: 'Приведи лису к ручью', hero: { name: 'лиса', emoji: '🦊' },
  ground: ['..w', '...'], things: ['@..', '.a.'],
  kinds: {
    pond: { name: 'ручей', emoji: '💧', char: 'w' },
    seed: { name: 'зёрнышко', emoji: '🌱', char: 'a' },
    fruit: { name: 'яблоко', emoji: '🍎', char: 'f' },
  },
  rules: [{ when: 'enter pond', if: [], do: ['win'] }], main: 0,
};

test('ИИ: исходная карта включает героя, клетки и значения знаков, не только строки', () => {
  for (const change of [
    (w: AiWorld) => { w.hero.name = 'тигр'; },
    (w: AiWorld) => { w.hero.emoji = '🐯'; },
    (w: AiWorld) => { w.things[0] = '.@.'; },
    (w: AiWorld) => { w.ground[0] = '.w.'; },
    (w: AiWorld) => { w.kinds.seed.name = 'монета'; },
    (w: AiWorld) => { w.kinds.seed.emoji = '🪙'; },
    (w: AiWorld) => { w.kinds.pond.solid = true; },
    (w: AiWorld) => { w.kinds.seed.push = true; },
    (w: AiWorld) => { w.kinds.seed.char = 'b'; },
    (w: AiWorld) => { w.kinds.fruit.char = 'a'; },
    (w: AiWorld) => { w.kinds.other = w.kinds.seed; delete w.kinds.seed; },
  ]) {
    const changed = structuredClone(world);
    change(changed);
    assert.equal(sameAiMap(world, changed), false);
  }
});

test('ИИ: результат нового правила может менять форму, которой ещё нет на карте', () => {
  const changed = structuredClone(world);
  changed.kinds.fruit = { name: 'груша', emoji: '🍐', char: 'f' };
  changed.rules.unshift({ when: 'touch seed', if: [], do: ['turn it fruit'] });
  assert.equal(sameAiMap(world, changed), true);
});
