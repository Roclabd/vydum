// TIM-STUDIO-200 §3.2: реестр возможностей движков. Перечни взяты из модулей движков, синонимы смыслов — группы
// эквивалентности, адаптер meaningsOfGame читает хранимые игры всех версий, ничего в них не меняя.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAct } from '../src/shared/act/index.ts';
import { ACTS } from '../src/shared/act/rules.ts';
import { ENGINES, MEANING_GROUPS, SAME_MEANING, checkRegistry, enginesFor, meaningsOfGame, sameMeaning } from '../src/shared/engines.ts';
import { checkIdea, ideaFromText } from '../src/shared/idea.ts';
import { compose } from '../src/shared/mechanics/index.ts';
import { createMix, mixChoices } from '../src/shared/mix/index.ts';
import { LAWS, MODES } from '../src/shared/mix/rules.ts';
import { elephantBridge } from '../src/shared/v6/elephant.ts';

test('реестр согласован сам с собой', () => {
  assert.deepEqual(checkRegistry(), []);
});

test('перечни берутся из движков: все режимы mix, все взаимодействия act1, все компоненты v6.1', () => {
  for (const m of MODES) if (m !== 'walk' && m !== 'slide') assert.ok(ENGINES.mix.meanings.includes('mix:' + m), m);
  for (const a of ACTS) assert.ok(ENGINES.act.meanings.includes('act:' + a), a);
  assert.ok(ENGINES.mech.params.component.values!.includes('drive'));
  // Несовместимость компонентов из их описаний: готовка и склад заняты одной рукой.
  assert.ok(ENGINES.mech.conflicts.some(([a, b]) => a === 'component=carry-stock' && b === 'component=cook'));
  // mix: пары «режим × свойство» вне ALLOWED — несовместимы.
  assert.ok(ENGINES.mix.conflicts.length > 0);
});

test('синонимы — группы: каждый член группы видит остальных, вне групп смыслы не смешиваются', () => {
  for (const g of MEANING_GROUPS) for (const a of g) for (const b of g) assert.ok(sameMeaning(a, b), a + ' ~ ' + b);
  assert.ok(!sameMeaning('mech:build', 'mech:herd'));
  assert.deepEqual([...SAME_MEANING['mech:build']].sort(), ['act:bridge', 'v6:build']);
  assert.deepEqual(enginesFor('act:bridge').sort(), ['act', 'mech', 'v6']);
  assert.deepEqual(enginesFor('act:sleep'), ['act']);
});

test('адаптер v2 и v4: id уровня и закон не меняются, прыжок — закон walk[1]', () => {
  const walk = mixChoices().find((c) => c.mode === 'walk')!;
  const mix = createMix({ hero: 'cat', mode: 'walk', properties: walk.properties, law: LAWS.walk[1] });
  const before = JSON.stringify(mix);
  assert.deepEqual(meaningsOfGame(mix), { engine: 'mix', actions: [], moves: ['move:jump'], absorbed: [], rules: [] });
  assert.equal(JSON.stringify(mix), before);
  const act = createAct({ hero: 'cat', mode: 'walk', act: 'bridge', law: LAWS.walk[0] });
  assert.deepEqual(meaningsOfGame(act)?.actions, ['act:bridge']);
  assert.deepEqual(meaningsOfGame(act)?.moves, ['move:walk']);
});

test('адаптер v6: сборщик механик по компонентам, живые миры v6.0 по действиям', () => {
  const ice = compose({ map: 'meadow', theme: 'shepherd', goal: { type: 'home' }, components: ['drive'] });
  const m = meaningsOfGame(ice)!;
  assert.equal(m.engine, 'mech');
  assert.deepEqual(m.actions, ['mech:herd']);
  assert.deepEqual(m.rules, ['rule:drive']);
  const el = meaningsOfGame(elephantBridge())!;
  assert.equal(el.engine, 'v6');
  assert.ok(el.actions.includes('v6:build'));
});

test('неизвестная версия и битые данные — undefined, без исключения', () => {
  assert.equal(meaningsOfGame(null), undefined);
  assert.equal(meaningsOfGame({ version: 3 }), undefined);
  assert.equal(meaningsOfGame({ version: 2, mode: 'nope' }), undefined);
  assert.equal(meaningsOfGame({ version: 6 }), undefined);
});

test('замысел сверяется с хранимой игрой любого движка через реестр', () => {
  const idea = ideaFromText('Кот строит мост через речку');
  assert.ok(checkIdea(idea, meaningsOfGame(elephantBridge())!).autoAccept);
  const herd = compose({ map: 'meadow', theme: 'shepherd', goal: { type: 'home' }, components: ['drive'] });
  assert.ok(!checkIdea(idea, meaningsOfGame(herd)!).autoAccept);
});
