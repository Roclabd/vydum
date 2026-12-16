import {type CoreGame,worlds,heroes,stickers,inputs,certify} from '../shared/core.ts';
import type {AnyDraft} from '../server/db.ts';
import {node,button} from './ui.ts';
import {api} from './api.ts';

import {sound} from './sound/runtime.ts';

export function melody(notes:string){
  void sound.unlock().then(()=>sound.motif([...notes].flatMap((note,i)=>{
    const hz=[0,262,294,330,392,440,523,587][+note];
    return hz?[{hz,at:i*.16,duration:.24,gain:.12,wave:'sine' as const}]:[];
  }), 'ui'));
}
function fields({title,heroName,items,law,program,art={}}:CoreGame){return {title,heroName,items,law,program,art}}
type Turn={game:CoreGame;question?:string;reply?:string};
export function studio(host:HTMLElement,draft:AnyDraft,base:CoreGame,show:(g:CoreGame,testing:boolean)=>void,close:()=>void,save:(d:AnyDraft)=>void){
 let line:Turn[]=[{game:base}],at=0,tab='Мир',focus=0,testing=false,pending=false,error='',query='';
 const panel=node('aside',undefined,'desk'), bar=node('div',undefined,'studio-bar');
 host.append(bar,panel);
 const endpoint='/drafts/'+draft.id+'/studio';
 const game=()=>line[at].game;
 const status=node('p','','studio-status');
 status.setAttribute('role','status');
 function refresh(){
  show(game(),testing);render()
 }
 function add(t:Turn){
  error='';line=line.slice(0,at+1);line.push(t);at++;refresh()
 }
 function edit(fn:(g:CoreGame)=>void){
  if(pending)return;
  const g=structuredClone(game());g.art??={};fn(g);
  if(!certify(g)){status.textContent='Оба правила должны работать. Попробуй другой ингредиент или цель поменьше.';return}
  if(JSON.stringify(fields(game()))!==JSON.stringify(fields(g)))add({game:g})
 }
 async function request(commit:boolean,text?:string){
  if(pending)return;
  pending=true;error='';render();
  try{
   const body={edits:fields(game()),save:commit,text,focus,history:line.slice(0,at+1).flatMap(t=>t.question?[t.question]:[]).slice(-3)};
   if(commit){const d=await api<AnyDraft>(endpoint,{body});if(panel.isConnected)save(d);return}
   const r=await api<{game?:CoreGame;reply:string;source:string}>(endpoint,{body});
   if(!panel.isConnected)return;
   if(!r.game){error=r.reply;return}
   query='';add({game:r.game,question:text,reply:r.source+' · '+r.reply});
  }catch(e){error=e instanceof Error?e.message:'Не получилось сохранить правку.'}
  finally{pending=false;if(panel.isConnected)render()}
 }
 function render(){
  const g=game(),a=g.art??{},p=g.program;
  const btn=(title:string,fn:()=>void,on=false,disabled=false)=>{
   const b=button(title,on?'primary':'quiet',fn);
   b.disabled=disabled||pending;return b
  };
  bar.replaceChildren(btn('↶',()=>{at--;error='';refresh()},false,!at),btn('↷',()=>{at++;error='';refresh()},false,at===line.length-1),
   btn(testing?'К правкам':'Играть',()=>{testing=!testing;refresh()},true),
   btn('Сохранить',()=>void request(true),false,!at),btn('Закрыть',()=>{if(!at||confirm('Закрыть без сохранения?')){bar.remove();panel.remove();close()}}));
  bar.children[0].setAttribute('aria-label','Отменить');bar.children[1].setAttribute('aria-label','Повторить');
  panel.replaceChildren();
  status.textContent=pending?'Проверяю правку…':error;
  panel.append(status);
  if(testing)return;
  const row=(...els:HTMLElement[])=>{const r=node('div',undefined,'studio-row');r.append(...els);panel.append(r);return r};
  row(...['Мир','Герой','Рецепт','Музыка','Диалог'].map(t=>btn(t,()=>{tab=t;error='';render()},t===tab))).classList.add('tabs');
  const label=(s:string)=>panel.append(node('strong',s));
  const rename=(value:string,fn:(g:CoreGame,s:string)=>void)=>{
   const input=node('input');input.value=value;input.maxLength=tab==='Мир'?36:28;input.setAttribute('aria-label','Новое имя');
   row(input,btn('Назвать',()=>{const name=input.value.trim();if(/\p{L}/u.test(name)&&(tab==='Мир'?/^[\p{L}«» -]+$/u:/^[\p{L} -]+$/u).test(name))edit(x=>fn(x,name));else status.textContent='Напиши имя буквами.'}))
  };
  if(tab==='Мир'){
   label('Где всё происходит?');
   row(...worlds.map((w,i)=>{const b=btn(w,()=>edit(x=>x.art!.world=w),(a.world??'Небо')===w);b.dataset.world=String(i);return b})).classList.add('swatches');
   label('Сколько собрать?');
   row(...[1,2,3].map(n=>btn(n+' × '+g.items[p.goal],()=>edit(x=>x.program.count=n),p.count===n)));
   label('Раунды · запасы меняются местами');
   row(...[1,2,3].map(n=>btn(String(n),()=>edit(x=>x.art!.rounds=n),(a.rounds??1)===n)),btn('Сменить правило',()=>edit(x=>x.law=x.law?0:1)));
   label('Название игры');rename(g.title,(x,s)=>x.title=s)
  }
  if(tab==='Герой'){
   label('Кто будет играть?');
   row(...heroes.map(h=>btn(h,()=>edit(x=>{x.title=x.title.replace(x.heroName,h);x.heroName=h;delete x.art!.creature}),!a.creature&&h===g.heroName)));
   label('Собери своего героя');
   if(a.creature)rename(g.heroName,(x,name)=>{x.title=x.title.replace(x.heroName,name);x.heroName=name});
   const c=a.creature??{body:'Круг',face:'Улыбка',tone:'Мята'};
   row(...(['Круг','Капля','Кубик'] as const).map(body=>btn(body,()=>edit(x=>x.art!.creature={...c,body}),body===a.creature?.body)));
   row(...(['Лимон','Мята','Персик','Сирень'] as const).map(tone=>btn(tone,()=>edit(x=>x.art!.creature={...c,tone}),tone===a.creature?.tone)));
   row(...(['Улыбка','Соня','Восторг'] as const).map(face=>btn(face,()=>edit(x=>x.art!.creature={...c,face}),face===a.creature?.face)));
   label('Примерь украшение');
   row(...(['Без шляпы','👑','🎩','🎀','🌸'] as const).map(h=>btn(h,()=>edit(x=>x.art!.hat=h),(a.hat??'Без шляпы')===h)));
  }
  if(tab==='Рецепт'){
   const r=p.rules[focus-2],idx=r?.give??focus;
   label('На поле выбери предмет или действие');
   if(r){
    const take=inputs(p,focus-2,g.law);
    label(g.verbs[focus-2]+' · нажми, чтобы убрать');
    row(...take.map((id,i)=>btn('− '+g.items[id],()=>edit(x=>x.program.rules[focus-2].take.splice(i,1)),true,take.length===1)));
    row(...g.items.slice(0,idx).map((s,i)=>btn('+ '+s,()=>edit(x=>x.program.rules[focus-2].take.push(i<2&&x.law?1-i:i)),false,take.length===3)))
   }
   label('Предмет · '+g.items[idx]);rename(g.items[idx],(x,s)=>x.items[idx]=s);
   row(...stickers.map(s=>btn(s,()=>edit(x=>{const arr=x.art!.icons??=x.items.map(()=>null);arr[idx]=s}),a.icons?.[idx]===s)))
  }
  if(tab==='Музыка'){
   label('Мелодия победы · меняй ноты касанием');
   const tune=a.tune??'00000000';
   row(...[...tune].map((v,i)=>btn(['–','До','Ре','Ми','Соль','Ля','До↑','Ре↑'][+v],()=>{
     const next=String((+v+1)%8);melody(next);edit(x=>x.art!.tune=tune.slice(0,i)+next+tune.slice(i+1))
   },v!=='0'))).classList.add('notes');
   row(btn('Послушать',()=>melody(tune)),btn('Сочинить',()=>{const s=Array.from({length:8},()=>1+Math.floor(Math.random()*7)).join('');melody(s);edit(x=>x.art!.tune=s)}),btn('Тишина',()=>edit(x=>x.art!.tune='00000000')))
  }
  if(tab==='Диалог'){
   label(focus>=2?'Меняем действие «'+g.verbs[focus-2]+'»':'Что поменяем в игре?');
   const log=node('div',undefined,'studio-chat');
   for(const t of line.slice(0,at+1))if(t.question)log.append(node('p',t.question,'mine'),node('p',t.reply));
   panel.append(log);log.scrollTop=log.scrollHeight;
   const form=node('form',undefined,'studio-row'),input=node('input');
   input.placeholder='Напиши, что изменить';input.maxLength=220;input.value=query;input.disabled=pending;
   input.oninput=()=>query=input.value;
   form.onsubmit=e=>{e.preventDefault();if(query.trim())void request(false,query.trim())};
   const submit=button('Отправить','primary');submit.disabled=pending;
   form.append(input,submit);panel.append(form);
   row(...['Придумай новый рецепт','Хочу кота в короне на Луне',focus>=2?'Добавь '+g.items[0]:'Сделай сложнее','Добавь музыку'].map(s=>btn(s,()=>{query=s;void request(false,s)})))
  }
 }
 render();
 return {select(i:number){if(pending||testing)return;focus=Math.max(0,i);tab=i<0?'Герой':'Рецепт';error='';refresh()},selected:()=>tab==='Рецепт'?focus:-1};
}
