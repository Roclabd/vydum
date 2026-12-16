import {initialTick,stepClock,type StampClock,type StampPeriod,type StampDelay} from '../shared/stamp-clock.ts';
import {node} from './ui.ts';
import {kidUiEnabled} from './kid-ui.ts';
import './stamp-panel.css';

export function stampPanel(restart:()=>void, saved?:StampClock){
  const element=node('section',undefined,'stamp-panel');
  const kid=kidUiEnabled();
  const goal=node('strong'), line=node('p'), marks=node('div',undefined,'stamp-marks');
  const fields=node('div',undefined,'stamp-fields');
  const picker=(name:string,values:number[])=>{
    const label=node('label',name);
    const select=node('select');
    for(const value of values)select.add(new Option(String(value),String(value)));
    select.onchange=restart;
    label.append(select);fields.append(label);
    return select;
  };
  const every=picker('Каждые N шагов',[2,3,4]);
  const delay=picker('Задержка в шагах',[0,1,2]);
  if(saved){
    every.value=String(saved.period);
    delay.value=String(saved.delay);
  }
  const clock=():StampClock=>({period:Number(every.value) as StampPeriod,delay:Number(delay.value) as StampDelay});
  element.append(goal,node('p','Настрой штамп. Сигнал уходит через равные интервалы. Печать срабатывает после задержки.'),fields,marks,line);
  line.setAttribute('role','status');
  let state=initialTick();
  let prints:number[]=[];
  let targets:readonly number[]=[];
  return {
    element, clock,
    reset(required:readonly number[]){
      targets=required;
      state=initialTick();prints=[];
      goal.textContent='Штамп нужен на шагах '+targets.join(', ');
    },
    step(){
      state=stepClock(clock(),state);
      if(state.print)prints.push(state.steps);
      return state.print;
    },
    get correct(){return targets.length===prints.length&&targets.every((n,i)=>n===prints[i])},
    render(length:number,locked:boolean){
      every.disabled=delay.disabled=locked;
      if(kid)element.classList.toggle('stamp-printed',state.print);
      const announced=state.sent?' · Сигнал!':'';
      const stamped=state.print?' · Печать!':'';
      const queued=state.queue.length?' · Ждём шаг '+state.queue[0]:'';
      const summary='Шаг '+state.steps+announced+stamped+queued;
      if(line.textContent!==summary)line.textContent=summary;
      marks.replaceChildren(...Array.from({length},(_,i)=>{
        const n=i+1;
        const mark=node('span',String(n));
        if(targets.includes(n))mark.classList.add('stamp-target');
        if(n<=state.steps){
          const correct=targets.includes(n)===prints.includes(n);
          if(!correct||prints.includes(n)){
            mark.classList.add(correct?'stamp-good':'stamp-miss');
            mark.textContent=correct?'✓':'×';
          }
        }
        return mark;
      }));
    },
  };
}
