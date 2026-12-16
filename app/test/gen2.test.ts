import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { requestIdea, puzzlePlan } from '../src/shared/fidelity.ts';
import { changePuzzle, puzzleGame, puzzleOf, puzzleSequence, puzzleStages, puzzleChanges, puzzles, type PuzzleId } from '../src/shared/mechanics/puzzles.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { replayRuleChange, changeRule, ruleOptions } from '../src/shared/v6/rule-edit.ts';
import { guide, hintAfterStruggle } from '../src/shared/mechanics/guidance.ts';

const examples: [PuzzleId, string][] = [
  ['turn-riverjump', 'Построй мостик через реку'],
  ['turn-chicks', 'Пусть лёд тает, если герой не стоит рядом'],
  ['turn-trade', 'Ёж даёт яблоко за пару орехов'],
  ['turn-sail', 'Встречный ветер, будем менять галс'],
  ['turn-pollinate', 'Опыляй лишь красные цветки'],
  ['turn-tower', 'При ветре башне нужна подпорка'],
  ['turn-ladder', 'Ступеньки растут в дождь'],
  ['turn-stones', 'Поплывём по ручью на листочке'],
  ['turn-training', 'Команды произносим шёпотом'],
  ['turn-gems', 'Видны лишь самоцветы под фонарём'],
  ['turn-littles', 'Нужно убирать камни, а мама зовёт малышей'],
  ['turn-elephant', 'Для прочности моста добавим опоры'],
  ['turn-island', 'Вместо карты найди два маяка'],
  ['turn-tomatoes', 'Укрой грядки до первых холодов'],
  ['turn-taxi', 'Настрой зелёную волну светофоров'],
  ['turn-crumb', 'Обойди кружку на кухне'],
  ['turn-penguin', 'Пойдём пешком, сохраняя баланс'],
  ['turn-fixedport', 'Шлюз крутится, нужна другая скорость'],
  ['turn-rhythm', 'Найти пропавший удар, который пропустили'],
  ['turn-fox', 'В тумане установить маяки'],
  ['turn-pair', 'На спуске надо притормозить'],
  ['turn-climb', 'Попеременно карабкаемся по верёвке'],
];

test('22 правки: синонимы и кнопки редактора, тот же мир, другой выигрышный ввод', () => {
  for (const [id, text] of examples) {
    const parent = randomUUID();
    const before = puzzleGame(puzzles.get(id)!, 296);
    const change = puzzleChanges[id]!;
    const after = changePuzzle(before, parent, text);
    assert.ok(after, text);
    assert.equal(puzzleOf(after)?.id, change.target);
    assert.deepEqual(changePuzzle(before, parent, change.label), after);
    assert.equal(after.revision.parent, parent);
    assert.equal(before.revision.parent, null);
    assert.deepEqual(before.world, after.world);
    assert.notDeepEqual(puzzleOf(before)?.next, puzzleOf(after)?.next);
    assert.equal(changePuzzle(before, parent, 'Пусть герой танцует'), undefined);
    const a = certifyV6(before), b = certifyV6(after);
    assert.ok(a && b && replayWins(before, a) && replayWins(after, b));
    assert.ok(replayRuleChange(before, after, a, b), id);
    // Одних новых подписей недостаточно: хотя бы один победный ввод перестал выигрывать.
    assert.ok(!replayWins(before, b) || !replayWins(after, a), id);
  }
});

test('Отрицание, чужое правило и лишнее действие не дают молчаливой подмены', () => {
  for (const [id, text] of [
    ['turn-chicks', 'Лёд тает только рядом с героем'],
    ['turn-trade', 'Два ореха за два яблока'],
    ['turn-pair', 'Кот тормозит на спуске, а мышь везёт тележку'],
    ['turn-riverjump', 'Построй мост и фотографируй птиц'],
    ['turn-pollinate', 'Опыляй только красные и синие цветы'],
    ['turn-elephant', 'Для тяжёлого слона убрать опоры'],
    ['turn-ladder', 'Лестница растёт только после дождя'],
    ['turn-fox', 'Не ставить маяки в тумане'], ['turn-riverjump', 'Не строить мост'],
    ['turn-training', 'Команды не шёпотом'], ['turn-tower', 'Угадать пропущенный бит'],
    ['turn-crumb', 'На столе стоит ваза'], ['turn-climb', 'Связка без чередования'],
  ] as const) assert.equal(changePuzzle(puzzleGame(puzzles.get(id)!, 1), randomUUID(), text), undefined);
  for (const text of ['Кот прыгает через речку к рыбе и танцует',
    'Пингвин не скользит, а поёт', 'Муравей тащит крошку, а потом фотографирует дом'])
    assert.deepEqual(puzzlePlan(requestIdea(text)), [], text);
});

test('Выбранная длина меняет позицию кота и пингвина, а не только название игры', () => {
  const cat = puzzles.get('turn-riverjump')!, penguin = puzzles.get('turn-penguin')!;
  assert.deepEqual(cat.step([0, 0], 0), [1, 0]);
  assert.deepEqual(cat.step([1, 0], 1), [2, 0]);
  assert.equal(cat.step([1, 0], 0), 'retry');
  assert.match(cat.view([2, 0]), /◆/);
  assert.deepEqual(penguin.step([0], 0), [2]);
  assert.deepEqual(penguin.step([0], 1), [3]);
  assert.deepEqual(penguin.step([3], 0), [5]);
  assert.equal(penguin.step([6], 1), 'retry');
  assert.equal(penguin.step([6], 0), 'win');
});


test('Уровни сложности сохраняют карту, меняют поведение и дают вернуться к исходному графу', () => {
  for (const p of puzzles.values()) {
    const game = puzzleGame(p, 4);
    for (const text of ['Сделать легче', 'Сделать сложнее']) {
      const parent = randomUUID();
      assert.ok(ruleOptions(game).includes(text));
      const changed = changeRule(game, parent, text);
      assert.ok(changed, p.title);
      assert.deepEqual(changed.world, game.world);
      assert.equal(changed.revision.parent, parent);
      const proof = certifyV6(changed);
      assert.ok(proof && replayWins(changed, proof), p.title);
      assert.ok(replayRuleChange(game, changed, certifyV6(game), proof), text + ': ' + p.id);
      if (changed.difficulty === 'hard') assert.equal(changed.limit?.max, proof.trajectory.length, p.title);
      const normal = changeRule(changed, randomUUID(), 'Обычная сложность');
      assert.ok(normal);
      assert.deepEqual(normal.rules, game.rules);
      assert.equal(normal.difficulty, undefined);
      assert.equal(normal.limit, undefined);
    }
  }
});

test('Помощь после двух ошибок: только существующая кнопка на выигрышном пути, с учётом бюджета', () => {
  const cat = puzzles.get('turn-riverjump')!, fox = puzzles.get('turn-fox')!;
  const game = puzzleGame([cat, fox], 1)!;
  const hard = changeRule(game, randomUUID(), 'Сделай сложнее')!;
  const { table, states } = puzzleSequence(puzzleStages(hard))!;
  const plan = guide(table), retry = table[0][1];
  assert.equal(hintAfterStruggle(plan, [0]), undefined);
  assert.equal(hintAfterStruggle(plan, [0, retry, 0]), undefined);
  assert.equal(hintAfterStruggle(plan, [0, retry, 0, retry, 0]), 0);
  assert.equal(hintAfterStruggle(plan, [0, retry, 0, retry, 0], hard.limit?.max), undefined);
  assert.equal(hintAfterStruggle(plan, [0, retry, 0, retry, 0, table[0][0]]), undefined);
  for (const [i, state] of states.entries()) {
    const b = plan.advice(i);
    if (b === undefined) { assert.equal(plan.left(i), Infinity); continue; }
    assert.ok(state.puzzle.buttons[b]);
    assert.equal(plan.left(table[i][b]), plan.left(i) - 1);
  }
  const easy = changeRule(game, randomUUID(), 'Сделай легче')!;
  const soft = puzzleSequence(puzzleStages(easy))!;
  assert.equal(soft.table[0][1], 0);
  assert.equal(hintAfterStruggle(guide(soft.table), [0, 0, 0]), 0);
  assert.equal(changeRule(hard, randomUUID(), 'Не делай легче'), undefined);
});
