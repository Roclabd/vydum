export type Point={x:number;z:number};
export type Mode='search'|'race'|'build';
export const origin={x:0,z:13},baby={x:-10,z:-1},beacon={x:0,z:-14};
export const patches=[
  {name:'Лес на спине',x:0,z:11,r:7,height:1.6,lift:.15},
  {name:'Ухо и водопад',x:-10,z:0,r:6,height:2.2,lift:.45},
  {name:'Маяк на макушке',x:0,z:-12,r:7,height:3,lift:1.65}
];
export const volcanoes=[
  {x:3.8,z:14.5,patch:0,r:2.05,height:3.8},
  {x:-13.8,z:-2.3,patch:1,r:2.15,height:4.25},
  {x:3.9,z:-14.55,patch:2,r:2.25,height:4.6}
];
export const craterRatio=.38;
export function thermalLift(p:Point){
  return Math.max(...volcanoes.map(vent=>4.5*clamp(1-distance(vent,p)/(vent.r+1.4),0,1)));
}
export const docks=[
  [{x:-4,z:7},{x:-8,z:4}],
  [{x:-8,z:-4},{x:-4,z:-8}],
  [{x:0,z:5},{x:0,z:-6}]
];
export const lots=[{x:1.75,z:13},{x:3,z:10},{x:-12,z:1},{x:-8,z:-2},{x:3,z:-11},{x:-3,z:-13}];
export const gate={x:0,z:0};
export const span=20;
export const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
export const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z);
export const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
export const blend=(a:Point,b:Point,t:number)=>({x:lerp(a.x,b.x,t),z:lerp(a.z,b.z,t)});
export const north=(angle:number)=>({x:Math.sin(angle),z:-Math.cos(angle)});
export const bearing=(p:Point,q:Point)=>Math.atan2(q.x-p.x,p.z-q.z);
export const turn=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
export const top=(i:number,phase:number)=>patches[i].height+patches[i].lift*phase;
export type Save={version:1;awake:boolean;bridges:number[];houses:number[];rescued:boolean};
export function parseSave(raw:string|null):Save|undefined{
  try{
    const v=JSON.parse(raw??'null');
    const indices=(a:unknown,n:number)=>Array.isArray(a)&&a.length<=n&&new Set(a).size===a.length&&a.every(i=>Number.isInteger(i)&&i>=0&&i<n);
    if(v?.version===1&&typeof v.awake==='boolean'&&typeof v.rescued==='boolean'&&indices(v.bridges,docks.length)&&indices(v.houses,lots.length))
      return {version:1,awake:v.awake,rescued:v.rescued,bridges:v.bridges,houses:v.houses};
  }catch{/* Corrupt local saves start from a safe, empty world. */}
}
export function unpack(raw:string|null):Save{
  return parseSave(raw)??{version:1,awake:false,rescued:false,bridges:[],houses:[]};
}
export function floor(p:Point,phase:number,bridges:readonly number[],volcanic=false){
  let y=0;
  patches.forEach((zone,i)=>{if(distance(zone,p)<=zone.r)y=Math.max(y,top(i,phase))});
  if(volcanic)for(const vent of volcanoes){
    const radius=distance(vent,p)/vent.r;
    if(radius<=1){
      const slope=clamp((1-radius)/(1-craterRatio),0,1);
      y=Math.max(y,top(vent.patch,phase)+vent.height*slope);
    }
  }
  for(const id of bridges){
    const [a,b]=docks[id],dx=b.x-a.x,dz=b.z-a.z;
    const t=clamp(((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz),0,1);
    if(distance(blend(a,b,t),p)<.94)y=Math.max(y,lerp(floor(a,phase,[],volcanic),floor(b,phase,[],volcanic),t)+.12);
  }
  return y;
}
export function shadowAt(time:number){
  const route=[origin,docks[0][0],baby,docks[1][1],beacon];
  let d=time*3.35;
  for(let i=1;i<route.length;i++){
    const len=distance(route[i-1],route[i]);
    if(d<len)return blend(route[i-1],route[i],d/len);
    d-=len;
  }
  return beacon;
}
export class Flight {
  save:Save;
  phase:number;
  pos={...origin}; heading=0; height=3.1; elapsed=0;
  speed=0; mode:Mode='search'; raceEnabled=true; result=''; following=false; blocked=false;
  history:Save[]=[];
  readonly volcanic:boolean;
  constructor(save:Save,volcanic=false){
    this.save=save;this.phase=Number(save.awake);this.volcanic=volcanic;
  }
  home(){
    this.pos={...origin};this.heading=0;this.speed=0;this.height=top(0,this.phase)+1.4;
    this.blocked=false;this.elapsed=0;this.result='';this.following=false;
  }
  select(mode:Mode){
    if(mode==='race'&&!this.raceEnabled)return;
    this.mode=mode;this.home();
  }
  setRace(enabled:boolean){
    this.raceEnabled=enabled;
    if(!enabled&&this.mode==='race')this.select('build');
  }
  land(point:Point,bridges:readonly number[]=this.save.bridges){
    return floor(point,this.phase,bridges,this.volcanic);
  }
  target(){
    if(this.mode==='search')return this.following?origin:baby;
    if(this.mode==='race')return beacon;
    return this.site().point;
  }
  site():{point:Point;id:number;kind:'bridge'|'house'|'full'}{
    const choices=[
      ...docks.flatMap((pair,id)=>this.save.bridges.includes(id)?[]:pair.map(point=>({point,id,kind:'bridge' as const}))),
      ...lots.flatMap((point,id)=>this.save.houses.includes(id)?[]:[{point,id,kind:'house' as const}])
    ];
    return choices.sort((a,b)=>distance(a.point,this.pos)-distance(b.point,this.pos))[0]??{point:origin,id:-1,kind:'full' as const};
  }
  get action(){
    if(this.result)return 'Ещё раз';
    if(this.mode==='build'){
      const site=this.site();
      if(site.id>=0&&distance(site.point,this.pos)<2.35)return site.kind==='bridge'?'Построить мост':'Поставить дом';
    }
    if(this.mode==='search'&&distance(this.pos,this.target())<2.8)return this.following?'Мы дома!':'Позвать малыша';
    if(this.mode==='race'&&!this.elapsed)return 'Старт';
    return this.save.awake?'Усыпить великана':'Разбудить великана';
  }
  act(){
    if(this.result){this.home();return}
    if(this.mode==='race'&&!this.elapsed){this.elapsed=.001;return}
    if(this.mode==='search'&&distance(this.pos,this.target())<2.8){
      if(this.following){this.save.rescued=true;this.result='Вы вместе вернулись в лес!'}
      else this.following=true;
      return;
    }
    const site=this.site();
    if(this.mode==='build'&&site.id>=0&&distance(site.point,this.pos)<2.35){
      this.history.push(structuredClone(this.save));
      if(site.kind==='bridge')this.save.bridges.push(site.id);
      else this.save.houses.push(site.id);
      return;
    }
    if(!this.save.awake||distance(this.pos,gate)>3.6)this.save.awake=!this.save.awake;
    else this.blocked=true;
  }
  undo(){const prior=this.history.pop();if(prior){this.save.bridges=prior.bridges;this.save.houses=prior.houses}}
  tick(dt:number,input:Point){
    const goal=Number(this.save.awake);
    this.phase+=clamp(goal-this.phase,-dt*.72,dt*.72);
    const power=this.result?0:Math.min(1,Math.hypot(input.x,input.z));
    if(this.mode==='race'&&!this.result&&(this.elapsed||power))this.elapsed+=dt;
    const wanted=power?bearing({x:0,z:0},input):this.heading;
    const angle=turn(this.heading,wanted);
    this.heading+=clamp(angle,-dt*5.6,dt*5.6);
    this.speed+=clamp(power*6.8*Math.max(0,Math.cos(angle))-this.speed,-dt*18,dt*12);
    const dir=north(this.heading);
    const next={x:clamp(this.pos.x+dir.x*this.speed*dt,-span,span),z:clamp(this.pos.z+dir.z*this.speed*dt,-span,span)};
    this.blocked=false;
    // The stone arch lifts clear of the central channel before it becomes passable.
    if(this.phase<.95&&distance(next,gate)<3.35){
      const k=3.36/Math.max(.01,distance(next,gate));next.x*=k;next.z*=k;this.blocked=true;
    }
    this.pos=next;
    const land=this.land(next);
    const lift=this.volcanic?thermalLift(next):0;
    const cruise=Math.max(land+.55,power?6.6:land?land+.55:2.4)+lift;
    this.height=Math.max(land+.55,this.height+clamp(cruise-this.height,-dt*3.3,dt*6));
    if(this.mode==='race'&&this.elapsed&&!this.result){
      if(distance(next,beacon)<2.35)this.result='Ты у маяка раньше тени!';
      else if(distance(shadowAt(this.elapsed),beacon)<2.35)this.result='Тень успела первой. Попробуй короткий путь!';
    }
  }
}
