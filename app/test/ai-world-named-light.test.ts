import assert from 'node:assert/strict'
import {test} from 'node:test'
import {buildAiWorld} from '../src/server/ai-world/plan.ts'
import {aiWorldCollectLightHint, validateAiWorldIntent} from '../src/server/ai-world/semantics.ts'
import {compile,play} from '../src/shared/ai-world/engine.ts'

const text='Собери две бусины, тогда светильник сам загорится.'
const act=(act:string,name='',to='')=>({act,name,to,n:0})
function plan(mode: 'lit'|'remove'|'caption'|'other'|'ephemeral'|'unrelated'|'opening'){
  const opening=mode==='opening', wrong=mode==='other'
  const original=opening?'ворота':'светильник'
  const forms=mode==='lit'||wrong||mode==='ephemeral'||mode==='unrelated'
    ? [{id:'lit',name:wrong?'Яркая фиалка':'Светильник горит',emoji:'💡',body:'item'}] : []
  const changed=mode==='remove'||opening?[act('remove_all','lamp')]:
    mode==='caption'?[]:mode==='ephemeral'?[act('turn_all','lamp','lit'),act('remove_all','lit')]:
      [act('turn_all',mode==='unrelated'?'decoy':'lamp','lit')]
  const things=[{id:'bead',name:'бусина',emoji:'🔵',count:2,body:'item'},
    {id:'lamp',name:original,emoji:'🪔',count:1,body:opening?'solid':'item'}]
  if(mode==='unrelated')things.push({id:'decoy',name:'ваза',emoji:'🏺',count:1,body:'item'})
  return {title:'Свет в башне',goal:'Собери бусины.',hero:{name:'Мастер',emoji:'🐱'},things,zones:[],forms,main:1,
    rules:[{event:'touch',thing:'bead',zone:'',if:[],then:[act('remove_it')],say:''},
      {event:'after_move',thing:'',zone:'',if:[{check:'none_left',name:'bead',op:'==',n:0}],
        then:[...changed,act('win')],say:mode==='caption'?'Светильник горит':''}]}
}
test('automatic named lighting must visibly retain the same piece on the winning trace',()=>{
  for(const mode of ['lit','remove','caption','other','ephemeral','unrelated'] as const){
    const p=plan(mode), e=buildAiWorld(p)
    assert.ok(e.ok,JSON.stringify(e))
    const result=validateAiWorldIntent(text,p,e)
    if(mode==='lit'){
      assert.ok(result.ok)
      const g=compile(e.world)
      assert.ok(!('err' in g))
      const [lamp]=g.start.obj.filter(([id])=>id==='lamp')
      assert.ok(play(g,e.solution.slice(0,-1)).obj.some(([id,at])=>id==='lamp'&&at===lamp[1]))
      assert.deepEqual(play(g,e.solution).obj,[['lit',lamp[1]]])
    }else{
      assert.deepEqual(result.ok?true:result.reason,'effect-light',mode)
    }
  }
})
test('conventional barrier removal and ambiguous optional light are not widened',()=>{
  const door=plan('opening'), e=buildAiWorld(door)
  assert.ok(e.ok)
  assert.ok(validateAiWorldIntent('Собери две бусины, тогда ворота сами откроются.',door,e).ok)
  const p=plan('remove'), b=buildAiWorld(p)
  assert.ok(b.ok)
  assert.ok(validateAiWorldIntent('Собери две бусины, тогда светильник может загореться.',p,b).ok)
})

test('one conjunction with explicit self-light keeps the named object, same as then',()=>{
  for(const mode of ['lit','remove'] as const){
    const p=plan(mode)
    p.things[0].name='батарейка'
    p.things[1].name='маяк'
    if(mode==='lit')p.forms[0].name='маяк горит'
    const e=buildAiWorld(p)
    assert.ok(e.ok)
    const result=validateAiWorldIntent('Собери две батарейки, и маяк сам включится.',p,e)
    assert.equal(result.ok,mode==='lit')
  }
})
test('explicit counted lighting retains four distinct stars instead of collecting them',()=>{
  const text='Я фея, зажигаю четыре звёздочки'
  for(const mode of ['turn','remove','three'] as const){
    const p=plan('lit')
    p.hero={name:'Фея',emoji:'🧚'}
    p.things=[{id:'bead',name:'звёздочка',emoji:'⭐',count:4,body:'item'}]
    p.forms=mode==='remove'?[]:[{id:'lit',name:'звёздочка горит',emoji:'✨',body:'item'}]
    p.rules[0].then=mode==='remove'?[act('remove_it')]:[act('turn_it','','lit')]
    p.rules[1].then=[act('win')]
    if(mode==='three'){
      p.rules[0].then.unshift({...act('add','litcount'),n:1})
      p.rules[1].if=[{check:'counter',name:'litcount',op:'>=',n:3}]
    }
    const e=buildAiWorld(p)
    assert.ok(e.ok,JSON.stringify(e))
    const result=validateAiWorldIntent(text,p,e)
    if(mode==='turn'){
      assert.ok(result.ok)
      const g=compile(e.world)
      assert.ok(!('err' in g))
      assert.deepEqual(play(g,e.solution).obj,g.start.obj.map(([,pos])=>['lit',pos]))
    }else{
      assert.ok(!result.ok)
      assert.equal(result.reason,mode==='remove'?'effect-light':'number')
    }
  }
})

test('the first diagnostic hint is fixed and only for an explicit auto-lighting result after collection', () => {
  const hint = aiWorldCollectLightHint('Собери две батарейки, и маяк сам включится');
  assert.match(hint, /after_move.*turn_all/u);
  assert.match(hint, /не убирай цель/u);
  assert.doesNotMatch(hint, /маяк|батарейки|две/u);
  assert.equal(aiWorldCollectLightHint('Собери 3 камня, тогда фонарь сам загорится.'), hint);
  for (const same of [
    'Собери две батарейки и маяк сам включится',
    'Собери две батарейки, и маяк сам включится. Потом коснись флажка, чтобы выиграть.',
    'Собери две батарейки и маяк сам включится потом коснись флажка чтобы выиграть',
  ]) assert.equal(aiWorldCollectLightHint(same), hint, same);
  for (const other of [
    'Собери батарейки, и маяк сам включится',
    'Собери две батарейки, и маяк может включиться',
    'Собери две батарейки, и маяк сам включится или погаснет',
    'Собери две батарейки, и маяк сам включится?',
    'Собери две батарейки и маяк сам включится потом коснись флажка чтобы выиграть?',
    'Собери две батарейки и маяк сам включится потом коснись флажка или двери чтобы выиграть',
    'Собери две батарейки и маяк сам включится потом найди флажок чтобы выиграть',
    'Собери две батарейки, и ворота сами откроются',
    'Зажги четыре звёздочки',
  ]) assert.equal(aiWorldCollectLightHint(other), '', other);
});

test('intent proof tolerates the absent comma only within the unambiguous dictated conjunction', () => {
  const idea='Собери две батарейки и маяк сам включится';
  for (const mode of ['remove','lit'] as const) {
    const raw=plan(mode);
    raw.things[0].name='батарейка';
    raw.things[1].name='маяк';
    if (mode==='lit') raw.forms[0].name='Маяк горит';
    const built=buildAiWorld(raw);
    assert(built.ok, JSON.stringify(built));
    const result=validateAiWorldIntent(idea,raw,built);
    if (mode==='lit') {
      assert(result.ok, JSON.stringify(result));
      const game=compile(built.world);
      assert(!('err' in game));
      const original=game.start.obj.find(([id])=>id==='lamp');
      assert(original);
      assert.deepEqual(play(game,built.solution).obj,[['lit',original[1]]]);
    } else {
      assert(!result.ok && result.reason==='effect-light', JSON.stringify(result));
      for (const other of [
        idea+'?',
        idea+' или погаснет',
        idea+' потом коснись флажка чтобы выиграть',
        'Собери две батарейки и маяк может включиться',
      ]) {
        const observed=validateAiWorldIntent(other,raw,built);
        assert(observed.ok || observed.reason!=='effect-light', other);
      }
    }
  }
});

test('explicit immediate victory must happen on lighting, not on a later tap', () => {
  const commands = [
    'Подбери две бусины, и светильник сам загорится. В этот же ход я выигрываю.',
    'Хочу собрать две бусины, чтобы светильник сразу зажёгся сам и игра закончилась победой.',
    'Собери две бусины и светильник сам включится, и сразу победа!',
  ];
  const later = 'Собери две бусины, и светильник сам загорится. Потом коснись светильника, чтобы выиграть.';
  for (const mode of ['tap', 'same', 'separate-auto'] as const) {
    const p = plan('lit');
    if (mode !== 'same') {
      p.rules[1].then.pop();
      p.rules.push({event:mode === 'tap' ? 'touch' : 'after_move',thing:mode === 'tap' ? 'lit' : '',zone:'',
        if:mode === 'tap' ? [] : [{check:'none_left', name:'lamp', op:'==', n:0}], then:[act('win')],say:''});
      p.main = 2;
    }
    const e = buildAiWorld(p);
    assert.ok(e.ok, JSON.stringify(e));
    const game = compile(e.world);
    assert.ok(!('err' in game));
    const before = play(game,e.solution.slice(0,-1));
    assert.equal(before.obj.some(([id])=>id === 'lit'), mode === 'tap');
    assert.equal(play(game,e.solution).end, 'win');
    for (const command of commands) {
      const result = validateAiWorldIntent(command,p,e);
      assert.equal(result.ok ? 'accepted' : result.reason, mode === 'tap' ? 'trigger' : 'accepted', command);
      assert.match(aiWorldCollectLightHint(command), /в тот же ход/u);
    }
    if (mode === 'tap') {
      assert.ok(validateAiWorldIntent(later,p,e).ok);
      assert.ok(validateAiWorldIntent(text,p,e).ok);
      assert.doesNotMatch(aiWorldCollectLightHint(later), /в тот же ход/u);
    }
  }
});
