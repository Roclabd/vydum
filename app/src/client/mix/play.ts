import {sound as mixer} from '../sound/runtime.ts';
import {type Receipt,preparePortrait,attachPortrait,isDrawing,reward} from '../act/sprite.ts';
import type { MixDraft, MixPublished } from '../../server/db.ts';
import { openMix, editMixLaw, PROPERTY_INFO, type MixState } from '../../shared/mix/index.ts';
import { lawTitle, mixCore, modeGuide } from '../../shared/stored.ts';
import { node, button, link } from '../ui.ts';
import { reasons } from './reasons.ts';
import { api } from '../api.ts';
import { qrLink } from '../share.ts';
import { surface, cover } from './board.ts';
import { hero,fly } from '../act/board.ts';
import { MODES } from '../../shared/mix/rules.ts';
import { mark, names } from './art.ts';

const arrows=['↑','→','↓','←'];
const labels=['Вверх','Вправо','Вниз','Влево'];
const route=(id:string)=>'/lab?draft='+encodeURIComponent(id);

export function mount(page:HTMLElement, item:MixDraft|MixPublished, go:(path:string,d:MixDraft)=>void){
  const g=item.game, core=mixCore(g), run=openMix(core), tap=run.control==='tap';
  const draft='parentId' in item?item:undefined;
  preparePortrait(g,draft);
  const wrap=node('section',undefined,'mix '+(sessionStorage.getItem('paper')==='B'?'theatre':'album'));
  const head=node('header',undefined,'mix-head'), title=node('h1',g.title);
  let sound=localStorage.getItem('mix-sound')!=='off';
  const mute=button(sound?'Звук вкл.':'Без звука','quiet',b=>{
    sound=!sound;localStorage.setItem('mix-sound',sound?'on':'off');b.textContent=sound?'Звук вкл.':'Без звука';
  });
  mixer.setWorld('puzzle:'+g.mode);
  function chime(freq:number){
    if(!sound)return;
    mixer.motif([{hz:freq*2**((MODES.indexOf(g.mode)-8)/24),at:0,duration:.2,gain:.10,
      wave:MODES.indexOf(g.mode)%2?'triangle':'sine'}]);
  }
  head.append(hero(g),title,mute);
  const goal=node('p',modeGuide(g.mode)+(run.cells.includes('moon')?' Потом к Луне!':''),'mix-goal');
  const board=node('div',undefined,'stage-paper'), controls=node('div',undefined,'pad');
  const status=node('div',undefined,'turn'), counter=node('strong'), next=node('span');next.dataset.voice='mix';
  status.setAttribute('role','status');status.append(counter,next);
  const result=node('div',undefined,'outcome'), edit=node('div',undefined,'edit-law'), tools=node('div',undefined,'mix-tools');
  const share=node('div',undefined,'mix-share'), note=node('p',undefined,'notice');
  note.setAttribute('role','status');
  let state=run.start, path:number[]=[], ended=false, comparing=false, busy=false, published=draft?.publicationId;
  let timer=0;
  let grid:HTMLElement, old:MixState|undefined;
  function preview(i:number){
    if(ended||comparing||!run.legal(state).includes(i))return;
    clear();const step=run.step(state,i);
    for(const n of step.hits)grid.children[n]?.classList.add(step.dead?'risk':'wet');
    grid.children[tap?i:step.state.a]?.classList.add('landing');
  }
  function clear(){grid.querySelectorAll('.wet,.risk,.landing').forEach(t=>t.classList.remove('wet','risk','landing'))}
  function hint(){
    const a=path.every((v,i)=>run.solution[i]===v)?run.solution[path.length]:run.hint(state);
    if(a==null){next.textContent='Попробуй с начала';return}
    preview(a);(tap?grid:controls).children[a]?.classList.add('pulse');
  }
  function move(a:number){
    if(ended||comparing||busy||!run.legal(state).includes(a))return;
    const step=run.step(state,a), scored=state.left!==step.state.left;
    const prev=state;state=step.state;path.push(a);
    const won=!step.dead&&run.won(state);
    ended=won||step.dead||path.length>=run.limit||!run.legal(state).length;
    chime(won?880:step.dead?120:scored?660:330);
    paint(won?'won':ended?'lost':'');
    const actor=grid.querySelector<HTMLElement>('.player.hero');
    if(actor&&prev.a!==state.a)fly(actor,prev.a,state.a,[state.a],g.mode==='slide'?4:25);
    if(ended){
      result.append(node('strong',won?'Получилось за '+path.length+' ходов!':step.dead?'Ой! Попробуй обойти опасное место.':'Путь закончился. Начни с подсказки.'));
      if(won&&reward(g))result.append(node('strong',reward(g)));
      if(draft&&!published)result.append(button('Опубликовать','primary',()=>void publish()));
      result.append(button('Ещё раз','quiet',reset));
    }
  }
  function reset(){
    window.clearTimeout(timer);path=[];ended=comparing=false;state=run.start;old=undefined;result.replaceChildren();paint();
  }
  function paint(mood=''){
    const focus=grid&&Array.from(grid.children).indexOf(document.activeElement!);
    grid=surface(g,run,state,mood,move);board.replaceChildren(grid);
    if(focus>=0)(grid.children[focus] as HTMLElement)?.focus({preventScroll:true});
    counter.textContent='Ходы '+path.length+' / '+run.limit;
    next.textContent=g.mode==='echo'?'Тень '+((state.last??-1)<0?'ждёт':arrows[(state.last!+run.law*2)%4]):
      g.mode==='gravity'?'Тянет '+(run.law?'↑':'↓'):state.face!=null?'Нос '+arrows[state.face]:
      g.mode==='inertia'?'Скорость '+state.vx+', '+state.vy:g.mode==='wind'?(state.phase?'Сейчас ветер':'Ветер через ход'):
      g.mode==='blink'?(run.law===state.phase?'Шаг':'Прыжок'):tap?'Коснись клетки':'Нажми стрелку';
    controls.hidden=tap||ended||comparing;
    for(const b of controls.children)b.classList.remove('pulse');
    if(tap)Array.from(grid.children).forEach((el,i)=>{
      const b=el as HTMLButtonElement;b.disabled ||= ended||comparing;
      b.onpointerdown=()=>preview(i);b.onpointerleave=b.onpointercancel=clear;b.onfocus=()=>preview(i);b.onblur=clear;
    });
    if(!path.length&&!comparing)hint();
    if(comparing)tools.hidden=true;else tools.hidden=false;
    const word=edit.querySelector('button');if(word)word.disabled=comparing;
    if(old)for(let i=0;i<25;i++){
      const before=old.a===i||old.b===i, after=state.a===i||state.b===i;
      if(before&&!after){
        const ghost=hero(g);ghost.classList.add('past');grid.children[i].append(ghost);
      }
      if(before&&!after||((old.left^state.left)&(1<<i)))grid.children[i].classList.add('previous');
      if(after&&!before)grid.children[i].classList.add('changed');
    }
  }
  function compare(actions:number[]){
    const prior=openMix(editMixLaw(core));let was=prior.start;
    comparing=true;
    const advance=()=>{
      const a=actions[path.length];
      if(a!==undefined){
      if(run.legal(state).includes(a)&&prior.legal(was).includes(a)){
      const one=prior.step(was,a),two=run.step(state,a);
      was=one.state;state=two.state;path.push(a);
      if(JSON.stringify(was)!==JSON.stringify(state)||one.dead!==two.dead){old=was}
      else if(path.length<actions.length){
        paint();next.textContent='Повторяю твои ходы…';
        timer=window.setTimeout(advance,matchMedia('(prefers-reduced-motion: reduce)').matches?0:380);
        return;
      }
      }else old=was;
      }
      paint();
      const why=g.mode==='echo'?'Тень получила обратную команду. Если путь закрыт, она ждёт.':lawTitle(prior.game)+' → '+lawTitle(g)+'.';
      result.append(node('strong',old?'Ход '+path.length+'. '+why+' Пунктиром показан прошлый ход.':'На этих ходах всё совпало. Попробуй другой путь.'),button('Мой ход','primary',reset));
    };
    advance();
  }
  for(const [a,text] of arrows.entries()){
    const b=button(text,'direction',()=>move(a));b.setAttribute('aria-label',labels[a]);
    b.onpointerdown=b.onpointerenter=()=>preview(a);b.onpointerleave=b.onpointercancel=clear;
    b.onfocus=()=>preview(a);b.onblur=clear;controls.append(b);
  }
  const key=(e:KeyboardEvent)=>{
    const a=['ArrowUp','ArrowRight','ArrowDown','ArrowLeft'].indexOf(e.key);
    if(a>=0&&!tap&&!e.altKey&&!e.ctrlKey&&!e.metaKey){e.preventDefault();if(!e.repeat)move(a)}
  };
  async function request(task:()=>Promise<void>){
    if(busy)return;busy=true;note.textContent='Секунду…';
    try{await task();note.textContent=''}catch(e){note.textContent=(e as Error).message}finally{busy=false}
  }
  function change(change:'law'|'level'){
    if(!draft||comparing)return;
    void request(async()=>{
      const d=await api<MixDraft>('/drafts/'+draft.id,{body:{change}});
      if(change==='law'&&path.length&&!comparing)sessionStorage.setItem('replay:'+d.id,JSON.stringify(path));
      if(page.isConnected)go(route(d.id),d);
    });
  }
  function publish(){
    if(isDrawing(g)){note.textContent='Подожди, пока появится герой.';return}
    if(!draft)return;
    void request(async()=>{
      if(published){await api('/published/'+published,{method:'DELETE'});published=null}
      else{
        const r=await api<Receipt>('/drafts/'+draft.id+'/publish',{body:{}});
        if(!r.id||r.withdrawn)throw Error('Ссылка устарела. Попробуй ещё раз.');
        published=r.id;portraitState.published(r);
      }
      showShare();share.scrollIntoView({block:'nearest'});
      if(!comparing)result.querySelector('.primary')?.remove();
    });
  }
  function showShare(){
    share.replaceChildren();
    if(!draft)return;
    if(published){
      const url='/play/'+published;
      const address=new URL(url,location.href).href;
      share.append(cover(g),link('Открыть в ленте',url),button('Копировать ссылку','quiet',async()=>{
        try{await navigator.clipboard.writeText(address);note.textContent='Ссылка скопирована'}catch{note.textContent=address}
      }),qrLink(address));
    }
    share.append(button(published?'Убрать из ленты':'Опубликовать',published?'quiet':'primary',publish));
  }
  if(draft){
    edit.append(g.mode==='echo'?'Моя тень ':'Правило ',button(g.mode==='echo'?(run.law?'делает наоборот':'повторяет'):lawTitle(g),'word',()=>change('law')));
    if(draft.parentId)edit.append(link('Отменить',route(draft.parentId)));
    tools.append(button('Другое поле','quiet',()=>change('level')));
  }else edit.append(lawTitle(g)+' · '+('author' in item?item.author:''));
  tools.prepend(button('Сначала','quiet',reset),button('Подсказка','quiet',hint));
  const legend=node('div',undefined,'legend');
  for(const k of g.properties){
    if(!run.cells.includes(k))continue;
    const line=node('p');line.append(mark(k),PROPERTY_INFO[k][1].replace('🔒','').replace('🪨','камень'));legend.append(line);
  }
  for(const k of g.missing??[])legend.append(node('p','Не вошло в игру — '+names[k]));
  if(g.detail)legend.append(node('p','Твоя деталь «'+g.detail+'» — шарф в горошек.'));
  wrap.append(head,goal,status,board,controls,result,edit,note,tools,reasons(g.because),legend,share);page.append(wrap);showShare();
  const saved=sessionStorage.getItem('replay:'+item.id);
  if(saved){sessionStorage.removeItem('replay:'+item.id);compare(JSON.parse(saved))}else paint();
  const portraitState=attachPortrait(wrap,g,draft,()=>hero(g),()=>chime(880));
  window.addEventListener('keydown',key);
  return ()=>{portraitState.dispose();clearTimeout(timer);window.removeEventListener('keydown',key);};
}
