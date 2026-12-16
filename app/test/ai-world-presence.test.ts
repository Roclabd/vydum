import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAiWorld, normalizeAiWorldProviderPlan } from '../src/server/ai-world/plan.ts'
import { advance, compile } from '../src/shared/ai-world/engine.ts'

function plan(check = 'some_left', op = '==', n = 0) {
  const name = check === 'counter' ? 'step' : check === 'hero_on_zone' ? 'gate' : 'seed'
  return {
    title: 'Сад', goal: 'Дойди до ворот, пока есть семена', hero: { name: 'кот', emoji: '🐈' },
    things: [{ id: 'seed', name: 'семечко', emoji: '🌱', body: 'item', count: 1 }],
    zones: [{ id: 'gate', name: 'ворота', emoji: '🚪', size: 1 }], forms: [],
    rules: [{
      event: 'enter', thing: '', zone: 'gate', if: [{ check, name, op, n }],
      then: [{ act: 'win', name: '', to: '', n: 0 }], say: 'Готово!',
    }], main: 0,
  }
}

test('all 2,000 condition slots: only positive-presence equivalents change, never counters or none_left', () => {
  let changes = 0
  for (const check of ['some_left', 'none_left', 'hero_on_zone', 'counter']) {
    for (const op of ['>=', '<=', '==', '<', '>']) for (let n = 0; n <= 99; ++n) {
      const raw = plan(check, op, n)
      const canonical = normalizeAiWorldProviderPlan(raw)
      const equivalent = check === 'some_left' && ((op === '>' && n === 0) || (op === '>=' && n === 1))
      assert.deepEqual(raw, plan(check, op, n))
      assert.deepEqual(canonical, equivalent ? plan() : raw)
      if (equivalent) ++changes
    }
  }
  assert.equal(changes, 2)
})

test('the compiled predicate agrees on all legal engine object counts, including the empty and full map', () => {
  const rows = (s: string) => s.padEnd(36, '.').match(/.{6}/g)!
  for (const [op, n] of [['>', 0], ['>=', 1]] as const) {
    const raw = plan('some_left', op, n)
    // The local API still requires the canonical spelling. Only the provider boundary normalizes.
    assert.deepEqual(buildAiWorld(raw), { ok: false, reason: 'condition-slots' })
    const normalized = normalizeAiWorldProviderPlan(raw)
    assert.deepEqual(normalizeAiWorldProviderPlan(normalized), normalized)
    const result = buildAiWorld(normalized)
    assert.ok(result.ok)
    assert.deepEqual(result, buildAiWorld(plan()))
    const { world } = result
    assert.deepEqual(world.rules[0].if, ['any seed'])
    for (let count = 0; count <= 24; ++count) {
      const things = rows('@.' + world.kinds.seed.char!.repeat(count))
      const ground = rows('.' + world.kinds.gate.char!)
      const g = compile({ ...world, things, ground })
      assert.ok(!('err' in g))
      const expected = op === '>' ? count > n : count >= n
      assert.equal(advance(g, g.start, 'R').outcome, expected ? 'win' : 'progress')
    }
  }
})

test('ambiguous, stronger, wrong-kind and malformed conditions still fail closed', () => {
  const missing = plan('some_left', '>', 0)
  missing.rules[0].if[0].name = 'missing'
  for (const raw of [
    plan('none_left', '>=', 0), plan('some_left', '>=', 0), plan('some_left', '>', 1),
    plan('some_left', '==', 1), plan('hero_on_zone', '>=', 1), missing,
  ]) assert.equal(buildAiWorld(normalizeAiWorldProviderPlan(raw)).ok, false)
  const raw = plan('some_left', '>=', 1)
  for (const extra of [{ n: '1' }, { n: 1.5 }, { unknown: 'anything' }]) {
    const malformed = structuredClone(raw)
    Object.assign(malformed.rules[0].if[0], extra)
    assert.equal(buildAiWorld(normalizeAiWorldProviderPlan(malformed)).ok, false)
  }
})

test('aliases normalize before a singleton transform guard is inferred; no duplicate check', () => {
  const base = plan('some_left', '>=', 1)
  const raw = {
    ...base, zones: [], forms: [{ id: 'plant', name: 'росток', emoji: '🌿', body: 'item' }],
    rules: [
      { event: 'after_move', thing: '', zone: '', if: base.rules[0].if,
        then: [{ act: 'turn_it', name: 'seed', to: 'plant', n: 0 }], say: '' },
      { ...base.rules[0], event: 'touch', thing: 'plant', zone: '', if: [] },
    ],
  }
  const normalized = normalizeAiWorldProviderPlan(raw) as typeof raw
  assert.deepEqual(normalized.rules[0].if, plan().rules[0].if)
  assert.equal(normalized.rules[0].then[0].act, 'turn_all')
  assert.deepEqual(normalizeAiWorldProviderPlan(normalized), normalized)
  assert.ok(buildAiWorld(normalized).ok)
})
