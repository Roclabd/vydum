import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { generatedTemplateStore } from '../src/server/generated-template-store.ts';

const plan = {
  role: 'cat',
  objects: [{ kind: 'star', x: 0, y: 0 }, { kind: 'star', x: 2, y: 0 }, { kind: 'bridge', x: 1, y: 2 }],
  rules: [
    { when: 'star', if: [], then: [{ add: 'count', value: 1 }, { become: 'studied' }] },
    { when: 'bridge', if: [{ var: 'count', gte: 2 }], then: [{ become: 'alibi' }] },
  ],
  goal: { kind: 'alibi', atLeast: 1 },
};
const day = '2026-12-15';

function fileDb(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'vydum-plans-'));
  const handles: DatabaseSync[] = [];
  t.after(() => {
    for (const db of handles) if (db.isOpen) db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return () => {
    const db = new DatabaseSync(join(dir, 'test.sqlite'), { timeout: 10 });
    handles.push(db);
    db.exec('PRAGMA journal_mode = WAL');
    return { db, store: generatedTemplateStore(db) };
  };
}

test('Кэш сохраняет только план и локальный отпечаток, переживает перезапуск', (t) => {
  const connect = fileDb(t);
  const a = connect();
  const canonical = 'v1:собери звёзды и доберись до моста';
  assert.equal(a.db.prepare('SELECT count(*) AS n FROM generated_salt_v1').get()?.n, 0);
  const digest = a.store.keyFor(canonical);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.notEqual(a.store.keyFor('v2:' + canonical), digest);
  assert.equal(a.store.put(digest, plan), true);
  assert.deepEqual({ ...a.db.prepare('SELECT * FROM generated_templates_v1').get() },
    { digest, plan: JSON.stringify(a.store.get(digest)) });
  a.db.close();
  const b = connect();
  assert.equal(b.store.keyFor(canonical), digest);
  assert.deepEqual(b.store.get(digest), plan);
  const fresh = new DatabaseSync(':memory:');
  t.after(() => fresh.close());
  assert.notEqual(generatedTemplateStore(fresh).keyFor(canonical), digest);
});

test('Кэш отклоняет исходную фразу, произвольные поля и некорректный сохранённый план', (t) => {
  const { db, store } = fileDb(t)();
  const digest = store.keyFor('v1:звёзды');
  for (const raw of ['текст', 'g'.repeat(64), digest.slice(1), digest + 'a']) {
    assert.equal(store.put(raw, plan), false);
    assert.equal(store.get(raw), undefined);
  }
  assert.equal(store.put(digest, { ...plan, prompt: 'текст ребёнка' }), false);
  assert.equal(store.put(digest, { ...plan, role: 'чужой текст' }), false);
  assert.equal(store.put(digest, { ...plan, objects: Array(2000).fill(plan.objects[0]) }), false);
  assert.equal(db.prepare('SELECT count(*) AS n FROM generated_templates_v1').get()?.n, 0);
  db.prepare('INSERT INTO generated_templates_v1 VALUES (?, ?)').run(digest, '{}');
  assert.equal(store.get(digest), undefined);
  assert.equal(store.put(digest, plan), true);
  assert.deepEqual(store.get(digest), plan);
});

test('Кэш ограничен 512 планами; чтение не изменяет порядок вытеснения', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const store = generatedTemplateStore(db);
  const key = (n: number) => store.keyFor('v1:' + n);
  for (let i = 0; i < 512; i++) assert.equal(store.put(key(i), plan), true);
  assert.deepEqual(store.get(key(0)), plan);
  assert.equal(store.put(key(512), plan), true);
  assert.equal(store.get(key(0)), undefined);
  assert.deepEqual(store.get(key(1)), plan);
  assert.deepEqual(store.get(key(512)), plan);
  assert.equal(db.prepare('SELECT count(*) AS n FROM generated_templates_v1').get()?.n, 512);
});

test('Суточный лимит общий для двух соединений, не сбрасывается перезапуском', (t) => {
  const connect = fileDb(t);
  const a = connect(), b = connect();
  assert.equal(a.store.reserveCall(day, 2), true);
  assert.equal(b.store.reserveCall(day, 2), true);
  assert.equal(a.store.reserveCall(day, 2), false);
  a.db.close();
  b.db.close();
  const c = connect();
  assert.equal(c.store.reserveCall(day, 2), false);
  assert.equal(c.store.reserveCall('2026-12-16', 2), true);
  assert.equal(c.store.reserveCall(day, 2), false);
});

test('Невалидная настройка, блокировка или откат не разрешают платный вызов', (t) => {
  const connect = fileDb(t);
  const a = connect(), b = connect();
  for (const limit of [0, -1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
    assert.equal(a.store.reserveCall(day, limit), false);
  for (const badDay of ['', '2026-02-29', '2026-12-15T00:00:00Z'])
    assert.equal(a.store.reserveCall(badDay, 1), false);
  a.db.exec('BEGIN IMMEDIATE');
  assert.equal(a.store.reserveCall(day, 1), false);
  assert.equal(b.store.reserveCall(day, 1), false);
  a.db.exec('ROLLBACK');
  assert.equal(b.store.reserveCall(day, 1), true);
  assert.equal(a.store.reserveCall(day, 1), false);
  b.db.close();
  assert.equal(b.store.reserveCall('2026-12-16', 1), false);
});
