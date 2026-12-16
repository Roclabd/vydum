import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeText } from '../src/server/text-policy.ts';

test('Контакты, неподходящие слова и маскировка', () => {
  const cases = ['телеграм', 'дискорд', 'ватсап', 'вайбер', 'пиво', 'водка', 'сигареты', 'идиот', 'наркотики', 'пистолет']
    .flatMap(word => [word, ...[' ', '*', '.'].map(separator => [...word].join(separator))]);
  cases.push('тeлeгрaм', 'в0дка', 'вввааайбер', 'встретимся завтра', 'ул. Садовая 12',
    'восемь девять один два три четыре пять', '123*456*7890', 'в какой школе учишься');
  assert.deepEqual(cases.filter(safeText), []);
});

test('Обычные слова с похожими частями', () => {
  const cases = ['Телега везёт яблоки', 'Сова отправляет телеграмму', 'Обрезать бумагу',
    'Анализ погоды', 'Винтовая лестница', 'Горячий шоколад', 'Пароль от замка'];
  assert.deepEqual(cases.filter(t => !safeText(t)), []);
});
