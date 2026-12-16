import assert from 'node:assert/strict';
import { test } from 'node:test';
import { antiFraudRule, createAntiFraudAudit } from '../src/server/anti-fraud-audit.ts';

test('U10 audit logs only aggregated numeric counters, not rate keys',()=>{
  const pending:(()=>void)[]=[],records:unknown[]=[];
  const log=createAntiFraudAudit(v=>records.push(v),run=>pending.push(run));
  for (const key of ['ai-world-ip:203.0.113.8','ai-world-generation:Private player',
    'read:private', 'login:2001:db8::4','publish:private','unknown'])log(antiFraudRule(key));
  log(6);log(6);
  assert.equal(pending.length,4);
  assert.deepEqual(records,[]);
  for(const run of pending.splice(0))run();
  assert.deepEqual(records,[{rule:4,count:2},{rule:5,count:1},{rule:7,count:1},{rule:6,count:2}]);
  log(4);pending[0]();
  assert.deepEqual(records.at(-1),{rule:4,count:1});
});
