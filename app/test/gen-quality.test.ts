import assert from 'node:assert/strict';
import test from 'node:test';
import { faithfulGame, puzzlePlan, requestIdea } from '../src/shared/fidelity.ts';
import { compose, componentsOf } from '../src/shared/mechanics/compose.ts';
import { changePuzzle, puzzleGame, puzzleStages, puzzles } from '../src/shared/mechanics/puzzles.ts';
import { planFor, specFromWords } from '../src/shared/mechanics/phrase.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { changeRule, replayRuleChange } from '../src/shared/v6/rule-edit.ts';

const parent = '0b494f58-5c0b-4325-a4d8-0a6d97c077a7';

test('разные просьбы становятся этапами одной игры и обе нужны для победы', () => {
  const wish = requestIdea('Прыгаю по движущимся платформам, а потом по лиане перелетаю ручей.');
  const plan = puzzlePlan(wish);
  assert.deepEqual(plan.map(p => p.id), ['turn-jump', 'turn-swing']);
  const game = puzzleGame(plan, 1)!;
  assert(faithfulGame(wish, game));
  assert.deepEqual(puzzleStages(game).map(p => p.id), componentsOf(game));
  const proof = certifyV6(game)!;
  assert(replayWins(game, proof));
  assert(proof.trajectory.length > certifyV6(puzzleGame(plan[0], 1))!.trajectory.length);
});

test('неизвестное второе действие не исчезает за знакомой задачей', () => {
  assert.deepEqual(puzzlePlan(requestIdea('Ищу по следам лису, потом фотографирую облака.')), []);
});

test('скорость меняет результат того же ввода и оставляет объекты на прежних местах', () => {
  const spec = specFromWords('Развожу мороженое гостям')!;
  const base = compose(planFor(spec).plan);
  const edit = changeRule(base, parent, 'Герой ходит медленнее')!;
  assert.deepEqual(edit.world.objects, base.world.objects);
  assert.equal(edit.revision.parent, parent);
  const before = certifyV6(base), after = certifyV6(edit);
  assert(before && after);
  const replay = replayRuleChange(base, edit, before, after)!;
  assert.notEqual(replay.before.hero, replay.after.hero);
});

test('лимит ходов оставляет выигрышный путь и даёт проигрыш на общем вводе', () => {
  const [puzzle] = puzzlePlan(requestIdea('Кручу зеркала, чтобы луч попал на маяк.'));
  assert(puzzle);
  const base = puzzleGame(puzzle, 1);
  const edit = changeRule(base, parent, 'Пройти не больше чем за 12 ходов')!;
  assert.deepEqual(edit.limit, { by: 'moves', max: 12 });
  const before = certifyV6(base), after = certifyV6(edit);
  assert(before && after);
  const replay = replayRuleChange(base, edit, before, after)!;
  assert.equal(replay.before.error, null);
  assert.equal(replay.after.error, 'limit');
  const tooShort = changeRule(base, parent, 'Пройти за 1 ход')!;
  assert.equal(certifyV6(tooShort), undefined);
});

test('прогноз показывает исчезновение рецепта после того же первого хода', () => {
  const base = puzzleGame(puzzles.get('turn-cookbook')!, 1);
  const edit = changePuzzle(base, parent, 'Спрятать рецепт после первого показа')!;
  const replay = replayRuleChange(base, edit, certifyV6(base), certifyV6(edit))!;
  assert(replay);
  assert.equal(replay.before.objects[replay.before.heroIndex].vars.count, 1);
  assert.equal(replay.after.objects[replay.after.heroIndex].vars.count, 1);
});
