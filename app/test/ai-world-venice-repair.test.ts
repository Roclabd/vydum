import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createAiWorldAttempts } from '../src/server/ai-world/attempts.ts';
import { firstAvailableAiWorldProvider } from '../src/server/ai-world/fallback.ts';
import { openPaidAiWorldBudget } from '../src/server/ai-world/paid-budget.ts';
import { AiWorldProviderError } from '../src/server/ai-world/provider.ts';
import { createVeniceAiWorldProvider } from '../src/server/ai-world/venice.ts';

const reply = () => Response.json({choices:[{finish_reason:'stop',message:{content:'{}'}}]});
function operation() {
  let now=0;
  const controller=new AbortController();
  const signal=controller.signal;
  const budget=createAiWorldAttempts({deadline:10_550,signal,now:()=>now});
  const input={text:'Собери игру',system:'Только данные',schema:{},signal,admitAttempt:budget.admitAttempt};
  return {input,budget,controller,tick:(ms:number)=>{now+=ms;}};
}

test('repair model is opt-in, shares SQLite debit, and never handles an initial request or a third send',async t=>{
  for (const [mode,limit] of [['off',2],['on',2],['on',1]] as const) {
    const db=new DatabaseSync(':memory:');
    t.after(()=>db.close());
    const reserve=openPaidAiWorldBudget(db);
    const sent:string[]=[];
    const venice=(model:string)=>createVeniceAiWorldProvider({model,apiKey:'mock-only',maxRequestsPerDay:limit,
      reserve:()=>reserve(limit),fetch:async(_url,init)=>{
        sent.push(JSON.parse(String(init?.body)).model); return reply();
      }});
    const p=firstAvailableAiWorldProvider(venice('first'),undefined,mode==='on'?venice('repair'):undefined);
    const {input,budget}=operation();
    await p.requestAiWorld(input);
    assert.deepEqual(sent,['first']);
    assert.ok(budget.repairHint('schema',{}));
    const correction={...input,correction:true};
    if (limit===1) await assert.rejects(p.requestAiWorld(correction),{code:'rate_limited'});
    else await p.requestAiWorld(correction);
    await assert.rejects(p.requestAiWorld(correction),{code:'disabled'});
    assert.deepEqual(sent,limit===1?['first']:['first',mode==='on'?'repair':'first']);
    assert.equal(db.prepare('SELECT attempts FROM ai_world_paid_daily').get()?.attempts,limit);
  }
});

test('never starts a parallel correction, late correction, or fallback after correction error',async()=>{
  for (const mode of ['ready','late','aborted']) {
    const {input,budget,tick,controller}=operation();
    let repair=0, backup=0;
    const mock=createVeniceAiWorldProvider({apiKey:'mock-only',fetch:async()=>reply()});
    const p=firstAvailableAiWorldProvider(mock,{requestAiWorld:async()=>{++backup;return {};}},
      createVeniceAiWorldProvider({apiKey:'mock-only',fetch:async()=>{
        ++repair;return new Response(null,{status:503});
      }}));
    await p.requestAiWorld(input);
    assert.ok(budget.repairHint('schema',{}));
    if(mode==='late') tick(6551);
    if(mode==='aborted') controller.abort();
    const results=await Promise.allSettled([
      p.requestAiWorld({...input,correction:true}),p.requestAiWorld({...input,correction:true}),
    ]);
    assert.ok(results.every(x=>x.status==='rejected'));
    assert.equal(repair,mode==='ready'?1:0);
    assert.equal(backup,0);
  }
});

test('Groq fallback stays on initial path and is not upgraded to Venice for correction',async()=>{
  const {input,budget}=operation();
  let primary=0, backup=0, repair=0;
  const p=firstAvailableAiWorldProvider(
    {requestAiWorld:async()=>{++primary;throw new AiWorldProviderError('disabled');}},
    createVeniceAiWorldProvider({apiKey:'mock-only',fetch:async()=>{++backup;return reply();}}),
    {requestAiWorld:async()=>{++repair;return {};}},
  );
  await p.requestAiWorld(input);
  assert.ok(budget.repairHint('schema',{}));
  await p.requestAiWorld({...input,correction:true});
  assert.deepEqual([primary,backup,repair,budget.used()],[1,2,0,2]);
});
