import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import type { GameV6 } from '../src/shared/v6/index.ts';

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



const CAFE = 'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.';

test('compose v6.1: без флага маршрута нет', async (t) => {
  delete process.env.VYDUM_V6;
  const { request, login } = await serve(t);
  const token = await login('Тихий Ёжик 8');
  assert.equal((await request('/v6/compose', { token, body: { text: CAFE } })).status, 404);
});

test('compose v6.1: фраза → доказанная игра, правка словами → новая версия с родителем, чужую не править', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const { request, login } = await serve(t);
  const token = await login('Добрый Енот 4');
  const key = randomUUID();
  const made = await request('/v6/compose', { token, key, body: { text: CAFE } });
  assert.equal(made.status, 201);
  const game = made.body.game as GameV6;
  assert.equal(game.revision.engine, 'v6.1');
  assert.equal(made.body.action, 'serve');
  assert.equal(made.body.proofTicks, 30);
  assert.equal(made.body.parentId, null);
  // Повтор с тем же ключом — та же запись, реестр не накручивается.
  const again = await request('/v6/compose', { token, key, body: { text: CAFE } });
  assert.equal(again.body.id, made.body.id);

  const edited = await request('/v6/compose', { token, body: { baseId: made.body.id, text: 'Теперь лёд тает, как только на него попадает солнце.' } });
  assert.equal(edited.status, 201);
  assert.equal(edited.body.parentId, made.body.id);
  assert.equal(edited.body.edit, 'ice-melts');
  assert.deepEqual((edited.body.game as GameV6).world, game.world, 'карта та же');
  assert.ok(edited.body.proofTicks > made.body.proofTicks, 'после правки путь длиннее');
  // Прежняя версия цела (отмена — открыть родителя).
  const parent = await request('/drafts/' + made.body.id + '/v6', { token });
  assert.equal(parent.status, 200);
  assert.equal((parent.body.game as GameV6).rules.length, game.rules.length);

  const same = await request('/v6/compose', { token, body: { baseId: edited.body.id, text: 'Пусть лёд тает на солнце' } });
  assert.equal(same.status, 200);
  assert.ok(same.body.nothing);
  const unknown = await request('/v6/compose', { token, body: { baseId: made.body.id, text: 'Пусть всё станет фиолетовым' } });
  assert.equal(unknown.status, 422);
  assert.equal(unknown.body.error, 'unknown_edit');
  assert.ok(unknown.body.options.length >= 1);

  // Чужой черновик: ни прочитать, ни править.
  const other = await login('Добрый Енот 5');
  const move={baseId:edited.body.id,sourceCell:23};
  assert.equal((await request('/v6/compose',{token:other,body:move})).status,404);
  for(const sourceCell of [12,13,16,20,99]){
    assert.equal((await request('/v6/compose',{token,body:{...move,sourceCell}})).status,422);
  }
  const moved=await request('/v6/compose',{token,body:move});
  assert.equal(moved.status,201);
  assert.equal(moved.body.parentId,edited.body.id);
  assert.ok(moved.body.proofTicks>0);
  assert.deepEqual(moved.body.game.rules,edited.body.game.rules);
  const old=structuredClone(edited.body.game.world);
  Object.assign(old.objects.find((o:{kind:string})=>o.kind==='source'),{x:1,y:2});
  assert.deepEqual(moved.body.game.world,old);
  assert.equal((await request('/v6/compose', { token: other, body: { baseId: made.body.id, text: 'Пусть лёд тает на солнце' } })).status, 404);
  assert.equal((await request('/drafts/' + made.body.id + '/v6', { token: other })).status, 404);
});

test('compose v6.1: три просьбы про дракона — разные действия; непонятная — вопрос с вариантами', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const { request, login } = await serve(t);
  const token = await login('Тихий Ёжик 9');
  const actions = [];
  for (const text of ['Дракон хочет готовить мороженое', 'Дракон хочет строить мосты', 'Дракон хочет вести стаю']) {
    const r = await request('/v6/compose', { token, body: { text } });
    assert.equal(r.status, 201, text + ' ' + JSON.stringify(r.body));
    actions.push(r.body.action);
  }
  assert.deepEqual(actions, ['serve', 'build', 'herd']);
  const unclear = await request('/v6/compose', { token, body: { text: 'Хочу чтобы было красиво' } });
  assert.equal(unclear.status, 200);
  assert.equal(unclear.body.clarify.options.length, 3);
});
