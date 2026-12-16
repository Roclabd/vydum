import assert from 'node:assert/strict';
import { setImmediate, setTimeout } from 'node:timers/promises';
import { test } from 'node:test';
import { AiWorldQueueTimeout, createAiWorldQueue } from '../src/server/ai-world/queue.ts';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return {promise,resolve};
};
const phase = (wanted: AiWorldQueueTimeout['phase']) => (actual: unknown) =>
  actual instanceof AiWorldQueueTimeout && wanted === actual.phase;

test('one running, seven waiting, ninth rejected; canceled queued job does not run or reorder anyone', async () => {
  const queue=createAiWorldQueue<number>(8,100);
  const calls:number[]=[];
  const released=deferred<number>();
  const deadline=Date.now()+10_000;
  const controllers=Array.from({length:9},() => new AbortController());
  const put=(n:number) => queue.enqueue(deadline,controllers[n],async () => {
    calls.push(n);
    if(n===0) return released.promise;
    return n;
  });
  const pending=Array.from({length:8},(_,n)=>put(n));
  assert(pending.every(Boolean));
  assert.equal(put(8),undefined);
  await setImmediate();
  assert.deepEqual(calls,[0]);
  controllers[3].abort();
  assert.equal(await pending[3],undefined);
  const ninth=put(8);
  assert(ninth);
  released.resolve(0);
  assert.deepEqual(await Promise.all([...pending,ninth]),[0,1,2,undefined,4,5,6,7,8]);
  assert.deepEqual(calls,[0,1,2,4,5,6,7,8]);
});

test('queued deadline is counted from admission; expired job cannot contact the provider', async () => {
  const queue=createAiWorldQueue<string>(8,500);
  const hold=deferred<string>();
  const controller=new AbortController();
  const first=queue.enqueue(Date.now()+5_000,new AbortController(),()=>hold.promise);
  assert(first);
  await setImmediate();
  let sends=0;
  const queued=queue.enqueue(Date.now()+550,controller,async () => { sends++; return 'expired'; });
  assert(queued);
  await Promise.all([assert.rejects(queued,phase('waiting')),setTimeout(100)]);
  assert.equal(controller.signal.aborted,true);
  assert.equal(sends,0);
  hold.resolve('done');
  assert.equal(await first,'done');
});

test('a provider ignoring cancellation cannot hold the next job past the deadline or replace its result', async () => {
  const queue=createAiWorldQueue<string>(8,10);
  const stalled=deferred<string>();
  const started=deferred<void>();
  const controller=new AbortController();
  const first=queue.enqueue(Date.now()+250,controller,async () => {
    started.resolve();
    return stalled.promise;
  });
  assert(first);
  const failed=assert.rejects(first,phase('running'));
  await started.promise;
  const next=queue.enqueue(Date.now()+5_000,new AbortController(),async () => 'next');
  assert(next);
  await Promise.all([failed,setTimeout(300)]);
  assert.equal(controller.signal.aborted,true);
  assert.equal(await next,'next');
  stalled.resolve('late');
  await setImmediate();
  assert.equal(queue.hasRoom(),true);
});
