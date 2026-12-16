import {sound as mixer} from '../sound/runtime.ts';
import {type Receipt,preparePortrait,attachPortrait,isDrawing,reward} from './sprite.ts';
import type { AnyDraft, AnyPublished } from '../../server/db.ts';
type ActDraft = AnyDraft & {game:ActRecord};
type ActPublished = AnyPublished & {game:ActRecord};
import { ACT_INFO, ACTS, editActLaw, openAct, type ActEvent, type ActState, type ActStepResult } from '../../shared/act/index.ts';
import { actCore,lawTitle,type ActRecord } from '../../shared/stored.ts';
import { node,button,link } from '../ui.ts';
import { api } from '../api.ts';
import { qrLink } from '../share.ts';
import { reasons } from '../mix/reasons.ts';
import { cover,direction,field,hero,quiet } from './board.ts';

const labels=['Вверх','Вправо','Вниз','Влево'];
const arrows=['↑','→','↓','←'];
const themes=['#59388c','#aa3920','#24612a','#156197','#573585','#00635a','#88432c','#a32353','#263776','#035499','#105738','#25581c','#941469','#2148ba'];
const wins={plant:'Урожай готов!',sort:'Игрушки на месте!',fly:'Перелёт удался!',
  sleep:'Собраны все звёзды. Тишина, никто не проснулся!',carry:'Гостинцы доставлены!',follow:'Все малыши дома!',
  throw:'Все звёзды собраны!',lever:'Двери открыли путь к звёздам!',bridge:'Мост выдержал, звёзды у тебя!',
  shape:'Рост менялся, и путь нашёлся!',paint:'У каждого холста свой цвет!',light:'Все звёзды у тебя, свет не задел!',
  swim:'Течение помогло собрать звёзды!',hide:'Сторож тебя не заметил!',
};
const messages:Record<ActEvent,string>={plant:'Посажено!',bloom:'Расцвело!',trample:'Росток помят',sort:'На месте!',wrong:'Нужен другой цвет',lift:'Взлетаем!',land:'Приземление!',
  woke:'Проснулся! Иди по коврику',tiptoe:'Тсс… спит',picked:'Взято в лапы!',gave:'Друг получил подарок!',follows:'Малыш идёт за тобой',home:'Малыш дома!',lost:'Малыш отстал',throw:'Снежок летит',hit:'Попадание!',door:'Двери поменялись',bridge:'Мост готов!',splash:'Нужна доска!',grow:'Теперь ты большой',shrink:'Теперь ты маленький',push:'Камень сдвинулся',brush:'Кисть в краске',paint:'Холст закрашен',lit:'Свет переключён',seen:'Попался на свету',star:'Звезда твоя!',drift:'Тебя несёт течение',hidden:'Куст спрятал тебя',caught:'Сторож заметил тебя',
};
const route=(id:string)=>'/lab?draft='+encodeURIComponent(id);
export function mount(page:HTMLElement,item:ActDraft|ActPublished,go:(url:string,d:ActDraft)=>void){
  const game=item.game,core=actCore(game),run=openAct(core),draft='parentId' in item?item:undefined;
  const theme=ACTS.indexOf(game.act);
  preparePortrait(game,draft);
  const wrap=node('section',undefined,'mix act'),head=node('header',undefined,'mix-head');
  wrap.style.setProperty('--action',themes[theme]);
  const board=node('div',undefined,'stage-paper'),pad=node('div',undefined,'pad');
  const status=node('div',undefined,'turn'),counter=node('strong'),note=node('span');note.dataset.voice='act';
  status.setAttribute('role','status');status.append(counter,note);
  const result=node('div',undefined,'outcome'),edit=node('div',undefined,'edit-law'),tools=node('div',undefined,'mix-tools');
  const share=node('div',undefined,'mix-share'),notice=node('p',undefined,'notice');
  notice.setAttribute('role','alert');
  const deadText:Partial<Record<ActEvent,string>>={splash:'Сначала найди доску, потом иди к воде.',woke:'У спящего ходи по коврику или перепрыгни через опасное место.',caught:'Спрячься в кусте или пережди шаг сторожа у стены.',seen:'Сначала погаси лампу выключателем.'};
  let state=run.start,path:number[]=[],ended=false,comparing=false,busy=false,timer=0,face=1;
  let grid:HTMLElement,published=draft?.publicationId,sound=localStorage.getItem('mix-sound')!=='off';
  const mute=button(sound?'Звук вкл.':'Без звука','quiet',b=>{
    sound=!sound;localStorage.setItem('mix-sound',sound?'on':'off');b.textContent=sound?'Звук вкл.':'Без звука';
  });
  mixer.setWorld('puzzle:'+game.act);
  function playSound(step:ActStepResult,won:boolean){
    if(!sound)return;
    if(won)mixer.setProgress(1);
    mixer.cue(won?'win':step.dead?(step.events.includes('splash')?'splash':'lose'):step.events.length?'pickup':'step');
  }
  function preview(a:number){
    if(ended||comparing)return;
    grid.querySelectorAll('.landing').forEach(el=>el.classList.remove('landing'));
    const next=run.step(state,a);
    grid.children[next.shot>=0?next.shot:next.state.a].classList.add('landing');
  }
  function hint(){
    const a=path.every((x,i)=>run.solution[i]===x)?run.solution[path.length]:run.hint(state);
    if(a==null){note.textContent='Попробуй сначала';return}
    preview(a);pad.children[a].classList.add('pulse');note.textContent=labels[a]+' '+arrows[a];
  }
  function paint(step?:ActStepResult,prev?:ActState){
    const won=ended&&!step?.dead&&run.won(state);
    grid=field(game,run,state,ended?won?'won':'lost':'',step,prev);
    grid.style.setProperty('--face',String(face));board.replaceChildren(grid);
    counter.textContent='Ходы '+path.length+' / '+run.limit;
    note.textContent=step?.events.length?messages[step.events.at(-1)!]:lawTitle(game);
    pad.hidden=ended||comparing;tools.hidden=comparing;word.disabled=comparing;
    for(const b of pad.children)b.classList.remove('pulse');
    if(!path.length&&!comparing)hint();
    if(ended&&step){
      playSound(step,won);
      const why=step.events.map(k=>deadText[k]).find(Boolean);
      result.append(node('strong',won?wins[game.act]+' Ходов: '+path.length+'.':why??'Ходы закончились. Попробуй начать с подсказки.'));
      if(won&&reward(game))result.append(node('strong',reward(game)));
      if(draft&&!published)result.append(button('Опубликовать','primary',publish));
      result.append(button('Ещё раз','quiet',reset));
    }
  }
  function move(a:number){
    if(ended||comparing||busy)return;
    const prev=state,step=run.step(state,a),oldFace=face;
    path.push(a);state=step.state;ended=step.dead||run.won(state)||path.length>=run.limit;
    if(a===1||a===3)face=a===1?1:-1;
    paint(step,prev);
    if(face!==oldFace&&!quiet())grid.querySelector('.player .figure')?.animate([{scale:oldFace+' 1'},{scale:'.05 1'},{scale:face+' 1'}],{duration:180});
    if(!ended)playSound(step,false);
  }
  function reset(){
    clearTimeout(timer);ended=comparing=false;state=run.start;path=[];face=1;result.replaceChildren();paint();
  }
  function compare(actions:number[]){
    comparing=true;
    const prior=openAct(editActLaw(core));let was=prior.start;
    const advance=()=>{
      const a=actions[path.length],prev=state,one=prior.step(was,a),two=run.step(state,a);
      path.push(a);state=two.state;was=one.state;paint(two,prev);
      const differs=JSON.stringify(one)!==JSON.stringify(two);
      if(!differs&&path.length<actions.length){timer=window.setTimeout(advance,quiet()?0:370);return}
      if(differs){
        const before=field(game,prior,was);
        for(let i=0;i<25;i++){
          const tile=grid.children[i];
          if(before.children[i].innerHTML!==tile.innerHTML||before.children[i].className!==tile.className)tile.classList.add('previous');
          if(was.a===i&&state.a!==i)tile.append(hero(game));
        }
        grid.children[state.a].classList.remove('previous');grid.children[state.a].classList.add('changed');
        note.textContent='Пунктир — раньше';
      }
      result.append(node('strong',differs?'Ход '+path.length+'. Было «'+lawTitle(prior.game)+'», теперь «'+lawTitle(game)+'». '+(two.events.map(k=>messages[k]).join(' ')||'Синяя рамка — где ты теперь.'):'Пока всё совпало. Попробуй другой путь.'),button('Мой ход','primary',reset));
    };
    advance();
  }
  async function request(task:()=>Promise<void>){
    if(busy)return;busy=true;notice.textContent='Секунду…';
    try{await task();notice.textContent=''}catch(e){notice.textContent=(e as Error).message}finally{busy=false}
  }
  function change(change:'law'|'level'){
    if(!draft||comparing)return;
    void request(async()=>{
      const d=await api<ActDraft>('/drafts/'+draft.id,{body:{change}});
      if(!page.isConnected)return;
      if(change==='law'&&path.length)sessionStorage.setItem('act:'+d.id,JSON.stringify(path));
      go(route(d.id),d);
    });
  }
  function publish(){
    if(isDrawing(game)){notice.textContent='Подожди, пока появится герой.';return}
    if(!draft)return;
    void request(async()=>{
      if(published){await api('/published/'+published,{method:'DELETE'});published=null}
      else{
        const r=await api<Receipt>('/drafts/'+draft.id+'/publish',{body:{}});
        if(!r.id||r.withdrawn)throw Error('Ссылка устарела. Попробуй ещё раз.');
        published=r.id;portraitState.published(r);
      }
      showShare();if(ended)result.querySelector('.primary')?.remove();share.scrollIntoView({block:'nearest'});
    });
  }
  function showShare(){
    share.replaceChildren();if(!draft)return;
    if(published){
      const url='/play/'+published,address=new URL(url,location.href).href;
      share.append(cover(game),link('Открыть в ленте',url),button('Копировать ссылку','quiet',async()=>{
        try{await navigator.clipboard.writeText(address);notice.textContent='Ссылка скопирована'}catch{notice.textContent=address}
      }),qrLink(address));
    }
    share.append(button(published?'Убрать из ленты':'Опубликовать',published?'quiet':'primary',publish));
  }
  head.append(hero(game),node('h1',game.title),mute);
  const word=button(lawTitle(game),'word',()=>change('law'));
  if(draft){
    edit.append('Движение ',word);
    if(draft.parentId)edit.append(link('Отменить',route(draft.parentId)));
    tools.append(button('Другое поле','quiet',()=>change('level')));
  }else edit.append(lawTitle(game)+' · '+('author' in item?item.author:''));
  tools.prepend(button('Сначала','quiet',reset),button('Подсказка','quiet',hint));
  arrows.forEach((arrow,a)=>{
    const b=button(arrow,'direction',()=>move(a));b.setAttribute('aria-label',labels[a]);b.onpointerdown=b.onfocus=()=>preview(a);pad.append(b);
  });
  board.onclick=e=>{
    const tile=(e.target as Element).closest('.tile');
    if(!tile)return;
    const d=direction(state.a,Array.from(grid.children).indexOf(tile));if(d!==undefined)move(d);
  };
  const key=(e:KeyboardEvent)=>{
    const d=['ArrowUp','ArrowRight','ArrowDown','ArrowLeft'].indexOf(e.key);
    if(d>=0&&!e.altKey&&!e.ctrlKey&&!e.metaKey){e.preventDefault();if(!e.repeat)move(d)}
  };
  const goal=node('p',ACT_INFO[game.act][1],'mix-goal');
  if(run.cells.includes('star')&&!goal.textContent?.includes('звёзд'))goal.append(' Собери звёзды.');
  wrap.append(head,goal,status,board,pad,result,edit,notice,tools,reasons(game.because),share);page.append(wrap);showShare();
  const saved=sessionStorage.getItem('act:'+item.id);
  if(saved){sessionStorage.removeItem('act:'+item.id);compare(JSON.parse(saved))}else paint();
  const portraitState=attachPortrait(wrap,game,draft,()=>hero(game),()=>playSound({state,dead:false,trail:[],shot:-1,events:['star']},true));
  window.addEventListener('keydown',key);
  return ()=>{portraitState.dispose();clearTimeout(timer);window.removeEventListener('keydown',key);};
}
