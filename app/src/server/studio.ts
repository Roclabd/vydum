import {z} from 'zod';
import {artSchema,heroes,worlds,certify,recordSchema,planSchema,inputs,type CoreGame} from '../shared/core.ts';
import {reviewed,keyOf} from './core-policy.ts';

const edits=z.strictObject({
  art:artSchema,heroName:planSchema.shape.heroName,title:planSchema.shape.title,
  items:planSchema.shape.items,law:recordSchema.shape.law,
  program:planSchema.shape.program
});
export const studioRequest=z.strictObject({
  edits,save:z.boolean(),text:z.string().trim().min(1).max(220).optional(),
  focus:z.number().int().min(0).max(8).optional(),
  history:z.array(z.string().max(220)).max(3).optional()
});
type Request=z.infer<typeof studioRequest>;
export function checkEdit(base:CoreGame,data:Request['edits']){
 const g={...base,...data};
 if(!data.art.creature&&g.heroName!==base.heroName&&!heroes.some(h=>h===g.heroName))return;
 if(g.items.length!==base.items.length||g.program.goal!==base.program.goal||
   g.program.rules.length!==base.program.rules.length||
   g.program.rules.some((r,i)=>r.give!==base.program.rules[i].give)||
   (g.art.icons?.length??0)>g.items.length||!reviewed(g))return;
 g.template=keyOf(g);
 const proof=certify(g);
 if(proof)return {game:g,proof};
}
const commands=['space','forest','sea','sunset','sky','cat','dragon','rabbit','penguin','fox','robot','unicorn','giraffe','crown','bow','hat','bare','swap','harder','easier','double','single','twoRounds','threeRounds','oneRound','music','silence','extra','less','unknown'];
let running=false;
async function model(q:Request,options?:string[]){
 const key=process.env.VYDUM_CHAT_KEY;
 if(!key||running)return;
 running=true;
 try{
 const response=await fetch('http://127.0.0.1:18793/v1/chat/completions',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(11500),
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify({model:'local',temperature:0,max_tokens:options?5:80,
   ...(options?{grammar:'root ::= [1-'+options.length+']'}:{}),
   messages:[{role:'system',content:options?
    'Pick the recipe matching this request. Output just the option number. '+options.join('. ')+' /no_think':
    'Переведи на английский язык только следующую фразу, ничего не добавляй. /no_think'},
    {role:'user',content:q.text}]
  })
 });
 if(response.ok){
   const line=(await response.json()).choices[0].message.content;
   if(typeof line==='string'&&line.length<320)return line;
 }
 }catch{}finally{running=false}
}
async function suggestRecipe(game:CoreGame,q:Request,allowModel:boolean){
 const idx=(q.focus??0)>=2?q.focus!-2:0;
 const r=game.program.rules[idx];
 const source='Студия';
 if(!r)return {source,reply:'Нажми на рецепт на поле.'};
 const describe=(g:CoreGame)=>inputs(g.program,idx,g.law).map(n=>g.items[n]).join(' + ');
 const candidates:{game:CoreGame;label:string;steps:number}[]=[];
 const seen=new Set([r.take.slice().sort().join()]);
 function tryRecipe(take:number[]){
  const key=take.slice().sort().join();
  if(!take.length||take.length>3||seen.has(key)||candidates.length>=6)return;
  seen.add(key);
  const g=structuredClone(game);g.program.rules[idx].take=take;
  const proof=certify(g);
  if(!proof)return;
  g.template=keyOf(g);
  candidates.push({game:g,label:describe(g),steps:proof.paths[g.law].length})
 }
 for(let n=0;n<r.give;n++)tryRecipe([...r.take,n]);
 for(let i=0;i<r.take.length;i++){
  tryRecipe(r.take.filter((_,j)=>j!==i));
  for(let n=0;n<r.give;n++)tryRecipe(r.take.map((id,j)=>i===j?n:id));
 }
 if(!candidates.length)return {source,reply:'Для этого рецепта не нашлось другого пути. Попробуй соседний.'};
 const options=candidates.map((c,i)=>(i+1)+') '+c.label+' ('+c.steps+' ходов)');
 const pick=allowModel&&candidates.length>1?(await model(q,options))?.trim():undefined;
 const chosen=pick&&/^[1-6]$/.test(pick)?candidates[Number(pick)-1]:undefined;
 const next=chosen??candidates[0];
 return {game:next.game,source:chosen?'ИИ · Qwen':'Подбор рецепта',
  reply:game.verbs[idx]+' теперь требует '+next.label+'. До победы минимум '+next.steps+' ходов.'};
}
const patterns=[
 /космо|лун[еау]|зв[её]зд|moon|space|galaxy|stars/,/(?<![а-яё])лес(?:у|а|ной|ом)?(?![а-яё])|forest|woods|jungle/,/мор[ея]|океан|sea\b|ocean|underwater|fish/,/закат|sunset|dusk/,/небо|sky/,
 /(?<![а-яё])кот(?:а|ом|ик[ау]?)?(?![а-яё])|кошк|\bcat\b|kitten/,/дракон|dragon/,/зая|зай|rabbit|bunny/,/пингвин|penguin/,/(?<![а-яё])лис(?:[её]нок|[ау]|ой|ёнка)?(?![а-яё])|fox/,/робот|robot/,/единорог|unicorn/,/жираф|giraffe/,
 /корон|crown/,/бант|\bbow\b/,/шляп|\bhat\b/,/сними|bareheaded/,/местами|swap|exchange/,
 /сложн|трудн|harder|difficult|complex|challeng/,/легче|проще|easier|simpler/,/удво|double/,/одну цель|single goal/,
 /два раунда|two rounds|2 rounds/,/три раунда|three rounds|3 rounds/,/один раунд|one round|1 round/,
 /музык|мелоди|music|melody|tune/,/тишин|silence|mute/,/добавь ингредиент|add .*ingredient|extra ingredient/,/меньше ингредиент|remove .*ingredient|fewer ingredients/
];
function detect(t:string){
 t=t.toLowerCase();
 if(/без музыки|выключи музыку|убери музыку|no music|without music/.test(t))return ['silence'];
 if(/без шляпы|сними шляпу|сними корону|без короны/.test(t))return ['bare'];
 if(/(?:^| )не |без |убери |don't |without /.test(t))return [];
 return commands.filter((_,i)=>patterns[i]?.test(t));
}
export async function interpret(game:CoreGame,q:Request,allowModel=true){
 const text=q.text!.toLowerCase();
 const again=/^(?:а )?(?:ещ[её]|повтори|ещ[её] раз)[!. ]*$/.test(text);
 const phrase=again?q.history?.slice().reverse().find(s=>! /^(?:ещ[её]|повтори)/i.test(s))?.toLowerCase()??'':text;
 if(/(?:придумай|предложи|другой|новый|измени|переделай).*рецепт/.test(phrase))return suggestRecipe(game,q,allowModel);
 const rename=phrase.match(/^(?:замени|поменяй|переименуй) (.+?) (?:на|в) ([а-яёa-z -]{1,28})[.!]?$/u);
 const normalize=(s:string)=>s.trim().toLowerCase().replaceAll('ё','е');
 const find=(s:string)=>game.items.findIndex(item=>normalize(item)===normalize(s));
 if(rename&&find(rename[1])>=0){
  const g=structuredClone(game),idx=find(rename[1]),name=rename[2].trim();
  g.items[idx]=name.charAt(0).toUpperCase()+name.slice(1);
  const icons:Record<string,'🍯'|'🍓'|'🍋'|'🌙'|'⭐'|'💎'|'🍄'|'🫐'>={мед:'🍯',клубника:'🍓',лимон:'🍋',луна:'🌙',звезда:'⭐',алмаз:'💎',гриб:'🍄',черника:'🫐'};
  const art=g.art??={};(art.icons??=g.items.map(()=>null))[idx]=icons[normalize(name)]??null;
  if(!reviewed(g)||!certify(g))return {source:'Студия',reply:'Выбери другое имя для предмета.'};
  return {game:g,source:'Команда',reply:game.items[idx]+' → '+g.items[idx]+'. Замена действует во всех рецептах.'};
 }
 const ingredient=phrase.match(/^(добавь|убери) (?:ещ[её] )?([а-яёa-z -]+?)(?: в рецепт| из рецепта)?[.!]?$/u);
 const token=ingredient?find(ingredient[2]):-1;
 const direct=ingredient&&token>=0?[ingredient[1]==='добавь'?'extra':'less']:detect(phrase);
 const proposed=!allowModel||direct.length||again?undefined:await model(q);
 const actions=direct.length?direct:detect(proposed??'');
 if(/(?:^| )не |без |убери /i.test(q.text!)&&!direct.length)actions.length=0;
 const group=(cmd:string)=>[5,13,17,18,22,25,27,29].find(n=>commands.indexOf(cmd)<n);
 if(new Set(actions.map(group)).size!==actions.length)return {source:'Студия',reply:'Вижу несколько вариантов. Выбери один и попробуем.'};
 const source=direct.length?'Команда':proposed?'ИИ · Qwen':'Быстрые команды';
 const g=structuredClone(game);
 const art=g.art??={},p=g.program;
 const changed:string[]=[];
 if(!actions.length||actions.includes('unknown'))return {source,reply:'Так пока не умею. Могу сменить героя, мир, музыку, число раундов или сложность.'};
 for(const action of new Set(actions)){
  const i=commands.indexOf(action);
  if(i<5){art.world=worlds[[1,2,3,4,0][i]];changed.push('Мир «'+art.world+'»')}
  else if(i<13){delete art.creature;const old=g.heroName;g.heroName=heroes[i-5];g.title=g.title.replace(old,g.heroName);changed.push('Герой — '+g.heroName)}
  else if(i<17){art.hat=(['👑','🎀','🎩','Без шляпы'] as const)[i-13];changed.push(art.hat)}
  else if(action==='swap'){g.law=g.law?0:1;changed.push('Запасы поменялись местами')}
  else if(i<=21){p.count=action==='double'?2:action==='single'?1:p.count+(action==='harder'?1:-1);changed.push('Новая цель — '+p.count)}
  else if(i<=24){art.rounds=[2,3,1][i-22];changed.push('Раундов — '+art.rounds)}
  else if(i<=26){art.tune=action==='music'?Array.from({length:8},()=>1+Math.floor(Math.random()*7)).join(''):'00000000';changed.push(action==='music'?'Новая мелодия':'Звук выключен')}
  else {
   const idx=(q.focus??0)-2,r=p.rules[idx];
   if(!r)return {source,reply:'Выбери на поле рецепт, который хочешь изменить.'};
   const id=token<0?g.law:token<2&&g.law?1-token:token;
   if(action==='extra')r.take.push(id);
   else if(token<0)r.take.pop();
   else if(r.take.includes(id))r.take.splice(r.take.indexOf(id),1);
   else return {source,reply:'В этом рецепте такого предмета пока нет.'};
   changed.push(g.verbs[idx]+' — '+inputs(p,idx,g.law).map(n=>g.items[n]).join(' + '));
  }
 }
 const parsed=edits.safeParse({art,program:p,law:g.law,items:g.items,title:g.title,heroName:g.heroName});
 if(!parsed.success||!checkEdit(game,parsed.data))return {source,reply:'Такой вариант выходит за границы игры. Попробуй поменять запасы местами.'};
 g.template=keyOf(g);
 if(JSON.stringify(g)===JSON.stringify(game))return {source,reply:'Так уже устроена твоя игра.'};
 return {game:g,source,reply:changed.join('. ')+'. Попробуй на поле!'};
}


