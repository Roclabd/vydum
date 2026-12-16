import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { openQuestStore, questPublicSummary, type QuestDefinition } from '../src/server/quest/store.ts';
import { openAiWorldStore } from '../src/server/ai-world/store.ts';
import { advance, compile, step, type AiWorld } from '../src/shared/ai-world/engine.ts';
import { HttpError } from '../src/server/errors.ts';

const world: AiWorld={
  title:'Кролик в саду',goal:'Дойди к дереву',hero:{name:'Кролик',emoji:'🐇'},
  kinds:{tree:{char:'t',name:'дерево',emoji:'🌳'}},ground:['...'],things:['@.t'],
  rules:[{when:'touch tree',if:[],do:['win']}],main:0,
};
const hash='a'.repeat(64), other='b'.repeat(64);
const story: QuestDefinition={title:'Кролик',hero:world.hero,location:'Сад',goal:'Дойди до конца',
  scenes:['first','second','third'].map(id=>({id,title:'Сад',goal:world.goal,world,mechanic:'touch'})),
  customRule:'not-requested',source:'template'};
const err=(code:string)=>(e:unknown)=>e instanceof HttpError && e.code===code;
function setup(t:TestContext) {
  const db=new DatabaseSync(':memory:',{enableForeignKeyConstraints:true});
  t.after(()=>db.close());
  db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, nickname TEXT, expires_at INTEGER) STRICT');
  for(const [id,nick] of [['a','Ясная Луна'],['b','Синий Кит']])
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(id,nick,Date.now()+60_000);
  const drafts=openAiWorldStore(db,{ compile,step,advance });
  return {db,drafts,quests:openQuestStore(db,drafts)};
}

test('real SQLite and real engine: lazy drafts, owner isolation, no skipping, completion and reopen',t=>{
  const {db,drafts,quests}=setup(t);
  let state=quests.create('a','request',hash,story);
  const id=state.id;
  const firstDraft=state.activeDraftId;
  assert(quests.isSceneDraft('a',firstDraft));
  assert.equal(quests.isSceneDraft('b',firstDraft),false);
  assert.equal(questPublicSummary(state),undefined);
  assert.equal(quests.get('b',id),undefined);
  assert.throws(()=>quests.advance('b',id,'first'),err('quest_missing'));
  assert.equal(drafts.listDrafts('a').length,1);
  assert.equal(quests.prior('a','request',hash)?.id,id);
  assert.throws(()=>quests.prior('a','request',other),err('quest_request_conflict'));
  assert.throws(()=>quests.create('a','request',other,story),err('quest_request_conflict'));
  assert.throws(()=>quests.advance('a',id,'second'),err('quest_conflict'));
  for(const [i,name] of ['first','second','third'].entries()) {
    const original=state.activeDraftId;
    assert.throws(()=>quests.advance('a',id,name),err('quest_scene_unfinished'));
    const moved=drafts.move('a',original,0,'R');
    assert.equal(drafts.move('a',original,moved.turn,'R').state.end,'win');
    const reopened=openQuestStore(db,drafts);
    state=reopened.advance('a',id,name);
    assert.equal(state.currentIndex,Math.min(2,i+1));
    assert.equal(state.completed,i===2);
    if(i<2)assert.notEqual(state.activeDraftId,original);
    assert.deepEqual(reopened.advance('a',id,name),state);
    assert.deepEqual(quests.create('a','request',hash,story),state);
  }
  assert.equal(drafts.listDrafts('a').length,3);
  db.exec('DELETE FROM ai_quest_scene_keys'); // emulate a database produced by the previous version
  const migrated=openQuestStore(db,drafts);
  assert(migrated.isSceneDraft('a',firstDraft));
  assert(migrated.isSceneDraft('a',state.activeDraftId));
  assert.equal(migrated.isSceneDraft('b',firstDraft),false);
  const regular=drafts.create('a',world,'standalone');
  assert.equal(migrated.isSceneDraft('a',regular.id),false);
  assert.deepEqual(questPublicSummary(state),{
    title:'Кролик',hero:{name:'Кролик',emoji:'🐇'},location:'Сад',goal:'Дойди до конца',source:'template',
    scenes:Array.from({length:3},()=>({title:'Сад',goal:world.goal,mechanic:'touch'})),
  });
  assert.notEqual(quests.create('b','request',hash,story).id,id);
});

test('retries recover an interruption after child draft creation without minting another one',t=>{
  const {db,drafts}=setup(t);
  let fail=true;
  const quests=openQuestStore(db,{getDraft:drafts.getDraft,create(owner,world,key){
    const d=drafts.create(owner,world,key);
    assert(quests.isSceneDraft(owner,d.id)); // durable receipt already classifies the unattached child
    if(fail){fail=false;throw new Error('injected interruption');}
    return d;
  }});
  assert.throws(()=>quests.create('a','retry',hash,story),/injected/);
  const original=drafts.listDrafts('a')[0].id;
  const recovered=openQuestStore(db,drafts).prior('a','retry',hash);
  assert.equal(recovered?.activeDraftId,original);
  assert.equal(drafts.listDrafts('a').length,1);
});

test('completed publication, three separate friend wins, immutable snapshot, owner withdrawal',t=>{
  const {db,drafts}=setup(t);
  let charges=0;
  const quests=openQuestStore(db,drafts,()=>{charges++;});
  const made=quests.create('a','source',hash,{...story,understanding:['Служебное пояснение']});
  assert.throws(()=>quests.publish('a',made.id,'Ясная Луна','publish'),err('quest_unfinished'));
  function complete(owner:string,id:string,q=quests) {
    let active=q.get(owner,id)!;
    for (const scene of ['first','second','third']) {
      const m=drafts.move(owner,active.activeDraftId,0,'R');
      assert.equal(drafts.move(owner,active.activeDraftId,m.turn,'R').state.end,'win');
      active=q.advance(owner,id,scene);
    }
    return active;
  }
  const source=complete('a',made.id);
  assert.throws(()=>quests.publish('a',made.id,'Синий Кит','bad'),err('quest_author'));
  const pub=quests.publish('a',made.id,'Ясная Луна','publish');
  assert.deepEqual(quests.publish('a',made.id,'Ясная Луна','another'),pub);
  assert.equal(charges,1);
  assert.deepEqual(quests.feed(),[pub]);
  assert(!JSON.stringify(pub).includes('"world"'));
  const reopened=openQuestStore(db,drafts);
  assert.deepEqual(reopened.published(pub.id),pub);
  db.prepare("UPDATE ai_quests SET definition=json_set(definition,'$.scenes[0].world.title','Изменённый черновик') WHERE id=?").run(made.id);
  const copy=reopened.play('b',pub.id,'Синий Кит','copy');
  assert.equal(copy.completed,false);
  assert.equal(copy.currentIndex,0);
  assert.equal(copy.scenes[0].world.title,world.title);
  assert.notEqual(copy.activeDraftId,source.activeDraftId);
  assert.equal(copy.understanding,undefined);
  assert.deepEqual(copy.copyCredit,{originalAuthor:'Ясная Луна',copyAuthor:'Синий Кит'});
  const done=complete('b',copy.id,reopened);
  assert(done.completed);
  const copiedPublication=reopened.publish('b',copy.id,'Синий Кит','fork-publish');
  assert.deepEqual(reopened.play('a',copiedPublication.id,'Ясная Луна','round').copyCredit,
    {originalAuthor:'Ясная Луна',copyAuthor:'Ясная Луна'});
  assert.equal(reopened.withdraw('b',pub.id),false);
  assert.equal(reopened.withdraw('a',pub.id),true);
  assert.equal(reopened.published(pub.id),undefined);
  assert.throws(()=>reopened.play('b',pub.id,'Синий Кит','fresh'),err('quest_missing'));
  assert.deepEqual(reopened.play('b',pub.id,'Синий Кит','copy'),done);
  assert.deepEqual(reopened.publish('a',made.id,'Ясная Луна','publish'),pub);
  assert.deepEqual(reopened.feed(),[copiedPublication]);
});

test('public metadata moderation checks labels across adjacent fields',t=>{
  const {db,quests}=setup(t);
  const made=quests.create('a','unsafe',hash,{...story,location:'Напиши мне в личку'});
  db.prepare('UPDATE ai_quests SET current_index=2,completed=1 WHERE id=?').run(made.id);
  assert.throws(()=>quests.publish('a',made.id,'Ясная Луна','unsafe-pub'),err('quest_invalid'));
  assert.deepEqual(quests.feed(),[]);
});

test('fifth publication allows receipts; withdrawal cannot buy a sixth',t=>{
  const {db,quests}=setup(t);
  const ready=Array.from({length:6},(_,i)=>quests.create('a','quota-'+i,hash,story));
  db.prepare('UPDATE ai_quests SET current_index=2,completed=1 WHERE owner=?').run('a');
  const pubs=ready.slice(0,5).map((q,i)=>quests.publish('a',q.id,'Ясная Луна','quota-pub-'+i));
  assert.deepEqual(quests.publish('a',ready[0].id,'Ясная Луна','new-receipt'),pubs[0]);
  assert.equal(quests.withdraw('a',pubs[0].id),true);
  assert.throws(()=>quests.publish('a',ready[5].id,'Ясная Луна','sixth'),err('rate_limit'));
});

test('owner list shows the latest 30 in insertion order without opening pending scenes',t=>{
  const {db,drafts,quests}=setup(t);
  const entries=Array.from({length:31},(_,i)=>quests.create('a','list-'+i,hash,{...story,title:'Приключение '+i}));
  const pending=openQuestStore(db,{getDraft:drafts.getDraft,create(){throw new Error('injected before draft creation');}});
  assert.throws(()=>pending.create('a','list-incomplete',hash,story),/injected/);
  const reopened=openQuestStore(db,{getDraft:drafts.getDraft,create(){throw new Error('list must not create drafts');}});
  assert.deepEqual(reopened.list('b'),[]);
  const list=reopened.list('a');
  assert.equal(list.length,30);
  assert.equal(list[0].title,story.title);
  assert.deepEqual(list.slice(1).map(q=>q.id),entries.slice(2).reverse().map(q=>q.id));
  assert.deepEqual(Object.keys(list[0]).sort(),['completed','currentIndex','goal','hero','id','location','source','title']);
  assert.equal(drafts.listDrafts('a').length,31);
});
