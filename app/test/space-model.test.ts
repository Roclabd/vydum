import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { runSpaceModelBench } from '../scripts/space-model-bench.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { mockSpaceProvider } from '../src/server/space-model-mock.ts';
import { createSpaceModel, type SpaceModelRequest } from '../src/server/space-model.ts';
import { defaults, strategy } from '../src/server/strategy.ts';
import { generateSpace } from '../src/shared/space-gen.ts';

const idea = 'Хочу кафе на летающих островах и доставлять мороженое драконам';
const seed = 45;
const expected = () => generateSpace(idea, seed, 'creative')!;
const json = () => JSON.stringify({ world: expected() });

test('Space model repairs malformed JSON within a shared budget', async () => {
  const requests: SpaceModelRequest[] = [];
  const planner = createSpaceModel({
    name: 'mock',
    async complete(request) {
      requests.push(request);
      return requests.length === 1 ? { json: '{"world":', tokens: 600 } : { json: json(), tokens: 1000 };
    },
  }, { attempts: 2, tokens: 2500 });
  const result = await planner.plan(idea, seed, 'creative');
  assert.equal(result.source, 'model');
  assert.deepEqual(result.world, expected());
  assert.deepEqual(requests.map((request) => [request.maxTokens, request.feedback]), [[2500, undefined], [1900, 'invalid_json']]);
  assert.equal(result.stats.calls, 2);
  assert.equal(result.stats.tokens, 1600);
  assert.equal(result.stats.reported, 2);
});

test('Space model rejects mismatched, unsolvable and executable data', async () => {
  const invalidWorlds = [
    { ...expected(), seed: seed + 1 },
    { ...expected(), items: expected().items.filter((item) => item.kind !== 'cafe') },
    { ...expected(), script: 'function score(){}' },
    generateSpace('Хочу подводный город, где я спасаю рыбок', seed, 'creative'),
    { ...expected(), jobs: ['explore'] },
  ];
  for (const world of invalidWorlds) {
    const planner = createSpaceModel({
      name: 'mock',
      async complete() { return { json: JSON.stringify({ world }), tokens: 800 }; },
    }, { attempts: 1 });
    const result = await planner.plan(idea, seed, 'creative');
    assert.equal(result.source, 'local');
    assert.deepEqual(result.world, expected());
  }
});

test('Space model enforces token, retry and deadline caps with local fallback', async () => {
  for (const tokens of [undefined, 810, 1200]) {
    let calls = 0;
    const planner = createSpaceModel({
      name: 'mock',
      async complete() { calls++; return { json: 'wrong', tokens }; },
    }, { attempts: 3, tokens: 1000 });
    const result = await planner.plan(idea, seed, 'creative');
    assert.equal(result.source, 'local');
    assert.deepEqual(result.world, expected());
    assert.equal(calls, 1);
    assert.equal(result.stats.blocked, 1);
  }
  const unavailable = createSpaceModel({
    name: 'mock',
    async complete() { throw new Error('provider outage'); },
  });
  assert.equal((await unavailable.plan(idea, seed, 'creative')).source, 'local');
  const planner = createSpaceModel(mockSpaceProvider('repair'), { attempts: 2 });
  assert.equal((await planner.plan(idea, seed, 'creative', { maxAttempts: 1 })).stats.calls, 1);
  assert.equal((await planner.plan(idea, seed, 'economy')).stats.calls, 0);
  assert.equal((await planner.plan(idea + ' @kid', seed, 'creative')).stats.calls, 0);

  let signal: AbortSignal | undefined;
  const timed = createSpaceModel({
    name: 'mock',
    async complete(_request, deadline) {
      signal = deadline;
      return new Promise(() => {});
    },
  }, { timeout: 5 });
  // Keep the event loop active while the unref'ed timeout cancels a provider with no I/O handles.
  const hold = setTimeout(() => {}, 1000);
  try {
    assert.equal((await timed.plan(idea, seed, 'creative')).source, 'local');
    assert.ok(signal?.aborted);
  } finally {
    clearTimeout(hold);
  }
});

test('Space HTTP adapter is opt-in, deduplicates pending calls and obeys strategy', async (t) => {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(':memory:');
  const engine = strategy({ ...defaults, mode: 'creative', attempts: 2 });
  let calls = 0;
  const spaceModel = createSpaceModel({
    name: 'mock',
    async complete() {
      calls++;
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
      return { json: JSON.stringify({ world: { ...expected(), glow: true } }), tokens: 1000 };
    },
  });
  const app = createApp({ store, origin, dist: 'dist', strategy: engine, spaceModel });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  t.after(async () => {
    await new Promise<void>((resolve) => app.close(() => resolve()));
    store.close();
  });
  const headers = { Origin: origin, 'Content-Type': 'application/json' };
  const login = await fetch(origin + '/api/session', {
    method: 'POST', body: JSON.stringify({ nickname: 'Ясный Дракон 2' }), headers,
  });
  assert.equal(login.status, 201);
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  async function post(key: string) {
    const response = await fetch(origin + '/api/spaces', {
      method: 'POST', body: JSON.stringify({ text: idea, seed }),
      headers: { ...headers, Cookie: cookie, 'Idempotency-Key': key },
    });
    return { status: response.status, result: await response.json() };
  }
  const key = randomUUID();
  const [first, retry] = await Promise.all([post(key), post(key)]);
  assert.deepEqual([first.status, retry.status].sort(), [200, 201]);
  assert.equal(calls, 1);
  assert.equal(first.result.world.glow, true);
  assert.deepEqual(first.result, retry.result);
  assert.equal(engine.recent().reduce((total, entry) => total + entry.tokens, 0), 1000);
  engine.update({ ...defaults, mode: 'economy' });
  const economy = await post(randomUUID());
  assert.equal(economy.status, 201);
  assert.equal(economy.result.world.glow, false);
  assert.equal(calls, 1);
});

test('Space model bench separates accepted designs from correct local fallback', async () => {
  const [structured, repair, substitute] = await runSpaceModelBench();
  assert.equal(structured.accepted, structured.prompts);
  assert.equal(repair.accepted, repair.prompts);
  assert.equal(repair.requests, repair.prompts * 2);
  assert.ok(substitute.fallback > 0);
  for (const row of [structured, repair, substitute]) {
    assert.equal(row.valid, row.prompts);
    assert.equal(row.intentMatches, row.prompts);
  }
});

test('Пространственные провайдеры выключены по умолчанию, выбор и ответы проверяются без сети',async()=>{
  const {configuredSpaceModels}=await import('../src/server/space-provider.ts');
  const models:string[]=[];
  const mock:typeof fetch=async (url,init)=>{
    if(String(url).endsWith('/oauth'))return Response.json({access_token:'test-token'});
    const {model,messages,max_tokens}=JSON.parse(String(init?.body));
    assert.ok(max_tokens<=4096);
    models.push(model);
    const {world}=JSON.parse(messages[1].content);
    return Response.json({choices:[{message:{content:JSON.stringify({world})}}],usage:{total_tokens:700}});
  };
  const env={GIGACHAT_AUTH_KEY:'dummy',GIGACHAT_MODEL:'mock-4',
    OPENAI_BASE_URL:'https://example.invalid/v1',OPENAI_MODEL:'mock-alternative',OPENAI_API_KEY:'dummy'};
  assert.deepEqual(configuredSpaceModels(env,mock),[]);
  const enabled={...env,VYDUM_SPACE_MODEL:'on'};
  assert.deepEqual(configuredSpaceModels({...enabled,LLM_PROVIDER:'local'},mock),[]);
  assert.deepEqual(configuredSpaceModels({...enabled,GIGACHAT_MODEL:''},mock).map(p=>p.name),['openai']);
  const providers=configuredSpaceModels(enabled,mock);
  assert.deepEqual(providers.map(p=>p.name),['gigachat','openai']);
  for(const provider of providers){
    assert.equal((await provider.plan(idea,seed,'economy')).stats.calls,0);
    const result=await provider.plan(idea,seed,'creative');
    assert.equal(result.source,'model');
    assert.equal(result.stats.tokens,700);
    assert.deepEqual(result.world,expected());
  }
  assert.deepEqual(models,['mock-4','mock-alternative']);
});

test('Модель не может молча убрать батут или второй прыжок',async()=>{
  const text='Муравей в квартире собирает сахар с двойным прыжком и батутом';
  const base=generateSpace(text,seed,'creative')!;
  for(const world of [{...base,doubleJump:false},{...base,items:base.items.filter(i=>i.kind!=='spring')}]){
    const provider=createSpaceModel({name:'mock',async complete(){return {json:JSON.stringify({world})}}});
    const result=await provider.plan(text,seed,'creative');
    assert.equal(result.source,'local');
    assert.deepEqual(result.world,base);
  }
});
