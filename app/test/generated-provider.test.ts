import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configuredGeneratedProvider } from '../src/server/generated-provider.ts';
import { measured } from '../src/server/meter.ts';

const config = {
  VYDUM_GENERATED_PLAN: 'on', LLM_PROVIDER: 'fable',
  FABLE_BASE_URL: 'https://mirai.invalid/gateway/', FABLE_MODEL: 'test-model', FABLE_API_KEY: 'test-only',
};
const idea = 'Когда кот соберёт две звёздочки, пустите его домой!';
const format = 'objects + when/if/then';
const { signal } = new AbortController();

test('планы Mirai: только явное включение и полная серверная настройка, без запасного адреса', () => {
  for (const key of Object.keys(config)) {
    assert.equal(configuredGeneratedProvider({ ...config, [key]: '' }), undefined);
  }
  for (const override of [
    { VYDUM_GENERATED_PLAN: 'off' }, { LLM_PROVIDER: 'local' }, { LLM_PROVIDER: 'gigachat' },
    { FABLE_BASE_URL: 'not-a-url' }, { FABLE_BASE_URL: 'http://mirai.invalid' },
    { FABLE_BASE_URL: 'https://mirai.invalid/?x=1' }, { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
  ]) assert.equal(configuredGeneratedProvider({ ...config, ...override }), undefined);
});

test('планы Mirai: один запрос Messages, фраза отделена от схемы, учёт токенов, ограда JSON снята', async () => {
  const stats = { requests: 0, tokens: 0, reported: 0, blocked: 0 };
  const requests: { url: string; init?: RequestInit }[] = [];
  const provider = configuredGeneratedProvider(config, async (url, init) => {
    requests.push({ url: String(url), init });
    return Response.json({
      content: [{ type: 'text', text: '```json\n{"rules":[]}' }, { type: 'text', text: '\n```' }],
      usage: { input_tokens: 121, output_tokens: 76 },
    });
  });
  assert.ok(provider);
  assert.equal(await measured(1, stats, () => provider.complete(idea, format, signal)), '{"rules":[]}');
  assert.equal(requests.length, 1);
  const [{ url, init }] = requests;
  assert.equal(url, 'https://mirai.invalid/gateway/v1/messages');
  assert.equal(init?.method, 'POST');
  assert.equal(init?.redirect, 'error');
  assert.equal(init?.signal, signal);
  assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-only');
  const body = JSON.parse(String(init?.body));
  assert.equal(body.model, config.FABLE_MODEL);
  assert.equal(body.max_tokens, 900);
  assert.ok(body.system.includes('changed') && !body.system.includes('clarify'));
  assert.ok(body.system.includes(format) && !body.system.includes(idea));
  assert.deepEqual(body.messages, [{ role: 'user', content: JSON.stringify({ idea }) }]);
  assert.ok(!JSON.stringify(body).includes(config.FABLE_API_KEY));
  assert.deepEqual(stats, { requests: 1, tokens: 197, reported: 1, blocked: 0 });
});

test('планы Mirai: 429, 503 и неверный ответ не ведут к повторам или раскрытию тела ответа', async () => {
  for (const status of [429, 503, 200]) {
    const urls: string[] = [];
    const provider = configuredGeneratedProvider({ ...config, FABLE_BASE_URL: 'https://mirai.invalid/v1/messages' },
      async (url) => {
        urls.push(String(url));
        return new Response('not-json: private', { status });
      });
    assert.ok(provider);
    await assert.rejects(provider.complete(idea, format, signal), { message: 'Не удалось получить план игры.' });
    assert.deepEqual(urls, ['https://mirai.invalid/v1/messages']);
  }
});

test('планы Mirai: отмена до запроса не тратит вызов, поздний ответ после отмены отклоняется', async () => {
  const abort = new AbortController();
  let calls = 0;
  const provider = configuredGeneratedProvider(config, async () => {
    calls++;
    abort.abort();
    return Response.json({ content: [{ type: 'text', text: '{"clarify":true}' }] });
  });
  assert.ok(provider);
  await assert.rejects(provider.complete(idea, format, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(calls, 0);
  await assert.rejects(provider.complete(idea, format, abort.signal), { name: 'AbortError' });
  assert.equal(calls, 1);
});
