import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { firstAvailableAiWorldProvider } from '../src/server/ai-world/fallback.ts';
import { aiWorldProviderSchema } from '../src/server/ai-world/hero-label.ts';
import { aiWorldSystemPrompt } from '../src/server/ai-world/plan.ts';
import { createAiWorldProvider, type AiWorldRequest } from '../src/server/ai-world/provider.ts';
import { aiWorldCollectLightHint } from '../src/server/ai-world/semantics.ts';
import { createVeniceAiWorldProvider } from '../src/server/ai-world/venice.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { compile, play, solve } from '../src/shared/ai-world/engine.ts';

const budget = 8_000;
const text = 'Собери две батарейки, и маяк сам включится. Потом коснись флажка, чтобы выиграть.';
const system = aiWorldSystemPrompt + aiWorldCollectLightHint(text);
const schema = aiWorldProviderSchema(text,false);
const request = () => ({text,system,schema,signal:new AbortController().signal});
const response = (out: object, finish_reason = 'stop') => Response.json({
  choices:[{finish_reason,message:{content:JSON.stringify(out)}}],
  usage:{total_tokens:1140},
});
type Wire = {body:string; max_completion_tokens:number; messages:unknown; response_format:{json_schema:{schema:object}}};
function wire(init:RequestInit|undefined):Wire {
  assert.equal(typeof init?.body,'string');
  const body=String(init?.body);
  return {...JSON.parse(body),body};
}
const charge = (row:Wire) => Math.ceil(Buffer.byteLength(row.body)/2)+row.max_completion_tokens;

test('a full game request can fit a fresh minute without changing the instructions or schema',async()=>{
  const seen:Wire[]=[];
  const provider=createAiWorldProvider({apiKey:'mock-only',tokensPerMinute:budget,fitCompletionToMinuteBudget:true,fetch:async(_url,init)=>{
    seen.push(wire(init));return response({fixture:true});
  }});
  assert.deepEqual(await provider.requestAiWorld(request()),{fixture:true});
  const short={...request(),text:'Кот и мышь',system:'Верни JSON',schema:{type:'object'}};
  assert.deepEqual(await provider.requestAiWorld(short),{fixture:true});
  assert.equal(seen.length,2);
  assert(seen[0].max_completion_tokens >= 1500 && seen[0].max_completion_tokens < 3000);
  assert.equal(charge(seen[0]),budget);
  assert.deepEqual(seen[0].messages,[{role:'system',content:system},{role:'user',content:text}]);
  assert.deepEqual(seen[0].response_format.json_schema.schema,schema);
  assert.equal(seen[1].max_completion_tokens,3000);
  assert(charge(seen[1])<=budget);
});

test('a request with too little completion capacity is not waiting for a minute and spends no attempt',async()=>{
  let sends=0,admitted=0;
  const provider=createAiWorldProvider({apiKey:'mock-only',tokensPerMinute:budget,fitCompletionToMinuteBudget:true,fetch:async()=>{
    sends++;return response({});
  }});
  const claim=()=>{admitted++;return true;};
  await assert.rejects(provider.requestAiWorld({...request(),system:'а'.repeat(7_500),admitAttempt:claim}),actual=>{
    assert.equal((actual as {code?:string;retryAfterSeconds?:number}).code,'request-budget');
    assert.equal((actual as {retryAfterSeconds?:number}).retryAfterSeconds,undefined);
    return true;
  });
  assert.equal(sends,0);assert.equal(admitted,0);
  await provider.requestAiWorld({...request(),admitAttempt:claim});
  assert.equal(sends,1);assert.equal(admitted,1);
});

test('already-used allowance never shrinks the next completion; retain normal upstream Retry-After',async()=>{
  let now=100_000,sends=0;
  const provider=createAiWorldProvider({apiKey:'mock-only',tokensPerMinute:budget,fitCompletionToMinuteBudget:true,now:()=>now,fetch:async(_url,init)=>{
    assert.equal(charge(wire(init)),budget);
    sends++;
    return sends===2 ? new Response(null,{status:429,headers:{'Retry-After':'11'}}) : response({});
  }});
  await provider.requestAiWorld(request());
  await assert.rejects(provider.requestAiWorld(request()),{code:'rate_limited',retryAfterSeconds:60});
  assert.equal(sends,1);
  now+=60_000;
  await assert.rejects(provider.requestAiWorld(request()),{code:'rate_limited',retryAfterSeconds:11});
  now+=5_000;
  await assert.rejects(provider.requestAiWorld(request()),{code:'rate_limited',retryAfterSeconds:6});
  assert.equal(sends,2);
  now+=6_000;
  await assert.rejects(provider.requestAiWorld(request()),{code:'rate_limited',retryAfterSeconds:49});
  now+=49_000;
  await provider.requestAiWorld(request());
  assert.equal(sends,3);
});

test('direct adapter callers and Venice caps remain unchanged outside the Groq opt-in',async()=>{
  let actual=0;
  const plain=createAiWorldProvider({apiKey:'mock-only',fetch:async(_url,init)=>{
    actual=wire(init).max_completion_tokens;
    return response({});
  }});
  await plain.requestAiWorld(request());assert.equal(actual,3000);
  const old=createAiWorldProvider({apiKey:'mock-only',tokensPerMinute:budget,fetch:async()=>{throw Error('must preflight');}});
  await assert.rejects(old.requestAiWorld(request()),{code:'rate_limited'});
  const venice=createVeniceAiWorldProvider({apiKey:'mock-only',maxCompletionTokens:2400,fetch:async(_url,init)=>{
    actual=wire(init).max_completion_tokens;return response({});
  }});
  await venice.requestAiWorld(request());assert.equal(actual,2400);
});

const action=(act:string,name='',to={name:'',emoji:'',body:''})=>({act,name,to,n:0});
const plan = {
  title:'Маяк зовёт к флажку',goal:'Возьми две батарейки, включи маяк и дойди до флажка.',hero:{name:'лисёнок',emoji:'🦊'},
  things:[{id:'battery',name:'батарейка',emoji:'🔋',count:2,body:'item'},{id:'beacon',name:'маяк',emoji:'🗼',count:1,body:'item'},
    {id:'flag',name:'флажок',emoji:'🚩',count:1,body:'item'}],zones:[],main:1,
  rules:[
    {event:'touch',thing:'battery',zone:'',if:[],then:[action('remove_it')],say:'Батарейка в руке'},
    {event:'after_move',thing:'',zone:'',if:[{check:'none_left',name:'battery',op:'==',n:0}],
      then:[action('turn_all','beacon',{name:'маяк горит',emoji:'💡',body:'item'})],say:'Маяк включился'},
    {event:'touch',thing:'flag',zone:'',if:[{check:'some_left',name:'маяк горит',op:'==',n:0}],then:[action('win')],say:'Ура, свет у флажка!'},
  ],
};

test('real HTTP fallback sends the substantial plan, preserves scoped guards, and never accepts a truncated reply',async t=>{
  for(const mode of ['complete','truncated','too-large'] as const)await t.test(mode,async t=>{
    let primary=0,backup=0;
    const diagnostics:string[]=[];
    const groq=createAiWorldProvider({apiKey:'mock-only',tokensPerMinute:budget,fitCompletionToMinuteBudget:true,fetch:async(_url,init)=>{
      backup++;
      assert.equal(charge(wire(init)),budget);
      if(mode==='truncated')return Response.json({choices:[{finish_reason:'length',message:{content:JSON.stringify(plan).slice(0,-1)}}]});
      return response(plan);
    }});
    const v=createVeniceAiWorldProvider({apiKey:'mock-only',fetch:async()=>{primary++;return new Response(null,{status:503});}});
    const composed=firstAvailableAiWorldProvider(v,groq);
    const provider=mode==='too-large'?{requestAiWorld:(input:AiWorldRequest)=>composed.requestAiWorld({
      ...input,system:'а'.repeat(7_500),
    })}:composed;
    const portHolder=createServer();
    await new Promise<void>(ok=>portHolder.listen(0,'127.0.0.1',ok));
    const addr=portHolder.address();assert(addr&&typeof addr==='object');
    const {port}=addr,origin='http://127.0.0.1:'+port;
    await new Promise<void>(ok=>portHolder.close(()=>ok()));
    const store=openStore(':memory:');
    const server=createApp({store,origin,dist:'dist',aiWorldEnabled:true,aiWorldProvider:provider,aiWorldObserve:row=>{
      if(row.detail)diagnostics.push(row.detail);
    }});
    t.after(async()=>{server.closeAllConnections();await new Promise<void>(ok=>server.close(()=>ok()));store.close();});
    await new Promise<void>((ok,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',ok);});
    const post=(route:string,data:object,cookie='')=>fetch(origin+'/api/'+route,{
      method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify(data),
    });
    const login=await post('session',{nickname:'Лунный Кот 7'});assert.equal(login.status,201);
    const cookie=login.headers.get('set-cookie')?.split(';')[0];assert(cookie);
    const result=await post('ai-worlds',{text},cookie);
    const data=await result.json();
    assert.equal(primary,1);assert.equal(backup,mode==='too-large'?0:1);
    if(mode==='truncated'){
      assert.equal(result.status,422);assert.equal(data.error,'ai_world_unverified');assert(!data.id);return;
    }
    if(mode==='too-large'){
      assert.equal(result.status,503);assert.equal(data.error,'ai_world_provider_budget');assert(!data.id);
      assert(diagnostics.includes('request-budget'));return;
    }
    assert.equal(result.status,201,JSON.stringify(data));
    const game=compile(data.world);assert(!('err' in game));
    const trace=solve(game);assert(trace);
    const before=play(game,trace.slice(0,-1)),after=play(game,trace);
    const position=game.start.obj.find(([id])=>id==='beacon')?.[1];assert.equal(typeof position,'number');
    assert.equal(before.end,'');assert.equal(after.end,'win');
    assert(after.obj.some(([id,tile])=>tile===position&&game.world.kinds[id].name==='маяк горит'));
  });
});
