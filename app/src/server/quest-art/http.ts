import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from '../errors.ts';
import type { openQuestStore } from '../quest/store.ts';
import { motifForQuestLocation, spriteSlotForKind } from './mapping.ts';
import { artSlots, type ArtSlot } from './venice.ts';
import { readQuestArtAsset, readQuestArtManifest, type QuestArtSlot } from './files.ts';
import type { openQuestArtStore, QuestArtPack } from './store.ts';
import type { createQuestArtService } from './service.ts';

type QuestStore=ReturnType<typeof openQuestStore>;
type ArtStore=ReturnType<typeof openQuestArtStore>;
type ArtService=Pick<ReturnType<typeof createQuestArtService>,'schedule'>;
type Quest=NonNullable<ReturnType<QuestStore['get']>>;
export type QuestArtOptions={root:string; store:()=>ArtStore; service?:()=>ArtService};
type Context={
  req:IncomingMessage;res:ServerResponse;path:string;method:string|undefined;user?:{id:string};
  requireId:(v:unknown)=>string;respond:(res:ServerResponse,status:number,body:object)=>void;
};
const packPath=/^\/api\/quests\/([\da-f-]+)\/art$/iu;
const blobPath=/^\/api\/quest-art\/(owner|public)\/([\da-f-]+)\/(sprite-[1-6]\.webp|background\.webp)$/iu;
const missing=()=>new HttpError(404,'quest_art_missing','Рисунок недоступен.');

function fileFor(slot:ArtSlot) { return ('sprite-'+(artSlots.indexOf(slot)+1)+'.webp') as QuestArtSlot; }

export function attachQuestArt(config:QuestArtOptions|undefined,owner:string,quest:Quest) {
  if(!config?.service)return;
  const motif=motifForQuestLocation(quest.location);
  if(!motif)return;
  setImmediate(()=>{
    try { config.service?.().schedule({owner,questId:quest.id,descriptor:{motif}}); } catch { /* Emoji remains usable. */ }
  });
}

export function questArtRoutes(quests:()=>QuestStore,config:QuestArtOptions) {
  async function verified(pack:QuestArtPack) {
    try {
      const manifest=await readQuestArtManifest(config.root,pack.hash);
      return manifest.sheetHash===pack.sheet&&manifest.backdropHash===pack.backdrop?manifest:undefined;
    } catch { return; }
  }
  return async (c:Context):Promise<boolean>=>{
    if(c.method!=='GET')return false;
    const art=packPath.exec(c.path), blob=blobPath.exec(c.path);
    if(!art&&!blob)return false;
    c.res.setHeader('Cache-Control','private, no-store');
    if(art) {
      if(!c.user)throw missing();
      const id=c.requireId(art[1]), quest=quests().get(c.user.id,id);
      if(!quest)throw missing();
      const scene=quest.scenes[quest.currentIndex];
      if(!scene)throw missing();
      const store=config.store(), pack=store.approvedForQuest(c.user.id,id);
      const motif=motifForQuestLocation(quest.location);
      if(!pack||!motif||!await verified(pack)) {
        const status=store.inspectForQuest(c.user.id,id);
        c.respond(c.res,200,{status:status?.status==='pending'?'pending':'fallback',sceneId:scene.id});
        return true;
      }
      const root='/api/quest-art/owner/'+encodeURIComponent(id)+'/';
      const sprites:Record<string,string>={};
      const h=spriteSlotForKind(motif,'hero',scene.world.hero.name);
      if(h)sprites.hero=root+fileFor(h);
      for(const [kind,v] of Object.entries(scene.world.kinds)) {
        const roles:ArtSlot[] = kind==='item'
          ? scene.mechanic==='avoid'?['obstacle']:['collectible']
          : kind==='target'?['target']:kind==='result'?['transformed']:kind==='zone'?['zone']:[];
        for(const role of roles) {
          const slot=spriteSlotForKind(motif,role,v.name);
          if(slot)sprites[kind]=root+fileFor(slot);
        }
      }
      c.respond(c.res,200,{status:'ready',sceneId:scene.id,manifest:{sprites,background:root+'background.webp'}});
      return true;
    }
    const [,mode,rawId,rawName]=blob!;
    const id=c.requireId(rawId);
    const store=config.store();
    const pack=mode==='owner' ? c.user&&store.approvedForQuest(c.user.id,id) : store.approvedForPublication(id);
    if(!pack)throw missing();
    const manifest=await verified(pack);
    if(!manifest)throw missing();
    let bytes:Buffer;
    try{bytes=await readQuestArtAsset(config.root,pack.hash,rawName as QuestArtSlot,manifest);}
    catch{throw missing();}
    c.res.writeHead(200,{'Content-Type':'image/webp','Content-Length':bytes.length,
      'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"});
    c.res.end(bytes);
    return true;
  };
}

