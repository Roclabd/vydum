import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityFor, prefersWorld } from '../src/shared/studio-path.ts';

test('Один дракон выбирает разные действия, запрет гонки сохраняется', () => {
  assert.equal(activityFor('Я дракон, хочу гоняться с ветром у вулканов'), 'race');
  assert.equal(activityFor('Я дракон, ищу малыша по голосу'), 'search');
  assert.equal(activityFor('Хочу строить мосты между вулканами'), 'build');
  assert.equal(activityFor('Я облачко и поливаю цветы'), 'garden');
  assert.equal(activityFor('Дракон летает без гонки'), undefined);
  assert.equal(activityFor('Я дракон, не хочу гоняться'), undefined);
  assert.equal(prefersWorld('Кафе дракона для великанов'), false);
  assert.equal(prefersWorld('Дракон зажигает маяки теплом кратера'), true);
  assert.equal(prefersWorld('Хочу нырять в пещеры и вывести китёнка на свет'), true);
});
