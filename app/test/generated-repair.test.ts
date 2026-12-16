import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { generateWithRepair } from '../src/server/generated-repair.ts';
import { compileGeneratedPlan, generatedPlanFitsIdea, GENERATED_PLAN_FORMAT } from '../src/shared/v6/generated-plan.ts';

const idea = 'Кот сможет заметить виновника только после изучения двух следов';
const valid = {
  role:'cat',
  objects:[{kind:'track',x:0,y:0},{kind:'track',x:2,y:0},{kind:'suspect',x:1,y:2}],
  rules:[
    {when:'track',if:[],then:[{add:'count',value:1},{become:'studied'}]},
    {when:'suspect',if:[{var:'count',gte:2}],then:[{become:'culprit'}]},
  ],
  goal:{kind:'culprit',atLeast:1},
};
const good = JSON.stringify(valid);
const wrong = JSON.stringify({ ...valid, role: 'dragon' }); // выигрыш есть, но не тот герой

function run(replies: Array<string | Error>, budget = 2, signal = new AbortController().signal, compactPlans = false) {
  const log: string[] = [];
  const requests: { text:string; format:string; signal:AbortSignal }[] = [];
  const result = generateWithRepair({
    idea, format: GENERATED_PLAN_FORMAT, signal,
    reserve() { log.push('reserve'); return budget-- > 0; },
    provider: {
      compactPlans,
      async complete(text, format, signal) {
        log.push('call');
        requests.push({text,format,signal});
        const reply = replies.shift();
        if (typeof reply !== 'string') throw reply;
        return reply;
      },
    },
    verify(raw, text) {
      log.push('verify');
      const compiled = compileGeneratedPlan(raw);
      return compiled && generatedPlanFitsIdea(compiled.plan,text) ? {ok:true,compiled} : {ok:false,stage:'intent'};
    },
  });
  return { log, requests, result };
}

test('первая доказанная победа не расходует второй запрос', async () => {
  const {result,log} = run([good]);
  const out = await result;
  assert.ok('compiled' in out && out.calls === 1);
  assert.deepEqual(log, ['reserve','call','verify']);
});

test('ремонт заново проверяет замысел и оба исхода, без пересылки неудачного ответа', async () => {
  const tooBig = JSON.stringify({...valid, extra:'ы'.repeat(6200)});
  for (const bad of ['не JSON', tooBig, JSON.stringify({...valid, extra:'нельзя'}), wrong]) {
    const {result,requests,log} = run([bad,good]);
    const out = await result;
    assert.ok('compiled' in out && out.calls === 2);
    assert.deepEqual(out.compiled.plan, valid);
    const [witness] = out.compiled.proof.witnesses;
    assert.equal(witness.blocked.length,2);
    assert.equal(witness.allowed.length,3);
    assert.deepEqual(log.filter(x=>x!=='verify'), ['reserve','call','reserve','call']);
    if (bad === tooBig) assert.equal(log.filter(x=>x==='verify').length,1);
    assert.equal(requests[0].format, GENERATED_PLAN_FORMAT);
    assert.ok(requests[1].format.startsWith(GENERATED_PLAN_FORMAT+'\n'));
    assert.ok(!requests[1].format.includes(bad));
    assert.equal(requests[0].text,idea);
    assert.equal(requests[1].text,idea);
    assert.equal(requests[1].signal,requests[0].signal);
    assert.equal(getEventListeners(requests[0].signal,'abort').length,0);
  }
});

test('второй чужой план не проходит, третьего вызова нет', async () => {
  const {result,log} = run([wrong,wrong,good]);
  assert.deepEqual(await result, {reason:'unverified',calls:2});
  assert.deepEqual(log, ['reserve','call','verify','reserve','call','verify']);
});

test('нет резерва: не вызываем модель; не приписываем ей несуществующий ремонт', async () => {
  const empty = run([good],0);
  assert.deepEqual(await empty.result, {reason:'limit',calls:0});
  assert.deepEqual(empty.log, ['reserve']);
  const partial = run(['{',good],1);
  assert.deepEqual(await partial.result, {reason:'unverified',calls:1});
  assert.deepEqual(partial.log, ['reserve','call','reserve']);
});

test('явное уточнение или ошибка провайдера не запускают новый запрос', async () => {
  assert.deepEqual(await run(['{"clarify":true}',good]).result, {reason:'unverified',calls:1});
  assert.deepEqual(await run([new Error('сбой'),good]).result, {reason:'unavailable',calls:1});
  assert.deepEqual(await run(['{',new Error('сбой'),good]).result, {reason:'unavailable',calls:2});
});

test('новый провайдер: неожиданный clarify ремонтируется один раз как неверный план', async () => {
  const {result,requests,log} = run(['{"clarify":true}',good],2,new AbortController().signal,true);
  const out = await result;
  assert.ok('compiled' in out && out.calls === 2);
  assert.deepEqual(log, ['reserve','call','verify','reserve','call','verify']);
  assert.ok(!requests[1].format.slice(GENERATED_PLAN_FORMAT.length).includes('{"clarify":true}'));
});

test('отмена до первого вызова и во время ремонта: игнорируем поздний ответ', async () => {
  const cancelled = run([good],2,AbortSignal.abort());
  assert.deepEqual(await cancelled.result, {reason:'unavailable',calls:0});
  assert.deepEqual(cancelled.log, []);
  const controller = new AbortController();
  let resolve!: (value:string)=>void;
  const late = new Promise<string>(done=>{ resolve=done; });
  let calls = 0, checks = 0;
  const out = await generateWithRepair({
    idea, format: GENERATED_PLAN_FORMAT, signal:controller.signal, reserve:()=>true,
    provider:{ async complete() {
      if (++calls === 1) return '{';
      controller.abort();
      return late;
    } },
    verify() { checks++; return {ok:true,compiled:valid}; },
  });
  assert.deepEqual(out,{reason:'unavailable',calls:2});
  resolve(good);
  await new Promise(done=>setImmediate(done));
  assert.equal(checks,0);
  assert.equal(getEventListeners(controller.signal,'abort').length,0);
});

test('ремонт: граница 15 секунд включительно, без резерва второго вызова после неё',async()=>{
  for (const [providerMs,verifyMs,repaired] of [[15_000,0,true],[15_001,0,false],[14_900,101,false]] as const) {
    let ms=0, reserves=0, calls=0;
    const reports:import('../src/server/generated-repair.ts').AttemptReport[]=[];
    const result=await generateWithRepair({
      idea:'private-idea-marker',format:'format',signal:new AbortController().signal,
      reserve:()=>{++reserves;return true;},now:()=>ms,onAttempt:r=>reports.push(r),
      provider:{async complete(){
        if (++calls===1) { ms+=providerMs;return 'null'; }
        return good;
      }},
      verify(raw) {
        if (raw===null) { ms+=verifyMs; return {ok:false,stage:'names'}; }
        return {ok:true,compiled:valid};
      },
    });
    assert.equal(result.calls,repaired?2:1);
    assert.equal(reserves,result.calls);
    assert.equal(calls,result.calls);
    assert.equal(reports[0].stage,'names');
    assert.equal(reports[0].modelMs,providerMs);
    assert.equal(reports[0].verifyMs,verifyMs);
    assert.equal(reports[0].repair,repaired?'eligible':'skipped_slow');
    if (repaired) {
      assert.equal(reports[1].run,reports[0].run);
      assert.equal(reports[1].attempt,2);
      assert.equal(reports[1].stage,'accepted');
    }
    assert.doesNotMatch(JSON.stringify(reports),/private-idea-marker|"role"|"objects"|"rules"/);
  }
});

test('этапы диагностики: невалидный JSON, провайдер и обрыв второй попытки логируются без содержимого',async()=>{
  const controller=new AbortController();
  const reports:import('../src/server/generated-repair.ts').AttemptReport[]=[];
  let calls=0;
  const result=await generateWithRepair({
    idea:'private-idea-marker',format:'format',signal:controller.signal,
    reserve:()=>true,onAttempt:r=>reports.push(r),
    provider:{async complete(){
      if (++calls===1) return 'private-answer-marker: not JSON';
      controller.abort(new DOMException('private-reason-marker','TimeoutError'));
      return 'private-late-marker';
    }},
    verify(){ throw Error('Must not verify invalid JSON or a late answer'); },
  });
  assert.deepEqual(result,{reason:'unavailable',calls:2});
  assert.deepEqual(reports.map(r=>r.stage),['json','deadline']);
  assert.doesNotMatch(JSON.stringify(reports),/private-/);
  const transport:import('../src/server/generated-repair.ts').AttemptReport[]=[];
  await generateWithRepair({
    idea:'test',format:'format',signal:new AbortController().signal,reserve:()=>true,onAttempt:r=>transport.push(r),
    provider:{async complete(){throw Error('private-provider-marker');}},
    verify(){ throw Error('Must not verify provider failure'); },
  });
  assert.equal(transport[0].stage,'provider_error');
  assert.doesNotMatch(JSON.stringify(transport),/private-/);
});

test('медленный, но верный первый ответ принимается: порог касается только ремонта',async()=>{
  let ms=0, reserves=0;
  const reports:import('../src/server/generated-repair.ts').AttemptReport[]=[];
  const result=await generateWithRepair({
    idea:'test',format:'format',signal:new AbortController().signal,
    reserve:()=>{++reserves;return true;},now:()=>ms,onAttempt:r=>reports.push(r),
    provider:{async complete(){ms=25_000;return good;}},
    verify(){return {ok:true,compiled:valid};},
  });
  assert.ok('compiled' in result && result.calls===1);
  assert.equal(reserves,1);
  assert.equal(reports[0].stage,'accepted');
  assert.equal(reports[0].repair,'not_needed');
});
