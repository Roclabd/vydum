import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knownAction } from '../src/shared/mechanics/known-action.ts';
import { puzzlePlan, requestIdea } from '../src/shared/fidelity.ts';
import { guide } from '../src/shared/mechanics/guidance.ts';
import { WIN } from '../src/shared/mechanics/turns.ts';
import { puzzleGame, puzzleStages, puzzles, withDifficulty } from '../src/shared/mechanics/puzzles.ts';
import { startState, tick } from '../src/shared/v6/sim.ts';
import { replayRuleChange, ruleState } from '../src/shared/v6/rule-edit.ts';
import { certifyV6 } from '../src/shared/v6/quality.ts';

const examples = [
  ['Включи все лампы. Кнопки переключают свет в разных окнах.', 'turn-light'],
  ['Доставляю письма на движущиеся острова', 'turn-post'],
] as const;

test('typed actions keep their independent winning state transitions', () => {
  const wins: number[][] = [];
  for (const [text, id] of examples) {
    assert.equal(knownAction(text), id);
    const plan = puzzlePlan(requestIdea(text));
    assert.deepEqual(plan.map(p => p.id), [id]);
    const [p] = plan;
    const tokens: number[] = [];
    let state = 0;
    while (state !== WIN && tokens.length < 20) {
      const button = guide(p.next).advice(state);
      assert.equal(typeof button, 'number');
      tokens.push(button!);
      state = p.next[state][button!];
    }
    assert.equal(state, WIN);
    wins.push(tokens);
    assert.notEqual(p.view(p.start), p.labels[p.next[0][0]]);
    if (id === 'turn-post') {
      assert.ok(tokens.includes(0) && tokens.includes(1));
      assert.equal(p.buttons[0], 'Подождать');
      assert.deepEqual(p.states[p.next[0][0]], [1, 3, 0], 'wait moves both docks; it does not collect');
      assert.equal(p.states[p.next[0][1]], 'retry', 'flying before aligning is not a win');
    } else {
      assert.deepEqual(p.states[p.next[0][0]], [3], 'toggle changes two window states');
      const next = p.next[0][0];
      assert.equal(p.next[next][0], 0, 'same press reverses the lights');
    }
  }
  assert.notDeepEqual(wins[0], wins[1]);
});

test('paraphrases can qualify, but quotes, unsupported modifiers and other actions cannot', () => {
  assert.equal(knownAction('Хочу доставлять письма на дрейфующие острова'), 'turn-post');
  for (const [phrase,id] of [
    ['Хочу зажечь все фонари. Нажатие переключает свет.', 'turn-light'],
    ['Я нажимаю кнопки, они переключают свет в окнах. Цель: чтобы горели все лампы.', 'turn-light'],
    ['Я хочу, чтобы при нажатии на кнопку переключались лампы. Нужно зажечь все.', 'turn-light'],
    ['Доставка писем по островам, которые всё время движутся', 'turn-post'],
    ['Я почтальон: разношу письма по островам, а острова постоянно плывут.', 'turn-post'],
  ]) {
    assert.equal(knownAction(phrase),id,phrase);
    assert.deepEqual(puzzlePlan(requestIdea(phrase)).map(p=>p.id),[id]);
  }
  for (const text of [
    '«Доставляю письма на движущиеся острова»',
    'Доставляю 3 письма на движущиеся острова',
    'Доставляю письма на движущиеся острова в 3D',
    'Доставляю письма на движущиеся острова и строю мост',
    'Письма движутся, но острова неподвижны',
    'Не хочу доставлять письма на движущиеся острова',
    'Зажги все фонари, но свет не переключай',
    'Фонари через секунду гаснут, переключи и зажги все',
    'Включи все лампы 4 на 4. Кнопки переключают свет.',
    'Включи все лампы, заодно собери две груши.',
    'Хочу доставлять письма на движущиеся острова, а на финише открыть сундук',
    'Собери две груши и открой ворота',
    'Дракон развозит мороженое по островам',
  ]) assert.equal(knownAction(text), undefined, text);
});


test('stationary island mail accepts whole-delivery victory, not a drift mechanic or another finish', () => {
  for (const text of [
    'Хочу развезти письма по островам и выиграть, когда все доставлены',
    'Развожу письма по островам. Победа после последней доставки.',
    'Хочу доставлять конверты на острова и победить, когда последнее письмо будет доставлено',
    'Хочу разнести конверты между островами и победить, когда разнесены все конверты',
    'Почтальон разносит письма по островам',
    'Чтобы победить, разнеси все письма между островами.',
    'Доставляю письма на неподвижные острова',
  ]) assert.equal(knownAction(text), 'turn-islandmail', text);
  assert.equal(knownAction('Хочу доставлять письма на движущиеся острова'), 'turn-post');
  for (const text of [
    'Развожу письма по островам и выиграю, когда доставлю часть писем',
    'Развожу письма по островам и победа, когда собраны все звёзды',
    'Хочу развезти письма по островам и выиграть, когда закроется дверь',
    'Хочу развезти письма по островам и выиграть, когда все доставлены и мост построен',
    'Доставлю письма на острова, но последнее оставлю себе',
    'Развезу половину писем по островам',
    'Развозить письма или посылки по островам',
    'Я не хочу доставлять письма на острова',
    'Я развожу письма по островам за 30 секунд',
    'Хочу развозить письма по островам в 3D',
    'Письма на островах, надо найти клад',
  ]) assert.equal(knownAction(text), undefined, text);
});

test('static island delivery consumes one letter per unique recipient and replay wins at the last address', () => {
  const task = puzzles.get('turn-islandmail')!;
  const game = puzzleGame(task, 1);
  assert.deepEqual(puzzleStages(game).map(p=>p.id),['turn-islandmail']);
  assert.deepEqual(task.step(task.start, 1), [1, 0, 0], 'going empty cannot deliver');
  const letter = task.step(task.start, 0);
  assert.deepEqual(letter, [0, 1, 0], 'collecting a letter is not delivery');
  assert.deepEqual(task.step([1, 1, 1], 1), [1, 1, 1], 'repeat keeps bag, no counters are farmed');
  for (const route of [[1,2,3], [3,1,2], [2,3,1]]) {
    let sim = startState(game);
    function tap(cell: number) {
      sim = tick(game, sim, { cell, down: true }).state;
      sim = tick(game, sim, { cell, down: false }).state;
      assert.equal(sim.error, null);
    }
    for (const [i,destination] of route.entries()) {
      tap(0);
      assert.equal(sim.won, false, 'picking up letters never wins');
      tap(destination);
      assert.equal(sim.won, i === route.length - 1, 'win only after the last legitimate delivery');
    }
  }
});


test('easy island delivery records actionable hints, but preserves every legal state transition', () => {
  const normal = puzzleGame(puzzles.get('turn-islandmail')!, 1);
  const easy = withDifficulty(normal, 'easy', crypto.randomUUID())!;
  const [base] = puzzleStages(normal);
  const [coach] = puzzleStages(easy);
  assert.deepEqual(easy.world, normal.world);
  const witness = replayRuleChange(normal, easy, certifyV6(normal), certifyV6(easy));
  assert.ok(witness);
  assert.notEqual(ruleState(normal, witness.before), ruleState(easy, witness.after));
  assert.match(ruleState(easy, witness.after), /Вернись на почту/u);
  let normalIndex = 0, easyIndex = 0;
  for (const to of [0, 1, 0, 2, 0, 3]) {
    normalIndex = base.next[normalIndex][to];
    easyIndex = coach.next[easyIndex][to];
    assert.equal(normalIndex, easyIndex, 'legitimate deliveries keep the same visible and internal state');
  }
  const empty = coach.step(coach.start, 1);
  const repeated = coach.step([0, 1, 1], 1);
  assert.ok(typeof empty !== 'string' && typeof repeated !== 'string');
  assert.match(coach.view(empty), /Сумка пуста.*почту/u);
  assert.match(coach.view(repeated), /уже получили.*без галочки/u);
  const pickedUp = coach.step(empty, 0);
  assert.ok(typeof pickedUp !== 'string');
  assert.doesNotMatch(coach.view(pickedUp), /Сумка пуста|уже получили/u);
  for (const state of coach.states) {
    if (state === 'retry') continue;
    for (let destination = 0; destination < coach.buttons.length; destination++) {
      const expected = base.step(state.slice(0, 3), destination);
      const actual = coach.step(state, destination);
      assert.deepEqual(typeof actual === 'string' ? actual : actual.slice(0, 3), expected);
    }
  }
});

test('fresh closed-action cases retain the exact ID regardless of phrase order', () => {
  const cases = [
    ['Переключай лампочки кнопками. Нужно, чтобы все лампочки горели.', 'turn-light'],
    ['Цель: зажечь все огоньки в окнах. Щелкаю по выключателям.', 'turn-light'],
    ['Выключателями нужно включить все фонарики.', 'turn-light'],
    ['Нажимаю на кнопки. Победа, когда загорятся все лампочки в окнах.', 'turn-light'],
    ['По островам, которые дрейфуют, развожу письма.', 'turn-post'],
    ['Письма надо развезти на плывущие острова. Перелетай, когда причалы стоят друг под другом.', 'turn-post'],
    ['Острова постоянно перемещаются. Разнеси конверты по островам.', 'turn-post'],
    ['На каждый остров отвези письма. Победа, когда всем доставлены письма.', 'turn-islandmail'],
    ['Конверты надо вручить на островах, чтобы выиграть.', 'turn-islandmail'],
    ['Развезу конверты между островами. Уровень завершится после доставки всех конвертов.', 'turn-islandmail'],
  ] as const;
  for (const [phrase,id] of cases) assert.equal(knownAction(phrase),id,phrase);
});

test('same subjects do not hide other actors, actions, numbers, finishes or spatial requirements', () => {
  for (const text of [
    'Хочу игру про выключатели, лампочки и острова.',
    'Робот включает все лампы выключателями.',
    'Щелкаю выключателями, чтобы зажечь семь лампочек.',
    'Включай все лампы выключателями. Победа, когда открыт выход.',
    'Включай все лампы выключателями, но не зажигай фонари.',
    'Развези конверты по движущимся островам. Перелетай, когда загорится маяк.',
    'Развозка писем по островам, которые движутся. Финиш у красного флага.',
    'На каждый остров отвези письма и забери приз.',
    'На каждый остров отвези письма и выиграй, когда найдешь дверь.',
    'Разнеси три конверта по островам.',
    'Вручай письма на островах в объеме.',
    'Развожу письма по островам. Острова надо остановить.',
    'По островам развожу письма, которые плавают.',
    'Дракон развозит конверты по островам.',
    'Нажимай кнопки, чтобы зажечь все лампы в 3D.',
    'Увези письма по островам и выключи все лампы.',
  ]) assert.equal(knownAction(text), undefined, text);
});
