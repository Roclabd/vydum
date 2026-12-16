import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { puzzleGame, puzzleOf, puzzles } from '../src/shared/mechanics/puzzles.ts';
import { guide } from '../src/shared/mechanics/guidance.ts';
import { rendererFor } from '../src/shared/v6/board.ts';
import { motionGateIntent, motionGateTasks, motionGateRuleOptions, motionGateRuleTarget,
  motionGateProbe, motionGateProjection, type MotionGate } from '../src/shared/v6/motion-gate.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { changeRule, replayRuleChange, ruleState } from '../src/shared/v6/rule-edit.ts';
import { startState, tick } from '../src/shared/v6/sim.ts';

test('Распознаём условие целиком, не только «лёд» или «остров»', () => {
  for (const phrase of [
    'Ехать по льду можно, а если он треснет, надо прыгнуть на берег',
    'Скольжу по льду. Как только лёд треснет, я прыгну на берег!',
    'Хочу катиться по льду, но когда лед трескается — нужно прыгнуть на берег.',
    'Едем по льду, если он лопнет, то прыгаем на берег.',
  ]) assert.equal(motionGateIntent(phrase), 'turn-ice-escape', phrase);
  for (const phrase of [
    'Фея несёт конверт на остров, только когда он подплывёт',
    'Я фея, доставлю письмо на остров, когда он причалит.',
    'Как только остров приблизится к берегу, фея передаст письмо на остров.',
    'Фея доставляет конверт на остров, лишь если он подплывает к причалу.',
  ]) assert.equal(motionGateIntent(phrase), 'turn-island-mail', phrase);
  for (const phrase of [
    'Если лёд треснет, прыгай на берег.', 'Еду по льду, прыгаю на берег.',
    'Еду по льду, если он треснет, не прыгаю на берег.',
    'Еду по льду, но если он не треснет, прыгаю на берег.',
    'Еду по льду, а если он треснет, прыгаю на берег и собираю звёзды.',
    'Хочу катиться по льду, а если он треснет, надо прыгнуть на остров.',
    'Фея несёт конверт на остров.', 'Доставляю почту на летающие острова.',
    'Фея несёт конверт на остров, только когда он отплывёт.',
    'Фея не несёт конверт на остров, только когда он подплывёт.',
    'Фея несёт 2 письма на остров, только когда он подплывёт.',
    'Фея несёт конверт на остров, только когда он подплывёт за 10 секунд.',
    'Фея несёт конверт на остров, только когда он подплывёт. И строй мост!',
  ]) assert.equal(motionGateIntent(phrase), undefined, phrase);
});

function start(key: MotionGate) {
  const puzzle = [...puzzles.values()].find(p => p.id === 'turn-' + key);
  assert.ok(puzzle, key);
  const game = puzzleGame(puzzle, 1);
  let state = startState(game);
  const index = () => state.objects[state.heroIndex].vars.count ?? 0;
  const move = (button: number) => {
    const press = tick(game, state, { cell: button, down: true }).state;
    state = tick(game, press, { cell: button, down: false }).state;
    assert.equal(state.error, null);
  };
  return { puzzle, game, move, won: () => state.won, data: () => puzzle.states[index()],
    label: () => puzzle.labels[index()], visible: () => ruleState(game, state) };
}

test('Два скольжения по две клетки. Один и тот же прыжок спасает только у трещины', () => {
  const p = start('ice-escape');
  assert.deepEqual(p.data(), [0, 0]);
  p.move(0); assert.deepEqual(p.data(), [2, 0]);
  assert.match(p.label(), /Лёд крепкий/u);
  p.move(1); assert.deepEqual(p.data(), [2, 1]);
  p.move(0); assert.deepEqual(p.data(), [4, 0]);
  assert.match(p.label(), /◆ ╳ ⚑/u);
  assert.match(p.label(), /Лёд треснул/u);
  p.move(2); assert.equal(p.won(), false);
  p.move(0); assert.deepEqual(p.data(), [0, 3]);
  p.move(0); p.move(0); p.move(1);
  assert.deepEqual(p.data(), [6, 0]);
  assert.match(p.label(), /Ты на берегу/u);
  assert.equal(p.won(), false);
  p.move(2); assert.equal(p.won(), true);
});

test('Остров приближается и отходит. Перейти с конвертом можно только без воды между берегами', () => {
  const p = start('island-mail');
  const gaps = () => p.label().split('\n')[0].split('≈').length - 1;
  assert.equal(gaps(), 3);
  for (const gap of [2, 1, 0]) { p.move(1); assert.equal(gaps(), gap); }
  p.move(2); assert.deepEqual(p.data(), [3, 0, 1]); // Нет конверта.
  p.move(0); p.move(3); assert.equal(p.won(), false); // Ещё на берегу.
  for (const [index, gap] of [1, 2, 3, 2, 1].entries()) {
    p.move(1); assert.equal(gaps(), gap);
    p.move(2); assert.deepEqual(p.data(), [(index + 4) % 6, 1, 2]); // Конверт остаётся у феи.
    p.move(3); assert.equal(p.won(), false);
  }
  p.move(1); assert.equal(gaps(), 0);
  p.move(2); assert.deepEqual(p.data(), [3, 2, 0]);
  assert.match(p.label(), /Фея на острове с конвертом/u);
  p.move(3); assert.equal(p.won(), true);
});

test('Из каждой позиции есть путь к победе; решатель и смена сложности работают на той же карте', () => {
  for (const name of Object.keys(motionGateTasks) as MotionGate[]) {
    const { puzzle, game } = start(name);
    assert.equal(puzzleOf(game), puzzle);
    assert.equal(rendererFor(game), 'turn');
    const { left } = guide(puzzle.next);
    assert.ok(puzzle.states.length <= 256);
    assert.ok(Buffer.byteLength(JSON.stringify(puzzle.next)) <= 6000);
    assert.ok(puzzle.states.every((_, i) => Number.isFinite(left(i))));
    const proof = certifyV6(game);
    assert.ok(proof && replayWins(game, proof));
    for (const edit of ['Сделать легче', 'Сделать сложнее']) {
      const changed = changeRule(game, randomUUID(), edit);
      assert.ok(changed);
      assert.deepEqual(changed.world, game.world);
      const after = certifyV6(changed);
      assert.ok(after && replayWins(changed, after));
      assert.ok(replayRuleChange(game, changed, proof, after));
    }
  }
});

test('Правки используют полную фразу и только свой исходный сценарий', () => {
  for (const [name, target, alternate] of [
    ['turn-ice-escape', 'turn-ice-long-leap', 'Теперь прыгай на берег на 4 клетки!'],
    ['turn-island-mail', 'turn-island-plank-mail', 'Дай фее трап длиной в одну клетку к острову.'],
  ] as const) {
    const [option] = motionGateRuleOptions(name);
    assert.ok(option);
    assert.equal(motionGateRuleTarget(name, option), target);
    assert.equal(motionGateRuleTarget(name, alternate), target);
    for (const input of ['Не ' + option, option + ' и добавь 2 флага', option + ' 8', option + ', а потом убери лёд']) {
      assert.equal(motionGateRuleTarget(name, input), undefined, input);
    }
    assert.equal(motionGateRuleTarget('turn-post', option), undefined);
    assert.equal(motionGateRuleTarget(target, option), undefined);
    assert.deepEqual(motionGateRuleOptions(target), []);
  }
  assert.equal(motionGateRuleTarget('turn-island-mail', 'Добавить трап длиной в две клетки'), undefined);
  assert.equal(motionGateRuleTarget('turn-ice-escape', 'Удлинить прыжок до пяти клеток'), undefined);
});

test('Удлинённый прыжок с той же клетки достигает берега, не рисуя несуществующую трещину', () => {
  const before = start('ice-escape'), after = start('ice-long-leap');
  assert.deepEqual(before.game.world, after.game.world);
  assert.deepEqual(before.puzzle.buttons, after.puzzle.buttons);
  after.move(1); assert.deepEqual(after.data(), [0, 1]); // Длина 4 не даёт перепрыгнуть все 6 клеток.
  const probe = motionGateProbe(before.puzzle.id, after.puzzle.id);
  assert.ok(probe);
  assert.equal(probe.metric, 'icePosition');
  for (const button of probe.buttons) { before.move(button); after.move(button); }
  assert.equal(motionGateProjection(before.puzzle.id, before.data()), probe.before);
  assert.equal(motionGateProjection(after.puzzle.id, after.data()), probe.after);
  assert.match(before.visible(), /До берега пока не допрыгнуть/u);
  assert.match(after.visible(), /Ты на берегу/u);
  assert.doesNotMatch(after.visible(), /╳/u);
  after.move(0); assert.doesNotMatch(after.visible(), /╳/u); // Держим историю льда после неважной кнопки.
  after.move(2); assert.equal(after.won(), true);
  const late = start('ice-long-leap');
  late.move(0); late.move(0);
  assert.match(late.visible(), /◆ ╳ ⚑/u); // При исходном пути трещина остаётся.
  late.move(1); late.move(2); assert.equal(late.won(), true);
});

test('На том же острове короткий трап реально требует отдельного перехода и убирается с движением воды', () => {
  const before = start('island-mail'), after = start('island-plank-mail');
  assert.deepEqual(before.game.world, after.game.world);
  assert.deepEqual(before.puzzle.buttons, after.puzzle.buttons);
  const probe = motionGateProbe(before.puzzle.id, after.puzzle.id);
  assert.ok(probe);
  assert.equal(probe.metric, 'onIsland');
  for (const button of probe.buttons.slice(0, -1)) { before.move(button); after.move(button); }
  assert.match(before.visible(), /Мешает вода/u);
  assert.match(after.visible(), /▰.*▲/u);
  assert.match(after.visible(), /Трап опущен/u);
  assert.equal(motionGateProjection(after.puzzle.id, after.data()), false); // Пока только опущен.
  before.move(2); after.move(2);
  assert.equal(motionGateProjection(before.puzzle.id, before.data()), probe.before);
  assert.equal(motionGateProjection(after.puzzle.id, after.data()), probe.after);
  assert.match(after.visible(), /Фея прошла по трапу/u);
  before.move(3); after.move(3);
  assert.equal(before.won(), false);
  assert.equal(after.won(), true);

  const reset = start('island-plank-mail');
  for (const button of [0, 1, 2]) reset.move(button); // При двух клетках трап не достаёт.
  assert.match(reset.visible(), /≈ ≈/u);
  assert.doesNotMatch(reset.visible(), /▰/u);
  for (const button of [1, 1, 1, 2]) reset.move(button); // Трап открыт при одной клетке (отлив).
  assert.match(reset.visible(), /▰/u);
  reset.move(1); reset.move(2); // Вода снова на две клетки; старый трап не существует.
  assert.match(reset.visible(), /≈ ≈/u);
  assert.doesNotMatch(reset.visible(), /▰/u);
  assert.equal(motionGateProjection(reset.puzzle.id, reset.data()), false);
});
