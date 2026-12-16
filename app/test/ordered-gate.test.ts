import assert from 'node:assert/strict';
import test from 'node:test';
import { puzzles, puzzleGame } from '../src/shared/mechanics/puzzles.ts';
import { orderedGateIntent, orderedGateTasks, type OrderedGate } from '../src/shared/v6/ordered-gate.ts';
import { rendererFor } from '../src/shared/v6/board.ts';
import { startState, tick } from '../src/shared/v6/sim.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';

const examples: Record<OrderedGate, string[]> = {
  'unload-switch': [
    'На остановках сначала выгружаю ящики, затем меняю путь поезда',
    'На каждой станции разгружаю вагон, потом перевожу стрелку для поезда.',
    'На станциях выгружу коробки, после этого переключу маршрут поезда.',
  ],
  'third-stamp-door': [
    'После каждого третьего шага кладу печать и только после всех открываю дверь',
    'Через каждые три шага ставлю штамп, а дверь откроется, когда есть все штампы.',
    'Каждый 3-й шаг ставлю печать, и после всех печатей открою дверь.',
  ],
  'beacon-build': [
    'Зажгу четыре маяка и после этого смогу ставить домики на тех же островах',
    'Включу 4 маяка, потом построю дома на этих же островах.',
    'Зажигаю все четыре маяка, затем строю домики на этих островах.',
  ],
};

test('conservative order recogniser covers variants without accepting missing or reversed gates', () => {
  for (const [kind, phrases] of Object.entries(examples)) {
    for (const phrase of phrases) assert.equal(orderedGateIntent(phrase), 'turn-' + kind, phrase);
  }
  for (const phrase of [
    'На станциях перевожу стрелку поезда, затем выгружаю ящики.',
    'На станции выгружаю ящики, а перед этим перевожу стрелку поезда.',
    'На станции выгружаю ящики или потом меняю путь поезда.',
    'Поезд проехал мимо станции и возле ящиков есть стрелка.',
    'После каждого второго шага кладу печать и только после всех открываю дверь.',
    'После каждого третьего шага кладу печать и потом открываю дверь.',
    'После каждого третьего шага кладу печать и не открываю дверь.',
    'Строю домики на тех же островах, потом зажгу четыре маяка.',
    'Зажгу четыре маяка и потом строю домики на другом острове.',
    'Зажгу три маяка и после этого строю домики на тех же островах.',
    'Зажгу четыре маяка, потом строю домики на этих островах и ещё делаю мост.',
    'На станциях выгружаю ящики, затем меняю путь поезда и спасаю щенка',
    'После каждого третьего шага кладу печать и только после всех открываю дверь за 5 секунд',
    'Зажгу четыре маяка и потом строю домики на тех же островах лишь по ночам',
    'Услышу ноту, выберу ту же по кнопке, после трёх точных открою мост.',
    'Бегу на время, но можно остановить часы у синей кнопки.',
  ]) assert.equal(orderedGateIntent(phrase), undefined, phrase);
});

function start(key: OrderedGate) {
  const puzzle = puzzles.get(`turn-${key}`)!;
  assert.ok(puzzle);
  const game = puzzleGame(puzzle, 1);
  let state = startState(game);
  const read = () => puzzle.states[state.objects[state.heroIndex].vars.count ?? 0];
  const move = (button: number) => {
    const press = tick(game, state, { cell: button, down: true }).state;
    state = tick(game, press, { cell: button, down: false }).state;
    assert.equal(state.error, null);
  };
  return { read, move, won: () => state.won, label: () => puzzle.labels[state.objects[state.heroIndex].vars.count ?? 0] };
}

test('D17 switch unlocks only after unloading at each stop, and correct track moves the train', () => {
  const p = start('unload-switch');
  assert.deepEqual(p.read(), [0, 2, 0, 0]);
  p.move(1); assert.deepEqual(p.read(), [0, 2, 0, 1]);
  p.move(0); p.move(1); assert.deepEqual(p.read(), [0, 1, 0, 1]);
  p.move(0); p.move(1); assert.deepEqual(p.read(), [0, 0, 1, 0]);
  p.move(2); p.move(3); assert.deepEqual(p.read(), [0, 0, 2, 2]);
  p.move(1); p.move(3); assert.deepEqual(p.read(), [1, 2, 0, 0]);
  p.move(2); assert.deepEqual(p.read(), [1, 2, 0, 1]);
  p.move(0); p.move(0); p.move(2); p.move(3);
  assert.equal(p.won(), true);
});

test('D26 only actual steps 3, 6, 9 allow one stamp, and all three are needed for the door', () => {
  const p = start('third-stamp-door');
  p.move(1); p.move(2); assert.deepEqual(p.read(), [0, 0, 3]);
  for (let n = 0; n < 3; n++) {
    p.move(0); p.move(0);
    p.move(1); assert.deepEqual(p.read(), [n * 3 + 2, n, 1]);
    p.move(0); p.move(0); assert.deepEqual(p.read(), [n * 3 + 3, n, 2]);
    p.move(2); assert.equal(p.won(), false);
    p.move(1); assert.deepEqual(p.read(), [n * 3 + 3, n + 1, 0]);
    p.move(1); assert.deepEqual(p.read(), [n * 3 + 3, n + 1, 1]);
  }
  p.move(2); assert.equal(p.won(), true);
});

test('D28 no build at three beacons; four permits building on the same islands', () => {
  const p = start('beacon-build');
  p.move(1); p.move(1); assert.deepEqual(p.read(), [0, 1, 0]);
  for (let n = 1; n <= 2; n++) { p.move(0); p.move(1); }
  p.move(0); p.move(2); assert.deepEqual(p.read(), [3, 7, 0]);
  p.move(1); p.move(2); assert.deepEqual(p.read(), [3, 15, 8]);
  p.move(2); assert.deepEqual(p.read(), [3, 15, 8]); // cannot build two houses on one island
  p.move(3); assert.equal(p.won(), false);
  for (let n = 0; n < 3; n++) { p.move(0); p.move(2); }
  assert.deepEqual(p.read(), [2, 15, 15]);
  assert.match(p.label(), /Маяки: 4 \/ 4 · Домики: 4 \/ 4/u);
  p.move(3); assert.equal(p.won(), true);
});

test('all registered graphs fit the existing turn renderer and produce replayable certificates', () => {
  for (const name of Object.keys(orderedGateTasks) as OrderedGate[]) {
    const puzzle = puzzles.get(`turn-${name}`)!;
    const game = puzzleGame(puzzle, 1);
    assert.ok(puzzle.states.length <= 256, name);
    assert.ok(JSON.stringify(puzzle.next).length <= 6000, name);
    assert.equal(rendererFor(game), 'turn', name);
    const proof = certifyV6(game);
    assert.ok(proof && replayWins(game, proof), name);
    console.log(JSON.stringify({ case: name, states: puzzle.states.length, tableBytes: JSON.stringify(puzzle.next).length, ticks: proof.ticks }));
  }
});
