import { type Space, type Kind, type Item, type Point } from './space.ts';
import { cloudDelay } from './cloud-trail.ts';
import {validSpace} from './space-gen.ts';

export function landAt(world:Space,p:Point) {
  return world.lands.findIndex(l => Math.hypot((p.x-l.x)/l.r,(p.z-l.z)/(l.r*l.stretch)) < .96);
}

export function moveObject(world:Space,id:number,p:Point) {
  const item=world.items.find(i=>i.id===id);
  const land=landAt(world,p);
  if(!item || land<0)throw Error('Поставь предмет на сушу, чуть дальше от края.');
  Object.assign(item,{land,x:p.x,z:p.z});
}

export function place(world:Space, kind:Kind, land=0, behavior:Item['behavior']='still') {
  const l=world.lands[land];
  if(!l || world.items.length>=128)throw Error('Здесь больше нет свободного места.');
  let id=0;
  while(world.items.some(i=>i.id===id)) id++;
  for(let i=0;i<80;i++){
    const angle=i*2.4,r=l.r*(.22+.62*i/80);
    const x=l.x+Math.cos(angle)*r,z=l.z+Math.sin(angle)*r*l.stretch;
    if(world.items.some(o=>Math.hypot(o.x-x,o.z-z)<1.8))continue;
    world.items.push({id,kind,land,x,z,scale:1,behavior});
    return id;
  }
  throw Error('Здесь тесно. Попробуй другой участок.');
}

function extraLand(w:Space) {
  if(w.lands.length>=16)throw Error('Места для ещё одного острова нет.');
  for(const ring of [20,34,50]) for(let i=0;i<12;i++){
    const x=Math.round(ring*Math.cos(i*Math.PI/6)),z=Math.round(ring*Math.sin(i*Math.PI/6));
    if(w.lands.some(l=>Math.hypot(l.x-x,l.z-z)<l.r*Math.max(1,l.stretch)+9))continue;
    w.lands.push({x,z,height:3,r:7,stretch:1});
    place(w,'secret',w.lands.length-1);
    return;
  }
  throw Error('Не нашлось места для острова.');
}

export type Change=(world:Space)=>void;
export function command(text:string):Change {
  const delay=cloudDelay(text);
  if(delay!==undefined)return w=>{
    if(!w.cloudTrail)throw Error('Это правило для тропы над облаками.');
    w.cloudTrail.delayMs=delay;
  };
  const t=text.toLowerCase().replaceAll('ё','е').trim();
  if(/(?:^|\s)(?:не|без)\s/.test(t))throw Error('Назови, что добавить. Для отмены нажми «Назад».');
  const changes:Change[]=[];
  if(/двойн[а-я]* прыж|второй прыжок/.test(t))changes.push(w=>{w.doubleJump=true});
  if(/обычный прыжок/.test(t))changes.push(w=>{delete w.doubleJump});
  if(/батут|пружинн[а-я]* платформ/.test(t))changes.push(w=>{place(w,'spring')});
  if(/ноч/.test(t))changes.push(w=>{w.night=true});
  if(/сделай день|верни день|дневн/.test(t))changes.push(w=>{w.night=false});
  if(/остров/.test(t)&&/меня|двиг|плыв|движ|перемещ/.test(t))changes.push(w=>{w.drift=true});
  if(/свети|сия|светящ/.test(t))changes.push(w=>{w.glow=true});
  if(/летать|летал|летает|полёт|полет/.test(t))changes.push(w=>{w.move='fly'});
  if(/добав|созда|постро/.test(t)&&/остров/.test(t))changes.push(extraLand);
  if(/магазин/.test(t))changes.push(w=>{const id=place(w,'shop');if(/морожен/.test(t))place(w,'icecream',w.items.find(i=>i.id===id)!.land)});
  if(/рыб/.test(t)&&/помо/.test(t))changes.push(w=>{
    const fish=w.items.filter(i=>i.kind==='fish');
    if(!fish.length)throw Error('В этом мире нет рыбок.');
    fish.forEach(i=>i.behavior='help');
  });
  if(/сложн|трудн/.test(t))changes.push(w=>{
    if(w.target>=12)throw Error('Задание уже самое длинное.');
    if(w.jobs.includes('freeze'))throw Error('Для переправы нужна только одна цель.');
    for(const goal of w.jobs){
      const kind=goalItem(w,goal);
      if(kind)place(w,kind,w.lands.length-1,kind==='fish'?'wander':'quest');
    }
    w.target++;
  });
  if(!changes.length)throw Error('Пока не понял. Попробуй «Сделай ночь» или «Добавь остров».');
  return w=>changes.forEach(change=>change(w));
}

export function historyOf(initial:Space) {
  const versions=[structuredClone(initial)];
  let cursor=0;
  return {
    get world(){return versions[cursor]},
    get canUndo(){return cursor>0},
    get canRedo(){return cursor+1<versions.length},
    undo(){if(cursor>0)cursor--},
    redo(){if(cursor+1<versions.length)cursor++},
    apply(change:Change){
      const next=structuredClone(versions[cursor]);
      change(next);
      if(!validSpace(next)) throw Error('Так до цели будет не добраться. Попробуй другое изменение.');
      if(JSON.stringify(next)===JSON.stringify(versions[cursor]))throw Error('Так уже и есть.');
      versions.splice(++cursor,versions.length,next);
      if(versions.length>40){versions.shift();cursor--}
    }
  };
}

// Animation affects a disposable copy only. NPC movement and the saved layout remain independent.
export function driftLands(w:Space) {
  const previous=w.lands.map(()=>0);
  let elapsed=0;
  return (dt:number)=>{
    if(!w.night || !w.drift)return;
    elapsed+=dt;
    const deltas=w.lands.map((l,index)=>{
      const offset=Math.sin(elapsed*.55)*(index%2?-1:1)*Math.min(3,l.r*.35);
      const dx=offset-previous[index];
      previous[index]=offset;
      l.x+=dx;
      return dx;
    });
    for(const item of w.items)item.x+=deltas[item.land];
  };
}

function goalItem(w:Space,job:Space['jobs'][number]):Kind|undefined {
  const goals:Partial<Record<Space['jobs'][number],Kind>>={
    deliver:w.jobs.includes('cook')?'dragon':'house',collect:'sugar',rescue:'fish',grow:'plant',build:'ride',explore:'secret',
  };
  return goals[job];
}
export function addJob(job:'collect'|'explore'|'grow'|'build'):Change {
  return w=>{
    if(w.jobs.includes(job)||w.jobs.includes('freeze'))throw Error('Попробуй другое задание.');
    w.jobs.push(job);
    if(job==='grow')place(w,'water',0,'quest');
    const kind=goalItem(w,job)!;
    for(let i=0;i<w.target;i++)place(w,kind,(i+1)%w.lands.length,'quest');
  };
}
