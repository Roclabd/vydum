import {sameRobotPoint,type RobotLevel,type RobotPoint,type RobotDirection} from './robot.ts';

const offsets:Record<RobotDirection,RobotPoint>={
  up:{x:0,y:-1},down:{x:0,y:1},left:{x:-1,y:0},right:{x:1,y:0},
};

export function trackClues(level:RobotLevel,found:number){
  const origin=level.paths[found], next=level.paths[found+1];
  if(!origin||!next)return [];
  return (Object.keys(offsets) as RobotDirection[]).flatMap(direction=>{
    const delta=offsets[direction];
    const point={x:origin.x+delta.x,y:origin.y+delta.y};
    if(point.x<0||point.y<0||point.x>=level.width||point.y>=level.height||
       level.paths.slice(0,found+1).some(p=>sameRobotPoint(p,point)))return [];
    return [{direction,point,mail:sameRobotPoint(next,point)}];
  });
}
