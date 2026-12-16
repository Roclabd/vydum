import {spaceGame} from '../src/shared/space-game.ts';
import {spaceMovement} from '../src/client/space-view-physics.ts';
import {emptyProgress} from '../src/shared/space.ts';
import {command,historyOf,driftLands} from '../src/shared/space-edit.ts';

// Follow the same compass as a child. No teleportation or direct changes to inventory.
export function attemptRoute(initial) {
  const world=structuredClone(initial);
  const progress=emptyProgress();
  const hero={...world.start,y:5,yaw:0};
  const move=spaceMovement(world,hero,progress);
  const game=spaceGame(world,hero,progress);
  const drift=driftLands(world);
  const dt=1/20;
  const transitions=[];
  let firstAction;
  for(let frame=0;frame<2400 && !game.won;frame++){
    if(game.prompt && game.prompt!=='Спросить подсказку'){
      firstAction??=frame*dt;
      const before=progress.cargo;
      const label=game.prompt;
      game.action();
      transitions.push([before,label,progress.cargo,progress.score]);
      if(transitions.length>80)break;
    }
    const dest=game.destination;
    if(!dest)break;
    const dx=dest.x-hero.x,dz=dest.z-hero.z;
    const length=Math.max(1,Math.hypot(dx,dz));
    move(dt,{x:dx/length,z:dz/length,boost:true,jump:frame%18===12});
    drift(dt);
    game.tick(dt);
  }
  return {won:game.won,firstAction,transitions};
}

export function checkEdit(world){
  const history=historyOf(world);
  const original=JSON.stringify(world);
  try{
    history.apply(command(world.night?'Верни день':'Сделай ночь'));
    const changed=JSON.stringify(history.world);
    history.undo();
    if(JSON.stringify(history.world)!==original)return false;
    history.redo();
    return changed!==original && JSON.stringify(history.world)===changed && history.world.night!==world.night;
  }catch{return false}
}
