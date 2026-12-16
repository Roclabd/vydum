import assert from 'node:assert/strict'
import { test } from 'node:test'
import { locateAiWorldOrderedTouch, aiWorldOrderedTouchHint } from '../src/server/ai-world/ordered-touch-hint.ts'
import { buildAiWorld } from '../src/server/ai-world/plan.ts'
import { verifyExplicitOrderedTouch } from '../src/server/ai-world/ordered-touch-proof.ts'
import { compile, play } from '../src/shared/ai-world/engine.ts'

const idea = 'Я — робот. Сначала собери два жетона, потом коснись маяка, чтобы зажечь его.'
const a = (act: string, name = '', to = '', n = 0) => ({ act, name, to, n })
const c = (check: string, name: string, op = '==', n = 0) => ({ check, name, op, n })
const r = (thing: string, then: ReturnType<typeof a>[], conditions: ReturnType<typeof c>[] = []) => ({
  event: thing ? 'touch' : 'after_move', thing, zone: '', if: conditions, then, say: '',
})
const plan = () => ({
  title: 'Маяк', goal: 'Собери жетоны и зажги маяк.', hero: { name: 'робот', emoji: '🤖' },
  things: [
    { id: 'coin', name: 'жетон', count: 2, emoji: '🪙', body: 'item' },
    { id: 'tower', name: 'маяк', count: 1, emoji: '🗼', body: 'solid' },
  ],
  zones: [], forms: [{ id: 'lit', name: 'Горящий маяк', emoji: '💡', body: 'item' }],
  rules: [
    r('coin', [a('add', 'coins', '', 1), a('remove_it')]),
    r('tower', [a('turn_it', '', 'lit'), a('win')], [c('none_left', 'coin')]),
  ], main: 1,
})
function world(p: ReturnType<typeof plan>) {
  const built = buildAiWorld(p)
  assert.ok(built.ok, JSON.stringify(built))
  const g = compile(built.world)
  assert.ok(!('err' in g))
  assert.equal(play(g, built.solution).end, 'win')
  return built
}

test('caption, arbitrary removal and invisible label changes do not light the touched object', () => {
  const valid = plan()
  assert.equal(verifyExplicitOrderedTouch(idea, world(valid)), undefined)
  for (const then of [[a('win')], [a('remove_it'), a('win')]]) {
    const p = plan(); p.forms = []; p.rules[1].then = then; p.rules[1].say = 'Маяк зажёгся!'
    assert.equal(verifyExplicitOrderedTouch(idea, world(p)), 'condition')
  }
  const labelOnly = plan()
  labelOnly.forms[0].emoji = labelOnly.things[1].emoji
  labelOnly.forms[0].body = labelOnly.things[1].body
  assert.equal(verifyExplicitOrderedTouch(idea, world(labelOnly)), 'condition')
  const solidButUnlit = plan()
  solidButUnlit.forms[0].emoji = solidButUnlit.things[1].emoji
  assert.equal(verifyExplicitOrderedTouch(idea, world(solidButUnlit)), 'condition')
})

test('require distinct pickups before separate contact, even if a generic engine proof passes', () => {
  for (const n of [1,2]) {
    const p = plan()
    p.rules[1].if = [c('counter','coins','>=',n)]
    assert.equal(verifyExplicitOrderedTouch(idea, world(p)), n === 1 ? 'number' : undefined)
  }
  const bulk = plan()
  bulk.rules[0].then = [a('remove_all','coin')]
  assert.equal(verifyExplicitOrderedTouch(idea, world(bulk)), 'number')
  const auto = plan()
  auto.rules.splice(1,1,r('', [a('turn_all','tower','lit')], [c('none_left','coin')]), r('lit',[a('win')]))
  assert.ok(['trigger','number'].includes(verifyExplicitOrderedTouch(idea, world(auto)) ?? 'ok'))
})

test('a contact must change the named board piece rather than another object', () => {
  const p = plan()
  p.things.push({ id: 'lamp', name: 'Лампа', count: 1, body: 'item', emoji: '🪔' })
  p.rules[1].then = [a('turn_all','lamp','lit'),a('win')]
  assert.equal(verifyExplicitOrderedTouch(idea, world(p)), 'condition')
  const anotherContact = plan()
  anotherContact.things.push({ id: 'lever', name: 'Рычаг', count: 1, body: 'item', emoji: '🎚️' })
  anotherContact.rules[1].thing = 'lever'
  anotherContact.rules[1].then = [a('turn_all','tower','lit'),a('win')]
  assert.equal(verifyExplicitOrderedTouch(idea, world(anotherContact)), 'trigger')
})

test('opening a real solid barrier may remove it; simply touching need not change its form', () => {
  const p = plan()
  p.things[1].name = 'красная калитка'
  p.forms = []
  p.rules[1].then = [a('remove_it'),a('win')]
  const phrase = 'Сначала собери два жетона, потом коснись красной калитки, чтобы открыть красную калитку.'
  assert.ok(verifyExplicitOrderedTouch(phrase, world(p)) === undefined)
  p.things[1].body = 'item'
  assert.equal(verifyExplicitOrderedTouch(phrase, world(p)), 'condition')
  p.things[1].name = 'маяк'
  p.rules[1].then = [a('win')]
  const simple = idea.replace(', чтобы зажечь его','')
  assert.equal(verifyExplicitOrderedTouch(simple, world(p)), undefined)
})

test('abstain at ambiguous referents or if a third action is not the touched object', () => {
  const p = plan(); p.rules[1].then = [a('win')]; p.forms = []
  for (const text of [
    'Сначала собери два жетона, потом коснись маяка, затем зажги его.',
    'Сначала собери два жетона, потом коснись маяка, чтобы зажечь лампу.',
    'Сначала собери два жетона, потом коснись фонаря, чтобы включить его.',
    'Сначала собери два жетона, потом можно коснуться маяка, чтобы зажечь его.',
  ]) assert.equal(verifyExplicitOrderedTouch(text, world(p)), undefined, text)
  p.things.push({ ...p.things[1], id: 'other' })
  assert.equal(verifyExplicitOrderedTouch(idea, world(p)), undefined)
})

test('bare hero and positive single-state purpose keep a strict manual gate', () => {
  const idea = 'Я сова. Сначала собери два жетона, потом коснись маяка, чтобы он загорелся.'
  assert.deepEqual(locateAiWorldOrderedTouch(idea), {
    hero: 'сова', count: 2, collectible: 'жетона', target: 'маяка', outcome: 'visible-change', forbiddenBefore: false,
  })
  assert.match(aiWorldOrderedTouchHint(idea), /to:\{name,emoji,body\}/u)
  for (const text of [
    'Я пингвин. Сначала собери две ракушки, затем нажми на звонок, чтобы звонок зазвенел.',
    'Я барсук. Сначала собери две пуговицы, потом коснись колокола, чтобы он зазвенел.',
    'Сначала собери три камешка, потом нажми на кнопку, чтобы она щёлкнула.',
    'Сначала собери три камешка, потом нажми на колесо, чтобы оно заработало.',
  ]) assert.equal(locateAiWorldOrderedTouch(text)?.outcome, 'visible-change', text)
  for (const end of ['она загорелась', 'фонарь загорелся', 'он сам загорелся', 'он загорелся и дверь открылась', 'он загорелся, когда темно', 'он не загорелся'])
    assert.equal(locateAiWorldOrderedTouch(idea.replace('он загорелся', end)), undefined, end)
  const p = plan(); p.hero = { name: 'сова', emoji: '🦉' }
  assert.equal(verifyExplicitOrderedTouch(idea, world(p)), undefined)
  p.rules.splice(1,1,r('', [a('turn_all','tower','lit')], [c('none_left','coin')]), r('lit',[a('win')]))
  assert.ok(['trigger','number'].includes(verifyExplicitOrderedTouch(idea, world(p)) ?? 'ok'))
})
