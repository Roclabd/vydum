import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openAiWorldStore } from '../src/server/ai-world/store.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { compile, step } from '../src/shared/ai-world/engine.ts';

const world = {
  title: 'Кот и сыр', goal: 'Найди сыр', hero: { name: 'кот', emoji: '🐈' },
  kinds: { cheese: { char: 's', name: 'сыр', emoji: '🧀' } },
  ground: ['....'], things: ['@..s'], main: 0,
  rules: [{ when: 'touch cheese', if: [], do: ['win'], say: 'Нашёл!' }],
};

test('ФТ-6: идея и правка проверяются до ИИ, а текст ответа до кэша и сохранения', async t => {
  const socket = createServer();
  await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
  const address = socket.address();
  assert(address && typeof address === 'object');
  const origin = 'http://127.0.0.1:' + address.port;
  await new Promise<void>(resolve => socket.close(() => resolve()));
  const store = openStore(':memory:');
  const { session, secret } = store.createSession('Ясный Лис 6', 60_000);
  const draft = store.aiWorlds.create(session.id, world, randomUUID());
  let calls = 0;
  const stages: string[] = [];
  const app = createApp({
    origin, store, dist: 'dist', aiWorldEnabled: true,
    aiWorldObserve: ({ stage }) => stages.push(stage),
    aiWorldProvider: { requestAiWorld: async () => {
      calls++;
      return {
        title: world.title, goal: calls === 2 ? 'точка ру' : world.goal, hero: world.hero,
        things: [{ id: 'cheese', name: 'сыр', emoji: '🧀', count: 1, body: 'item' }],
        zones: [], forms: [], main: 0,
        rules: [{ event: 'touch', thing: 'cheese', zone: '', if: [],
          then: [{ act: 'win', name: '', to: '', n: 0 }], say: calls === 1 ? 'Игра точка ру' : 'Нашёл!' }],
      };
    } },
  });
  t.after(async () => { await new Promise<void>(resolve => app.close(() => resolve())); store.close(); });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  async function post(text: string, edit = false) {
    const response = await fetch(origin + '/api/ai-worlds' + (edit ? '/' + draft.id + '/edit' : ''), {
      method: 'POST', headers: { origin, 'content-type': 'application/json',
        cookie: 'vydum_local=' + secret, 'idempotency-key': randomUUID() },
      body: JSON.stringify(edit ? { text, turn: 0 } : { text }),
    });
    return { status: response.status, data: await response.json() };
  }
  for (const text of ['дe*ил', 'TeLegrаm', 'восемь 000 один 23 четыре пять 67', 't . m e / demo']) {
    for (const edit of [false, true]) {
      const result = await post(text, edit);
      assert.equal(result.status, 422);
      assert.equal(result.data.error, 'unsafe_text');
    }
  }
  assert.equal(calls, 0);
  for (let i = 0; i < 2; i++) {
    const result = await post('Кот ищет сыр');
    assert.equal(result.status, 422);
    assert.ok(!JSON.stringify(result.data).includes('Игра точка ру'));
  }
  assert.equal(calls, 2);
  // Первая реплика отклонена в схеме, второй контакт сложился из заголовка и цели.
  assert.deepEqual(stages, ['schema', 'moderation']);
  assert.deepEqual(store.aiWorlds.listDrafts(session.id), [draft]);
  // Та же идея и та же механика с обычными текстами действительно проходят.
  assert.equal((await post('Кот ищет сыр')).status, 201);
  assert.equal(calls, 3);
});

test('ФТ-6: старый черновик с теперь недопустимым текстом не попадает в ленту', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, nickname TEXT, expires_at INTEGER)');
  const author = 'Ясный Лис 6';
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run('owner', author, Date.now() + 60_000);
  const store = openAiWorldStore(db, { compile, step });
  const draft = store.create('owner', world, 'draft');
  const setTitle = (title: string) => db.prepare('UPDATE ai_world_drafts SET world=? WHERE id=?')
    .run(JSON.stringify({ ...world, title }), draft.id);
  for (const title of ['теле*грам', 'т . ме / тест', 'восемь 000 один 23 четыре пять 67']) {
    setTitle(title);
    assert.throws(() => store.publish('owner', draft.id, author), { code: 'ai_world_invalid_snapshot' });
    assert.deepEqual(store.listPublic(), []);
  }
  setTitle(world.title);
  assert.equal(store.publish('owner', draft.id, author).world.title, world.title);
  assert.equal(store.listPublic().length, 1);
});
