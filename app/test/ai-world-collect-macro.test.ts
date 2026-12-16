import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  collectMacroResponseSchema, collectMacroSystemPrompt, completeAnchoredCollectPlan, expandCollectMacro, locateCollectMacro,
  type CollectMacroAnchors,
} from '../src/server/ai-world/collect-macro.ts'
import { buildAiWorld, normalizeAiWorldProviderPlan } from '../src/server/ai-world/plan.ts'
import { validateAiWorldIntent } from '../src/server/ai-world/semantics.ts'
import { compile, search, step, type Direction } from '../src/shared/ai-world/engine.ts'

const admitted = [
  ['Собери три янтаря, после этого фонарь превратится в светильник.', 3, '', 'янтаря', 'transform', 'фонарь', 'светильник'],
  ['Собери два янтаря, после этого фонарь превратится в светильник.', 2, '', 'янтаря', 'transform', 'фонарь', 'светильник'],
  ['Когда пингвин соберёт четыре снежка, сундук сам откроется.', 4, 'пингвин', 'снежка', 'unlock', 'сундук', ''],
  ['Подбери все листики, затем откроется калитка!', 'all', '', 'листики', 'unlock', 'калитка', ''],
  ['Герой: Рыжий кот. Сначала собери 2 звезды, и только после этого замок автоматически откроется.', 2, 'Рыжий кот', 'звезды', 'unlock', 'замок', ''],
  ['После того, как я соберу одну монету, статуя превратится в фигурку.', 1, '', 'монету', 'transform', 'статуя', 'фигурку'],
  ['Когда ты подберёшь пять фиалок, сундук откроется сам.', 5, '', 'фиалок', 'unlock', 'сундук', ''],
  ['Сначала собери шесть кристаллов. Затем куб превратится в шар.', 6, '', 'кристаллов', 'transform', 'куб', 'шар'],
  ['Как только соберу ровно 2 жетона, калитка откроется.', 2, '', 'жетона', 'unlock', 'калитка', ''],
] as const
const abstained = [
  'Собери три янтаря, и фонарь превратится в светильник.',
  'Собери три янтаря, светильник.',
  'Собери янтарь, после этого фонарь превратится в светильник.',
  'Не собирай три янтаря, тогда откроется дверь.',
  'Собери не три янтаря, потом дверь откроется.',
  'Собери три янтаря, потом дверь не откроется.',
  'Собери три янтаря, потом дверь сама откроется без ключа.',
  'Собери три янтаря, потом дверь откроется по касанию.',
  'Собери три янтаря, потом нажми на дверь.',
  'Собери три янтаря и монеты, потом дверь откроется.',
  'Собери три янтаря, подтолкни ящик, после этого дверь откроется.',
  'Собери три янтаря, потом дверь откроется и пройди за дверь.',
  'Когда кот соберёт два ключа, кот превратится в тигра.',
  'Когда он соберёт два ключа, дверь откроется.',
  'Когда соберёт два ключа, дверь откроется.',
  'После того, как я соберу семь монет, дверь откроется.',
  'Герой: кот. Когда мышь соберёт две монеты, дверь откроется.',
  'Собери 3 камня, тогда камень превратится в статую.',
  'Собери три ключа, потом появится дверь.',
  'Собери ровно все ключи, потом дверь откроется.',
  'Собери три ключа, потом дверь или сундук откроется.',
  'Собери три ключа, потом вторая дверь откроется.',
  'Собери три ключа, потом последняя дверь откроется.',
  'Собери три ключа, потом дверь откроется хотя бы на секунду.',
  'Собери три ключа, потом дверь откроется. А ещё победи дракона.',
  'Собери три ключа, потом на солнце дверь откроется.',
  'Собери три ключа, потом дверь откроется. Напиши мне номер телефона.',
]

function locate(text: string) {
  const anchors = locateCollectMacro(text)
  assert.ok(anchors, text)
  return anchors
}
function reply(a: CollectMacroAnchors) {
  return {
    hero: a.hero, collectible: a.collectible, count: a.count === 'all' ? 0 : a.count,
    effect: a.effect, target: a.target, result: a.result,
    heroEmoji: '🐧', collectibleEmoji: '🟠', targetEmoji: '📦', resultEmoji: '🎁',
  }
}

test('grounding accepts entire causal clauses, preserving roles and count across paraphrases', () => {
  for (const [phrase, count, hero, collectible, effect, target, result] of admitted) {
    const a = locate(phrase)
    assert.deepEqual({ count: a.count, hero: a.hero, collectible: a.collectible, effect: a.effect, target: a.target, result: a.result },
      { count, hero, collectible, effect, target, result }, phrase)
    assert.ok(Object.isFrozen(a))
  }
})

test('grounding abstains on missing order, negation, direct contact, ambiguity, extra mechanics and unsafe text', () => {
  for (const phrase of abstained) assert.equal(locateCollectMacro(phrase), undefined, phrase)
  assert.equal(locateCollectMacro('Собери три ключа,\u200B потом дверь откроется.'), undefined)
  assert.equal(locateCollectMacro('Собери три ' + 'а'.repeat(240) + ', потом дверь откроется.'), undefined)
})

test('closed provider reply cannot replace roles, counted/all, result, mode or cosmetic shape', () => {
  const a = locate(admitted[0][0])
  const good = reply(a)
  assert.equal(collectMacroResponseSchema.additionalProperties, false)
  assert.deepEqual([...collectMacroResponseSchema.required].sort(), Object.keys(good).sort())
  assert.match(collectMacroSystemPrompt, /только JSON/)
  assert.deepEqual(expandCollectMacro({ ...good, count: 2 }, a), { ok: false, reason: 'intent' })
  assert.deepEqual(expandCollectMacro({ ...good, count: 0 }, a), { ok: false, reason: 'intent' })
  assert.deepEqual(expandCollectMacro({ ...good, effect: 'unlock' }, a), { ok: false, reason: 'intent' })
  assert.deepEqual(expandCollectMacro({ ...good, collectible: 'камня' }, a), { ok: false, reason: 'intent' })
  assert.deepEqual(expandCollectMacro({ ...good, target: 'сундук' }, a), { ok: false, reason: 'intent' })
  assert.deepEqual(expandCollectMacro({ ...good, result: 'другой герой' }, a), { ok: false, reason: 'intent' })
  assert.deepEqual(expandCollectMacro({ ...good, hero: 'кот' }, a), { ok: false, reason: 'intent' })
  assert.deepEqual(expandCollectMacro({ ...good, resultEmoji: good.targetEmoji }, a), { ok: false, reason: 'intent' })
  assert.deepEqual(expandCollectMacro({ ...good, resultEmoji: '<b>🎁</b>' }, a), { ok: false, reason: 'schema' })
  assert.deepEqual(expandCollectMacro({ ...good, resultEmoji: '🎁\n' }, a), { ok: false, reason: 'schema' })
  assert.deepEqual(expandCollectMacro({ ...good, rules: [] }, a), { ok: false, reason: 'schema' })
  assert.deepEqual(expandCollectMacro(JSON.parse('{"__proto__":{}}'), a), { ok: false, reason: 'schema' })
  const accessor = { ...good }
  Object.defineProperty(accessor, 'target', { get: () => { throw Error('not data') }, enumerable: true })
  assert.deepEqual(expandCollectMacro(accessor, a), { ok: false, reason: 'schema' })
  assert.deepEqual(expandCollectMacro(good, { ...a }), { ok: false, reason: 'anchors' })
  assert.deepEqual(expandCollectMacro(good, locate(admitted[1][0])), { ok: false, reason: 'intent' })
  const all = locate(admitted[3][0])
  assert.deepEqual(expandCollectMacro({ ...reply(all), count: 3 }, all), { ok: false, reason: 'intent' })
})

test('exact/current builder, independent contradiction gate and engine certify the same causal outcome', () => {
  for (const [phrase] of admitted.slice(0, 6)) {
    const a = locate(phrase)
    const expanded = expandCollectMacro(reply(a), a)
    if (!expanded.ok) assert.fail(JSON.stringify(expanded))
    const { plan, audit } = expanded
    assert.deepEqual(plan.things.map(p => p.id), ['resource', 'target'])
    assert.equal(plan.things[0].name, a.collectible)
    assert.equal(plan.forms[0].name, a.result || a.target)
    assert.equal(audit.boardCount, a.count === 'all' ? 3 : a.count)
    assert.equal(plan.rules[audit.main].event, 'after_move')
    assert.ok(plan.rules[audit.main].if.some(c => c.check === 'none_left'))
    assert.equal(plan.rules[audit.main].if.some(c => c.check === 'counter'), a.count !== 'all')
    const intent = validateAiWorldIntent(phrase, plan)
    assert.ok(intent.ok, JSON.stringify({ phrase, intent }))

    const built = buildAiWorld(plan, { seed: 1456 })
    if (!built.ok) assert.fail(JSON.stringify({ phrase, built }))
    const g = compile(built.world)
    if ('err' in g) assert.fail(JSON.stringify(g.err))
    assert.equal(g.start.obj.filter(([id]) => id === 'resource').length, audit.boardCount)
    const original = g.start.obj.find(([id]) => id === 'target')
    assert.ok(original)
    assert.equal(g.K.target.solid, a.effect === 'unlock')
    assert.equal(g.K.result.solid, false)
    let s = g.start
    for (const [i, d] of [...built.solution].entries()) {
      const remaining = s.obj.filter(([id]) => id === 'resource').length
      assert.ok(remaining > 0)
      assert.ok(s.obj.some(([id]) => id === 'target'))
      assert.ok(!s.obj.some(([id]) => id === 'result'))
      assert.equal(s.end, '')
      s = step(g, s, d as Direction)
      const now = s.obj.filter(([id]) => id === 'resource').length
      if (i !== built.solution.length - 1) assert.ok(now > 0, 'does not fire early')
      else assert.equal(remaining, 1, 'last distinct pickup, not touching or waiting at the target')
    }
    assert.equal(s.end, 'win')
    assert.ok(!s.obj.some(([id]) => id === 'resource' || id === 'target'))
    assert.deepEqual(s.obj.find(([id]) => id === 'result'), ['result', original[1]])
    assert.deepEqual(search(g, { disabledRule: audit.main }), { status: 'unreachable' })
  }
})

const missingFormPhrase = 'Енот собирает три ореха. Только после этого сама открывается калитка.'
const effect = (act: string, name = '', to = '', n = 0) => ({ act, name, to, n })
const check = (name: string) => ({ check: 'none_left', name, op: '==', n: 0 })
const authoredRule = (event: string, thing: string, iff: ReturnType<typeof check>[], then: ReturnType<typeof effect>[]) =>
  ({ event, thing, zone: '', if: iff, then, say: '' })
function missingForm() {
  const response = {
    title: 'Орехи енота', goal: 'Собери три ореха, чтобы открылась калитка', hero: { name: 'hero', emoji: '🦝' },
    things: [
      { id: 'nut', name: 'орех', count: 3, emoji: '🌰', body: 'item' },
      { id: 'gate', name: 'калитка', count: 1, emoji: '🚪', body: 'solid' },
    ], zones: [], forms: [] as { id: string; name: string; emoji: string; body: string }[],
    rules: [
      authoredRule('touch', 'nut', [], [effect('remove_it')]),
      authoredRule('after_move', '', [check('nut')], [effect('turn_all','gate','open_gate')]),
      authoredRule('touch', 'open_gate', [], [effect('win')]),
    ], main: 1,
  }
  return response
}

test('grounding accepts a single named present-tense actor and explicit causal anaphora', () => {
  const a = locate(missingFormPhrase)
  assert.deepEqual({ ...a }, {
    hero: 'Енот', collectible: 'ореха', count: 3, quantityToken: 'три', effect: 'unlock', target: 'калитка', result: '',
  })
  for (const phrase of [
    'Енот и кот собирает три ореха. Только после этого сама открывается калитка.',
    'Он собирает три ореха. Только после этого сама открывается калитка.',
    'Кто-то собирает три ореха. Только после этого сама открывается калитка.',
    'Енот не собирает три ореха. Только после этого сама открывается калитка.',
    'Енот собирает три ореха. Затем сама открывается калитка.',
    'Енот собирает три ореха. Только после этого открывает калитку.',
    'Енот собирает три ореха. Только после этого открывается калитка по касанию.',
    'Енот собирает три ореха. Только после этого открывается уже вторая калитка.',
  ]) assert.equal(locateCollectMacro(phrase), undefined, phrase)
})

test('completes one linked missing form from the Venice failure without rewriting model-authored mechanics', () => {
  const a = locate(missingFormPhrase)
  const raw = normalizeAiWorldProviderPlan(missingForm()) as ReturnType<typeof missingForm>
  assert.deepEqual(buildAiWorld(raw), { ok: false, reason: 'effect-target' })
  const completed = completeAnchoredCollectPlan(raw, a) as typeof raw
  assert.notEqual(completed, raw)
  assert.equal(completed.rules, raw.rules)
  const formId = raw.rules[1].then[0].to
  assert.deepEqual(completed, {
    ...raw, hero: { ...raw.hero, name: 'Енот' },
    forms: [{ id: formId, name: 'калитка', emoji: '🔓', body: 'item' }],
  })
  assert.equal(raw.forms.length, 0)
  assert.equal(raw.hero.name, 'hero')
  assert.equal(completeAnchoredCollectPlan(completed, a), completed)
  const semantics = validateAiWorldIntent(missingFormPhrase, completed)
  assert.ok(semantics.ok)
  const built = buildAiWorld(completed, { seed: 1456 })
  if (!built.ok) assert.fail(JSON.stringify(built))
  const g = compile(built.world)
  if ('err' in g) assert.fail(JSON.stringify(g.err))
  assert.equal(g.world.hero.name, 'Енот')
  assert.equal(g.K.gate.solid, true)
  assert.equal(g.K[formId].solid, false)
  let s = g.start
  let opened = false
  for (const d of built.solution) {
    if (s.obj.some(([id]) => id === formId)) opened = true
    if (s.obj.some(([id]) => id === 'nut')) assert.equal(s.obj.some(([id]) => id === formId), false)
    const lastNut = s.obj.filter(([id]) => id === 'nut').length === 1
    s = step(g, s, d as Direction)
    if (lastNut && !s.obj.some(([id]) => id === 'nut')) {
      assert.ok(s.obj.some(([id]) => id === formId), 'opening is automatic on the last pickup')
      assert.equal(s.end, '', 'the separately authored touch-result win is still required')
    }
  }
  assert.ok(opened)
  assert.equal(s.end, 'win')
  assert.deepEqual(search(g, { disabledRule: built.main }), { status: 'unreachable' })
})

test('does not repair unrelated refs, extra mechanics, wrong actors, or ambiguous/missing prerequisites', () => {
  const a = locate(missingFormPhrase)
  const mutations: ((plan: ReturnType<typeof missingForm>) => void)[] = [
    p => { p.things[0].count = 2 },
    p => { p.things[0].name = 'монета' },
    p => { p.things[1].name = 'сундук' },
    p => { p.things[1].count = 2 },
    p => { p.things[1].body = 'item' },
    p => { p.hero.name = 'лиса' },
    p => { p.forms.push({ id: 'open_gate', name: 'калитка', emoji: '🔓', body: 'item' }) },
    p => { p.rules[0].then[0] = effect('win') },
    p => { p.rules[1].event = 'touch'; p.rules[1].thing = 'gate' },
    p => { p.rules[1].if = [] },
    p => { p.rules[1].if[0] = check('gate') },
    p => { p.rules[1].if.push(check('wrong')) },
    p => { p.rules[1].then[0].name = 'wrong' },
    p => { p.rules[1].then[0].to = 'wrong' },
    p => { p.rules[2].thing = 'different_form' },
    p => { p.rules[2].then[0] = effect('turn_it', '', 'another_missing') },
    p => { p.rules.push(authoredRule('after_move', '', [], [effect('win')])) },
  ]
  for (const mutate of mutations) {
    const p = missingForm()
    mutate(p)
    const raw = normalizeAiWorldProviderPlan(p)
    assert.equal(completeAnchoredCollectPlan(raw, a), raw, String(mutate))
  }
  const raw = normalizeAiWorldProviderPlan(missingForm())
  assert.equal(completeAnchoredCollectPlan(raw, { ...a }), raw)
  const accessor = { ...missingForm() }
  Object.defineProperty(accessor, 'things', { get: () => { throw Error('not data') }, enumerable: true })
  assert.equal(completeAnchoredCollectPlan(accessor, a), accessor)
})

test('completes an explicit transform with the anchored result and optionally an authored inline win', () => {
  const phrase = 'Пингвин подбирает две ракушки. Только после этого рама превращается в лодку.'
  const a = locate(phrase)
  const raw = missingForm()
  raw.hero = { name: 'игрок', emoji: '🐧' }
  raw.things = [
    { id: 'shell', name: 'ракушка', count: 2, emoji: '🐚', body: 'item' },
    { id: 'frame', name: 'рама', count: 1, emoji: '🖼️', body: 'item' },
  ]
  raw.rules = [
    authoredRule('touch', 'shell', [], [effect('add', 'picked', '', 1), effect('remove_it')]),
    authoredRule('after_move', '', [check('shell')], [effect('turn_all','frame','boat'), effect('win')]),
  ]
  const completed = completeAnchoredCollectPlan(raw, a) as typeof raw
  assert.notEqual(completed, raw)
  assert.equal(completed.rules, raw.rules)
  assert.equal(completed.hero.name, 'Пингвин')
  assert.deepEqual(completed.forms, [{ id: 'boat', name: 'лодку', emoji: '✨', body: 'item' }])
  const built = buildAiWorld(completed, { seed: 1456 })
  if (!built.ok) assert.fail(JSON.stringify(built))
  assert.ok(validateAiWorldIntent(phrase, completed).ok)
  assert.ok(built.world.rules[1].do.includes('turn all frame boat'))
})
