import {reviewed} from './core-policy.ts';
import {type Plan,certify,planSchema} from '../shared/core.ts';

import type {Generator} from './generator.ts';
const worlds = [
 [/ресторан|кафе|повар|кормить|готовить|пекар|морожен|пиццери/, 'Кафе','Облако','Крем','Десерт','Взбить','Подать'],
 [/ферм|теплиц|выращива/, 'Ферма','Семя','Росток','Урожай','Посадить','Собрать'],
 [/фабрик|мастерск|ремонт|почини/, 'Мастерская','Деталь','Каркас','Игрушка','Собрать','Починить'],
 [/строить|построй|строит город|строю/, 'Город','Кирпич','Стена','Дом','Сложить','Построить'],
 [/зель|алхими|эликсир/, 'Алхимия','Лепесток','Настой','Зелье','Настоять','Разлить'],
 [/сочин|мелоди|музык/, 'Оркестр','Нота','Аккорд','Мелодия','Сыграть','Записать']
] as const;
const cast=[['дракон','Дракон'],['жираф','Жираф'],['кот','Кот'],['лис','Лисёнок'],['зая','Зайчик'],['робот','Робот'],['динозав','Динозавр'],['единорог','Единорог'],['пингвин','Пингвин'],['инопланет','Инопланетянин']];

export function localPlan(text:string){
 const t=text.toLowerCase();
 const row=worlds.find(r=>r[0].test(t));if(!row)return;
 const [,title,raw,stage,goal,first,last]=row;
 const heroName=cast.find(([k])=>t.includes(k))?.[1]??'Мастер';
 const items=[raw,title==='Кафе'?'Сахар':'Искра',stage],verbs:string[]=[first];
 const rules=[{take:[0],give:2}];
 for(const [rx,item,verb,ingredient] of [
  [/замор|холод|ледян|охлад|морожен/,'Сорбет','Охладить',0],
  [/горяч|огнен|нагре|жарен/,'Пламя','Нагреть',1],
  [/радуж|радуг|окрас|цветн/,'Радуга','Раскрасить',0],
  [/упако|подароч/,'Подарок','Упаковать',1]
 ] as const){
  if(!rx.test(t)||items.length>=7)continue;
  if(item==='Сорбет'&&title!=='Кафе')continue;
  rules.push({take:[items.length-1,ingredient],give:items.length});
  items.push(item);verbs.push(verb);
 }
 if(/двойн|сло[её]н|с начинк/.test(t)&&items.length<7){
  rules.push({take:[1],give:items.length});
  verbs.push('Подготовить');items.push('Начинка');
  rules.push({take:[items.length-2,items.length-1],give:items.length});
  verbs.push('Соединить');items.push(goal);
  return {heroName,title:title+' «'+heroName+'»',items,verbs,program:{rules,goal:items.length-1,count:1}};
 }
 const count=/дважды|двух|два |две /.test(t)?2:1;
 rules.push({take:[items.length-1,1],give:items.length});items.push(goal);verbs.push(last);
 return {heroName,title:title+' «'+heroName+'»',items,verbs,program:{rules,goal:items.length-1,count}};
}
export async function generateCore(text:string,provider:Generator,unknown:boolean,abort?:AbortSignal, attempts=3, timeout=6000){
 const local=localPlan(text);
 if(abort?.aborted||(!local&&!unknown))return;
 let plan:Plan|undefined;
 // External access is opt-in. No raw child text is sent to this endpoint.
 const terms=text.toLowerCase().match(/[а-яё-]{3,25}/g)?.map(w=>w.match(/^(космич|корм|стро|лов|гон|собир|леч|лета|помог|рис|пря|вечер|готов|откры|укра|меня|слад|снеж|вмест|тольк|сначала|потом|нельзя|свет|вод|облак|звер|дракон|музык|прыга|сказ|город|сорт|запуск|спаса)/)?.[0]).filter(Boolean).slice(0,18);
 if(provider.core&&process.env.VYDUM_CORE_MODEL==='on'&&(local||terms?.length)){
  const signal=AbortSignal.any([AbortSignal.timeout(timeout),...(abort?[abort]:[])]);
  const cancelled=new Promise<never>((_,reject)=>{
    signal.addEventListener('abort',()=>reject(new Error('cancelled')),{once:true});
  });

  for(let i=0;i<attempts&&!signal.aborted;i++){
   try{
    const raw=await Promise.race([provider.core(JSON.stringify({terms,local,retry:i}),signal),cancelled]);
    if(typeof raw!=='string'||raw.length>4096)break;
    const parsed=planSchema.parse(JSON.parse(raw));
    if(reviewed(parsed)&&certify(parsed)){plan=parsed;break}
   }catch{break}
  }
 }
 if(abort?.aborted)return;
 const x=plan??local;if(!x)return;
 const valid=planSchema.safeParse(x);if(!valid.success||!reviewed(valid.data))return;
 const proof=certify(valid.data);if(!proof)return;
 return {plan:valid.data,proof,source:plan?'model' as const:'local' as const};
}


