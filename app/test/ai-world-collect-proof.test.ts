import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAiWorld } from '../src/server/ai-world/plan.ts';
import { expandCollectMacro, locateCollectMacro, type CollectMacroPlan } from '../src/server/ai-world/collect-macro.ts';
import { verifyExplicitAutoCollect } from '../src/server/ai-world/collect-proof.ts';

const anchors=locateCollectMacro('Я — панда. Когда соберу три листа, сундук откроется сам.');
assert(anchors);
const model={hero:'панда',collectible:'листа',target:'сундук',result:'',effect:'unlock',count:3,
  heroEmoji:'🐼',collectibleEmoji:'🍃',targetEmoji:'🧰',resultEmoji:'🎁'};
const original=expandCollectMacro(model,anchors);
assert(original.ok);
const originalPlan=original.plan;
function check(update:(x:CollectMacroPlan)=>void) {
  const x=structuredClone(originalPlan);
  update(x);
  const r=buildAiWorld(x);
  assert(r.ok, JSON.stringify(r));
  return verifyExplicitAutoCollect(anchors!,r);
}
test('explicit opening is verified against the moving state and original noun, not captions',()=>{
  assert.equal(check(()=>{}),undefined);
  assert.equal(check(x=>{x.rules[1].then.splice(0,1);x.rules[1].event='touch';x.rules[1].thing='target';x.forms=[];}),'condition');
  assert.equal(check(x=>{x.forms[0].name='клад';}),'condition');
  assert.equal(check(x=>{x.rules[1].then.splice(0,1);x.forms=[];}),'condition');
});
test('rejects weaker threshold and manual opening in a mechanically winnable plan',()=>{
  assert.equal(check(x=>{x.rules[1].if=x.rules[1].if.filter(c=>c.check!=='none_left').map(c=>c.check==='counter'?{...c,n:2}:c);}), 'number');
  assert.equal(check(x=>{x.rules[1].event='touch';x.rules[1].thing='target';}), 'trigger');
});
