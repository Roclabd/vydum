import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import {
  DETECTIVE_EVIDENCE, DETECTIVE_TRAITS, certifyV6, dialogEdit, editDifference, featuresOf, isAnotherVariant, rainbowThief,
  replayWins, riverMills, run, shyMeadow, type GameV6,
} from '../src/shared/v6/index.ts';
import { studioIntent } from '../src/shared/v6/intent.ts';

const cellOf = (g: GameV6, o: { x: number; y: number }) => o.y * g.world.w + o.x;
const taps = (cells: number[]) => cells.flatMap((c, i) => [{ from: i * 2, cell: c, down: true }, { from: i * 2 + 1, cell: c, down: false }]);
const play = (g: GameV6, cells: number[]) => run(g, taps(cells), cells.length * 2 + 2).state;
const tracks = (g: GameV6) => g.world.objects.filter((o) => o.kind === 'track');
const suspects = (g: GameV6) => g.world.objects.filter((o) => o.kind === 'suspect');
const culprit = (g: GameV6) => suspects(g).find((o) => o.vars?.heat === 1)!;

function* permutations<T>(xs: T[]): Generator<T[]> {
  if (xs.length <= 1) { yield xs; return; }
  for (let i = 0; i < xs.length; i++) for (const p of permutations([...xs.slice(0, i), ...xs.slice(i + 1)])) yield [xs[i], ...p];
}

test('детектив: у виновника все приметы, у каждого невиновного не хватает хотя бы одной; разные seed — разные загадки', () => {
  const layouts = new Set<string>();
  for (let seed = 0; seed < 18; seed++) {
    const g = rainbowThief(seed);
    const c = culprit(g);
    assert.equal(suspects(g).filter((o) => o.vars?.heat === 1).length, 1);
    assert.ok(DETECTIVE_TRAITS.every((t) => c.vars?.[t] === 1));
    for (const s of suspects(g)) if (s !== c) assert.ok(DETECTIVE_TRAITS.some((t) => !s.vars?.[t]));
    // Каждый след — ровно одна примета, все три приметы на поле.
    assert.deepEqual(tracks(g).map((k) => DETECTIVE_TRAITS.filter((t) => k.vars?.[t]).length), [1, 1, 1]);
    layouts.add(JSON.stringify(g.world.objects));
  }
  assert.equal(layouts.size, 18);
  assert.ok(JSON.stringify(rainbowThief()).length < 4096);
});

test('детектив: догадку можно проверить двумя разными парами улик; одной улики мало, чтобы указывать', () => {
  for (let seed = 0; seed < 18; seed++) {
    const g = rainbowThief(seed);
    const ks = tracks(g);
    let isolating = 0;
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
      const s = play(g, [cellOf(g, ks[i]), cellOf(g, ks[j])]);
      const left = s.objects.filter((o) => o.kind === 'suspect');
      if (left.length === 1) {
        isolating++;
        assert.equal(left[0].id, culprit(g).id, 'остаётся только виновник');
      }
    }
    assert.equal(isolating, 2, 'ровно две пары улик указывают на виновника (seed ' + seed + ')');
    // С одной уликой указать нельзя: касание подозреваемого ничего не меняет.
    const one = play(g, [cellOf(g, ks[0]), cellOf(g, culprit(g))]);
    assert.equal(one.objects.find((o) => o.id === culprit(g).id)!.kind, 'suspect');
    assert.equal(one.won, false);
    // Все три улики — остаётся только виновник.
    const all = play(g, ks.map((k) => cellOf(g, k)));
    assert.deepEqual(all.objects.filter((o) => o.kind === 'suspect').map((o) => o.id), [culprit(g).id]);
  }
});

test('детектив: невиновный при вопросе показывает алиби, виновник — признаётся; тупика нет при любом порядке касаний', () => {
  const g = rainbowThief(4);
  const cells = [...tracks(g), ...suspects(g)].map((o) => cellOf(g, o));
  let checked = 0;
  for (const order of permutations(cells)) {
    // Любой порядок касаний всех шести объектов, затем — ещё раз все следы и виновник: игра обязана быть выиграна.
    const s = play(g, [...order, ...tracks(g).map((k) => cellOf(g, k)), cellOf(g, culprit(g))]);
    assert.ok(s.won, 'порядок ' + order.join(','));
    assert.ok(!s.objects.some((o) => o.id === culprit(g).id && o.kind === 'alibi'), 'виновник никогда не получает алиби');
    checked++;
  }
  assert.equal(checked, 720);
  const c = certifyV6(g)!;
  assert.ok(c && replayWins(g, c));
});

test('детектив: правка «Пусть виноватый сам признаётся» — те же две улики, раньше загадка не решена, теперь решена', () => {
  for (const seed of [0, 7, 13]) {
    const g = rainbowThief(seed);
    const before = JSON.stringify(g);
    const d = dialogEdit(g, 'Пусть виноватый сам признаётся', randomUUID());
    assert.equal(d.kind, 'changed');
    if (d.kind !== 'changed') return;
    assert.equal(JSON.stringify(g), before, 'прежняя версия не меняется');
    assert.deepEqual(d.game.world, g.world);
    assert.ok(certifyV6(d.game));
    assert.ok(editDifference(g, d.game), 'сервер находит различие');
    // Пара улик, которая не отделяет виновника: в прежней версии — двое под подозрением, в новой виновник вышел сам.
    const ks = tracks(g);
    const pairs = [[0, 1], [0, 2], [1, 2]].map(([i, j]) => [cellOf(g, ks[i]), cellOf(g, ks[j])]);
    const vague = pairs.find((p) => play(g, p).objects.filter((o) => o.kind === 'suspect').length === 2)!;
    assert.ok(vague);
    assert.equal(play(g, vague).won, false);
    assert.equal(play(d.game, vague).won, true);
  }
  const unknown = dialogEdit(rainbowThief(), 'сделай красивее', null);
  assert.deepEqual(unknown.kind === 'unknown' && unknown.options, ['Пусть виноватый сам признаётся']);
  assert.equal(DETECTIVE_EVIDENCE, 2);
});

test('детектив: другая игра; фразы ребёнка → v6-detective, «иди по следам» и прятки не перехватываются', () => {
  const d = featuresOf(rainbowThief())!;
  assert.ok(isAnotherVariant(d, featuresOf(shyMeadow())!));
  assert.ok(isAnotherVariant(d, featuresOf(riverMills())!));
  for (const text of ['Узнай по следам, кто съел радугу', 'хочу быть детективом', 'кто украл торт? найди по уликам', 'угадай кто съел печенье']) {
    const r = studioIntent(text);
    assert.equal(r.outcome === 'exact' && r.mechanic, 'v6-detective', text);
  }
  for (const text of ['Застенчивый зверёк выходит, когда я отхожу', 'лиса идёт по следам зайца', 'кот ловит мышку']) {
    assert.notEqual((studioIntent(text) as { mechanic?: string }).mechanic, 'v6-detective', text);
  }
});

test('детектив: сохраняется только доказанной; без правила «указать» решения нет', () => {
  const store = openStore(':memory:');
  try {
    const { session } = store.createSession('Тихий Ёжик 7', 60_000);
    assert.equal(store.saveV6(session.id, rainbowThief(3), null, randomUUID()).proof.check, 'trajectory');
    const g = rainbowThief(3);
    const stuck = { ...g, rules: g.rules.filter((r) => r.id !== 'accuse') };
    assert.throws(() => store.saveV6(session.id, stuck as GameV6, null, randomUUID()));
  } finally {
    store.close();
  }
});
