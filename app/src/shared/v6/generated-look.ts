// Компактный транспорт модели. Ни координат, ни служебных счётчиков,
// ни текста подсказок: их заново строит сервер, в том числе из кэша.
import { z } from 'zod';

export const objectIcons = ['star','berry','track','note','beam','flower','bud','stream','lake',
  'tree','critter','baby','mill','rock','soil','bridge','suspect','hive','span','elephant','island','pier'] as const;
export const heroIcons = ['cloud','dragon','cat','train','robot','fox'] as const;
const behaviours = ['collectible','door','zone','hazard','goal','switch'] as const;
const label = z.string().trim().min(1).max(24).regex(/^[а-яё]+(?:[ -][а-яё]+){0,2}$/iu);
const quantity = z.number().int().min(1).max(5);
const changed = z.string().min(1).max(120).transform(s=>
  s==='tap'||s==='time'||s==='path'||s==='zone' ? s : 'other' as const);

export const lookSchema = z.strictObject({
  hero:z.strictObject({name:label,icon:z.enum(heroIcons)}),
  objects:z.array(z.strictObject({name:label,icon:z.enum(objectIcons),kind:z.enum(behaviours),
    count:quantity.default(1)})).min(2).max(5),
  rules:z.array(z.strictObject({when:label, if:z.record(label,quantity).default({}), then:label})).min(2).max(5),
  auto:z.boolean().default(false),
  // Текст исправлений от модели не хранится и никогда не показывается ребёнку.
  changed:z.array(changed).max(6).default([]),
});
export type Look = z.infer<typeof lookSchema>;
export const compactFormat = `Один JSON задачи на касания. Пример:
{"hero":{"name":"Я","icon":"cat"},"objects":[{"name":"семена","icon":"bud","kind":"collectible","count":2},{"name":"сад","icon":"tree","kind":"goal"}],"rules":[{"when":"семена","if":{},"then":"посажены"},{"when":"сад","if":{"семена":2},"then":"расцвёл"}],"auto":true,"changed":[]}
name — предмет из идеи, скопируй точные русские слова, герой без имени «Я». Герой icon: ${heroIcons.join('|')}; предметы icon: ${objectIcons.join('|')}. Выбирай ближайший значок, а не его название. kind: ${behaviours.join('|')}.
2–5 разных имён, по одному правилу на имя, count=1 по умолчанию, до 6 клеток всего. when=имя; if=словарь {имя:count} всех нужных ранее предметов (или {}); then=новое состояние словами идеи. Имена и состояния до 3 слов и 24 букв. Каждую группу используй в одном дальнейшем условии. Последнее правило — цель с непустым if, auto=true если срабатывает сама. Каждое касание меняет один предмет навсегда. Если не подходит, дай самый близкий план; changed — список упрощений кодами tap, time, path, zone, other либо [].`;

// Сопоставляем именно подписи, а не декоративные значки. В проверку не входят
// подсказки, флаги «сделано» или пояснения об успехе от модели.
export const fold = (s:string) => s.normalize('NFC').toLowerCase().replaceAll('ё','е');
const tokens = (s:string):string[] => fold(s).match(/[а-я]+|\d+/gu) ?? [];
const skip = /^(?:в|на|под|за|с|и|из|по|при|к|от|для|у|до|со|во|над|не|когда|если|лишь|уже|только|после|теперь|тогда|все|сразу|как|тут|там|он|она|оно|они|я|ты|мне|мой|будет|нужно|пусть|надо|сделай|хочу|игру|чтобы|смогу|можно|а|где|потом|затем|сначала|сам|сама|само|сами)$/u;
const quantityWords = [
  /^(?:1|один|одна|одно|одну|одного|одной)$/u,
  /^(?:2|два|две|двух|двумя|оба|обе|пару)$/u,
  /^(?:3|три|трех|тремя)$/u,
  /^(?:4|четыре|четырех)$/u,
  /^(?:5|пять|пяти)$/u,
];
const numberOf = (word:string) => quantityWords.findIndex(pattern=>pattern.test(word))+1;
const stem = (word:string) => {
  const part=word.replace(/(?:иями|ами|ями|ому|ему|ого|его|ой|ая|ый|ое|ую|ые|ий|яя|ов|ей|ом|ям|ах|ам|ях|ем|ы|у|а|я|и|е|о|ю|ь)$/u,'');
  return part.length>=3 ? part : word;
};
const same = (l:string,r:string) => l===r || stem(l)===stem(r);
const meaningful = (s:string) => tokens(s).filter(w=>!skip.test(w) && !numberOf(w));
const actions = [
  /^(?:откр|отоп|отпер|отпир|разблок|распах)/u,
  /^(?:закр|заперт|запир)/u,
  /^(?:собир|собр|собер|взят|взять|бери|забр|забер|подобр|подбер|найд|наш[её]|найти|получ)/u,
  /^(?:раста|тает|тают|таял|таит|таяни|растоп|плав)/u,
  /^(?:све[тч]|засве|заж|загор|горит|горят|сия|включ|осве|светл)/u,
  /^(?:гасн|погас|потух|выключ)/u,
  /^(?:загон|загна|загоня)/u,
  /^(?:косн|трон|траг|наж|вкл|актив|тап|сработ|наступ)/u,
  /^(?:напо|напоя|пои|полей|полива|полит|поль)/u,
  /^(?:выраст|растет|вырос|расцве|зацве|цветет|распус|пророс)/u,
  /^(?:замерз|замороз|замораж|застыл)/u,
  /^(?:спас|освоб|выруч)/u,
  /^(?:появ|возник|показ|прояв)/u,
  /^(?:исчез|пропа|пропад)/u,
  /^(?:взлет|полет|лети|летат|улет|долет)/u,
  /^(?:заряд|заряж)/u,
  /^(?:посад|посаж|саж)/u,
  /^(?:принес|принос|донес|отнес|достав|привез|отвез)/u,
  /^(?:стро|постро|почин|отремонт)/u,
  /^(?:сыгр|зазву|зазвен|звучи|заигр|звон)/u,
];
const effect = (w:string) => actions.findIndex(pattern=>pattern.test(w));
const aligns = (w:string,x:string) => same(w,x) || (effect(w)!==-1&&effect(w)===effect(x));
const genericState = /^(?:готов[оаы]?|взят[оаы]?|собран[оаы]?|активн[оаы]?|нажат[оаы]?|включен[оаы]?|получен[оаы]?|коснулись|отмечен[оаы]?|найден[оаы]?|пройден[оаы]?|сработал[оаи]?|выполнен[оаы]?|касание|здесь|победа)$/u;
const permission = /^(?:можно|может|можем|могу|смогу|сможет|сможешь|сможем|позволь|позвольте|разреши|разрешите|дай|дайте|хочу)$/u;
const infinitive = /(?:ть|ти|чь)$/u;
const prerequisite = /^(?:после|когда|если|пока)$/u;
const gate = /^(?:двер|ворот|замок|калит|сундук|сундуч|решетк|ставн)/u;
const actorDefault = /^(?:я|ты|игрок|герой)$/u;
const changeLabels = {
  tap:'В этой версии предметы меняются от касания.',
  time:'Вместо ожидания по времени здесь нужны касания.',
  path:'Вместо движения по карте здесь касания.',
  zone:'Чтобы войти в зону, коснись её поля.',
  hazard:'Препятствие меняется от касания и не отнимает жизнь.',
  other:'Это версия с касаниями. Не все детали идеи удалось перенести.',
};

export function describeLook(look: Look, idea: string) {
  const result=describeLookDetailed(look,idea);
  return typeof result==='string' ? undefined : result;
}

// Отличаем чужую подпись от неверного количества, порядка или эффекта.
// Причину возвращаем кодом, не прикладывая неподошедшее имя.
export function describeLookDetailed(look: Look, idea: string): 'names'|'intent'|{kept:string[];changed:string[]} {
  if (!idea.trim() || idea.length>500) return 'intent';
  const words=tokens(idea);
  const end=look.rules.at(-1)!;
  // «Хочу собрать X, чтобы Y сама зажглась» не требует нажимать Y.
  // Сопоставляем модальность именно с глаголом результата, не сбора.
  if (look.auto && words.some((w,i)=>permission.test(w) &&
      words.slice(i+1,i+5).some(x=>infinitive.test(x) &&
        (meaningful(end.then).some(v=>aligns(v,x)) || actions[7].test(x) || effect(x)===-1)))) return 'intent';
  const changes = new Set<keyof typeof changeLabels>(look.changed);
  const kept:string[]=[];
  const covered=new Set<string>();
  const seen=new Set<string>();
  const first=new Map<string,number>();
  // Не меняем полярность и не подменяем явные количества.
  const neg=words.filter(w=>w==='не').length;
  if (neg && !(neg===2 && words.some((w,i)=>w==='пока'&&words[i+1]==='не'))) return 'intent';
  if (words.some(w=>w==='без'||w==='вместо'||w==='никогда')) return 'intent';

  for (const [i,o] of [look.hero,...look.objects].entries()) {
    if (!i && actorDefault.test(fold(o.name))) continue;
    const parts=meaningful(o.name);
    if (!parts.length) return 'names';
    for (const part of parts) {
      if (!words.some(w=>same(w,part))) return 'names';
      covered.add(part);
    }
    const key=fold(o.name);
    const pos=words.findIndex(w=>same(w,parts[0]));
    first.set(key,pos);
    if ('count' in o) {
      if (seen.has(key)) return 'names';
      seen.add(key);
      const n=numberOf(words[pos-1]);
      if (n && n!==o.count || /^\d+$/u.test(words[pos-1])&&!n) return 'intent';
      if (numberOf(words[pos-2]) && /(?:ых|их|ые|ие|ую|ой|ый)$/u.test(words[pos-1]) &&
          numberOf(words[pos-2])!==o.count) return 'intent';
      if (o.count>1 && !n && !words.includes('все') && !words.includes('всех')) changes.add('other');
    }
    if (!kept.some(k=>fold(k)===key)) kept.push(o.name);
  }
  for (const r of look.rules) {
    const state=meaningful(r.then);
    if (!state.length || tokens(r.then).some(w=>w==='не'||w==='без')) return 'intent';
    if (meaningful(r.when).some(w=>gate.test(w)) && words.some(w=>actions[0].test(w)) &&
        !state.some(w=>actions[0].test(w))) return 'intent';
    for (const word of state) {
      if (words.some(w=>aligns(w,word))) covered.add(word);
      else if (!genericState.test(word)) return 'names';
    }
    // «Сначала A, потом B» и «B, когда A» имеют один порядок.
    for (const source of Object.keys(r.if)) {
      const i=first.get(fold(source)), j=first.get(fold(r.when));
      if (i===undefined || j===undefined) return 'names';
      const link=words.slice(Math.min(i,j)+1,Math.max(i,j));
      if (link.some(w=>w==='затем'||w==='потом'||w==='тогда') && i>j) return 'intent';
      const reverse=link.some(w=>prerequisite.test(w));
      if (reverse && i<j || i>j && !reverse && words.slice(0,j).some(w=>prerequisite.test(w))) return 'intent';
    }
  }
  // A named destination can be represented by the visible result of a
  // resource interaction (e.g. sheep -> «в загоне»), not by an extra tile.
  // Never claim that landmark just because it happened to occur in the prompt.
  const pen = (w:string)=>/^загон(?:е|а|у|ом)?$/u.test(w);
  const sheep = (w:string)=>/^(?:овеч|овец|овц)/u.test(w);
  const sheepInPen = look.rules.some(r=>meaningful(r.when).some(sheep) &&
    tokens(r.then).some((w,i,s)=>w==='в' && pen(s[i+1]??'')));
  if (words.some(pen) && words.some(sheep) && words.some(w=>gate.test(w)) && !sheepInPen) return 'intent';
  if (sheepInPen && words.some(pen) && !kept.some(k=>pen(fold(k)))) kept.push('загон');
  const actionWords = meaningful(end.then);
  // «A и B» — два условия. Не выдаём проверку только A за исполнение
  // обоих. Не возвращаем непроверенные фрагменты фразы в пояснениях.
  const accounted=(w:string)=>[...covered].some(x=>aligns(w,x));
  for (const [i,w] of words.entries()) {
    if (w!=='и' || !accounted(words[i-1]??'')) continue;
    const second=words.slice(i+1,i+4).find(x=>!skip.test(x)&&!numberOf(x));
    if (second && !accounted(second) && effect(second)===-1 && !/(?:ет|ит|ут|ют|ат|ят|ть|ти|ай|ышь|ишь|ешь)$/u.test(second)) return 'intent';
  }
  // При известном эффекте подмена противоположным исходом не считается адаптацией.
  if (words.some(w=>actions[0].test(w)) && words.some(w=>/^(?:ворот|двер|замок|калит|сундук)/u.test(w))
    && !look.rules.some(r=>meaningful(r.then).some(w=>actions[0].test(w)))) return 'intent';
  if (!actionWords.some(w=>words.some(x=>aligns(w,x)))) changes.add('other');
  if (words.some(w=>/^(?:бег|прыг|ходи|идти|лет|взлет|гонк|плыв|перенес|дойти|довед|двига|сосед)/u.test(w))) changes.add('path');
  if (words.some(w=>/^(?:секунд|минут|таймер|время|кажды|через)/u.test(w))) changes.add('time');
  if (look.objects.some(o=>o.kind==='zone')) changes.add('zone');
  if (look.objects.some(o=>o.kind==='hazard')) changes.add('hazard');
  if (words.some(w=>!skip.test(w)&&!numberOf(w)&&!['пока','всех'].includes(w)&&
    !accounted(w)&&!actions[2].test(w)&&!actions[7].test(w))) changes.add('other');
  return {kept,changed:[...changes].map(code=>changeLabels[code])};
}
