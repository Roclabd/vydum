import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { strategy } from '../src/server/strategy.ts';
import { generateWorld3, reviseWorld3, validateWorld3 } from '../src/shared/v6/world3d-gen/index.ts';

test('карта принимает по одному дому только на участках с механикой строительства', () => {
  const build = reviseWorld3(generateWorld3('volcano', 4).world, 'build');
  const lot = build.nodes.find((node) => node.lot)!.id;
  const other = build.nodes.find((node) => !node.lot)!.id;
  assert.ok(validateWorld3({ ...build, houses: [lot] }).ok);
  assert.equal(validateWorld3({ ...build, houses: [lot, lot] }).ok, false);
  assert.equal(validateWorld3({ ...build, houses: [other] }).ok, false);
  assert.equal(validateWorld3({ ...build, houses: ['unknown'] }).ok, false);
  const explore = reviseWorld3(build, 'explore');
  assert.equal(validateWorld3({ ...explore, houses: [lot] }).ok, false);
});

test('3D-черновик сохраняет дома и исходную задачу из цепочки версий', async (t) => {
  const previous = process.env.VYDUM_JOURNEYS;
  process.env.VYDUM_JOURNEYS = 'on';
  t.after(() => {
    if (previous === undefined) delete process.env.VYDUM_JOURNEYS;
    else process.env.VYDUM_JOURNEYS = previous;
  });
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(':memory:');
  const app = createApp({ origin, store, dist: 'dist', strategy: strategy() });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await new Promise<void>((resolve) => app.close(() => resolve()));
    store.close();
  });
  async function login(nickname: string) {
    const response = await fetch(origin + '/api/session', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname }),
    });
    assert.equal(response.status, 201);
    return response.headers.get('set-cookie')!.split(';')[0];
  }
  const cookie = await login('Ясный Дракон 2');
  async function request(path: string, body?: object, key = randomUUID(), owner = cookie) {
    const response = await fetch(origin + '/api' + path, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { Origin: origin, Cookie: owner, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    });
    return { status: response.status, draft: await response.json() };
  }

  const endpoint = '/v6/world3d';
  for (const [text, mode] of [
    ['Хочу строить дома на вулканах', 'build'],
    ['Хочу просто плавать в пещерах без задания', 'explore'],
  ]) {
    const key = randomUUID();
    const first = await request(endpoint, { text }, key);
    assert.equal(first.status, 201);
    assert.equal(first.draft.world.quest.type, mode);
    const again = await request(endpoint, { text }, key);
    assert.equal(again.draft.id, first.draft.id);
    const source = await request(endpoint + '/' + first.draft.parentId);
    assert.deepEqual(source.draft.world.links, first.draft.world.links);
    const restore = await request(endpoint, { baseId: first.draft.id, text: 'Верни задание' });
    assert.deepEqual(restore.draft.world.quest, source.draft.world.quest);
  }
  const map = await request(endpoint, { text: 'Хочу зажечь один маяк на вулканах и больше тепла', seed: 4 });
  assert.equal(map.status, 201);
  assert.equal(map.draft.world.quest.beacons.length, 1);
  assert.equal(map.draft.world.mechanics.heat.decay, 12);
  assert.notDeepEqual(map.draft.world.quest, generateWorld3('volcano', map.draft.world.seed).world.quest);
  const built = await request(endpoint, { baseId: map.draft.id, text: 'Хочу строить дома' });
  assert.equal(built.status, 201);
  const lot = built.draft.world.nodes.find((node: { lot?: boolean }) => node.lot).id;
  const nonLot = built.draft.world.nodes.find((node: { lot?: boolean }) => !node.lot).id;
  assert.equal((await request(endpoint, { baseId: built.draft.id, house: nonLot })).status, 422);
  assert.equal((await request(endpoint, { baseId: map.draft.id, house: lot })).status, 422);
  const key = randomUUID();
  const toggle = { baseId: built.draft.id, house: lot };
  const other = await login('Смелый Кит 5');
  assert.equal((await request(endpoint, toggle, key, other)).status, 404);
  const [added, replay] = await Promise.all([request(endpoint, toggle, key), request(endpoint, toggle, key)]);
  assert.deepEqual([added.status, replay.status].sort(), [200, 201]);
  assert.deepEqual(added.draft, replay.draft);
  assert.equal(added.draft.parentId, built.draft.id);
  assert.equal(added.draft.world.revision.edit, 'house');
  assert.deepEqual(added.draft.world.houses, [lot]);
  assert.ok(added.draft.report.ok);
  assert.equal((await request(endpoint + '/' + built.draft.id)).draft.world.houses, undefined);
  assert.deepEqual((await request(endpoint + '/' + added.draft.id)).draft, added.draft);

  const explore = await request(endpoint, { baseId: added.draft.id, text: 'Убери задание' });
  assert.equal(explore.status, 201);
  assert.equal(explore.draft.world.quest.type, 'explore');
  assert.deepEqual(explore.draft.world.houses, [lot]);
  const back = await request(endpoint, { baseId: explore.draft.id, text: 'Верни маяк' });
  assert.equal(back.status, 201);
  assert.deepEqual(back.draft.world.quest, map.draft.world.quest);
  assert.deepEqual(back.draft.world.mechanics.heat, map.draft.world.mechanics.heat);
  assert.deepEqual(back.draft.world.houses, [lot]);
  const removed = await request(endpoint, { baseId: back.draft.id, house: lot });
  assert.equal(removed.status, 201);
  assert.deepEqual(removed.draft.world.houses, []);
  assert.ok(removed.draft.report.ok);

  const wrongTheme = await request(endpoint, { baseId: back.draft.id, text: 'Хочу нырять в пещеры', editOnly: true });
  assert.equal(wrongTheme.status, 422);
  assert.equal(wrongTheme.draft.error, 'unknown_edit');
  const cards = (await request('/drafts?v=5')).draft.journeys as Array<{ id: string; detail: string }>;
  assert.match(cards.find((card) => card.id === added.draft.id)!.detail, /Строительство \/ Домов · 1/);
  assert.match(cards.find((card) => card.id === explore.draft.id)!.detail, /Свободное исследование \/ Домов · 1/);
});
