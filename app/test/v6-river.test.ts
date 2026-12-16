import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import {
  RIVER_DITCHES, certifyV6, cloudGarden, dialogEdit, editDifference, featuresOf, isAnotherVariant, outcome, planRiver,
  replayWins, riverMills, run, startState, toTrajectory, validateV6, type GameV6,
} from '../src/shared/v6/index.ts';
import { archipelago } from '../src/shared/v6/island.ts';
import { studioIntent } from '../src/shared/v6/intent.ts';

/** Независимая от планировщика проверка: соединяет ли набор вскопанных клеток родник с обеими мельницами. */
function connects(g: GameV6, dug: Set<number>): boolean {
  const { w } = g.world;
  const kind = new Map(g.world.objects.filter((o) => o.kind !== 'hero').map((o) => [o.y * w + o.x, o.kind]));
  const spring = [...kind].find(([, k]) => k === 'stream')![0];
  const near = (c: number) => [c - w, c + w, ...(c % w ? [c - 1] : []), ...(c % w < w - 1 ? [c + 1] : [])];
  const wet = new Set([spring]);
  const queue = [spring];
  while (queue.length) for (const n of near(queue.shift()!)) if (dug.has(n) && !wet.has(n)) { wet.add(n); queue.push(n); }
  return [...kind].filter(([, k]) => k === 'mill').every(([m]) => near(m).some((n) => wet.has(n)));
}
function* subsets<T>(xs: T[], k: number, from = 0, acc: T[] = []): Generator<T[]> {
  if (acc.length === k) { yield acc; return; }
  for (let i = from; i < xs.length; i++) yield* subsets(xs, k, i + 1, [...acc, xs[i]]);
}

test('река в гору: запас канав ровно на одну магистраль — пять не хватает (перебор), шесть хватает', () => {
  const g = riverMills();
  const soil = g.world.objects.filter((o) => o.kind === 'soil').map((o) => o.y * g.world.w + o.x);
  for (const s of subsets(soil, RIVER_DITCHES - 1)) assert.ok(!connects(g, new Set(s)), 'пяти канав хватило: ' + s);
  let six = 0;
  for (const s of subsets(soil, RIVER_DITCHES)) if (connects(g, new Set(s))) six++;
  assert.ok(six > 0);
  // Две отдельные ветки от родника к каждой мельнице — это семь канав, не влезает: решать приходится маршрутом.
  const c = certifyV6(g)!;
  assert.ok(c && replayWins(g, c));
  assert.equal(c.trajectory.filter((m) => m.ticks < 0).length, RIVER_DITCHES);
  assert.ok(connects(g, new Set(c.trajectory.filter((m) => m.ticks < 0).map((m) => m.cell))));
  const tight = validateV6({ ...g, rules: g.rules.map((r) => (r.id === 'dig' ? { ...r, if: [{ of: 'hero' as const, var: 'count' as const, op: '<' as const, value: RIVER_DITCHES - 1 }] } : r)) });
  assert.equal(planRiver(tight) && certifyV6(tight), undefined, 'с пятью канавами игра не сертифицируется');
  assert.ok(JSON.stringify(g).length < 4096, 'влезает в хранилище');
});

test('река в гору: вода идёт по канаве вверх; канаву можно закопать и вернуть в запас', () => {
  const g = riverMills();
  const { w } = g.world;
  const cell = (x: number, y: number) => y * w + x;
  const tap = (c: number, t: number) => [{ from: t, cell: c, down: true }, { from: t + 1, cell: c, down: false }];
  // Вскопать над родником (2,2): вода заходит в канаву (это выше родника).
  let r = run(g, tap(cell(2, 2), 0), 4);
  assert.equal(r.state.objects.find((o) => o.x === 2 && o.y === 2 && o.kind !== 'hero')!.kind, 'stream');
  // Сухая канава в стороне закапывается обратно, запас возвращается.
  r = run(g, [...tap(cell(0, 3), 0), ...tap(cell(0, 3), 3)], 6);
  assert.equal(r.state.objects.find((o) => o.x === 0 && o.y === 3 && o.kind !== 'hero')!.kind, 'soil');
  assert.equal(r.state.objects[r.state.heroIndex].vars.count ?? 0, 0);
  // Седьмая канава не копается.
  const lands = [cell(1, 0), cell(3, 0), cell(0, 1), cell(1, 1), cell(3, 1), cell(4, 1), cell(0, 3)];
  assert.ok(lands.every((c) => g.world.objects.some((o) => o.kind === 'soil' && o.y * w + o.x === c)), 'семь клеток земли');
  const s = run(g, lands.flatMap((c, i) => tap(c, i * 3)), 24).state;
  assert.equal(s.objects.filter((o) => o.kind === 'ditch').length, RIVER_DITCHES, 'седьмая канава не вскопана');
  assert.equal(s.objects.find((o) => o.x === 0 && o.y === 3 && o.kind !== 'hero')!.kind, 'soil');
});

test('река в гору: правка «Пусть вода размывает камни» — новая версия, тот же жест даёт другой итог, обе проходимы', () => {
  const g = riverMills();
  const before = JSON.stringify(g);
  const d = dialogEdit(g, 'Пусть вода размывает камни', randomUUID());
  assert.equal(d.kind, 'changed');
  if (d.kind !== 'changed') return;
  assert.equal(JSON.stringify(g), before, 'прежняя версия не меняется');
  assert.deepEqual(d.game.world, g.world, 'мир тот же');
  const diff = editDifference(g, d.game)!;
  assert.ok(diff, 'правка меняет итог жеста');
  assert.notEqual(diff.before, diff.after);
  assert.ok(certifyV6(d.game));
  // Неизвестная правка реки — список того, что можно сказать.
  const unknown = dialogEdit(g, 'сделай красивее', null);
  assert.deepEqual(unknown.kind === 'unknown' && unknown.options, ['Пусть вода размывает камни']);
});

test('река в гору: другая игра, а не перекраска; фраза ребёнка → v6-river, «про реку» — по-прежнему вопрос', () => {
  const river = featuresOf(riverMills())!;
  assert.ok(isAnotherVariant(river, featuresOf(cloudGarden())!));
  assert.ok(isAnotherVariant(river, featuresOf(archipelago('race'))!));
  for (const text of ['Я дракон, хочу, чтобы река текла в гору', 'хочу чтоб вода текла вверх и крутила мельницы', 'дракон роет канавы к мельнице']) {
    const r = studioIntent(text);
    assert.equal(r.outcome === 'exact' && r.mechanic, 'v6-river', text);
  }
  assert.equal(studioIntent('хочу игру про реку').outcome, 'clarify');
  assert.notEqual((studioIntent('я плыву по реке') as { mechanic?: string }).mechanic, 'v6-river');
});

test('река в гору: сохраняется только доказанной, реестр учитывает сочетание', () => {
  const store = openStore(':memory:');
  try {
    const { session } = store.createSession('Тихий Ёжик 7', 60_000);
    const saved = store.saveV6(session.id, riverMills(), null, randomUUID());
    assert.equal(saved.proof.check, 'trajectory');
    const stuckGame = validateV6({ ...riverMills(), rules: riverMills().rules.filter((r) => r.id !== 'flow') });
    assert.throws(() => store.saveV6(session.id, stuckGame, null, randomUUID()), /без решения/);
    assert.equal(outcome(startState(stuckGame)).includes('wheel'), false);
    assert.ok(toTrajectory([{ cell: 0, ticks: -1 }]).length === 2);
  } finally {
    store.close();
  }
});
