import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { inventMix, openMix, validateMix } from '../src/shared/mix/index.ts';
import { devPhrases } from './fixtures/phrases-dev.ts';
import { evaluatePhrase } from './fixtures/evaluate.ts';

const control = JSON.parse(readFileSync(new URL('./fixtures/phrases-control.json', import.meta.url), 'utf8')).phrases as { text: string; expect: Record<string, unknown> }[];

test('замыслы разработки: смысл каждой фразы попадает в игру', () => {
  assert.ok(devPhrases.length >= 20);
  const failed = devPhrases.map((c) => ({ c, r: evaluatePhrase(c) })).filter(({ r }) => !r.ok);
  assert.deepEqual(failed.map(({ c, r }) => c.text + ' → ' + r.problems.join(', ')), []);
});

test('каждая выбранная игра проверена: поле из каталога, свойства стоят на поле, есть решение', () => {
  for (const c of [...devPhrases, ...control]) {
    for (const variant of [0, 1, 2]) {
      const r = inventMix(c.text, variant);
      const session = openMix(validateMix(r.game));
      for (const p of r.game.properties) assert.ok(session.cells.includes(p), c.text + ': ' + p + ' на поле');
      let s = session.start;
      for (const a of session.solution) s = session.step(s, a).state;
      assert.ok(session.won(s), c.text);
    }
  }
});

test('«Придумай иначе» сохраняет героя и замысел, меняет решение, если оно есть', () => {
  const text = 'Ленивый дракон тушит деревню, но боится намочить пчёл';
  const a = inventMix(text, 0), b = inventMix(text, 1);
  assert.equal(b.game.hero, a.game.hero);
  assert.equal(b.game.mode, a.game.mode, 'тот же замысел — тот же режим');
  assert.ok(a.alternatives > 1);
  assert.notDeepEqual([b.game.properties, b.game.levelId], [a.game.properties, a.game.levelId]);
  assert.deepEqual(inventMix(text, 0).game, a.game, 'устойчиво при повторе');
});

test('модели уходит короткий релевантный список, а не весь каталог', () => {
  const r = inventMix('Пингвин катается по льду и боится сломать льдину');
  assert.ok(r.options.length <= 6);
  assert.equal(r.options[0].mode, 'slide');
});

test('контрольные фразы (не использовались при разработке): результат фиксируется честно', (t) => {
  let matched = 0;
  for (const c of control) {
    const r = evaluatePhrase({ text: c.text, expect: c.expect as never });
    if (r.ok) matched++;
    t.diagnostic(c.text + ' → ' + JSON.stringify(r.got) + (r.ok ? ' ✓' : ' ✗ ' + r.problems.join(', ')));
  }
  t.diagnostic('контроль: ' + matched + '/' + control.length);
  assert.equal(control.length, 5);
});
