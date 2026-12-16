import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasWindPostmark, windPostmark, windPostmarkBoard, windPostmarkHint, windPostmarkWin,
} from '../src/client/v6/wind-postmark.ts';
import { puzzleGame, puzzleOf, puzzles } from '../src/shared/mechanics/puzzles.ts';
import type { GameV6 } from '../src/shared/v6/contract.ts';
import { changeRule, replayRuleChange } from '../src/shared/v6/rule-edit.ts';
import { startState, tick } from '../src/shared/v6/sim.ts';

const up = 0, straight = 1, down = 2;
const basic = [up, straight, down, straight, straight, straight, straight, straight];
const south = [up, straight, down, straight, down, straight, up, straight];
const oneParcel = [up, straight, down, up, down, down, up, straight];
const southThenStorm = [...south.slice(0, 6), straight, up];
const earlyStormThenSouth = [up, straight, straight, down, down, straight, up, straight];
const expressSouth = [up, down, down, up];
const expressBasic = [up, down, up, down];
const base = puzzleGame(puzzles.get('turn-windmail')!, 42);

function fly(moves: readonly number[], game: GameV6 = base) {
  const puzzle = puzzleOf(game)!;
  let state = startState(game);
  const position = () => state.objects[state.heroIndex].vars.count ?? 0;
  const frames = [puzzle.states[position()]];
  for (const cell of moves) {
    // Same physical button and release as mountPuzzle, no injected game state.
    state = tick(game, tick(game, state, { cell, down: true }).state, { cell, down: false }).state;
    frames.push(puzzle.states[position()]);
  }
  return { won: state.won, result: windPostmark(frames, state.won), frames, label: puzzle.labels[position()] };
}

test('Видны две посылки в южном коридоре и условия марки до первого хода', () => {
  const { label, result } = fly([]);
  assert.ok(hasWindPostmark('turn-windmail', label));
  assert.ok(hasWindPostmark('turn-windmailfast', label));
  assert.ok(!hasWindPostmark('turn-stars', label));
  assert.ok(!hasWindPostmark('turn-windmail', label.replaceAll('✉️', '▫️')));
  assert.match(windPostmarkHint, /обе 📦 снизу.*не задевай тучи/u);
  const screen = windPostmarkBoard(label, result);
  const rows = screen.split('\n');
  assert.match(rows[1], /✉️/u);
  assert.doesNotMatch(rows[1], /📦/u);
  assert.match(rows[2], /📦📦⛈️/u);
  assert.match(screen, /Посылки для марки: 0\/2/u);
});

test('Обычная победа остаётся; ни одна посылка в одиночку не даёт марку', () => {
  for (const [route, picked] of [[basic, 0], [oneParcel, 1]] as const) {
    const { won, result } = fly(route);
    assert.ok(won);
    assert.deepEqual(result, { picked, scattered: false, stamped: false });
    assert.equal(windPostmarkWin(result), 'Письма доставлены!');
  }
});

test('Поворот в средний коридор решает судьбу обеих посылок, но не обычного финала', () => {
  const midway = fly(south.slice(0, 6));
  assert.equal(midway.won, false);
  assert.deepEqual(midway.result, { picked: 2, scattered: false, stamped: false });
  assert.match(windPostmarkBoard(midway.label, midway.result), /2\/2/);
  const clean = fly(south);
  const storm = fly(southThenStorm);
  assert.ok(clean.won && storm.won);
  assert.deepEqual(clean.result, { picked: 2, scattered: false, stamped: true });
  assert.deepEqual(storm.result, { picked: 2, scattered: true, stamped: false });
  assert.match(windPostmarkWin(clean.result), /Марка «Южная почта»!/u);
  assert.doesNotMatch(windPostmarkWin(storm.result), /Марка/u);
  assert.ok(fly(earlyStormThenSouth).result.stamped, 'туча до подбора не портит посылки');
});

test('Правка ускоряет те же четыре хода и позволяет выбрать обычную сдачу или марку', () => {
  const edited = changeRule(base, '00000000-0000-4000-8000-000000000001', 'Ветер дует быстрее после каждого письма')!;
  assert.ok(edited);
  assert.deepEqual(edited.world, base.world);
  const replay = replayRuleChange(base, edited);
  assert.ok(replay && !replay.before.won && replay.after.won);
  assert.deepEqual(fly(expressSouth).result, { picked: 0, scattered: false, stamped: false });
  assert.ok(!fly(expressSouth).won);
  const fast = fly(expressSouth, edited);
  assert.ok(fast.won && fast.result.stamped);
  const direct = fly(expressBasic, edited);
  assert.ok(direct.won && !direct.result.stamped);
});

test('Марка вычисляется из восстановленных ходов; сброс, отмена и новые попытки не переносят посылки', () => {
  const stored = JSON.stringify(south); // sessionStorage сохраняет только эти нажатия
  const restored = fly(JSON.parse(stored));
  assert.ok(restored.result.stamped);
  assert.deepEqual(fly(JSON.parse(stored)), restored, 'повторная отрисовка ничего не добавляет');
  assert.deepEqual(fly(south.slice(0, 5)).result, { picked: 1, scattered: false, stamped: false });
  assert.deepEqual(fly([]).result, { picked: 0, scattered: false, stamped: false });
  // Забрали обе, пролетели мимо почты. Новый маршрут использует чистую сумку.
  const miss = [...south.slice(0, 6), straight, straight];
  assert.match(fly(miss).label, /мимо почты/u);
  assert.deepEqual(fly(miss).result, fly([]).result);
  const retry = fly([...miss, ...basic]);
  assert.ok(retry.won && !retry.result.stamped);
});
