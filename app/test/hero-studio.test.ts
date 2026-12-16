import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { BLANK, center, heroRaster, isReadyHero, sticker, stamps } from '../src/shared/hero-art.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { strategy } from '../src/server/strategy.ts';
import { structureOf } from '../src/server/v6-registry.ts';
import { heroFigure } from '../src/client/studio/hero-figure.ts';
import { Color, Matrix4 } from 'three';
import { PALETTE } from '../src/shared/hero-art.ts';

test('студия: только непустой индексированный растр, готовые стикеры сверяются попиксельно', () => {
  for (const bad of [BLANK, '.', '0'.repeat(257), 'z'.repeat(256), '<svg>', {pixels: BLANK}]) {
    assert.equal(heroRaster.safeParse(bad).success, false);
  }
  for (const stamp of stamps) {
    const known = sticker(stamp.rows);
    assert.ok(isReadyHero(known));
    assert.equal(center(known), known);
    assert.ok(!isReadyHero('4' + known.slice(1)));
  }
});

test('студия HTTP: личный рисунок, ручное решение, снимок, замена, разрешённая копия и отзыв', async t => {
  const prior = process.env.VYDUM_V6;
  process.env.VYDUM_V6 = 'on';
  const socket = createServer();
  await new Promise<void>(r => socket.listen(0, '127.0.0.1', r));
  const address = socket.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>(r => socket.close(() => r()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(':memory:');
  const ownerKey = randomUUID();
  const app = createApp({ store, origin, dist: 'dist', strategy: strategy(), ownerKey });
  await new Promise<void>(r => app.listen(address.port, '127.0.0.1', r));
  t.after(async () => {
    if (app.listening) await new Promise<void>(r => app.close(() => r()));
    store.close();
    if (prior === undefined) delete process.env.VYDUM_V6;
    else process.env.VYDUM_V6 = prior;
  });
  const a = store.createSession('Добрый Енот 3', 60000), b = store.createSession('Тихий Ёжик 7', 60000);
  async function call(path: string, who: typeof a | null, body?: object, key = randomUUID(), method?: string) {
    const res = await fetch(origin + '/api/' + path, {
      method: method ?? (body ? 'POST' : 'GET'), body: body && JSON.stringify(body),
      headers: { origin, connection:'close', 'content-type': 'application/json', 'idempotency-key': key,
        ...(who ? { cookie: 'vydum_local=' + who.secret } : { authorization: 'Bearer ' + ownerKey }) },
    });
    return { status:res.status, body:await res.json() };
  }
  const base = await call('v6/compose', a, { text: 'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.' });
  assert.equal(base.status, 201);
  const draft = (id: string) => 'drafts/' + id + '/';
  const save = draft(base.body.id) + 'hero';
  const pixels = '32' + BLANK.slice(2);
  assert.equal((await call(save, b, { pixels })).status, 404);
  assert.equal((await call(save, a, { pixels, approved: true })).status, 422);
  assert.equal((await call(save, a, { pixels: BLANK })).status, 422);
  const key = randomUUID();
  const created = await call(save, a, { pixels }, key);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const d = created.body, path = draft(d.id);
  assert.equal((await call(save, a, { pixels }, key)).body.id, d.id);
  assert.equal(d.parentId, base.body.id);
  assert.equal(d.game.presentation.heroArt, center(pixels));
  assert.equal(structureOf(d.game), structureOf(base.body.game));
  assert.equal((await call(draft(base.body.id) + 'v6', a)).body.game.presentation.heroArt, undefined);
  assert.equal((await call(path + 'publish', a, {})).status, 422);
  assert.deepEqual((await call('owner/heroes', null)).body.drawings, []);
  assert.equal((await call(path + 'hero-review', a, { submit:true })).body.status, 'pending');
  assert.equal((await call(path + 'publish', a, {})).status, 422);
  const [submitted] = (await call('owner/heroes', null)).body.drawings;
  assert.equal(submitted.pixels, center(pixels));
  const review = { id:d.id, fingerprint:submitted.fingerprint, decision:'approved' };
  assert.equal((await call('owner/heroes', null, review)).status, 200);
  assert.equal((await call('owner/heroes', null, review)).status, 409);
  const published = await call(path + 'publish', a, { allowCopy:true });
  assert.equal(published.status, 200);
  const link = 'published/' + published.body.id;
  assert.equal((await call(link, b)).body.game.presentation.heroArt, center(pixels));
  const copy = await call('remix', b, { publication:published.body.id });
  assert.equal(copy.status, 201);
  assert.equal(copy.body.game.presentation.heroArt, center(pixels));
  assert.equal(copy.body.parentId, null);
  const ownCopy = draft(copy.body.id);
  assert.equal((await call(ownCopy + 'hero-review', b)).body.status, 'private');
  assert.equal((await call(ownCopy + 'publish', b, {})).status, 422);
  const restored = await call(ownCopy + 'hero', b, { pixels: null });
  assert.equal(restored.status, 201);
  assert.equal(restored.body.game.presentation.heroArt, undefined);
  assert.equal((await call(ownCopy + 'v6', b)).body.game.presentation.heroArt, center(pixels));
  const replacement = await call(path + 'hero', a, { pixels: '74' + BLANK.slice(2) });
  assert.equal(replacement.status, 201);
  assert.equal((await call(draft(replacement.body.id) + 'publish', a, {})).status, 422);
  await call(draft(replacement.body.id) + 'hero-review', a, {submit:true});
  const [pending] = (await call('owner/heroes', null)).body.drawings;
  assert.equal((await call('owner/heroes', null, {id:pending.id, fingerprint:pending.fingerprint, decision:'rejected'})).status, 200);
  assert.equal((await call(draft(pending.id) + 'publish', a, {})).status, 422);
  assert.equal((await call(link, b)).body.game.presentation.heroArt, center(pixels));
  assert.equal((await call(link, a, undefined, randomUUID(), 'DELETE')).status, 200);
  assert.equal((await call(link, b)).status, 404);
  assert.equal((await call(draft(copy.body.id) + 'v6', b)).body.game.presentation.heroArt, center(pixels));
  const known = await call(save, a, { pixels: sticker(stamps[0].rows) });
  const denied = await call(draft(known.body.id) + 'publish', a, { allowCopy:false });
  assert.equal(denied.status, 200);
  assert.equal((await call('remix', b, { publication:denied.body.id })).status, 404);

  // A disabled or incomplete reviewer must leave the image private, not stuck in a queue.
  await new Promise<void>(r => app.close(() => r()));
  const offline = createApp({ store, origin, dist: 'dist', strategy: strategy(), ownerKey: 'short' });
  await new Promise<void>(r => offline.listen(address.port, '127.0.0.1', r));
  try {
    assert.equal((await call(ownCopy + 'hero-review', b, { submit:true })).status, 503);
    assert.equal((await call(ownCopy + 'hero-review', b)).body.status, 'private');
    assert.equal((await call(ownCopy + 'publish', b, {})).status, 422);
  } finally { await new Promise<void>(r => offline.close(() => r())); }
});

test('студия 3D: один объёмный пиксель на каждую непрозрачную клетку, исходные цвета и пропорции', () => {
  const shape = heroFigure(center('23' + '.'.repeat(14) + '4' + BLANK.slice(17)));
  assert.equal(shape.count, 3);
  const position = new Matrix4(), color = new Color();
  const cells = [2,3,4].map((ink, i) => {
    shape.getColorAt(i, color);
    assert.equal(color.getHexString(), PALETTE[ink].slice(1));
    shape.getMatrixAt(i, position);
    return position.elements.slice(12, 14);
  });
  assert.equal(cells[0][0], cells[2][0]);
  assert.equal(cells[0][1], cells[1][1]);
  assert.ok(cells[0][0] < cells[1][0] && cells[0][1] > cells[2][1]);
  shape.dispose(); shape.geometry.dispose(); shape.material.dispose();
});
