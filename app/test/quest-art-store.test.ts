import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {test,type TestContext} from 'node:test';
import {openQuestArtStore,questArtPackHash} from '../src/server/quest-art/store.ts';

const sheet='a'.repeat(64),backdrop='b'.repeat(64);
const hash=(n:number)=>questArtPackHash(['forest','plate-'+n]);
function fixture(t:TestContext) {
  const db=new DatabaseSync(':memory:',{enableForeignKeyConstraints:true});
  t.after(()=>db.close());
  db.exec(`CREATE TABLE ai_quests(id TEXT,owner TEXT,input_hash TEXT);
    INSERT INTO ai_quests VALUES ('q1','a',''),('q2','b','');
    CREATE TABLE ai_quest_publications(id TEXT,owner TEXT,quest_id TEXT,withdrawn_at INTEGER);
    INSERT INTO ai_quest_publications VALUES ('p1','a','q1',NULL),('p2','b','q2',NULL)`);
  const hash=createHash('sha256').update('quest-copy:p3').digest('hex');
  db.prepare('INSERT INTO ai_quests VALUES (?,?,?)').run('copy','b',hash);
  return db;
}

test('60 packs, not 60 calls; reserved once per phase, shared by reopen, UTC rollover',t=>{
  const db=fixture(t);
  let at=new Date('2026-12-15T23:59:55.000Z');
  const now=()=>at;
  const a=openQuestArtStore(db,{dailyLimit:100,now}), b=openQuestArtStore(db,{now});
  let sends=0;
  for(let i=0;i<60;i++){
    const h=hash(i);
    a.ensure(h);
    assert(a.reserve(h,'sheet',true));sends++;
    assert.equal(b.reserve(h,'sheet',true),false);
    assert(b.reserve(h,'backdrop',true));sends++;
    assert.equal(a.reserve(h,'backdrop',true),false);
  }
  assert.equal(sends,120);
  a.ensure(hash(61));
  assert.equal(b.reserve(hash(61),'sheet',true),false);
  at=new Date('2026-12-16T00:00:00.000Z');
  assert.equal(b.reserve(hash(61),'sheet',false),false);
  assert(b.reserve(hash(61),'sheet',true));
  assert.equal(openQuestArtStore(db,{dailyLimit:0,now}).reserve(hash(61),'backdrop',true),false);
  assert(a.reserve(hash(61),'backdrop',true));
});

test('dispatched phases stay spent after interruption; fallback is sticky and has no assets',t=>{
  const db=fixture(t), first=openQuestArtStore(db,{dailyLimit:1}), h=hash(1);
  first.ensure(h);
  assert.equal(first.record(h,'sheet',sheet),false);
  assert(first.reserve(h,'sheet',true));
  const reopened=openQuestArtStore(db,{dailyLimit:1});
  assert.equal(reopened.reserve(h,'sheet',true),false);
  assert(reopened.fallback(h));
  assert.equal(reopened.reserve(h,'backdrop',true),false);
  assert.equal(reopened.record(h,'sheet',sheet),false);
  assert.equal(reopened.ensure(h).status,'fallback');
  assert.equal(reopened.approve(h),false);
  reopened.ensure(hash(2));
  assert.equal(reopened.reserve(hash(2),'sheet',true),false);
});

test('separate SQLite connections and a physical close/reopen cannot reset reservations',()=>{
  const dir=mkdtempSync(join(tmpdir(),'quest-art-budget-'));
  const sqlite=join(dir,'art.sqlite');
  const connections:DatabaseSync[]=[];
  const connect=()=>{const db=new DatabaseSync(sqlite);connections.push(db);return db;};
  try {
    const first=connect(), second=connect();
    const a=openQuestArtStore(first,{dailyLimit:1}), b=openQuestArtStore(second,{dailyLimit:1});
    for (const id of [1,2]) a.ensure(hash(id));
    assert(a.reserve(hash(1),'sheet',true));
    assert(!b.reserve(hash(1),'sheet',true));
    assert(!b.reserve(hash(2),'backdrop',true));
    first.close();second.close();
    const c=openQuestArtStore(connect(),{dailyLimit:1});
    assert(!c.reserve(hash(1),'sheet',true));
    assert(!c.reserve(hash(2),'sheet',true));
    assert(c.reserve(hash(1),'backdrop',true));
  } finally {
    for (const db of connections) if(db.isOpen) db.close();
    rmSync(sqlite,{force:true});
    rmdirSync(dir);
  }
});

test('cache is content-addressed, owner-scoped and private until approved and explicitly pinned',t=>{
  const db=fixture(t), a=openQuestArtStore(db), h=hash(2);
  assert.equal(hash(2),h);
  assert.notEqual(hash(3),h);
  assert.throws(()=>questArtPackHash(['raw child sentence']));
  a.ensure(h);
  assert.equal(a.bind('b','q1',h),false);
  assert(a.bind('a','q1',h));
  assert(a.bind('b','q2',h));
  assert(a.reserve(h,'sheet',true));
  assert(a.record(h,'sheet',sheet,true));
  assert.equal(a.record(h,'sheet',backdrop),false);
  assert(a.reserve(h,'backdrop',true));
  assert(a.record(h,'backdrop',backdrop));
  assert.deepEqual(a.inspect(h),{status:'ready',approved:false,needsReview:true,started:true});
  assert.deepEqual(a.inspectForQuest('a','q1'),a.inspect(h));
  assert.equal(a.inspectForQuest('b','q1'),undefined);
  assert.equal(a.approvedForQuest('a','q1'),undefined);
  const pin=(store:typeof a,owner:string,quest:string,pub:string)=>{
    db.exec('BEGIN IMMEDIATE');
    try {const result=store.pinNewPublication(owner,quest,pub);db.exec('COMMIT');return result;}
    catch(e){db.exec('ROLLBACK');throw e;}
  };
  assert.throws(()=>a.pinNewPublication('a','q1','p1'));
  assert.equal(pin(a,'a','q1','p1'),false);
  assert.equal(a.approve(h),false);
  assert(a.approve(h,true));
  const b=openQuestArtStore(db);
  assert.deepEqual(b.approvedForQuest('a','q1'),{hash:h,sheet,backdrop});
  assert.deepEqual(b.approvedForQuest('b','q2'),{hash:h,sheet,backdrop});
  assert.equal(b.approvedForPublication('p1'),undefined);
  assert.equal(pin(b,'b','q2','p1'),false);
  assert.equal(pin(b,'a','q1','p1'),false); // late approval cannot alter publication
  db.exec('BEGIN IMMEDIATE; INSERT INTO ai_quest_publications VALUES (\'p3\',\'a\',\'q1\',NULL)');
  assert(b.pinNewPublication('a','q1','p3')); // same transaction as the first insert
  db.exec('COMMIT');
  assert(pin(b,'a','q1','p3'));
  assert.deepEqual(b.approvedForPublication('p3'),{hash:h,sheet,backdrop});
  assert.equal(b.bindCopyFromPublication('a','copy','p3'),false);
  assert.equal(b.bindCopyFromPublication('b','q2','p3'),false);
  assert(b.bindCopyFromPublication('b','copy','p3'));
  assert.equal(b.reserve(h,'sheet',true),false);
  assert.equal(b.reserve(h,'backdrop',true),false);
  db.exec("UPDATE ai_quest_publications SET withdrawn_at=1 WHERE id='p3'");
  assert.equal(b.approvedForPublication('p3'),undefined);
  assert.equal(b.bindCopyFromPublication('b','copy','p3'),false);
  assert.deepEqual(b.approvedForQuest('b','copy'),{hash:h,sheet,backdrop});
});
