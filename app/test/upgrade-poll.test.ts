import assert from 'node:assert/strict';
import test from 'node:test';
import { pollUpgrade, UPGRADE_POLL_INTERVAL_MS, UPGRADE_POLL_LIMIT_MS } from '../src/client/v6/upgrade-poll.ts';

test('background upgrade observes the 2–3 second cadence and the 120-second limit', () => {
  assert.ok(UPGRADE_POLL_INTERVAL_MS >= 2000 && UPGRADE_POLL_INTERVAL_MS <= 3000);
  assert.equal(UPGRADE_POLL_LIMIT_MS, 120000);
});

test('retry a temporary error at the next poll, not immediately', async () => {
  const starts: number[] = [];
  const network = Error('offline');
  const reply = await pollUpgrade(async () => {
    starts.push(performance.now());
    if (starts.length === 1) throw network;
    return 'ready';
  }, value => value === 'pending', error => error === network, new AbortController().signal);
  assert.equal(reply, 'ready');
  assert.equal(starts.length, 2);
  assert.ok(starts[1] - starts[0] >= 2000);
});

test('leaving a game cancels the wait and prevents a second read', async () => {
  const controller = new AbortController();
  const reason = new Error('left the game');
  let reads = 0;
  const report = pollUpgrade(async () => {
    reads++;
    return 'pending';
  }, value => value === 'pending', () => false, controller.signal);
  await Promise.resolve();
  controller.abort(reason);
  await assert.rejects(report, reason);
  assert.equal(reads, 1);
});

test('a terminal failed reply ends polling even when it arrives on the first read', async () => {
  let reads = 0;
  const result = await pollUpgrade(async () => {
    reads++;
    return 'failed';
  }, value => value === 'pending', () => false, new AbortController().signal);
  assert.equal(result, 'failed');
  assert.equal(reads, 1);
});
