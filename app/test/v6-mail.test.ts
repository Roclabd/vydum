import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createV6 } from '../src/server/http.ts';
import {
  MAIL_BAG, MAIL_FULL, MAIL_NEEDS, MAIL_QUEUE, certifyV6, cloudGarden, cloudMail, dialogEdit, editDifference, featuresOf,
  isAnotherVariant, planMail, rainbowThief, registry, replayWins, run, shyMeadow, startState, tick, type GameV6, type SimState,
} from '../src/shared/v6/index.ts';
import { studioIntent } from '../src/shared/v6/intent.ts';

const cellOf = (g: GameV6, o: { x: number; y: number }) => o.y * g.world.w + o.x;
const tap = (g: GameV6, s: SimState, cell: number) => tick(g, tick(g, s, { cell, down: true }).state, { cell, down: false }).state;
const wait = (g: GameV6, s: SimState, n: number) => { for (let i = 0; i < n; i++) s = tick(g, s, { cell: null, down: false }).state; return s; };
const post = (s: SimState) => s.objects.find((o) => o.kind === 'post')!;
const bag = (s: SimState) => s.objects[s.heroIndex].vars.count ?? 0;

test('почта: адресаты ждут разное число писем, бумаги ровно на всех; разные seed — разные просьбы', () => {
  const layouts = new Set<string>();
  for (let seed = 0; seed < 24; seed++) {
    const g = cloudMail(seed);
    const boxes = g.world.objects.filter((o) => o.kind === 'mailbox');
    const needs = boxes.map((b) => MAIL_FULL - (b.vars?.light ?? 0));
    assert.deepEqual([...needs].sort(), [...MAIL_NEEDS].sort());
    assert.equal(g.world.objects.find((o) => o.kind === 'post')!.vars?.water, needs.reduce((a, b) => a + b, 0));
    layouts.add(needs.join(''));
  }
  assert.equal(layouts.size, 12, 'все различимые перестановки просьб 1, 2, 2, 3');
  assert.ok(JSON.stringify(cloudMail()).length < 4096);
});

test('почта: очередь не длиннее трёх, в сумке два письма, бумага не тратится впустую', () => {
  const g = cloudMail(3);
  let s = wait(g, startState(g), 60);
  assert.equal(post(s).vars.count, MAIL_QUEUE, 'очередь ждёт дракона и не растёт');
  const paper = post(s).vars.water!;
  for (let i = 0; i < 4; i++) s = tap(g, s, cellOf(g, post(s)));
  assert.equal(bag(s), MAIL_BAG, 'больше двух писем не взять');
  // Отдаём всё облаку, которое ждёт одно письмо: второе остаётся в сумке.
  const one = g.world.objects.find((o) => o.kind === 'mailbox' && o.vars?.light === MAIL_FULL - 1)!;
  s = tap(g, s, cellOf(g, one));
  s = tap(g, s, cellOf(g, one));
  assert.equal(s.objects.find((o) => o.id === one.id)!.kind, 'delivered');
  assert.equal(bag(s), 1, 'загоревшееся облако лишнего письма не берёт');
  assert.ok(post(s).vars.water! <= paper);
});

test('почта: все 24 расклада доказаны прогоном; после любых случайных касаний решение есть', () => {
  for (let seed = 0; seed < 24; seed++) {
    const g = cloudMail(seed);
    const c = certifyV6(g);
    assert.ok(c && replayWins(g, c), 'seed ' + seed);
  }
  // Тупика нет: 40 случайных касаний и пауз (детерминированный генератор), затем план из этого состояния выигрывает.
  const g = cloudMail(7);
  const cells = g.world.objects.filter((o) => o.kind !== 'hero').map((o) => cellOf(g, o));
  let x = 12345;
  for (let trial = 0; trial < 30; trial++) {
    let s = startState(g);
    for (let i = 0; i < 40 && !s.won; i++) {
      x = (x * 1103515245 + 12345) % 2 ** 31;
      s = x % 5 === 0 ? wait(g, s, 3) : tap(g, s, cells[x % cells.length]);
    }
    if (s.won) continue;
    const plan = planMail(g, s);
    assert.ok(plan, 'план из середины игры, попытка ' + trial);
  }
});

test('почта: правка «Пусть облака передают письма дальше» — тот же путь, соседнее облако загорается раньше', () => {
  for (const seed of [0, 9, 17]) {
    const g = cloudMail(seed);
    const before = JSON.stringify(g);
    const d = dialogEdit(g, 'Пусть облака передают письма дальше, оставь облака', randomUUID());
    assert.equal(d.kind, 'changed');
    if (d.kind !== 'changed') return;
    assert.equal(JSON.stringify(g), before, 'прежняя версия не меняется');
    assert.deepEqual(d.game.world, g.world);
    assert.ok(d.kept.includes('mailbox') && d.kept.includes('post'));
    assert.ok(certifyV6(d.game));
    assert.ok(editDifference(g, d.game), 'сервер находит различие');
    // Тот же жест: зажечь облако из пары. В прежней версии сосед ждёт столько же, в новой — на письмо меньше.
    const boxes = g.world.objects.filter((o) => o.kind === 'mailbox');
    const first = boxes[0], second = boxes[1];
    assert.equal(Math.abs(first.x - second.x) + Math.abs(first.y - second.y), 1, 'адресаты стоят парами');
    const need = MAIL_FULL - (first.vars?.light ?? 0);
    const play = (v: GameV6) => {
      let s = startState(v);
      for (let i = 0; i < need; i++) { s = wait(v, s, 10); s = tap(v, s, cellOf(v, post(s))); s = tap(v, s, cellOf(v, first)); }
      return wait(v, s, 2).objects.find((o) => o.id === second.id)!;
    };
    assert.equal(play(g).vars.light, second.vars?.light ?? 0);
    assert.equal(play(d.game).vars.light, Math.min(MAIL_FULL, (second.vars?.light ?? 0) + 1));
    // Прежний выигрышный путь в новой версии заканчивается раньше.
    const c = certifyV6(g)!;
    assert.ok(certifyV6(d.game)!.ticks < c.ticks);
  }
  const unknown = dialogEdit(cloudMail(), 'сделай красивее', null);
  assert.deepEqual(unknown.kind === 'unknown' && unknown.options, ['Пусть облака передают письма дальше']);
  // Правка почты к облачку не подходит, и правки облачка к почте — тоже.
  assert.equal(dialogEdit(cloudGarden(), 'Пусть облака передают письма дальше', null).kind, 'unknown');
  assert.equal(dialogEdit(cloudMail(), 'Пусть озёра помогают', null).kind, 'unknown');
});

test('почта: другая игра; фразы ребёнка → v6-mail, облачко и коробки не перехватываются', () => {
  const m = featuresOf(cloudMail())!;
  for (const other of [rainbowThief(), shyMeadow(), cloudGarden()]) assert.ok(isAnotherVariant(m, featuresOf(other)!));
  for (const text of ['Сделай почту между облаками', 'хочу быть почтальоном', 'разносить письма по облакам', 'дракон носит открытки']) {
    const r = studioIntent(text);
    assert.equal(r.outcome === 'exact' && r.mechanic, 'v6-mail', text);
  }
  for (const text of ['Я облачко. Поливаю цветы, но если долго стою на месте, получается озеро', 'хочу игру про коробки', 'Узнай по следам, кто съел радугу']) {
    assert.notEqual((studioIntent(text) as { mechanic?: string }).mechanic, 'v6-mail', text);
  }
  assert.ok(registry().some((r) => r.id === 'v6-mail' && r.edits.includes('mail-relay')));
  assert.equal(createV6('v6-mail', 4)?.presentation.title, 'Почта между облаками');
});

test('почта: сохраняется только доказанной; без печати писем решения нет', () => {
  const store = openStore(':memory:');
  try {
    const { session } = store.createSession('Тихий Ёжик 7', 60_000);
    assert.equal(store.saveV6(session.id, cloudMail(5), null, randomUUID()).proof.check, 'trajectory');
    const g = cloudMail(5);
    const stuck = { ...g, rules: g.rules.filter((r) => r.id !== 'print') };
    assert.throws(() => store.saveV6(session.id, stuck as GameV6, null, randomUUID()));
    assert.equal(run(stuck as GameV6, [], 100).state.won, false);
  } finally {
    store.close();
  }
});
