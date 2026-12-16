import { safeText } from '../text-policy.ts'
import { buildAiWorld } from '../ai-world/plan.ts'
import { compile, play, prove, step, type AiWorld, type Direction } from '../../shared/ai-world/engine.ts'

export type QuestMechanic = 'collect' | 'order' | 'place' | 'avoid' | 'steps' | 'transform'
export type QuestSceneInput = {
  mechanic: QuestMechanic; title: string; goal: string; item: string; target: string; zone: string; count: number
  itemEmoji: string; targetEmoji: string; zoneEmoji: string
  itemForms?: QuestItemForms; targetTouch?: string
}
export type QuestItemForms = { one: string; few: string; many: string }
export function questNumberForm(count: number, forms: QuestItemForms): string {
  const n=Math.abs(count), tail=n%10, tens=n%100
  return tens>=11&&tens<=14 ? forms.many : tail===1 ? forms.one : tail>=2&&tail<=4 ? forms.few : forms.many
}

const lexical = /^[а-яё]+(?:[- ][а-яё]+){0,3}$/iu
const inflections = [
  '', 'а','я','у','ю','ы','и','е','о','ь','ов','ев','ей','ам','ям','ами','ями','ах','ях','ом','ем',
  'ый','ий','ой','ая','яя','ое','ее','ые','ие','ую','юю','ого','его','ому','ему','ых','их','ою','ею',
  'ыми','ими','ок','ек','ец','ца','цев','цы',
]
const norm = (s: string) => s.normalize('NFC').trim().toLowerCase().replaceAll('ё','е')
function relatedForm(label: string, value: unknown): string|undefined {
  if(typeof value!=='string'||value.length>24||!safeText(value)||!lexical.test(value))return
  const base=norm(label).split(/(?<=[ -])|(?=[ -])/u), next=norm(value).split(/(?<=[ -])|(?=[ -])/u)
  if(base.length!==next.length||!base.every((a,i)=>{
    const b=next[i]
    if(a===b)return true
    if(a.length<4||b.length<3)return false
    return inflections.some(suffix=>{
      if(!a.endsWith(suffix)||a.length-suffix.length<3)return false
      const stem=a.slice(0,a.length-suffix.length)
      return b.startsWith(stem)&&inflections.includes(b.slice(stem.length))
    })
  }))return
  return value
}
function itemLabel(label: string, count: number, forms?: QuestItemForms) {
  const one=relatedForm(label,forms?.one), few=relatedForm(label,forms?.few), many=relatedForm(label,forms?.many)
  if(one&&few&&many)return count+' '+questNumberForm(count,{one,few,many})
  // For an unfamiliar declension, attach the exact board label without guessing its case.
  return count+' '+questNumberForm(count,{one:'предмет',few:'предмета',many:'предметов'})+' с названием '+label
}

type Hero = AiWorld['hero']
type Scene = { world: AiWorld; solution: string }
const effect = (act: string, name = '', to = '', n = 0) => ({ act,name,to,n })
const guard = (check: string, name: string, op = '==', n = 0) => ({ check,name,op,n })
const rule = (event: string, thing: string, then: ReturnType<typeof effect>[], checks: ReturnType<typeof guard>[] = [], zone = '') =>
  ({ event,thing,zone,if:checks,then,say:'' })
const held = [guard('none_left','item')]
const directions: Direction[] = ['U','D','L','R']

function lossReachable(world: AiWorld, deadline: number) {
  const g=compile(world)
  if('err' in g)return false
  const queue=[g.start], touched=new Set([g.key(g.start)])
  for(let i=0;i<queue.length && i<1200 && Date.now()<deadline;i++){
    for(const d of directions){
      const state=step(g,queue[i],d)
      if(state.end==='lose')return true
      if(state.end)continue
      const hash=g.key(state)
      if(!touched.has(hash)){touched.add(hash);queue.push(state)}
    }
  }
  return false
}

/** A trusted template supplies all mechanics. The normal builder still proves
 * a real win and that main cannot be bypassed. Undefined means no certificate. */
export function buildQuestScene(hero: Hero, input: QuestSceneInput, options?: { deadline: number }): Scene | undefined {
  const {mechanic,item,target,zone,count,itemEmoji,targetEmoji,zoneEmoji,title}=input
  if(!Number.isInteger(count)||count<1||count>4||
    (mechanic==='order'||mechanic==='avoid'||mechanic==='transform') &&
      item.trim().normalize('NFC').toLowerCase()===target.trim().normalize('NFC').toLowerCase())return
  const deadline=Math.min(Date.now()+900,options?.deadline??Infinity)
  if(!(Date.now()<deadline))return
  const piece={id:'item',name:item,emoji:itemEmoji,count,body:'item'}
  const end={id:'target',name:target,emoji:targetEmoji,count:1,body:'item'}
  const things=[piece,end]
  const zones=[] as { id:string;name:string;emoji:string;size:number }[]
  const forms=[] as { id:string;name:string;emoji:string;body:string }[]
  const rules=[] as ReturnType<typeof rule>[]
  const terminal=[effect('win')]
  const pickup=rule('touch','item',[effect('remove_it')])
  let main:number
  switch(mechanic){
    case 'collect':
      things.pop()
      rules.push(pickup,rule('after_move','',terminal,held))
      main=1
      break
    case 'order':
      rules.push(pickup,rule('touch','target',terminal,held))
      main=1
      break
    case 'place':
      things.pop()
      piece.body='push'
      zones.push({id:'zone',name:zone,emoji:zoneEmoji,size:Math.min(count+2,6)})
      rules.push(rule('thing_on_zone','item',[effect('remove_it')],[],'zone'),
        rule('after_move','',terminal,held))
      main=1
      break
    case 'avoid':
      rules.push(rule('touch','item',[effect('lose')]),rule('touch','target',terminal))
      main=1
      break
    case 'steps':
      things.shift()
      rules.push(rule('touch','target',terminal,[guard('counter','step','>=',Math.max(2,count))]))
      main=0
      break
    case 'transform': {
      const prefixed='Готово: '+target
      const resultName=prefixed.length<=24?prefixed:target
      const resultGlyph=['✨','🌟','💫'].find(g=>g!==targetEmoji)!
      end.body='solid'
      forms.push({id:'result',name:resultName,emoji:resultGlyph,body:'item'})
      rules.push(pickup,rule('after_move','',[effect('turn_all','target','result')],
        [...held,guard('some_left','target')]),rule('touch','result',terminal))
      main=1
      break
    }
    default:return
  }
  const quantity=itemLabel(item,count,input.itemForms)
  const finish=relatedForm(target,input.targetTouch)??'цели с названием '+target
  const instruction: Record<QuestMechanic,string> = {
    collect: 'Собери '+quantity+'.',
    order: 'Сначала собери '+quantity+', потом коснись '+finish+'.',
    place: 'Толкни '+quantity+' на участок '+zone+'.',
    avoid: 'Обойди опасные предметы с названием '+item+'. Коснись '+finish+'.',
    steps: 'Коснись '+finish+' на '+Math.max(2,count)+'-м ходу или позже.',
    transform: 'Сначала собери '+quantity+'. Когда цель изменится, коснись '+finish+'.',
  }
  const b=buildAiWorld({title,goal:instruction[mechanic],hero,things,zones,forms,rules,main},{deadline})
  if(!b.ok||mechanic==='avoid'&&!lossReachable(b.world,deadline)||Date.now()>=deadline)return
  if(mechanic==='steps'){
    // This template has only a hero and the goal, with no terrain. Put the
    // goal next to the hero so the step guard visibly prevents an early win.
    const dest=b.world.kinds.target.char
    if(!dest||b.world.things[0][0]!=='@'||b.world.things[0].length<2)return
    const things=b.world.things.map(row=>row.replaceAll(dest,'.'))
    things[0]='@'+dest+things[0].slice(2)
    const world={...b.world,things}
    const game=compile(world)
    if('err' in game)return
    const minimum=Math.max(2,count)
    // An outward bump advances the engine's turn without a contact.
    if(play(game,'U'.repeat(minimum-2)+'R').end||
      play(game,'U'.repeat(minimum-1)+'R').end!=='win')return
    const proof=prove(game,{deadline})
    if(!proof.ok||proof.path.length!==minimum||Date.now()>=deadline)return
    return {world,solution:proof.path}
  }
  return {world:b.world,solution:b.solution}
}
