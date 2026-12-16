import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { advance, compile, play, prove, search, step, type AiWorld } from '../src/shared/ai-world/engine.ts'
import { buildAiWorld, editAiWorld, normalizeAiWorldProviderPlan } from '../src/server/ai-world/plan.ts'
import { openAiWorldStore } from '../src/server/ai-world/store.ts'

const clue = 'Сначала найди ключ!'
const later = 'Ключ слева.'
function world(event: 'touch' | 'enter' = 'touch'): AiWorld {
  const door = event + ' door'
  return {
    title: 'Ключ и дверь', goal: 'Найди ключ и подойди к двери', hero: { name: 'кот', emoji: '🐈' },
    kinds: {
      key: { char: 'k', name: 'ключ', emoji: '🔑' },
      door: { char: 'd', name: 'дверь', emoji: '🚪', solid: event === 'touch' },
    },
    things: [event === 'touch' ? 'k@.d' : 'k@..'], ground: [event === 'touch' ? '....' : '...d'],
    rules: [
      { when: 'touch key', if: [], do: ['remove it'] },
      { when: door, if: ['no key'], do: ['win'], say: 'Готово!' },
      { when: door, if: ['step==2'], do: [], say: clue },
      { when: door, if: [], do: [], say: later },
    ],
    main: 0,
  }
}
function checked(input: AiWorld) {
  const game = compile(input)
  if ('err' in game) assert.fail(game.err.join(' '))
  return game
}

for (const event of ['touch', 'enter'] as const) {
  test(event + ': first eligible fallback speaks, with identical moves, search graph and required main', () => {
    const w = world(event)
    const g = checked(w), plain = checked({ ...w, rules: w.rules.slice(0, 2) })
    assert.deepEqual(g.world.rules, w.rules)
    const first = advance(g, step(g, g.start, 'R'), 'R')
    assert.deepEqual(first.say, [clue])
    assert.equal(first.outcome, event === 'touch' ? 'noop' : 'progress')
    assert.equal(first.state.end, '')
    assert.deepEqual(first.state.vars, { step: 2 })
    assert.deepEqual(advance(g, play(g, 'UR'), 'R').say, [later])
    const won = advance(g, play(g, 'LRR'), 'R')
    assert.equal(won.outcome, 'win')
    assert.deepEqual(won.say, ['Готово!'])
    assert.deepEqual(prove(g), { ok: true, path: 'LRRR' })
    assert.deepEqual(search(g, { disabledRule: 0 }), { status: 'unreachable' })
    // Compare every transition reachable in the original gameplay graph.
    const queue = [plain.start], seen = new Set([plain.key(plain.start)])
    for (const before of queue) for (const d of ['U', 'D', 'L', 'R'] as const) {
      const expected = advance(plain, before, d), actual = advance(g, before, d)
      assert.deepEqual(actual.state, expected.state)
      assert.equal(actual.outcome, expected.outcome)
      const key = plain.key(expected.state)
      assert.equal(g.key(actual.state), key)
      if (!seen.has(key)) { seen.add(key); queue.push(expected.state) }
    }
    w.rules[1].if = []
    assert.deepEqual(prove(checked(w)), { ok: false, reason: 'main-not-needed' })
  })
}

test('touch then enter hint then auto: no extra speech or lost round within the six-pass limit', () => {
  const w = world('enter')
  w.kinds.pad = { char: 'p', name: 'плита', emoji: '🟩' }
  w.things = ['k@.p']
  w.rules.push({ when: 'touch pad', if: [], do: ['stage=1'], say: 'Плита' })
  // Reverse order forces one change per scan; the final seventh must not run.
  for (let i = 7; i >= 1; i--) {
    w.rules.push({ when: 'auto', if: ['stage==' + i], do: ['stage+1'], say: 'Этап ' + i })
  }
  const g = checked(w), plain = checked({ ...w, rules: w.rules.filter(r => r.do.length) })
  const result = advance(g, play(g, 'R'), 'R')
  assert.deepEqual(result.state, play(plain, 'RR'))
  assert.equal(result.state.vars.stage, 7)
  assert.deepEqual(result.say, ['Плита', clue, 'Этап 1', 'Этап 2', 'Этап 3', 'Этап 4', 'Этап 5', 'Этап 6'])
})

test('caption cannot become main, hide gameplay, invent a reference, repeat automatically or be silent', () => {
  const w = world(), [key, win, hint] = w.rules
  assert.ok('err' in compile({ ...w, main: 2 }))
  for (const rules of [
    [key, hint, win], [key, win, hint, { ...win, if: [], do: ['lose'] }],
    [key, win, { ...hint, when: 'enter door' }], [key, win, { ...hint, when: 'touch absent' }],
    [key, win, { ...hint, when: 'auto' }], [key, win, { ...hint, when: 'key on door' }],
    [key, win, { ...hint, if: ['any unknown'] }], [key, win, { ...hint, if: ['unknown==0'] }],
    ...[undefined, '', '  ', '\u200B', '\u0301', '\u3164', 'A\u202EB', 'A\nB', 'a'.repeat(73)]
      .map(say => [key, win, { ...hint, say }]),
  ]) assert.ok('err' in compile({ ...w, rules }))
  const valid = checked({ ...w, rules: [key, win, { ...hint, say: 'Я'.repeat(72) }] })
  assert.equal(advance(valid, play(valid, 'R'), 'R').say[0].length, 72)
})

test('provider captions survive normalization, but neither count as edits nor bypass moderation, slots and links', () => {
  const { title, goal, hero } = world()
  const touch = { event: 'touch', thing: 'door', zone: '' }
  const action = (act: string) => ({ act, name: '', to: '', n: 0 })
  const hint = { ...touch, if: [], then: [], say: clue }
  const plan = {
    title, goal, hero,
    things: [
      { id: 'key', name: 'ключ', emoji: '🔑', count: 1, body: 'item' },
      { id: 'door', name: 'дверь', emoji: '🚪', count: 1, body: 'solid' },
    ],
    zones: [], forms: [], main: 0,
    rules: [
      { ...touch, thing: 'key', if: [], then: [action('remove_it')], say: '' },
      { ...touch, if: [{ check: 'none_left', name: 'key', op: '==', n: 0 }], then: [action('win')], say: 'Ура!' },
      hint,
    ],
  }
  const normalized = normalizeAiWorldProviderPlan(plan)
  assert.deepEqual(normalized, plan)
  const built = buildAiWorld(normalized)
  assert.ok(built.ok)
  assert.deepEqual(built.world.rules[2], { when: 'touch door', if: [], do: [], say: clue })
  assert.equal(play(checked(built.world), built.solution).end, 'win')
  const actions = plan.rules.slice(0, 2)
  assert.deepEqual(editAiWorld({ ...plan, rules: actions }, built.world), { ok: false, reason: 'no-edit' })
  assert.equal(buildAiWorld({ ...plan, main: 2 }).ok, false)
  // Four required pickups cannot pass as three just because the hint says so.
  const collect = { ...actions[0], then: [{ act: 'add', name: 'score', to: '', n: 1 }, action('remove_it')] }
  const decoy = { ...hint, if: [{ check: 'counter', name: 'score', op: '>=', n: 3 }] }
  const four = { ...plan, things: [{ ...plan.things[0], count: 4 }, plan.things[1]] }
  assert.ok(buildAiWorld({ ...four, rules: [collect, actions[1]] }).ok)
  assert.equal(buildAiWorld({ ...four, rules: [collect, actions[1], decoy] }).ok, false)
  for (const bad of [
    { ...hint, thing: 'missing' }, { ...hint, zone: 'door' },
    { ...hint, if: [{ check: 'some_left', name: 'key', op: '>', n: 0 }] },
    { ...hint, if: [{ check: 'counter', name: 'unknown', op: '==', n: 0 }] },
    ...['', '  ', 'a'.repeat(73), 'Мой номер телефона', 'https://example.com', 'A\u200DB'].map(say => ({ ...hint, say })),
  ]) assert.equal(buildAiWorld({ ...plan, rules: [...actions, bad] }).ok, false)
})

test('real store preserves hint rules; transient speech replays after undo, never after reload', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec("CREATE TABLE sessions (id TEXT PRIMARY KEY, nickname TEXT, expires_at INTEGER)")
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run('owner', 'Синий Кит', Date.now() + 60_000)
  const store = openAiWorldStore(db, { compile, advance, step })
  const { id } = store.create('owner', world(), 'make')
  const first = store.move('owner', id, 0, 'R')
  const hint = store.move('owner', id, 1, 'R')
  assert.deepEqual(hint.say, [clue])
  const loaded = store.getDraft('owner', id)!
  assert.equal('say' in loaded, false)
  assert.deepEqual(loaded.world.rules, world().rules)
  const back = store.undo('owner', id, 2)
  assert.deepEqual(back.state, first.state)
  assert.deepEqual(store.move('owner', id, back.turn, 'R').say, [clue])
})
