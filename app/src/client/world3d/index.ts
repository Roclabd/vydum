import {mapMaker,savedMoon} from './editor.ts';
import {createWorld,step,legal,editWorldLaw,hint,moonWorld} from '../../shared/world3d/index.ts';
import {node,button} from '../ui.ts';
import {paintHero} from '../studio/hero-art.ts';
import './world.css';

export type View={update:(at:number,possible:number[],via?:number)=>void;rotate:(dir:number)=>void;dispose:()=>void};
export async function moon(page:HTMLElement, heroArt?:string){
  let world=createWorld(heroArt ? moonWorld : savedMoon()), state=world.start, view:View|undefined;
  const section=node('section',undefined,'moon'), scene=node('div',undefined,'diorama');
  const message=node('p'), title=node('h1','Луна под столом'),line=node('p','Доставь фонарик на крышу №18. Шагай по золотым плиткам.');
  const moves=node('div',undefined,'world-controls'), camera=node('div',undefined,'world-controls');
  const change=button('Шарик тянет вверх','primary',()=>{
    world=editWorldLaw(world);change.textContent=world.law==='lift'?'Шарик тянет вверх':'Камешек тянет вниз';reset();
  });
  const footer=node('div',undefined,'world-controls');
  footer.append(change,button('Сначала','quiet',reset),button('Подсказка','quiet',()=>{
    const n=hint(world,state);message.textContent=n===null?'Начни заново':'Иди на плитку '+(n+1);
  }));
  function flat(){
    scene.replaceChildren();
    for(let y=0;y<2;y++){
      const map=node('div',undefined,'floor');
      map.append(node('b',y?'Крыша':'Под столом'));
      for(let i=y*9;i<y*9+9;i++){
        if(!world.spec.nodes.some(n=>n.id===i)){map.append(node('span'));continue}
        const here = i === state.at;
        const b=button((here ? (heroArt ? '' : 'Я ') : i===17 ? '☾ ' : '')+(i+1),'quiet',()=>act(i));
        if (here && heroArt) {
          paintHero(b,heroArt);
          b.setAttribute('aria-label','Я на плитке '+(i+1));
        }
        b.disabled=!legal(world,state).includes(i);b.classList.toggle('here',i===state.at);map.append(b);
      }
      scene.append(map);
    }
  }
  function fallback(){
    view?.dispose();view=undefined;camera.replaceChildren(node('b',heroArt ? 'Карта двух этажей с твоим героем' : 'Карта двух этажей'));flat();
  }
  function update(via?:number){
    const choices=legal(world,state);
    message.textContent=state.at===17?'Луна зажглась!':!choices.length?'Ходы закончились. Попробуй другую лестницу.':
      'Плитка '+(state.at+1)+' · '+(state.at<9?'низ':'верх')+' · Ходы '+state.moves+' / '+world.spec.limit;
    moves.replaceChildren(...choices.map(i=>button((i+1)+' · '+(i<9?'низ':'верх'),'step',()=>act(i))));
    if(view)view.update(state.at,choices,via);else flat();
  }
  function act(i:number){
    const r=step(world,state,i);if(!r.valid)return;state=r.state;update(r.transfer?.from);
  }
  function reset(){state=world.start;update()}
  message.setAttribute('role','status');message.dataset.voice='world3d';
  section.append(title,line,scene,camera,message,moves,footer);page.append(section);
  update();
  const edit=button('Редактор карты','primary',()=>{
    const parts=[scene,camera,message,moves,footer,line];
    parts.forEach(x=>x.style.display='none');
    mapMaker(section,world.spec,spec=>{
      parts.forEach(x=>x.style.display='');
      if(!spec)return;
      world=createWorld(spec,world.law);state=world.start;
      view?.dispose();view=undefined;camera.replaceChildren();update();void mount();
    })
  });
  if (!heroArt) footer.append(edit);
  async function mount(){
  edit.disabled=true;
  try{
    const {render}=await import('./render.ts');
    if(!page.isConnected)return;
    view=render(scene,act,fallback,world.spec,heroArt);
    camera.append(button('↶ Влево','quiet',()=>view?.rotate(-1)),button('Карты','quiet',fallback),button('Вправо ↷','quiet',()=>view?.rotate(1)));
    update();
  }catch{fallback()}
  finally{edit.disabled=false}
  }
  await mount();
  return ()=>view?.dispose();
}
