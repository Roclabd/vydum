import {books,fixtureFrame} from './fixture.ts';
import {node,button,link} from '../ui.ts';
import {qrLink} from '../share.ts';
import {landscape,draw,type Selected} from './map.ts';
import {minimumWarming,start,create,step,changes,revise,revision,previewFreeze,linksFrom,place,station,flavors,orders,guests,shareUrl,decodeScene,localKey,readProject,type Project,type Snapshot,type Rules,type Move} from './model.ts';
import './style.css';

const route='/lab?world=delivery';

export function mountDelivery(page:HTMLElement){
  const root=node('section',undefined,'sundae');page.append(root);
  let shared=!!location.hash;
  const incoming=decodeScene(location.hash);
  if(shared&&!incoming){root.append(node('h1','Эта ссылка повреждена'),link('Придумать игру','/'));return}
  const requested=new URLSearchParams(location.search).get('theme');
  let project:Project=incoming??create(requested==='reef'||requested==='post'?requested:'cafe');
  let tab:'play'|'edit'|'author'='play',selection:Selected='cafe',pending:Rules|undefined;
  let message='',saveError='',replayed=false;
  const undo:Snapshot[]=[],redo:Snapshot[]=[],draftUndo:Rules[]=[],draftRedo:Rules[]=[];
  const id=new URLSearchParams(location.search).get('id');
  function address(){return route+'&id='+project.id}
  function persist(){
    if(shared)return;
    try{
      localStorage.setItem(localKey+'.'+project.id,JSON.stringify(project));
      localStorage.setItem(localKey,project.id);
      saveError='';
    }catch{saveError='Память браузера недоступна. Сохрани ссылку на игру.'}
  }
  if(!shared){
    if(id){
      let restored:Project|undefined;
      try{restored=readProject(localStorage.getItem(localKey+'.'+id))}catch{/* Unavailable on this device. */}
      if(restored?.id!==id){root.append(node('h1','Этого проекта нет в браузере'),link('Открыть новый пример',route));return}
      project=restored;
    }else{history.replaceState(null,'',address());persist()}
  }
  const theme=project.theme,book=books[theme],cafe=theme==='cafe';
  const scenes={cafe:book.names.source,customer:cafe?'Клиент':book.names.client,water:'Пролив'};
  root.dataset.theme=theme;
  let cancelHeat:undefined|(()=>void);
  const go=(next:typeof tab)=>{
    tab=next;message='';replayed=false;
    if(next==='edit'){selection='cafe';pending={...project.current.rules};draftUndo.length=0;draftRedo.length=0}
    else pending=undefined;
    render();
  };
  function commit(next:Snapshot,note:string,version=false){
    undo.push(project.current);if(undo.length>64)undo.shift();redo.length=0;
    project.current=next;
    if(version)project.versions=[...project.versions.slice(-23),next];
    message=note;tab='play';pending=undefined;persist();render();
  }
  function play(action:Move){
    const {rules,trip}=project.current;
    const from=root.querySelector('.courier')?.getBoundingClientRect();
    const r=step(rules,trip,action,theme);
    if(!r.ok){message=r.message;render();return}
    commit({rules,trip:r.trip},r.message);
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const actor=root.querySelector<HTMLElement>('.courier');
    if(action.kind==='fly'&&from&&actor){
      const to=actor.getBoundingClientRect();
      const dx=from.x-to.x,dy=from.y-to.y;
      actor.animate([
        {transform:'translate('+dx+'px,'+dy+'px)'},
        {transform:'translate('+dx/2+'px,'+(dy/2-18)+'px) rotate('+Math.sign(-dx)*10+'deg)'},
        {transform:'none'}
      ],{duration:330,easing:'ease-in-out'});
    }
    if(action.kind==='freeze'){
      const channel=root.querySelector<HTMLElement>('[data-object=water]');
      if(!r.trip.ice&&channel){
        const flash=draw('ice');flash.classList.add('thaw');channel.append(flash);
        const animation=flash.animate([{opacity:1,transform:'scale(1)'},{opacity:0,transform:'translateY(12px) scale(.5)'}],{duration:620});
        animation.onfinish=()=>flash.remove();
      }
    }
  }
  function change(r:Rules){
    if(!pending||!changes(pending,r).length)return;
    draftUndo.push(pending);draftRedo.length=0;pending=r;message='';replayed=false;render();
  }
  function move(id:string){
    if(!pending||selection==='water'||id===station||id===pending.cafe||id===pending.customer)return;
    if(!/^f[0-2][0-2]$/.test(id))return;
    change({...pending,[selection]:id});
  }
  function historyButtons(){
    const row=node('div',undefined,'dispatch-tools');
    for(const backwards of [true,false]){
      const b=button(backwards?'Отменить':'Повторить','quiet',()=>{
        if(pending){
          const from=backwards?draftUndo:draftRedo,to=backwards?draftRedo:draftUndo;
          if(from.length){to.push(pending);pending=from.pop()!}
        }else{
          const from=backwards?undo:redo,to=backwards?redo:undo;
          if(from.length){to.push(project.current);project.current=from.pop()!;persist()}
        }
        message='';replayed=false;render();
      });
      b.disabled=pending?!(backwards?draftUndo:draftRedo).length:!(backwards?undo:redo).length;row.append(b);
    }
    return row;
  }
  function compare(container:HTMLElement,r:Rules){
    const {at,before,after}=previewFreeze(project.current,r);
    const panel=node('div',undefined,'sun-test');
    panel.append(node('strong','Днём у берега «'+place(at)+'»'));
    const pair=node('div',undefined,'test-pair');
    for(const [label,frozen] of [['Сейчас',before],['После правки',after]] as const){
      const sample=node('div',undefined,frozen?'test-ice':'test-water');
      sample.append(draw(frozen?'ice':'water'),node('span',label),node('b',cafe?(frozen?'Лёд держится':'Лёд тает'):(frozen?book.names.ice:book.names.water)));
      pair.append(sample);
    }
    panel.append(pair,button(cafe?'Повторить заморозку':'Повторить ход','quiet',()=>{
      replayed=true;render();
      root.querySelector('.delivery-diff')?.scrollIntoView({block:'nearest'});
    }));
    if(replayed){
      panel.classList.add('replaying');
      panel.append(node('p',before===after?'В обеих пробах результат одинаковый.':after?'Теперь можно перейти даже днём.':'Тот же ход у того же берега. На солнце путь закрыт. Пробуй ночью или иди в обход.'));
    }
    container.append(panel);
  }
  function editor(s:Snapshot){
    const r=s.rules;
    const chooser=node('div',undefined,'edit-picker');
    for(const key of Object.keys(scenes) as Selected[]){
      const select=button(scenes[key],'quiet',()=>{selection=key;render()});
      select.setAttribute('aria-pressed',String(selection===key));chooser.append(select);
    }
    root.append(chooser,node('p',selection==='water'?'В тени переправа защищена от солнца.':'Перетащи объект или нажми на свободный остров.','delivery-instruction'));
    root.append(landscape(s,theme,selection,move,which=>{selection=which;render()}));
    const properties=node('div',undefined,'delivery-properties');
    if(selection==='cafe'&&cafe)properties.append(button('Морозилка '+r.cold+' °C','quiet',()=>change({...r,cold:r.cold===-12?-9:-12})));
    if(selection==='water')properties.append(button((r.shade?'Убрать · ':'Добавить · ')+book.names.shade,'quiet',()=>change({...r,shade:!r.shade})));
    if(selection==='customer')properties.append(node('strong',scenes.customer+' · '+place(r.customer)));
    properties.append(historyButtons());
    const form=node('form',undefined,'rule-form'),input=node('input');
    input.maxLength=100;input.placeholder=book.rule;input.setAttribute('aria-label','Изменить правило');
    form.append(input,button('Проверить','primary'));
    form.onsubmit=e=>{
      e.preventDefault();
      const next=input.value.trim().toLowerCase()===book.rule.toLowerCase()?{...r,melts:true}:revision(input.value,r);
      if(!next){message='Попробуй «'+book.rule+'».';render();return}
      if(!changes(next,r).length){message='Это правило уже выбрано.';render();return}
      change(next);
    };
    root.append(properties,form,button(r.melts?book.protected:book.rule,'quiet law-sample',()=>change({...r,melts:!r.melts})));
    const diff=changes(project.current.rules,r).map(line=>{
      if(line.startsWith('Кафе'))return line.replace('Кафе',book.names.source);
      if(line.startsWith('Клиент'))return line.replace('Клиент',scenes.customer);
      if(line.includes('солнц'))return r.melts?book.rule:book.protected;
      if(line.includes('навес')||line.includes('Навес'))return r.shade?'У воды появится тень':'Тень исчезнет';
      return line;
    });
    const panel=node('div',undefined,'delivery-diff');
    panel.append(node('strong',diff.length?'Что изменится':'Пока всё как было'));
    for(const line of diff)panel.append(node('p',line));
    if(s.trip.at!==project.current.trip.at)panel.append(node('p','Дракон окажется здесь · '+place(s.trip.at)));
    if(message)panel.append(node('p',message));
    if(r.melts!==project.current.rules.melts||r.shade!==project.current.rules.shade)compare(panel,r);
    const apply=button('Применить','primary',()=>{
      commit(s,diff.join('. ')+' Заказ и пройденный путь сохранены.',true);
    });
    const tooWarm=cafe&&minimumWarming(r)+r.cold>=0;
    if(tooWarm)panel.append(node('p','Даже по короткому пути мороженое растает. Выбери −12 °C или передвинь кафе ближе к гостю.','delivery-warning'));
    apply.disabled=!diff.length||tooWarm;
    const actions=node('div',undefined,'dispatch-tools');actions.append(apply,button('Без изменений','quiet',()=>go('play')));
    panel.append(actions);root.append(panel);
  }
  function author(){
    const s=project.current;
    root.append(node('h2',shared?'Игра по ссылке':project.source?'Моя копия':'Моя мастерская'),
      node('p',shared?'Можно играть. Для правок сделай свою копию.':'Сохранено в этом браузере. В ленту игра не отправляется.'),
      node('p',project.source?'Копия проекта '+project.source.slice(0,8):'Проект '+project.id.slice(0,8),'delivery-source'));
    const facts=node('div',undefined,'delivery-diff');
    facts.append(node('strong','Что придумано'),node('p',book.names.source+' · '+place(s.rules.cafe)+' → '+place(s.rules.customer)),
      node('p',book.use+' → '+book.names.ice),node('p',s.rules.melts?book.rule:book.protected));
    if(cafe)facts.append(node('p','Морозилка · '+s.rules.cold+' °C'));
    const first=project.versions[0];
    const changed=changes(first.rules,s.rules);
    if(cafe&&changed.length)facts.append(node('strong','Отличия от первой версии'),node('p',changed.join('. ')));
    root.append(facts);
    if(shared){
      root.append(button('Сделать свою копию','primary',()=>{
        project={...create(theme),current:s,versions:[s],source:project.id};shared=false;
        undo.length=0;redo.length=0;
        history.replaceState(null,'',address());persist();go('play');
      }));return;
    }
    const url=shareUrl(project);
    const addressField=node('input');addressField.value=url;addressField.readOnly=true;
    addressField.setAttribute('aria-label','Ссылка на снимок');addressField.onclick=()=>addressField.select();
    const copied=node('p');copied.setAttribute('role','status');
    root.append(node('strong','Снимок по ссылке'),node('p','Откроется именно этот ход. Ссылку нельзя отозвать. В ней нет твоей фразы или ника.'),
      addressField,button('Скопировать ссылку','primary',async()=>{
        try{await navigator.clipboard.writeText(url);copied.textContent='Ссылка скопирована'}catch{addressField.select();copied.textContent='Скопируй выделенный адрес.'}
      }),copied,qrLink(url),node('h2','Мои версии'));
    project.versions.forEach((v,i)=>{
      root.append(button('Версия '+(i+1)+' · '+place(v.rules.cafe)+(v.rules.melts?' · '+book.rule:''),'quiet',()=>commit(v,'Версия восстановлена.')));
    });
  }
  function preparation(label:string){
    const b=button(label,'primary preparing',()=>{});
    b.setAttribute('aria-description','Удерживай до конца полоски или коснись один раз.');
    let interval=0,heat=0;
    const bar=node('span',undefined,'cooling');
    b.append(bar);
    const clear=()=>{clearInterval(interval);interval=0;heat=0;bar.style.width='0%'};
    cancelHeat=clear;
    const begin=()=>{
      if(interval)return;
      interval=window.setInterval(()=>{
        if(!b.isConnected){clear();return}
        const source=fixtureFrame(project.current,theme,++heat).world.objects[1];
        bar.style.width=(source.vars.heat*12.5)+'%';
        if(heat===8){clear();play({kind:'scoop'})}
      },100);
    };
    b.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return;
      b.setPointerCapture(e.pointerId);begin();
    };
    b.onpointercancel=clear;
    b.onlostpointercapture=()=>{if(heat>=2&&heat<8)clear()};
    b.onpointerup=()=>{if(heat>=2&&heat<8)clear()};
    b.oncontextmenu=e=>e.preventDefault();
    b.onclick=e=>{if(e.detail===0)begin()};
    return b;
  }
  function render(){
    cancelHeat?.();cancelHeat=undefined;
    const active=project.current;
    const s=pending?revise(active,pending):active,{rules:r,trip:t}=s;
    const header=node('header'),tabs=node('div',undefined,'delivery-tabs');
    for(const [key,name] of [['play','Игра'],['edit','Редактор'],['author',shared?'Копия':'Авторство']] as const){
      if(shared&&key==='edit')continue;
      const b=button(name,'quiet',()=>go(key));b.setAttribute('aria-pressed',String(tab===key));tabs.append(b);
    }
    header.append(node('span','Пробная карта · на устройстве'),node('h1',book.title),tabs);
    root.replaceChildren(header);
    if(saveError)root.append(node('p',saveError));
    if(tab==='author'){author();return}
    if(tab==='edit'){editor(s);return}
    const stats=node('div',undefined,'parcel');
    const frame=fixtureFrame(s,theme);
    const order=node('strong',t.order===null?(cafe?'Кому доставить?':'Выбери задание'):cafe?guests[t.order]+' · '+flavors[t.order]:book.jobs[t.order]);
    const gauge=node('span',cafe?(t.portions?t.temperature+' °C':'Пусто'):(t.won?'Готово':book.names.client),'thermo');
    if(t.temperature>=-3&&t.portions)gauge.classList.add('warm');
    stats.append(order,gauge,node('span',book.cargo+' '+frame.world.objects[0].vars.count+'/2 · '+t.distance+' м'));
    root.append(stats,landscape(s,theme,undefined,to=>play({kind:'fly',to}),()=>{}));
    const report=node('p',message||(t.won?'Заказ доставлен!':t.order===null?book.start:t.ice?'Путь открыт.':'Лети по линиям. Соседние острова подсвечены.'),'delivery-instruction');
    report.setAttribute('role','status');root.append(report);
    const actions=node('div',undefined,'delivery-actions');
    const add=(name:string,move:Move)=>actions.append(button(name,actions.children.length?'quiet':'primary',()=>play(move)));
    if(t.won){
      root.append(node('strong','Доставка за '+t.distance+' м · '+(t.ice?book.names.ice:'по островам'),'delivery-win'));
    }else if(t.order===null){
      for(const value of [0,1] as const){
        const b=button(cafe?orders[value]:book.jobs[value],'quiet flavor flavor-'+value,()=>play({kind:'order',value}));if(cafe)b.prepend(draw('cone'));actions.append(b);
      }
    }else{
      if(t.at===r.customer&&t.portions)add(book.give,{kind:'deliver'});
      if(t.at===r.cafe&&t.portions<2)actions.append(preparation(t.portions?book.more:book.make));
      if(t.portions&&!t.ice&&linksFrom(t.at).some(l=>l.to===station))add(book.use,{kind:'freeze'});
      if(t.at!==station&&r.melts)add(t.night?'Дождаться дня':'Дождаться ночи',{kind:'wait'});
    }
    const tools=historyButtons();
    tools.append(button(t.won?'Играть снова':'Сначала','quiet',()=>commit({rules:r,trip:start(r)},'')));
    root.append(actions,tools);
    if(r.melts)root.append(node('p',book.rule+'. '+(r.shade?'Здесь есть тень.':'Ночью путь безопасен.'),'law-note'));
  }
  render();
  return ()=>cancelHeat?.();
}
