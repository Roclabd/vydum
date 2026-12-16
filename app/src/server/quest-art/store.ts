import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export type QuestArtPhase = 'sheet' | 'backdrop';
export type QuestArtStatus = 'pending' | 'ready' | 'fallback';
type PackRow = { hash: string; status: QuestArtStatus; review: number; approved: number; dispatch_day: string | null;
  sheet_reserved: number; backdrop_reserved: number; sheet_asset: string | null; backdrop_asset: string | null };
export type QuestArtPack = { hash:string; sheet:string; backdrop:string };
const maxPacks=60;
const sha = (v:string) => typeof v==='string' && /^[a-f0-9]{64}$/u.test(v);

/** Positional enums/IDs chosen by the caller, never child prose. */
export function questArtPackHash(parts:readonly string[]) {
  if (!Array.isArray(parts) || !parts.length || parts.length>16 ||
      parts.some(v=>typeof v!=='string'||!/^[a-z0-9_-]{1,48}$/u.test(v))) throw new TypeError('invalid quest art descriptor');
  return createHash('sha256').update('quest-art-v1:').update(JSON.stringify(parts)).digest('hex');
}

export function openQuestArtStore(db:DatabaseSync,opts:{dailyLimit?:number;now?:()=>Date}={}) {
  const limit=opts.dailyLimit===undefined ? maxPacks : Number.isSafeInteger(opts.dailyLimit)
    ? Math.max(0,Math.min(maxPacks,opts.dailyLimit)) : 0;
  const now=opts.now??(()=>new Date());
  db.exec(`
    CREATE TABLE IF NOT EXISTS quest_art_packs (
      hash TEXT PRIMARY KEY CHECK(length(hash)=64),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','ready','fallback')),
      dispatch_day TEXT,
      sheet_reserved INTEGER NOT NULL DEFAULT 0 CHECK(sheet_reserved IN (0,1)),
      backdrop_reserved INTEGER NOT NULL DEFAULT 0 CHECK(backdrop_reserved IN (0,1)),
      sheet_asset TEXT CHECK(length(sheet_asset)=64), backdrop_asset TEXT CHECK(length(backdrop_asset)=64),
      review INTEGER NOT NULL DEFAULT 0 CHECK(review IN (0,1)),
      approved INTEGER NOT NULL DEFAULT 0 CHECK(approved IN (0,1))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS quest_art_daily ON quest_art_packs(dispatch_day);
    CREATE TABLE IF NOT EXISTS quest_art_bindings (
      owner TEXT NOT NULL, quest_id TEXT NOT NULL, hash TEXT NOT NULL REFERENCES quest_art_packs(hash),
      PRIMARY KEY(owner,quest_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS quest_art_public_pins (
      publication_id TEXT PRIMARY KEY, hash TEXT NOT NULL REFERENCES quest_art_packs(hash)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS quest_art_public_decisions (publication_id TEXT PRIMARY KEY) STRICT;
  `);
  const create=db.prepare('INSERT OR IGNORE INTO quest_art_packs(hash) VALUES (?)');
  const read=db.prepare('SELECT * FROM quest_art_packs WHERE hash=?');
  const count=db.prepare('SELECT count(*) AS n FROM quest_art_packs WHERE dispatch_day=?');
  const cancel=db.prepare("UPDATE quest_art_packs SET status='fallback' WHERE hash=? AND status='pending'");
  const approveRow=db.prepare("UPDATE quest_art_packs SET approved=1 WHERE hash=? AND status='ready' AND (review=0 OR ?=1)");
  const putBinding=db.prepare('INSERT OR IGNORE INTO quest_art_bindings VALUES (?,?,?)');
  const getBinding=db.prepare('SELECT hash FROM quest_art_bindings WHERE owner=? AND quest_id=?');
  const putPin=db.prepare('INSERT OR IGNORE INTO quest_art_public_pins VALUES (?,?)');
  const getPin=db.prepare('SELECT hash FROM quest_art_public_pins WHERE publication_id=?');
  const decide=db.prepare('INSERT OR IGNORE INTO quest_art_public_decisions VALUES (?)');
  const getQuestTable=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='ai_quests' AND type='table'");
  const getPublicationTable=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='ai_quest_publications' AND type='table'");
  const phaseSql=(phase:QuestArtPhase)=>({
    reserve:db.prepare(`UPDATE quest_art_packs SET ${phase}_reserved=1,dispatch_day=coalesce(dispatch_day,?)
      WHERE hash=? AND status='pending' AND ${phase}_reserved=0`),
    record:db.prepare(`UPDATE quest_art_packs SET ${phase}_asset=?,review=max(review,?),
      status=CASE WHEN ${phase==='sheet'?'backdrop':'sheet'}_asset IS NULL THEN 'pending' ELSE 'ready' END
      WHERE hash=? AND status='pending' AND ${phase}_reserved=1 AND ${phase}_asset IS NULL`),
  });
  const phases={sheet:phaseSql('sheet'),backdrop:phaseSql('backdrop')};

  function transaction<T>(change:()=>T) {
    db.exec('BEGIN IMMEDIATE');
    try {const result=change();db.exec('COMMIT');return result;}
    catch(error) {db.exec('ROLLBACK');throw error;}
  }
  const pack=(hash:string)=>sha(hash) ? read.get(hash) as PackRow | undefined : undefined;
  const inspect=(hash:string)=> {
    const p=pack(hash);
    return p && {status:p.status,needsReview:p.review===1,approved:p.approved===1,started:p.dispatch_day!==null};
  };
  function ensure(hash:string) {
    if (!sha(hash)) throw new TypeError('invalid quest art hash');
    create.run(hash);
    return inspect(hash)!;
  }
  function reserve(hash:string,phase:QuestArtPhase,eligible:boolean) {
    if (!eligible || limit===0 || !sha(hash) || !Object.hasOwn(phases,phase)) return false;
    return transaction(()=>{
      const p=pack(hash);
      if (!p || p.status!=='pending' || (phase==='sheet'?p.sheet_reserved:p.backdrop_reserved)) return false;
      const day=now().toISOString().slice(0,10);
      if (!p.dispatch_day && Number(count.get(day)?.n??0)>=limit) return false;
      return phases[phase].reserve.run(day,hash).changes===1;
    });
  }
  function record(hash:string,phase:QuestArtPhase,asset:string,needsReview=false) {
    if (!sha(hash)||!sha(asset)||!Object.hasOwn(phases,phase)) return false;
    return phases[phase].record.run(asset,+needsReview,hash).changes===1;
  }
  function fallback(hash:string) { return sha(hash) && cancel.run(hash).changes===1; }
  function approve(hash:string,reviewed=false) { return sha(hash) && approveRow.run(hash,+reviewed).changes===1; }
  // Operator-side inspection only, never used for a child or public response.
  function reviewCandidate(hash:string):QuestArtPack | undefined {
    const p=pack(hash);
    if(p?.status==='ready'&&p.sheet_asset&&p.backdrop_asset)
      return {hash:p.hash,sheet:p.sheet_asset,backdrop:p.backdrop_asset};
  }
  function assets(hash:unknown):QuestArtPack | undefined {
    const p=typeof hash==='string'?pack(hash):undefined;
    if (p?.status==='ready' && p.approved && p.sheet_asset && p.backdrop_asset)
      return {hash:p.hash,sheet:p.sheet_asset,backdrop:p.backdrop_asset};
  }
  function bind(owner:string,questId:string,hash:string) {
    if (!pack(hash) || !getQuestTable.get()) return false;
    return transaction(()=>{
      if (!db.prepare('SELECT 1 FROM ai_quests WHERE owner=? AND id=?').get(owner,questId)) return false;
      putBinding.run(owner,questId,hash);
      return getBinding.get(owner,questId)?.hash===hash;
    });
  }
  function approvedForQuest(owner:string,questId:string) { return assets(getBinding.get(owner,questId)?.hash); }
  function inspectForQuest(owner:string,questId:string) {
    const hash=getBinding.get(owner,questId)?.hash;
    return typeof hash==='string' ? inspect(hash) : undefined;
  }
  /** Called after the publication insert, within its own outer write transaction. */
  function pinNewPublication(owner:string,questId:string,publicationId:string) {
    if (!db.isTransaction) throw new Error('quest art pin requires a publication transaction');
    if (!getPublicationTable.get()) return false;
    if (!db.prepare(`SELECT 1 FROM ai_quest_publications WHERE owner=? AND quest_id=? AND id=?
      AND withdrawn_at IS NULL`).get(owner,questId,publicationId)) return false;
    if (decide.run(publicationId).changes===1) {
      const art=approvedForQuest(owner,questId);
      if (art) putPin.run(publicationId,art.hash);
    }
    return !!getPin.get(publicationId);
  }
  function approvedForPublication(publicationId:string) {
    if (!getPublicationTable.get() || !db.prepare('SELECT 1 FROM ai_quest_publications WHERE id=? AND withdrawn_at IS NULL').get(publicationId)) return;
    return assets(getPin.get(publicationId)?.hash);
  }
  function bindCopyFromPublication(owner:string,newQuestId:string,publicationId:string) {
    if (!getQuestTable.get()||!getPublicationTable.get()) return false;
    const expected=createHash('sha256').update('quest-copy:'+publicationId).digest('hex');
    return transaction(()=>{
      if (!db.prepare('SELECT 1 FROM ai_quests WHERE owner=? AND id=? AND input_hash=?').get(owner,newQuestId,expected)) return false;
      const art=approvedForPublication(publicationId);
      if (!art) return false;
      putBinding.run(owner,newQuestId,art.hash);
      return getBinding.get(owner,newQuestId)?.hash===art.hash;
    });
  }
  return {ensure,inspect,inspectForQuest,reserve,record,fallback,approve,reviewCandidate,bind,approvedForQuest,
    pinNewPublication,approvedForPublication,bindCopyFromPublication};
}
