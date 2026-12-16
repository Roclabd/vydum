import {node} from './ui.ts';
import {trackClues} from '../shared/robot-tracks.ts';
import type {RobotLevel} from '../shared/robot.ts';

const names={up:'Вверх',down:'Вниз',right:'Вправо',left:'Влево'};
export function trackingPanel(){
  const element=node('section',undefined,'robot-tracking');
  const message=node('p');
  message.setAttribute('role','status');message.dataset.voice='tracks';
  const choices=node('div');
  element.append(node('strong','Чьи следы?'),node('p','Найди дорожку почтового пса по лапкам 🐾. Ботинки 👣 ведут в сторону.'),message,choices);
  function show(level:RobotLevel,found:number,tiles:HTMLElement[],advance:()=>void){
    const clues=trackClues(level,found);
    element.hidden=!clues.length;
    if(element.hidden)return;
    message.textContent='Найдено шагов '+found+' из '+(level.paths.length-1);
    choices.replaceChildren();
    for(const {point,direction,mail} of clues){
      const tile=tiles[point.y*level.width+point.x];
      tile.classList.add('robot-track-clue');
      tile.textContent=mail?'🐾':'👣';
      const choice=node('button',names[direction]);
      choice.type='button';
      choice.setAttribute('aria-label',names[direction]+(mail?', след лапы':', след ботинка'));
      choice.onclick=()=>{
        if(mail){advance();return}
        tile.classList.add('robot-tile-error');
        message.textContent='Это след ботинка. Поищи лапку рядом с последней плиткой.';
      };
      choices.append(choice);
    }
  }
  return {element,show,focus:()=>choices.querySelector('button')?.focus({preventScroll:true})};
}
