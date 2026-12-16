import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildQuestScene, questNumberForm, type QuestMechanic } from '../src/server/quest/scene.ts'
import { compile, play, prove } from '../src/shared/ai-world/engine.ts'

const hero={name:'Мастер',emoji:'🧑‍🎨'}
const titles:Record<QuestMechanic,string>={collect:'Сад',order:'Башня',place:'Площадка',avoid:'Пещера',steps:'Тропа',transform:'Мастерская'}
function board(mechanic:QuestMechanic,count=2){
  const scene=buildQuestScene(hero,{mechanic,title:titles[mechanic],goal:'сломанный рассказ: нажми на воображаемую кнопку',item:'Сфера',target:'Кристалл',
    zone:'Круг',count,itemForms:{one:'сферу',few:'сферы',many:'сфер'},targetTouch:'кристалла',itemEmoji:'🔵',targetEmoji:'♦️',zoneEmoji:'🟨'})
  assert.ok(scene,mechanic)
  const n=count+' '+(count===1?'сферу':'сферы')
  const expected: Record<QuestMechanic,string> = {
    collect:'Собери '+n+'.',
    order:'Сначала собери '+n+', потом коснись кристалла.',
    place:'Толкни '+n+' на участок Круг.',
    avoid:'Обойди опасные предметы с названием Сфера. Коснись кристалла.',
    steps:'Коснись кристалла на '+Math.max(2,count)+'-м ходу или позже.',
    transform:'Сначала собери '+n+'. Когда цель изменится, коснись кристалла.',
  }
  assert.equal(scene.world.goal,expected[mechanic])
  assert.doesNotMatch(scene.world.goal,/сломанный рассказ/)
  if(mechanic==='steps'){
    const exact=compile(scene.world)
    assert.ok(!('err' in exact))
    const n=Math.max(2,count)
    assert.equal(scene.solution.length,n)
    assert.equal(play(exact,'U'.repeat(n-2)+'R').end,'')
    assert.equal(play(exact,'U'.repeat(n-1)+'R').end,'win')
  }
  const g=compile(scene.world)
  assert.ok(!('err' in g))
  assert.ok(prove(g).ok)
  assert.equal(play(g,scene.solution).end,'win')
  const k=scene.world.kinds
  return (things:string[],ground=things.map(s=>'.'.repeat(s.length)))=>{
    const rendered=things.map(row=>row.replaceAll('A',k.item?.char??'?').replaceAll('T',k.target?.char??'?'))
    const compiled=compile({...scene.world,things:rendered,ground:ground.map(r=>r.replaceAll('Z',k.zone?.char??'?'))})
    assert.ok(!('err' in compiled))
    return compiled
  }
}
test('collection requires each distinct sphere, then wins automatically',()=>{
  const g=board('collect')(['@AA'])
  assert.equal(play(g,'R').end,'')
  assert.equal(play(g,'RR').end,'win')
})
test('order requires collecting first and a separate contact second',()=>{
  const g=board('order')(['@TA','..A'])
  assert.equal(play(g,'R').end,'')
  assert.equal(play(g,'RRD').end,'')
  assert.equal(play(g,'RRDUL').end,'win')
})
test('push into the exact zone: side push and hero entering alone are not delivery',()=>{
  const g=board('place',1)(['@A...','.....'],['...Z.','.....'])
  assert.equal(play(g,'R').end,'')
  assert.equal(play(g,'DRRRU').end,'')
  assert.equal(play(g,'RR').end,'win')
})
test('avoiding danger has both an immediate loss and a separate safe victory',()=>{
  const g=board('avoid')(['@AT','A..'])
  assert.equal(play(g,'R').end,'lose')
  const b=board('avoid')(['@A.T','...A','....'])
  assert.equal(play(b,'DRRRU').end,'lose')
  assert.equal(play(b,'DDRRUUR').end,'win')
})
test('the step gate counts actual input steps before the final contact',()=>{
  board('steps',2); board('steps',3)
  const g=board('steps',4)(['@T','..'])
  assert.equal(play(g,'R').end,'')
  assert.equal(play(g,'DUR').end,'')
  assert.equal(play(g,'DRULR').end,'win')
})
test('visible transformation changes the named piece and only later contact wins',()=>{
  const g=board('transform')(['@TA','..A'])
  assert.equal(play(g,'R').end,'')
  assert.ok(play(g,'DRRU').obj.some(([id])=>id==='result'))
  assert.equal(play(g,'DRRU').end,'')
  assert.equal(play(g,'DRRUL').end,'win')
})
test('server picks 1, 2–4 and 5+ forms; forged role or prose falls back to the real label',()=>{
  const forms={one:'энергокристалл',few:'энергокристалла',many:'энергокристаллов'}
  assert.deepEqual([1,2,3,4,5,11,21,24,25].map(n=>questNumberForm(n,forms)),
    [forms.one,forms.few,forms.few,forms.few,forms.many,forms.many,forms.one,forms.few,forms.many])
  const p={mechanic:'order' as const,title:'Лес',goal:'Не использовать.',item:'Энергокристалл',target:'Дверь',zone:'Поле',count:3,
    itemEmoji:'🍒',targetEmoji:'🚪',zoneEmoji:'🟨'}
  assert.match(buildQuestScene(hero,{...p,itemForms:forms,targetTouch:'двери'})?.world.goal??'',/Сначала собери 3 энергокристалла/)
  for(const itemForms of [{...forms,few:'пять монет'},{...forms,many:'энергокристаллов и ключей'},{...forms,few:'Энергокристалла. Беги'}]){
    const s=buildQuestScene(hero,{...p,itemForms,targetTouch:'замка'})
    assert.equal(s?.world.goal,'Сначала собери 3 предмета с названием Энергокристалл, потом коснись цели с названием Дверь.')
  }
})
test('long transformation labels preserve identity and stay unchanged until full collection',()=>{
  const base={mechanic:'transform' as const,title:'Лес',goal:'Не использовать.',item:'Сфера',zone:'Поле',count:2,
    itemEmoji:'🟠',targetEmoji:'♦️',zoneEmoji:'🟨'}
  for(const name of ['Светящийся кристалл','Старинный фонарь лучника']){
    assert.ok(name.length>=19&&name.length<=24)
    const s=buildQuestScene(hero,{...base,target:name})
    assert.ok(s)
    assert.equal(s.world.kinds.target.name,name)
    assert.equal(s.world.kinds.result.name,name)
    assert.notEqual(s.world.kinds.target.emoji,s.world.kinds.result.emoji)
    const compiled=compile(s.world)
    assert.ok(!('err' in compiled))
    assert.ok(prove(compiled).ok)
    assert.equal(play(compiled,s.solution).end,'win')
    const {item,target}=s.world.kinds
    const g=compile({...s.world,ground:['...','...'],things:['@'+target.char+item.char,'..'+item.char]})
    assert.ok(!('err' in g))
    for(const early of ['R','DRR']){
      const current=play(g,early)
      assert.ok(current.obj.some(([id,cell])=>id==='target'&&cell===1))
      assert.ok(!current.obj.some(([id])=>id==='result'))
      assert.equal(current.end,'')
    }
    const won=play(g,'DRRUL')
    assert.ok(won.obj.some(([id,cell])=>id==='result'&&cell===1))
    assert.equal(won.end,'win')
  }
})
test('unused placeholder names do not collide with real pieces',()=>{
  const input={title:'Лес',goal:'Цель.',item:'Камень',target:'Камень',zone:'Круг',count:2,
    itemEmoji:'🪨',targetEmoji:'🪨',zoneEmoji:'🟨'}
  for(const mechanic of ['collect','place','steps'] as const)assert.ok(buildQuestScene(hero,{...input,mechanic}))
  for(const mechanic of ['order','avoid','transform'] as const)assert.equal(buildQuestScene(hero,{...input,mechanic}),undefined)
})
test('invalid count, glyph, duplicate label and expired deadline fail closed',()=>{
  const p={mechanic:'order' as const,title:'Лес',goal:'Дойди.',item:'Ягода',target:'Дверь',zone:'Поле',count:2,
    itemEmoji:'🍒',targetEmoji:'🚪',zoneEmoji:'🟨'}
  for(const x of [{...p,count:0},{...p,count:5},{...p,itemEmoji:'не рисунок'},{...p,target:' ягода '}])
    assert.equal(buildQuestScene(hero,x),undefined)
  assert.equal(buildQuestScene(hero,p,{deadline:Date.now()-1}),undefined)
})
