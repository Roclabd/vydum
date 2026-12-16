import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openPaidAiWorldBudget, veniceDailyLimit } from '../src/server/ai-world/paid-budget.ts';
import { AiWorldProviderError, type AiWorldRequest } from '../src/server/ai-world/provider.ts';
import { createVeniceAiWorldProvider } from '../src/server/ai-world/venice.ts';
import { firstAvailableAiWorldProvider } from '../src/server/ai-world/fallback.ts';

test('paid world attempts share their durable cap and reset on a new UTC day',()=>{
  const dir=mkdtempSync(join(tmpdir(),'vydum-budget-'));
  const file=join(dir,'cap.sqlite');
  const a=new DatabaseSync(file), b=new DatabaseSync(file);
  let day=new Date('2026-12-15T23:59:59Z');
  try {
    const p=openPaidAiWorldBudget(a,()=>day), q=openPaidAiWorldBudget(b,()=>day);
    assert.equal(p(0),false);
    assert.equal(p(1001),false);
    assert.equal(q(2),true);
    assert.equal(p(2),true);
    assert.equal(q(2),false);
    day=new Date('2026-12-16T00:00:00Z');
    assert.equal(p(2),true);
  } finally { a.close(); b.close(); rmSync(dir,{recursive:true,force:true}); }
});

const input = (): AiWorldRequest => ({ text:'Тестовая игра',system:'Только данные',schema:{type:'object'},signal:new AbortController().signal });

test('Venice configuration has a default and hard maximum of 1000; invalid overrides warn once',()=>{
  let warnings = 0;
  const normalize = (limit?: number | string) => veniceDailyLimit(limit,()=>{++warnings;});
  assert.equal(normalize(),1000);
  for (const limit of [0,1,35,300,1000]) {
    assert.equal(normalize(limit),limit);
    assert.equal(normalize(' '+limit+' '),limit);
  }
  assert.equal(warnings,0);
  for (const limit of [1001,-1,1.5,NaN,Infinity,'1001','-1','1.5','1e2','0x40','','   ','NaN']) {
    const before: number = warnings;
    assert.equal(normalize(limit),1000);
    assert.equal(warnings,before+1);
  }
});

test('mock Venice network failure spends the final durable attempt across SQLite reopen',async()=>{
  const day = new Date('2026-12-15T12:00:00Z');
  for (const limit of [300,1000]) {
    const dir = mkdtempSync(join(tmpdir(),'vydum-budget-limit-'));
    const file = join(dir,'cap.sqlite');
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(file);
      const take = openPaidAiWorldBudget(db,()=>day);
      db.exec('BEGIN');
      for (let i=1;i<limit;i++) assert.equal(take(limit),true,i.toString());
      db.exec('COMMIT');
      let dispatched = 0;
      const configured = (reserve: () => boolean) => createVeniceAiWorldProvider({
        apiKey:'mock-only',maxRequestsPerDay:limit,reserve,now:()=>day.valueOf(),
        fetch:async()=>{ ++dispatched; throw new Error('mock network failure'); },
      });
      await assert.rejects(configured(()=>take(limit)).requestAiWorld(input()),{code:'upstream',message:'upstream'});
      assert.equal(dispatched,1);
      assert.equal(db.prepare('SELECT attempts FROM ai_world_paid_daily').get()?.attempts,limit);
      db.close();
      db = undefined;

      db = new DatabaseSync(file);
      const afterRestart = openPaidAiWorldBudget(db,()=>day);
      await assert.rejects(configured(()=>afterRestart(limit)).requestAiWorld(input()),{code:'rate_limited'});
      assert.equal(dispatched,1);
      assert.equal(db.prepare('SELECT attempts FROM ai_world_paid_daily').get()?.attempts,limit);
    } finally { db?.close(); rmSync(file,{force:true}); rmdirSync(dir); }
  }
});

test('fallback routes a transport failure once and never calls backup for a valid primary result',async()=>{
  let tries=0;
  const backup={requestAiWorld:async()=>{tries++;return {fallback:true};}};
  const primary={requestAiWorld:async()=>({primary:true})};
  assert.deepEqual(await firstAvailableAiWorldProvider(primary,backup).requestAiWorld(input()),{primary:true});
  assert.equal(tries,0);
  const timedOut={requestAiWorld:async()=>{throw new AiWorldProviderError('timeout');}};
  assert.deepEqual(await firstAvailableAiWorldProvider(timedOut,backup).requestAiWorld(input()),{fallback:true});
  assert.equal(tries,1);
});
test('fallback does not dispatch after the parental deadline, or conceal an unexpected bug',async()=>{
  const controller=new AbortController(); controller.abort();
  let called=0;
  const backup={requestAiWorld:async()=>{called++;return {}; }};
  const primary={requestAiWorld:async()=>{throw new AiWorldProviderError('upstream');}};
  await assert.rejects(firstAvailableAiWorldProvider(primary,backup).requestAiWorld({...input(),signal:controller.signal}),
    (error: unknown)=>error instanceof AiWorldProviderError && error.code==='timeout');
  const bug={requestAiWorld:async()=>{throw new TypeError('not a provider response');}};
  await assert.rejects(firstAvailableAiWorldProvider(bug,backup).requestAiWorld(input()),TypeError);
  assert.equal(called,0);
});

test('a provider safety refusal never goes to the fallback',async()=>{
  for (const choice of [
    {finish_reason:'content_filter',message:{content:''}},
    {finish_reason:'stop',message:{refusal:'mock-only',content:''}},
  ]) {
    let calls=0;
    const primary=createVeniceAiWorldProvider({apiKey:'mock-only',fetch:async()=>Response.json({choices:[choice]})});
    const fallback={requestAiWorld:async()=>{calls++;return {};}};
    await assert.rejects(firstAvailableAiWorldProvider(primary,fallback).requestAiWorld(input()),
      (error:unknown)=>error instanceof AiWorldProviderError && error.code==='invalid' && error.noFallback);
    assert.equal(calls,0);
  }
});
