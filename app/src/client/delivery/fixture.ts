import type {Snapshot} from './model.ts';

// Display subset of the v6.1 handoff. The local demo uses World3 links,
// not a replacement for compose(), stepToward() or the server's validator.
export const themes=['cafe','reef','post'] as const;
export type Theme=typeof themes[number];
type Label='source'|'client'|'served'|'water'|'ice'|'shade';
type Presentation={
  title:string;names:Record<Label,string>;jobs:[string,string];cargo:string;
  make:string;more:string;use:string;give:string;start:string;rule:string;protected:string;
};
export const books:Record<Theme,Presentation>={
  cafe:{title:'Ледяная доставка',names:{source:'Кафе',client:'Гость',served:'Сытый гость',water:'Вода',ice:'Лёд',shade:'Навес'},
    jobs:['Клубничное','Черничное'],cargo:'Порций',make:'Приготовить порцию',more:'Ещё порция',use:'Съесть и заморозить',give:'Отдать заказ',
    start:'Выбери вкус. Дракон отвезёт мороженое через пролив.',rule:'Лёд тает на солнце',protected:'Лёд не тает'},
  reef:{title:'Спасение на рифе',names:{source:'Сеть',client:'Актиния',served:'Рыбки дома',water:'Течение',ice:'Кораллы',shade:'Скала'},
    jobs:['Рыбка-клоун','Рыбка-бабочка'],cargo:'Рыбок',make:'Распутать сеть',more:'Спасти ещё одну',use:'Послать рыбку к кораллам',give:'Выпустить рыбок',
    start:'Выбери рыбку и освободи её из сети. Плыви к актинии в обход течения или попроси вторую рыбку открыть путь.',
    rule:'Кораллы прячутся на солнце',protected:'Кораллы видны всегда'},
  post:{title:'Почта над облаками',names:{source:'Почта',client:'Адресат',served:'Доставлено',water:'Гроза',ice:'Затишье',shade:'Тень'},
    jobs:['Открытка','Приглашение'],cargo:'Писем',make:'Взять письмо',more:'Взять второе',use:'Успокоить тучу письмом',give:'Вручить письмо',
    start:'Выбери письмо. На почте можно взять второе для грозовой тучи или лететь вокруг неё.',
    rule:'На солнце гроза возвращается',protected:'Туча остаётся тихой'},
};

export function themeFor(text:string):Theme|undefined{
  const t=text.toLowerCase().replaceAll('ё','е');
  if(/не (?:хочу )?(?:спас|достав|развоз|нес|мороз|отправ)|без (?:морожен|почт|достав|замороз)/.test(t))return;
  if(/риф|коралл|актини/.test(t)&&/рыб/.test(t)&&/спас|освоб|выруч|отнес/.test(t))return 'reef';
  if(/облак|облач|туч/.test(t)&&/почт|письм|открытк/.test(t))return 'post';
  if(/морожен|пломбир|эскимо/.test(t)&&/достав|разво[зж]|отво[зж]|отнес|перевоз|курьер|развез|замороз|замораж|замерз|ледян/.test(t))return 'cafe';
  return undefined;
}

export function fixtureFrame(s:Snapshot,theme:Theme,heat=0){
  const {rules:r,trip:t}=s;
  function object(id:string,kind:Label|'hero',at:string,vars:Record<string,number>){
    return {id,kind,x:Number(at[2]),y:Number(at[1]),vars};
  }
  return {
    presentation:books[theme],
    world:{w:3,h:3,objects:[
      object('dragon','hero',t.at,{count:t.portions,heat:t.night?80:0}),
      object('shop','source',r.cafe,{heat}),
      object('guest',t.won?'served':'client',r.customer,{light:t.won?3:2}),
      object('channel',t.ice?'ice':'water','f11',{light:r.shade?0:1}),
    ]},
  };
}
