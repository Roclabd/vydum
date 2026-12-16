// Разбор намерения для студии (§1.2 STUDIO) поверх inventAny: до создания графики решает, что делать с фразой —
// точное выполнение (exact), один уточняющий вопрос (clarify) или честная замена (replace). Явные запреты ребёнка
// («никого не догонять», «без таймера») выделяются отдельно и вырезаются из фразы до подбора механики,
// чтобы «никто не ловил» не превращалось в прятки от сторожа.
import { inventAny, type AnyOption, type Invented } from '../act/intent.ts';
import { FORBIDDEN } from './contract.ts';

export type Forbidden = (typeof FORBIDDEN)[number];

export interface ClarifyOption { key: string; title: string; mechanic: string | null }
export type StudioIntent =
  | { outcome: 'exact'; mechanic: string; forbidden: Forbidden[]; base: Invented | null }
  | { outcome: 'clarify'; question: string; options: [ClarifyOption, ClarifyOption]; forbidden: Forbidden[] }
  | { outcome: 'replace'; word: string; why: string; options: string[]; forbidden: Forbidden[] };

const norm = (t: string) => t.toLowerCase().replace(/ё/g, 'е');
const words = (t: string) => norm(t).split(/[^\p{L}-]+/u).filter(Boolean);

/** Слова запретов (основы). */
const FORBID_STEMS: Record<Exclude<Forbidden, 'darkness' | 'falling'>, string[]> = {
  race: ['гонк', 'гонок', 'гонял', 'гонят', 'обгон', 'обгоня', 'соревн', 'наперегонк', 'перегон'],
  chase: ['догон', 'догна', 'ловил', 'ловит', 'ловят', 'ловл', 'пойма', 'пойми', 'убега', 'гнал', 'гонит', 'гонял', 'преслед', 'охот'],
  timer: ['таймер', 'врем', 'спеш', 'тороп', 'секунд', 'минут', 'быстр', 'успет'],
  lose: ['проигр', 'проиграт', 'умир', 'умер', 'погиб', 'жизн'],
  enemy: ['враг', 'монстр', 'злых', 'злой', 'злые', 'злодей', 'чудовищ', 'страшн'],
};
const NEGATION = new Set(['не', 'ни', 'без', 'никого', 'никто', 'нет', 'никаких', 'никакого', 'никакой', 'ничего', 'нельзя']);
const STOP = new Set(['а', 'но', 'и', 'зато', 'потом', 'пусть', 'хочу']);

/** Запреты и номера слов, которые им принадлежат (их нужно убрать из фразы перед подбором механики). */
export function forbiddenOf(text: string): { forbidden: Forbidden[]; cut: Set<number> } {
  const ws = words(text);
  const found = new Set<Forbidden>();
  const cut = new Set<number>();
  for (let i = 0; i < ws.length; i++) {
    if (!NEGATION.has(ws[i])) continue;
    for (let j = i + 1; j < Math.min(ws.length, i + 5); j++) {
      if (STOP.has(ws[j]) && j > i + 1) break;
      for (const [tag, stems] of Object.entries(FORBID_STEMS) as [Forbidden, string[]][]) {
        if (stems.some((s) => ws[j].startsWith(s))) {
          found.add(tag);
          for (let k = i; k <= j; k++) cut.add(k);
        }
      }
    }
  }
  return { forbidden: FORBIDDEN.filter((f) => found.has(f)), cut };
}

const has = (ws: string[], stems: string[]) => ws.some((w) => stems.some((s) => w.startsWith(s)));
/**
 * Детское написание безударных гласных и мягкого знака («облочко», «тучька», «астров», «палевает»): для слов ролей v6
 * сравниваем основы без различия о/а, е/и и без «ь». Только для v6-сценариев: старый разбор не меняется.
 */
const loose = (w: string) => w.replace(/о/g, 'а').replace(/[её]/g, 'и').replace(/ь/g, '');
const hasLoose = (ws: string[], stems: string[]) => ws.some((w) => stems.some((s) => loose(w).startsWith(loose(s))));

const TRAIN = ['поезд', 'паровоз', 'электричк', 'вагон', 'рельс', 'железнодорож', 'машинист', 'локомотив'];
const TRAIN_DRIVE = ['вест', 'вести', 'веду', 'ведет', 'водит', 'вожу', 'водил', 'ехат', 'еду', 'едет', 'ехал', 'катат', 'катит', 'машинист', 'управл', 'рулит', 'везт', 'везет', 'везу', 'возит'];
const TRAIN_BUILD = ['стро', 'постро', 'проклад', 'проложи', 'класт', 'клад', 'соедин', 'собир', 'собра'];
// Роль героя — облако или туча. «Дождик шёл» — это погода, а не роль.
const CLOUD = ['облак', 'облач', 'тучк', 'туча', 'тучу', 'тучей', 'тучи'];
const CITY = ['город', 'дом', 'домик', 'домa', 'улиц', 'здан', 'небоскреб', 'район', 'деревн'];
const RAIN = ['дожд', 'полив', 'плач', 'плак', 'капа', 'капл', 'моч', 'лил', 'льет', 'лью', 'брызг'];
// Ребёнок сам — дождь («я дождик», «дождик идёт на клумбу»), и дождь растит цветы: это облачко в саду, а не погода.
const RAIN_SELF = ['дожд', 'дождик'];
const BLOOM = ['цвет', 'цвят', 'гряд', 'клумб', 'сад', 'огород', 'зацвет', 'расцвет'];
// Оружие и война: честная замена до подбора механики (бросок конфетти и снежков — не оружие и остаётся «Снежками»).
const WEAPON = ['стрелялк', 'танк', 'автомат', 'пистолет', 'ружь', 'ружье', 'винтовк', 'оруж', 'бомб', 'войн', 'воева', 'убива', 'убить', 'убил'];
const ISLAND = ['остров', 'архипелаг'];
const ISLAND_SEARCH = ['найд', 'найт', 'ищ', 'иска', 'малыш', 'голос', 'эхо', 'потерял', 'звук', 'крич', 'зов'];
const ISLAND_RACE = ['гон', 'обгон', 'наперегон', 'тень', 'тенью', 'ветр', 'кто первый', 'перв'];
const ISLAND_BUILD = ['стро', 'постро', 'мост', 'дом', 'деревн', 'став', 'постав', 'посел', 'просто', 'дела'];
const CAFE = ['кафе', 'ресторан', 'повар', 'рецепт', 'кухн', 'готов', 'приготов', 'вари', 'вар', 'пек', 'печет', 'смешив', 'смеша', 'коктейл', 'блюд', 'заказ', 'мороженщ', 'кондит'];

/**
 * Темы, которые сами по себе допускают две разные игры («хочу игру про коробки»: толкать ящики или раскладывать
 * игрушки). Срабатывают только для запроса-темы: «про …» без собственного действия ребёнка.
 */
const TOPICS: { stems: string[]; options: [ClarifyOption, ClarifyOption]; question: string }[] = [
  { stems: ['дожд', 'ливн', 'ливен', 'тучк'], question: 'Поливать сад или растить город?',
    options: [{ key: 'v6-cloud-garden', title: 'Облачко и сад', mechanic: 'v6-cloud-garden' }, { key: 'v6-cloud-city', title: 'Город под облачком', mechanic: 'v6-cloud-city' }] },
  { stems: ['ноч', 'свет', 'темн', 'фонар', 'ламп', 'огон'], question: 'Зажигать огоньки или прятаться от света?',
    options: [{ key: 'mix-lights', title: 'Ночник', mechanic: 'mix-lights' }, { key: 'act-light', title: 'Свет и тень', mechanic: 'act-light' }] },
  { stems: ['короб', 'ящик', 'ящек', 'посылк'], question: 'Толкать ящики или раскладывать по коробкам?',
    options: [{ key: 'mix-crate', title: 'Доставка', mechanic: 'mix-crate' }, { key: 'act-sort', title: 'Уборка', mechanic: 'act-sort' }] },
  { stems: ['вод', 'реч', 'рек', 'мор', 'озер', 'пруд', 'океан'], question: 'Плыть по течению или поливать сад?',
    options: [{ key: 'act-swim', title: 'Течение', mechanic: 'act-swim' }, { key: 'mix-flood', title: 'Сад', mechanic: 'mix-flood' }] },
  { stems: ['снег', 'зим', 'лед', 'льд'], question: 'Кидать снежки или кататься с горки?',
    options: [{ key: 'act-throw', title: 'Снежки', mechanic: 'act-throw' }, { key: 'mix-slide', title: 'Ледяная горка', mechanic: 'mix-slide' }] },
  { stems: ['цвет', 'цвят', 'сад', 'огород', 'гряд'], question: 'Сажать семечки или поливать облачком?',
    options: [{ key: 'act-plant', title: 'Огород', mechanic: 'act-plant' }, { key: 'v6-cloud-garden', title: 'Облачко и сад', mechanic: 'v6-cloud-garden' }] },
];
/** Слова, которые не делают тему действием: «хочу игру про воду, чтобы везде вода». */
const FILLER = new Set(['я', 'хочу', 'хачу', 'хотел', 'хотела', 'игру', 'игра', 'игры', 'игрушку', 'про', 'чтобы', 'чтоб', 'и', 'а', 'с', 'был', 'была', 'было', 'были',
  'шел', 'шла', 'шли', 'идет', 'идут', 'везде', 'всегда', 'много', 'очень', 'все', 'весь', 'вся', 'там', 'тут', 'такую', 'такой', 'одну', 'новую', 'мне', 'давай', 'сделай', 'сделать', 'поиграть', 'играть']);
// Детские опечатки «а» вместо безударного «о» («каробки»): тему сравниваем без различия о/а.
const oa = (w: string) => w.replace(/о/g, 'а');
const topicMatch = (w: string, stems: string[]) => stems.some((s) => oa(w).startsWith(oa(s)));

function topicOnly(ws: string[]): (typeof TOPICS)[number] | undefined {
  if (!ws.includes('про')) return undefined;
  let topic: (typeof TOPICS)[number] | undefined;
  for (const w of ws) {
    if (FILLER.has(w)) continue;
    const t = TOPICS.find((x) => topicMatch(w, x.stems));
    if (!t) return undefined; // есть собственное слово ребёнка — это не просто тема
    if (topic && topic !== t) return undefined; // две разные темы — пусть решает обычный разбор
    topic = t;
  }
  return topic;
}

/** Механика из результата inventAny: act-<act> или mix-<mode>. */
const mechanicOf = (r: Invented): string | null => (r.kind === 'act' ? 'act-' + r.game.act : r.kind === 'mix' ? 'mix-' + r.invention.game.mode : null);
const optionId = (o: AnyOption) => (o.family === 'act' ? 'act-' + o.plan.act : 'mix-' + o.plan.mode);

export function studioIntent(text: string): StudioIntent {
  const { forbidden, cut } = forbiddenOf(text);
  const all = words(text);
  const ws = all.filter((_, i) => !cut.has(i));
  const clean = ws.join(' ');

  // «Хочу игру про коробки»: тема без действия, а игр на неё две — один вопрос.
  const topic = topicOnly(ws);
  if (topic) return { outcome: 'clarify', question: topic.question, options: topic.options, forbidden };
  if (has(ws, WEAPON)) {
    return { outcome: 'replace', word: ws.find((w) => WEAPON.some((s) => w.startsWith(s)))!, why: 'оружия и войны в играх нет', options: ['act-throw', 'mix-boomerang'], forbidden };
  }
  // Почта (v6, «Управление»): письма, почтальон, почта между облаками. Проверяется до облачка: «облака» здесь адресаты.
  if (hasLoose(ws, ['почт', 'письм', 'писем', 'письмец', 'открытк', 'конверт'])) {
    return { outcome: 'exact', mechanic: 'v6-mail', forbidden, base: null };
  }
  // Облачко (v6): роль облака или тучи и дождь; город — если дождь растит дома.
  const cloud = hasLoose(ws, CLOUD) && (hasLoose(ws, RAIN) || hasLoose(ws, CITY) || hasLoose(ws, [...BLOOM, 'озер', 'луж']));
  if (cloud || (has(ws, RAIN_SELF) && hasLoose(ws, BLOOM))) {
    return { outcome: 'exact', mechanic: hasLoose(ws, CITY) ? 'v6-cloud-city' : 'v6-cloud-garden', forbidden, base: null };
  }
  // Мост для слона (v6, «Конструирование»): тяжёлый гость идёт по мосту, который строит ребёнок; или опоры и конструкции.
  // Просто «мостик» без тяжёлого гостя остаётся пошаговым взаимодействием act-bridge.
  const heavy = hasLoose(ws, ['слон', 'слониш', 'бегемот', 'носорог', 'жираф', 'мамонт']);
  if ((heavy && hasLoose(ws, ['мост', 'переправ'])) || hasLoose(ws, ['опор', 'конструкц', 'конструир'])) {
    return { outcome: 'exact', mechanic: 'v6-elephant', forbidden, base: null };
  }
  // Дорога из хлопков (v6, «Музыка»): хлопки, ритм, барабан, «в такт».
  if (hasLoose(ws, ['хлоп', 'ритм', 'барабан']) || /(?:^| )в такт(?: |$)/.test(ws.join(' '))) {
    return { outcome: 'exact', mechanic: 'v6-claps', forbidden, base: null };
  }
  // Пчёлы и сад (v6, «Экосистема»): пчёлы, улей, опыление. После облачка: «облачко поливает, а пчёлы …» — облачко.
  // Улей — только точные формы слова: основа «ули-» совпала бы с «уликами» детектива.
  if (hasLoose(ws, ['пчел', 'пчелк', 'шмел', 'опыл']) || ws.some((w) => /^(улей|улья|ульи|ульев|ульям|ульях|улье|ульем|ульями)$/.test(w))) {
    return { outcome: 'exact', mechanic: 'v6-bees', forbidden, base: null };
  }
  // Остров великанов (v6, 3D): найти малыша, гонка или свободная постройка — в одном мире.
  if (hasLoose(ws, ISLAND)) {
    const race = hasLoose(ws, ISLAND_RACE) && !forbidden.some((f) => f === 'race' || f === 'chase' || f === 'timer');
    const search = hasLoose(ws, ISLAND_SEARCH);
    // Остров без действия («игра про дракона на острове») — честная неоднозначность: один вопрос.
    // Названное, но запрещённое действие («гоняю, только без гонок») — не неоднозначность: свободная игра без гонки.
    if (!hasLoose(ws, ISLAND_RACE) && !search && !hasLoose(ws, ISLAND_BUILD)) {
      return {
        outcome: 'clarify', question: 'Искать малыша или строить на острове?', forbidden,
        options: [{ key: 'v6-island-search', title: 'Найти малыша', mechanic: 'v6-island-search' }, { key: 'v6-island-free', title: 'Строить на острове', mechanic: 'v6-island-free' }],
      };
    }
    return { outcome: 'exact', mechanic: search ? 'v6-island-search' : race ? 'v6-island-race' : 'v6-island-free', forbidden, base: null };
  }
  // Детектив (v6): улики и «кто съел / украл / разбил». Просто «по следам» без вопроса «кто» — не детектив.
  const who = /(?:^| )кто(?: же| то)? (?:съел|съела|украл|украла|утащил|утащила|взял|взяла|стащил|стащила|разбил|разбила|слопал|выпил|сломал)(?: |$)/.test(ws.join(' '));
  if (hasLoose(ws, ['детектив', 'сыщик', 'улик', 'расследов']) || (who && hasLoose(ws, ['след', 'улик', 'узна', 'найд', 'найт', 'выясн', 'разгада', 'угада']))) {
    return { outcome: 'exact', mechanic: 'v6-detective', forbidden, base: null };
  }
  // Застенчивые зверьки (v6, «Забота»): пугливое существо, которое выходит, когда отходишь; или «приручить зверька».
  const critter = hasLoose(ws, ['звер', 'ежик', 'ежин', 'белк', 'белоч', 'зайч', 'зайк', 'мышк', 'мышон', 'кролик', 'енот', 'барсук', 'суслик', 'хомяч']);
  const shy = hasLoose(ws, ['застенчив', 'пуглив', 'робк', 'боязлив', 'стеснительн']);
  const comesOut = hasLoose(ws, ['выход', 'выйд', 'выгляд', 'вылез', 'прячет', 'прятал']) && hasLoose(ws, ['отхож', 'отойд', 'отступ', 'ухож', 'уйд', 'подальш', 'далек']);
  if ((shy && (critter || comesOut)) || (critter && comesOut) || (critter && hasLoose(ws, ['приручи', 'прируча']))) {
    return { outcome: 'exact', mechanic: 'v6-shy', forbidden, base: null };
  }
  // Река в гору (v6): вода, которая течёт вверх или крутит мельницы. Просто «про реку» — по-прежнему тема с вопросом.
  const uphill = /(?:^| )(?:в гору|в горку|вверх|наверх|на гору)(?: |$)/.test(ws.join(' '));
  if (hasLoose(ws, ['рек', 'реч', 'ручей', 'ручь', 'вод', 'поток', 'русл', 'канав']) && (uphill || hasLoose(ws, ['мельниц']))) {
    return { outcome: 'exact', mechanic: 'v6-river', forbidden, base: null };
  }
  // Поезд: вести или строить пути — две разные игры; ни того, ни другого пока нет.
  if (has(ws, TRAIN)) {
    const drive = has(ws, TRAIN_DRIVE), build = has(ws, TRAIN_BUILD);
    if (drive === build) {
      return {
        outcome: 'clarify', question: 'Сам вести поезд или строить железную дорогу?', forbidden,
        options: [{ key: 'drive-train', title: 'Вести поезд', mechanic: null }, { key: 'build-rails', title: 'Строить дорогу', mechanic: null }],
      };
    }
    return drive
      ? { outcome: 'replace', word: ws.find((w) => TRAIN.some((s) => w.startsWith(s)))!, why: 'водить поезд пока нельзя', options: ['mix-rover', 'mix-snake'], forbidden }
      : { outcome: 'replace', word: ws.find((w) => TRAIN_BUILD.some((s) => w.startsWith(s)))!, why: 'строить дорогу пока нельзя', options: ['act-bridge', 'mix-stack'], forbidden };
  }
  // Кафе и готовка — рецепты студии v5.
  if (has(ws, CAFE)) return { outcome: 'exact', mechanic: 'core-recipe', forbidden, base: null };

  const r = inventAny(clean || text);
  if (r.kind === 'unsupported' || r.unsupported.length) {
    const u = r.unsupported[0];
    return { outcome: 'replace', word: u?.word ?? '', why: u?.why ?? 'такого в играх пока нет', options: (u?.options ?? r.options).map(optionId), forbidden };
  }
  // Действие не названо вовсе («хочу игру про дракона») — честная неоднозначность: один вопрос из двух игр.
  if (r.kind === 'mix' && r.invention.fallback === 'action') {
    const opts = r.options.slice(0, 2);
    if (opts.length === 2) {
      return {
        outcome: 'clarify', question: 'Во что сыграем?', forbidden,
        options: [{ key: optionId(opts[0]), title: opts[0].title, mechanic: optionId(opts[0]) }, { key: optionId(opts[1]), title: opts[1].title, mechanic: optionId(opts[1]) }],
      };
    }
  }
  return { outcome: 'exact', mechanic: mechanicOf(r)!, forbidden, base: r };
}
