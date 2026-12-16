import type {AnyDraft} from '../server/db.ts';
import type {DetailQuestion} from '../shared/details.ts';
import {api} from './api.ts';
import {node,button} from './ui.ts';
import {hushVoice,say,voiceToggle} from './names.ts';

type Answers = Partial<Record<'name'|'color',string>>;

/** Show only during real latency. Never delay a ready game waiting for an answer. */
export function askWhileCreating(parent:HTMLElement){
  const card=node('section',undefined,'ask-name');
  const title=node('h3','Как зовут героя?');
  const options=node('div',undefined,'name-list');
  const response=node('p',undefined,'name-note');
  response.setAttribute('role','status');
  const answer:Answers={};
  let disposed=false,request=0;
  let key:'name'|'color'='name';
  const more=button('Ещё варианты','quiet',()=>void load());
  const skip=button('Пропустить','quiet',()=>select('random','Наугад'));
  const read=voiceToggle(()=>[title.innerText,...[...options.querySelectorAll('button')].map(b=>b.innerText)]);
  function select(value:string,label:string){
    answer[key]=value;
    say(label);
    if(key==='name'&&value!=='random'){
      key='color';
      title.textContent='Какого цвета будет '+label+'?';
      options.replaceChildren();
      void load();
    }else{
      request++;
      card.replaceChildren(node('strong',value==='random'?'Выберем наугад!':'Выбрано — '+label));
    }
  }
  async function load(){
    const turn=++request;
    more.disabled=true;
    try{
      const data=await api<{questions:DetailQuestion[]}>('/questions');
      if(disposed||turn!==request)return;
      const list=data.questions.find(q=>q.key===key)?.options;
      if(!list?.length)throw Error();
      options.replaceChildren(...list.map(({value,label,hex})=>{
        const option=button(label,'quiet',()=>select(value,label));
        if(hex){const dot=node('i');dot.style.backgroundColor=hex;option.prepend(dot)}
        return option;
      }));
      response.textContent='';
      say([title.innerText,...list.map(o=>o.label)]);
    }catch{response.textContent='Не удалось загрузить варианты. Попробуем ещё раз?'}
    finally{if(turn===request)more.disabled=false}
  }
  const timer=window.setTimeout(()=>{
    if(disposed||!parent.isConnected)return;
    card.append(title,options,more,skip,read,response);
    parent.after(card);card.scrollIntoView({block:'nearest'});
    void load();
  },1500);
  return {
    finish(){
      if(!disposed){
        clearTimeout(timer);
        if(card.isConnected)hushVoice();
        card.remove();disposed=true;
      }
      return Object.keys(answer).length?answer:null;
    },
  };
}

export async function applyAnswers(draft:AnyDraft,answers:Answers) {
  const saved=await api<AnyDraft>('/drafts/'+draft.id,{body:{change:'details',details:answers}});
  if(saved.parentId!==draft.id||saved.game.version===1||draft.game.version===1||saved.game.version===5||draft.game.version===5||
    saved.game.levelId!==draft.game.levelId||saved.game.law!==draft.game.law)throw Error('Не удалось сохранить выбор.');
  return saved;
}
