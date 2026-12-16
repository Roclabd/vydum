import {toggleSound,isSoundOn} from './sound.ts';
import {sound as mixer} from './sound/runtime.ts';
import {editExamples,type Activity} from '../shared/activity.ts';
import {activityMount} from './activity.ts';
import { node, button, link } from './ui.ts';
import { api } from './api.ts';
import { qrLink } from './share.ts';
import { emptyProgress, type Space, type Progress, type Avatar } from '../shared/space.ts';
import { historyOf, driftLands } from '../shared/space-edit.ts';
import { spaceGame } from '../shared/space-game.ts';
import { editor } from './space-editor.ts';
import { spaceView } from './space-view.ts';
import { generateSpace } from '../shared/space-gen.ts';
import { scenery, objectNames, ideas } from './space-catalog.ts';
import { kidUiEnabled } from './kid-ui.ts';
import './space-play.css';

type Draft={id:string;stage?:number;world:Space|Activity;progress:Progress;parentId?:string;publicationId?:string;sourceId?:string;author?:string};
const path=(id:string)=>'/lab?space='+encodeURIComponent(id);
const share=(id:string)=>'/lab?shared='+encodeURIComponent(id);

export function openSpace(page:HTMLElement, query:URLSearchParams, nickname:string|null, navigate:(path:string)=>void) {
  const shared=query.get('shared'), id=shared??query.get('space')??'';
  const panel=node('section',undefined,'sp-studio');
  const status=node('p','Открываем мир…','sp-note');
  status.setAttribute('role','status');
  panel.append(status);page.append(panel);
  let dispose:(()=>void)|undefined,live=true;
  function report(e:unknown){
    status.textContent=e instanceof Error?e.message:'Не получилось. Попробуй ещё раз.';
    status.scrollIntoView({block:'nearest'});
  }
  async function launch(){
    // A card starts the existing ant game locally, never a request to a model.
    // Saved and shared URLs always keep their normal server path.
    const local = !query.has('shared') && !query.has('space') && query.get('starter') === 'flat';
    let draft: Draft;
    if (local) {
      const world = generateSpace(ideas[2], 1, 'auto');
      if (world?.theme !== 'flat' || world.hero !== 'ant' || !world.jobs.includes('collect'))
        throw Error('Квартира пока не открывается. Попробуй другую игру.');
      draft = { id: '', world, progress: emptyProgress() };
    } else {
      if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Не удалось найти этот мир.');
      draft=await api<Draft>('/spaces/'+(shared?'play/':'')+id);
    }
    if(!live)return;
    let progress=structuredClone(draft.progress);
    const history=draft.world.version===1?historyOf(draft.world):undefined;
    const hero:Avatar={...(draft.world.version===1?draft.world.start:{x:0,z:0}),y:5,yaw:0};
    const [title,symbol]=scenery[draft.world.theme];
    const heading=node('h1',symbol+' '+title);
    const top=node('div',undefined,'sp-row');
    top.append(heading);
    const sound=button('Звук','outline',()=>{toggleSound();syncSound()});
    function syncSound(){
      sound.setAttribute('aria-pressed',String(isSoundOn()));
      sound.textContent=isSoundOn()?'Выключить звук':'Включить звук';
    }
    syncSound();
    top.append(sound);
    if(draft.author)top.append(node('strong',draft.author));
    const stage=node('div'),bar=node('div',undefined,'sp-tools'),sharing=node('div',undefined,'sp-share');
    panel.replaceChildren(top,stage,status,bar,sharing);
    status.textContent=draft.sourceId?'Это твоя копия. Оригинал остался у автора.':'';
    let editing=false,busy=false;
    function play(){
      if(!history)return;
      dispose?.();
      editing=false;
      const w=structuredClone(history.world);
      const game=spaceGame(w,hero,progress),drift=driftLands(w);
      mixer.setWorld(w.hero==='ant'?'ant':w.jobs.includes('cook')?'cafe':'island:'+w.hero);
      const trackProgress=()=>mixer.setProgress(game.won?1:Math.min(.95,progress.score/w.target));
      trackProgress();
      const goal=node('p',undefined,'sp-goal'),view=node('div'),line=node('div',undefined,'sp-row');
      const compass=node('strong',undefined,'sp-compass'),message=node('p',undefined,'sp-note');
      message.setAttribute('role','status');message.dataset.voice='space';
      function interact(){
        const before=progress.score,cargo=progress.cargo,wasFrozen=progress.frozen,wasWon=game.won;
        const dest=game.destination;
        game.action();
        const at=dest?{position:{x:(dest.x-hero.x)*.5,y:0,z:(dest.z-hero.z)*.5}}:undefined;
        if(!wasFrozen&&progress.frozen)mixer.cue('freeze',at);
        else if((cargo==='mail'&&progress.score>before)||(cargo!=='mail'&&progress.cargo==='mail'))mixer.cue('letter',at);
        else if(cargo==='order'&&progress.cargo==='icecream')mixer.cue('cook',at);
        else if(progress.score>before||cargo!==progress.cargo&&progress.cargo!=='none')mixer.cue('pickup',at);
        if(progress.score!==before||wasWon!==game.won)trackProgress();
        if(!wasWon&&game.won)mixer.cue('win');
        update();
      }
      const action=button('Действие','primary',interact);
      const home=button('К старту','outline',()=>{Object.assign(hero,w.start,{y:5,yaw:0})},'reset');
      const win=node('div',undefined,'sp-win');
      win.append(node('h2','Получилось!'),node('p','Задание выполнено. Попробуешь ещё раз?'),
        button('Сыграть заново','primary',()=>{progress=emptyProgress();Object.assign(hero,w.start,{y:5});play()}));
      win.hidden=true;
      line.append(compass,action,home);
      stage.replaceChildren(goal,view,line,message,win);
      const set=(el:HTMLElement,s:string)=>{if(el.textContent!==s)el.textContent=s};
      function update(){
        const dest=game.destination;
        const prompt=game.prompt;
        set(goal,game.goal);
        set(message,game.message);
        action.disabled=!prompt;
        set(action,prompt||'Подойди ближе');
        if(dest){
          const dx=dest.x-hero.x,dz=dest.z-hero.z;
          const arrow='→↘↓↙←↖↑↗'[(Math.round(Math.atan2(dz,dx)*4/Math.PI)+8)%8];
          set(compass,arrow+' '+objectNames[dest.kind]+' · '+Math.round(Math.hypot(dx,dz))+' м');
        }else set(compass,'★ '+progress.score);
        win.hidden=!game.won;
        line.hidden=game.won;
      }
      let elapsed=0;
      dispose=spaceView(view,w,hero,progress,dt=>{
        drift(dt);game.tick(dt);elapsed+=dt;
        if(game.onShelf)interact();
        if(elapsed>.06){update();elapsed=0}
      });
      update();toolbar();
    }
    function edit(){
      if(!history||draft.world.version!==1)return;
      dispose?.();dispose=undefined;
      editing=true;
      mixer.setWorld('menu');
      stage.replaceChildren();
      editor(stage,history,draft.world,play);
      toolbar();
    }
    async function run(task:()=>Promise<void>){
      if(busy)return;
      busy=true;panel.inert=true;
      status.textContent='Минутку…';
      try{await task()}catch(e){if(live)report(e)}
      finally{busy=false;panel.inert=false}
    }
    async function save(){
      if(!history)return;
      if(JSON.stringify([history.world,progress])!==JSON.stringify([draft.world,draft.progress])){
        draft=await api<Draft>('/spaces',{body:{baseId:draft.id,world:history.world,progress}});
        if(!live)return;
        window.history.replaceState(null,'',path(draft.id));
      }
      status.textContent='Сохранено в «Моих играх».';
      if(editing)play();else toolbar();
    }
    function toolbar(){
      bar.replaceChildren();sharing.replaceChildren();
      if (local) {
        bar.append(link('К другим играм', '/', 'button quiet'));
        return;
      }
      if(shared) {
        if(nickname)bar.append(button('Сделать свою версию','primary',()=>void run(async()=>{
          const copy=await api<Draft>('/spaces',{body:{remixId:shared}});
          if(live)navigate(path(copy.id));
        })));
        else bar.append(link('Войти и сделать копию','/lab?remixSpace='+shared,'button primary'));
        return;
      }
      if(draft.world.version===2){
        const world=draft.world;
        const change=(label:string,suffix:string)=>button(label,'outline',()=>void run(async()=>{
          const next=await api<Draft>('/spaces',{body:{baseId:draft.id,text:title+' '+suffix}});
          if(live)navigate(path(next.id));
        }));
        const details=node('details',undefined,'sp-dialog');
        const form=node('form'), input=node('input');
        input.maxLength=180;input.required=true;
        input.setAttribute('aria-label','Как изменить правила');
        input.placeholder=editExamples[world.theme][0];
        const submit=node('button','Применить','button primary');
        submit.type='submit';
        form.append(input,submit);
        form.onsubmit=e=>{
          e.preventDefault();
          void run(async()=>{
            const next=await api<Draft>('/spaces',{body:{baseId:draft.id,edit:input.value}});
            if(live)navigate(path(next.id));
          });
        };
        details.append(node('summary','Изменить правила'),node('p','Создадим новую версию. Расположение объектов сохраним.'),form);
        for(const example of editExamples[world.theme])details.append(button(example,'outline',()=>{input.value=example;input.focus()}));
        bar.append(details,change('Новые карты','заново'));
        if(world.theme==='pets'||world.theme==='gravity')bar.append(change('Проще','проще'),change('Сложнее','сложнее'));
      }else{
        if(!editing)bar.append(button('Мастерская','outline',edit,'edit'));
        bar.append(button('Сохранить мир','primary',()=>void run(save),'check'));
      }
      bar.append(button('Копия','outline',()=>void run(async()=>{
          await save();if(!live)return;
          const copy=await api<Draft>('/spaces',{body:{copyId:draft.id}});
          if(live)navigate(path(copy.id));
        })));
      if(draft.parentId)bar.append(link('Предыдущая версия',path(draft.parentId),'button outline'));
      if(draft.publicationId){
        const pub=draft.publicationId;
        const address=new URL(share(pub),location.origin).href;
        const field=node('input');field.readOnly=true;field.value=address;field.setAttribute('aria-label','Ссылка на игру');
        field.onclick=()=>field.select();
        sharing.append(link('Открыть публикацию',share(pub),'text-link'),field,
          button('Скопировать ссылку','outline',async()=>{
            try{await navigator.clipboard.writeText(address);status.textContent='Ссылка скопирована.'}
            catch{field.select();status.textContent='Скопируй выделенную ссылку.'}
          }),qrLink(address),
          button('Убрать из ленты','outline',()=>void run(async()=>{
            await api('/spaces/play/'+pub,{method:'DELETE'});
            delete draft.publicationId;
            status.textContent='Твоя версия осталась в «Моих играх».';
            toolbar();
          })));
      }
      bar.append(button('Опубликовать мир','outline',()=>void run(async()=>{
        await save();if(!live)return;
        if(!draft.publicationId){
          const receipt=await api<{id:string}>('/spaces/'+draft.id+'/publish',{body:{}});
          if(!/^[a-f0-9-]{36}$/.test(receipt.id))throw Error('Сервер не подтвердил публикацию.');
          draft.publicationId=receipt.id;
        }
        status.textContent='Эта версия в ленте. Другие игроки смогут сделать копию.';
        toolbar();sharing.scrollIntoView({block:'nearest'});
      }),'launch'));
    }
    if(draft.world.version===2){
      let pending=Promise.resolve();
      const checkpoint={draftId:draft.id,stage:draft.stage??0,change(stage:number){
        if(stage===checkpoint.stage)return;
        checkpoint.stage=stage;
        status.textContent='Сохраняем этап…';
        pending=pending.then(async()=>{
          await api('/spaces/'+draft.id+'/stage',{body:{stage}});
          if(live&&checkpoint.stage===stage)status.textContent='Этап '+(stage+1)+' сохранён в «Моих играх».';
        }).catch(e=>{if(live)report(e)});
      }};
      const final=kidUiEnabled()&&draft.world.theme==='robot'?{
        author:shared?draft.author:nickname??undefined,
        edit:shared?undefined:()=>{
          const editor=bar.querySelector('details');
          if(editor){
            editor.open=true;
            editor.querySelector('input')?.focus();
          }
        },
      }:undefined;
      const mount=await activityMount(draft.world,shared?undefined:checkpoint,final);
      if(!live)return;
      stage.dataset.activity=draft.world.theme;
      dispose=mount(stage);
      if(!shared)status.textContent='В «Моих играх» можно продолжить с начала текущего этапа.';
      toolbar();
    }else play();
  }
  void launch().catch(e=>{if(live)report(e)});
  return ()=>{live=false;dispose?.()};
}
