import {node,button} from '../ui.ts';
import {mark,portrait} from './art.ts';
const words=[
  ['Кот','Красный кот','Дракон','Зайчик','Лисёнок'],
  ['собирает звёзды','тушит огонь','падает','толкает ящик'],
  ['со своей тенью и летит к Луне','под дождём','вверх','с магнитом']
];
const animals=['cat','cat','dragon','rabbit','fox'] as const;
const images=[[],['star','fire','moon','crate'],['moon','relay','spring','magnet']];
export function sentence(input:HTMLTextAreaElement,initialize=true){
  const box=node('div',undefined,'sentence'), shelf=node('div',undefined,'shelf');
  const indices=[0,0,0];
  const apply=()=>{
    input.value=words.map((group,i)=>group[indices[i]]).join(' ');
    input.dispatchEvent(new Event('input'));
  };
  const controls=words.map((group,i)=>{
    const word=button(group[0],'piece',()=>{
      if(input.readOnly)return;
      const open=word.getAttribute('aria-expanded')!=='true';
      controls.forEach(b=>b.setAttribute('aria-expanded','false'));
      shelf.replaceChildren();if(!open)return;
      word.setAttribute('aria-expanded','true');
      group.forEach((value,k)=>{
        const choice=button(value,'quiet',()=>{
          if(input.readOnly)return;
          indices[i]=k;word.textContent=value;apply();shelf.replaceChildren();word.setAttribute('aria-expanded','false');word.focus();
        });
        choice.prepend(i?mark(images[i][k]):portrait(animals[k],k===1?'красный':''));shelf.append(choice);
      });
    });
    word.setAttribute('aria-expanded','false');return word;
  });
  box.append(...controls,shelf);
  if(initialize)apply();
  return box;
}
