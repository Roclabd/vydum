import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test, type TestContext } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { generateWorld3 } from '../src/shared/v6/world3d-gen/generate.ts';
import { islandSnapshot, restoreIsland } from '../src/client/island/session.ts';

async function fixture(t: TestContext) {
  const prior = process.env.VYDUM_JOURNEYS;
  process.env.VYDUM_JOURNEYS = 'on';
  const socket = createServer();
  await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
  const address = socket.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(':memory:');
  const app = createApp({ store, origin, dist: '/tmp' });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await new Promise<void>((resolve, reject) => app.close(error => error ? reject(error) : resolve()));
    store.close();
    if (prior === undefined) delete process.env.VYDUM_JOURNEYS;
    else process.env.VYDUM_JOURNEYS = prior;
  });
  const author = store.createSession('Тихий Ёжик 7', 60000);
  const player = store.createSession('Рыжий Кот 8', 60000);
  async function request(path: string, method: string, status: number, user?: typeof author, body?: object, key = randomUUID()) {
    const response = await fetch(origin + '/api' + path, {
      method,
      headers: {
        Origin: origin,
        'Idempotency-Key': key,
        ...(user ? { Cookie: 'vydum_local=' + user.secret } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body && JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    return data;
  }
  return { store, author, player, request };
}

test('Journey: гость играет по ссылке, другой профиль копирует, автор снимает публикацию', async t => {
  const { store, author, player, request } = await fixture(t);
  const world = generateWorld3('dive', 7).world;
  const draft = store.saveWorld3(author.session.id, world, null, randomUUID());
  const draftPath = '/v6/world3d/' + draft.id;
  const published = await request(draftPath + '/publish', 'POST', 200, author);
  const publicPath = '/journey-publications/' + published.id;
  assert.equal((await request(draftPath, 'GET', 200, author)).publicationId, published.id);
  const publicGame = await request(publicPath, 'GET', 200);
  assert.deepEqual(publicGame.world, world);
  assert.equal(publicGame.author, author.session.nickname);
  assert.equal(publicGame.report.ok, true);
  await request(draftPath, 'GET', 404, player);
  await request(publicPath + '/copy', 'POST', 401);
  const key = randomUUID();
  const copy = await request(publicPath + '/copy', 'POST', 201, player, undefined, key);
  assert.notEqual(copy.id, draft.id);
  assert.equal(copy.sourceId, published.id);
  assert.equal((await request(publicPath + '/copy', 'POST', 200, player, undefined, key)).id, copy.id);
  const copyPath = '/v6/world3d/' + copy.id;
  await request(copyPath, 'GET', 404, author);
  await request(publicPath, 'DELETE', 404, player);
  await request(publicPath, 'DELETE', 200, author);
  await request(publicPath, 'GET', 404);
  assert.deepEqual((await request(copyPath, 'GET', 200, player)).world, world);
});

test('Сад и острова: копия отдельно сохраняет правки и переживает отзыв оригинала', async t => {
  const { author, player, request } = await fixture(t);
  for (const slot of ['garden', 'island', 'volcanic'] as const) {
    const island = slot !== 'garden';
    const volcanic = slot === 'volcanic';
    const original = island ? islandSnapshot(restoreIsland(null, 'build', volcanic)) : 'lakes-help';
    const changed = island ? islandSnapshot(restoreIsland(null, 'search', volcanic)) : null;
    const savePath = '/private-saves/' + slot;
    const saved = await request(savePath, 'PUT', 200, author, { profile: author.session.id, revision: 0, snapshot: original });
    const { id } = await request(savePath + '/publish', 'POST', 200, author, { revision: saved.revision });
    assert.equal((await request(savePath + '?profile=' + author.session.id, 'GET', 200, author)).publicationId, id);
    const publicPath = '/shared-saves/' + id;
    const publication = await request(publicPath, 'GET', 200);
    assert.deepEqual([publication.slot, publication.snapshot, publication.revision, publication.owned], [slot, original, null, false]);
    const copy = await request(publicPath + '/copy', 'POST', 200, player, {});
    assert.equal((await request(publicPath + '/copy', 'POST', 200, player, {})).id, copy.id);
    const copyPath = '/shared-saves/' + copy.id;
    await request(copyPath, 'GET', 404);
    const privateCopy = await request(copyPath, 'GET', 200, player);
    assert.equal(privateCopy.sourceId, id);
    assert.deepEqual(privateCopy.gardenBase, publication.gardenBase);
    const updated = await request(copyPath, 'PUT', 200, player, {
      profile: player.session.id, revision: privateCopy.revision, snapshot: changed,
    });
    await request(copyPath + '/publish', 'POST', 409, player, { revision: privateCopy.revision });
    const publishedCopy = await request(copyPath + '/publish', 'POST', 200, player, { revision: updated.revision });
    assert.equal((await request('/shared-saves/' + publishedCopy.id, 'GET', 200)).sourceId, id);
    assert.equal((await request(publicPath, 'GET', 200)).snapshot, original);
    await request(publicPath, 'DELETE', 200, author);
    await request(publicPath, 'GET', 404);
    assert.equal((await request(copyPath, 'GET', 200, player)).snapshot, changed);
  }
});
