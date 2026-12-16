import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseQuestBlueprint } from '../src/server/quest/generate.ts';
import { fallbackQuestBlueprint, questBlueprintResponseSchema, questBlueprintSystemPrompt, validateQuestBlueprint } from '../src/server/quest/blueprint.ts';
import { AiWorldProviderError, type AiWorldRequest } from '../src/server/ai-world/provider.ts';

const text = '';
const defaults = () => ({text,signal:new AbortController().signal,deadline:Date.now()+1000,admitAttempt:()=>true});
const mock = (handler:(input:AiWorldRequest)=>unknown) => ({
  async requestAiWorld(input:AiWorldRequest) { return handler(input); },
});

test('one model attempt with fixed prompt/schema and only requested data',async()=>{
  let sends=0, debits=0;
  const fixture=fallbackQuestBlueprint(text);
  assert.ok(validateQuestBlueprint(fixture,undefined,text));
  const result=await chooseQuestBlueprint({...defaults(),admitAttempt:()=>{++debits;return true;},provider:mock(input=>{
    assert.equal(input.system,questBlueprintSystemPrompt);
    assert.deepEqual(input.schema,questBlueprintResponseSchema);
    assert.deepEqual(JSON.parse(input.text),{idea:text});
    assert.equal(input.admitAttempt?.(),true);
    ++sends;
    assert.equal(input.admitAttempt?.(),false);
    return fixture;
  })});
  assert.equal(result?.source,'ai');
  assert.deepEqual(result?.blueprint,fixture);
  assert.deepEqual([sends,debits],[1,1]);
});

test('unavailable, budget, malformed and timeout each return local blueprint, never retry',async()=>{
  for (const [cause,error] of [['budget','rate_limited'],['timeout','timeout'],['invalid','invalid'],['unavailable','upstream']] as const) {
    let calls=0;
    const result=await chooseQuestBlueprint({...defaults(),provider:mock(input=>{
      ++calls;
      assert.ok(input.admitAttempt?.());
      throw new AiWorldProviderError(error);
    })});
    assert.deepEqual(result,{source:'template',blueprint:fallbackQuestBlueprint(text),cause});
    assert.equal(calls,1);
  }
  assert.equal((await chooseQuestBlueprint(defaults()))?.source,'template');
  const malformed=await chooseQuestBlueprint({...defaults(),provider:mock(input=>{
    assert.ok(input.admitAttempt?.());
    return {scene:'arbitrary prose'};
  })});
  assert.equal(malformed?.cause,'invalid');
});

test('a locked picker works without text and model changes are replaced by the locked local template',async()=>{
  const original=fallbackQuestBlueprint(text);
  const locked={hero:original.hero,location:original.location,goal:original.goal};
  const result=await chooseQuestBlueprint({...defaults(),locked,provider:mock(input=>{
    assert.deepEqual(JSON.parse(input.text),{idea:'',locked});
    assert.equal(input.admitAttempt?.(),true);
    return {...original,location:'Другая локация'};
  })});
  assert.equal(result?.source,'template');
  assert.equal(result?.cause,'invalid');
  assert.deepEqual(result?.blueprint,original);
});

test('isolated gate denies exhausted budgets and delayed sends after deadline or disconnect',async()=>{
  let calls=0;
  const stop=new AbortController();
  const provider=mock(()=>{++calls;return {};});
  const disabled=await chooseQuestBlueprint({...defaults(),provider,admitAttempt:Object.assign(()=>false,{available:()=>false})});
  assert.equal(disabled?.cause,'budget');
  const expired=await chooseQuestBlueprint({...defaults(),deadline:Date.now()-1,provider});
  assert.equal(expired?.cause,'timeout');
  stop.abort();
  assert.equal(await chooseQuestBlueprint({...defaults(),signal:stop.signal,provider}),undefined);
  assert.equal(calls,0);
  let hold:AiWorldRequest|undefined;
  const result=await chooseQuestBlueprint({...defaults(),deadline:Date.now()+20,provider:mock(input=>{
    hold=input;
    return new Promise(()=>{});
  })});
  assert.equal(result?.cause,'timeout');
  assert.ok(hold?.signal.aborted);
  assert.equal(hold?.admitAttempt?.(),false);
  const mid=new AbortController();
  const canceled=chooseQuestBlueprint({...defaults(),signal:mid.signal,provider:mock(input=>{
    hold=input;
    return new Promise(()=>{});
  })});
  mid.abort();
  assert.equal(await canceled,undefined);
  assert.equal(hold?.admitAttempt?.(),false);
});

test('lean provider response without scene captions remains AI, even with bad optional wording', async () => {
  const idea = 'Лоскутница ищет яркую пуговицу.';
  const fixture = fallbackQuestBlueprint(idea);
  const input = {
    ...fixture,
    hero: { ...fixture.hero, name: 'лоскутница' },
    scenes: fixture.scenes.map(({ title: _title, goal: _goal, ...s }) => ({
      ...s, itemForms: { one: 'не тот предмет', few: '3', many: '' }, targetTouch: 'не эта цель',
    })),
  };
  const out = await chooseQuestBlueprint({ ...defaults(), text: idea, provider: mock(request => {
    assert.ok(request.admitAttempt?.());
    return input;
  }) });
  assert.equal(out?.source, 'ai');
  assert.deepEqual(out?.blueprint, fixture);
});
