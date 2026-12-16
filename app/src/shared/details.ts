// Авторские детали игры (night/ACTIONS.md, часть D, «Ожидание как часть создания»).
// Пока готовится игра, ребёнку задают 1–2 вопроса про его игру; ответ меняет только оформление:
// цвет героя, имя, награду в финале, звук радости, облик помощника. Ядро игры, levelId и поле не меняются.
// Все значения — из закрытых наборов (свободного текста нет), имя героя — из HERO_GIVEN_NAMES (часть E).
import { z } from 'zod';
import { HEROES, type Hero } from './mix/rules.ts';
import { HERO_GIVEN_NAMES, canonicalHeroName, type Pick } from './nickname.ts';
import { creatureById } from './creatures.ts';

type Forms = readonly [m: string, f: string, n: string];

/** Цвета героя: формы прилагательного по роду и оттенок для отрисовки и дорисовки. */
export const DETAIL_COLORS = {
  orange: { forms: ['оранжевый', 'оранжевая', 'оранжевое'], hex: '#f08a24' },
  red: { forms: ['красный', 'красная', 'красное'], hex: '#d9463b' },
  yellow: { forms: ['жёлтый', 'жёлтая', 'жёлтое'], hex: '#f2c230' },
  green: { forms: ['зелёный', 'зелёная', 'зелёное'], hex: '#4fa34a' },
  blue: { forms: ['голубой', 'голубая', 'голубое'], hex: '#4ba3d9' },
  navy: { forms: ['синий', 'синяя', 'синее'], hex: '#2f5ab8' },
  purple: { forms: ['фиолетовый', 'фиолетовая', 'фиолетовое'], hex: '#8a55c2' },
  pink: { forms: ['розовый', 'розовая', 'розовое'], hex: '#ec7fb0' },
} as const satisfies Record<string, { forms: Forms; hex: string }>;
export type DetailColor = keyof typeof DETAIL_COLORS;

/** Что герой любит больше всего — награда в финале. */
export const DETAIL_FAVORITES = {
  pie: 'пирог', ball: 'мяч', star: 'звезда', apple: 'яблоко', cake: 'торт', flower: 'цветок',
  carrot: 'морковка', fish: 'рыбка', berry: 'ягодка', candy: 'конфета', book: 'книжка', kite: 'воздушный змей',
} as const;
export type DetailFavorite = keyof typeof DETAIL_FAVORITES;

/** Звук радости: подпись кнопки; сам звук берёт клиент из своего набора по идентификатору. */
export const DETAIL_SOUNDS = {
  purr: 'Мур-мур', bell: 'Динь-динь', hooray: 'Ура!', bubble: 'Бульк', whistle: 'Фьють', giggle: 'Хи-хи',
  boing: 'Бум-бум', trill: 'Тра-ля-ля',
} as const;
export type DetailSound = keyof typeof DETAIL_SOUNDS;

export const DETAIL_KEYS = ['color', 'name', 'favorite', 'sound', 'helper'] as const;
export type DetailKey = (typeof DETAIL_KEYS)[number];

export const detailsSchema = z.strictObject({
  color: z.enum(Object.keys(DETAIL_COLORS) as [DetailColor, ...DetailColor[]]).optional(),
  name: z.string().max(16).refine((v) => canonicalHeroName(v) !== null).transform((v) => canonicalHeroName(v)!).optional(),
  favorite: z.enum(Object.keys(DETAIL_FAVORITES) as [DetailFavorite, ...DetailFavorite[]]).optional(),
  sound: z.enum(Object.keys(DETAIL_SOUNDS) as [DetailSound, ...DetailSound[]]).optional(),
  helper: z.enum(HEROES).optional(),
});
export type Details = z.output<typeof detailsSchema>;

/** Ответ ребёнка: значение из набора или «random» (кнопка «пропустить» — случайное из набора). */
export const detailsAnswerSchema = z.strictObject(Object.fromEntries(DETAIL_KEYS.map((k) => [k, z.unknown().optional()])))
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'empty');

/** Где в игре есть второе существо, чей облик можно выбрать («Кто ему поможет?»). */
export interface DetailGame { version: number; hero: Hero; mode: string; act?: string; drawn?: { creature: string } }
export function helperAllowed(game: DetailGame): boolean {
  if (game.version === 4) return game.act === 'follow' || game.act === 'carry';
  if (game.version === 2) return game.mode === 'duo';
  return false;
}

export class DetailsError extends Error {
  override name = 'DetailsError';
}

const randomPick: Pick = (n) => {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] % n;
};

const helperChoices = (game: DetailGame) => HEROES.filter((h) => h !== game.hero);

function randomValue(key: DetailKey, game: DetailGame, pick: Pick): string {
  const from = (list: readonly string[]) => list[pick(list.length)];
  switch (key) {
    case 'color': return from(Object.keys(DETAIL_COLORS));
    case 'name': return from(HERO_GIVEN_NAMES);
    case 'favorite': return from(Object.keys(DETAIL_FAVORITES));
    case 'sound': return from(Object.keys(DETAIL_SOUNDS));
    case 'helper': return from(helperChoices(game));
  }
}

/**
 * Применить ответы к прежним деталям. Значение «random» — случайное из набора.
 * Бросает DetailsError: неизвестный ключ, значение не из набора, помощник там, где механика его не допускает,
 * помощник совпадает с героем. Возвращает новую каноническую копию; прежние ответы сохраняются.
 */
export function applyDetails(game: DetailGame, prior: Details | undefined, answer: unknown, pick: Pick = randomPick): Details {
  const parsed = detailsAnswerSchema.safeParse(answer);
  if (!parsed.success) throw new DetailsError('Неверные ответы');
  const raw: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value === undefined) continue;
    raw[key] = value === 'random' ? randomValue(key as DetailKey, game, pick) : value;
  }
  if (raw.helper !== undefined && !helperAllowed(game)) throw new DetailsError('Здесь нет помощника');
  if (raw.helper === game.hero) throw new DetailsError('Помощник не может быть самим героем');
  const next = detailsSchema.safeParse({ ...prior, ...raw });
  if (!next.success) throw new DetailsError('Ответ не из набора');
  return next.data;
}

/** Проверка уже сохранённых деталей вместе с игрой (для разбора записи). */
export function detailsFit(game: DetailGame, details: Details): boolean {
  if (details.helper !== undefined && (!helperAllowed(game) || details.helper === game.hero)) return false;
  return true;
}

export interface DetailQuestion {
  key: DetailKey;
  /** Текст вопроса для экрана и озвучки. */
  prompt: string;
  options: { value: string; label: string; hex?: string }[];
}

const HERO_WORDS: Record<Hero, readonly [word: string, gender: 0 | 1 | 2]> = {
  dragon: ['дракон', 0], cat: ['кот', 0], rabbit: ['зайчик', 0], penguin: ['пингвин', 0], ghost: ['привидение', 2],
  fox: ['лисёнок', 0], robot: ['робот', 0], hamster: ['хомяк', 0], frog: ['лягушонок', 0], unicorn: ['единорог', 0],
};
/** Как назвать героя в вопросе: дорисованное существо («жираф») важнее похожего героя библиотеки. */
function heroWord(game: DetailGame): readonly [string, 0 | 1 | 2] {
  const drawn = game.drawn ? creatureById.get(game.drawn.creature) : undefined;
  if (drawn) return [drawn.name, drawn.gender === 'm' ? 0 : drawn.gender === 'f' ? 1 : 2];
  return HERO_WORDS[game.hero];
}

const HERO_LABEL: Record<Hero, string> = {
  dragon: 'Дракон', cat: 'Кот', rabbit: 'Зайчик', penguin: 'Пингвин', ghost: 'Привидение',
  fox: 'Лисёнок', robot: 'Робот', hamster: 'Хомяк', frog: 'Лягушонок', unicorn: 'Единорог',
};

function sample<T>(list: readonly T[], count: number, pick: Pick): T[] {
  const pool = [...list];
  const out: T[] = [];
  while (out.length < count && pool.length) out.push(pool.splice(pick(pool.length), 1)[0]);
  return out;
}

/**
 * Не больше двух вопросов, которые ещё не отвечены, в порядке важности: цвет, имя, награда, звук, помощник.
 * Помощник — только где механика его допускает. Варианты: 4 (имена — 3, «ещё» — новый запрос).
 */
export function detailQuestions(game: DetailGame | null, have: Details = {}, pick: Pick = randomPick, max = 2): DetailQuestion[] {
  // Без игры (план ещё готовится) — «твой герой»; помощника не спрашиваем, пока неизвестна механика.
  const [word, g] = game ? heroWord(game) : ['герой', 0] as const;
  const his = ['его', 'её', 'его'][g];
  const out: DetailQuestion[] = [];
  for (const key of DETAIL_KEYS) {
    if (out.length >= max) break;
    if (have[key] !== undefined) continue;
    if (key === 'helper' && (!game || !helperAllowed(game))) continue;
    if (key === 'color') {
      out.push({ key, prompt: `Какого цвета ${['твой', 'твоя', 'твоё'][g]} ${word}?`,
        options: sample(Object.keys(DETAIL_COLORS) as DetailColor[], 4, pick)
          .map((c) => ({ value: c, label: DETAIL_COLORS[c].forms[g], hex: DETAIL_COLORS[c].hex })) });
    } else if (key === 'name') {
      out.push({ key, prompt: `Как ${his} зовут?`, options: sample(HERO_GIVEN_NAMES, 3, pick).map((n) => ({ value: n, label: n })) });
    } else if (key === 'favorite') {
      out.push({ key, prompt: `Что ${['он', 'она', 'оно'][g]} любит больше всего?`,
        options: sample(Object.keys(DETAIL_FAVORITES) as DetailFavorite[], 4, pick).map((f) => ({ value: f, label: DETAIL_FAVORITES[f] })) });
    } else if (key === 'sound') {
      out.push({ key, prompt: `Какой звук ${['он', 'она', 'оно'][g]} издаёт, когда радуется?`,
        options: sample(Object.keys(DETAIL_SOUNDS) as DetailSound[], 4, pick).map((s) => ({ value: s, label: DETAIL_SOUNDS[s] })) });
    } else {
      out.push({ key, prompt: `Кто ${his === 'её' ? 'ей' : 'ему'} поможет?`,
        options: sample(helperChoices(game!), 4, pick).map((h) => ({ value: h, label: HERO_LABEL[h] })) });
    }
  }
  return out;
}

/** Подпись для v2/v4, чтобы связь ответа с игрой была видна: «твой оранжевый дракон Бублик». */
export function detailsCaption(game: DetailGame, details: Details | undefined): string | null {
  if (!details || (details.color === undefined && details.name === undefined)) return null;
  const [word, g] = heroWord(game);
  const parts = [['твой', 'твоя', 'твоё'][g]];
  if (details.color) parts.push(DETAIL_COLORS[details.color].forms[g]);
  parts.push(word);
  if (details.name) parts.push(details.name);
  return parts.join(' ');
}
