import {worldSchema,type GameV6} from '../../shared/v6/contract.ts';
import {goalMet,startState,type SimState} from '../../shared/v6/sim.ts';

// Only private drafts have a local run. Never send local simulation data to the publisher.
const key=(id:string)=>'vydum.walk.run.'+id;
type Freeze={cell:number;state:SimState};
export function saveRun(id:string,state:SimState){
  try{
    if(!state.error)localStorage.setItem(key(id),JSON.stringify({tick:state.tick,objects:state.objects}));
  }catch{/* Play remains available with browser storage disabled. */}
}

export function readRun(id:string,game:GameV6):SimState|undefined{
  try {
    const raw=localStorage.getItem(key(id));
    if(!raw||raw.length>65536)return;
    return decodeRun(JSON.parse(raw),game);
  }catch{return}
}

export function saveFreeze(id:string,freeze?:Freeze){
  try{
    const key='vydum.walk.freeze.'+id;
    if(freeze)localStorage.setItem(key,JSON.stringify(freeze));
    else localStorage.removeItem(key);
  }catch{/* Replaying in the same visit still works. */}
}

export function readFreeze(id:string,game:GameV6):Freeze|undefined{
  try{
    const raw=localStorage.getItem('vydum.walk.freeze.'+id);
    if(!raw||raw.length>65536)return;
    const {cell,state}=JSON.parse(raw);
    const prior=decodeRun(state,game);
    if(!prior||prior.won||!Number.isInteger(cell)||!prior.objects.some(o=>
      o.kind==='water'&&o.x+game.world.w*o.y===cell))return;
    return {cell,state:prior};
  }catch{return}
}

function decodeRun({tick,objects}:{tick:unknown;objects:unknown},game:GameV6):SimState|undefined{
  if(typeof tick!=='number'||!Number.isSafeInteger(tick)||tick<1||tick>1e9)return;
  const parsed=worldSchema.shape.objects.safeParse(objects);
  const initial=startState(game);
  if(!parsed.success||parsed.data.length!==initial.objects.length)return;
  const {w,h}=game.world;
  for(const [i,o] of parsed.data.entries()){
    const old=initial.objects[i];
    if(o.id!==old.id||o.x>=w||o.y>=h||!o.vars)return;
    if(old.kind!=='hero'&&old.kind!=='baby'&&(old.x!==o.x||old.y!==o.y))return;
    if(o.kind!==old.kind&&!game.rules.some(r=>r.then.some(e=>
        e.do==='become'&&e.kind===o.kind&&
        (e.to.rel==='self'?r.when.kinds.includes(old.kind):e.to.kinds?.includes(old.kind)))))return;
  }
  const hero=parsed.data[initial.heroIndex];
  const state={...initial,tick,hero:hero.y*w+hero.x,objects:parsed.data.map(o=>({...o,vars:o.vars!}))};
  state.won=goalMet(game,state);
  return state;
}
