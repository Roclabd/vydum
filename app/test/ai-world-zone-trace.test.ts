import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAiWorld } from '../src/server/ai-world/plan.ts';
import { validateAiWorldIntent } from '../src/server/ai-world/semantics.ts';
import { compile, play, step, type CompiledWorld, type Direction } from '../src/shared/ai-world/engine.ts';

const idea='Я — лиса. Лампа загорается только на жёлтой площадке. Толкай туда лампу.';
const dirs:Direction[]=['U','D','L','R'];
const base = {
  title:'Лисичка и лампа',goal:'Зажги лампу на жёлтой площадке',hero:{name:'лиса',emoji:'🦊'},
  things:[{id:'lamp',name:'лампа',emoji:'💡',count:1,body:'push'}],
  zones:[{id:'pad',name:'жёлтая площадка',emoji:'🟨',size:2}],
  forms:[{id:'lit',name:'зажжённая лампа',emoji:'🔆',body:'item'}],
  rules:[{event:'thing_on_zone',thing:'lamp',zone:'pad',if:[],
      then:[{act:'turn_it',name:'',to:'lit',n:0}],say:'Лампа загорелась!'},
    {event:'touch',thing:'lit',zone:'',if:[],then:[{act:'win',name:'',to:'',n:0}],say:'Победа!'}],main:0,
};
function falseHeroOnly(g:CompiledWorld) {
  const queue=[g.start],seen=new Set([g.key(g.start)]);
  for(let i=0;i<queue.length && i<300;i++){
    const current=queue[i];
    if(g.ground[current.hero]==='pad'&&current.obj.some(([id,pos])=>id==='lamp'&&g.ground[pos]!=='pad')) return current;
    if(current.end)continue;
    for(const direction of dirs){
      const next=step(g,current,direction),key=g.key(next);
      if(!seen.has(key)){seen.add(key);queue.push(next);}
    }
  }
}

test('object-on-zone has a real negative control and a causal witness across deterministic maps',()=>{
  let negative=0;
  for(let seed=1;seed<=20;seed++){
    const r=buildAiWorld(base,{seed});
    assert(r.ok,JSON.stringify(r));
    assert.deepEqual(validateAiWorldIntent(idea,base,r),{ok:true,checked:2,unresolved:0});
    const g=compile(r.world);
    assert(!('err' in g));
    const falsePositive=falseHeroOnly(g);
    if(falsePositive){
      negative++;
      assert.equal(falsePositive.end,'');
      assert(!falsePositive.obj.some(o=>o[0]==='lit'));
    }
    const beforeWin=play(g,r.solution.slice(0,-1));
    assert.equal(beforeWin.end,'');
    assert(beforeWin.obj.some(([id,pos])=>id==='lit'&&g.ground[pos]==='pad'));
    assert.equal(play(g,r.solution).end,'win');
  }
  assert(negative>=15, 'most boards should expose a hero-only control');
});

test('same board generator can return a winnable but wrong hero-on-zone plan; intent refuses it',()=>{
  const worse=structuredClone(base);
  worse.rules[0].event='enter';worse.rules[0].thing='';
  worse.rules[0].then=[{act:'turn_all',name:'lamp',to:'lit',n:0}];
  const r=buildAiWorld(worse);
  assert(r.ok,JSON.stringify(r));
  const guard=validateAiWorldIntent(idea,worse,r);
  assert(!guard.ok);
  assert.equal(guard.reason,'zone');
});
