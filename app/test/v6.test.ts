import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BLOOM_TICKS, CLOUD_WATER, LAKE_TICKS, V6Error, V6_LIMITS, applyCloudEdit, certifyV6, cloudCity, cloudGarden, editDifference,
  featureDistance, featuresOf, findWin, holds, isAnotherVariant, registry, outcome, replayWins, run, startState, tick, validateV6, type GameV6,
} from '../src/shared/v6/index.ts';
import { readFileSync } from 'node:fs';
import { parseStored } from '../src/shared/stored.ts';
import { forbiddenOf, studioIntent } from '../src/shared/v6/intent.ts';
import { V6Session, restore, snapshot, stuck } from '../src/shared/v6/sandbox.ts';
import { dialogEdit } from '../src/shared/v6/dialog.ts';
import { RACE_MARGIN, TICKS_PER_CELL, checkIsland, editWorld } from '../src/shared/v6/island.ts';
import { CLOUD_VARIANTS, atNight, cloudVariant } from '../src/shared/v6/cloud.ts';
import { loadPhrases, scoreAll } from './fixtures/studio-score.ts';

const kindsOf = (g: GameV6, traj: ReturnType<typeof holds>) => run(g, traj, traj[traj.length - 1].from + 2).state.objects.map((o) => o.kind);
const code = (f: () => unknown) => { try { f(); } catch (e) { return e instanceof V6Error ? e.code : 'other'; } return 'ok'; };

test('v6 контракт: строгая схема, без кода и лишних полей, лимиты', () => {
  const g = cloudGarden();
  assert.deepEqual(validateV6(g), g);
  const bad: unknown[] = [
    { ...g, version: 5 },
    { ...g, script: 'alert(1)' },
    { ...g, rules: [{ ...g.rules[0], then: [{ do: 'eval', code: 'x' }] }] },
    { ...g, world: { ...g.world, objects: [...g.world.objects, { id: 'zz', kind: 'volcano', x: 0, y: 1 }] } },
    { ...g, world: { ...g.world, objects: Array.from({ length: V6_LIMITS.objects + 1 }, (_, i) => ({ id: 'o' + i, kind: 'soil', x: i % 6, y: 0 })) } },
    { ...g, rules: [{ ...g.rules[0], then: [{ do: 'add', to: { rel: 'self' }, var: 'wet', value: 5000 }] }] },
    null, [], 'игра',
  ];
  for (const b of bad) assert.equal(code(() => validateV6(b)), 'schema');
  // Смысловые ошибки.
  const two = structuredClone(g);
  two.world.objects.push({ id: 'cloud2', kind: 'hero', x: 1, y: 1 });
  assert.equal(code(() => validateV6(two)), 'hero');
  const overlap = structuredClone(g);
  overlap.world.objects.push({ id: 'extra', kind: 'rock', x: 0, y: 0 });
  assert.equal(code(() => validateV6(overlap)), 'overlap');
  const out = structuredClone(g);
  out.world.objects[1].x = 7;
  assert.equal(code(() => validateV6(out)), 'bounds');
  const noGoal = structuredClone(g);
  noGoal.goal = { type: 'count', kind: 'star', atLeast: 1 };
  assert.equal(code(() => validateV6(noGoal)), 'goal');
});

test('v6 контракт: бесконечные и слишком длинные цепочки отклоняются до запуска', () => {
  const g = cloudGarden();
  // Порог сам себя подталкивает: «стало мокро → ещё мокрее».
  const loop = structuredClone(g);
  loop.rules.push({ id: 'loop', when: { on: 'reach', kinds: ['flower'], var: 'wet', gte: 12 }, then: [{ do: 'add', to: { rel: 'neighbors' }, var: 'wet', value: 2 }] });
  assert.equal(code(() => validateV6(loop)), 'cycle');
  // Два вида превращаются друг в друга.
  const swap = structuredClone(g);
  swap.rules.push(
    { id: 'a', when: { on: 'become', kinds: ['flower'] }, then: [{ do: 'become', to: { rel: 'neighbors' }, kind: 'tree' }] },
    { id: 'b', when: { on: 'become', kinds: ['tree'] }, then: [{ do: 'become', to: { rel: 'neighbors' }, kind: 'flower' }] },
  );
  assert.equal(code(() => validateV6(swap)), 'cycle');
  // Цепочка без цикла, но длиннее лимита.
  const long = structuredClone(g);
  const chain = ['tree', 'rock', 'star', 'island', 'mill'] as const;
  long.rules.push(...chain.slice(0, -1).map((k, i) => ({ id: 'c' + i, when: { on: 'become' as const, kinds: [k] }, then: [{ do: 'become' as const, to: { rel: 'self' as const }, kind: chain[i + 1] }] })));
  long.rules.push({ id: 'start', when: { on: 'become', kinds: ['lake'] }, then: [{ do: 'become', to: { rel: 'neighbors' }, kind: 'tree' }] });
  assert.equal(code(() => validateV6(long)), 'chain');
  // «Поднять до 10» порог 30 не пересекает: «озёра помогают» не считается циклом с «озером».
  assert.equal(code(() => applyCloudEdit(g, 'lakes-help', null)), 'ok');
});

test('v6 контракт: запреты ребёнка («без гонки», «без таймера») и гонка только в 3D', () => {
  const g = structuredClone(cloudGarden());
  g.intent.forbidden = ['race', 'timer'];
  assert.equal(code(() => validateV6(g)), 'ok');
  g.goal = { type: 'race', kind: 'flower', rivalTicks: 100 };
  assert.equal(code(() => validateV6(g)), 'forbidden');
  g.intent.forbidden = [];
  assert.equal(code(() => validateV6(g)), 'goal', 'гонка в 2D не проверяется — отказ');
  const r = structuredClone(cloudGarden());
  r.intent.actions = ['race'];
  r.intent.forbidden = ['race'];
  assert.equal(code(() => validateV6(r)), 'forbidden');
});

test('облачко: секунда дождя — цветок, три — озеро, без воды дождя нет, итог детерминирован', () => {
  const g = cloudGarden();
  assert.deepEqual(kindsOf(g, holds([{ cell: 0, ticks: BLOOM_TICKS - 1 }])).slice(1, 3), ['soil', 'soil']);
  assert.deepEqual(kindsOf(g, holds([{ cell: 0, ticks: BLOOM_TICKS }])).slice(1, 3), ['flower', 'soil']);
  assert.deepEqual(kindsOf(g, holds([{ cell: 0, ticks: LAKE_TICKS }])).slice(1, 3), ['lake', 'soil']);
  // Запас воды кончился — дождя нет, грядка не мокнет.
  const dry = structuredClone(g);
  dry.world.objects[0].vars = { water: 5 };
  const s = run(dry, holds([{ cell: 0, ticks: 20 }]), 22).state;
  assert.equal(s.objects[1].vars.wet, 5);
  assert.equal(s.objects[0].vars.water, 0);
  // Залёт на озеро пополняет воду.
  const lake = run(g, [...holds([{ cell: 0, ticks: LAKE_TICKS }]), { from: LAKE_TICKS + 1, cell: 1, down: false }, { from: LAKE_TICKS + 2, cell: 0, down: false }], LAKE_TICKS + 4).state;
  assert.equal(lake.objects[0].vars.water, CLOUD_WATER);
  // Детерминизм: два прогона — один итог.
  const traj = holds([{ cell: 2, ticks: 17 }, { cell: 3, ticks: 31 }, { cell: 2, ticks: 4 }]);
  assert.equal(outcome(run(g, traj).state), outcome(run(g, traj).state));
});

test('облачко: «Пусть озёра помогают» — тот же жест раньше терял грядку, теперь растит два цветка; обе версии целы', () => {
  const g = cloudGarden();
  const before = structuredClone(g);
  const parent = '6f1f8b5e-0c3a-4b52-9d2e-2f7a3c9b1e44';
  const helped = applyCloudEdit(g, 'lakes-help', parent);
  assert.deepEqual(g, before, 'прежняя версия не меняется');
  assert.equal(helped.revision.parent, parent);
  assert.equal(helped.revision.edit, 'lakes-help');
  assert.ok(helped.intent.promises.includes('lakes-help'));
  assert.deepEqual(helped.world, g.world, 'мир и участки те же');
  // Тот же жест: держать палец над второй грядкой три секунды.
  const gesture = holds([{ cell: 1, ticks: LAKE_TICKS }]);
  assert.deepEqual(kindsOf(g, gesture).slice(1, 4), ['soil', 'lake', 'soil']);
  assert.deepEqual(kindsOf(helped, gesture).slice(1, 4), ['flower', 'lake', 'flower']);
  const diff = editDifference(g, helped);
  assert.ok(diff, 'правка меняет итог жеста');
  assert.equal(diff.gesture.ticks, LAKE_TICKS);
  assert.equal(editDifference(g, g), undefined);
  // Повторная та же правка ничего не добавляет; к городу не подходит.
  assert.equal(applyCloudEdit(helped, 'lakes-help', parent).rules.length, helped.rules.length);
  assert.throws(() => applyCloudEdit(cloudCity(), 'lakes-help', null));
});

test('город под облачком: «от воды дома уплывают» меняет последствия того же дождя', () => {
  const city = cloudCity();
  const floating = applyCloudEdit(city, 'houses-float', null);
  const gesture = holds([{ cell: 4, ticks: LAKE_TICKS }]);
  assert.equal(kindsOf(city, gesture)[5], 'house');
  assert.equal(kindsOf(floating, gesture)[5], 'boat');
  assert.deepEqual(floating.world, city.world, 'тот же город');
  assert.ok(editDifference(city, floating));
});

test('v6 проверка качества: у каждой версии есть выигрышная траектория, она проходит обычным прогоном', () => {
  const garden = cloudGarden(), city = cloudCity();
  for (const g of [garden, applyCloudEdit(garden, 'lakes-help', null), city, applyCloudEdit(city, 'houses-float', null)]) {
    const c = certifyV6(g);
    assert.ok(c, g.presentation.title + (g.revision.edit ?? ''));
    assert.ok(replayWins(g, c));
  }
  // С помощью озёр хватает меньше жестов: озеро и цветы рядом.
  const plain = findWin(garden)!, help = findWin(applyCloudEdit(garden, 'lakes-help', null))!;
  assert.ok(help.trajectory.length <= plain.trajectory.length);
  // Свободная игра не требует победы.
  const free = structuredClone(garden);
  free.goal = { type: 'free' };
  assert.equal(certifyV6(validateV6(free)), undefined);
});

test('v6 симуляция: событий за такт больше лимита — ошибка игры, а не зависание', () => {
  const g = structuredClone(cloudGarden());
  g.world = { dim: '2d', w: 12, h: 8, objects: [{ id: 'cloud', kind: 'hero', x: 0, y: 7 }] };
  for (let i = 0; i < 60; i++) g.world.objects.push({ id: 'b' + i, kind: 'soil', x: i % 12, y: Math.floor(i / 12) });
  g.rules = [
    { id: 't1', when: { on: 'tick', every: 1, kinds: ['soil'] }, then: [{ do: 'add', to: { rel: 'self' }, var: 'heat', value: 1 }] },
    { id: 't2', when: { on: 'tick', every: 1, kinds: ['soil'] }, then: [{ do: 'add', to: { rel: 'self' }, var: 'light', value: 1 }] },
  ];
  g.goal = { type: 'free' };
  const v = validateV6(g);
  const r = tick(v, startState(v), { cell: null, down: false });
  assert.equal(r.state.error, 'overflow');
  assert.equal(tick(v, r.state, { cell: null, down: false }).state.tick, r.state.tick, 'после ошибки такты не идут');
});

test('v6 изолирован: сервер пока не хранит version 6, старые версии его не принимают', () => {
  assert.equal(parseStored(cloudGarden()), undefined);
});

test('v6 реестр: адаптеры читают v1/v2/v4/v5/v6, имя и цвет — не новая механика, «другой вариант» — от двух признаков', () => {
  const mix = { version: 2, hero: 'dragon', mode: 'rain', properties: ['relay', 'safe'], law: 'cross', levelId: 'mix1-rain-relay-safe-4' };
  const act = { version: 4, hero: 'dragon', act: 'plant', mode: 'walk', law: 'step', levelId: 'act1-plant-walk-1' };
  const core = { version: 5, program: { rules: [{ take: [0], give: 2 }, { take: [2, 1], give: 3 }] } };
  const garden = cloudGarden();
  const fs = [mix, act, core, garden].map(featuresOf);
  assert.ok(fs.every(Boolean));
  assert.equal(featuresOf({ version: 3 }), undefined);
  assert.equal(featuresOf({ version: 6, bogus: true }), undefined, 'v6 читается только после проверки');
  // Переименование и перекраска: признаки те же.
  const renamed = structuredClone(garden);
  renamed.presentation.title = 'Совсем другое название';
  renamed.presentation.hero = 'dragon';
  assert.equal(featureDistance(featuresOf(garden)!, featuresOf(renamed)!), 0);
  // Правка закона меняет связи правил, но это та же игра, а не «другой вариант».
  const helped = featuresOf(applyCloudEdit(garden, 'lakes-help', null))!;
  assert.equal(featureDistance(featuresOf(garden)!, helped), 1);
  assert.ok(!isAnotherVariant(featuresOf(garden)!, helped));
  // Разные семейства различаются минимум по двум признакам.
  for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) assert.ok(isAnotherVariant(fs[i]!, fs[j]!), i + '-' + j);
  const r = registry();
  assert.equal(new Set(r.map((m) => m.id)).size, r.length);
  assert.ok(r.some((m) => m.id === 'v6-cloud-garden' && m.edits.includes('lakes-help')));
  assert.ok(r.filter((m) => m.family === 'act').length >= 14);
});

test('студия: набор STUDIO-50 (Sonnet вслепую; первый прогон 41/50), счётчики п. 5 ТЗ и пары', () => {
  const s = scoreAll();
  assert.equal(s.total, 50);
  const first = JSON.parse(readFileSync(new URL('./fixtures/phrases-studio50-firstrun.json', import.meta.url), 'utf8')).summary;
  assert.equal(first.ok, 41, 'первый прогон зафиксирован до правок');
  assert.ok(s.ok >= 49, 'регрессия разбора: ' + s.ok);
  assert.ok(s.wrong <= 1, 'ошибочных подмен: ' + s.wrong);
  assert.equal(s.forbidden, s.forbiddenTotal, 'все запреты распознаны');
  assert.equal(s.falseForbidden, 0, 'лишних запретов нет');
  assert.equal(s.pairOk, 20);
});

test('студия: «вести поезд» и «строить пути» различаются до графики; запреты вырезаются из фразы', () => {
  const ask = studioIntent('давай игру про паровозик');
  assert.equal(ask.outcome, 'clarify');
  assert.equal(ask.outcome === 'clarify' && ask.options.length, 2);
  const drive = studioIntent('я машинист и веду поезд');
  assert.equal(drive.outcome, 'replace');
  assert.ok(drive.outcome === 'replace' && drive.options.includes('mix-rover'));
  const build = studioIntent('хочу строить железную дорогу для поезда');
  assert.equal(build.outcome, 'replace');
  assert.ok(build.outcome === 'replace' && build.options.includes('act-bridge'));
  assert.notDeepEqual(drive, build);
  // «Никого не догонять»: запрет, и слово «догонять» не превращается в игру.
  const calm = studioIntent('хочу летать и никого не догонять');
  assert.deepEqual(calm.forbidden, ['chase']);
  const timer = forbiddenOf('пусть кот носит подарки, только без таймера и чтобы никто не ловил');
  assert.deepEqual(timer.forbidden, ['timer', 'chase']);
  assert.deepEqual(forbiddenOf('кот бежит быстро к домику').forbidden, [], 'без отрицания запрета нет');
  // Облачко: роль облака или тучи; просто дождь в саду — не роль.
  assert.equal((r => r.outcome === 'exact' && r.mechanic)(studioIntent('я тучка и поливаю цветы')), 'v6-cloud-garden');
  assert.equal((r => r.outcome === 'exact' && r.mechanic)(studioIntent('я облачко, а город растёт там, где я плачу')), 'v6-cloud-city');
  assert.equal(studioIntent('хочу игру про дождик').outcome, 'clarify');
});

test('v6 песочница: снимок и восстановление, отмена жеста, тупик и выход из него, победа не навязывается', () => {
  const free = validateV6({ ...cloudGarden(), goal: { type: 'free' } });
  const session = new V6Session(free);
  const press = (cell: number, ticks: number) => { for (let i = 0; i < ticks; i++) session.input({ cell, down: true }); session.input({ cell, down: false }); };
  press(0, BLOOM_TICKS);
  press(1, LAKE_TICKS);
  assert.deepEqual(session.state.objects.slice(1, 3).map((o) => o.kind), ['flower', 'lake']);
  assert.equal(session.state.won, false, 'в свободной игре победы нет');
  // Снимок переживает JSON и восстанавливается в то же состояние.
  const snap = JSON.parse(JSON.stringify(snapshot(session.state)));
  const back = restore(free, snap)!;
  assert.equal(outcome(back), outcome(session.state));
  assert.equal(back.hero, session.state.hero);
  // Чужой или испорченный снимок не восстанавливается.
  assert.equal(restore(free, { ...snap, objects: snap.objects.slice(1) }), undefined);
  assert.equal(restore(free, { ...snap, objects: snap.objects.map((o: { kind: string }, i: number) => (i === 0 ? { ...o, kind: 'soil' } : o)) }), undefined);
  assert.equal(restore(free, { ...snap, code: 'x' }), undefined);
  assert.equal(restore(cloudCity(), { ...snap, objects: [...snap.objects, snap.objects[1]] }), undefined);
  // Отмена: последний жест (озеро) отменён, цветок остался.
  session.undo();
  assert.deepEqual(session.state.objects.slice(1, 3).map((o) => o.kind), ['flower', 'soil']);
  // Тупик: вода кончилась, а озера нет — ни один жест ничего не меняет.
  const dry = new V6Session(validateV6({ ...free, world: { ...free.world, objects: free.world.objects.map((o) => (o.kind === 'hero' ? { ...o, vars: { water: 12 } } : o)) } }));
  for (let i = 0; i < 12; i++) dry.input({ cell: 3, down: true });
  dry.input({ cell: 3, down: false });
  assert.ok(stuck(dry.game, dry.state));
  const out = dry.rescue();
  assert.ok(!stuck(dry.game, out), 'выход из тупика возвращает к состоянию, где можно играть');
  assert.ok(!stuck(free, startState(free)));
});

test('v6 «Другой вариант»: смысл тот же, меняются минимум два признака; «ночью» — тот же уровень', () => {
  const garden = cloudGarden();
  const base = featuresOf(garden)!;
  for (const v of CLOUD_VARIANTS) {
    const g = cloudVariant(garden, v);
    assert.ok(isAnotherVariant(base, featuresOf(g)!), v);
    assert.ok(certifyV6(g), v + ' проходится');
    assert.deepEqual(g.intent, garden.intent, v + ': просьба ребёнка та же');
    const helped = applyCloudEdit(g, 'lakes-help', null);
    assert.ok(editDifference(g, helped), v + ': правка словами работает и в варианте');
  }
  assert.ok(isAnotherVariant(featuresOf(cloudVariant(garden, 'grid-sun'))!, featuresOf(cloudVariant(garden, 'grid-tap'))!));
  const night = atNight(garden);
  assert.equal(featureDistance(base, featuresOf(night)!), 0);
  assert.deepEqual(night.world, garden.world);
  assert.deepEqual(night.rules, garden.rules);
  assert.equal(night.presentation.time, 'night');
});

test('v6 диалог: «убери таймер, оставь остров и мои мосты» меняет только цель; прочее и прежняя версия целы', () => {
  // Остров в 3D: гонка с тенью до маяка, острова и мосты ребёнка.
  const island = validateV6({
    ...cloudGarden(),
    intent: { role: 'dragon', actions: ['fly', 'race'], forbidden: [], promises: ['rival-flies'] },
    controls: { kind: 'fly' },
    world: { dim: '3d', w: 5, h: 3, objects: [
      { id: 'dragon', kind: 'hero', x: 0, y: 1 }, { id: 'back', kind: 'island', x: 0, y: 0 }, { id: 'ear', kind: 'island', x: 2, y: 0 },
      { id: 'b1', kind: 'bridge', x: 1, y: 0 }, { id: 'b2', kind: 'bridge', x: 3, y: 0 }, { id: 'top', kind: 'beacon', x: 4, y: 0 },
    ] },
    rules: [],
    goal: { type: 'race', kind: 'beacon', rivalTicks: 120 },
    presentation: { hero: 'dragon', title: 'Гонка до маяка', camera: 'behind' },
  });
  const before = structuredClone(island);
  const r = dialogEdit(island, 'убери таймер, оставь остров и мои мосты', '6f1f8b5e-0c3a-4b52-9d2e-2f7a3c9b1e44');
  assert.equal(r.kind, 'changed');
  assert.ok(r.kind === 'changed');
  assert.deepEqual(r.game.goal, { type: 'reach', kind: 'beacon' });
  assert.deepEqual(r.game.world, island.world, 'острова и мосты на месте');
  assert.deepEqual(r.game.presentation, island.presentation);
  assert.deepEqual(r.kept.sort(), ['bridge', 'island']);
  assert.ok(r.game.intent.forbidden.includes('timer') && !r.game.intent.actions.includes('race'));
  assert.equal(r.game.revision.edit, 'no-timer');
  assert.deepEqual(island, before, 'прежняя версия не меняется');
  // Без гонки снова поставить гонку нельзя: запрет ребёнка проверяется схемой.
  assert.throws(() => validateV6({ ...r.game, goal: { type: 'race', kind: 'beacon', rivalTicks: 120 } }));
  // «Убери цель, построю деревню» — свободная игра в том же мире.
  const free = dialogEdit(island, 'убери цель, я построю деревню', null);
  assert.ok(free.kind === 'changed' && free.game.goal.type === 'free' && JSON.stringify(free.game.world) === JSON.stringify(island.world));
});

test('v6 диалог в облачке: правки по смыслу, честное «ничего не меняю», обещание «оставь» проверяется', () => {
  const garden = cloudGarden();
  const help = dialogEdit(garden, 'пусть озёра помогают соседним грядкам', null);
  assert.ok(help.kind === 'changed' && help.game.rules.some((r) => r.id === 'lakes-help'));
  assert.deepEqual(dialogEdit(garden, 'убери таймер', null).kind, 'nothing', 'таймера нет — так и сказать');
  const noLakes = dialogEdit(garden, 'не надо озёр', null);
  assert.ok(noLakes.kind === 'changed' && !noLakes.game.rules.some((r) => r.id === 'flood'));
  assert.ok(noLakes.kind === 'changed' && certifyV6(noLakes.game), 'без озёр игра проходится');
  const unknown = dialogEdit(garden, 'сделай красивее', null);
  assert.deepEqual(unknown, { kind: 'unknown', options: ['Пусть озёра помогают'] });
  // «Пусть дома уплывают, но оставь мои дома» — противоречие: правка отклоняется.
  const city = cloudCity();
  const built = validateV6({ ...city, world: { ...city.world, objects: city.world.objects.map((o, i) => (i === 1 ? { ...o, kind: 'house' as const } : o)) } });
  assert.equal(dialogEdit(built, 'пусть от воды дома уплывают, но оставь мои дома', null).kind, 'nothing');
  assert.equal(dialogEdit(built, 'пусть от воды дома уплывают', null).kind, 'changed');
});

test('v6 остров: связность, достижимость и финиш гонки проверяются после постройки и сноса моста', () => {
  const walk = validateV6({
    ...cloudGarden(),
    intent: { role: 'dragon', actions: ['build'], forbidden: [], promises: [] },
    controls: { kind: 'free' },
    world: { dim: '3d', w: 5, h: 2, objects: [
      { id: 'dragon', kind: 'hero', x: 0, y: 0 }, { id: 'back', kind: 'island', x: 0, y: 0 }, { id: 'b1', kind: 'bridge', x: 1, y: 0 },
      { id: 'ear', kind: 'island', x: 2, y: 0 }, { id: 'top', kind: 'beacon', x: 4, y: 0 }, { id: 'cliff', kind: 'rock', x: 3, y: 1 },
    ] },
    rules: [], goal: { type: 'reach', kind: 'beacon' },
    presentation: { hero: 'dragon', title: 'Мосты великанов', camera: 'behind' },
  });
  const r0 = checkIsland(walk);
  assert.equal(r0.ok, false);
  assert.deepEqual(r0.unreachable, ['top'], 'маяк за водой');
  const built = editWorld(walk, { build: 'bridge', x: 3, y: 0 }, null);
  assert.ok(built.ok, 'мост ребёнка соединил маяк');
  assert.ok(built.ok && built.report.connected && built.game.world.objects.some((o) => o.id === 'bridge-1'));
  assert.equal(walk.world.objects.length, 6, 'прежняя версия без моста');
  // Снести мост, без которого маяк не достать, нельзя; занятую клетку не застроить.
  const broken = built.ok && editWorld(built.game, { remove: true, x: 1, y: 0 }, null);
  assert.ok(broken && !broken.ok && broken.report.reasons.length);
  assert.equal(built.ok && editWorld(built.game, { build: 'bridge', x: 2, y: 0 }, null).ok, false);

  // Полёт: над водой можно, сквозь скалы — нет; гонка — контрольный маршрут с запасом.
  const fly = validateV6({ ...walk, controls: { kind: 'fly' }, intent: { ...walk.intent, actions: ['fly', 'race'] }, goal: { type: 'race', kind: 'beacon', rivalTicks: 100 } });
  const ok = checkIsland(fly);
  assert.ok(ok.ok, ok.reasons.join());
  assert.equal(ok.race!.need, Math.ceil(4 * TICKS_PER_CELL.fly * RACE_MARGIN));
  const tight = checkIsland(validateV6({ ...fly, goal: { type: 'race', kind: 'beacon', rivalTicks: 16 } }));
  assert.equal(tight.ok, false, 'тень слишком быстрая — гонку не выдаём');
  const walled = validateV6({ ...fly, world: { ...fly.world, objects: fly.world.objects.map((o) => (o.id === 'ear' ? { ...o, kind: 'rock' as const } : o)).concat([]) } });
  const w2 = checkIsland(validateV6({ ...walled, world: { ...walled.world, objects: walled.world.objects.map((o) => (o.id === 'dragon' ? { ...o, x: 0, y: 1 } : o)) } }));
  assert.equal(w2.ok, false, 'две скалы закрыли все пути к маяку — даже в полёте');
  assert.deepEqual(w2.unreachable, ['top']);
});

test('студия: набор STUDIO-V6 (Sonnet вслепую; первый прогон 30/40) — облачко, остров, запреты, оружие', () => {
  const s = scoreAll(loadPhrases('phrases-studio-v6.json'));
  assert.equal(s.total, 40);
  const first = JSON.parse(readFileSync(new URL('./fixtures/phrases-studio-v6-firstrun.json', import.meta.url), 'utf8')).summary;
  assert.equal(first.ok, 30, 'первый прогон зафиксирован до правок');
  assert.ok(s.ok >= 38, 'регрессия разбора: ' + s.ok);
  assert.ok(s.wrong <= 2, 'ошибочных подмен: ' + s.wrong);
  assert.equal(s.forbidden, s.forbiddenTotal, 'все запреты распознаны');
  assert.equal(s.falseForbidden, 0, 'лишних запретов нет');
  // Детское написание ролей v6 и честные ответы.
  const city = studioIntent('тучька плачит а на земле растут дамики');
  assert.equal(city.outcome === 'exact' && city.mechanic, 'v6-cloud-city');
  assert.equal(studioIntent('Сделай игру про дракона на острове').outcome, 'clarify');
  assert.equal(studioIntent('Хочу просто делать острова и мосты').outcome, 'exact');
  const weapon = studioIntent('хочу стрелялку с автоматом');
  assert.equal(weapon.outcome, 'replace');
  assert.notEqual(studioIntent('Дракон стреляет из пушки конфетти в шарики').outcome, 'replace', 'конфетти — не оружие');
});
