import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { openStore } from '../src/server/db.ts';
import { boardMove, rendererFor, startBoard, type Board } from '../src/shared/v6/board.ts';
import { validateV6, type GameV6 } from '../src/shared/v6/contract.ts';
import { isLanternGame, lanternEdit, lanternGame, lanternGrid, planLanterns } from '../src/shared/v6/lanterns.ts';
import { replayWins } from '../src/shared/v6/quality.ts';
import { tick } from '../src/shared/v6/sim.ts';

function play(game: GameV6, steps: number[]) {
  return steps.reduce<Board>((b, cell) => boardMove(b, cell), startBoard(game));
}
const view = (b: Board) => lanternGrid(b.game, b.state);
const solution = (g: GameV6) => {
  const trajectory = planLanterns(g);
  assert.ok(trajectory);
  assert.ok(replayWins(g, { trajectory, ticks: 2 * trajectory.length - 1 }));
  return trajectory.map(m => m.cell);
};

test('lanterns: every tap flips only the cross, all 16 cells are reachable', () => {
  const game = lanternGame();
  assert.equal(rendererFor(game), 'tap');
  const before = view(startBoard(game));
  assert.equal(before.lamps.length, 16);
  assert.ok(before.lit > 0 && before.lit < 16);
  for (const press of before.lamps) {
    const after = view(play(game, [press.cell]));
    assert.equal(after.moves, 1);
    for (const lamp of after.lamps) {
      const expected = Math.abs(lamp.x - press.x) + Math.abs(lamp.y - press.y) <= 1;
      assert.equal(lamp.lit !== before.lamps[lamp.cell].lit, expected);
    }
    assert.deepEqual(view(play(game, [press.cell, press.cell])).lamps, before.lamps);
  }
});

test('lanterns: lossless v6 serialization, new winning route after edit; replaying the old taps fails', () => {
  const base = lanternGame();
  const next = lanternEdit(base, 'теперь фонари гаснут через 3 хода');
  assert.ok(next);
  assert.deepEqual(lanternEdit(base, 'Пусть через три хода фонарики погаснут!'), next);
  for (const other of ['фонари НЕ гаснут через 3 хода', 'фонари гаснут через 5 ходов',
    'через 3 хода фонари гаснут только у дома', 'фонари гаснут и загорается дом через 3 хода']) {
    assert.equal(lanternEdit(base, other), undefined);
  }
  for (const game of [base, next]) {
    const serialized = JSON.stringify(game);
    assert.ok(serialized.length + 36 <= 4096);
    assert.deepEqual(validateV6(JSON.parse(serialized)), game);
    const path = solution(game);
    assert.equal(path.length, game === base ? 4 : 6);
    const final = play(game, path);
    assert.ok(final.state.won);
    assert.equal(view(final).lit, 16);
    assert.deepEqual(view(final).flight, [4, 5, 6, 7]);
    assert.deepEqual(view(final).moth, view(final).home);
  }
  const old = solution(base);
  const restored = lanternEdit(next, 'Теперь фонари не гаснут');
  assert.ok(restored && play(restored, old).state.won);
  assert.deepEqual(restored.rules, base.rules);
  const a = play(base, old.slice(0, -1));
  const b = play(next, old.slice(0, -1));
  assert.deepEqual(view(a).lamps.map(l => l.lit), view(b).lamps.map(l => l.lit));
  assert.ok(boardMove(a, old.at(-1)!).state.won);
  const failed = boardMove(b, old.at(-1)!);
  assert.equal(failed.state.won, false);
  assert.deepEqual(view(failed).flight, []);
  assert.ok(view(failed).lit < 16);
});

test('lanterns: age > 3 counts taps, not presses held, releases or idle time; relighting resets age', () => {
  const game = lanternGame(true);
  let b = play(game, [15, 15, 15]);
  assert.equal(view(b).lamps[0].age, 3);
  assert.equal(view(b).lamps[0].lit, true);
  for (let i = 0; i < 50; i++) b = boardMove(b, null);
  assert.equal(view(b).lamps[0].age, 3);
  let state = tick(game, b.state, { cell: 15, down: true }).state;
  for (let i = 0; i < 50; i++) state = tick(game, state, { cell: 15, down: true }).state;
  state = tick(game, state, { cell: null, down: false }).state;
  assert.equal(lanternGrid(game, state).moves, 4);
  assert.equal(lanternGrid(game, state).lamps[0].lit, false);
  const lit = view(boardMove({ ...b, state }, 0)).lamps[0];
  assert.ok(lit.lit);
  assert.equal(lit.age, 0);
});

test('lanterns: a failed twelfth tap resets without permanent loss; winning on twelve takes priority', () => {
  for (const game of [lanternGame(), lanternGame(true)]) {
    const almost = play(game, Array(11).fill(0));
    assert.equal(view(almost).moves, 11);
    const retry = boardMove(almost, 0);
    assert.equal(retry.state.error, null);
    assert.equal(retry.message, 'Попробуй ещё раз');
    assert.equal(view(retry).moves, 0);
    assert.deepEqual(view(retry).lamps, view(startBoard(game)).lamps);
    assert.equal(view(boardMove(retry, 0)).retry, false);
    assert.ok(solution(game).reduce<Board>((b, cell) => boardMove(b, cell), retry).state.won);
  }
  const base = lanternGame();
  const last = play(base, [...Array(8).fill(0), ...solution(base)]);
  assert.ok(last.state.won);
  assert.equal(view(last).moves, 12);
  assert.equal(view(last).retry, false);
});

test('lanterns: saved edit, publication, registry proof and independent copy retain fading after withdrawal', () => {
  const store = openStore(':memory:');
  try {
    const author = store.createSession('Мудрый Сыч', 60_000).session;
    const friend = store.createSession('Храбрый Лис', 60_000).session;
    const original = store.saveV6(author.id, lanternGame(), null, randomUUID());
    const game = lanternEdit(original.game, 'Теперь фонари гаснут через три хода');
    assert.ok(game);
    game.revision.parent = original.id;
    const changed = store.saveV6(author.id, game, original.id, randomUUID());
    const pub = store.publishV6(author, changed.id, randomUUID(), true);
    assert.ok(pub);
    const source = store.publishedV6(pub.id);
    assert.ok(source?.allowCopy);
    assert.equal(source.game.revision.parent, null);
    assert.ok(play(source.game, solution(source.game)).state.won);
    const copy = store.saveV6(friend.id, { ...source.game, revision: { ...source.game.revision, edit: 'copy' } }, null, randomUUID());
    assert.ok(copy.proof.reused);
    assert.ok(store.withdraw(author.id, pub.id));
    const saved = store.v6Draft(friend.id, copy.id);
    assert.ok(saved && isLanternGame(saved.game));
    assert.equal(play(saved.game, solution(original.game)).state.won, false);
    assert.ok(play(saved.game, solution(saved.game)).state.won);
  } finally { store.close(); }
});
