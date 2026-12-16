import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request, type ServerResponse } from 'node:http';
import { setImmediate } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { firstAvailableAiWorldProvider } from '../src/server/ai-world/fallback.ts';
import { createAiWorldProvider } from '../src/server/ai-world/provider.ts';
import { createVeniceAiWorldProvider } from '../src/server/ai-world/venice.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';

const idea = 'Лис толкает ящик в жёлтую зону';
const good = {
  title:'Ящик в зоне', goal:'Толкни ящик в жёлтую зону', hero:{name:'лис',emoji:'🦊'},
  things:[{id:'box',name:'ящик',emoji:'📦',count:1,body:'push'}],
  zones:[{id:'yellow',name:'жёлтая зона',emoji:'🟨',size:2}], forms:[],
  rules:[{event:'thing_on_zone',thing:'box',zone:'yellow',if:[],then:[{act:'win',name:'',to:'',n:0}],say:'Ящик на месте!'}],
  main:0,
};
const bad = { ...good, rules:good.rules.map(r=>({ ...r,zone:'unknown' })) };
const answer = (plan: object) => Response.json({
  choices:[{finish_reason:'stop',message:{content:JSON.stringify(plan)}}],
});
const upstream = () => new Response(null,{status:503});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done=>{ resolve = done; });
  return { promise, resolve };
}

async function fixture(t: TestContext) {
  const firstStarted = deferred<AbortSignal>();
  const firstReply = deferred<Response>();
  const calls = { primary:0, fallback:0, reserved:0 };
  const primary = createVeniceAiWorldProvider({apiKey:'mock-only',reserve:()=>{ ++calls.reserved; return true; },
    fetch:async (_url, init)=>{
      if (++calls.primary === 1) {
        assert.ok(init?.signal);
        firstStarted.resolve(init.signal);
        return firstReply.promise; // deliberately ignores abort
      }
      return answer(good);
    }});
  const fallback = createAiWorldProvider({apiKey:'mock-only',fetch:async()=>{
    ++calls.fallback;
    return answer(good);
  }});
  const store = openStore(':memory:');
  const app = createApp({store,origin:'http://127.0.0.1',dist:'dist',aiWorldEnabled:true,
    aiWorldProvider:firstAvailableAiWorldProvider(primary,fallback)});
  const serving = new Map<string, ((res: ServerResponse) => void)[]>();
  app.prependListener('request',(req,res)=>{
    const key = req.headers['idempotency-key'];
    if (typeof key !== 'string') return;
    const queue = serving.get(key);
    const arrived = queue?.shift();
    if (queue?.length === 0) serving.delete(key);
    if (arrived) req.once('end',()=>{ void setImmediate().then(()=>arrived(res)); });
  });
  const listening = once(app,'listening');
  app.listen(0,'127.0.0.1');
  await listening;
  const address = app.address();
  assert.ok(address && typeof address !== 'string');
  const {port} = address;
  t.after(async ()=>{
    firstReply.resolve(upstream());
    app.closeAllConnections();
    await new Promise<void>(resolve=>app.close(()=>resolve()));
    store.close();
  });
  function send(path: string, cookie = '', body?:object, key: string = randomUUID(), observeArrival = false) {
    const controller = new AbortController();
    const arrived = deferred<ServerResponse>();
    if (observeArrival) {
      const queued = serving.get(key) ?? [];
      serving.set(key,queued);
      queued.push(arrived.resolve);
    }
    const done = new Promise<{status:number;cookie:string;data:unknown}>((resolve,reject)=>{
      const req = request({hostname:'127.0.0.1',port,path:'/api'+path,method:body?'POST':'GET',
        headers:{Host:'127.0.0.1',Origin:'http://127.0.0.1',Cookie:cookie,'Content-Type':'application/json','Idempotency-Key':key},
        signal:controller.signal},res=>{
        const parts: Buffer[] = [];
        res.on('data',part=>parts.push(part));
        res.on('error',reject);
        res.on('end',()=>resolve({status:res.statusCode!,cookie:res.headers['set-cookie']?.[0]?.split(';')[0] ?? '',
          data:JSON.parse(Buffer.concat(parts).toString())}));
      });
      req.on('error',reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
    return { done, arrived:arrived.promise, cancel:()=>controller.abort() };
  }
  async function login(nickname: string) {
    const {status,cookie} = await send('/session','',{nickname}).done;
    assert.equal(status,201);
    assert.ok(cookie);
    return cookie;
  }
  async function drafts(cookie: string) {
    const result = await send('/ai-worlds',cookie).done;
    assert.equal(result.status,200);
    const entries = (result.data as {drafts:unknown[]}).drafts;
    assert.ok(Array.isArray(entries));
    return entries.length;
  }
  const generate = (cookie: string, key?:string, text = idea) => send('/ai-worlds',cookie,{text},key,true);
  return { calls, firstStarted, firstReply, login, drafts, generate };
}

type Submission = ReturnType<Awaited<ReturnType<typeof fixture>>['generate']>;
async function disconnect(submission: Submission) {
  const serverResponse = await submission.arrived;
  const closed = once(serverResponse,'close');
  const canceled = assert.rejects(submission.done,{name:'AbortError'});
  submission.cancel();
  await Promise.all([closed,canceled]);
}

test('no waiters: cancel primary, suppress fallback, correction and writes; same operation may reconnect', {timeout: 5000}, async t=>{
  for (const lateReply of [upstream(),answer(bad),answer(good)]) {
    const f = await fixture(t);
    const owner = await f.login('Лунный Кот 7');
    const key = randomUUID();
    const gone = f.generate(owner,key);
    const primarySignal = await f.firstStarted.promise;
    await disconnect(gone);
    assert.ok(primarySignal.aborted);
    f.firstReply.resolve(lateReply);
    assert.equal(await f.drafts(owner),0);
    assert.deepEqual(f.calls,{primary:1,fallback:0,reserved:1});
    const retry = await f.generate(owner,key).done;
    assert.equal(retry.status,201,JSON.stringify(retry.data));
    assert.equal(await f.drafts(owner),1);
    assert.deepEqual(f.calls,{primary:2,fallback:0,reserved:2});
  }
});

test('one waiter in another profile: disconnecting the leader does not cancel shared fallback', {timeout: 5000}, async t=>{
  const f = await fixture(t);
  const a = await f.login('Лунный Кот 7'), b = await f.login('Ясный Лисёнок 8');
  const first = f.generate(a);
  const primarySignal = await f.firstStarted.promise;
  const second = f.generate(b);
  await second.arrived;
  await disconnect(first);
  assert.equal(primarySignal.aborted,false);
  f.firstReply.resolve(upstream());
  const kept = await second.done;
  assert.equal(kept.status,201,JSON.stringify(kept.data));
  assert.deepEqual(f.calls,{primary:1,fallback:1,reserved:1});
  assert.equal(await f.drafts(a),0);
  assert.equal(await f.drafts(b),1);
});

test('same idempotency key tracks both HTTP waiters and keeps conflicts while one remains', {timeout: 5000}, async t=>{
  const f = await fixture(t);
  const a = await f.login('Лунный Кот 7');
  const key = randomUUID();
  const first = f.generate(a,key);
  const primarySignal = await f.firstStarted.promise;
  const second = f.generate(a,key);
  await second.arrived;
  await disconnect(first);
  assert.equal(primarySignal.aborted,false);
  const conflict = await f.generate(a,key,'Кот открывает башню').done;
  assert.equal(conflict.status,409);
  f.firstReply.resolve(upstream());
  const kept = await second.done;
  assert.equal(kept.status,201,JSON.stringify(kept.data));
  const replay = await f.generate(a,key).done;
  assert.equal(replay.status,200);
  assert.deepEqual(replay.data,kept.data);
  assert.equal(await f.drafts(a),1);
  assert.deepEqual(f.calls,{primary:1,fallback:1,reserved:1});
});
