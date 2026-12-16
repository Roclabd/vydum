import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import {
  strategy,
  defaults,
  decide,
  providersFor,
  selectWorld,
  refineRecipe,
  compare,
} from '../src/server/strategy.ts';
import { localGenerator, type Generator } from '../src/server/generator.ts';
import { localPlan } from '../src/server/core.ts';
import { createApp } from '../src/server/http.ts';
import { openStore } from '../src/server/db.ts';
import { verifyWorld3 } from '../src/shared/v6/world3d-gen/index.ts';

test('Auto: условия важнее совпадения в реестре. Economy исключает облако', () => {
  const cloud = { ...localGenerator, mode: 'gigachat' } as Generator;
  const alt = { ...cloud, mode: 'openai' } as Generator;
  assert.equal(decide(defaults, 'кафе дракона', true).path, 'economy');
  const complex = decide(defaults, 'Кафе дракона, но только если заморозишь облако', true);
  assert.equal(complex.path, 'creative');
  assert.deepEqual(providersFor(complex, [cloud, alt]), [cloud]);
  assert.deepEqual(providersFor({ ...complex, reserve: true }, [cloud, alt]), [cloud, alt]);
  assert.deepEqual(providersFor({ ...complex, path: 'economy', reserve: true }, [cloud, alt]), [
    localGenerator,
  ]);
  assert.deepEqual(providersFor({ ...complex, provider: 'openai' }, [cloud]), [localGenerator]);
});
test('Проверенные 3D-карты, повторяемость и приоритет длины', () => {
  for (const theme of ['dive', 'giant', 'volcano'] as const) {
    for (const seed of [0, 7, 49]) {
      const a = selectWorld(theme, seed, '', decide(defaults, ''));
      const b = selectWorld(theme, seed, 'короткий путь', decide(defaults, 'короткий путь'));
      const c = selectWorld(theme, seed, 'длинный путь', decide(defaults, 'длинный путь'));
      assert.equal(a.checked, 1);
      assert.ok(b.checked > 1);
      assert.ok(b.report.length <= a.report.length && c.report.length >= a.report.length);
      assert.ok(verifyWorld3(c.world).ok);
      assert.deepEqual(
        selectWorld(theme, seed, 'длинный путь', decide(defaults, 'длинный путь')).world,
        c.world
      );
    }
  }
  assert.equal(compare('Хочу копать землю', 7, defaults).intent?.outcome, 'unsupported');
});
test('Усложнение рецепта меняет реальное действие без мутации основы', () => {
  const p = localPlan('кафе дракона')!;
  const extra = refineRecipe(p, 'добавь сахар')!;
  assert.deepEqual(extra.plan.program.rules[0].take, [0, 1]);
  assert.deepEqual(p.program.rules[0].take, [0]);
  assert.equal(refineRecipe(p, 'не добавляй сахар'), undefined);
});
test('Панель: права, проверка настроек, смена без перезапуска, маршрут и повтор запроса', async (t) => {
  const sock = createServer();
  await new Promise<void>((r) => sock.listen(0, '127.0.0.1', r));
  const addr = sock.address();
  assert.ok(addr && typeof addr === 'object');
  await new Promise<void>((r) => sock.close(() => r()));
  const origin = 'http://127.0.0.1:' + addr.port,
    ownerKey = randomUUID(),
    control = strategy();
  const store = openStore(':memory:');
  const orig = process.env.VYDUM_V6;
  process.env.VYDUM_V6 = 'on';
  const app = createApp({ origin, store, dist: 'dist', strategy: control, ownerKey });
  await new Promise<void>((r) => app.listen(addr.port, '127.0.0.1', r));
  t.after(async () => {
    await new Promise<void>((r) => app.close(() => r()));
    store.close();
    if (orig) process.env.VYDUM_V6 = orig;
    else delete process.env.VYDUM_V6;
  });
  let cookie = '';
  const req = (path: string, data?: object, owner = false, id: string = randomUUID()) =>
    fetch(origin + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: {
        origin,
        cookie,
        authorization: owner ? 'Bearer ' + ownerKey : '',
        'content-type': 'application/json',
        'idempotency-key': id,
      },
      body: JSON.stringify(data),
    });
  const session = await req('session', { nickname: 'Добрый Енот 3' });
  cookie = session.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await req('owner/settings', defaults)).status, 403);
  assert.equal((await req('owner/settings', { ...defaults, candidates: 99 }, true)).status, 422);
  assert.equal((await req('owner/settings', { ...defaults, provider: 'openai' }, true)).status, 422);
  const text = 'Хочу сложный маршрут по спине великана',
    body = { text, seed: 7 };
  const probe = await (await req('owner/compare', { ...body, candidates: 5 }, true)).json();
  assert.equal(probe.results.length, 3);
  for (const mode of ['economy', 'auto', 'creative']) {
    assert.equal((await req('owner/settings', { ...defaults, mode }, true)).status, 200);
    const key = randomUUID(),
      response = await req('v6/world3d', body, false, key);
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal(
      result.report.length,
      probe.results.find((r: { route: { mode: string } }) => r.route.mode === mode).length
    );
    assert.equal((await req('v6/world3d', body, false, key)).status, 200);
  }
  const stats = await (await req('owner/settings', undefined, true)).json();
  // Повторы по тому же ключу учитываются отдельно (единый учёт входов, TIM-STUDIO-200 §3).
  const made = stats.recent.filter((r: { entry: string }) => r.entry === 'world3d');
  assert.equal(made.length, 3);
  assert.equal(stats.recent.filter((r: { entry: string }) => r.entry === 'replay').length, 3);
  assert.equal(JSON.stringify(stats).includes(text), false);
  assert.deepEqual(
    made.map((r: { checked: number }) => r.checked),
    [1, 5, 5]
  );
  assert.equal(stats.library.layouts, 1);
  await req('owner/settings', { ...defaults, mode: 'economy' }, true);
  const reused = await (await req('v6/world3d', { text })).json();
  assert.equal(reused.world.seed, 10);
  assert.equal(control.recent().at(-1)?.reuse, true);
  const other = await (await req('v6/world3d', { text: 'Хочу найти двух малышей на спине великана' })).json();
  assert.equal(other.world.quest.targets.length, 2);
  assert.equal(control.recent().at(-1)?.reuse, false);
  const forced = await (await req('v6/world3d', { text, seed: 7 })).json();
  assert.equal(forced.world.seed, 7);
  assert.equal(control.recent().at(-1)?.reuse, false);
  assert.equal((await req('v6/world3d', { text: 'Хочу зажечь 9 маяков' })).status, 422);
  assert.equal(
    (await req('owner/compare', { text: 'Хочу два маяка', seed: 7, candidates: 5 }, true)).status,
    200
  );
  assert.equal(store.layoutCount(), 1);
});
import { allocate, measured, account } from '../src/server/meter.ts';
import { compatibleGenerator } from '../src/server/generator.ts';
test('Раздельный учёт по игре, лимит до запроса, честные пропуски токенов', async () => {
  const a = { requests: 0, reported: 0, tokens: 0, blocked: 0 },
    b = { ...a };
  let hits = 0;
  const p = compatibleGenerator({ base: 'https://example.invalid', key: 'mock', model: 'test' }, async () => {
    hits++;
    return Response.json({ usage: { total_tokens: 71 }, choices: [{ message: { content: '{}' } }] });
  });
  await Promise.all([
    measured(1, a, async () => {
      await p.core!('{}', new AbortController().signal);
      await assert.rejects(() => p.core!('{}', new AbortController().signal));
    }),
    measured(2, b, async () => {
      allocate();
      account({});
      await Promise.resolve();
      allocate();
      account({ usage: { total_tokens: 80 } });
    }),
  ]);
  assert.equal(hits, 1);
  assert.deepEqual(a, { requests: 1, reported: 1, tokens: 71, blocked: 1 });
  assert.deepEqual(b, { requests: 2, reported: 1, tokens: 80, blocked: 0 });
});
