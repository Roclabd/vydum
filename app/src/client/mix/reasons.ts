import {node} from '../ui.ts';
import type {MixMeta} from '../../shared/stored.ts';

export function reasons(list:MixMeta['because']){
  const box=node('div',undefined,'word-map');
  if(!list?.length){box.hidden=true;return box}
  box.setAttribute('aria-label','Твои слова в игре');
  for(const {word,effect,part} of list){
    const tag=node('span',undefined,['missing','unsupported'].includes(part)?'omitted':'');
    tag.append(node('strong',word),' → '+(part==='hero'?'герой игры':effect));
    box.append(tag);
  }
  return box;
}
