import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { strategy } from '../src/server/strategy.ts';
import { structureOf } from '../src/server/v6-registry.ts';
import { BLANK, center } from '../src/shared/hero-art.ts';
import { validateV6 } from '../src/shared/v6/contract.ts';

test('открытая игра v6 не содержит родительский черновик; рисунок, игра и разрешённая копия сохранены', async t => {
  const prior = process.env.VYDUM_V6;
  process.env.VYDUM_V6 = 'on';
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(':memory:');
  const ownerKey = randomUUID();
  const app = createApp({ store, origin, dist: 'dist', strategy: strategy(), ownerKey });
  t.after(async () => {
    if (app.listening) await new Promise<void>(resolve => app.close(() => resolve()));
    store.close();
    if (prior === undefined) delete process.env.VYDUM_V6;
    else process.env.VYDUM_V6 = prior;
  });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  const a = store.createSession('Добрый Енот 3', 60_000);
  const b = store.createSession('Тихий Ёжик 7', 60_000);
  type Actor = typeof a | 'reviewer' | null;
  async function call(path: string, who: Actor, body?: object, method?: string) {
    const response = await fetch(origin + '/api/' + path, {
      method: method ?? (body ? 'POST' : 'GET'),
      body: body && JSON.stringify(body),
      headers: {
        origin, connection: 'close', 'content-type': 'application/json', 'idempotency-key': randomUUID(),
        ...(who === 'reviewer' ? { authorization: 'Bearer ' + ownerKey } : who ? { cookie: 'vydum_local=' + who.secret } : {}),
      },
    });
    return { status: response.status, body: await response.json() };
  }

  const base = await call('v6/compose', a, {
    text: 'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.',
  });
  assert.equal(base.status, 201);
  const pixels = '32' + BLANK.slice(2);
  const child = await call('drafts/' + base.body.id + '/hero', a, { pixels });
  assert.equal(child.status, 201);
  assert.equal(child.body.game.revision.parent, base.body.id);
  const path = 'drafts/' + child.body.id + '/';
  const requested = await call(path + 'hero-review', a, { submit: true });
  assert.equal(requested.body.status, 'pending');
  const queue = await call('owner/heroes', 'reviewer');
  const [submitted] = queue.body.drawings;
  const reviewed = await call('owner/heroes', 'reviewer', {
    id: submitted.id, fingerprint: submitted.fingerprint, decision: 'approved',
  });
  assert.equal(reviewed.body.status, 'approved');
  const publication = await call(path + 'publish', a, { allowCopy: true });
  assert.equal(publication.status, 200);

  const publicId = publication.body.id;
  const opened = await call('published/' + publicId, null);
  assert.equal(opened.status, 200);
  assert.ok(!JSON.stringify(opened.body).includes(base.body.id));
  const publicGame = validateV6(opened.body.game);
  const storedGame = validateV6(child.body.game);
  const { engine, seed, edit } = storedGame.revision;
  assert.deepEqual(publicGame.revision, { parent: null, engine, seed, edit });
  assert.equal(publicGame.presentation.heroArt, center(pixels));
  assert.equal(structureOf(publicGame), structureOf(storedGame));
  assert.equal(opened.body.allowCopy, true);

  const feed = await call('feed?v=6', null);
  assert.ok(feed.body.games.some((item: { id: string }) => item.id === publicId));
  const own = await call(path + 'v6', a);
  assert.equal(own.body.parentId, base.body.id);
  assert.equal(own.body.game.revision.parent, base.body.id);

  const copy = await call('remix', b, { publication: publicId });
  assert.equal(copy.status, 201);
  assert.equal(copy.body.parentId, null);
  const copied = validateV6(copy.body.game);
  assert.deepEqual(copied.revision, { parent: null, engine, seed, edit: 'copy' });
  assert.equal(copied.presentation.heroArt, center(pixels));
  assert.equal(structureOf(copied), structureOf(storedGame));
  const copyReview = await call('drafts/' + copy.body.id + '/hero-review', b);
  assert.equal(copyReview.body.status, 'private');
});
