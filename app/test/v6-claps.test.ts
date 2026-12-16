import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createV6 } from '../src/server/http.ts';
import {
  CLAP_BEAT, CLAP_LONGS, CLAP_ROAD, CLAP_WINDOW, beeGarden, certifyV6, clapPattern, clapRoad, cloudMail, dialogEdit, editDifference,
  featuresOf, isAnotherVariant, planClaps, registry, replayWins, rainbowThief, run, startState, tick, type GameV6, type SimState,
} from '../src/shared/v6/index.ts';
import { studioIntent } from '../src/shared/v6/intent.ts';

const cellOf = (g: GameV6, o: { x: number; y: number }) => o.y * g.world.w + o.x;
const tap = (g: GameV6, s: SimState, cell: number) => tick(g, tick(g, s, { cell, down: true }).state, { cell, down: false }).state;
const wait = (g: GameV6, s: SimState, n: number) => { for (let i = 0; i < n && !s.won; i++) s = tick(g, s, { cell: null, down: false }).state; return s; };
/** Дождаться такта с заданным heat (часы ударов у героя). */
const until = (g: GameV6, s: SimState, heat: number) => { for (let i = 0; i < CLAP_BEAT && (s.objects[s.heroIndex].vars.heat ?? 0) !== heat; i++) s = wait(g, s, 1); return s; };
const notes = (g: GameV6) => g.world.objects.filter((o) => o.kind === 'note' || o.kind === 'long');
const stones = (s: SimState) => s.objects.filter((o) => o.kind === 'stone').length;
const kindOf = (s: SimState, id: string) => s.objects.find((o) => o.id === id)!.kind;

test('хлопки: 15 узоров дороги, в каждом две длинные ноты; первая нота готова сразу', () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 15; seed++) {
    const p = clapPattern(seed);
    assert.equal(p.length, CLAP_ROAD);
    assert.equal([...p].filter((c) => c === '—').length, CLAP_LONGS);
    seen.add(p);
    const g = clapRoad(seed);
    assert.equal(notes(g).map((o) => (o.kind === 'long' ? '—' : '.')).join(''), p);
    assert.deepEqual(notes(g).map((o) => o.vars?.light ?? 0), [1, 0, 0, 0, 0, 0]);
  }
  assert.equal(seen.size, 15);
  assert.ok(JSON.stringify(clapRoad()).length < 4096);
});

test('хлопки: засчитывается только хлопок в такт и только один на удар; следующая нота ждёт свою очередь', () => {
  const g = clapRoad(14); // ....—— : первые четыре ноты короткие
  const [n1, n2] = notes(g);
  // Мимо такта — ничего.
  let s = until(g, startState(g), CLAP_WINDOW + 2);
  s = tap(g, s, cellOf(g, n1));
  assert.equal(kindOf(s, n1.id), 'note');
  // В такт — камень.
  s = until(g, s, 0);
  s = tap(g, s, cellOf(g, n1));
  assert.equal(kindOf(s, n1.id), 'stone');
  // Второй хлопок в тот же удар не считается, даже в окне.
  assert.ok((s.objects[s.heroIndex].vars.heat ?? 0) < CLAP_WINDOW);
  s = tap(g, s, cellOf(g, n2));
  assert.equal(kindOf(s, n2.id), 'note');
  // Следующий удар — можно.
  s = until(g, s, 0);
  s = tap(g, s, cellOf(g, n2));
  assert.equal(kindOf(s, n2.id), 'stone');
  // Нельзя перепрыгнуть: третья нота готова, четвёртая — ещё нет.
  const n4 = notes(g)[3];
  s = until(g, s, 0);
  s = tap(g, s, cellOf(g, n4));
  assert.equal(kindOf(s, n4.id), 'note');
});

test('хлопки: длинная нота — два удара подряд; пропуск удара или хлопок мимо такта её сбивает', () => {
  const g = clapRoad(0); // ——.... : первая нота длинная
  const long = notes(g)[0];
  const count = (s: SimState) => s.objects.find((o) => o.id === long.id)!.vars.count ?? 0;
  // Хлоп — пропуск удара — хлоп: сбилась, камня нет.
  let s = tap(g, until(g, startState(g), 0), cellOf(g, long));
  assert.equal(count(s), 1);
  s = until(g, wait(g, s, 1), 0);
  s = until(g, wait(g, s, 1), 0);
  s = tap(g, s, cellOf(g, long));
  assert.equal(kindOf(s, long.id), 'long', 'пропущенный удар сбил ноту');
  // Хлоп — хлоп мимо такта: сбилась.
  s = until(g, wait(g, s, 1), CLAP_WINDOW + 1);
  s = tap(g, s, cellOf(g, long));
  assert.equal(count(s), 0);
  // Хлоп — хлоп на соседних ударах: камень.
  s = tap(g, until(g, s, 0), cellOf(g, long));
  s = tap(g, until(g, wait(g, s, 1), 0), cellOf(g, long));
  assert.equal(kindOf(s, long.id), 'stone');
});

test('хлопки: все узоры доказаны прогоном, идеальная игра — ровно столько ударов, сколько долей в ритме', () => {
  for (let seed = 0; seed < 15; seed++) {
    const g = clapRoad(seed);
    const c = certifyV6(g);
    assert.ok(c && replayWins(g, c), 'seed ' + seed);
    // 6 нот, 2 длинные: 8 ударов; победа на первом такте восьмого удара.
    assert.equal(c.ticks, (CLAP_ROAD + CLAP_LONGS - 1) * CLAP_BEAT + 1, 'seed ' + seed);
  }
  // Проиграть нельзя: после любых случайных касаний и пауз план из этого состояния выигрывает.
  const g = clapRoad(9);
  const cells = notes(g).map((o) => cellOf(g, o));
  let x = 77;
  for (let trial = 0; trial < 30; trial++) {
    let s = startState(g);
    for (let i = 0; i < 30 && !s.won; i++) {
      x = (x * 1103515245 + 12345) % 2 ** 31;
      s = x % 3 === 0 ? wait(g, s, x % 7) : tap(g, s, cells[x % cells.length]);
    }
    if (s.won) continue;
    assert.ok(planClaps(g, s), 'план из середины игры, попытка ' + trial);
  }
});

test('хлопки: правка «Пусть хлопок отзывается эхом» — один хлопок строит все короткие ноты до длинной', () => {
  for (const seed of [0, 7, 14]) {
    const g = clapRoad(seed);
    const before = JSON.stringify(g);
    const d = dialogEdit(g, 'Пусть хлопок отзывается эхом, оставь дорогу', randomUUID());
    assert.equal(d.kind, 'changed');
    if (d.kind !== 'changed') return;
    assert.equal(JSON.stringify(g), before, 'прежняя версия не меняется');
    assert.deepEqual(d.game.world, g.world);
    assert.ok(certifyV6(d.game)!.ticks < certifyV6(g)!.ticks);
    assert.ok(editDifference(g, d.game), 'сервер находит различие');
    // Один хлопок на первом ударе: прежде — не больше одного камня, теперь — все короткие ноты подряд от начала.
    const first = notes(g)[0];
    const once = (v: GameV6) => stones(wait(v, tap(v, startState(v), cellOf(v, first)), 8));
    const lead = clapPattern(seed).indexOf('—');
    assert.equal(once(g), first.kind === 'note' ? 1 : 0);
    assert.equal(once(d.game), first.kind === 'note' ? lead : 0);
  }
  assert.equal(dialogEdit(clapRoad(), 'Пусть хлопок отзывается эхом', null).kind, 'changed');
  const unknown = dialogEdit(clapRoad(), 'сделай красивее', null);
  assert.deepEqual(unknown.kind === 'unknown' && unknown.options, ['Пусть хлопок отзывается эхом']);
  assert.equal(dialogEdit(cloudMail(), 'Пусть хлопок отзывается эхом', null).kind, 'unknown');
});

test('хлопки: другая игра; фразы ребёнка → v6-claps, детектив, почта и остров не перехватываются', () => {
  const c = featuresOf(clapRoad())!;
  for (const other of [cloudMail(), beeGarden(), rainbowThief()]) assert.ok(isAnotherVariant(c, featuresOf(other)!));
  for (const text of ['Построй дорогу из моих хлопков', 'хочу играть на барабане', 'дракон прыгает в такт', 'повтори мой ритм']) {
    const r = studioIntent(text);
    assert.equal(r.outcome === 'exact' && r.mechanic, 'v6-claps', text);
  }
  for (const text of ['кто украл торт? найди по уликам', 'Сделай почту между облаками', 'хочу найти малыша на острове по голосу', 'хочу игру про коробки']) {
    assert.notEqual((studioIntent(text) as { mechanic?: string }).mechanic, 'v6-claps', text);
  }
  assert.ok(registry().some((r) => r.id === 'v6-claps' && r.edits.includes('claps-echo')));
  assert.equal(createV6('v6-claps', 3)?.presentation.title, 'Дорога из хлопков');
});

test('хлопки: сохраняется только доказанной; без хлопка решения нет', () => {
  const store = openStore(':memory:');
  try {
    const { session } = store.createSession('Тихий Ёжик 7', 60_000);
    assert.equal(store.saveV6(session.id, clapRoad(4), null, randomUUID()).proof.check, 'trajectory');
    const g = clapRoad(4);
    const stuck = { ...g, rules: g.rules.filter((r) => r.id !== 'clap') };
    assert.throws(() => store.saveV6(session.id, stuck as GameV6, null, randomUUID()));
    assert.equal(run(stuck as GameV6, [], 200).state.won, false);
  } finally {
    store.close();
  }
});
