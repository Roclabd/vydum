import {sound as mixer} from '../sound/runtime.ts';
import '@fontsource-variable/montserrat';
import {bearing,clamp,distance,thermalLift,turn,type Mode,type Point} from './world.ts';
import {mapView} from './map.ts';
import {islandSlot,islandSnapshot,migrateIsland,restoreIsland,reviseIsland,saveKey} from './session.ts';
import './island.css';
import {mountWithSave,type StorageLink} from './sync.ts';

const modes:Record<Mode,string>={search:'Найти малыша',race:'Гонка',build:'Строить'};
const prompts:Record<Mode,string>={
  search:'Лети на зов малыша. У водопада позови его и возвращайся домой.',
  race:'Обгони тень до маяка. Разбуди великана в полёте или облети его через водопад.',
  build:'Лети к золотому кольцу. Соедини берега мостами и построй деревню.'
};
type IslandOptions={onExit?:()=>void;volcanic?:boolean;requested?:Mode;saveProfile?:string;preview?:boolean};

export function mountIsland(parent:HTMLElement,initial:Mode='search',slot=saveKey,options:IslandOptions={}){
  if(options.saveProfile&&slot===saveKey){
    const volcanic=options.volcanic===true;
    return mountWithSave(parent,options.saveProfile,volcanic?'volcanic':'island',islandSlot(slot,volcanic),
      raw=>migrateIsland(raw,initial,volcanic),
      (host,snapshot,save)=>mountIslandGame(host,initial,slot,options,{snapshot,save}),
      islandSnapshot(restoreIsland(null,options.requested??initial,volcanic)));
  }
  return mountIslandGame(parent,initial,slot,options);
}

export function mountIslandSnapshot(parent: HTMLElement, volcanic: boolean, snapshot: string | null,
  save?: StorageLink['save']) {
  return mountIslandGame(parent, volcanic ? 'race' : 'search', saveKey, { volcanic, preview: !save },
    { snapshot, save: save ?? (() => {}) });
}

function mountIslandGame(parent:HTMLElement,initial:Mode,slot:string,options:IslandOptions,synced?:StorageLink){
  const volcanic=options.volcanic===true;
  const storageKey=islandSlot(slot,volcanic);
  const root=document.createElement('section');root.className='archipelago';
  root.innerHTML=`
    <header><div><small>Выдум · Острова</small><h1><img class="island-mark" src="/assets/vydum-mark-v2.svg" alt="" width="20" height="20">${volcanic?'Вулканический архипелаг':'Архипелаг спящих великанов'}</h1></div>
    <div class="island-controls">
      <button class="exit" type="button" hidden>В студию</button>
      <button class="options" type="button" aria-label="Настройки" aria-expanded="false">•••</button>
    </div></header>
    <nav aria-label="Чем займёмся?"></nav>
    <div class="fly-zone" tabindex="0" aria-label="Полёт. Веди пальцем или нажимай стрелки. Пробел для действия">
      <div class="guide"><span class="needle">↑</span><strong></strong><span class="call">ııı</span><span class="race-timer" hidden></span></div>
      <button class="camera" aria-label="Вернуть камеру за спину">↻</button>
      <div class="stick" hidden><i></i></div>
      <div class="hand">↑<span>Веди пальцем</span></div>
      <div class="settings" hidden>
        <button class="audio">Включить звук</button>
        <button class="quality">Меньше деталей</button>
        <button class="map">Плоская карта</button>
        <button class="rescue">Вернуться в лес</button>
      </div>
    </div>
    <div class="flight-status" role="status" data-voice="island"></div>
    <footer><button class="undo" hidden>Отменить</button><button class="do"></button></footer>
    <details class="island-edit">
      <summary>Изменить игру</summary>
      <form>
        <input aria-label="Что изменить в игре?" placeholder="Убери гонку" maxlength="180" required>
        <button type="submit">Применить</button>
      </form>
      <button class="restore-race" type="button" hidden>Вернуть гонку</button>
      <p class="edit-result" role="status"></p>
    </details>
    <p class="save-result" role="status" hidden></p>`;
  parent.append(root);
  const el=<E extends HTMLElement=HTMLElement>(s:string)=>root.querySelector<E>(s)!;
  const zone=el('.fly-zone'),nav=el('nav'),hint=el('.hand'),message=el('.flight-status'),settings=el('.settings');
  const action=el<HTMLButtonElement>('.do'),undo=el<HTMLButtonElement>('.undo');
  const needle=el('.needle'),distanceText=el('.guide strong'),call=el('.call'),stick=el('.stick');
  const restoreRace=el<HTMLButtonElement>('.restore-race');
  el('.island-edit').hidden=options.preview===true;
  const timer=el('.race-timer'),saveResult=el('.save-result');
  const exit=el<HTMLButtonElement>('.exit');
  if(options.onExit){exit.hidden=false;exit.onclick=options.onExit}
  let saved=null;
  try{saved=synced?synced.snapshot:localStorage.getItem(storageKey)}
  catch{
    saveResult.hidden=false;
    saveResult.textContent='Сохранения недоступны на этом устройстве.';
  }
  const w=restoreIsland(saved,initial,volcanic);
  if(options.requested)w.select(options.requested);
  let live=true,frame=0,last=0,clock=0,yaw=0,low=false,muted=true,nextSound=0;
  let input:Point={x:0,z:0},drag:{id:number;x:number;y:number;yaw:number}|undefined;
  const keys=new Set<string>(),reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let view:ReturnType<typeof mapView>|undefined;
  let ready:'map'|'webgl'='webgl';
  const persist=()=>{
    try{
      if(synced)synced.save(islandSnapshot(w));
      else localStorage.setItem(storageKey,islandSnapshot(w));
      saveResult.hidden=true;
    }catch{
      saveResult.hidden=false;
      saveResult.textContent='Не удалось сохранить изменения на этом устройстве.';
    }
  };
  function say(text:string){if(message.textContent!==text)message.textContent=text}
  function update(){
    for(const b of nav.children){
      const button=b as HTMLButtonElement;
      button.hidden=button.dataset.mode==='race'&&!w.raceEnabled;
      const selected=String(button.dataset.mode===w.mode);
      if(b.getAttribute('aria-pressed')!==selected)b.setAttribute('aria-pressed',selected);
    }
    restoreRace.hidden=w.raceEnabled;
    timer.hidden=w.mode!=='race'||!w.elapsed;
    if(!timer.hidden){
      const time=Math.floor(w.elapsed)+' с';
      if(timer.textContent!==time)timer.textContent=time;
    }
    if(undo.hidden!==(w.mode!=='build'))undo.hidden=w.mode!=='build';
    if(undo.disabled!==!w.history.length)undo.disabled=!w.history.length;
    if(action.textContent!==w.action)action.textContent=w.action;
    if(w.result)say(w.result);
    else if(w.blocked)say('Здесь спит великан. Разбуди его или облети сбоку.');
    else if(volcanic&&thermalLift(w.pos)>1.2)say('Тёплый поток над вулканом поднимает тебя выше!');
    else if(w.mode==='search'&&w.following)say('Малыш летит за тобой. Вернитесь в лес!');
    else if(w.mode==='build'&&(w.save.houses.length||w.save.bridges.length))say('Домов '+w.save.houses.length+' из 6 · Мостов '+w.save.bridges.length+' из 3');
    else if(w.mode==='race'&&w.elapsed)say(w.save.awake?'Проход открывается. Лети к маяку!':'Облети великана слева или разбуди его.');
    else say(prompts[w.mode]);
  }
  function release(){
    keys.clear();input={x:0,z:0};drag=undefined;stick.hidden=true;
  }
  function menu(show:boolean){
    settings.hidden=!show;el('.options').setAttribute('aria-expanded',String(show));release();
  }
  function home(){release();w.home();yaw=0;update()}
  for(const mode of Object.keys(modes) as Mode[]){
    const b=document.createElement('button');b.type='button';b.textContent=modes[mode];b.dataset.mode=mode;
    b.onclick=()=>{menu(false);w.select(mode);yaw=0;persist();update()};nav.append(b);
  }
  function revise(request:string){
    const prior=w.mode;
    const edit=reviseIsland(w,request);
    el('.edit-result').textContent=edit.message;
    if(!edit.applied)return;
    release();
    if(prior!==w.mode)yaw=0;
    persist();update();
  }
  el<HTMLFormElement>('.island-edit form').onsubmit=event=>{
    event.preventDefault();
    revise(el<HTMLInputElement>('.island-edit input').value);
  };
  restoreRace.onclick=()=>revise('Верни гонку');
  el('.options').onclick=()=>menu(settings.hidden);
  el('.rescue').onclick=()=>{menu(false);home()};
  el('.camera').onclick=()=>{yaw=w.heading;release()};
  el('.audio').onclick=()=>{
    void mixer.unlock();muted=!muted;
    el('.audio').textContent=muted?'Включить звук':'Выключить звук';menu(false);
  };
  el('.quality').onclick=()=>{low=!low;view?.detail(low);el('.quality').textContent=low?'Больше деталей':'Меньше деталей';menu(false)};
  function useMap(){
    if(!live)return;
    view?.dispose();view=mapView(zone,w);ready='map';root.dataset.ready=ready;
    el('.camera').hidden=true;el('.quality').hidden=true;el('.map').textContent='Вернуть объём';
    yaw=0;release();
  }
  async function useWebGL(){
    try{
      const {scene}=await import('./scene.ts');
      if(!live)return;
      view?.dispose();view=undefined;
      view=scene(zone,w,useMap);view.detail(low);ready='webgl';root.dataset.ready=ready;
      el('.camera').hidden=false;el('.quality').hidden=false;el('.map').textContent='Плоская карта';
    }catch{useMap()}
  }
  el('.map').onclick=()=>{menu(false);if(ready==='map')void useWebGL();else useMap()};
  function act(){
    if(w.result){home();return}
    w.act();update();persist();
  }
  action.onclick=act;undo.onclick=()=>{w.undo();persist();update()};
  zone.onpointerdown=e=>{
    if(drag||!e.isPrimary||e.button!==0||!settings.hidden||(e.target as Element).closest('button'))return;
    const rect=zone.getBoundingClientRect();
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw};
    zone.setPointerCapture(e.pointerId);
    stick.hidden=false;hint.hidden=true;stick.style.left=e.clientX-rect.left+'px';stick.style.top=e.clientY-rect.top+'px';
    el('.stick i').style.transform='none';
  };
  zone.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const x=e.clientX-drag.x,z=e.clientY-drag.y,len=Math.max(54,Math.hypot(x,z));
    const a=drag.yaw;
    input={x:(x*Math.cos(a)-z*Math.sin(a))/len,z:(x*Math.sin(a)+z*Math.cos(a))/len};
    el('.stick i').style.transform='translate('+x/len*33+'px,'+z/len*33+'px)';
  };
  zone.onpointerup=zone.onpointercancel=zone.onlostpointercapture=e=>{if(e.pointerId===drag?.id)release()};
  function keyboard(e:KeyboardEvent){
    if((e.target as Element).closest('.island-edit'))return;
    if(e.key==='Escape'){menu(false);return}
    if(!settings.hidden||e.altKey||e.ctrlKey||e.metaKey)return;
    if(e.code==='Space'&&e.target===zone){e.preventDefault();if(!e.repeat&&e.type==='keydown')act();return}
    if(!['ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(e.key))return;
    e.preventDefault();hint.hidden=true;
    if(e.type==='keydown')keys.add(e.key);else keys.delete(e.key);
    input={x:Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft')),z:Number(keys.has('ArrowDown'))-Number(keys.has('ArrowUp'))};
  }
  root.addEventListener('keydown',keyboard);root.addEventListener('keyup',keyboard);
  function blur(){last=0;release()}
  window.addEventListener('blur',blur);document.addEventListener('visibilitychange',blur);
  function chirp(dist:number,angle:number){
    if(muted||clock<nextSound||w.mode!=='search'||w.result)return;
    nextSound=clock+.38+dist*.05;
    mixer.motif([0,1].map(i=>({wave:'sine',hz:530+i*130,endHz:890+i*130,
      gain:.12/(1+dist*.07),at:i*.14,duration:.14})), 'effects', {pan:Math.sin(angle)});
  }
  function loop(now:number){
    if(!live)return;
    frame=requestAnimationFrame(loop);
    if(!view||document.hidden||!settings.hidden){last=0;return}
    const dt=last?clamp((now-last)/1000,0,.1):0;last=now;clock+=dt;
    const count=Math.max(1,Math.ceil(dt*60));for(let i=0;i<count;i++)w.tick(dt/count,input);
    if(ready==='webgl')yaw+=turn(yaw,w.heading)*Math.min(1,dt*(reduce.matches?2:4.7));
    const target=w.target(),angle=turn(yaw,bearing(w.pos,target)),dist=distance(w.pos,target);
    const label=w.mode==='race'?'Маяк':w.mode==='search'?(w.following?'Лес':'Зов'):w.site().kind==='house'?'Дом':w.site().kind==='full'?'Готово':'Мост';
    needle.style.transform='rotate('+angle+'rad)';
    const text=label+' · '+Math.round(dist)+' м';
    if(distanceText.textContent!==text)distanceText.textContent=text;
    call.style.setProperty('--pulse',String(reduce.matches?1:1+.25*Math.sin(clock*9)));
    const bars='▮'.repeat(clamp(5-Math.floor(dist/5),1,5));if(call.textContent!==bars)call.textContent=bars;
    chirp(dist,angle);
    update();view.draw(clock,yaw,reduce.matches);
  }
  mixer.setWorld('island:'+w.mode);
  update();void useWebGL();frame=requestAnimationFrame(loop);
  return ()=>{
    live=false;cancelAnimationFrame(frame);view?.dispose();
    window.removeEventListener('blur',blur);document.removeEventListener('visibilitychange',blur);root.remove();
  };
}
