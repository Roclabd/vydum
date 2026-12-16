import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localOwnerKey } from '../src/server/owner-policy.ts';

const fixture = 'local-test-configuration-only';

test('панель владельца доступна только в локальной конфигурации с ключом', () => {
  for (const url of ['http://127.0.0.1:18890', 'http://localhost:18890', 'http://[::1]:18890']) {
    assert.equal(localOwnerKey(new URL(url), fixture), fixture);
  }
  assert.equal(localOwnerKey(new URL('http://localhost:18890'), undefined), undefined);
  assert.equal(localOwnerKey(new URL('http://localhost:18890'), 'short'), undefined);
});

test('публичный HTTPS и LAN никогда не включают контур владельца', () => {
  for (const url of ['https://vydum.example', 'https://192.0.2.10:8443']) {
    assert.equal(localOwnerKey(new URL(url), fixture), undefined);
  }
});
