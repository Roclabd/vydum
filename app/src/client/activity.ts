import type {Checkpoint} from './checkpoint.ts';
import type {Activity} from '../shared/activity.ts';

export async function activityMount(world:Activity,checkpoint?:Checkpoint,final?:{author?:string;edit?:()=>void}) {
  switch(world.theme) {
    case 'robot': {
      const {mountRobot}=await import('./robot.ts');
      return (host:HTMLElement)=>mountRobot(host,world.seed,world.levels,checkpoint,world.stamps,world.tracks,final);
    }
    case 'race': {
      const {mountRace}=await import('./race.ts');
      return (host:HTMLElement)=>mountRace(host,world.seed,world.levels,checkpoint);
    }
    case 'rail': {
      const {mountRail}=await import('./rail.ts');
      return (host:HTMLElement)=>mountRail(host,world.seed,world.levels,checkpoint);
    }
    case 'city': {
      const {mountCity}=await import('./city.ts');
      return (host:HTMLElement)=>mountCity(host,world.seed,world.levels,checkpoint);
    }
    case 'gravity': {
      const {mountGravity}=await import('./gravity.ts');
      return (host:HTMLElement)=>mountGravity(host,world.seed,undefined,world.levels,checkpoint);
    }
    case 'pets': {
      const {mountPets}=await import('./pets.ts');
      return (host:HTMLElement)=>mountPets(host,world.seed,undefined,world.levels,checkpoint);
    }
  }
}
