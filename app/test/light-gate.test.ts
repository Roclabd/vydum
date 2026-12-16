import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lightGateIntent, lightGateTasks } from '../src/shared/v6/light-gate.ts';
import { type State, type Task, compile } from '../src/shared/mechanics/turns.ts';
import { guide } from '../src/shared/mechanics/guidance.ts';
import { puzzleGame, puzzleOf, puzzles } from '../src/shared/mechanics/puzzles.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';

function play(task: Task, buttons: number[]) {
  let state: State = task.start;
  for (const button of buttons) {
    const next = task.step(state, button);
    assert.ok(typeof next !== 'string', 'Досрочный финал: ' + next);
    state = next;
  }
  return state;
}

test('Свет: только полные правила, а не упоминание света или объектов', () => {
  for (const [phrase, id] of [
    ['Я хочу, чтобы тень заслонила свет маяка.', 'turn-sun-shadow'],
    ['Хочу, што бы тень закрывала луч солнечного маяка', 'turn-sun-shadow'],
    ['Растут грибочки када на них попадает свет', 'turn-lamp-mushrooms'],
    ['Когда свет падает на грибочки, они вырастают.', 'turn-lamp-mushrooms'],
    ['Если на грибы попадёт свет, то они вырастут', 'turn-lamp-mushrooms'],
    ['Пусть грибы растут, если их осветить!', 'turn-lamp-mushrooms'],
    ['Сначала повернуть зеркала и осветить маршрут, потом дойти по нему', 'turn-mirror-path'],
    ['Поверну два зеркала и освещу дорогу, а затем пройду по ней до финиша.', 'turn-mirror-path'],
  ]) assert.equal(lightGateIntent(phrase), id);
  for (const phrase of [
    'Тень не закрывает луч маяка',
    'Закрой тенью свет маяка и позвони в колокол',
    'Тень маяка закрывает солнечный свет',
    'Если на грибы попадёт свет, то они засохнут',
    'Грибы растут в темноте, а свет их пугает',
    'Грибы растут на свету, если пойдёт дождь',
    'Поворотом зеркал направь свет в окно',
    'Сначала дойти до флага, потом повернуть зеркала и осветить маршрут',
    'Повернуть три зеркала и осветить путь, потом пройти по нему',
  ]) assert.equal(lightGateIntent(phrase), undefined, phrase);
});

test('Маяк: тень прерывает луч только на его линии, открыть проход навсегда нельзя', () => {
  const t = lightGateTasks['sun-shadow'];
  assert.match(t.view(t.start), /☀  →  →  →  →/);
  assert.deepEqual(play(t, [2]), [0, 2, 1]);
  assert.match(t.view(play(t, [0])), /☀  →  ●  ·  ·/);
  assert.deepEqual(play(t, [0, 0, 2]), [2, 2, 1]);
  assert.deepEqual(play(t, [0, 2]), [1, 1, 0]);
  assert.deepEqual(play(t, [0, 2, 1, 2]), [0, 1, 1]);
  assert.equal(t.step(play(t, [0, 2, 1, 2, 0]), 2), 'win');
});

test('Грибы: рост точно в освещённой клетке; в темноте движения не дают новых грибов', () => {
  const t = lightGateTasks['lamp-mushrooms'];
  assert.deepEqual(play(t, [0, 1, 1]), [2, 0, 0, 0]);
  assert.deepEqual(play(t, [0, 2]), [0, 1, 1, 0]);
  assert.deepEqual(play(t, [0, 2, 2, 1, 1, 2]), [2, 1, 5, 0]);
  assert.deepEqual(play(t, [0, 2, 2, 1, 1, 2, 3]), [2, 1, 5, 1]);
  const all = play(t, [0, 2, 1, 1]);
  assert.equal(all[2], 7);
  assert.equal(t.view(all).match(/🍄/gu)?.length, 3);
  assert.equal(t.step(all, 3), 'win');
});

test('Зеркала: луч меняет направление, без полного пути нельзя шагнуть или выиграть', () => {
  const t = lightGateTasks['mirror-path'];
  assert.equal(t.view(t.start).split('\n')[0], '·  ·  ╲  ·  ⚑');
  assert.equal(t.view(play(t, [0])).split('\n')[0], '✦  ✦  ╲  ·  ⚑');
  assert.equal(t.view(play(t, [0, 1])).split('\n')[0], '·  ·  ╱  ✦  ⚑');
  for (const before of [[], [0], [1]]) assert.equal(play(t, [...before, 2])[1], 0);
  assert.deepEqual(play(t, [1, 0, 2, 0, 2]), [2, 1, 1]);
  for (let i = 0; i < 6; i++) {
    const state = play(t, [1, 0, ...Array(i).fill(2)]);
    assert.equal(state[1], i);
    assert.match(t.view(state), /◆/u);
    if (i === 5) assert.equal(t.step(state, 2), 'win');
  }
});

test('Свет: все состояния разрешимы, таблица помещается в V6, сертификат выигрывает на повторе', () => {
  for (const [key, steps] of [['sun-shadow', 3], ['lamp-mushrooms', 5], ['mirror-path', 8]] as const) {
    const { states, next } = compile(lightGateTasks[key]);
    assert.ok(states.length <= 256 && Buffer.byteLength(JSON.stringify(next)) <= 6000);
    const plan = guide(next);
    assert.equal(plan.left(0), steps);
    assert.ok(states.every((_, i) => Number.isFinite(plan.left(i))));
    const p = puzzles.get(`turn-${key}`);
    assert.ok(p);
    const g = puzzleGame(p, 1);
    assert.equal(puzzleOf(g)?.id, p.id);
    const proof = certifyV6(g);
    assert.ok(proof && replayWins(g, proof));
    assert.equal(proof.trajectory.length, steps);
  }
});
