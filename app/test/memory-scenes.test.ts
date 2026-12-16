import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { requestIdea, puzzlePlan } from '../src/shared/fidelity.ts';
import { puzzleGame, puzzleMatches, preferPuzzle, withDifficulty, puzzleOf } from '../src/shared/mechanics/puzzles.ts';
import { isMemory, memoryButton } from '../src/shared/mechanics/memory.ts';
import { WIN } from '../src/shared/mechanics/turns.ts';
import { guide } from '../src/shared/mechanics/guidance.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';

const requests = {
  pathmemory: 'Запомню повороты маршрута, затем пройду его сам',
  colourmemory: 'Я повторяю ряд цветов, после верного повтора ряд удлиняется',
  picturepairs: 'Открываем по две карточки и находим одинаковые картинки',
};
function play(name: keyof typeof requests) {
  const idea = requests[name];
  const steps = puzzlePlan(requestIdea(idea));
  assert.deepEqual(steps.map(p => p.id), ['turn-' + name]);
  const task = steps[0];
  assert.ok(preferPuzzle(task.id, idea));
  let i = 0;
  return { task, at: () => i, label: () => task.labels[i], click: (...buttons: string[]) => {
    for (const label of buttons) {
      const b = task.buttons.indexOf(label);
      assert.ok(b >= 0);
      i = task.next[i][b];
    }
    return i;
  }};
}

test('Сначала один показ. Подглядывание, ошибка и повтор не открывают путь заново', () => {
  const { task, at, label, click } = play('pathmemory');
  assert.match(label(), /Налево.*Прямо.*Направо.*Налево/s);
  assert.equal(click('Налево'), 0, 'нельзя вводить ответ одновременно с показом');
  click('Запомнил');
  const hidden = at();
  assert.equal(click('Запомнил'), hidden);
  click('Налево', 'Направо');
  assert.match(label(), /ошиб|не тот/iu);
  assert.match(label(), /0 из 4/);
  const seen = new Set([hidden]);
  for (const i of seen) {
    assert.doesNotMatch(task.labels[i], /Налево|Направо|Прямо/);
    for (const j of task.next[i]) if (j !== WIN) seen.add(j);
  }
  assert.equal(click('Налево', 'Прямо', 'Направо', 'Налево'), WIN);
});

test('Каждое верное воспроизведение добавляет один цвет, частичное и ошибочное — нет', () => {
  const { label, click } = play('colourmemory');
  const row = ['Красный', 'Синий', 'Жёлтый', 'Синий'];
  for (const n of [2, 3, 4]) {
    const colours = /Красный|Синий|Жёлтый/g;
    assert.deepEqual(label().match(colours), row.slice(0, n));
    click('Запомнил', 'Красный');
    assert.doesNotMatch(label(), colours);
    assert.match(label(), new RegExp('1 из ' + n));
    click('Жёлтый');
    assert.match(label(), new RegExp('0 из ' + n));
    assert.doesNotMatch(label(), colours);
    assert.equal(click(...row.slice(0, n)) === WIN, n === 4);
  }
});

test('Открываются две разные картинки: неверные закрыты, верные остаются до победы', () => {
  const { at, label, click } = play('picturepairs');
  assert.doesNotMatch(label(), /Мяч|Рыба|Сова/);
  const one = click('Карта 1');
  assert.match(label(), /Мяч/);
  assert.equal(click('Карта 1', 'Сравнить'), one);
  const two = click('Карта 2');
  assert.match(label(), /Мяч.*Рыба/s);
  assert.equal(click('Карта 3'), two, 'третью нельзя открыть');
  click('Сравнить');
  assert.doesNotMatch(label(), /Мяч|Рыба|Сова/);
  assert.match(label(), /0\/3/);
  click('Карта 1', 'Карта 5', 'Сравнить');
  assert.equal(label().match(/Мяч/g)?.length, 2);
  assert.match(label(), /1\/3/);
  const kept = at();
  assert.equal(click('Карта 5'), kept);
  click('Карта 2', 'Карта 3', 'Сравнить');
  assert.match(label(), /1\/3/);
  assert.doesNotMatch(label(), /Рыба|Сова/);
  assert.equal(label().match(/Мяч/g)?.length, 2);
  click('Карта 4', 'Карта 2', 'Сравнить');
  assert.match(label(), /2\/3/);
  assert.equal(click('Карта 3', 'Карта 6', 'Сравнить'), WIN);
});

test('Полный граф без тупиков, победа воспроизводится серверным симулятором', () => {
  for (const name of Object.keys(requests) as (keyof typeof requests)[]) {
    const { task } = play(name);
    const plan = guide(task.next);
    assert.ok(task.next.every((_, i) => Number.isFinite(plan.left(i))));
    const game = puzzleGame(task, 1);
    const proof = certifyV6(game);
    assert.ok(proof && replayWins(game, proof));
  }
});

test('Достаточны смысловые признаки. Рецепт, риф, робот, звук и соседние темы остаются отдельно', () => {
  const match = (text: string) => puzzlePlan(requestIdea(text)).map(p => p.id);
  assert.deepEqual(match('Покажи тропинку один раз, я сам буду поворачивать'), ['turn-pathmemory']);
  assert.deepEqual(match('Дай серию цветов. Я нажму в том же порядке и станет на один цвет больше'), ['turn-colourmemory']);
  assert.deepEqual(match('Переверни две картинки, найди пару'), ['turn-picturepairs']);
  assert.deepEqual(match('Я готовлю по памяти и сначала смотрю рецепт'), ['turn-recipe']);
  assert.deepEqual(match('Ныряю к кораллам с пузырьками воздуха'), ['turn-reefdive']);
  assert.deepEqual(match('Водолаз ищет пузырьки воздуха'), ['turn-dive']);
  assert.deepEqual(match('Китёнка найду и с ним поплыву назад'), ['turn-whalefind']);
  for (const text of [
    'Слушай и найди одинаковые пары по звуку на карточках', 'Картинки со звуками, переворачивай по две и ищи пары',
    'Подбери две одинаковых конфеты', 'Сортирую по цветам', 'Покажи цветы на клумбе, чтобы они росли',
    'Пишу настоящий пароль по памяти', 'Покажи пароль, потом я его повторю', 'Перевожу стрелки на железной дороге',
    'Программирую робота: повторяй поворот на карточках маршрута', 'Рисую путь чернилами по памяти',
    'Просто поверну на дороге', 'Сначала покажи дорогу на карте', 'Не хочу запоминать путь, просто поверну',
    'Повторяю цвета', 'Пройду путь по следам и поставлю печати', 'Запомню поворот рычага, чтобы открыть дверь',
  ]) {
    assert.ok(!puzzleMatches(text).some(p => Object.keys(requests).includes(p.id.slice(5))), text);
  }
});

test('Видимые действия задаёт фаза, а не знание правильного ответа', () => {
  assert.ok(!isMemory('turn-recipe'));
  for (const name of Object.keys(requests) as (keyof typeof requests)[]) {
    const { task } = play(name);
    assert.ok(isMemory(task.id));
    for (const [i, state] of task.states.entries()) {
      assert.notEqual(state, 'retry');
      if (state === 'retry') continue;
      const visible = task.buttons.filter((_, b) => memoryButton(task.id, state, b));
      if (name === 'picturepairs') {
        const [mask, first, second] = state;
        if (second !== -1) assert.deepEqual(visible, ['Сравнить']);
        else assert.deepEqual(visible, task.buttons.slice(0, -1).filter((_, j) =>
          first !== j && !(mask & (1 << j))));
      } else {
        assert.deepEqual(visible, state[1] === -1 ? ['Запомнил'] : task.buttons.slice(1));
      }
      task.next[i].forEach((j, b) => { if (!visible.includes(task.buttons[b])) assert.equal(j, i); });
    }
  }
});

test('Лёгкая и сложная игры сохраняют неверный ход, а не подбирают ответ', () => {
  for (const name of Object.keys(requests) as (keyof typeof requests)[]) {
    const base = puzzleGame(play(name).task, 7);
    for (const level of ['easy', 'hard'] as const) {
      const game = withDifficulty(base, level, randomUUID())!;
      const p = puzzleOf(game)!;
      const act = (i: number, label: string) => p.next[i][p.buttons.indexOf(label)];
      if (name === 'picturepairs') {
        const n = level === 'easy' ? 4 : 6;
        assert.equal(p.labels[0].match(/\?/g)?.length, n);
        assert.equal(p.buttons.filter((_, b) => memoryButton(p.id, p.states[0], b)).length, n);
        assert.doesNotMatch(p.labels[0], /Мяч|Рыба|Сова/);
        const two = act(act(0, 'Карта 1'), 'Карта 2');
        assert.match(p.labels[two], /Мяч.*Рыба/s);
        const closed = p.labels[act(two, 'Сравнить')];
        assert.match(closed, /Не пара/);
        assert.doesNotMatch(closed, /Мяч|Рыба/);
        assert.match(closed, level === 'easy' ? /0\/2/ : /0\/3/);
      } else {
        const path = name === 'pathmemory';
        const first = act(act(0, 'Запомнил'), path ? 'Налево' : 'Красный');
        const wrong = act(first, path ? 'Направо' : 'Жёлтый');
        assert.match(p.labels[wrong], /Не тот.*0 из/s);
        assert.doesNotMatch(p.labels[wrong], /Налево|Красный/);
      }
      const proof = certifyV6(game);
      assert.ok(proof && replayWins(game, proof));
      assert.ok((proof.trajectory.length < certifyV6(base)!.trajectory.length) === (level === 'easy'));
    }
  }
});
