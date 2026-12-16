import type { GameV6 } from '../../shared/v6/contract.ts';

export type WalkRequest = {action:'herd'|'build'|'serve';freeze:boolean;melt:boolean;word:string};

// Route supported combinations to the common planner. Keep unrelated uses of
// the same noun (painting a bridge, reading a letter) on the normal idea path.
export function walkRequest(text:string,delivery:boolean):WalkRequest|undefined{
  const t=text.toLowerCase().replaceAll('ё','е');
  if(/(?:не (?:хочу )?|без )(?:стро|готов|вест|развоз|мост|ста[ию]|достав)/.test(t))return;
  const dragon=/дракон/.test(t);
  const bridge=t.match(/(?<![а-я])(?:мост|переправ|пролет)[а-я]*/)?.[0];
  const build=/(?:стро[ию]|постро|слож|клад[уе]|вылож|уклад|улож|проклад|пролож)/.test(t);
  const herd=t.match(/(?<![а-я])(?:ста[яюией]|стад|пастух)[а-я]*/)?.[0];
  const lead=/(?:вед[уе]|вести|гоню|гнать|за собой|домой|гнезд)/.test(t);
  const young=t.match(/(?<![а-я])(?:малыш|детеныш|птенц|утят|щен|овеч)[а-я]*/)?.[0];
  const across=build&&/(?:через|над) (?:рек|реч|руч|вод|озер|пруд)/.test(t);
  const freeze=/(?<![а-я])(?:лед|льд)|замор[оа][зж]/.test(t)&&!/(?:без льда|не замораж|не замороз)/.test(t);
  const melt=freeze&&/(?:тает|раста|подта|плавит)/.test(t)&&/(?:солн|свет|жар|днем)/.test(t)&&!/не (?:тает|раста)/.test(t);
  if(young&&lead&&freeze)return {action:'herd',freeze,melt,word:young};
  if(across&&freeze&&!delivery)return {action:'build',freeze,melt,word:bridge??'льдины'};
  if(herd&&(lead||dragon)&&!/(?:рису|смотр|наблюд|снима|фотограф)/.test(t))return {action:'herd',freeze,melt,word:herd};
  if(bridge&&(build||freeze||dragon)&&!/(?:рису|краш|смотр|снима|фотограф|пряч)/.test(t))return {action:'build',freeze,melt,word:bridge};
  if(delivery||dragon&&/(?:кафе|готов|морожен|угощ)/.test(t))return {action:'serve',freeze,melt,word:'заказ'};
}

// Older servers may recognise a theme but omit a requested rule. Ask before
// opening their version instead of labelling planks as ice.
export function missingPromise(wish:WalkRequest,game:GameV6){
  const has=(id:string)=>game.rules.some(r=>r.id===id);
  if(wish.action==='build'&&!has('take'))return 'Здесь нет склада для моста.';
  if(wish.action==='serve'&&!has('give'))return 'Здесь нет доставки заказа.';
  if(wish.action==='herd'&&!has('follow')&&!has('flee'))return 'Здесь нет стаи.'; // flee — отгон (drive): стая уходит от героя
  if(wish.freeze&&!has('freeze'))return 'В этой версии пока нельзя заморозить воду.';
  if(wish.melt&&!has('melt-now'))return 'В этой версии лёд пока не тает на солнце.';
  return '';
}
