import './rain.css';

export type PlotKind='soil'|'flower'|'lake'|'house'|'boat';
export type Plot={cell:number;kind:PlotKind;wet:number};
export type GardenFrame={plots:readonly Plot[];hero:number;water:number;down:boolean;night?:boolean};
export type RainInput={cell:number|null;down:boolean};
export type RainLayout={columns:number;rows:number;waterCapacity:number;wetCapacity?:number;tap:boolean;city:boolean};
const names:Record<PlotKind,string>={soil:'Земля',flower:'Цветок',lake:'Озеро',house:'Дом',boat:'Лодка'};
const skyCloud='<path d="M37 87C-3 87 0 42 32 41C30 10 69 -2 88 23C108 9 136 25 133 47C165 53 157 88 130 87Z" fill="#fcfcf6" stroke="#1b4162" stroke-width="4"/><path d="M18 71Q33 78 46 72Q65 86 83 77Q94 83 113 76Q135 82 147 67Q145 85 127 85H36Q22 84 18 71" fill="#c6e4ff"/><g fill="#18354b"><ellipse cx="62" cy="50" rx="4" ry="7"/><ellipse cx="106" cy="50" rx="4" ry="7"/></g><path d="M76 58Q84 68 92 58" stroke="#18354b" fill="none" stroke-width="3"/><g fill="#ffa68d"><ellipse cx="48" cy="59" rx="8" ry="4"/><ellipse cx="120" cy="59" rx="8" ry="4"/></g>';
const leaf='<path d="M32 57V31M32 50Q17 52 11 38Q25 37 32 50M32 45Q48 45 52 33Q38 32 32 45" stroke="#205c4e" stroke-width="3" fill="#7cca57"/>';
const lake='<ellipse cx="32" cy="45" rx="30" ry="14" fill="#2388c6" stroke="#133b64" stroke-width="2"/><path d="M10 41q5 4 11 0t11 0m-6 7q4 4 10 0t12 0" fill="none" stroke="#baf4ff" stroke-width="3"/>';
const illustrations:Record<PlotKind,string>={
  soil:'<path d="M4 54Q19 37 32 44Q46 41 60 54Z" fill="#8f503c"/><path d="M13 50l7 -2m20 0l6 1" stroke="#d8955e" stroke-width="3"/>',
  flower:leaf+'<path d="M24 13C23 -2 42 0 41 13C57 4 61 24 48 24C59 37 40 43 34 31C24 46 9 33 19 24C2 24 9 5 24 13Z" stroke="#7c3543" stroke-width="2" fill="#ff7865"/><circle cx="33" cy="21" r="9" fill="#ffe45e"/><path d="M30 19v3m6 -3v3" stroke="#724435" stroke-width="2"/>',
  lake,
  house:'<path d="M12 56V24L32 6L53 24V56Z" fill="#ffcf63" stroke="#864935" stroke-width="3"/><path d="M5 30L32 3L60 30Z" fill="#f4533b" stroke="#843235" stroke-width="3"/><path d="M25 57V37H39V57" fill="#35486b"/>',
  boat:lake+'<path d="M32 39V4L55 29H32" fill="#fffdf8" stroke="#244063" stroke-width="3"/><path d="M9 35H55L47 45H18Z" fill="#ff7240" stroke="#244063" stroke-width="3"/>'
};
function svg(content:string,viewBox='0 0 64 64'){
  const image=document.createElementNS('http://www.w3.org/2000/svg','svg');
  image.setAttribute('viewBox',viewBox);image.setAttribute('aria-hidden','true');
  image.innerHTML=content; // Constant local paths only.
  return image;
}
function part(tag:string,cls:string){
  const element=document.createElement(tag);element.className=cls;return element;
}
const pct=(value:number,max:number)=>Math.max(0,Math.min(100,100*value/Math.max(1,max)))+'%';

/** The caller runs shared/v6 tick(). All growth and rule changes come from its frames. */
export function rainView(layout:RainLayout,send?:(input:RainInput)=>void){
  const root=part('section','rain-world'),stage=part('div','rain-field'),meter=part('div','rain-meter');
  const weather=part('div','rain-weather'),drops=part('div','rain-drops'),supply=document.createElement('progress');
  const remaining=part('strong','rain-reserve'),status=part('div','rain-changes');
  status.setAttribute('role','status');status.dataset.voice='rain';
  root.setAttribute('aria-label',layout.city?'Город облачка':'Сад облачка');
  if(!send)root.classList.add('rain-sample');
  supply.max=layout.waterCapacity;supply.setAttribute('aria-label','Осталось воды');
  meter.append(remaining,supply);
  const cloud=svg(skyCloud,'0 0 160 96');
  weather.append(cloud,drops);
  for(let i=0;i<8;i++){
    const drop=part('i','rain-drop');
    drop.style.left=(i*13+2)+'%';drop.style.animationDelay=-(i*137%470)+'ms';drops.append(drop);
  }
  const {columns,rows}=layout;
  stage.style.setProperty('--across',String(columns));stage.style.setProperty('--rows',String(rows));
  const controls=new Map<number,HTMLButtonElement>();
  let pointer:number|undefined,key:string|undefined,active:number|null=null,disposed=false;
  function press(cell:number|null){
    if(!send||disposed||cell===active)return;
    active=cell;send({cell,down:cell!==null});
  }
  function stop(){
    pointer=undefined;key=undefined;press(null);
  }
  for(let cell=0;cell<rows*columns;cell++){
    const b=document.createElement('button');b.type='button';b.className='rain-bed';b.dataset.cell=String(cell);
    b.disabled=!send;
    const icon=part('span','rain-object'),bar=part('span','rain-wet');
    bar.append(part('i','rain-fill'));
    b.append(icon,bar);stage.append(b);controls.set(cell,b);
    b.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0||pointer!==undefined||key)return;
      pointer=e.pointerId;b.setPointerCapture(pointer);press(cell);
    };
    b.onpointermove=e=>{
      if(pointer!==e.pointerId||layout.tap)return;
      const under=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLButtonElement>('.rain-bed');
      press(under&&stage.contains(under)?Number(under.dataset.cell):null);
    };
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>{if(pointer===e.pointerId)stop()};
    b.onkeydown=e=>{
      if(e.code!=='Space'&&e.code!=='Enter')return;
      e.preventDefault();if(e.repeat||key||pointer!==undefined)return;
      key=e.code;press(cell);
    };
    b.onkeyup=e=>{if(key===e.code){e.preventDefault();stop()}};
    b.onblur=()=>{if(key)stop()};
    b.onclick=e=>{if(e.detail===0&&!key&&pointer===undefined&&active===null){press(cell);stop()}};
  }
  stage.append(weather);root.append(meter,stage,status);
  if(send){window.addEventListener('blur',stop);document.addEventListener('visibilitychange',stop)}
  function paint(frame:GardenFrame){
    root.classList.toggle('rain-night',!!frame.night);
    const reserve='Вода '+frame.water+' / '+layout.waterCapacity;
    if(remaining.textContent!==reserve)remaining.textContent=reserve;
    supply.value=frame.water;
    weather.style.left='clamp(min(14%,63px), '+(100*((frame.hero%columns)+.5)/columns)+'%, max(86%,100% - 63px))';
    weather.style.top=(100*Math.floor(frame.hero/columns)/rows)+'%';
    weather.classList.toggle('raining',frame.down);
    const changes:string[]=[];
    for(const plot of frame.plots){
      const b=controls.get(plot.cell);
      if(!b)continue;
      if(b.dataset.kind!==plot.kind){
        if(b.dataset.kind)changes.push(names[plot.kind]+' на участке '+(plot.cell+1));
        b.dataset.kind=plot.kind;b.firstElementChild!.replaceChildren(svg(illustrations[plot.kind]));
      }
      b.classList.toggle('under-cloud',plot.cell===frame.hero);
      b.style.setProperty('--wet',pct(plot.wet,layout.wetCapacity??30));
      b.setAttribute('aria-label',names[plot.kind]+', участок '+(plot.cell+1)+', влажность '+plot.wet);
    }
    if(changes.length)status.textContent=changes.join('. ');
  }
  return {root,paint,dispose(){
    stop();disposed=true;window.removeEventListener('blur',stop);document.removeEventListener('visibilitychange',stop);root.remove();
  }};
}
