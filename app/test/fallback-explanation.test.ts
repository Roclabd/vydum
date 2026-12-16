import assert from 'node:assert/strict';
import test from 'node:test';
import { unconfirmedTrialFeature as feature } from '../src/client/v6/fallback-explanation.ts';

test('a proved quantity, an unproved order and unsupported movement stay distinct', () => {
  assert.equal(feature('Собери семь желудей.', 'собери касанием «жёлуди» × 3'), 'сбор в указанном количестве (7)');
  assert.equal(feature('Собери три желудя.', 'собери касанием «жёлуди» × 3'), undefined);
  assert.equal(feature('Зажигай огоньки справа налево.', 'пройди три шага по порядку'), 'заданный порядок действий');
  assert.equal(feature('Передвинь куб к пруду.', 'выбери «куб», а затем зону «пруд»'), 'перемещение предмета по полю');
  assert.equal(feature('Не толкай куб, собери три звезды или ключи.'), undefined);
});
