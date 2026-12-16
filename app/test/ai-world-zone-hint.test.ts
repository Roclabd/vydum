import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aiWorldZoneHint, locateAiWorldZoneMove } from '../src/server/ai-world/zone-hint.ts'
import { buildAiWorld } from '../src/server/ai-world/plan.ts'
import { validateAiWorldIntent } from '../src/server/ai-world/semantics.ts'
import { advance, compile, play, prove } from '../src/shared/ai-world/engine.ts'

const lamp = 'Я — лиса. Лампа загорается только на жёлтой площадке. Толкай туда лампу.'
const positive = [
  lamp,
  'Лампа загорится только на жёлтой площадке; толкни лампу туда.',
  'Лампа лишь на жёлтой площадке загорится. Толкай туда лампу!',
  'Только на жёлтой площадке лампа загорится! Передвинь лампу туда.',
  'Лишь на жёлтой площадке лампа сама загорается. Перемести лампу туда.',
  'Герой: робот. Лампа загорится сама только на жёлтой площадке, сдвинь туда лампу.',
  'Лампа загорится только на жёлтой площадке. Нужно толкнуть лампу на жёлтую площадку.',
  'Толкни лампу на жёлтую площадку; лампа загорится только на жёлтой площадке.',
  'Подтолкни на жёлтую площадку лампу. Лампа только на жёлтой площадке загорится.',
  'Ледышка растает только на платформе. Затолкни туда ледышку.',
  'Куб тает только на красном коврике. Затолкай куб на красный коврик.',
  'Мой герой — рыжая лиса. Фонарь загорается только в синей зоне. Толкай фонарь в синюю зону.',
  'Игрок: сова. Свеча гаснет только в комнате. Перемещай свечу в комнату.',
  'Персонаж: ёж. Свеча погаснет только в комнате. Двигай свечу туда.',
  'Только в синей комнате снежок растает. Толкни снежок в синюю комнату.',
  'Надо передвинуть куб на синее поле. Куб замёрзнет только на синем поле.',
  'Окно откроется лишь во дворе. Толкни окно во двор.',
  'Кокос замерзает только в клетке. Нужно переместить кокос туда.',
  'Серая роза расцветёт только на белой плитке. Перемести серую розу на белую плитку.',
  'Синяя шкатулка открывается только на красном квадрате. Толкай синюю шкатулку туда.',
  'Лёд растает только в зелёном секторе. Сдвинь лёд в зелёный сектор.',
  'Только на алой площадке маленькая медная лампа загорится. Толкай маленькую медную лампу туда.',
  'Фонарь загорится только в янтарном секторе. Толкай фонарь в янтарный сектор.',
  'Свёкла прорастёт лишь в белом круге. Нужно толкать свёклу в белый круг.',
  'Семечко прорастает только на поляне. Толкай туда семечко.',
]

const negative = [
  // The hero or a second object, not the moved thing, owns the state.
  'Лиса загорается только на жёлтой площадке. Толкай туда лису.',
  'Я — камень. Камень растает только на площадке. Толкай туда камень.',
  'Лампа загорается только на жёлтой площадке. Толкай туда кнопку.',
  'Лампа загорается только на жёлтой площадке. Толкай туда другую лампу.',
  'Я — кот. Лампа загорается, только когда кот на жёлтой площадке. Толкай туда лампу.',
  'Лампа загорается только на жёлтой площадке. Войди туда.',
  'Лампа загорается только на жёлтой площадке. Толкай туда её.',
  'Она загорается только на площадке. Толкни туда лампу.',
  'Синяя лампа загорается только на жёлтой площадке. Толкай туда красную лампу.',
  'Синяя лампа загорается только на жёлтой площадке. Толкай туда лампу.',
  'Лампа загорается только на жёлтой площадке. Толкай туда лампочку.',
  'Камень растает только на камне. Толкай туда камень.',
  'Платформа загорается только на платформе. Толкай туда платформу.',
  'Робот замерзает только в синей зоне. Толкни робота туда.',
  // Zone identity, location vs destination, and conservative abstention.
  'Лампа загорается только на жёлтой площадке. Толкай лампу на синюю площадку.',
  'Лампа загорается только на жёлтой площадке. Толкай лампу на жёлтый квадрат.',
  'Лампа загорается только на жёлтой площадке. Толкай лампу к жёлтой площадке.',
  'Лампа загорается только в синей комнате. Толкай лампу в синей комнате.',
  'Лампа загорается только на синем поле. Толкай лампу на синем поле.',
  'Лампа загорается только под жёлтой площадкой. Толкай туда лампу.',
  'Лампа загорается на жёлтой площадке. Толкай туда лампу.',
  'Толкай туда лампу. Лампа загорается только на жёлтой площадке.',
  'Лампа загорается только на жёлтой площадке.',
  'Лампа загорается только на площадке. Толкай лампу.',
  'Толкни лампу на жёлтую площадку. Лампа загорится на жёлтой площадке только.',
  // Contradictions, counts, extra clauses, extras and unsupported transitions.
  'Лампа не загорается только на жёлтой площадке. Толкай туда лампу.',
  'Лампа загорается не только на жёлтой площадке. Толкай туда лампу.',
  'Лампа загорается только на жёлтой площадке. Не толкай туда лампу.',
  'Лампа загорается только на жёлтой площадке. Толкай туда три лампы.',
  'Лампа загорается только на первой площадке. Толкай туда лампу.',
  'Лампа загорается только на правой площадке. Толкай туда лампу.',
  'Лампа загорается только на нижней площадке. Толкай туда лампу.',
  'Двери открывается только на площадке. Толкай туда двери.',
  'Слева загорается только на площадке. Толкай туда слеву.',
  'Лампа загорается только на жёлтой площадке. Сначала собери три ключа. Толкай туда лампу.',
  'Лампа загорается только на жёлтой площадке, если у тебя ключ. Толкай туда лампу.',
  'Лампа загорится только на жёлтой площадке и через два хода. Толкай туда лампу.',
  'Лампа загорается только на жёлтой площадке. Толкай её и кнопку туда.',
  'Лампа загорается только на жёлтой площадке. Толкай туда лампу, а потом коснись двери.',
  'Лампа загорается только на жёлтой площадке по касанию. Толкай туда лампу.',
  'Лампа загорается только по касанию на площадке. Толкай туда лампу.',
  'Лампа загорается только на жёлтой площадке или на синей. Толкай туда лампу.',
  'Лампа загорается только на жёлтой площадке. Перетащи лампу на жёлтую площадку.',
  'Лампа загорается только на жёлтой площадке. Неси лампу на жёлтую площадку.',
  'Лампа загорается только на жёлтой площадке. Толкай туда лампу? ',
  'Я — кот или лиса. Лампа загорается только на площадке. Толкай туда лампу.',
  'Герой: Медная лампа. Лампа загорается только на площадке. Толкай туда лампу.',
  lamp + ' Позвони мне.',
  lamp.replace('Лампа','Ла\u200Bмпа'),
  lamp.replace('Лампа','Лaмпа'),
  lamp + '\n',
  ' '.repeat(280) + lamp,
]

test('whole-phrase zone class generalizes across positions, actors, inflection and unfamiliar things', () => {
  const hint = aiWorldZoneHint(lamp)
  assert.ok(hint.includes('thing_on_zone') && hint.includes('body:"push"'))
  assert.ok(!hint.includes('лиса') && !hint.includes('лампа') && !hint.includes('жёлтой'))
  assert.deepEqual(locateAiWorldZoneMove(lamp), { thing: 'лампа', zone: 'желтой площадке' })
  for (const phrase of positive) assert.equal(aiWorldZoneHint(phrase), hint, phrase)
  const matrix = [
    ['машинка','машинку'], ['гиря','гирю'], ['ящик','ящик'], ['сукно','сукно'], ['деревце','деревце'],
    ['бумага','бумагу'], ['шляпа','шляпу'],
  ]
  for (const [item, object] of matrix) for (const where of ['в малиновой комнате','на чёрной клетке','в тёмном коридоре','на поляне']) {
    const phrase = 'Только ' + where + ' ' + item + ' загорится. Толкай туда ' + object + '.'
    assert.equal(aiWorldZoneHint(phrase), hint, phrase)
    for (const [otherNoun, otherObject] of matrix) if (otherNoun !== item) {
      const wrong = phrase.replace('туда ' + object, 'туда ' + otherObject)
      assert.equal(aiWorldZoneHint(wrong), '', wrong)
    }
  }
})

test('no hint when the full request does not unambiguously move the same object onto the same zone', () => {
  for (const phrase of [...negative, undefined, null, 3, ['лампа']]) {
    assert.equal(aiWorldZoneHint(phrase), '', JSON.stringify(phrase))
    assert.equal(locateAiWorldZoneMove(phrase), undefined, JSON.stringify(phrase))
  }
})

test('a hint recommends the real engine event, not changing hero-entry or touch into acceptance', () => {
  const plan = {
    title: 'Лиса и лампа', goal: 'Толкни лампу на жёлтую площадку.', hero: { name: 'лиса', emoji: '🦊' },
    things: [{ id: 'lamp', name: 'лампа', emoji: '🪔', count: 1, body: 'push' }],
    zones: [{ id: 'pad', name: 'жёлтая площадка', emoji: '🟨', size: 1 }],
    forms: [{ id: 'lit', name: 'зажжённая лампа', emoji: '💡', body: 'item' }],
    rules: [{
      event: 'thing_on_zone', thing: 'lamp', zone: 'pad', if: [],
      then: [{ act: 'turn_it', name: '', to: 'lit', n: 0 }, { act: 'win', name: '', to: '', n: 0 }], say: '',
    }], main: 0,
  }
  const intent = validateAiWorldIntent(lamp, plan)
  assert.ok(intent.ok && intent.checked >= 2)
  const built = buildAiWorld(plan)
  assert.ok(built.ok)
  const { kinds } = built.world
  const g = compile({ ...built.world,
    ground: ['...' + kinds.pad.char + '.', '.....'],
    things: ['@' + kinds.lamp.char + '...', '.....'],
  })
  assert.ok(!('err' in g))
  assert.deepEqual(prove(g), { ok: true, path: 'RR' })
  const touch = advance(g, g.start, 'R')
  assert.equal(touch.state.end, '')
  assert.deepEqual(touch.state.obj, [['lamp',2]])
  const enterAlone = play(g, 'DRRRU')
  assert.equal(g.ground[enterAlone.hero], 'pad')
  assert.equal(enterAlone.end, '')
  assert.deepEqual(enterAlone.obj, [['lamp',1]])
  const moved = advance(g, touch.state, 'R')
  assert.notEqual(g.ground[moved.state.hero], 'pad')
  assert.equal(moved.outcome, 'win')
  assert.deepEqual(moved.state.obj, [['lit',3]])

  for (const wrong of [
    { ...plan.rules[0], event: 'touch', zone: '' },
    { ...plan.rules[0], event: 'enter', thing: '',
      then: [{ act: 'turn_all', name: 'lamp', to: 'lit', n: 0 }, { act: 'win', name: '', to: '', n: 0 }] },
  ]) assert.equal(validateAiWorldIntent(lamp, { ...plan, rules: [wrong] }).ok, false)
  const wrongZone = { ...plan,
    zones: [...plan.zones, { id: 'red', name: 'красная площадка', emoji: '🟥', size: 1 }],
    rules: [{ ...plan.rules[0], zone: 'red' }],
  }
  assert.equal(validateAiWorldIntent(lamp, wrongZone).ok, false)
})
