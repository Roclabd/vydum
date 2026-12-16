import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { defaults, strategy } from '../src/server/strategy.ts';
import { componentsOf } from '../src/shared/mechanics/compose.ts';
import { COMPONENTS } from '../src/shared/mechanics/components.ts';
import { TEMPLATES } from '../src/shared/templates.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';

const fixtures: [string, string][] = JSON.parse(readFileSync(new URL('./fixtures/gen2-holdout.json', import.meta.url), 'utf8'));

test('40 контрольных фраз: HTTP-вход, повторное открытие, действия и победа измеряются отдельно', async t => {
  const socket = createServer();
  await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
  const addr = socket.address();
  assert.ok(addr && typeof addr !== 'string');
  await new Promise<void>(resolve => socket.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + addr.port;
  const store = openStore(':memory:');
  const before = process.env.VYDUM_V6;
  process.env.VYDUM_V6 = 'on';
  const app = createApp({ origin, store, dist: 'dist', strategy: strategy({ ...defaults, mode: 'economy' }),
    ownerKey: randomUUID(), specModels: [] });
  await new Promise<void>(resolve => app.listen(addr.port, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise<void>(resolve => app.close(() => resolve()));
    store.close();
    if (before === undefined) delete process.env.VYDUM_V6;
    else process.env.VYDUM_V6 = before;
  });
  assert.equal(fixtures.length, 40);
  let cookie = '', games = 0, correct = 0, wins = 0, necessary = 0;
  const missed: number[] = [];
  for (const [i, [text, expected]] of fixtures.entries()) {
    if (!(i % 15)) cookie = 'vydum_local=' + store.createSession('Ясный Дракон ' + (i + 1), 3600000).secret;
    const headers = { origin, cookie };
    const res = await fetch(origin + '/api/v6/compose', {
      method: 'POST', headers: { ...headers, 'idempotency-key': randomUUID(), 'content-type': 'application/json' },
      body: JSON.stringify({ text, seed: 1 }),
    });
    const body = await res.json();
    if (body.clarify) {
      assert.equal(res.status, 200);
      assert.ok(body.clarify.question && body.clarify.options.length && !body.game);
      if (expected === 'clarify') necessary++;
      else missed.push(i + 1);
      continue;
    }
    assert.equal(res.status, 201, text);
    games++;
    const open = await fetch(origin + '/api/drafts/' + body.id + '/v6', { headers });
    assert.equal(open.status, 200, text);
    const { game } = await open.json();
    assert.deepEqual(game, body.game);
    const actions = new Set([...componentsOf(game).flatMap(c => COMPONENTS[c].catalog),
      ...TEMPLATES.find(p => p.id === body.templateId)?.mids ?? []]);
    if (expected.split(' ').every(m => actions.has(m))) correct++;
    else missed.push(i + 1);
    const proof = certifyV6(game);
    if (proof && replayWins(game, proof)) wins++;
  }
  t.diagnostic(JSON.stringify({ prompts: fixtures.length, games, correct, wins, necessary, missed }));
  assert.equal(wins, games);
  assert.deepEqual(missed, []);
  assert.equal(necessary, fixtures.filter(([, target]) => target === 'clarify').length);
});
