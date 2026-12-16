import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openAiWorldStore } from '../src/server/ai-world/store.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { HttpError } from '../src/server/errors.ts';
import { compile, step } from '../src/shared/ai-world/engine.ts';

const world = {
  title: 'Кот и сыр', goal: 'Найди сыр', hero: { name: 'кот', emoji: '🐈' },
  kinds: { cheese: { char: 's', name: 'сыр', emoji: '🧀' } },
  ground: ['....'], things: ['@..s'], main: 0,
  rules: [{ when: 'touch cheese', if: [], do: ['win'], say: 'Нашёл!' }],
};
const legacy = { ...world, title: 'Старая игра', goal: 'Найди предмет',
  kinds: { cheese: { ...world.kinds.cheese, name: 'попы' } } };

test('one re-moderated legacy record does not hide a different owner draft; direct access stays fail closed', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-legacy-list-'));
  const dbPath = join(dir, 'stage.sqlite');
  const db = openStore(dbPath);
  const oldDb = new DatabaseSync(dbPath);
  const probe = createServer();
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>(resolve => probe.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const app = createApp({ store: db, origin, dist: 'dist', aiWorldEnabled: true });
  const listening = once(app, 'listening');
  app.listen(address.port, '127.0.0.1');
  await listening;
  t.after(async () => {
    app.closeAllConnections();
    await new Promise<void>(resolve => app.close(() => resolve()));
    oldDb.close();
    db.close();
    await rm(dir, { recursive: true, force: true });
  });

  const { session: owner, secret } = db.createSession('Ясный Лис 6', 60_000);
  const other = db.createSession('Смелый Кит 5', 60_000);
  const good = db.aiWorlds.create(owner.id, world, randomUUID());
  const old = db.aiWorlds.create(owner.id, { ...world, title: 'Прежняя игра' }, randomUUID());
  const separate = db.aiWorlds.create(other.session.id, { ...world, title: 'Соседняя игра' }, randomUUID());
  const goodPublic = db.aiWorlds.publish(owner.id, good.id, owner.nickname, randomUUID());
  const oldPublic = db.aiWorlds.publish(owner.id, old.id, owner.nickname, randomUUID());
  oldDb.prepare('UPDATE ai_world_drafts SET world=? WHERE id=?').run(JSON.stringify(legacy), old.id);
  oldDb.prepare('UPDATE ai_world_publications SET world=? WHERE id=?').run(JSON.stringify(legacy), oldPublic.id);
  const api = (path: string, method = 'GET', body?: object, token = secret) =>
    fetch(origin + '/api' + path, { method,
      headers: { Origin: origin, Cookie: 'vydum_local=' + token, 'Idempotency-Key': randomUUID(),
        'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const mine = await api('/ai-worlds');
  assert.equal(mine.status, 200);
  assert.deepEqual((await mine.json()).drafts.map((row: { id: string }) => row.id), [good.id]);
  const otherList = await api('/ai-worlds', 'GET', undefined, other.secret);
  assert.equal(otherList.status, 200);
  assert.deepEqual((await otherList.json()).drafts.map((row: { id: string }) => row.id), [separate.id]);
  for (const [path, method, body] of [
    ['/ai-worlds/' + old.id, 'GET', undefined],
    ['/ai-worlds/' + old.id + '/edit', 'POST', { text: 'Найди клад', turn: 0 }],
    ['/ai-worlds/' + old.id + '/publish', 'POST', {}],
    ['/ai-world-publications/' + oldPublic.id, 'GET', undefined],
  ] as const) {
    const response = await api(path, method, body);
    assert.equal(response.status, 500, path);
    const error = await response.json();
    assert.equal(error.error, 'ai_world_invalid_snapshot');
    assert.ok(!JSON.stringify(error).includes(legacy.kinds.cheese.name));
  }
  assert.equal((await api('/ai-worlds/' + good.id)).status, 200);
  const feed = await api('/feed?v=6');
  assert.equal(feed.status, 200);
  assert.deepEqual((await feed.json()).aiGames.map((row: { id: string }) => row.id), [goodPublic.id]);
  assert.equal(oldDb.prepare('SELECT count(*) AS total FROM ai_world_drafts WHERE owner=?').get(owner.id)?.total, 2);
  assert.equal(oldDb.prepare('SELECT count(*) AS total FROM ai_world_publications').get()?.total, 2);
});

test('owner listing does not swallow another HTTP error or a non-HTTP error', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, nickname TEXT, expires_at INTEGER)');
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run('owner', 'Ясный Лис 6', Date.now() + 60_000);
  let failure: Error | undefined;
  const store = openAiWorldStore(db, { compile(input) {
    if (failure) throw failure;
    return compile(input);
  }, step });
  store.create('owner', world, randomUUID());
  for (const error of [new HttpError(500, 'unrelated_storage_failure', 'probe'), new Error('ordinary 500'),
    new HttpError(422, 'ai_world_invalid_snapshot', 'wrong status')]) {
    failure = error;
    assert.throws(() => store.listDrafts('owner'), thrown => thrown === error);
  }
});

