import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import type { AiWorld } from '../../shared/ai-world/engine.ts';
import { HttpError } from '../errors.ts';
import { artMotifs, type ArtMotif, type createVeniceQuestArt } from '../quest-art/venice.ts';

const cap = 4 * 1024 * 1024;
const pendingMs = 30_000;
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const isMotif = (v: string): v is ArtMotif => (artMotifs as readonly string[]).includes(v);
type Row = { motif: ArtMotif; phase: 'pending'|'review'|'ready'|'fallback'; digest: string|null; bytes: Uint8Array|null; started: number; day: string };
type Link = { motif: ArtMotif|null; digest: string|null; frozen: number };
type ArtWorld = Pick<AiWorld,'title'|'hero'|'kinds'|'ground'|'things'>;
type ArtProvider = ReturnType<typeof createVeniceQuestArt>;

const activeArtLimit = (limit: number) => Number.isSafeInteger(limit) && limit > 0;
export function aiWorldArtDailyLimit(configured: string | undefined, warnInvalid?: () => void): number {
  if (configured === undefined) return 0;
  const raw = configured.trim();
  if (/^[0-9]+$/u.test(raw)) {
    const value = Number(raw);
    if (value === 0 || activeArtLimit(value)) return value;
  }
  warnInvalid?.();
  return 0;
}

// Match only landmarks that actually exist in the validated starting world, plus its
// stable hero/title. The renderer never receives these strings, an idea, or a profile.
export function aiWorldArtMotif(world: ArtWorld): ArtMotif | undefined {
  const chars = new Set([...world.things,...world.ground].join(''));
  const tokens = [world.title,world.hero.name,...Object.values(world.kinds)
    .filter(x=>x.char && chars.has(x.char)).map(x=>x.name)].join(' ').normalize('NFC').toLowerCase();
  const candidates: readonly [ArtMotif,RegExp][] = [
    ['forest',/лесн|леса|лесу|лесная|рощ|соснов|берёзов/iu],
    ['moon',/лунн|луну|луне|космос|астронавт|космонавт/iu],
    ['snow',/снежн|снеговик|снежин|зимн|льдин/iu],
    ['kitchen',/пекар|повар|пирог|кухн/iu],
    ['river',/речн|реку|река|пруд|озеро/iu],
    ['workshop',/мастерск|верстак|маяк|батаре/iu],
    ['garden',/цветник|клумб|садов|цветочн/iu],
    ['castle',/рыцар|замков|крепост|дворцов/iu],
    ['dino',/динозавр|трицератопс/iu],
  ];
  return candidates.find(([,re])=>re.test(tokens))?.[0];
}

const dailyTable = `CREATE TABLE IF NOT EXISTS ai_world_art_daily(
    day TEXT PRIMARY KEY,used INTEGER NOT NULL CHECK(used>=1)
  ) STRICT;`;
function migrateFixedArtQuota(db:DatabaseSync) {
  const definition = db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name='ai_world_art_daily'");
  const legacy = () => /CHECK\s*\(\s*used\s+BETWEEN\s+1\s+AND\s+1\s*\)/iu.test(String(definition.get()?.sql ?? ''));
  if (!legacy()) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    // Another process may have migrated while this connection waited for the lock.
    if (legacy()) db.exec(`ALTER TABLE ai_world_art_daily RENAME TO ai_world_art_daily_legacy;
      ${dailyTable}
      INSERT INTO ai_world_art_daily(day,used) SELECT day,used FROM ai_world_art_daily_legacy;
      DROP TABLE ai_world_art_daily_legacy;`);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export function openAiWorldBackgroundStore(db:DatabaseSync,now=()=>new Date()) {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_world_art_backgrounds(
    motif TEXT PRIMARY KEY, phase TEXT NOT NULL CHECK(phase IN ('pending','review','ready','fallback')),
    digest TEXT, bytes BLOB CHECK(bytes IS NULL OR length(bytes) BETWEEN 1 AND 4194304),
    started INTEGER NOT NULL, day TEXT NOT NULL
  ) STRICT;
  ${dailyTable}
  CREATE TABLE IF NOT EXISTS ai_world_art_draft(draft TEXT PRIMARY KEY,motif TEXT,digest TEXT,frozen INTEGER NOT NULL CHECK(frozen IN (0,1))) STRICT;
  CREATE TABLE IF NOT EXISTS ai_world_art_public(publication TEXT PRIMARY KEY,motif TEXT,digest TEXT) STRICT;`);
  migrateFixedArtQuota(db);
  const q = {
    row:db.prepare('SELECT * FROM ai_world_art_backgrounds WHERE motif=?'),
    draft:db.prepare('SELECT motif,digest,frozen FROM ai_world_art_draft WHERE draft=?'),
    pub:db.prepare('SELECT motif,digest,1 AS frozen FROM ai_world_art_public WHERE publication=?'),
    bind: db.prepare('INSERT OR IGNORE INTO ai_world_art_draft VALUES (?,?,?,?)'),
    pin:db.prepare('INSERT OR IGNORE INTO ai_world_art_public VALUES (?,?,?)'),
    add:db.prepare(`INSERT INTO ai_world_art_backgrounds(motif,phase,started,day)
      SELECT ?,'pending',?,? WHERE coalesce((SELECT used FROM ai_world_art_daily WHERE day=?),0) < ?
      ON CONFLICT(motif) DO UPDATE SET phase='pending',started=excluded.started,day=excluded.day
      WHERE ai_world_art_backgrounds.day<excluded.day AND
        (ai_world_art_backgrounds.phase='fallback' OR
          (ai_world_art_backgrounds.phase='pending' AND ai_world_art_backgrounds.started<=excluded.started-${pendingMs}))`),
    reserve:db.prepare(`INSERT INTO ai_world_art_daily(day,used) VALUES (?,1)
      ON CONFLICT(day) DO UPDATE SET used=used+1 WHERE used<? RETURNING used`),
    defer:db.prepare("UPDATE ai_world_art_backgrounds SET phase='fallback',day='' WHERE motif=? AND phase='pending'"),
    record:db.prepare("UPDATE ai_world_art_backgrounds SET phase='review',digest=?,bytes=? WHERE motif=? AND phase='pending'"),
    ready:db.prepare("UPDATE ai_world_art_backgrounds SET phase='ready' WHERE motif=? AND digest=? AND phase='review'"),
    fallback:db.prepare("UPDATE ai_world_art_backgrounds SET phase='fallback' WHERE motif=? AND phase='pending'"),
  };
  const row=(motif:ArtMotif)=>q.row.get(motif) as Row|undefined;
  const draft=(id:string)=>q.draft.get(id) as Link|undefined;
  const pub=(id:string)=>q.pub.get(id) as Link|undefined;
  function read(link:Link|undefined, phase:'ready'|'review'='ready') {
    if(!link?.motif)return;
    const r=row(link.motif);
    if(!r?.bytes || r.phase!==phase || !r.digest || (link.frozen && link.digest!==r.digest) ||
       r.bytes.length<30 || r.bytes.length>cap || hash(r.bytes)!==r.digest) return;
    return { motif:link.motif,digest:r.digest,bytes:Buffer.from(r.bytes) };
  }
  return {
    bind(id:string,motif:ArtMotif){if(isMotif(motif))q.bind.run(id,motif,null,0);},
    begin(motif:ArtMotif,limit:number){
      if(!isMotif(motif)||!activeArtLimit(limit))return false;
      const t=now(),day=t.toISOString().slice(0,10);
      return q.add.run(motif,t.getTime(),day,day,limit).changes===1;
    },
    reserve(limit:number){return activeArtLimit(limit)&&!!q.reserve.get(now().toISOString().slice(0,10),limit);},
    // A competing process may reserve between begin and the actual send.
    // No dispatch means a new eligible world can try again if capacity changes.
    defer(motif:ArtMotif){q.defer.run(motif);},
    record(motif:ArtMotif,bytes:Buffer){
      return bytes.length>=30&&bytes.length<=cap&&bytes.toString('ascii',0,4)==='RIFF'&&
        bytes.toString('ascii',8,12)==='WEBP'&&q.record.run(hash(bytes),bytes,motif).changes===1;
    },
    fallback(motif:ArtMotif){q.fallback.run(motif);},
    // No HTTP approval route. A local operator opens exactly these pending bytes;
    // a review can publish only the exact, still-pending content digest.
    pendingReview(motif:ArtMotif){return isMotif(motif)?read({motif,digest:null,frozen:0},'review'):undefined;},
    approve(motif:ArtMotif,digest:string){
      const asset=isMotif(motif)?read({motif,digest:null,frozen:0},'review'):undefined;
      return asset?.digest===digest && q.ready.run(motif,digest).changes===1;
    },
    edit(old:string,id:string){const l=draft(old);if(l)q.bind.run(id,l.motif,l.digest,l.frozen);},
    copy(publication:string,id:string){const l=pub(publication);q.bind.run(id,l?.motif??null,l?.digest??null,1);},
    publish(id:string,publication:string){
      const a=read(draft(id));q.pin.run(publication,a?.motif??null,a?.digest??null);
    },
    status(id:string){
      const l=draft(id);
      if(!l?.motif)return 'fallback';
      const r=row(l.motif);
      return l.frozen?(read(l)?'ready':'fallback'):r?.phase==='pending' && now().getTime()-r.started<pendingMs?'pending':r?.phase==='review'?'review':read(l)?'ready':'fallback';
    },
    asset(scope:'owner'|'public',id:string){return read(scope==='owner'?draft(id):pub(id));},
  };
}
type ArtStore=ReturnType<typeof openAiWorldBackgroundStore>;

export function validateAiWorldBackdrop(bytes:Buffer,signal:AbortSignal,python='python'):Promise<Buffer|undefined>{
  if(signal.aborted||bytes.length<30||bytes.length>cap)return Promise.resolve(undefined);
  const script=fileURLToPath(new URL('../../../scripts/ai-world-background-qa.py',import.meta.url));
  return new Promise(resolve=>{
    try {
      const env=Object.fromEntries(Object.entries(process.env)
        .filter(([name])=>/^(?:PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|LANG)$/iu.test(name)));
      const child=spawn(python,[script],{stdio:['pipe','pipe','ignore'],windowsHide:true,signal,env});
      const chunks:Buffer[]=[];let size=0,invalid=false;
      child.once('error',()=>{invalid=true;});
      child.stdin.on('error',()=>{invalid=true;});
      child.stdout.on('data',(part:Buffer)=>{
        size+=part.length;
        if(size>cap){invalid=true;child.kill();return;}
        if(!invalid)chunks.push(part);
      });
      child.once('close',code=>resolve(!invalid&&code===0&&!signal.aborted&&size>=30?Buffer.concat(chunks,size):undefined));
      child.stdin.end(bytes);
    } catch {resolve(undefined);}
  });
}

export function createAiWorldBackgroundService(
  store:ArtStore,provider:ArtProvider,
  {dailyAttempts,validate=validateAiWorldBackdrop}:{dailyAttempts:number;validate?:typeof validateAiWorldBackdrop},
) {
  let active=false;
  return {attach(id:string,world:ArtWorld){
    const motif=aiWorldArtMotif(world);
    if(!motif)return;
    store.bind(id,motif);
    if(active||!store.begin(motif,dailyAttempts))return;
    active=true;
    setImmediate(()=>{void (async()=>{
      const signal=AbortSignal.timeout(27_000);
      const deadline=Date.now()+26_000;
      let tried=false,reserved=false;
      try {
        const result=await provider.generate({part:'backdrop',motif,signal,deadline,reserve:()=>{
          if(tried||signal.aborted)return false;
          tried=true;reserved=store.reserve(dailyAttempts);return reserved;
        }});
        if(tried&&!reserved){store.defer(motif);return;}
        const bytes=result.status==='ready'&&reserved&&!signal.aborted?await validate(result.bytes,signal):undefined;
        if(!bytes||signal.aborted||!store.record(motif,bytes))store.fallback(motif);
      } catch {try{store.fallback(motif);}catch{/* gameplay stays visible */}}
      finally {active=false;}
    })();});
  }};
}
export type AiWorldBackgroundService=ReturnType<typeof createAiWorldBackgroundService>;
type RouteCtx={req:IncomingMessage;res:ServerResponse;path:string;method:string|undefined;user?:{id:string}|undefined;
  requireId:(v:unknown)=>string;respond:(res:ServerResponse,status:number,body:object)=>void};
export function aiWorldBackdropRoutes(
  store:ArtStore, canRead:(scope:'owner'|'public',id:string,owner?:string)=>boolean,
) {
  const path=/^\/api\/ai-world-art\/(owner|public)\/([a-f0-9-]+)(\/background\.webp)?$/u;
  const missing=()=>new HttpError(404,'ai_world_art_missing','Фон недоступен.');
  return (c:RouteCtx) => {
    const m=c.method==='GET'?path.exec(c.path):null;
    if(!m)return false;
    c.res.setHeader('Cache-Control','private, no-store');
    const scope=m[1]==='owner'?'owner':'public',id=c.requireId(m[2]);
    if(!canRead(scope,id,c.user?.id))throw missing();
    const asset=store.asset(scope,id);
    if(!m[3]){
      c.respond(c.res,200,asset?{status:'ready',background:'/api/ai-world-art/'+scope+'/'+id+'/background.webp'}:
        {status:scope==='owner'?store.status(id):'fallback'});
      return true;
    }
    if(!asset)throw missing();
    c.res.writeHead(200,{'Content-Type':'image/webp','Content-Length':asset.bytes.length,'Cache-Control':'private, no-store',
      'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"});
    c.res.end(asset.bytes);return true;
  };
}

