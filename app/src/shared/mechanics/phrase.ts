// Выбор компонентов по фразе ребёнка (TIM-150, шаг 3). Не ветка под демонстрационную фразу, а два слоя:
// 1) разбор фразы в замысел (Spec): главное действие, тема, особые правила — словарём библиотеки или моделью;
// 2) planFor: замысел → набор компонентов и цель. Один и тот же planFor используют все стратегии, поэтому модель
//    никогда не присылает компоненты или правила напрямую — только значения из закрытых списков.
// Если действие не распознано, ответ честно говорит об этом и предлагает готовые варианты, а не подменяет
// просьбу прогулкой.
import { COMPONENTS, type ComponentId } from './components.ts';
import type { Plan, ThemeId } from './compose.ts';
import { tokenize } from '../mix/intent.ts';

export type ActionId = 'serve' | 'build' | 'herd';
export const ACTIONS: readonly ActionId[] = ['serve', 'build', 'herd'];
/** Особые правила, которые можно заказать словами. */
export type RuleWish = 'freeze' | 'melt-in-sun' | 'night-guests' | 'drive';
export const RULE_WISHES: readonly RuleWish[] = ['freeze', 'melt-in-sun', 'night-guests', 'drive'];
/** Какой компонент реализует пожелание (для отчётов и стенда). */
export const WISH_COMPONENT: Record<RuleWish, ComponentId> = { freeze: 'freeze', 'melt-in-sun': 'melt-in-sun', 'night-guests': 'order-window', drive: 'drive' };
/** Темы, которые подписывают «доставку». Остальные темы задаются действием. */
export type ServeTheme = Extract<ThemeId, 'cafe' | 'reef' | 'mail'>;
export const SERVE_THEMES: readonly ServeTheme[] = ['cafe', 'reef', 'mail'];

/** Замысел ребёнка в терминах библиотеки. */
export interface Spec {
  action: ActionId;
  theme?: ServeTheme;
  rules: RuleWish[];
}

/** Начало слова: в JS \b не работает с кириллицей («раСТАЯло» — не стая, «сЛЕДом» — не лёд). */
const B = '(?<![а-я])';
const re = (s: string) => new RegExp(s.replaceAll('<', B));

/**
 * Слова действий — основы глаголов и существительных, а не готовые фразы. Порядок — приоритет: стая, потом мост,
 * потом доставка («строить мосты для кафе» — про мосты). Мост — только мост, переправа, пролёт или «строю/кладу
 * … через реку»: «построить замок из кубиков» — не мост. Ледяная переправа — это лёд, а не мост.
 */
const HERD_NOUNS = re('<(ста[яюией]|стад|пастух)');
const HERD_VERBS = re('<(гоня|гоню|гонит|гоним|отгон|отогна|отгоню|прогон|прогна)');
/**
 * Гнать перед собой (отгон, компонент drive), а не вести за собой. «Догоняю», «погоня» — другое: основы с начала
 * слова. Без животных («гоняю мяч», «толкаю тележку») стаей не считается.
 */
const DRIVE_VERBS = re('(<(гоня|гоню|гонит|гоним|гнать|отгон|отогна|прогон|прогна|загоня|загоню|загнат|загони|подгоня|подгоню|подгони|выгоня|выгоню|подталк|толка[юеи]|направля|пуга)|убега[юе]т? от меня|разбега|<впереди|передо мной|перед собой)');
const ANIMALS = re('<(ов[цея]|овеч|барашк|баран|коз[аыуляо]|козоч|коров|телят|теленк|гус(ь|ей|я|ят|ен|и)|утк|утят|утен|кур(иц|оч)|цыплят|лошад|жеребят|олен|поросят|свин)');
const YOUNG = re('<(детеныш|малыш|птенц|птенч|утят|утен|цыплят|котят|щен|ягнят|жеребят|гусят|овеч|овец)');
const LEAD = re('(за мной|за собой|<домой|<гнезд|<загон|<вед[уеёи]|<вест|<привод|<привед|<привож|<отвод|<отвед)');
const LEAD_VERBS = re('(за мной|за собой|<вед[уеёи]|<вест|<привод|<привед|<привож|<отвод|<отвед)');
const BRIDGE = re('<(мост|переправ|пролет(?!а|е))');
const BUILD_VERB = re('<(строи|строю|постро|кладу|клад[её]т|класть|положи|прокла|склады|сложу|сложи|выклад|выложи|уклады|уложи)');
const ACROSS = re('<(через|над) (реку|речку|ручей|воду|овраг|пропасть|озеро|болото|пруд|ров)');
const SERVE_VERBS = re(
  '<(готов(?!(ит|ь|и|им)?ь?ся|люсь)|корм|угощ|пода[юеёвй]|подай|разнос|разнош|разнес|принос|принош|относ|отнош|отнес|отдава|отдаю|разда[юв]|развоз|развож|достав(?!а)|возвраща|верну|спас|несу|нест[иь]|ношу|носит|везу|возит)'
);
const SERVE_NOUNS = re('<(кафе|морожен|повар|почт|письм|посылк|конверт|заказ|гост|рыб)');
/**
 * Другое занятие с тем же предметом: «раскрашиваю мост на картинке», «читаю письмо», «стая пролетает, а я ловлю
 * бабочек». Если действие узнано только по предмету (без своего глагола), а такой глагол есть — это не наша игра,
 * лучше спросить, чем подменить.
 */
export const OTHER_ACTIVITY = re(
  '<(рису|рисов|нарис|раскраш|покраш|краш|фотограф|сфотограф|снима|чита|прочит|слуша|смотр|посмотр|разгляд|счита|посчита|лов[ляи]|пойма|пряч|прята|спрят|ката[юе]|катат|пиш[уе]|писа|напис|рыбач|рыбалк|танцу|пою|спою|прыга|запомина|собираю паз|физкульт|гимнаст|зарядк|акробат)'
);

/** Главное действие и узнано ли оно по глаголу (а не только по предмету). */
function actionOf(t: string): { action: ActionId; verb: boolean } | undefined {
  const animals = YOUNG.test(t) || ANIMALS.test(t) || HERD_NOUNS.test(t);
  // «Гоняю мяч» — не стая: глагол гона считается только рядом с животными.
  if (HERD_NOUNS.test(t) || (HERD_VERBS.test(t) && animals) || (DRIVE_VERBS.test(t) && animals) || (animals && LEAD.test(t)))
    return { action: 'herd', verb: HERD_VERBS.test(t) || LEAD_VERBS.test(t) || DRIVE_VERBS.test(t) };
  // Ледяная переправа по пути с подносом — это доставка со льдом; переправа сама по себе (из льдин, снежных
  // кирпичей) — стройка ледяного моста.
  const iceCrossing = FREEZE_WORDS.test(t) && !re('<мост').test(t) && SERVE_VERBS.test(t);
  const across = BUILD_VERB.test(t) && (ACROSS.test(t) || ICE_WORDS.test(t) && /дорожк|тропин|тропк/.test(t));
  if (!iceCrossing && (BRIDGE.test(t) || across)) return { action: 'build', verb: BUILD_VERB.test(t) };
  if (SERVE_VERBS.test(t)) return { action: 'serve', verb: true };
  // Рыба может быть героем подводной игры, без доставки.
  if (/ныр|дышат|кислород/.test(t) && /рыб/.test(t)) return undefined;
  if (SERVE_NOUNS.test(t)) return { action: 'serve', verb: false };
  return undefined;
}

/** Слово — глагол действия сборщика (стая, отгон, мост, доставка). Для поиска неузнанных глаголов (coverage.ts). */
export function mechVerb(word: string): boolean {
  const t = norm(word);
  return [HERD_VERBS, LEAD_VERBS, DRIVE_VERBS, BUILD_VERB, SERVE_VERBS].some((r) => r.test(t));
}

const THEME_WORDS: readonly [ServeTheme, RegExp][] = [
  ['mail', re('<(почт|письм|конверт|посылк|открытк)')],
  ['reef', re('<(риф|рыб|коралл|актини|черепах|мор[еяю]|морск)')],
  ['cafe', re('<(кафе|морожен|готов|угощ|повар)')],
];

/**
 * Слова правил. «Лёд» — отдельным словом («следом», «следы» — не лёд). «Тает» — только про лёд и вместе с солнцем,
 * светом или жарой: «мороженое тает во рту» правилом не считается.
 */
export const ICE_WORDS = /(?<![а-я])(лед|льд)/;
export const FREEZE_WORDS = /(замор[оа][зж]|замерз|(?<![а-я])(лед|льд))/;
export const MELT_WORDS = /(?<![а-я])(та[еяю]|раста|подта|растоп|топит|топят|расплав|плав[ия]|исчез|пропада)/;
export const SUN_WORDS = /(?<![а-я])(солн|свет|жар|днем|днё|тепл|луч)/;
/**
 * Ночные гости (окно заказа): ночь в части фразы, где нет льда и таяния («днём тает, а ночью держится» — про лёд,
 * не про гостей). «На ночь», «спокойной ночи» — не окно: основа «ночь» не считается. Сова сама по себе — не признак:
 * «забираю конверты у совы» — сова помогает, а не ждёт ночью.
 */
const NIGHT_WORDS = re('(<(ночн|ночью|ночам|ночами|полноч|затемно)|в темноте|когда стемнеет)');
/** Часть фразы про сам лёд ночью («ночью вода замерзает», «ночью лёд держится»), а не про гостей. */
const ICE_STATE = new RegExp('(замор|замерз|' + B + 'держ|' + MELT_WORDS.source + ')');
function wantsNight(t: string): boolean {
  return t.split(/[.,;:!?—–]|(?<![а-я])(?:а|но)(?![а-я])/).some((part) => !!part && NIGHT_WORDS.test(part) && !ICE_STATE.test(part));
}

/** Готовые действия, которые можно предложить вместо недоступного. */
export const AVAILABLE: readonly { action: ActionId; offer: string }[] = [
  { action: 'serve', offer: 'готовить и развозить заказы' },
  { action: 'build', offer: 'строить мосты через ручей' },
  { action: 'herd', offer: 'вести стаю домой' },
];

export type PhrasePlan =
  | { ok: true; action: ActionId; plan: Plan; spec: Spec; /** Правила из фразы, которые с этим действием собрать нельзя. */ dropped: RuleWish[] }
  | { ok: false; action: null; reason: 'unclear'; offers: string[] };

export const norm = (t: string) => t.toLowerCase().replace(/ё/g, 'е');

/** Фраза без отрицаемых слов («а не убегать» → «а»): то, что ребёнок просит, а не запрещает. */
function saidOf(text: string): string {
  const tokens = tokenize(text);
  return tokens.some((x) => x.negated) ? norm(tokens.filter((x) => !x.negated).map((x) => x.raw).join(' ')) : norm(text);
}

/** Разбор фразы словарём библиотеки. undefined — действие не узнано. */
export function specFromWords(text: string): Spec | undefined {
  const t = saidOf(text);
  const found = actionOf(t);
  if (!found || (!found.verb && OTHER_ACTIVITY.test(t))) return undefined;
  const { action } = found;
  const rules: RuleWish[] = [];
  const melt = MELT_WORDS.test(t) && SUN_WORDS.test(t) && ICE_WORDS.test(t);
  if (FREEZE_WORDS.test(t) || melt) rules.push('freeze');
  if (melt) rules.push('melt-in-sun');
  if (action === 'serve' && wantsNight(t)) rules.push('night-guests');
  // «Не убегают от меня, а идут за мной» — отгон отвергнут: правило берётся только из слов без «не».
  if (action === 'herd' && DRIVE_VERBS.test(t)) rules.push('drive');
  return { action, rules, ...(action === 'serve' ? { theme: THEME_WORDS.find(([, r]) => r.test(t))?.[0] ?? 'cafe' } : {}) };
}

/**
 * Замысел → план. Общий для всех стратегий. Правила, которые с действием не собрать (лёд вместо моста у
 * строителя), не подставляются молча: они возвращаются в dropped, чтобы стратегия могла честно об этом сказать.
 */
export function planFor(spec: Spec, seed = 1): { plan: Plan; dropped: RuleWish[] } {
  const want = new Set(spec.rules);
  // Тающий лёд имеет смысл только там, где лёд вообще есть.
  if (want.has('melt-in-sun')) want.add('freeze');
  let components: ComponentId[];
  let plan: Omit<Plan, 'components'>;
  if (spec.action === 'herd') {
    // Гнать перед собой — луг и отгон; вести за собой — острова и стая. Лёд — порция из кафе, её надо приготовить.
    const drive = want.has('drive');
    const flock: ComponentId = drive ? 'drive' : 'herd';
    plan = drive ? { map: 'meadow', theme: 'shepherd', goal: { type: 'home' }, seed } : { map: 'islands', theme: 'flock', goal: { type: 'home' }, seed };
    components = want.has('freeze') ? ['day-night', 'cook', 'freeze', flock] : [flock];
  } else if (spec.action === 'build') {
    // Мост из льда — склад льдин и заморозка воды (день и ночь — чтобы лёд мог таять на солнце после правки).
    const ice = want.has('freeze');
    plan = { map: 'islands', theme: ice ? 'icebuilder' : 'builder', goal: { type: 'reach' }, stock: 3, seed };
    components = ice ? ['day-night', 'carry-stock', 'freeze'] : ['carry-stock', 'bridge'];
  } else {
    // Доставка всегда со льдом: так есть два маршрута — прямо по льду или в обход с порцией для гостя. Ночные
    // гости — гавань, где один гость ждёт ночью, другой днём (окна заказа).
    const night = want.has('night-guests');
    plan = night
      ? { map: 'harbor', theme: spec.theme ?? 'cafe', goal: { type: 'serve' }, windows: ['night', 'day'], seed }
      : { map: 'islands', theme: spec.theme ?? 'cafe', goal: { type: 'serve' }, seed };
    components = ['day-night', 'cook', night ? 'order-window' : 'order', 'freeze'];
  }
  if (want.has('melt-in-sun') && components.includes('freeze')) components.push('melt-in-sun');
  const dropped = [...want].filter((r) => !components.includes(WISH_COMPONENT[r]));
  for (const id of components) if (!COMPONENTS[id]) throw new Error('нет компонента ' + id);
  return { plan: { ...plan, components }, dropped };
}

export function planFromPhrase(text: string, seed = 1): PhrasePlan {
  const spec = specFromWords(text);
  if (!spec) return { ok: false, action: null, reason: 'unclear', offers: AVAILABLE.map((a) => a.offer) };
  const { plan, dropped } = planFor(spec, seed);
  return { ok: true, action: spec.action, plan, spec, dropped };
}
