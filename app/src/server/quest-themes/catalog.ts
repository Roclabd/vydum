import { constants, closeSync, fstatSync, lstatSync, openSync, readSync, readdirSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { isAiWorldGlyph } from '../../shared/ai-world/glyph.ts';

const builtInDirectory = fileURLToPath(new URL('./themes/', import.meta.url));
const maxThemes = 64;
const maxFileBytes = 64 * 1024;
const idSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,31}$/u);
const themeFilename = /^[a-z0-9][a-z0-9_-]{0,31}\.json$/u;
const ascii = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const byId = <T extends { id: string }>(a: T, b: T) => ascii(a.id, b.id);

const labelSchema = z.string().min(1).max(128).refine(label =>
  [...label].length <= 64 && label === label.trim() && /[\p{L}\p{N}]/u.test(label) && !/\p{Default_Ignorable_Code_Point}/u.test(label) &&
  /^[\p{L}\p{M}\p{N} ,!?«»„“”'’()–—-]+$/u.test(label),
).transform(label => label.normalize('NFC'));

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
// The v flag is available on Node 24. Use RegExp rather than a literal because
// the application typechecks against ES2023 (the server still runs on Node 24).
const emojiSequence = new RegExp('^\\p{RGI_Emoji}$', 'v');
const emojiSchema = z.string().min(1).max(32).refine(value =>
  [...graphemes.segment(value)].length === 1 &&
  !/^\p{Emoji_Component}$/u.test(value) &&
  (emojiSequence.test(value) ||
    /^\p{Emoji}$/u.test(value) && /^\p{Extended_Pictographic}$/u.test(value)),
);
// Same limits and vocabulary as the local scene builder. The selector never
// interprets these strings as instructions or extracts rules from a goal label.
const short = (limit: number) => labelSchema.refine(s => s.length <= limit);
const sceneGlyph = emojiSchema.refine(isAiWorldGlyph);
const itemFormsSchema = z.strictObject({ one: short(32), few: short(32), many: short(32) });
const sceneSchema = z.strictObject({
  mechanic: z.enum(['collect', 'order', 'place', 'avoid', 'steps', 'transform']),
  title: short(44), item: short(24), target: short(24), zone: short(24),
  count: z.int().min(1).max(4),
  itemEmoji: sceneGlyph, targetEmoji: sceneGlyph, zoneEmoji: sceneGlyph,
  itemForms: itemFormsSchema.optional(),
});
const canonName = (s: string) => s.toLowerCase().replaceAll('ё', 'е').replace(/ +/gu, ' ');
// No template currently implements an upper bound or an exact deadline.
// Reject a stated upper bound rather than scoring its opposite ("after N").
const deadlineLabel = /(?:^| )(?:за|до|ровно|не позже|не позднее|не больше|не более|максимум|в течение) +(?:[0-9]+|один|одно|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять) +(?:ход(?:а|ов)?|шаг(?:а|ов)?|секунд[уы]?|минут[уы]?)(?=$|[ ,!?])/iu;
const requiredSceneSchema = sceneSchema.refine(s =>
  (s.mechanic !== 'steps' || s.count >= 2) &&
  (s.mechanic !== 'transform' || ('Готово: ' + s.target).length <= 24) &&
  new Set([s.item, s.target, s.zone].map(canonName)).size === 3,
);
const heroSchema = z.strictObject({ id: idSchema, label: labelSchema, emoji: emojiSchema });
const goalSchema = z.strictObject({
  id: idSchema, label: labelSchema, heroIds: z.array(idSchema).min(1).max(16).optional(),
  requiredScene: requiredSceneSchema.optional(),
  disabledReason: labelSchema.optional(),
}).refine(goal => !goal.requiredScene || !goal.disabledReason && !deadlineLabel.test(goal.label));
const themeSchema = z.strictObject({
  id: idSchema, label: labelSchema,
  heroes: z.array(heroSchema).min(1).max(16),
  goals: z.array(goalSchema).min(1).max(32),
});
const selectionSchema = z.strictObject({ themeId: idSchema, heroId: idSchema, goalId: idSchema });

export type QuestThemeHero = Readonly<z.infer<typeof heroSchema>>;
export type QuestThemeGoal = Readonly<{ id: string; label: string; heroIds?: readonly string[] }>;
export type QuestTheme = Readonly<{
  id: string;
  label: string;
  heroes: readonly QuestThemeHero[];
  goals: readonly QuestThemeGoal[];
}>;
export type QuestThemeRequiredScene = Readonly<Omit<z.infer<typeof requiredSceneSchema>, 'itemForms'> & {
  itemForms?: Readonly<z.infer<typeof itemFormsSchema>>;
}>;
export type QuestThemeCatalog = Readonly<{ themes: readonly QuestTheme[] }>;
export type QuestThemeSelectionIds = Readonly<z.infer<typeof selectionSchema>>;
export type QuestThemeSelection = Readonly<{
  theme: QuestTheme;
  hero: QuestThemeHero;
  goal: QuestThemeGoal;
  requiredScene?: QuestThemeRequiredScene;
}>;

// Keep server-only data off the public objects entirely. The key is the
// validated goal object from loadQuestThemeCatalog, not a second list of IDs.
const sceneByGoal = new WeakMap<QuestThemeGoal, QuestThemeRequiredScene>();

const diagnostics = {
  directory: 'не удалось открыть каталог',
  empty: 'нет файлов тем',
  tooMany: 'слишком много файлов тем',
  filename: 'неверное имя JSON-файла',
  file: 'не удалось прочитать обычный JSON-файл',
  tooLarge: 'файл темы больше 64 КиБ',
  utf8: 'файл темы должен быть в UTF-8',
  json: 'неверный JSON',
  schema: 'неверный формат темы',
  duplicateTheme: 'повторяется ID темы',
  duplicateHero: 'повторяется ID героя',
  duplicateGoal: 'повторяется ID цели',
  duplicateHeroRef: 'в цели повторяется ID героя',
  unknownHero: 'цель ссылается на героя, которого нет в теме',
  unreachableHero: 'у героя нет доступной цели',
} as const;
export type QuestThemeCatalogErrorCode = keyof typeof diagnostics;
export class QuestThemeCatalogError extends Error {
  readonly code: QuestThemeCatalogErrorCode;
  readonly file?: string;
  constructor(code: QuestThemeCatalogErrorCode, file?: string, field?: string) {
    super('Каталог тем квеста: ' + diagnostics[code] +
      (file ? ' (' + file + (field ? ', ' + field : '') + ')' : ''));
    this.name = 'QuestThemeCatalogError';
    this.code = code;
    this.file = file;
  }
}

function fileBytes(path: string, file: string): Buffer {
  // Reject symbolic links and special files. Nonblocking plus fstat prevents
  // a substituted pipe from hanging startup on systems with POSIX flags.
  const flags = constants.O_RDONLY | (process.platform === 'win32' ? 0 :
    (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const fd = openSync(path, flags);
    try {
      const stats = fstatSync(fd);
      if (!stats.isFile()) throw new QuestThemeCatalogError('file', file);
      if (stats.size > maxFileBytes) throw new QuestThemeCatalogError('tooLarge', file);
      const bytes = Buffer.alloc(maxFileBytes + 1);
      let length = 0;
      while (length < bytes.length) {
        const used = readSync(fd, bytes, length, bytes.length - length, null);
        if (!used) break;
        length += used;
      }
      if (length > maxFileBytes) throw new QuestThemeCatalogError('tooLarge', file);
      return bytes.subarray(0, length);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    if (error instanceof QuestThemeCatalogError) throw error;
    throw new QuestThemeCatalogError('file', file);
  }
}

function schemaLocation(path: PropertyKey[]): string {
  // Only print validator field names/indices. An invalid document may contain
  // arbitrary values and unknown property names; those never enter the error.
  const fieldNames = ['id', 'label', 'emoji', 'heroes', 'goals', 'heroIds', 'requiredScene',
    'mechanic', 'title', 'item', 'target', 'zone', 'count', 'itemEmoji', 'targetEmoji', 'zoneEmoji',
    'itemForms', 'one', 'few', 'many', 'disabledReason'];
  return path.filter(part => typeof part === 'number' ||
    typeof part === 'string' && fieldNames.includes(part)).join('.');
}

function readTheme(path: string, file: string): QuestTheme {
  const bytes = fileBytes(path, file);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new QuestThemeCatalogError('utf8', file);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new QuestThemeCatalogError('json', file);
  }
  const parsed = themeSchema.safeParse(raw);
  if (!parsed.success) throw new QuestThemeCatalogError('schema', file,
    schemaLocation(parsed.error.issues[0]?.path ?? []));
  const { id, label, heroes, goals } = parsed.data;

  const heroIds = new Set(heroes.map(hero => hero.id));
  const goalIds = new Set(goals.map(goal => goal.id));
  if (heroIds.size !== heroes.length) throw new QuestThemeCatalogError('duplicateHero', file);
  if (goalIds.size !== goals.length) throw new QuestThemeCatalogError('duplicateGoal', file);

  const reachable = new Set<string>();
  const available = new Set<string>();
  for (const goal of goals) {
    const allowed = goal.heroIds ?? heroIds;
    if (goal.heroIds && new Set(goal.heroIds).size !== goal.heroIds.length)
      throw new QuestThemeCatalogError('duplicateHeroRef', file);
    for (const heroId of allowed) {
      if (!heroIds.has(heroId)) throw new QuestThemeCatalogError('unknownHero', file);
      reachable.add(heroId);
      if (goal.requiredScene) available.add(heroId);
    }
  }
  if (reachable.size !== heroIds.size) throw new QuestThemeCatalogError('unreachableHero', file);

  const visibleHeroes = heroes.filter(hero => available.has(hero.id)).sort(byId).map(hero => Object.freeze(hero));
  const visibleGoals = goals.sort(byId).flatMap(goal => {
    if (!goal.requiredScene) return [];
    const shown = Object.freeze({ id: goal.id, label: goal.label,
      ...(goal.heroIds ? { heroIds: Object.freeze(goal.heroIds.sort(ascii)) } : {}),
    });
    const { itemForms, ...scene } = goal.requiredScene;
    sceneByGoal.set(shown, Object.freeze({ ...scene, ...(itemForms ? { itemForms: Object.freeze(itemForms) } : {}) }));
    return [shown];
  });
  return Object.freeze({ id, label, heroes: Object.freeze(visibleHeroes), goals: Object.freeze(visibleGoals) });
}

/** Load at server startup. A directory override is trusted runtime/test configuration, never request data. */
export function loadQuestThemeCatalog(directory = builtInDirectory): QuestThemeCatalog {
  if (!isAbsolute(directory)) throw new QuestThemeCatalogError('directory');
  let files;
  try {
    if (!lstatSync(directory).isDirectory()) throw new QuestThemeCatalogError('directory');
    files = readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.name.toLowerCase().endsWith('.json'))
      .sort((a, b) => ascii(a.name, b.name));
  } catch {
    throw new QuestThemeCatalogError('directory');
  }
  if (!files.length) throw new QuestThemeCatalogError('empty');
  if (files.length > maxThemes) throw new QuestThemeCatalogError('tooMany');

  const items = new Map<string, QuestTheme>();
  for (const entry of files) {
    if (!themeFilename.test(entry.name)) throw new QuestThemeCatalogError('filename');
    if (!entry.isFile()) throw new QuestThemeCatalogError('file', entry.name);
    const theme = readTheme(join(directory, entry.name), entry.name);
    if (items.has(theme.id)) throw new QuestThemeCatalogError('duplicateTheme', entry.name);
    items.set(theme.id, theme);
  }
  return Object.freeze({ themes: Object.freeze([...items.values()].filter(theme => theme.goals.length).sort(byId)) });
}

/** Unknown IDs, cross-theme options and restricted pairs return undefined.
 * Server consumers must choose from the original loaded catalogue to get the
 * pinned requiredScene. A clone of its public projection has no private data. */
export function findQuestThemeSelection(catalog: QuestThemeCatalog, input: unknown): QuestThemeSelection | undefined {
  const selection = selectionSchema.safeParse(input);
  if (!selection.success) return;
  const { themeId, heroId, goalId } = selection.data;
  const theme = catalog.themes.find(value => value.id === themeId);
  const hero = theme?.heroes.find(value => value.id === heroId);
  const goal = theme?.goals.find(value => value.id === goalId);
  if (!theme || !hero || !goal || (goal.heroIds && !goal.heroIds.includes(hero.id))) return;
  const requiredScene = sceneByGoal.get(goal);
  return { theme, hero, goal, ...(requiredScene ? { requiredScene } : {}) };
}
