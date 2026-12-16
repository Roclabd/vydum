import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiWorldProviderError, createAiWorldProvider } from '../src/server/ai-world/provider.ts';

const input = (signal = new AbortController().signal) => ({
  text: 'Кот открывает дверь', system: 'Return a structure',
  schema: { type: 'object', properties: {}, additionalProperties: false }, signal,
});
const good = (value: object = { title: 'Кот' }) => Response.json({
  choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }],
});
const error = (code: string) => (actual: unknown) => {
  assert.ok(actual instanceof AiWorldProviderError);
  assert.equal(actual.code, code);
  assert.equal(actual.message, code);
  assert.doesNotMatch(JSON.stringify(actual), /secret|groq|model|private-body/i);
  return true;
};

test('fixed POST endpoint, strict JSON schema, server key, no caching or redirects', async () => {
  let calls = 0;
  const provider = createAiWorldProvider({ apiKey: 'secret', fetch: async (url, init) => {
    ++calls;
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(init?.method, 'POST');
    assert.equal(init?.redirect, 'error');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer secret');
    assert.ok(init?.signal);
    const parsed = JSON.parse(String(init?.body));
    assert.equal(parsed.model, 'openai/gpt-oss-120b');
    assert.equal(parsed.max_completion_tokens, 3000);
    assert.deepEqual(parsed.messages, [{ role: 'system', content: input().system }, { role: 'user', content: input().text }]);
    assert.deepEqual(parsed.response_format, {
      type: 'json_schema', json_schema: { name: 'game', strict: true, schema: input().schema },
    });
    assert.doesNotMatch(String(init?.body), /secret/);
    return good();
  } });
  assert.deepEqual(await provider.requestAiWorld(input()), { title: 'Кот' });
  assert.deepEqual(await provider.requestAiWorld(input()), { title: 'Кот' });
  assert.equal(calls, 2);
});

test('disabled and malformed output fail closed with sanitized typed errors', async () => {
  const disabled = createAiWorldProvider({ fetch: async () => { throw Error('unexpected network'); } });
  await assert.rejects(disabled.requestAiWorld(input()), error('disabled'));
  const invalidCases = [
    () => new Response('private-body'), () => Response.json(null),
    () => new Response('X'.repeat(65_537)),
    () => new Response('private-body', { headers: { 'Content-Length': '65537' } }),
    () => Response.json({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] }),
    () => Response.json({ choices: [{ finish_reason: 'stop', message: { refusal: 'private-body', content: '{}' } }] }),
    () => Response.json({ choices: [{ finish_reason: 'stop', message: { content: '[]' } }] }),
    () => Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'not JSON' } }] }),
  ];
  for (const invalid of invalidCases) {
    await assert.rejects(createAiWorldProvider({ apiKey: 'secret', fetch: async () => invalid() })
      .requestAiWorld(input()), error('invalid'));
  }
  for (const fetch of [
    async () => { throw Error('secret private-body model'); },
    async () => new Response('private-body model', { status: 503 }),
  ]) await assert.rejects(createAiWorldProvider({ apiKey: 'secret', fetch })
    .requestAiWorld(input()), error('upstream'));
});

test('queue is bounded and FIFO, and cancellation removes a queued request', async () => {
  const ran: string[] = [];
  let release!: () => void;
  const first = new Promise<void>(resolve => { release = resolve; });
  const provider = createAiWorldProvider({ apiKey: 'secret', fetch: async (_url, init) => {
    const text = JSON.parse(String(init?.body)).messages[1].content;
    ran.push(text);
    if (text === 'first') await first;
    return good({ text });
  } });
  const cancelled = new AbortController();
  const a = provider.requestAiWorld({ ...input(), text: 'first' });
  const b = provider.requestAiWorld({ ...input(cancelled.signal), text: 'cancelled' });
  const c = provider.requestAiWorld({ ...input(), text: 'third' });
  await assert.rejects(provider.requestAiWorld({ ...input(), text: 'overflow' }), error('rate_limited'));
  assert.deepEqual(ran, ['first']);
  const bCheck = assert.rejects(b, error('timeout'));
  cancelled.abort('private-body');
  await bCheck;
  const d = provider.requestAiWorld({ ...input(), text: 'fourth' });
  release();
  assert.deepEqual(await Promise.all([a,c,d]), [{ text: 'first' }, { text: 'third' }, { text: 'fourth' }]);
  assert.deepEqual(ran, ['first','third','fourth']);
});

test('429 cooldown flushes queue and prevents retries, honoring Retry-After forms', async () => {
  for (const retry of ['27', new Date(Date.now() + 27_000).toUTCString()]) {
    let calls = 0;
    const provider = createAiWorldProvider({ apiKey: 'secret', fetch: async () => {
      ++calls;
      return new Response('private-body', { status: 429, headers: { 'Retry-After': retry } });
    } });
    const check = (actual: unknown) => {
      error('rate_limited')(actual);
      assert.ok(actual instanceof AiWorldProviderError);
      assert.ok(actual.retryAfterSeconds !== undefined && actual.retryAfterSeconds >= 22 && actual.retryAfterSeconds <= 27);
      return true;
    };
    await Promise.all([assert.rejects(provider.requestAiWorld(input()), check),
      assert.rejects(provider.requestAiWorld(input()), check)]);
    await assert.rejects(provider.requestAiWorld(input()), check);
    assert.equal(calls, 1);
  }
});

test('bounded deadline covers response body and an already-aborted caller makes no call', async () => {
  let calls = 0;
  let cancelled = false;
  const provider = createAiWorldProvider({ apiKey: 'secret', timeoutMs: 25, fetch: async () => {
    ++calls;
    return new Response(new ReadableStream({ cancel() { cancelled = true; } }));
  } });
  const aborted = new AbortController();
  aborted.abort('private-body');
  await assert.rejects(provider.requestAiWorld(input(aborted.signal)), error('timeout'));
  assert.equal(calls, 0);
  // AbortSignal.timeout is unref'ed; a real request would hold the socket open.
  const activity = setInterval(() => {}, 250);
  try { await assert.rejects(provider.requestAiWorld(input()), error('timeout')); }
  finally { clearInterval(activity); }
  assert.equal(calls, 1);
  assert.equal(cancelled, true);
});

test('minute budget admits a bounded burst and reconciles valid upstream usage', async () => {
  let now = 100_000;
  let calls = 0;
  const provider = createAiWorldProvider({ apiKey: 'secret', tokensPerMinute: 8000, now: () => now,
    fetch: async () => {
      const usages = [1700, 4000, 1200];
      return Response.json({
        choices: [{ finish_reason: 'stop', message: { content: '{}' } }],
        usage: { total_tokens: usages[calls++] },
      });
    } });
  await provider.requestAiWorld(input());
  now += 10_000;
  await provider.requestAiWorld(input());
  await assert.rejects(provider.requestAiWorld(input()), actual => {
    error('rate_limited')(actual);
    assert.ok(actual instanceof AiWorldProviderError);
    assert.equal(actual.retryAfterSeconds, 50);
    return true;
  });
  assert.equal(calls, 2);
  now += 49_999;
  await assert.rejects(provider.requestAiWorld(input()), error('rate_limited'));
  now++;
  await provider.requestAiWorld(input());
  assert.equal(calls, 3);
});

test('missing or invalid usage keeps reservation; 429 cooldown takes priority and never retries', async () => {
  let now = 100_000;
  let calls = 0;
  const provider = createAiWorldProvider({ apiKey: 'secret', tokensPerMinute: 8000, now: () => now,
    fetch: async () => {
      ++calls;
      if (calls === 2) return new Response('private-body', { status: 429, headers: { 'Retry-After': '11' } });
      return Response.json({
        choices: [{ finish_reason: 'stop', message: { content: '{}' } }],
        usage: { total_tokens: 0 },
      });
    } });
  await provider.requestAiWorld(input());
  await assert.rejects(provider.requestAiWorld(input()), error('rate_limited'));
  now += 5000;
  await assert.rejects(provider.requestAiWorld(input()), actual => {
    assert.ok(actual instanceof AiWorldProviderError);
    assert.equal(actual.retryAfterSeconds, 6);
    return true;
  });
  now += 6000;
  await assert.rejects(provider.requestAiWorld(input()), actual => {
    assert.ok(actual instanceof AiWorldProviderError);
    assert.equal(actual.retryAfterSeconds, 49);
    return true;
  });
  assert.equal(calls, 2);
  now += 49_000;
  await provider.requestAiWorld(input());
  assert.equal(calls, 3);
});
