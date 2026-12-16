import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiWorldProviderError } from '../src/server/ai-world/provider.ts';
import { createVeniceAiWorldProvider } from '../src/server/ai-world/venice.ts';

const payload = (signal = new AbortController().signal) => ({
  text: 'Кот открывает дверь', system: 'Return data', schema: { type: 'object' }, signal,
});
const output = () => Response.json({
  choices: [{ finish_reason: 'stop', message: { content: '{"title":"Кот"}' } }],
});
const error = (code: string, retry?: number) => (actual: unknown) => {
  assert.ok(actual instanceof AiWorldProviderError);
  assert.equal(actual.code, code);
  assert.equal(actual.message, code);
  assert.doesNotMatch(JSON.stringify(actual), /secret|venice|model|private-body/i);
  if (retry !== undefined) assert.equal(actual.retryAfterSeconds, retry);
  return true;
};

test('exact Venice endpoint, model, strict schema, disabled reasoning and bounded output', async () => {
  const provider = createVeniceAiWorldProvider({ apiKey: 'secret', maxCompletionTokens: 10_000, fetch: async (url, init) => {
    assert.equal(url, 'https://api.venice.ai/api/v1/chat/completions');
    assert.equal(init?.method, 'POST');
    assert.equal(init?.redirect, 'error');
    assert.ok(init?.signal);
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer secret');
    const body = JSON.parse(String(init?.body));
    assert.deepEqual(body, {
      model: 'deepseek-v4-flash-0731-fast', temperature: 0.2, max_completion_tokens: 3000,
      reasoning: { enabled: false },
      venice_parameters: { disable_thinking: true, include_venice_system_prompt: false },
      response_format: { type: 'json_schema', json_schema: { name: 'game', strict: true, schema: payload().schema } },
      messages: [{ role: 'system', content: payload().system }, { role: 'user', content: payload().text }],
    });
    return output();
  } });
  assert.deepEqual(await provider.requestAiWorld(payload()), { title: 'Кот' });
});

test('missing configuration and every non-Venice destination are rejected before fetch', async () => {
  for (const endpoint of [undefined, 'http://api.venice.ai/api/v1/chat/completions',
    'https://api.venice.ai.evil.test/api/v1/chat/completions', 'https://evil.test@api.venice.ai/api/v1/chat/completions',
    'https://api.venice.ai/api/v1/models', 'https://api.venice.ai:444/api/v1/chat/completions',
    'https://api.venice.ai/api/v1/chat/completions?x=1', 'https://api.venice.ai/api/v1/chat/completions#x']) {
    let calls = 0;
    const provider = createVeniceAiWorldProvider({
      apiKey: endpoint === undefined ? undefined : 'secret', endpoint,
      fetch: async () => { ++calls; return output(); },
    });
    await assert.rejects(provider.requestAiWorld(payload()), error('disabled'));
    assert.equal(calls, 0);
  }
  let calls = 0;
  const provider = createVeniceAiWorldProvider({ apiKey: 'secret', fetch: async () => {
    ++calls;
    return new Response('private-body', { status: 302, headers: { location: 'https://evil.test' } });
  } });
  await assert.rejects(provider.requestAiWorld(payload()), error('upstream'));
  assert.equal(calls, 1);
});

test('UTC daily cap includes failures; optional durable denial never calls Venice', async () => {
  let now = 86_398_000;
  let calls = 0;
  let reserves = 0;
  const provider = createVeniceAiWorldProvider({ apiKey: 'secret', now: () => now, maxRequestsPerDay: 1,
    reserve: async () => ++reserves > 1, fetch: async () => {
      if (++calls === 1) return new Response('private-body', { status: 503 });
      return output();
    },
  });
  await assert.rejects(provider.requestAiWorld(payload()), error('rate_limited', 300));
  assert.equal(calls, 0);
  await assert.rejects(provider.requestAiWorld(payload()), error('upstream'));
  await assert.rejects(provider.requestAiWorld(payload()), error('rate_limited', 2));
  assert.equal(calls, 1);
  assert.equal(reserves, 2);
  now += 2000;
  assert.deepEqual(await provider.requestAiWorld(payload()), { title: 'Кот' });
  assert.equal(calls, 2);
});

test('Venice admits exact daily budgets and falls back to the hard cap for invalid limits', async () => {
  for (const [configured,limit] of [[undefined,1000],[35,35],[300,300],[1000,1000],[1001,1000]] as const) {
    let sent = 0;
    const provider = createVeniceAiWorldProvider({apiKey:'mock-only',maxRequestsPerDay:configured,now:()=>1,
      fetch:async()=>{ ++sent; return output(); },
    });
    for (let i=0;i<limit;i++) await provider.requestAiWorld(payload());
    await assert.rejects(provider.requestAiWorld(payload()),error('rate_limited'));
    assert.equal(sent,limit);
  }
  let sent = 0, reserved = 0;
  const provider = createVeniceAiWorldProvider({apiKey:'mock-only',maxRequestsPerDay:0,
    reserve:()=>{ ++reserved; return true; },fetch:async()=>{ ++sent; return output(); },
  });
  await assert.rejects(provider.requestAiWorld(payload()),error('disabled'));
  assert.deepEqual([sent,reserved],[0,0]);
});

test('429 cooldown honors Retry-After; insufficient balance also stops new requests temporarily', async () => {
  for (const status of [402, 429]) {
    let now = 0;
    let calls = 0;
    const provider = createVeniceAiWorldProvider({ apiKey: 'secret', now: () => now, fetch: async () => {
      ++calls;
      return new Response('private-body', { status, headers: status === 429 ? { 'Retry-After': '11' } : {} });
    } });
    const retry = status === 429 ? 11 : 300;
    await assert.rejects(provider.requestAiWorld(payload()), error('rate_limited', retry));
    now += 1000;
    await assert.rejects(provider.requestAiWorld(payload()), error('rate_limited', retry - 1));
    assert.equal(calls, 1);
  }
});

test('response stream and durable allocator share the request deadline, errors redact raw content', async () => {
  for (const response of [
    () => new Response('private-body'),
    () => new Response('X'.repeat(65_537)),
    () => new Response('private-body', { headers: { 'Content-Length': '65537' } }),
    () => Response.json({ choices: [{ finish_reason: 'length', message: { content: '{}' } }] }),
    () => Response.json({ choices: [{ finish_reason: 'stop', message: { refusal: 'private-body', content: '{}' } }] }),
  ]) await assert.rejects(createVeniceAiWorldProvider({ apiKey: 'secret', fetch: async () => response() })
    .requestAiWorld(payload()), error('invalid'));
  let cancels = 0;
  let calls = 0;
  const outbound = createVeniceAiWorldProvider({ apiKey: 'secret', timeoutMs: 20, fetch: async () => {
    ++calls;
    return new Response(new ReadableStream({ cancel() { ++cancels; } }));
  } });
  const slowReserve = createVeniceAiWorldProvider({ apiKey: 'secret', timeoutMs: 20,
    reserve: () => new Promise(() => {}), fetch: async () => { ++calls; return output(); },
  });
  const aborted = new AbortController();
  aborted.abort('private-body');
  await assert.rejects(outbound.requestAiWorld(payload(aborted.signal)), error('timeout'));
  const keepAlive = setInterval(() => {}, 250);
  try {
    await Promise.all([
      assert.rejects(outbound.requestAiWorld(payload()), error('timeout')),
      assert.rejects(slowReserve.requestAiWorld(payload()), error('timeout')),
    ]);
  } finally { clearInterval(keepAlive); }
  assert.equal(calls, 1);
  assert.equal(cancels, 1);
});
