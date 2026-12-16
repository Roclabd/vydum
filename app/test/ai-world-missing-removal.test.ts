import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missingRemovalPrerequisite } from '../src/server/ai-world/missing-removal.ts';
import { buildAiWorld } from '../src/server/ai-world/plan.ts';
import { compile, play } from '../src/shared/ai-world/engine.ts';

const effect = (act:string,name='',to='') => ({act,name,to,n:0});
const rule = (event:string,thing:string,then:ReturnType<typeof effect>[]) => ({event,thing,zone:'',if:[] as {check:string;name:string;op:string;n:number}[],then,say:''});
function pool() {
  const win=rule('after_move','',[effect('win')]);
  win.if=[{check:'none_left',name:'pearl',op:'==',n:0}];
  return {
    title:'Жемчужины',goal:'Собери три жемчужины',hero:{name:'Краб',emoji:'🦀'},
    things:[{id:'pearl',name:'жемчужина',emoji:'🦪',count:3,body:'item'}],zones:[],forms:[],
    rules:[win],main:0,
  };
}
test('none_left cannot become true if its starting objects have no writer',()=>{
  const p=pool(), before=structuredClone(p);
  assert.deepEqual(buildAiWorld(p),{ok:false,reason:'unsolvable'});
  assert.equal(missingRemovalPrerequisite(p),'missing-removal-prerequisite');
  assert.deepEqual(p,before);
});
test('remove only one touched piece; the original goal still needs all three pieces',()=>{
  const p=pool();
  p.rules.push(rule('touch','pearl',[effect('remove_it')]));
  assert.equal(missingRemovalPrerequisite(p),undefined);
  const built=buildAiWorld(p);
  assert(built.ok);
  const g=compile(built.world);
  assert(!('err' in g));
  assert.equal(g.start.obj.length,3);
  assert.equal(play(g,built.solution.slice(0,-1)).obj.length,1);
  assert.equal(play(g,built.solution).end,'win');
});
test('abstain at possible removals/transforms even if they look unreachable, and on indirect requirements',()=>{
  for (const writer of [
    rule('after_move','',[effect('remove_all','pearl')]),
    rule('after_move','',[effect('turn_all','pearl','shell')]),
    rule('thing_on_zone','pearl',[effect('turn_it','','shell')]),
  ]) {
    writer.if=[{check:'counter',name:'step',op:'<',n:0}];
    const p=pool();
    p.rules.push(writer);
    assert.equal(missingRemovalPrerequisite(p),undefined);
  }
  const p=pool();
  p.rules[0].if[0].name='form';
  assert.equal(missingRemovalPrerequisite(p),undefined);
  p.rules[0].if[0].name='pearl';
  p.rules[0].then=[effect('set','ready')];
  p.rules.push(rule('after_move','',[effect('win')]));
  assert.equal(missingRemovalPrerequisite(p),undefined);
});
