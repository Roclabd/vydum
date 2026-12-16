import {sound} from './sound/runtime.ts';
import {type CoreGame,certify,initial,inputs,solve,step} from '../shared/core.ts';
import type {AnyDraft,AnyPublished} from '../server/db.ts';
import {node,button,link} from './ui.ts';
import {api} from './api.ts';
import { qrLink } from './share.ts';
import {puppet} from './act/board.ts';
import './core.css';
import {studio,melody} from './studio.ts';
import {worlds} from '../shared/core.ts';
import {currentLevel} from './adventure.ts';

const icons:Record<string,string>={Начинка:'🍓',Облако:'☁️',Сахар:'🍬',Искра:'✨',Десерт:'🍰',Крем:'🥣',Каркас:'🧩',Деталь:'⚙️',Игрушка:'🧸',Кирпич:'🧱',Стена:'🏗️',Дом:'🏡',Росток:'🌱',Семя:'🌰',Урожай:'🍅',Нота:'🎵',Аккорд:'🎶',Мелодия:'🎼',Сорбет:'🍧',Пламя:'🔥',Радуга:'🌈',Лепесток:'🌸',Настой:'🍵',Зелье:'🧪',Подарок:'🎁'};
const cast:Record<string,number>={Кот:0,Дракон:1,Зайчик:2,Пингвин:3,Лисёнок:5,Робот:6,Единорог:9,Жираф:10};
export function portrait(g:CoreGame){
 const c=g.art?.creature;
 const doll=puppet(cast[g.heroName]??7);
 if(c){
  const creature=node('span',undefined,'creature');
  creature.dataset.body=c.body;creature.dataset.tone=c.tone;creature.dataset.face=c.face;
  creature.append(node('i'),node('i'),node('b'));doll.replaceChildren(creature)
 }
 return doll
}
export function mountCore(page:HTMLElement,item:AnyDraft|AnyPublished,g:CoreGame,go:(u:string,d:AnyDraft)=>void,signedIn=true){
 sound.setWorld('puzzle:'+g.template);
 const level=currentLevel(item.id);
 const draft='parentId' in item?item:null,base=g;
 let p=g.program,limit=certify(g)!.limit,round=1,editor:ReturnType<typeof studio>|undefined,testing=false;
 const mark=(n:number)=>g.art?.icons?.[n]??icons[g.items[n]]??['🔵','🟠','🟣','🟢','🟡','🔴','⚪','⚫'][n];
 const label=(n:number)=>mark(n)+' '+g.items[n];
 const wrap=node('section',undefined,'craft'),stage=node('div',undefined,'craft-stage'),stock=node('div',undefined,'stock'),notice=node('div','','craft-notice'),actions=node('div',undefined,'recipes'),tools=node('div',undefined,'craft-tools');
 const title=node('h1',g.title),goal=node('strong'),count=node('b');
 function scene(){
  title.textContent=level?'Уровень '+level.position+' из '+level.total+' · '+g.title:g.title;
  stage.dataset.world=String(worlds.indexOf(g.art?.world??'Небо'));
  const doll=portrait(g);
  stage.replaceChildren(doll,goal,count);
  if(g.art?.hat&&g.art.hat!=='Без шляпы')stage.append(node('span',g.art.hat,'hat'));
  doll.onclick=()=>editor?.select(-1)
 }
 scene();
 notice.setAttribute('role','status');notice.dataset.voice='core';
 const info=node('details',undefined,'recipe-info');
 const summary=node('summary','Как устроена игра');
 info.append(summary,node('p',g.origin==='model'?'Правила предложила модель.':g.origin==='reuse'?'Правила из библиотеки, история новая.':'Правила собраны на этом компьютере.'),node('p','За один ход возьми запас или сделай предмет. В запасе помещается до трёх предметов каждого вида. Меняй ингредиенты местами и проверяй старые ходы.'));
 const shell=node('div',undefined,'studio-shell');
 wrap.append(title,stage,stock,notice,actions,tools,info);shell.append(wrap);page.append(shell);
 let state=initial(),path:number[]=[],old:number[]=[],busy=false,publication=draft?.publicationId;
 const saved='moves-'+draft?.parentId;
 if(draft?.parentId){try{const a=JSON.parse(sessionStorage.getItem(saved)??'[]');if(Array.isArray(a))old=a.filter(n=>Number.isInteger(n)&&n>=0&&n<2+p.rules.length).slice(0,15)}catch{}}
 let preview:{state:number[];path:number[]}|null=null;
 const law=()=>((preview?1-g.law:g.law)+round-1)%2;
 function open(){
  if(!draft||busy||editor||preview)return;
  const before={state,path,round};
  shell.classList.add('editing');
  const reset=(x:CoreGame)=>{g=x;p=g.program;limit=certify(g)!.limit;scene()};
  editor=studio(shell,draft,g,(next,test)=>{
   reset(next);testing=test;round=1;state=initial();path=[];
   if(test&&before.path.length){
    round=Math.min(before.round,g.art?.rounds??1);
    for(const a of before.path){
     if(win())break;
     const result=step(p,state,a,law());
     if(!result||path.length>=limit){
      draw('Ход '+(path.length+1)+' изменился. '+(path.length>=limit?'Кончились ходы.':a<2?'Запас полон.':g.verbs[a-2]+' теперь требует '+inputs(p,a-2,law()).map(label).join(' + ')));
      return;
     }
     state=result;path.push(a);
    }
    draw(win()?'Прежние ходы принесли победу!':'Прежние ходы подходят. Продолжай!');return;
   }
   draw();
  },()=>{
   editor=undefined;testing=false;shell.classList.remove('editing');reset(base);
   state=before.state;path=before.path;round=before.round;draw()
  },d=>{
   if(before.round===1)try{sessionStorage.setItem('moves-'+draft.id,JSON.stringify(before.path))}catch{}
   go('/lab?draft='+d.id,d)
  });
  draw();shell.scrollIntoView({block:'start'})
 }
 const win=()=>state[p.goal]>=p.count;
 function play(a:number){
   const t=step(p,state,a,law());
   if(!t||win()||path.length>=limit)return false;
   state=t;path.push(a);if(win()&&g.art?.tune)melody(g.art.tune);draw();return true;
 }
 function previewLaw(){
   if(preview||busy)return;
   preview={state,path};
   state=initial();path=[];
   for(const a of preview.path){
     const next=step(p,state,a,law());
     if(!next){
       draw('Ход '+(path.length+1)+' изменился. '+(a>=2?g.verbs[a-2]+' теперь требует '+inputs(p,a-2,law()).map(label).join(' + '):'Не хватает места для запаса.'));
       return;
     }
     state=next;path.push(a);
   }
   draw(path.length?'Все твои ходы пока подходят.':'Попробуй сыграть с новыми рецептами.');
 }
 function cancelPreview(){
   if(!preview||busy)return;
   state=preview.state;path=preview.path;preview=null;draw(win()?'Получилось! Вернули победу.':'Вернули твои ходы.');
 }
 async function change(){
  if(!draft||busy)return;
  busy=true;draw();
  try{
   const next=await api<AnyDraft>('/drafts/'+draft.id,{body:{change:'law'}});
   if(page.isConnected){try{
     sessionStorage.setItem('moves-'+draft.id,JSON.stringify(preview?.path??path));
     sessionStorage.setItem('continue-'+next.id,JSON.stringify(path));
   }catch{}go('/lab?draft='+next.id,next)}
  }catch(e){busy=false;draw(String(e))}
 }
 let allowRemix=false;
 async function remix(){
   if(draft||busy)return;
   busy=true;draw();
   try{
     const d=await api<AnyDraft>('/remix',{body:{publication:item.id}});
     if(page.isConnected)go('/lab?draft='+d.id,d);
   }catch(e){busy=false;draw(String(e))}
 }
 async function publish(){
  if(!draft||busy)return;
  busy=true;draw();
  try{
    if(publication){await api('/published/'+publication,{method:'DELETE'});publication=null}
    else publication=(await api<{id:string}>('/drafts/'+draft.id+'/publish',{body:{allowRemix}})).id;
    busy=false;draw()
  }catch(e){busy=false;draw(String(e))}
 }
 function draw(message=''){
  const editing=!!editor&&!testing,rounds=g.art?.rounds??1;
  shell.classList.toggle('selecting',editing);
  info.hidden=!!editor;
  wrap.classList.toggle('trying',!!preview);
  count.textContent='';
  const ended=win()||path.length>=limit;
  goal.textContent='Цель · '+label(p.goal)+'  '+state[p.goal]+' / '+p.count;
  count.textContent=(rounds>1?'Раунд '+round+'/'+rounds+' · ':'')+(preview?'Проба · ':'')+'Ход '+path.length+' из '+limit;
  stock.replaceChildren();actions.replaceChildren();tools.replaceChildren();
  state.forEach((n,i)=>{if(n&&i!==p.goal)stock.append(node('span',label(i)+' × '+n))});
  if(!stock.childNodes.length)stock.append(node('span','Здесь появятся твои запасы'));
  const needs=(i:number)=>inputs(p,i,law()).map(n=>mark(n)).join(' + ');
  const active=p.rules.findIndex((r,i)=>!!step(p,state,i+2,law())&&state[r.give]===0);
  const instruction=active>=0?'Готово к действию «'+g.verbs[active]+'»':path.length?'Бери запасы для следующего шага':'Начни с запаса «'+g.items[law()]+'»';
  notice.textContent=message||(win()?'Получилось! Цель достигнута.':ended?'Ходы закончились. Попробуй ещё раз.':instruction);
  if(editing)notice.textContent='Нажми на героя или карточку для правки';
  for(let a=0;a<p.rules.length+2;a++){
    const b=button(a<2?label(a):g.verbs[a-2],'quiet',()=>editing?editor?.select(a):play(a));
    if(a>=2)b.append(node('small',needs(a-2)+' → '+label(p.rules[a-2].give)));
    b.disabled=busy||(!editing&&(ended||!step(p,state,a,law())));
    if(editing&&editor?.selected()===a)b.classList.add('chosen');
    actions.append(b)
  }
  if(editing)return;
  if(level&&!editor&&!preview&&win()&&round===rounds){
   if(level.next)tools.append(link('Следующий уровень',level.next,'button primary','arrow'));
   else{notice.textContent='Приключение пройдено! Все уровни позади.';tools.append(link('Пройти заново',level.first,'button primary'))}
  }
  if(!preview&&win()&&round<rounds)tools.append(button('Следующий раунд','primary',()=>{round++;path=[];state=initial();draw('Запасы поменялись местами!')}));
  if(!ended)tools.append(button('Подсказка','quiet',()=>{
    const route=solve(p,law(),state);
    if(!route||route.length>limit-path.length)return draw('Попробуй сначала — ходов мало');
    actions.children[route[0]].classList.add('suggested');
  }));
  tools.append(button('Сначала','quiet',()=>{state=initial();path=[];draw()}));
  if(editor)return;
  if(draft){
    if(preview){
      tools.append(button('Сохранить версию','primary',change),button('Отменить пробу','quiet',cancelPreview));
    }else{
      tools.append(button('Редактор','primary',open,'edit'),button('Поменять местами '+mark(0)+' и '+mark(1),'quiet',previewLaw));
    if(old.length&&round===1)tools.append(button('Прошлые ходы','quiet',()=>{
      state=initial();path=[];
      for(const a of old)if(!play(a)){draw('Ход '+(path.length+1)+' не сработал. Теперь нужно '+(a>=2?needs(a-2):label(a)));return}
      draw(win()?'И этот путь сработал!':'Попробуй продолжить сам')
    }));
    if(win()&&round===rounds&&!publication){
      const opt=node('label',undefined,'remix-choice');
      const toggle=node('input');
      toggle.type='checkbox';toggle.checked=allowRemix;toggle.disabled=busy;
      toggle.onchange=()=>{allowRemix=toggle.checked};
      opt.append(toggle,node('span','Разрешить другим создать свою копию. Она останется у них, даже если убрать игру из ленты.'));
      tools.append(opt);
    }
    if(win()&&round===rounds||publication)tools.append(button(publication?'Убрать из ленты':'Опубликовать','primary',publish));
    if(publication){
      const path='/play/'+publication;
      tools.append(link('Открыть в ленте',path,'button quiet'),qrLink(new URL(path,location.origin).href));
    }
    if(draft.parentId)tools.append(link(g.art?'Прошлая версия':'Вернуть правило','/lab?draft='+draft.parentId,'button quiet'));
    }
  }
  if(!draft&&'allowRemix' in item&&item.allowRemix){
    tools.append(signedIn?button('Сделать свою версию','primary',remix):link('Войти, чтобы сделать свою версию','/','button quiet'));
  }
  if(busy)tools.querySelectorAll('button').forEach(b=>b.disabled=true);
 }
 if(draft){
   try{
     const id='continue-'+draft.id;
     const resume=JSON.parse(sessionStorage.getItem(id)??'[]');
     sessionStorage.removeItem(id);
     if(Array.isArray(resume))for(const a of resume.slice(0,limit))if(!play(a))break;
   }catch{}
 }
 draw();
 return ()=>{shell.remove()}
}
