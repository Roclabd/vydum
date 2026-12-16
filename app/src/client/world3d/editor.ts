import {adjacent,certifyWorld,moonWorld,xyzOf,type WorldSpec} from '../../shared/world3d/index.ts';
import {button,node} from '../ui.ts';
const key='moon-layout-v1';
export function savedMoon(){
 try{
  const {start,edges,limit}=JSON.parse(localStorage.getItem(key)??'{}');
  const spec=layout(start,edges,limit);
  if(certifyWorld(spec))return spec;
 }catch{}
 return moonWorld
}
function layout(start:number,edges:WorldSpec['edges'],limit:number):WorldSpec{
 if(!Array.isArray(edges)||edges.length>40||!Number.isInteger(start)||limit>12)throw Error();
 const ids=new Set([...moonWorld.nodes.map(n=>n.id),...edges.flat()]);
 return {...moonWorld,edges,start,limit,nodes:Array.from(ids,id=>({id,xyz:xyzOf(id)}))};
}
export function mapMaker(host:HTMLElement,current:WorldSpec,finish:(world?:WorldSpec)=>void){
 const panel=node('div',undefined,'maker');
 host.append(panel);
 const stack=[current];let from:number|null=null,mode='Мосты';
 const row=(...items:HTMLElement[])=>{const group=node('div',undefined,'world-controls');group.append(...items);panel.append(group)};
 function draw(){
  const w=stack.at(-1)!;
  const proof=certifyWorld(w);
  panel.replaceChildren();
  const choose=(s:string)=>button(s,s===mode?'primary':'quiet',()=>{from=null;mode=s;draw()});
  row(choose('Мосты'),choose('Старт'),button('Отменить','quiet',()=>{if(stack.length>1)stack.pop();from=null;draw()}));
  const help=node('p',mode==='Старт'?'Выбери, откуда начать путь к Луне.':from===null?'Нажми две соседние клетки, чтобы добавить или убрать мост. Между этажами получится лестница.':'От плитки '+(from+1)+' выбери соседнюю. Жёлтые уже соединены.');
  panel.append(help);
  const maps=node('div',undefined,'blueprint');panel.append(maps);
  for(let y=0;y<2;y++){
   const floor=node('div',undefined,'level-grid');
   maps.append(floor);floor.append(node('b',y?'Крыша':'Под столом'));
   for(let i=y*9;i<y*9+9;i++){
    const exists=w.nodes.some(n=>n.id===i);
    const b=button((i===w.start?'⚑ ':i===17?'☾ ':'')+(i+1),'quiet',()=>{
     if(mode==='Старт'){stack.push({...w,start:i});mode='Мосты'}
     else if(from===null)from=i;
     else if(from===i)from=null;
     else{
      const a=Math.min(from,i),b=Math.max(from,i);
      const edges=w.edges.filter(e=>!(e.includes(a)&&e.includes(b)));
      if(edges.length===w.edges.length)edges.push([a,b]);
      if(!edges.some(e=>e.includes(w.start))&&!moonWorld.nodes.some(n=>n.id===w.start)){help.textContent='Сначала перенеси старт.';return}
      stack.push(layout(w.start,edges,w.limit));from=null
     }
     draw()
    });
    b.disabled=mode==='Старт'?(!exists||i===17):from!==null&&from!==i&&!adjacent(from,i);
    b.classList.toggle('empty',!exists);b.classList.toggle('picked',i===from);
    for(const e of w.edges)if(e.includes(i)){
     const n=e[0]===i?e[1]:e[0];
     if(from===n)b.classList.add('joined');
     if(n>i)b.classList.add(n-i===1?'east':n-i===3?'south':'stairs');
     if(i-n===9)b.classList.add('stairs')
    }
    floor.append(b)
   }
  }
  function adjust(n:number){stack.push({...w,limit:w.limit+n});draw()}
  const minus=button('−','quiet',()=>adjust(-1)),plus=button('+','quiet',()=>adjust(1));
  minus.disabled=w.limit<=1;plus.disabled=w.limit>=12;
  row(minus,node('b','Ходов · '+w.limit),plus);
  const result=node('p',proof?'Шарик · '+proof.lift.length+' ходов   /   Камешек · '+proof.sink.length+' ходов':'Нужны два разных пути с переносом. Проверь мосты и ходы.');
  result.setAttribute('role','status');panel.append(result);
  const apply=button('Сохранить и играть','primary',()=>{
   if(!proof)return;
   try{localStorage.setItem(key,JSON.stringify({start:w.start,edges:w.edges,limit:w.limit}))}
   catch{result.textContent='Браузер не даёт сохранить карту.';return}
   panel.remove();finish(w)
  });
  apply.disabled=!proof;
  row(apply,button('Как было','quiet',()=>{stack.push(moonWorld);from=null;draw()}),button('Закрыть','quiet',()=>{panel.remove();finish()}));
  panel.append(node('small','Карта сохранится в этом браузере.'))
 }
 draw()
}
