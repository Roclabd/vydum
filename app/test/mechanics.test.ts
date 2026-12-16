// TIM-150, первый сквозной пример: «дракон-кафе» на общих компонентах, правка «лёд тает на солнце» с сохранением
// карты и прогресса, отмена, перенос на риф и почту, три просьбы про одного дракона без отдельной ветки кода.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CYCLE, ComposeError, DAY, applyEdit, checkComponents, compose, componentsOf, editOf, planFromPhrase, previewEdit, replayWalk, solveWalk,
  type Plan,
} from '../src/shared/mechanics/index.ts';
import { V6Error, cloudMail, featuresOf, linkSignature, run, startState, tick, validateV6, type GameV6, type SimState } from '../src/shared/v6/index.ts';

const CAFE = 'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.';
const MELT = 'Теперь лёд тает, как только на него попадает солнце.';

function planOf(text: string): Plan {
  const r = planFromPhrase(text);
  assert.ok(r.ok, 'фраза не разобрана: ' + text);
  return r.plan;
}
const cafe = () => compose(planOf(CAFE));
const cellOf = (g: GameV6, o: { x: number; y: number }) => o.y * g.world.w + o.x;
const waterCells = (g: GameV6, light: number) => g.world.objects.filter((o) => o.kind === 'water' && (o.vars?.light ?? 0) === light).map((o) => cellOf(g, o));

test('контракт v6.1: пешее перемещение и имена видов только в v6.1, прежние v6.0 не меняются', () => {
  const g = cafe();
  assert.equal(g.revision.engine, 'v6.1');
  assert.ok(g.world.walk);
  assert.throws(() => validateV6({ ...g, revision: { ...g.revision, engine: 'v6.0' } }), (e: unknown) => e instanceof V6Error && e.code === 'engine');
  // Опубликованная игра v6.0 проходит проверку как была и прогоняется прежней симуляцией без ходьбы.
  const old = cloudMail(3);
  assert.equal(old.revision.engine, 'v6.0');
  assert.deepEqual(validateV6(JSON.parse(JSON.stringify(old))), old);
  const s = tick(old, startState(old), { cell: 0, down: false }).state;
  assert.equal(s.hero, 0, 'в v6.0 герой по-прежнему переносится под палец');
  // Шаг объекта без пешего режима — отказ.
  const flock = compose(planOf('Дракон ведёт стаю'));
  assert.throws(() => validateV6({ ...flock, world: { ...flock.world, walk: undefined } }), (e: unknown) => e instanceof V6Error && e.code === 'walk');
});

test('пешее перемещение: шаг раз в every тактов, вода не пускает, твёрдый объект рядом — цель касания', () => {
  const g = cafe();
  const w = g.world.w;
  let s = startState(g);
  const start = s.hero;
  // Палец за ручьём: дракон идёт в обход по суше, а не телепортируется.
  s = tick(g, s, { cell: 1 * w + 9, down: false }).state;
  assert.notEqual(s.hero, 1 * w + 9);
  assert.equal(Math.abs((s.hero % w) - (start % w)) + Math.abs(Math.floor(s.hero / w) - Math.floor(start / w)), 1, 'один шаг за такт');
  const after1 = s.hero;
  s = tick(g, s, { cell: 1 * w + 9, down: false }).state;
  assert.equal(s.hero, after1, 'every = 2: на нечётном такте герой стоит');
  s = tick(g, s, { cell: 1 * w + 9, down: false }).state;
  assert.notEqual(s.hero, after1, 'на следующем чётном — новый шаг');
  for (let i = 0; i < 200; i++) {
    s = tick(g, s, { cell: 1 * w + 9, down: false }).state;
    assert.ok(!waterCells(g, 1).includes(s.hero) && !waterCells(g, 0).includes(s.hero), 'по воде не ходят');
  }
  // Гость — твёрдый: дракон останавливается рядом с ним.
  assert.ok([1 * w + 8, 0 * w + 9, 2 * w + 9, 1 * w + 10].includes(s.hero));
});

test('дракон-кафе: два проходимых маршрута — по льду быстрее (нужна запасная порция), в обход дольше', () => {
  const g = cafe();
  assert.deepEqual(componentsOf(g), ['day-night', 'cook', 'freeze', 'order']);
  const fast = solveWalk(g);
  assert.ok(fast, 'нет победы');
  assert.ok(fast.rules.includes('freeze'), 'быстрый путь — через лёд');
  assert.equal(fast.steps.filter((s) => s.act === 'hold').length, 2, 'одна порция на лёд, вторая гостю');
  const detour = solveWalk(g, { ban: ['freeze'] });
  assert.ok(detour, 'нет обхода');
  assert.ok(!detour.rules.includes('freeze'));
  assert.ok(detour.ticks > fast.ticks, 'обход дольше: ' + detour.ticks + ' > ' + fast.ticks);
  assert.equal(detour.steps.filter((s) => s.act === 'hold').length, 1);
  // Сертификаты — обычные траектории пальца: повтор прогоном, как в браузере.
  assert.ok(replayWalk(g, fast).won);
  assert.ok(replayWalk(g, detour).won);
  assert.ok(run(g, fast.trajectory, fast.ticks + 1).state.won);
});

test('правка «лёд тает на солнце»: карта та же, показ до применения, прежний ход больше не выигрывает, тень и ночь помогают', () => {
  const g = cafe();
  assert.equal(editOf(MELT), 'ice-melts');
  assert.equal(editOf('Пусть дракон станет синим'), undefined);
  const m = applyEdit(g, 'ice-melts', '00000000-0000-4000-8000-000000000001');
  assert.deepEqual(m.world, g.world, 'карта и объекты не меняются');
  assert.deepEqual(m.presentation, g.presentation);
  assert.equal(m.revision.edit, 'ice-melts');
  assert.deepEqual(componentsOf(m), ['day-night', 'cook', 'freeze', 'melt-in-sun', 'order']);

  // Показ до применения: дракон с порцией у ручья на солнце. Днём лёд в новой версии тает, ночью держится.
  const w = g.world.w;
  const sunny = 1 * w + 5, shaded = waterCells(g, 0)[0];
  const ready = (heat: number, near: number): SimState => {
    const s = startState(g);
    const hero = s.objects[s.heroIndex];
    hero.vars = { count: 2, heat };
    const x = (near % w) - 1, y = Math.floor(near / w);
    hero.x = x; hero.y = y; s.hero = y * w + x;
    return s;
  };
  assert.deepEqual(previewEdit(g, m, ready(0, sunny), sunny), { before: 'ice', after: 'water' });
  assert.deepEqual(previewEdit(g, m, ready(DAY + 1, sunny), sunny), { before: 'ice', after: 'ice' }, 'ночью лёд держится');
  assert.deepEqual(previewEdit(g, m, ready(0, shaded), shaded), { before: 'ice', after: 'ice' }, 'в тени лёд держится');

  // Тот же ход, что выигрывал до правки, днём больше не выигрывает.
  const fast = solveWalk(g)!;
  assert.equal(replayWalk(m, fast).won, false);
  // Новая версия проходима: через тень или ночью — решатель находит путь, и он со льдом не на солнце днём.
  const again = solveWalk(m);
  assert.ok(again && replayWalk(m, again).won);
  assert.ok(again.ticks > fast.ticks);
  const detour = solveWalk(m, { ban: ['freeze'] });
  assert.ok(detour && replayWalk(m, detour).won, 'обход по-прежнему работает');
});

test('правка посреди игры сохраняет прогресс, отмена возвращает прежние правила с того же состояния', () => {
  const g = cafe();
  const fast = solveWalk(g)!;
  // Играем до заморозки ручья (порция гостю ещё в руках).
  const freezeAt = run(g, fast.trajectory, fast.ticks).fired.findIndex((f) => f.rule === 'freeze');
  assert.ok(freezeAt >= 0);
  let s = startState(g);
  for (let t = 0; t < fast.ticks; t++) {
    const before = s.objects.filter((o) => o.kind === 'ice').length;
    s = run(g, fast.trajectory, t + 1, s).state;
    if (s.objects.filter((o) => o.kind === 'ice').length > before) break;
  }
  const iceCell = s.objects.findIndex((o) => o.kind === 'ice');
  assert.ok(iceCell >= 0);
  assert.equal(s.objects[s.heroIndex].vars.count, 1, 'вторая порция ещё у дракона');
  const progress = JSON.stringify(s);

  const m = applyEdit(g, 'ice-melts', null);
  // То же состояние подходит новой версии: объекты те же, правила другие. Лёд на солнце днём тает, пока на нём никого.
  let t = s;
  for (let i = 0; i < 12; i++) t = tick(m, t, { cell: null, down: false }).state;
  assert.equal(t.objects[iceCell].kind, 'water', 'лёд растаял');
  assert.equal(t.objects[t.heroIndex].vars.count, 1, 'порция в руках сохранилась');
  assert.equal(JSON.stringify(s), progress, 'исходное состояние не тронуто');
  const cont = solveWalk(m, { from: t });
  assert.ok(cont && replayWalk(m, cont, t).won, 'после правки игру можно доиграть с того же места');

  // Отмена: родительская версия с того же состояния — лёд не тает, прежний ход доигрывается.
  let u = s;
  for (let i = 0; i < 12; i++) u = tick(g, u, { cell: null, down: false }).state;
  assert.equal(u.objects[iceCell].kind, 'ice');
  const rest = solveWalk(g, { from: s });
  assert.ok(rest && replayWalk(g, rest, s).won);
});

test('перенос: спасение рыбок на рифе и почта в облаках — те же компоненты, другие имена, тоже два маршрута', () => {
  const base = cafe();
  for (const text of ['Хочу спасать рыбок на рифе', 'Почта в облаках, я развожу письма']) {
    const g = compose(planOf(text));
    assert.deepEqual(componentsOf(g), componentsOf(base));
    assert.equal(linkSignature(g.rules), linkSignature(base.rules));
    assert.notEqual(g.presentation.title, base.presentation.title);
    assert.notEqual(g.presentation.names?.source, base.presentation.names?.source);
    const fast = solveWalk(g), detour = solveWalk(g, { ban: ['freeze'] });
    assert.ok(fast && detour && fast.ticks < detour.ticks && replayWalk(g, fast).won && replayWalk(g, detour).won);
    // Правка тоже переносится.
    assert.equal(replayWalk(applyEdit(g, 'ice-melts', null), fast).won, false);
  }
});

test('три просьбы про одного дракона в одном мире меняют действия и способ победить', () => {
  const asks = { cook: 'Дракон хочет готовить мороженое', build: 'Дракон хочет строить мосты', herd: 'Дракон хочет вести стаю' };
  const games = Object.fromEntries(Object.entries(asks).map(([k, t]) => [k, compose(planOf(t))])) as Record<keyof typeof asks, GameV6>;
  const ids = Object.values(games).map((g) => g.world.objects.filter((o) => o.kind === 'water' || o.kind === 'shade').map((o) => o.id + o.x + ',' + o.y).join());
  assert.equal(new Set(ids).size, 1, 'один и тот же мир: ручей, тень и островок на тех же местах');
  assert.ok(Object.values(games).every((g) => g.intent.role === 'dragon'));
  const pairs: [GameV6, GameV6][] = [[games.cook, games.build], [games.cook, games.herd], [games.build, games.herd]];
  for (const [a, b] of pairs) {
    const fa = featuresOf(a)!, fb = featuresOf(b)!;
    assert.notEqual(fa.action, fb.action, 'другое главное действие');
    assert.notEqual(fa.links, fb.links, 'другие связи правил');
    assert.notDeepEqual(a.goal, b.goal, 'другой способ победить');
  }
  assert.deepEqual(games.cook.goal, { type: 'count', kind: 'served', atLeast: 1 });
  assert.deepEqual(games.build.goal, { type: 'reach', kind: 'flag' });
  assert.deepEqual(games.herd.goal, { type: 'count', kind: 'friend', atLeast: 3 });
  // Каждая проходима; мосты обязательны (без них до флажка не добраться), стая приходит к гнезду.
  for (const g of Object.values(games)) {
    const c = solveWalk(g);
    assert.ok(c && replayWalk(g, c).won, g.presentation.title);
  }
  assert.equal(solveWalk(games.build, { ban: ['lay'] }), undefined);
  const herd = solveWalk(games.herd)!;
  assert.ok(herd.rules.includes('follow') && herd.rules.includes('home'));
});

test('выбор по фразе: непонятная просьба — честный вопрос с готовыми вариантами, а не прогулка', () => {
  const r = planFromPhrase('Хочу чтобы было красиво');
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.reason === 'unclear' && r.offers.length === 3);
});

test('сборщик: зависимости, конфликты и нужные виды проверяются до сборки', () => {
  const kinds = new Set(['water', 'source', 'client', 'stock'] as const);
  assert.throws(() => checkComponents(['freeze', 'bridge', 'carry-stock'], kinds), (e: unknown) => e instanceof ComposeError && e.code === 'conflict');
  assert.throws(() => checkComponents(['bridge'], kinds), (e: unknown) => e instanceof ComposeError && e.code === 'requires');
  assert.throws(() => checkComponents(['freeze', 'melt-in-sun'], kinds), (e: unknown) => e instanceof ComposeError && e.code === 'requires');
  assert.throws(() => checkComponents(['herd'], kinds), (e: unknown) => e instanceof ComposeError && e.code === 'needs');
  assert.throws(() => compose({ map: 'islands', theme: 'cafe', components: ['cook'], goal: { type: 'serve' } }), (e: unknown) => e instanceof ComposeError && e.code === 'goal');
  // Сутки: часы героя идут по кругу.
  const g = cafe();
  const s = run(g, [], CYCLE + 5).state;
  assert.equal(s.objects[s.heroIndex].vars.heat, 5);
});

// Комбинация из разных направлений (TIM-150, приёмка): «Персонажи» M084 (стая) + «Преобразования» M141 (лёд) в
// одном мире. Детёныш не ходит по воде, но идёт за драконом по льду, который дракон сам наморозил порцией.
test('комбинация M084 + M141: детёныш идёт за драконом по наморозенному льду, по воде — нет', () => {
  const g = compose({ map: 'islands', theme: 'flock', goal: { type: 'home' }, components: ['day-night', 'cook', 'freeze', 'herd'] });
  assert.deepEqual(componentsOf(g), ['day-night', 'cook', 'freeze', 'herd']);
  const w = g.world.w;
  const at = (s: SimState, x: number, y: number) => s.objects.findIndex((o, i) => i !== s.heroIndex && o.x === x && o.y === y);
  // Дракон у ручья слева (4,3) с порцией в руках, детёныш за ручьём (6,3); между ними вода в тени (5,3).
  const setup = (): SimState => {
    const s = structuredClone(startState(g));
    const h = s.objects[s.heroIndex];
    h.x = 4; h.y = 3; h.vars.count = 1; s.hero = 3 * w + 4;
    const baby = s.objects.findIndex((o) => o.kind === 'baby' && o.x === 8 && o.y === 3);
    s.objects[baby].x = 6;
    return s;
  };
  const water = 3 * w + 5;
  // Без льда: детёныш за 4 такта на ручей не встаёт и рядом с драконом не оказывается.
  let s = setup();
  const baby = at(s, 6, 3);
  for (let i = 0; i < 4; i++) s = tick(g, s, { cell: null, down: false }).state;
  assert.notEqual(s.objects[baby].y * w + s.objects[baby].x, water, 'по воде детёныш не ходит');
  assert.equal(s.objects[at(s, 5, 3)].kind, 'water');
  // Касание ручья с порцией: правило freeze, вода → лёд, порция съедена; детёныш переходит по льду к дракону.
  s = setup();
  const stream = at(s, 5, 3);
  s = tick(g, s, { cell: water, down: true }).state;
  s = tick(g, s, { cell: water, down: false }).state;
  assert.equal(s.objects[stream].kind, 'ice', 'ручей замёрз');
  assert.equal(s.objects[s.heroIndex].vars.count, 0, 'порция съедена');
  let crossed = false;
  for (let i = 0; i < 4 && !crossed; i++) {
    s = tick(g, s, { cell: null, down: false }).state;
    crossed = s.objects[baby].y * w + s.objects[baby].x === water;
  }
  assert.ok(crossed, 'детёныш встал на лёд');
  // Вся игра с обоими компонентами проходима и повторяется прогоном.
  const c = solveWalk(g);
  assert.ok(c && replayWalk(g, c).won);
});
