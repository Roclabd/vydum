import type {AnyDraft} from '../server/db.ts';
import {node,button,link} from './ui.ts';
const slot='adventure-v1';
function url(ids:string[],idx:number){
 return '/lab?draft='+encodeURIComponent(ids[idx])+'&trail='+ids.map(encodeURIComponent).join(',')
}
export function currentLevel(id:string){
 const ids=new URLSearchParams(location.search).get('trail')?.split(',')??[];
 const index=ids.indexOf(id);
 if(index<0||ids.length<2||ids.length>8||new Set(ids).size!==ids.length||ids.some(s=>!/^[-a-f0-9]{36}$/.test(s)))return;
 return {position:index+1,total:ids.length,next:index+1<ids.length?url(ids,index+1):undefined,first:url(ids,0)}
}
export function adventure(drafts:AnyDraft[]){
 const details=node('details',undefined,'adventure');
 const games=drafts.flatMap(d=>d.game.version===5?[{id:d.id,name:d.game.title,world:d.game.art?.world??'Небо'}]:[]);
 if(games.length<2)return details;
 const menu=node('summary','Собрать приключение'),body=node('div');
 details.append(menu,body);
 let ids:string[]=[];
 try{
  const list=JSON.parse(localStorage.getItem(slot)??'[]');
  if(Array.isArray(list))ids=[...new Set<string>(list.filter(id=>games.some(g=>g.id===id)))].slice(0,8)
 }catch{}
 function draw(){
  body.replaceChildren(node('p','Выбери от 2 до 8 игр по порядку. Маршрут сохранится в этом браузере.'));
  const row=node('div',undefined,'studio-row');
  const choices=node('select');
  choices.setAttribute('aria-label','Добавить уровень');
  for(const [i,g] of games.entries()){
   if(!ids.includes(g.id))choices.append(new Option((i+1)+'. '+g.name+' · '+g.world,g.id))
  }
  const add=button('Добавить','quiet',()=>{if(choices.value){ids.push(choices.value);update()}});
  add.disabled=!choices.options.length||ids.length>=8;
  row.append(choices,add);body.append(row);
  ids.forEach((id,i)=>{
   const g=games.find(item=>item.id===id)!;
   const level=node('div',undefined,'studio-row');
   const up=button('↑','quiet',()=>{ids.splice(i-1,0,...ids.splice(i,1));update()});
   up.disabled=!i;up.setAttribute('aria-label','Поднять уровень '+(i+1));
   const remove=button('×','quiet',()=>{ids.splice(i,1);update()});remove.setAttribute('aria-label','Убрать уровень '+(i+1));
   level.append(node('strong',(i+1)+'. '+g.name+' · '+g.world),up,remove);body.append(level)
  });
  if(ids.length>=2)body.append(link('Начать приключение',url(ids,0),'button primary','play'))
 }
 function update(){
  draw();try{localStorage.setItem(slot,JSON.stringify(ids))}catch{body.append(node('p','Маршрут доступен до перезагрузки.'))}
 }
 draw();return details
}
