import {fixtureFrame,type Theme} from './fixture.ts';
import {node} from '../ui.ts';
import {guests,islands,linksFrom,paths,place,station,type Snapshot} from './model.ts';
export type Selected='cafe'|'customer'|'water';
const coords=(id:string)=>{
  const n=islands.find(p=>p.id===id)!;
  return {x:16+(n.x+11)*2.89,y:17+(n.z-10)*2.79};
};
const pics={shop:'<path fill="#ffe5ab" d="M12 26h40v29H12z"/><path fill="#6c392c" d="M35 35h11v20H35z"/><path fill="#81e1e4" d="M17 35h12v10H17z"/><path fill="#fa6655" d="M6 22 14 7h36l8 15v4q-5 9-13 1-7 8-13 0-7 8-13 0-7 8-13-1Z"/><path fill="#fffdf3" stroke="none" d="M18 22 22 8h7l-4 14Zm20 0L34 8h7l5 14Z"/>',
 pine:'<path fill="#af6747" d="M28 52h8v9h-8z"/><path fill="#208866" d="m32 3 19 29h-7l13 21H7l14-21h-7Z"/><path stroke="none" fill="#6ac589" d="m32 6-1 44-21 1 14-21h-7Z"/>',
 water:'<path d="M5 19q8-11 17 0t18 0 18 0M5 33q8-11 17 0t18 0 18 0M5 47q8-11 17 0t18 0 18 0" fill="none" stroke="#fff" stroke-width="5"/>',
 ice:'<path d="M32 5v54M9 18l46 28M9 46l46-28M24 10l8 8 8-8M24 54l8-8 8 8M9 28l12-3-3-12M55 36l-12 3 3 12M9 36l12 3-3 12M55 28l-12-3 3-12" fill="none" stroke="#185495" stroke-width="4"/>',
 cone:'<path d="M17 27h31L32 60Z" fill="#f2bc62"/><path d="M14 30C2 27 9 10 18 12 23-3 48 2 47 15 62 12 62 34 47 31 39 40 29 32 28 31Q21 39 14 30" fill="currentColor"/><path d="M21 16q3-5 9-5" stroke="white" stroke-width="4"/>'};
export function draw(kind:keyof typeof pics){
  const pic=document.createElementNS('http://www.w3.org/2000/svg','svg');
  pic.setAttribute('viewBox','0 0 64 64');pic.setAttribute('stroke','#392e42');pic.setAttribute('stroke-width','2.3');pic.setAttribute('stroke-linejoin','round');pic.setAttribute('stroke-linecap','round');pic.setAttribute('aria-hidden','true');
  pic.innerHTML=pics[kind];return pic;
}
export function landscape(s:Snapshot,theme:Theme,selection:Selected|undefined,pick:(id:string)=>void,select:(which:Selected)=>void){
  const {rules:r,trip:t}=s;
  const {world,presentation}=fixtureFrame(s,theme);
  const names=presentation.names;
  const wrap=node('div',undefined,'sundae-map'+(t.night?' night':'')+(selection?' arranging':''));
  wrap.dataset.theme=theme;
  const line=document.createElementNS('http://www.w3.org/2000/svg','svg');
  line.setAttribute('viewBox','0 0 100 100');line.setAttribute('preserveAspectRatio','none');line.setAttribute('aria-hidden','true');
  for(const path of paths){
    const a=coords(path.a),b=coords(path.b);
    const segment=document.createElementNS(line.namespaceURI,'line');
    for(const [key,n] of Object.entries({x1:a.x,x2:b.x,y1:a.y,y2:b.y}))segment.setAttribute(key,String(n));
    segment.setAttribute('class',[path.a,path.b].includes(station)?'crossing':'air-path');
    line.append(segment);
  }
  wrap.append(line,node('span',t.night?'Ночь':'День','sky-hour'));
  let drag:{key:Selected;x:number;y:number;id:number}|undefined;
  const near=linksFrom(t.at);
  for(const {id} of islands){
    const spot=node('button',undefined,'sundae-isle');spot.type='button';spot.dataset.spot=id;
    const {x,y}=coords(id);spot.style.left=x+'%';spot.style.top=y+'%';
    const item=id===r.cafe?'cafe':id===r.customer?'customer':id===station?'water':undefined;
    const name=item==='cafe'?names.source:item==='customer'?(t.won?names.served:theme==='cafe'?guests[t.order??0]:names.client):item==='water'?(t.ice?names.ice:names.water):place(id);
    const object=world.objects.find(o=>o.kind!=='hero'&&o.x===Number(id[2])&&o.y===Number(id[1]));
    if(object)spot.dataset.kind=object.kind;
    const edge=near.find(l=>l.to===id);
    spot.setAttribute('aria-label',name+', '+place(id)+(edge?', '+edge.length+' м':''));
    if(item)spot.dataset.object=item;
    if(item==='water'){spot.classList.add(t.ice?'frozen':'water');spot.append(draw(t.ice?'ice':'water'));if(r.shade)spot.classList.add('shade')}
    else if(item==='customer'&&theme!=='cafe')spot.append(node('span',undefined,'destination'));
    else if(item==='cafe'&&theme!=='cafe')spot.append(node('span',undefined,'depot'));
    else if(item==='customer')spot.append(node('span',undefined,'courier-face guest-'+(t.order??0)));
    else spot.append(draw(item==='cafe'?'shop':'pine'));
    if(t.at===id){spot.classList.add('occupied');spot.append(node('span',undefined,'courier-face courier'))}
    if(item||(edge&&t.order!==null&&!selection))spot.append(node('span',item?name:edge!.length+' м','station-name'));
    if(selection){
      spot.disabled=false;
      spot.classList.toggle('selected',item===selection);
      if(!item&&selection!=='water')spot.classList.add('vacant');
      spot.onpointerdown=e=>{
        if(!item||!e.isPrimary||e.button!==0)return;
        drag={key:item,x:e.clientX,y:e.clientY,id:e.pointerId};
        spot.setPointerCapture(e.pointerId);
      };
      spot.onpointermove=e=>{
        if(drag?.id!==e.pointerId||drag.key==='water')return;
        spot.style.setProperty('--shift',(e.clientX-drag.x)+'px '+(e.clientY-drag.y)+'px');
        spot.classList.add('moving');
      };
      spot.onpointercancel=()=>{drag=undefined;spot.style.removeProperty('--shift');spot.classList.remove('moving')};
      spot.onpointerup=e=>{
        if(drag?.id!==e.pointerId)return;
        const {key,x,y}=drag;drag=undefined;spot.style.removeProperty('--shift');spot.classList.remove('moving');
        if(Math.hypot(e.clientX-x,e.clientY-y)<6)return;
        spot.style.pointerEvents='none';
        const target=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-spot]');
        spot.style.pointerEvents='';
        select(key);
        if(target?.dataset.spot&&wrap.contains(target))pick(target.dataset.spot);
      };
      spot.onclick=()=>item?select(item):pick(id);
    }else{
      spot.disabled=!edge||t.won||t.order===null;
      if(edge&&!spot.disabled)spot.classList.add('near');
      spot.onclick=()=>pick(id);
    }
    wrap.append(spot);
  }
  return wrap;
}
