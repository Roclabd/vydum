import { ACTS, openAct, type ActSession, type ActState, type ActStepResult, type Hero } from '../../shared/act/index.ts';
import { at, guardsAt, litMask } from '../../shared/act/engine.ts';
import { actCore, type ActRecord } from '../../shared/stored.ts';
import { node } from '../ui.ts';
import {applyPoses,isDrawing,spritePath,colorFor} from './sprite.ts';
import type {MixRecord} from '../../shared/stored.ts';
import './worlds.css';

const cast: Record<Hero,number> = {cat:0,dragon:1,rabbit:2,penguin:3,ghost:4,fox:5,robot:6,hamster:7,frog:8,unicorn:9};
const items: Record<string,number> = {rug:0,gift:1,home:2,ball:3,lever:4,door:5,gate:5,plank:6,mushroom:7,rock:8,brush:9,lamp:10,switch:11,bush:12,star:13,water:14,gap:15};
const hold = ['','gift','plank','ball','seed','toy1','toy2','toy3'];
const arrows = ['↑','→','↓','←'];
const dyes = ['','#f23f49','#1266ed','#ffbd00'];
export const quiet = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function atlas(el:HTMLElement,index:number) {
  el.style.backgroundPosition = (index%4)*100/3+'% '+Math.floor(index/4)*100/3+'%';
  return el;
}
function icon(n:number,kind:string) {
  return atlas(node('i',undefined,'cutout '+kind),n);
}
export function puppet(n:number,pose='') {
  const doll=node('span',undefined,'doll '+pose);
  doll.append(icon(n,'figure'));
  return doll;
}
export function hero(game:ActRecord|MixRecord) {
  const sketch=isDrawing(game);
  const el=puppet(sketch&&game.drawn?.creature==='giraffe'?10:cast[game.hero],'player');
  const figure=el.querySelector<HTMLElement>('.figure')!;
  const src=spritePath(game.drawn?.sprite);
  if(sketch){
    el.classList.add('sketch');
    if(game.drawn?.creature!=='giraffe')el.classList.add('paper-outline');
  }else if(src){
    figure.style.backgroundImage='url("'+src+'")';
    figure.style.setProperty('--sprite-mask',figure.style.backgroundImage);
    figure.style.backgroundPosition='center';
    figure.classList.add('custom-figure');
    applyPoses(game,figure);
  }
  const tint=colorFor(game.details);
  if(tint){el.style.setProperty('--chosen',tint);figure.classList.add('tinted')}
  if(game.detail||tint)el.append(node('i',undefined,'scarf'));
  return el;
}
export function helper(id:Hero){return puppet(cast[id],'npc')}
const symbols:Record<string,string>={seed:'🌰',balloon:'🎈',toy1:'🔴',toy2:'🔵',toy3:'🟡',box1:'🟥',box2:'🟦',box3:'🟨'};
function prop(id:string) { if(symbols[id])return node('span',symbols[id],'new-prop'); return icon(items[id],'object '+id); }
function badge(el:HTMLElement,text:string) { el.append(node('b',text,'bubble')); }
export function fly(el:HTMLElement,from:number,to:number,trail:number[],arc:number) {
  if(quiet())return;
  const frames:Keyframe[]=[];
  let last=from;
  const point=(p:number)=>[(p%5-to%5)*100,(Math.floor(p/5)-Math.floor(to/5))*100];
  for(const p of trail) {
    const [x,y]=point(last),[u,v]=point(p);
    frames.push({transform:'translate('+x+'%, '+y+'%)'},
      {transform:'translate('+(x+u)/2+'%, '+((y+v)/2-arc)+'%) rotate('+Math.sign(u-x)*10+'deg) scale(.93,1.08)'});
    last=p;
  }
  frames.push({transform:'scale(1.13,.85)'},{transform:'none'});
  const jump=el.animate(frames,{duration:Math.min(650,170+trail.length*85),easing:'ease-out'});
  if(el.classList.contains('player')){
    el.classList.add('stepping');
    jump.onfinish=jump.oncancel=()=>el.classList.remove('stepping');
  }
}

export function field(game:ActRecord,run:ActSession,state:ActState,mood='',step?:ActStepResult,prev?:ActState) {
  const grid=atlas(node('div',undefined,'paper-grid terrain '+game.act+' '+game.mode+' '+mood),ACTS.indexOf(game.act));
  const events=step?.events??[];
  const beams=litMask(run,state);
  const guards=guardsAt(run.cells,state.tick??0);
  const ahead=guardsAt(run.cells,(state.tick??0)+1);
  const before=guardsAt(run.cells,prev?.tick??0);
  const addEvent=(el:HTMLElement)=>el.classList.add('pop-in');
  run.cells.forEach((key,i)=>{
    const bit=1<<i, left=!!(state.left&bit);
    const cell=node('div',undefined,'square tile');
    grid.append(cell);
    if(beams&bit)cell.classList.add('beam');
    if(key==='soil'){
      const timer=state.sprout?.find(x=>Math.floor(x/4)===i);
      cell.append(node('span',timer?'🌱'+timer%4:left?'🟫':'🌻','new-prop'))
    }else if(key.startsWith('box')){
      cell.append(node('span',left?'📦'+symbols[key]:'✓','new-prop'))
    }else if(symbols[key]&&!(state.used&bit))cell.append(prop(key));
    else if(key==='wall')cell.classList.add('block');
    else if(key==='sleeper'||key==='friend'){
      const asleep=key==='sleeper',woke=events.includes('woke');
      const friend=!asleep&&game.details?.helper?helper(game.details.helper):puppet(asleep?(woke?13:12):(left?7:14),'npc');
      badge(friend,asleep?(woke?'!':'Zzz'):(left?'?':'♥'));
      if(asleep?(woke||events.includes('tiptoe')):events.includes('gave'))addEvent(friend);
      if(!asleep&&!left)friend.append(prop('gift'));
      cell.append(friend);
    }else if(key==='door'||key==='gate'){
      const open=key==='door'?!!state.door:!state.door;
      cell.classList.add(open?'open-door':'shut-door');
      if(!open)cell.append(prop(key));
      if(events.includes('door'))addEvent(cell);
    }else if(key==='water'||key.startsWith('flow')){
      cell.classList.add('river');
      if(state.bridge&bit){
        const board=prop('plank');cell.append(board);
        if(prev&&!(prev.bridge&bit))addEvent(board);
      }else if(key==='water')cell.append(prop('water'));
      else cell.append(node('span',arrows['URDL'.indexOf(key.slice(-1))],'flow'));
    }else if(key.startsWith('paint')||key.startsWith('canvas')){
      const n=Number(key.slice(-1));
      cell.style.setProperty('--dye',dyes[n]);
      cell.classList.add(key.startsWith('paint')?'jar':left?'unpainted':'painted');
      cell.append(node('span',['','●','▲','◆'][n],'pigment'));
      if(prev&&((prev.left^state.left)&bit))addEvent(cell);
    }else if(key in items && key!=='rock' && !(state.used&bit) && (key!=='star'||left)){
      const item=prop(key);
      if((key==='lever'&&state.door)||(key==='switch'&&state.dark))item.classList.add('turned');
      if(key==='lamp'&&state.dark)item.classList.add('off');
      if((events.includes('lit')&&['lamp','switch'].includes(key))||(key==='bush'&&events.includes('hidden'))||(key==='home'&&events.includes('home')))addEvent(item);
      cell.append(item);
    }
    if(state.rocks&bit){
      cell.append(prop('rock'));
      if(prev&&!(prev.rocks&bit))addEvent(cell);
    }
    if(state.wait&bit||state.fol.includes(i)){
      const pup=game.details?.helper?helper(game.details.helper):puppet(11,'npc');cell.append(pup);
      if(state.fol.includes(i))badge(pup,'••');
      if(events.includes('follows')||events.includes('lost'))addEvent(pup);
      const old=prev?.fol[state.fol.indexOf(i)];
      if(old!==undefined&&old!==i)fly(pup,old,i,[i],8);
    }
    const guard=guards.indexOf(i);
    if(guard>=0){
      const owl=puppet(15,'npc');
      badge(owl,events.includes('caught')?'!':arrows[[-5,1,5,-1].indexOf(ahead[guard]-i)]??'•');
      cell.append(owl);
      if(prev)fly(owl,before[guard],i,[i],6);
    }
    if(i===state.a){
      const player=hero(game);if(state.air)badge(player,'🎈'+state.air);
      if(game.act==='shape')player.classList.add(state.form?'big':'tiny');
      if(state.hold||state.brush) {
        const thing=prop(hold[state.hold]||'brush');
        if(state.brush)thing.style.backgroundColor=dyes[state.brush];
        player.append(thing);
        if(events.includes('picked')||events.includes('brush'))addEvent(thing);
      }
      cell.classList.add('here');cell.append(player);
      if(prev&&step?.trail.length)fly(player,prev.a,i,step.trail,game.law==='leap'?45:game.mode==='slide'?4:20);
      if(events.includes('grow')||events.includes('shrink'))addEvent(player.firstElementChild as HTMLElement);
      if(events.includes('splash'))cell.classList.add('splashed');
    }
    if(prev&&key==='star'&&(prev.left&bit)&&!left&&!quiet()){
      const star=prop('star');cell.append(star);
      star.animate([{transform:'scale(1)'},{transform:'translateY(-65%) rotate(70deg) scale(.2)',opacity:0}],{duration:420,fill:'forwards'});
    }
  });
  if(step&&step.shot>=0&&!quiet()){
    const ball=node('span',undefined,'projectile');ball.append(prop('ball'));
    grid.children[step.shot].append(ball);
    fly(ball,state.a,step.shot,[step.shot],19);setTimeout(()=>ball.remove(),260);
  }
  return grid;
}
export function cover(game:ActRecord) {
  const run=openAct(actCore(game));
  const panel=node('div',undefined,'paper-cover act-cover '+game.act);
  panel.append(field(game,run,run.start),hero(game));return panel;
}
export function direction(from:number,to:number){return [0,1,2,3].find(d=>at(from,d)===to)}
