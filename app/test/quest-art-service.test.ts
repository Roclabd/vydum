import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { createQuestArtService } from '../src/server/quest-art/service.ts';
import { openQuestArtStore } from '../src/server/quest-art/store.ts';

const blob=Buffer.from('RIFF0000WEBPmock');
const sheet='a'.repeat(64), backdrop='b'.repeat(64);
async function until(check:()=>boolean) {
  for(let n=0;n<100;n++){if(check())return;await setTimeout(5);}
  assert.fail('asynchronous pack did not finish');
}
function fixture(t:TestContext, hold=false) {
  const db=new DatabaseSync(':memory:');
  db.exec("CREATE TABLE ai_quests(owner TEXT,id TEXT); INSERT INTO ai_quests VALUES('owner','one'),('friend','two'),('owner','three')");
  const store=openQuestArtStore(db);
  t.after(()=>db.close());
  let sent=0, writes=0, release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const service=createQuestArtService({
    store,
    provider:{generate:async input=>{
      if(!input.reserve())return {status:'budget'};
      ++sent;
      if(hold)await gate;
      return {status:'ready',bytes:blob};
    }},
    files:{write:async(_hash,parts,clock)=>{
      assert.equal(clock.signal.aborted,false);
      assert.equal(parts.size,7);
      ++writes;
      return {sheet,backdrop};
    }},
    qa:async root=>{
      await mkdir(join(root,'out'));
      for(const name of ['background.webp',...Array.from({length:6},(_,i)=>'sprite-'+(i+1)+'.webp')])
        await writeFile(join(root,'out',name),blob);
      return true;
    },
  });
  return {service,store,release,counts:()=>[sent,writes]};
}
test('safe deterministic binding dedups in-flight work and requires explicit approval',async t=>{
  const {service,store,counts}=fixture(t);
  assert.equal(service.schedule({owner:'owner',questId:'one',descriptor:{motif:'garden',idea:'extra'}}).status,'fallback');
  const first=service.schedule({owner:'owner',questId:'one',descriptor:{motif:'garden'}});
  assert.equal(first.status,'pending');
  assert.ok(first.hash);
  assert.deepEqual(service.schedule({owner:'friend',questId:'two',descriptor:{motif:'garden'}}),first);
  await until(()=>store.inspect(first.hash!)?.status==='ready');
  assert.equal(service.approved('owner','one'),undefined);
  assert.equal(store.approve(first.hash),false);
  assert.deepEqual(counts(),[2,1]);
  assert.equal(store.approve(first.hash,true),true);
  assert.deepEqual(service.approved('friend','two'),{hash:first.hash,sheet,backdrop});
  assert.equal(service.approved('unknown','two'),undefined);
  assert.equal(service.schedule({owner:'owner',questId:'three',descriptor:{motif:'garden'}}).status,'ready');
  assert.deepEqual(counts(),[2,1]);
});

test('cancellation marks fallback and does not write assets or receipts',async t=>{
  const {service,store,counts,release}=fixture(t,true);
  const started=service.schedule({owner:'owner',questId:'one',descriptor:{motif:'forest'}});
  assert.ok(started.hash);
  await until(()=>counts()[0]===2);
  assert.equal(service.cancel(started.hash),true);
  await until(()=>store.inspect(started.hash!)?.status==='fallback');
  release();
  assert.equal(service.approved('owner','one'),undefined);
  assert.deepEqual(counts(),[2,0]);
});
