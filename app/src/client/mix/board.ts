import { hero,helper } from '../act/board.ts';
import { MODES,openMix, type MixSession, type MixState } from '../../shared/mix/index.ts';
import { mixCore, type MixRecord } from '../../shared/stored.ts';
import { node } from '../ui.ts';
import { mark, names } from './art.ts';

export function surface(g:MixRecord, run:MixSession, s:MixState, mood='', play?:(i:number)=>void){
  const grid=node('div',undefined,'paper-grid '+mood);
  const idx=MODES.indexOf(g.mode);
  grid.classList.add('land',g.mode);
  grid.style.setProperty('--bx',String(idx%4*100/3)+'%');
  grid.style.setProperty('--by',[0,25.1,50.3,74,100][Math.floor(idx/4)]+'%');
  grid.style.setProperty('--wall-hue',String((idx*29)%360)+'deg');
  const taps=play && run.control==='tap' ? run.legal(s):[];
  run.cells.forEach((key,i)=>{
    const bit=1<<i, left=s.left & bit, broken=s.broken & bit;
    const tile=play&&run.control==='tap'?node('button'):node('div');
    let shape:string=key;
    if(key==='star'||key==='moon'||key==='armor') shape=left?key:'';
    if(key==='wall'&&broken) shape='';
    if(g.mode==='lights'&&left)shape='star';
    if(shape==='star'&&g.mode==='rain')shape='fire';
    if((key==='lock'||key==='key')&&(s.flags&1))shape='';
    if((key==='growth'||key==='rock')&&(s.flags&2))shape='';
    tile.className='square '+shape;
    if(broken&&g.mode!=='drill')tile.classList.add('crack');
    if(s.tail?.includes(i)||(s.garden??0)&bit)tile.classList.add('trail');
    if(shape)tile.append(mark(shape));
    if(shape==='armor')tile.append(node('b',s.flags?'1':'2'));
    const who=i===s.a?'hero':i===s.b?'second':'';
    if(who){
      const actor=who==='second'&&g.mode==='crate'?mark('crate'):who==='second'&&g.details?.helper?helper(g.details.helper):hero(g);
      actor.classList.add(who);tile.append(actor);
    }
    if(tile instanceof HTMLButtonElement){
      tile.disabled=!taps.includes(i);
      tile.setAttribute('aria-label', [Math.floor(i/5)+1,i%5+1,who?g.heroName:shape==='fire'?'Огонь':shape?names[key]:'Пусто'].join(', '));
      tile.onclick=()=>play?.(i);
    }
    grid.append(tile);
  });
  return grid;
}
export function cover(g:MixRecord){
  const run=openMix(mixCore(g)), panel=node('div',undefined,'paper-cover');
  panel.append(surface(g,run,run.start),hero(g));
  return panel;
}
