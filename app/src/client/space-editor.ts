import { button, node } from './ui.ts';
import { objectNames } from './space-catalog.ts';
import { command, moveObject, place, addJob, type Change, type historyOf } from '../shared/space-edit.ts';
import type { Space, Kind, Item } from '../shared/space.ts';

function picker<T extends string>(label:string, choices:readonly (readonly [T,string])[], value:T, set:(key:T)=>void) {
  const field=node('select');
  field.setAttribute('aria-label',label);
  for(const [id,name] of choices)field.add(new Option(name,id));
  field.value=value;
  field.onchange=()=>set(field.value as T);
  return field;
}

export function editor(host:HTMLElement, history:ReturnType<typeof historyOf>, base:Space, refresh:()=>void) {
  let selected=history.world.items.find(i=>i.kind==='cafe')?.id ?? history.world.items[0].id;
  const headline=node('h2','Мастерская');
  const message=node('p','Перетащи предмет на карте. Можно выбрать его в списке.','sp-note');
  message.setAttribute('role','status');
  const form=node('form'),input=node('input');
  input.placeholder='Что изменим?';
  input.maxLength=240;
  input.setAttribute('aria-label','Правка мира');
  form.append(input,button('Изменить','primary'));
  const board=node('canvas');
  board.className='sp-plan';
  board.width=840;board.height=620;
  board.setAttribute('aria-label','План мира сверху');
  const ctx=board.getContext('2d')!;
  const tools=node('div',undefined,'sp-tools'), options=node('div',undefined,'sp-tools');
  const diff=node('p',undefined,'sp-diff');
  const undo=button('Назад','outline',()=>{history.undo();draw()},'back');
  const redo=button('Повторить','outline',()=>{history.redo();draw()},'arrow');
  const compare=button('Сравнить','outline',b=>{
    comparing=!comparing;
    b.textContent=comparing?'Мои изменения':'Сравнить';
    paint();
  });
  let comparing=false;
  const versions=node('div',undefined,'sp-tools');
  versions.append(undo,redo,compare);
  host.append(headline,form,message,board,versions,diff,tools,options);

  function apply(change:Change) {
    try {
      history.apply(change);
      input.value='';
      message.textContent='Готово. Проверь в игре и сохрани версию.';
    } catch(e) {
      message.textContent=e instanceof Error?e.message:'Попробуй иначе.';
    }
    draw();
  }
  form.onsubmit=e=>{
    e.preventDefault();
    if(/верни как было|отмени/i.test(input.value)){undo.click();input.value='';return}
    try{apply(command(input.value))}catch(e){message.textContent=(e as Error).message}
  };
  let zoom=1,cx=0,cz=0;
  let drag:{id:number;x:number;z:number;pointer:number}|undefined;
  function paint(){
    const w=comparing?base:history.world;
    const left=Math.min(...w.lands.map(l=>l.x-l.r)),right=Math.max(...w.lands.map(l=>l.x+l.r));
    const top=Math.min(...w.lands.map(l=>l.z-l.r*l.stretch)),bottom=Math.max(...w.lands.map(l=>l.z+l.r*l.stretch));
    zoom=Math.min(750/(right-left),520/(bottom-top));
    cx=420-zoom*(left+right)/2;cz=310-zoom*(top+bottom)/2;
    ctx.fillStyle=w.night?'#181e4d':'#90dff0';ctx.fillRect(0,0,840,620);
    for(const l of w.lands){
      ctx.beginPath();ctx.ellipse(cx+l.x*zoom,cz+l.z*zoom,l.r*zoom,l.r*l.stretch*zoom,0,0,Math.PI*2);
      ctx.fillStyle=w.night?'#6961ae':'#bde98a';ctx.fill();ctx.strokeStyle='#ffffffa0';ctx.lineWidth=4;ctx.stroke();
    }
    for(const i of [...w.items].sort((a,b)=>Number(a.id===selected)-Number(b.id===selected))){
      const pos=drag?.id===i.id?drag:i;
      const x=cx+pos.x*zoom,y=cz+pos.z*zoom;
      const active=i.id===selected;
      ctx.beginPath();ctx.arc(x,y,(active?28:16)*Math.sqrt(i.scale),0,Math.PI*2);
      ctx.fillStyle=active?'#ffdc4c':i.behavior==='still'?'#e6fbff':'#ff9a83';ctx.fill();
      ctx.strokeStyle='#283962';ctx.lineWidth=active?5:2;ctx.stroke();
      ctx.fillStyle='#172650';ctx.font='bold 23px sans-serif';ctx.textAlign='center';
      ctx.fillText(objectNames[i.kind][0],x,y+8);
    }
    ctx.fillStyle='#fff';ctx.fillRect(0,0,840,42);ctx.fillStyle='#172650';ctx.textAlign='left';ctx.font='bold 26px sans-serif';
    ctx.fillText(comparing?'Сохранённая версия':objectNames[w.items.find(i=>i.id===selected)?.kind??'star']+' · вид сверху',18,30);
  }
  function point(e:PointerEvent){
    const box=board.getBoundingClientRect();
    return {x:((e.clientX-box.left)*840/box.width-cx)/zoom,z:((e.clientY-box.top)*620/box.height-cz)/zoom};
  }
  board.onpointerdown=e=>{
    if(comparing||drag)return;
    const p=point(e),dist=(i:Item)=>Math.hypot(i.x-p.x,i.z-p.z);
    const i=[...history.world.items].sort((a,b)=>dist(a)-dist(b))[0];
    if(dist(i)*zoom>48)return;
    selected=i.id;drag={...i,pointer:e.pointerId};board.setPointerCapture(e.pointerId);paint();
  };
  board.onpointermove=e=>{if(drag?.pointer===e.pointerId){Object.assign(drag,point(e));paint()}};
  board.onpointercancel=()=>{drag=undefined;paint()};
  board.onpointerup=e=>{
    if(drag?.pointer!==e.pointerId)return;
    const p=drag;drag=undefined;
    const i=history.world.items.find(i=>i.id===p.id)!;
    if(Math.hypot(p.x-i.x,p.z-i.z)*zoom>6)apply(w=>moveObject(w,selected,p));else draw();
  };
  function draw(){
    comparing=false;compare.textContent='Сравнить';
    const w=history.world, item=w.items.find(i=>i.id===selected)??w.items[0];
    selected=item.id;
    const change=(fn:(i:Item)=>void)=>apply(next=>fn(next.items.find(i=>i.id===selected)!));
    undo.disabled=!history.canUndo;redo.disabled=!history.canRedo;
    const changed=w.items.filter(i=>JSON.stringify(i)!==JSON.stringify(base.items.find(b=>b.id===i.id))).length;
    diff.textContent='Предметов изменено: '+changed+' · участков: '+base.lands.length+' → '+w.lands.length+' · цель: '+base.target+' → '+w.target+(w.night?' · ночь':' · день');
    tools.replaceChildren(
      picker('Предмет',w.items.map(i=>[String(i.id),objectNames[i.kind]+' '+(i.id+1)] as const),String(selected),v=>{selected=Number(v);draw()}),
      button('Меньше','outline',()=>change(i=>i.scale=Math.max(.35,i.scale-.2))),
      button('Больше','outline',()=>change(i=>i.scale=Math.min(3,i.scale+.2))),
      button('Сдвинуть','outline',()=>apply(next=>moveObject(next,item.id,{x:item.x+1,z:item.z}))),
      picker('Поведение',[['still','На месте'],['wander','Гуляет'],['follow','Идёт за мной'],['help','Помогает'],['quest','Задание']] as const,item.behavior,v=>change(i=>i.behavior=v)),
      button('Поднять землю','outline',()=>apply(n=>{n.lands[item.land].height+=.5})),
    );
    const add=picker('Что добавить',[['tree','Дерево'],['spring','Батут'],['lamp','Фонарь'],['house','Дом'],['shop','Магазин'],['bridge','Мост'],['dragon','Дракон'],['fish','Рыбка']] as const,'tree',()=>{});
    const job=picker('Цель',[['collect','Собрать сахар'],['grow','Вырастить сад'],['build','Построить парк'],['explore','Найти тайники']] as const,'collect',()=>{});
    options.replaceChildren(add,button('Добавить предмет','outline',()=>apply(n=>{selected=place(n,add.value as Kind,item.land)})),
      job,button('Добавить цель','outline',()=>apply(addJob(job.value as Parameters<typeof addJob>[0]))),
      button(w.night?'Сделать день':'Сделать ночь','outline',()=>apply(n=>{n.night=!n.night})),
      button('Ещё остров','outline',()=>apply(command('Добавь остров'))),
      button('Проверить в игре','primary',refresh,'play'));
    if(w.move==='walk'||w.move==='run'){
      options.prepend(button(w.doubleJump?'Обычный прыжок':'Двойной прыжок','outline',
        ()=>apply(command(w.doubleJump?'Обычный прыжок':'Двойной прыжок'))));
    }
    paint();
  }
  draw();
}
