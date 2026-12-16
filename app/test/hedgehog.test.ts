import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore, safeV6 } from '../src/server/db.ts';
import { safeText } from '../src/server/moderation.ts';
import { rendererFor } from '../src/shared/v6/board.ts';
import { gateTasks } from '../src/shared/v6/gate.ts';
import { editHedgehog, hedgehogGame, hedgehogReplay, HEDGEHOG_CARD, type FireflyCount } from '../src/shared/v6/hedgehog.ts';
import type { GameV6 } from '../src/shared/v6/contract.ts';
import { around, passable, run, startState, tick, type SimState } from '../src/shared/v6/sim.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';

const idle = { cell: null, down: false };
const piece = (s: SimState, id: string) => s.objects.find(o => o.id === id)!;
const caught = (s: SimState) => piece(s, 'hero').vars.count ?? 0;
const flies = (g: GameV6) => g.world.objects.filter(o => o.kind === 'star').map(o => o.x + o.y * g.world.w);

// Указание на клетку в режиме walk: движок шагает до соседней свободной
// клетки и только там получает нажатие. Нет телепорта и ручной выдачи ключей.
function touch(g: GameV6, from: SimState, cell: number, path?: number[]) {
  let s = from.down ? tick(g, from, idle).state : from;
  for (let i = 0; i < 50; i++) {
    const down = around(g, s.hero).includes(cell) && !passable(g, s, cell);
    const result = tick(g, s, { cell, down });
    if (s.hero !== result.state.hero) path?.push(result.state.hero);
    s = result.state;
    if (down || s.hero === cell || s.won || s.error) return result;
  }
  throw new Error('Нет пути к клетке ' + cell);
}
function visit(g: GameV6, cells: number[]) {
  return cells.reduce((s, cell) => touch(g, s, cell).state, startState(g));
}
function orders(cells: number[], length: number): number[][] {
  return length === 0 ? [[]] : cells.flatMap(first =>
    orders(cells.filter(c => c !== first), length - 1).map(rest => [first, ...rest]));
}

// Прежняя опубликованная карта: обе нижние преграды всегда были стенами.
function original(need: FireflyCount) {
  const game = hedgehogGame(need);
  game.rules = game.rules.filter(r => r.id !== 'firefly-trail');
  game.world.walk!.solid = game.world.walk!.solid.filter(k => k !== 'shade');
  for (const o of game.world.objects) if (o.kind === 'shade') o.kind = 'wall';
  game.presentation.hints![0] = 'Коснись светлячка. Герой подойдёт за ним в обход кустов.';
  delete game.presentation.names!.shade;
  game.presentation.names!.bridge = 'Замок открыт';
  return game;
}

test('Ёжик: первый светлячок открывает один проход, даже если идти к другому кусту с тем же огоньком', () => {
  const game = hedgehogGame(4);
  for (const cell of flies(game)) {
    const [near, far] = cell % 5 === 0 ? [16, 18] : [18, 16];
    const start = startState(game);
    assert.ok(!passable(game, start, near) && !passable(game, start, far));
    const first = touch(game, start, cell);
    assert.ok(first.fired.some(e => e.rule === 'firefly-trail'));
    assert.ok(passable(game, first.state, near) && !passable(game, first.state, far));
    let s = first.state;
    for (const dest of [cell, far, near, far]) s = touch(game, s, dest).state;
    assert.equal(caught(s), 1);
    assert.ok(passable(game, s, near) && !passable(game, s, far));
    assert.equal(piece(s, 'cage').kind, 'rock');
    assert.equal(s.won, false);
  }
});

test('Ёжик: маршрут по касаниям стал короче на два шага с обеих сторон, старые карты не изменились', () => {
  function walk(game: GameV6, order: number[]) {
    const path = [startState(game).hero];
    const last = order.reduce((s, cell) => touch(game, s, cell, path).state, startState(game));
    assert.ok(!last.won && run(game, [], last.tick + 2, last).state.won);
    return path;
  }
  const left = [20, 10, 14], right = [24, 14, 10, 20];
  const old = original(3), oldHard = editHedgehog(old, 'Нужно четыре светлячка')!;
  const expected = original(4);
  assert.deepEqual(oldHard.world, expected.world);
  assert.deepEqual(oldHard.rules, expected.rules);
  assert.deepEqual(oldHard.presentation, expected.presentation);
  assert.equal(walk(old, left).length - 1, 7);
  assert.equal(walk(oldHard, right).length - 1, 9);
  assert.deepEqual(walk(hedgehogGame(), left), [22, 21, 16, 11, 12, 13]);
  assert.deepEqual(walk(hedgehogGame(4), right), [22, 23, 18, 13, 12, 11, 10, 15]);
});

test('Ёжик: 5×5, кусты и закрытая клетка непроходимы, повторный сбор исключён, время истекает', () => {
  const g = hedgehogGame();
  assert.ok(safeV6(g) && safeText(HEDGEHOG_CARD.text) && safeText(HEDGEHOG_CARD.sample));
  assert.equal(g.presentation.title, HEDGEHOG_CARD.title);
  assert.equal(rendererFor(g), 'walk');
  assert.deepEqual([g.world.w, g.world.h], [5, 5]);
  assert.deepEqual(flies(g), [20, 10, 14]);
  const start = startState(g);
  assert.equal(passable(g, start, 16), false);
  assert.equal(passable(g, start, 1), false);
  const remote = tick(g, start, { cell: 10, down: true }).state;
  assert.ok(around(g, start.hero).includes(remote.hero));
  assert.equal(caught(remote), 0);
  const s = visit(g, [20, 20, 20, 1]);
  assert.equal(caught(s), 1);
  assert.equal(piece(s, 'cage').kind, 'rock');
  assert.equal(piece(s, 'hedgehog').x, 0);
  const late = run(g, [], 900, s).state;
  assert.equal(late.error, 'limit');
  assert.equal(late.won, false);
  assert.deepEqual(tick(g, late, { cell: 10, down: true }).state, late);
  assert.equal(startState(g).error, null);
});

for (const n of [2, 3, 4] as const) test('Ёжик: любой порядок, порог ' + n + ', автооткрытие и путь в норку', () => {
  const g = hedgehogGame(n);
  const cert = certifyV6(g);
  assert.ok(cert && replayWins(g, cert));
  assert.equal(flies(g).length, Math.max(3, n));
  for (const order of orders(flies(g), n)) {
    let s = startState(g);
    for (const [i, cell] of order.entries()) {
      const r = touch(g, s, cell);
      s = r.state;
      const unlocked = i + 1 === n;
      const left = order[0] % 5 === 0;
      assert.equal(passable(g, s, 16), left);
      assert.equal(passable(g, s, 18), !left);
      if (n !== 4) {
        const gate = n === 2 ? gateTasks.keygate2 : gateTasks.keygate3;
        assert.equal(gate.step([caught(s), 0], 1) === 'win', unlocked);
      }
      assert.equal(caught(s), i + 1);
      assert.equal(r.fired.some(e => e.rule === 'catch-firefly'), true);
      assert.equal(r.fired.some(e => e.rule === 'hedgehog-open'), unlocked);
      assert.equal(piece(s, 'cage').kind, unlocked ? 'bridge' : 'rock');
      assert.equal(passable(g, s, 1), unlocked);
      assert.equal(piece(s, 'hedgehog').x, unlocked ? 1 : 0);
      assert.equal(s.won, false);
    }
    // Ни касания клетки, ни шага игрока: ёжик должен добежать сам.
    const halfway = tick(g, s, idle).state;
    assert.equal(piece(halfway, 'hedgehog').x, 2);
    assert.equal(halfway.won, false);
    const home = tick(g, halfway, idle).state;
    assert.equal(home.won, true);
    assert.equal(home.error, null);
    const { x, y, kind } = piece(home, 'hedgehog');
    assert.deepEqual([x, y, kind], [piece(home, 'burrow').x, piece(home, 'burrow').y, 'friend']);
  }
});

test('Ёжик: тот же маршрут выигрывает раньше с двумя, но требует четвёртого после обратной правки', () => {
  const base = hedgehogGame();
  const easy = editHedgehog(base, 'теперь хватит двух светлячков')!;
  const hard = editHedgehog(easy, 'нужно четыре светлячка')!;
  assert.deepEqual(easy.world, base.world);
  assert.deepEqual(flies(hard), [20, 10, 14, 24]);
  assert.deepEqual(hard.world.objects.slice(0, -1), base.world.objects);
  for (const game of [base, easy, hard]) {
    const two = visit(game, [20, 10]);
    assert.equal(caught(two), 2);
    assert.equal(passable(game, two, 1), game === easy);
    assert.equal(run(game, [], two.tick + 2, two).state.won, game === easy);
  }
  const route = certifyV6(base)!;
  assert.ok(route.segments);
  const before = run(base, route.segments, route.ticks).state;
  const earlier = run(easy, route.segments, route.ticks).state;
  const blocked = run(hard, route.segments, route.ticks).state;
  assert.ok(before.won && earlier.won && earlier.tick < before.tick);
  assert.equal(caught(earlier), 2);
  assert.equal(caught(blocked), 3);
  assert.equal(blocked.won, false);
  assert.equal(piece(blocked, 'cage').kind, 'rock');
  const fourth = touch(hard, blocked, 24).state;
  assert.equal(run(hard, [], fourth.tick + 2, fourth).state.won, true);
  assert.deepEqual(editHedgehog(hard, 'Давай снова 3 светлячка!')?.world, base.world);
  for (const text of ['нужно пять светлячков', 'хватит двух звёзд', 'не надо 4 светлячка',
    'нужно три светлячка', 'нужно четыре светлячка и ключ'])
    assert.equal(editHedgehog(base, text), undefined);
  assert.deepEqual(base, hedgehogGame());
});

test('Ёжик: публикация правки 4, выигрыш друга, независимая копия после отзыва', t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const a = db.createSession('Мягкий Кот', 60_000).session;
  const b = db.createSession('Лесной Ёж', 60_000).session;
  const own = db.saveV6(a.id, hedgehogGame(), null, 'me');
  const changed = editHedgehog(own.game, 'Теперь надо собрать 4 светлячка.', own.id)!;
  assert.equal(changed.revision.parent, own.id);
  assert.ok(JSON.stringify(changed).length <= 4096);
  const revision = db.saveV6(a.id, changed, own.id, 'four');
  const receipt = db.publishV6(a, revision.id, 'publish', true);
  assert.ok(receipt && db.feed([], true).some(i => i.id === receipt.id));
  const shared = db.publishedV6(receipt.id);
  assert.ok(shared?.allowCopy && !shared.game.revision.parent);
  const play = (g: GameV6) => {
    assert.equal(flies(g).length, 4);
    const open = visit(g, [24, 14, 10, 20]);
    assert.equal(run(g, [], open.tick + 2, open).state.won, true);
  };
  play(shared.game);
  const copy = db.saveV6(b.id, { ...shared.game, revision: { ...shared.game.revision, edit: 'copy' } }, null, 'copy');
  assert.notEqual(copy.id, revision.id);
  assert.ok(db.withdraw(a.id, receipt.id));
  assert.equal(db.publishedV6(receipt.id), undefined);
  play(db.v6Draft(b.id, copy.id)!.game);
});


test('Ёжик: прогноз подтверждает разный финал, а не только четвёртый предмет при старте', () => {
  for (const n of [2, 3, 4] as const) {
    for (const m of [2, 3, 4] as const) {
      if (n === m) continue;
      const before = hedgehogGame(n), after = hedgehogGame(m);
      const replay = hedgehogReplay(before, after)!;
      assert.deepEqual(run(before, replay.segments, replay.ticks).state, replay.before);
      assert.deepEqual(run(after, replay.segments, replay.ticks).state, replay.after);
      assert.equal(replay.before.won, n < m);
      assert.equal(replay.after.won, m < n);
      assert.equal(piece(n < m ? replay.after : replay.before, 'cage').kind, 'rock');
    }
  }
});
