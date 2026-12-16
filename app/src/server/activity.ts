import {createRobotLevel,isRobotLevel,type RobotPoint,type RobotDirection} from '../shared/robot.ts';
import {createRaceLevel} from '../shared/race.ts';
import {createCityLevel} from '../shared/city.ts';
import {createGravityLevels} from '../shared/gravity.ts';
import {createPetLevel} from '../shared/pets.ts';
import {createRailLevel} from '../shared/rail.ts';
import type {Activity} from '../shared/activity.ts';

// Only the server creates level data. Stored snapshots survive changes to the generator.
export function createActivity(theme:Activity['theme'],seed:number,text:string):Activity {
  const base={version:2,seed,hero:'builder'} as const;
  const stages=[0,1,2];
  const easy=/легче|проще|полегче|лёгк/i.test(text);
  const hard=/сложнее|труднее|сложн/i.test(text);
  switch(theme){
    case 'robot': return {
      ...base,theme,
      tracks:/по следам|следы/i.test(text)&&!/без следов|не иди по следам/i.test(text),
      stamps:/штамп|печат|сч[её]тчик/i.test(text)&&!/без (штамп|печат|сч[её]тчик)/i.test(text),
      levels:stages.map(i=>createRobotLevel(seed,i)),
    };
    case 'race': return {...base,theme,levels:stages.map(i=>createRaceLevel(seed,i))};
    case 'city': return {...base,theme,levels:stages.map(i=>createCityLevel(seed,i))};
    case 'rail': return {...base,theme,levels:stages.map(i=>createRailLevel(seed,i))};
    case 'pets': return {...base,theme,levels:stages.map(i=>createPetLevel(seed,i+1,
      easy?{clientCount:2,patienceBonus:4}:hard?{clientCount:4,patienceBonus:-2}:{}))};
    case 'gravity': return {...base,theme,levels:createGravityLevels(seed,
      easy?{gates:1,slowZones:true}:hard?{gates:2,slowZones:false}:undefined)};
  }
}

// Transform only the requested fields of a validated, owned snapshot.
// The child's words stay out of public data. Unknown edits never regenerate the map.
export function editActivity(world:Activity,phrase:string):Activity|undefined {
  const text=phrase.trim().toLowerCase().replaceAll('ё','е').replace(/[.!?]+$/,'');
  if(/(?:^|\s)не\s/.test(text))return;
  switch(world.theme){
    case 'robot': {
      if(/^добавь следы$/.test(text))return {...world,tracks:true};
      if(/^убери следы$/.test(text))return {...world,tracks:false};
      if(/^(добавь|включи) штамп(ы)?$/.test(text))return {...world,stamps:true};
      if(/^(убери|выключи) штамп(ы)?$/.test(text))return {...world,stamps:false};
      const mirror=/отрази|зеркальн/.test(text);
      if(!mirror&&!/(две|2) карточки/.test(text))return;
      const levels=world.levels.map(level=>{
        if(!mirror)return {...level,cardLimit:Math.min(12,level.cardLimit+2)};
        const flip=({x,y}:RobotPoint)=>({x:level.width-1-x,y});
        const turn=(d:RobotDirection):RobotDirection=>d==='left'?'right':d==='right'?'left':d;
        return {...level,start:flip(level.start),mailbox:flip(level.mailbox),paths:level.paths.map(flip),
          initialProgram:level.initialProgram.map(card=>typeof card==='object'?{...card,body:card.body.map(turn)}:
            card==='mail'?card:turn(card))};
      });
      if(!levels.every(isRobotLevel))return;
      return {...world,levels};
    }
    case 'city': {
      const bonus=/добавь (?:5|пять) монет|больше монет|больше денег/.test(text);
      if(!bonus&&!/обычный бюджет/.test(text))return;
      return {...world,levels:world.levels.map(level=>{
        const original=createCityLevel(world.seed,level.stage).budget;
        return {...level,budget:bonus?Math.min(original+20,level.budget+5):original};
      })};
    }
    case 'race': {
      if(/замедли соперника|соперник[ау]? медленнее/.test(text))
        return {...world,levels:world.levels.map(level=>({...level,rivalSpeed:Math.max(6,level.rivalSpeed-1)}))};
      if(/все ворота/.test(text))
        return {...world,levels:world.levels.map(level=>({...level,gatesNeeded:level.sectors.length}))};
      return;
    }
    case 'rail': {
      const count=/(один|1) заказ/.test(text)?1:/(три|3) заказ/.test(text)?3:0;
      if(!count)return;
      return {...world,levels:world.levels.map(level=>{
        const orders=level.orders.slice(0,count);
        while(orders.length<count){
          const last=orders[orders.length-1];
          orders.push({cargo:(last.cargo+1)%3,pickup:(last.pickup+1)%level.stations,delivery:(last.delivery+1)%level.stations});
        }
        return {...level,orders};
      })};
    }
    case 'pets': {
      if(/больше терпения|дольше жда|терпеливее/.test(text))
        return {...world,levels:world.levels.map(level=>({...level,clients:level.clients.map(c=>({...c,patience:Math.min(30,c.patience+4)}))}))};
      if(/очередь короче|сократи очередь|меньше гостей/.test(text))
        return {...world,levels:world.levels.map(level=>{
          const clients=level.clients.slice(0,2);
          const pets=clients.map((client,id)=>({...level.pets[client.petId],id}));
          return {...level,pets,clients:clients.map((c,petId)=>({...c,petId}))};
        })};
      return;
    }
    case 'gravity': {
      if(/убери замедление|без замедления/.test(text))
        return {...world,levels:world.levels.map(level=>({...level,slowZones:[]}))};
      if(/одни ворота|одну цепь/.test(text))
        return {...world,levels:world.levels.map(level=>({...level,circuits:level.circuits.slice(0,1)}))};
    }
  }
}
