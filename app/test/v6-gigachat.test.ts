import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gigaModels } from '../src/server/generator.ts';

test('§6A: список моделей GigaChat — токен, затем GET /models; ключ не уходит в /models, ответ проверяется', async () => {
  const calls: Array<{ url: string; auth: string }> = [];
  const fake = (async (url: string, init: RequestInit) => {
    const auth = String((init.headers as Record<string, string>).Authorization);
    calls.push({ url, auth });
    const body = url.endsWith('/oauth') ? { access_token: 'tok' } : { data: [{ id: 'GigaChat-2' }, { id: 'GigaChat-2-Max' }, { id: 'A' }] };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  assert.deepEqual(await gigaModels({ key: 'secret' }, fake), ['A', 'GigaChat-2', 'GigaChat-2-Max']);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].auth, 'Bearer tok');
  assert.ok(!calls[1].auth.includes('secret'));
  const broken = (async () => new Response('{"data":"x"}', { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(gigaModels({ key: 'secret' }, broken));
});
