import {node,button} from '../ui.ts';
import './world.css';
import {mark,portrait} from '../mix/art.ts';

// Three upper channels, three lower channels and three pots.
// A heavy drop goes straight down between decks. A gust shifts it one lane.
export function route(turns:readonly number[],wind:boolean,source:number){
  const path:number[]=[source];
  const seen=new Set<number>();
  while(path.at(-1)!<6&&path.length<=6){
    const from=path.at(-1)!;
    if(seen.has(from))return [];
    seen.add(from);
    const shift=turns[from]+Number(wind&&from<3);
    path.push((Math.floor(from/3)+1)*3+(from%3+shift+3)%3);
  }
  return path;
}
export function rain(page:HTMLElement){
  const root=node('section',undefined,'moon'),scene=node('div',undefined,'aqueduct');
  const msg=node('p','Поверни жёлтые желоба. Полей два цветка, оставь кота сухим.');
  const controls=node('div',undefined,'world-controls');
  const status=node('p');status.setAttribute('role','status');
  const turns=[0,0,0,0,0,0];
  let wind=false,playing=false,done=false;
  const pipes:HTMLButtonElement[]=[];
  const arrows=['↓','↘','↙'];
  function draw(){
    pipes.forEach((b,i)=>{
      b.replaceChildren(node('span',arrows[(turns[i]+3)%3]));
      b.style.setProperty('--tilt',(-turns[i]*31)+'deg');
      b.setAttribute('aria-label','Желоб '+(i+1)+' '+['прямо','вправо','влево'][(turns[i]+3)%3]);
      b.disabled=playing||done;
    });
  }
  for(const cloud of [true,false,true]){
    const source=node('b');
    if(cloud)source.append(mark('cloud'));
    scene.append(source);
  }
  for(let i=0;i<6;i++){
    const b=button('','step',()=>{
      const lane=i%3;
      turns[i]=lane===0?1-turns[i]:lane===2?-1-turns[i]:turns[i]===1?-1:turns[i]+1;draw();
    });
    pipes.push(b);scene.append(b);
  }
  for(const name of ['Цветок','Цветок','Кот']){
    const pot=node('b',name);
    pot.prepend(name==='Кот'?portrait('cat'):mark('flower'));
    scene.append(pot);
  }
  function reset(){
    turns.fill(0);done=false;
    for(const n of scene.children)n.classList.remove('soaked');
    status.textContent=wind?'Ветер несёт капли на дорожку вправо. С края — в начало.':'Капли падают прямо на нижний ярус.';
    run.textContent='Пустить дождь';draw();
  }
  const law=button('Тяжёлые капли','quiet',()=>{
    wind=!wind;law.textContent=wind?'Ветер вправо':'Тяжёлые капли';reset();
  });
  const flat=button('Плоская карта','quiet',b=>{b.textContent=scene.classList.toggle('map')?'Объём':'Плоская карта'});
  const run=button('Пустить дождь','primary',async()=>{
    if(done){reset();return}
    playing=true;law.disabled=run.disabled=flat.disabled=true;draw();
    const paths=[0,2].map(n=>route(turns,wind,n));
    const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
    await Promise.all(paths.map(async path=>{
      const drop=node('i',undefined,'raindrop');root.append(drop);
      let prev=path[0];
      for(const to of path.map(i=>i+3)){
        const rect=(i:number)=>scene.children[i].getBoundingClientRect();
        const point=(i:number)=>{
          const r=rect(i);
          return {transform:'translate3d('+(r.left+r.width/2-7)+'px,'+(r.top+r.height/2-7)+'px,0) rotate(-45deg)'};
        };
        if(!reduce)await drop.animate([point(prev),point(to)],{duration:480,easing:'ease-in'}).finished;
        scene.children[to].classList.add('soaked');prev=to;
      }
      drop.remove();
    }));
    const pots=new Set(paths.map(p=>p.at(-1)));
    status.textContent=pots.has(6)&&pots.has(7)?'Оба цветка политы!':pots.has(8)?'Кот промок. Отведи воду влево.':'Один цветок без воды. Разведи потоки.';
    done=true;playing=false;run.textContent='Ещё раз';run.disabled=law.disabled=flat.disabled=false;
  });
  controls.append(run,law,flat);root.append(node('h1','Лифт для дождя'),msg,scene,status,controls);page.append(root);reset();
}
