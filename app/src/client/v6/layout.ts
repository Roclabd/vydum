import {validateV6,type GameV6} from '../../shared/v6/contract.ts';
import {solveWalk} from '../../shared/mechanics/solve.ts';
import {type SimState} from '../../shared/v6/sim.ts';
import {node,button} from '../ui.ts';

type Plan={source:number;client:number;covered:number[]};
const storage=(id:string)=>'walk.layout.1.'+id;
const cell=(o:{x:number;y:number},g:GameV6)=>o.x+o.y*g.world.w;
function plan(game:GameV6):Plan{
  const at=(kind:'source'|'client')=>game.world.objects.find(o=>o.kind===kind);
  const a=at('source'),b=at('client');
  return {source:a?cell(a,game):-1,client:b?cell(b,game):-1,
    covered:game.world.objects.filter(o=>o.kind==='water'&&!o.vars?.light).map(o=>cell(o,game)).sort((x,y)=>x-y)};
}
export function encode(game:GameV6){
  const p=plan(game);
  return [p.source,p.client,...p.covered].join('.');
}
function replace(base:GameV6,p:Plan){
  const g=structuredClone(base);
  if(!g.world.objects.some(o=>o.kind==='source'))throw Error('Для этой игры перемещение недоступно.');
  for(const o of g.world.objects){
    if(o.kind==='source'||o.kind==='client'){
      const i=p[o.kind];o.x=i%g.world.w;o.y=Math.floor(i/g.world.w);
    }
    if(o.kind==='water')o.vars={...o.vars,light:p.covered.includes(cell(o,g))?0:1};
  }
  return validateV6(g);
}
export function restoreLayout(base:GameV6,id:string,owner:boolean){
  try{
    const code=owner?localStorage.getItem(storage(id)):new URLSearchParams(location.hash.slice(1)).get('layout');
    if(!code||code.length>160||!/^\d{1,3}(\.\d{1,3})+$/.test(code))return base;
    const [source,client,...covered]=code.split('.').map(Number);
    const g=replace(base,{source,client,covered});
    if(encode(g)!==code||!solveWalk(g,{states:2000}))return base;
    return g;
  }catch{return base}
}
export function saveLayout(id:string,g:GameV6){
  try{localStorage.setItem(storage(id),encode(g));return true}catch{return false}
}
export function relocate(state:SimState,g:GameV6){
  return {...state,down:false,objects:state.objects.map((o,i)=>{
    const base=g.world.objects[i];
    if(base.kind==='source'||base.kind==='client')return {...o,x:base.x,y:base.y};
    if(base.kind==='water')return {...o,vars:{...o.vars,light:base.vars?.light??0}};
    return o;
  })};
}
export function layoutEditor(board:HTMLElement,panel:HTMLElement,game:GameV6,state:SimState,
  preview:(s:SimState,changed:boolean)=>void,save:(g:GameV6)=>void){
  const width=game.world.w;
  const stack=[game];
  let cursor=0,selected=game.world.objects.find(o=>o.kind==='source')!.id;
  let drag:{id:number;start:number;x:number;y:number}|undefined;
  const buttons=Array.from(board.querySelectorAll('button'));
  const current=()=>stack[cursor];
  const object=(i:number)=>current().world.objects.find(o=>o.kind!=='hero'&&cell(o,game)===i);
  const from=()=>current().world.objects.find(o=>o.id===selected)!;
  const describe=(i:number)=>'ряд '+(1+Math.floor(i/width))+', место '+(i%width+1);
  const error=node('p',undefined,'notice');error.setAttribute('role','status');
  function change(p:Plan){
    try{
      const changed=replace(current(),p);
      if(encode(changed)===encode(current()))return;
      stack.splice(cursor+1);stack.push(changed);cursor++;render();
    }catch{error.textContent='Здесь уже кто-то есть. Выбери свободное место.'}
  }
  function select(i:number){
    const target=object(i);
    if(target&&['source','client','water'].includes(target.kind)){
      selected=target.id;render();return;
    }
    const kind=from().kind;
    if(target||state.hero===i){error.textContent='Здесь занято. Выбери свободное место.';return}
    if(kind==='source'||kind==='client')change({...plan(current()),[kind]:i});
    else error.textContent='Коснись ручья и выбери, где будет тень.';
  }
  function render(){
    const g=current(),o=from(),p=plan(g),kind=o.kind,index=cell(o,g);
    preview(relocate(state,g),encode(game)!==encode(g));
    buttons.forEach((b,i)=>b.classList.toggle('picked',i===index));
    const name=g.presentation.names?.[kind]??'Предмет';
    error.textContent='';
    const title=node('strong',name+' · '+describe(index));
    const desc=node('p',kind==='water'?'Поменяй освещение участка.':'Перетащи объект или коснись пустой клетки. Выбери воду, чтобы настроить тень.');
    const before=plan(game);
    const diff=node('div',undefined,'walk-preview');
    diff.setAttribute('aria-live','polite');
    for(const k of ['source','client'] as const)if(p[k]!==before[k])diff.append(node('p',(game.presentation.names?.[k]??k)+' → '+describe(p[k])));
    for(const i of new Set([...before.covered,...p.covered])){
      if(before.covered.includes(i)!==p.covered.includes(i))
        diff.append(node('p',describe(i)+' · '+(p.covered.includes(i)?'солнце → тень':'тень → солнце')));
    }
    const back=button('Отменить','quiet',()=>{cursor--;render()});back.disabled=cursor===0;
    const redo=button('Повторить','quiet',()=>{cursor++;render()});redo.disabled=cursor===stack.length-1;
    const apply=button('Сохранить карту','primary',()=>{
      if(!solveWalk(g,{states:2000})){error.textContent='Не нашли путь до цели. Передвинь объект ещё раз.';return}
      save(g);
    });
    apply.disabled=encode(game)===encode(g);
    panel.replaceChildren(title,desc);
    if(kind==='water'){
      const shaded=p.covered.includes(index);
      panel.append(button(shaded?'Открыть солнцу':'Добавить тень','quiet',()=>{
        change({...p,covered:shaded?p.covered.filter(i=>i!==index):[...p.covered,index]});
      }));
    }
    const local=p.client!==before.client||String(before.covered)!==String(p.covered);
    const note=local?'Гость и тень сохранятся только здесь и в полной ссылке.':'После переноса появится новая версия. Старая карта останется.';
    panel.append(diff,back,redo,apply,error,node('p',note));
  }
  const point=(e:PointerEvent)=>{
    const r=board.getBoundingClientRect();
    const x=Math.floor((e.clientX-r.left)*width/r.width),y=Math.floor((e.clientY-r.top)*game.world.h/r.height);
    return x>=0&&x<width&&y>=0&&y<game.world.h?x+y*width:-1;
  };
  function down(e:PointerEvent){
    if(!e.isPrimary||e.button!==0)return;
    const start=point(e);if(start<0)return;
    e.stopPropagation();board.setPointerCapture(e.pointerId);
    drag={start,id:e.pointerId,x:e.clientX,y:e.clientY};
    const o=object(start);
    if(o&&['source','client'].includes(o.kind)){selected=o.id;render()}
  }
  function moving(e:PointerEvent){
    if(!drag||drag.id!==e.pointerId||cell(from(),game)!==drag.start||from().kind==='water')return;
    const b=buttons[drag.start];b.style.translate=(e.clientX-drag.x)+'px '+(e.clientY-drag.y)+'px';b.classList.add('carried');
  }
  function release(e:PointerEvent){
    if(!drag||drag.id!==e.pointerId)return;
    const b=buttons[drag.start];b.style.removeProperty('translate');b.classList.remove('carried');drag=undefined;
    const end=point(e);if(end>=0&&e.type==='pointerup')select(end);
  }
  function keyboard(e:KeyboardEvent){
    if(e.code!=='Enter'&&e.code!=='Space')return;
    e.preventDefault();e.stopPropagation();
    const i=buttons.indexOf(e.target as HTMLButtonElement);if(i>=0)select(i);
  }
  const events=new AbortController(),opts={capture:true,signal:events.signal};
  board.addEventListener('pointerdown',down,opts);
  board.addEventListener('pointermove',moving,opts);
  for(const event of ['pointerup','pointercancel','lostpointercapture'] as const)board.addEventListener(event,release,opts);
  board.addEventListener('keydown',keyboard,opts);
  render();
  function command(text:string){
    const move=/^(?:перенеси|перемести|поставь)\s+(.+?)\s+(?:в )?ряд\s+(\d+)[, ]+\s*(?:место|клетка|клетку)\s+(\d+)[.!]?$/iu.exec(text.trim());
    if(!move)return false;
    const [,name,row,col]=move;
    const o=current().world.objects.find(p=>['source','client'].includes(p.kind)&&game.presentation.names?.[p.kind]?.toLowerCase()===name.toLowerCase());
    if(!o||+row<1||+row>game.world.h||+col<1||+col>width){
      error.textContent='Выбери предмет и свободное место внутри карты.';return true;
    }
    const i=(+row-1)*width+(+col-1);
    if(object(i)){error.textContent='Здесь занято. Выбери свободное место.';return true}
    selected=o.id;select(i);return true;
  }
  return {command,dispose(){events.abort();buttons.forEach(b=>{b.classList.remove('picked','carried');b.style.removeProperty('translate')})}};
}
