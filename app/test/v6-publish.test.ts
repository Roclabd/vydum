import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { openV6Registry, structureKey, structureOf } from '../src/server/v6-registry.ts';
import { cloudGarden, cloudCity, type GameV6 } from '../src/shared/v6/index.ts';
import { archipelago } from '../src/shared/v6/island.ts';

async function serve(t: { after: (f: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), 'vydum-v6p-'));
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
  const request = async (path: string, init: { token?: string; key?: string; body?: object; method?: string } = {}) => {
    const response = await fetch(origin + '/api' + path, {
      method: init.method ?? (init.body ? 'POST' : 'GET'), body: init.body && JSON.stringify(init.body),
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
  return { request, login, store };
}

const renamed = (g: GameV6): GameV6 => ({
  ...g,
  presentation: { ...g.presentation, title: 'Другое название', hero: 'other-hero' },
  world: { ...g.world, objects: g.world.objects.map((o, i) => ({ ...o, id: 'o' + i })) },
  rules: g.rules.map((r, i) => ({ ...r, id: 'r' + i })),
});

test('реестр v6: обезличенное устройство, повтор без поиска, счётчик только по новым записям', () => {
  const store = openStore(':memory:');
  try {
    const { session } = store.createSession('Тихий Ёжик 7', 60_000);
    const garden = cloudGarden(0);
    const structure = structureOf(garden);
    assert.ok(!structure.includes(garden.presentation.title), 'в реестре нет названия');
    assert.ok(!structure.includes(garden.presentation.hero), 'в реестре нет героя');
    assert.equal(structureKey(structureOf(renamed(garden))), structureKey(structure), 'имя, название и id не делают новую механику');
    assert.notEqual(structureKey(structureOf(cloudCity(0))), structureKey(structure));

    const first = store.saveV6(session.id, garden, null, randomUUID());
    assert.deepEqual(first.proof, { check: 'trajectory', reused: false, uses: 1 });
    const key = randomUUID();
    const second = store.saveV6(session.id, renamed(garden), null, key);
    assert.deepEqual(second.proof, { check: 'trajectory', reused: true, uses: 2 });
    const again = store.saveV6(session.id, renamed(garden), null, key);
    assert.equal(again.id, second.id, 'повтор запроса — та же версия');
    assert.deepEqual(store.v6Registry().map((r) => r.uses), [2], 'повтор запроса не накручивает счётчик');

    const island = store.saveV6(session.id, archipelago('search'), null, randomUUID());
    assert.equal(island.proof.check, 'island');
    const free = store.saveV6(session.id, archipelago('free'), null, randomUUID());
    assert.equal(free.proof.check, 'sandbox');
    assert.equal(store.v6Registry().length, 3);
    for (const row of store.v6Registry()) assert.deepEqual(Object.keys(row).sort(), ['check', 'key', 'uses']);
  } finally {
    store.close();
  }
});

test('реестр v6: запись в БД не принимается на веру — неверная траектория отбрасывается, игра доказывается заново', () => {
  const db = new DatabaseSync(':memory:');
  const registry = openV6Registry(db);
  const garden = cloudGarden(0);
  const proof = registry.prove(garden)!;
  assert.equal(proof.reused, false);
  registry.record(garden, { ...proof, certificate: { trajectory: [{ cell: 0, ticks: 1 }], ticks: 1 } });
  const again = registry.prove(garden)!;
  assert.equal(again.reused, false, 'подложенная траектория не выигрывает — поиск заново');
  assert.ok(again.certificate && again.certificate.ticks > 0);
  db.prepare('UPDATE v6_mechanics SET proof = ?').run('{испорчено');
  assert.equal(registry.prove(garden)?.reused, false);
  db.close();
});

test('публикация v6: лента, открытие, копия с разрешения, отзыв; старые клиенты v6 не видят', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const { request, login } = await serve(t);
  const author = await login('Добрый Енот 3');
  const reader = await login('Тихий Ёжик 7');
  const made = await request('/generate', { token: author, body: { kind: 'invent', text: 'Я облачко. Поливаю цветы, но если долго стою на месте, получается озеро' } });
  assert.equal(made.status, 201);
  assert.deepEqual(made.body.proof, { check: 'trajectory', reused: false, uses: 1 });

  // Чужой черновик не публикуется.
  assert.equal((await request('/drafts/' + made.body.id + '/publish', { token: reader, body: {} })).status, 404);
  const key = randomUUID();
  const published = await request('/drafts/' + made.body.id + '/publish', { token: author, key, body: { allowCopy: true } });
  assert.equal(published.status, 200);
  assert.equal(published.body.withdrawn, false);
  const repeat = await request('/drafts/' + made.body.id + '/publish', { token: author, key, body: { allowCopy: true } });
  assert.equal(repeat.body.id, published.body.id, 'повтор публикации — та же запись');

  const feed6 = (await request('/feed?v=6')).body.games;
  const listing = feed6.find((g: { id: string }) => g.id === published.body.id);
  assert.deepEqual({ ...listing, publishedAt: 0 }, {
    id: published.body.id, version: 6, title: 'Облачко и сад', role: 'cloud', action: 'rain', goal: 'count', dim: '2d', author: 'Добрый Енот 3', publishedAt: 0,
  });
  for (const v of ['', '?v=2', '?v=4', '?v=5']) {
    assert.ok(!(await request('/feed' + v)).body.games.some((g: { id: string }) => g.id === published.body.id), 'старый клиент ' + v + ' v6 не видит');
  }

  const opened = await request('/published/' + published.body.id);
  assert.equal(opened.status, 200);
  assert.equal(opened.body.game.version, 6);
  assert.equal(opened.body.allowCopy, true);
  assert.equal(opened.body.author, 'Добрый Енот 3');

  const copyKey = randomUUID();
  const copy = await request('/remix', { token: reader, key: copyKey, body: { publication: published.body.id } });
  assert.equal(copy.status, 201);
  assert.equal(copy.body.game.version, 6);
  assert.equal(copy.body.parentId, null, 'копия не ссылается на чужой черновик');
  assert.equal(copy.body.game.revision.edit, 'copy');
  assert.equal(copy.body.proof.reused, true, 'то же устройство — доказательство из реестра');
  assert.equal((await request('/remix', { token: reader, key: copyKey, body: { publication: published.body.id } })).body.id, copy.body.id);
  assert.equal((await request('/drafts/' + copy.body.id + '/v6', { token: reader })).status, 200, 'копия — свой черновик читателя');

  // Отзыв: только автор; после — нет в ленте, не открывается, не копируется. Черновик автора цел.
  assert.equal((await request('/published/' + published.body.id, { token: reader, method: 'DELETE' })).status, 404);
  assert.equal((await request('/published/' + published.body.id, { token: author, method: 'DELETE' })).status, 200);
  assert.ok(!(await request('/feed?v=6')).body.games.some((g: { id: string }) => g.id === published.body.id));
  assert.equal((await request('/published/' + published.body.id)).status, 404);
  assert.equal((await request('/remix', { token: reader, body: { publication: published.body.id } })).status, 404);
  assert.equal((await request('/drafts/' + made.body.id + '/v6', { token: author })).status, 200);
});

test('публикация v6: без разрешения копия недоступна; остров публикуется; без флага v6 не видна', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const { request, login } = await serve(t);
  const author = await login('Добрый Енот 3');
  const reader = await login('Тихий Ёжик 7');
  const island = await request('/generate', { token: author, body: { kind: 'invent', text: 'Я дракон на острове, хочу найти малыша по голосу' } });
  assert.equal(island.status, 201);
  assert.equal(island.body.proof.check, 'island');
  const published = await request('/drafts/' + island.body.id + '/publish', { token: author, body: {} });
  assert.equal(published.status, 200);
  const opened = await request('/published/' + published.body.id);
  assert.equal(opened.body.allowCopy, false);
  assert.equal(opened.body.game.world.dim, '3d');
  assert.equal((await request('/remix', { token: reader, body: { publication: published.body.id } })).status, 404);
  const listing = (await request('/feed?v=6')).body.games.find((g: { id: string }) => g.id === published.body.id);
  assert.equal(listing.action, 'search');
  assert.equal(listing.dim, '3d');

  delete process.env.VYDUM_V6;
  assert.equal((await request('/published/' + published.body.id)).status, 404, 'без флага v6 не открывается');
  assert.ok(!(await request('/feed?v=6')).body.games.some((g: { id: string }) => g.id === published.body.id));
});

test('река в гору через сервер: фраза → игра → правка словами → новая версия с другим итогом жеста; публикуется', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const { request, login } = await serve(t);
  const token = await login('Добрый Енот 3');
  const made = await request('/generate', { token, body: { kind: 'invent', text: 'Я дракон, хочу, чтобы река текла в гору' } });
  assert.equal(made.status, 201);
  assert.equal(made.body.game.presentation.title, 'Река в гору');
  assert.equal(made.body.proof.check, 'trajectory');
  assert.ok(made.body.proofTicks > 0);
  const edited = await request('/drafts/' + made.body.id + '/v6', { token, body: { text: 'Пусть вода размывает камни' } });
  assert.equal(edited.status, 201);
  assert.equal(edited.body.parentId, made.body.id);
  assert.ok(edited.body.difference && edited.body.difference.before !== edited.body.difference.after);
  assert.equal((await request('/drafts/' + made.body.id + '/v6', { token })).body.game.rules.length, made.body.game.rules.length, 'прежняя версия цела');
  assert.equal((await request('/drafts/' + made.body.id + '/v6', { token, body: { another: true } })).status, 422, 'вариантов реки пока нет — честный отказ');
  const published = await request('/drafts/' + edited.body.id + '/publish', { token, body: {} });
  assert.equal(published.status, 200);
  const listing = (await request('/feed?v=6')).body.games.find((g: { id: string }) => g.id === published.body.id);
  assert.equal(listing.action, 'flow');
});
