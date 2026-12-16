import {editExamples,type Activity} from '../src/shared/activity.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { defaults, strategy } from '../src/server/strategy.ts';
import { emptyProgress } from '../src/shared/space.ts';

test('Space API: стратегия владельца, неизменяемые снимки, публикация и ремикс', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-space-'));
  const db = join(dir, 'store.sqlite');
  const addressProbe = createServer();
  await new Promise<void>((resolve) => addressProbe.listen(0, '127.0.0.1', resolve));
  const address = addressProbe.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>((resolve) => addressProbe.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(db);
  const engine = strategy({ ...defaults, mode: 'economy' });
  const app = createApp({ store, origin, dist: 'dist', strategy: engine });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await new Promise<void>((resolve) => app.close(() => resolve()));
    store.close();
    await rm(dir, { force: true, recursive: true });
  });
  type Request = { body?: object; cookie?: string; key?: string; method?: string };
  async function request(path: string, { body, cookie, key = randomUUID(), method }: Request = {}) {
    const response = await fetch(origin + '/api' + path, {
      method: method ?? (body ? 'POST' : 'GET'), body: body && JSON.stringify(body),
      headers: { Origin: origin, Cookie: cookie ?? '', 'Content-Type': 'application/json', 'Idempotency-Key': key },
    });
    return { status: response.status, value: await response.json(), headers: response.headers };
  }
  async function login(nickname: string) {
    const result = await request('/session', { body: { nickname } });
    assert.equal(result.status, 201);
    return result.headers.get('set-cookie')!.split(';')[0];
  }

  const cookie = await login('Ясный Дракон 2');
  const friend = await login('Смелый Кит 5');
  const body = { text: 'Хочу открыть кафе на летающих островах и доставлять мороженое другим драконам', seed: 4 };
  assert.equal((await request('/spaces', { body })).status, 401);
  const unsafe = await request('/spaces', { cookie, body: { text: body.text + ' Пиши на kid@example.org' } });
  assert.equal(unsafe.status, 422);
  assert.equal(unsafe.value.error, 'unsafe_text');
  const key = randomUUID();
  const parallel = await Promise.all([request('/spaces', { cookie, key, body }), request('/spaces', { cookie, key, body })]);
  assert.deepEqual(parallel.map((result) => result.status).sort(), [200, 201]);
  assert.deepEqual(parallel[0].value, parallel[1].value);
  assert.equal(parallel.find((result) => result.status === 201)!.headers.get('X-Vydum-Strategy'), 'economy');
  const root = parallel[0].value;
  assert.equal(root.parentId, null);
  assert.equal(root.sourceId, null);
  assert.deepEqual(root.progress, emptyProgress());
  assert.equal((await request('/spaces', { cookie, key, body: { ...body, seed: 5 } })).status, 422);

  engine.update({ ...defaults, mode: 'creative' });
  const creative = await request('/spaces', { cookie, body });
  assert.equal(creative.status, 201);
  assert.equal(creative.headers.get('X-Vydum-Strategy'), 'creative');
  assert.ok(creative.value.world.lands.length > root.world.lands.length);

  const editor = structuredClone(creative.value.world);
  const cafe = editor.items.find((item: { kind: string }) => item.kind === 'cafe');
  assert.ok(cafe);
  cafe.x = editor.lands[cafe.land].x;
  cafe.z = editor.lands[cafe.land].z;
  Object.assign(editor, { night: true, drift: true, glow: true });
  const land = editor.lands[0];
  for (let i = 0; i < 32; i++) {
    const angle = i / 32 * 2 * Math.PI;
    editor.items.push({
      id: 200 + i, kind: 'tree', land: 0, scale: .35, behavior: 'still',
      x: land.x + Math.cos(angle) * land.r * .8,
      z: land.z + Math.sin(angle) * land.r * land.stretch * .8,
    });
  }
  const dragon = editor.items.find((item: { kind: string }) => item.kind === 'dragon');
  const progress = { ...emptyProgress(), score: 1, done: [dragon.id] };
  const edit = { baseId: creative.value.id, world: editor, progress };
  assert.ok(JSON.stringify(edit).length > 4096, 'Space поддерживает снимки крупнее старого лимита API');
  assert.equal((await request('/spaces/' + creative.value.id, { cookie: friend })).status, 404);
  assert.equal((await request('/spaces', { cookie: friend, body: edit })).status, 422);
  assert.equal((await request('/spaces', { cookie, body: { ...edit, progress: { ...progress, done: [255] } } })).status, 422);
  const impossible = { ...editor, items: editor.items.filter((item: { kind: string }) => item.kind !== 'cafe') };
  assert.equal((await request('/spaces', { cookie, body: { ...edit, world: impossible } })).status, 422);
  assert.equal((await request('/spaces', { cookie, body: { ...edit, world: { ...editor, script: 'new Function()' } } })).status, 422);

  const saved = await request('/spaces', { cookie, body: edit });
  assert.equal(saved.status, 201);
  assert.equal(saved.value.parentId, creative.value.id);
  assert.deepEqual(saved.value.world, editor);
  assert.deepEqual(saved.value.progress, progress);
  assert.deepEqual((await request('/spaces/' + creative.value.id, { cookie })).value.world, creative.value.world);
  const copy = await request('/spaces', { cookie, body: { copyId: saved.value.id } });
  assert.equal(copy.status, 201);
  assert.equal(copy.value.sourceId, saved.value.id);
  assert.equal(copy.value.parentId, null);
  assert.deepEqual(copy.value.progress, progress);

  const publishPath = '/spaces/' + saved.value.id + '/publish';
  assert.equal((await request(publishPath, { cookie: friend, body: {} })).status, 404);
  const publishKey = randomUUID();
  const receipt = await request(publishPath, { cookie, key: publishKey, body: {} });
  assert.equal(receipt.status, 200);
  const { id } = receipt.value;
  assert.deepEqual((await request(publishPath, { cookie, key: publishKey, body: {} })).value, receipt.value);
  assert.equal((await request('/spaces/' + saved.value.id, { cookie })).value.publicationId, id);
  const playPath = '/spaces/play/' + id;
  const published = await request(playPath);
  assert.equal(published.status, 200);
  assert.deepEqual(published.value, { id, world: editor, progress, author: 'Ясный Дракон 2' });
  const publicListing = await request('/spaces');
  assert.deepEqual(publicListing.value.mine, []);
  assert.deepEqual(publicListing.value.feed, [{ id, theme: 'cloud', hero: 'dragon', author: 'Ясный Дракон 2' }]);
  assert.ok((await request('/spaces', { cookie })).value.mine.some((entry: { publicationId?: string }) => entry.publicationId === id));

  const remixKey = randomUUID();
  const remix = await request('/spaces', { cookie: friend, key: remixKey, body: { remixId: id } });
  assert.equal(remix.status, 201);
  assert.equal(remix.value.parentId, null);
  assert.equal(remix.value.sourceId, id);
  assert.deepEqual(remix.value.world, editor);
  const sequel = await request('/spaces', { cookie: friend, body: { ...edit, baseId: remix.value.id, world: { ...editor, glow: false } } });
  assert.equal(sequel.status, 201);
  assert.equal(sequel.value.sourceId, id);
  assert.ok((await request(playPath)).value.world.glow);
  const reopened = openStore(db);
  try {
    assert.deepEqual(reopened.spacePublished(id), published.value);
    assert.deepEqual(reopened.priorSpace(store.session(friend.split('=')[1])!.id, remixKey)?.draft, remix.value);
  } finally {
    reopened.close();
  }

  assert.equal((await request(playPath, { cookie: friend, method: 'DELETE' })).status, 404);
  assert.equal((await request(playPath, { cookie, method: 'DELETE' })).status, 200);
  assert.equal((await request(playPath, { cookie, method: 'DELETE' })).status, 200);
  assert.equal((await request(playPath)).status, 404);
  assert.equal((await request('/spaces', { cookie: friend, body: { remixId: id } })).status, 422);
  assert.equal((await request('/spaces', { cookie: friend, key: remixKey, body: { remixId: id } })).status, 200);
  assert.equal((await request(publishPath, { cookie, key: publishKey, body: {} })).status, 410);
  assert.deepEqual((await request('/spaces', { cookie: friend })).value.feed, []);

  for (const [theme,text] of Object.entries({
    robot:'Программирую шаги робота по следам со штампами', race:'Гонки на облаках', rail:'Управление железной дорогой', pets:'Магазин необычных питомцев',
    gravity:'Экспедиция в мир с изменяемой гравитацией', city:'Строительство города для великанов',
  })) {
    // Independent author per theme; the friend still exercises foreign access.
    const cookie = await login('Ясный Дракон 2');
    const created=await request('/spaces',{cookie,body:{text,seed:123}});
    assert.equal(created.status,201,text);
    const {id,world,progress}=created.value;
    assert.equal(world.theme,theme);
    assert.equal(world.levels.length,3);
    const ownPath='/spaces/'+id;
    const edit=editExamples[theme as Activity['theme']][0];
    const change={baseId:id,edit};
    assert.equal((await request('/spaces',{cookie:friend,body:change})).status,404);
    assert.equal((await request('/spaces',{cookie,body:{...change,edit:'Напиши на kid@example.org'}})).value.error,'unsafe_text');
    assert.equal((await request('/spaces',{cookie,body:{...change,edit:'Укрась звёздами'}})).value.error,'unknown_edit');
    const changed=await request('/spaces',{cookie,body:change});
    assert.equal(changed.status,201,edit);
    assert.equal(changed.value.parentId,id);
    assert.equal(changed.value.world.seed,world.seed);
    assert.notDeepEqual(changed.value.world.levels,world.levels);
    assert.deepEqual((await request(ownPath,{cookie})).value.world,world);
    const advance={body:{stage:1}};
    assert.equal((await request(ownPath+'/stage',{cookie:friend,...advance})).status,404);
    assert.ok((await request(ownPath+'/stage',{cookie,body:{stage:3}})).status>=400);
    assert.equal((await request(ownPath+'/stage',{cookie,...advance})).status,200);
    assert.equal((await request(ownPath,{cookie})).value.stage,1);
    const pub=await request('/spaces/'+id+'/publish',{cookie,body:{}});
    assert.equal(pub.status,200);
    const remixId=pub.value.id;
    const url='/spaces/play/'+remixId;
    assert.deepEqual((await request(url)).value.world,world);
    const copy=await request('/spaces',{cookie:friend,body:{remixId}});
    assert.deepEqual(copy.value.world,world);
    assert.equal((await request(url)).value.stage,undefined);
    assert.equal((await request('/spaces/'+copy.value.id,{cookie:friend})).value.stage,0);
    assert.equal((await request(url,{cookie,method:'DELETE'})).status,200);
    assert.deepEqual((await request('/spaces/'+copy.value.id,{cookie:friend})).value.world,world);
    const body={baseId:id,text:text+' сложнее',seed:456};
    assert.equal((await request('/spaces',{cookie:friend,body})).status,422);
    const next=await request('/spaces',{cookie,body});
    assert.equal(next.value.parentId,id);
    assert.notDeepEqual(next.value.world.levels,world.levels);
    assert.ok((await request('/spaces',{cookie,body:{baseId:id,world,progress}})).status>=400);
  }
});
