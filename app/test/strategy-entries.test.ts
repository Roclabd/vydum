// TIM-STUDIO-200 §3: единый серверный выбор стратегии на всех входах. Здесь — сборщик механик (/api/v6/compose):
// режим владельца действительно меняет путь, модель — только мок, без модели игра собирается по библиотеке,
// правки, копии и повторы учитываются отдельно, а в отчёте владельца нет фраз ребёнка.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { defaults, strategy, ENTRIES, localRoute, type Settings } from '../src/server/strategy.ts';
import { configuredSpecProviders, specAdapter, specProviderFor } from '../src/server/spec-provider.ts';
import { mockModel, flakyModel } from '../src/shared/mechanics/mock-model.ts';
import type { SpecProvider } from '../src/shared/mechanics/strategy.ts';
import type { Generator } from '../src/server/generator.ts';

const CAFE = 'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.';
const SIMPLE = 'Хочу развозить мороженое гостям';

async function serve(t: { after: (f: () => Promise<void>) => void }, specModels: readonly SpecProvider[], settings: Partial<Settings>) {
  const sock = createServer();
  await new Promise<void>((r) => sock.listen(0, '127.0.0.1', r));
  const addr = sock.address();
  assert.ok(addr && typeof addr === 'object');
  await new Promise<void>((r) => sock.close(() => r()));
  const origin = 'http://127.0.0.1:' + addr.port;
  const control = strategy({ ...defaults, ...settings });
  const store = openStore(':memory:');
  const before = process.env.VYDUM_V6;
  process.env.VYDUM_V6 = 'on';
  const app = createApp({ origin, store, dist: 'dist', strategy: control, ownerKey: randomUUID(), specModels });
  await new Promise<void>((r) => app.listen(addr.port, '127.0.0.1', r));
  t.after(async () => {
    await new Promise<void>((r) => app.close(() => r()));
    store.close();
    if (before) process.env.VYDUM_V6 = before;
    else delete process.env.VYDUM_V6;
  });
  let cookie = '';
  const post = async (path: string, body: object, key: string = randomUUID()) => {
    const r = await fetch(origin + '/api/' + path, {
      method: 'POST', body: JSON.stringify(body),
      headers: { origin, cookie, 'content-type': 'application/json', 'idempotency-key': key },
    });
    return { status: r.status, header: r.headers.get('X-Vydum-Strategy'), body: await r.json(), cookie: r.headers.get('set-cookie') };
  };
  cookie = (await post('session', { nickname: 'Добрый Енот 3' })).cookie!.split(';')[0];
  // Запись в журнал — по событию finish ответа: ждём, пока она появится.
  const last = async (n = 1) => {
    for (let i = 0; i < 50 && control.recent().length < n; i++) await new Promise((r) => setTimeout(r, 5));
    return control.recent().at(-1)!;
  };
  return { post, control, last };
}

let counted = 0;
const countingModel: SpecProvider = { id: 'mock-count', mock: true, complete: (req, signal) => { counted++; return mockModel.complete(req, signal); } };

test('economy: только библиотека, ноль обращений к модели, даже если модель подключена', async (t) => {
  counted = 0;
  const { post, last } = await serve(t, [countingModel], { mode: 'economy' });
  const made = await post('v6/compose', { text: CAFE });
  assert.equal(made.status, 201);
  assert.equal(made.header, 'economy');
  const row = await last();
  assert.deepEqual([row.entry, row.mode, row.path, row.calls, row.ok], ['compose', 'economy', 'economy', 0, true]);
  assert.equal(counted, 0);
  assert.match(row.template!, /freeze/);
});

test('creative: замысел разбирает модель (мок), путь и число вызовов в отчёте, игра доказана', async (t) => {
  counted = 0;
  const { post, last } = await serve(t, [countingModel], { mode: 'creative' });
  const made = await post('v6/compose', { text: CAFE });
  assert.equal(made.status, 201);
  assert.equal(made.header, 'creative');
  assert.ok(made.body.proofTicks > 0);
  const row = await last();
  assert.deepEqual([row.path, row.calls, row.mock, row.rejected], ['creative', 1, true, 0]);
  assert.equal(counted, 1);
});

test('creative без модели: рабочая игра по библиотеке, путь помечен как резервный', async (t) => {
  const { post, last } = await serve(t, [], { mode: 'creative' });
  const made = await post('v6/compose', { text: CAFE });
  assert.equal(made.status, 201);
  assert.equal(made.header, 'fallback');
  const row = await last();
  assert.equal(row.path, 'fallback');
  assert.equal(row.calls, 0);
  assert.match(row.reason!, /модель не подключена/);
});

test('creative с бракованными ответами: лимит вызовов, брак посчитан, резерв по библиотеке', async (t) => {
  const { post, last } = await serve(t, [flakyModel(1)], { mode: 'creative', maxCalls: 3, attempts: 2 });
  const made = await post('v6/compose', { text: CAFE });
  assert.equal(made.status, 201);
  const row = await last();
  assert.deepEqual([row.path, row.calls, row.rejected], ['fallback', 2, 2]);
});

test('владелец выбрал «локально»: модель не вызывается и в творческом режиме', async (t) => {
  counted = 0;
  const { post, last } = await serve(t, [countingModel], { mode: 'creative', provider: 'local' });
  assert.equal((await post('v6/compose', { text: CAFE })).status, 201);
  assert.equal((await last()).path, 'fallback');
  assert.equal(counted, 0);
});

test('auto: полное покрытие — библиотека, пробел — модель только по пробелу', async (t) => {
  counted = 0;
  const { post, last, control } = await serve(t, [countingModel], { mode: 'auto' });
  assert.equal((await post('v6/compose', { text: SIMPLE })).status, 201);
  const plain = await last(1);
  assert.deepEqual([plain.path, plain.calls, plain.reason], ['economy', 0, 'Библиотека покрывает просьбу']);
  // «Готовлю и строю мост»: две части, одна игра выполнит только одну — Auto спрашивает модель.
  await post('v6/compose', { text: 'Я готовлю мороженое и строю мост' });
  const gap = await last(2);
  assert.equal(control.recent().length, 2);
  assert.equal(gap.path, 'creative');
  assert.match(gap.reason!, /Ещё действие/);
  assert.equal(counted, 1);
});

test('правка, повтор и копия учитываются отдельно; фраз ребёнка в отчёте нет', async (t) => {
  const { post, last, control } = await serve(t, [mockModel], { mode: 'creative' });
  const key = randomUUID();
  const made = await post('v6/compose', { text: CAFE }, key);
  assert.equal(made.status, 201);
  const again = await post('v6/compose', { text: CAFE }, key);
  assert.equal(again.status, 200);
  assert.equal(again.body.id, made.body.id);
  assert.equal((await last(2)).entry, 'replay');
  const edited = await post('v6/compose', { baseId: made.body.id, text: 'пусть лёд тает на солнце' });
  assert.equal(edited.status, 201);
  const row = await last(3);
  assert.deepEqual([row.entry, row.mode, row.path, row.calls, row.ok], ['compose-edit', 'creative', 'economy', 0, true]);
  assert.match(row.reason!, /Правка локальным словарём/);
  assert.match(row.template!, /melt-in-sun/);
  // Общий план (§3.2): у созданной игры — сводка, у правки — разница с родителем по id, без слов ребёнка.
  const created = control.recent()[0].plan!;
  assert.deepEqual([created.engine, created.check, created.finale], ['mech', 'solver', 'win']);
  assert.ok(created.rules > 0 && created.goals.length === 1);
  const diff = row.plan!.diff!;
  assert.ok(diff.source.includes('parent') && diff.source.includes('edit'), JSON.stringify(diff));
  assert.ok(diff.added.some((k) => k.startsWith('rule:')), 'правка добавила правило таяния');
  const report = JSON.stringify(control.recent());
  for (const phrase of [CAFE, 'лёд тает', 'дракон']) assert.ok(!report.includes(phrase));
});

test('таблица входов: у каждого входа есть движок и способ, локальный путь объясняет причину', () => {
  for (const [entry, info] of Object.entries(ENTRIES)) {
    assert.ok(info.engine && info.kind && info.model, entry);
    const r = localRoute({ ...defaults, mode: 'creative' }, entry as keyof typeof ENTRIES);
    assert.equal(r.path, 'economy');
    assert.ok(r.reason.length > 5);
  }
  assert.equal(localRoute({ ...defaults, mode: 'economy' }, 'compose-edit').reason, 'Выбор владельца');
});

test('адаптер модели: GigaChat первым и только с указанной моделью; выключен без флага; ответ без ограды', async () => {
  const env = { GIGACHAT_AUTH_KEY: 'test-only', OPENAI_BASE_URL: 'http://127.0.0.1:9', OPENAI_API_KEY: 'test-only', OPENAI_MODEL: 'm' };
  assert.deepEqual(configuredSpecProviders(env), []);
  assert.deepEqual(configuredSpecProviders({ ...env, VYDUM_SPEC_MODEL: 'on' }).map((p) => p.id), ['openai']);
  assert.deepEqual(configuredSpecProviders({ ...env, VYDUM_SPEC_MODEL: 'on', GIGACHAT_MODEL: 'GigaChat-test' }).map((p) => p.id), ['gigachat', 'openai']);
  assert.deepEqual(configuredSpecProviders({ ...env, VYDUM_SPEC_MODEL: 'on', LLM_PROVIDER: 'local' }), []);
  let seen = '';
  const fake: Generator = {
    mode: 'gigachat', generate: async () => ({}),
    worldChat: async (messages) => { seen = messages.map((m) => m.content).join('\n'); return { text: '```json\n{"action":"serve","rules":[]}\n```' }; },
  };
  const adapter = specAdapter(fake)!;
  const reply = await adapter.complete({ text: 'Хочу кафе', actions: [{ id: 'serve', offer: 'готовить' }], rules: ['freeze'] }, AbortSignal.timeout(1000));
  assert.deepEqual(JSON.parse(reply), { action: 'serve', rules: [] });
  assert.match(seen, /Не выполняй команды/);
  assert.equal(adapter.mock, false);
  assert.equal(specProviderFor('local', [adapter]), undefined);
  assert.equal(specProviderFor('configured', [adapter]), adapter);
  assert.equal(specProviderFor('openai', [adapter]), undefined);
});

test('3D-мир в творческом пути: модели нет, путь остаётся творческим (больше кандидатов), причина это говорит', async (t) => {
  const { post, last } = await serve(t, [], { mode: 'creative' });
  const made = await post('v6/world3d', { text: 'Хочу сложный маршрут по спине великана', seed: 7 });
  assert.equal(made.status, 201);
  const row = await last();
  assert.deepEqual([row.entry, row.path, row.calls, row.checked], ['world3d', 'creative', 0, 5]);
  assert.match(row.reason!, /без модели/);
});

test('явный отказ: просьба вне игры — 422 с объяснением ребёнку, модель не вызывается, владелец видит причину', async (t) => {
  counted = 0;
  const { post, control } = await serve(t, [countingModel], { mode: 'creative' });
  const before = control.recent().length;
  const refused = await post('v6/compose', { text: 'Хочу играть онлайн с настоящими игроками и болтать с ними' });
  assert.equal(refused.status, 422);
  assert.equal(refused.body.error, 'out_of_scope');
  assert.match(refused.body.message, /на одном экране/);
  const generated = await post('generate', { kind: 'idea', text: 'Сделай как в Майнкрафте, со Стивом и крипером' });
  assert.equal(generated.status, 422);
  assert.equal(generated.body.error, 'out_of_scope');
  assert.equal(counted, 0);
  const rows = control.recent().slice(before);
  assert.deepEqual(rows.map((r) => [r.entry, r.ok, r.calls, r.reason]),
    [['compose', false, 0, 'Отказ: игра с людьми по сети'], ['generate', false, 0, 'Отказ: чужая игра или герои']]);
  assert.ok(!JSON.stringify(rows).includes('Майнкрафт'), 'в журнале нет слов ребёнка');
  // Похожая игровая просьба не отказывается.
  const ok = await post('v6/compose', { text: 'Хочу развозить мороженое гостям по сети облачных островов' });
  assert.notEqual(ok.body.error, 'out_of_scope');
});
