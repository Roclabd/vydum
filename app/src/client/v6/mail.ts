import { TICK_MS, type GameV6 } from '../../shared/v6/contract.ts';
import { MAIL_BAG, MAIL_FULL } from '../../shared/v6/mail.ts';
import { startState, tick } from '../../shared/v6/sim.ts';
import { button, node } from '../ui.ts';
import './mail.css';

export function mountMail(page:HTMLElement,game:GameV6){
  const root=node('section',undefined,'mail-game');
  const sky=node('div',undefined,'mail-sky');
  const stats=node('div',undefined,'mail-stats');
  const bag=node('strong'), progress=node('span');
  const hint=node('p',undefined,'mail-hint');
  hint.setAttribute('role','status');
  hint.dataset.voice='mail';
  stats.append(bag,progress);
  const dragon=node('span',undefined,'mail-dragon');
  dragon.setAttribute('aria-hidden','true');
  let state=startState(game);
  const {w,h}=game.world;
  const destinations=state.objects.filter(o=>o.kind==='mailbox').length;
  const tiles=state.objects.flatMap((o,index)=>{
    if(o.kind!=='post'&&o.kind!=='mailbox')return [];
    const cell=o.y*w+o.x;
    const tile=button('','quiet',()=>{
      if(state.won||tile.dataset.kind==='delivered')return;
      state=tick(game,state,{cell,down:true}).state;
      state=tick(game,state,{cell,down:false}).state;
      paint();
    });
    tile.style.left=(o.x+.5)*100/w+'%';
    tile.style.top=(o.y+.5)*100/h+'%';
    sky.append(tile);
    return [{tile,index}];
  });
  function paint(){
    const count=state.objects[state.heroIndex].vars.count??0;
    const done=state.objects.filter(o=>o.kind==='delivered').length;
    root.dataset.won=String(state.won);
    bag.textContent='В сумке '+count+' / '+MAIL_BAG;
    progress.textContent='Зажглось '+done+' из '+destinations;
    // Land beside the target so the remaining letter count stays visible.
    const x=state.hero%w, y=Math.floor(state.hero/w);
    dragon.style.left=(x+.5+(x===0?1:0))*100/w+'%';
    dragon.style.top=(y+.5+(y===0?1:y===h-1?-1:0))*100/h+'%';
    let ready=false;
    for(const {tile,index} of tiles){
      const o=state.objects[index], post=o.kind==='post', lit=o.kind==='delivered';
      const n=post?o.vars.count??0:MAIL_FULL-(o.vars.light??0);
      if(post)ready=n>0&&count<MAIL_BAG;
      const label=post?'Почта, писем '+n:lit?'Доставлено':'Облако '+o.id.replace(/\D/g,'')+', осталось писем '+n;
      tile.dataset.ready=String(post?ready:!lit&&count>0);
      if(tile.getAttribute('aria-label')===label)continue;
      tile.dataset.kind=o.kind;
      tile.setAttribute('aria-label',label);
      tile.textContent=lit?'✓':post?'✉ '+n:String(n);
    }
    const text=state.won?'Все облака светятся! Письма доставлены.':count?'Коснись облака с цифрой. Цифра показывает, сколько писем оно ждёт.':
      ready?'Нажми на конверт слева, чтобы взять письмо.':'Почта печатает письмо…';
    if(hint.textContent!==text)hint.textContent=text;
  }
  sky.append(dragon);
  root.append(node('h1',game.presentation.title),node('p','Зажги все облака. Здесь они остаются на месте.','mail-goal'),stats,sky,hint,
    button('Сыграть заново','quiet',()=>{state=startState(game);paint()}));
  page.append(root);
  paint();
  const timer=window.setInterval(()=>{
    if(document.hidden||state.won)return;
    const next=tick(game,state,{cell:null,down:false});
    state=next.state;
    if(next.fired.length)paint();
  },TICK_MS);
  return ()=>clearInterval(timer);
}
