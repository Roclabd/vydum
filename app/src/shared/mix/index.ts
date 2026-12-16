// Публичный интерфейс пошаговых игр version 2 (контракт START.md «Единый интерфейс»).
// Модель возвращает только hero, mode, properties, law. levelId назначает сервер из неизменяемого каталога.
import { catalogMix1 } from './data/catalog.mix1.ts';
import { levelsMix1 } from './data/levels.mix1.ts';
import { proofsMix1 } from './data/proofs.mix1.ts';
import { actions, doorsOf, solve, step, type StepResult, type World } from './engine.ts';
import { knownHero, suggest, wantedProperties } from './planner.ts';
import { explain, norm, parseIntent, pickCandidate, rankCandidates, type Because, type Intent } from './intent.ts';
export { parseIntent, rankCandidates, type Because, type Intent } from './intent.ts';
export { wantedProperties };
import {
  ALLOWED, EXTRA_SPECS, HEROES, LAWS, MODES, MODE_TITLES, PROPERTIES, PROPERTY_INFO, isExtra,
  type CatalogRow, type Cell, type Hero, type LevelSnapshot, type MixInternal, type MixState, type Mode, type Property,
} from './rules.ts';

export * from './rules.ts';
export type { StepResult } from './engine.ts';

export interface MixGame {
  version: 2;
  hero: Hero;
  mode: Mode;
  properties: [Property, Property];
  law: string;
  levelId: string;
}

/** То, что разрешено вернуть модели (или собрать локальному подборщику). */
export interface MixPlan {
  hero: Hero;
  mode: Mode;
  properties: [Property, Property];
  law: string;
}

export class MixError extends Error {
  override name = 'MixError';
}

export type Control = 'arrows' | 'tap';

export interface MixSession {
  game: MixGame;
  mode: Mode;
  law: 0 | 1;
  control: Control;
  cells: readonly Cell[];
  start: MixState;
  /** Лимит ходов на партию: длина более длинного эталонного решения + 1. */
  limit: number;
  /** Эталонное решение текущего закона (из предвычисленного каталога). */
  solution: readonly number[];
  step(state: MixState, action: number): StepResult;
  /** Следующий ход к победе из состояния или null, если в пределах поиска пути нет. */
  hint(state: MixState): number | null;
  legal(state: MixState): number[];
  won(state: MixState): boolean;
}

const LEVEL_PREFIX = 'mix1';
const levelIndex = new Map<string, LevelSnapshot>(levelsMix1.map((l) => [l.levelId, l]));

const levelId = (row: CatalogRow, seed: number) => [LEVEL_PREFIX, row.mode, ...row.mods, seed].join('-');

function strictKeys(value: unknown, keys: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join() !== keys) {
    throw new MixError('Неверные поля');
  }
}

function selectRow(x: Record<string, unknown>): CatalogRow {
  const props = x.properties;
  const row = catalogMix1.find((r) => r.mode === x.mode && Array.isArray(props) && props.length === 2 && new Set(props).size === 2
    && r.mods.every((m) => props.includes(m)));
  if (!row || !knownHero(x.hero) || typeof x.law !== 'string' || !LAWS[row.mode].includes(x.law)) {
    throw new MixError('Недопустимое сочетание');
  }
  return row;
}

/** Строгая проверка опубликованной/хранимой игры v2. Возвращает каноническую копию (порядок свойств — как в каталоге). */
export function validateMix(value: unknown): MixGame {
  strictKeys(value, 'hero,law,levelId,mode,properties,version');
  if (value.version !== 2) throw new MixError('Неизвестная версия');
  const row = selectRow(value);
  if (typeof value.levelId !== 'string' || !row.seeds.some((s) => levelId(row, s) === value.levelId) || !levelIndex.has(value.levelId)) {
    throw new MixError('Неизвестное поле');
  }
  if (!proofsMix1[value.levelId]) throw new MixError('Нет двух решений');
  return { version: 2, hero: value.hero as Hero, mode: row.mode, properties: [...row.mods], law: value.law as string, levelId: value.levelId };
}

export const isMixGame = (value: unknown): value is MixGame => {
  try { validateMix(value); return true; } catch { return false; }
};

/** Строгая проверка плана (ответа модели после JSON.parse или локального подбора). */
export function validatePlan(value: unknown): MixPlan {
  strictKeys(value, 'hero,law,mode,properties');
  const row = selectRow(value);
  return { hero: value.hero as Hero, mode: row.mode, properties: [...row.mods], law: value.law as string };
}

/** Разбор сырого ответа модели: только строка JSON до 1 КБ с полями плана. */
export function parseModelPlan(raw: unknown): MixPlan {
  if (typeof raw !== 'string' || raw.length > 1024) throw new MixError('Неверный ответ');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new MixError('Ответ не JSON'); }
  return validatePlan(parsed);
}

/** План → игра. index выбирает одно из четырёх проверенных полей сочетания («Другой уровень»). */
export function createMix(plan: unknown, index = 0): MixGame {
  const p = validatePlan(plan);
  if (!Number.isSafeInteger(index) || index < 0) throw new MixError('Недопустимый номер');
  const row = catalogMix1.find((r) => r.mode === p.mode && r.mods.every((m) => p.properties.includes(m)))!;
  return validateMix({ ...p, version: 2, levelId: levelId(row, row.seeds[index % row.seeds.length]) });
}

/** «Сменить правило»: тот же levelId и поле, другой закон. */
export function editMixLaw(game: MixGame): MixGame {
  const g = validateMix(game);
  const [a, b] = LAWS[g.mode];
  return validateMix({ ...g, law: g.law === a ? b : a });
}

/** «Другой уровень»: тот же режим, свойства и закон, следующее поле сочетания. */
export function nextMixLevel(game: MixGame): MixGame {
  const g = validateMix(game);
  const row = catalogMix1.find((r) => r.mode === g.mode && r.mods.every((m) => g.properties.includes(m)))!;
  const i = row.seeds.findIndex((s) => levelId(row, s) === g.levelId);
  return createMix({ hero: g.hero, mode: g.mode, properties: g.properties, law: g.law }, i + 1);
}

/** Внутреннее представление для движка. */
export function decodeMix(game: MixGame): MixInternal {
  const g = validateMix(game);
  const row = catalogMix1.find((r) => r.mode === g.mode && r.mods.every((m) => g.properties.includes(m)))!;
  const seed = row.seeds.find((s) => levelId(row, s) === g.levelId)!;
  return { version: 2, hero: g.hero, mode: g.mode, mods: [...row.mods], law: LAWS[g.mode].indexOf(g.law) as 0 | 1, seed };
}

export function controlOf(mode: Mode): Control {
  return mode === 'rain' || (isExtra(mode) && ['knight', 'web', 'lights', 'beam', 'flood', 'stack'].includes(mode)) ? 'tap' : 'arrows';
}

/** Открыть игру по неизменяемому снимку поля. */
export function openMix(game: MixGame): MixSession {
  const g = validateMix(game);
  const internal = decodeMix(g);
  const snap = levelIndex.get(g.levelId)!;
  const cells = snap.cells as readonly Cell[];
  const world: World = { g: internal, cells, doors: doorsOf(cells), start: snap.start };
  const proof = proofsMix1[g.levelId];
  const law = internal.law;
  return {
    game: g, mode: g.mode, law, control: controlOf(g.mode), cells, start: { ...snap.start },
    limit: proof.limit, solution: proof.paths[law],
    step: (state, action) => step(world, state, action, law),
    hint: (state) => {
      const path = solve(world, law, state);
      return path && path.length ? path[0] : null;
    },
    legal: (state) => actions(world, state, law),
    won: (state) => !state.left,
  };
}

/** Локальный подбор игры по фразе ребёнка (без модели). */
export function suggestMix(text: string, variant = 0) {
  const s = suggest(text, variant);
  const game = createMix({ hero: s.hero, mode: s.mode, properties: s.mods, law: LAWS[s.mode][s.law] }, s.seedIndex);
  return { game, missing: s.missing, fallback: s.fallback };
}

export interface Invention {
  game: MixGame;
  intent: Intent;
  because: Because[];
  missing: Property[];
  unsupported: string[];
  /** Сколько разных решений у того же замысла («Придумай иначе» перебирает их). */
  alternatives: number;
  /** Почему нужно уточнение: не назван герой или не узнано ни действие, ни свойство. */
  fallback: null | 'hero' | 'action';
  /** Короткий релевантный список вариантов (для модели и для экрана выбора). */
  options: MixPlan[];
}

const phraseHash = (text: string) => Array.from(norm(text.trim())).reduce((a, ch) => (Math.imul(a, 31) + ch.charCodeAt(0)) >>> 0, 0);

/** Разбор фразы и выбор проверенной игры. Свойства выбранного сочетания реально стоят на выбранном поле. */
export function inventMix(text: string, variant = 0): Invention {
  return inventMixIntent(parseIntent(text), text, variant);
}

/** То же по уже разобранному замыслу (act1 убирает из него слова своих взаимодействий, чтобы не было подмен). */
export function inventMixIntent(intent: Intent, text: string, variant = 0): Invention {
  const candidates = rankCandidates(intent);
  if (!candidates.length) throw new MixError('Нет совместимых сочетаний');
  const { candidate, alternatives } = pickCandidate(candidates, variant);
  const hero: Hero = intent.hero ?? 'cat';
  const { row } = candidate;
  const game = placeMix({ hero, mode: row.mode, properties: [...row.mods], law: LAWS[row.mode][candidate.law] }, phraseHash(text) + variant);
  const seen = new Set<string>();
  const options: MixPlan[] = [];
  for (const c of candidates) {
    const key = c.row.mode + ':' + c.row.mods.join('+');
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({ hero, mode: c.row.mode, properties: [...c.row.mods], law: LAWS[c.row.mode][c.law] });
    if (options.length === 6) break;
  }
  return {
    game, intent, because: explain(intent, candidate), missing: candidate.missing, unsupported: intent.unsupported, alternatives,
    fallback: !intent.hero ? 'hero' : !intent.actions.length && !intent.wanted.length ? 'action' : null,
    options,
  };
}

/** Игра по плану на поле, где оба свойства сочетания реально стоят (начиная с поля номер start). */
export function placeMix(plan: unknown, start = 0): MixGame {
  const p = validatePlan(plan);
  for (let k = 0; k < 4; k++) {
    const g = createMix(p, start + k);
    if (g.properties.every((m) => levelIndex.get(g.levelId)!.cells.includes(m))) return g;
  }
  throw new MixError('Свойство не стоит на поле');
}

/** Объяснение для игры, выбранной не локальным подбором (например, моделью): те же правила слов. */
export function explainMix(intent: Intent, game: MixGame): { because: Because[]; missing: Property[] } {
  const candidate = rankCandidates({ ...intent, denied: [], deniedProps: [] })
    .find((c) => c.row.mode === game.mode && c.row.mods.every((m) => game.properties.includes(m)))!;
  const fixed = { ...candidate, law: LAWS[game.mode].indexOf(game.law) as 0 | 1 };
  return { because: explain(intent, fixed), missing: fixed.missing };
}

export { phraseHash };

/** Список допустимых сочетаний для подсказки модели. */
export function mixChoices() {
  return catalogMix1.map(({ mode, mods }) => ({
    mode, properties: [...mods], laws: [...LAWS[mode]],
    guide: isExtra(mode) ? EXTRA_SPECS[mode][5] : MODE_TITLES[mode][0],
  }));
}

/** JSON Schema ответа модели (для structured output). Ответ всё равно проходит validatePlan. */
export function mixSchema() {
  return {
    type: 'object', additionalProperties: false, required: ['hero', 'mode', 'properties', 'law'],
    properties: {
      hero: { type: 'string', enum: [...HEROES] },
      mode: { type: 'string', enum: [...MODES] },
      properties: { type: 'array', minItems: 2, maxItems: 2, uniqueItems: true, items: { type: 'string', enum: [...PROPERTIES] } },
      law: { type: 'string', enum: [...new Set(Object.values(LAWS).flat())] },
    },
  };
}

export const mixAllowed = ALLOWED;
export const mixPropertyInfo = PROPERTY_INFO;
export const mixLevelIds = () => [...levelIndex.keys()];
