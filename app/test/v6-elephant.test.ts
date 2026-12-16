import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createV6 } from '../src/server/http.ts';
import {
  ELEPHANT_PIERS, ELEPHANT_PILLARS, ELEPHANT_SPANS, ELEPHANT_STEP, certifyV6, clapRoad, cloudMail, dialogEdit, editDifference,
  elephantBridge, featuresOf, isAnotherVariant, planElephant, registry, replayWins, run, startState, tick, type GameV6, type SimState,
} from '../src/shared/v6/index.ts';
import { studioIntent } from '../src/shared/v6/intent.ts';

const cellOf = (g: GameV6, o: { x: number; y: number }) => o.y * g.world.w + o.x;
const tap = (g: GameV6, s: SimState, cell: number) => tick(g, tick(g, s, { cell, down: true }).state, { cell, down: false }).state;
const wait = (g: GameV6, s: SimState, n: number) => { for (let i = 0; i < n && !s.won; i++) s = tick(g, s, { cell: null, down: false }).state; return s; };
const at = (g: GameV6, kind: string, x: number) => g.world.objects.find((o) => o.kind === kind && o.x === x)!;
/** Настелить все доски, поставить опоры на камни xs, отправить слона и ждать. */
function build(g: GameV6, xs: number[], ticks = 80): SimState {
  let s = startState(g);
  for (let x = 1; x <= ELEPHANT_SPANS; x++) s = tap(g, s, cellOf(g, at(g, 'span', x)));
  for (const x of xs) s = tap(g, s, cellOf(g, at(g, 'pier', x)));
  s = tap(g, s, cellOf(g, g.world.objects.find((o) => o.kind === 'elephant')!));
  return wait(g, s, ticks);
}
const broken = (s: SimState) => s.objects.filter((o) => o.kind === 'span').length;

test('мост: шесть наборов камней; только опоры на 2 и 5 держат весь мост', () => {
  assert.equal(new Set(ELEPHANT_PIERS.map((_, seed) => JSON.stringify(elephantBridge(seed).world))).size, ELEPHANT_PIERS.length);
  for (let seed = 0; seed < ELEPHANT_PIERS.length; seed++) {
    const g = elephantBridge(seed);
    const piers = [...ELEPHANT_PIERS[seed]];
    let holding = 0;
    for (let i = 0; i < piers.length; i++) for (let j = i + 1; j < piers.length; j++) {
      const s = build(g, [piers[i], piers[j]]);
      if (s.won) {
        holding++;
        assert.deepEqual([piers[i], piers[j]], [2, 5]);
        assert.equal(broken(s), 0);
      } else assert.ok(broken(s) >= 1, 'слон сломал непрочную доску (seed ' + seed + ')');
    }
    assert.equal(holding, 1, 'seed ' + seed);
    assert.ok(JSON.stringify(g).length < 4096);
  }
});

test('мост: слон идёт по полсекунды на доску и останавливается у сломанной; выловленная доска возвращается дракону', () => {
  const g = elephantBridge(0);
  // Опоры на 1 и 2: держатся доски 1–3, четвёртая ломается под слоном.
  let s = build(g, [1, 2], 0);
  const start = s.tick;
  const reached: number[] = [];
  for (let t = 0; t < 60; t++) {
    s = wait(g, s, 1);
    for (let x = 1; x <= ELEPHANT_SPANS; x++) {
      const o = s.objects.find((q) => q.x === x && q.y === 1)!;
      if ((o.vars.heat ?? 0) >= 1 && !reached.includes(x)) reached.push(x);
    }
  }
  assert.deepEqual(reached, [1, 2, 3, 4], 'дошёл до четвёртой доски');
  assert.equal(s.objects.find((o) => o.x === 4 && o.y === 1)!.kind, 'span', 'четвёртая сломалась');
  assert.equal(s.objects[s.heroIndex].vars.count, 1, 'доску выловили');
  assert.equal(s.won, false);
  assert.ok(s.tick - start >= 4 * ELEPHANT_STEP);
  // Починить: переставить опору с 1 на 5, положить доску — слон идёт дальше и доходит до берега.
  s = tap(g, s, cellOf(g, at(g, 'pier', 1)));
  s = tap(g, s, cellOf(g, at(g, 'pier', 5)));
  s = tap(g, s, cellOf(g, at(g, 'span', 4)));
  s = wait(g, s, 60);
  assert.equal(s.won, true);
});

test('мост: все наборы доказаны прогоном; после случайных касаний решение есть', () => {
  for (let seed = 0; seed < ELEPHANT_PIERS.length; seed++) {
    const g = elephantBridge(seed);
    const c = certifyV6(g);
    assert.ok(c && replayWins(g, c), 'seed ' + seed);
  }
  const g = elephantBridge(3);
  const cells = g.world.objects.filter((o) => o.kind !== 'hero').map((o) => cellOf(g, o));
  let x = 4242;
  for (let trial = 0; trial < 30; trial++) {
    let s = startState(g);
    for (let i = 0; i < 25 && !s.won; i++) {
      x = (x * 1103515245 + 12345) % 2 ** 31;
      s = x % 4 === 0 ? wait(g, s, 6) : tap(g, s, cells[x % cells.length]);
    }
    if (s.won) continue;
    // Запасы не теряются: досок и опор всего столько, сколько дано.
    const planks = (s.objects[s.heroIndex].vars.count ?? 0) + s.objects.filter((o) => o.kind === 'beam' || o.kind === 'bridge').length;
    const pillars = (s.objects[s.heroIndex].vars.grow ?? 0) + s.objects.filter((o) => o.kind === 'pillar').length;
    assert.equal(planks, ELEPHANT_SPANS);
    assert.equal(pillars, ELEPHANT_PILLARS);
    assert.ok(planElephant(g, s), 'план из середины игры, попытка ' + trial);
  }
});

test('мост: правка «Пусть доски гнутся, а не ломаются» — тот же мост без опор выдерживает слона', () => {
  for (const seed of [0, 2, 5]) {
    const g = elephantBridge(seed);
    const before = JSON.stringify(g);
    const d = dialogEdit(g, 'Пусть доски гнутся, а не ломаются, оставь опоры', randomUUID());
    assert.equal(d.kind, 'changed');
    if (d.kind !== 'changed') return;
    assert.equal(JSON.stringify(g), before, 'прежняя версия не меняется');
    assert.deepEqual(d.game.world, g.world);
    assert.ok(certifyV6(d.game));
    assert.ok(editDifference(g, d.game), 'сервер находит различие');
    const old = build(g, []), now = build(d.game, []);
    assert.equal(old.won, false);
    assert.equal(broken(old), 1, 'прежде первая же доска сломалась');
    assert.equal(now.won, true);
    assert.equal(now.objects.filter((o) => o.kind === 'bridge').length, ELEPHANT_SPANS, 'все доски прогнулись, но выдержали');
    // С опорами на 2 и 5 доски не гнутся: держит конструкция, а не правка.
    assert.equal(build(d.game, [2, 5]).objects.filter((o) => o.kind === 'bridge').length, 0);
  }
  const unknown = dialogEdit(elephantBridge(), 'сделай красивее', null);
  assert.deepEqual(unknown.kind === 'unknown' && unknown.options, ['Пусть доски гнутся, а не ломаются']);
  assert.equal(dialogEdit(clapRoad(), 'Пусть доски гнутся, а не ломаются', null).kind, 'unknown');
});

test('мост: другая игра; фразы ребёнка → v6-elephant, обычный мостик и остров не перехватываются', () => {
  const e = featuresOf(elephantBridge())!;
  for (const other of [cloudMail(), clapRoad()]) assert.ok(isAnotherVariant(e, featuresOf(other)!));
  for (const text of ['Собери мост, по которому пройдёт слон', 'хочу построить мост для бегемота', 'дракон ставит опоры под мостом']) {
    const r = studioIntent(text);
    assert.equal(r.outcome === 'exact' && r.mechanic, 'v6-elephant', text);
  }
  for (const text of ['котик строит мостик через речку', 'хочу строить мосты на острове', 'Построй дорогу из моих хлопков']) {
    assert.notEqual((studioIntent(text) as { mechanic?: string }).mechanic, 'v6-elephant', text);
  }
  assert.ok(registry().some((r) => r.id === 'v6-elephant' && r.edits.includes('planks-bend')));
  assert.equal(createV6('v6-elephant', 1)?.presentation.title, 'Мост для слона');
});

test('мост: сохраняется только доказанной; без опор и без правки решения нет', () => {
  const store = openStore(':memory:');
  try {
    const { session } = store.createSession('Тихий Ёжик 7', 60_000);
    assert.equal(store.saveV6(session.id, elephantBridge(1), null, randomUUID()).proof.check, 'trajectory');
    const g = elephantBridge(1);
    const stuck = { ...g, rules: g.rules.filter((r) => r.id !== 'post') };
    assert.throws(() => store.saveV6(session.id, stuck as GameV6, null, randomUUID()));
    assert.equal(run(stuck as GameV6, [], 200).state.won, false);
  } finally {
    store.close();
  }
});
