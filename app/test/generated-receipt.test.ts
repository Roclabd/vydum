import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import type { GeneratedOutput } from '../src/server/generated-receipt.ts';
import { cloudGarden, cloudCity } from '../src/shared/v6/index.ts';

const preview: GeneratedOutput = {
  source: 'draft', kept: ['Облако'], changed: ['Пока поливаем только сад.'], aiAttempts: 2, canUpgrade: true,
};
const upgraded: GeneratedOutput = {
  source: 'model', kept: ['Облако', 'Город'], changed: [], aiAttempts: 1, canUpgrade: false,
};

test('личное пояснение переживает рестарт; повтор и улучшение не переписывают исходник', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vydum-receipt-'));
  const file = join(dir, 'test.sqlite');
  let store = openStore(file);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const owner = store.createSession('Яркий Май 6', 60_000).session.id;
  const key = randomUUID();
  const original = store.saveV6(owner, cloudGarden(0), null, key, preview);
  assert.deepEqual(original.generated, preview);
  assert.equal(original.aiAttempts, 2);
  store.close();
  store = openStore(file);
  assert.deepEqual(store.priorV6(owner, key)?.generated, preview);
  assert.equal(store.v6Draft(owner, original.id)?.aiAttempts, 2);
  const retry = store.saveV6(owner, cloudCity(0), null, key, upgraded);
  assert.equal(retry.id, original.id);
  assert.deepEqual(retry.generated, preview);
  assert.deepEqual(retry.game, original.game);
  const next = store.saveV6(owner, cloudCity(0), original.id, randomUUID(), upgraded);
  assert.notEqual(next.id, original.id);
  assert.equal(next.parentId, original.id);
  assert.deepEqual(store.v6Draft(owner, next.id)?.generated, upgraded);
  assert.deepEqual(store.v6Draft(owner, original.id)?.generated, preview);
});

test('описание замены и попытки не попадают в ленту, публикацию или копию друга', (t) => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const alice = store.createSession('Яркий Май 6', 60_000).session;
  const bob = store.createSession('Тихий Кот 5', 60_000).session;
  const draft = store.saveV6(alice.id, cloudGarden(0), null, randomUUID(), preview);
  const pub = store.publishV6(alice, draft.id, randomUUID(), true)!;
  const p = store.publishedV6(pub.id)!;
  assert.equal(p.allowCopy, true);
  assert.deepEqual(store.v6Draft(alice.id, draft.id)?.generated, preview);
  const copy = store.saveV6(bob.id, { ...p.game, revision: { ...p.game.revision, parent: null, edit: 'copy' } }, null, randomUUID());
  const feed = store.feed([], true);
  assert.equal(feed.length, 1);
  assert.doesNotMatch(JSON.stringify([p, feed, copy, store.v6Draft(bob.id, copy.id)]), /generated|aiAttempts|canUpgrade|Пока поливаем/);
});

test('резерв улучшения: два соединения и перезапуск, один вызов на ключ владельца', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vydum-upgrade-'));
  const file = join(dir, 'test.sqlite');
  const a = openStore(file), b = openStore(file);
  t.after(() => { a.close(); b.close(); rmSync(dir, { recursive: true, force: true }); });
  const alice = a.createSession('Яркий Май 6', 60_000).session.id;
  const bob = b.createSession('Тихий Кот 5', 60_000).session.id;
  const oldKey = randomUUID();
  const first = a.saveV6(alice, cloudGarden(0), null, oldKey, preview);
  const second = b.saveV6(bob, cloudGarden(0), null, randomUUID(), preview);
  const finished = a.saveV6(alice, cloudCity(0), first.id, randomUUID(), upgraded);
  const key = randomUUID();
  assert.equal(a.claimGeneratedUpgrade(alice, first.id, oldKey), false);
  assert.equal(a.claimGeneratedUpgrade(alice, finished.id, key), false);
  assert.equal(b.claimGeneratedUpgrade(bob, first.id, key), false);
  assert.equal(a.claimGeneratedUpgrade(alice, first.id, key), true);
  assert.equal(b.claimGeneratedUpgrade(alice, first.id, key), false);
  assert.equal(b.claimGeneratedUpgrade(bob, second.id, key), true);
  assert.equal(a.generatedUpgradeResult(alice, first.id, key), undefined);
  a.finishGeneratedUpgrade(alice, first.id, key, 2);
  b.finishGeneratedUpgrade(alice, first.id, key, 0);
  assert.equal(a.generatedUpgradeResult(bob, second.id, key), undefined);
  b.finishGeneratedUpgrade(bob, second.id, key, 0);
  const reopened = openStore(file);
  try {
    assert.equal(reopened.claimGeneratedUpgrade(alice, first.id, key), false);
    assert.equal(reopened.generatedUpgradeResult(alice, first.id, key), 2);
    assert.equal(reopened.generatedUpgradeResult(bob, second.id, key), 0);
    assert.equal(reopened.generatedUpgradeResult(bob, first.id, key), undefined);
    assert.equal(reopened.generatedUpgradeResult(alice, second.id, key), undefined);
    assert.equal(reopened.claimGeneratedUpgrade(alice, first.id, randomUUID()), true);
  } finally { reopened.close(); }
});

test('лишнее поле пояснения откатывает и версию, и счётчик решений', (t) => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const owner = store.createSession('Яркий Май 6', 60_000).session.id;
  const key = randomUUID();
  const invalid = { ...preview, idea: 'Не записывать эту фразу' };
  assert.throws(() => store.saveV6(owner, cloudGarden(0), null, key, invalid));
  assert.equal(store.priorV6(owner, key), undefined);
  const oldStyle = store.saveV6(owner, cloudGarden(0), null, key);
  assert.equal(oldStyle.proof.uses, 1);
  assert.equal('generated' in oldStyle, false);
  assert.equal('aiAttempts' in store.v6Draft(owner, oldStyle.id)!, false);
});
