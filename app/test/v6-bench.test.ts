import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownMechanic, localPlanner, noisyPlanner, parsePlan, runBench, type BenchCase, type Planner } from '../src/server/v6-bench.ts';
import { loadPhrases } from './fixtures/studio-score.ts';

const cases = (): BenchCase[] => [...loadPhrases('phrases-studio50.json'), ...loadPhrases('phrases-studio-v6.json').map((p) => ({ ...p, id: 1000 + p.id }))];

test('§6A стенд: локальный разбор как планировщик — результат совпадает с прежним отчётом STUDIO-50/V6', async () => {
  const r = await runBench(localPlanner, cases(), { known: knownMechanic });
  assert.equal(r.total, 90);
  assert.equal(r.summary.firstTry, 100);
  assert.equal(r.summary.retries, 0);
  // 49/50 + 38/40 из PHRASES-V6.md: стенд считает так же, как прежние отчёты.
  assert.equal(r.rows.filter((x) => x.ok).length, 87);
  assert.equal(r.summary.gamesFailed, 0, 'каждая выбранная v6-игра строится и доказывается');
  assert.ok(r.rows.some((x) => x.game === 'proved'));
  // «Движок пока не умеет»: 8 фраз ждут честную замену; одну (№49) локальный разбор подменяет броском.
  assert.deepEqual(r.summary.engineCant, { cases: 8, honest: 7 });
});

test('§6A стенд: шумная модель — отказы ловятся, повторы считаются, ошибки видны в своих графах', async () => {
  const r = await runBench(noisyPlanner(7), cases(), { known: knownMechanic });
  const base = await runBench(localPlanner, cases(), { known: knownMechanic });
  assert.ok(r.summary.firstTry < 100 && r.summary.retries > 0);
  assert.ok(r.summary.accepted < 100, 'неизвестная механика не принимается и после повтора');
  assert.ok(r.rows.filter((x) => x.ok).length < base.rows.filter((x) => x.ok).length);
  assert.ok(r.summary.forbidden.found < base.summary.forbidden.found, 'потерянные запреты видны');
  assert.ok(r.summary.wrongSubstitution > base.summary.wrongSubstitution, 'подмена механики видна');
  assert.ok(r.summary.tokens > 0 && r.summary.cost !== null);
  assert.ok(r.rows.filter((x) => !x.accepted).every((x) => x.error && x.attempts === 2));
});

test('§6A стенд: формат ответа модели строгий — код, лишние поля и чужие механики отклоняются', () => {
  assert.ok('plan' in parsePlan('{"outcome":"exact","mechanic":"act-fly","forbidden":["race"]}', knownMechanic));
  assert.ok('plan' in parsePlan('```json\n{"outcome":"replace","word":"пушка","forbidden":[]}\n```', knownMechanic));
  assert.ok('error' in parsePlan('{"outcome":"exact","mechanic":"act-fly","forbidden":[],"code":"x"}', knownMechanic));
  assert.ok('error' in parsePlan('{"outcome":"exact","mechanic":"v6-teleport","forbidden":[]}', knownMechanic));
  assert.ok('error' in parsePlan('{"outcome":"exact","mechanic":"act-fly","forbidden":["kill"]}', knownMechanic));
  assert.ok('error' in parsePlan('Вот план: {}', knownMechanic));
  assert.ok(knownMechanic('v6-island-race') && knownMechanic('mix-walk') && !knownMechanic('act-teleport'));
});

test('§6A стенд: сбой поставщика не роняет стенд — строка без плана с причиной', async () => {
  const down: Planner = { name: 'down', async plan() { throw new Error('offline'); } };
  const r = await runBench(down, cases().slice(0, 3), { known: knownMechanic });
  assert.equal(r.summary.accepted, 0);
  assert.ok(r.rows.every((x) => x.error?.startsWith('сбой поставщика') && x.attempts === 2));
});

test('§6A стенд: GigaChat-планировщик на моке HTTP — модель из конфига, повтор с причиной отказа, токены', async () => {
  const { gigaChat } = await import('../src/server/generator.ts');
  const { gigaPlanner } = await import('../src/server/v6-bench.ts');
  const sent: Array<{ model: string; messages: Array<{ content: string }> }> = [];
  let n = 0;
  const fake = (async (url: string, init: RequestInit) => {
    if (url.endsWith('/oauth')) return Response.json({ access_token: 'tok' });
    const body = JSON.parse(String(init.body));
    sent.push(body);
    const content = n++ === 0 ? 'Вот: {"outcome":"exact"}' : '{"outcome":"exact","mechanic":"act-fly","forbidden":["race"]}';
    return Response.json({ choices: [{ message: { content } }], usage: { total_tokens: 120 } });
  }) as typeof fetch;
  const planner = gigaPlanner(gigaChat({ key: 'k', model: 'GigaChat-4-test' }, fake), 'giga', 2);
  const r = await runBench(planner, [{ id: 1, text: 'Хочу летать драконом, без гонок', forbidden: ['race'], expect: { outcome: 'exact', mechanic: 'act-fly' } }], { known: knownMechanic });
  assert.equal(sent[0].model, 'GigaChat-4-test');
  assert.match(sent[0].messages[0].content, /act-fly/);
  assert.match(sent[1].messages.at(-1)!.content, /отклонён \(не JSON\)/);
  assert.deepEqual({ ok: r.rows[0].ok, attempts: r.rows[0].attempts, tokens: r.summary.tokens, cost: r.summary.cost }, { ok: true, attempts: 2, tokens: 240, cost: 0.48 });
});
