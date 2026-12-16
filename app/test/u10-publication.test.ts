import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { HttpError } from '../src/server/errors.ts';
import { PublicationRateError } from '../src/server/publication-budget.ts';
import { createApp } from '../src/server/http.ts';
import { games } from '../src/shared/game.ts';
import { emptyProgress } from '../src/shared/space.ts';
import { createCloudTrail } from '../src/shared/cloud-trail.ts';
import { cloudGarden } from '../src/shared/v6/index.ts';
import { generateWorld3 } from '../src/shared/v6/world3d-gen/index.ts';
import type { AiWorld } from '../src/shared/ai-world/engine.ts';

const nickname = 'Тихий Ёжик 7';
const blocked = (e: unknown) => e instanceof PublicationRateError &&
  e instanceof HttpError && e.status === 429 && e.code === 'rate_limit';
const ai: AiWorld = {
  title: 'Сад', goal: 'Дойди до дерева', hero: { name: 'кот', emoji: '🐈' },
  kinds: { gate: { name: 'дерево', emoji: '🌳', char: 'g' } },
  ground: ['...'], things: ['@.g'], rules: [{ when: 'touch gate', if: [], do: ['win'] }], main: 0,
};

test('five new publications share one rolling budget across all feeds, profiles are separate, and SQLite restart keeps it', t => {
  const temp = mkdtempSync(join(tmpdir(), 'vydum-u10-'));
  const file = join(temp, 'db.sqlite');
  let store = openStore(file);
  t.after(() => {
    store.close();
    assert.equal(dirname(resolve(temp)), resolve(tmpdir()));
    rmSync(temp, { recursive: true, force: true });
  });
  const start = Date.now();
  let time = start;
  t.mock.method(Date, 'now', () => time);
  const a = store.createSession(nickname, 200_000).session;
  const b = store.createSession(nickname, 200_000).session;
  const legacy = store.save(a.id, games.quiet, null, randomUUID());
  const legacyKey = randomUUID();
  const first = store.publish(a, legacy.id, legacyKey);
  assert.ok(first);

  time += 1000;
  const v6 = store.saveV6(a.id, cloudGarden(), null, randomUUID());
  const v6Key = randomUUID();
  const publicV6 = store.publishV6(a, v6.id, v6Key, true);
  assert.ok(publicV6);
  const space = store.saveSpace(a.id, { world: createCloudTrail(5), progress: emptyProgress() }, randomUUID(), 'new');
  assert.ok(space);
  const spaceKey = randomUUID();
  const publicSpace = store.publishSpace(a, space.draft.id, spaceKey);
  assert.ok(publicSpace);
  const journey = store.saveWorld3(a.id, generateWorld3('giant', 2).world, null, randomUUID());
  const journeyKey = randomUUID();
  const publicJourney = store.publishJourney(a, journey.id, journeyKey);
  assert.ok(publicJourney);
  const cloud = { slot: 'garden', author: a.nickname, snapshot: 'lakes-help', revision: 1, sourceId: null, sourceKey: 'garden' } as const;
  const publicCloud = store.publishSave(a.id, cloud);
  assert.ok(publicCloud);

  // The backend writes exactly one active entry per version, with the old shapes.
  const baseline = store.feed();
  assert.equal(baseline.filter(g => g.id === first.id).length, 1);
  assert.ok(!('version' in baseline[0]));
  assert.equal(store.feed([], true)[0]?.id, publicV6.id);
  assert.equal(store.spacePublished(publicSpace.id)?.author, nickname);
  assert.equal(store.journeyPublished(publicJourney.id)?.author, nickname);
  assert.equal(store.sharedSave(publicCloud)?.author, nickname);
  assert.ok(store.publishedV6(publicV6.id)?.allowCopy);

  const aiDraft = store.aiWorlds.create(a.id, ai, randomUUID());
  const another = store.save(a.id, games.quiet, null, randomUUID());
  const modelKey = randomUUID();
  assert.throws(() => store.aiWorlds.publish(a.id, aiDraft.id, a.nickname, modelKey), blocked);
  assert.throws(() => store.publish(a, another.id, randomUUID()), blocked);
  assert.throws(() => store.publishSave(a.id, { ...cloud, revision: 2 }), blocked);
  const nextV6 = store.saveV6(a.id, cloudGarden(2), null, randomUUID());
  const nextSpace = store.saveSpace(a.id, { world: createCloudTrail(6), progress: emptyProgress() }, randomUUID(), 'newer');
  assert.ok(nextSpace);
  const nextJourney = store.saveWorld3(a.id, generateWorld3('giant', 3).world, null, randomUUID());
  assert.throws(() => store.publishV6(a, nextV6.id, randomUUID()), blocked);
  assert.throws(() => store.publishSpace(a, nextSpace.draft.id, randomUUID()), blocked);
  assert.throws(() => store.publishJourney(a, nextJourney.id, randomUUID()), blocked);
  assert.equal(store.aiWorlds.listPublic().length, 0);

  // Receipts and duplicate active versions return the existing id, even at the cap.
  for (const key of [legacyKey, randomUUID()]) assert.deepEqual(store.publish(a, legacy.id, key), first);
  for (const key of [v6Key, randomUUID()]) assert.deepEqual(store.publishV6(a, v6.id, key), publicV6);
  for (const key of [spaceKey, randomUUID()]) assert.deepEqual(store.publishSpace(a, space.draft.id, key), publicSpace);
  for (const key of [journeyKey, randomUUID()]) assert.deepEqual(store.publishJourney(a, journey.id, key), publicJourney);
  assert.equal(store.publishSave(a.id, cloud), publicCloud);
  assert.notEqual(store.publishSave(b.id, { ...cloud, author: b.nickname }), publicCloud);

  // Keeping a tombstone prevents resetting the cap by withdrawing an entry.
  assert.ok(store.withdraw(a.id, first.id));
  assert.deepEqual(store.publish(a, legacy.id, legacyKey), { id: first.id, withdrawn: true });
  assert.equal(store.published(first.id), undefined);
  assert.throws(() => store.publish(a, legacy.id, randomUUID()), blocked);
  time = start + 59_999;
  assert.throws(() => store.aiWorlds.publish(a.id, aiDraft.id, a.nickname, modelKey), blocked);
  time = start + 60_000; // first slot expires, four later slots remain occupied
  const publicAi = store.aiWorlds.publish(a.id, aiDraft.id, a.nickname, modelKey);
  assert.equal(store.aiWorlds.publish(a.id, aiDraft.id, a.nickname, modelKey).id, publicAi.id);
  assert.equal(store.aiWorlds.publish(a.id, aiDraft.id, a.nickname, randomUUID()).id, publicAi.id);
  assert.equal(store.aiWorlds.listPublic().length, 1);

  store.close();
  store = openStore(file);
  // A normal API must see a previous AI publication before AI initializes on restart.
  assert.throws(() => store.publish(a, another.id, randomUUID()), blocked);
  time = start + 61_000;
  const fresh = store.publish(a, legacy.id, randomUUID());
  assert.ok(fresh && fresh.id !== first.id);
  assert.deepEqual(store.publish(a, legacy.id, legacyKey), { id: first.id, withdrawn: true });
  assert.equal(store.feed().filter(x => x.id === fresh.id).length, 1);
  assert.equal(store.feed().some(x => x.id === first.id), false);
});

test('AI HTTP does not meter publish retries or withdrawal as new entries', async t => {
  const socket = createServer();
  await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
  const address = socket.address();
  assert.ok(address && typeof address === 'object');
  const origin = 'http://127.0.0.1:' + address.port;
  await new Promise<void>(resolve => socket.close(() => resolve()));
  const store = openStore(':memory:');
  const owner = store.createSession(nickname, 60_000);
  const friend = store.createSession('Ясный Дракон 2', 60_000);
  const app = createApp({ store, origin, dist: 'dist', aiWorldEnabled: true });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  t.after(async () => { await new Promise<void>(resolve => app.close(() => resolve())); store.close(); });
  async function req(path: string, method: 'GET' | 'POST' | 'DELETE', secret = owner.secret, key = randomUUID()) {
    const response = await fetch(origin + '/api/' + path, { method,
      headers: { Origin: origin, 'Content-Type': 'application/json', 'Idempotency-Key': key, Cookie: 'vydum_local=' + secret },
      body: method === 'POST' ? '{}' : undefined,
    });
    return { status: response.status, data: await response.json() };
  }
  for (let i = 0; i < 4; ++i) {
    const version = store.save(owner.session.id, games.quiet, null, randomUUID());
    assert.ok(store.publish(owner.session, version.id, randomUUID()));
  }
  const key = randomUUID();
  const version = store.aiWorlds.create(owner.session.id, ai, randomUUID());
  const path = 'ai-worlds/' + version.id + '/publish';
  const first = await req(path, 'POST', owner.secret, key);
  assert.equal(first.status, 201);
  const publicId = first.data.id;
  const newer = store.aiWorlds.create(owner.session.id, ai, randomUUID());
  const denied = await req('ai-worlds/' + newer.id + '/publish', 'POST');
  assert.equal(denied.status, 429);
  assert.equal(denied.data.error, 'rate_limit');
  for (let i = 0; i < 20; ++i) {
    const repeated = await req(path, 'POST', owner.secret, i % 2 ? key : randomUUID());
    assert.deepEqual(repeated, first);
  }
  const visible = await req('feed?v=6', 'GET', friend.secret);
  assert.equal(visible.status, 200);
  assert.deepEqual(visible.data.aiGames.map((g: { id: string }) => g.id), [publicId]);
  assert.equal((await req('feed', 'GET', friend.secret)).data.aiGames, undefined);
  const publicPath = 'ai-world-publications/' + publicId;
  assert.equal((await req(publicPath, 'GET', friend.secret)).status, 200);
  assert.equal((await req(publicPath, 'DELETE')).status, 200);
  assert.equal((await req(publicPath, 'GET', friend.secret)).status, 404);
  assert.deepEqual(await req(path, 'POST', owner.secret, key), first);
  assert.equal((await req(path, 'POST')).status, 429); // A fresh repost is a new row.
  assert.deepEqual((await req('feed?v=6', 'GET', friend.secret)).data.aiGames, []);
});

test('HTTP admits exactly five distinct versions in a burst; retries still work at capacity and create no duplicate feed entries', async t => {
  const server = createServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const origin = 'http://127.0.0.1:' + address.port;
  await new Promise<void>(resolve => server.close(() => resolve()));
  const store = openStore(':memory:');
  const owner = store.createSession(nickname, 60_000);
  const friend = store.createSession('Ясный Дракон 2', 60_000);
  const app = createApp({ store, origin, dist: 'dist' });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  t.after(async () => { await new Promise<void>(resolve => app.close(() => resolve())); store.close(); });
  const cookie = (secret: string) => 'vydum_local=' + secret;
  async function req(path: string, method: 'GET' | 'POST' = 'GET', token = friend.secret, key = randomUUID()) {
    const response = await fetch(origin + '/api/' + path, { method,
      headers: { Origin: origin, 'Content-Type': 'application/json', 'Idempotency-Key': key, Cookie: cookie(token) },
      body: method === 'POST' ? '{}' : undefined,
    });
    return { status: response.status, data: await response.json() };
  }
  const pub = (id: string, key = randomUUID()) => req('drafts/' + id + '/publish', 'POST', owner.secret, key);
  const drafts = Array.from({ length: 10 }, () => store.save(owner.session.id, games.quiet, null, randomUUID()));
  const firstKey = randomUUID();
  const first = await pub(drafts[0].id, firstKey);
  assert.equal(first.status, 200);
  const burst = await Promise.all(drafts.slice(1).map(d => pub(d.id)));
  assert.equal(burst.filter(x => x.status === 200).length, 4);
  assert.equal(burst.filter(x => x.status === 429 && x.data.error === 'rate_limit').length, 5);
  for (let i = 0; i < 24; ++i) {
    const result = await pub(drafts[0].id, i % 2 ? randomUUID() : firstKey);
    assert.deepEqual(result, first);
  }
  const feed = await req('feed');
  assert.equal(feed.status, 200);
  assert.equal(feed.data.games.length, 5);
  assert.equal(feed.data.games.filter((game: { id: string }) => game.id === first.data.id).length, 1);
  const fromFriend = await req('published/' + first.data.id);
  assert.equal(fromFriend.status, 200);
  assert.deepEqual(fromFriend.data.game, games.quiet);
});
