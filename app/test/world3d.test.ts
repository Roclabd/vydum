import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  LAWS3D, WorldError, adjacent, certifyWorld, createWorld, editWorldLaw, hint, idOf, isLadder, legal, moonWorld,
  replay, solve, step, validateWorld, xyzOf, type World3DState,
} from '../src/shared/world3d/index.ts';

const reference = JSON.parse(readFileSync(new URL('./fixtures/world.json', import.meta.url), 'utf8'));

test('world3d: паритет с эталоном night/world.json — решения и каждый шаг трассы', () => {
  const { examples, ...spec } = reference;
  assert.deepEqual(validateWorld(spec), validateWorld(moonWorld), 'встроенная карта совпадает с эталоном');
  for (const [index, example] of examples.entries()) {
    const world = createWorld(moonWorld, example.law);
    assert.deepEqual(solve(world), example.path, example.law + ': решение');
    const ok = replay(world, example.path);
    assert.equal(ok.win, example.ok.win);
    assert.deepEqual(ok.trace, example.ok.trace, example.law + ': каждый шаг');
    const other = replay(createWorld(moonWorld, LAWS3D[1 - index]), example.path);
    assert.equal(other.win, false, 'чужой закон проигрывает');
    assert.deepEqual(other.trace, example.other.trace, example.law + ': шаги под другим законом');
  }
  // Номера в интерфейсе на единицу больше id (START.md).
  assert.deepEqual(solve(createWorld(moonWorld, 'lift'))!.map((id) => id + 1), [2, 12, 15, 18]);
  assert.deepEqual(solve(createWorld(moonWorld, 'sink'))!.map((id) => id + 1), [4, 13, 16, 8, 17, 18]);
});

test('world3d: координаты, соседство, лестницы', () => {
  for (let id = 0; id < 18; id++) assert.equal(idOf(xyzOf(id)), id);
  assert.deepEqual(xyzOf(17), [2, 1, 2]);
  assert.ok(isLadder(3, 12) && isLadder(7, 16), 'лестницы эталона');
  assert.ok(!isLadder(0, 1) && adjacent(0, 1));
  assert.ok(!adjacent(0, 4), 'диагональ не соседство');
  assert.ok(!adjacent(2, 3), 'переход через край ряда не соседство');
  assert.ok(certifyWorld(moonWorld)?.ladder);
});

test('world3d: перенос на посадке, тупик, лимит, не больше одного переноса за ход', () => {
  const lift = createWorld(moonWorld, 'lift');
  const first = step(lift, lift.start, 1);
  assert.deepEqual(first.transfer, { from: 1, to: 10 });
  assert.equal(first.state.at, 10);
  assert.deepEqual(first.events, ['move', 'transfer']);
  assert.deepEqual(legal(lift, first.state), [11]);

  const sink = createWorld(moonWorld, 'sink');
  const stuck = step(sink, sink.start, 1).state;
  assert.equal(stuck.at, 1);
  assert.deepEqual(legal(sink, stuck), [0], 'без переноса клетка 1 — тупик');
  const bad = step(sink, stuck, 11);
  assert.equal(bad.valid, false);
  assert.deepEqual(bad.state, stuck, 'неверный ход не меняет состояние');
  assert.equal(step(sink, sink.start, 17).valid, false, 'не сосед');
  assert.equal(step(sink, sink.start, 99).valid, false, 'вне карты');
  assert.equal(step(sink, sink.start, -1).valid, false);

  const ladder = step(sink, step(sink, sink.start, 3).state, 12);
  assert.deepEqual(ladder.events, ['ladder']);

  // Лимит: шесть ходов туда-обратно — дальше ходить нельзя.
  let state: World3DState = sink.start;
  for (let i = 0; i < 6; i++) state = step(sink, state, state.at === 0 ? 3 : 0).state;
  assert.equal(state.moves, 6);
  assert.deepEqual(legal(sink, state), []);
  assert.deepEqual(step(sink, state, 3).events, ['limit']);

  // Полный обход всех состояний обоих законов: каждый ход — максимум один перенос, поиск конечен.
  for (const law of LAWS3D) {
    const world = createWorld(moonWorld, law);
    for (const node of moonWorld.nodes) {
      for (const action of legal(world, { at: node.id, moves: 0, items: 0 })) {
        const r = step(world, { at: node.id, moves: 0, items: 0 }, action);
        assert.ok(r.events.filter((e) => e === 'transfer').length <= 1);
        if (r.transfer) assert.equal(moonWorld.transfer[law][String(r.state.at)] === undefined || r.state.at !== action, true);
      }
    }
  }
});

test('world3d: победа, подсказка, сохранение состояния при смене отрисовки, правка закона', () => {
  const world = createWorld(moonWorld, 'sink');
  let state = world.start;
  const path = solve(world)!;
  for (const [index, action] of path.entries()) {
    assert.equal(hint(world, state), action, 'подсказка ведёт по кратчайшему пути');
    // Смена рендера: состояние — чистые данные, сериализация не сбрасывает партию.
    state = JSON.parse(JSON.stringify(state));
    const r = step(world, state, action);
    state = r.state;
    assert.equal(r.won, index === path.length - 1);
  }
  assert.equal(hint(world, state), null);
  assert.equal(step(world, state, 16).valid, false, 'после победы ходы не принимаются');

  const edited = editWorldLaw(world);
  assert.equal(edited.law, 'lift');
  assert.deepEqual(edited.spec, world.spec, 'карта сохраняется');
  assert.deepEqual(edited.start, world.start);
  assert.equal(replay(edited, path).win, false, 'прежние ходы под новым законом не выигрывают');
  assert.equal(replay(editWorldLaw(edited), path).win, true);
});

test('world3d: необязательные предметы не нужны для победы', () => {
  const world = createWorld({ ...moonWorld, items: [12, 11] }, 'sink');
  const path = solve(world)!;
  const result = replay(world, path);
  assert.ok(result.win);
  assert.equal(result.state.items, 0b01, 'предмет на 12 по пути собран, на 11 — нет');
  const r = step(world, step(world, world.start, 3).state, 12);
  assert.ok(r.events.includes('item'));
});

test('world3d: строгая проверка карты отклоняет неверный JSON', () => {
  const base = JSON.parse(JSON.stringify(moonWorld));
  const broken: [string, unknown][] = [
    ['не объект', null],
    ['лишнее поле', { ...base, script: 'x' }],
    ['этаж 2', { ...base, nodes: [...base.nodes, { id: 18, xyz: [0, 2, 0] }] }],
    ['id не по формуле', { ...base, nodes: base.nodes.map((n: { id: number }) => (n.id === 1 ? { ...n, id: 2 } : n)) }],
    ['x вне 0..2', { ...base, nodes: [...base.nodes, { id: 3, xyz: [3, 0, 0] }] }],
    ['повтор узла', { ...base, nodes: [...base.nodes, base.nodes[0]] }],
    ['ребро не к соседу', { ...base, edges: [...base.edges, [0, 17]] }],
    ['ребро к пустоте', { ...base, edges: [...base.edges, [1, 2]] }],
    ['повтор ребра', { ...base, edges: [...base.edges, [1, 0]] }],
    ['перенос вбок', { ...base, transfer: { ...base.transfer, lift: { 0: 1 } } }],
    ['lift вниз', { ...base, transfer: { ...base.transfer, lift: { 10: 1 } } }],
    ['sink вверх', { ...base, transfer: { ...base.transfer, sink: { 1: 10 } } }],
    ['чужой закон', { ...base, laws: ['lift', 'jump'] }],
    ['старт = цель', { ...base, goal: 0 }],
    ['лимит 0', { ...base, limit: 0 }],
    ['предмет на старте', { ...base, items: [0] }],
  ];
  for (const [name, value] of broken) assert.throws(() => validateWorld(value), WorldError, name);
  assert.throws(() => createWorld(moonWorld, 'jump' as never), WorldError);
});
