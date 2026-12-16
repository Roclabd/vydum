import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { migrateIsland } from '../src/client/island/session.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { checkedSnapshot } from '../src/server/sync.ts';

const legacy = { version: 1, awake: true, rescued: false, bridges: [0, 2], houses: [1, 5] };

test('migration preserves original builds, mode, and terrain and refuses corrupt saves', () => {
  const old = JSON.stringify(legacy);
  const base = migrateIsland(old, 'build', false)!;
  const volcanic = migrateIsland(old, 'race', true)!;
  assert.deepEqual(JSON.parse(base), { version: 2, world: legacy, mode: 'build', raceEnabled: true, volcanic: false });
  assert.equal(migrateIsland(volcanic, 'search', true), volcanic);
  assert.equal(migrateIsland(volcanic, 'search', false), null);
  assert.equal(migrateIsland(JSON.stringify({ ...legacy, bridges: [1, 1] }), 'build', false), null);
  assert.equal(migrateIsland('corrupt', 'build', false), null);
  assert.equal(checkedSnapshot('island', base), true);
  assert.equal(checkedSnapshot('volcanic', volcanic), true);
  assert.equal(checkedSnapshot('island', volcanic), false);
  assert.equal(checkedSnapshot('garden', 'lakes-help'), true);
  assert.equal(checkedSnapshot('garden', 'custom-rule'), false);
});

test('private save HTTP API enforces profile, optimistic revisions, valid formats and durable resets', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-sync-'));
  const file = join(dir, 'db.sqlite');
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  const { port } = address;
  reservation.close();
  await once(reservation, 'close');
  const origin = 'http://127.0.0.1:' + port;
  let store = openStore(file);
  let server = createApp({ store, origin, dist: 'dist' }).listen(port, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await once(server, 'close');
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  const send = async (path: string, cookie?: string, method = 'GET', body?: object) => {
    const response = await fetch(origin + '/api/' + path, {
      method,
      headers: { Origin: origin, Connection: 'close', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body && JSON.stringify(body),
    });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return { status: response.status, body: await response.json(), cookie: response.headers.get('Set-Cookie') };
  };
  async function login() {
    const response = await send('session', undefined, 'POST', { nickname: 'Лунный Кот 7' });
    assert.equal(response.status, 201);
    const cookie = response.cookie!.split(';')[0];
    const profile: string = response.body.saveProfile;
    assert.equal((await send('session', cookie)).body.saveProfile, profile);
    return { cookie, profile };
  }
  const a = await login();
  const b = await login();
  const path = 'private-saves/garden';
  const put = (cookie: string, profile: string, revision: number, snapshot: string | null) =>
    send(path, cookie, 'PUT', { profile, revision, snapshot });
  const get = (user: typeof a) => send(path + '?profile=' + user.profile, user.cookie);
  assert.notEqual(a.profile, b.profile);
  assert.equal((await send(path)).status, 401);
  assert.deepEqual((await get(a)).body, { revision: 0, snapshot: null });
  assert.equal((await send(path + '?profile=' + a.profile, b.cookie)).status, 403);
  assert.equal((await put(b.cookie, a.profile, 0, 'lakes-help')).status, 403);
  assert.equal((await put(a.cookie, a.profile, 0, 'invalid')).status, 422);
  const [write, repeat] = await Promise.all([put(a.cookie, a.profile, 0, 'lakes-help'), put(a.cookie, a.profile, 0, 'lakes-help')]);
  assert.equal(write.status, 200);
  assert.deepEqual(write.body, { revision: 1, snapshot: 'lakes-help' });
  assert.deepEqual(repeat.body, write.body);
  const conflict = await put(a.cookie, a.profile, 0, null);
  assert.equal(conflict.status, 409);
  assert.deepEqual(conflict.body, write.body);
  assert.deepEqual((await get(b)).body, { revision: 0, snapshot: null });

  const world = migrateIsland(JSON.stringify(legacy), 'build', false)!;
  assert.equal((await send('private-saves/volcanic', a.cookie, 'PUT', { profile: a.profile, revision: 0, snapshot: world })).status, 422);
  assert.equal((await send('private-saves/island', a.cookie, 'PUT', { profile: a.profile, revision: 0, snapshot: world })).status, 200);
  assert.deepEqual((await put(a.cookie, a.profile, 1, null)).body, { revision: 2, snapshot: null });
  assert.equal((await put(a.cookie, a.profile, 1, 'lakes-help')).status, 409);

  server.close();
  await once(server, 'close');
  store.close();
  store = openStore(file);
  server = createApp({ store, origin, dist: 'dist' }).listen(port, '127.0.0.1');
  await once(server, 'listening');
  assert.deepEqual((await get(a)).body, { revision: 2, snapshot: null });
  assert.deepEqual((await send('private-saves/island?profile=' + a.profile, a.cookie)).body, { revision: 1, snapshot: world });
});
