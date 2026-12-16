import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { requestIdea, puzzlePlan } from '../src/shared/fidelity.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { puzzleGame, puzzleOf, puzzleMatches, preferPuzzle } from '../src/shared/mechanics/puzzles.ts';
import { guide } from '../src/shared/mechanics/guidance.ts';
import { WIN } from '../src/shared/mechanics/turns.ts';

const cases = [
  ['shells', 'Спущусь за ракушками. Кислород получаю из пузырьков'],
  ['grotto', 'Под водой ищу выход, не собираю вещи, воздух заканчивается'],
  ['reefdive', 'Лавлю пузырьки воздуха, ныряю к коралам'],
  ['reefhome', 'Ныряю к кораллам с пузырьками и возвращаюсь к лодке'],
  ['whalebay', 'Веду китёнка к лагуне, запас воздуха ограничен'],
  ['whalebay', 'Пусть со мной плывёт маленький кит, а мне надо всплывать за воздухом'],
  ['whalefind', 'Найти китёнка и вместе с ним плыть домой'],
] as const;

test('Цель, движение и способ дышать выбираются по смыслу, не по одному существительному', () => {
  for (const [id, text] of cases) {
    const plan = puzzlePlan(requestIdea(text));
    assert.deepEqual(plan.map(p => p.id), ['turn-' + id], text);
    assert.ok(preferPuzzle(plan[0].id, text));
    const game = puzzleGame(plan[0], 1);
    assert.equal(puzzleOf(game), plan[0]);
    const proof = certifyV6(game);
    assert.ok(proof && replayWins(game, proof));
    const planner = guide(plan[0].next);
    assert.ok(plan[0].next.every((_, i) => planner.left(i) < Infinity), 'нет запертых состояний');
  }
  assert.equal(puzzleMatches('Водолаз ищет пузырьки воздуха')[0].id, 'turn-dive');
  assert.equal(puzzleMatches('На отливе ныряю на дно за ракушками')[0].id, 'turn-tidaldive');
  assert.equal(puzzleMatches('Хочу переключать течение, чтобы выпустить рыбок')[0].id, 'turn-currents');
  for (const text of ['Плыву в бассейне', 'Рисую море и ракушки', 'Летаю среди пузырей',
    'Смотрю на китёнка с берега', 'Собираю ракушки на пляже', 'В небе заканчивается воздух',
    'В бассейне зажигаю лампочки, когда нажму кнопку', 'Строю мост к выходу из замка',
    'Спускаюсь к ракушкам в шахте с воздухом', 'Подводный фон с ракушками и пузырьками',
    'Под водой с ракушками и пузырями', 'Ныряю, но не собираю ракушки, хочу воздух в пузырях',
    'Ныряю к кораллам с воздухом без пузырей', 'Ныряю за ракушками и воздухом, нажимаю рычаг у двери',
    'Фотографирую китёнка и ныряю за ним', 'Не хочу нырять к кораллам за воздухом']) {
    assert.ok(!puzzlePlan(requestIdea(text)).some(p => cases.some(([id]) => p.id === 'turn-' + id)), text);
  }
});

test('От движения убывает воздух. Дышать можно у пузыря, а ракушку не собрать дважды', () => {
  const p = puzzlePlan(requestIdea(cases[0][1]))[0];
  let at = 0;
  const click = (b: number) => at = p.next[at][b];
  const start = () => p.labels[at];
  assert.match(start(), /Воздух: 4\/4/);
  click(0);
  assert.match(start(), /Глубина: 1/);
  assert.match(start(), /Воздух: 3\/4/);
  const empty = at;
  assert.equal(click(4), empty);
  assert.match(start(), /Воздух: 3\/4/);
  click(2);
  assert.match(start(), /Воздух: 2\/4/);
  click(4);
  assert.match(start(), /Воздух: 4\/4/);
  click(0); click(5); click(5);
  assert.match(start(), /Ракушки: 1\/2/);
  click(3); click(3); click(4); click(0);
  assert.notEqual(at, WIN);
  assert.equal(click(5), WIN);
});

test('Выход — не сбор: путь без воздуха не проходит, с вдохом достигает выхода', () => {
  const p = puzzlePlan(requestIdea(cases[1][1]))[0];
  assert.doesNotMatch([p.hint, ...p.buttons, ...p.labels].join(' '), /ракуш|подобр|собр|взять/i);
  const route = (buttons: number[]) => buttons.reduce((i, b) => p.next[i][b], 0);
  assert.notEqual(route([0, 3, 0, 0, 2, 2]), WIN);
  assert.equal(route([0, 3, 4, 0, 0, 2, 2]), WIN);
});

test('На рифе важно дышать на двух глубинах. Обратный путь отдельный и не пропускается', () => {
  const arrive = [0, 2, 4, 0, 3, 3, 4, 0];
  const dive = puzzlePlan(requestIdea(cases[2][1]))[0];
  const home = puzzlePlan(requestIdea(cases[3][1]))[0];
  const run = (p: typeof dive, buttons: number[]) => buttons.reduce((i, b) => p.next[i][b], 0);
  assert.notEqual(run(dive, [0, 0, 3, 4, 0]), WIN);
  assert.equal(run(dive, arrive), WIN);
  const deep = run(home, arrive);
  assert.notEqual(deep, WIN);
  assert.match(home.labels[deep], /к лодке/);
  assert.equal(run(home, [...arrive, 1, 4, 2, 1, 1]), WIN);
});

test('Китёнок — второй участник: идёт следом, а не телепортируется; в лагуне нужны оба', () => {
  const trip = puzzlePlan(requestIdea(cases[4][1]))[0];
  const run = (buttons: number[]) => buttons.reduce((i, b) => trip.next[i][b], 0);
  assert.deepEqual(trip.states[run([0])], [8, 11, 1]);
  assert.deepEqual(trip.states[run([0, 0])], [5, 8, 0]);
  assert.equal(run([0, 0, 2]), run([0, 0]), 'без воздуха плыть в сторону нельзя');
  assert.deepEqual(trip.states[run([0, 0, 0])], [2, 5, 2]);
  assert.notEqual(run([0, 0, 0, 2]), WIN, 'первый уже в лагуне, второй ещё снаружи');
  assert.equal(run([0, 0, 0, 2, 2]), WIN);
  const search = puzzlePlan(requestIdea(cases[6][1]))[0];
  const route = (buttons: number[]) => buttons.reduce((i, b) => search.next[i][b], 0);
  assert.notEqual(route([3, 2]), WIN, 'без малыша возвращение не считается');
  assert.ok(!search.labels.some(l => l.includes('Воздух')));
  const there = [0, 0, 0, 3, 3];
  assert.deepEqual(search.states[route(there)], [11, 11, 0]);
  assert.deepEqual(search.states[route([...there, 1])], [8, 11, 0]);
  assert.equal(route([...there, 1, 1, 1, 2, 2]), WIN);
});
