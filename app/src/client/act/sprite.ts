import type {AnyDraft} from '../../server/db.ts';
import { detailsCaption, DETAIL_FAVORITES, DETAIL_COLORS, type Details } from '../../shared/details.ts';
import type {ActRecord, MixRecord} from '../../shared/stored.ts';
import {api} from '../api.ts';
import {node} from '../ui.ts';

type Game = ActRecord|MixRecord;
type Reply = {status:'ready';sprite:string;draft:AnyDraft}|{status:'pending'|'fallback';message:string};
export type Receipt={id:string;withdrawn:boolean;draftId?:string;drawn?:Game['drawn']};
const sketches=new WeakSet<Game>();
// Decode once per game. Invalid and unavailable strips leave the single PNG intact.
const strips=new WeakMap<Game,Promise<string|null>>();
export function applyPoses(game:Game,figure:HTMLElement){
  const src=spritePath(game.drawn?.poses);
  if(!src)return;
  let loaded=strips.get(game);
  if(!loaded){
    const sheet=new Image();
    sheet.src=src;
    loaded=sheet.decode().then(()=>sheet.naturalWidth===1024&&sheet.naturalHeight===256?src:null,()=>null);
    strips.set(game,loaded);
  }
  void loaded.then(url=>{
    if(!url||!figure.isConnected)return;
    const image='url("'+url+'")';
    figure.style.backgroundImage=image;
    figure.style.setProperty('--sprite-mask',image);
    figure.style.removeProperty('background-position');
    figure.classList.add('pose-strip');
  });
}
export const isDrawing=(game:Game)=>sketches.has(game);
export function colorFor(details?:Details){return details?.color?DETAIL_COLORS[details.color].hex:undefined}
export function spritePath(key?:string){
  return key&&/^[a-f0-9]{64}$/.test(key)?'/api/sprites/'+key+'.png':undefined;
}
export function reward(g:Game){return g.details?.favorite?' Приз — '+DETAIL_FAVORITES[g.details.favorite]+'!':''}

export function preparePortrait(game:Game,draft:AnyDraft|undefined){
  if(draft&&!draft.publicationId&&game.drawn&&!game.drawn.sprite)sketches.add(game);
}

export function attachPortrait(wrap:HTMLElement,game:Game,draft:AnyDraft|undefined,make:()=>HTMLElement,chime:()=>void){
  const caption=detailsCaption(game,game.details);
  const title=wrap.querySelector('h1')!;
  if(caption)title.append(node('small',caption,'author-caption'));
  const line=node('p',undefined,'draw-status');
  line.setAttribute('role','status');
  wrap.querySelector('.mix-goal')!.after(line);
  let live=true,poseTimer=0;
  const controller=new AbortController();
  const dispose=()=>{live=false;clearTimeout(poseTimer);controller.abort();sketches.delete(game)};
  const refresh=(reveal:boolean)=>{
    for(const doll of wrap.querySelectorAll<HTMLElement>('.player')){
      const replacement=make();
      const face=replacement.querySelector('.figure')!;
      if(reveal&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
        face.classList.add('reveal');
        face.addEventListener('animationend',()=>face.classList.remove('reveal'),{once:true});
      }
      doll.classList.remove('sketch','paper-outline');
      doll.querySelector('.figure')?.replaceWith(face);
    }
  };
  function adopt(id:string,drawn:NonNullable<Game['drawn']>){
    if(!live||!wrap.isConnected||!draft||drawn.creature!==game.drawn?.creature)return;
    game.drawn=drawn;
    draft.id=id;
    history.replaceState(history.state,'','/lab?draft='+encodeURIComponent(id));
  }
  const published=(receipt:Receipt)=>{
    if(!draft||!live||!wrap.isConnected)return;
    clearTimeout(poseTimer);
    draft.publicationId=receipt.id;
    if(receipt.draftId&&receipt.drawn&&spritePath(receipt.drawn.sprite)){
      adopt(receipt.draftId,receipt.drawn);
      refresh(false);
      line.textContent='';
    }
  };
  const handles={dispose,published};
  if(!game.drawn)return handles;
  function checkLater(){
    if(!draft||draft.publicationId||game.drawn?.poses||!game.drawn?.sprite)return;
    const id=draft.id;
    poseTimer=window.setTimeout(async()=>{
      if(!live||draft.publicationId||draft.id!==id)return;
      try{
        const data=await api<Reply>('/drafts/'+id+'/sprite',{body:{},signal:controller.signal});
        if(!live||!wrap.isConnected||draft.publicationId||draft.id!==id||data.status!=='ready')return;
        const next=data.draft.game;
        if(next.version===1||next.version!==game.version||next.levelId!==game.levelId||
           next.law!==game.law||data.draft.parentId!==id||!next.drawn?.poses||
           next.drawn.sprite!==game.drawn?.sprite||next.drawn.creature!==game.drawn?.creature)return;
        adopt(data.draft.id,next.drawn);
        for(const face of wrap.querySelectorAll<HTMLElement>('.player .custom-figure'))applyPoses(game,face);
      }catch{ /* Optional artwork never interrupts play. */ }
    },12000);
  }
  if(!draft||!isDrawing(game)){
    if(!game.drawn.sprite)line.textContent='В этой версии играет похожий герой.';
    checkLater();
    return handles;
  }
  line.textContent='Рисунок готовится. Уже можно ходить!';
  const id=draft.id;
  const resolve=async()=>{
    let message='Рисунок пока не готов. Играем с похожим героем.';
    let ready=false;
    try{
      const data=await api<Reply>('/drafts/'+id+'/sprite',{body:{},signal:controller.signal});
      if(!live||!wrap.isConnected)return;
      if(data.status==='ready'){
        const {game:next}=data.draft;
        const src=spritePath(data.sprite);
        if(!src||next.version===1||next.version!==game.version||next.levelId!==game.levelId||
           next.law!==game.law||next.drawn?.sprite!==data.sprite||next.drawn?.creature!==game.drawn?.creature||
           data.draft.parentId!==id)throw Error('Неверная версия рисунка');
        const image=new Image();image.src=src;await image.decode();
        if(!live||!wrap.isConnected)return;
        // Only the artwork and the server draft identity change. Keep the current
        // engine, DOM controls, turn counter, undo link and action history intact.
        adopt(data.draft.id,next.drawn);
        checkLater();
        message='Вот и '+(game.details?.name??game.heroName)+'!';
        ready=true;
      }else message=data.message;
    } catch { /* The same game remains playable with its library character. */ }
    if(!live||!wrap.isConnected)return;
    sketches.delete(game);
    refresh(ready);
    line.textContent=message;
    for(const notice of wrap.querySelectorAll('.notice')){
      if(notice.textContent==='Подожди, пока появится герой.')notice.textContent='';
    }
    if(ready)chime();
  };
  void resolve();
  return handles;
}
