import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { boardMove, startBoard } from '../src/shared/v6/board.ts';
import { parseV6 } from '../src/shared/v6/index.ts';
import { GENERATED_CARDS, generatedCardFor } from '../src/shared/v6/generated-cards.ts';

test('30 simultaneous local players on one IP can log in and take a first move without a model', async t => {
  const prior = process.env.VYDUM_V6;
  process.env.VYDUM_V6 = 'on';
  const store = openStore(':memory:');
  let providerCalls = 0;
  const mustStayOffline = async (): Promise<never> => {
    providerCalls++;
    throw new Error('classroom request reached a provider');
  };
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const app = createApp({
    origin: base, store, dist: 'dist', generatedEnabled: true, generatedDrafts: true,
    generatedDailyCalls: 30, generatedProvider: { complete: mustStayOffline },
    generator: { mode: 'fable', generate: mustStayOffline },
  });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await new Promise<void>(resolve => app.close(() => resolve()));
    store.close();
    if (prior === undefined) delete process.env.VYDUM_V6;
    else process.env.VYDUM_V6 = prior;
  });
  async function req(path: string, body: object, cookie = '') {
    const response = await fetch(base + '/api/' + path, {
      method: 'POST', headers: {
        // The socket really is one IP. Do not send a forwarded address.
        Origin: base, Cookie: cookie, 'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], data };
  }
  const login = () => req('session', { nickname: 'Тихий Ёжик 7' });
  const sessions = await Promise.all(Array.from({ length: 30 }, login));
  for (const s of sessions) assert.equal(s.status, 201);
  assert.equal(new Set(sessions.map(s => s.data.saveProfile)).size, 30);
  assert.ok(sessions.every(s => s.cookie));

  const text = GENERATED_CARDS[0].text;
  const plan = generatedCardFor(text);
  assert.ok(plan);
  const move = plan.compiled.proof.certificate.trajectory[0];
  const local = { text, generationMode: 'draft' };
  const transport = { kind: 'invent', ...local };
  const results = [
    // Current client with «Играть сразу» and the older generate transport.
    ...await Promise.all(sessions.map(s => req('v6/compose', local, s.cookie))),
    ...await Promise.all(sessions.map(s => req('generate', transport, s.cookie))),
  ];
  for (const { status, data } of results) {
    assert.equal(status, 201, data.error);
    const game = parseV6(data.game);
    assert.ok(game);
    const initial = startBoard(game);
    const first = boardMove(initial, move.cell).state;
    assert.notDeepEqual(first, initial.state);
    assert.ok(!first.error);
  }
  assert.equal(new Set(results.map(r => r.data.id)).size, 60);
  assert.equal(providerCalls, 0);

  // The potentially paid legacy class is still capped at 24 requests/IP.
  const paid = await req('generate', { kind: 'idea', text: 'Кот собирает яблоки' }, sessions[1].cookie);
  assert.equal(paid.status, 429);
  assert.equal(paid.data.error, 'rate_limit');
  assert.equal(providerCalls, 0);

  for (let i = 0; i < 5; i++) assert.equal((await req('generate', transport, sessions[0].cookie)).status, 201);
  assert.equal((await req('generate', transport, sessions[0].cookie)).status, 429); // Same old per-user limit.

  const more = await Promise.all(Array.from({ length: 30 }, login));
  for (const s of more) assert.equal(s.status, 201);
  assert.equal((await login()).status, 429);
  assert.equal(providerCalls, 0);
});
