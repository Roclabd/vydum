import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request, type ServerResponse } from 'node:http';
import { setImmediate } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { createVeniceAiWorldProvider } from '../src/server/ai-world/venice.ts';
import type { AiWorldProvider } from '../src/server/ai-world/routes.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';

const idea = 'Заяц собирает три яблока и печёт пирог';
const newRule = 'Пусть пирог будет готов после двух яблок';
const plan = {
  title:'Заяц печёт пирог', goal:'Три яблока в пирог', hero:{name:'заяц',emoji:'🐇'},
  things:[{id:'apple',name:'яблоко',emoji:'🍎',count:3,body:'item'},{id:'basket',name:'корзина',emoji:'🧺',count:1,body:'solid'}],
  zones:[], forms:[{id:'pie',name:'пирог',emoji:'🥧',body:'item'}],
  rules:[
    {event:'touch',thing:'apple',zone:'',if:[],then:[{act:'add',name:'apples',to:'',n:1},{act:'remove_it',name:'',to:'',n:0}],say:'Яблоко в корзине'},
    {event:'after_move',thing:'',zone:'',if:[{check:'counter',name:'apples',op:'>=',n:3}],then:[{act:'turn_all',name:'basket',to:'pie',n:0}],say:'Пирог готов'},
    {event:'touch',thing:'pie',zone:'',if:[],then:[{act:'win',name:'',to:'',n:0}],say:'Готово'},
  ], main:1,
};
const envelope = (data: object) => Response.json({
  choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}],
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
type Json = {id?: string; parentId?: string; turn?: number; drafts?: {id:string}[]; error?: string; message?: string};

async function fixture(t: TestContext, aiWorldProvider: AiWorldProvider) {
  const store = openStore(':memory:');
  const app = createApp({store,origin:'http://127.0.0.1',dist:'dist',aiWorldEnabled:true,aiWorldProvider});
  const arrivals = new Map<string,(res: ServerResponse)=>void>();
  app.prependListener('request',(req,res) => {
    const key = req.headers['idempotency-key'];
    if (typeof key !== 'string') return;
    const arrived = arrivals.get(key);
    if (arrived) {
      arrivals.delete(key);
      req.once('end', () => { void setImmediate().then(() => arrived(res)); });
    }
  });
  const listening = once(app,'listening');
  app.listen(0,'127.0.0.1');
  await listening;
  const address = app.address();
  assert(address && typeof address !== 'string');
  const {port} = address;
  t.after(async () => {
    app.closeAllConnections();
    await new Promise<void>(resolve => app.close(() => resolve()));
    store.close();
  });
  function send(path: string, cookie='', body?: object, key:string=randomUUID()) {
    const controller = new AbortController();
    const arrived = deferred<ServerResponse>();
    arrivals.set(key,arrived.resolve);
    const done = new Promise<{status:number;cookie:string;data:Json}>((resolve,reject) => {
      const req = request({hostname:'127.0.0.1',port,path:'/api'+path,method:body?'POST':'GET',
        headers:{Host:'127.0.0.1',Origin:'http://127.0.0.1',Cookie:cookie,'Content-Type':'application/json','Idempotency-Key':key},
        signal:controller.signal},res => {
        const parts: Buffer[] = [];
        res.on('data',part => parts.push(part));
        res.on('error',reject);
        res.on('end',() => resolve({status:res.statusCode!,cookie:res.headers['set-cookie']?.[0]?.split(';')[0] ?? '',
          data:JSON.parse(Buffer.concat(parts).toString()) as Json}));
      });
      req.on('error',reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
    return { done, arrived:arrived.promise, cancel:()=>controller.abort() };
  }
  async function login(nickname: string) {
    const x = await send('/session','',{nickname}).done;
    assert.equal(x.status,201,JSON.stringify(x.data));
    assert(x.cookie);
    return x.cookie;
  }
  function generate(cookie:string, text=idea, key?:string) { return send('/ai-worlds',cookie,{text},key); }
  return {send,login,generate};
}

test('one owner, concurrent different UUIDs: one paid reservation, one draft, both durable receipts', {timeout:8_000}, async t=>{
  const started=deferred<AbortSignal>(), finish=deferred<Response>();
  let reservations=0, outgoing=0;
  const server=await fixture(t,createVeniceAiWorldProvider({apiKey:'mock-only',reserve:()=>{ reservations++; return true; },
    fetch:async (_url,init)=>{
      outgoing++;
      started.resolve(init!.signal!);
      return finish.promise;
    }}));
  const owner=await server.login('Лунный Кот 7'), another=await server.login('Ясный Лисёнок 8');
  const firstKey=randomUUID(), secondKey=randomUUID();
  const first=server.generate(owner,idea,firstKey);
  const signal=await started.promise;
  const alias=server.generate(owner,idea,secondKey);
  const sibling=server.generate(another);
  await Promise.all([alias.arrived,sibling.arrived]);
  const distinct=await server.generate(owner,'Заяц печёт яблочный пирог').done;
  assert.equal(distinct.status,429);
  assert.match(distinct.data.message ?? '',/Твоя идея осталась/);
  const changed=await server.generate(owner,'Заяц печёт яблочный пирог',secondKey).done;
  assert.equal(changed.status,409);
  const before=await first.arrived;
  const closed=once(before,'close'), cancellation=assert.rejects(first.done,{name:'AbortError'});
  first.cancel();
  await Promise.all([closed,cancellation]);
  assert.equal(signal.aborted,false);
  finish.resolve(envelope(plan));
  const [ours,theirs]=await Promise.all([alias.done,sibling.done]);
  assert.equal(ours.status,201,JSON.stringify(ours.data));
  assert.equal(theirs.status,201,JSON.stringify(theirs.data));
  assert.notEqual(ours.data.id,theirs.data.id);
  for (const key of [firstKey,secondKey]) {
    const retry=await server.generate(owner,idea,key).done;
    assert.equal(retry.status,200);
    assert.deepEqual(retry.data,ours.data);
    const changed=await server.generate(owner,'Заяц печёт яблочный пирог',key).done;
    assert.equal(changed.status,409);
  }
  assert.deepEqual((await server.send('/ai-worlds',owner).done).data.drafts?.map(d=>d.id),[ours.data.id]);
  assert.equal(outgoing,1);
  assert.equal(reservations,1);
});

test('one slot covers create and edit; concurrent duplicate edits keep one child ID and correct turn', {timeout:8_000}, async t=>{
  const started=deferred<void>(), finish=deferred<void>();
  let outgoing=0;
  const server=await fixture(t,{requestAiWorld:async input=>{
    ++outgoing;
    if(input.text!==newRule) return plan;
    started.resolve();
    await finish.promise;
    const edit=structuredClone(plan);
    edit.goal='Пирог после двух яблок';
    edit.rules[1].if[0].n=2;
    return edit;
  }});
  const owner=await server.login('Лунный Кот 7');
  const start=await server.generate(owner).done;
  assert.equal(start.status,201,JSON.stringify(start.data));
  const route='/ai-worlds/'+start.data.id+'/edit';
  const firstKey=randomUUID(), secondKey=randomUUID(), payload={text:newRule,turn:0};
  const first=server.send(route,owner,payload,firstKey);
  await started.promise;
  const alias=server.send(route,owner,payload,secondKey);
  await alias.arrived;
  assert.equal((await server.generate(owner).done).status,429);
  assert.equal((await server.generate(owner,idea,secondKey).done).status,409);
  finish.resolve();
  const [a,b]=await Promise.all([first.done,alias.done]);
  assert.deepEqual([a.status,b.status].sort(),[200,201]);
  assert(a.data.id);
  assert.equal(a.data.id,b.data.id);
  assert.equal(a.data.parentId,start.data.id);
  assert.equal((await server.send(route,owner,{...payload,turn:1},secondKey).done).status,409);
  assert.equal((await server.send(route,owner,{ text:'Пирог будет готов после одного яблока',turn:0 },secondKey).done).status,409);
  assert.equal((await server.send(route,owner,payload,secondKey).done).data.id,a.data.id);
  assert.equal((await server.send('/ai-worlds',owner).done).data.drafts?.length,2);
  assert.equal(outgoing,2);
});

test('HTTP FIFO admits eight distinct worlds; a shared wait stays in place and the canceled slot is freed', {timeout:12_000}, async t=>{
  const entered=deferred<void>(), finish=deferred<void>();
  const calls:string[]=[];
  let active=0, maximum=0;
  const server=await fixture(t,{requestAiWorld:async ({text})=>{
    ++active;
    maximum=Math.max(maximum,active);
    calls.push(text);
    try {
      if(calls.length===1) { entered.resolve(); await finish.promise; }
      await setImmediate();
      return plan;
    } finally { --active; }
  }});
  const owners:string[]=[];
  for(let i=1;i<=10;i++) owners.push(await server.login('Лунный Кот '+i));
  const concepts=Array.from({length:9},(_,i)=>idea+'. Вариант '+(i+1)+'.');
  const jobs=[server.generate(owners[0],concepts[0])];
  await entered.promise;
  for(let i=1;i<8;i++){
    const queued=server.generate(owners[i],concepts[i]);
    jobs.push(queued);
    await queued.arrived;
  }
  const extraKey=randomUUID(), rejected=await server.generate(owners[8],concepts[8],extraKey).done;
  assert.equal(rejected.status,429);
  assert.match(rejected.data.message ?? '',/Твоя идея осталась/);
  const sharing=server.generate(owners[9],concepts[1]);
  await sharing.arrived;
  const res=await jobs[2].arrived;
  const closed=once(res,'close'), cancelled=assert.rejects(jobs[2].done,{name:'AbortError'});
  jobs[2].cancel();
  await Promise.all([closed,cancelled]);
  const replacement=server.generate(owners[8],concepts[8],extraKey);
  await replacement.arrived;
  assert.deepEqual(calls,[concepts[0]]);
  finish.resolve();
  const results=await Promise.all([...jobs.filter((_,i)=>i!==2).map(j=>j.done),replacement.done,sharing.done]);
  assert.equal(results.length,9);
  for (const result of results) assert.equal(result.status,201,JSON.stringify(result.data));
  assert.equal(new Set(results.map(r=>r.data.id)).size,9);
  assert.deepEqual(calls,concepts.filter((_,i)=>i!==2));
  assert.equal(maximum,1);
  assert.deepEqual((await server.send('/ai-worlds',owners[2]).done).data.drafts,[]);
});
