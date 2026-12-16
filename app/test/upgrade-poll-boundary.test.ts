import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { ApiError } from '../src/client/api.ts';
import { pollUpgrade } from '../src/client/v6/upgrade-poll.ts';

// MockTimers alone doesn't advance performance.now or AbortSignal.timeout.
// Drive both from the same clock, including the parent signal and final HTTP read.
function clock(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  t.mock.method(performance, 'now', () => Date.now());
  t.mock.method(AbortSignal, 'timeout', (ms: number) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), ms);
    return controller.signal;
  });
  return async (ms: number) => {
    await flush();
    t.mock.timers.tick(ms);
    await flush();
  };
}

const cutoff = 120_000;
const interval = 2_500;

// Under a fake clock a missing settlement would otherwise hang a failing test.
const settled = <T>(result: Promise<T>) => Promise.race([result, flush()]);

async function atCutoff(t: TestContext, lastRead: (signal: AbortSignal) => Promise<string>) {
  const tick = clock(t);
  const parent = new AbortController();
  const starts: number[] = [];
  const result = pollUpgrade(async signal => {
    starts.push(performance.now());
    if (performance.now() < cutoff) return 'pending';
    signal.throwIfAborted();
    return lastRead(signal);
  }, r => r === 'pending', () => true, parent.signal);
  // A regression may reject before the test has advanced to the assertion.
  result.catch(() => {});
  for (let time = 0; time < cutoff; time += interval) await tick(interval);
  assert.deepEqual(starts, Array.from({ length: 49 }, (_, i) => i * interval));
  return { tick, parent, result, starts };
}

test('rules: a previous read that resolves at exactly 120 s already has the answer', async t => {
  const tick = clock(t);
  let reads = 0;
  const result = pollUpgrade(async () => {
    reads++;
    if (performance.now() < cutoff - interval) return 'pending';
    t.mock.timers.setTime(cutoff); // reply wins the race against its timeout
    return 'ready';
  }, r => r === 'pending', () => false, new AbortController().signal);
  result.catch(() => {});
  for (let time = 0; time < cutoff - interval; time += interval) await tick(interval);
  assert.equal(await settled(result), 'ready');
  assert.equal(reads, 48);
});

test('rules: accept ready from the final GET exactly at 120 s', async t => {
  const { result } = await atCutoff(t, async () => 'ready');
  assert.equal(await settled(result), 'ready');
});

for (const status of ['ready', 'failed']) {
  test('rules: keep ' + status + ' from the read at 120 s, even with network latency', async t => {
    const { tick, result } = await atCutoff(t, async signal => {
      await new Promise(resolve => setTimeout(resolve, 75));
      signal.throwIfAborted();
      return status;
    });
    await tick(75);
    assert.equal(await settled(result), status);
  });
}

for (const status of ['pending', 'offline', 'stalled']) {
  test('rules: bound the final ' + status + ' read, with no further retries', async t => {
    const { tick, result, starts } = await atCutoff(t, async signal => {
      if (status === 'offline') throw Error('offline');
      if (status === 'stalled') await new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
      return 'pending';
    });
    if (status === 'stalled') await tick(interval);
    await assert.rejects(settled(result), /Время ожидания/);
    await tick(interval);
    assert.equal(starts.length, 49);
  });
}

test('rules: leaving during the final read wins over a late success', async t => {
  let ready!: (response: string) => void;
  const response = new Promise<string>(resolve => { ready = resolve; });
  const { parent, result } = await atCutoff(t, () => response);
  const reason = new Error('left');
  parent.abort(reason);
  ready('ready');
  await assert.rejects(settled(result), reason);
});

test('legacy: stop at 90 s without an extra read', async t => {
  const tick = clock(t);
  let reads = 0;
  const result = pollUpgrade(async () => {
    reads++;
    return 'pending';
  }, () => true, () => false, new AbortController().signal, 'legacy');
  result.catch(() => {});
  for (let time = 0; time < 90_000; time += interval) await tick(interval);
  await assert.rejects(settled(result));
  assert.equal(reads, 36);
});

test('rules: a previous HTTP 200 response whose body times out still permits the last GET', async t => {
  const tick = clock(t);
  const starts: number[] = [];
  const result = pollUpgrade(async signal => {
    const now = performance.now();
    starts.push(now);
    if (now < cutoff - interval) return 'pending';
    if (now === cutoff - interval) {
      // api() maps an interrupted response.json() to a non-transient ApiError(200).
      await new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(new ApiError(200, 'body interrupted')), { once: true });
      });
    }
    return 'ready';
  }, r => r === 'pending', () => false, new AbortController().signal);
  result.catch(() => {});
  for (let time = 0; time < cutoff; time += interval) await tick(interval);
  await tick(1); // a zero-delay wakeup after the timed-out read
  assert.equal(await settled(result), 'ready');
  assert.equal(starts.length, 49);
});
