// Облачко — первый сценарий v6 («начни с облачка»). Сад: «Я облачко. Поливаю цветы, но если долго стою на месте,
// получается озеро». Город: «город растёт там, где я плачу». Правки словами меняют причинную связь, а не декорации:
// «Пусть озёра помогают» (озеро поливает соседние грядки), «От воды дома уплывают» (перелитый дом уплывает лодкой).
import { TICK_MS, validateV6, type GameV6, type V6Rule } from './contract.ts';
import { ERODE_RULE } from './river.ts';
import { FRIENDS_SHARE_RULE } from './shy.ts';
import { CONFESS_RULE } from './detective.ts';
import { MAIL_RELAY_RULE } from './mail.ts';
import { BEES_SPREAD_RULE } from './bees.ts';
import { CLAPS_ECHO_RULE } from './claps.ts';
import { PLANKS_BEND_RULE } from './elephant.ts';

/** Ходов полива до цветка и до озера: 1 с и 3 с при шаге TICK_MS. */
export const BLOOM_TICKS = 1000 / TICK_MS;
export const LAKE_TICKS = 3000 / TICK_MS;
/** Запас воды облачка: хватает на пять цветков без озера, но не на озеро и четыре цветка. */
export const CLOUD_WATER = 60;
export const BEDS = 6;

const rain = (kinds: ('soil' | 'flower' | 'house')[]): V6Rule => ({
  id: 'rain',
  when: { on: 'hold', kinds },
  if: [{ of: 'hero', var: 'water', op: '>', value: 0 }],
  then: [
    { do: 'add', to: { rel: 'self' }, var: 'wet', value: 1 },
    { do: 'add', to: { rel: 'hero' }, var: 'water', value: -1 },
  ],
});

/** Ряд из шести участков (y = 0), облачко над ними (y = 1). */
function base(kind: 'garden' | 'city', seed: number): GameV6 {
  const objects: GameV6['world']['objects'] = [{ id: 'cloud', kind: 'hero', x: 0, y: 1, vars: { water: CLOUD_WATER } }];
  for (let x = 0; x < BEDS; x++) objects.push({ id: 'bed' + (x + 1), kind: 'soil', x, y: 0 });
  const garden = kind === 'garden';
  return {
    version: 6,
    intent: {
      role: 'cloud',
      actions: garden ? ['rain', 'grow'] : ['rain', 'build'],
      forbidden: [],
      promises: garden ? ['flowers-grow', 'lakes-form'] : ['city-grows'],
    },
    controls: { kind: 'drag-hold', hold: 'rain' },
    world: { dim: '2d', w: BEDS, h: 2, objects },
    rules: garden
      ? [
          rain(['soil', 'flower']),
          { id: 'bloom', when: { on: 'reach', kinds: ['soil'], var: 'wet', gte: BLOOM_TICKS }, then: [{ do: 'become', to: { rel: 'self' }, kind: 'flower' }] },
          { id: 'flood', when: { on: 'reach', kinds: ['soil', 'flower'], var: 'wet', gte: LAKE_TICKS }, then: [{ do: 'become', to: { rel: 'self' }, kind: 'lake' }] },
          { id: 'refill', when: { on: 'enter', kinds: ['lake'] }, then: [{ do: 'atLeast', to: { rel: 'hero' }, var: 'water', value: CLOUD_WATER }] },
        ]
      : [
          rain(['soil', 'house']),
          { id: 'build', when: { on: 'reach', kinds: ['soil'], var: 'wet', gte: BLOOM_TICKS }, then: [{ do: 'become', to: { rel: 'self' }, kind: 'house' }] },
        ],
    goal: { type: 'count', kind: garden ? 'flower' : 'house', atLeast: 4 },
    presentation: {
      hero: 'cloud',
      title: garden ? 'Облачко и сад' : 'Город под облачком',
      camera: 'side',
      hints: garden
        ? ['Держи палец над грядкой — идёт дождь', 'Секунда дождя — цветок', 'Три секунды — озеро', 'Нужно 4 цветка сразу']
        : ['Держи палец над пустырём — идёт дождь', 'Секунда дождя — вырастает дом', 'Нужно 4 дома'],
      sound: true,
    },
    revision: { parent: null, engine: 'v6.0', seed, edit: null },
  };
}

export const cloudGarden = (seed = 1) => validateV6(base('garden', seed));
export const cloudCity = (seed = 1) => validateV6(base('city', seed));

/** Правки словами: ключ → что меняется в законах. Только известные ключи, фраза ребёнка не хранится. */
export const CLOUD_EDITS = {
  /** «Пусть озёра помогают»: озеро поливает соседние пустые грядки до цветка. */
  'lakes-help': {
    applies: (g: GameV6) => g.rules.some((r) => r.id === 'flood'),
    rule: {
      id: 'lakes-help',
      when: { on: 'become', kinds: ['lake'] },
      then: [{ do: 'atLeast', to: { rel: 'neighbors', kinds: ['soil'] }, var: 'wet', value: BLOOM_TICKS }],
    } satisfies V6Rule,
    promise: 'lakes-help',
  },
  /** «От воды дома уплывают»: дом, который поливали три секунды, становится лодкой и уплывает. */
  'houses-float': {
    applies: (g: GameV6) => g.rules.some((r) => r.id === 'build'),
    rule: {
      id: 'houses-float',
      when: { on: 'reach', kinds: ['house'], var: 'wet', gte: LAKE_TICKS },
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'boat' }],
    } satisfies V6Rule,
    promise: 'houses-float',
  },
  /** Река в гору: «Пусть вода размывает камни» — скала рядом с водой становится канавой. */
  'rocks-erode': {
    applies: (g: GameV6) => g.rules.some((r) => r.id === 'flow'),
    rule: ERODE_RULE,
    promise: 'river-turns',
  },
  /** Застенчивые зверьки: «Пусть друзья угощают соседей» — друг сам кладёт ягоды на полянки рядом. */
  'friends-share': {
    applies: (g: GameV6) => g.rules.some((r) => r.id === 'tame'),
    rule: FRIENDS_SHARE_RULE,
    promise: 'friends-share',
  },
  /** Детектив: «Пусть виноватый сам признаётся» — при двух уликах виновник выходит сам. */
  'confess': {
    applies: (g: GameV6) => g.rules.some((r) => r.id === 'accuse'),
    rule: CONFESS_RULE,
    promise: 'culprit-confesses',
  },
  /** Почта: «Пусть облака передают письма дальше» — загоревшееся облако отдаёт по письму соседям. */
  'mail-relay': {
    applies: (g: GameV6) => g.rules.some((r) => r.id === 'give'),
    rule: MAIL_RELAY_RULE,
    promise: 'mail-relay',
  },
  /** Сад с пчёлами: «Пусть цветные цветы зовут пчёл к соседям» — цветной цветок опыляет соседние цветы. */
  'bees-spread': {
    applies: (g: GameV6) => g.rules.some((r) => r.id === 'bees'),
    rule: BEES_SPREAD_RULE,
    promise: 'bees-spread',
  },
  /** Дорога из хлопков: «Пусть хлопок отзывается эхом» — новый камень сам хлопает по следующей ноте. */
  'claps-echo': {
    applies: (g: GameV6) => g.rules.some((r) => r.id === 'clap'),
    rule: CLAPS_ECHO_RULE,
    promise: 'echo-builds',
  },
  /** Мост для слона: «Пусть доски гнутся, а не ломаются» — доска без опоры прогибается и держит слона. */
  'planks-bend': {
    applies: (g: GameV6) => g.rules.some((r) => r.id === 'break'),
    rule: PLANKS_BEND_RULE,
    promise: 'planks-bend',
  },
} as const;
export type CloudEdit = keyof typeof CLOUD_EDITS;

/**
 * Новая версия с правкой. Прежняя версия не меняется (возвращается новый объект), мир, герой и участки те же.
 * parent — id черновика прежней версии.
 */
export function applyCloudEdit(g: GameV6, edit: CloudEdit, parent: string | null): GameV6 {
  const e = CLOUD_EDITS[edit];
  if (!e.applies(g)) throw new Error('правка «' + edit + '» к этой игре не подходит');
  if (g.rules.some((r) => r.id === e.rule.id)) return g;
  const next: GameV6 = structuredClone(g);
  next.rules.push(structuredClone(e.rule) as V6Rule);
  if (!next.intent.promises.includes(e.promise)) next.intent.promises = [...next.intent.promises, e.promise].slice(-3) as GameV6['intent']['promises'];
  next.revision = { ...g.revision, parent, edit };
  return validateV6(next);
}

/** Подписи правок для ребёнка (что можно сказать, если фраза не распознана). */
export const CLOUD_EDIT_TITLES: Record<CloudEdit, string> = {
  'lakes-help': 'Пусть озёра помогают',
  'houses-float': 'От воды дома уплывают',
  'rocks-erode': 'Пусть вода размывает камни',
  'friends-share': 'Пусть друзья угощают соседей',
  'confess': 'Пусть виноватый сам признаётся',
  'mail-relay': 'Пусть облака передают письма дальше',
  'bees-spread': 'Пусть цветные цветы зовут пчёл к соседям',
  'claps-echo': 'Пусть хлопок отзывается эхом',
  'planks-bend': 'Пусть доски гнутся, а не ломаются',
};

/**
 * Правка словами для облачка: «пусть озёра помогают / поливают соседей» → lakes-help,
 * «от воды дома уплывают» → houses-float. Неизвестная фраза — undefined (сервер предложит известные правки).
 */
export function cloudEditOf(text: string): CloudEdit | undefined {
  const ws = text.toLowerCase().replace(/ё/g, 'е').split(/[^\p{L}-]+/u).filter(Boolean);
  const any = (stems: string[]) => ws.some((w) => stems.some((s) => w.startsWith(s)));
  if (any(['озер', 'озерц', 'луж']) && any(['помога', 'помож', 'помощ', 'полива', 'полью', 'польют', 'поят', 'кормят', 'дружат', 'выращ'])) return 'lakes-help';
  if (any(['дом', 'домик', 'здан', 'город']) && any(['уплыв', 'уплыл', 'плыв', 'плава', 'смыв', 'смыл', 'уносит', 'унесет', 'всплыв', 'лодк'])) return 'houses-float';
  if ((any(['друз', 'дружок', 'дружк', 'приручен']) || ws.some((w) => /^друг(а|у|ом)?$/.test(w))) && any(['угоща', 'угостят', 'угостит', 'корм', 'накорм', 'подел', 'делят', 'делит', 'приносят', 'принесут', 'носят', 'помога', 'помогут', 'ягод', 'зов', 'позов'])) return 'friends-share';
  if (any(['винов', 'вор', 'воришк', 'съел', 'съевш', 'украл', 'обжор']) && any(['призна', 'созна', 'расскаж', 'скажет', 'выйдет', 'выходит'])) return 'confess';
  if (any(['облак', 'облач', 'тучк', 'адресат', 'получат', 'почт']) && any(['переда', 'передад', 'передаю', 'дальше', 'цепочк', 'эстафет', 'пересыла', 'перешл', 'отправля', 'подел', 'делят', 'делит'])) return 'mail-relay';
  if (any(['доск', 'досок', 'мост', 'настил', 'бревн']) && any(['гнут', 'гнет', 'гнул', 'прогиб', 'прогн', 'согн', 'пружин', 'гибк', 'изгиб'])) return 'planks-bend';
  if (ws.some((w) => /^эх(о|ом)$/.test(w)) || (any(['хлоп', 'камн', 'камен', 'дорог', 'нот']) && any(['отзыва', 'отзовет', 'откликае', 'откликне', 'повторя', 'повторит', 'сам', 'сама', 'сами']))) return 'claps-echo';
  if (any(['пчел', 'пчелк', 'шмел', 'пыльц', 'цветн', 'цвет', 'цветок', 'цветоч']) && any(['сосед', 'дальше', 'зов', 'позов', 'зовут', 'манят', 'приман', 'разнос', 'перенос', 'подел', 'делят', 'делит', 'опыля'])) return 'bees-spread';
  if (any(['камн', 'камен', 'скал', 'валун']) && any(['размыв', 'размоет', 'размыл', 'подмыв', 'смыв', 'смоет', 'точит', 'проточ', 'ломает', 'разбива', 'пробива', 'промыв'])) return 'rocks-erode';
  return undefined;
}

/**
 * «Другой вариант» облачка: смысл тот же (облачко поливает и растит), но меняются минимум два игровых признака.
 * - 'grid-sun' — грядки квадратом 3×2 (у грядки до трёх соседей), солнце каждые 2 с подсушивает влажные грядки;
 * - 'grid-tap' — грядки квадратом, полив касанием: одно касание — цветок, три — озеро.
 * Имя, цвет и время суток вариантом не считаются.
 */
export const CLOUD_VARIANTS = ['grid-sun', 'grid-tap'] as const;
export type CloudVariant = (typeof CLOUD_VARIANTS)[number];

export function cloudVariant(g: GameV6, variant: CloudVariant): GameV6 {
  const next: GameV6 = structuredClone(g);
  const hero = next.world.objects.find((o) => o.kind === 'hero')!;
  const beds = next.world.objects.filter((o) => o.kind !== 'hero');
  // Квадрат: 3 колонки, грядки в двух верхних рядах, облачко в нижнем.
  next.world = { ...next.world, w: 3, h: Math.ceil(beds.length / 3) + 1, objects: [{ ...hero, x: 0, y: Math.ceil(beds.length / 3) }, ...beds.map((b, i) => ({ ...b, x: i % 3, y: Math.floor(i / 3) }))] };
  const target = next.rules.find((r) => r.when.on === 'hold');
  if (variant === 'grid-sun') {
    next.rules.push({
      id: 'sun', when: { on: 'tick', every: 2000 / TICK_MS, kinds: ['soil'] },
      if: [{ of: 'self', var: 'wet', op: '>', value: 0 }],
      then: [{ do: 'add', to: { rel: 'self' }, var: 'wet', value: -1 }],
    });
  } else if (target) {
    // Касание вместо удержания: тучка «брызгает» сразу на секунду дождя.
    const kinds = target.when.on === 'hold' ? target.when.kinds : (['soil'] as const);
    next.controls = { kind: 'tap' };
    next.rules = next.rules.map((r) => (r === target ? {
      id: 'splash', when: { on: 'tap', kinds: [...kinds] }, if: [{ of: 'hero', var: 'water', op: '>=', value: BLOOM_TICKS }],
      then: [{ do: 'add', to: { rel: 'self' }, var: 'wet', value: BLOOM_TICKS }, { do: 'add', to: { rel: 'hero' }, var: 'water', value: -BLOOM_TICKS }],
    } : r));
  }
  next.revision = { ...g.revision, edit: 'variant-' + variant };
  return validateV6(next);
}

/** «Тот же уровень, но ночью»: меняется только отображение. */
export const atNight = (g: GameV6): GameV6 => validateV6({ ...g, presentation: { ...g.presentation, time: 'night' } });
