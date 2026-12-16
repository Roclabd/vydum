import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { firstAvailableAiWorldProvider } from '../src/server/ai-world/fallback.ts';
import { AiWorldProviderError, createAiWorldProvider } from '../src/server/ai-world/provider.ts';
import { createVeniceAiWorldProvider, veniceCreateTimeoutMs } from '../src/server/ai-world/venice.ts';

const idea={text:'Собери звёзды',system:'Верни игру.',schema:{type:'object'}};
const response=(answer:string)=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({answer})}}]});

test('the first bounded Venice pass can finish after five seconds, without a second request', async () => {
  let calls=0;
  const primary=createVeniceAiWorldProvider({apiKey:'mock-only',timeoutMs:veniceCreateTimeoutMs,fetch:async(_url,init)=>{
    ++calls;
    await sleep(5_000,undefined,{signal:init?.signal ?? undefined});
    return response('primary');
  }});
  const provider=firstAvailableAiWorldProvider(primary,{requestAiWorld:async()=>{++calls;return {answer:'backup'};}});
  assert.deepEqual(await provider.requestAiWorld({...idea,signal:AbortSignal.timeout(9_300)}),{answer:'primary'});
  assert.equal(calls,1);
});

test('a fast upstream failure still uses the backup immediately; a provider refusal does not', async () => {
  for(const refuse of [false,true]){
    const calls:string[]=[];
    const provider=firstAvailableAiWorldProvider(createVeniceAiWorldProvider({apiKey:'mock-only',fetch:async()=>{
      calls.push('primary');
      return refuse ? Response.json({choices:[{finish_reason:'content_filter',message:{refusal:'mock'}}]}) : new Response(null,{status:503});
    }}),createAiWorldProvider({apiKey:'mock-only',fetch:async()=>{calls.push('backup');return response('backup');}}));
    const reply=provider.requestAiWorld({...idea,signal:AbortSignal.timeout(800)});
    if(refuse)assert.deepEqual(await reply.then(()=>null,(error:AiWorldProviderError)=>[error.code,error.noFallback]),['invalid',true]);
    else assert.deepEqual(await reply,{answer:'backup'});
    assert.deepEqual(calls,refuse?['primary']:['primary','backup']);
  }
});

test('both providers can time out; an earlier caller deadline cancels the backup without another attempt', async () => {
  const hanging=(tag:string,calls:string[])=>async (_url:URL|string|Request,init?:RequestInit)=>{
    calls.push(tag);
    await sleep(10_000,undefined,{signal:init?.signal ?? undefined});
    return response(tag);
  };
  for(const callerCancels of [false,true]){
    const calls:string[]=[];
    const caller=new AbortController();
    const primary=createVeniceAiWorldProvider({apiKey:'mock-only',timeoutMs:30,fetch:hanging('primary',calls)});
    const backup=createAiWorldProvider({apiKey:'mock-only',timeoutMs:callerCancels?500:100,fetch:async(...args)=>{
      if(callerCancels)setTimeout(()=>caller.abort(),10);
      return hanging('backup',calls)(...args);
    }});
    const provider=firstAvailableAiWorldProvider(primary,backup);
    await assert.rejects(provider.requestAiWorld({...idea,signal:caller.signal}),{code:'timeout'});
    assert.deepEqual(calls,['primary','backup']);
    assert.equal(caller.signal.aborted,callerCancels);
  }
});
