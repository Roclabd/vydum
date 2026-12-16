/** One pulse per successful movement. Waiting and blocked moves cannot advance this clock. */
export type StampPeriod=2|3|4;
export type StampDelay=0|1|2;
export type StampClock={period:StampPeriod;delay:StampDelay};
export type StampTick={steps:number;queue:number[];sent:boolean;print:boolean};
export const initialTick=():StampTick=>({steps:0,queue:[],sent:false,print:false});

export function stepClock(clock:StampClock,previous:StampTick):StampTick{
  const steps=previous.steps+1;
  const sent=steps%clock.period===0;
  const queue=previous.queue.filter(due=>due>steps);
  if(sent&&clock.delay>0)queue.push(steps+clock.delay);
  return {steps,queue,sent,print:previous.queue.includes(steps)||(sent&&clock.delay===0)};
}

export function printSteps(clock:StampClock,length:number){
  const marks:number[]=[];
  let tick=initialTick();
  for(let i=0;i<length;i++){
    tick=stepClock(clock,tick);
    if(tick.print)marks.push(tick.steps);
  }
  return marks;
}
