import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, api } from '../src/client/api.ts';

function operationKey(init?: RequestInit): string {
  const key = new Headers(init?.headers).get('idempotency-key');
  assert.ok(key);
  return key;
}

test('an unreadable reply after saving replays the draft; the next creation gets a fresh key', async (t) => {
  const saved = new Map<string, string>();
  const seen: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
    const key = operationKey(init);
    seen.push(key);
    const previous = saved.get(key);
    if (previous) return Response.json({ id: previous }, { status: 200 });
    const id = 'draft-' + (saved.size + 1);
    saved.set(key, id);
    if (saved.size === 1) return new Response('{"id":', { status: 201 });
    return Response.json({ id }, { status: 201 });
  });
  const request = { body: { kind: 'invent', text: 'Лиса крадётся мимо спящего хомяка' } };

  await assert.rejects(api('/generate', request), (error) =>
    error instanceof ApiError && error.status === 201 && /Не удалось прочитать ответ/u.test(error.message));
  assert.equal(saved.size, 1);
  assert.deepEqual(await api('/generate', request), { id: 'draft-1' });
  assert.equal(seen[0], seen[1]);
  assert.equal(saved.size, 1);
  assert.deepEqual(await api('/generate', request), { id: 'draft-2' });
  assert.notEqual(seen[1], seen[2]);
  assert.equal(saved.size, 2);
});

test('a successfully decoded generation error keeps its message and clears the key', async (t) => {
  const seen: string[] = [];
  const message = 'Генератор не ответил корректно. Попробуй ещё раз.';
  t.mock.method(globalThis, 'fetch', async (_input: RequestInfo | URL, init?: RequestInit) => {
    seen.push(operationKey(init));
    return seen.length === 1
      ? Response.json({ error: 'generator_failed', message }, { status: 502 })
      : Response.json({ id: 'draft-1' }, { status: 201 });
  });
  const request = { body: { kind: 'invent', text: 'Кот крадётся на цыпочках' } };

  await assert.rejects(api('/generate', request), (error) =>
    error instanceof ApiError && error.status === 502 && error.message === message);
  assert.deepEqual(await api('/generate', request), { id: 'draft-1' });
  assert.notEqual(seen[0], seen[1]);
});
