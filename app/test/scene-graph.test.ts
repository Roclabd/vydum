import assert from 'node:assert/strict';
import {test} from 'node:test';
import {scenes} from '../src/shared/mechanics/scenes.ts';
import {compile, WIN} from '../src/shared/mechanics/turns.ts';

// compile обходит только достижимые состояния. Обратный обход от победы
// находит состояния, откуда нельзя выбраться даже после повторной попытки.
for (const [name, scene] of Object.entries(scenes)) {
  test('Из каждого состояния достижим финал · ' + name, () => {
    const {next} = compile(scene);
    const previous = new Map<number, Set<number>>();
    next.forEach((targets, from) => {
      assert.equal(targets.length, scene.buttons.length);
      for (const to of targets) {
        assert.ok(to === WIN || (Number.isInteger(to) && to >= 0 && to < next.length));
        if (!previous.has(to)) previous.set(to, new Set());
        previous.get(to)!.add(from);
      }
    });
    const good = new Set([WIN]);
    for (const target of good) {
      for (const from of previous.get(target) ?? []) good.add(from);
    }
    assert.equal(good.size, next.length + 1);
  });
}

test('Ворота закрыты до третьей звезды, поезд ждёт робота на плитке', () => {
  for (let i = 0; i < 3; i++) assert.deepEqual(scenes.stars.step([i], 1), [i]);
  assert.equal(scenes.stars.step([3], 1), 'win');
  assert.deepEqual(scenes.plate.step([0, 0], 2), [0, 0]);
  assert.deepEqual(scenes.plate.step([1, 0], 2), [1, 1]);
  assert.deepEqual(scenes.plate.step([1, 0], 1), [0, 0]);
  assert.deepEqual(scenes.plate.step([0, 0], 0), [1, 0]);
});
