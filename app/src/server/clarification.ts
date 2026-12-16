// Ответ связываем с закрытым идентификатором правила/плана. Не разбираем
// надпись кнопки как новую просьбу и не сохраняем слова ребёнка в игре.
import { conditionIntent as baseCondition, gateText, type GateIntent } from '../shared/mechanics/conditions.ts';
import { orderedGateIntent, orderedGateTasks } from '../shared/v6/ordered-gate.ts';
import { matchStoryGate, storyGates } from '../shared/v6/story-gate.ts';
import { lightGateIntent, lightGateTasks } from '../shared/v6/light-gate.ts';
import { motionGateIntent, motionGateTasks } from '../shared/v6/motion-gate.ts';
import { scenePhrasing } from '../shared/v6/scene-phrasing.ts';
import { zoneIntent, zoneRole, zoneTasks } from '../shared/v6/zone.ts';
import { validateV6 } from '../shared/v6/contract.ts';
import { isGateId } from '../shared/v6/gate.ts';
import { alternatives, type RequestIdea } from '../shared/fidelity.ts';
import { AVAILABLE, planFor } from '../shared/mechanics/phrase.ts';
import { compose } from '../shared/mechanics/compose.ts';
import { experimentalScene, puzzleGame, puzzles, type PuzzleId } from '../shared/mechanics/puzzles.ts';
import { createMix, mixChoices } from '../shared/mix/index.ts';
import { createAct } from '../shared/act/index.ts';
import { ACT_LAWS, ACTS } from '../shared/act/rules.ts';
import type { ClarifyOption } from '../shared/v6/intent.ts';
import { templateById } from '../shared/templates.ts';
import { buildTemplate } from './templates.ts';

type Choice = { id: string; label: string };
const trains = new Map<string, PuzzleId>([['drive-train', 'turn-locomotive'], ['build-rails', 'turn-railway']]);
const names = new Map([
  ['drive-train', 'Вести поезд'], ['build-rails', 'Строить железную дорогу'],
  ['mix-lights', 'Переключать огоньки'], ['act-light', 'Прятаться от света'],
  ['mix-crate', 'Толкать ящики'], ['act-sort', 'Раскладывать по коробкам'],
  ['mix-flood', 'Поливать сад'], ['act-swim', 'Плыть по течению'],
  ['act-throw', 'Кидать снежки'], ['mix-slide', 'Кататься с горки'],
  ['act-plant', 'Сажать семечки'], ['v6-cloud-garden', 'Поливать сад из облака'],
  ['v6-cloud-city', 'Растить город дождём'],
]);

// Для пояснений берём только известные действия, а не содержимое поля
// (оно может содержать имя или другие личные данные). Незнакомые условия
// не выдаём за выполненные даже при совпадении темы или главного героя.
const topics: [RegExp, string][] = [
  [/стрелк|семафор|сигнал|светофор/, 'управления стрелками и сигналами'],
  [/достав|развоз|перевоз|перевез|привез|отвез|посыл|груз/, 'доставки грузов'],
  [/нектар|мед[ауо]?($| )/, 'сбора нектара'], [/убег|убеж|погон|догон|спаса/, 'погони'],
  [/собир|собрат|собер/, 'сбора предметов'], [/рису|рисов|раскрас/, 'рисования'],
  [/фотограф/, 'фотосъёмки'], [/танц/, 'танца'], [/чита/, 'чтения'],
  [/песн|музык|петь|поют/, 'музыки'], [/поле[тч]|летат|летаю/, 'полёта'],
  [/прыж|прыг/, 'прыжков'], [/(?:^| )(?:стро|постро|мост)/, 'стройки'], [/плы|плав/, 'плавания'],
  [/замор|ледян|льд/, 'заморозки'], [/готов|рецепт|испеч|сварить/, 'готовки'],
  [/откр|закр/, 'открывания и закрывания'], [/выраст|выращ|посад/, 'выращивания растений'],
  [/програм|команд|алгоритм|штамп/, 'программы робота'], [/почт|письм/, 'почты'],
  [/переключ|поменя|менять/, 'переключения'], [/ловит|ловлю|пойма/, 'ловли'],
];
export function replacementTopic(wish: RequestIdea) {
  const match = topics.filter(([re]) => re.test(wish.said)).map(([, topic]) => topic);
  if (match.length > 1 || /(?:^| )(?:затем|потом|одновременно)(?: |$)/.test(wish.said))
    return 'всех условий вместе' + (match.length ? ' (' + match.slice(0, 2).join(' и ') + ')' : '');
  return match[0];
}

function replacement(topic: string, label: string) {
  return 'Вместо ' + topic + ' сделаем «' + label + '»';
}
const switchTrack = { id: 'space:rail', label: 'Переводить стрелки и развозить грузы' };
export function studioChoices(wish: RequestIdea, question: string, options: ClarifyOption[]) {
  // Чистая тема («про поезда») ещё не задаёт действие. Если просьба
  // конкретнее, предлагаем существующие планы именно как замены.
  const explicit = replacementTopic(wish);
  // Studio проверяет темы (включая «про ночь и свет») до выбора
  // механики. Лишь остров и поезд могут сработать по одному существительному.
  const broad = options.some(o => o.key === 'drive-train' || o.key === 'v6-island-search');
  const plainTopic = /^(?:хочу |хачу |сделай |давай )?(?:игр[ау] )?(?:про )?(?:поезд[а-я]*|остров[а-я]*|паровоз[а-я]*|электричк[а-я]*|вагон[а-я]*|рельс[а-я]*)$/.test(wish.said);
  const topic = explicit ?? (broad && !plainTopic ? 'исходной игры со всеми условиями' : undefined);
  const choices: Choice[] = [];
  if (options.some(o => o.key === 'drive-train') && /стрелк|семафор|сигнал|светофор/.test(wish.said)) {
    choices.push({ ...switchTrack, label: /стрелк/.test(wish.said) ? switchTrack.label :
      replacement(topic!, switchTrack.label) });
  }
  for (const { key: id, title } of options) {
    const label = names.get(id) ?? title;
    if (!choices.some(c => c.id === id)) choices.push({ id, label: topic ? replacement(topic, label) : label });
  }
  if (choices.length === 1) choices.push({ id: 'action:build', label: replacement('этой игры', 'Мост через ручей') });
  if (topic) question = 'Не все условия получились. Что попробуем вместо этого?';
  return { question, options: choices.map(c => c.label), choices };
}

export function spaceChoices(wish: RequestIdea) {
  const topic = replacementTopic(wish) ?? 'исходной игры со всеми условиями';
  const choices = [{ id: 'space:robot', label: 'Вести робота по следам и ставить штампы' }, switchTrack]
    .map(c => ({ ...c, label: replacement(topic, c.label) }));
  // Старые клиенты /spaces принимают только строки; оставляем их контракт.
  // Современная форма использует исключительно choices с готовыми планами.
  return { clarify: { ...alternatives(wish, true).clarify, choices } };
}

export function actionChoices(wish: RequestIdea, reply: { question: string; options: string[] }) {
  const choices: Choice[] = [];
  const topic = replacementTopic(wish) ?? 'исходной игры со всеми условиями';
  for (const text of reply.options) {
    const p = wish.puzzles.find(p => text === 'Сыграть «' + p.title + '»');
    const action = AVAILABLE.find(a => a.offer === text);
    if (!p && !action) continue;
    if (p && process.env.VYDUM_RULES !== 'on' && experimentalScene(p.id)) continue;
    const id = p?.id ?? 'action:' + action!.action;
    const label = p ? p.title : text[0].toUpperCase() + text.slice(1);
    if (choices.some(c => c.id === id)) continue;
    choices.push({ id, label: replacement(topic, label) });
  }
  for (const a of AVAILABLE) {
    if (choices.length >= 2) break;
    const id = 'action:' + a.action;
    if (!choices.some(c => c.id === id)) choices.push({ id, label: replacement(topic, a.offer) });
  }
  return { ...reply, choices: choices.slice(0, 3) };
}

type ExtraFamily = 'lamp' | 'tiles' | 'rain' | 'freight' | 'stamps' | 'beacons' | 'island' | 'dry' | 'dessert' | 'light' | 'mushroom' | 'motion';
type Condition = GateIntent | {mode:'play'; id:PuzzleId} | {mode:'choose';family:ExtraFamily;missing?:never};

export function conditionIntent(text:string): Condition | undefined {
  const base = baseCondition(text);
  if (base) return base;
  const scene = lightGateIntent(text) ?? motionGateIntent(text);
  if (scene) return {mode:'play', id:scene};
  const zone = zoneIntent(text);
  if (zone?.kind==='match') return {mode:'play', id:zone.id};
  const t = gateText(text);
  const ordered = orderedGateIntent(text);
  if (ordered) return {mode:'play',id:ordered};
  const story = matchStoryGate(text);
  if (story) return {mode:'play',id:`turn-${story}`};
  const spoken = scenePhrasing(text);
  if (spoken) return {mode:'play', id:spoken};
  if (zone) return {mode:'choose', family:/пчел|шмел/u.test(t) ? 'rain' : /плитк|клетк/u.test(t) ? 'tiles' : 'lamp'};
  // Resemblance is only enough to offer explicit alternatives, never a match.
  if (/гриб/u.test(t) && /свет|освет|солнц/u.test(t) && /раст|росл/u.test(t)) return {mode:'choose',family:'mushroom'};
  if ((/тень|тенью/u.test(t) && /маяк/u.test(t) && /луч|свет/u.test(t)) ||
      (/зеркал/u.test(t) && /маршрут|дорожк|путь/u.test(t) && /свет/u.test(t))) return {mode:'choose',family:'light'};
  if ((/фея/u.test(t) && /конверт|письм/u.test(t) && /остров/u.test(t) && /плыв|приблиз|причал/u.test(t)) ||
      (/льд|лед/u.test(t) && /трещ|тресн|лопн|раскол/u.test(t) && /берег/u.test(t))) return {mode:'choose',family:'motion'};
  if (/груз|ящик|коробк/u.test(t) && /стрелк|маршрут|путь/u.test(t) && /поезд|вагон|электричк|паровоз/u.test(t))
    return {mode:'choose',family:'freight'};
  if (/печат|штамп/u.test(t) && /двер/u.test(t) && /шаг/u.test(t)) return {mode:'choose',family:'stamps'};
  if (/(?:^| )остров/u.test(t) && /(?:^| )дом(?:ик)?(?:а|у|е|ом|ами|ы|и|ов|ах)?(?: |$)/u.test(t) &&
      /(?:^| )(?:по)?(?:стро[июя]|став)/u.test(t)) {
    if (/(?:^| )маяк/u.test(t)) return {mode:'choose',family:'beacons'};
    if (/(?:^| )ворот/u.test(t)) return {mode:'choose',family:'island'};
  }
  if (/письм/u.test(t) && /мокр|влажн|промок/u.test(t) && /суш|сух/u.test(t)) return {mode:'choose',family:'dry'};
  if (/десерт/u.test(t) && /камн|валун/u.test(t) && /горяч|раскален|жарк/u.test(t)) return {mode:'choose',family:'dessert'};
}

function isComposedId(id:string): id is PuzzleId {
  if (!id.startsWith('turn-')) return false;
  const key = id.slice(5);
  return isGateId(id) || Object.hasOwn(lightGateTasks,key) || Object.hasOwn(motionGateTasks,key) ||
    Object.hasOwn(zoneTasks,key) || Object.hasOwn(orderedGateTasks,key) || Object.hasOwn(storyGates,key);
}

export function conditionGame(id:PuzzleId, seed:number) {
  const task = puzzles.get(id);
  if (!task || !isComposedId(id)) return;
  const game = puzzleGame(task,seed);
  const role = zoneRole(id);
  return !role ? game : validateV6({...game, intent:{...game.intent,role}, presentation:{...game.presentation,hero:role}});
}

export function conditionChoices(intent: Extract<Condition,{mode:'choose'}>) {
  const keys = intent.missing === 'count';
  const byFamily: Record<typeof intent.family, Choice[]> = {
    light: [
      {id:'turn-sun-shadow',label:'Вместо всей идеи — перекрыть луч маяка тенью'},
      {id:'turn-mirror-path',label:'Вместо всей идеи — осветить зеркалами путь и пройти'},
    ],
    mushroom: [
      {id:'turn-lamp-mushrooms',label:'Вместо всей идеи — вырастить три гриба на свету'},
      {id:'turn-lamp-pair',label:'Вместо всей идеи — вырастить два гриба на свету'},
    ],
    motion: [
      {id:'turn-island-mail',label:'Вместо всей идеи — дождаться острова и доставить письмо'},
      {id:'turn-ice-escape',label:'Вместо всей идеи — прыгнуть с треснувшего льда на берег'},
    ],
    lamp: [
      {id:'turn-zone-rain-lamp',label:'Вместо всей идеи — погасить фонарик одной каплей'},
      {id:'turn-zone-rain-lamp2',label:'Вместо всей идеи — погасить фонарик двумя каплями'},
    ],
    tiles: [
      {id:'turn-zone-shade-paint',label:'Вместо всей идеи — с котом красить плитки в тени'},
      {id:'turn-zone-sun-paint',label:'Вместо всей идеи — с котом красить плитки на солнце'},
    ],
    rain: [
      {id:'turn-zone-rain-flowers',label:'Вместо всей идеи — полить оба цветка, не мочить пчёл'},
      {id:'turn-zone-rain-blue',label:'Вместо всей идеи — полить только синий цветок'},
    ],
    freight: [
      {id:'turn-unload-switch',label:'Вместо всей идеи — выгрузить ящики, затем перевести стрелку'},
      {id:'turn-trainfix',label:'Вместо всей идеи — починить рельсы и запустить поезд'},
    ],
    stamps: [
      {id:'turn-third-stamp-door',label:'Вместо всей идеи — печать через три шага и дверь'},
      {id:'turn-keygate3',label:'Вместо всей идеи — открыть дверь тремя ключами'},
    ],
    beacons: [
      {id:'turn-beacon-build',label:'Вместо всей идеи — четыре маяка, потом домики'},
      {id:'turn-islandgate',label:'Вместо всей идеи — построить дом за воротами'},
    ],
    island: [
      {id:'turn-islandgate',label:'Вместо всей идеи — построить дом за воротами'},
      {id:'turn-beacon-build',label:'Вместо всей идеи — четыре маяка, потом домики'},
    ],
    dry: [
      {id:'turn-dryletter',label:'Вместо всей идеи — высушить письмо и доставить его'},
      {id:'turn-dessertheat',label:'Вместо письма — доставить десерт мимо горячих камней'},
    ],
    dessert: [
      {id:'turn-dessertheat',label:'Вместо всей идеи — испечь десерт и довезти его в тени'},
      {id:'turn-dryletter',label:'Вместо десерта — высушить и доставить письмо'},
    ],
    keys: [
      {id:'turn-keygate1',label:keys?'Один ключ':'Вместо всей идеи — дверь с одним ключом'},
      {id:'turn-keygate2',label:keys?'Два ключа':'Вместо всей идеи — дверь с двумя ключами'},
      {id:'turn-keygate3',label:keys?'Три ключа':'Вместо всей идеи — дверь с тремя ключами'},
    ],
    crate: [
      {id:'turn-crateplate',label:'Вместо всех условий — толкать ящик после шага на плиту'},
      {id:'turn-cratefree',label:'Вместо плиты — толкать ящик без замка'},
    ],
    toys: [
      {id:'turn-toylamp',label:'Вместо всех условий — собирать игрушки после включения лампы'},
      {id:'turn-toyfree',label:'Вместо комнаты с замком — собирать игрушки без лампы'},
    ],
    train: [
      {id:'turn-trainfix',label:'Вместо всех условий — запустить поезд после ремонта рельсов'},
      {id:'turn-trainfree',label:'Вместо ремонта — запустить поезд сразу'},
    ],
  };
  const choices = byFamily[intent.family];
  return {question:keys?'Сколько ключей должно открыть дверь?':'Так связать все действия пока не получается. Что попробуем вместо этого?',
    options:choices.map(x=>x.label),choices};
}

export function choiceGame(id: string) {
  if (isComposedId(id)) return conditionGame(id,1);
  if (id === 'action:frozen-cafe') return compose(planFor({ action: 'serve', theme: 'cafe', rules: ['freeze'] }, 1).plan);
  const key = trains.get(id) ?? id;
  const task = puzzles.get(key as PuzzleId);
  if (task && !task.cues.some(re => re.source === '(?!)') &&
      (process.env.VYDUM_RULES === 'on' || !experimentalScene(task.id))) return puzzleGame(task, 1);
  const a = AVAILABLE.find(a => id === 'action:' + a.action);
  if (a) return compose(planFor({ action: a.action, rules: [] }, 1).plan);
  const act = ACTS.find(a => id === 'act-' + a);
  if (act) return createAct({ hero: 'cat', act, mode: 'walk', law: ACT_LAWS.walk[0] });
  const row = mixChoices().find(c => id === 'mix-' + c.mode);
  if (row) return createMix({ hero: 'cat', mode: row.mode, properties: row.properties, law: row.laws[0] });
  if (id.startsWith('template:')) {
    const t = templateById(id.slice(9));
    if (t?.engine === 'mech') {
      const out = buildTemplate(t.id, 1, 0);
      if (out.built.engine === 'mech') return out.built.game;
    }
  }
}

export function templateChoices(wish: RequestIdea, ids: string[]) {
  const topic = replacementTopic(wish) ?? 'исходной игры со всеми условиями';
  const choices = ids.map(id => ({ id: 'template:' + id, label: replacement(topic, templateById(id)!.title) }));
  if (choices.length === 1) choices.push({ id: 'action:build', label: 'Вместо этой игры сделаем мост через ручей' });
  return choices.slice(0, 3);
}
