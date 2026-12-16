import assert from 'node:assert/strict';
import { test } from 'node:test';
import { begin, getWidth, launch, replay, retry, step, winningInputs, type Attempt, type Point } from '../src/shared/arcade.ts';
import { editGame, games, type Game } from '../src/shared/game.ts';

function jump(game: Game, at: Attempt, pull: Point) {
  let state = launch(at, pull);
  for (let i = 0; i < 360 && state.status === 'flying'; i++) state = step(game, state);
  return state;
}

const largeLeft = { x: 23, y: 39 };
const smallLeft = { x: 20, y: 39 };
const mirrored = (pull: Point) => ({ ...pull, x: -pull.x });

for (const preset of [games.wake, games.quiet]) {
  for (const game of [preset, editGame(preset, 'law')!]) {
    test(game.goal + '/' + game.law + ': выигрыш, ошибка в другой яме, повтор с опоры', () => {
      const left = game.law === 'steady' ? largeLeft : smallLeft;
      const shouldGoLeft = (game.goal === 'wake') === (game.law === 'steady');
      const first = { x: 0, y: 39 };
      const success = shouldGoLeft ? left : mirrored(left);
      const failure = shouldGoLeft ? mirrored(left) : left;
      const stage = jump(game, begin(game), first);
      assert.equal(stage.stage, 1);
      const shot = launch(stage, success);
      assert.equal(getWidth(game, shot), game.law === 'steady' ? 140 : 80);
      const lost = jump(game, stage, failure);
      assert.equal(lost.status, 'lost');
      assert.match(lost.reason, /звонк/);
      const recovered = retry(game, lost);
      assert.equal(recovered.stage, 1);
      assert.equal(jump(game, recovered, success).stage, 2);
      assert.equal(replay(game, winningInputs(game)).status, 'won');
    });
  }
}

test('смена цели и закона меняет исход одного и того же маршрута', () => {
  const original = games.wake;
  const pulls = winningInputs(original);
  assert.equal(replay(original, pulls).status, 'won');
  assert.equal(replay(editGame(original, 'goal')!, pulls).status, 'lost');
  assert.equal(replay(editGame(original, 'law')!, pulls).status, 'lost');
  assert.deepEqual(begin(editGame(original, 'law')!, 2).water, 0);
  assert.equal(begin(editGame(original, 'law')!, 2).stage, 1);
});

test('капля: обе силы солнца, лишняя роса, тень, возврат к развилке', () => {
  const weak = games.flower;
  const strong = editGame(weak, 'law')!;
  const take = { x: -17, y: 39 };
  for (const game of [weak, strong]) {
    assert.equal(replay(game, winningInputs(game)).status, 'won');
    const [first, , sun, final] = winningInputs(game);
    const wrong = replay(game, [first, game.law === 'sun-one' ? take : mirrored(take), sun, final]);
    assert.equal(wrong.status, 'lost');
    assert.match(wrong.reason, game.law === 'sun-one' ? /слишком большая/ : /четыре капли/);
    assert.equal(retry(game, wrong).water, 4);
    assert.equal(retry(game, wrong).stage, 1);
    assert.equal(begin(game, 3).stage, 1);
    assert.equal(replay(game, [first, take, mirrored(sun), final]).status, 'lost');
  }
});
test('проверяем разные раскладки, силу прыжков, законы, узкую посадку и ветер', () => {
  for (const base of Object.values(games)) {
    for (const version of [base, editGame(base,'law')!]) {
      for (const layout of [0, 1, 134, 905, 9999]) {
        for (const jump of [.7, 1, 2]) {
          const game: Game = { ...version, layout, jump, route: ['wind','star','cloud','bounce','wind'], difficulty:'hard' };
          const inputs = winningInputs(game);
          const final = replay(game, inputs);
          assert.equal(final.status,'won', JSON.stringify({game, inputs, final}));
          assert.equal(final.stars, 1);
          assert.equal(replay(editGame(game,'law')!,inputs).status,'lost');
        }
      }
    }
  }
});
