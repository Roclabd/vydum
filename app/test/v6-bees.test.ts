import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createV6 } from '../src/server/http.ts';
import {
  BEE_CYCLE, BEE_DAY, BEE_GOAL, BEE_MAPS, BEE_SEEDS, beeGarden, certifyV6, cloudGarden, cloudMail, dialogEdit, editDifference,
  featuresOf, isAnotherVariant, planBees, registry, replayWins, run, shyMeadow, startState, tick, validateV6, type GameV6, type SimState,
} from '../src/shared/v6/index.ts';
import { studioIntent } from '../src/shared/v6/intent.ts';

const cellOf = (g: GameV6, o: { x: number; y: number }) => o.y * g.world.w + o.x;
const tap = (g: GameV6, s: SimState, cell: number) => tick(g, tick(g, s, { cell, down: true }).state, { cell, down: false }).state;
const wait = (g: GameV6, s: SimState, n: number) => { for (let i = 0; i < n && !s.won; i++) s = tick(g, s, { cell: null, down: false }).state; return s; };
const near4 = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
const byId = (s: SimState, id: string) => s.objects.find((o) => o.id === id)!;
const hiveBeds = (g: GameV6) => g.world.objects.filter((o) => o.kind === 'soil' && g.world.objects.some((h) => h.kind === 'hive' && near4(h, o)));

test('сад: три карты; дикий цветок стоит у грядок с ульем, но сам к улью не примыкает; семечек меньше цели', () => {
  assert.equal(new Set([0, 1, 2].map((seed) => JSON.stringify(beeGarden(seed).world))).size, BEE_MAPS.length);
  assert.ok(BEE_SEEDS < BEE_GOAL);
  for (let seed = 0; seed < BEE_MAPS.length; seed++) {
    const g = beeGarden(seed);
    const wild = g.world.objects.find((o) => o.id === 'wild')!;
    assert.equal(wild.kind, 'flower');
    assert.ok(!g.world.objects.some((h) => h.kind === 'hive' && near4(h, wild)));
    assert.ok(hiveBeds(g).filter((b) => near4(b, wild)).length >= 2, 'вокруг дикого цветка можно посадить хотя бы два цветка у ульев');
    assert.ok(hiveBeds(g).length >= BEE_GOAL);
    assert.ok(JSON.stringify(g).length < 4096);
  }
});

test('сад: ростки растут и пчёлы летают только днём; цветок без улья рядом не меняет цвет', () => {
  const g = beeGarden(0);
  const bed = hiveBeds(g)[0];
  let s = tap(g, startState(g), cellOf(g, bed));
  assert.equal(byId(s, bed.id).kind, 'bud');
  // Ночь: дождаться начала ночи и посадить второй росток — до рассвета он не растёт.
  s = wait(g, s, BEE_DAY - s.tick + 1);
  const night = hiveBeds(g)[1];
  s = tap(g, s, cellOf(g, night));
  const grow = byId(s, night.id).vars.grow ?? 0;
  s = wait(g, s, BEE_CYCLE - s.tick - 1);
  assert.equal(byId(s, night.id).vars.grow ?? 0, grow, 'ночью рост стоит');
  assert.equal(byId(s, bed.id).kind, 'flower', 'за первый день росток вырос в цветок');
  const pollen = byId(s, bed.id).vars.sound ?? 0;
  assert.equal(pollen, 1, 'пчёлы успели прилететь один раз до ночи');
  // Рассвет: пчёлы снова летят, цветок меняет цвет; ночной росток снова растёт.
  s = wait(g, s, 12);
  assert.equal(byId(s, bed.id).kind, 'bloom', 'утром пчёлы прилетели ещё раз — цветок поменял цвет');
  assert.ok((byId(s, night.id).vars.grow ?? 0) > grow, 'днём росток растёт');
  // Цветок вдали от ульев: сколько ни жди — цвет прежний.
  const far = g.world.objects.find((o) => o.kind === 'soil' && !hiveBeds(g).includes(o) && !near4(o, g.world.objects.find((w) => w.id === 'wild')!))!;
  let t = tap(g, startState(g), cellOf(g, far));
  t = wait(g, t, 3 * BEE_CYCLE);
  assert.equal(byId(t, far.id).kind, 'flower');
});

test('сад: все карты доказаны прогоном; после случайных касаний решение есть (выкопать и пересадить)', () => {
  for (let seed = 0; seed < 6; seed++) {
    const g = beeGarden(seed);
    const c = certifyV6(g);
    assert.ok(c && replayWins(g, c), 'seed ' + seed);
  }
  const g = beeGarden(1);
  const cells = g.world.objects.filter((o) => o.kind !== 'hero').map((o) => cellOf(g, o));
  let x = 2024;
  for (let trial = 0; trial < 30; trial++) {
    let s = startState(g);
    for (let i = 0; i < 25 && !s.won; i++) {
      x = (x * 1103515245 + 12345) % 2 ** 31;
      s = x % 4 === 0 ? wait(g, s, 7) : tap(g, s, cells[x % cells.length]);
    }
    if (s.won) continue;
    assert.ok(planBees(g, s), 'план из середины игры, попытка ' + trial);
  }
});

test('сад: правка «Пусть цветные цветы зовут пчёл к соседям» — окружённый посадками дикий цветок расцветает сам', () => {
  for (let seed = 0; seed < BEE_MAPS.length; seed++) {
    const g = beeGarden(seed);
    const before = JSON.stringify(g);
    const d = dialogEdit(g, 'Пусть цветные цветы зовут пчёл к соседям, оставь ульи', randomUUID());
    assert.equal(d.kind, 'changed');
    if (d.kind !== 'changed') return;
    assert.equal(JSON.stringify(g), before, 'прежняя версия не меняется');
    assert.deepEqual(d.game.world, g.world);
    assert.ok(d.kept.includes('hive'));
    assert.ok(certifyV6(d.game));
    const diff = editDifference(g, d.game);
    assert.ok(diff && diff.after.includes('won') && !diff.before.includes('won'),
      'путь новой версии в прежней не выигрывает');
    // Тот же путь руками: три семечка вокруг дикого цветка, ждать двое суток. Прежде — три цветных, теперь — четыре.
    const wild = g.world.objects.find((o) => o.id === 'wild')!;
    const beds = hiveBeds(g).filter((b) => near4(b, wild)).slice(0, BEE_SEEDS);
    const rest = hiveBeds(g).filter((b) => !beds.includes(b)).slice(0, BEE_SEEDS - beds.length);
    const play = (v: GameV6) => {
      let s = startState(v);
      for (const b of [...beds, ...rest]) s = tap(v, s, cellOf(v, b));
      return wait(v, s, 2 * BEE_CYCLE);
    };
    const old = play(g), now = play(d.game);
    assert.equal(byId(old, 'wild').kind, 'flower');
    assert.equal(old.won, false);
    assert.equal(byId(now, 'wild').kind, 'bloom');
    assert.equal(now.won, true);
  }
  const unknown = dialogEdit(beeGarden(), 'сделай красивее', null);
  assert.deepEqual(unknown.kind === 'unknown' && unknown.options, ['Пусть цветные цветы зовут пчёл к соседям']);
  assert.equal(dialogEdit(cloudGarden(), 'Пусть цветные цветы зовут пчёл к соседям', null).kind, 'unknown');
});

test('сад: другая игра; фразы ребёнка → v6-bees, облачко и почта не перехватываются', () => {
  const b = featuresOf(beeGarden())!;
  for (const other of [cloudGarden(), cloudMail(), shyMeadow()]) assert.ok(isAnotherVariant(b, featuresOf(other)!));
  for (const text of ['Когда прилетают пчёлы, сад меняет цвет', 'хочу игру про пчёл', 'дракон и улей', 'шмели опыляют цветы']) {
    const r = studioIntent(text);
    assert.equal(r.outcome === 'exact' && r.mechanic, 'v6-bees', text);
  }
  for (const text of ['Я облачко. Поливаю цветы, но если долго стою на месте, получается озеро', 'Сделай почту между облаками', 'хочу игру про цветы', 'кто украл торт? найди по уликам', 'хочу гулять по улице']) {
    assert.notEqual((studioIntent(text) as { mechanic?: string }).mechanic, 'v6-bees', text);
  }
  assert.ok(registry().some((r) => r.id === 'v6-bees' && r.edits.includes('bees-spread')));
  assert.equal(createV6('v6-bees', 2)?.presentation.title, 'Пчёлы и сад');
});

test('сад: сохраняется только доказанной; без пчёл решения нет; часы не замыкают цепочку', () => {
  const store = openStore(':memory:');
  try {
    const { session } = store.createSession('Тихий Ёжик 7', 60_000);
    assert.equal(store.saveV6(session.id, beeGarden(2), null, randomUUID()).proof.check, 'trajectory');
    const g = beeGarden(2);
    const stuck = { ...g, rules: g.rules.filter((r) => r.id !== 'bees') };
    assert.throws(() => store.saveV6(session.id, stuck as GameV6, null, randomUUID()));
    assert.equal(run(stuck as GameV6, [], 200).state.won, false);
  } finally {
    store.close();
  }
  // Часы идут по кругу: за трое суток heat не выходит за длину суток.
  const g = beeGarden(0);
  let s = startState(g);
  for (let i = 0; i < 3 * BEE_CYCLE; i++) {
    s = tick(g, s, { cell: null, down: false }).state;
    assert.ok((s.objects[s.heroIndex].vars.heat ?? 0) < BEE_CYCLE);
  }
  assert.ok(validateV6(g));
});
