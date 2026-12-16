import { createHash, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z, type ZodType } from 'zod';
import { HttpError } from '../errors.ts';
import { requireSafeText } from '../moderation.ts';
import type { AiWorldProvider } from '../ai-world/routes.ts';
import { buildQuestScene, type QuestSceneInput } from './scene.ts';
import { fallbackQuestBlueprint, requiredSceneForPlainQuestIdea, type QuestBlueprint } from './blueprint.ts';
import { chooseQuestBlueprint } from './generate.ts';
import { attachQuestArt, type QuestArtOptions } from '../quest-art/http.ts';
import type { openQuestStore } from './store.ts';

import { findQuestThemeSelection, type QuestTheme } from '../quest-themes/catalog.ts';
export type { QuestTheme } from '../quest-themes/catalog.ts';
type Context = {
  req:IncomingMessage; res:ServerResponse; path:string; method:string|undefined;
  user?:{id:string;nickname:string};
  read:<T>(req:IncomingMessage,schema:ZodType<T>,cap?:number)=>Promise<T>;
  respond:(res:ServerResponse,status:number,body:object)=>void;
  requireId:(id:unknown)=>string; scope:(text:string)=>void;
  rate:(key:string,limit:number,period:number)=>void; clientIp?:string;
};
type Store = ReturnType<typeof openQuestStore>;
type Snapshot = NonNullable<ReturnType<Store['get']>>;
function questProjection(quest:Snapshot) {
  const current = quest.scenes[quest.currentIndex];
  return {
    id:quest.id,title:quest.title,hero:{name:quest.hero.name,emoji:quest.hero.emoji},
    location:quest.location,goal:quest.goal,
    ...(quest.themeId?{themeId:quest.themeId}:{}),
    scenes:quest.scenes.map(({id,title,goal,mechanic})=>({id,title,goal,mechanic})),
    currentIndex:quest.currentIndex,activeDraftId:quest.activeDraftId,completed:quest.completed,
    source:quest.source,customRule:quest.customRule,...(quest.parentId?{parentId:quest.parentId}:{}),...(quest.copyCredit?{copyCredit:quest.copyCredit}:{}),...(!quest.completed && current?.goal ? {understanding:[current.goal]} : {}),
  };
}
type Pending = { key:string; hash:string; controller:AbortController; watchers: Set<ServerResponse>; work:Promise<Snapshot|undefined> };

const id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/);
const inputSchema = z.union([
  z.strictObject({text:z.string().trim().min(2).max(280)}),
  z.strictObject({themeId:id,heroId:id,goalId:id}),
]);
const pathOf = /^\/api\/quests\/([\da-f-]+)(?:\/(advance|edit|publish))?$/i;
const publicPath = /^\/api\/quest-publications\/([\da-f-]+)(?:\/(play))?$/i;
const empty = z.strictObject({});
const nextInput = z.strictObject({sceneId:z.string().regex(/^[a-z0-9_-]{1,64}$/i)});
const custom = /(?:^|[^а-я\d])(?:только|лишь|когда|если|после|пока|сначала|затем|потом|через|запрещено|нельзя|не|ни|сам|сама|само|сами|автоматически|перв[а-я]*|поодиночке|кажд[а-я]*|запомина[а-я]*|вспомни[а-я]*|памят[а-я]*|сопостав[а-я]*|одинаков[а-я]*|складыва[а-я]*|раскладыва[а-я]*|касани[а-я]*|толк[а-я]*|принес[а-я]*|перенес[а-я]*|достав[а-я]*|привоз[а-я]*|проводи[а-я]*|вед[её]т|вез[её]т|нес[её]т|принос[а-я]*|возвраща[а-я]*|помога[а-я]*|плыв[её]т|ныря[а-я]*|прыга[а-я]*|лет[иа][а-я]*|зажига[а-я]*|загора[а-я]*|освеща[а-я]*|погас[а-я]*|свет|ровно|пять|шесть|семь|восемь|девять|десять|[5-9]|[1-9][0-9]+)(?![а-я\d])/iu;
const statedCount = /(?:^|[^а-я\d])(?:один|одна|одно|одну|два|две|три|четыре|[1-4]) +[а-яё]{2,}/iu;
const connected = (res:ServerResponse)=> !res.destroyed&&!res.socket?.destroyed;
const unavailable = () => new HttpError(503,'quest_unavailable','Не получилось собрать приключение. Выбери готовую тему и попробуй ещё раз.');
const busy = () => new HttpError(429,'quest_busy','Сейчас собирается другое приключение. Попробуй чуть позже.');
const conflict = () => new HttpError(409,'quest_request_conflict','Этот запрос уже использован для другой идеи.');

export function questRoutes(store:()=>Store, options:{themes:readonly QuestTheme[];provider?:AiWorldProvider;art?:QuestArtOptions}) {
  const active = new Map<string,Pending>();
  const verifiedGoals=new Map<string,QuestSceneInput>();
  const goalKey=(theme:string,goal:string)=>theme+'/'+goal;
  const themes = options.themes.flatMap(t=>{
    const goals=t.goals.flatMap(g=>{
      const eligible=t.heroes.filter(h=>!g.heroIds||g.heroIds.includes(h.id));
      if(!eligible.length)return [];
      const original=findQuestThemeSelection({themes:options.themes},{themeId:t.id,goalId:g.id,heroId:eligible[0].id});
      const spec=original?.requiredScene ??
        (g as typeof g & {requiredScene?:Omit<QuestSceneInput,'goal'>}).requiredScene;
      if(!spec)return [];
      const required:QuestSceneInput={...spec,goal:g.label};
      const heroes=eligible.filter(h=>{
        try { return !!buildQuestScene({name:h.label,emoji:h.emoji},required); }
        catch {return false;}
      });
      if(!heroes.length)return [];
      verifiedGoals.set(goalKey(t.id,g.id),required);
      return [{id:g.id,label:g.label,heroIds:heroes.map(h=>h.id)}];
    });
    if(!goals.length)return [];
    return [{id:t.id,label:t.label,
      heroes:t.heroes.filter(h=>goals.some(g=>g.heroIds.includes(h.id))).map(h=>({id:h.id,label:h.label,emoji:h.emoji})),
      goals,
    }];
  });

  async function create(c:Context, owner:string, previous?:Snapshot) {
    const input=await c.read(c.req,inputSchema,2048);
    const key=c.requireId(c.req.headers['idempotency-key']);
    const hash=createHash('sha256').update(JSON.stringify([previous?.id ?? null,input])).digest('hex');
    let text:string;
    let mustPlay:QuestSceneInput|undefined;
    let themeId:string|undefined;
    let locked:{hero?:{name:string;emoji:string}; location?:string; goal?:string}|undefined;
    if ('text' in input) {
      text=input.text;
      requireSafeText(text); c.scope(text);
      mustPlay=requiredSceneForPlainQuestIdea(text);
    } else {
      const selection=findQuestThemeSelection({themes},input);
      if(!selection) throw new HttpError(422,'quest_choice','Выбери героя и цель для этой темы.');
      const {theme:t,hero:h,goal:g}=selection;
      mustPlay=verifiedGoals.get(goalKey(t.id,g.id));
      if(!mustPlay)throw new HttpError(422,'quest_choice','Это задание ещё не готово. Выбери другое.');
      themeId=t.id;
      locked={hero:{name:h.label,emoji:h.emoji},location:t.label,goal:g.label};
      text='Приключение: '+t.label+'. Герой: '+h.label+'. Цель: '+g.label+'.';
      requireSafeText(text);
    }
    const prior=store().prior(owner,key,hash);
    if(prior) return {status:200,quest:prior};
    if(!connected(c.res))return;
    let op=active.get(owner);
    if(op&&(op.key!==key||op.hash!==hash)) {
      if(op.key===key) throw conflict();
      throw busy();
    }
    if(!op) {
      if(active.size>=4) throw busy();
      c.rate('quest-owner:'+owner,6,60_000);
      if(c.clientIp)c.rate('quest-ip:'+c.clientIp,24,60_000);
      const controller=new AbortController();
      const entry:Pending={key,hash,controller,watchers:new Set(),work:Promise.resolve(undefined)};
      const live=()=>[...entry.watchers].some(connected) && !controller.signal.aborted;
      const deadline=Date.now()+11_500;
      entry.work=Promise.resolve().then(async()=>{
        if(!live())return;
        let spent=false;
        const canSend=()=>live()&&!spent&&deadline-Date.now()>=700;
        const admit=Object.assign(()=>{if(!canSend())return false;spent=true;return true;},{available:canSend});
        const picked=await chooseQuestBlueprint({provider:options.provider,text,locked,signal:controller.signal,deadline,admitAttempt:admit});
        if(!picked||!live())return;
        function compile(b:QuestBlueprint) {
          const scenes=[];
          const scenePlan=mustPlay?[...b.scenes.filter(s=>s.mechanic!==mustPlay!.mechanic).slice(0,2),mustPlay]:b.scenes;
          for(const row of scenePlan) {
            if(!live()||Date.now()>=deadline)return;
            const compiled=buildQuestScene(b.hero,row,{deadline});
            if(!compiled)return;
            // Publish only the engine's actual objective, never the model's promise.
            scenes.push({id:randomUUID(),title:compiled.world.title,goal:compiled.world.goal,mechanic:row.mechanic,world:compiled.world});
          }
          if(scenes.length!==3||new Set(scenes.map(s=>s.mechanic)).size!==3)return;
          return scenes;
        }
        let {blueprint,source}=picked;
        let scenes=compile(blueprint);
        if(!scenes&&source==='ai'&&live()&&Date.now()<deadline) {
          blueprint=fallbackQuestBlueprint(text,locked ?? {hero:blueprint.hero,location:blueprint.location,goal:blueprint.goal});
          source='template';
          scenes=compile(blueprint);
        }
        if(!live())return;
        if(!scenes||Date.now()>=deadline)throw unavailable();
        const resolvedThemeId=themeId??themes.find(t=>t.label.normalize('NFC').trim().toLowerCase()===blueprint.location.normalize('NFC').trim().toLowerCase())?.id;
        const created=store().create(owner,key,hash,{
          title:blueprint.title,hero:blueprint.hero,location:blueprint.location,goal:blueprint.goal,scenes,
          source,customRule:'text' in input&&(custom.test(text)||!mustPlay&&statedCount.test(text))?'not-included':'not-requested',
          ...(resolvedThemeId?{themeId:resolvedThemeId}:{}),
          ...(previous?{parentId:previous.id}:{}),
          ...(previous?.copyCredit?{copyCredit:previous.copyCredit}:{}),
        });
        attachQuestArt(options.art,owner,created);
        return created;
      }).finally(()=>{if(active.get(owner)===entry) active.delete(owner);});
      active.set(owner,entry);
      op=entry;
    }
    const current=op;
    current.watchers.add(c.res);
    const detach=()=>{
      current.watchers.delete(c.res);
      if(![...current.watchers].some(connected))current.controller.abort();
    };
    c.res.once('close',detach);
    try {
      const quest=await current.work;
      return quest&&connected(c.res)?{status:201,quest}:undefined;
    }finally{
      c.res.off('close',detach);
      detach();
    }
  }

  return async (c:Context):Promise<boolean>=>{
    if(c.path==='/api/quests/templates'&&c.method==='GET'){
      c.respond(c.res,200,{themes});return true;
    }
    const path=pathOf.exec(c.path);
    const pub=publicPath.exec(c.path);
    if(c.path!=='/api/quests'&&!path&&c.path!=='/api/quest-publications'&&!pub)return false;
    if(c.method==='GET'&&c.path==='/api/quest-publications'){
      c.respond(c.res,200,{games:store().feed()});return true;
    }
    if(c.method==='GET'&&pub&&!pub[2]){
      const p=store().published(c.requireId(pub[1]));
      if(!p)throw new HttpError(404,'quest_missing','Приключение не найдено.');
      c.respond(c.res,200,p);return true;
    }
    if(!c.user)throw new HttpError(401,'session_required','Сначала придумай себе псевдоним.');
    c.res.setHeader('Cache-Control','private, no-store');
    if(pub&&c.method==='POST'&&pub[2]==='play'){
      c.rate('quest-play:'+c.user.id,15,60_000);
      await c.read(c.req,empty,1024);
      const pubId=c.requireId(pub[1]);
      const played=store().play(c.user.id,pubId,c.user.nickname,c.requireId(c.req.headers['idempotency-key']));
      try { options.art?.store().bindCopyFromPublication(c.user.id,played.id,pubId); } catch { /* The same emoji quest still works. */ }
      c.respond(c.res,201,questProjection(played));return true;
    }
    if(pub&&c.method==='DELETE'&&!pub[2]){
      if(!store().withdraw(c.user.id,c.requireId(pub[1])))throw new HttpError(404,'quest_missing','Приключение не найдено.');
      c.respond(c.res,200,{removed:true});return true;
    }
    if(c.path==='/api/quests'&&c.method==='GET'){
      c.respond(c.res,200,{quests:store().list(c.user.id)});return true;
    }
    if(c.path==='/api/quests'&&c.method==='POST'){
      const output=await create(c,c.user.id);
      if(output&&connected(c.res))c.respond(c.res,output.status,questProjection(output.quest));
      return true;
    }
    if(path){
      const questId=c.requireId(path[1]);
      if(c.method==='GET'&&!path[2]){
        const quest=store().get(c.user.id,questId);
        if(!quest)throw new HttpError(404,'quest_missing','Приключение не найдено.');
        c.respond(c.res,200,questProjection(quest));return true;
      }
      if(c.method==='POST'&&path[2]==='publish'){
        await c.read(c.req,empty,1024);
        const p=store().publish(c.user.id,questId,c.user.nickname,c.requireId(c.req.headers['idempotency-key']));
        c.respond(c.res,201,p);return true;
      }
      if(c.method==='POST'&&path[2]==='edit'){
        const previous=store().get(c.user.id,questId);
        if(!previous)throw new HttpError(404,'quest_missing','Приключение не найдено.');
        const output=await create(c,c.user.id,previous);
        if(output&&connected(c.res))c.respond(c.res,output.status,questProjection(output.quest));
        return true;
      }
      if(c.method==='POST'&&path[2]==='advance'){
        const {sceneId}=await c.read(c.req,nextInput,1024);
        c.respond(c.res,200,questProjection(store().advance(c.user.id,questId,sceneId)));return true;
      }
    }
    throw new HttpError(404,'quest_missing','Приключение не найдено.');
  };
}

