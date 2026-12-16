import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeDuplicateAiWorldThings } from '../src/server/ai-world/duplicate-things.ts'
import { buildAiWorld, normalizeAiWorldProviderPlan } from '../src/server/ai-world/plan.ts'
import { validateAiWorldIntent } from '../src/server/ai-world/semantics.ts'
import { advance, compile, prove, type CompiledWorld, type Direction } from '../src/shared/ai-world/engine.ts'

const thing = (id: string, name: string, count = 1, body = 'item', emoji = '🍎') => ({ id, name, emoji, body, count })
const cond = (check: string, name: string, op = '==', n = 0) => ({ check, name, op, n })
const act = (act: string, name = '', to = '', n = 0) => ({ act, name, to, n })
const rule = (event: string, thing: string, effects: ReturnType<typeof act>[], guards: ReturnType<typeof cond>[] = [],
  say = '', zone = '') => ({ event, thing, zone, if: guards, then: effects, say })
const pickup = (id: string, counter = 'stock') => rule('touch', id, [act('add',counter,'',1),act('remove_it')], [], 'Подобрано')
const base = () => ({
  title: 'Пирог', goal: 'Собери яблоки и испеки пирог', hero: { name: 'Заяц', emoji: '🐇' },
  things: [thing('applea','яблоко'),thing('appleb','яблоко',2),thing('oven','печь',1,'solid','🧺')],
  zones: [] as { id: string; name: string; emoji: string; size: number }[],
  forms: [{ id: 'pie', name: 'пирог', body: 'item', emoji: '🥧' }],
  rules: [
    pickup('applea'), pickup('appleb'),
    rule('after_move','',[act('turn_all','oven','pie')],
      [cond('none_left','applea'),cond('counter','stock','>=',3),cond('none_left','appleb'),cond('some_left','oven')]),
    rule('touch','pie',[act('win')]),
  ], main: 2,
})
type Plan = ReturnType<typeof base>

function merge(raw: Plan | unknown) {
  const snapshot = structuredClone(raw)
  const out = normalizeDuplicateAiWorldThings(raw)
  assert.deepEqual(raw,snapshot,'input never changed')
  assert.equal(out.reason,undefined,JSON.stringify(out))
  assert.notEqual(out.raw,raw)
  assert.equal(normalizeDuplicateAiWorldThings(out.raw).raw,out.raw,'idempotent and fast for canonical plans')
  return out.raw as Plan
}
function reject(raw: Plan, path: string) {
  const snapshot = structuredClone(raw)
  const out = normalizeDuplicateAiWorldThings(raw)
  assert.deepEqual(out,{ raw, reason:'duplicate-thing-rules', path })
  assert.equal(out.raw,raw,'rejection never partially normalizes')
  assert.deepEqual(raw,snapshot)
  assert.match(path,/^\/(?:rules|things|main)(?:\/(?:\d+|thing|event|then|if|to|emoji|name|body))*$/u)
}
function build(plan: Plan) {
  const b = buildAiWorld(plan)
  assert.ok(b.ok,JSON.stringify(b))
  return b
}
function makeBoard(plan: Plan, canonical: boolean) {
  const b = build(plan), { kinds: k } = b.world
  const g = compile({ ...b.world, ground:['.....','.....'],
    things:['@'+k.applea.char+(canonical?k.applea.char:k.appleb.char)+(canonical?k.applea.char:k.appleb.char)+k.oven.char,'.....'] })
  assert.ok(!('err' in g))
  assert.ok(prove(g).ok)
  return g
}

test('count is summed once; full absence, other guards, captions, and main all survive', () => {
  const original = base(), exact = merge(original)
  assert.deepEqual(exact.things,[thing('applea','яблоко',3),original.things[2]])
  assert.deepEqual(exact.rules[0],original.rules[0])
  assert.deepEqual(exact.rules[1].if, [cond('none_left','applea'),cond('counter','stock','>=',3),cond('some_left','oven')])
  assert.deepEqual(exact.rules[2],original.rules[3])
  assert.equal(exact.main,1)
  assert.deepEqual(exact.hero,original.hero)
  assert.notEqual(exact.hero,original.hero)
  const intent = validateAiWorldIntent('Заяц собирает три яблока и печёт пирог',exact,build(exact))
  assert.ok(intent.ok && intent.checked >= 1)
})

test('old and normalized worlds are equivalent on every branch of the same small board', () => {
  const original = base(), exact = merge(original)
  const [before, after] = [makeBoard(original,false),makeBoard(exact,true)]
  const lift = (s: CompiledWorld['start']) => ({ ...s, obj: s.obj.map(([id,cell]) => [id==='appleb'?'applea':id,cell]) })
  const queue = [[before.start,after.start] as const], seen = new Set([before.key(before.start)])
  for (let i=0;i<queue.length;i++) {
    const [x,y] = queue[i]
    assert.deepEqual(lift(x),y)
    for (const d of ['U','D','L','R'] as const satisfies readonly Direction[]) {
      const a=advance(before,x,d), b=advance(after,y,d)
      assert.deepEqual({ ...a, state:lift(a.state) },b)
      const key=before.key(a.state)
      if(!seen.has(key)){seen.add(key);queue.push([a.state,b.state])}
    }
  }
  assert.ok(queue.length>25)
})

test('priorities are per trigger and all opaque counter names are preserved', () => {
  const p = base()
  p.rules[0] = pickup('applea','appleb') // the counter and removed kind intentionally have the same spelling
  p.rules[1] = pickup('appleb','appleb')
  const fallbackA = rule('touch','applea', [act('lose')], [cond('counter','step','>=',20)],'Поздно')
  const fallbackB = {...fallbackA,thing:'appleb'}
  p.rules.splice(0,0,fallbackB,fallbackA)
  p.rules[4].if[1].name='appleb'
  p.main=4
  const normalized=merge(p)
  assert.deepEqual(normalized.rules.slice(0,2),[fallbackA,p.rules[2]])
  assert.equal(normalized.rules[1].then[0].name,'appleb')
  assert.equal(normalized.rules[2].if[1].name,'appleb')
  assert.equal(normalized.main,2)
  assert.ok(build(normalized).ok)

  const wrong=structuredClone(p)
  ;[wrong.rules[0],wrong.rules[3]]=[wrong.rules[3],wrong.rules[0]]
  reject(wrong,'/rules/0')
})

test('unrelated terrain and form names are separate, and offsets and guard references stay exact', () => {
  const p=base()
  p.zones.push({id:'tile',name:'яблоко',emoji:'🟨',size:4})
  p.forms.push({id:'special',name:'яблоко',emoji:'🍏',body:'item'})
  p.rules[0].if=[cond('hero_on_zone','tile'),cond('counter','step','>=',1)]
  p.rules[1]={...p.rules[0],thing:'appleb',if:[...p.rules[0].if].reverse()}
  p.rules.push(rule('touch','oven',[act('turn_it','','special')]))
  const normalized=merge(p)
  assert.deepEqual(normalized.zones,p.zones)
  assert.deepEqual(normalized.forms,p.forms)
  assert.deepEqual(normalized.rules[0].if,p.rules[0].if)
  assert.equal(normalized.rules[3].then[0].to,'special')
})

test('bulk union requires every alias exactly once and no intervening action', () => {
  const p=base()
  p.things.push(thing('lever','рычаг',1,'item','🎚️'))
  const change=[...p.rules[2].then]
  p.rules=[
    rule('touch','lever',[act('remove_all','applea'),act('remove_all','appleb')]),
    rule('after_move','',change,[cond('none_left','applea'),cond('none_left','appleb')]),
    p.rules[3],
  ]
  p.main=0
  const full=merge(p)
  assert.deepEqual(full.rules[0].then,[act('remove_all','applea')])
  build(full)
  const partial=structuredClone(p); partial.rules[0].then.pop()
  reject(partial,'/rules/0/then/0')
  const mixed=structuredClone(p); mixed.rules[0].then.splice(1,0,act('set','stock','',1))
  reject(mixed,'/rules/0/then/0')
  const redirected=structuredClone(p); redirected.rules[0].then[1]=act('turn_all','appleb','pie')
  reject(redirected,'/rules/0/then/0')
  const copies=structuredClone(p)
  copies.forms.push({id:'mashed',name:'пюре',body:'item',emoji:'🥣'})
  copies.rules[0].then=[act('turn_all','appleb','mashed'),act('turn_all','applea','mashed')]
  assert.deepEqual(merge(copies).rules[0].then,[act('turn_all','applea','mashed')])
  build(merge(copies))
})

test('partial and positive presence guards cannot become aggregate tests', () => {
  const partial=base(); partial.rules[2].if.splice(2,1)
  reject(partial,'/rules/2/if/0')
  const noneAndSome=base(); noneAndSome.rules[2].if[2]=cond('some_left','appleb')
  reject(noneAndSome,'/rules/2/if/2')
  const bothSome=base(); bothSome.rules[2].if=[cond('some_left','applea'),cond('some_left','appleb')]
  reject(bothSome,'/rules/2/if/0')
  const wrongSlots=base(); wrongSlots.rules[2].if[0].n=1
  reject(wrongSlots,'/rules/2/if/0')
})

test('distinct labels, body, glyphs, role-specific rules, phase order and main reject safely', () => {
  for (const [field,value] of [['name','Яблоко'],['body','push'],['emoji','🍏']] as const) {
    const p=base();p.things[1][field]=value
    reject(p,'/things/1/'+field)
  }
  const differentCount=base(); differentCount.rules[1].then[0].n=2
  reject(differentCount,'/rules/1')
  const differentSay=base(); differentSay.rules[1].say='Не так!'
  reject(differentSay,'/rules/1')
  const noHandler=base(); noHandler.rules.splice(1,1); noHandler.main--
  reject(noHandler,'/rules/0')
  const bodyInput=base(); bodyInput.main=1
  reject(bodyInput,'/main')
  const phase=base()
  phase.zones.push({id:'tile',name:'площадка',emoji:'🟨',size:1})
  phase.rules[0].event=phase.rules[1].event='thing_on_zone'
  phase.rules[0].zone=phase.rules[1].zone='tile'
  reject(phase,'/rules/0/event')
  const inputRef=base(); inputRef.rules[3].then.unshift(act('turn_it','','appleb'))
  reject(inputRef,'/rules/3/then/0/to')
})

test('normalization never repairs unrelated schema limits, corruption, and safety', () => {
  const overCount=base(); overCount.things[1].count=14
  const overKinds=base()
  for(let i=0;i<7;i++)overKinds.things.push(thing('more'+i,'Предмет '+i))
  const idCollision=base(); idCollision.forms[0].id='appleb'
  const doubleWin=base(); doubleWin.rules[1].then.push(act('win'))
  const unsafe=base(); unsafe.rules[0].say=unsafe.rules[1].say='Мой номер телефона'
  const malformed=base() as Plan & { rules: Array<{ ignore?: string }> }
  malformed.rules[1].ignore='must not hide this field'
  for(const p of [overCount,overKinds,idCollision,doubleWin,unsafe,malformed]) {
    const out=normalizeDuplicateAiWorldThings(p)
    assert.equal(out.raw,p)
    assert.equal(out.reason,undefined)
    assert.equal(buildAiWorld(p).ok,false)
  }
  const wrongSlot = base(); wrongSlot.rules[0].zone = wrongSlot.rules[1].zone = 'oven'
  assert.equal(buildAiWorld(merge(wrongSlot)).ok,false)
  const callback=base()
  let invoked=false
  Object.defineProperty(callback.rules[1],'say',{
    get(){invoked=true;throw Error('not a data value')},enumerable:true,
  })
  assert.equal(normalizeDuplicateAiWorldThings(callback).raw,callback)
  assert.equal(invoked,false)
})

test('no change for standalone kinds; ID normalization can precede this pass', () => {
  const p=base()
  p.things[1].name='груша'
  assert.equal(normalizeDuplicateAiWorldThings(p).raw,p)
  const raw=base()
  for(const [index,name] of [[0,'APPLE_ONE'],[1,'apple-two']] as const) {
    const prior=raw.things[index].id
    raw.things[index].id=raw.rules[index].thing=name
    for(const c of raw.rules[2].if)if(c.name===prior)c.name=name
  }
  const next=merge(normalizeAiWorldProviderPlan(raw))
  assert.equal(next.things[0].count,3)
  assert.match(next.things[0].id,/^aw\d+$/u)
  assert.ok(build(next).ok)
})
