import { asksCloudTrail, createCloudTrail, validCloudTrail } from './cloud-trail.ts';
import {spaceSchema,type Item,type Job,type Kind,type Land,type Point,type Space,type Theme} from './space.ts';

type Mode='economy'|'creative'|'auto';
type Style={
  hero:Space['hero'];move:Space['move'];job:Job;shape:'chain'|'ring'|'aisles'|'lake';
  radius:number;stretch:number;rise:number;gravity:number;scenery:readonly Kind[];
};
const styles:Record<Theme,Style>={
  cloud:{hero:'dragon',move:'fly',job:'deliver',shape:'ring',radius:5.5,stretch:.86,rise:4,gravity:7,scenery:['house','tower','tree','lamp']},
  flat:{hero:'ant',move:'walk',job:'collect',shape:'aisles',radius:6,stretch:.65,rise:.35,gravity:12,scenery:['shelf','house','rock']},
  reef:{hero:'diver',move:'swim',job:'rescue',shape:'chain',radius:5.8,stretch:1.34,rise:1.4,gravity:4,scenery:['plant','rock','tower','lamp']},
  orbit:{hero:'pilot',move:'walk',job:'grow',shape:'chain',radius:6,stretch:1.08,rise:.6,gravity:3,scenery:['tower','lamp','rock','star']},
  park:{hero:'builder',move:'walk',job:'build',shape:'ring',radius:7.5,stretch:1.12,rise:.4,gravity:10,scenery:['tree','lamp','shop']},
  market:{hero:'cat',move:'walk',job:'explore',shape:'aisles',radius:6.8,stretch:1.48,rise:.3,gravity:11,scenery:['shelf','shelf','shop','lamp']},
  volcano:{hero:'dragon',move:'fly',job:'explore',shape:'chain',radius:6,stretch:.92,rise:7,gravity:8,scenery:['rock','rock','lamp']},
  forest:{hero:'cat',move:'walk',job:'explore',shape:'ring',radius:7.5,stretch:1.04,rise:.65,gravity:10,scenery:['tree','tree','rock','lamp']},
  ice:{hero:'dragon',move:'walk',job:'freeze',shape:'lake',radius:9,stretch:.86,rise:.1,gravity:10,scenery:['rock','lamp','tree']}
};

export function asksCloudJump(text:string) {
  const idea=text.toLowerCase().replaceAll('ё','е');
  return /облак|облачк/.test(idea) && /касан|косну|каса[ею]|дотрон/.test(idea) &&
    /прыг|прыж/.test(idea) && /выше|высок/.test(idea) && /(?:^| )(?:три|3) секунд/.test(idea) &&
    !/не (?:прыг|кас|косн)|без облак/.test(idea);
}

type Intent={cloudJump:boolean;doubleJump:boolean;spring:boolean;theme:Theme;jobs:Job[];move:Space['move'];hero:Space['hero'];night:boolean;drift:boolean;glow:boolean;demanding:boolean};
function interpret(request:string):Intent|undefined{
  const text=request.toLowerCase().replaceAll('ё','е');
  const cloudJump=asksCloudJump(text);
  const freezing=/заморажив|замерза|замороз/u.test(text)&&/вод[ауые]|рек[ауе]|озер/u.test(text)&&/морожен|эскимо/u.test(text);
  if(!freezing&&/китен|маяк|гонк|гонят|наперегон/u.test(text))return;
  // Острова в небе: летающие, облачные, небесные, парящие; «острова в облаках / на облаках / в небе»; облачный город.
  // Движущиеся острова (T011): острова сами плывут или дрейфуют — тот же облачный мир с дрейфом, если на них что-то доставляют.
  const movingIslands=/(?:движущ|дрейфующ|плывущ|плавающ|плавуч|кочующ)[\p{L}]* остров|остров[\p{L}]* (?:движ|дрейфу|плыву|плава)/u.test(text)&&/достав|письм|почт|посыл|конверт|развоз|развез|разнос|разнош|разнес|отвоз/u.test(text);
  const flyingIslands=movingIslands||/(?:летающ|облачн|небесн|парящ)[\p{L}]* остров|остров[\p{L}]* (?:в|на|среди|над) (?:облак|неб)|облачн[\p{L}]* город|город.*на облаках/u.test(text);
  const theme:Theme|undefined=freezing?'ice'
    :flyingIslands?'cloud'
    :/мурав[\p{L}]*/u.test(text)&&/квартир|сахар/u.test(text)?'flat'
    :/подводн[\p{L}]* город|город под водой/u.test(text)?'reef'
    :/космическ[\p{L}]* (?:станц|ферм)|ферм[\p{L}]* в космосе|орбитальн[\p{L}]* станц/u.test(text)?'orbit'
    :/(?:^|[^\p{L}])парк(?:а|е|у|ом|и|ах|ов|ами|ам)?\s+аттракцион|луна[ -]парк/u.test(text)?'park'
    :/супермаркет/u.test(text)&&/кот|кошк|исслед/u.test(text)?'market'
    :/вулкан/u.test(text)&&/свобод|исслед|песочниц/u.test(text)?'volcano'
    :/лес/u.test(text)&&/пространств|открыт[\p{L}]* мир|свобод/u.test(text)?'forest'
    :cloudJump?'forest':undefined;
  if(!theme)return;
  const style=styles[theme];
  const explicit:readonly [Job,RegExp][]=[
    ['deliver',/достав|почтал|разнос[\p{L}]* почт|развоз|развез|разнош|разнес|отвоз/u],
    ['cook',/кафе|готов[\p{L}]* морожен|дела[\p{L}]* морожен/u],
    ['collect',/сахар/u],
    ['rescue',/спас[\p{L}]* (?:потер[\p{L}]* )?рыб|помо[\p{L}]* рыб/u],
    ['grow',/выращ|саж[\p{L}]* растен/u],
    ['build',/(?:^|[^\p{L}])(?:стро[\p{L}]*|постро[\p{L}]*|аттракцион[\p{L}]*)(?!\p{L})/u],
    ['explore',/исслед|секрет|тайник/u]
  ];
  let jobs=explicit.filter(([,pattern])=>pattern.test(text)).map(([job])=>job);
  if(freezing)jobs=jobs.includes('cook')?['cook','freeze']:['freeze'];
  else if(!jobs.length)jobs=[style.job];
  const doubleJump=/двойн[а-я]* прыж|прыг[а-я]* дважды|второй прыжок/.test(text);
  const spring=cloudJump||/батут|пружинн[а-я]* платформ/.test(text);
  const move=freezing||doubleJump||spring?'walk':/пла[вт]|ныря/u.test(text)?'swim'
    :/летать|летаю|летающ|лететь|на драконе/u.test(text)?'fly'
    :/машин|автомобил|ехать/u.test(text)?'drive'
    :/бегать|бегу/u.test(text)?'run':style.move;
  const hero=/дракон/u.test(text)?'dragon':/мурав/u.test(text)?'ant':/(?:^|\s)(?:кот|кошка)(?:\s|[,.!]|$)/u.test(text)?'cat':style.hero;
  const night=theme==='market'||/ноч[ьию]|ночн/u.test(text);
  const drift=theme==='cloud'&&(movingIslands||/остров[\p{L}]* (?:меня|движ)/u.test(text));
  const glow=/свети|светят|светящ/u.test(text);
  return {cloudJump,doubleJump,spring,theme,jobs,move,hero,night,drift,glow,demanding:jobs.length>1||freezing||drift||/огромн|потеряв|сложн|гигант/u.test(text)};
}

export function wantsSpace(text:string):boolean{return asksCloudTrail(text)||interpret(text)!==undefined}

function random(seed:number){
  let state=seed|0;
  return ()=>{
    state=(state+0x6D2B79F5)|0;
    let mixed=Math.imul(state^(state>>>15),1|state);
    mixed=Math.imul(mixed^(mixed>>>7),61|mixed)^mixed;
    return ((mixed^(mixed>>>14))>>>0)/4294967296;
  };
}
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
const rounded=(n:number)=>Math.round(n*100)/100;
const contains=(land:Land,p:Point)=>Math.hypot(p.x-land.x,(p.z-land.z)/land.stretch)<=land.r+1e-7;
const walking=(move:Space['move'])=>move!=='fly'&&move!=='swim';

function terrain(intent:Intent,rand:()=>number,count:number):Land[]{
  const style=styles[intent.theme];
  const variation=(width:number)=>(rand()-.5)*width;
  if(style.shape==='lake'){
    const radius=style.radius+variation(1.2);
    const gap=3.9+rand();
    const axis=rand()<.5?1:-1;
    return [
      {x:rounded(-axis*(radius+gap)),z:0,r:rounded(radius),stretch:style.stretch,height:1},
      {x:0,z:0,r:rounded(gap+1.3),stretch:1.6,height:0},
      {x:rounded(axis*(radius+gap)),z:0,r:rounded(radius),stretch:style.stretch,height:1.2}
    ];
  }
  const spread=walking(intent.move)?(.9*Math.min(1,style.stretch)):1.9;
  const step=style.radius*spread;
  const orientation=rand()<.5?1:-1;
  const lands:Land[]=[];
  for(let i=0;i<count;i++){
    let x:number,z:number;
    if(style.shape==='ring'){
      const angle=i/count*Math.PI*2;
      const ring=step/(2*Math.sin(Math.PI/count));
      x=Math.sin(angle)*ring;z=Math.cos(angle)*ring;
    }else if(style.shape==='aisles'){
      x=(i%2-.5)*step;z=(Math.floor(i/2)-(Math.ceil(count/2)-1)/2)*step;
    }else{
      x=(i-(count-1)/2)*step;z=Math.sin(i*1.42)*step*.53;
    }
    const r=style.radius*(1+variation(.23));
    lands.push({
      x:rounded(orientation*x+variation(step*.18)),
      z:rounded(z+variation(step*.18)),
      r:rounded(r),stretch:rounded(style.stretch+variation(.18)),
      height:rounded(style.rise*(.65+rand()*.8))
    });
  }
  return lands;
}

function candidate(intent:Intent,seed:number,salt:number,creative:boolean):Space{
  const rand=random(seed^Math.imul(salt+1,0x45d9f3b));
  const style=styles[intent.theme];
  const lands=terrain(intent,rand,(creative?5:3)+Math.floor(rand()*(creative?3:2)));
  const items:Item[]=[];
  const target=intent.theme==='ice'?1:(creative?3:2)+(creative&&rand()>.54?1:0);
  const add=(kind:Kind,land:number,behavior:Item['behavior']='still',scale=1,point?:Point)=>{
    const surface=lands[land];
    let x=surface.x,z=surface.z;
    if(point){x=point.x;z=point.z}
    else{
      let best=-1;
      for(let attempt=0;attempt<12;attempt++){
        const angle=rand()*Math.PI*2,rad=(.26+rand()*.51)*surface.r;
        const next={x:surface.x+Math.cos(angle)*rad,z:surface.z+Math.sin(angle)*rad*surface.stretch};
        const clearance=Math.min(...items.map(item=>distance(item,next)),5);
        if(clearance>best){best=clearance;x=next.x;z=next.z}
        if(clearance>=3.1)break;
      }
    }
    items.push({id:items.length,kind,x:rounded(x),z:rounded(z),land,behavior,scale:rounded(scale)});
  };
  const start={x:lands[0].x,z:lands[0].z};
  const quest=(kind:Kind,behavior:Item['behavior']='quest')=>{
    for(let i=0;i<target;i++)add(kind,1+i%(lands.length-1),behavior,.85+rand()*.26);
  };
  const food=intent.jobs.includes('cook');
  const delivery=intent.jobs.includes('deliver');
  const sources:Partial<Record<Job,Kind>>={deliver:food?'cafe':'mail',rescue:'nest',grow:'water'};
  const goals:Partial<Record<Job,Kind>>={deliver:food?'dragon':'house',collect:'sugar',rescue:'fish',grow:'plant',build:'ride',explore:'secret'};
  for(const job of intent.jobs){
    const source=sources[job],goal=goals[job];
    if(source)add(source,0,'quest',1.2);
    if(goal)quest(goal,job==='rescue'?'wander':'quest');
  }
  if(intent.spring)add('spring',0,'still',1,{x:start.x+2.6,z:start.z});
  if(food&&!delivery&&!intent.jobs.includes('freeze'))quest('cafe');
  if(intent.jobs.includes('freeze')){
    const water=lands[1];
    const direction=Math.sign(lands[0].x);
    add(food?'cafe':'icecream',0,'quest',1,{x:start.x-direction*2,z:start.z});
    add('water',1,'quest',1,{x:direction*(water.r-.75),z:0});
    add('gate',2,'quest');
  }
  if(intent.jobs.includes('build'))add('battery',0,'quest');
  if(intent.jobs.includes('explore')&&intent.night)add('lamp',0,'quest');
  for(let land=0;land<lands.length;land++){
    if(intent.theme==='ice'&&land===1)continue;
    for(let i=0;i<(creative?4:2);i++){
      const kind=style.scenery[(land+i+Math.floor(rand()*style.scenery.length))%style.scenery.length];
      add(kind,land,'still',.65+rand()*(intent.theme==='flat'?2.2:1.35));
    }
  }
  return {version:1,...(intent.cloudJump?{cloudJump:3 as const}:{}),...(intent.doubleJump?{doubleJump:true}:{}),seed,theme:intent.theme,hero:intent.hero,move:intent.move,lands,items,jobs:intent.jobs,target,
    night:intent.night,drift:intent.drift,glow:intent.glow,gravity:style.gravity,start};
}

// Test the shared segment between two terrain centers: every point on that
// segment belongs to at least one patch when their traversable extents overlap.
function joins(a:Land,b:Land){
  if(Math.abs(a.height-b.height)>2.5)return false;
  const deltaX=b.x-a.x,deltaZ=b.z-a.z;
  const aFraction=a.r/Math.hypot(deltaX,deltaZ/a.stretch);
  const bFraction=b.r/Math.hypot(deltaX,deltaZ/b.stretch);
  return aFraction+bFraction>1.015;
}

function accessible(world:Space,excludedLand?:number){
  const land=world.lands.map((surface,id)=>({surface,id})).filter(node=>node.id!==excludedLand);
  if(!walking(world.move))return land.map(node=>node.surface);
  const bridges=world.items.filter(item=>item.kind==='bridge'&&item.land!==excludedLand).map(item=>({
    x:item.x,z:item.z,height:world.lands[item.land].height,r:item.scale,stretch:3.4
  }));
  const surfaces=[...land.map(node=>node.surface),...bridges];
  const connected=new Set(surfaces.filter(surface=>contains(surface,world.start)));
  for(const surface of connected)for(const next of surfaces){
    if(!connected.has(next)&&joins(surface,next))connected.add(next);
  }
  return [...connected];
}

export function validSpace(world:Space):boolean{
  if(!spaceSchema.safeParse(world).success)return false;
  if(world.cloudTrail)return validCloudTrail(world);
  if(world.cloudJump && world.items.filter(i=>i.kind==='spring').length!==1)return false;
  if(new Set(world.jobs).size!==world.jobs.length||new Set(world.items.map(item=>item.id)).size!==world.items.length)return false;
  if((world.doubleJump||world.items.some(i=>i.kind==='spring'))&&!walking(world.move))return false;
  if(!world.lands.some(land=>contains(land,world.start)))return false;
  if(world.items.some(item=>!world.lands[item.land]||!contains(world.lands[item.land],item)))return false;

  const complete=accessible(world);
  const reach=(point:Point,surfaces=complete)=>surfaces.some(land=>contains(land,point));
  const count=(kind:Kind,surfaces=complete)=>{
    const preferQuestHouse=kind==='house'&&world.items.some(item=>item.kind==='house'&&item.behavior==='quest');
    return world.items.filter(item=>item.kind===kind&&(!preferQuestHouse||item.behavior==='quest')
      &&surfaces.includes(world.lands[item.land])).length;
  };
  if(world.items.some(item=>(item.behavior==='quest'||item.behavior==='wander')&&!complete.includes(world.lands[item.land])))return false;
  const enough=(kind:Kind)=>count(kind)>=world.target;
  const food=world.jobs.includes('cook');
  if(food){
    const usedAsSource=world.jobs.includes('deliver')||world.jobs.includes('freeze');
    if(usedAsSource?count('cafe')===0:!enough('cafe'))return false;
  }

  const gates=world.items.filter(item=>item.kind==='gate');
  const water=world.items.find(item=>item.kind==='water');
  for(const job of world.jobs){
    switch(job){
      case 'deliver':
        if(food?!enough('dragon'):count('mail')===0||!enough('house'))return false;
        break;
      case 'collect':
        if(!enough('sugar'))return false;
        break;
      case 'rescue':
        if(count('nest')===0||!enough('fish'))return false;
        break;
      case 'grow':
        if(count('water')===0||!enough('plant'))return false;
        break;
      case 'build':
        if(!enough('ride')||(world.items.some(item=>item.kind==='battery')&&count('battery')===0))return false;
        break;
      case 'explore':
        if(!enough('secret')||(world.items.some(item=>item.kind==='lamp')&&count('lamp')===0))return false;
        break;
      case 'freeze': {
        if(!water||!enough('gate')||!walking(world.move))return false;
        const dry=accessible(world,water.land);
        if(!reach(water,dry)||count(food?'cafe':'icecream',dry)===0)return false;
        if(gates.filter(gate=>complete.includes(world.lands[gate.land])&&!reach(gate,dry)).length<world.target)return false;
        break;
      }
    }
  }
  return true;
}

const cache=new Map<string,Space>();
function score(world:Space){
  const goals=world.items.filter(item=>item.behavior==='quest'||item.behavior==='wander');
  const coverage=new Set(goals.map(item=>item.land)).size;
  const radius=goals.reduce((sum,item)=>sum+Math.min(distance(item,world.start),32),0);
  const clearance=goals.reduce((sum,item)=>sum+Math.min(5,...world.items.filter(other=>item!==other).map(other=>distance(item,other))),0);
  return coverage*10+(radius+clearance)/Math.max(1,goals.length);
}

export function generateSpace(text:string,seed:number,mode:Mode):Space|undefined{
  const id=Number.isFinite(seed)?(Math.trunc(seed)&0x7FFFFFFF):0;
  if(asksCloudTrail(text))return createCloudTrail(id);
  const intent=interpret(text);
  if(!intent)return;
  const creative=mode==='creative'||mode==='auto'&&intent.demanding;
  // Keep only interpreted parameters as cache keys. The original request is transient.
  const key=JSON.stringify([intent,id,creative]);
  const saved=cache.get(key);
  if(saved)return structuredClone(saved);
  let best:Space|undefined;
  let bestScore=-Infinity;
  const limit=creative?8:3;
  for(let offset=0;offset<limit;offset++){
    const world=candidate(intent,id,offset,creative);
    if(!validSpace(world))continue;
    const quality=creative?score(world):0;
    if(quality<=bestScore)continue;
    best=world;bestScore=quality;
    if(!creative)break;
  }
  if(!best)return;
  if(cache.size>=64)cache.delete(cache.keys().next().value!);
  cache.set(key,best);
  return structuredClone(best);
}
