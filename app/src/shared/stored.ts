import {parseCore,type CoreGame} from './core.ts';
// Версионированное хранимое представление игры.
// version 1 — прежняя аркада (src/shared/game.ts), её смысл не меняется.
// version 2 — пошаговая игра mix: ядро MixGame из контракта START.md плюс разрешённые метаданные отображения.
// version 4 — взаимодействия act1 (src/shared/act): ядро ActGame плюс те же метаданные отображения.
// Метаданные собирает сервер из справочников, а не из свободного текста модели.
import { z } from 'zod';
import { ACT_INFO, proveAct, validateAct, type ActGame } from './act/index.ts';
import { creatureById } from './creatures.ts';
import { detailsFit, detailsSchema } from './details.ts';
import { gameSchema, type Game } from './game.ts';
import {
  EXTRA_SPECS, LAWS, MODE_TITLES, PROPERTIES, isExtra, openMix, validateMix,
  type Hero, type MixGame, type Mode,
} from './mix/index.ts';

const metaSchema = z.strictObject({
  title: z.string().trim().min(1).max(44),
  heroName: z.string().trim().min(1).max(26),
  source: z.enum(['local', 'openai', 'gigachat', 'fable', 'fallback']).optional(),
  /** Что ребёнок назвал, но чего нет в выбранном сочетании: показывается честно, а не подменяется. */
  missing: z.array(z.enum(PROPERTIES)).max(4).optional(),
  /** Деталь автора — одно слово из фразы (прилагательное у героя). Сама фраза не хранится. */
  detail: z.string().trim().min(1).max(24).regex(/^[\p{L}-]+$/u).optional(),
  /** Какие слова что изменили в игре: отдельные слова, не фраза. */
  because: z.array(z.strictObject({
    word: z.string().trim().min(1).max(24).regex(/^[\p{L}-]+(?: [\p{L}-]+)?$/u),
    part: z.enum(['hero', 'action', 'rule', 'condition', 'goal', 'world', 'detail', 'missing', 'unsupported']),
    effect: z.string().min(1).max(80),
  })).max(6).optional(),
  /** Авторские детали из закрытых наборов (часть D): только оформление, ядро и levelId не меняют. */
  details: detailsSchema.optional(),
  /** Герой не из библиотеки (часть C): существо и деталь из словаря дорисовки, ключ готового спрайта. */
  drawn: z.strictObject({
    creature: z.string().regex(/^[a-z][a-z-]{1,39}$/),
    accessory: z.string().regex(/^[a-z][a-z-]{1,39}$/).nullable(),
    sprite: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    /** Лист поз (полоса «стоит, шаг, радость, сон» по 256 px), только вместе со спрайтом. */
    poses: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  }).refine((d) => !d.poses || d.sprite, 'лист поз без спрайта').optional(),
});
export type MixMeta = z.infer<typeof metaSchema>;
export type MixRecord = MixGame & MixMeta;
export type ActRecord = ActGame & MixMeta;
export type StoredGame = Game | MixRecord | ActRecord | CoreGame;

const CORE_KEYS = ['version', 'hero', 'mode', 'properties', 'law', 'levelId'] as const;

export const HERO_NAMES: Record<Hero, string> = {
  dragon: 'Дракон', cat: 'Кот', rabbit: 'Зайчик', penguin: 'Пингвин', ghost: 'Привидение',
  fox: 'Лисёнок', robot: 'Робот', hamster: 'Хомяк', frog: 'Лягушонок', unicorn: 'Единорог',
};

/** Имя дорисованного существа («Жираф»), если оно есть в словаре. */
function drawnName(drawn: MixMeta['drawn']): string | null {
  const name = drawn ? creatureById.get(drawn.creature)?.name : undefined;
  return name ? name[0].toUpperCase() + name.slice(1) : null;
}

const BASE_GUIDES: Record<'walk' | 'slide' | 'duo' | 'rain', string> = {
  walk: 'Шагай стрелками и собери все звёзды.',
  slide: 'Скользи до преграды и собери все звёзды.',
  duo: 'Веди двоих напарников и собери все звёзды.',
  rain: 'Касайся клеток, чтобы залить все огоньки.',
};

/** Подсказка режима для экрана и для модели. */
export function modeGuide(mode: Mode): string {
  return isExtra(mode) ? EXTRA_SPECS[mode][5] : BASE_GUIDES[mode];
}

/** Название закона по-русски (для экрана и списка правил). */
export function lawTitle(game: Pick<MixGame, 'mode' | 'law'>): string {
  return MODE_TITLES[game.mode][1 + LAWS[game.mode].indexOf(game.law)];
}

/** Метаданные по умолчанию: только из справочников. */
export function defaultMeta(game: MixGame,
  extra: Partial<Pick<MixMeta, 'source' | 'missing' | 'detail' | 'because' | 'drawn'>> & { heroPhrase?: string | null } = {}): MixMeta {
  const heroName = drawnName(extra.drawn) ?? HERO_NAMES[game.hero];
  const named = extra.heroPhrase && extra.heroPhrase.length <= 30 ? extra.heroPhrase[0].toUpperCase() + extra.heroPhrase.slice(1) : heroName;
  const meta: MixMeta = { title: (named + ': ' + MODE_TITLES[game.mode][0]).slice(0, 44), heroName };
  if (extra.source) meta.source = extra.source;
  if (extra.missing?.length) meta.missing = [...new Set(extra.missing)].slice(0, 4);
  if (extra.detail && /^[\p{L}-]{1,24}$/u.test(extra.detail)) meta.detail = extra.detail;
  if (extra.because?.length) meta.because = extra.because.slice(0, 6);
  if (extra.drawn) meta.drawn = extra.drawn;
  return meta;
}

export class StoredGameError extends Error {
  override name = 'StoredGameError';
}

/** Строгий разбор записи v2. Бросает MixError/StoredGameError. Возвращает каноническую копию. */
export function parseMixRecord(value: unknown): MixRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new StoredGameError('Неверная запись');
  const source = value as Record<string, unknown>;
  const core: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(source)) {
    if ((CORE_KEYS as readonly string[]).includes(key)) core[key] = item;
    else rest[key] = item;
  }
  const game = validateMix(core);
  const meta = metaSchema.safeParse(rest);
  if (!meta.success || (meta.data.details && !detailsFit(game, meta.data.details))) throw new StoredGameError('Неверные метаданные');
  return { ...game, ...meta.data };
}

/** Ядро для публикации/обмена: ровно поля контракта. */
export function mixCore(record: MixRecord): MixGame {
  const { version, hero, mode, properties, law, levelId } = record;
  return { version, hero, mode, properties: [...properties], law, levelId };
}

/** Проверка, что по снимку поля у текущего закона есть выигрыш за лимит ходов, а чужой путь не выигрывает. */
export function proveMix(game: MixGame | MixRecord): boolean {
  const session = openMix(mixCore(game as MixRecord));
  let state = session.start;
  if (session.solution.length > session.limit) return false;
  for (const action of session.solution) {
    const result = session.step(state, action);
    if (result.dead) return false;
    state = result.state;
    if (session.won(state)) return true;
  }
  return session.won(state);
}

/** Версионированный разбор хранимой игры. Неизвестная версия — undefined. */
export function parseStored(value: unknown): StoredGame | undefined {
  const version = value && typeof value === 'object' ? (value as { version?: unknown }).version : undefined;
  if(version===5)return parseCore(value);
  if (version === 1) {
    const result = gameSchema.safeParse(value);
    return result.success ? result.data : undefined;
  }
  if (version === 2) {
    try {
      return parseMixRecord(value);
    } catch {
      return undefined;
    }
  }
  if (version === 4) {
    try {
      return parseActRecord(value);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export const isMixRecord = (game: StoredGame): game is MixRecord => game.version === 2;
export const isActRecord = (game: StoredGame): game is ActRecord => game.version === 4;

const ACT_CORE_KEYS = ['version', 'hero', 'mode', 'act', 'law', 'levelId'] as const;

/** Строгий разбор записи version 4. Бросает ActError/StoredGameError. Список missing у act1 не используется. */
export function parseActRecord(value: unknown): ActRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new StoredGameError('Неверная запись');
  const core: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if ((ACT_CORE_KEYS as readonly string[]).includes(key)) core[key] = item;
    else rest[key] = item;
  }
  const game = validateAct(core);
  const meta = metaSchema.safeParse(rest);
  if (!meta.success || meta.data.missing || (meta.data.details && !detailsFit(game, meta.data.details))) {
    throw new StoredGameError('Неверные метаданные');
  }
  return { ...game, ...meta.data };
}

export function actCore(record: ActRecord): ActGame {
  const { version, hero, mode, act, law, levelId } = record;
  return { version, hero, mode, act, law, levelId };
}

export const proveActRecord = (record: ActGame | ActRecord) => proveAct(actCore(record as ActRecord));

/** Метаданные игры version 4 по умолчанию: только из справочников. */
export function defaultActMeta(game: ActGame,
  extra: Partial<Pick<MixMeta, 'source' | 'detail' | 'because' | 'drawn'>> & { heroPhrase?: string | null } = {}): MixMeta {
  const heroName = drawnName(extra.drawn) ?? HERO_NAMES[game.hero];
  const named = extra.heroPhrase && extra.heroPhrase.length <= 30 ? extra.heroPhrase[0].toUpperCase() + extra.heroPhrase.slice(1) : heroName;
  const meta: MixMeta = { title: (named + ': ' + ACT_INFO[game.act][0]).slice(0, 44), heroName };
  if (extra.source) meta.source = extra.source;
  if (extra.detail && /^[\p{L}-]{1,24}$/u.test(extra.detail)) meta.detail = extra.detail;
  if (extra.because?.length) meta.because = extra.because.slice(0, 6);
  if (extra.drawn) meta.drawn = extra.drawn;
  return meta;
}
