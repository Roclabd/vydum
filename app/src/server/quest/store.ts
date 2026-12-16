import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AiWorld } from '../../shared/ai-world/engine.ts';
import { HttpError } from '../errors.ts';
import { safeText } from '../text-policy.ts';
import { PublicationRateError, type AssertNewPublication } from '../publication-budget.ts';

export type QuestScene = { id: string; title: string; goal: string; mechanic: string; world: AiWorld };
export type QuestDefinition = {
  title: string; hero: { name: string; emoji: string }; location: string; goal: string; scenes: QuestScene[];
  source: 'ai' | 'template'; customRule: 'not-requested' | 'not-included'; understanding?: string[];
  parentId?: string;
  themeId?: string;
  copyCredit?: { originalAuthor: string; copyAuthor: string };
};
export type Quest = QuestDefinition & { id: string; currentIndex: number; completed: boolean; activeDraftId: string };
/** Metadata for a future publication path, not authorization or a public route. */
export function questPublicSummary(quest: Quest) {
  if (!quest.completed) return;
  return {
    title:quest.title,hero:{name:quest.hero.name,emoji:quest.hero.emoji},location:quest.location,goal:quest.goal,
    source:quest.source,...(quest.themeId?{themeId:quest.themeId}:{}),scenes:quest.scenes.map(({title,goal,mechanic})=>({title,goal,mechanic})),
  };
}
type Row = { id: string; owner: string; definition: string; input_hash: string; draft_seed: string;
  current_index: number; completed: number; active_draft_id: string | null };
type Publication = { id: string; quest_id: string; owner: string; author: string; original_author: string;
  published_at: number; definition: string; withdrawn_at: number | null };
type DraftPort = {
  create(owner: string, world: AiWorld, key: string): { id: string };
  getDraft(owner: string, id: string): { state: { end: '' | 'win' | 'lose' } } | undefined;
};
const missing = () => new HttpError(404,'quest_missing','Квест не найден.');
const conflict = () => new HttpError(409,'quest_conflict','Квест уже изменился. Открой последнюю сцену.');
const invalid = () => new HttpError(422,'quest_invalid','Не получилось проверить квест.');
const sceneKey = (seed:string,index:number) =>
  createHash('sha256').update('quest-scene:' + seed + ':' + index).digest('hex');

/** Callers supply three already verified world definitions, not client-supplied drafts. */
export function openQuestStore(db: DatabaseSync, drafts: DraftPort, assertNewPublication?: AssertNewPublication,
  pinNewArt?: (owner:string,questId:string,pubId:string)=>unknown,
) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_quests(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions(id),
      request_id TEXT NOT NULL, input_hash TEXT NOT NULL, draft_seed TEXT NOT NULL,
      definition TEXT NOT NULL CHECK(length(definition)<=114688),
      current_index INTEGER NOT NULL DEFAULT 0 CHECK(current_index BETWEEN 0 AND 2),
      completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0,1) AND (completed=0 OR current_index=2)),
      active_draft_id TEXT, UNIQUE(owner,request_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ai_quest_publications(
      id TEXT PRIMARY KEY, quest_id TEXT NOT NULL REFERENCES ai_quests(id),
      owner TEXT NOT NULL REFERENCES sessions(id), author TEXT NOT NULL, original_author TEXT NOT NULL,
      published_at INTEGER NOT NULL, withdrawn_at INTEGER, definition TEXT NOT NULL CHECK(length(definition)<=114688)
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS ai_quest_public_active ON ai_quest_publications(quest_id) WHERE withdrawn_at IS NULL;
    CREATE INDEX IF NOT EXISTS ai_quest_public_feed ON ai_quest_publications(published_at DESC,id DESC) WHERE withdrawn_at IS NULL;
    CREATE INDEX IF NOT EXISTS ai_quest_public_budget ON ai_quest_publications(owner,published_at);
    CREATE TABLE IF NOT EXISTS ai_quest_publish_requests(
      owner TEXT NOT NULL REFERENCES sessions(id), request_id TEXT NOT NULL,
      publication_id TEXT NOT NULL REFERENCES ai_quest_publications(id), PRIMARY KEY(owner,request_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS ai_quest_scene_keys(
      owner TEXT NOT NULL REFERENCES sessions(id), quest_id TEXT NOT NULL REFERENCES ai_quests(id),
      scene_index INTEGER NOT NULL CHECK(scene_index BETWEEN 0 AND 2), draft_key TEXT NOT NULL,
      PRIMARY KEY(owner,draft_key), UNIQUE(quest_id,scene_index)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS ai_quest_active_draft ON ai_quests(owner,active_draft_id);
  `);
  const byId = db.prepare('SELECT * FROM ai_quests WHERE owner=? AND id=?');
  const recent = db.prepare('SELECT id,definition,current_index,completed FROM ai_quests WHERE owner=? ORDER BY rowid DESC LIMIT 30');
  const request = db.prepare('SELECT * FROM ai_quests WHERE owner=? AND request_id=?');
  const insert = db.prepare(`INSERT INTO ai_quests(id,owner,request_id,input_hash,draft_seed,definition)
    VALUES(?,?,?,?,?,?) ON CONFLICT(owner,request_id) DO NOTHING`);
  const attach = db.prepare(`UPDATE ai_quests SET active_draft_id=? WHERE owner=? AND id=?
    AND current_index=? AND active_draft_id IS NULL`);
  const progress = db.prepare(`UPDATE ai_quests SET current_index=current_index+1,active_draft_id=NULL
    WHERE owner=? AND id=? AND current_index=? AND completed=0 AND active_draft_id=?`);
  const finish = db.prepare(`UPDATE ai_quests SET completed=1
    WHERE owner=? AND id=? AND current_index=2 AND completed=0 AND active_draft_id=?`);
  const session=db.prepare('SELECT nickname FROM sessions WHERE id=? AND expires_at>?');
  const receipt=db.prepare(`SELECT p.* FROM ai_quest_publish_requests r JOIN ai_quest_publications p
    ON p.id=r.publication_id WHERE r.owner=? AND r.request_id=?`);
  const active=db.prepare('SELECT * FROM ai_quest_publications WHERE quest_id=? AND withdrawn_at IS NULL');
  const live=db.prepare('SELECT * FROM ai_quest_publications WHERE id=? AND withdrawn_at IS NULL');
  const catalog=db.prepare('SELECT * FROM ai_quest_publications WHERE withdrawn_at IS NULL ORDER BY published_at DESC,id DESC LIMIT 60');
  const meter=db.prepare('SELECT count(*) AS n FROM ai_quest_publications WHERE owner=? AND published_at>?');
  const publishRow=db.prepare(`INSERT INTO ai_quest_publications
    (id,quest_id,owner,author,original_author,published_at,definition) VALUES (?,?,?,?,?,?,?)`);
  const saveReceipt=db.prepare('INSERT INTO ai_quest_publish_requests VALUES (?,?,?)');
  const hide=db.prepare('UPDATE ai_quest_publications SET withdrawn_at=? WHERE owner=? AND id=? AND withdrawn_at IS NULL');
  const reserveScene=db.prepare('INSERT OR IGNORE INTO ai_quest_scene_keys VALUES (?,?,?,?)');
  const hasDraftRequests=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='ai_world_draft_requests' AND type='table'");
  const legacyActive=db.prepare('SELECT 1 FROM ai_quests WHERE owner=? AND active_draft_id=? LIMIT 1');
  let sceneDraft: ReturnType<DatabaseSync['prepare']> | undefined;

  // Backfill current and historical scenes, including a created draft whose
  // attachment failed. No full definition, player text or draft is copied.
  const unindexed=db.prepare(`SELECT owner,id,draft_seed,current_index FROM ai_quests q WHERE NOT EXISTS(
    SELECT 1 FROM ai_quest_scene_keys k WHERE k.quest_id=q.id AND k.scene_index=q.current_index)`);
  for (const q of unindexed.all() as Pick<Row,'owner'|'id'|'draft_seed'|'current_index'>[]) {
    for(let i=0;i<=q.current_index;i++) reserveScene.run(q.owner,q.id,i,sceneKey(q.draft_seed,i));
  }

  function isSceneDraft(owner:string,draftId:string) {
    if (legacyActive.get(owner,draftId)) return true;
    if (!sceneDraft && !hasDraftRequests.get()) return false;
    sceneDraft ??= db.prepare(`SELECT 1 FROM ai_world_draft_requests r
      JOIN ai_quest_scene_keys k ON k.owner=r.owner AND k.draft_key=r.request_key
      WHERE r.owner=? AND r.draft_id=? AND r.operation='create' LIMIT 1`);
    return !!sceneDraft.get(owner,draftId);
  }

  function transaction<T>(change:()=>T):T {
    db.exec('BEGIN IMMEDIATE');
    try { const result=change(); db.exec('COMMIT'); return result; }
    catch(error) { db.exec('ROLLBACK'); throw error; }
  }

  function author(owner:string,nickname:string) {
    const row=session.get(owner,Date.now());
    if (!row || row.nickname!==nickname || !safeText(nickname)) throw new HttpError(403,'quest_author','Не удалось подтвердить псевдоним.');
    return nickname;
  }
  function validKey(key:string) { if (!/^[\w-]{1,200}$/u.test(key)) throw invalid(); }
  function safeDefinition(def:QuestDefinition,names:string[]) {
    const safeGroup=(values:string[])=>values.every(s=>!s||safeText(s))&&safeText(values.filter(Boolean).join(' '));
    const labels=[...names,def.title,def.goal,def.hero.name,def.location,...def.scenes.flatMap(({title,goal,mechanic})=>[title,goal,mechanic])];
    return safeGroup(labels)&&def.scenes.every(({world})=>safeGroup([world.title,world.goal,world.hero.name,
      ...Object.values(world.kinds).map(k=>k.name),...world.rules.map(r=>r.say??'')]));
  }
  function project(p:Publication) {
    const def=JSON.parse(p.definition) as QuestDefinition;
    if (!safeDefinition(def,[p.author,p.original_author])) throw invalid();
    const {title,hero,location,goal,source,scenes}=questPublicSummary({...def,id:p.quest_id,currentIndex:2,completed:true,activeDraftId:''})!;
    return {id:p.id,author:p.author,createdAt:p.published_at,title,hero,location,goal,source,scenes};
  }

  function publish(owner:string,id:string,nickname:string,key:string) {
    validKey(key);
    return transaction(()=>{
      author(owner,nickname);
      const old=receipt.get(owner,key) as Publication | undefined;
      if (old) { if (old.quest_id!==id) throw conflict(); return project(old); }
      const row=byId.get(owner,id) as Row | undefined;
      if (!row) throw missing();
      if (!row.completed) throw new HttpError(409,'quest_unfinished','Сначала пройди все три сцены.');
      let p=active.get(id) as Publication | undefined;
      if (!p) {
        const def=JSON.parse(row.definition) as QuestDefinition;
        const original=def.copyCredit?.originalAuthor??nickname;
        if (!safeDefinition(def,[nickname,original])) throw invalid();
        const now=Date.now();
        if (Number(meter.get(owner,now-60_000)?.n??0)>=5) throw new PublicationRateError();
        assertNewPublication?.(owner,now);
        const {understanding:_privateNotes,copyCredit:_privateCredit,parentId:_privateParent,...snapshot}=def;
        const pubId=randomUUID();
        publishRow.run(pubId,id,owner,nickname,original,now,JSON.stringify(snapshot));
        try {pinNewArt?.(owner,id,pubId);} catch { /* No approved manifest: publish the proven emoji snapshot. */ }
        p=live.get(pubId) as Publication;
      }
      saveReceipt.run(owner,key,p.id);
      return project(p);
    });
  }
  function feed() {
    return (catalog.all() as Publication[]).flatMap(p=> {
      try { return [project(p)]; } catch { return []; }
    });
  }
  function published(id:string) { const p=live.get(id) as Publication | undefined; return p && project(p); }
  function withdraw(owner:string,id:string) { return hide.run(Date.now(),owner,id).changes===1; }

  function play(owner:string,id:string,nickname:string,key:string) {
    validKey(key);
    const hash=createHash('sha256').update('quest-copy:'+id).digest('hex');
    const row=transaction(()=>{
      author(owner,nickname);
      let saved=request.get(owner,key) as Row | undefined;
      if (saved) {
        if (saved.input_hash!==hash) throw conflict();
        return saved;
      }
      const p=live.get(id) as Publication | undefined;
      if (!p) throw missing();
      project(p);
      const def=JSON.parse(p.definition) as QuestDefinition;
      def.copyCredit={originalAuthor:p.original_author,copyAuthor:nickname};
      insert.run(randomUUID(),owner,key,hash,randomUUID(),JSON.stringify(def));
      saved=request.get(owner,key) as Row;
      return saved;
    });
    return materialize(row);
  }

  function materialize(row: Row): Quest {
    // No outer transaction: ai-world create has its own BEGIN IMMEDIATE. A
    // crash before attach is retried using the same private per-scene key.
    for (let attempt=0;attempt<3;attempt++) {
      const def = JSON.parse(row.definition) as QuestDefinition;
      const index = row.current_index;
      if (row.active_draft_id) return { ...def, id:row.id, currentIndex:index,
        completed:row.completed===1, activeDraftId:row.active_draft_id };
      const key = sceneKey(row.draft_seed,index);
      // Register before create. Its atomic receipt identifies the draft as a
      // scene even between the draft commit and the active-ID attachment.
      reserveScene.run(row.owner,row.id,index,key);
      const draft = drafts.create(row.owner,def.scenes[index].world,key);
      attach.run(draft.id,row.owner,row.id,index);
      row = byId.get(row.owner,row.id) as Row;
    }
    throw conflict();
  }

  function get(owner: string,id: string) {
    const row = byId.get(owner,id) as Row | undefined;
    return row && materialize(row);
  }

  function list(owner:string) {
    const rows = recent.all(owner) as Pick<Row,'id'|'definition'|'current_index'|'completed'>[];
    return rows.map(({id,definition,current_index,completed})=>{
      const {title,hero,location,goal,source,parentId,themeId,copyCredit}=JSON.parse(definition) as QuestDefinition;
      return {id,title,hero:{name:hero.name,emoji:hero.emoji},location,goal,currentIndex:current_index,completed:completed===1,source,...(parentId?{parentId}:{}),...(themeId?{themeId}:{}),...(copyCredit?{copyCredit}:{})};
    });
  }

  function prior(owner: string,requestId: string,hash: string) {
    const row = request.get(owner,requestId) as Row | undefined;
    if (!row) return;
    if (row.input_hash!==hash) throw new HttpError(409,'quest_request_conflict','Этот запрос уже использован для другого квеста.');
    return materialize(row);
  }

  function create(owner: string,requestId: string,hash: string,definition: QuestDefinition) {
    if (!/^[\w-]{1,200}$/u.test(requestId) || !/^[a-f0-9]{64}$/u.test(hash)) throw invalid();
    let row = request.get(owner,requestId) as Row | undefined;
    if (!row) {
      if (definition.parentId && !byId.get(owner,definition.parentId)) throw missing();
      if (!Array.isArray(definition.scenes) || definition.scenes.length!==3 ||
          definition.scenes.some(s => !/^[\w-]{1,64}$/u.test(s.id)) ||
          new Set(definition.scenes.map(s=>s.id)).size!==3) throw invalid();
      const json = JSON.stringify(definition);
      if (json.length>114688) throw invalid();
      insert.run(randomUUID(),owner,requestId,hash,randomUUID(),json);
      row = request.get(owner,requestId) as Row;
    }
    if (row.input_hash!==hash) throw new HttpError(409,'quest_request_conflict','Этот запрос уже использован для другого квеста.');
    return materialize(row);
  }

  function advance(owner: string,id: string,expectedSceneId: string) {
    db.exec('BEGIN IMMEDIATE');
    let row: Row;
    try {
      const stored = byId.get(owner,id) as Row | undefined;
      if (!stored) throw missing();
      row = stored;
      const def = JSON.parse(row.definition) as QuestDefinition;
      const from = def.scenes.findIndex(s=>s.id===expectedSceneId);
      if (from<0 || from>row.current_index) throw conflict();
      if (from===row.current_index && !row.completed) {
        const draftId = row.active_draft_id;
        if (!draftId || drafts.getDraft(owner,draftId)?.state.end!=='win') {
          throw new HttpError(409,'quest_scene_unfinished','Сначала выиграй в этой сцене.');
        }
        const result = from===2 ? finish.run(owner,id,draftId) : progress.run(owner,id,from,draftId);
        if (result.changes!==1) throw conflict();
        row = byId.get(owner,id) as Row;
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return materialize(row);
  }

  return {create,get,list,prior,advance,publish,feed,published,play,withdraw,isSceneDraft};
}
