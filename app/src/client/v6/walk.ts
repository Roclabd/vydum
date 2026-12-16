import { starfallLost, starfallMessage } from '../../shared/v6/starfall.ts';
import {listen,voiceAvailable,type Listening} from '../voice.ts';
import {sound} from '../sound/runtime.ts';
import {readFreeze,readRun,saveFreeze,saveRun} from './walk-save.ts';
import type {V6Draft,V6Published} from '../../server/db.ts';
import {BAG,COOK,CYCLE,DAY,SERVE_FULL,WINDOW_NIGHT} from '../../shared/mechanics/components.ts';
import {applyEdit,editOf,previewEdit,moveSource} from '../../shared/mechanics/edits.ts';
import { ruleEditor } from './rule-edit.ts';
import {TICK_MS,type GameV6} from '../../shared/v6/contract.ts';
import {around,passable,startState,stepToward,tick,type SimState,type SimObject} from '../../shared/v6/sim.ts';
import {api,ApiError} from '../api.ts';
import {kidUiEnabled} from '../kid-ui.ts';
import {hushVoice,say,voiceToggle} from '../names.ts';
import {node,button,link} from '../ui.ts';
import {qrLink} from '../share.ts';
import {draw} from '../delivery/map.ts';
import {encode,layoutEditor,relocate,restoreLayout,saveLayout} from './layout.ts';
import './walk.css';
import { heroStatus, heroStudio, paintHero } from '../studio/hero-art.ts';

export const walkPath=(id:string)=>'/lab?walk='+encodeURIComponent(id);
const shelfKey='vydum.walk.drafts';
let walkVoiceNoticeId=0;
const uuid=/^[a-f0-9-]{36}$/;
export function recentWalks():string[]{
  try {
    const ids:unknown=JSON.parse(localStorage.getItem(shelfKey)??'[]');
    return Array.isArray(ids)?ids.filter(i=>typeof i==='string'&&uuid.test(i)).slice(0,12):[];
  }catch{return []}
}
export function remember(id:string){
  try{localStorage.setItem(shelfKey,JSON.stringify([id,...recentWalks().filter(i=>i!==id)].slice(0,12)))}catch{/* optional index */}
}
type Entry=V6Draft|V6Published|{kind:'demo-replay';game:GameV6};
type Gesture={state:SimState;cell:number};
type Saved={game:GameV6;state:SimState;id:string};
const actionNames:Record<string,string>={source:'Станция',water:'Вода',client:'Гость',served:'Готово',stock:'Склад',flag:'Флаг',shade:'Тень',bridge:'Мост',ice:'Лёд',baby:'Малыш',friend:'Дома',house:'Гнездо'};

export function mountWalk(page:HTMLElement,item:Entry,navigate:(path:string)=>void,nickname:string|null,localVoice=false){
  if(item.game.revision.engine!=='v6.1'||!item.game.world.walk){
    page.append(node('h1',item.game.presentation.title),node('p','Эту карту пока нельзя открыть в мастерской доставки.'));
    return ()=>{};
  }
  const kid=kidUiEnabled();
  const playingDemo='kind' in item;
  const owner='parentId' in item;
  const publicEntry='author' in item?item:undefined;
  const credit=(item as Entry & {copyCredit?: {originalAuthor:string;copyAuthor:string}}).copyCredit;
  let baseGame=item.game,id=playingDemo?'':item.id,parent=owner?item.parentId:null;
  let game=playingDemo?baseGame:restoreLayout(baseGame,id,owner),state=startState(game);

  const customized=()=>encode(baseGame)!==encode(game);
  if(owner)remember(id);
  const {w,h}=game.world;
  const root=node('section',undefined,'walk-game');
  root.classList.toggle('kid-walk',kid);
  const label=(kind:SimObject['kind'])=>game.presentation.names?.[kind]??actionNames[kind]??'Дорожка';
  const position=(o:Pick<SimObject,'x'|'y'>)=>o.x+o.y*w;
  const has=(rule:string)=>game.rules.some(r=>r.id===rule);
  const starfall=has('starfall-serve'),hedgehog=has('hedgehog-open');
  const starterWalk=starfall||hedgehog;
  const drive=kid&&has('flee');
  const herd=has('follow')||drive,builder=has('take'),mail=label('source')==='почта',reef=game.presentation.hero==='turtle';
  const soundWorld=herd?'flock':mail?'robot':reef?'island:reef':builder?'island:bridge':'cafe';
  sound.setWorld(soundWorld);
  const timedDelivery=kid&&has('give-day');
  const iceBuilder=builder&&has('freeze'),delivery=has('give')||timedDelivery;
  const cargo=iceBuilder?'Льдины':builder?'Доски':mail?'Письма':reef?'Рыбки':'Порции';
  const unit=mail?'письмо':reef?'рыбку':'порцию';
  const board=node('div',undefined,'walk-grid');
  board.style.setProperty('--width-cells',String(w));board.style.setProperty('--height-cells',String(h));
  const map=node('div',undefined,'walk-map');
  const mapWindow=node('div',undefined,'walk-map-window');
  const mapControls=node('div',undefined,'walk-map-controls');
  const panLeft=button('←','quiet',()=>mapWindow.scrollBy({left:-132}));
  const panRight=button('→','quiet',()=>mapWindow.scrollBy({left:132}));
  panLeft.setAttribute('aria-label','Показать левую часть карты');
  panRight.setAttribute('aria-label','Показать правую часть карты');
  mapControls.append(panLeft,panRight);
  if(kid){mapWindow.append(board);map.append(mapControls,mapWindow)}
  function panState(){
    const rest=mapWindow.scrollWidth-mapWindow.clientWidth;
    mapControls.hidden=rest<=1;
    panLeft.disabled=mapWindow.scrollLeft<=1;
    panRight.disabled=mapWindow.scrollLeft>=rest-1;
  }
  root.dataset.theme=starfall?'starfall':hedgehog?'hedgehog':iceBuilder?'icebuilder':herd?'flock':builder?'build':reef?'reef':mail?'mail':'cafe';
  const title=node('h1',game.presentation.title);
  const goal=node('p',undefined,'walk-goal');
  const creditLine=credit?.originalAuthor&&credit.copyAuthor?
    'Автор оригинала: '+credit.originalAuthor+' · Копию сделал: '+credit.copyAuthor:
    publicEntry?.author?'Автор: '+publicEntry.author:'';
  const finish=node('section',undefined,'walk-finish');
  const publicationStatus=node('p',undefined,'walk-publication');
  publicationStatus.setAttribute('role','status');
  const tabs=node('div',undefined,'walk-tabs'),stats=node('div',undefined,'walk-stats'),tips=node('p',undefined,'walk-tips');
  const actions=node('div',undefined,'walk-actions'),extra=node('div',undefined,'walk-extra'),alert=node('p',undefined,'notice');
  const score=node('strong'),time=node('span'),meter=node('progress'),task=node('span');
  const warming=node('span',undefined,'walk-warming');
  const instruction=node('div',undefined,'walk-instruction');
  const speechButton=playingDemo?undefined:voiceToggle(()=>tips.innerText,'walk-listen','Озвучивать подсказки','Выключить озвучку');
  instruction.append(tips);
  if(speechButton)instruction.append(speechButton);
  meter.max=COOK;meter.setAttribute('aria-label','Готовность');
  stats.append(score,time,task,warming);tips.setAttribute('role','status');alert.setAttribute('role','alert');
  const hero=node('span',undefined,'walk-sprite walk-hero');
  hero.setAttribute('aria-hidden','true');
  const boxes:HTMLButtonElement[]=[];
  // Followers can share a cell with a crossing. Keep their movement independent
  // from the terrain, including the final step into the nest.
  const followers=new Map<string,HTMLElement>();
  const flockSize=state.objects.filter(o=>o.kind==='baby').length;
  let firstTurn=true;
  const undo:SimState[]=[],redo:SimState[]=[];
  const quickAction=node('div',undefined,'walk-quick-action');
  const cafeShortcuts=kid&&!playingDemo&&root.dataset.theme==='cafe'&&delivery;
  const cafeHasOrder=()=>(state.objects[state.heroIndex].vars.count??0)>0;
  const cafeUpper=button('Показать ход','quiet',()=>{if(cafeHasOrder())goToCafeGuest();else firstMove()});
  const cafeLower=button('К гостю','quiet',()=>{if(cafeHasOrder())firstMove();else goToCafeGuest()});
  const aboveLabel=cafeUpper.firstElementChild!,belowLabel=cafeLower.firstElementChild!;
  // Read only the real inventory, not the temporary state used to animate an example.
  // The held cooking control and both shortcut nodes stay attached as stock changes.
  function syncCafeShortcuts(){
    if(!cafeShortcuts)return;
    const ready=cafeHasOrder();
    const above=ready?'К гостю':'Показать ход',below=ready?'Показать ход':'К гостю';
    if(aboveLabel.textContent!==above)aboveLabel.textContent=above;
    if(belowLabel.textContent!==below)belowLabel.textContent=below;
  }
  function goToCafeGuest(){
    const cell=cellOf('client');
    if(!begin(cell))return;
    const tile=boxes[cell];
    if(!tile)return;
    // Reveal the chosen shore inside the scrollable board, never move the page or focus.
    const window=mapWindow.getBoundingClientRect(),target=tile.getBoundingClientRect(),padding=8;
    const left=target.left-window.left-padding,right=target.right-window.right+padding;
    if(right>0)mapWindow.scrollLeft+=right;
    else if(left<0)mapWindow.scrollLeft+=left;
  }
  const cafeEditor=()=>kid&&root.dataset.theme==='cafe'&&delivery&&has('freeze');
  let editTab:HTMLButtonElement|undefined;
  const afterWinEdit=button('Изменить игру','primary',()=>{
    const field=show('edit');
    if(!field)return;
    field.focus({preventScroll:true});
    field.scrollIntoView({block:'nearest'});
  },'edit');
  function syncEditEntry(){
    const visible=owner&&!playingDemo&&cafeEditor()&&mode==='play'&&state.won&&!canReplay();
    if(editTab)editTab.hidden=visible;
    if(visible){if(afterWinEdit.parentElement!==quickAction)quickAction.append(afterWinEdit)}
    else afterWinEdit.remove();
  }
  const layoutActive=()=>delivery&&(!cafeEditor()||!!editor);
  const drawInvite=button('Нарисуй своего героя','outline',()=>show('hero'));
  drawInvite.hidden=true;
  let mode:'play'|'edit'|'author'|'hero'='play',live=true,busy=false,target:number|null=null,held=false,pointer=-1;
  let editor:ReturnType<typeof layoutEditor>|undefined,recording:Listening|undefined;
  let dirty=false;
  let freeze:Gesture|undefined,proposal:GameV6|undefined,editText='',beforeEdit:Saved|undefined,afterEdit:Saved|undefined;
  let replay:Gesture|undefined,replayTicks=0,published='',grant=false;
  const replayAction=node('div',undefined,'walk-replay-action');
  const replayButton=button('Повторить мой ход','primary',()=>{
    if(!canReplay()||!freeze||replay)return;
    undo.push(state);redo.length=0;wonHere=false;replay=freeze;state=freeze.state;firstTurn=false;replayTicks=0;paint();tools();
    message('Повторяем ту же заморозку…');
  });
  replayAction.append(replayButton);
  function canReplay(){return mode==='play'&&!!freeze&&has('melt-now')}
  function syncReplay(){
    replayAction.hidden=!canReplay();
    replayButton.setAttribute('aria-disabled',String(!!replay));
  }
  let publicationVerified=false;
  let progressSound=-1,lastFlockCue=-Infinity;
  let wonHere=false;
  let pendingMelt:ReturnType<typeof setTimeout>|undefined;
  const clearMelt=()=>{clearTimeout(pendingMelt);pendingMelt=undefined};
  function trackProgress(){
    const goal=game.goal;
    const value=state.won?1:goal.type==='count'?
      state.objects.filter(o=>o.kind===goal.kind).length/goal.atLeast:0;
    if(value!==progressSound){progressSound=value;sound.setProgress(value)}
  }
  function playTick(prior:SimState,result:ReturnType<typeof tick>){
    const hero=state.objects[state.heroIndex];
    const pan=(x:number)=>.8*((x+.5)*2/w-1);
    const opts=(x:number)=>({world:soundWorld,pan:pan(x)});
    if(state.hero!==prior.hero)sound.cue('step',opts(hero.x));
    for(const event of result.fired){
      const cue=event.rule==='ready'?(mail?'letter':reef?'pickup':'cook'):
        event.rule==='take'?'pickup':mail&&['give','give-day','give-night'].includes(event.rule)?'letter':undefined;
      const o=cue&&state.objects.find(o=>o.id===event.obj);
      if(cue&&o)sound.cue(cue,opts(o.x));
    }
    const froze=new Set<string>();
    for(const change of result.became){
      const o=state.objects.find(o=>o.id===change.obj);
      if(!o)continue;
      if(change.kind==='ice'){
        froze.add(o.id);sound.cue('freeze',opts(o.x));
      }else if(change.kind==='water'){
        if(froze.has(o.id)){
          // Instant thaw is in the same engine tick. Let its crack be heard first.
          clearMelt();
          pendingMelt=setTimeout(()=>{
            pendingMelt=undefined;
            if(live&&mode==='play'&&!document.hidden)sound.cue('melt',opts(o.x));
          },165);
        }else if(prior.objects.find(p=>p.id===o.id)?.kind==='ice')sound.cue('melt',opts(o.x));
      }else if(change.kind==='bridge')sound.cue('bridge',opts(o.x));
    }
    if(herd&&(result.became.some(c=>c.kind==='friend')||
      state.tick-lastFlockCue>=4&&result.fired.some(e=>e.rule==='follow'||e.rule==='flee'))){
      const follower=state.objects.find(o=>{
        if(o.kind!=='baby'&&o.kind!=='friend')return false;
        const before=prior.objects.find(p=>p.id===o.id);
        return before?.kind==='baby'&&(o.kind==='friend'||o.x!==before.x||o.y!==before.y);
      });
      if(follower){lastFlockCue=state.tick;sound.cue('flock',opts(follower.x))}
    }
    trackProgress();
    if(state.won&&!prior.won)sound.cue('win',{world:soundWorld});
    else if(starfall&&starfallLost(state)&&!starfallLost(prior))sound.cue('lose',{world:soundWorld});
    else if(state.error==='limit'&&!prior.error)sound.cue('lose',{world:soundWorld});
  }
  const message=(text:string)=>{if(text!==tips.textContent){tips.textContent=text;if(!playingDemo)say(text)}};
  const objective=starfall?'Отведи гостей в кафе и собери три звезды':hedgehog?'Собери светлячков и освободи ёжика':drive?'Загнать овечек в загон':herd?'Привести стаю к гнезду':builder?'Дойти до флажка':
    reef?'Спасти рыбок':mail?'Доставить письмо':'Доставить мороженое';
  const victory=starfall?'Оба гостя получили звёздное мороженое!':hedgehog?'Ёжик добежал до норки!':drive?'Все овечки в загоне!':herd?'Вся стая дома!':builder?'Флажок достигнут!':
    reef?'Рыбки в безопасности!':mail?'Письмо доставлено!':'Заказ доставлен!';
  const rule=()=>starfall?(game.presentation.hints?.at(-1) ?? 'Уводи гостей из-под теней.'):
    hedgehog?'Клетка откроется сама, когда соберёшь достаточно светлячков.':drive?'Овечки отходят от тебя, когда ты к ним приближаешься.':
    herd&&!has('freeze')?'Дракончики идут за героем, пока он рядом.':
    timedDelivery?'Одни гости принимают заказ днём, другие — ночью.':
    has('melt-now')?'На солнце лёд тает, а в тени держится.':
    iceBuilder?'Льдина со склада замораживает клетку воды.':
    builder?'Доска со склада превращается в пролёт моста.':
    has('freeze')?(reef?'Рыбка превращает течение в коралловую переправу.':
      mail?'Письмо успокаивает грозовую тучу.':'Одна порция мороженого замораживает клетку воды.'):
    'Чтобы забрать '+unit+', удерживай палец у станции.';
  function updateSummary(){
    goal.textContent=[reef?'Черепаха':'Дракон',objective,rule().replace(/\.$/,'')].join(' · ');
    finish.replaceChildren(node('strong',owner&&!creditLine?nickname??'':''),node('p',rule()),publicationStatus);
  }
  function cellOf(kind:SimObject['kind']){const o=state.objects.find(x=>x.kind===kind);return o?position(o):-1}
  function objectAt(cell:number){return state.objects.find(o=>o.kind!=='hero'&&position(o)===cell)}
  function resetInput(){target=null;held=false;pointer=-1}
  function publicationFor(version:string){
    try{const ref=localStorage.getItem('walk.pub.'+version);return ref&&uuid.test(ref)?ref:''}catch{return ''}
  }
  async function checkPublication(){
    const version=id,ref=published;
    try{
      await api<V6Published>('/published/'+ref);
      if(!live||version!==id||ref!==published)return;
      publicationVerified=true;
      publicationStatus.textContent='Игра опубликована.';
    }catch(error){
      if(!live||version!==id||ref!==published)return;
      if(error instanceof ApiError&&error.status===404){
        published='';
        try{localStorage.removeItem('walk.pub.'+version)}catch{/* optional */}
      }else publicationStatus.textContent='Статус публикации пока неизвестен.';
    }
    if(mode==='author')authorRefresh();
  }
  function authorRefresh(){
    extra.replaceChildren();
    author();
  }
  function reachable(cell:number){
    const goals=new Set(passable(game,state,cell)?[cell]:around(game,cell).filter(c=>passable(game,state,c)));
    return goals.has(state.hero)||stepToward(game,state,goals)!==undefined;
  }
  function begin(cell:number,hold=false){
    if(mode!=='play'||busy||state.won||state.error||cell<0||cell>=w*h||replay)return false;
    if(!reachable(cell)){
      message(drive?'Здесь овечки не пройдут. Попробуй подойти к ним с другой стороны.':
        kid&&herd?'Здесь стае не пройти. Поищи путь к гнезду.':'Сюда пока нет пути. Сделай переправу.');
      return false;
    }
    firstTurn=false;
    undo.push(state);if(undo.length>80)undo.shift();redo.length=0;
    held=hold;target=cell;
    if(state.down){
      const prior=state,result=tick(game,state,{cell:null,down:false});
      state=result.state;playTick(prior,result);
    }
    advance();return true;
  }
  function end(){held=false;pointer=-1;if(target!==null&&objectAt(target)?.kind==='source'&&state.down)target=null}
  // A demonstration has its own clock and inventory. Only the player's state is persisted.
  const finger=node('span',undefined,'walk-finger');
  finger.setAttribute('aria-hidden','true');
  finger.innerHTML='<svg viewBox="0 0 42 46"><path fill="#fff3cd" stroke="#172e58" stroke-width="2.6" stroke-linejoin="round" d="M13 38 3 25Q1 20 7 21L13 26V6C13 1 20 1 20 6V17C20 12 26 12 27 17C29 14 33 16 33 20C36 18 40 20 39 25L37 35 33 42H16Z"/></svg>';
  const badge=node('span','Пример','walk-example');
  let demo:{frame:SimState;cell:number;age:number;done:number;tip:string}|undefined;
  function stopDemo(){
    if(!demo)return;
    const {tip}=demo;
    demo=undefined;finger.remove();badge.remove();paint();message(tip);
  }
  function firstMove(){
    const cell=cellOf(builder?'stock':'source');
    if(cell<0||state.won||target!==null||replay)return;
    const tip=tips.textContent??'';
    demo={frame:startState(game),cell,age:0,done:0,tip};
    finger.style.left=(cell%w+.5)*100/w+'%';
    finger.style.top=(Math.floor(cell/w)+.5)*100/h+'%';
    finger.classList.toggle('leftward',cell%w>=w-2);
    finger.classList.toggle('upward',Math.floor(cell/w)>=h-2);
    badge.textContent='Пример';
    board.append(finger);instruction.prepend(badge);
    message(builder?(iceBuilder?'Коснись склада, чтобы взять льдину.':'Коснись склада, чтобы взять доску.'):
      reef?'Удерживай сеть, чтобы освободить рыбку.':mail?'Удерживай почту, чтобы взять письмо.':'Держи палец на кафе, пока не появится порция.');
    renderFrame(demo.frame,cell);
  }
  function advanceDemo(d:NonNullable<typeof demo>){
    if(d.done){if(--d.done===0)stopDemo();return}
    if(++d.age<8)return;
    if(d.age>game.world.w*game.world.h*game.world.walk!.every+COOK+10){stopDemo();return}
    const result=tick(game,d.frame,{cell:d.cell,down:around(game,d.frame.hero).includes(d.cell)});
    d.frame=result.state;
    renderFrame(d.frame,d.cell);
    if(result.fired.some(e=>e.rule==='ready'||e.rule==='take')){
      d.done=13;
      badge.textContent='Готово!';
      finger.remove();
      message('Теперь твоя очередь!');
    }
  }
  function advance(){
    if(!live||leaveMoon||mode!=='play'||busy||state.won||state.error||document.hidden)return;
    if(demo){advanceDemo(demo);return}
    const goal=replay?.cell??target;
    const close=goal!==null&&around(game,state.hero).includes(goal);
    const kind=goal!==null?objectAt(goal)?.kind:undefined;
    const solid=goal!==null&&!passable(game,state,goal);
    const interact=close&&solid;
    const down=replay?replayTicks===0:interact;
    const prior=state;
    const result=tick(game,state,{cell:goal,down});state=result.state;
    if(kid&&result.became.length)animateMelt(prior,result.became);
    playTick(prior,result);
    const fired=(name:string)=>result.fired.some(e=>e.rule===name);
    if(fired('freeze')){
      if(!replay){
        freeze={cell:goal!,state:prior};
        if(kid&&owner)saveFreeze(id,freeze);
        syncReplay();
      }
      const left=state.objects[state.heroIndex].vars.count??0;
      message(fired('melt-now')?(iceBuilder?'Солнце растопило лёд! Дождись ночи и положи льдины к флагу.':'Солнце растопило лёд! Найди тень или дождись ночи.'):
        iceBuilder?(left?'Лёд держится! Продолжи мост к флагу.':'Путь готов. Коснись флага!'):
        herd?'Переход открыт. Веди малышей за собой.':
        left?'Переправа готова. Теперь коснись цели на другом берегу.':'Переправа готова. Вернись за грузом.');
    }else if(fired('ready'))message('Готово! Можно взять ещё или отправиться в путь.');
    else if(fired('take'))message(iceBuilder?'Льдина у тебя. Коснись воды у флажка.':'Доска у тебя. Коснись воды у флажка.');
    else if(interact&&kind==='stock')message((state.objects[state.heroIndex].vars.count??0)>=BAG?'В лапах нет места. Выбери воду у флага.':'Склад пуст. Отмени ход или начни сначала.');
    else if(fired('lay'))message('Пролёт готов. Можно идти дальше.');
    else if(fired('melt'))message('Солнечный лёд растаял. Переправа в тени держится.');
    else if(interact&&kind==='water'&&!prior.objects[prior.heroIndex].vars.count)message(iceBuilder?'Сначала возьми льдину на складе.':builder?'Сначала возьми доску на складе.':herd&&!has('cook')?'Обойди ручей снизу.':'Сначала возьми '+unit+' у станции.');
    else if(interact&&kind==='client'&&!fired('give')&&!fired('give-day')&&!fired('give-night')){
      const count=prior.objects[prior.heroIndex].vars.count??0;
      const waitsAtNight=(objectAt(goal!)?.vars.wet??0)>=WINDOW_NIGHT;
      message(timedDelivery&&count?(waitsAtNight?'Этот гость ждёт ночью.':'Этот гость ждёт днём.'):'Сначала возьми '+unit+'.');
    }
    else if(interact&&kind==='source'&&!held&&!fired('ready'))message('Подержи палец на станции, пока не заполнится полоска.');
    if(replay){
      replayTicks++;
      if(replayTicks>=14){replay=undefined;replayTicks=0;resetInput();tools()}
    }else if(goal!==null){
      if(state.hero===goal||(interact&&(!held||kind!=='source'))||(!reachable(goal)&&state.hero===prior.hero))target=null;
    }
    if(state.won){wonHere=true;resetInput();message(victory);tools()}
    if(state.error==='limit'){resetInput();message('Время вышло. Попробуй ещё раз.');tools()}
    paint();
  }
  function animateMelt(prior:SimState,changes:ReturnType<typeof tick>['became']){
    const ice=new Set(changes.filter(change=>change.kind==='ice').map(change=>change.obj));
    for(const change of changes){
      if(change.kind!=='water')continue;
      const before=prior.objects.find(o=>o.id===change.obj);
      if(!before||(before.kind!=='ice'&&!ice.has(change.obj)))continue;
      const cell=boxes[position(before)];
      const effect=node('span',undefined,'walk-melt');
      effect.setAttribute('aria-hidden','true');
      cell.append(effect);
      effect.addEventListener('animationend',()=>effect.remove(),{once:true});
      window.setTimeout(()=>effect.remove(),800);
    }
  }
  function artwork(kind:string){
    if(kind==='source'&&!mail&&!reef)return draw('shop');
    if(starfall&&(kind==='shade'||kind==='star'))return node('span',kind==='shade'?'◉':'★','walk-starter-glyph');
    if(hedgehog&&(kind==='star'||kind==='house'))return node('span',kind==='star'?'✦':'⌂','walk-starter-glyph');
    if(kind==='shade')return draw('pine');
    if(kind==='ice'||(kind==='stock'&&iceBuilder))return draw('ice');
    if(kind==='water')return draw('water');
    const icon=node('span',undefined,'walk-sprite walk-'+kind);
    if(kind==='flag')icon.textContent='⚑';
    return icon;
  }
  let drawn: string | undefined;
  let leaveMoon: (() => void) | undefined;
  function paint(){renderFrame(state,target)}
  function renderFrame(state:SimState,target:number|null){
    const inventory=state.objects[state.heroIndex].vars.count??0;
    syncCafeShortcuts();
    const heat=state.objects[state.heroIndex].vars.heat??0;
    const night=heat>=DAY;
    const source=state.objects.find(o=>o.kind==='source');
    const delivered=state.objects.filter(o=>o.kind==='friend').length;
    const flockProgress=(drive?'В загоне ':'Дома ')+delivered+' / '+flockSize;
    score.textContent=herd&&!source?flockProgress:cargo+' '+inventory+' / '+BAG;
    if(iceBuilder&&hero.dataset.load!==String(inventory)){
      hero.dataset.load=String(inventory);
      for (const load of hero.querySelectorAll('svg')) load.remove();
      hero.append(...Array.from({length:inventory},()=>draw('ice')));
    }
    time.textContent=has('clock')?(night?'Ночь · ':'День · ')+Math.ceil((night?CYCLE-heat:DAY-heat)/10)+' с':builder?'До флага':drive?'К загону':'Веди к гнезду';
    if(game.limit?.by==='ticks')time.textContent='Осталось '+Math.max(0,Math.ceil((game.limit.max-state.tick)/10))+' с';
    const customer=state.objects.find(o=>o.kind==='client');
    task.textContent=state.won?'Цель выполнена':customer?'Заказ · осталось '+(SERVE_FULL-(customer.vars.light??0)):builder?'На складе · '+(state.objects.find(o=>o.kind==='stock')?.vars.water??0):'Не отрывайся от малышей';
    if(herd&&source)task.textContent=state.won?(drive?'Все в загоне!':'Все дома!'):flockProgress;
    meter.hidden=!source||mode!=='play';meter.value=source?.vars.heat??0;
    warming.hidden=!source&&!iceBuilder;
    if(source||iceBuilder){
      const progress=source?.vars.heat??0;
      const thermal=night?'Ночью лёд держится':has('melt-now')?'На солнце лёд тает':'Лёд держится днём';
      warming.textContent=progress?'Готовность '+progress+' / '+COOK:reef||mail?'Неси к цели':thermal;
      warming.classList.toggle('hot',!night&&has('melt-now'));
    }
    if(starfall){
      score.textContent='Звёзды '+inventory+' / 3';
      time.textContent='Гости в кафе '+state.objects.filter(o=>o.kind==='friend'||o.kind==='served').length+' / 2';
      task.textContent=starfallMessage(state);
      meter.hidden=warming.hidden=true;
    }else if(hedgehog){
      const need=game.rules.find(r=>r.id==='hedgehog-open')?.if?.[0]?.value;
      score.textContent='Светлячки '+inventory+' / '+need;
      task.textContent=state.won?'Ёжик уже в норке':inventory>=Number(need)?'Клетка открыта':'Клетка пока закрыта';
      meter.hidden=warming.hidden=true;
    }
    drawInvite.hidden=!(kid&&owner&&mode==='play'&&state.won&&wonHere&&!game.presentation.heroArt&&
      root.dataset.theme==='cafe'&&!has('melt-now'));
    board.classList.toggle('dark',night);
    const route=new Set<number>();
    if(target!==null){
      const goals=new Set(passable(game,state,target)?[target]:around(game,target).filter(c=>passable(game,state,c)));
      let cur=state.hero;
      for(let i=0;i<w*h;i++){
        const next=stepToward(game,{...state,hero:cur},goals);
        if(next===undefined||route.has(next))break;
        route.add(next);cur=next;
      }
    }
    let hintCell=-1;
    if(kid&&mode==='play'&&firstTurn&&!demo&&!state.won){
      const baby=state.objects.find(o=>o.kind==='baby');
      hintCell=builder?cellOf('stock'):herd&&!source&&baby?
        around(game,position(baby)).find(c=>c!==state.hero&&passable(game,state,c)&&reachable(c))??-1:cellOf('source');
    }
    boxes.forEach((b,cell)=>{
      const o=state.objects.find(obj=>!['hero','baby','friend'].includes(obj.kind)&&position(obj)===cell);
      const kind=o?.kind??'empty';
      if(b.dataset.kind!==kind){
        const melt=b.querySelector('.walk-melt');
        b.dataset.kind=kind;b.replaceChildren();
        if(o)b.append(artwork(kind));
        if(melt)b.append(melt);
        b.setAttribute('aria-label',(o?label(o.kind):'Дорожка')+', ряд '+(1+Math.floor(cell/w))+', место '+(1+cell%w));
      }
      b.classList.toggle('cool-bank',!!o&&['water','ice'].includes(kind)&&o.vars.light===0);
      b.classList.toggle('planned',route.has(cell));b.classList.toggle('destination-cell',cell===target);
      b.classList.toggle('walk-first-target',cell===hintCell);
    });
    if(herd){
      for(const o of state.objects){
        if(o.kind!=='baby'&&o.kind!=='friend')continue;
        let figure=followers.get(o.id);
        if(!figure){
          figure=node('span',undefined,'walk-sprite walk-follower');
          if(drive)figure.append(node('span',undefined,'kid-sheep'));
          figure.setAttribute('aria-hidden','true');followers.set(o.id,figure);board.append(figure);
        }
        figure.classList.toggle('walk-sheep',drive);
        figure.classList.toggle('walk-baby',o.kind==='baby');
        figure.classList.toggle('walk-friend',o.kind==='friend');
        const old=Number(figure.dataset.at??position(o));
        if(kid&&old!==position(o)){
          const dx=o.x-old%w,dy=o.y-Math.floor(old/w);
          figure.dataset.heading=dx?dx>0?'right':'left':dy>0?'down':'up';
        }
        figure.style.left=100*o.x/w+'%';figure.style.top=100*o.y/h+'%';
        figure.dataset.at=String(position(o));
      }
    }
    if (game.presentation.heroArt !== drawn) {
      drawn = game.presentation.heroArt;
      paintHero(hero, drawn);
    }
    const sprite = drawn && hero.querySelector('.hero-art-sprite');
    if (sprite && root.dataset.position !== String(state.hero)) {
      sprite.classList.remove('hero-art-moving');
      requestAnimationFrame(() => { if (live) sprite.classList.add('hero-art-moving'); });
    }
    hero.style.left=100*(state.hero%w)/w+'%';hero.style.top=100*Math.floor(state.hero/w)/h+'%';
    root.dataset.finished=String(state.won);root.dataset.position=String(state.hero);
    if(kid){
      const completed=mode==='play'&&state.won&&wonHere;
      stats.classList.toggle('walk-victorious',completed);
      if(completed){score.textContent='✓ '+victory;meter.hidden=true}
      else if(mode==='play'&&state.won)task.textContent='Прошлый результат';
      finish.hidden=mode!=='play'||!state.won;
      goal.hidden=mode!=='play'||state.won;
      board.inert=mode==='hero'||mode==='author'||(mode==='play'&&state.won)||(mode==='edit'&&!layoutActive());
      board.classList.toggle('walk-cover',mode==='play'&&state.won);
    }
  }
  for(let i=0;i<w*h;i++){
    const b=node('button');b.type='button';b.dataset.cell=String(i);
    b.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0||pointer!==-1)return;
      b.setPointerCapture(e.pointerId);pointer=e.pointerId;begin(i,true);
    };
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>{if(pointer===e.pointerId)end()};
    b.onclick=e=>{
      if(!e.detail)begin(i);
    };
    b.onkeydown=e=>{if(e.code==='Space'){e.preventDefault();if(!e.repeat)begin(i,true)}};
    b.onkeyup=e=>{if(e.code==='Space'){e.preventDefault();end()}};
    b.onblur=()=>{if(held&&pointer===-1)end()};
    boxes.push(b);board.append(b);
  }
  board.append(hero);
  const reset=()=>{
    state=startState(game);wonHere=false;firstTurn=true;resetInput();replay=freeze=undefined;undo.length=redo.length=0;
    clearMelt();lastFlockCue=-Infinity;trackProgress();
    if(kid&&owner)saveFreeze(id);
    message(game.presentation.hints?.[0]??'Выбери участок');paint();tools();
    centerHero();
  };
  function centerHero(){
    if(kid)mapWindow.scrollLeft=hero.offsetLeft+hero.clientWidth/2-mapWindow.clientWidth/2;
  }
  function tools(){
    syncReplay();
    actions.replaceChildren();
    quickAction.replaceChildren();
    if(!state.won&&!replay){
      const source=cellOf('source');
      if(source>=0&&!starfall){
        const cook=button(reef?'Распутать сеть':mail?'Взять письмо':'Готовить · держи','primary',()=>{});
        cook.onpointerdown=e=>{if(!e.isPrimary||e.button!==0)return;cook.setPointerCapture(e.pointerId);pointer=e.pointerId;begin(source,true)};
        cook.onpointercancel=cook.onpointerup=cook.onlostpointercapture=e=>{if(pointer===e.pointerId)end()};
        cook.onkeydown=e=>{if(['Space','Enter'].includes(e.code)){e.preventDefault();if(!e.repeat)begin(source,true)}};
        cook.onkeyup=e=>{if(['Space','Enter'].includes(e.code)){e.preventDefault();end()}};
        cook.onblur=end;cook.oncontextmenu=e=>e.preventDefault();
        (reef||mail?actions:quickAction).append(cook);
        if(delivery){
          if(cafeShortcuts){quickAction.append(cafeUpper);actions.append(cafeLower)}
          else actions.append(button(reef?'К актинии':mail?'К адресату':'К гостю','quiet',()=>begin(cellOf('client'))));
        }
      }
      if(builder)actions.append(button(iceBuilder?'За льдиной':'За доской','primary',()=>begin(cellOf('stock'))),button('К флагу','quiet',()=>begin(cellOf('flag'))));
      if(herd&&!hedgehog)actions.append(button(drive?'К загону':'К гнезду','quiet',()=>begin(cellOf('house'))));
      for(const back of [true,false]){
        actions.append(button(back?'Отменить ход':'Вернуть ход','quiet',()=>{
          const from=back?undo:redo,to=back?redo:undo;
          if(!from.length)return;
          const wasWon=state.won;
          to.push(state);state=from.pop()!;wonHere=false;resetInput();replay=undefined;
          clearMelt();lastFlockCue=-Infinity;trackProgress();paint();
          // A restored win is history, not a new win reached by playing.
          if(wasWon!==state.won)tools();
          message('Ход восстановлен.');
        }));
      }
    }
    if(!state.won&&!replay&&!starfall&&!cafeShortcuts&&(builder||cellOf('source')>=0)){
      const help=button('Показать ход','quiet',firstMove);
      // Put the existing example next to the hold gesture in the children's café.
      (kid&&!playingDemo&&root.dataset.theme==='cafe'&&quickAction.childElementCount?quickAction:actions).append(help);
    }
    actions.append(button(state.won?'Играть снова':'Сначала','quiet',reset));
    syncCafeShortcuts();syncEditEntry();
  }
  async function request(task:()=>Promise<void>){
    if(busy)return;busy=true;alert.textContent='Сохраняем…';
    root.inert=true;
    try{await task();alert.textContent=''}catch(error){
      alert.textContent=(kid||error instanceof ApiError)&&error instanceof Error?error.message:'Не удалось сохранить. Проверь связь и попробуй ещё раз.';
    }finally{busy=false;root.inert=false}
  }
  function adopt(saved:Saved,parentId:string|null){
    if(owner)saveRun(id,state);
    wonHere=false;baseGame=saved.game;id=saved.id;game=restoreLayout(baseGame,id,true);state=relocate(saved.state,game);parent=parentId;
    grant=false;published=publicationFor(id);publicationVerified=false;publicationStatus.textContent='';
    if(kid&&published)void checkPublication();
    remember(id);history.replaceState(null,'',walkPath(id));resetInput();replay=undefined;
    clearMelt();lastFlockCue=-Infinity;trackProgress();
    undo.length=redo.length=0;updateSummary();show('play');paint();tools();
  }
  function saveMap(candidate:GameV6){
    const source=candidate.world.objects.find(o=>o.kind==='source');
    if(!source)return;
    const cell=position(source);
    const original=baseGame.world.objects.find(o=>o.kind==='source');
    if(!original)return;
    if(cell===position(original)){
      if(!saveLayout(id,candidate)){alert.textContent='Не удалось сохранить карту на устройстве.';return}
      game=candidate;state=relocate(state,game);freeze=undefined;replay=undefined;
      if(kid)saveFreeze(id);
      undo.length=redo.length=0;show('play');tools();saveRun(id,state);
      message('Правка сохранена на устройстве. Для друга используй полную ссылку.');return;
    }
    const expected=moveSource(baseGame,cell,id);
    if(!expected||state.hero===cell){alert.textContent='Выбери свободную клетку.';return}
    void request(async()=>{
      const next=await api<V6Draft>('/v6/compose',{body:{baseId:id,sourceCell:cell}});
      if(!live)return;
      if(next.parentId!==id||JSON.stringify(next.game.world)!==JSON.stringify(expected.world))throw Error('Карта изменилась. Выбери место ещё раз.');
      const local=encode(candidate)!==encode(next.game);
      const stored=!local||saveLayout(next.id,candidate);
      beforeEdit={game:baseGame,id,state};
      afterEdit={game:next.game,id:next.id,state:relocate(state,stored?candidate:next.game)};
      freeze=undefined;
      adopt(afterEdit,id);saveRun(id,state);
      message(!stored?'Место сохранено, но тень и гость не перенеслись.':local?'Место сохранено в игре. Гость и тень — в полной ссылке.':'Место сохранено в новой версии. Заказ и запас остались прежними.');
    });
  }
  function editPanel(){
    const cafe=cafeEditor(),melted=has('melt-now');
    const form=node('form'),input=node('input');input.placeholder=cafe?'Напиши правило своими словами':'Лёд тает на солнце';
    input.setAttribute('aria-label',cafe?'Что изменить?':'Как изменить игру');input.maxLength=280;
    if(cafe&&!melted)form.append(node('h2','Что изменить?'));
    form.append(input,button('Проверить','primary'));
    if(voiceAvailable(localVoice)){
      const mic=button('Голосом','quiet',()=>{
        if(recording){recording.stop();return}
        mic.setAttribute('aria-pressed','true');
        const next=listen(text=>{input.value=text.slice(0,input.maxLength);input.dispatchEvent(new Event('input'));input.focus()},
          text=>{alert.textContent=text;if(kid)input.focus()},()=>{recording=undefined;mic.setAttribute('aria-pressed','false')},localVoice);
        if(mic.getAttribute('aria-pressed')==='true')recording=next;
      },'mic');
      mic.setAttribute('aria-pressed','false');
      const privacy=node('small','Голос может уйти в интернет. Не называй имя и адрес.','input-note');
      privacy.id='walk-voice-privacy-'+ ++walkVoiceNoticeId;
      mic.setAttribute('aria-describedby',privacy.id);
      form.append(mic,privacy);
    }
    const output=node('div',undefined,'walk-preview');
    function preview(text:string){
      output.replaceChildren();
      if(editor?.command(text))return;
      if(dirty){output.textContent='Сначала сохрани перемещение или отмени его.';return}
      const edit=editOf(text.replace(/подтаивает/gi,'тает'));
      if(!edit||!has('freeze')){output.textContent='Для этой карты пока нет такой правки.';return}
      if(has('melt-now')){output.textContent='На этой карте солнечный лёд уже тает.';return}
      proposal=applyEdit(game,edit,id);editText=text.replace(/подтаивает/gi,'тает');
      const shot=freeze??sample(game);
      if(!shot){output.textContent='Сначала заморозь ручей.';return}
      const diff=previewEdit(game,proposal,shot.state,shot.cell);
      const pair=node('div',undefined,'walk-pair');
      for(const [when,kind] of [['Было',diff.before],['Станет',diff.after]] as const){
        const frozen=kind==='ice';
        const tile=node('div',undefined,frozen?'kept':'melted');
        const result=reef||mail?label(frozen?'ice':'water'):frozen?'Лёд держится':'Снова вода';
        tile.append(draw(frozen?'ice':'water'),node('span',when),node('strong',result));
        pair.append(tile);
      }
      const why=diff.before!==diff.after?(iceBuilder?'Вода закроет путь. Ночью лёд останется.':'Вода снова закроет путь. В тени и ночью лёд останется.'):
        'Здесь результат совпадает. На солнце лёд растает.';
      output.append(node('strong',freeze?'Твой прошлый ход':'Пример у ручья днём'),pair,node('p',why),
        button('Применить','primary',()=>void request(async()=>{
          const next=await api<V6Draft|{nothing:string}>('/v6/compose',{body:{baseId:id,text:editText}});
          if(!live)return;
          if('nothing' in next)throw Error(next.nothing);
          if(next.parentId!==id||JSON.stringify(next.game.world)!==JSON.stringify(baseGame.world)||
            !next.game.rules.some(r=>r.id==='melt-now'))throw Error('Ответ не совпал с прогнозом. Оставили прежнюю версию.');
          if(customized()&&!saveLayout(next.id,game))throw Error('Не удалось перенести карту. Исходная версия осталась.');
          beforeEdit={game:baseGame,id,state};afterEdit={game:next.game,id:next.id,state};
          if(kid)saveFreeze(next.id,freeze);
          adopt(afterEdit,id);message(canReplay()?'Новое правило сохранено. Нажми «Повторить мой ход».':'Новое правило сохранено. Проверь его у воды.');
          if(canReplay())requestAnimationFrame(()=>{
            if(!live||id!==next.id||busy||!canReplay())return;
            replayAction.scrollIntoView({block:'nearest'});
            replayButton.focus({preventScroll:true});
          });
        })));
      if(kid)output.append(button('Отменить прогноз','quiet',()=>{
        output.replaceChildren();
        input.focus();
      }));
      output.scrollIntoView({block:'nearest',behavior:'instant'});
    }
    input.oninput=()=>output.replaceChildren();
    form.onsubmit=e=>{e.preventDefault();preview(input.value.trim())};
    if(has('freeze')&&(!cafe||!melted))extra.append(form,button('Лёд тает на солнце','quiet',()=>preview('Лёд тает на солнце')),output);
    const editingId=id;
    const moreRules=ruleEditor({ ...item, id, parentId: parent, game: baseGame } as V6Draft, next => {
      if(!live||id!==editingId)return;
      beforeEdit={game:baseGame,id,state};
      afterEdit={game:next.game,id:next.id,state:startState(next.game)};
      adopt(afterEdit,id);
      message('Правило сохранено. Попробуй сыграть снова.');
    },undefined,()=>dirty||customized()?'Сначала сохрани карту или отмени перемещение.':undefined);
    const otherField=moreRules.querySelector('input');
    if(cafe&&!melted){
      const details=node('details');
      details.append(node('summary','Другие правила'),moreRules);
      extra.append(details);
    }else{
      if(cafe&&otherField){
        otherField.setAttribute('aria-label','Что изменить?');
        otherField.placeholder='Напиши правило своими словами';
        extra.append(node('h2','Что изменить?'));
      }
      extra.append(moreRules);
    }
    if(beforeEdit&&id!==beforeEdit.id)extra.append(button('Отменить правку','quiet',()=>{
      if(!beforeEdit)return;
      adopt(beforeEdit,beforeEdit.game.revision.parent);message('Правка отменена.');
    }));
    if(afterEdit&&id!==afterEdit.id)extra.append(button('Вернуть правку','quiet',()=>{
      if(!afterEdit)return;
      adopt(afterEdit,afterEdit.game.revision.parent);
      message(canReplay()?'Правка возвращена. Нажми «Повторить мой ход».':'Правка возвращена.');
    }));
    if(parent)extra.append(link('Открыть прошлую версию',walkPath(parent),'button quiet'));
    if(melted){
      if(cafe)extra.append(output);
      else{
        form.nextElementSibling?.remove();
        if(!editor)form.remove();
      }
      output.textContent='Днём лёд тает на солнце. В тени и ночью он держится.';
    }
    if(editor&&!cafe)input.placeholder='Перенеси '+label('source')+' в ряд 1, место 2';
    return cafe&&melted?otherField:input;
  }
  function author(){
    const summary=node('div',undefined,'walk-credits');
    const original=game.revision.edit==='copy';
    summary.append(node('h2',owner?(original?'Моя копия':'Моя игра'):'Игра из ленты'));
    const classicRule=iceBuilder?(has('melt-now')?'Днём пролёты тают. Ночью проложи мост к флажку.':'Льдины со склада превращают ручей в мост.'):herd&&has('freeze')?'Порции замораживают воду. Веди стаю через лёд.':has('melt-now')?'На солнце лёд тает. Тень и ночь сохраняют переправу.':has('freeze')?'Можно открыть короткий путь или обойти воду.':builder?'Доски превращаются в мосты.':'Дракончики следуют за героем к гнезду.';
    summary.append(node('p',kid||starterWalk?rule():classicRule));
    for(const o of game.world.objects.filter(o=>o.kind==='source'||o.kind==='client')){
      const origin=baseGame.world.objects.find(x=>x.id===o.id);
      const moved=origin&&(origin.x!==o.x||origin.y!==o.y);
      const pos=(x:number,y:number)=>'ряд '+(y+1)+', место '+(x+1);
      summary.append(node('p',label(o.kind)+' · '+(moved?pos(origin.x,origin.y)+' → ':'')+pos(o.x,o.y)));
    }
    extra.append(summary);
    if(parent)extra.append(link('Предыдущая версия',walkPath(parent),'button quiet'));
    if(customized())extra.append(node('p',owner?'Лента сохраняет место станции. Для переноса гостя и тени используй полную ссылку или QR.':'Открыта расстановка из ссылки. Её можно перенести в свою копию.'));
    if(!owner){
      if(!publicEntry)return;
      extra.append(node('p','Автор · '+publicEntry.author));
      if(publicEntry.allowCopy&&nickname)extra.append(button('Сделать свою копию','primary',()=>void request(async()=>{
        const copy=await api<V6Draft>('/remix',{body:{publication:id}});
        if(live){
          if(customized()&&!saveLayout(copy.id,game))throw Error('Копия создана без локальной расстановки. Проверь память браузера.');
          remember(copy.id);navigate(walkPath(copy.id));
        }
      })));
      else if(publicEntry.allowCopy)extra.append(link('Войти для копирования','/','button quiet'));
      return;
    }
    if (game.presentation.heroArt && !published) extra.append(heroStatus(id, game.presentation.heroArt));
    if(owner&&changedSinceStart())extra.append(node('p','Друг начнёт с первого хода. Правило сохранится.'));
    function changedSinceStart(){return state.hero!==startState(game).hero||state.won||!!freeze}
    const tickBox=node('input');tickBox.type='checkbox';tickBox.checked=grant;tickBox.onchange=()=>{grant=tickBox.checked};
    const permission=node('label');permission.append(tickBox,' Можно сделать копию');
    if(kid&&nickname)extra.prepend(node('p','Автор · '+nickname,'walk-author-name'));
    if(kid&&published&&!publicationVerified){
      extra.append(button('Проверить публикацию','quiet',()=>void checkPublication()));
      return;
    }
    if(!published)extra.append(permission);
    else{
      const path='/play/'+published+(customized()?'#layout='+encode(game):'');
      const url=new URL(path,location.href).href;
      const field=node('input');field.readOnly=true;field.value=url;field.setAttribute('aria-label','Ссылка на карту');field.onclick=()=>field.select();
      if(kid)extra.append(node('p','Игра опубликована.','walk-published'));
      extra.append(link('Открыть игру',path,'button quiet'),field,button('Копировать ссылку','quiet',async()=>{
        try{await navigator.clipboard.writeText(url);alert.textContent='Ссылка скопирована'}catch{field.select();alert.textContent='Скопируй выделенный адрес.'}
      }),qrLink(url));
    }
    extra.append(button(published?'Убрать из ленты':'Опубликовать','primary',()=>void request(async()=>{
      if(published){await api('/published/'+published,{method:'DELETE'});published=''}
      else{
        const receipt=await api<{id:string;withdrawn:boolean}>('/drafts/'+id+'/publish',{body:{allowCopy:grant}});
        if(receipt.withdrawn||!uuid.test(receipt.id))throw Error('Сервер не подтвердил публикацию.');
        published=receipt.id;
        if(live)sound.cue('publish',{world:soundWorld});
      }
      try{localStorage.setItem('walk.pub.'+id,published)}catch{/* session only */}
      publicationVerified=!!published;
      publicationStatus.textContent=published?'Игра опубликована.':'Игра убрана из ленты.';
      if(live)show('author');
    })));
  }
  // This is a separate, optional level with the version's own hero, not a 3D conversion of the map.
  // Never read a previous player's local hero, persist it separately or put pixels in the URL.
  async function visitMoon(pixels: string) {
    if (leaveMoon || busy || mode !== 'play') return;
    resetInput(); stopDemo();
    const host = node('section', undefined, 'hero-moon');
    const back = button('Вернуться на поле', 'quiet', () => close());
    const detail = node('p', 'Загружаем уровень…');
    host.append(back, detail);
    let release: (() => void) | undefined;
    function close() {
      if (leaveMoon !== close) return;
      leaveMoon = undefined;
      release?.(); host.remove();
      root.style.removeProperty('display');
      if (live) { centerHero(); root.scrollIntoView({block:'start'}); }
    }
    leaveMoon = close;
    root.style.display = 'none';
    page.append(host); back.focus(); host.scrollIntoView({block:'start'});
    try {
      const session = await api<{versions?:number[]}>('/session');
      if (leaveMoon !== close) return;
      if (!session.versions?.includes(2)) { detail.textContent = 'Этот уровень сейчас выключен.'; return; }
      const { moon } = await import('../world3d/index.ts');
      if (leaveMoon !== close) return;
      detail.textContent = 'Отдельный уровень: твой герой собран из объёмных пикселей. На поле вернёшься к тому же ходу.';
      release = await moon(host, pixels);
      if (leaveMoon !== close) release();
    } catch { detail.textContent = 'Не удалось открыть 3D. Твой ход на поле сохранён.'; }
  }
  function openLayout(panel:HTMLElement){
    editor=layoutEditor(board,panel,game,state,(preview,changed)=>{
      dirty=changed;
      extra.querySelector(':scope > .walk-preview')?.replaceChildren();
      const original=state;state=preview;paint();state=original;meter.hidden=true;
    },saveMap);
    board.inert=false;
  }
  function mapDetails(){
    const mapEditor=node('details'),panel=node('div',undefined,'walk-layout');
    mapEditor.append(node('summary','Карта: перенести предметы'),panel);
    mapEditor.addEventListener('toggle',()=>{
      if(!live||mode!=='edit'||!mapEditor.isConnected)return;
      if(mapEditor.open){if(!editor)openLayout(panel);return}
      if(dirty){
        mapEditor.open=true;
        alert.textContent='Сначала сохрани перемещение или отмени его.';
        return;
      }
      editor?.dispose();editor=undefined;panel.replaceChildren();paint();
    });
    extra.append(mapEditor);
  }
  function show(next:typeof mode){
    if (busy && (next === 'edit' || next === 'hero')) return;
    if (next === 'hero' && dirty) { alert.textContent = 'Сначала сохрани карту или отмени перемещение.'; return; }
    recording?.cancel();dirty=false;
    if(editor){editor.dispose();editor=undefined;paint()}
    mode=next;if(mode!=='play')clearMelt();resetInput();extra.replaceChildren();tabs.replaceChildren();editTab=undefined;
    for(const [key,name] of [['play','Игра'],['edit','Редактор'],['hero','Герой'],['author','Авторство']] as const){
      if(playingDemo)break;
      if (key === 'hero' && !owner) continue;
      if(key==='edit'&&(!owner||(!delivery&&!has('freeze')&&!starterWalk)))continue;
      const b=button(name,'quiet',()=>show(key));b.setAttribute('aria-pressed',String(key===mode));tabs.append(b);
      if(key==='edit')editTab=b;
    }
    root.insertBefore(extra, owner&&mode!=='play'?stats:alert);
    quickAction.hidden=mode!=='play';
    syncReplay();
    actions.hidden=mode!=='play';board.inert=mode!=='play'&&!(mode==='edit'&&layoutActive());
    instruction.hidden=mode!=='play';
    meter.hidden=mode!=='play'||!has('cook');
    let field:HTMLInputElement|null|undefined;
    if(mode==='edit'){
      if(delivery&&!cafeEditor()){
        const panel=node('div',undefined,'walk-layout');
        extra.append(panel);openLayout(panel);
      }
      field=editPanel();
      if(cafeEditor())mapDetails();
    }
    if (mode === 'hero' && owner) {
      const currentId = id;
      const panel = heroStudio(id, game.presentation.heroArt, hero.getBoundingClientRect().width * .87, next => {
        if (!live || currentId !== id || next.parentId !== id) return;
        const stored = !customized() || saveLayout(next.id, game);
        beforeEdit = { game: baseGame, id, state };
        afterEdit = { game: next.game, id: next.id, state };
        adopt(afterEdit, id);
        saveRun(id, state);
        message(stored ? 'Герой сохранён в новой версии. Публикация в разделе «Авторство».' :
          'Герой сохранён, но гость и тень не перенеслись. Проверь память браузера.');
        centerHero();
      }, () => dirty);
      extra.append(panel);
      panel.scrollIntoView({ block: 'nearest' });
    }
    if(mode==='author')author();
    const art = game.presentation.heroArt;
    if (mode === 'play' && art && !document.documentElement.dataset.hiddenWorlds?.split(' ').includes('moon')) {
      extra.append(button('Герой в 3D', 'quiet', () => void visitMoon(art)));
    }
    syncEditEntry();
    if(kid)paint();
    return field;
  }
  if(owner)published=publicationFor(id);
  if(kid&&published)void checkPublication();
  root.append(title);
  if(!playingDemo)root.append(tabs);
  if(kid)root.append(goal);
  if(creditLine)root.append(node('p',creditLine,'walk-credit'));
  root.append(stats,replayAction,quickAction,kid?map:board,meter,instruction);
  if(kid){updateSummary();root.append(finish)}
  root.append(actions,extra,alert);page.append(root);
  stats.after(drawInvite);
  const saved=owner?readRun(id,game):undefined;
  if(saved){
    state=saved;trackProgress();
    if(kid)freeze=readFreeze(id,game);
    firstTurn=saved.hero===startState(game).hero&&!saved.won&&!saved.objects[saved.heroIndex].vars.count;
    paint();tools();
    // A saved finish may predate the current rule. Do not announce a new win on reload.
    if(kid&&saved.won)tips.textContent=canReplay()?'Нажми «Повторить мой ход».':'Хочешь сыграть ещё раз? Нажми «Играть снова».';
    else message(saved.won?'Цель выполнена!':'Продолжаем с сохранённого места.');
  }else reset();
  show('play');
  centerHero();
  const resize=kid?new ResizeObserver(panState):undefined;
  resize?.observe(mapWindow);
  mapWindow.addEventListener('scroll',panState,{passive:true});
  // Cancel before the original handler, so the first press still plays the real move.
  for(const event of ['pointerdown','keydown','click'])root.addEventListener(event,e=>{
    if(!speechButton?.contains(e.target as Node))stopDemo();
  },true);
  if(!kid&&!saved&&!matchMedia('(prefers-reduced-motion: reduce)').matches)firstMove();
  const timer=window.setInterval(advance,TICK_MS);
  const persist=()=>{if(owner)saveRun(id,state)};
  const pause=()=>{if(document.hidden){clearMelt();stopDemo();resetInput();persist()}};
  window.addEventListener('pagehide',persist);
  document.addEventListener('visibilitychange',pause);
  return ()=>{persist();window.removeEventListener('pagehide',persist);live=false;clearMelt();leaveMoon?.();hushVoice();editor?.dispose();recording?.cancel();clearInterval(timer);resize?.disconnect();document.removeEventListener('visibilitychange',pause)};
}

function sample(game:GameV6):Gesture|undefined{
  const s=startState(game),w=game.world.w;
  for(const water of s.objects.filter(o=>o.kind==='water'&&o.vars.light)){
    const cell=water.x+w*water.y;
    const near=around(game,cell).find(c=>passable(game,s,c));
    if(near===undefined)continue;
    s.hero=near;Object.assign(s.objects[s.heroIndex],{x:near%w,y:Math.floor(near/w),vars:{count:2,heat:0}});
    return {state:s,cell};
  }
}
