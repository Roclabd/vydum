import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aiWorldOrderedTouchHint, locateAiWorldOrderedTouch } from '../src/server/ai-world/ordered-touch-hint.ts'
import { aiWorldZoneHint } from '../src/server/ai-world/zone-hint.ts'
import { locateCollectMacro } from '../src/server/ai-world/collect-macro.ts'
import { buildAiWorld } from '../src/server/ai-world/plan.ts'
import { validateAiWorldIntent } from '../src/server/ai-world/semantics.ts'
import { advance, compile, play, prove } from '../src/shared/ai-world/engine.ts'

const beacon = 'Я — робот. Сначала собери два жетона, потом коснись маяка, чтобы зажечь его.'
const positive = [
  beacon,
  'Сперва подбери 3 камня, и затем нажми на кнопку.',
  'Собери две шишки; только после этого можно будет нажать на кнопку.',
  'Собери четыре шишки; только после этого дотронься до рычага.',
  'Собери один медный значок. После этого потрогай дверь!',
  'Сперва надо собрать пять ракушек, потом нужно коснуться красной кнопки.',
  'Герой: рыжий кот. Сначала подними две звезды, а потом нажми на рычаг.',
  'Герой — лиса! Сначала собери три яблока, затем тапни по синей кнопке.',
  'Для начала забери две монеты, дальше дотронься до шкатулки.',
  'Сперва собери ровно две жёлтые монеты и потом нажми на красную кнопку.',
  'Сперва собери два листка и потом коснись капкана, чтобы открыть его.',
  'Только когда я соберу две монеты, нажму на дверь.',
  'Только когда соберёшь четыре жёлудя, прикоснись к сундуку.',
  'Лишь после того, как я соберу три семечка, можно будет потрогать вазу.',
  'Только после того как соберу 13 звёздочек, дотронусь до шара.',
  'Когда соберу три гайки, только тогда нажму на рычаг, чтобы открыть его.',
  'Не касайся двери, пока не подберёшь четыре ключа.',
  'Нельзя нажимать на рычаг, пока ты не соберёшь два жетона.',
  'Не дотрагивайся до рычага, пока не возьмёшь два значка.',
  'Сначала собери три камушка, потом дотронься до фонаря, чтоб зажечь фонарь.',
  'Сначала собери шесть кристаллов, потом коснись маяка чтобы зажечь его.',
  'Собери два листа. Только после этого лампа загорается лишь при касании лампы.',
  'Сперва собери три жёлтых ключа, потом коснись медного замка, чтобы открыть медный замок.',
]

const negative = [
  // No exact named quantity, uncertain order, or no named target contact.
  'Собери ключи, только потом нажми на кнопку.',
  'Собери все ключи, затем нажми на кнопку.',
  'Сначала собери не меньше трёх ключей, потом коснись замка.',
  'Сначала собери до трёх ключей, потом коснись замка.',
  'Сначала собери примерно три ключа, потом коснись замка.',
  'Сначала собери пару ключей, потом коснись замка.',
  'Сначала собери 0 ключей, потом коснись замка.',
  'Сначала собери 14 ключей, потом коснись замка.',
  'Сначала собери 2,5 ключа, потом коснись замка.',
  'Сначала собери 2-3 ключа, потом коснись замка.',
  'Собери 3 ключа и коснись замка.',
  'Коснись замка, потом собери три ключа.',
  'Собери два яблока, потом коснись фонаря.',
  'Когда соберёшь две монеты, коснись двери.',
  'Собери три ракушки. Только после этого дверь сама откроется.',
  'Собери три ракушки. Только после этого срабатывает лампа.',
  'Сначала собери три ключа, затем открой сундук.',
  'Сначала собери три ключа, затем найди сундук.',
  'Сначала собери три ключа, затем пройди к сундуку.',
  'Сначала собери три ключа, затем толкни дверь.',
  'Сначала собери три ключа, затем нажми на него.',
  // Other actor, target, contact modes, or a third action.
  'Сначала собери три гайки, потом коснись гайки.',
  'Сначала собери три синих ключа, потом коснись красного ключа.',
  'Я — робот. Сначала собери три ключа, затем коснись робота.',
  'Я — робот или кошка. Сначала собери три ключа, затем коснись двери.',
  'Я — робот. Я — кот. Сначала собери три ключа, затем коснись двери.',
  'Лиса и кот. Сначала собери три ключа, затем коснись двери.',
  'Сначала собери три ключа на площадке, затем коснись двери.',
  'Сначала собери три ключа и монету, затем коснись двери.',
  'Сначала собери три ключа, затем коснись двери и рычага.',
  'Сначала собери три ключа, затем коснись двери или рычага.',
  'Сначала собери три ключа, затем дважды коснись двери.',
  'Сначала собери три ключа, затем коснись второй двери.',
  'Сначала собери три ключа, затем коснись левой двери.',
  'Сначала собери три ключа, затем коснись 2 дверей.',
  'Сначала собери три ключа, затем коснись двери только на солнце.',
  'Сначала собери три ключа, затем коснись двери не рукой.',
  'Сначала собери три ключа, затем коснись двери, чтобы на площадке открыть дверь.',
  'Сначала собери три ключа, затем коснись двери, чтобы открыть сундук.',
  'Сначала собери три ключа, затем коснись двери, чтобы потушить их.',
  'Сначала собери три ключа, затем коснись двери, чтобы она сама открылась.',
  'Сначала собери три ключа, затем коснись двери, и потом зажги маяк.',
  'Собери два листа. Только после этого лампа загорается лишь по касанию кнопки.',
  'Собери два листа. Только после этого лампа загорается автоматически по касанию лампы.',
  'Подбери три гайки. Через время. Только после этого коснись двери.',
  // Negation and supported positive-until phrasing must not get conflated.
  'Сначала не собирай три ключа, затем коснись двери.',
  'Сначала собери три ключа, затем не касайся двери.',
  'Сначала собери три ключа, потом можно коснуться двери.',
  'Сначала собери три ключа, но нажимать на рычаг не надо.',
  'Нельзя нажимать на рычаг, пока сбоку три жетона.',
  'Нельзя не нажимать на рычаг, пока не соберёшь два жетона.',
  'Не трогай дверь, пока не соберёшь два ключа, а потом пробеги по полю.',
  'Только когда лиса соберёт три ключа, робот нажмёт на дверь.',
  'Только когда ты соберу три ключа, нажму на дверь.',
  // Full string, safety and boundary checks.
  beacon + ' Позвони мне.',
  beacon + ' 8 900 123 45 67',
  beacon.replace('маяка', 'ма\u200Bяка'),
  beacon.replace('маяка', 'маяkа'),
  beacon.replace('маяка', 'маяка?'),
  beacon + '\n',
  ' '.repeat(280) + beacon,
  'Можно сначала собери два жетона, а потом коснись маяка?',
]

test('whole-phrase class handles ordered, conditional and until wording with one real touch', () => {
  const hint = aiWorldOrderedTouchHint(beacon)
  assert.ok(hint)
  assert.deepEqual(locateAiWorldOrderedTouch(beacon), {
    hero: 'робот', count: 2, collectible: 'жетона', target: 'маяка', outcome: 'visible-change', forbiddenBefore: false,
  })
  assert.ok(Object.isFrozen(locateAiWorldOrderedTouch(beacon)))
  assert.deepEqual(locateAiWorldOrderedTouch(positive[1]), {
    hero: '', count: 3, collectible: 'камня', target: 'кнопку', outcome: 'touch', forbiddenBefore: false,
  })
  for (const phrase of positive) {
    const guidance = aiWorldOrderedTouchHint(phrase)
    assert.ok(guidance.includes('none_left'), phrase)
    const result = locateAiWorldOrderedTouch(phrase)
    assert.ok(result)
    assert.equal(guidance.includes('turn_it'), result.outcome === 'visible-change', phrase)
    assert.equal(guidance.includes('явный запрет'), result.forbiddenBefore, phrase)
    assert.equal(aiWorldZoneHint(phrase), '', phrase)
    assert.equal(locateCollectMacro(phrase), undefined, phrase)
  }
  for (const n of [1, 2, 4, 6, 9, 12]) for (const [resource, target] of [
    ['фишки', 'квадрата'], ['зёрна', 'циферблата'], ['перья', 'решётки'],
    ['булавки', 'ширмы'], ['наклейки', 'колокола'], ['пёстрые ленточки', 'столбика'],
  ]) {
    const phrase = 'Сперва подбери ' + n + ' ' + resource + '; потом коснись ' + target + '.'
    const result = locateAiWorldOrderedTouch(phrase)
    assert.ok(result && result.count === n, phrase)
    assert.ok(aiWorldOrderedTouchHint(phrase).includes('none_left'))
  }
})

test('abstains from wrong actor, aliases, optional/other mechanics, ambiguous sequences and unsafe text', () => {
  for (const phrase of [...negative, undefined, null, 2, ['дверь']]) {
    assert.equal(aiWorldOrderedTouchHint(phrase), '', String(phrase))
    assert.equal(locateAiWorldOrderedTouch(phrase), undefined, String(phrase))
  }
})

test('hint is fixed untrusted-text-free instructions for DSL, never a shortcut or an injected name', () => {
  const hint = aiWorldOrderedTouchHint(beacon)
  for (const instruction of ['count:N', 'remove_it', 'event:"touch"', 'none_left', 'op:"=="', 'n:0',
    'counter >= N', 'turn_it', 'win', 'main'])
    assert.ok(hint.includes(instruction), instruction)
  assert.doesNotMatch(hint, /робот|жетон|маяк|зажечь/u)
  const auto = 'Собери три ракушки, только после этого дверь откроется.'
  assert.ok(locateCollectMacro(auto))
  assert.equal(aiWorldOrderedTouchHint(auto), '')
})

test('hint recipe is a valid order-dependent world and does not permit early or automatic changes', () => {
  const plan = {
    title: 'Маяк', goal: 'Собери два жетона и зажги маяк.', hero: { name: 'робот', emoji: '🤖' },
    things: [{ id: 'coin', name: 'жетон', emoji: '🪙', count: 2, body: 'item' },
      { id: 'beacon', name: 'маяк', emoji: '🗼', count: 1, body: 'solid' }],
    zones: [], forms: [{ id: 'lit', name: 'Зажжённый маяк', emoji: '💡', body: 'item' }],
    rules: [
      { event: 'touch', thing: 'coin', zone: '', if: [], then: [{ act: 'remove_it', name: '', to: '', n: 0 }], say: '' },
      { event: 'touch', thing: 'beacon', zone: '', if: [{ check: 'none_left', name: 'coin', op: '==', n: 0 }],
        then: [{ act: 'turn_it', name: '', to: 'lit', n: 0 }, { act: 'win', name: '', to: '', n: 0 }], say: '' },
    ], main: 1,
  }
  const built = buildAiWorld(plan)
  assert.ok(built.ok, JSON.stringify(built))
  assert.deepEqual(validateAiWorldIntent(beacon, plan, built), { ok: true, checked: 3, unresolved: 0 })
  const { kinds } = built.world
  const g = compile({ ...built.world, ground: ['....','....'],
    things: ['@' + kinds.beacon.char + '..', '.' + kinds.coin.char + kinds.coin.char + '.'] })
  assert.ok(!('err' in g))
  assert.ok(prove(g).ok)
  assert.equal(advance(g,g.start,'R').outcome,'noop')
  const s = play(g,'DRR')
  assert.equal(s.end,'')
  assert.equal(s.obj.filter(([id]) => id === 'coin').length,0)
  assert.ok(s.obj.some(([id]) => id === 'beacon'))
  const end = play(g,'DRRUL')
  assert.deepEqual(end.obj,[['lit',1]])
  assert.equal(end.end,'win')

  const unguarded = { ...plan, rules: [plan.rules[0], { ...plan.rules[1], if: [] }] }
  assert.ok(buildAiWorld(unguarded).ok)
  assert.deepEqual(validateAiWorldIntent(beacon, unguarded), { ok: false, checked: 2, unresolved: 0, reason: 'order' })
  const auto = { ...plan, rules: [plan.rules[0], { ...plan.rules[1], event: 'after_move', thing: '',
    then: [{ act: 'turn_all', name: 'beacon', to: 'lit', n: 0 }, plan.rules[1].then[1]] }] }
  assert.ok(buildAiWorld(auto).ok)
  assert.deepEqual(validateAiWorldIntent(beacon, auto), { ok: false, checked: 2, unresolved: 0, reason: 'order' })
})
