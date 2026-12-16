import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advance, compile, play, prove, search, solve, step } from '../src/shared/ai-world/engine.ts'
import type { AiWorld } from '../src/shared/ai-world/engine.ts'

function snowWorld(): AiWorld {
  return {
    title: 'Пингвин и снеговик',
    goal: 'Принеси снежок и обними снеговика',
    hero: { name: 'пингвин', emoji: '🐧' },
    kinds: {
      snow: { char: 's', name: 'снежок', emoji: '⚪' },
      pile: { char: 'p', name: 'сугроб', emoji: '🗻', solid: true },
      man: { name: 'снеговик', emoji: '⛄' },
    },
    ground: ['.....'],
    things: ['@s..p'],
    rules: [
      { when: 'touch snow', if: [], do: ['balls+1', 'remove it'], say: 'Снежок есть!' },
      { when: 'auto', if: ['balls >= 1', 'no snow'], do: ['turn all pile man'], say: 'Сугроб стал снеговиком!' },
      { when: 'touch man', if: [], do: ['win'], say: 'Победа!' },
    ],
    main: 1,
  }
}
function compileOkay(input: AiWorld) {
  const g = compile(input)
  if ('err' in g) assert.fail(JSON.stringify(g.err))
  return g
}
function rejected(input: unknown, match: RegExp) {
  const r = compile(input)
  assert.ok('err' in r)
  assert.match(r.err.join(' '), match)
}

test('world uses the prototype map/UDLR protocol and non-mutating ordered transitions', () => {
  const input = snowWorld()
  const g = compileOkay(input)
  input.things[0] = '.....'
  input.rules[0].do[0] = 'lose'
  assert.deepEqual(g.world.things, ['@s..p'])
  assert.deepEqual(g.start, { hero: 0, obj: [['snow', 1], ['pile', 4]], vars: { step: 0 }, end: '' })
  const noop = advance(g, g.start, 'U')
  assert.equal(noop.outcome, 'noop')
  assert.equal(noop.state.vars.step, 1)
  assert.equal(g.key(noop.state), g.key(g.start))
  const take = advance(g, g.start, 'R')
  assert.deepEqual(take, {
    state: { hero: 1, obj: [['man', 4]], vars: { step: 1, balls: 1 }, end: '' },
    outcome: 'progress',
    say: ['Снежок есть!', 'Сугроб стал снеговиком!'],
  })
  assert.equal(g.start.obj.length, 2)
  assert.equal(g.start.vars.step, 0)
  assert.equal(play(g, 'RRR').end, '')
  const won = advance(g, play(g, 'RRR'), 'R')
  assert.equal(won.outcome, 'win')
  assert.deepEqual(won.say, ['Победа!'])
  assert.equal(step(g, won.state, 'L'), won.state)
  assert.deepEqual(play(g, 'RRRR'), won.state)
  assert.equal(play(g, 'RRRR\n'), g.start)
  assert.equal(play(g, 'R'.repeat(71)), g.start)
  assert.equal(step(g, g.start, 'Q' as never), g.start)
  assert.equal(solve(g), 'RRRR')
})

test('proof requires victory AND no victory in the same complete graph with main disabled', () => {
  const g = compileOkay(snowWorld())
  assert.deepEqual(search(g, { disabledRule: 1 }), { status: 'unreachable' })
  assert.deepEqual(prove(g), { ok: true, path: 'RRRR' })

  const alternate = snowWorld()
  alternate.kinds.coin = { char: 'c', name: 'монета', emoji: '🪙' }
  alternate.ground.push('.....')
  alternate.things.push('....c')
  alternate.rules.push({ when: 'touch coin', if: [], do: ['win'] })
  const go = compileOkay(alternate)
  assert.equal(solve(go), 'RRRR')
  const cut = search(go, { disabledRule: go.world.main })
  assert.equal(cut.status, 'won')
  if (cut.status === 'won') assert.notEqual(cut.path, 'RRRR')
  // Replaying the original trace without main is insufficient evidence.
  const broken = compileOkay({ ...alternate, rules: alternate.rules.filter((_r, i) => i !== alternate.main), main: 1 })
  assert.notEqual(play(broken, 'RRRR').end, 'win')
  assert.deepEqual(prove(go), { ok: false, reason: 'main-not-needed' })
})

test('the only win can be main; disabling it does not rewrite, repair, or recompile the map', () => {
  const world = snowWorld()
  world.rules = [{ when: 'touch snow', if: [], do: ['win'] }]
  world.main = 0
  const g = compileOkay(world)
  assert.deepEqual(prove(g), { ok: true, path: 'R' })
  assert.deepEqual(search(g, { disabledRule: 0 }), { status: 'unreachable' })
  assert.deepEqual(g.world.ground, ['.....'])
  assert.deepEqual(g.world.things, ['@s..p'])
})

test('search and proof fail closed on clipped frontiers, exhausted states, and expired deadlines', () => {
  const g = compileOkay(snowWorld())
  assert.equal(search(g, { maxMoves: 3 }).status, 'exhausted')
  assert.equal(search(g, { maxStates: 1 }).status, 'exhausted')
  assert.equal(search(g, { deadline: Date.now() - 10 }).status, 'exhausted')
  assert.equal(search(g, { disabledRule: 999 }).status, 'exhausted')
  assert.deepEqual(prove(g, { maxMoves: 3 }), { ok: false, reason: 'exhausted' })

  // Main wins in one move; disabled graph still contains an unseen state at depth 2.
  const w = snowWorld()
  w.rules = [{ when: 'touch snow', if: [], do: ['win'] }]
  w.main = 0
  const short = compileOkay(w)
  assert.deepEqual(search(short, { maxMoves: 1 }), { status: 'won', path: 'R' })
  assert.equal(search(short, { maxMoves: 1, disabledRule: 0 }).status,'exhausted')
  assert.deepEqual(prove(short, { maxMoves: 1 }), { ok: true, path: 'R' }) // Independent static certificate.
  w.rules.push({ when: 'auto', if: ['step>=8'], do: ['win'] })
  assert.deepEqual(prove(compileOkay(w), { maxMoves: 1 }), { ok: false, reason: 'exhausted' })

  w.rules = [{ when: 'touch man', if: [], do: ['win'] }]
  assert.deepEqual(prove(compileOkay(w)), { ok: false, reason: 'unsolvable' })
})

test('touch on a blocker, push on a zone and hero entering a zone are distinct', () => {
  const g = compileOkay({
    title: 'Сад', goal: 'Толкни ящик, потом войди в сад', hero: { name: 'кот', emoji: '🐈' },
    kinds: {
      box: { name: 'ящик', emoji: '📦', char: 'b', push: true },
      flower: { name: 'цветок', emoji: '🌼' },
      garden: { name: 'сад', emoji: '🪴', char: 'g' },
      wall: { name: 'стена', emoji: '🌳', char: '#', solid: true },
    },
    ground: ['..g.', '....'], things: ['@b..', '#...'],
    rules: [
      { when: 'touch wall', if: [], do: ['walls+1'], say: 'Тупик' },
      { when: 'touch box', if: [], do: ['pushes+1'] },
      { when: 'box on garden', if: ['pushes==1'], do: ['turn it flower'], say: 'Расцвёл!' },
      { when: 'enter garden', if: ['any flower', 'hero on garden'], do: ['win'] },
    ], main: 2,
  })
  const blocked = advance(g, g.start, 'D')
  assert.equal(blocked.state.hero, 0)
  assert.equal(blocked.state.vars.walls, 1)
  assert.equal(blocked.state.end, '')
  assert.deepEqual(blocked.say, ['Тупик'])
  const push = advance(g, g.start, 'R')
  assert.equal(push.state.hero, 1)
  assert.equal(push.state.end, '')
  assert.deepEqual(push.state.obj, [['flower', 2], ['wall', 4]])
  assert.deepEqual(push.say, ['Расцвёл!'])
  assert.equal(step(g, push.state, 'R').end, 'win')
  assert.deepEqual(prove(g), { ok: true, path: 'RR' })
})

test('first eligible touch wins priority and terminal rules stop subsequent phases', () => {
  const w = snowWorld()
  w.rules = [
    { when: 'touch snow', if: ['step==2'], do: ['win'], say: 'Готово!' },
    { when: 'touch snow', if: [], do: ['lose'], say: 'Рано.' },
    { when: 'auto', if: [], do: ['noise+1'], say: 'Тик' },
  ]
  w.main = 0
  const g = compileOkay(w)
  assert.equal(play(g, 'R').end, 'lose')
  const result = advance(g, step(g, g.start, 'U'), 'R')
  assert.equal(result.outcome, 'win')
  assert.deepEqual(result.say, ['Готово!'])
  assert.equal(result.state.vars.noise, 1)
  assert.notEqual(g.key(g.start), g.key(step(g, g.start, 'U')))
})

test('a blocked input may advance observable step and only reports win after rules run', () => {
  const w = snowWorld()
  w.rules = [{ when: 'auto', if: ['step==2'], do: ['win'], say: 'Теперь!' }]
  w.main = 0
  const g = compileOkay(w)
  assert.equal(g.start.end, '')
  const next = advance(g, g.start, 'U')
  assert.equal(next.state.hero, 0)
  assert.equal(next.outcome, 'progress')
  const last = advance(g, next.state, 'L')
  assert.equal(last.state.hero, 0)
  assert.equal(last.outcome, 'win')
  assert.deepEqual(last.say, ['Теперь!'])
})

test('compiler rejects malformed, ambiguous or non-DSL data instead of executing it', () => {
  rejected(null, /объект мира/)
  rejected({ ...snowWorld(), script: 'globalThis.sentinel=1' }, /объект мира/)
  rejected({ ...snowWorld(), ground: '..' }, /Карта/)
  rejected({ ...snowWorld(), things: ['@@..p'] }, /ровно один/)
  rejected({ ...snowWorld(), ground: ['p....'] }, /проходимой/)
  rejected({ ...snowWorld(), things: ['@z..p'] }, /неизвестный вид/)
  rejected({ ...snowWorld(), main: 0.5 }, /main/)
  rejected({ ...snowWorld(), main: 3 }, /main/)
  rejected({ ...snowWorld(), rules: new Array(25).fill(null) }, /main/)
  rejected({ ...snowWorld(), rules: new Array(3) }, /main/)
  rejected({ ...snowWorld(), hero: { name: 'Кот', emoji: ['🐈'] } }, /hero/)
  rejected({ ...snowWorld(), kinds: { ...snowWorld().kinds, bad: { name: 'Тень', emoji: '🌳', char: 's' } } }, /Символ/)
  rejected({ ...snowWorld(), kinds: { ...snowWorld().kinds, constructor: { name: 'Тень', emoji: '🌳', char: 'o' } } }, /вид в kinds/)
  rejected({ ...snowWorld(), kinds: { ...snowWorld().kinds, 'a\n': { name: 'Тень', emoji: '🌳', char: 'o' } } }, /вид в kinds/)
  const get = snowWorld()
  Object.defineProperty(get, 'title', { enumerable: true, get: () => { throw new Error('must not run') } })
  rejected(get, /объект мира/)
  const malformed = (when: string, conditions: unknown[], dos: unknown[], match: RegExp) => {
    const w = snowWorld()
    rejected({ ...w, rules: [{ when, if: conditions, do: dos }, ...w.rules] }, match)
  }
  malformed('touch missing', [], ['win'], /неизвестный вид/)
  malformed('auto', ['any missing'], ['win'], /неизвестный вид/)
  malformed('auto', [], ['turn all pile missing'], /неизвестный вид/)
  malformed('auto', [], ['step=2', 'win'], /step только/)
  malformed('auto', ['constructor==0'], ['win'], /имя счётчика/)
  malformed('enter snow', [], ['remove it', 'win'], /it без предмета/)
  malformed('auto', [], ['turn it man', 'win'], /it без предмета/)
  malformed('auto', [], ['win', 'lose'], /не в конце/)
  malformed('auto', [], ['globalThis.sentinel=1'], /do/)
  malformed('auto', ['balls==100'], ['win'], /if/)
  malformed('touch snow', [], [], /описание/)
  malformed('touch snow', [3], ['win'], /if/)
  malformed('touch snow', [], [null], /do/)
})

test('emoji checks allow compound glyphs without loosening engine prose', () => {
  const valid = snowWorld()
  valid.hero.emoji = '\u{1F9D1}\u200D\u{1F680}'
  valid.kinds.snow.emoji = '\u{1F44D}\u{1F3FD}'
  assert.equal(compileOkay(valid).world.hero.emoji, valid.hero.emoji)
  assert.equal(compileOkay(valid).world.kinds.snow.emoji, valid.kinds.snow.emoji)
  rejected({ ...valid, hero: { ...valid.hero, emoji: 'text' } }, /hero/)
  rejected({ ...valid, goal: 'no\u0000control' }, /goal/)
})
