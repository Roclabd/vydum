import type { RequestIdea } from '../shared/fidelity.ts';
import { tokenize } from '../shared/mix/intent.ts';
import { safeText } from './text-policy.ts';

// This is a local *preview*, not the model's fidelity check. Select a playable
// interaction first, then name its pieces from noun slots, never the full input.
const counts = [
  /^(?:1|один|одн[оу]|одна|одного|одной)$/u, /^(?:2|два|две|двух|двумя|оба|обе|пару)$/u,
  /^(?:3|три|тр[её]х|тремя)$/u, /^(?:4|четыре|четыр[её]х)$/u, /^(?:5|пять|пяти)$/u,
];
const countOf = (word:string) => 1 + counts.findIndex(r=>r.test(word));
const amount = /^(?:\d+|шесть|семь|восемь|девять|десять|сто)$/u;
const door = /^(?:ворот|двер|калит|зам(?:ок|к[ауеи])$|сундук|сейф|портал|люк|реш[её]тк|шлагбаум|проход$)/u;
const unlock = /^(?:откр(?!ытк|ыточ)|отопр|отпир|разблок|отпер|распах)/u;
const pickup = /^(?:собир|собер|собр|подб[еи]|бери|забер|возьм|найд|найти|получ|подним(?:и|ать|у)$|наб[еи]|изуч|пойма|пойм|лови|отыс|нажм|нажима|косн|клик|встан)/u;
const environment = /^(?:солнц|тен[ьи]|тень|жар[аеыу]|мороз|холод|тепл[аеоу]|дожд|лав[аеуы]|зон|луж|огн|огон|ветер|ветр|свет[уеа]?$)/u;
const react = /^(?:та[еяю]|растая|растает|растоп|плавит|[зс]амерз|зам[её]рз|ледене(?:ет|ют|л|в|ть)|превра|расцвет|прораст|выраст|заж[ег]|загора|засвет|светит|раст[её]т|исчез)/u;
const item = /^(?:ключ|кристалл|батаре|монет|жетон|алмаз|камн|камеш|зв[её]зд|овц|овеч|овец|ягод|яблок|письм|писем|артефакт|след(?:ы|а|ов)?$|ракуш|кноп|рычаг|плит|светля|пер[оья]|гриб|цвет|медал)/u;
const path = /^(?:пут[ьи]|троп|доро[гж]|мост|маршрут|лабиринт|переправ|тоннел|туннел|рельс|ветк|лестниц|облак|платформ|льдин)/u;
const moving = /^(?:лети|летят|лет[её]ть|ид[её]т|беж|нес[её]т|плыв|полз|прыг|вед[её]т|спаса|дой|добра|едет)/u;
const destination = /^(?:выход|финиш|флаг|флаж|маяк|домик|башн|станци|замк|норк|берег|почт|вершин|школ|крепост|лун[еу]|планет)/u;
const skip = /^(?:перед|через|мимо|про|для|тут|там|если|когда|только|после|чтобы|пусть|будет|нужно|надо|вс[её]|всех|уже|или|пока|тогда|сначала|потом|хочу|игр[ауые]|этот|мо[йяи]|сво[йяи]|три|она|оно|они|его|ему|неё|него|дай|дайте|давай|сделай|пожалуйста|герой|эти|как|тех|сразу|сами?|себе|должен|должна|должны|хочет|хотят|ещ[её]|меня|сможет|другой|хочется|секунд[уы]?|минут[уы]?|раза?|ход[ауы]?|играть)$/u;
const adjective = /(?:ые|ие|ых|их|ую|ая|ого|ему|ому|ыми|ими|ый|ое|ной|ным)$/u;

export function draftIdea(wish:RequestIdea) {
  const text = wish.text.normalize('NFC').toLowerCase();
  const denied = new Set(tokenize(text).filter(w=>w.negated).map(w=>w.raw));
  const privateContext = /(?:зовут|номер|телефон|адрес|улиц|фамил|парол|аккаунт|никнейм|живу в|мо[её] имя)/u.test(text);
  const words = (text.match(/[а-яё]+|\d+/gu) ?? []).map(w=>denied.has(w) ? '' : w);
  const index = (re:RegExp) => words.findIndex(w=>re.test(w));
  const at = (re:RegExp) => words[index(re)];
  const noun = (w:string | undefined) => !privateContext && w && /^[а-яё]{3,20}$/u.test(w) &&
    !skip.test(w) && !amount.test(w) && !countOf(w) && !pickup.test(w) && !unlock.test(w) && !react.test(w) && !denied.has(w) &&
    !/(?:ется|ются|ится|ает|ают|ить|ать|уть|ешь|аются)$/u.test(w) && safeText(w) ? w : undefined;
  function after(i:number) {
    if (i<0) return;
    let j=i+1;
    while (j<i+4 && words[j] && (countOf(words[j]) || amount.test(words[j]) || /^(?:себе|все|всех|на)$/u.test(words[j]) || adjective.test(words[j]))) j++;
    return noun(words[j]);
  }
  const action = index(pickup);
  const number = words.findIndex((w,i)=>(countOf(w) || amount.test(w)) && after(i));
  const target = noun(at(door)) ?? after(index(unlock));
  const enclosure=noun(at(/^загон(?:е|ы|а)?$/u));
  const picked = after(number) ?? after(action) ?? (enclosure ? after(index(/^все[х]?$/u)) : undefined) ?? noun(at(item));
  const resource = picked===target ? noun(words.find(w=>w!==target && item.test(w))) : picked;
  const hero = wish.idea.decor.find(d=>d.kind==='hero');
  const verb = words.findIndex(w=>pickup.test(w) || moving.test(w));
  const actor = noun(hero?.link?.word) ?? noun(at(/^(?:облачк|поезд|паровоз|снеговик)/u)) ??
    (verb>0 && !adjective.test(words[verb-1]) ? noun(words[verb-1]) : undefined);
  const role = hero?.value==='dragon' || hero?.value==='robot' || hero?.value==='fox' ? hero.value :
    actor?.startsWith('облач') ? 'cloud' : actor?.startsWith('поезд') ? 'train' : 'cat';
  const reaction = index(react);
  const zone = noun(words.find(w=>environment.test(w) && !adjective.test(w))) ?? noun(at(/^вод(?:ой|е)$/u));
  const subject = noun(at(/^(?:снегов|л[её]д|льдин|снежин|морожен|воск|капл|вод[аыу]|семеч|росток|цветок|растени|бутон)/u)) ??
    (words[reaction-1]!==zone ? noun(words[reaction-1]) : undefined) ?? after(reaction) ?? actor;
  const goal = noun(at(destination)) ?? after(index(/^(?:до|к)$/u)) ?? after(index(/^спаса/u));
  // «Фонарь загорается, когда соберу две искры» is a real two-piece
  // dependency, not an invitation to replace the named sparks with a zone.
  const conditionalLight = !!(subject && resource && subject!==resource && action>=0 &&
    /^(?:загора|заж|засвет)/u.test(words[reaction]??'') && words.some(w=>/^(?:когда|после|если|пока)$/u.test(w)));
  const mode = conditionalLight || at(unlock) || (at(door) && !(/^зам/u.test(target ?? '') && at(moving))) ? 'gate' :
    reaction>=0 || (zone && action<0 && !at(moving)) ? 'zone' :
    goal && (!resource || resource===goal) ? 'path' :
    action>=0 || resource && !at(path) ? 'collect' : 'path';
  return { mode, actor: actor===resource || actor===target ? undefined : actor, role, target:conditionalLight ? subject : target, resource,
    count:countOf(words[number]) || (number>=0 ? 5 : 0), auto:conditionalLight || words.some(w=>unlock.test(w) && /(?:ся|сь)$/u.test(w)), conditionalLight,
    enclosure, zone, subject,
    reaction:words[reaction] ?? '', path:noun(at(path)), destination:goal };
}
