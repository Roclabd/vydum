import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { LAKE_TICKS, featuresOf, holds, isAnotherVariant, outcome, run, type GameV6 } from '../src/shared/v6/index.ts';

async function serve(t: { after: (f: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), 'vydum-v6-'));
  const reservation = createServer();
  await new Promise<void>((resolve) => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>((resolve) => reservation.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(join(root, 'test.sqlite'));
  const app = createApp({ store, origin, dist: 'dist' });
  await new Promise<void>((resolve, reject) => { app.once('error', reject); app.listen(address.port, '127.0.0.1', resolve); });
  t.after(async () => { await new Promise<void>((resolve) => app.close(() => resolve())); store.close(); await rm(root, { recursive: true, force: true }); });
  const request = async (path: string, init: { token?: string; key?: string; body?: object } = {}) => {
    const response = await fetch(origin + '/api' + path, {
      method: init.body ? 'POST' : 'GET', body: init.body && JSON.stringify(init.body),
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': init.key ?? randomUUID(), Origin: origin, ...(init.token && { Cookie: init.token }) },
    });
    return { status: response.status, body: await response.json() };
  };
  const login = async (nickname: string) => {
    const response = await fetch(origin + '/api/session', {
      method: 'POST', body: JSON.stringify({ nickname }),
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), Origin: origin },
    });
    assert.equal(response.status, 201);
    return (response.headers.get('set-cookie') ?? '').split(';')[0];
  };
  return { request, login };
}

const kinds = (g: GameV6, traj: ReturnType<typeof holds>) => run(g, traj, traj[traj.length - 1].from + 2).state.objects.map((o) => o.kind);

test('v6 сервер: выключен по умолчанию — облачко идёт прежним разбором, маршрута v6 нет', async (t) => {
  delete process.env.VYDUM_V6;
  const { request, login } = await serve(t);
  const token = await login('Тихий Ёжик 7');
  const session = await request('/session', { token });
  assert.ok(!session.body.versions.includes(6));
  const made = await request('/generate', { token, body: { kind: 'invent', text: 'Я облачко и поливаю цветы' } });
  assert.notEqual(made.body?.game?.version, 6);
  assert.equal((await request('/drafts/' + randomUUID() + '/v6', { token })).status, 404);
});

test('v6 сервер: фраза → облачко → правка словами → новая версия; обе версии целы, тот же жест — другой итог', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const { request, login } = await serve(t);
  const token = await login('Добрый Енот 3');
  assert.ok((await request('/session', { token })).body.versions.includes(6));

  const key = randomUUID();
  const made = await request('/generate', { token, key, body: { kind: 'invent', text: 'Я облачко. Поливаю цветы, но если долго стою на месте, получается озеро' } });
  assert.equal(made.status, 201);
  assert.equal(made.body.game.version, 6);
  assert.equal(made.body.game.presentation.title, 'Облачко и сад');
  assert.equal(made.body.parentId, null);
  assert.ok(made.body.proofTicks > 0);
  const repeat = await request('/generate', { token, key, body: { kind: 'invent', text: 'Я облачко. Поливаю цветы, но если долго стою на месте, получается озеро' } });
  assert.equal(repeat.status, 200);
  assert.equal(repeat.body.id, made.body.id, 'повтор запроса возвращает ту же версию');

  // Непонятная правка — список того, что можно сказать; версия не создаётся.
  const unknown = await request('/drafts/' + made.body.id + '/v6', { token, body: { text: 'сделай красивее' } });
  assert.equal(unknown.status, 422);
  assert.deepEqual(unknown.body.options, ['Пусть озёра помогают']);

  const edited = await request('/drafts/' + made.body.id + '/v6', { token, body: { text: 'Пусть озёра помогают' } });
  assert.equal(edited.status, 201);
  assert.equal(edited.body.parentId, made.body.id);
  assert.equal(edited.body.game.revision.edit, 'lakes-help');
  assert.ok(edited.body.difference.before !== edited.body.difference.after);
  assert.ok(!JSON.stringify(edited.body.game).includes('помогают'), 'фраза ребёнка не хранится');

  // Обе версии открываются; на том же месте тот же жест даёт другой итог.
  const before = (await request('/drafts/' + made.body.id + '/v6', { token })).body.game as GameV6;
  const after = (await request('/drafts/' + edited.body.id + '/v6', { token })).body.game as GameV6;
  assert.equal(before.rules.length + 1, after.rules.length);
  const gesture = holds([{ cell: 1, ticks: LAKE_TICKS }]);
  assert.deepEqual(kinds(before, gesture).slice(1, 4), ['soil', 'lake', 'soil']);
  assert.deepEqual(kinds(after, gesture).slice(1, 4), ['flower', 'lake', 'flower']);
  assert.notEqual(outcome(run(before, gesture).state), outcome(run(after, gesture).state));
  // Повтор той же правки — честное «так уже есть», новая версия не создаётся.
  const again = await request('/drafts/' + edited.body.id + '/v6', { token, body: { text: 'пусть озёра помогают' } });
  assert.equal(again.status, 200);
  assert.equal(again.body.nothing, 'Так уже есть.');

  // Чужой не видит черновик, старые маршруты v6 не отдают.
  const other = await login('Смелый Кит 5');
  assert.equal((await request('/drafts/' + made.body.id + '/v6', { token: other })).status, 404);
  assert.equal((await request('/drafts/' + made.body.id, { token })).status, 404, 'v6 не попадает в старые маршруты');
});

test('v6 сервер: город, где плачет облачко, и «от воды дома уплывают»; поезд — один вопрос до графики', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const { request, login } = await serve(t);
  const token = await login('Ловкий Кот 9');
  const city = await request('/generate', { token, body: { kind: 'invent', text: 'Я маленькое облако, а город растёт там, где я плачу' } });
  assert.equal(city.status, 201);
  assert.equal(city.body.game.goal.kind, 'house');
  const floating = await request('/drafts/' + city.body.id + '/v6', { token, body: { text: 'А теперь от воды дома уплывают' } });
  assert.equal(floating.status, 201);
  const gesture = holds([{ cell: 4, ticks: LAKE_TICKS }]);
  assert.equal(kinds(city.body.game, gesture)[5], 'house');
  assert.equal(kinds(floating.body.game, gesture)[5], 'boat');

  // «Другой вариант» и «тот же уровень, но ночью».
  const garden = await request('/generate', { token, body: { kind: 'invent', text: 'я тучка и поливаю грядки' } });
  const other = await request('/drafts/' + garden.body.id + '/v6', { token, body: { another: true } });
  assert.equal(other.status, 201);
  assert.equal(other.body.parentId, garden.body.id);
  assert.ok(isAnotherVariant(featuresOf(garden.body.game)!, featuresOf(other.body.game)!));
  const night = await request('/drafts/' + garden.body.id + '/v6', { token, body: { text: 'тот же уровень, но ночью' } });
  assert.equal(night.status, 201);
  assert.deepEqual(night.body.game.world, garden.body.game.world);
  assert.deepEqual(night.body.game.rules, garden.body.game.rules);
  assert.equal(night.body.game.presentation.time, 'night');

  const train = await request('/generate', { token, body: { kind: 'invent', text: 'хочу игру про поезда' } });
  assert.equal(train.status, 200);
  assert.equal(train.body.clarify.question, 'Сам вести поезд или строить железную дорогу?');
  // Запрет ребёнка сохраняется в intent, исходная фраза — нет.
  const calm = await request('/generate', { token, body: { kind: 'invent', text: 'я тучка, поливаю грядки, только без таймера' } });
  assert.equal(calm.status, 201);
  assert.deepEqual(calm.body.game.intent.forbidden, ['timer']);
});

test('v6 сервер: один остров и один дракон — найти малыша, гонка, свободная постройка; меняется то, чем занят игрок', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const { request, login } = await serve(t);
  const token = await login('Ясный Дракон 2');
  const make = async (text: string) => (await request('/generate', { token, body: { kind: 'invent', text } })).body;
  const search = await make('Я дракон на острове, хочу найти малыша по голосу');
  const race = await make('Я дракон, хочу гоняться с тенью вокруг острова');
  const free = await make('Хочу просто делать острова и мосты');
  assert.deepEqual([search.game.goal.type, race.game.goal.type, free.game.goal.type], ['explore', 'race', 'free']);
  assert.deepEqual(search.game.world.objects.filter((o: { kind: string }) => o.kind !== 'baby'), race.game.world.objects, 'тот же остров');
  assert.ok(search.report.ok && race.report.race.need <= race.report.race.rival);
  // Разные игры, а не перекраска: минимум два признака.
  assert.ok(isAnotherVariant(featuresOf(search.game)!, featuresOf(race.game)!));
  assert.ok(isAnotherVariant(featuresOf(race.game)!, featuresOf(free.game)!));
  // Мост ребёнка сохраняется новой версией; мост в занятую клетку — нет.
  const bridge = await request('/drafts/' + free.id + '/v6', { token, body: { build: 'bridge', x: 3, y: 3 } });
  assert.equal(bridge.status, 201);
  assert.ok(bridge.body.game.world.objects.some((o: { id: string }) => o.id === 'bridge-1'));
  assert.equal((await request('/drafts/' + free.id + '/v6', { token, body: { build: 'bridge', x: 4, y: 0 } })).status, 422);
  // «Убери таймер, оставь остров и мои мосты» в гонке.
  const calm = await request('/drafts/' + race.id + '/v6', { token, body: { text: 'убери таймер, оставь остров и мои мосты' } });
  assert.equal(calm.status, 201);
  assert.deepEqual(calm.body.game.goal, { type: 'reach', kind: 'beacon' });
  assert.deepEqual(calm.body.game.world, race.game.world);
  // Запрет ребёнка: «без гонок» на острове — не гонка.
  const noRace = await make('я дракон, гоняю над островом, только без гонок');
  assert.notEqual(noRace.game.goal.type, 'race');
});

test('v6 сервер: 3D-мир по фразе — пещеры и вулканы сохраняются, правка «строить дома» — новая версия, прежняя цела', async (t) => {
  delete process.env.VYDUM_V6;
  const off = await serve(t);
  const offToken = await off.login('Тихий Ёжик 7');
  assert.equal((await off.request('/v6/world3d', { token: offToken, body: { text: 'Хочу нырять в пещеры' } })).status, 404);
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const { request, login } = await serve(t);
  const token = await login('Ясный Дракон 2');
  assert.equal((await request('/v6/world3d', { body: { text: 'Хочу нырять в пещеры' } })).status, 401);
  const key = randomUUID();
  const dive = await request('/v6/world3d', { token, key, body: { text: 'Хочу нырять в подводные пещеры и выводить китёнка на свет', seed: 4 } });
  assert.equal(dive.status, 201);
  assert.equal(dive.body.world.theme, 'dive');
  assert.equal(dive.body.report.ok, true);
  // Повтор того же запроса — та же запись, без новой версии.
  const again = await request('/v6/world3d', { token, key, body: { text: 'Хочу нырять в подводные пещеры и выводить китёнка на свет', seed: 4 } });
  assert.equal(again.body.id, dive.body.id);
  const volcano = await request('/v6/world3d', { token, body: { text: 'Хочу летать между вулканами и зажигать маяки теплом из кратеров', seed: 4 } });
  assert.equal(volcano.body.world.quest.type, 'light');
  const built = await request('/v6/world3d', { token, body: { text: 'Оставь вулканы, но теперь хочу строить дома', baseId: volcano.body.id } });
  assert.equal(built.status, 201);
  assert.equal(built.body.parentId, volcano.body.id);
  assert.deepEqual(built.body.world.links, volcano.body.world.links);
  assert.deepEqual(built.body.world.quest, { type: 'build' });
  assert.deepEqual(built.body.kept, ['вулканы']);
  const kept = await request('/v6/world3d/' + volcano.body.id, { token });
  assert.deepEqual(kept.body.world, volcano.body.world, 'прежняя версия не изменилась');
  // Общий диалог для 3D: вернуть задание, оставив дома; таймера нет — ничего не меняем; непонятное — варианты.
  const back = await request('/v6/world3d', { token, body: { text: 'Верни маяки, оставь дома', baseId: built.body.id } });
  assert.equal(back.status, 201);
  assert.equal(back.body.parentId, built.body.id);
  assert.deepEqual(back.body.world.quest, volcano.body.world.quest);
  assert.ok(back.body.world.mechanics.interactions.includes('build-house'));
  assert.ok((await request('/v6/world3d', { token, body: { text: 'Убери таймер, оставь остров', baseId: volcano.body.id } })).body.nothing);
  const odd = await request('/v6/world3d', { token, body: { text: 'Сделай всё розовым', baseId: volcano.body.id } });
  assert.equal(odd.status, 422);
  assert.ok(odd.body.options.includes('Строить дома на этой карте'));
  // С картой, но про другой мир — новый мир без родителя.
  const giant = await request('/v6/world3d', { token, body: { text: 'Хочу бегать по лесу на спине великана', baseId: volcano.body.id } });
  assert.equal(giant.status, 201);
  assert.equal(giant.body.world.theme, 'giant');
  assert.equal(giant.body.parentId, null);
  // Без карты «оставь …» — не правка; чужой черновик не виден; в прежние списки 3D-мир не попадает.
  assert.notEqual((await request('/v6/world3d', { token, body: { text: 'Оставь вулканы, хочу строить дома' } })).body.intent.outcome, 'revise');
  const other = await login('Смелый Кит 5');
  assert.equal((await request('/v6/world3d/' + volcano.body.id, { token: other })).status, 404);
  assert.equal((await request('/v6/world3d', { token: other, body: { text: 'Оставь вулканы, хочу строить дома', baseId: volcano.body.id } })).status, 404);
  const drafts = await request('/drafts?v=1,2,4,5,6', { token });
  assert.ok(!JSON.stringify(drafts.body).includes('world3d'));
  const refused = await request('/v6/world3d', { token, body: { text: 'Хочу стрелять из пушки по вулканам' } });
  assert.equal(refused.body.intent.outcome, 'unsupported');
  assert.equal(refused.body.world, undefined);
});
