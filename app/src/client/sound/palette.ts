// Original procedural score and Foley. No downloaded or embedded audio samples.
export type Note = { wave: OscillatorType | 'noise'; hz: number; endHz?: number;
  at: number; duration: number; gain: number; cutoff?: number };
type Plan = { bus: 'ui' | 'effects'; notes: readonly Note[] };
const n = (hz:number,duration:number,gain:number,wave:Note['wave']='triangle',at=0,endHz?:number,cutoff?:number): Note =>
  ({hz,duration,gain,wave,at,endHz,cutoff});
const dust = (duration:number,gain:number,cutoff:number,at=0): Note => n(0,duration,gain,'noise',at,undefined,cutoff);
const seq = (pitches:readonly number[], spacing:number, duration:number, gain:number, wave:Note['wave']='sine') =>
  pitches.map((hz,i)=>n(hz,duration,gain,wave,i*spacing));

type Theme = {root:number; tune: readonly number[]; bass: readonly number[]; pace:number; wave:OscillatorType; cadence:readonly number[]};
const themes:Record<string,Theme> = {
  menu:  {root:261.63,tune:[0,4,7,9,7,4,2,7],bass:[0,5,0,7],pace:.36,wave:'sine',cadence:[0,7,12]},
  cafe:  {root:293.66,tune:[7,4,2,0,4,5,7,2],bass:[0,5,2,7],pace:.32,wave:'triangle',cadence:[4,7,12,16]},
  flock: {root:392,tune:[0,2,7,4,9,7,2,4],bass:[0,7,4,5],pace:.38,wave:'sine',cadence:[0,4,9,12]},
  robot: {root:220,tune:[0,3,7,3,0,10,7,5],bass:[0,3,10,7],pace:.28,wave:'triangle',cadence:[0,3,7,12]},
  ant:   {root:329.63,tune:[0,7,9,4,2,4,7,11],bass:[0,4,5,7],pace:.29,wave:'sine',cadence:[2,7,9,14]},
  puzzle:{root:349.23,tune:[0,5,4,7,2,5,9,7],bass:[0,2,5,7],pace:.34,wave:'sine',cadence:[0,5,9,12]},
  island:{root:246.94,tune:[0,7,2,9,4,2,5,7],bass:[0,2,5,7],pace:.42,wave:'sine',cadence:[0,5,7,14]},
};
function theme(world:string): Theme {
  if(Object.hasOwn(themes,world))return themes[world];
  const pos=world.indexOf(':');
  if(pos<1)return themes.menu;
  const family=world.slice(0,pos);
  if(!Object.hasOwn(themes,family))return themes.menu;
  const base=themes[family], name=world.slice(pos+1);
  const seed=Array.from(name).reduce((h,c)=>((h^c.codePointAt(0)!)*16777619)>>>0,2166136261);
  const rotate=(notes:readonly number[],by:number)=>notes.map((_,i)=>notes[(i+by)%notes.length]);
  return {...base,root:base.root * 2 ** ((seed%7-3)/12),
    tune:rotate(base.tune,(seed>>>8)%base.tune.length),
    bass:rotate(base.bass,(seed>>>16)%base.bass.length),
    pace:base.pace*(.93+(seed%13)/100)};
}
const hz = (root:number, step:number) => root * 2 ** (step/12);
const ui = new Set(['generate','wait','ready','error','publish']);
const cues:Readonly<Record<string,readonly Note[]>> = {
  generate: [n(440,.13,.11),n(659,.20,.09,'sine',.08)],
  wait: [n(392,.20,.036,'sine'),n(523,.24,.031,'sine',.12)],
  ready: seq([523,659,784],.075,.27,.094,'triangle'),
  publish: seq([440,659,880],.10,.28,.10,'triangle'),
  error: [n(392,.18,.067,'sine'),n(330,.24,.053,'sine',.12)],
  step: [dust(.048,.093,530),n(138,.066,.061,'sine',0,98)],
  pickup: [n(650,.12,.099,'sine',0,920),n(1046,.14,.063,'triangle',.07)],
  cook: [dust(.25,.084,1470),n(390,.23,.079,'sine',.07,710),n(790,.13,.034,'sine',.17)],
  freeze: [dust(.14,.113,2300),n(1490,.26,.066,'triangle',.02,980),n(2040,.31,.047,'sine',.08,1740)],
  melt: [dust(.20,.066,920),n(780,.17,.101,'sine',.02,245),n(598,.15,.056,'sine',.14,240)],
  bridge: [n(185,.14,.094,'triangle',0,115),dust(.13,.10,900,.04),n(329,.16,.054,'sine',.09)],
  flock: [n(690,.11,.051,'sine',0,950),n(512,.14,.044,'sine',.075,890)],
  letter: [dust(.12,.14,2090),n(590,.16,.06,'triangle',.04,810)],
  stamp: [n(181,.11,.11,'triangle',0,110),dust(.059,.072,1350),n(855,.12,.051,'sine',.08)],
  jump: [n(240,.20,.123,'triangle',0,680)],
  'double-jump': [n(420,.16,.103,'triangle',0,890),n(760,.17,.060,'sine',.07,1250)],
  land: [dust(.075,.13,460),n(124,.12,.10,'sine',0,64)],
  obstacle: [n(192,.18,.106,'triangle',0,87),dust(.075,.057,630)],
  splash: [dust(.24,.116,1500),n(350,.19,.067,'sine',0,170),n(560,.16,.052,'sine',.065,195)],
  lose: seq([330,277,220],.13,.27,.075),
};
export function cuePlan(name:string,world:string):Plan {
  if(name==='win'){
    const t=theme(world);
    return {bus:'effects',notes:seq(t.cadence.map(s=>hz(t.root,s)),.12,.37,.12,t.wave)};
  }
  return {bus:ui.has(name)?'ui':'effects',notes:Object.hasOwn(cues,name)?cues[name]:[]};
}
export function musicPlan(world:string,progress:number,round:number) {
  const t=theme(world);
  const intensity=Math.max(0,Math.min(1,progress));
  const pace=t.pace*(1-.18*intensity);
  const section=Math.max(0,Math.floor(round));
  const anchor=t.bass[section%t.bass.length];
  const offset=(section%t.tune.length)*2;
  const notes:Note[]=[];
  for(let i=0;i<4;i++){
    const tone=t.tune[(offset+i)%t.tune.length];
    notes.push(n(hz(t.root,tone),pace*.8,.038+.012*intensity,t.wave,i*pace));
  }
  notes.push(n(hz(t.root,anchor-12),pace*1.75,.039,'sine'));
  if(intensity>=.33)notes.push(n(hz(t.root,anchor-5),pace*1.5,.024,'sine',pace*2));
  if(intensity>=.72)notes.push(n(hz(t.root,anchor+12),pace*.67,.024,'sine',pace*3));
  return {notes,wait:4*pace};
}
