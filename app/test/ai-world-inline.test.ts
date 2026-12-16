import assert from 'node:assert/strict';
import test from 'node:test';
import { aiWorldResponseSchema, aiWorldEditResponseSchema, buildAiWorld, normalizeAiWorldProviderPlan } from '../src/server/ai-world/plan.ts';
import { compile, play } from '../src/shared/ai-world/engine.ts';

const form = { name: 'Открытый проход', emoji: '🚪', body: 'item' };
const plan = {
  title: 'Открой ворота', goal: 'Коснись ворот', hero: { name: 'Кот', emoji: '🐈' },
  things: [{ id: 'gate', name: 'Ворота', emoji: '🔒', count: 1, body: 'solid' }], zones: [],
  rules: [{ event: 'touch', thing: 'gate', zone: '', if: [], say: '', then: [
    { act: 'turn_it', name: '', to: form, n: 0 }, { act: 'win', name: '', to: { name: '', emoji: '', body: '' }, n: 0 },
  ] }], main: 0,
};

test('live create schema has inline results and no forms, edit still has forms', () => {
  assert.ok(!(aiWorldResponseSchema.required as string[]).includes('forms'));
  assert.ok(!('forms' in (aiWorldResponseSchema.properties as object)));
  assert.ok((aiWorldEditResponseSchema.required as string[]).includes('forms'));
  assert.match(JSON.stringify(aiWorldResponseSchema), /"to":\{"type":"object"/u);
});

test('inline transition allocates a stable kind, never places it on the map, and runs unchanged engine proof', () => {
  const raw = structuredClone(plan);
  const a = normalizeAiWorldProviderPlan(raw) as { forms: Array<{id:string} & typeof form>; rules: { then:{to:string}[] }[] };
  assert.deepEqual(raw, plan);
  assert.deepEqual(normalizeAiWorldProviderPlan(raw), a);
  assert.deepEqual(normalizeAiWorldProviderPlan(a), a);
  assert.deepEqual(a.forms, [{ id: a.rules[0].then[0].to, ...form }]);
  const built = buildAiWorld(a);
  assert.ok(built.ok);
  const g = compile(built.world);
  assert.ok(!('err' in g));
  const target = a.forms[0].id;
  assert.ok(g.start.obj.every(([id]) => id !== target));
  assert.ok(play(g, built.solution).obj.some(([id]) => id === target));
});

test('invalid inline forms and unexpected references fail closed', () => {
  for (const to of ['missing', { ...form, id: 'injected' }, { ...form, body: 'push' },
     { ...form, name: 'Позвони мне' }, { ...form, emoji: 'text' }]) {
    const raw = structuredClone(plan);
    Object.assign(raw.rules[0].then[0], { to });
    assert.equal(buildAiWorld(normalizeAiWorldProviderPlan(raw)).ok, false);
  }
  assert.equal(buildAiWorld(normalizeAiWorldProviderPlan({ ...plan, forms: [] })).ok, false);
});

test('later touch resolves by exact unique result label rather than a model-authored ID', () => {
  const turn = plan.rules[0].then[0];
  const wait = plan.rules[0].then[1];
  const raw = { ...plan, rules: [
    { ...plan.rules[0], then: [turn] },
    { ...plan.rules[0], thing: form.name, then: [wait] },
  ] };
  const normalized = normalizeAiWorldProviderPlan(raw) as { forms: { id: string }[]; rules: { thing: string }[] };
  assert.equal(normalized.rules[1].thing, normalized.forms[0].id);
  assert.ok(buildAiWorld(normalized).ok);
  const mismatch = { ...raw, rules: [raw.rules[0], { ...raw.rules[1], thing: 'Открытый проходик' }] };
  assert.equal(buildAiWorld(normalizeAiWorldProviderPlan(mismatch)).ok, false);
  const bad = { ...raw, rules: [raw.rules[0], { ...raw.rules[1], then: [{ ...wait, to: form }] }] };
  assert.equal(buildAiWorld(normalizeAiWorldProviderPlan(bad)).ok, false);
});
